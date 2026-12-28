// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/lib/db/dexie.js'
import { clearDatabase } from '@/lib/db/devTools.js'
import { seedDatabase } from '@/lib/db/seed.js'
import { useSettingsStore } from '@/app/settingsStore.js'
import { HeaderProvider } from '@/components/layout/HeaderContent.jsx'
import { SalaryCutoffSetupPage } from '@/features/salary-cutoff/pages/SalaryCutoffSetupPage.jsx'
import { RhythmRoute } from './components/RhythmRoute.jsx'
import { localDate, shiftDate } from './services/rhythmModel.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

let container
let root
const flush = async () => {
  // Allow real IndexedDB / React async updates to settle.
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 70)) })
}
async function render(element) {
  await act(async () => {
    root.render(<MemoryRouter><HeaderProvider>{element}</HeaderProvider></MemoryRouter>)
  })
  await flush()
}
async function click(label) {
  const button = [...container.querySelectorAll('button')].find((el) => el.textContent.includes(label))
  expect(button, label).toBeDefined()
  expect(button.disabled, label).toBe(false)
  await act(async () => { button.click() })
  await flush()
}
beforeEach(async () => {
  await db.open()
  await clearDatabase()
  await seedDatabase()
  useSettingsStore.getState().clearSettings()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  await clearDatabase()
  db.close()
  useSettingsStore.getState().clearSettings()
  vi.restoreAllMocks()
})

describe('Plain-language Rhythm choices', () => {
  it.each([
    ['Every week or month', 'calendar'],
    ['Until a date I choose', 'flexible'],
    ['Around paydays', 'payday'],
  ])('can save %s using the displayed defaults', async (label, mode) => {
    await render(<SalaryCutoffSetupPage />)
    expect(container.textContent).toContain('How do you want to plan your money?')
    for (const choice of ['Around paydays', 'Every week or month', 'Until a date I choose', 'Just track my money']) expect(container.textContent).toContain(choice)
    await click(label)
    expect(container.textContent).toContain('Your review period:')
    if (mode !== 'payday') expect(container.querySelector('#rhythm-expected-income')).toBeNull()
    await click('Save my rhythm')
    expect(container.textContent).toContain('Your review period is saved')
    const periods = await db.salary_cutoffs.toArray()
    expect(periods).toHaveLength(1)
    if (mode !== 'payday') expect(periods[0]).toMatchObject({ rhythmMode: mode, expectedIncome: 0, startDate: localDate() })
    else expect(periods[0]).toMatchObject({ type: 'monthly', expectedIncome: 0 })
  })
  it('can start tracking without a period and show actual recorded spending after reopening', async () => {
    await render(<SalaryCutoffSetupPage />)
    await click('Just track my money')
    await click('Start tracking')
    expect(container.textContent).toContain('Free flow preference saved')
    expect(await db.salary_cutoffs.count()).toBe(0)
    await db.expenses.add({ amount: 125, date: localDate(), categoryId: 'food' })
    await db.expenses.add({ amount: 9999, date: shiftDate(localDate(), 1), categoryId: 'food' })
    await render(<RhythmRoute page="dashboard"><p>Legacy payday dashboard</p></RhythmRoute>)
    expect(container.textContent).toContain('Money spent')
    expect(container.textContent).toContain('125.00')
    expect(container.textContent).not.toContain('9,999')
    expect(container.textContent).not.toContain('Legacy payday dashboard')
    expect(container.textContent).toContain('not your bank or wallet balance')
  })
})
