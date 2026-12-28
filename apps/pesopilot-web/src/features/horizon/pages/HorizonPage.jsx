import { useEffect, useState } from 'react'
import { liveQuery } from 'dexie'
import { Link } from 'react-router-dom'
import { PageHeader, SectionCard, StatCard } from '@/components/dashboard'
import { useCompactViewport } from '@/components/layout/useCompactViewport.js'
import { MobileDisclosure } from '@/components/layout/MobileDisclosure.jsx'
import { Button } from '@/components/ui/Button.jsx'
import { Input } from '@/components/ui/Input.jsx'
import { LoadingState } from '@/components/ui/LoadingState.jsx'
import { ErrorState } from '@/components/ui/ErrorState.jsx'
import { cutoffService } from '@/features/salary-cutoff/services/cutoffService.js'
import { localDate, shiftDate, isIsoDate } from '@/features/rhythm/services/rhythmModel.js'
import { calculateHorizon, defaultHorizonTarget, parseMoney, simulateHorizon } from '../services/horizonModel.js'
import { isStoppedOccurrence } from '../services/recurrenceModel.js'
import { horizonService } from '../services/horizonService.js'
import { HorizonAiCard } from '../components/HorizonAiCard.jsx'
import { buildHorizonExplanationSnapshot } from '../services/horizonAiService.js'
import { ExpectedIncome, PlanningReminders, ScheduleFields, ScheduleList } from '../components/RecurringPlanning.jsx'

const muted = 'text-sm leading-relaxed text-content-muted'
const moneyInput = { inputMode: 'decimal', placeholder: '0.00', type: 'text' }
const asAmount = cents => (cents / 100).toFixed(2)
const formValues = event => Object.fromEntries(new FormData(event.currentTarget))
const formatDate = date => isIsoDate(date) ? new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(date + 'T00:00:00Z')) : 'Invalid date'

function Notice({ children }) {
  return <div role="status" className="rounded-xl border border-outline-variant bg-surface-container-low p-3 text-sm leading-relaxed text-content">{children}</div>
}

function FundsForm({ plan, funds, today, disabled, run }) {
  const [editing, setEditing] = useState(false)
  const needsAnchor = ['unknown', 'reconfirm'].includes(funds.status)
  const showForm = needsAnchor || editing
  return (
    <SectionCard title="1. Starting money" description="Tell us what you actually had, not what you expect to earn.">
      <div className="space-y-3">
        {funds.status === 'reconfirm' && <Notice>Your history or currency changed. Check your records and enter the starting amount again before using forecasts.</Notice>}
        {showForm ? (
          <form className="space-y-3" onSubmit={event => {
            event.preventDefault()
            const values = formValues(event)
            run(() => horizonService.confirmFunds({ amount: values.amount, date: values.date }, today), () => setEditing(false))
          }}>
            <p className={muted}>Choose a date and enter the money you had at the <strong>start of that day</strong>, before its recorded activity. Include cash and accounts you track. Leave out credit limits and savings already set aside. Use zero only if you really had no money.</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <Input id="horizon-anchor-amount" name="amount" label={'Starting money (' + plan.currency + ')'} {...moneyInput} required defaultValue={plan.anchor && funds.status !== 'reconfirm' ? asAmount(plan.anchor.cents) : ''} disabled={disabled} />
              <Input id="horizon-anchor-date" name="date" label="Starting date" type="date" required max={today} defaultValue={plan.anchor?.date ?? today} disabled={disabled} />
            </div>
            <p className={muted}>Sulyap adds real income and deducts recorded payments and savings from that date through today. Older activity is already included in your starting amount. Record only movements in or out of your tracked money.</p>
            <Button type="submit" disabled={disabled}>Confirm starting money</Button>
            {!needsAnchor && <Button className="ml-2" variant="ghost" onClick={() => setEditing(false)}>Cancel</Button>}
          </form>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className={muted}>Starting amount confirmed for {formatDate(plan.anchor?.date)}.</p>
            <Button variant="secondary" onClick={() => setEditing(true)} disabled={disabled}>Update starting money</Button>
          </div>
        )}
      </div>
    </SectionCard>
  )
}

