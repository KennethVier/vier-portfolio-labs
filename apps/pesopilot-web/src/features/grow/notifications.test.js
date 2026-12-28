import { expect, it, vi } from 'vitest'
import { enableDevice, upcoming, reconcile } from './notifications'
const plan = {
  active: true,
  config: {
    native: true,
    start: '2027-01-01',
    reminder: '09:00',
    cadence: 'Daily',
  },
  open: [{ date: '2027-01-01' }],
}
const now = new Date(2027, 0, 1, 8)
it('bounds discreet schedules, deduplicates, reconciles changes and cancels', async () => {
  const queued = upcoming([plan, plan], now)
  expect(queued).toHaveLength(7)
  expect(queued[0].body).toBe('Ready for a little progress today?')
  const plugin = {
    getPending: async () => ({ notifications: [...queued, { id: 4 }] }),
    checkPermissions: async () => ({ display: 'granted' }),
    cancel: vi.fn(),
    schedule: vi.fn(),
  }
  await reconcile([plan], plugin, now)
  expect(plugin.schedule).not.toHaveBeenCalled()
  expect(plugin.cancel).not.toHaveBeenCalled()
  await reconcile(
    [{ ...plan, config: { ...plan.config, reminder: '10:00' } }],
    plugin,
    now,
  )
  expect(
    plugin.schedule.mock.calls[0][0].notifications[0].schedule.at.getHours(),
  ).toBe(10)
  await reconcile([{ ...plan, active: false }], plugin, now)
  expect(plugin.cancel.mock.calls[1][0].notifications).toHaveLength(7)
  expect(upcoming([{ ...plan, dismissed: '2027-01-01' }], now)).toHaveLength(6)
})
it('falls back on denial or missing bridge', async () => {
  expect(
    await enableDevice({
      requestPermissions: async () => ({ display: 'denied' }),
    }),
  ).toBe(false)
  expect(await enableDevice({})).toBe(false)
})
