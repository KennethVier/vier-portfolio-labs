import { lazy, Suspense, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'

import {
  SectionCard,
  StatCard,
  StatusBadge,
} from '@/components/dashboard'
import { DismissiblePageHelper } from '@/components/guidance/DismissiblePageHelper.jsx'
import { useHeader } from '@/components/layout/headerContext.js'
import { EmptyState } from '@/components/ui/EmptyState.jsx'
import { ErrorState } from '@/components/ui/ErrorState.jsx'
import { LoadingState } from '@/components/ui/LoadingState.jsx'

import { HorizonLink } from '@/features/horizon/components/HorizonLink.jsx'
import { useDashboard } from '../hooks/useDashboard.js'

const AiQuickAddModal = lazy(() =>
  import('@/features/manual-ai-expense/components/AiQuickAddModal.jsx').then(
    (module) => ({
      default: module.AiQuickAddModal,
    }),
  ),
)

const currencyFormatter = new Intl.NumberFormat('en-PH', {
  currency: 'PHP',
  style: 'currency',
})

function formatMoney(value) {
  return currencyFormatter.format(value ?? 0)
}

function formatRate(value) {
  return `${Math.round(Number(value) || 0)}%`
}

function getAlertToneClasses(tone) {
  const toneClasses = {
    caution: {
      border: 'border-tertiary/30',
      icon: 'bg-tertiary-container text-tertiary',
      stripe: 'bg-tertiary',
    },
    critical: {
      border: 'border-error/20',
      icon: 'bg-error-container text-error',
      stripe: 'bg-error',
    },
    neutral: {
      border: 'border-outline-variant',
      icon: 'bg-surface-container text-on-surface-variant',
      stripe: 'bg-outline',
    },
    stable: {
      border: 'border-secondary/20',
      icon: 'bg-secondary-container text-secondary',
      stripe: 'bg-secondary',
    },
    warning: {
      border: 'border-tertiary/30',
      icon: 'bg-tertiary-container text-tertiary',
      stripe: 'bg-tertiary',
    },
  }

  return toneClasses[tone] ?? toneClasses.neutral
}

function BalanceOverview({ data }) {
  const hasCutoff = Boolean(data.currentCutoff)
  const position = data.insights?.cashflow?.metrics?.position
  const value = hasCutoff
    ? formatMoney(data.insights?.cashflow?.metrics?.remainingCash ?? data.cashflow?.remainingCash)
    : '--'
  const helper = hasCutoff
    ? (position && position !== 'No Data' ? `${position} Position` : 'Tracked for cutoff')
    : 'No current review period'

  return (
    <section className="pesopilot-balance-hero" aria-label="Current cutoff balance">
      <div className="pesopilot-balance-decoration" aria-hidden="true" />
      <div className="relative flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-medium text-[#E3F0FC]">
          <span className="material-symbols-outlined text-[20px]" aria-hidden="true">account_balance_wallet</span>
          Remaining Cash
        </div>
        <span className="rounded-full border border-white/20 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white">PHP</span>
      </div>
      <p className="relative mt-4 break-words font-heading text-[34px] font-bold leading-tight tracking-[-0.055em] text-white tabular-nums sm:text-[40px]">{value}</p>
      <p className={['relative mt-1.5 text-sm font-medium', position === 'Negative' ? 'text-[#FFD5D9]' : 'text-[#E3F0FC]'].join(' ')}>{helper}</p>
      <div className="relative mt-4 flex items-end justify-between gap-3 border-t border-white/15 pt-3 sm:mt-6 sm:pt-4">
        <div className="min-w-0">
          <p className="text-[11px] text-[#DAE9F6]">Current cutoff</p>
          <p className="mt-1 text-sm font-semibold text-white">{hasCutoff ? `Ends ${data.currentCutoff.endDate}` : 'Set up your first cycle'}</p>
        </div>
        <Link to={hasCutoff ? '/cashflow' : '/salary-cutoff'} className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20">
          {hasCutoff ? 'View cashflow' : 'Choose a rhythm'}
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">arrow_forward</span>
        </Link>
      </div>
    </section>
  )
}

function CashflowStatusAlert({ alert }) {
  const toneClasses = getAlertToneClasses(alert.tone)

  return (
    <section
      className={[
        'pesopilot-panel relative flex h-full flex-col overflow-hidden rounded-xl border bg-surface-container-lowest p-5 lg:col-span-5',
        toneClasses.border,
      ].join(' ')}
    >
      <div className={['absolute left-0 top-0 h-full w-1', toneClasses.stripe].join(' ')} />
      <div className="flex items-start gap-3">
        <div className={['rounded p-1.5', toneClasses.icon].join(' ')}>
          <span className="material-symbols-outlined text-[20px]">{alert.icon}</span>
        </div>
        <div className="space-y-1.5">
          <h3 className="font-headline-sm text-headline-sm text-on-surface">
            {alert.title}
          </h3>
          <p className="font-body-sm text-body-sm leading-relaxed text-on-surface-variant">
            {alert.message}
          </p>
          <Link
            to={alert.actionTo}
            className="flex items-center gap-1 font-body-sm font-semibold text-primary hover:underline"
          >
            {alert.actionLabel}
            <span className="material-symbols-outlined text-base">chevron_right</span>
          </Link>
        </div>
      </div>
      <div className="mt-3 flex items-start gap-2 rounded border border-outline-variant bg-surface-container-low p-2.5">
        <span className="material-symbols-outlined text-[18px] text-primary">psychology</span>
        <span className="font-body-sm text-body-sm text-on-surface">
          {alert.insight}
        </span>
      </div>
    </section>
  )
}

function SpendingOverview({ bars, hasCurrentCutoff }) {
  const hasSpending = bars.some((bar) => bar.amount > 0)

  return (
    <SectionCard
      title="Spending Overview"
      className="h-full lg:col-span-7"
      actions={
        <span className="rounded bg-surface-container px-3 py-1 text-body-sm font-semibold text-on-surface-variant">
          Current Cycle Spending
        </span>
      }
    >
      {!hasCurrentCutoff ? (
        <EmptyState
          title="No current review period"
          message="Create a review period to start current-cycle spending analysis."
        />
      ) : !hasSpending ? (
        <EmptyState
          title="No current-cycle spending"
          message="Expenses assigned to this cutoff will appear in the spending overview."
        />
      ) : (
        <>
          <div className="flex h-36 items-end justify-between gap-2 px-2">
            {bars.map((bar) => (
              <div
                key={bar.label}
                className="group relative flex-1 rounded-t-lg bg-primary transition-colors hover:bg-primary-container"
                style={{ height: `${bar.percent}%`, minHeight: bar.amount > 0 ? 4 : 0 }}
                role="img"
                aria-label={`${bar.label}: ${formatMoney(bar.amount)}`}
              >
                <div className="absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap rounded bg-on-surface px-2 py-1 text-[10px] text-white opacity-0 transition-opacity group-hover:opacity-100">
                  {bar.label}: {formatMoney(bar.amount)}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-4 flex justify-between px-2 font-label-caps text-label-caps text-on-surface-variant">
            {bars.map((bar) => (
              <span key={bar.label}>{bar.label}</span>
            ))}
          </div>
        </>
      )}
    </SectionCard>
  )
}

function AllocationMatrix({ rows }) {
  return (
    <section className="pesopilot-panel overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest lg:col-span-8">
      <div className="flex items-center justify-between border-b border-outline-variant p-5">
        <div>
          <h3 className="font-headline-sm text-headline-sm">Allocation Matrix</h3>
          <p className="mt-1 text-body-sm text-on-surface-variant">
            Top current-cutoff expense categories
          </p>
        </div>
        <Link to="/reports" className="text-body-sm font-semibold text-primary hover:underline">
          View All Categories
        </Link>
      </div>

      {rows.length === 0 ? (
        <div className="p-5">
          <EmptyState
            title="No current-cycle expense allocation"
            message="Expenses assigned to the current review period will appear here."
          />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left">
            <thead className="bg-surface-container">
              <tr className="border-b border-outline-variant">
                <th className="px-6 py-3 font-label-caps text-label-caps text-on-surface-variant">
                  Category
                </th>
                <th className="px-6 py-3 text-right font-label-caps text-label-caps text-on-surface-variant">
                  Spent
                </th>
                <th className="px-6 py-3 text-right font-label-caps text-label-caps text-on-surface-variant">
                  Share
                </th>
                <th className="px-6 py-3 text-center font-label-caps text-label-caps text-on-surface-variant">
                  Status
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant font-body-md">
              {rows.map((row) => (
                <tr
                  key={row.category}
                  className="transition-colors hover:bg-surface-container-low"
                >
                  <td className="px-6 py-4 font-semibold">
                    <span className="flex items-center gap-2">
                      <span
                        className={['h-2.5 w-2.5 rounded-full', row.colorClassName].join(' ')}
                        aria-hidden="true"
                      />
                      {row.category}
                    </span>
                  </td>
                  <td className="px-6 py-4 text-right font-data-mono">
                    {formatMoney(row.spent)}
                  </td>
                  <td className="px-6 py-4 text-right font-data-mono">
                    {row.share}%
                  </td>
                  <td className="px-6 py-4 text-center">
                    <StatusBadge tone={row.tone}>{row.status}</StatusBadge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

function FinancialInsights({
  hasCurrentCutoff,
  summaryNarrative,
  topRecommendations = [],
}) {
  return (
    <section className="h-full rounded-xl bg-[#244D74] p-5 text-on-primary shadow-sm lg:col-span-4">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined">monitoring</span>
          <h3 className="font-headline-sm text-headline-sm">Financial Insights</h3>
        </div>
      </div>
      <div className="space-y-3">
        {summaryNarrative ? (
          <div className="rounded border border-white/10 bg-white/10 p-2.5">
            <div className="mb-1 font-label-caps text-label-caps uppercase opacity-80">
              Executive Summary
            </div>
            <p className="font-body-md text-body-md leading-relaxed">
              {summaryNarrative}
            </p>
          </div>
        ) : null}

        {hasCurrentCutoff ? (
          topRecommendations.length > 0 ? (
            topRecommendations.map((rec) => (
              <div
                key={rec.id || rec.title}
                className="rounded border border-white/10 bg-white/10 p-2.5"
              >
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="font-label-caps text-label-caps uppercase opacity-80">
                    {rec.title}
                  </span>
                  {rec.rank ? (
                    <span className="rounded bg-white/20 px-1.5 py-0.5 text-[10px] font-semibold uppercase">
                      Rank #{rec.rank}
                    </span>
                  ) : null}
                </div>
                <p className="font-body-md text-body-md leading-relaxed">
                  {rec.explanation}
                </p>
              </div>
            ))
          ) : (
            <div className="rounded border border-white/10 bg-white/10 p-2.5">
              <p className="font-body-sm text-body-sm opacity-90">
                No priority recommendations available for this cutoff.
              </p>
            </div>
          )
        ) : (
          <div className="rounded border border-white/10 bg-white/10 p-2.5">
            <p className="font-body-sm text-body-sm opacity-90">
              Create a review period to enable current-cycle insights and recommendations.
            </p>
          </div>
        )}

        <Link
          to="/reports"
          className="mt-2 block w-full rounded border border-white/30 py-2 text-center font-body-md transition-colors hover:bg-white/10"
        >
          Open Reports
        </Link>
      </div>
    </section>
  )
}

function NextCutoffCard({ currentCutoff, cutoffPerformance, cutoffProgress }) {
  return (
    <section className="pesopilot-panel rounded-xl border border-outline-variant bg-surface-container-lowest p-5 lg:col-span-4">
      <div className="flex items-start justify-between">
        <div>
          <span className="font-label-caps text-label-caps uppercase text-on-surface-variant">
            Current review period
          </span>
          <div className="mt-1 font-headline-sm text-headline-sm">
            {currentCutoff ? `Ends ${currentCutoff.endDate}` : 'No current review period'}
          </div>
        </div>
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-surface-container">
          <span className="material-symbols-outlined text-primary">calendar_today</span>
        </div>
      </div>
      {currentCutoff ? (
        <>
          <div className="mt-4 flex items-center gap-2">
            <div className="h-2 flex-1 overflow-hidden rounded-full bg-surface-container">
              <div
                className="h-full bg-primary"
                style={{ width: `${cutoffProgress.progress}%` }}
              />
            </div>
            <span className="font-body-sm text-on-surface-variant">
              {cutoffProgress.daysLeft} days left
            </span>
          </div>
          {cutoffPerformance ? (
            <div className="mt-3 border-t border-outline-variant pt-2 text-body-sm text-on-surface-variant">
              {cutoffPerformance}
            </div>
          ) : null}
        </>
      ) : (
        <div className="mt-4 flex items-center justify-between gap-3">
          <span className="font-body-sm text-on-surface-variant">
            Create a cutoff to start current-cycle tracking.
          </span>
          <Link
            to="/salary-cutoff"
            className="whitespace-nowrap text-body-sm font-semibold text-primary hover:underline"
          >
            Choose a rhythm
          </Link>
        </div>
      )}
    </section>
  )
}

function QuickActions({ onAiQuickAdd }) {
  const actions = [
    { icon: 'receipt_long', label: 'Expense', to: '/expenses' },
    { icon: 'account_balance_wallet', label: 'Income', to: '/income' },
    { icon: 'savings', label: 'Savings', to: '/savings' },
    { icon: 'inbox', label: 'Review Inbox', to: '/expense-inbox' },
  ]

  return (
    <section className="pesopilot-panel rounded-xl border border-outline-variant bg-surface-container-lowest p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="font-heading text-base font-semibold text-on-surface">Quick Actions</h3>
          <p className="mt-0.5 text-body-sm text-on-surface-variant">Your everyday money tasks.</p>
        </div>
      </div>
      <div className="mt-4 grid grid-cols-5 gap-1.5 sm:gap-3">
        <button type="button" className="pesopilot-quick-action" onClick={onAiQuickAdd}>
          <span className="pesopilot-quick-action-icon pesopilot-quick-action-primary material-symbols-outlined" aria-hidden="true">auto_awesome</span>
          <span>AI Quick Add</span>
        </button>
        {actions.map((action) => (
          <Link key={action.to} to={action.to} className="pesopilot-quick-action">
            <span className="pesopilot-quick-action-icon material-symbols-outlined" aria-hidden="true">{action.icon}</span>
            <span>{action.label}</span>
          </Link>
        ))}
      </div>
    </section>
  )
}

function RecentTransactions({ className = '', transactions }) {
  return (
    <section
      className={[
        'pesopilot-panel overflow-hidden rounded-xl border border-outline-variant bg-surface-container-lowest',
        className,
      ].join(' ')}
    >
      <div className="flex items-center justify-between border-b border-outline-variant p-5">
        <div>
          <h3 className="font-headline-sm text-headline-sm">Recent Transactions</h3>
          <p className="mt-1 text-body-sm text-on-surface-variant">
            Latest 5 income, expense, and savings records
          </p>
        </div>
        <Link
          to="/reports"
          className="flex items-center gap-1 text-body-sm font-semibold text-primary hover:underline"
        >
          View All
          <span className="material-symbols-outlined text-sm">arrow_forward</span>
        </Link>
      </div>

      {transactions.length === 0 ? (
        <div className="p-5">
          <EmptyState
            title="No recent transactions"
            message="Income, expenses, and savings will appear here after records are added."
          />
        </div>
      ) : (
        <div className="divide-y divide-outline-variant">
          {transactions.map((transaction) => {
            const isPositive = transaction.amount > 0

            return (
              <div
                key={transaction.id}
                className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-container-low sm:px-5"
              >
                <span className={['grid h-10 w-10 shrink-0 place-items-center rounded-xl material-symbols-outlined', isPositive ? 'bg-secondary-container text-secondary' : transaction.type === 'savings' ? 'bg-primary-fixed text-primary' : 'bg-surface-container text-on-surface-variant'].join(' ')} aria-hidden="true">
                  {isPositive ? 'south_west' : transaction.type === 'savings' ? 'savings' : 'north_east'}
                </span>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge
                      tone={isPositive ? 'success' : transaction.type === 'savings' ? 'info' : 'critical'}
                    >
                      {transaction.type}
                    </StatusBadge>
                    <p className="truncate font-body-md text-body-md font-semibold text-on-surface">
                      {transaction.label}
                    </p>
                  </div>
                  <p className="mt-1 text-xs text-on-surface-variant">
                    {transaction.date}
                  </p>
                </div>
                <p
                  className={[
                    'self-center text-right font-heading text-body-md font-semibold tabular-nums break-words',
                    isPositive ? 'text-secondary' : 'text-on-surface',
                  ].join(' ')}
                >
                  {isPositive ? '+' : '-'}
                  {formatMoney(Math.abs(transaction.amount))}
                </p>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

export function DashboardPage() {
  const [isAiQuickAddOpen, setIsAiQuickAddOpen] = useState(false)
  const { data, error, isLoading } = useDashboard()
  const { resetHeaderConfig, setHeaderConfig } = useHeader()

  useEffect(() => {
    setHeaderConfig({
      searchValue: '',
      showSearch: false,
      statusSize: 'lg',
    })

    return () => resetHeaderConfig()
  }, [resetHeaderConfig, setHeaderConfig])

  return (
    <div className="pesopilot-dashboard space-y-5 sm:space-y-6">
      {error ? (
        <ErrorState title="Unable to load dashboard" message={error} />
      ) : null}

      {isLoading || !data ? (
        <LoadingState label="Loading dashboard" />
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.16em] text-primary">Your money, in focus</p>
              <h2 className="font-heading text-[28px] font-bold leading-tight tracking-tight text-on-surface sm:text-[34px]">Overview</h2>
              <p className="mt-1.5 text-body-sm text-content-muted">A clearer view of your current review period.</p>
            </div>
            <Link to="/salary-cutoff" className="hidden items-center gap-2 rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2.5 text-body-sm font-semibold text-on-surface sm:flex">
              <span className="material-symbols-outlined text-lg text-primary" aria-hidden="true">calendar_today</span>
              {data.currentCutoff ? `${data.cutoffProgress.daysLeft} days left` : 'Manage rhythm'}
            </Link>
          </div>
          <HorizonLink />
          <DismissiblePageHelper
            pageKey="dashboard"
            title={data.currentCutoff ? 'Current cutoff dashboard' : 'Create your first review period'}
            message={
              data.currentCutoff
                ? 'Dashboard summarizes your current review period. Historical analysis is available in Reports.'
                : 'Sulyap needs a review period before current-cycle dashboard widgets can show meaningful totals.'
            }
            action={
              data.currentCutoff ? (
                <Link to="/reports" className="text-body-sm font-semibold text-primary hover:underline">
                  Open Reports
                </Link>
              ) : (
                <Link to="/salary-cutoff" className="text-body-sm font-semibold text-primary hover:underline">
                  Choose a rhythm
                </Link>
              )
            }
          />

          <div className="pesopilot-balance-grid">
            <BalanceOverview data={data} />
            <div className="pesopilot-balance-metrics">
            <StatCard
              label="Actual Income"
              value={data.currentCutoff ? formatMoney(data.insights?.income?.metrics?.totalIncome ?? data.cashflow?.actualIncome) : '--'}
              helperText={
                data.currentCutoff
                  ? (data.insights?.income?.metrics?.missingIncome?.missing
                      ? `Shortfall ${formatMoney(data.insights.income.metrics.missingIncome.gap)}`
                      : `Expected ${formatMoney(data.currentCutoff.expectedIncome ?? data.cashflow?.expectedIncome)}`)
                  : 'No current review period'
              }
              tone="success"
              icon={<span className="material-symbols-outlined text-lg">south_west</span>}
            />
            <StatCard
              label="Total Expenses"
              value={data.currentCutoff ? formatMoney(data.insights?.expenses?.metrics?.totalExpenses ?? data.cashflow?.totalExpenses) : '--'}
              helperText={data.currentCutoff ? data.expenseHelperText : 'No current review period'}
              tone="neutral"
              icon={<span className="material-symbols-outlined text-lg">north_east</span>}
            />
            <StatCard
              label="Total Savings"
              value={data.currentCutoff ? formatMoney(data.insights?.savings?.metrics?.totalSavings ?? data.cashflow?.totalSavings) : '--'}
              helperText={
                data.currentCutoff
                  ? `Savings rate ${formatRate(data.insights?.savings?.metrics?.savingsRate?.rate ?? data.cashflow?.savingsRate)}`
                  : 'No current review period'
              }
              tone="info"
              icon={<span className="material-symbols-outlined text-lg">savings</span>}
            />
            </div>
          </div>

          <QuickActions onAiQuickAdd={() => setIsAiQuickAddOpen(true)} />

          {isAiQuickAddOpen ? (
            <Suspense fallback={null}>
              <AiQuickAddModal
                isOpen={isAiQuickAddOpen}
                onClose={() => setIsAiQuickAddOpen(false)}
              />
            </Suspense>
          ) : null}

          <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
            <CashflowStatusAlert alert={data.budgetAlert} />
            <SpendingOverview
              bars={data.spendingOverview}
              hasCurrentCutoff={Boolean(data.currentCutoff)}
            />
          </div>

          <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
            <RecentTransactions
              className="lg:col-span-8"
              transactions={data.recentTransactions}
            />
            <FinancialInsights
              hasCurrentCutoff={Boolean(data.currentCutoff)}
              summaryNarrative={data.summaryNarrative}
              topRecommendations={data.topRecommendations}
            />
          </div>

          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
            <AllocationMatrix rows={data.allocationRows} />
            <NextCutoffCard
              currentCutoff={data.currentCutoff}
              cutoffPerformance={data.cutoffPerformance}
              cutoffProgress={data.cutoffProgress}
            />
          </div>
        </>
      )}
    </div>
  )
}
