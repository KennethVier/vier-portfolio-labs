// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { db } from '@/lib/db/dexie.js'
import { clearDatabase } from '@/lib/db/devTools.js'
import { seedDatabase } from '@/lib/db/seed.js'
import { localDate, shiftDate } from '@/features/rhythm/services/rhythmModel.js'
import { rhythmService } from '@/features/rhythm/services/rhythmService.js'
import { HorizonLink } from './components/HorizonLink.jsx'
import { HorizonPage } from './pages/HorizonPage.jsx'
import { horizonService } from './services/horizonService.js'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let container
let root
const flush = async () => act(async () => { await new Promise(resolve => setTimeout(resolve, 70)) })
async function render() {
  await act(async () => root.render(<MemoryRouter><HorizonPage /></MemoryRouter>))
  await flush()
}
async function click(label) {
  const button = [...container.querySelectorAll('button')].find(el => el.textContent.trim() === label)
  expect(button, label).toBeDefined()
  expect(button.disabled, label).toBe(false)
  await act(async () => button.click())
  await flush()
}
async function setControlledField(id, value) {
  const field = container.querySelector('#' + id)
  expect(field, id).not.toBeNull()
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(field, value)
    field.dispatchEvent(new Event('input', { bubbles: true }))
    field.dispatchEvent(new Event('change', { bubbles: true }))
  })
}
function setField(id, value) {
  const field = container.querySelector('#' + id)
  expect(field, id).not.toBeNull()
  field.value = value
}
beforeEach(async () => {
  await db.open()
  await clearDatabase()
  await seedDatabase()
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  await clearDatabase()
  db.close()
})

describe('Horizon user flow', () => {
  it('works without a salary schedule, confirms funds, adds a bill, protects a reserve and links a payment', async () => {
    const today = localDate()
    await render()
    expect(container.textContent).toContain('Confirm your starting money')
    expect(container.textContent).not.toContain('Average available per day')
    setField('horizon-anchor-amount', '1000.00')
    await click('Confirm starting money')
    expect(container.textContent).toContain('1,000.00')
    expect(container.textContent).toContain('Average available per day')
    await click('Add a bill')
    setField('horizon-bill-label', 'Internet')
    setField('horizon-bill-amount', '200')
    await click('Save bill')
    expect(container.textContent).toContain('Internet')
    expect(container.textContent).toContain('800.00')
    setField('horizon-reserve', '100')
    await click('Save protected amount')
    expect(container.textContent).toContain('700.00')
    await act(async () => db.expenses.add({ amount: 200, date: today, merchant: 'Internet payment', paymentMethod: 'Cash' }))
    await flush()
    await click('Link recorded payment')
    const select = container.querySelector('select[name="payment"]')
    expect(select.options.length).toBe(2)
    select.value = select.options[1].value
    await click('Confirm payment link')
    expect(container.textContent).toContain('Show paid & cancelled (1)')
    expect(container.textContent).toContain('700.00')
    expect(await db.expenses.count()).toBe(1)
    expect((await horizonService.load(today)).plan.commitments[0].status).toBe('paid')
    expect(await db.salary_cutoffs.count()).toBe(0)
    expect(container.textContent).toContain('Without possible income')
    expect(container.textContent).toContain('does not contact Gemini')
    await setControlledField('horizon-daily', '100')
    await setControlledField('horizon-receipt', '400')
    expect(container.textContent).toContain('If that income arrives')
    expect(container.textContent).toContain('500.00')
    expect(await db.income.count()).toBe(0)
    expect(await db.expenses.count()).toBe(1)
  })
  it('defaults to the chosen review date and waits for ambiguous credit-card movements to be reviewed', async () => {
    const today = localDate()
    const target = shiftDate(today, 3)
    await rhythmService.createPeriod({ mode: 'flexible', startDate: today, endDate: target }, today)
    await horizonService.confirmFunds({ amount: '500', date: today }, today)
    await db.expenses.add({ amount: 100, date: today, merchant: 'Card purchase', paymentMethod: 'Credit Card' })
    await render()
    expect(container.querySelector('#horizon-target').value).toBe(target)
    expect(container.textContent).toContain('need your review')
    expect(container.textContent).not.toContain('Average available per day')
    await click('Does not move tracked money')
    expect(container.textContent).toContain('Average available per day')
    expect(container.textContent).toContain('500.00')
    expect(container.textContent).toContain('4 days including today')
  })
  it('creates repeating bills and optional expected income, compares a conditional scenario and stops future repeats', async () => {
    const today = localDate()
    await horizonService.confirmFunds({ amount: '1000', date: today }, today)
    await render()
    await click('Add a bill')
    setField('horizon-bill-label', 'Weekly rent')
    setField('horizon-bill-amount', '200')
    const frequency = container.querySelector('#horizon-bill-frequency')
    await act(async () => { frequency.value = 'weekly'; frequency.dispatchEvent(new Event('change', { bubbles: true })) })
    await click('Save bill')
    expect(container.textContent).toContain('Manage repeating bills (1)')
    expect(container.textContent).toContain('1 today')
    await click('Add expected income')
    setField('horizon-income-label', 'Allowance')
    setField('horizon-income-amount', '350')
    await click('Save expected income')
    expect(container.textContent).toContain('Expected income in this window:')
    expect(container.textContent).toContain('800.00')
    const compare = [...container.querySelectorAll('input[type="checkbox"]')].find(el => el.parentElement.textContent.includes('scheduled income arrives'))
    expect(compare).toBeDefined()
    await act(async () => compare.click())
    expect(container.textContent).toContain('If scheduled income arrives on time')
    expect(container.textContent).toContain('1,150.00')
    await act(async () => db.income.add({ date: today, amount: 350, source: 'Allowance' }))
    await flush()
    await click('Link recorded income')
    const select = container.querySelector('select[name="income"]')
    select.value = select.options[1].value
    await click('Confirm income link')
    expect(container.textContent).toContain('Show received & cancelled (1)')
    expect(container.textContent).not.toContain('If scheduled income arrives on time')
    expect(await db.income.count()).toBe(1)
    await click('Manage repeating bills (1)')
    await click('Stop repeating')
    await click('Stop future repeats')
    const state = await horizonService.load(today)
    expect(state.funds.commitments).toHaveLength(1)
    expect(state.plan.schedules[0].stopBefore).toBe(shiftDate(today, 1))
    expect(await db.expenses.count()).toBe(0)
  })

  it('updates the home Horizon reminder as an actual due bill is reconciled', async () => {
    const today = localDate()
    const plan = await horizonService.saveCommitment({ label: 'Water', amount: '100', dueDate: today })
    await act(async () => root.render(<MemoryRouter><HorizonLink /></MemoryRouter>))
    await flush()
    expect(container.textContent).toContain('1 bill overdue or due today')
    await act(async () => {
      const id = await db.expenses.add({ amount: 100, date: today, paymentMethod: 'Cash' })
      await horizonService.linkPayment(plan.commitments[0].id, 'expense:' + id, today)
    })
    await flush()
    expect(container.textContent).not.toContain('overdue or due today')
    expect(container.querySelector('a').getAttribute('href')).toBe('/horizon')
  })

})
