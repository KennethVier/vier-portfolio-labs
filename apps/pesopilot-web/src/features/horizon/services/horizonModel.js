import { isIsoDate, localDate, shiftDate } from '@/features/rhythm/services/rhythmModel.js'
import { expandSchedules, isOccurrenceDate, MAX_OCCURRENCES, MAX_SCHEDULES, occurrenceId, validateSchedule } from './recurrenceModel.js'

export const HORIZON_PLAN_ID = 'horizon-plan-v1'
export const HORIZON_VERSION = 2
export const MAX_HORIZON_DAYS = 366
export const MAX_CENTS = 100_000_000_000
const CASH_METHODS = new Set(['Cash', 'GCash', 'Maya', 'Bank Transfer', 'Debit Card'])
const DAY_MS = 86400000

export function parseMoney(value, { positive = false } = {}) {
  const input = String(value ?? '').trim()
  if (!/^\d+(\.\d{1,2})?$/.test(input)) throw new Error('Enter an amount with up to two decimal places.')
  const [whole, fraction = ''] = input.split('.')
  const cents = Number(whole) * 100 + Number(fraction.padEnd(2, '0'))
  if (!validCents(cents) || (positive && cents === 0)) throw new Error('Enter a valid ' + (positive ? 'positive ' : '') + 'amount.')
  return cents
}

function validCents(value) {
  return Number.isSafeInteger(value) && value >= 0 && value <= MAX_CENTS
}

function ledgerCents(value) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return null
  const rounded = Math.round(value * 100)
  return validCents(rounded) ? rounded : null
}

function fail(message) { throw new Error(message) }

export function emptyPlan(currency = 'PHP') {
  return { id: HORIZON_PLAN_ID, version: HORIZON_VERSION, currency, anchor: null, reserveCents: 0, commitments: [], receipts: [], schedules: [], overrides: [], requiresConfirmation: false }
}

export function validatePlan(plan) {
  // Read the previous plan format without touching the legacy ledger or backup
  // envelope. A downgrade rejects v2 rather than ignoring recurring bills.
  if (plan?.version === 1) {
    if (plan.schedules !== undefined || plan.receipts !== undefined) fail('Invalid legacy Horizon plan.')
    plan = { ...plan, version: HORIZON_VERSION, schedules: [], receipts: [] }
  }
  if (!plan || plan.id !== HORIZON_PLAN_ID || plan.version !== HORIZON_VERSION ||
      !['PHP', 'USD'].includes(plan.currency) || !validCents(plan.reserveCents) ||
      typeof plan.requiresConfirmation !== 'boolean' || !Array.isArray(plan.commitments) || !Array.isArray(plan.overrides) ||
      !Array.isArray(plan.schedules) || !Array.isArray(plan.receipts) ||
      plan.schedules.length > MAX_SCHEDULES || plan.commitments.length + plan.receipts.length > MAX_OCCURRENCES) fail('This Horizon plan is invalid or uses an unsupported version.')
  if (plan.anchor !== null && (!plan.anchor || !isIsoDate(plan.anchor.date) || !validCents(plan.anchor.cents) || typeof plan.anchor.confirmedAt !== 'string' || !Number.isFinite(Date.parse(plan.anchor.confirmedAt)))) fail('Invalid starting funds.')
  const schedules = new Map()
  for (const schedule of plan.schedules) {
    validateSchedule(schedule, validCents)
    if (schedules.has(schedule.id)) fail('Duplicate recurring schedule.')
    schedules.set(schedule.id, schedule)
  }
  const ids = new Set()
  const linked = new Set()
  for (const [kind, rows, pending, settled, prefix] of [
    ['bill', plan.commitments, 'pending', 'paid', 'expense:'],
    ['income', plan.receipts, 'expected', 'received', 'income:'],
  ]) {
    for (const c of rows) {
      if (!c || typeof c.id !== 'string' || !c.id || ids.has(c.id) || typeof c.label !== 'string' || !c.label.trim() || c.label.length > 80 ||
          !validCents(c.cents) || c.cents === 0 || !isIsoDate(c.dueDate) || ![pending, settled, 'cancelled'].includes(c.status)) fail('Invalid planned movement.')
      ids.add(c.id)
      if (c.scheduleId !== undefined) {
        const schedule = schedules.get(c.scheduleId)
        if (!schedule || schedule.kind !== kind || c.id !== occurrenceId(schedule.id, c.dueDate) || !isOccurrenceDate(schedule, c.dueDate) ||
            (schedule.stopBefore && c.dueDate >= schedule.stopBefore && c.status === pending)) fail('Invalid scheduled occurrence.')
      } else if (c.id.startsWith('repeat:')) fail('Missing recurring schedule.')
      if (c.status === settled) {
        if (!c.payment || typeof c.payment.key !== 'string' || !c.payment.key.startsWith(prefix) || linked.has(c.payment.key) || typeof c.payment.signature !== 'string' || typeof c.payment.needsReview !== 'boolean') fail('Invalid or duplicate reconciliation link.')
        linked.add(c.payment.key)
      } else if (c.payment != null) fail('Only a reconciled occurrence can have a payment.')
    }
  }
  const keys = new Set()
  for (const entry of plan.overrides) {
    if (!entry || typeof entry.key !== 'string' || keys.has(entry.key) || typeof entry.signature !== 'string' || !['count', 'exclude'].includes(entry.effect)) fail('Invalid movement review.')
    keys.add(entry.key)
  }
  return plan
}

