import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { SectionCard } from '@/components/dashboard'
import { Button } from '@/components/ui/Button.jsx'
import { selectEffectiveCloudAiConsent, useSettingsStore } from '@/app/settingsStore.js'
import { useCloudAiConsent } from '@/features/settings/hooks/useCloudAiConsent.js'
import { useCloudAiAuth } from '@/features/auth/useCloudAiAuth.js'
import { explainHorizonTopic, horizonAiEnabled, horizonTopicLabels, requestHorizonExplanation } from '../services/horizonAiService.js'

const muted = 'text-sm leading-relaxed text-content-muted'

function TopicList({ topics, snapshot, format }) {
  return <ul className="space-y-3">{topics.map(topic => <li key={topic}>
    <p className="text-sm font-semibold text-content">{horizonTopicLabels[topic]}</p>
    <p className={muted}>{explainHorizonTopic(topic, snapshot, format)}</p>
  </li>)}</ul>
}

function CloudHorizonPanel({ snapshot, format }) {
  const { cloudAiConsent } = useCloudAiConsent()
  const auth = useCloudAiAuth()
  const [online, setOnline] = useState(() => globalThis.navigator?.onLine !== false)
  const [confirmed, setConfirmed] = useState(false)
  const [pending, setPending] = useState(false)
  const [selected, setSelected] = useState(null)
  const [message, setMessage] = useState('')
  const active = useRef(null)
  const eligible = cloudAiConsent && auth.isConfigured && auth.isAuthenticated && Boolean(auth.accessToken && auth.userSubject) && online

  const abortActive = useCallback(() => {
    active.current?.abort()
    active.current = null
  }, [])
  const resetFocus = useCallback(() => {
    abortActive()
    setPending(false)
    setConfirmed(false)
    setSelected(null)
    setMessage('')
  }, [abortActive])
  useEffect(() => {
    const update = () => {
      const connected = globalThis.navigator?.onLine !== false
      if (!connected) resetFocus()
      setOnline(connected)
    }
    window.addEventListener('online', update)
    window.addEventListener('offline', update)
    const unsubscribe = useSettingsStore.subscribe(state => {
      if (!selectEffectiveCloudAiConsent(state)) resetFocus()
    })
    return () => {
      window.removeEventListener('online', update)
      window.removeEventListener('offline', update)
      unsubscribe()
      abortActive()
    }
  }, [abortActive, resetFocus])
  // Layout cleanup invalidates an outstanding request before a changed account or
  // opt-out can paint stale highlights. Snapshot changes remount this panel.
  useLayoutEffect(() => {
    resetFocus()
    return abortActive
  }, [eligible, auth.accessToken, auth.userSubject, resetFocus, abortActive])

  async function explain() {
    if (!eligible || !confirmed || active.current) return
    const controller = new AbortController()
    active.current = controller
    setPending(true)
    setConfirmed(false)
    setSelected(null)
    setMessage('')
    try {
      const result = await requestHorizonExplanation(snapshot.context, {
        cloudAiConsent, confirmed: true, accessToken: auth.accessToken, signal: controller.signal,
      })
      if (active.current === controller && !controller.signal.aborted) setSelected(result)
    } catch (error) {
      if (active.current !== controller || controller.signal.aborted) return
      if (error.code === 'AUTH') auth.markSessionExpired()
      setMessage(error.code === 'LIMIT' ? 'The Cloud AI limit has been reached. Your local explanation is still available.'
        : error.code === 'AUTH' ? 'Your Cloud AI session needs sign-in again.'
          : 'Cloud AI could not organize this explanation. Your local calculations and explanation are still available.')
    } finally {
      if (active.current === controller) {
        active.current = null
        setPending(false)
      }
    }
  }
  return <div className="space-y-3 rounded-xl border border-outline-variant bg-surface-container-low p-3">
    <p className="text-sm font-semibold text-content">Optional Gemini-assisted focus</p>
    <p className={muted}>Gemini can prioritize the topics below. Sulyap supplies the wording and exact amounts on your device, never changes your records, and never includes your future income in confirmed funds.</p>
    {!eligible ? <p className={muted}>{!online ? 'You are offline. Your local explanation is available.' : auth.isLoading ? 'Checking your cloud sign-in…' : 'Enable Cloud AI consent and sign in to your optional Cloud AI account in Settings to use this feature.'} {online && <Link className="font-semibold text-primary" to="/settings">Open Settings</Link>}</p> : <>
      <p className={muted}>Only these planning signals are sent for organization; no amounts, dates, names, transaction histories, or notes are sent to Gemini. Gateway authorization and usage limits still apply.</p>
      <ul className="space-y-1 text-xs text-content-muted">{snapshot.context.topics.map(t => <li key={t}>{horizonTopicLabels[t]} <code>({t})</code></li>)}</ul>
      <label className="flex items-start gap-2 text-sm text-content">
        <input type="checkbox" className="mt-1 accent-primary" checked={confirmed} disabled={pending} onChange={e => setConfirmed(e.target.checked)} />
        Send these planning signals to Gemini for this explanation.
      </label>
      <div className="flex flex-wrap gap-2">
        <Button disabled={!confirmed || pending} onClick={explain}>{pending ? 'Organizing…' : 'Explain with Gemini'}</Button>
        {pending && <Button variant="secondary" onClick={() => { abortActive(); setPending(false); setMessage('Request cancelled. Your local explanation is still available.') }}>Cancel request</Button>}
      </div>
      {pending && <p role="status" className={muted}>Organizing explanation topics…</p>}
      {message && <p role="status" className={muted}>{message}</p>}
      {selected && <div className="space-y-2 border-t border-outline-variant pt-3">
        <p className="text-sm font-semibold text-content">Gemini-assisted focus · amounts calculated locally</p>
        <TopicList topics={selected} snapshot={snapshot} format={format} />
        <p className={muted}>The complete local explanation above still applies.</p>
      </div>}
    </>}
  </div>
}

export function HorizonAiCard({ snapshot, format }) {
  if (!snapshot) return null
  return <SectionCard title="Understand your Horizon" description="A plain-language explanation of your estimate, calculated on this device.">
    <div className="space-y-4">
      <TopicList topics={snapshot.context.topics} snapshot={snapshot} format={format} />
      {horizonAiEnabled() && <CloudHorizonPanel key={snapshot.key} snapshot={snapshot} format={format} />}
    </div>
  </SectionCard>
}
