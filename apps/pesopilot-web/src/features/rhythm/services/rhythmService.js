import { db } from '@/lib/db/dexie.js'
import { cutoffService } from '@/features/salary-cutoff/services/cutoffService.js'
import { generateSalaryCutoffCycle } from '@/features/salary-cutoff/services/cutoffCycle.js'
import { updateSettings } from '@/features/settings/services/settingsService.js'

import { calendarEndDate, isIsoDate, localDate, RHYTHMS, shiftDate, summarizeRecordedActivity } from './rhythmModel.js'

export function buildRhythmPeriod({ mode, cadence, startDate, endDate, payday1, payday2, expectedIncome = 0 }, today = localDate()) {
  if (!isIsoDate(startDate) || startDate < today) throw new Error('Choose a start date today or later. Existing records stay unchanged.')
  if (mode === 'payday') {
    const type = cadence === 'twice_monthly' ? 'semi_monthly' : 'monthly'
    if (!['monthly', 'twice_monthly'].includes(cadence)) throw new Error('Choose a payment schedule.')
    if (!Number.isInteger(Number(payday1)) || Number(payday1) < 1 || Number(payday1) > 31 ||
      (type === 'semi_monthly' && (!Number.isInteger(Number(payday2)) || Number(payday2) <= Number(payday1) || Number(payday2) > 31))) {
      throw new Error('Enter valid payment days in order (1–31).')
    }
    const dates = generateSalaryCutoffCycle({ type, payday1: Number(payday1), payday2: Number(payday2), referenceDate: startDate })
    // A future start selected by the user cannot silently backdate into another period.
    if (startDate > today && dates.startDate !== startDate) {
      throw new Error('Choose a start date that falls on your next payment day.')
    }
    return { ...dates, name: 'Payday rhythm · ' + dates.startDate, type, payday1, payday2, referenceDate: startDate, expectedIncome, status: 'planned' }
  }
  if (!['calendar', 'flexible'].includes(mode)) throw new Error('Choose a planning style.')
  const lastDate = mode === 'calendar' ? calendarEndDate(startDate, cadence) : endDate
  if (!isIsoDate(lastDate) || lastDate < startDate) throw new Error('Choose a review date on or after your start date.')
  return {
    name: RHYTHMS.find(({ id }) => id === mode).name + ' · ' + startDate,
    type: 'custom',
    rhythmMode: mode,
    ...(mode === 'calendar' ? { rhythmCadence: cadence } : {}),
    startDate,
    endDate: lastDate,
    expectedIncome: 0, // compatibility field only; not a forecast or a claim of zero income
    status: 'planned',
  }
}

export const rhythmService = {
  async createPeriod(values, today = localDate()) {
    const payload = buildRhythmPeriod(values, today)
    // Guard the overlap check and insert as one write transaction, even from two tabs.
    return db.transaction('rw', db.salary_cutoffs, () => cutoffService.createCutoff(payload))
  },
  async cancelUpcomingPeriod(id, today = localDate()) {
    const linkedTables = [db.income, db.expenses, db.savings, db.budgets, db.ai_insights, db.cashflow_snapshots, db.budget_shock_alerts]
    return db.transaction('rw', [db.salary_cutoffs, ...linkedTables], async () => {
      const period = await db.salary_cutoffs.get(id)
      if (!period || period.status !== 'planned' || period.startDate <= today) throw new Error('Only periods that have not started can be cancelled.')
      for (const table of linkedTables) {
        // Check numeric and legacy string references without changing them.
        if (await table.filter((record) => String(record.cutoffId) === String(id)).count()) throw new Error('This period has linked records. Keep it to protect your history.')
      }
      await db.salary_cutoffs.delete(id)
    })
  },
  async chooseFreeFlow() {
    return updateSettings({ rhythmPreference: 'free_flow' })
  },
  async loadActivity(period = null, today = localDate()) {
    const [income, expenses, savings] = await Promise.all([db.income.toArray(), db.expenses.toArray(), db.savings.toArray()])
    return summarizeRecordedActivity({ period, today, income, expenses, savings })
  },
  nextStartDate(period, today = localDate()) {
    return period && period.endDate >= today ? shiftDate(period.endDate, 1) : today
  },
}
