import { nativeAvailable, enableDevice } from './notifications'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { boards, events, positive } from './engine'
import { eligible } from './model'
import { Preferences } from './Setup'
import { revise, record } from './service'

export function Summary({ p, money }) {
  const stage = [
    'Seed',
    'Sprout',
    'Growing',
    'Flourishing',
    'Completed',
  ].indexOf(p.stage)
  return (
    <div className="wash stack">
      <div className="row">
        <div className="flex-1">
          <span className="eyebrow">
            {p.reached && p.status === 'Active' ? 'Completed' : p.status} ·
            Lifetime
          </span>
          <h2>{p.config.name}</h2>
          <small>{p.config.purpose}</small>
        </div>
        <figure>
          <svg
            width="58"
            height="48"
            viewBox="0 0 60 50"
            aria-hidden="true"
            fill="var(--color-secondary)"
          >
            <ellipse cx="30" cy="43" rx="21" ry="4" opacity=".2" />
            {!stage ? (
              <ellipse cx="30" cy="38" rx="6" ry="4" />
            ) : (
              <>
                <path
                  d={'M30 43V' + (34 - stage * 6)}
                  stroke="currentColor"
                  strokeWidth="2"
                />
                {Array.from({ length: stage }, (_, i) => (
                  <path
                    key={i}
                    transform={
                      'translate(30 ' +
                      (38 - i * 7) +
                      ') scale(' +
                      (i % 2 ? -1 : 1) +
                      ' 1)'
                    }
                    d="M0 0 Q-16 2 -20 -13 Q-3 -14 0 0"
                  />
                ))}
              </>
            )}
          </svg>
          <small className="text-center">{p.stage}</small>
        </figure>
      </div>
      <div>
        <div className="number">{money(p.total)}</div>
        <small>
          {p.goal
            ? 'saved of ' + money(p.goal)
            : 'saved · ' + p.days + ' saving days'}
        </small>
      </div>
      {p.rows.length > 0 && (
        <div>
          {!!p.goal && (
            <progress aria-label="Challenge progress" max={1} value={p.ratio} />
          )}
          <small>
            {p.done} / {p.rows.length}{' '}
            {p.config.type === 'habit' ? 'check-ins' : 'fully funded'} ·{' '}
            {p.open.length} open
          </small>
        </div>
      )}
      {p.summary && <strong>{p.summary}</strong>}
      {p.active && p.next && (
        <p>
          {p.next.date || 'Any time'} ·{' '}
          {p.config.type === 'habit'
            ? p.config.habit
            : 'Suggested ' + money(p.next.remaining)}
        </p>
      )}
    </div>
  )
}

export function Guidance({ guide, money }) {
  const limited = ['Shortfall', 'Limited room'].includes(guide.status)
  return (
    <aside className={limited ? 'warning' : 'paper'}>
      <strong>{guide.status}</strong>
      {guide.room != null ? (
        <p>
          Horizon estimates {money(guide.room)} after bills and reserves through{' '}
          {guide.targetDate}. Combined plans in this window come to{' '}
          {money(guide.combined)}.
        </p>
      ) : (
        <p>
          Available funds are unknown. Review confirmed funds and movements in
          Horizon.
        </p>
      )}
      {limited && (
        <p>
          Consider a smaller amount, skip or reschedule. You can still record
          money already saved.
        </p>
      )}
      <small>
        Based on recorded activity only. Excludes expected income and older open
        steps. No money moves automatically.
      </small>
    </aside>
  )
}

