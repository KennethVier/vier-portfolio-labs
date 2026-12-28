import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { PageHeader, SectionCard } from '@/components/dashboard'
import { Button } from '@/components/ui/Button.jsx'
import { ErrorState } from '@/components/ui/ErrorState.jsx'
import { Input } from '@/components/ui/Input.jsx'
import { LoadingState } from '@/components/ui/LoadingState.jsx'
import { Modal } from '@/components/ui/Modal.jsx'
import { useSettingsStore } from '@/app/settingsStore.js'
import { settingsService } from '@/features/settings/services/settingsService.js'
import { useHeader } from '@/components/layout/headerContext.js'
import { RhythmActivity } from '@/features/rhythm/components/RhythmActivity.jsx'
import { CALENDAR_CADENCES, getRhythmName, isIndependentRhythm, localDate, RHYTHMS, shiftDate } from '@/features/rhythm/services/rhythmModel.js'
import { buildRhythmPeriod, rhythmService } from '@/features/rhythm/services/rhythmService.js'
import { CutoffForm } from '../components/CutoffForm.jsx'
import { CutoffList } from '../components/CutoffList.jsx'
import { useSalaryCutoffs } from '../hooks/useSalaryCutoffs.js'

function SelectField({ label, value, onChange, children }) {
  return <label className="block">
    <span className="mb-1 block text-xs font-semibold text-content">{label}</span>
    <select className="min-h-11 w-full rounded-lg border border-outline-variant bg-surface-container-lowest px-3 text-sm text-content" value={value} onChange={(event) => onChange(event.target.value)}>{children}</select>
  </label>
}

function RhythmChoice({ choice, selected, onSelect }) {
  return (
    <button type="button" aria-pressed={selected} onClick={onSelect}
      className={['flex min-h-36 w-full items-start gap-3 rounded-xl border p-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary', selected ? 'border-primary bg-primary-fixed shadow-sm' : 'border-outline-variant bg-surface-container-lowest hover:border-primary'].join(' ')}>
      <span className="material-symbols-outlined grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-surface-container text-primary" aria-hidden="true">{choice.icon}</span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center justify-between gap-1 font-heading text-base font-semibold text-content">{choice.title}
          {selected && <span className="material-symbols-outlined text-primary" aria-hidden="true">check_circle</span>}
        </span>
        <span className="mt-1 block text-sm leading-relaxed text-content-muted">{choice.description}</span>
        <span className="mt-2 block text-xs font-semibold text-primary">{choice.example}</span>
      </span>
    </button>
  )
}

