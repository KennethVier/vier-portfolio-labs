import { z } from 'zod'
import { localDate, shiftDate } from '../rhythm/services/rhythmModel'
import {
  calculateHorizon,
  defaultHorizonTarget,
} from '../horizon/services/horizonModel'
import {
  check,
  config,
  day,
  schedule,
  positive,
  suggest,
  sum,
  boards,
  events,
} from './engine'

const change = z.strictObject({
  date: day.optional(),
  skip: z.boolean().optional(),
  done: z.boolean().optional(),
  cents: z.number().int().positive().max(100000000000).optional(),
})
const stamp = z.iso.datetime()
const schema = z.strictObject({
  id: z.uuid(),
  version: z.literal(1),
  currency: z.enum(['PHP', 'USD']),
  config,
  status: z.enum(['Active', 'Paused', 'Completed', 'Archived']),
  edits: z.record(z.string(), change),
  created: stamp,
  updated: stamp,
  revision: z.number().int().nonnegative(),
  dismissed: day.optional(),
  Paused: stamp.optional(),
  Completed: stamp.optional(),
  Archived: stamp.optional(),
})
const linkSchema = z.strictObject({
  request: z.uuid(),
  saving: z.number().int().positive(),
  challenge: z.uuid(),
  slot: z.string(),
  created: stamp,
  event: z.string().optional(),
})
const sourceId = (id) =>
  /^[1-9]\d{0,15}$/.test(id) && Number.isSafeInteger(Number(id))
