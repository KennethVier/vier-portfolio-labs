import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { db } from '@/lib/db/dexie.js'
import { clearDatabase } from '@/lib/db/devTools.js'
import { seedDatabase } from '@/lib/db/seed.js'
import { buildBackupData, importBackupData, updateSettings, validateBackupData } from '@/features/settings/services/settingsService.js'
import { calculateFunds, calculateHorizon, emptyPlan, HORIZON_PLAN_ID, simulateHorizon, validatePlan } from './horizonModel.js'
import { horizonService } from './horizonService.js'
import { expandSchedules, normalizeRecurrence, occurrenceId, scheduleReminders } from './recurrenceModel.js'

const TODAY = '2026-11-30'
const START = '2026-11-30'
const schedule = (changes = {}) => ({ id: 's1', kind: 'bill', label: 'Rent', cents: 10000, firstDate: '2026-01-31', unit: 'month', interval: 1, endDate: null, stopBefore: null, ...changes })
const withSchedule = s => ({ ...emptyPlan(), schedules: [s] })
const dateList = (s, until) => expandSchedules(withSchedule(s), until).commitments.map(c => c.dueDate)
const recurring = (kind, changes = {}) => ({ kind, label: kind === 'bill' ? 'Rent' : 'Allowance', amount: '200', dueDate: TODAY, frequency: 'weekly', ...changes })
const load = () => horizonService.load(TODAY)
const forecast = (state, targetDate = '2026-12-07') => calculateHorizon({ ...state, today: TODAY, targetDate })

describe('Recurring occurrence generation', () => {
  it('keeps the original day of month through shorter months and leap years', () => {
    expect(dateList(schedule(), '2026-04-30')).toEqual(['2026-01-31','2026-02-28','2026-03-31','2026-04-30'])
    expect(dateList(schedule({ firstDate: '2028-01-31' }), '2028-03-31')).toEqual(['2028-01-31','2028-02-29','2028-03-31'])
  })
  it('supports weekly, fortnightly, custom days and every N months with inclusive bounds', () => {
    expect(dateList(schedule({ firstDate: TODAY, unit: 'week' }), '2026-12-14')).toEqual([TODAY,'2026-12-07','2026-12-14'])
    expect(dateList(schedule({ firstDate: TODAY, unit: 'week', interval: 2 }), '2026-12-27')).toEqual([TODAY,'2026-12-14'])
    expect(dateList(schedule({ firstDate: TODAY, unit: 'day', interval: 3, endDate: '2026-12-06' }), '2026-12-31')).toEqual([TODAY,'2026-12-03','2026-12-06'])
    expect(dateList(schedule({ firstDate: '2027-10-31', interval: 3 }), '2028-04-30')).toEqual(['2027-10-31','2028-01-31','2028-04-30'])
  })
  it('honors an exclusive stop date and produces the same stable IDs each time', () => {
    const s = schedule({ firstDate: TODAY, unit: 'week', stopBefore: '2026-12-07' })
    const plan = withSchedule(s)
    expect(expandSchedules(plan, '2027-01-01')).toEqual(expandSchedules(plan, '2027-01-01'))
    expect(expandSchedules(plan, '2027-01-01').commitments).toMatchObject([{ id: occurrenceId('s1', TODAY), dueDate: TODAY }])
    expect(plan.commitments).toEqual([])
  })
  it('rejects malformed frequencies, dates, schedule IDs and forged occurrence overrides', () => {
    for (const interval of [0,-1,2.5,366,'x']) expect(() => normalizeRecurrence({ frequency: 'custom', interval, unit: 'week' })).toThrow()
    expect(() => normalizeRecurrence({ frequency: 'other' })).toThrow()
    expect(() => validatePlan(withSchedule(schedule({ endDate: '2025-01-01' })))).toThrow()
    const p = withSchedule(schedule())
    expect(() => validatePlan({ ...p, schedules: [...p.schedules, p.schedules[0]] })).toThrow()
    expect(() => validatePlan({ ...p, commitments: [{ id: occurrenceId('s1','2026-02-27'), scheduleId: 's1', label: 'Rent', dueDate: '2026-02-27', cents: 100, status: 'pending', payment: null }] })).toThrow()
    expect(() => validatePlan({ ...p, schedules: [schedule({ interval: -1 })] })).toThrow()
    expect(() => validatePlan({ ...p, receipts: [{ id: occurrenceId('s1','2026-01-31'), scheduleId: 's1', label: 'Fake', dueDate: '2026-01-31', cents: 100, status: 'expected', payment: null }] })).toThrow()
  })
  it('migrates v1 in memory without changing starting funds, commitments or the backup key', () => {
    const old = { ...emptyPlan(), version: 1 }
    delete old.schedules
    delete old.receipts
    old.anchor = { date: TODAY, cents: 1000, confirmedAt: '2026-11-30T00:00:00Z' }
    old.commitments = [{ id: 'old', label: 'Internet', dueDate: TODAY, cents: 200, status: 'pending', payment: null }]
    expect(validatePlan(old)).toMatchObject({ version: 2, schedules: [], receipts: [], anchor: old.anchor, commitments: old.commitments })
    expect(calculateFunds({ plan: old, ledger: {}, today: TODAY })).toMatchObject({ balanceCents: 1000, status: 'ready' })
    expect(old.version).toBe(1)
    expect(() => validatePlan({ ...old, schedules: [schedule()] })).toThrow()
  })
  it('fails closed rather than silently omitting occurrences after the bounded maximum', () => {
    const plan = { ...emptyPlan(), schedules: Array.from({ length: 100 }, (_, i) => schedule({ id: 's' + i, firstDate: '2024-01-01', unit: 'day' })) }
    expect(() => expandSchedules(plan, '2027-01-01')).toThrow('Too many scheduled occurrences')
  })
})

