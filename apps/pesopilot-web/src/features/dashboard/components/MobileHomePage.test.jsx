// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/lib/db/dexie.js'
import { clearDatabase } from '@/lib/db/devTools.js'
import { seedDatabase } from '@/lib/db/seed.js'
import { localDate, shiftDate } from '@/features/rhythm/services/rhythmModel.js'
import { rhythmService } from '@/features/rhythm/services/rhythmService.js'
import { RhythmRoute } from '@/features/rhythm/components/RhythmRoute.jsx'
import { horizonService } from '@/features/horizon/services/horizonService.js'
import { defaultHorizonTarget } from '@/features/horizon/services/horizonModel.js'
import { useSettingsStore } from '@/app/settingsStore.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let container, root, media, today
async function flush() {
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 400)) })
}
async function render(page = 'dashboard') {
  await act(async () => root.render(<MemoryRouter><RhythmRoute page={page}><div>Full desktop view</div></RhythmRoute></MemoryRouter>))
  await flush()
}
const home = () => container.querySelector('[aria-label="Mobile Home"]')
const money = value => new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(value)
beforeEach(async () => {
  today = localDate()
  await db.open()
  await clearDatabase()
  await seedDatabase()
  useSettingsStore.getState().setSettings({ currency: 'PHP' })
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  media = new EventTarget()
  media.matches = true
  vi.spyOn(window, 'matchMedia').mockReturnValue(media)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.restoreAllMocks()
  await clearDatabase()
  db.close()
})

describe('Phone Home hierarchy', () => {
  it.each([
    ['free flow', null, 'Free flow'],
    ['calendar', { mode: 'calendar', cadence: 'weekly' }, 'Calendar rhythm'],
    ['flexible', { mode: 'flexible' }, 'Flexible rhythm'],
    ['payday', { mode: 'payday', cadence: 'monthly', payday1: 1, expectedIncome: 3500 }, 'Payday rhythm'],
  ])('shows one compact Home for %s, regardless of record count', async (_, values, name) => {
    if (values) await rhythmService.createPeriod({ startDate: today, endDate: shiftDate(today, 3), ...values }, today)
    await db.income.add({ amount: 2000, date: today, source: 'Recorded income' })
    await db.expenses.bulkAdd(Array.from({ length: 100 }, (_, i) => ({ amount: 10, date: today, merchant: 'Do not list merchant ' + i, paymentMethod: 'Cash' })))
    await db.savings.add({ amount: 100, date: today, source: 'Emergency' })
    await render()
    expect(home(), container.textContent).not.toBeNull()
    expect(home().textContent).toContain(name)
    expect(home().textContent).toContain('Confirm your starting money')
    expect(home().textContent).toContain(money(2000))
    expect(home().textContent).toContain(money(1000))
    expect(home().textContent).toContain(money(100))
    expect(home().querySelectorAll('dt')).toHaveLength(3)
    expect(home().querySelectorAll('section')).toHaveLength(3)
    expect(home().textContent).not.toContain('Do not list merchant')
    expect(home().textContent).not.toContain('Full desktop view')
    expect(home().querySelectorAll('table, svg, canvas')).toHaveLength(0)
    for (const path of ['/horizon', '/expenses', '/income', '/savings', '/reports', '/manual-ai-expense', '/expense-inbox']) expect(home().querySelector(`a[href="${path}"]`)).not.toBeNull()
  })
  it('updates the estimate and totals reactively and excludes expected money', async () => {
    await horizonService.confirmFunds({ amount: '1000', date: today }, today)
    await horizonService.setReserve('100')
    await horizonService.saveCommitment({ label: 'Private bill name', amount: '200', dueDate: today })
    await horizonService.saveSchedule({ kind: 'income', label: 'Private receipt', amount: '5000', dueDate: today, frequency: 'once' }, today)
    await render()
    expect(home().textContent).toContain('Flexible spending room')
    expect(home().textContent).toContain(money(700))
    expect(home().textContent).toContain('1 bill due or overdue')
    expect(home().textContent).not.toContain('Private bill name')
    expect(home().textContent).not.toContain('Private receipt')
    expect(home().textContent).not.toContain(money(5700))
    await act(async () => db.expenses.add({ amount: 800, date: today, merchant: 'Purchase', paymentMethod: 'Cash' }))
    await flush()
    expect(home().textContent).toContain('Estimated shortfall')
    expect(home().textContent).toContain(money(100))
    expect(home().textContent).not.toContain('Flexible spending room')
    expect(home().textContent).toContain(money(800))
  })
  it('keeps payday risk and many bills in one bounded attention area', async () => {
    const period = await rhythmService.createPeriod({ mode: 'payday', cadence: 'monthly', startDate: today, payday1: 1, expectedIncome: 100 }, today)
    await db.expenses.add({ cutoffId: period.id, amount: 1000, date: today, merchant: 'Overspend', paymentMethod: 'Cash' })
    for (let i = 0; i < 12; i++) {
      await horizonService.saveCommitment({ label: 'Bill name ' + i, amount: '1', dueDate: today })
    }
    await render()
    const attention = home().querySelector('[aria-label="Needs attention"]')
    expect(attention.textContent).toContain('Review payday cashflow risk')
    expect(attention.textContent).toContain('12 bills due or overdue')
    expect(attention.querySelectorAll('a')).toHaveLength(2)
    expect(attention.textContent).not.toContain('Bill name')
    expect(await db.budget_shock_alerts.count()).toBe(1)
  })
  it('keeps the desktop payday and other routes intact and switches at viewport change', async () => {
    await rhythmService.createPeriod({ mode: 'payday', cadence: 'monthly', startDate: today, payday1: 1, expectedIncome: 3500 }, today)
    media.matches = false
    await render()
    expect(container.textContent).toContain('Full desktop view')
    expect(home()).toBeNull()
    await act(async () => { media.matches = true; media.dispatchEvent(new Event('change')) })
    await flush()
    expect(home(), container.textContent).not.toBeNull()
    await render('cashflow')
    expect(container.textContent).toContain('Full desktop view')
    expect(home()).toBeNull()
  })
  it('uses the same Horizon target fallback for expired and far away periods', () => {
    expect(defaultHorizonTarget(today, null)).toBe(shiftDate(today, 6))
    expect(defaultHorizonTarget(today, { endDate: shiftDate(today, 3) })).toBe(shiftDate(today, 3))
    expect(defaultHorizonTarget(today, { endDate: shiftDate(today, -1) })).toBe(shiftDate(today, 6))
    expect(defaultHorizonTarget(today, { endDate: shiftDate(today, 370) })).toBe(shiftDate(today, 6))
  })
})