export function invalidatePlanAfterPartialImport(plan, reviewPayments, reviewReceipts = reviewPayments) {
  plan = validatePlan(plan)
  return {
    ...plan, requiresConfirmation: Boolean(plan.anchor),
    overrides: plan.overrides.map(entry => ({ ...entry, signature: '' })),
    commitments: plan.commitments.map(c => c.status === 'paid' && reviewPayments
      ? { ...c, payment: { ...c.payment, needsReview: true } } : c),
    receipts: plan.receipts.map(c => c.status === 'received' && reviewReceipts
      ? { ...c, payment: { ...c.payment, needsReview: true } } : c),
  }
}

export function movementSignature(entry) {
  return JSON.stringify([entry.kind, entry.date, entry.cents, entry.paymentMethod ?? null])
}

function defaultEffect(entry) {
  if (entry.kind !== 'expense') return 'count'
  return CASH_METHODS.has(entry.paymentMethod) ? 'count' : 'review'
}

// Ledger rows are actual events only. Expected income, pending inbox entries,
// budgets and future-dated records never increase today's funds.
export function buildMovements({ income = [], expenses = [], savings = [] } = {}, plan) {
  const overrides = new Map(plan.overrides.map(entry => [entry.key, entry]))
  return [
    ...income.map(record => ({ kind: 'income', record })),
    ...expenses.map(record => ({ kind: 'expense', record })),
    ...savings.map(record => ({ kind: 'savings', record })),
  ].map(({ kind, record }) => {
    const entry = {
      kind, key: kind + ':' + String(record.id), date: record.date, cents: ledgerCents(record.amount),
      paymentMethod: kind === 'expense' ? record.paymentMethod ?? null : null,
      label: (kind === 'expense' ? record.merchant || record.categoryId : record.source) || kind,
      valid: (typeof record.id === 'number' || typeof record.id === 'string') && isIsoDate(record.date) && ledgerCents(record.amount) !== null,
    }
    const override = overrides.get(entry.key)
    const signature = movementSignature(entry)
    // An edit to the date, amount or payment method invalidates an explicit review.
    const effect = override ? (override.signature === signature ? override.effect : 'review') : defaultEffect(entry)
    return { ...entry, signature, effect: entry.valid && !(entry.paymentMethod === 'Credit Card' && effect === 'count') ? effect : 'review' }
  }).sort((a, b) => String(b.date).localeCompare(String(a.date)) || a.key.localeCompare(b.key))
}

