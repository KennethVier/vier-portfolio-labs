import { it, expect, beforeEach, vi } from 'vitest'
import { db } from '@/lib/db/dexie'
import { clearDatabase } from '@/lib/db/devTools'
import {
  buildBackupData,
  importBackupData,
  validateBackupData,
} from '../settings/services/settingsService'
import { savingsService } from '../savings/services/savingsService'
import { horizonService } from '../horizon/services/horizonService'
import { localDate, shiftDate } from '../rhythm/services/rhythmModel'
import { defaults } from './engine'
import { start, record, snapshot, revise } from './service'
import { reminder } from './model'
const date = localDate()
const entry = () => ({
  date,
  slot: '1',
  amount: '0.50',
  request: crypto.randomUUID(),
})
const view = async () => (await snapshot()).plans[0]
beforeEach(async () => {
  await db.open()
  await clearDatabase()
})
it('one ledger, idempotency, edits, deletion, archive and restart', async () => {
  const p = await start(defaults('daily')),
    req = entry()
  expect(await db.savings.count()).toBe(0)
  const [id, again] = await Promise.all([record(p, req), record(p, req)])
  expect(id).toBe(again)
  expect((await view()).rows[0].state).toBe('Partial')
  await record(await view(), entry())
  expect((await view()).done).toBe(1)
  await revise(await view(), { status: 'Archived' })
  await savingsService.updateSavings(id, {
    date,
    source: 'General Savings',
    amount: 5,
  })
  db.close()
  await db.open()
  expect((await view()).total).toBe(550)
  await savingsService.deleteSavings(id)
  expect((await view()).total).toBe(50)
  expect(await db.allocations.count()).toBe(1)
})
it('unique link, rollback and backup validation', async () => {
  const p = await start(defaults('fixed'))
  const spy = vi
    .spyOn(db.allocations, 'add')
    .mockRejectedValueOnce(Error('injected'))
  await expect(record(p, entry())).rejects.toThrow('injected')
  spy.mockRestore()
  expect(await db.savings.count()).toBe(0)
  const existing = await db.savings.add({ date, amount: 1 })
  await record(p, { ...entry(), existing })
  await expect(
    record(await start(defaults('fixed')), { ...entry(), existing }),
  ).rejects.toThrow()
  expect(await db.savings.count()).toBe(1)
  const backup = await buildBackupData()
  await clearDatabase()
  await importBackupData(backup)
  const restored = await buildBackupData()
  expect(restored.stores.allocations).toEqual(backup.stores.allocations)
  expect(restored.stores.challenges).toEqual(backup.stores.challenges)
  await expect(
    importBackupData(backup, {
      mode: 'selective',
      selectedStores: ['savings'],
    }),
  ).rejects.toThrow(/full restore/)
  for (const patch of [
    { savings: [] },
    {
      allocations: backup.stores.allocations.concat(backup.stores.allocations),
    },
    { challenges: [{}] },
  ])
    expect(() =>
      validateBackupData({ ...backup, stores: { ...backup.stores, ...patch } }),
    ).toThrow()
  delete backup.growVersion
  delete backup.stores.challenges
  delete backup.stores.allocations
  await importBackupData(backup)
  expect(await db.challenges.count()).toBe(0)
  expect(await db.savings.count()).toBe(1)
})
it.each(['income', 'change'])('reconciles %s sources', async (type) => {
  const table = type === 'income' ? db.income : db.expenses
  const id = await table.add({ amount: 47, date, paymentMethod: 'Cash' })
  await start(defaults(type))
  const old = await view()
  await table.update(id, { amount: 46 })
  const p = await view()
  expect(p.next.cents).not.toBe(old.next.cents)
  await expect(record(old, { ...entry(), slot: String(id) })).rejects.toThrow()
  await record(p, { ...entry(), slot: String(id) })
  expect((await view()).open).toHaveLength(0)
  await table.delete(id)
  expect((await view()).total).toBe(50)
})
it('uses one shared Horizon estimate and counts real savings once', async () => {
  const p = await start(defaults('fixed'))
  expect((await snapshot()).guide.status).toBe('Horizon not configured')
  await horizonService.confirmFunds({ amount: '180', date })
  await start(defaults('fixed'))
  expect((await snapshot()).guide.status).toBe('Limited room')
  await record(p, entry())
  expect((await snapshot()).guide.room).toBe(17950)
  expect((await savingsService.loadSavingsKpis()).totalSavings).toBe(0.5)
})
it('reminders, habit, reschedule, pause and skip preserve identity', async () => {
  const p = await start({ ...defaults('habit'), reminder: '09:30' })
  expect(reminder([await view()], date, '09:31').id).toBe(p.id)
  await revise(p, { slot: '1', edit: { done: true } })
  expect((await view()).total).toBe(0)
  await revise(await view(), { slot: '2', edit: { date: shiftDate(date, 8) } })
  await revise(await view(), { status: 'Paused' })
  expect(reminder([await view()], date, '10:00')).toBeUndefined()
  await revise(await view(), { status: 'Active' })
  await revise(await view(), { slot: '2', edit: { skip: true } })
  expect((await view()).rows[1]).toMatchObject({
    id: '2',
    original: shiftDate(date, 1),
    state: 'Skipped',
  })
})