function RhythmSetup({ current, cutoffs, onSaved, onCancel }) {
  const today = localDate()
  const earliest = rhythmService.nextStartDate(current, today)
  const [mode, setMode] = useState(null)
  const [cadence, setCadence] = useState('monthly')
  const [startDate, setStartDate] = useState(earliest)
  const [endDate, setEndDate] = useState(shiftDate(earliest, 13))
  const [payday1, setPayday1] = useState('15')
  const [payday2, setPayday2] = useState('30')
  const [expectedIncome, setExpectedIncome] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)
  const values = { mode, cadence, startDate, endDate, payday1, payday2, expectedIncome: expectedIncome === '' ? 0 : Number(expectedIncome) }
  let preview = null
  let invalid = null
  if (mode && mode !== 'free_flow') {
    try {
      preview = buildRhythmPeriod(values, today)
      if (cutoffs.some((period) => period.startDate <= preview.endDate && period.endDate >= preview.startDate)) {
        invalid = 'These dates overlap an existing period. Select a new start date after it ends.'
      }
    } catch (error) { invalid = error.message }
  }

  async function save(event) {
    event.preventDefault()
    if (!mode || (!preview && mode !== 'free_flow') || invalid || saving) return
    setSaving(true)
    setError(null)
    try {
      if (mode === 'free_flow') await rhythmService.chooseFreeFlow()
      else await rhythmService.createPeriod(values, today)
      await onSaved(mode)
    } catch (error) {
      setError(error.message)
    } finally { setSaving(false) }
  }

  return (
    <form className="space-y-4" onSubmit={save}>
      <div>
        <h2 className="font-heading text-xl font-bold text-content">How do you want to plan your money?</h2>
        <p className="mt-1 text-sm text-content-muted">Pick what fits your life right now. You don&apos;t need a job, fixed income, or even a budget to start.</p>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {RHYTHMS.map((choice) => <RhythmChoice key={choice.id} choice={choice} selected={mode === choice.id} onSelect={() => { setMode(choice.id); setCadence('monthly'); setError(null) }} />)}
      </div>
      {mode && (
        <section className="space-y-4 rounded-xl border border-outline-variant bg-surface-container-lowest p-4 sm:p-5">
          <h3 className="font-heading text-lg font-semibold text-content">{RHYTHMS.find(({ id }) => id === mode).name}</h3>
          {mode === 'free_flow' ? <p className="text-sm text-content-muted">{current || cutoffs.some(({ status, startDate }) => status === 'planned' && startDate >= today) ? 'Existing periods stay intact and continue until their end dates. When no period covers today, you will see your monthly activity without a deadline.' : 'Start tracking now. Your overview will show your recorded activity this month. You can choose a review schedule whenever you like.'}</p> : <>
            <div className="grid gap-3 sm:grid-cols-2">
              {mode === 'payday' && <>
                <SelectField label="How often are you usually paid?" value={cadence} onChange={setCadence}>
                  <option value="monthly">Once a month</option><option value="twice_monthly">Twice a month</option>
                </SelectField>
                <Input id="rhythm-payday1" label={cadence === 'monthly' ? 'Payment day of the month' : 'First payment day'} type="number" min="1" max="31" required value={payday1} onChange={(event) => setPayday1(event.target.value)} />
                {cadence === 'twice_monthly' && <Input id="rhythm-payday2" label="Second payment day" type="number" min="1" max="31" required value={payday2} onChange={(event) => setPayday2(event.target.value)} />}
                <Input id="rhythm-expected-income" label="Expected amount per period (optional)" type="number" min="0" step="0.01" value={expectedIncome} onChange={(event) => setExpectedIncome(event.target.value)} />
              </>}
              {mode === 'calendar' && <SelectField label="How often do you want to check in?" value={cadence} onChange={setCadence}>
                {CALENDAR_CADENCES.map(({ value, label }) => <option key={value} value={value}>{label}</option>)}
              </SelectField>}
              <Input id="rhythm-start" label={mode === 'payday' ? 'Date to plan from' : 'Start date'} type="date" min={earliest} required value={startDate} onChange={(event) => setStartDate(event.target.value)} />
              {mode === 'flexible' && <Input id="rhythm-review" label="Review date" type="date" min={startDate} required value={endDate} onChange={(event) => setEndDate(event.target.value)} />}
            </div>
            <p className="text-sm text-content-muted">{mode === 'payday' ? 'Dates follow your payment schedule; for shorter months the payment day is the last day of the month. Expected money is not money received.' : mode === 'calendar' ? 'Your first monthly review ends at month-end. Weekly and two-week reviews start on the date you choose. Create the next period when you are ready.' : 'Your review date is a checkpoint, not a deadline to spend. Extend your planning by choosing another period later.'}</p>
            {preview && <div className="rounded-lg bg-primary-fixed p-3 text-sm text-primary"><strong>Your review period:</strong> {preview.startDate} – {preview.endDate}</div>}
            {invalid && <p role="status" className="text-sm text-error">{invalid}</p>}
          </>}
          {error && <ErrorState title="Unable to save your rhythm" message={error} />}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={saving || Boolean(invalid) || (!preview && mode !== 'free_flow')}>{saving ? 'Saving…' : mode === 'free_flow' ? 'Start tracking' : 'Save my rhythm'}</Button>
            {onCancel && <Button variant="secondary" onClick={onCancel}>Cancel</Button>}
          </div>
        </section>
      )}
    </form>
  )
}

