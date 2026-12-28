import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSettingsStore } from '@/app/settingsStore.js'
import { apiClient } from '@/lib/api/client.js'
import { aiGateway } from '@/features/ai-insights/gateway/aiGateway.js'
import { calculateHorizon } from './horizonModel.js'
import { buildHorizonExplanationSnapshot, explainHorizonTopic, requestHorizonExplanation, validateHorizonSelection } from './horizonAiService.js'

const today = '2026-11-30'
const targetDate = '2026-12-06'
const plan = { reserveCents: 15000, currency: 'PHP' }
const funds = { status: 'ready', balanceCents: 100000, paymentIssues: [], receiptIssues: [{ label: 'Private receipt' }], commitments: [
  { status: 'pending', dueDate: '2026-11-29', cents: 20000, label: 'Private rent', id: 'bill-1' },
  { status: 'pending', dueDate: '2026-12-07', cents: 5000, label: 'Private utility' },
], receipts: [{ status: 'expected', dueDate: '2026-12-05', cents: 60000, label: 'Private income' }] }
const snapshot = (overrides = {}) => {
  const state = { ...funds, ...overrides }
  return buildHorizonExplanationSnapshot({ plan, funds: state, horizon: calculateHorizon({ plan, funds: state, today, targetDate }), today, targetDate })
}
const opts = { cloudAiConsent: true, confirmed: true, accessToken: 'test-user-token' }
let post
beforeEach(() => {
  vi.stubEnv('VITE_HORIZON_AI_ENABLED', 'true')
  useSettingsStore.getState().clearSettings()
  useSettingsStore.getState().setSettings({ cloudAiConsent: true })
  post = vi.spyOn(apiClient, 'post').mockResolvedValue({ data: { data: { explanation: 'positive_room,overdue_bills,receipt_review' } } })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  useSettingsStore.getState().clearSettings()
})

