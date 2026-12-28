import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/lib/db/dexie.js'
import { clearDatabase } from '@/lib/db/devTools.js'
import { seedDatabase } from '@/lib/db/seed.js'
import { cutoffService } from '@/features/salary-cutoff/services/cutoffService.js'
import { cutoffWorkflowReminderService } from '@/features/salary-cutoff/services/cutoffWorkflowReminderService.js'
import { cashflowService } from '@/features/cashflow/services/cashflowService.js'
import { budgetShockService } from '@/features/budget-shock/services/budgetShockService.js'
import { incomeService } from '@/features/income/services/incomeService.js'
import { expenseService } from '@/features/expenses/services/expenseService.js'
import { savingsService } from '@/features/savings/services/savingsService.js'
import { reportService } from '@/features/reports/services/reportService.js'
import { REPORT_SCOPES } from '@/features/reports/utils/reportTransforms.js'
import { buildBackupData, importBackupData } from '@/features/settings/services/settingsService.js'
import { calendarEndDate, isIsoDate, localDate, monthlyActivityScope, summarizeRecordedActivity } from './rhythmModel.js'
import { buildRhythmPeriod, rhythmService } from './rhythmService.js'

const TODAY = '2026-11-30'
const calendar = { mode: 'calendar', cadence: 'weekly', startDate: TODAY }
const flexible = { mode: 'flexible', startDate: TODAY, endDate: '2026-12-10' }

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date(2026, 10, 30, 12))
  await db.open()
  await clearDatabase()
  await seedDatabase()
})
afterEach(async () => {
  await clearDatabase()
  db.close()
  vi.useRealTimers()
})

describe('Rhythm planning', () => {
  it('uses local civil dates and clamps calendar month ends including leap years', () => {
    expect(localDate()).toBe(TODAY)
    expect(calendarEndDate('2024-02-03', 'monthly')).toBe('2024-02-29')
    expect(calendarEndDate('2026-02-28', 'monthly')).toBe('2026-02-28')
    expect(calendarEndDate('2026-12-29', 'weekly')).toBe('2027-01-04')
    expect(calendarEndDate('2026-12-29', 'fortnightly')).toBe('2027-01-11')
    expect(isIsoDate('2026-02-30')).toBe(false)
    expect(monthlyActivityScope(TODAY)).toMatchObject({ startDate: '2026-11-01', endDate: TODAY })
  })
  it('preserves the original monthly and semi-monthly generator for payday plans', () => {
    expect(buildRhythmPeriod({ mode: 'payday', cadence: 'monthly', startDate: TODAY, payday1: 31 }, TODAY)).toMatchObject({
      type: 'monthly', startDate: TODAY, endDate: '2026-12-30', expectedIncome: 0,
    })
    expect(buildRhythmPeriod({ mode: 'payday', cadence: 'twice_monthly', startDate: TODAY, payday1: 15, payday2: 30 }, TODAY)).toMatchObject({
      type: 'semi_monthly', startDate: TODAY, endDate: '2026-12-14',
    })
    expect(() => buildRhythmPeriod({ mode: 'payday', cadence: 'twice_monthly', startDate: TODAY, payday1: 30, payday2: 15 }, TODAY)).toThrow()
    expect(() => buildRhythmPeriod({ mode: 'payday', cadence: 'monthly', startDate: '2026-12-01', payday1: 15 }, TODAY)).toThrow()
  })
  it('rejects malformed or backdated review dates and invalid cadence', () => {
    expect(() => buildRhythmPeriod({ ...flexible, endDate: '2026-11-29' }, TODAY)).toThrow()
    expect(() => buildRhythmPeriod({ ...flexible, endDate: '2026-12-32' }, TODAY)).toThrow()
    expect(() => buildRhythmPeriod({ ...flexible, startDate: '2026-11-29' }, TODAY)).toThrow()
    expect(() => buildRhythmPeriod({ ...calendar, cadence: 'daily' }, TODAY)).toThrow()
  })
  it('persists a calendar period, closes it, and activates its contiguous next period without salary fields', async () => {
    const period = await rhythmService.createPeriod(calendar, TODAY)
    expect(period).toMatchObject({ type: 'custom', rhythmMode: 'calendar', rhythmCadence: 'weekly', expectedIncome: 0, payday1: null, endDate: '2026-12-06' })
    expect((await cutoffService.findCurrentCutoff(TODAY)).id).toBe(period.id)
    const next = await cutoffService.createNextCutoff(period.id)
    expect(next).toMatchObject({ rhythmMode: 'calendar', rhythmCadence: 'weekly', startDate: '2026-12-07', endDate: '2026-12-13' })
    expect((await cutoffService.findCurrentCutoff('2026-12-07')).id).toBe(next.id)
    expect((await db.salary_cutoffs.get(period.id)).status).toBe('closed')
    expect(await db.salary_cutoffs.count()).toBe(2)
  })
  it('keeps existing periods and transactions, with atomic overlap rejection', async () => {
    const results = await Promise.allSettled([rhythmService.createPeriod(calendar, TODAY), rhythmService.createPeriod(flexible, TODAY)])
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1)
    const [period] = await db.salary_cutoffs.toArray()
    const recordId = await db.expenses.add({ amount: 123, date: TODAY, cutoffId: period.id })
    const before = await db.expenses.get(recordId)
    await expect(cutoffService.updateCutoff(period.id, { ...period, endDate: '2026-12-31' })).rejects.toThrow('Keep this period intact')
    await rhythmService.chooseFreeFlow()
    expect(await db.expenses.get(recordId)).toEqual(before)
    expect(await db.salary_cutoffs.get(period.id)).toEqual(period)
  })
  it('cancels only unused future periods', async () => {
    const period = await rhythmService.createPeriod({ ...calendar, startDate: '2026-12-01' }, TODAY)
    await db.income.add({ cutoffId: String(period.id), date: '2026-12-01', amount: 100 })
    await expect(rhythmService.cancelUpcomingPeriod(period.id, TODAY)).rejects.toThrow('linked records')
    expect(await db.salary_cutoffs.get(period.id)).toBeDefined()
    const empty = await rhythmService.createPeriod({ ...calendar, startDate: '2026-12-10' }, TODAY)
    await rhythmService.cancelUpcomingPeriod(empty.id, TODAY)
    expect(await db.salary_cutoffs.get(empty.id)).toBeUndefined()
    await expect(rhythmService.cancelUpcomingPeriod(period.id, '2026-12-01')).rejects.toThrow('not started')
  })
  it('retains IDs, backups and history when introducing a new schedule', async () => {
    const legacy = await cutoffService.createCutoff({ name: 'Old salary', type: 'custom', startDate: '2026-11-01', endDate: '2026-11-15', expectedIncome: 5000, status: 'closed' })
    await db.income.add({ cutoffId: legacy.id, date: '2026-11-05', amount: 5000 })
    const before = await db.salary_cutoffs.get(legacy.id)
    const period = await rhythmService.createPeriod(flexible, TODAY)
    await rhythmService.chooseFreeFlow()
    const backup = await buildBackupData()
    expect(backup.app).toBe('PesoPilot')
    expect(backup.version).toBe(1)
    await importBackupData(backup)
    expect(await db.salary_cutoffs.get(legacy.id)).toEqual(before)
    expect(await db.salary_cutoffs.get(period.id)).toMatchObject({ rhythmMode: 'flexible' })
    expect((await db.income.toArray())[0].cutoffId).toBe(legacy.id)
  })
})

