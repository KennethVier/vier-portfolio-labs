import { Capacitor } from '@capacitor/core'
import { LocalNotifications } from '@capacitor/local-notifications'
import { liveQuery } from 'dexie'
import { localDate, shiftDate } from '../rhythm/services/rhythmModel'
import { snapshot } from './service'
import { reminder } from './model'

export const nativeAvailable = () =>
  Capacitor.isNativePlatform() &&
  Capacitor.isPluginAvailable('LocalNotifications')
export async function enableDevice(plugin = LocalNotifications) {
  try {
    return (await plugin.requestPermissions()).display === 'granted'
  } catch {
    return false
  }
}
// Reserve one identifier per local day, independent of financial data and plan count.
export function upcoming(plans, now = new Date(), pending = []) {
  const list = []
  for (let i = 0; i < 7; i++) {
    const day = shiftDate(localDate(now), i)
    if (plans.some((p) => p.dismissed === day)) continue
    const times = plans
      .filter((p) => p.config.native && reminder([p], day, '23:59'))
      .map((p) => new Date(day + 'T' + p.config.reminder + ':00'))
      .sort((a, b) => a - b)
    const id = 700000000 + Number(day.replaceAll('-', ''))
    // OS inexact alarms may arrive late. Never replace or cancel an unchanged due job on a minute tick.
    if (
      times.length &&
      (times[0] > now ||
        pending.some(
          (n) => n.id === id && n.extra?.growAt === times[0].getTime(),
        ))
    )
      list.push({
        id,
        title: 'Sulyap',
        body: 'Ready for a little progress today?',
        isExactNotification: false,
        schedule: { at: times[0] },
        extra: { growAt: times[0].getTime() },
      })
  }
  return list
}
export async function reconcile(
  plans,
  plugin = LocalNotifications,
  now = new Date(),
) {
  const pending = (await plugin.getPending()).notifications.filter(
    (n) => n.id >= 719000101 && n.id <= 799991231,
  )
  const wanted =
    plans.some((p) => p.config.native) &&
    (await plugin.checkPermissions()).display === 'granted'
      ? upcoming(plans, now, pending)
      : []
  const matches = (a, b) => a.id === b.id && a.extra?.growAt === b.extra?.growAt
  const cancel = pending
    .filter((n) => !wanted.some((v) => matches(n, v)))
    .map(({ id }) => ({ id }))
  const add = wanted.filter((n) => !pending.some((v) => matches(n, v)))
  if (cancel.length) await plugin.cancel({ notifications: cancel })
  if (add.length) await plugin.schedule({ notifications: add })
}
let queue = Promise.resolve()
export function watchNotifications() {
  if (!nativeAvailable()) return
  let sub
  const refresh = () => {
    sub?.unsubscribe()
    sub = liveQuery(async () => (await snapshot()).plans).subscribe({
      next: (plans) => {
        queue = queue
          .then(() => reconcile(plans))
          .catch(() =>
            console.warn(
              'Device reminders unavailable. In-app reminders remain enabled.',
            ),
          )
      },
      error: () => console.warn('Unable to refresh device reminders.'),
    })
  }
  refresh()
  window.addEventListener('focus', refresh)
  const timer = setInterval(refresh, 60000)
  return () => {
    clearInterval(timer)
    window.removeEventListener('focus', refresh)
    sub.unsubscribe()
  }
}