export function validatePlan(plan) {
  const p = schema.parse(plan),
    c = p.config,
    rows = schedule(c)
  const dynamic = events.includes(c.type)
  check(
    !p.config.native || !!p.config.reminder,
    'A device reminder needs a time.',
  )
  if (c.type === 'habit') {
    const dates = rows.map((r) => p.edits[r.id]?.date ?? r.date)
    check(
      new Set(dates).size === dates.length,
      'Choose a day without another check-in.',
    )
  }
  for (const [id, e] of Object.entries(p.edits)) {
    check(sourceId(id) && (dynamic || Number(id) <= rows.length))
    check(!e.date || (e.date >= c.start && !boards.includes(c.type)))
    check(
      !e.done ||
        (c.type === 'habit' &&
          !e.skip &&
          (e.date ?? rows[Number(id) - 1].date) <= localDate()),
      'A check-in needs an elapsed or current day.',
    )
    check(!e.cents || (!dynamic && c.type !== 'habit'))
  }
  check(
    sum(rows.map((r) => p.edits[r.id]?.cents ?? r.cents)) <= 100000000000,
    'Reduce the plan total.',
  )
  return p
}
export function eligible(r, p, today = localDate()) {
  try {
    return (
      !!r &&
      Number.isSafeInteger(r.id) &&
      r.id > 0 &&
      !r.goalId &&
      (!r.currency || r.currency === p.currency) &&
      typeof r.amount === 'number' &&
      positive(r.amount) > 0 &&
      day.safeParse(r.date).success &&
      r.date >= p.config.start &&
      r.date <= today
    )
  } catch {
    return false
  }
}
export function validateGrow({
  challenges = [],
  allocations = [],
  savings = [],
  income = [],
  expenses = [],
}) {
  const lengths = new Map()
  const plans = new Map(),
    records = new Map(savings.map((r) => [r.id, r])),
    seen = new Set()
  for (const p of challenges) {
    check(!plans.has(p.id))
    plans.set(p.id, validatePlan(p))
    lengths.set(p.id, schedule(p.config).length)
  }
  if (challenges.length)
    for (const list of [income, expenses, savings])
      check(
        new Set(list.map((r) => r.id)).size === list.length,
        'Duplicate ledger ID.',
      )
  for (const a of allocations) {
    linkSchema.parse(a)
    const p = plans.get(a.challenge)
    check(
      a.slot === 'extra' || p?.config.type !== 'habit',
      'No-spend check-ins cannot store money.',
    )
    check(
      p && eligible(records.get(a.saving), p),
      'Missing or invalid linked savings.',
    )
    const dynamic = events.includes(p.config.type)
    check(
      a.slot === 'extra' ||
        (sourceId(a.slot) && (dynamic || Number(a.slot) <= lengths.get(p.id))),
    )
    check(
      a.event ===
        (dynamic && a.slot !== 'extra' ? p.id + ':' + a.slot : undefined),
    )
    for (const key of [a.request, a.saving, a.event])
      if (key !== undefined) {
        check(!seen.has(key), 'Duplicate contribution link.')
        seen.add(key)
      }
  }
}
export function progress(p, ledger, today = localDate()) {
  const c = p.config,
    t = c.type,
    dynamic = events.includes(t),
    habit = t === 'habit'
  const records =
    ledger.recordMap ?? new Map(ledger.savings.map((r) => [r.id, r]))
  const amounts = new Map(),
    history = []
  for (const a of ledger.allocations)
    if (a.challenge === p.id) {
      const r = records.get(a.saving)
      if (!eligible(r, p, today)) continue
      const cents = positive(r.amount)
      amounts.set(a.slot, sum([amounts.get(a.slot) || 0, cents]))
      history.push({ ...r, slot: a.slot, cents })
    }
  history.sort((a, b) => b.date.localeCompare(a.date))
  const sources = t === 'income' ? ledger.income : ledger.expenses
  const original = dynamic
    ? sources
        .filter(
          (r) =>
            eligible(r, p, today) &&
            ledger.movements &&
            ledger.movements.get(
              (t === 'income' ? 'income' : 'expense') + ':' + r.id,
            ) === 'count',
        )
        .map((r) => ({
          id: String(r.id),
          date: r.date,
          cents: suggest(c, r.amount),
          label: r.source || r.merchant,
        }))
        .filter((r) => r.cents)
    : schedule(c)
  const rows = original.map((r) => {
    const edit = p.edits[r.id] || {},
      paid = amounts.get(r.id) || 0,
      date = edit.date || r.date,
      cents = edit.cents ?? r.cents
    const complete = habit ? !!edit.done : paid >= cents
    const resolved = complete || edit.skip || (dynamic && paid > 0)
    const state = complete
      ? habit
        ? 'Checked'
        : 'Funded'
      : edit.skip
        ? 'Skipped'
        : dynamic && paid
          ? 'Recorded'
          : paid
            ? 'Partial'
            : p.status === 'Paused'
              ? 'Paused'
              : (date || c.start) > today
                ? 'Upcoming'
                : 'Available'
    return {
      ...r,
      date,
      original: r.date,
      cents,
      paid,
      state,
      complete,
      resolved,
      remaining: resolved ? 0 : cents - paid,
    }
  })
  const total = sum(history.map((r) => r.cents)),
    goal = dynamic ? 0 : sum(rows.map((r) => r.cents))
  // Preserve the full step balance. Extras reduce the suggestion only.
  const capped = goal > 0 && !boards.includes(t)
  const outstanding = capped ? Math.max(0, goal - total) : null
  for (const r of rows) {
    r.unfunded = r.remaining
    if (capped) r.remaining = Math.min(r.remaining, outstanding)
  }
  const done = rows.filter((r) => r.complete).length
  const open = rows
    .filter((r) => !r.resolved)
    .sort(
      (a, b) =>
        (a.date || '').localeCompare(b.date || '') || a.remaining - b.remaining,
    )
  const next =
    open.find((r) => r.date === today) ||
    (habit && open.filter((r) => r.date < today).at(-1)) ||
    open.find((r) => !r.date || r.date > today) ||
    open.at(-1)
  const days = new Set(history.map((r) => r.date))
  let streak = 0
  while (days.has(shiftDate(today, -streak))) streak++
  const lines = []
  if (t === 'bingo')
    for (let i = 0; i < c.size; i++) {
      const indexes = Array.from({ length: c.size }, (_, j) => j)
      if (indexes.every((j) => rows[i * c.size + j].complete))
        lines.push('Row ' + (i + 1))
      if (indexes.every((j) => rows[j * c.size + i].complete))
        lines.push('Column ' + (i + 1))
    }
  const reached =
    habit || boards.includes(t) ? done === rows.length : !!goal && total >= goal
  const ratio = habit
    ? done / rows.length
    : boards.includes(t)
      ? sum(rows.map((r) => Math.min(r.paid, r.cents))) / goal
      : goal
        ? Math.min(1, total / goal)
        : Math.min(0.99, days.size / 30)
  const stage = reached
    ? 'Completed'
    : ratio >= 0.75
      ? 'Flourishing'
      : ratio >= 0.25
        ? 'Growing'
        : ratio
          ? 'Sprout'
          : 'Seed'
  const achievements = [
    history.length && 'First contribution',
    ...[100, 500, 1000].map((n) => total >= n * 100 && p.currency + ' ' + n),
    ...[25, 50, 75, 100].map(
      (n) => goal && total * 100 >= goal * n && n + '% of target',
    ),
    ...[7, 30].map((n) => days.size >= n && n + ' saving days'),
    ...lines,
    reached && 'Challenge completed',
  ].filter(Boolean)
  return {
    ...p,
    rows,
    history,
    total,
    outstanding,
    goal,
    done,
    next,
    open,
    days: days.size,
    month: [...days].filter((d) => d.startsWith(today.slice(0, 7))).length,
    streak,
    stage,
    ratio,
    achievements,
    reached,
    active: p.status === 'Active' && !reached,
    summary: reached
      ? habit
        ? 'Check-ins completed'
        : 'Goal reached'
      : p.status === 'Completed'
        ? 'Finished by you'
        : !dynamic && !open.length
          ? 'All steps resolved'
          : '',
    average: history.length ? Math.round(total / history.length) : 0,
  }
}
export function guidance(plans, ctx, period, today) {
  const targetDate = defaultHorizonTarget(today, period)
  const combined = sum(
    plans
      .filter(
        (p) =>
          p.active &&
          p.currency === ctx?.currency &&
          p.config.start <= targetDate,
      )
      .map((p) =>
        Math.min(
          p.outstanding ?? Number.MAX_SAFE_INTEGER,
          sum(
            p.open
              .filter((r) =>
                r.date ? r.date >= today && r.date <= targetDate : r === p.next,
              )
              .map((r) => r.remaining),
          ),
        ),
      ),
  )
  if (!ctx) return { status: 'Unknown', combined, targetDate }
  const { funds, plan } = ctx
  const h = calculateHorizon({ funds, plan, targetDate, today })
  const review = funds.paymentIssues.length || funds.receiptIssues.length
  const status = review
    ? 'Reconciliation needed'
    : h.status === 'unknown'
      ? 'Horizon not configured'
      : h.status !== 'ready'
        ? 'Check Horizon records'
        : h.shortfallCents
          ? 'Shortfall'
          : !h.roomCents || combined > h.roomCents
            ? 'Limited room'
            : 'Within estimated room'
  return { status, combined, targetDate, room: review ? null : h.roomCents }
}
export function reminder(plans, today, time) {
  if (plans.some((p) => p.dismissed === today)) return undefined
  return plans.find(
    (p) =>
      p.active &&
      p.dismissed !== today &&
      p.config.start <= today &&
      p.config.reminder &&
      time >= p.config.reminder &&
      p.open.length &&
      (p.config.cadence === 'Daily' ||
        (p.config.cadence === 'Mondays'
          ? new Date(today).getUTCDay() === 1
          : p.open.some((r) => r.date === today || !r.date))),
  )
}