function MovementReview({ funds, plan, today, format, disabled, run }) {
  const [expanded, setExpanded] = useState(false)
  const eligible = funds.movements.filter(m => !isIsoDate(m.date) || m.date <= today)
  const reviewKeys = new Set(funds.unresolved.map(m => m.key))
  const visible = expanded ? eligible : eligible.filter(m => reviewKeys.has(m.key))
  return (
    <SectionCard title="Review money movements" description="Keep your balance accurate without changing your original records.">
      <div className="space-y-3">
        <p className={muted}>Credit card purchases and unclear payment methods need a review. Exclude money moving between accounts you track, and any duplicate record. A credit card purchase is not cash leaving today; add its outstanding bill separately.</p>
        {funds.unresolved.length > 0 && <Notice>{funds.unresolved.length} record(s) need your review before Horizon can calculate your funds.</Notice>}
        {visible.map(m => (
          <div key={m.key} className="space-y-2 rounded-lg border border-outline-variant p-3">
            <div className="flex flex-wrap justify-between gap-2">
              <div className="min-w-0 break-words">
                <p className="text-sm font-semibold text-content">{m.label}</p>
                <p className="text-xs text-content-muted">{m.kind} · {formatDate(m.date)}{m.paymentMethod ? ' · ' + m.paymentMethod : ''}</p>
                <p className="text-xs text-content-muted">{m.effect === 'review' ? 'Needs review' : m.effect === 'count' ? 'Counts toward tracked funds' : 'Excluded from tracked funds'}{plan.anchor && isIsoDate(m.date) && m.date < plan.anchor.date ? ' · before starting date' : ''}</p>
              </div>
              <span className="font-semibold text-content">{m.cents === null ? 'Invalid amount' : format(m.cents)}</span>
            </div>
            {!m.valid ? <p className={muted}>Correct this record in its original ledger.</p> : (
              <div className="flex flex-wrap gap-2">
                {m.paymentMethod !== 'Credit Card' && <Button variant="secondary" disabled={disabled || m.effect === 'count'} onClick={() => run(() => horizonService.reviewMovement(m.key, 'count', today))}>Counts as {m.kind === 'income' ? 'money in' : 'money out'}</Button>}
                <Button variant="secondary" disabled={disabled || m.effect === 'exclude'} onClick={() => run(() => horizonService.reviewMovement(m.key, 'exclude', today))}>Does not move tracked money</Button>
              </div>
            )}
          </div>
        ))}
        {!visible.length && <p className={muted}>No records currently need review.</p>}
        {eligible.length > 0 && <Button variant="ghost" onClick={() => setExpanded(v => !v)}>{expanded ? 'Show only needed reviews' : 'Review all recorded movements (' + eligible.length + ')'}</Button>}
      </div>
    </SectionCard>
  )
}

