import { useState } from 'react'
import { Link } from 'react-router-dom'
import { SectionCard } from '@/components/dashboard'
import { Button } from '@/components/ui/Button.jsx'
import { Input } from '@/components/ui/Input.jsx'
import { isIsoDate } from '@/features/rhythm/services/rhythmModel.js'
import { isStoppedOccurrence, recurrenceLabel, scheduleReminders } from '../services/recurrenceModel.js'
import { horizonService } from '../services/horizonService.js'

const muted = 'text-sm leading-relaxed text-content-muted'
const selectClass = 'mt-1 min-h-11 w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-2 text-sm'
const dateLabel = date => isIsoDate(date) ? new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(date + 'T00:00:00Z')) : 'Invalid date'
const asAmount = cents => (cents / 100).toFixed(2)
const moneyInput = { inputMode: 'decimal', placeholder: '0.00', type: 'text' }
const formValues = event => Object.fromEntries(new FormData(event.currentTarget))

export function ScheduleFields({ prefix, disabled }) {
  const [frequency, setFrequency] = useState('once')
  return (
    <div className="space-y-3">
      <label className="block text-xs font-semibold text-content" htmlFor={prefix + '-frequency'}>Repeats
        <select id={prefix + '-frequency'} name="frequency" className={selectClass} value={frequency} onChange={e => setFrequency(e.target.value)} disabled={disabled}>
          <option value="once">Only once</option>
          <option value="weekly">Every week</option>
          <option value="fortnightly">Every two weeks</option>
          <option value="monthly">Every month</option>
          <option value="custom">Choose my own interval</option>
        </select>
      </label>
      {frequency === 'custom' && <div className="grid grid-cols-2 gap-3">
        <Input id={prefix + '-interval'} name="interval" label="Repeat every" type="number" min="1" max="365" step="1" defaultValue="1" required disabled={disabled} />
        <label className="block text-xs font-semibold text-content" htmlFor={prefix + '-unit'}>Time unit
          <select id={prefix + '-unit'} name="unit" className={selectClass} defaultValue="week" disabled={disabled}>
            <option value="day">Days</option><option value="week">Weeks</option><option value="month">Months</option>
          </select>
        </label>
      </div>}
      {frequency !== 'once' && <>
        <Input id={prefix + '-end'} name="endDate" label="Last date (optional)" type="date" disabled={disabled} />
        <p className={muted}>Repeats start today or later. Leave the last date blank to keep repeating. Monthly repeats keep the original day, or use the last day in shorter months.</p>
      </>}
    </div>
  )
}

export function ScheduleList({ plan, kind, today, format, disabled, run }) {
  const [open, setOpen] = useState(false)
  const [confirming, setConfirming] = useState(null)
  const schedules = plan.schedules.filter(s => s.kind === kind && s.unit !== 'once')
  if (!schedules.length) return null
  return <div className="space-y-2">
    <Button variant="ghost" onClick={() => setOpen(v => !v)}>{open ? 'Hide' : 'Manage'} repeating {kind === 'bill' ? 'bills' : 'income'} ({schedules.length})</Button>
    {open && schedules.map(s => {
      const active = !s.stopBefore && (!s.endDate || s.endDate >= today)
      return <article key={s.id} className="space-y-2 rounded-lg border border-outline-variant p-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div><p className="font-semibold text-content">{s.label}</p><p className="text-xs text-content-muted">{recurrenceLabel(s)} · Starts {dateLabel(s.firstDate)}</p></div>
          <span className="font-semibold text-content">{format(s.cents)}</span>
        </div>
        {s.endDate && <p className={muted}>Through {dateLabel(s.endDate)}</p>}
        {s.stopBefore && <p className={muted}>No repeats from {dateLabel(s.stopBefore)}.</p>}
        {!active && !s.stopBefore && <p className={muted}>Schedule ended.</p>}
        {active && (confirming === s.id ? <div className="space-y-2">
          <p className={muted}>Stop repeats after today? Past and today&apos;s items stay as they are. Already linked future items remain in history. To change an ongoing amount or schedule, stop this one and create a replacement starting tomorrow or later.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" disabled={disabled} onClick={() => run(() => horizonService.stopSchedule(s.id, today), () => setConfirming(null))}>Stop future repeats</Button>
            <Button variant="ghost" onClick={() => setConfirming(null)}>Keep repeating</Button>
          </div>
        </div> : <Button variant="secondary" disabled={disabled} onClick={() => setConfirming(s.id)}>Stop repeating</Button>)}
      </article>
    })}
  </div>
}

