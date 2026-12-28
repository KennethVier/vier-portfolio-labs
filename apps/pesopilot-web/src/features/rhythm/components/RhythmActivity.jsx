import { MobileMetricList } from '@/components/layout/MobileMetricList.jsx'
import { useCompactViewport } from '@/components/layout/useCompactViewport.js'
import { HorizonLink } from '@/features/horizon/components/HorizonLink.jsx'
import { Link } from 'react-router-dom'
import { StatCard } from '@/components/dashboard'
import { useSettingsStore } from '@/app/settingsStore.js'
import { getRhythmName } from '../services/rhythmModel.js'

export function RhythmActivity({ activity, period, page = 'dashboard' }) {
  const compact = useCompactViewport() && ['cashflow', 'insights'].includes(page)
  const currency = useSettingsStore((state) => state.settings?.currency ?? 'PHP')
  const formatMoney = (amount) => new Intl.NumberFormat('en-PH', { style: 'currency', currency }).format(amount)
  const headings = { dashboard: 'Your money, in focus', cashflow: 'Money movement', insights: 'Your financial activity', rhythm: 'Your recorded activity' }
  const metrics = [
    { key: 'income', title: 'Money received', icon: 'south_west', tone: 'success' },
    { key: 'expenses', title: 'Money spent', icon: 'north_east', tone: 'neutral' },
    { key: 'savings', title: 'Savings set aside', icon: 'savings', tone: 'info' },
  ]
  return (
    <section className="space-y-4" aria-label="Recorded money activity">
      <div className="pesopilot-balance-hero">
        <div className="pesopilot-balance-decoration" aria-hidden="true" />
        <div className="relative space-y-3">
          <p className="text-xs font-semibold uppercase tracking-widest text-[#E3F0FC]">{getRhythmName(period)}</p>
          <h2 className="font-heading text-2xl font-bold text-white">{headings[page]}</h2>
          <p className="max-w-md text-sm leading-relaxed text-[#E3F0FC]">
            {period ? 'Review your recorded activity through today. No payday or future income is assumed.' : 'No deadline, no required income. Here is what you have recorded this month.'}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/20 pt-3">
            <span className="text-sm text-white">{activity.startDate} – {activity.endDate}</span>
            {page !== 'rhythm' && <Link to="/salary-cutoff" className="rounded-lg border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white">Your rhythm →</Link>}
          </div>
          {period && <p className="text-xs text-[#E3F0FC]">Review date: {period.endDate}</p>}
        </div>
      </div>
      {compact ? <MobileMetricList title="Recorded activity" description="These totals are not your bank or wallet balance." metrics={metrics.map(({ key, title }) => ({ label: title, value: formatMoney(activity[key].total), helper: activity[key].count + ' recorded' }))} /> : <div className="grid gap-3 sm:grid-cols-3">
        {metrics.map(({ key, title, icon, tone }) => (
          <StatCard key={key} label={title} value={formatMoney(activity[key].total)} helperText={activity[key].count + ' recorded'} tone={tone} icon={<span className="material-symbols-outlined">{icon}</span>} />
        ))}
      </div>}
      <HorizonLink />
      {compact ? <Link to="/reports" className="flex min-h-11 items-center justify-between rounded-xl border border-outline-variant bg-surface-container-lowest px-4 text-sm font-semibold text-primary">Explore reports <span aria-hidden="true" className="material-symbols-outlined">chevron_right</span></Link> : <div className="rounded-xl border border-outline-variant bg-surface-container-lowest p-4">
        <h3 className="font-heading text-base font-semibold text-content">A note about your balance</h3>
        <p className="mt-1 text-sm leading-relaxed text-content-muted">These are recorded amounts, not your bank or wallet balance. Use Horizon to confirm your starting funds and commitments before estimating what you can spend.</p>
        {page !== 'rhythm' && <div className="mt-4 flex flex-wrap gap-2">
          {[['Add expense', '/expenses'], ['Record income', '/income'], ['Savings', '/savings'], ['All reports', '/reports']].map(([label, path]) => (
            <Link key={path} to={path} className="rounded-lg border border-outline-variant bg-surface-container-lowest px-3 py-2 text-sm font-semibold text-primary">{label}</Link>
          ))}
        </div>}
      </div>}
    </section>
  )
}