function CommitmentRow({ commitment: c, plan, funds, today, disabled, format, run, onEdit }) {
  const [selecting, setSelecting] = useState(false)
  const stopped = isStoppedOccurrence(plan, c)
  const linkedElsewhere = new Set(funds.commitments.filter(other => other.id !== c.id && other.status === 'paid').map(other => other.payment.key))
  const matches = funds.movements.filter(m => m.valid && m.kind === 'expense' && m.effect === 'count' && m.date <= today && m.cents === c.cents && !linkedElsewhere.has(m.key))
  const status = c.paymentIssue ? 'Payment needs review' : c.status === 'pending' ? (c.dueDate < today ? 'Overdue' : c.dueDate === today ? 'Due today' : 'Upcoming') : c.status === 'paid' ? 'Paid' : 'Cancelled'
  return (
    <article className="space-y-2 rounded-xl border border-outline-variant p-3">
      <div className="flex justify-between gap-3">
        <div className="min-w-0">
          <p className="break-words font-semibold text-content">{c.label}</p>
          <p className="text-xs text-content-muted">Due {formatDate(c.dueDate)} · {status}</p>
        </div>
        <p className="shrink-0 font-semibold tabular-nums text-content">{format(c.cents)}</p>
      </div>
      {c.paymentIssue && <Notice>The linked expense changed or was removed. Link the actual payment again or {stopped ? 'clear its link and keep it cancelled' : 'reopen this bill'} before continuing.</Notice>}
      {c.status === 'paid' && !c.paymentIssue && <p className={muted}>Already counted in actual money activity, or in your starting amount if paid earlier.</p>}
      <div className="flex flex-wrap gap-2">
        {c.status === 'pending' && <>
          <Button variant="secondary" disabled={disabled} onClick={() => onEdit(c)}>Edit</Button>
          <Button variant="ghost" disabled={disabled} onClick={() => run(() => horizonService.setCommitmentStatus(c.id, 'cancelled'))}>Cancel bill</Button>
        </>}
        {(c.status === 'pending' || c.paymentIssue) && <Button variant="secondary" disabled={disabled} onClick={() => setSelecting(v => !v)}>{selecting ? 'Hide payments' : 'Link recorded payment'}</Button>}
        {c.status !== 'pending' && !stopped && <Button variant="secondary" disabled={disabled} onClick={() => run(() => horizonService.setCommitmentStatus(c.id, 'pending'), () => setSelecting(false))}>Reopen bill</Button>}
        {stopped && c.status === 'paid' && <Button variant="secondary" disabled={disabled} onClick={() => run(() => horizonService.setCommitmentStatus(c.id, 'cancelled'), () => setSelecting(false))}>Remove payment link &amp; keep cancelled</Button>}
      </div>
      {selecting && (c.status === 'pending' || c.paymentIssue) && (
        <form className="space-y-2" onSubmit={event => {
          event.preventDefault()
          const { payment } = formValues(event)
          run(() => horizonService.linkPayment(c.id, payment, today), () => setSelecting(false))
        }}>
          <p className={muted}>Choose one recorded cash payment for this exact amount. Linking does not create another expense.</p>
          {matches.length ? <>
            <label className="block text-sm font-semibold text-content">Recorded payment
              <select name="payment" className="mt-1 min-h-11 w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-2 text-sm" required defaultValue="" disabled={disabled}>
                <option value="" disabled>Choose payment</option>
                {matches.map(m => <option key={m.key} value={m.key}>{formatDate(m.date)} · {m.label} · {format(m.cents)}</option>)}
              </select>
            </label>
            <Button type="submit" disabled={disabled}>Confirm payment link</Button>
          </> : <p className={muted}>No matching payment yet. <Link className="font-semibold text-primary" to="/expenses">Record the expense</Link> first or review its payment method.</p>}
        </form>
      )}
    </article>
  )
}