export function Contribution({ p, data, money, row, run, busy }) {
  const [request] = useState(() => crypto.randomUUID())
  const [original] = useState(p)
  const { register, watch, handleSubmit } = useForm({
    defaultValues: {
      existing: '',
      amount: row ? (row.remaining / 100).toFixed(2) : '',
      date: data.today,
      note: '',
    },
  })
  const existing = watch('existing')
  const earliest =
    events.includes(p.config.type) && row ? row.original : p.config.start
  const available = data.free.filter(
    (r) => eligible(r, p) && r.date >= earliest,
  )
  return (
    <form
      className="stack"
      onSubmit={handleSubmit((v) =>
        run(
          () =>
            record(original, {
              ...v,
              request,
              slot: row?.id || 'extra',
              existing: Number(v.existing),
            }),
          'Savings recorded. Every peso counts.',
        ),
      )}
    >
      <h2>{p.config.name}</h2>
      <p>
        {row
          ? 'Step ' +
            row.id +
            ' · ' +
            (row.date || 'Any time') +
            ' · Suggested ' +
            money(row.remaining)
          : 'Extra savings · No automatic allocation'}
      </p>
      {['Shortfall', 'Limited room', 'Reconciliation needed'].includes(
        data.guide.status,
      ) && (
        <aside className="warning">
          {data.guide.status} · You can save less or wait. Record only what you
          have set aside.
        </aside>
      )}
      <label>
        How to record
        <select {...register('existing')}>
          <option value="">Create new savings record</option>
          {available.map((r) => (
            <option key={r.id} value={r.id}>
              Link #{r.id} · {r.date} · {money(positive(r.amount))} · {r.source}
            </option>
          ))}
        </select>
      </label>
      {!available.length && (
        <small>No eligible existing savings to link yet.</small>
      )}
      {!existing && (
        <>
          <label>
            Actual amount
            <input inputMode="decimal" required {...register('amount')} />
          </label>
          <label>
            Contribution date
            <input
              type="date"
              required
              min={earliest}
              max={data.today}
              {...register('date')}
            />
          </label>
          <label>
            Note (optional)
            <input maxLength={500} {...register('note')} />
          </label>
        </>
      )}
      <p>
        Confirm only money you have set aside.{' '}
        {existing ? 'Linking creates no additional ledger record.' : ''}
      </p>
      <button className="primary" disabled={busy}>
        {busy ? 'Saving…' : existing ? 'Confirm link' : 'Confirm savings'}
      </button>
    </form>
  )
}