export function SalaryCutoffSetupPage() {
  const { currentCutoff, cutoffs, isLoading, error, isSaving, editingCutoff, setEditingCutoff, clearEditingCutoff, saveCutoff, createNextCutoff, closeCutoff, deleteCutoff, loadCutoffs } = useSalaryCutoffs()
  const [showSetup, setShowSetup] = useState(false)
  const [activity, setActivity] = useState(null)
  const [message, setMessage] = useState(null)
  const [actionError, setActionError] = useState(null)
  const [busy, setBusy] = useState(false)
  const preference = useSettingsStore((state) => state.settings?.rhythmPreference)
  const { refreshHeaderStatus } = useHeader()

  useEffect(() => { settingsService.loadSettings().catch(() => {}) }, [])
  useEffect(() => {
    let mounted = true
    if (!isLoading) rhythmService.loadActivity(currentCutoff).then((value) => { if (mounted) setActivity(value) }).catch((error) => { if (mounted) setActionError(error.message) })
    return () => { mounted = false }
  }, [currentCutoff, isLoading])

  const scheduledNext = [...cutoffs].reverse().find((period) => period.status === 'planned' && period.startDate > localDate())
  async function refresh() {
    await loadCutoffs()
    await refreshHeaderStatus()
  }

  async function onSaved(mode) {
    setShowSetup(false)
    setMessage(mode === 'free_flow' ? 'Free flow preference saved. Your records and existing periods are unchanged.' : 'Your review period is saved. Your existing transactions are unchanged.')
    await refresh()
  }

  async function next() {
    setBusy(true)
    setActionError(null)
    try {
      await createNextCutoff(currentCutoff.id)
      setMessage('Next period saved.')
      await refreshHeaderStatus()
    } catch (error) { setActionError(error.message) } finally { setBusy(false) }
  }

  async function cancelNext() {
    if (!scheduledNext || !window.confirm('Cancel this upcoming review period? Only unused future periods can be cancelled.')) return
    setBusy(true)
    setActionError(null)
    try {
      await rhythmService.cancelUpcomingPeriod(scheduledNext.id)
      setMessage('Upcoming review period cancelled. No transactions were removed.')
      await refresh()
    } catch (error) { setActionError(error.message) } finally { setBusy(false) }
  }

  const choose = showSetup || (!currentCutoff && !scheduledNext && preference !== 'free_flow')
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="YOUR MONEY, YOUR PACE" title="Rhythm" description="A rhythm is simply how often you want to review your money. Choose what makes sense for you." />
      {isLoading ? <LoadingState label="Loading your rhythm" /> : <>
        {(error || actionError) && <ErrorState title="Unable to complete action" message={actionError || error} />}
        {message && <p role="status" className="rounded-lg bg-primary-fixed p-3 text-sm font-medium text-primary">{message}</p>}
        {!choose && <SectionCard title={getRhythmName(currentCutoff)} description={currentCutoff ? 'Your current review period' : 'Track your money without a deadline'} actions={<Button onClick={() => setShowSetup(true)} variant="secondary">Choose a rhythm</Button>}>
          <p className="text-sm text-content-muted">{currentCutoff ? currentCutoff.startDate + ' – ' + currentCutoff.endDate : 'You can record expenses, money received, and savings at any time.'}</p>
          {scheduledNext && <div className="mt-2 flex flex-wrap items-center gap-2"><p className="text-sm font-semibold text-primary">Next: {getRhythmName(scheduledNext)} · {scheduledNext.startDate} – {scheduledNext.endDate}</p><Button variant="ghost" onClick={cancelNext} disabled={busy}>Cancel next period</Button></div>}
          {currentCutoff && !scheduledNext && (currentCutoff.rhythmMode === 'calendar' || ['monthly', 'semi_monthly'].includes(currentCutoff.type)) && <Button className="mt-3" onClick={next} disabled={busy}>Plan next period</Button>}
          {currentCutoff && !isIndependentRhythm(currentCutoff) && <Link to="/dashboard" className="ml-3 text-sm font-semibold text-primary">View current period →</Link>}
        </SectionCard>}
        {choose && <RhythmSetup current={currentCutoff} cutoffs={cutoffs} onSaved={onSaved} onCancel={showSetup ? () => setShowSetup(false) : null} />}
        {activity && (!currentCutoff || isIndependentRhythm(currentCutoff)) && <RhythmActivity activity={activity} period={currentCutoff} page="rhythm" />}
        <SectionCard title="Your review periods" description="Changing your rhythm never changes transactions you've already recorded. Older salary periods are kept.">
          <CutoffList currentCutoff={currentCutoff} cutoffs={cutoffs} onClose={async (id) => { await closeCutoff(id); await refreshHeaderStatus() }} onDelete={async (id) => { if (window.confirm('Remove this period? Transactions remain in your ledgers.')) { await deleteCutoff(id); await refreshHeaderStatus() } }} onEdit={setEditingCutoff} />
        </SectionCard>
      </>}
      <Modal isOpen={Boolean(editingCutoff)} title="Edit existing period" description="This is the original payday period editor." onClose={clearEditingCutoff} size="lg">
        {editingCutoff && <CutoffForm editingCutoff={editingCutoff} framed={false} isSaving={isSaving} submitError={error} onCancel={clearEditingCutoff} onSubmit={async (value) => { await saveCutoff(value); await refreshHeaderStatus() }} />}
      </Modal>
    </div>
  )
}