function Commitments({ funds, plan, today, format, disabled, run }) {
  const [editing, setEditing] = useState(null)
  const [historyLimit, setHistoryLimit] = useState(0)
  const [limit, setLimit] = useState(6)
  const [formOpen, setFormOpen] = useState(false)
  const ordered = [...funds.commitments].sort((a, b) => a.dueDate.localeCompare(b.dueDate))
  const pending = ordered.filter(c => c.status === 'pending' || c.paymentIssue).sort((a, b) => Number(b.paymentIssue) - Number(a.paymentIssue))
  const history = ordered.filter(c => c.status !== 'pending' && !c.paymentIssue).reverse()
  const beginEdit = c => { setEditing(c); setFormOpen(true) }
  return (
    <div><SectionCard title="2. Bills & commitments" description="Money you still need to pay, whether or not a payday is coming.">
      <div className="space-y-3">
        <p className={muted}>Add rent, utilities, debt payments or other planned obligations. Only unpaid amounts affect Horizon. Choose a one-time bill or a repeating schedule. Only the planned occurrences repeat; actual payments must be recorded and linked.</p>
        {!formOpen && <Button disabled={disabled} onClick={() => { setEditing(null); setFormOpen(true) }}>Add a bill</Button>}
        {formOpen && (
          <form key={editing?.id ?? 'new'} className="space-y-3 rounded-xl border border-outline-variant bg-surface-container-low p-3" onSubmit={event => {
            event.preventDefault()
            const values = formValues(event)
            run(() => !editing && values.frequency !== 'once' ? horizonService.saveSchedule({ kind: 'bill', ...values }, today) : horizonService.saveCommitment({ id: editing?.id, ...values }), () => { setFormOpen(false); setEditing(null) })
          }}>
            <Input id="horizon-bill-label" name="label" label="What is it for?" placeholder="e.g. Rent" maxLength={80} required defaultValue={editing?.label ?? ''} disabled={disabled} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Input id="horizon-bill-amount" name="amount" label={'Amount (' + plan.currency + ')'} {...moneyInput} required defaultValue={editing ? asAmount(editing.cents) : ''} disabled={disabled} />
              <Input id="horizon-bill-date" name="dueDate" label="Due date" type="date" required defaultValue={editing?.dueDate ?? today} readOnly={Boolean(editing?.scheduleId)} disabled={disabled} />
            </div>
            {!editing && <ScheduleFields prefix="horizon-bill" disabled={disabled} />}
            {editing?.scheduleId && <p className={muted}>Change this occurrence only. To move its date, cancel it and add a replacement.</p>}
            <Button type="submit" disabled={disabled}>Save bill</Button>
            <Button variant="ghost" className="ml-2" onClick={() => setFormOpen(false)}>Cancel</Button>
          </form>
        )}
        <ScheduleList {...{ plan, today, disabled, format, run }} kind="bill" />
        {!pending.length && <p className={muted}>No unpaid bills are recorded. Add any you know about.</p>}
        {pending.slice(0, limit).map(c => <CommitmentRow key={c.id} commitment={c} {...{ plan, funds, today, disabled, format, run }} onEdit={beginEdit} />)}
        {pending.length > limit && <Button variant="ghost" onClick={() => setLimit(n => n + 6)}>Show more bills ({pending.length - limit})</Button>}
        {history.length > 0 && <Button variant="ghost" onClick={() => setHistoryLimit(n => n ? 0 : 6)}>{historyLimit ? 'Hide' : 'Show'} paid & cancelled ({history.length})</Button>}
        {history.slice(0, historyLimit).map(c => <CommitmentRow key={c.id} commitment={c} {...{ plan, funds, today, disabled, format, run }} onEdit={beginEdit} />)}
        {historyLimit > 0 && history.length > historyLimit && <Button variant="ghost" onClick={() => setHistoryLimit(n => n + 6)}>Show more bill history</Button>}
      </div>
    </SectionCard></div>
  )
}

function Scenario({ plan, funds, today, targetDate, format }) {
  const [daily, setDaily] = useState('')
  const [extra, setExtra] = useState('')
  const [receipt, setReceipt] = useState('')
  const [receiptDate, setReceiptDate] = useState(today)
  const [includeScheduled, setIncludeScheduled] = useState(false)
  let results = null
  let error = ''
  try {
    results = simulateHorizon({ plan, funds, today, targetDate,
      dailyCents: parseMoney(daily || '0'), extraCents: parseMoney(extra || '0'),
      possibleIncomeCents: parseMoney(receipt || '0'), possibleIncomeDate: receiptDate, includeExpectedIncome: includeScheduled })
  } catch (err) { error = err.message }
  function resultCard(label, result) {
    return <div className="rounded-xl border border-outline-variant bg-surface-container-low p-3">
      <p className="text-sm font-semibold text-content">{label}</p>
      <p className="my-2 break-words font-heading text-xl font-bold text-content">{format(result.endingCents)}</p>
      <p className={muted}>Estimated money at the end</p>
      <p className="mt-2 text-sm text-content">{result.firstCashShortfall ? 'Cash runs short on ' + formatDate(result.firstCashShortfall) : 'No cash shortfall in this scenario'}</p>
      <p className={muted}>{result.firstReserveBreach ? 'Protected amount falls short on ' + formatDate(result.firstReserveBreach) : 'Protected amount stays intact'}</p>
    </div>
  }
  return (
    <SectionCard title="What if…?" description="Try a different tomorrow without changing your records.">
      <div className="space-y-3">
        <p className={muted}>Include any remaining spending today, then the same daily amount through your review date. Separate costs from bills already listed. Possible income is never counted in your main forecast.</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <Input id="horizon-daily" label="Daily spending" {...moneyInput} value={daily} onChange={e => setDaily(e.target.value)} />
          <Input id="horizon-extra" label="Extra cost today" {...moneyInput} value={extra} onChange={e => setExtra(e.target.value)} />
          <Input id="horizon-receipt" label="Money I might receive" {...moneyInput} value={receipt} onChange={e => setReceipt(e.target.value)} />
          <Input id="horizon-receipt-date" label="Possible receipt date" type="date" min={today} max={targetDate} value={receiptDate} onChange={e => setReceiptDate(e.target.value)} />
        </div>
        {funds.receipts.some(c => c.status === 'expected' && c.dueDate >= today && c.dueDate <= targetDate) && <label className="flex items-start gap-2 rounded-lg border border-outline-variant p-3 text-sm text-content">
          <input type="checkbox" checked={includeScheduled} disabled={Boolean(funds.receiptIssues.length)} onChange={e => setIncludeScheduled(e.target.checked)} />
          <span>Also compare a scenario where scheduled income arrives on time. Link any already received money first. This is separate from the possible receipt entered above.</span>
        </label>}
        {funds.receiptIssues.length > 0 && <Notice>Review changed income links before using the scheduled-income scenario.</Notice>}
        {error ? <p role="alert" className="text-sm text-error">{error}</p> : results && <div className="grid gap-3 sm:grid-cols-2">
          {resultCard('Without possible income', results.withoutReceipt)}
          {results.withReceipt && resultCard('If that income arrives', results.withReceipt)}
          {results.withScheduledReceipts && resultCard('If scheduled income arrives on time', results.withScheduledReceipts)}
        </div>}
        <p className="text-xs text-content-muted">Overdue bills count today; a same-day bill or spending is assumed to happen before a possible receipt. Scenarios are estimates, not scheduled transactions.</p>
      </div>
    </SectionCard>
  )
}