describe('Horizon explanation privacy contract', () => {
  it('uses the real deterministic forecast; shares only categorical signals and renders amounts locally', async () => {
    const s = snapshot()
    expect(s.context).toEqual({ version: '1.0.0', topics: ['positive_room', 'due_bills', 'overdue_bills', 'protected_money', 'expected_income', 'receipt_review', 'later_bills'] })
    expect(s.details.roomCents).toBe(65000)
    expect(s.details.dailyCents).toBe(9285)
    expect(explainHorizonTopic('positive_room', s, cents => '₱' + (cents / 100).toFixed(2))).toContain('₱650.00')
    expect(explainHorizonTopic('expected_income', s, String)).toContain('not assumed in the main estimate')
    expect(await requestHorizonExplanation(s.context, opts)).toEqual(['positive_room', 'overdue_bills', 'receipt_review'])
    expect(post).toHaveBeenCalledTimes(1)
    const [path, body, config] = post.mock.calls[0]
    expect(path).toBe('/api/v1/ai/horizon/explanations')
    expect(body).toEqual({ context: s.context })
    expect(JSON.stringify(body)).not.toMatch(/Private|2026|100000|65000|60000|PHP|bill-1/)
    expect(config.headers).toMatchObject({ Authorization: 'Bearer test-user-token', 'X-PesoPilot-Cloud-Ai-Consent': 'true' })
    expect(config.headers['X-PesoPilot-Idempotency-Key']).toBeTruthy()
    expect(config.timeout).toBe(25000)
  })
  it('explains shortfall, exactly covered and sub-cent room without using expected receipts', () => {
    expect(snapshot({ balanceCents: 34999 }).context.topics[0]).toBe('shortfall')
    expect(snapshot({ balanceCents: 35000 }).context.topics[0]).toBe('zero_room')
    expect(snapshot({ balanceCents: 35001 }).context.topics).toContain('low_daily_room')
    expect(snapshot({ status: 'unknown', balanceCents: null })).toBeNull()
    expect(snapshot({ paymentIssues: [{}] })).toBeNull()
  })
  it('requires feature flag, consent, confirmation, signed-in token, online state and exact contract before calling', async () => {
    const c = snapshot().context
    vi.stubEnv('VITE_HORIZON_AI_ENABLED', 'false')
    await expect(requestHorizonExplanation(c, opts)).rejects.toMatchObject({ code: 'DISABLED' })
    vi.stubEnv('VITE_HORIZON_AI_ENABLED', 'true')
    await expect(requestHorizonExplanation(c, { ...opts, confirmed: false })).rejects.toMatchObject({ code: 'CONSENT' })
    await expect(requestHorizonExplanation(c, { ...opts, accessToken: '' })).rejects.toMatchObject({ code: 'AUTH' })
    await expect(requestHorizonExplanation({ ...c, balance: 123 }, opts)).rejects.toMatchObject({ code: 'INVALID_CONTEXT' })
    await expect(requestHorizonExplanation({ version: '1.0.0', topics: ['positive_room', 'overdue_bills'] }, opts)).rejects.toMatchObject({ code: 'INVALID_CONTEXT' })
    vi.stubGlobal('navigator', { onLine: false })
    await expect(requestHorizonExplanation(c, opts)).rejects.toMatchObject({ code: 'OFFLINE' })
    vi.unstubAllGlobals()
    useSettingsStore.getState().markCloudAiSessionRevoked()
    await expect(requestHorizonExplanation(c, opts)).rejects.toMatchObject({ code: 'CONSENT' })
    expect(post).not.toHaveBeenCalled()
  })
  it('also rejects unsafe direct transport calls at the gateway boundary', async () => {
    const s = snapshot()
    await expect(aiGateway.requestHorizonExplanation(s, opts)).rejects.toThrow()
    await expect(aiGateway.requestHorizonExplanation(s.context, { ...opts, confirmed: false })).rejects.toThrow()
    await expect(aiGateway.requestHorizonExplanation({ version: '1.0.0', topics: ['positive_room', 'private note'] }, opts)).rejects.toThrow()
    expect(post).not.toHaveBeenCalled()
  })
  it('rejects free-form, fabricated or incomplete selections and sanitizes downstream errors', async () => {
    const c = snapshot().context
    for (const value of ['Buy stocks', 'positive_room,shortfall', 'positive_room', 'due_bills,positive_room', 'positive_room,positive_room', 'positive_room, due_bills', 'positive_room,due_bills,overdue_bills,protected_money,expected_income']) {
      expect(validateHorizonSelection(value, c.topics), value).toBeNull()
    }
    expect(validateHorizonSelection('zero_room', ['zero_room'])).toEqual(['zero_room'])
    post.mockResolvedValueOnce({ data: { data: { explanation: 'You have more money than you think' } } })
    await expect(requestHorizonExplanation(c, opts)).rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
    post.mockRejectedValueOnce({ response: { status: 429, data: { message: 'private raw provider error' } } })
    await expect(requestHorizonExplanation(c, opts)).rejects.toMatchObject({ code: 'LIMIT', message: 'Horizon cloud explanation unavailable' })
    expect(post).toHaveBeenCalledTimes(2)
  })
  it('discards a response after revocation or cancellation even if the transport resolves', async () => {
    const c = snapshot().context
    const controller = new AbortController()
    post.mockImplementationOnce(async () => { useSettingsStore.getState().markCloudAiSessionRevoked(); return { data: { data: { explanation: 'positive_room,due_bills' } } } })
    await expect(requestHorizonExplanation(c, opts)).rejects.toMatchObject({ code: 'CANCELLED' })
    useSettingsStore.getState().clearCloudAiSessionRevoked()
    useSettingsStore.getState().setSettings({ cloudAiConsent: true })
    post.mockImplementationOnce(async () => { controller.abort(); return { data: { data: { explanation: 'positive_room,due_bills' } } } })
    await expect(requestHorizonExplanation(c, { ...opts, signal: controller.signal })).rejects.toMatchObject({ code: 'CANCELLED' })
  })
})