describe('Recorded activity, not assumed cash', () => {
  it('counts unassigned and assigned records by inclusive date, excluding future and old dates', () => {
    const activity = summarizeRecordedActivity({ today: TODAY, income: [{ amount: 100.01, date: TODAY }], expenses: [
      { amount: 10.05, date: TODAY, cutoffId: null },
      { amount: 0.1, date: '2026-11-01', cutoffId: 99 },
      { amount: 99, date: '2026-10-31' },
      { amount: 999, date: '2026-12-01' },
    ], savings: [{ amount: 50, date: TODAY }] })
    expect(activity).toEqual({ startDate: '2026-11-01', endDate: TODAY, income: { total: 100.01, count: 1 }, expenses: { total: 10.15, count: 2 }, savings: { total: 50, count: 1 } })
    expect(activity).not.toHaveProperty('remainingCash')
  })
  it('supports no-income and no-period tracking in all ledgers and current reports', async () => {
    await rhythmService.chooseFreeFlow()
    await db.income.add({ amount: 50, source: 'Gift', date: TODAY })
    await db.expenses.add({ amount: 100, categoryId: 'food', date: TODAY })
    await db.savings.add({ amount: 25, source: 'Emergency Fund', date: TODAY })
    await db.expenses.add({ amount: 900, categoryId: 'food', date: '2026-12-01' })
    expect(await db.salary_cutoffs.count()).toBe(0)
    expect(await incomeService.loadIncomeKpis()).toMatchObject({ totalIncome: 50, currentCutoffId: null })
    expect(await expenseService.loadExpenseKpis()).toMatchObject({ totalExpenses: 100, currentCutoffId: null })
    expect(await savingsService.loadSavingsKpis()).toMatchObject({ totalSavings: 25, currentCutoffId: null })
    expect((await reportService.loadReports({ scope: REPORT_SCOPES.currentCutoff })).kpis).toMatchObject({ totalIncome: 50, totalExpenses: 100, totalSavings: 25 })
    expect(await cutoffWorkflowReminderService.loadReminders()).toEqual([])
  })
  it('does not fabricate forecasts, missing salary warnings or budget shock risk for independent periods', async () => {
    const period = await rhythmService.createPeriod(flexible, TODAY)
    await db.expenses.add({ amount: 500, date: TODAY, cutoffId: null })
    expect((await rhythmService.loadActivity(period, TODAY)).expenses.total).toBe(500)
    expect((await cashflowService.calculateForecastForCutoff(period.id, TODAY)).forecast).toBeNull()
    expect((await cashflowService.calculateCashflowForCutoff(period.id)).cashflow).toBeNull()
    expect((await cashflowService.calculateCashflowAndForecastForCutoff(period.id, TODAY)).forecast).toBeNull()
    expect((await budgetShockService.getCurrentBudgetShock(TODAY)).risk).toBeNull()
    expect(await db.budget_shock_alerts.count()).toBe(0)
    expect(await cutoffWorkflowReminderService.loadReminders()).toEqual([])
    const report = await reportService.loadReports({ scope: REPORT_SCOPES.specificCutoff, selectedCutoffId: period.id })
    expect(report.kpis.totalExpenses).toBe(500)
    expect(report.datasets.cutoffComparison[0]).toMatchObject({ expectedIncome: null, remainingCash: null, totalExpenses: 500 })
    expect(report.summary).toBeNull()
  })
})
