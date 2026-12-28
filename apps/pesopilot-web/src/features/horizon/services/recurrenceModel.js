import { isIsoDate, shiftDate } from '@/features/rhythm/services/rhythmModel.js'

export const MAX_SCHEDULES = 100
export const MAX_OCCURRENCES = 50000
const DAY_MS = 86400000
const PREFIX = 'repeat:'

export function occurrenceId(scheduleId, date) {
  return PREFIX + scheduleId + ':' + date
}

export function parseOccurrenceId(id) {
  const match = typeof id === 'string' && /^repeat:([a-zA-Z0-9_-]+):(\d{4}-\d{2}-\d{2})$/.exec(id)
  return match && isIsoDate(match[2]) ? { scheduleId: match[1], dueDate: match[2] } : null
}

export function validateSchedule(schedule, validCents) {
  if (!schedule || typeof schedule.id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(schedule.id) ||
      !['bill', 'income'].includes(schedule.kind) || typeof schedule.label !== 'string' || !schedule.label.trim() || schedule.label.length > 80 ||
      !validCents(schedule.cents) || schedule.cents === 0 || !isIsoDate(schedule.firstDate) ||
      !['once', 'day', 'week', 'month'].includes(schedule.unit) || !Number.isInteger(schedule.interval) ||
      schedule.interval < 1 || schedule.interval > 365 || (schedule.unit === 'once' && schedule.interval !== 1) ||
      (schedule.endDate !== null && (!isIsoDate(schedule.endDate) || schedule.endDate < schedule.firstDate)) ||
      (schedule.stopBefore !== null && (!isIsoDate(schedule.stopBefore) || schedule.unit === 'once'))) {
    throw new Error('Invalid recurring schedule.')
  }
  return schedule
}

// Preserve the original day of month. A January 31 schedule is February 28/29,
// then March 31, not March 28. Civil date math is independent of timezone/DST.
function monthDate(firstDate, months) {
  const start = new Date(firstDate + 'T00:00:00Z')
  const day = start.getUTCDate()
  start.setUTCDate(1)
  start.setUTCMonth(start.getUTCMonth() + months)
  if (start.getUTCFullYear() > 9999) return null
  const end = new Date(start)
  end.setUTCMonth(end.getUTCMonth() + 1, 0)
  start.setUTCDate(Math.min(day, end.getUTCDate()))
  return start.toISOString().slice(0, 10)
}

function dateAt(schedule, index) {
  if (schedule.unit === 'once') return index === 0 ? schedule.firstDate : null
  if (schedule.unit === 'month') return monthDate(schedule.firstDate, schedule.interval * index)
  const date = shiftDate(schedule.firstDate, index * schedule.interval * (schedule.unit === 'week' ? 7 : 1))
  return isIsoDate(date) ? date : null
}

export function isOccurrenceDate(schedule, date) {
  if (!isIsoDate(date) || date < schedule.firstDate || (schedule.endDate && date > schedule.endDate)) return false
  if (schedule.unit === 'once') return date === schedule.firstDate
  if (schedule.unit === 'month') {
    const months = (Number(date.slice(0, 4)) - Number(schedule.firstDate.slice(0, 4))) * 12 + Number(date.slice(5, 7)) - Number(schedule.firstDate.slice(5, 7))
    return months % schedule.interval === 0 && dateAt(schedule, months / schedule.interval) === date
  }
  const days = (Date.parse(date) - Date.parse(schedule.firstDate)) / DAY_MS
  return days % (schedule.interval * (schedule.unit === 'week' ? 7 : 1)) === 0
}

export function occurrenceFor(schedule, date) {
  if (!isOccurrenceDate(schedule, date) || (schedule.stopBefore && date >= schedule.stopBefore)) return null
  return {
    id: occurrenceId(schedule.id, date), scheduleId: schedule.id, label: schedule.label,
    cents: schedule.cents, dueDate: date, status: schedule.kind === 'bill' ? 'pending' : 'expected', payment: null,
  }
}

// Deterministic projection, no writes. Preserve all previously reconciled or
// cancelled occurrences even outside the planning window. Bound work rather
// than silently truncating overdue obligations or inflating spendable funds.
export function expandSchedules(plan, throughDate) {
  if (!isIsoDate(throughDate)) throw new Error('Choose a valid schedule window.')
  const commitments = new Map(plan.commitments.map(item => [item.id, item]))
  const receipts = new Map(plan.receipts.map(item => [item.id, item]))
  let count = commitments.size + receipts.size
  for (const schedule of plan.schedules) {
    for (let index = 0; ; index++) {
      const date = dateAt(schedule, index)
      if (!date || date > throughDate || (schedule.endDate && date > schedule.endDate) || (schedule.stopBefore && date >= schedule.stopBefore)) break
      const rows = schedule.kind === 'bill' ? commitments : receipts
      const id = occurrenceId(schedule.id, date)
      if (!rows.has(id)) {
        if (++count > MAX_OCCURRENCES) throw new Error('Too many scheduled occurrences. Review or shorten recurring schedules before forecasting.')
        rows.set(id, occurrenceFor(schedule, date))
      }
    }
  }
  return { commitments: [...commitments.values()], receipts: [...receipts.values()] }
}

export function isStoppedOccurrence(plan, item) {
  const schedule = plan.schedules.find(s => s.id === item.scheduleId)
  return Boolean(schedule?.stopBefore && item.dueDate >= schedule.stopBefore)
}

export function recurrenceLabel(schedule) {
  if (schedule.unit === 'once') return 'One time'
  if (schedule.interval === 1) return schedule.unit === 'day' ? 'Daily' : schedule.unit === 'week' ? 'Weekly' : 'Monthly'
  if (schedule.unit === 'week' && schedule.interval === 2) return 'Every two weeks'
  return 'Every ' + schedule.interval + ' ' + schedule.unit + 's'
}

export function normalizeRecurrence({ frequency, interval, unit, endDate }) {
  if (frequency === 'once') return { unit: 'once', interval: 1, endDate: null, stopBefore: null }
  if (!['weekly', 'fortnightly', 'monthly', 'custom'].includes(frequency)) throw new Error('Choose a repeat schedule.')
  const predefined = { weekly: ['week', 1], fortnightly: ['week', 2], monthly: ['month', 1] }
  const [repeatUnit, repeatInterval] = predefined[frequency] ?? [unit, Number(interval)]
  if (!['day', 'week', 'month'].includes(repeatUnit) || !Number.isInteger(repeatInterval) || repeatInterval < 1 || repeatInterval > 365) throw new Error('Enter a repeat interval from 1 to 365.')
  return { unit: repeatUnit, interval: repeatInterval, endDate: endDate || null, stopBefore: null }
}

export function scheduleReminders(funds, today) {
  const soon = shiftDate(today, 6)
  const classify = (rows, pendingStatus) => {
    const open = rows.filter(item => item.status === pendingStatus || item.paymentIssue)
    const overdue = open.filter(item => item.dueDate < today)
    const dueToday = open.filter(item => item.dueDate === today)
    const upcoming = open.filter(item => item.dueDate > today && item.dueDate <= soon)
    const items = [...overdue, ...dueToday, ...upcoming].sort((a, b) => a.dueDate.localeCompare(b.dueDate))
    return { overdue: overdue.length, today: dueToday.length, upcoming: upcoming.length, items }
  }
  return { bills: classify(funds.commitments, 'pending'), income: classify(funds.receipts ?? [], 'expected') }
}
