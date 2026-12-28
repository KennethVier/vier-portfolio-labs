import { HomeReminder } from "@/features/grow/Grow.jsx"
import { useEffect, useState } from 'react'
import { liveQuery } from 'dexie'
import { db } from '@/lib/db/dexie.js'
import { Link } from 'react-router-dom'
import { cutoffService } from '@/features/salary-cutoff/services/cutoffService.js'
import { rhythmService } from '@/features/rhythm/services/rhythmService.js'
import { getRhythmName, isIndependentRhythm, localDate } from '@/features/rhythm/services/rhythmModel.js'
import { horizonService } from '@/features/horizon/services/horizonService.js'
import { calculateHorizon, defaultHorizonTarget } from '@/features/horizon/services/horizonModel.js'
import { scheduleReminders } from '@/features/horizon/services/recurrenceModel.js'
import { cashflowService } from '@/features/cashflow/services/cashflowService.js'
import { budgetShockService } from '@/features/budget-shock/services/budgetShockService.js'
import { budgetShockAlertService } from '@/features/budget-shock/services/budgetShockAlertService.js'
import { budgetShockRecommendationService } from '@/features/budget-shock/services/budgetShockRecommendationService.js'
import { budgetRepository } from '@/lib/db/repositories/budgetRepository.js'
import { useSettingsStore } from '@/app/settingsStore.js'
import { LoadingState } from '@/components/ui/LoadingState.jsx'
import { ErrorState } from '@/components/ui/ErrorState.jsx'