export function PlanningReminders({ funds, today, onShowBills, onShowIncome }) {
  const { bills, income } = scheduleReminders(funds, today)
  const count = bills.items.length + income.items.length
  return (
    <section className={'rounded-xl border border-outline-variant bg-surface-container-lowest p-3 lg:p-4' + (count ? '' : ' hidden lg:block')} aria-label="Planning reminders">
      <div className="flex items-center gap-3">
        <span className="material-symbols-outlined rounded-xl bg-primary-fixed p-2 text-primary" aria-hidden="true">notifications</span>
        <div><h3 className="font-heading font-semibold text-content">Coming up</h3><p className="text-xs text-content-muted">Today and the next 6 days, plus anything overdue.</p></div>
      </div>
      {count ? <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <a href="#horizon-bills" onClick={onShowBills} className="rounded-lg border border-outline-variant p-3 hover:border-primary">
          <p className="font-semibold text-content">Bills</p>
          <p className="mt-1 text-sm text-content-muted">{bills.overdue} overdue · {bills.today} today · {bills.upcoming} coming up</p>
          {bills.items[0] && <p className="mt-2 hidden text-sm text-primary lg:block">{bills.items[0].label} · {dateLabel(bills.items[0].dueDate)}</p>}
        </a>
        <a href="#horizon-income" onClick={onShowIncome} className="rounded-lg border border-outline-variant p-3 hover:border-primary">
          <p className="font-semibold text-content">Expected money</p>
          <p className="mt-1 text-sm text-content-muted">{income.overdue} past expected date · {income.today} today · {income.upcoming} coming up</p>
          {income.items[0] && <p className="mt-2 hidden text-sm text-primary lg:block">{income.items[0].label} · {dateLabel(income.items[0].dueDate)}</p>}
        </a>
      </div> : <p className="mt-3 text-sm text-content-muted">Nothing needs your attention in this window. Add any bills or expected receipts you know about.</p>}
    </section>
  )
}

function ReceiptRow({ receipt: c, plan, funds, today, disabled, format, run, onEdit }) {
  const [selecting, setSelecting] = useState(false)
  const stopped = isStoppedOccurrence(plan, c)
  const linked = new Set(funds.receipts.filter(other => other.id !== c.id && other.status === 'received').map(other => other.payment.key))
  const matches = funds.movements.filter(m => m.valid && m.kind === 'income' && m.effect === 'count' && m.date <= today && m.cents === c.cents && !linked.has(m.key))
  const status = c.paymentIssue ? 'Receipt needs review' : c.status === 'expected' ? (c.dueDate < today ? 'Past expected date' : c.dueDate === today ? 'Expected today' : 'Expected') : c.status === 'received' ? 'Received' : 'Cancelled'
  return <article className="space-y-2 rounded-xl border border-outline-variant p-3">
    <div className="flex flex-wrap justify-between gap-2">
      <div className="min-w-0"><p className="break-words font-semibold text-content">{c.label}</p><p className="text-xs text-content-muted">{dateLabel(c.dueDate)} · {status}</p></div>
      <p className="font-semibold tabular-nums text-content">{format(c.cents)}</p>
    </div>
    {c.paymentIssue && <p role="status" className="rounded-lg bg-surface-container-low p-2 text-sm text-content">This linked income changed or was removed. Reconcile it before using a scheduled-income scenario.</p>}
    {c.status === 'received' && !c.paymentIssue && <p className={muted}>Already recorded in your money activity; not counted again as expected income.</p>}
    <div className="flex flex-wrap gap-2">
      {c.status === 'expected' && <>
        <Button variant="secondary" disabled={disabled} onClick={() => onEdit(c)}>Edit receipt</Button>
        <Button variant="ghost" disabled={disabled} onClick={() => run(() => horizonService.setReceiptStatus(c.id, 'cancelled'))}>Cancel receipt</Button>
      </>}
      {(c.status === 'expected' || c.paymentIssue) && <Button variant="secondary" disabled={disabled} onClick={() => setSelecting(v => !v)}>{selecting ? 'Hide income entries' : 'Link recorded income'}</Button>}
      {c.status !== 'expected' && !stopped && <Button variant="secondary" disabled={disabled} onClick={() => run(() => horizonService.setReceiptStatus(c.id, 'expected'), () => setSelecting(false))}>Reopen receipt</Button>}
      {stopped && c.status === 'received' && <Button variant="secondary" disabled={disabled} onClick={() => run(() => horizonService.setReceiptStatus(c.id, 'cancelled'), () => setSelecting(false))}>Remove income link &amp; keep cancelled</Button>}
    </div>
    {selecting && (c.status === 'expected' || c.paymentIssue) && <form className="space-y-2" onSubmit={event => {
      event.preventDefault()
      const { income } = formValues(event)
      run(() => horizonService.linkReceipt(c.id, income, today), () => setSelecting(false))
    }}>
      <p className={muted}>Link money you actually received. If the amount differs, edit this occurrence first. No new income entry is created.</p>
      {matches.length ? <>
        <label className="block text-sm font-semibold text-content">Recorded income
          <select name="income" className={selectClass} required defaultValue="" disabled={disabled}>
            <option value="" disabled>Choose income</option>
            {matches.map(m => <option key={m.key} value={m.key}>{dateLabel(m.date)} · {m.label} · {format(m.cents)}</option>)}
          </select>
        </label>
        <Button type="submit" disabled={disabled}>Confirm income link</Button>
      </> : <p className={muted}>No matching entry yet. <Link to="/income" className="font-semibold text-primary">Record income</Link> when it actually arrives.</p>}
    </form>}
  </article>
}

