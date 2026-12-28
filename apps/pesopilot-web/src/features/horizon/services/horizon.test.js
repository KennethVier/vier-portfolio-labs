import { beforeEach, afterEach, describe, expect, it } from 'vitest'
import { db } from '@/lib/db/dexie.js'
import { clearDatabase } from '@/lib/db/devTools.js'
import { seedDatabase } from '@/lib/db/seed.js'
import { buildBackupData, importBackupData, updateSettings, validateBackupData } from '@/features/settings/services/settingsService.js'
import { calculateFunds, calculateHorizon, emptyPlan, horizonDays, HORIZON_PLAN_ID, parseMoney, simulateHorizon, validatePlan } from './horizonModel.js'
import { horizonService } from './horizonService.js'

const TODAY = '2026-11-30'
const START = '2026-11-25'
const TARGET = '2026-12-04'
const anchor = (cents = 100000) => ({ ...emptyPlan(), anchor: { date: START, cents, confirmedAt: '2026-11-30T00:00:00Z' } })
const expense = (id, amount, date = TODAY, paymentMethod = 'Cash') => ({ id, amount, date, paymentMethod, merchant: 'Test' })
const planned = (id, cents, dueDate, status = 'pending') => ({ id, label: id, cents, dueDate, status, payment: null })
const fundsFor = (plan, ledger = {}) => calculateFunds({ plan, ledger, today: TODAY })
const horizonFor = (plan, ledger = {}, targetDate = TARGET) => calculateHorizon({ plan, funds: fundsFor(plan, ledger), today: TODAY, targetDate })

describe('Confirmed funds and Horizon math', () => {
  it('separates an unknown amount from a genuinely confirmed zero balance', () => {
    expect(fundsFor(emptyPlan()).status).toBe('unknown')
    expect(fundsFor(emptyPlan()).balanceCents).toBeNull()
    expect(fundsFor(anchor(0))).toMatchObject({ status: 'ready', balanceCents: 0 })
  })
  it('counts only dated actual movements from the start of the selected day across cutoffs', () => {
    const plan = anchor()
    const ledger = {
      income: [{ id: 1, amount: 500, date: '2026-11-24' }, { id: 2, amount: 123.45, date: START, cutoffId: 99 }, { id: 3, amount: 99999, date: '2026-12-01' }],
      expenses: [expense(1, 123.46), expense(2, 10, '2026-11-24'), expense(3, 2, '2026-12-01')],
      savings: [{ id: 1, amount: 30, date: START, cutoffId: 42 }, { id: 2, amount: 90, date: '2026-12-01' }],
      expectedIncome: 1000000,
    }
    expect(fundsFor(plan, ledger)).toMatchObject({ status: 'ready', balanceCents: 96999, incomeCents: 12345, expenseCents: 12346, savingsCents: 3000, includedCount: 3 })
  })
  it('counts overdue and due bills once, keeps later bills separate, and floors daily room', () => {
    const plan = { ...anchor(), reserveCents: 10000, commitments: [
      planned('overdue', 10001, '2026-11-01'), planned('due', 20000, TARGET), planned('later', 90000, '2026-12-05'), planned('cancelled', 50000, TODAY, 'cancelled'),
    ] }
    expect(horizonFor(plan)).toMatchObject({ status: 'ready', days: 5, dueCents: 30001, laterCents: 90000, endBalanceCents: 69999, roomCents: 59999, dailyCents: 11999, shortfallCents: 0 })
    expect(horizonFor({ ...plan, anchor: { ...plan.anchor, cents: 30000 } })).toMatchObject({ roomCents: 0, dailyCents: 0, shortfallCents: 10001 })
  })
  it('reports a negative actual ledger estimate instead of hiding a cash deficit', () => {
    const plan = anchor(100)
    expect(fundsFor(plan, { expenses: [expense(1, 3)] }).balanceCents).toBe(-200)
    expect(horizonFor(plan, { expenses: [expense(1, 3)] })).toMatchObject({ roomCents: 0, shortfallCents: 200 })
  })
  it('blocks malformed actual records and payment methods that do not establish money movement', () => {
    expect(fundsFor(anchor(), { expenses: [expense(1, 250, TODAY, 'Credit Card')] })).toMatchObject({ status: 'review_movements', balanceCents: null })
    expect(fundsFor(anchor(), { expenses: [expense(1, 250, TODAY, 'Other')] }).status).toBe('review_movements')
    expect(fundsFor(anchor(), { income: [{ id: 1, date: 'invalid', amount: 100 }] }).status).toBe('review_movements')
    expect(fundsFor(anchor(), { expenses: [expense(1, 20), expense(1, 20)] }).status).toBe('review_movements')
  })
  it('blocks a forged credit-card count override even if the signature matches', () => {
    const ledger = { expenses: [expense(1, 25, TODAY, 'Credit Card')] }
    const movement = fundsFor(anchor(), ledger).movements[0]
    const plan = { ...anchor(), overrides: [{ key: movement.key, signature: movement.signature, effect: 'count' }] }
    expect(fundsFor(plan, ledger).status).toBe('review_movements')
  })
  it('compares a delayed possible receipt against an identical no-receipt scenario, including same-day costs first', () => {
    const plan = { ...anchor(10000), reserveCents: 2000, commitments: [planned('bill', 5000, '2026-12-01')] }
    const result = simulateHorizon({ plan, funds: fundsFor(plan), today: TODAY, targetDate: '2026-12-02', dailyCents: 2500, extraCents: 500, possibleIncomeCents: 10000, possibleIncomeDate: '2026-12-01' })
    expect(result.withoutReceipt).toMatchObject({ endingCents: -3000, firstCashShortfall: '2026-12-01', firstReserveBreach: '2026-12-01' })
    expect(result.withReceipt).toMatchObject({ endingCents: 7000, firstCashShortfall: '2026-12-01', firstReserveBreach: '2026-12-01' })
    expect(horizonFor(plan, {}, '2026-12-02').roomCents).toBe(3000)
  })
  it('does not forecast unconfirmed, mismatched, or reconfirmation amounts', () => {
    expect(horizonFor(emptyPlan()).roomCents).toBeNull()
    expect(fundsFor({ ...anchor(), requiresConfirmation: true }).status).toBe('reconfirm')
    expect(calculateFunds({ plan: anchor(), ledger: {}, today: TODAY, currency: 'USD' }).status).toBe('currency_mismatch')
  })
  it('validates exact cents, dates and unsupported plan versions', () => {
    expect(parseMoney('123.45')).toBe(12345)
    expect(parseMoney('0')).toBe(0)
    for (const invalid of ['-1', '1.005', '1e9', 'Infinity', '1000000001', '']) expect(() => parseMoney(invalid)).toThrow()
    expect(() => parseMoney('0', { positive: true })).toThrow()
    expect(horizonDays(TODAY, TODAY)).toBe(1)
    expect(() => horizonDays(TODAY, '2026-11-29')).toThrow()
    expect(() => horizonDays(TODAY, '2028-01-01')).toThrow()
    expect(() => validatePlan({ ...anchor(), version: 999 })).toThrow()
  })
})