describe('Recurring plans in real local persistence', () => {
  beforeEach(async () => {
    await db.open()
    await clearDatabase()
    await seedDatabase()
    await horizonService.confirmFunds({ amount: '1000', date: START }, TODAY)
  })
  afterEach(async () => { await clearDatabase(); db.close() })

  it('creates virtual occurrences exactly once across reloads and includes overdue ones without assuming money', async () => {
    await horizonService.saveSchedule(recurring('bill'), TODAY)
    const first = await load()
    expect(first.funds.balanceCents).toBe(100000)
    expect(first.plan.commitments).toHaveLength(0)
    expect(forecast(first)).toMatchObject({ dueCents: 40000, roomCents: 60000 })
    expect((await load()).funds.commitments).toEqual(first.funds.commitments)
    const later = await horizonService.load('2026-12-08')
    expect(scheduleReminders(later.funds, '2026-12-08').bills.overdue).toBe(2)
    expect(await db.expenses.count()).toBe(0)
  })
  it('adjusts one occurrence, skips another, and preserves paid history when stopping future repeats', async () => {
    const plan = await horizonService.saveSchedule(recurring('bill'), TODAY)
    const sid = plan.schedules[0].id
    const firstId = occurrenceId(sid, TODAY)
    const secondId = occurrenceId(sid, '2026-12-07')
    const thirdId = occurrenceId(sid, '2026-12-14')
    await horizonService.saveCommitment({ id: firstId, label: 'Rent adjusted', amount: '220', dueDate: TODAY })
    await expect(horizonService.saveCommitment({ id: firstId, label: 'Wrong date', amount: '220', dueDate: '2026-12-01' })).rejects.toThrow('fixed')
    await horizonService.setCommitmentStatus(secondId, 'cancelled')
    await db.expenses.add({ id: 1, date: TODAY, amount: 220, paymentMethod: 'Cash' })
    await db.expenses.add({ id: 2, date: TODAY, amount: 200, paymentMethod: 'Cash' })
    await horizonService.linkPayment(firstId, 'expense:1', TODAY)
    await horizonService.linkPayment(thirdId, 'expense:2', TODAY)
    await horizonService.stopSchedule(sid, TODAY)
    let state = await load()
    expect(state.funds.commitments.map(c => c.status).sort()).toEqual(['cancelled','paid','paid'])
    expect(forecast(state)).toMatchObject({ dueCents: 0, roomCents: 58000 })
    await expect(horizonService.setCommitmentStatus(secondId, 'pending')).rejects.toThrow()
    await db.expenses.delete(2)
    state = await load()
    expect(state.funds.paymentIssues).toHaveLength(1)
    expect(forecast(state).status).toBe('review_payments')
    await horizonService.setCommitmentStatus(thirdId, 'cancelled')
    state = await load()
    expect(state.funds.paymentIssues).toEqual([])
    expect(state.funds.commitments.find(c => c.id === thirdId).status).toBe('cancelled')
    expect(forecast(state).status).toBe('ready')
  })
  it('forbids duplicate payment links across virtual occurrences and manual commitments', async () => {
    const plan = await horizonService.saveSchedule(recurring('bill'), TODAY)
    const id = occurrenceId(plan.schedules[0].id, TODAY)
    const second = (await horizonService.saveCommitment({ label: 'Other', amount: '200', dueDate: TODAY })).commitments[0].id
    await db.expenses.add({ id: 1, date: TODAY, amount: 200, paymentMethod: 'Cash' })
    await horizonService.linkPayment(id, 'expense:1', TODAY)
    await expect(horizonService.linkPayment(second, 'expense:1', TODAY)).rejects.toThrow('already')
    await expect(horizonService.linkPayment(occurrenceId(plan.schedules[0].id, '2026-12-01'), 'expense:1', TODAY)).rejects.toThrow()
    expect(forecast(await load()).dueCents).toBe(40000)
  })
  it('keeps expected income conditional, excludes overdue dates and prevents double-counting linked receipts', async () => {
    const plan = await horizonService.saveSchedule(recurring('income'), TODAY)
    const id = occurrenceId(plan.schedules[0].id, TODAY)
    let state = await load()
    expect(state.funds.balanceCents).toBe(100000)
    expect(forecast(state)).toMatchObject({ expectedCents: 40000, roomCents: 100000 })
    let scenario = simulateHorizon({ ...state, today: TODAY, targetDate: '2026-12-07', includeExpectedIncome: true, possibleIncomeCents: 5000 })
    expect(scenario.withoutReceipt.endingCents).toBe(100000)
    expect(scenario.withReceipt.endingCents).toBe(105000)
    expect(scenario.withScheduledReceipts.endingCents).toBe(140000)
    expect(simulateHorizon({ ...state, today: TODAY, targetDate: TODAY }).withScheduledReceipts).toBeNull()
    expect((await horizonService.load('2026-12-01')).funds.balanceCents).toBe(100000)
    const late = await horizonService.load('2026-12-01')
    expect(calculateHorizon({ ...late, today: '2026-12-01', targetDate: '2026-12-07' }).expectedCents).toBe(20000)
    await db.income.add({ id: 1, date: TODAY, amount: 200, source: 'Allowance' })
    await horizonService.linkReceipt(id, 'income:1', TODAY)
    state = await load()
    expect(state.funds.balanceCents).toBe(120000)
    expect(forecast(state)).toMatchObject({ expectedCents: 20000, roomCents: 120000 })
    scenario = simulateHorizon({ ...state, today: TODAY, targetDate: '2026-12-07', includeExpectedIncome: true })
    expect(scenario.withScheduledReceipts.endingCents).toBe(140000)
    await expect(horizonService.linkReceipt(occurrenceId(plan.schedules[0].id,'2026-12-07'), 'income:1', TODAY)).rejects.toThrow('already')
    expect(await db.income.count()).toBe(1)
    await db.income.update(1, { amount: 201 })
    state = await load()
    expect(state.funds.receiptIssues).toHaveLength(1)
    expect(forecast(state).status).toBe('ready')
    expect(simulateHorizon({ ...state, today: TODAY, targetDate: '2026-12-07', includeExpectedIncome: true }).withScheduledReceipts).toBeNull()
  })
  it('blocks future, mismatched, or excluded actual income links and supports a corrected occurrence amount', async () => {
    const plan = await horizonService.saveSchedule(recurring('income', { frequency: 'once' }), TODAY)
    const id = plan.receipts[0].id
    await db.income.add({ id: 1, date: '2026-12-01', amount: 200 })
    await db.income.add({ id: 2, date: TODAY, amount: 220 })
    await expect(horizonService.linkReceipt(id, 'income:1', TODAY)).rejects.toThrow()
    await expect(horizonService.linkReceipt(id, 'income:2', TODAY)).rejects.toThrow()
    await horizonService.saveReceipt({ id, label: 'Actual allowance', amount: '220' })
    await horizonService.reviewMovement('income:2', 'exclude', TODAY)
    await expect(horizonService.linkReceipt(id, 'income:2', TODAY)).rejects.toThrow()
    await horizonService.reviewMovement('income:2', 'count', TODAY)
    await horizonService.linkReceipt(id, 'income:2', TODAY)
    expect((await load()).funds.receipts[0].status).toBe('received')
  })
  it('treats same-day scheduled costs as occurring before conditional receipts', async () => {
    await horizonService.saveSchedule(recurring('bill', { amount: '1100' }), TODAY)
    await horizonService.saveSchedule(recurring('income', { amount: '200' }), TODAY)
    const result = simulateHorizon({ ...await load(), today: TODAY, targetDate: TODAY, includeExpectedIncome: true })
    expect(result.withScheduledReceipts).toMatchObject({ endingCents: 10000, firstCashShortfall: TODAY, lowestCents: -10000 })
  })
  it('validates backups, preserves schedules and reconciled history, and invalidates receipt links on mixed imports', async () => {
    const p = await horizonService.saveSchedule(recurring('income'), TODAY)
    const id = occurrenceId(p.schedules[0].id, TODAY)
    await db.income.add({ id: 1, date: TODAY, amount: 200 })
    await horizonService.linkReceipt(id, 'income:1', TODAY)
    const backup = await buildBackupData()
    await clearDatabase()
    await importBackupData(backup)
    expect((await load()).funds.receipts.find(c => c.id === id)).toMatchObject({ status: 'received', paymentIssue: false })
    const row = backup.stores.settings.find(s => s.id === HORIZON_PLAN_ID)
    expect(() => validateBackupData({ ...backup, stores: { ...backup.stores, settings: backup.stores.settings.map(s => s.id === HORIZON_PLAN_ID ? { ...row, receipts: [...row.receipts, { ...row.receipts[0], id: occurrenceId(p.schedules[0].id,'2026-12-07'), dueDate: '2026-12-07' }] } : s) } })).toThrow()
    await importBackupData(backup, { mode: 'selective', selectedStores: ['income'] })
    const state = await load()
    expect(state.funds.status).toBe('reconfirm')
    expect(state.plan.receipts[0].payment.needsReview).toBe(true)
    expect(state.plan.schedules).toHaveLength(1)
    await updateSettings({ currency: 'USD' })
    expect((await load()).funds.status).toBe('currency_mismatch')
  })
  it('rejects invalid schedule creation atomically and preserves the existing plan', async () => {
    for (const changes of [{ dueDate: '2026-11-29' }, { endDate: '2026-11-29' }, { frequency: 'custom', unit: 'day', interval: '0' }, { dueDate: '2028-01-01' }]) {
      await expect(horizonService.saveSchedule(recurring('bill', changes), TODAY)).rejects.toThrow()
    }
    expect((await load()).plan.schedules).toHaveLength(0)
  })
})
