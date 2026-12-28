import { db } from '@/lib/db/dexie.js'
import { DEFAULT_SETTINGS_ID } from '@/lib/db/schema.js'
import { isIsoDate, localDate, shiftDate } from '@/features/rhythm/services/rhythmModel.js'
import { buildMovements, calculateFunds, emptyPlan, HORIZON_PLAN_ID, MAX_HORIZON_DAYS, parseMoney, validatePlan } from './horizonModel.js'
import { expandSchedules, isStoppedOccurrence, normalizeRecurrence, occurrenceFor, parseOccurrenceId } from './recurrenceModel.js'

const tables = [db.settings, db.income, db.expenses, db.savings]

async function loadWithinTransaction() {
  const [settings, stored, income, expenses, savings] = await Promise.all([
    db.settings.get(DEFAULT_SETTINGS_ID), db.settings.get(HORIZON_PLAN_ID),
    db.income.toArray(), db.expenses.toArray(), db.savings.toArray(),
  ])
  const currency = settings?.currency === 'USD' ? 'USD' : 'PHP'
  const plan = stored ? validatePlan(stored) : emptyPlan(currency)
  return { plan, currency, ledger: { income, expenses, savings } }
}

async function mutate(fn) {
  return db.transaction('rw', tables, async () => {
    const ctx = await loadWithinTransaction()
    if (ctx.plan.currency !== ctx.currency) throw new Error('Use the plan currency in Settings before editing your Horizon plan.')
    const next = validatePlan(await fn(ctx))
    await db.settings.put(next)
    return next
  })
}

function findItem(plan, id, kind) {
  const key = kind === 'bill' ? 'commitments' : 'receipts'
  const stored = plan[key].find(c => c.id === id)
  if (stored) return stored
  const occurrence = parseOccurrenceId(id)
  const schedule = occurrence && plan.schedules.find(s => s.id === occurrence.scheduleId && s.kind === kind)
  const item = schedule && occurrenceFor(schedule, occurrence.dueDate)
  if (!item) throw new Error('Scheduled item not found.')
  return item
}

function replaceItem(plan, id, kind, fn) {
  const key = kind === 'bill' ? 'commitments' : 'receipts'
  const next = fn(findItem(plan, id, kind))
  const existing = plan[key].some(c => c.id === id)
  return { ...plan, [key]: existing ? plan[key].map(c => c.id === id ? next : c) : [...plan[key], next] }
}

function replaceCommitment(plan, id, fn) { return replaceItem(plan, id, 'bill', fn) }

function validateName(label, field = 'item') {
  const name = typeof label === 'string' ? label.trim() : ''
  if (!name || name.length > 80) throw new Error('Enter a name for your ' + field + ' (up to 80 characters).')
  return name
}

function linkMovement(plan, ledger, id, movementKey, today, kind) {
  const isBill = kind === 'bill'
  const movement = buildMovements(ledger, plan).find(m => m.key === movementKey)
  if (!movement?.valid || movement.kind !== (isBill ? 'expense' : 'income') || movement.effect !== 'count' || movement.date > today) {
    throw new Error(isBill ? 'Choose a recorded expense that actually moved money out.' : 'Choose a recorded income entry that actually moved money in.')
  }
  const rows = isBill ? plan.commitments : plan.receipts
  const settled = isBill ? 'paid' : 'received'
  if (rows.some(c => c.id !== id && c.status === settled && c.payment.key === movementKey)) {
    throw new Error(isBill ? 'This expense already pays another commitment.' : 'This income entry is already linked to another expected receipt.')
  }
  return replaceItem(plan, id, kind, c => {
    if (c.status === 'cancelled' || c.cents !== movement.cents) throw new Error('Choose an actual ' + (isBill ? 'payment' : 'receipt') + ' matching this amount.')
    return { ...c, status: settled, payment: { key: movementKey, signature: movement.signature, needsReview: false } }
  })
}

