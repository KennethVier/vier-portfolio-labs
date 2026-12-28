// @vitest-environment happy-dom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { db } from '@/lib/db/dexie.js'
import { clearDatabase } from '@/lib/db/devTools.js'
import { seedDatabase } from '@/lib/db/seed.js'
import { localDate, shiftDate } from '@/features/rhythm/services/rhythmModel.js'
import { horizonService } from '@/features/horizon/services/horizonService.js'
import { rhythmService } from '@/features/rhythm/services/rhythmService.js'
import { useSettingsStore } from '@/app/settingsStore.js'
import { HeaderProvider } from './HeaderContent.jsx'
import { useHeader } from './headerContext.js'
import { MobileDisclosure } from './MobileDisclosure.jsx'
import { MobileLedgerRow } from './MobileLedgerRow.jsx'
import { HorizonPage } from '@/features/horizon/pages/HorizonPage.jsx'
import { ExpensesPage } from '@/features/expenses/pages/ExpensesPage.jsx'
import { IncomePage } from '@/features/income/pages/IncomePage.jsx'
import { SavingsPage } from '@/features/savings/pages/SavingsPage.jsx'
import { ReportsPage } from '@/features/reports/pages/ReportsPage.jsx'
import { InsightsPage } from '@/features/insights/pages/InsightsPage.jsx'

globalThis.IS_REACT_ACT_ENVIRONMENT = true
let container, root, media, today
const flush = async () => act(async () => { await new Promise(resolve => setTimeout(resolve, 400)) })
async function render(element) {
  await act(async () => root.render(<MemoryRouter><HeaderProvider>{element}</HeaderProvider></MemoryRouter>))
  await flush()
}
async function click(el) {
  expect(el).not.toBeNull()
  await act(async () => el.click())
  await flush()
}
const disclosure = title => [...container.querySelectorAll('[data-mobile-disclosure]')].find(el => el.dataset.mobileDisclosure === title)
const trigger = title => disclosure(title).querySelector('button[aria-expanded]')
const panel = title => document.getElementById(trigger(title).getAttribute('aria-controls'))
const money = amount => new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'}).format(amount)
beforeEach(async () => {
  await db.open()
  await clearDatabase()
  await seedDatabase()
  sessionStorage.clear()
  today=localDate()
  useSettingsStore.getState().setSettings({ currency: 'PHP' })
  container=document.createElement('div')
  document.body.appendChild(container)
  root=createRoot(container)
  media=new EventTarget()
  media.matches=true
  vi.spyOn(window,'matchMedia').mockReturnValue(media)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.restoreAllMocks()
  await clearDatabase()
  db.close()
})