function resolveLinks(rows, movements, today, settledStatus, kind) {
  const entries = new Map(movements.map(m => [m.key, m]))
  return rows.map(c => {
    if (c.status !== settledStatus) return { ...c, paymentIssue: false }
    const movement = entries.get(c.payment.key)
    const valid = !c.payment.needsReview && movement?.valid && movement.kind === kind &&
      movement.date <= today && movement.cents === c.cents && movement.signature === c.payment.signature && movement.effect === 'count'
    return { ...c, paymentIssue: !valid }
  })
}

export function resolveCommitments(plan, movements, today) {
  return resolveLinks(plan.commitments, movements, today, 'paid', 'expense')
}

export function calculateFunds({ plan, ledger, today = localDate(), currency = plan.currency }) {
  plan = validatePlan(plan)
  if (!isIsoDate(today)) fail('Choose a valid date.')
  const movements = buildMovements(ledger, plan)
  const scheduled = expandSchedules(plan, shiftDate(today, MAX_HORIZON_DAYS - 1))
  const commitments = resolveLinks(scheduled.commitments, movements, today, 'paid', 'expense')
  const receipts = resolveLinks(scheduled.receipts, movements, today, 'received', 'income')
  const result = { status: 'unknown', balanceCents: null, incomeCents: 0, expenseCents: 0, savingsCents: 0, movements, commitments, receipts, unresolved: [], paymentIssues: commitments.filter(c => c.paymentIssue), receiptIssues: receipts.filter(c => c.paymentIssue), includedCount: 0, excludedCount: 0 }
  if (plan.currency !== currency) return { ...result, status: 'currency_mismatch' }
  if (!plan.anchor) return result
  if (plan.requiresConfirmation || plan.anchor.date > today) return { ...result, status: 'reconfirm' }
  const seen = new Set()
  for (const entry of movements) {
    // Invalid dates cannot be classified safely as pre-anchor or future.
    if (isIsoDate(entry.date) && (entry.date < plan.anchor.date || entry.date > today)) continue
    if (!entry.valid || seen.has(entry.key) || entry.effect === 'review') { result.unresolved.push(entry); continue }
    seen.add(entry.key)
    if (entry.effect === 'exclude') { result.excludedCount++; continue }
    result.includedCount++
    if (entry.kind === 'income') result.incomeCents += entry.cents
    else if (entry.kind === 'expense') result.expenseCents += entry.cents
    else result.savingsCents += entry.cents
  }
  if (result.unresolved.length || ![result.incomeCents, result.expenseCents, result.savingsCents].every(Number.isSafeInteger)) return { ...result, status: 'review_movements' }
  const balance = plan.anchor.cents + result.incomeCents - result.expenseCents - result.savingsCents
  if (!Number.isSafeInteger(balance)) return { ...result, status: 'review_movements' }
  return { ...result, status: 'ready', balanceCents: balance }
}

export function horizonDays(today, targetDate) {
  if (!isIsoDate(today) || !isIsoDate(targetDate)) fail('Choose a valid review date.')
  const days = (Date.parse(targetDate) - Date.parse(today)) / DAY_MS + 1
  if (days < 1 || days > MAX_HORIZON_DAYS) fail('Choose a review date within the next 366 days.')
  return days
}

// Home and Horizon use the same default; a review date outside the supported
// window must not create a misleading spending estimate.
export function defaultHorizonTarget(today, period) {
  try { if (period?.endDate && horizonDays(today, period.endDate)) return period.endDate } catch { /* Outside allowed window */ }
  return shiftDate(today, 6)
}

