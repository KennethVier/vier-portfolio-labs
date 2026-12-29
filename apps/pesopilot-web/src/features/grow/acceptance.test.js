import { beforeEach, it, expect, vi } from 'vitest'
import { db } from '@/lib/db/dexie'
import { clearDatabase } from '@/lib/db/devTools'
import { defaults, schedule, preview, suggest } from './engine'
import { start, snapshot, record, revise } from './service'
import { reminder } from './model'
import { upcoming, reconcile } from './notifications'
import { localDate, shiftDate } from '../rhythm/services/rhythmModel'
import { horizonService } from '../horizon/services/horizonService'
import { reportService } from '../reports/services/reportService'
import { insightService } from '../insights/services/insightService'
import { savingsService } from '../savings/services/savingsService'
import {
  buildBackupData,
  importBackupData,
} from '../settings/services/settingsService'
const today = localDate(),
  tomorrow = shiftDate(today, 1)
const read = async (p) => (await snapshot()).plans.find((x) => x.id === p.id)
const req = (amount = '1', slot = '1') => ({
  slot,
  amount,
  date: today,
  request: crypto.randomUUID(),
})
beforeEach(async () => {
  await db.open()
  await clearDatabase()
})
it('checks both orders against closed-form cents and all monthly anchors', () => {
  for (const count of [1, 2, 7, 53, 365, 366, 3660])
    for (const reverse of [true, false]) {
      const rows = schedule({
        ...defaults('daily', '2023-09-01'),
        amount: '0.07',
        step: '0.03',
        count,
        reverse,
      })
      expect(preview(rows).total).toBe((count * (14 + (count - 1) * 3)) / 2)
      expect(new Set(rows.map((x) => x.date)).size).toBe(count)
    }
  expect(
    schedule({
      ...defaults('fixed', '2027-12-31'),
      freq: 'monthly',
      count: 4,
    }).map((x) => x.date),
  ).toEqual(['2027-12-31', '2028-01-31', '2028-02-29', '2028-03-31'])
})
it('conserves cents across awkward schedules and fractional rates', () => {
  for (const days of [2, 13, 91, 180, 366]) {
    const rows = schedule({
      ...defaults('target'),
      end: shiftDate(today, days - 1),
      amount: '843.97',
      initial: '0.01',
    })
    expect(rows).toHaveLength(days)
    expect(preview(rows).total).toBe(84397)
  }
  expect(suggest({ ...defaults('income'), amount: '12.50' }, 0.04)).toBe(1)
  expect(suggest(defaults('change'), 49.99)).toBe(1)
})
it('counts a linked peso once in all three existing engines through edit and delete', async () => {
  const cutoffId = await db.salary_cutoffs.add({
    name: 'Review',
    type: 'monthly',
    startDate: today,
    endDate: tomorrow,
    status: 'active',
    payday1: 1,
  })
  await horizonService.confirmFunds({ date: today, amount: '20' })
  const p = await start(defaults('fixed'))
  const s = await savingsService.createSavings({
    amount: 1,
    source: 'General Savings',
    date: today,
    cutoffId,
  })
  async function verify(n) {
    expect((await reportService.loadReports()).kpis.totalSavings).toBe(n)
    expect(
      (await insightService.loadInsights()).savings.metrics.totalSavings,
    ).toBe(n)
    expect((await horizonService.load()).funds.balanceCents).toBe(
      2000 - n * 100,
    )
  }
  await verify(1)
  await record(p, { ...req(), existing: s.id })
  await verify(1)
  await savingsService.updateSavings(s.id, { ...s, amount: 2 })
  await verify(2)
  await savingsService.deleteSavings(s.id)
  await verify(0)
})
it('distinguishes unknown, zero, shortfall, reserve and expected receipts', async () => {
  expect((await snapshot()).guide.room).toBeNull()
  await horizonService.confirmFunds({ amount: '0', date: today })
  await horizonService.saveSchedule({
    kind: 'income',
    label: 'Possible',
    dueDate: today,
    amount: '1000',
  })
  expect((await snapshot()).guide.room).toBe(0)
  await horizonService.setReserve('10')
  await horizonService.saveCommitment({
    label: 'Bill',
    amount: '20',
    dueDate: today,
  })
  expect((await snapshot()).guide.status).toBe('Shortfall')
  await horizonService.confirmFunds({ amount: '210', date: today })
  await start({ ...defaults('fixed'), amount: '100', count: 1 })
  await start({ ...defaults('fixed'), amount: '150', count: 1 })
  expect((await snapshot()).guide).toMatchObject({
    combined: 25000,
    room: 18000,
    status: 'Limited room',
  })
})
it('rejects competing confirmations for the same stale view, retains the retry after restore', async () => {
  const p = await start(defaults('fixed')),
    a = req(),
    b = req()
  const results = await Promise.allSettled([record(p, a), record(p, b)])
  expect(results.filter((v) => v.status === 'fulfilled')).toHaveLength(1)
  const backup = await buildBackupData()
  await importBackupData(backup)
  await record(p, results[0].status === 'fulfilled' ? a : b)
  expect(await db.savings.count()).toBe(1)
})
it('caps guidance and next suggestion after extra savings without reallocating', async () => {
  const p = await start({ ...defaults('fixed'), count: 2 })
  await record(p, req('39', 'extra'))
  const v = await read(p)
  expect(v.done).toBe(0)
  expect(v.next.remaining).toBe(100)
  expect((await snapshot()).guide.combined).toBe(100)
})
it('a skipped partial remains visible, reopening preserves its original obligation', async () => {
  const p = await start(defaults('daily'))
  await record(p, req('0.37'))
  await revise(await read(p), { slot: '1', edit: { skip: true } })
  expect((await read(p)).rows[0]).toMatchObject({
    state: 'Skipped',
    paid: 37,
    complete: false,
  })
  await revise(await read(p), { slot: '1', edit: { skip: false } })
  expect((await read(p)).rows[0].remaining).toBe(63)
})
it('does not allocate a surplus to another envelope or conflate target with completion', async () => {
  const p = await start({ ...defaults('envelope'), count: 2 })
  await record(p, req('4'))
  expect(await read(p)).toMatchObject({ done: 1, total: 400, reached: false })
  await record(await read(p), req('2', '2'))
  expect((await read(p)).reached).toBe(true)
})
it.each(['income', 'change'])(
  'consumes one reduced %s suggestion, survives amount edits and deletion',
  async (type) => {
    const table = type === 'income' ? db.income : db.expenses
    const id = await table.add({
      amount: 47,
      date: today,
      paymentMethod: 'Cash',
    })
    const p = await start(defaults(type)),
      v = await read(p)
    await record(v, req('1', String(id)))
    await table.update(id, { amount: 41 })
    expect((await read(p)).open).toHaveLength(0)
    await expect(record(await read(p), req('1', String(id)))).rejects.toThrow()
    await table.delete(id)
    expect(await read(p)).toMatchObject({ total: 100, rows: [] })
  },
)
it('never processes unreviewed cards when Horizon cannot load', async () => {
  await db.expenses.add({
    amount: 47,
    date: today,
    paymentMethod: 'Credit Card',
  })
  const p = await start(defaults('change'))
  const spy = vi
    .spyOn(horizonService, 'load')
    .mockRejectedValue(Error('unavailable'))
  try {
    expect((await read(p)).open).toHaveLength(0)
  } finally {
    spy.mockRestore()
  }
})
it('rejects a forged future check-in during full restore without wiping local records', async () => {
  const p = await start(defaults('habit'))
  const backup = await buildBackupData()
  backup.stores.challenges[0].edits['2'] = { done: true }
  await expect(importBackupData(backup)).rejects.toThrow()
  expect((await read(p)).done).toBe(0)
})
it('separates completed habit, extra cash and archived ledger edits', async () => {
  const p = await start({ ...defaults('habit'), count: 1 })
  const id = await record(p, req('2', 'extra'))
  await revise(await read(p), { slot: '1', edit: { done: true } })
  await revise(await read(p), { status: 'Archived' })
  await savingsService.deleteSavings(id)
  expect(await read(p)).toMatchObject({
    reached: true,
    total: 0,
    days: 0,
    status: 'Archived',
  })
})
it('derives streaks and milestones after deletion across month boundaries', async () => {
  const p = await start({
    ...defaults('fixed', shiftDate(today, -6)),
    count: 20,
  })
  const ids = []
  for (let i = 0; i < 7; i++)
    ids.push(
      await record(await read(p), {
        ...req('15', String(i + 1)),
        date: shiftDate(today, -i),
      }),
    )
  expect((await read(p)).achievements).toEqual(
    expect.arrayContaining(['7 saving days', 'PHP 100']),
  )
  await savingsService.deleteSavings(ids[2])
  const v = await read(p)
  expect(v.streak).toBe(2)
  expect(v.achievements).not.toContain('PHP 100')
  expect(v.achievements).not.toContain('7 saving days')
})
it('does not schedule a second reminder after the earliest time passed or dismissal', async () => {
  const plans = ['08:00', '14:00'].map((reminder) => ({
    active: true,
    config: { ...defaults('fixed'), cadence: 'Daily', native: true, reminder },
    open: [{ date: today }],
  }))
  const morning = new Date(today + 'T07:00:00')
  const after = new Date(today + 'T10:00:00')
  expect(upcoming(plans, morning)[0].schedule.at.getHours()).toBe(8)
  expect(upcoming(plans, after)).toHaveLength(6)
  plans[0].dismissed = today
  expect(upcoming(plans, morning)).toHaveLength(6)
})
it('revoked device permission cancels managed jobs, leaves in-app fallback and unrelated jobs', async () => {
  const p = await start({
    ...defaults('fixed'),
    reminder: '10:00',
    native: true,
  })
  const plans = [await read(p)],
    pending = upcoming(plans, new Date(today + 'T09:00:00'))
  const plugin = {
    getPending: async () => ({ notifications: [{ id: 4 }, ...pending] }),
    cancel: vi.fn(),
    schedule: vi.fn(),
    checkPermissions: async () => ({ display: 'denied' }),
  }
  await reconcile(plans, plugin)
  expect(plugin.cancel).toHaveBeenCalledWith({
    notifications: pending.map(({ id }) => ({ id })),
  })
  expect(plugin.schedule).not.toHaveBeenCalled()
  expect(reminder(plans, today, '11:00').id).toBe(p.id)
})
it('does not change payroll lifecycle when a reactive reminder reads the plan', async () => {
  const id = await db.salary_cutoffs.add({
    status: 'active',
    type: 'monthly',
    startDate: shiftDate(today, -5),
    endDate: shiftDate(today, -1),
  })
  await snapshot()
  expect((await db.salary_cutoffs.get(id)).status).toBe('active')
})
it('distinguishes a late inexact job from cancellation on archive', async () => {
  const p = await start({
    ...defaults('fixed'),
    reminder: '09:00',
    native: true,
  })
  const plans = [await read(p)],
    pending = upcoming(plans, new Date(today + 'T08:00:00'))
  const plugin = {
    getPending: async () => ({ notifications: pending }),
    cancel: vi.fn(),
    schedule: vi.fn(),
    checkPermissions: async () => ({ display: 'granted' }),
  }
  await reconcile(plans, plugin, new Date(today + 'T09:01:00'))
  expect(plugin.cancel).not.toHaveBeenCalled()
  expect(plugin.schedule).not.toHaveBeenCalled()
  await revise(p, { status: 'Archived' })
  await reconcile([await read(p)], plugin, new Date(today + 'T09:02:00'))
  expect(plugin.cancel.mock.calls[0][0].notifications).toHaveLength(
    pending.length,
  )
})
it('preserves a funded day and original dates across a future revision and four Rhythm preferences', async () => {
  const p = await start(defaults('weekly'))
  await record(p, req('10'))
  const original = (await read(p)).rows[1].date
  await revise(await read(p), {
    slot: '2',
    edit: { date: shiftDate(original, 1), cents: 555 },
  })
  for (const rhythmPreference of [
    'payday',
    'calendar',
    'flexible',
    'free_flow',
  ]) {
    await db.settings.put({ id: 'user-settings', rhythmPreference })
    const v = await read(p)
    expect(v.rows[0]).toMatchObject({ paid: 1000, complete: true, date: today })
    expect(v.rows[1]).toMatchObject({
      original,
      date: shiftDate(original, 1),
      cents: 555,
    })
  }
})
it('rolls back all stores on late allocation restore failure', async () => {
  const p = await start(defaults('fixed'))
  await record(p, req())
  const backup = await buildBackupData()
  await record(await read(p), req())
  const fail = vi
    .spyOn(db.table('allocations'), 'bulkPut')
    .mockRejectedValueOnce(Error('late failure'))
  try {
    await expect(importBackupData(backup)).rejects.toThrow('late failure')
  } finally {
    fail.mockRestore()
  }
  expect((await read(p)).total).toBe(200)
  expect(await db.savings.count()).toBe(2)
})
it('rejects an allocation with a forged source identity and keeps the real ledger', async () => {
  const id = await db.income.add({ amount: 1500, date: today })
  const p = await start(defaults('income'))
  await record(await read(p), req('10', String(id)))
  const backup = await buildBackupData()
  backup.stores.allocations[0].event = 'unrelated'
  await expect(importBackupData(backup)).rejects.toThrow()
  expect((await read(p)).total).toBe(1000)
})
