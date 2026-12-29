import { z } from 'zod'
import { db } from '@/lib/db/dexie'
import { DEFAULT_SETTINGS_ID } from '@/lib/db/schema'
import { savingsService } from '../savings/services/savingsService'
import { cutoffService } from '../salary-cutoff/services/cutoffService'
import { horizonService } from '../horizon/services/horizonService'
import { localDate } from '../rhythm/services/rhythmModel'
import { events, check, positive } from './engine'
import { eligible, progress, validatePlan, guidance } from './model'

const now = () => new Date().toISOString()
async function currency() {
  return (await db.settings.get(DEFAULT_SETTINGS_ID))?.currency === 'USD'
    ? 'USD'
    : 'PHP'
}
export function start(config, id = crypto.randomUUID()) {
  return db.transaction('rw', db.challenges, db.settings, async () => {
    const p = validatePlan({
      id,
      config,
      version: 1,
      status: 'Active',
      currency: await currency(),
      created: now(),
      updated: now(),
      revision: 0,
      edits: {},
    })
    await db.challenges.add(p)
    return p
  })
}
async function ledger(today) {
  const [income, expenses, savings, allocations, ctx] = await Promise.all([
    db.income.toArray(),
    db.expenses.toArray(),
    db.savings.toArray(),
    db.allocations.toArray(),
    horizonService.load(today).catch(() => null),
  ])
  return {
    income,
    expenses,
    savings,
    allocations,
    ctx,
    recordMap: new Map(savings.map((r) => [r.id, r])),
    movements:
      ctx && new Map(ctx.funds.movements.map((r) => [r.key, r.effect])),
  }
}
const tables = [
  db.challenges,
  db.allocations,
  db.income,
  db.expenses,
  db.savings,
  db.settings,
  db.salary_cutoffs,
]
export async function snapshot() {
  const today = localDate()
  return db.transaction('r', tables, async () => {
    const period = await cutoffService.readCurrentCutoff(today)
    const data = await ledger(today)
    const plans = (await db.challenges.toArray())
      .sort((a, b) => b.created.localeCompare(a.created))
      .map((p) => progress(p, data, today))
    const linked = new Set(data.allocations.map((a) => a.saving))
    const active = plans.filter((p) => p.active)
    return {
      plans,
      active,
      period,
      today,
      currency: await currency(),
      guide: guidance(plans, data.ctx, period, today),
      free: data.savings.filter((r) => !linked.has(r.id)),
      hasIncome: data.income.some((r) => r.date <= today),
    }
  })
}
async function current(view) {
  const p = await db.challenges.get(view.id)
  check(
    p && p.revision === view.revision,
    'Your plan changed. Reopen it to continue.',
  )
  return p
}
export function revise(view, fields) {
  return db.transaction('rw', tables, async () => {
    const p = await current(view)
    const {
      name,
      purpose,
      notes,
      cadence,
      reminder,
      status,
      dismissed,
      slot,
      edit,
    } = fields
    const stamp = now()
    if (status) {
      check(
        (['Active', 'Paused'].includes(p.status) &&
          ['Active', 'Paused', 'Completed', 'Archived'].includes(status)) ||
          (p.status === 'Completed' && status === 'Archived'),
      )
      p.status = status
      if (status !== 'Active') p[status] = stamp
    }
    if (typeof fields.native === 'boolean') p.config.native = fields.native
    if (dismissed) p.dismissed = dismissed
    if (name !== undefined)
      Object.assign(p.config, { name, purpose, notes, cadence, reminder })
    if (!p.config.reminder) p.config.native = false
    if (slot) {
      const row = progress(p, await ledger(localDate())).rows.find(
        (r) => r.id === slot,
      )
      check(
        p.status === 'Active' && row && !row.complete,
        'Choose an open step.',
      )
      if (edit.done) check(row.date <= localDate() && !row.resolved)
      if (edit.date || edit.cents)
        check(
          !row.resolved &&
            !row.paid &&
            (!edit.cents || row.date > localDate() || !row.date),
          'Choose an unfunded future step.',
        )
      p.edits[slot] = { ...p.edits[slot], ...edit }
    }
    await db.challenges.put(
      validatePlan({ ...p, revision: p.revision + 1, updated: stamp }),
    )
  })
}
export function record(view, { request, slot, existing, amount, date, note }) {
  return db.transaction('rw', tables, async () => {
    check(
      existing === undefined ||
        (Number.isSafeInteger(existing) && existing >= 0),
      'Invalid savings record.',
    )
    const prior = await db.allocations.get(request)
    if (prior) {
      check(prior.challenge === view.id && prior.slot === slot)
      return prior.saving
    }
    const p = await current(view),
      today = localDate()
    check(
      p.status === 'Active' && p.currency === (await currency()),
      'Check the challenge status and Settings currency.',
    )
    const data = await ledger(today),
      state = progress(p, data, today)
    const row = state.open.find((r) => r.id === slot)
    check(
      !state.reached &&
        (slot === 'extra' || (row && p.config.type !== 'habit')),
      'This step is no longer available.',
    )
    if (row && view.rows)
      check(
        view.rows.find((r) => r.id === slot)?.remaining === row.remaining,
        'The source changed. Review the updated suggestion.',
      )
    const event = slot !== 'extra' && events.includes(p.config.type)
    if (event)
      check(
        view.rows?.find((r) => r.id === slot)?.original === row.original,
        'Review the recorded source date before saving.',
      )
    check(z.uuid().safeParse(request).success)
    check(!note || (typeof note === 'string' && note.length <= 500))
    const saving = existing
      ? data.recordMap.get(existing)
      : await savingsService.createSavings({
          amount: positive(amount) / 100,
          date,
          note,
          source: 'General Savings',
        })
    check(
      eligible(saving, p, today),
      'Choose an actual savings record between the start and today.',
    )
    if (event)
      check(
        saving.date >= row.original,
        'Choose savings from the source date or later.',
      )
    await db.allocations.add({
      request,
      challenge: p.id,
      saving: saving.id,
      slot,
      created: now(),
      ...(event ? { event: p.id + ':' + slot } : {}),
    })
    await db.challenges.update(p.id, {
      revision: p.revision + 1,
      updated: now(),
    })
    return saving.id
  })
}