export function calculateHorizon({ plan, funds, today = localDate(), targetDate }) {
  const days = horizonDays(today, targetDate)
  const outstanding = funds.commitments.filter(c => c.status === 'pending' || c.paymentIssue)
  const due = outstanding.filter(c => c.dueDate <= targetDate)
  const dueCents = due.reduce((total, c) => total + c.cents, 0)
  const laterCents = outstanding.filter(c => c.dueDate > targetDate).reduce((total, c) => total + c.cents, 0)
  // Missed receipt dates do not silently move forward. Only future-dated open
  // receipts are eligible for a conditional scenario, never the main estimate.
  const expected = (funds.receipts ?? []).filter(c => c.status === 'expected' && c.dueDate >= today && c.dueDate <= targetDate)
  const expectedCents = expected.reduce((sum, c) => sum + c.cents, 0)
  if (!Number.isSafeInteger(expectedCents)) fail('Expected receipt total is too large.')
  if (!Number.isSafeInteger(dueCents) || !Number.isSafeInteger(laterCents)) fail('Commitment total is too large.')
  const base = { days, targetDate, due, dueCents, laterCents, expected, expectedCents, reserveCents: plan.reserveCents, status: funds.status, roomCents: null, dailyCents: null, shortfallCents: null, endBalanceCents: null }
  if (funds.status !== 'ready') return base
  if (funds.paymentIssues.length) return { ...base, status: 'review_payments' }
  const endBalanceCents = funds.balanceCents - dueCents
  const remaining = endBalanceCents - plan.reserveCents
  if (![endBalanceCents, remaining].every(Number.isSafeInteger)) fail('Horizon amount is too large.')
  return { ...base, status: 'ready', endBalanceCents, roomCents: Math.max(0, remaining), dailyCents: Math.floor(Math.max(0, remaining) / days), shortfallCents: Math.max(0, -remaining) }
}

// Compare the exact same spending assumptions with/without a conditional receipt.
// Overdue obligations are assumed paid today; same-day costs occur before a possible
// receipt (conservative ordering). Never write simulated events to the ledger.
export function simulateHorizon({ plan, funds, today = localDate(), targetDate, dailyCents = 0, extraCents = 0, possibleIncomeCents = 0, possibleIncomeDate = today, includeExpectedIncome = false }) {
  const horizon = calculateHorizon({ plan, funds, today, targetDate })
  if (horizon.status !== 'ready') return null
  if (![dailyCents, extraCents, possibleIncomeCents].every(validCents)) fail('Enter valid scenario amounts.')
  if (possibleIncomeCents > 0 && (!isIsoDate(possibleIncomeDate) || possibleIncomeDate < today || possibleIncomeDate > targetDate)) fail('Choose a possible receipt date during this review window.')
  const run = (withReceipt, withScheduled = false) => {
    let balance = funds.balanceCents
    let firstReserveBreach = null
    let firstCashShortfall = null
    let lowestCents = balance
    const rows = []
    for (let i = 0; i < horizon.days; i++) {
      const date = shiftDate(today, i)
      const dueCents = horizon.due.filter(c => i === 0 ? c.dueDate <= today : c.dueDate === date).reduce((sum, c) => sum + c.cents, 0)
      balance -= dueCents + dailyCents + (i === 0 ? extraCents : 0)
      if (!Number.isSafeInteger(balance)) fail('Scenario amount is too large.')
      lowestCents = Math.min(lowestCents, balance)
      if (balance < plan.reserveCents && firstReserveBreach === null) firstReserveBreach = date
      if (balance < 0 && firstCashShortfall === null) firstCashShortfall = date
      if (withReceipt && date === possibleIncomeDate) balance += possibleIncomeCents
      if (withScheduled) balance += horizon.expected.filter(c => c.dueDate === date).reduce((sum, c) => sum + c.cents, 0)
      if (!Number.isSafeInteger(balance)) fail('Scenario amount is too large.')
      rows.push({ date, balanceCents: balance })
    }
    return { endingCents: balance, lowestCents, firstReserveBreach, firstCashShortfall, rows }
  }
  return {
    withoutReceipt: run(false),
    withReceipt: possibleIncomeCents ? run(true) : null,
    withScheduledReceipts: includeExpectedIncome && horizon.expected.length && !(funds.receiptIssues?.length) ? run(false, true) : null,
  }
}