describe('Persistent local Horizon', () => {
  beforeEach(async () => {
    await db.open()
    await clearDatabase()
    await seedDatabase()
  })
  afterEach(async () => {
    await clearDatabase()
    db.close()
  })
  const confirm = () => horizonService.confirmFunds({ amount: '1000', date: START }, TODAY)
  const addBill = (label = 'Rent', amount = '200', dueDate = TARGET) => horizonService.saveCommitment({ label, amount, dueDate })

  it('persists plan and cent-based activity independently of ordinary user settings and cutoff IDs', async () => {
    await confirm()
    await horizonService.setReserve('125.50')
    await db.income.add({ date: TODAY, amount: 200, cutoffId: 1 })
    await db.expenses.add(expense(1, 50))
    await updateSettings({ theme: 'dark' })
    expect((await horizonService.load(TODAY)).funds.balanceCents).toBe(115000)
    expect((await horizonService.load(TODAY)).plan.reserveCents).toBe(12550)
    expect(await db.expenses.get(1)).toMatchObject({ amount: 50, paymentMethod: 'Cash' })
    expect((await db.settings.get('user-settings')).theme).toBe('dark')
  })
  it('excludes a transfer without deleting it and invalidates its review when the amount changes', async () => {
    await confirm()
    await db.expenses.add(expense(1, 200, TODAY, 'Bank Transfer'))
    await horizonService.reviewMovement('expense:1', 'exclude', TODAY)
    expect((await horizonService.load(TODAY)).funds.balanceCents).toBe(100000)
    await db.expenses.update(1, { amount: 250 })
    expect((await horizonService.load(TODAY)).funds.status).toBe('review_movements')
    await horizonService.reviewMovement('expense:1', 'count', TODAY)
    expect((await horizonService.load(TODAY)).funds.balanceCents).toBe(75000)
  })
  it('requires explicit credit-card review, and rejects treating credit purchases as paid cash', async () => {
    await confirm()
    await db.expenses.add(expense(1, 200, TODAY, 'Credit Card'))
    await expect(horizonService.reviewMovement('expense:1', 'count', TODAY)).rejects.toThrow('credit card')
    await horizonService.reviewMovement('expense:1', 'exclude', TODAY)
    expect((await horizonService.load(TODAY)).funds.balanceCents).toBe(100000)
    const plan = await addBill()
    await expect(horizonService.linkPayment(plan.commitments[0].id, 'expense:1', TODAY)).rejects.toThrow()
  })
  it('links a single exact cash payment without counting the bill twice, blocks reuse and fails closed on edits', async () => {
    await confirm()
    const id = (await addBill()).commitments[0].id
    const second = (await addBill('Internet')).commitments[1].id
    await db.expenses.add(expense(1, 200))
    await db.expenses.add(expense(2, 100))
    await expect(horizonService.linkPayment(id, 'expense:2', TODAY)).rejects.toThrow()
    await horizonService.linkPayment(id, 'expense:1', TODAY)
    await expect(horizonService.linkPayment(second, 'expense:1', TODAY)).rejects.toThrow()
    let ctx = await horizonService.load(TODAY)
    expect(ctx.funds.balanceCents).toBe(70000)
    expect(calculateHorizon({ ...ctx, today: TODAY, targetDate: TARGET })).toMatchObject({ dueCents: 20000, roomCents: 50000 })
    await db.expenses.update(1, { amount: 201 })
    ctx = await horizonService.load(TODAY)
    expect(ctx.funds.paymentIssues).toHaveLength(1)
    expect(calculateHorizon({ ...ctx, today: TODAY, targetDate: TARGET }).status).toBe('review_payments')
    await horizonService.setCommitmentStatus(id, 'pending')
    await horizonService.setCommitmentStatus(second, 'cancelled')
    expect((await horizonService.load(TODAY)).funds.paymentIssues).toHaveLength(0)
  })
  it('allows an already-paid pre-anchor bill to be reconciled without subtracting again', async () => {
    await confirm()
    const id = (await addBill()).commitments[0].id
    await db.expenses.add(expense(1, 200, '2026-11-20'))
    await horizonService.linkPayment(id, 'expense:1', TODAY)
    const ctx = await horizonService.load(TODAY)
    expect(ctx.funds.balanceCents).toBe(100000)
    expect(calculateHorizon({ ...ctx, today: TODAY, targetDate: TARGET }).dueCents).toBe(0)
    await db.expenses.delete(1)
    expect((await horizonService.load(TODAY)).funds.paymentIssues).toHaveLength(1)
  })
  it('round trips a complete backup and invalidates mixed restores without discarding commitments', async () => {
    await confirm()
    const id = (await addBill()).commitments[0].id
    await db.expenses.add(expense(1, 200))
    await horizonService.linkPayment(id, 'expense:1', TODAY)
    const backup = await buildBackupData()
    expect(backup.stores.settings.some(r => r.id === HORIZON_PLAN_ID)).toBe(true)
    await clearDatabase()
    await importBackupData(backup)
    expect((await horizonService.load(TODAY)).funds).toMatchObject({ status: 'ready', balanceCents: 80000, paymentIssues: [] })
    await importBackupData(backup, { mode: 'selective', selectedStores: ['expenses'] })
    const ctx = await horizonService.load(TODAY)
    expect(ctx.funds.status).toBe('reconfirm')
    expect(ctx.plan.commitments[0].payment.needsReview).toBe(true)
    expect(ctx.plan.commitments[0].id).toBe(id)
    const old = { ...backup, stores: { settings: backup.stores.settings.filter(r => r.id !== HORIZON_PLAN_ID) } }
    await importBackupData(old, { mode: 'selective', selectedStores: ['settings'] })
    expect((await horizonService.load(TODAY)).plan.commitments[0].id).toBe(id)
    expect(() => validateBackupData({ ...backup, stores: { ...backup.stores, settings: [...backup.stores.settings, { ...emptyPlan(), version: 99 }] } })).toThrow()
  })
  it('requires renewed review of a previously excluded entry after a mixed restore', async () => {
    await confirm()
    await db.expenses.add(expense(1, 200, TODAY, 'Bank Transfer'))
    await horizonService.reviewMovement('expense:1', 'exclude', TODAY)
    const backup = await buildBackupData()
    await importBackupData(backup, { mode: 'selective', selectedStores: ['expenses'] })
    await confirm()
    expect((await horizonService.load(TODAY)).funds.status).toBe('review_movements')
    await horizonService.reviewMovement('expense:1', 'exclude', TODAY)
    expect((await horizonService.load(TODAY)).funds.balanceCents).toBe(100000)
  })
  it('invalidates money assumptions when switching currencies even if the original setting is restored', async () => {
    await confirm()
    await updateSettings({ currency: 'USD' })
    expect((await horizonService.load(TODAY)).funds.status).toBe('currency_mismatch')
    await expect(horizonService.setReserve('10')).rejects.toThrow()
    await updateSettings({ currency: 'PHP' })
    expect((await horizonService.load(TODAY)).funds.status).toBe('reconfirm')
  })
  it('does not modify ledger records with scenarios or accept future starting money', async () => {
    await expect(horizonService.confirmFunds({ amount: '1', date: TARGET }, TODAY)).rejects.toThrow()
    await confirm()
    const ctx = await horizonService.load(TODAY)
    simulateHorizon({ ...ctx, today: TODAY, targetDate: TARGET, possibleIncomeCents: 20000, possibleIncomeDate: TODAY })
    expect(await db.income.count()).toBe(0)
    expect(await db.expenses.count()).toBe(0)
    expect(await db.savings.count()).toBe(0)
  })
})