function Tracker({ p, selected, select, money, today }) {
  const t = p.config.type,
    board = boards.includes(t),
    bingo = t === 'bingo',
    daily = p.config.freq === 'daily'
  const [page, setPage] = useState(0),
    [filter, setFilter] = useState('All')
  const [month, setMonth] = useState(
    selected?.date?.slice(0, 7) ||
      p.rows.at(-1)?.date?.slice(0, 7) ||
      today.slice(0, 7),
  )
  const months = [...new Set(p.rows.map((r) => r.date?.slice(0, 7)))].sort()
  const rows = p.rows.filter(
    (r) =>
      (!daily ||
        r.date.startsWith(months.includes(month) ? month : months[0])) &&
      (filter === 'All' || (filter === 'Completed' ? r.complete : !r.resolved)),
  )
  const size = bingo ? 25 : daily ? 31 : board ? 20 : 10
  const index = Math.min(page, Math.max(0, Math.ceil(rows.length / size) - 1))
  const columns = bingo ? p.config.size : board ? 4 : daily ? 4 : 1
  return (
    <section className="stack">
      <h3>
        {daily
          ? 'Calendar'
          : board
            ? 'Your board'
            : events.includes(t)
              ? 'Recorded sources'
              : 'Your schedule'}
      </h3>
      {daily && (
        <label>
          Month
          <select
            value={months.includes(month) ? month : months[0]}
            onChange={(e) => {
              setMonth(e.target.value)
              setPage(0)
            }}
          >
            {months.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
      )}
      {!bingo && (
        <label>
          Show
          <select
            value={filter}
            onChange={(e) => {
              setFilter(e.target.value)
              setPage(0)
            }}
          >
            {['All', 'Open', 'Completed'].map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
        </label>
      )}
      {!rows.length && <p>No matching steps yet.</p>}
      <div
        className="grid-steps"
        style={{ gridTemplateColumns: 'repeat(' + columns + ',minmax(0,1fr))' }}
      >
        {rows.slice(index * size, (index + 1) * size).map((r) => (
          <button
            key={r.id}
            aria-label={[
              (r.date || 'Step') + ' #' + r.id,
              r.label,
              r.cents ? money(r.cents) : '',
              r.state,
              r.original !== r.date ? 'Rescheduled' : '',
            ]
              .filter(Boolean)
              .join(' · ')}
            aria-pressed={selected?.id === r.id}
            className={
              'tile ' +
              (r.complete ? 'filled ' : '') +
              (selected?.id === r.id ? 'chosen' : '')
            }
            onClick={() => select(r.id)}
          >
            <span>
              {daily ? r.date.slice(-2) : r.date || '#' + r.id} {r.label}
            </span>
            {!!r.cents && <span>{money(r.cents).replace(/[.,]00$/, '')}</span>}
            <span>
              {bingo
                ? { Available: 'Open', Funded: '✓', Partial: 'Part' }[
                    r.state
                  ] || r.state
                : r.state}
            </span>
            {r.date !== r.original && 'Moved'}
          </button>
        ))}
      </div>
      {rows.length > size && (
        <div className="row">
          <button disabled={!index} onClick={() => setPage(index - 1)}>
            Previous
          </button>
          {index + 1} / {Math.ceil(rows.length / size)}
          <button
            disabled={(index + 1) * size >= rows.length}
            onClick={() => setPage(index + 1)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  )
}
function Manage({ p, save, busy }) {
  const [denied, setDenied] = useState(false)
  const { register, handleSubmit } = useForm({ defaultValues: p.config })
  return (
    <details>
      <summary>Challenge details and settings</summary>
      <form
        className="stack"
        onSubmit={handleSubmit((v) => save({ ...v, native: p.config.native }))}
      >
        <p>
          {p.config.freq} · Started {p.config.start} · {p.currency}
        </p>
        <Preferences register={register} />
        <button disabled={busy}>Save settings</button>
      </form>
      {nativeAvailable() && p.config.reminder && (
        <button
          disabled={busy}
          onClick={async () => {
            if (p.config.native || (await enableDevice())) {
              setDenied(false)
              save({ native: !p.config.native })
            } else setDenied(true)
          }}
        >
          {p.config.native
            ? 'Disable device reminders'
            : 'Enable device reminders'}
        </button>
      )}
      {denied && (
        <p role="status">
          Device permission unavailable. In-app reminders still work.
        </p>
      )}
      <div className="row">
        {['Active', 'Paused'].includes(p.status) && (
          <button
            disabled={busy}
            onClick={() =>
              save({
                status: p.active
                  ? 'Paused'
                  : p.status === 'Paused'
                    ? 'Active'
                    : 'Completed',
              })
            }
          >
            {p.active
              ? 'Pause'
              : p.status === 'Paused'
                ? 'Resume'
                : 'Mark completed'}
          </button>
        )}
        {p.active && (
          <button
            disabled={busy}
            onClick={() =>
              window.confirm('Finish with your current savings?') &&
              save({ status: 'Completed' })
            }
          >
            Finish now
          </button>
        )}
        {p.status !== 'Archived' && (
          <button
            disabled={busy}
            onClick={() =>
              window.confirm('Archive this plan and keep all savings?') &&
              save({ status: 'Archived' })
            }
          >
            Archive
          </button>
        )}
      </div>
      <small>
        Pausing keeps your dates. Missed steps stay open without increasing
        later amounts.
      </small>
    </details>
  )
}
function ChangeStep({ p, r, money, save, today }) {
  const [date, setDate] = useState(r.date || ''),
    [amount, setAmount] = useState(String(r.cents / 100))
  const price =
    r.cents > 0 &&
    (!r.date || r.date > today) &&
    !events.includes(p.config.type)
  let cents
  try {
    cents = positive(amount)
  } catch {
    cents = null
  }
  return (
    <details>
      <summary>Change this step</summary>
      <small>
        Rescheduling keeps the original step and leaves other dates unchanged.
      </small>
      <div className="stack">
        {r.date && (
          <label>
            Reschedule from {r.original}
            <input
              type="date"
              min={p.config.start}
              value={date}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
        )}
        {price && (
          <>
            <label>
              Planned amount
              <input
                inputMode="decimal"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
              />
            </label>
            {cents && (
              <p>
                Target {money(p.goal)} → {money(p.goal - r.cents + cents)}.
                Other steps stay the same.
              </p>
            )}
          </>
        )}
        <button
          disabled={(price && !cents) || (r.date && !date)}
          onClick={() =>
            save({
              slot: r.id,
              edit: {
                ...(r.date ? { date } : {}),
                ...(price ? { cents } : {}),
              },
            })
          }
        >
          Confirm changes
        </button>
      </div>
    </details>
  )
}
export function Detail({ p, data, money, run, busy, contribute }) {
  const [id, select] = useState(''),
    [limit, setLimit] = useState(10)
  const r = p.rows.find((v) => v.id === id) || p.next,
    t = p.config.type,
    habit = t === 'habit'
  const save = (fields) =>
    run(
      () => revise(p, fields),
      'Challenge updated.',
      () => select(''),
    )
  return (
    <>
      <Summary p={p} money={money} />
      {p.active && t === 'envelope' && p.next && (
        <small>
          Smallest open amount · {money(p.next.remaining)}. Choose any envelope
          below.
        </small>
      )}
      {p.active && events.includes(t) && !p.next && (
        <small>
          New suggestions appear after eligible{' '}
          {t === 'income' ? 'income' : 'expenses'} are recorded.
        </small>
      )}
      {p.currency !== data.currency ? (
        <p>Return to {p.currency} in Settings to record savings.</p>
      ) : (
        p.active && (
          <>
            {r && (
              <div className="paper stack">
                <strong>
                  #{r.id} · {r.date || 'Any time'} · {r.state}
                </strong>
                {r.label && <small>{r.label}</small>}
                {r.original !== r.date && (
                  <small>Moved from {r.original}</small>
                )}
                {!habit && (
                  <p>
                    {money(r.paid)} of {money(r.cents)} · {money(r.unfunded)}{' '}
                    open
                  </p>
                )}
                {!r.resolved && (
                  <>
                    {habit ? (
                      <button
                        className="primary"
                        disabled={r.date > data.today || busy}
                        onClick={() =>
                          save({ slot: r.id, edit: { done: true } })
                        }
                      >
                        Check in · {p.config.habit}
                      </button>
                    ) : (
                      <button
                        className="primary"
                        disabled={busy}
                        onClick={() => contribute(r)}
                      >
                        Record contribution
                      </button>
                    )}
                    <div className="row">
                      <button
                        disabled={busy}
                        onClick={() =>
                          save({ slot: r.id, edit: { skip: true } })
                        }
                      >
                        {events.includes(t) ? 'Decline' : 'Skip'}
                      </button>
                      {!r.paid && (
                        <ChangeStep
                          key={r.id}
                          p={p}
                          r={r}
                          money={money}
                          save={save}
                          today={data.today}
                        />
                      )}
                    </div>
                  </>
                )}
                {r.state === 'Skipped' && (
                  <button
                    onClick={() => save({ slot: r.id, edit: { skip: false } })}
                  >
                    Reopen step
                  </button>
                )}
              </div>
            )}
            <button onClick={() => contribute(null)}>
              Record extra savings
            </button>
            <Guidance guide={data.guide} money={money} />
          </>
        )
      )}
      <Manage p={p} save={save} busy={busy} />
      <details>
        <summary>Milestones and consistency</summary>
        <p>{p.achievements.join(' · ') || 'Your progress is yours.'}</p>
        <p>
          {p.days} saving days · {p.month} this month · {p.streak} consecutive
          through today
        </p>
        {events.includes(t) && (
          <small>
            Growth reflects saving days up to 30, with no financial target.
          </small>
        )}
      </details>
      <details open={!p.active}>
        <summary>History · {p.history.length} records</summary>
        <p>
          Average {money(p.average)}{' '}
          {p.goal > 0 && ' · Remaining ' + money(Math.max(0, p.goal - p.total))}
        </p>
        {p.history.slice(0, limit).map((h) => (
          <div className="paper" key={h.id}>
            <strong>{money(h.cents)}</strong> · {h.date} ·{' '}
            {h.slot === 'extra' ? 'Extra' : '#' + h.slot}
            <small>{h.note}</small>
          </div>
        ))}
        {p.history.length > limit && (
          <button onClick={() => setLimit(limit + 10)}>Show more</button>
        )}
      </details>
      <Tracker
        p={p}
        selected={r}
        select={(value) => {
          select(value)
          document.querySelector('dialog.grow-ui')?.scrollTo(0, 0)
        }}
        money={money}
        today={data.today}
      />
    </>
  )
}