const dateLabel = date => new Intl.DateTimeFormat('en-PH', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(new Date(date + 'T00:00:00Z'))
const icon = name => <span aria-hidden="true" className="material-symbols-outlined">{name}</span>

const actions = [
  { label: 'Expense', path: '/expenses', icon: 'receipt_long' },
  { label: 'Income', path: '/income', icon: 'account_balance_wallet' },
  { label: 'Savings', path: '/savings', icon: 'savings' },
]

const setupCopy = {
  unknown: ['Confirm your starting money', 'Tell us what you have today to estimate what you can spend.', 'Set up Horizon'],
  reconfirm: ['Reconfirm starting money', 'Check your starting amount before estimating spending.', 'Review Horizon'],
  review_movements: ['Check your money records', 'Some recorded activity needs review before we can estimate spending.', 'Review Horizon'],
  review_payments: ['Check your bill payments', 'Review changed payment links before we estimate spending.', 'Review Horizon'],
  currency_mismatch: ['Check your currency', 'Your plan and Settings use different currencies.', 'Review Horizon'],
  unavailable: ['Horizon needs a check', 'Your spending estimate is unavailable right now.', 'Open Horizon'],
}

async function loadHome(today) {
  const period = await cutoffService.readCurrentCutoff(today)
  const [activity, planning, risk] = await Promise.all([
    rhythmService.loadActivity(period, today),
    (async () => {
      try {
        const { plan, funds, currency } = await horizonService.load(today)
        const targetDate = defaultHorizonTarget(today, period)
        return { horizon: calculateHorizon({ plan, funds, today, targetDate }), reminders: scheduleReminders(funds, today), currency }
      } catch {
        return { horizon: { status: 'unavailable' }, reminders: null }
      }
    })(),
    (async () => {
      if (!period || isIndependentRhythm(period)) return null
      // Keep urgent legacy payday risk visible using the existing deterministic
      // engine without writing notification state from a reactive read.
      try {
        const [{ forecast }, budgets] = await Promise.all([
          cashflowService.calculateForecastForCutoff(period.id, today),
          budgetRepository.findByCutoff(period.id),
        ])
        if (!forecast) return null
        const riskResult = budgetShockService.calculateRiskOnly(forecast, budgets)
        return { riskResult, recommendation: budgetShockRecommendationService.generateRecommendation(riskResult, forecast) }
      } catch { return null }
    })(),
  ])
  return { period, activity, planning, risk: risk?.riskResult, recommendation: risk?.recommendation, today }
}

function BreathingRoom({ planning, format }) {
  const { horizon } = planning
  const ready = horizon.status === 'ready'
  const short = ready && horizon.shortfallCents > 0
  const [title, description, action] = setupCopy[horizon.status] ?? setupCopy.unavailable
  return (
    <section aria-label="Spending estimate" className="pesopilot-balance-hero">
      <div className="pesopilot-balance-decoration" aria-hidden="true" />
      <div className="relative space-y-2.5">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-[#E3F0FC]">{icon('wb_twilight')} HORIZON</div>
        {ready ? <>
          <h2 className="text-sm font-medium text-[#E3F0FC]">{short ? 'Estimated shortfall' : 'Flexible spending room'} until {dateLabel(horizon.targetDate)}</h2>
          <p className="break-words font-heading text-[clamp(1.6rem,7vw,2.15rem)] font-bold leading-tight text-white tabular-nums">{format((short ? horizon.shortfallCents : horizon.roomCents) / 100)}</p>
          <p className="text-xs leading-relaxed text-[#E3F0FC]">{short ? 'No flexible room after listed bills and protected money. Expected income is not included.' : 'After listed bills and protected money. Expected income is not included.'}</p>
        </> : <>
          <h2 className="font-heading text-xl font-bold leading-snug text-white">{title}</h2>
          <p className="text-sm leading-relaxed text-[#E3F0FC]">{description}</p>
        </>}
        <Link to="/horizon" className="flex min-h-11 w-fit items-center gap-2 rounded-lg bg-white/15 px-3 py-2 text-sm font-semibold text-white">{ready ? 'View Horizon' : action}{icon('arrow_forward')}</Link>
      </div>
    </section>
  )
}

function Attention({ reminders, risk }) {
  const urgentRisk = ['red', 'orange'].includes(risk?.level)
  const billCount = (reminders?.bills.overdue ?? 0) + (reminders?.bills.today ?? 0)
  const upcoming = reminders?.bills.upcoming ?? 0
  const receiptCount = reminders?.income.items.length ?? 0
  if (!urgentRisk && !billCount && !upcoming && !receiptCount) return null
  return (
    <section aria-label="Needs attention" className="overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest">
      {urgentRisk && <Link to="/cashflow" className="flex min-h-11 items-center gap-2 px-3 py-2.5 text-sm font-semibold text-content">
        <span className="text-error">{icon('warning')}</span>
        <span className="min-w-0 flex-1">{risk.level === 'red' ? 'Review payday cashflow risk' : 'Payday spending needs attention'}</span>{icon('chevron_right')}
      </Link>}
      {Boolean(billCount || upcoming || receiptCount) && <Link to="/horizon" className={`flex min-h-11 items-center gap-2 px-3 py-2.5 text-sm font-semibold text-content ${urgentRisk ? 'border-t border-outline-variant' : ''}`}>
        <span className="text-primary">{icon('event_upcoming')}</span>
        <span className="min-w-0 flex-1">{billCount ? `${billCount} ${billCount === 1 ? 'bill' : 'bills'} due or overdue` : upcoming ? `${upcoming} upcoming ${upcoming === 1 ? 'bill' : 'bills'}` : `${receiptCount} expected ${receiptCount === 1 ? 'receipt' : 'receipts'} to review`}</span>{icon('chevron_right')}
      </Link>}
    </section>
  )
}

export function MobileHomePage() {
  const currency = useSettingsStore(state => state.settings?.currency ?? 'PHP')
  const [today, setToday] = useState(localDate)
  const [state, setState] = useState(null)
  useEffect(() => {
    const refresh = () => setToday(localDate())
    const timer = setInterval(refresh, 30000)
    window.addEventListener('focus', refresh)
    return () => { clearInterval(timer); window.removeEventListener('focus', refresh) }
  }, [])
  useEffect(() => {
    let active = true
    let subscription
    const fail = () => { if (active) setState({ error: true, today }) }
    // Advance period lifecycle outside the read-only observable; then read one
    // consistent snapshot and react to ledger, plan or period changes.
    cutoffService.syncCutoffLifecycle(today).then(() => {
      if (!active) return
      subscription = liveQuery(() => db.transaction('r', [db.salary_cutoffs, db.settings, db.income, db.expenses, db.savings, db.budgets], () => loadHome(today))).subscribe({
        next: setState,
        error: fail,
      })
    }).catch(fail)
    return () => { active = false; subscription?.unsubscribe() }
  }, [today])
  // Preserve the existing payday notification behavior, without writing from
  // the read-only snapshot or making Home depend on notification persistence.
  useEffect(() => {
    if (state?.today === today && state.risk) {
      budgetShockAlertService.synchronizeAlert({ riskResult: state.risk, recommendation: state.recommendation }).catch(() => {})
    }
  }, [state, today])
  if (!state || state.today !== today) return <LoadingState label="Loading Home" />
  if (state.error) return <ErrorState title="Unable to load Home" message="Your recorded data has not changed. Try reopening Home." />
  const { period, activity, planning, risk } = state
  const format = amount => new Intl.NumberFormat('en-PH', { style: 'currency', currency: planning.currency ?? currency }).format(amount)
  return (
    <div className="mx-auto max-w-xl space-y-4" aria-label="Mobile Home">
      <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
        <h1 className="font-heading text-xl font-bold text-content">Home</h1>
        <Link to="/salary-cutoff" className="flex min-h-11 max-w-full items-center gap-1 rounded-full px-2 text-sm font-semibold text-primary">{getRhythmName(period)}{icon('expand_more')}</Link>
        <p className="w-full text-xs text-content-muted">{period ? `Review period · ${dateLabel(period.startDate)} – ${dateLabel(period.endDate)}` : 'Track at your own pace'}</p>
      </header>
      <BreathingRoom planning={planning} format={format} />
      <Attention reminders={planning.reminders} risk={risk} />
      <HomeReminder />
      <section aria-label="Quick actions">
        <div className="grid grid-cols-3 gap-2">
          {actions.map(action => <Link key={action.path} to={action.path} className="flex min-h-[68px] min-w-0 flex-col items-center justify-center gap-1 rounded-xl border border-outline-variant bg-surface-container-lowest px-1 py-2 text-center text-xs font-semibold text-primary">{icon(action.icon)}{action.label}</Link>)}
        </div>
        <div className="mt-1 flex items-center justify-between gap-2">
          <Link to="/manual-ai-expense" className="flex min-h-11 items-center gap-1.5 px-1 text-xs font-semibold text-primary">{icon('auto_awesome')}Quick add</Link>
          <Link to="/expense-inbox" className="flex min-h-11 items-center gap-1.5 px-1 text-xs font-semibold text-primary">{icon('inbox')}Expense inbox</Link>
        </div>
      </section>
      <section aria-label="Recorded activity" className="rounded-xl border border-outline-variant bg-surface-container-lowest px-3.5 py-3">
        <h2 className="font-heading text-sm font-semibold text-content">Recorded activity</h2>
        <p className="mt-0.5 text-xs text-content-muted">{dateLabel(activity.startDate)} – {dateLabel(activity.endDate)} · recorded, not a balance</p>
        <dl className="mt-2 divide-y divide-outline-variant">
          {[['Money in', 'income'], ['Spent', 'expenses'], ['Saved', 'savings']].map(([label, key]) => (
            <div key={key} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center gap-2 py-2 text-sm">
              <dt className="text-content-muted">{label}</dt>
              <dd className="break-words text-right font-semibold text-content tabular-nums">{format(activity[key].total)}</dd>
            </div>
          ))}
        </dl>
        <Link to="/reports" className="flex min-h-11 items-center justify-between border-t border-outline-variant text-sm font-semibold text-primary">View reports {icon('chevron_right')}</Link>
      </section>
    </div>
  )
}