describe('Mobile progressive disclosure', () => {
  it('keeps a form draft, accessible controls, and expanded desktop content', async () => {
    await render(<MobileDisclosure title="Example" summary="Only when needed"><input defaultValue="first" aria-label="Draft" /></MobileDisclosure>)
    expect(trigger('Example').getAttribute('aria-expanded')).toBe('false')
    expect(panel('Example').hidden).toBe(true)
    await click(trigger('Example'))
    expect(panel('Example').hidden).toBe(false)
    panel('Example').querySelector('input').value='draft'
    await click(trigger('Example'))
    expect(panel('Example').hidden).toBe(true)
    await click(trigger('Example'))
    expect(panel('Example').querySelector('input').value).toBe('draft')
    await click(trigger('Example'))
    await act(async () => { media.matches=false; media.dispatchEvent(new Event('change')) })
    await flush()
    expect(trigger('Example')).toBeNull()
    expect(container.querySelector('input').value).toBe('draft')
    expect(container.querySelector('[hidden]')).toBeNull()
  })

  it('opens necessary Horizon setup; keeps planning and explanations collapsed by default', async () => {
    await render(<HorizonPage/>)
    expect(container.querySelector('[aria-label="Horizon estimate"]').textContent).toContain('Estimate needs a check')
    expect(panel('Starting money').hidden).toBe(false)
    for(const title of ['Bills & commitments','Expected money','Protected money','Estimate breakdown & date','Understand your Horizon']) expect(panel(title).hidden).toBe(true)
    expect(panel('Understand your Horizon').childElementCount).toBe(0)
  })

  it('shows the real Horizon estimate, opens the bill section from reminders, and reveals scenarios', async () => {
    await horizonService.confirmFunds({amount:'1000',date:today},today)
    await horizonService.setReserve('100')
    for (let i=0;i<12;i++) await horizonService.saveCommitment({label:'Bill '+i,amount:'10',dueDate:today})
    await horizonService.saveSchedule({kind:'income',label:'Possible money',amount:'5000',dueDate:today,frequency:'once'},today)
    await render(<HorizonPage/>)
    const hero=container.querySelector('[aria-label="Horizon estimate"]')
    expect(hero.textContent).toContain(money(780))
    expect(hero.textContent).toContain('Expected income is excluded')
    expect(panel('Bills & commitments').hidden).toBe(true)
    expect(trigger('Bills & commitments').textContent).toContain('12 unpaid bills')
    await click(container.querySelector('a[href="#horizon-bills"]'))
    expect(panel('Bills & commitments').hidden).toBe(false)
    expect(container.querySelectorAll('#horizon-bills')).toHaveLength(1)
    await click(trigger('What if…?'))
    expect(panel('What if…?').hidden).toBe(false)
    expect(panel('What if…?').querySelector('input')).not.toBeNull()
    await click(trigger('Understand your Horizon'))
    expect(panel('Understand your Horizon').textContent).toContain('Understand your Horizon')
  })

  it.each([
    ['expenses',ExpensesPage,'Spending breakdown', 'Expense'],
    ['income',IncomePage,'Income breakdown','Income'],
    ['savings',SavingsPage,'Savings breakdown','Savings']
  ])('bounds the initial %s list with 31 real records and retains pagination and edit', async (table,Page,breakdown,label) => {
    const records=Array.from({length:31},(_,i)=>({date:today,amount:10,source:table==='income'?'Allowance':'Emergency Fund',merchant:'Purchase '+i,categoryId:'food',paymentMethod:'Cash',emotionTag:'Normal',note:'Private note '+i,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()}))
    await db[table].bulkAdd(records)
    await render(<Page/>)
    expect(panel(breakdown).hidden).toBe(true)
    expect(container.textContent).toContain('Showing 1-10 of 31 records')
    const rows=[...container.querySelectorAll('details.group')]
    expect(rows).toHaveLength(10)
    expect(rows.every(row=>!row.open)).toBe(true)
    expect(rows[0].querySelector('summary').textContent).toContain(money(10))
    await click([...container.querySelectorAll('button')].find(button=>button.textContent==='Next'))
    expect(container.textContent).toContain('Showing 11-20 of 31 records')
    const row=container.querySelector('details.group')
    row.open=true
    await click([...row.querySelectorAll('button')].find(button=>button.textContent==='Edit'))
    expect(container.textContent).toContain('Edit '+label)
    expect(container.querySelector('[role="dialog"]')).not.toBeNull()
  })

  it.each([
    ['expenses', ExpensesPage, 'GCash', 'Cash'],
    ['income', IncomePage, 'Salary', 'Allowance'],
    ['savings', SavingsPage, 'Emergency Fund', 'Travel Fund'],
  ])('applies %s filter drafts only on confirmation; cancel and clear preserve search', async (table, Page, selected, alternative) => {
    function SearchProbe() {
      const { config } = useHeader()
      return <button type="button" onClick={() => config.onSearchChange('keep')}>Search keep</button>
    }
    const records = Array.from({ length: 15 }, (_, i) => {
      const value = i < 6 || i >= 12 ? selected : alternative
      return {
        amount: 10, date: today, source: table === 'expenses' ? 'manual' : value,
        merchant: 'Purchase ' + i, categoryId: 'food', paymentMethod: table === 'expenses' ? value : 'Cash',
        note: i < 12 ? 'keep' : 'other', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      }
    })
    await db[table].bulkAdd(records)
    await render(<><SearchProbe/><Page/></>)
    const filterTrigger = () => container.querySelector('button[aria-haspopup="dialog"]')
    const dialog = () => container.querySelector('dialog')
    const button = label => [...container.querySelectorAll('button')].find(el => el.textContent === label)
    const select = () => [...dialog().querySelectorAll('select')].find(el => [...el.options].some(opt => opt.value === selected))
    const choose = async value => {
      await act(async () => {
        select().value = value
        select().dispatchEvent(new Event('change', { bubbles: true }))
      })
      await flush()
    }
    await click(button('Search keep'))
    expect(container.textContent).toContain('Showing 1-10 of 12 records')
    await click(button('Next'))
    expect(container.textContent).toContain('Showing 11-12 of 12 records')
    expect(dialog()).toBeNull()
    await click(filterTrigger())
    expect(dialog().open).toBe(true)
    expect(filterTrigger().getAttribute('aria-expanded')).toBe('true')
    expect(document.body.style.overflow).toBe('hidden')
    await choose(selected)
    // The real ledger (and its pagination) must not change underneath the sheet.
    expect(container.textContent).toContain('Showing 11-12 of 12 records')
    await click(dialog().querySelector('[aria-label="Close filters"]'))
    expect(dialog()).toBeNull()
    expect(document.body.style.overflow).not.toBe('hidden')
    expect(document.activeElement).toBe(filterTrigger())
    await click(filterTrigger())
    expect(select().value).toBe('')
    await choose(selected)
    await click(button('Apply filters'))
    expect(dialog()).toBeNull()
    expect(container.textContent).toContain('Showing 1-6 of 6 records')
    expect(filterTrigger().textContent).toContain('1 filter applied')
    await click(filterTrigger())
    expect(select().value).toBe(selected)
    await click(button('Clear filters'))
    expect(select().value).toBe('')
    expect(container.textContent).toContain('Showing 1-6 of 6 records')
    await click(button('Apply filters'))
    expect(container.textContent).toContain('Showing 1-10 of 12 records')
    expect(filterTrigger().textContent).not.toContain('filter applied')
  }, 15000)

  it('dismisses a filter sheet on native cancel and restores desktop filter controls on resize', async () => {
    const overflow = document.body.style.overflow
    await render(<ExpensesPage/>)
    const trigger = () => container.querySelector('button[aria-haspopup="dialog"]')
    await click(trigger())
    await act(async () => container.querySelector('dialog').dispatchEvent(new Event('cancel', { bubbles: true, cancelable: true })))
    expect(container.querySelector('dialog')).toBeNull()
    expect(document.body.style.overflow).toBe(overflow)
    await click(trigger())
    await act(async () => { media.matches = false; media.dispatchEvent(new Event('change')) })
    await flush()
    expect(container.querySelector('dialog')).toBeNull()
    expect(trigger()).toBeNull()
    expect(document.body.style.overflow).toBe(overflow)
    expect([...container.querySelectorAll('select')].some(el => [...el.options].some(opt => opt.value === 'GCash'))).toBe(true)
  })

  it('keeps ledger actions accessible after exposing a row', async () => {
    const edit=vi.fn(), remove=vi.fn()
    await render(<MobileLedgerRow title="Example" date={today} amount={money(2)} icon="receipt_long" onEdit={edit} onDelete={remove}><p>Details</p></MobileLedgerRow>)
    const row=container.querySelector('details')
    expect(row.open).toBe(false)
    expect(row.querySelector('summary').textContent).not.toContain('Delete')
    row.open=true
    await click([...row.querySelectorAll('button')].find(b=>b.textContent==='Edit'))
    await click([...row.querySelectorAll('button')].find(b=>b.textContent==='Delete'))
    expect(edit).toHaveBeenCalledTimes(1)
    expect(remove).toHaveBeenCalledTimes(1)
  })

  it('shows report totals and loads charts only when requested', async () => {
    await db.income.add({amount:200,date:today,source:'Allowance'})
    await db.expenses.add({amount:50,date:today,merchant:'Food',categoryId:'food',paymentMethod:'Cash'})
    await render(<ReportsPage/>)
    expect(container.querySelector('[aria-label="Recorded totals"]').textContent).toContain(money(200))
    expect(container.querySelector('[aria-label="Recorded totals"]').querySelectorAll('dt')).toHaveLength(4)
    for(const title of ['Expense Trend','Income vs Expense','Category Breakdown','Savings Trend','Cashflow Trend','Review period comparison']) {
      expect(panel(title).hidden).toBe(true)
      expect(panel(title).childElementCount).toBe(0)
    }
    await click(trigger('Review period comparison'))
    expect(panel('Review period comparison').textContent).toContain('Review period comparison')
    await click(trigger('Report period'))
    expect(panel('Report period').hidden).toBe(false)
  })

  it('shows payday priority recommendations before deeper optional insights', async () => {
    const period=await rhythmService.createPeriod({mode:'payday',cadence:'monthly',startDate:today,payday1:1,expectedIncome:1000},today)
    await db.income.add({amount:1500,date:today,source:'Salary',cutoffId:period.id})
    await db.expenses.add({amount:100,date:shiftDate(today,0),merchant:'Food',categoryId:'food',paymentMethod:'Cash',cutoffId:period.id})
    await render(<InsightsPage/>)
    expect(container.querySelector('[aria-label="Current review period"]').querySelectorAll('dt')).toHaveLength(3)
    const disclosures=[...container.querySelectorAll('[data-mobile-disclosure]')].map(el=>el.dataset.mobileDisclosure)
    expect(disclosures).toEqual(['Priority recommendations','Financial summary','Explain with AI','Detailed analysis'])
    expect(panel('Explain with AI').childElementCount).toBe(0)
    await click(trigger('Priority recommendations'))
    expect(panel('Priority recommendations').textContent).toContain('Priority Recommendations')
  })
})