export function HorizonPage() {
  const compact = useCompactViewport()
  const [billsOpen, setBillsOpen] = useState(null)
  const [receiptsOpen, setReceiptsOpen] = useState(null)
  const [today, setToday] = useState(localDate)
  const [state, setState] = useState(null)
  const [target, setTarget] = useState('')
  const [defaultTarget, setDefaultTarget] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    const refresh = () => setToday(localDate())
    window.addEventListener('focus', refresh)
    const timer = setInterval(refresh, 30000)
    return () => { window.removeEventListener('focus', refresh); clearInterval(timer) }
  }, [])
  useEffect(() => {
    let live = true
    cutoffService.findCurrentCutoff(today).then(period => {
      if (!live) return
      setDefaultTarget(defaultHorizonTarget(today, period))
    }).catch(() => { if (live) setDefaultTarget(shiftDate(today, 6)) })
    const subscription = liveQuery(() => horizonService.load(today)).subscribe({
      next: data => setState({ ...data, today }),
      error: err => setState({ error: err.message, today }),
    })
    return () => { live = false; subscription.unsubscribe() }
  }, [today])
  async function run(action, onSuccess) {
    setSaving(true)
    setError('')
    try {
      await action()
      setState({ ...await horizonService.load(today), today })
      onSuccess?.()
    } catch (err) { setError(err.message) }
    finally { setSaving(false) }
  }
  if (!state || state.today !== today || !defaultTarget) return <LoadingState label="Loading your Horizon" />
  if (state.error) return <ErrorState title="Unable to read your Horizon" message={state.error} />
  const { plan, funds, currency } = state
  const targetDate = target || (defaultTarget >= today ? defaultTarget : today)
  const format = cents => cents === null ? '—' : new Intl.NumberFormat('en-PH', { currency: plan.currency, style: 'currency' }).format(cents / 100)
  const disabled = saving || funds.status === 'currency_mismatch'
  let horizon
  let targetError
  try { horizon = calculateHorizon({ plan, funds, today, targetDate }) } catch (err) { targetError = err.message }
  const explanation = buildHorizonExplanationSnapshot({ plan, funds, horizon, today, targetDate })
  return (
    <main className="space-y-4">
      <PageHeader eyebrow="Your money, your pace" title="Horizon" description="A glimpse into tomorrow, no matter how or when you receive money." />
      {compact ? <section className="pesopilot-balance-hero" aria-label="Horizon estimate">
        <div className="pesopilot-balance-decoration" aria-hidden="true" />
        <div className="relative space-y-2">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#E3F0FC]">{horizon?.status === 'ready' && horizon.shortfallCents > 0 ? 'Estimated shortfall' : 'Flexible spending room'}</p>
          {horizon?.status === 'ready' ? <>
            <p className="break-words font-heading text-3xl font-bold tabular-nums text-white">{format(horizon.shortfallCents > 0 ? horizon.shortfallCents : horizon.roomCents)}</p>
            <p className="text-sm text-[#E3F0FC]">Until {formatDate(targetDate)} · After listed bills and protected money. Expected income is excluded.</p>
            {horizon.shortfallCents > 0 && <p className="rounded-lg bg-white/15 p-2 text-sm font-semibold text-white">No flexible room in this estimate.</p>}
            {horizon.laterCents > 0 && <p className="text-xs text-[#E3F0FC]">Bills after this date: {format(horizon.laterCents)}</p>}
          </> : <>
            <p className="font-heading text-xl font-bold text-white">Estimate needs a check</p>
            <p className="text-sm text-[#E3F0FC]">{targetError ?? (horizon?.status === 'review_payments' ? 'Review changed bill payments before forecasting.' : 'Confirm your starting money, currency and movements to continue.')}</p>
          </>}
          {funds.status === 'ready' && <p className="border-t border-white/20 pt-2 text-sm text-[#E3F0FC]">Estimated tracked money: <strong className="break-words text-white">{format(funds.balanceCents)}</strong> · not a bank balance</p>}
        </div>
      </section> : <section className="pesopilot-balance-hero">
        <div className="pesopilot-balance-decoration" aria-hidden="true" />
        <div className="relative space-y-3">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#E3F0FC]">Estimated tracked money as of {formatDate(today)}</p>
          <p className="break-words font-heading text-3xl font-bold tabular-nums text-white sm:text-4xl">{format(funds.balanceCents)}</p>
          <p className="max-w-prose text-sm leading-relaxed text-[#E3F0FC]">{funds.status === 'ready' ? 'Based on starting money and actual recorded activity, not a live bank balance.' : 'Your estimate is unavailable until starting money and records are confirmed.'}</p>
          {funds.status === 'ready' && <div className="grid grid-cols-1 gap-2 border-t border-white/20 pt-3 text-sm text-white sm:grid-cols-3">
            <span>Received <strong>{format(funds.incomeCents)}</strong></span><span>Spent <strong>{format(funds.expenseCents)}</strong></span><span>Saved separately <strong>{format(funds.savingsCents)}</strong></span>
          </div>}
        </div>
      </section>}
      {error && <div role="alert" className="rounded-lg border border-error/30 bg-error-container/40 p-3 text-sm text-error">{error}</div>}
      {funds.status === 'currency_mismatch' && <Notice>Your Horizon plan uses {plan.currency}, but Settings uses {currency}. No conversion is assumed. Return to {plan.currency} in <Link className="font-semibold text-primary" to="/settings">Settings</Link> and check that your recorded amounts use that currency.</Notice>}
      <PlanningReminders funds={funds} today={today} onShowBills={() => setBillsOpen(true)} onShowIncome={() => setReceiptsOpen(true)} />
      <MobileDisclosure title="Starting money" summary={funds.status === 'unknown' || funds.status === 'reconfirm' ? 'Confirmation required' : 'Review your starting amount and date'} defaultOpen={['unknown', 'reconfirm'].includes(funds.status)}>
        <FundsForm {...{ plan, funds, today, disabled, run }} />
      </MobileDisclosure>
      <MobileDisclosure title="Money movements" summary={funds.unresolved.length ? funds.unresolved.length + ' records need review' : 'Check what counts toward your tracked money'} defaultOpen={funds.unresolved.length > 0}>
        <MovementReview {...{ plan, funds, today, disabled, format, run }} />
      </MobileDisclosure>
      <MobileDisclosure id="horizon-bills" title="Bills & commitments" summary={funds.paymentIssues.length ? funds.paymentIssues.length + ' payment links need review' : funds.commitments.filter(c => c.status === 'pending').length + ' unpaid bills · add or review'} defaultOpen={funds.paymentIssues.length > 0} open={billsOpen} onOpenChange={setBillsOpen}>
        <Commitments {...{ plan, funds, today, disabled, format, run }} />
      </MobileDisclosure>
      <MobileDisclosure id="horizon-income" title="Expected money" summary={funds.receiptIssues.length ? funds.receiptIssues.length + ' receipt links need review' : funds.receipts.filter(c => c.status === 'expected').length + ' expected receipts · optional'} defaultOpen={funds.receiptIssues.length > 0} open={receiptsOpen} onOpenChange={setReceiptsOpen}>
        <ExpectedIncome {...{ plan, funds, today, disabled, format, run }} />
      </MobileDisclosure>
      <MobileDisclosure title="Protected money" summary={format(plan.reserveCents) + ' to keep untouched'}>
      <SectionCard title="3. Money to keep untouched" description="An optional minimum you want to leave in your tracked money.">
        <form className="space-y-3" key={plan.reserveCents} onSubmit={event => {
          event.preventDefault()
          const { reserve } = formValues(event)
          run(() => horizonService.setReserve(reserve))
        }}>
          <p className={muted}>Keep a little breathing room. Do not include savings you already set aside outside the tracked money.</p>
          <Input id="horizon-reserve" name="reserve" label={'Protected amount (' + plan.currency + ')'} {...moneyInput} required defaultValue={asAmount(plan.reserveCents)} disabled={disabled} />
          <Button type="submit" variant="secondary" disabled={disabled}>Save protected amount</Button>
        </form>
      </SectionCard>
      </MobileDisclosure>
      <MobileDisclosure title="Estimate breakdown & date" summary={targetError ? 'Check the review date' : 'Bills, protected money and daily average'} defaultOpen={Boolean(targetError)}>
      <SectionCard title="Your breathing room" description="What may be left after known bills and your protected amount.">
        <div className="space-y-3">
          <Input id="horizon-target" label="Look ahead until" type="date" min={today} max={shiftDate(today, 365)} value={targetDate} onChange={e => setTarget(e.target.value)} />
          <p className={muted}>Defaults to your current review date where possible, otherwise seven days including today. No future income is assumed. Add any bills or obligations not yet recorded.</p>
          {targetError ? <p role="alert" className="text-sm text-error">{targetError}</p> : horizon.status !== 'ready' ?
            <Notice>{horizon.status === 'review_payments' ? 'Review the changed payment links above before forecasting.' : 'Confirm your starting money, currency and movements to unlock this estimate.'}</Notice> : <>
              <div className="grid gap-3 sm:grid-cols-2">
                <StatCard label="Bills due" value={format(horizon.dueCents)} helperText="Includes overdue bills" />
                <StatCard label="Keep protected" value={format(horizon.reserveCents)} />
                <StatCard label="Flexible spending room" value={format(horizon.roomCents)} tone="info" />
                <StatCard label="Average available per day" value={format(horizon.dailyCents)} helperText={horizon.days + ' days including today'} tone="info" />
              </div>
              {horizon.expectedCents > 0 && <Notice>Expected income in this window: {format(horizon.expectedCents)}. Not included in your flexible spending room — use What if…? to compare if it arrives.</Notice>}
              {horizon.shortfallCents > 0 && <Notice>You&apos;re short by {format(horizon.shortfallCents)} to cover the listed bills and protected amount. This is an estimate, not a spending recommendation.</Notice>}
              {horizon.laterCents > 0 && <p className={muted}>Recorded/scheduled bills after this date (through the planning window): {format(horizon.laterCents)}. Keep these in mind before spending.</p>}
            </>}
        </div>
      </SectionCard>
      </MobileDisclosure>
      {!saving && <MobileDisclosure title="Understand your Horizon" summary="Local explanation · optional cloud AI" defer><HorizonAiCard snapshot={explanation} format={format} /></MobileDisclosure>}
      {horizon?.status === 'ready' && <MobileDisclosure title="What if…?" summary="Try a different plan without changing records"><Scenario {...{ plan, funds, today, targetDate, format }} /></MobileDisclosure>}
      <p className="pb-3 text-xs leading-relaxed text-content-muted">Private by design. Horizon uses only local records and your choices, works offline, and does not contact Gemini unless you explicitly request an optional cloud explanation.</p>
    </main>
  )
}