it('upgrades a v2 offline database without altering any old table', async () => {
  const { default: Dexie } = await import('dexie')
  const { pesopilotSchemaV2 } = await import('@/lib/db/schema')
  await db.delete()
  const old = new Dexie(db.name)
  old.version(2).stores(pesopilotSchemaV2)
  await old.open()
  for (const table of old.tables) await table.put({ id: 1, marker: table.name })
  old.close()
  await db.open()
  for (const name of Object.keys(pesopilotSchemaV2))
    expect(await db.table(name).get(1)).toEqual({ id: 1, marker: name })
  expect(await db.allocations.count()).toBe(0)
  expect(await db.challenges.count()).toBe(0)
})
it('keeps a large board stable through habit, Rhythm and ledger changes', async () => {
  const p = await start({
    ...defaults('bingo'),
    name: 'X'.repeat(80),
    size: 5,
    tiles: '100,20,50,5,1',
  })
  await db.savings.bulkAdd(
    Array.from({ length: 500 }, () => ({ date, amount: 100 })),
  )
  await db.settings.put({ id: 'user-settings', rhythmPreference: 'free_flow' })
  const before = await view()
  for (let i = 1; i <= 5; i++)
    await record(await view(), { ...entry(), amount: '100', slot: String(i) })
  const after = await view()
  expect(after.rows.map((r) => r.cents)).toEqual(
    before.rows.map((r) => r.cents),
  )
  expect(after.achievements).toContain('Row 1')
  expect(after.total).toBe(50000)
  await revise(after, { status: 'Completed' })
  expect((await view()).summary).toBe('Finished by you')
  expect((await view()).id).toBe(p.id)
})
it('changes only the selected future amount, retains identity, and resets all data', async () => {
  const p = await start(defaults('daily'))
  await revise(p, { slot: '2', edit: { cents: 600 } })
  expect((await view()).goal).toBe(6679900)
  await record(await view(), entry())
  const { resetLocalData } =
    await import('../settings/services/settingsService')
  await resetLocalData()
  expect(await db.allocations.count()).toBe(0)
  expect(await db.savings.count()).toBe(0)
  expect(await db.challenges.count()).toBe(0)
})
it('rejects future records and mismatched currencies without orphan savings', async () => {
  const p = await start(defaults('fixed'))
  await expect(
    record(p, { ...entry(), date: shiftDate(date, 1) }),
  ).rejects.toThrow()
  expect(await db.savings.count()).toBe(0)
  const existing = await db.savings.add({ date, amount: 10, currency: 'USD' })
  await expect(record(p, { ...entry(), existing })).rejects.toThrow()
  expect(await db.allocations.count()).toBe(0)
})
it('excludes expected and future receipts and preserves an explicitly declined suggestion', async () => {
  await db.income.add({ date: shiftDate(date, 1), amount: 100 })
  await start(defaults('income'))
  expect((await view()).rows).toHaveLength(0)
  const id = await db.income.add({ date, amount: 10 })
  await revise(await view(), { slot: String(id), edit: { skip: true } })
  await db.income.update(id, { amount: 30 })
  expect((await view()).open).toHaveLength(0)
  expect(await db.savings.count()).toBe(0)
})