export const horizonService = {
  async load(today = localDate()) {
    return db.transaction('r', tables, async () => {
      const { plan, currency, ledger } = await loadWithinTransaction()
      return { plan, currency, funds: calculateFunds({ plan, ledger, today, currency }) }
    })
  },
  async confirmFunds({ amount, date }, today = localDate()) {
    if (!isIsoDate(date) || date > today) throw new Error('Choose today or an earlier starting date.')
    const cents = parseMoney(amount)
    return mutate(({ plan }) => ({
      ...plan, anchor: { date, cents, confirmedAt: new Date().toISOString() }, requiresConfirmation: false,
      // Movement reviews remain tied to exact ledger values, not the selected period.
    }))
  },
  async setReserve(amount) {
    const cents = parseMoney(amount)
    return mutate(({ plan }) => ({ ...plan, reserveCents: cents }))
  },
  async saveCommitment({ id = null, label, amount, dueDate }) {
    const name = validateName(label, 'commitment')
    if (!isIsoDate(dueDate)) throw new Error('Choose a valid due date.')
    const cents = parseMoney(amount, { positive: true })
    return mutate(({ plan }) => {
      const fields = { label: name, cents, dueDate }
      if (id !== null) return replaceCommitment(plan, id, c => {
        if (c.status !== 'pending') throw new Error('Reopen this commitment before editing it.')
        if (c.scheduleId && c.dueDate !== dueDate) throw new Error('A recurring bill date is fixed. Cancel this occurrence and add a replacement bill.')
        return { ...c, ...fields }
      })
      return { ...plan, commitments: [...plan.commitments, { id: globalThis.crypto.randomUUID(), ...fields, status: 'pending', payment: null }] }
    })
  },
  async setCommitmentStatus(id, status) {
    if (!['pending', 'cancelled'].includes(status)) throw new Error('Invalid commitment action.')
    return mutate(({ plan }) => replaceCommitment(plan, id, c => {
      if (status === 'pending' && isStoppedOccurrence(plan, c)) throw new Error('This future occurrence belongs to a stopped schedule. Add a new bill instead.')
      if (status === 'cancelled' && c.status !== 'pending' && !(c.status === 'paid' && isStoppedOccurrence(plan, c))) throw new Error('Only an unpaid commitment can be cancelled.')
      return { ...c, status, payment: null }
    }))
  },
  async linkPayment(id, expenseKey, today = localDate()) {
    return mutate(({ plan, ledger }) => linkMovement(plan, ledger, id, expenseKey, today, 'bill'))
  },
  async saveSchedule({ kind, label, amount, dueDate, frequency = 'once', interval, unit, endDate }, today = localDate()) {
    if (!['bill', 'income'].includes(kind)) throw new Error('Choose a bill or expected income.')
    const name = validateName(label)
    const cents = parseMoney(amount, { positive: true })
    if (!isIsoDate(today) || !isIsoDate(dueDate)) throw new Error('Choose a valid first date.')
    const recurrence = normalizeRecurrence({ frequency, interval, unit, endDate })
    if (kind === 'bill' && frequency === 'once') throw new Error('Use a one-time bill instead.')
    if (frequency !== 'once' && dueDate < today) throw new Error('Start recurring schedules today or later. Enter past obligations separately.')
    if (dueDate > shiftDate(today, MAX_HORIZON_DAYS - 1)) throw new Error('Choose a first date within the next 366 days.')
    return mutate(({ plan }) => {
      if (frequency === 'once') return { ...plan, receipts: [...plan.receipts, { id: globalThis.crypto.randomUUID(), label: name, cents, dueDate, status: 'expected', payment: null }] }
      const schedule = { id: globalThis.crypto.randomUUID(), kind, label: name, cents, firstDate: dueDate, ...recurrence }
      const next = validatePlan({ ...plan, schedules: [...plan.schedules, schedule] })
      expandSchedules(next, shiftDate(today, MAX_HORIZON_DAYS - 1))
      return next
    })
  },
  async stopSchedule(id, today = localDate()) {
    if (!isIsoDate(today)) throw new Error('Choose a valid date.')
    return mutate(({ plan }) => {
      const schedule = plan.schedules.find(s => s.id === id)
      if (!schedule || schedule.unit === 'once' || schedule.stopBefore) throw new Error('This repeating schedule is not active.')
      const stopBefore = shiftDate(today, 1)
      // Preserve every past or settled occurrence. Future open exceptions are
      // explicitly cancelled so stopping a plan cannot erase linked history.
      const cancel = (rows, pending) => rows.map(c => c.scheduleId === id && c.dueDate >= stopBefore && c.status === pending
        ? { ...c, status: 'cancelled', payment: null } : c)
      return {
        ...plan,
        schedules: plan.schedules.map(s => s.id === id ? { ...s, stopBefore } : s),
        commitments: cancel(plan.commitments, 'pending'),
        receipts: cancel(plan.receipts, 'expected'),
      }
    })
  },
  async saveReceipt({ id, label, amount }) {
    const name = validateName(label, 'receipt')
    const cents = parseMoney(amount, { positive: true })
    return mutate(({ plan }) => replaceItem(plan, id, 'income', c => {
      if (c.status !== 'expected') throw new Error('Reopen this receipt before editing it.')
      return { ...c, label: name, cents }
    }))
  },
  async setReceiptStatus(id, status) {
    if (!['expected', 'cancelled'].includes(status)) throw new Error('Invalid receipt action.')
    return mutate(({ plan }) => replaceItem(plan, id, 'income', c => {
      if (status === 'expected' && isStoppedOccurrence(plan, c)) throw new Error('This future occurrence belongs to a stopped schedule. Add a new expected receipt instead.')
      if (status === 'cancelled' && c.status !== 'expected' && !(c.status === 'received' && isStoppedOccurrence(plan, c))) throw new Error('Only an unreceived item can be cancelled.')
      return { ...c, status, payment: null }
    }))
  },
  async linkReceipt(id, incomeKey, today = localDate()) {
    return mutate(({ plan, ledger }) => linkMovement(plan, ledger, id, incomeKey, today, 'income'))
  },
  async reviewMovement(key, effect, today = localDate()) {
    if (!['count', 'exclude'].includes(effect)) throw new Error('Choose how this record affects your funds.')
    return mutate(({ plan, ledger }) => {
      const movement = buildMovements(ledger, plan).find(m => m.key === key)
      if (!movement?.valid || movement.date > today) throw new Error('This record must have a valid date and amount before review.')
      if (effect === 'count' && movement.kind === 'expense' && movement.paymentMethod === 'Credit Card') throw new Error('A credit card purchase is not a cash payment. Add its bill as a commitment instead.')
      return { ...plan, overrides: [...plan.overrides.filter(r => r.key !== key), { key, signature: movement.signature, effect }] }
    })
  },
}