export function ExpectedIncome({ funds, plan, today, format, disabled, run }) {
  const [editing, setEditing] = useState(null)
  const [formOpen, setFormOpen] = useState(false)
  const [limit, setLimit] = useState(6)
  const [historyLimit, setHistoryLimit] = useState(0)
  const ordered = [...funds.receipts].sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  const pending = ordered.filter(c => c.status === 'expected' || c.paymentIssue).sort((a, b) => Number(b.paymentIssue) - Number(a.paymentIssue))
  const history = ordered.filter(c => c.status !== 'expected' && !c.paymentIssue).reverse()
  const onEdit = c => { setEditing(c); setFormOpen(true) }
  return <div className="scroll-mt-4">
    <SectionCard title="Expected money (optional)" description="Plan around possible income, even when the timing is uncertain.">
      <div className="space-y-3">
        <p className={muted}>Add salary, allowance, freelance payments or other money you might receive. None of it increases your tracked money or main spending estimate until actual income is recorded. No income schedule is required.</p>
        {!formOpen && <Button disabled={disabled} onClick={() => { setEditing(null); setFormOpen(true) }}>Add expected income</Button>}
        {formOpen && <form key={editing?.id ?? 'new'} className="space-y-3 rounded-xl border border-outline-variant bg-surface-container-low p-3" onSubmit={event => {
          event.preventDefault()
          const values = formValues(event)
          run(() => editing ? horizonService.saveReceipt({ id: editing.id, ...values }) : horizonService.saveSchedule({ kind: 'income', ...values }, today), () => { setFormOpen(false); setEditing(null) })
        }}>
          <Input id="horizon-income-label" name="label" label="What might you receive?" placeholder="e.g. Freelance payment" required maxLength={80} defaultValue={editing?.label ?? ''} disabled={disabled} />
          <div className="grid gap-3 sm:grid-cols-2">
            <Input id="horizon-income-amount" name="amount" label={'Expected amount (' + plan.currency + ')'} {...moneyInput} required defaultValue={editing ? asAmount(editing.cents) : ''} disabled={disabled} />
            {!editing && <Input id="horizon-income-date" name="dueDate" label="Expected date" type="date" defaultValue={today} required disabled={disabled} />}
          </div>
          {editing ? <p className={muted}>Changes apply to this occurrence only. To change its date, cancel it and add a replacement.</p> : <ScheduleFields prefix="horizon-income" disabled={disabled} />}
          <div className="flex gap-2"><Button type="submit" disabled={disabled}>Save expected income</Button><Button variant="ghost" onClick={() => setFormOpen(false)}>Cancel</Button></div>
        </form>}
        <ScheduleList {...{ plan, today, format, disabled, run }} kind="income" />
        {!pending.length && <p className={muted}>No open expected receipts.</p>}
        {pending.slice(0, limit).map(c => <ReceiptRow key={c.id} receipt={c} {...{ plan, funds, today, disabled, format, run, onEdit }} />)}
        {pending.length > limit && <Button variant="ghost" onClick={() => setLimit(n => n + 6)}>Show more expected receipts ({pending.length - limit})</Button>}
        {history.length > 0 && <Button variant="ghost" onClick={() => setHistoryLimit(n => n ? 0 : 6)}>{historyLimit ? 'Hide' : 'Show'} received &amp; cancelled ({history.length})</Button>}
        {history.slice(0, historyLimit).map(c => <ReceiptRow key={c.id} receipt={c} {...{ plan, funds, today, disabled, format, run, onEdit }} />)}
        {historyLimit > 0 && history.length > historyLimit && <Button variant="ghost" onClick={() => setHistoryLimit(n => n + 6)}>Show more receipt history</Button>}
      </div>
    </SectionCard>
  </div>
}
