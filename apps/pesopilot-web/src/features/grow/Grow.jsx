import { useEffect, useRef, useState } from 'react'
import { liveQuery } from 'dexie'
import { App } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { useCompactViewport } from '@/components/layout/useCompactViewport'
import { Link } from 'react-router-dom'
import { defaults } from './engine'
import { reminder } from './model'
import { snapshot, start, revise } from './service'
import { Library, Customize, Review } from './Setup'
import { Contribution, Detail, Summary } from './Detail'
import './grow.css'

function useGrow() {
  const [data, set] = useState(null),
    [tick, refresh] = useState(0)
  useEffect(() => {
    const update = () => refresh((n) => n + 1)
    const timer = setInterval(update, 60000)
    window.addEventListener('focus', update)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', update)
    }
  }, [])
  useEffect(() => {
    const sub = liveQuery(snapshot).subscribe({
      next: set,
      error: () => set({ error: true }),
    })
    return () => sub.unsubscribe()
  }, [tick])
  return data
}
function Nudge({ data, open }) {
  const p = reminder(
    data.active,
    data.today,
    new Date().toTimeString().slice(0, 5),
  )
  if (!p) return null
  return (
    <aside className="grow-ui">
      <div className="paper">
        <strong>A little progress today</strong>
        <p>Your next savings step is ready.</p>
        <div className="row">
          {open ? (
            <button onClick={() => open(p)}>View challenge</button>
          ) : (
            <Link to={'/savings?grow=' + p.id}>View challenge</Link>
          )}
          <button
            onClick={() => revise(p, { dismissed: data.today }).catch(() => {})}
          >
            Dismiss today
          </button>
        </div>
      </div>
    </aside>
  )
}
export function HomeReminder() {
  const data = useGrow()
  return data?.active ? <Nudge data={data} /> : null
}
const titles = {
  library: 'Explore challenges',
  setup: 'Make it your own',
  review: 'Review your plan',
  detail: 'Your challenge',
  all: 'All challenges',
  record: 'Record savings',
}
const back = { setup: 'library', review: 'setup', record: 'detail' }
function Sheet({ page, go, children, busy }) {
  const ref = useRef()
  useEffect(() => {
    const el = ref.current
    const opener = document.activeElement
    const listener =
      Capacitor.getPlatform() === 'android' &&
      App.addListener('backButton', () =>
        el.dispatchEvent(new Event('cancel', { cancelable: true })),
      )
    el.showModal()
    return () => {
      el.close()
      if (opener?.isConnected) opener.focus()
      if (listener) listener.then((handle) => handle.remove())
    }
  }, [])
  useEffect(() => {
    ref.current.scrollTop = 0
    ref.current.querySelector('button').focus()
  }, [page])
  return (
    <dialog
      ref={ref}
      aria-label={titles[page]}
      className="grow-ui"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) go(back[page] || '')
      }}
    >
      <header className="row">
        {back[page] && (
          <button disabled={busy} onClick={() => go(back[page])}>
            Back
          </button>
        )}
        <strong>{titles[page]}</strong>
        <button disabled={busy} aria-label="Close Grow" onClick={() => go('')}>
          Close
        </button>
      </header>
      <div className="inside stack" key={page}>
        {children}
      </div>
    </dialog>
  )
}
const format = (currency) => {
  const fmt = new Intl.NumberFormat('en-PH', { style: 'currency', currency })
  return (cents) => fmt.format(cents / 100)
}
export function Grow({ reload }) {
  const previewLimit = useCompactViewport() ? 1 : 2
  const data = useGrow()
  const [page, setPage] = useState(''),
    [id, setId] = useState(''),
    [slot, setSlot] = useState(null),
    [draft, setDraft] = useState(null)
  const [busy, setBusy] = useState(false),
    lock = useRef(false),
    [message, tell] = useState(''),
    [error, fail] = useState('')
  const [limit, setLimit] = useState(8)
  function go(next) {
    setPage(next)
    tell('')
    fail('')
  }
  function open(p) {
    setId(p.id)
    go('detail')
  }
  function contribute(row) {
    setSlot(row)
    go('record')
  }
  useEffect(() => {
    const url = new URL(window.location.href)
    const requested = url.searchParams.get('grow')
    if (requested && data?.plans) {
      url.searchParams.delete('grow')
      window.history.replaceState(window.history.state, '', url)
      if (data.plans.some((p) => p.id === requested)) {
        setId(requested)
        setPage('detail')
      }
    }
  }, [data])
  async function run(fn, feedback, after) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    fail('')
    tell('')
    try {
      const result = await fn()
      if (page === 'review') open(result)
      if (page === 'record') {
        go('detail')
        await reload()
      }
      after?.()
      tell(feedback)
      document.querySelector('dialog.grow-ui')?.scrollTo(0, 0)
    } catch (e) {
      requestAnimationFrame(() =>
        document
          .querySelector('dialog.grow-ui [role="alert"]')
          ?.scrollIntoView({ block: 'nearest' }),
      )
      fail(
        e.name === 'ConstraintError'
          ? 'Already linked. Choose another record.'
          : e.name === 'ZodError'
            ? 'Check the dates and amounts.'
            : e.message,
      )
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  if (!data) return <small>Loading challenges…</small>
  if (data.error)
    return <p role="alert">Unable to load challenges. Reopen Savings.</p>
  const p = data.plans.find((v) => v.id === id),
    money = format(data.currency)
  const cards = (plans) => (
    <div className="cards">
      {plans.map((v) => (
        <article key={v.id} className="paper stack">
          <Summary p={v} money={format(v.currency)} />
          <div className="row">
            {v.active &&
              v.next &&
              v.config.type !== 'habit' &&
              v.currency === data.currency && (
                <button
                  className="primary"
                  onClick={() => {
                    setId(v.id)
                    contribute(v.next)
                  }}
                >
                  Record contribution
                </button>
              )}
            <button onClick={() => open(v)}>View challenge</button>
          </div>
        </article>
      ))}
    </div>
  )
  return (
    <section aria-label="Grow" className="grow-ui stack">
      <div className="row">
        <div>
          <span className="eyebrow">Grow</span>
          <h2>Your challenges</h2>
        </div>
        <button onClick={() => go('library')}>Explore →</button>
      </div>
      <Nudge data={data} open={open} />
      {data.active.length ? (
        cards(data.active.slice(0, previewLimit))
      ) : (
        <div className="wash">
          <h3>Small steps make a difference.</h3>
          <p>Choose a challenge or keep saving at your own pace.</p>
        </div>
      )}
      {data.plans.length > Math.min(previewLimit, data.active.length) && (
        <button onClick={() => go('all')}>
          View all challenges · {data.plans.length}
        </button>
      )}
      {page && (
        <Sheet page={page} go={go} busy={busy}>
          {message && (
            <p role="status" className="filled paper">
              {message}
            </p>
          )}
          {page === 'library' && (
            <Library
              data={data}
              money={money}
              choose={(type) => {
                setDraft(defaults(type, data.today, data.period))
                go('setup')
              }}
            />
          )}
          {page === 'setup' && (
            <Customize
              draft={draft}
              period={data.period}
              onReview={(v) => {
                setDraft(v)
                go('review')
              }}
            />
          )}
          {page === 'review' && (
            <Review
              c={draft}
              money={money}
              busy={busy}
              begin={() => run(() => start(draft), 'Your challenge is ready.')}
            />
          )}
          {page === 'all' && (
            <>
              {cards(data.plans.slice(0, limit))}
              {data.plans.length > limit && (
                <button onClick={() => setLimit(limit + 8)}>Show more</button>
              )}
            </>
          )}
          {page === 'record' && p && (
            <Contribution
              p={p}
              data={data}
              money={money}
              row={slot}
              run={run}
              busy={busy}
            />
          )}
          {page === 'detail' && p && (
            <Detail
              key={p.id}
              p={p}
              data={data}
              money={format(p.currency)}
              run={run}
              busy={busy}
              contribute={contribute}
            />
          )}
          {error && (
            <p role="alert" className="warning">
              {error}
            </p>
          )}
        </Sheet>
      )}
    </section>
  )
}
