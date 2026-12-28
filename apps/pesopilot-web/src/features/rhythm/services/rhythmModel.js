// Rhythm is a planning preference, not an income source or account balance.
export const RHYTHMS = [
  { id: 'payday', title: 'Around paydays', icon: 'payments', name: 'Payday rhythm', description: 'Plan from one regular payment to the next.', example: 'Salary, regular allowance or pension' },
  { id: 'calendar', title: 'Every week or month', icon: 'calendar_month', name: 'Calendar rhythm', description: 'Review your money on a regular schedule, even without income.', example: 'Weekly, every two weeks or monthly' },
  { id: 'flexible', title: 'Until a date I choose', icon: 'flag', name: 'Flexible rhythm', description: 'Choose a date to review your spending. No next payday needed.', example: 'A trip, project, or irregular income' },
  { id: 'free_flow', title: 'Just track my money', icon: 'waves', name: 'Free flow', description: 'Record money in, spending and savings without setting a deadline.', example: 'Start anywhere, with or without income' },
]

export const CALENDAR_CADENCES = [
  { value: 'weekly', label: 'Every week' },
  { value: 'fortnightly', label: 'Every two weeks' },
  { value: 'monthly', label: 'Every calendar month' },
]

export function localDate(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}

export function isIsoDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export function shiftDate(value, days) {
  if (!isIsoDate(value)) throw new Error('Choose a valid date.')
  const date = new Date(value + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export function calendarEndDate(startDate, cadence) {
  if (!isIsoDate(startDate)) throw new Error('Choose a valid start date.')
  if (cadence === 'weekly') return shiftDate(startDate, 6)
  if (cadence === 'fortnightly') return shiftDate(startDate, 13)
  if (cadence === 'monthly') {
    const date = new Date(startDate + 'T00:00:00Z')
    date.setUTCMonth(date.getUTCMonth() + 1, 0)
    return date.toISOString().slice(0, 10)
  }
  throw new Error('Choose a review schedule.')
}

export function isIndependentRhythm(period) {
  return period?.rhythmMode === 'calendar' || period?.rhythmMode === 'flexible'
}

export function getRhythmName(period) {
  if (!period) return 'Free flow'
  if (isIndependentRhythm(period)) return RHYTHMS.find(({ id }) => id === period.rhythmMode).name
  return ['monthly', 'semi_monthly'].includes(period.type) ? 'Payday rhythm' : 'Existing review period'
}

export function monthlyActivityScope(today = localDate()) {
  return { rhythmMode: 'calendar', startDate: today.slice(0, 7) + '-01', endDate: today }
}

// The new experience counts dated records, including previously unassigned ones,
// exactly once per ledger. Never equate net recorded movement with cash on hand.
export function summarizeRecordedActivity({ period = null, today = localDate(), income = [], expenses = [], savings = [] } = {}) {
  if (!isIsoDate(today)) throw new Error('Invalid summary date.')
  const startDate = period?.startDate ?? today.slice(0, 7) + '-01'
  const endDate = period?.endDate && period.endDate < today ? period.endDate : today
  const summarize = (records) => {
    const selected = records.filter(({ date, amount }) => isIsoDate(date) && date >= startDate && date <= endDate && Number.isFinite(amount) && amount >= 0)
    return { total: selected.reduce((sum, record) => sum + Math.round(record.amount * 100), 0) / 100, count: selected.length }
  }
  return {
    startDate,
    endDate,
    income: summarize(income),
    expenses: summarize(expenses),
    savings: summarize(savings),
  }
}
