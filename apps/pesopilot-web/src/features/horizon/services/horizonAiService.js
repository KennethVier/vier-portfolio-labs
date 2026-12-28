import { selectEffectiveCloudAiConsent, useSettingsStore } from '@/app/settingsStore.js'
import { aiGateway } from '@/features/ai-insights/gateway/aiGateway.js'

import { HORIZON_SIGNAL_VERSION, horizonAiEnabled, validHorizonContext, validTopics } from './horizonAiContract.js'

export { horizonAiEnabled } from './horizonAiContract.js'

// Keep all dates and amounts in a separate local-only object. Never serialize this snapshot to the gateway.
export function buildHorizonExplanationSnapshot({ plan, funds, horizon, today, targetDate }) {
  if (funds?.status !== 'ready' || horizon?.status !== 'ready') return null
  const { roomCents, shortfallCents, dailyCents, dueCents, reserveCents, expectedCents, laterCents, days } = horizon
  if (![roomCents, shortfallCents, dailyCents, dueCents, reserveCents, expectedCents, laterCents, days].every(v => Number.isSafeInteger(v) && v >= 0)
      || days < 1 || !Number.isSafeInteger(funds.balanceCents)
      || (shortfallCents > 0 && roomCents > 0)) return null
  const overdueCount = horizon.due.filter(c => c.dueDate < today).length
  const topics = [shortfallCents > 0 ? 'shortfall' : roomCents === 0 ? 'zero_room' : 'positive_room']
  if (dueCents > 0) topics.push('due_bills')
  if (dueCents > 0 && overdueCount > 0) topics.push('overdue_bills')
  if (reserveCents > 0) topics.push('protected_money')
  if (expectedCents > 0) topics.push('expected_income')
  if (funds.receiptIssues?.length > 0) topics.push('receipt_review')
  if (laterCents > 0) topics.push('later_bills')
  if (roomCents > 0 && dailyCents === 0) topics.push('low_daily_room')
  const context = { version: HORIZON_SIGNAL_VERSION, topics }
  const details = { roomCents, shortfallCents, dailyCents, dueCents, reserveCents, expectedCents, laterCents, days, overdueCount }
  return { context, details, key: JSON.stringify([today, targetDate, plan.currency, funds.balanceCents, details, topics]) }
}

export const horizonTopicLabels = Object.freeze({
  shortfall: 'Not enough for listed commitments',
  zero_room: 'No flexible money left',
  positive_room: 'Flexible money remains',
  due_bills: 'Bills within your window',
  overdue_bills: 'Overdue bills',
  protected_money: 'Money set aside',
  expected_income: 'Possible future income',
  receipt_review: 'Income links need review',
  later_bills: 'Bills beyond this window',
  low_daily_room: 'Daily amount rounds down to zero',
})

export function explainHorizonTopic(topic, snapshot, format) {
  const d = snapshot.details
  switch (topic) {
    case 'shortfall': return 'The listed bills and protected amount exceed confirmed tracked funds by ' + format(d.shortfallCents) + '. There is no flexible room in this window.'
    case 'zero_room': return 'Your listed bills and protected amount use all estimated tracked money. There is no flexible amount left.'
    case 'positive_room': return 'After your listed bills and protected amount, you have an estimated ' + format(d.roomCents) + ' of flexible room, averaging ' + format(d.dailyCents) + ' per day over ' + d.days + ' days. This is not a spending target.'
    case 'due_bills': return 'Your listed unpaid bills in this window total ' + format(d.dueCents) + ', including overdue bills.'
    case 'overdue_bills': return d.overdueCount + ' listed bill(s) are past their due date and are included in today’s obligations.'
    case 'protected_money': return format(d.reserveCents) + ' is reserved within tracked money and excluded from flexible room.'
    case 'expected_income': return format(d.expectedCents) + ' is expected in this window, but is not assumed in the main estimate. Compare the conditional scenarios if it arrives.'
    case 'receipt_review': return 'Some linked income records changed. Review them before relying on the scheduled-income scenario.'
    case 'later_bills': return 'Another ' + format(d.laterCents) + ' of listed bills falls beyond your chosen window, through the planning window.'
    case 'low_daily_room': return 'The remaining flexible amount is so small that the daily average rounds down to zero.'
    default: return ''
  }
}

export function validateHorizonSelection(selection, topics) {
  if (!validTopics(topics) || typeof selection !== 'string' || selection.length > 128) return null
  const value = selection.trim()
  if (!/^[a-z_]+(?:,[a-z_]+){0,3}$/.test(value)) return null
  const ids = value.split(',')
  return ids.length >= Math.min(2, topics.length) && ids[0] === topics[0] && new Set(ids).size === ids.length && ids.every(id => topics.includes(id)) ? ids : null
}

function localError(code) {
  const error = new Error('Horizon cloud explanation unavailable')
  error.code = code
  return error
}

export async function requestHorizonExplanation(context, { cloudAiConsent, confirmed, accessToken, signal } = {}) {
  if (!horizonAiEnabled()) throw localError('DISABLED')
  if (cloudAiConsent !== true || confirmed !== true || !selectEffectiveCloudAiConsent(useSettingsStore.getState())) throw localError('CONSENT')
  if (typeof accessToken !== 'string' || !accessToken.trim()) throw localError('AUTH')
  if (globalThis.navigator?.onLine === false || signal?.aborted) throw localError('OFFLINE')
  if (!validHorizonContext(context)) throw localError('INVALID_CONTEXT')
  // Reconstruct the closed vocabulary payload; no local numeric values, labels, or metadata.
  const payload = { version: HORIZON_SIGNAL_VERSION, topics: [...context.topics] }
  let response
  try {
    response = await aiGateway.requestHorizonExplanation(payload, {
      cloudAiConsent: true, confirmed: true, accessToken, signal, timeoutMs: 25000,
      idempotencyKey: globalThis.crypto.randomUUID(),
    })
  } catch (error) {
    throw localError(error.status === 401 ? 'AUTH' : error.status === 429 ? 'LIMIT' : error.status === 403 || error.status === 404 || error.status === 503 ? 'UNAVAILABLE' : 'FAILED')
  }
  if (signal?.aborted || !selectEffectiveCloudAiConsent(useSettingsStore.getState()) || globalThis.navigator?.onLine === false) throw localError('CANCELLED')
  const selected = validateHorizonSelection(response?.explanation, payload.topics)
  if (!selected) throw localError('INVALID_RESPONSE')
  return selected
}
