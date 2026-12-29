import { useState } from 'react'
import { useForm } from 'react-hook-form'
import {
  catalog,
  defaults,
  events,
  options,
  preview,
  schedule,
  variable,
} from './engine'

export function Library({ data, choose, money }) {
  const [short, setShort] = useState(false)
  const { period, hasIncome, guide } = data
  const suggestion = short
    ? ['starter', 'A short routine for your time preference.']
    : guide.room != null && guide.room < Math.max(guide.combined, 2000)
      ? ['fixed', 'Consider a smaller amount or wait until another day.']
      : period?.payday1
        ? ['pay', 'Use the payment dates in your Rhythm.']
        : period?.rhythmCadence === 'weekly'
          ? ['weekly', 'Matches your weekly review.']
          : [
              'fixed',
              hasIncome
                ? 'Pick a pace independent of payment dates.'
                : 'Start small without a regular income.',
            ]
  return (
    <>
      <div className="wash">
        <h3>Small steps toward a better tomorrow.</h3>
        <button onClick={() => choose(suggestion[0])}>
          {catalog.find((t) => t.type === suggestion[0]).name} →
        </button>
        <p>{suggestion[1]}</p>
        <button onClick={() => setShort(!short)}>
          {short ? 'Use my Rhythm' : 'Prefer a short challenge?'}
        </button>
      </div>
      {[...new Set(catalog.map((t) => t.group))].map((group) => (
        <section key={group} className="stack">
          <h3>{group}</h3>
          <div className="cards">
            {catalog
              .filter((t) => t.group === group)
              .map((t) => {
                const c = defaults(t.type, data.today),
                  rows = schedule(c)
                return (
                  <button
                    key={t.type}
                    className="paper !block text-left"
                    onClick={() => choose(t.type)}
                  >
                    <span className="eyebrow">
                      {t.type === 'starter'
                        ? 'Easy to start'
                        : t.step !== '0' && !c.reverse
                          ? 'Increasing commitment'
                          : variable.includes(t.type) || t.freq === 'anytime'
                            ? 'Flexible'
                            : t.type === 'fixed'
                              ? 'Easy to start'
                              : 'Consistent'}
                    </span>
                    <h3>{t.name}</h3>
                    <small>{t.description}</small>
                    <p className="mt-2">
                      {t.type === 'income'
                        ? '10%'
                        : t.type === 'change'
                          ? 'Round to ' + money(1000)
                          : t.type === 'habit'
                            ? '7 days'
                            : money(rows[0].cents)}{' '}
                      · {t.freq}
                    </p>
                    <small>
                      {variable.includes(t.type)
                        ? 'Variable savings'
                        : money(preview(rows).total) + ' possible'}
                    </small>
                  </button>
                )
              })}
          </div>
        </section>
      ))}
    </>
  )
}

export function Preferences({ register }) {
  return (
    <>
      <label>
        Challenge name
        <input {...register('name')} maxLength={80} required />
      </label>
      <label>
        Purpose (optional)
        <input {...register('purpose')} maxLength={120} />
      </label>
      <label>
        Notes (optional)
        <input {...register('notes')} maxLength={500} />
      </label>
      <details>
        <summary>In-app reminder</summary>
        <div className="stack">
          <label>
            Local time (clear to turn off)
            <input type="time" {...register('reminder')} />
          </label>
          <label>
            When
            <select {...register('cadence')}>
              {['Due dates', 'Daily', 'Mondays'].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <small>
            On Home and Savings while Sulyap is open. On supported devices, save
            a time first, then enable device reminders in challenge settings.
          </small>
        </div>
      </details>
    </>
  )
}
export function Customize({ draft, onReview, period }) {
  const { register, watch, handleSubmit, setValue } = useForm({
    defaultValues: draft,
  })
  const c = watch(),
    t = c.type,
    f = c.freq
  const progression = ['starter', 'weekly', 'daily', 'reverse'].includes(t)
  const field = (name, label, type = 'text', max = 3660) => (
    <label>
      {label}
      <input
        required
        type={type}
        min={type === 'number' ? 1 : undefined}
        max={type === 'number' ? max : undefined}
        inputMode={
          type === 'text' && !['dates', 'tiles'].includes(name)
            ? 'decimal'
            : undefined
        }
        {...register(name, { valueAsNumber: type === 'number' })}
      />
    </label>
  )
  let error
  try {
    schedule(c)
  } catch (e) {
    error = e.message
  }
  return (
    <form className="stack" onSubmit={handleSubmit(onReview)}>
      <Preferences register={register} />
      {field('start', 'Start date', 'date')}
      {t === 'habit' && (
        <>
          <label>
            Optional spending to avoid
            <select {...register('habit')}>
              {[
                'Impulse shopping',
                'Food delivery extras',
                'Online shopping',
                'Entertainment extras',
                'Optional upgrades',
              ].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
          </label>
          <p>
            Always cover essentials like meals, medication, housing and
            transportation.
          </p>
        </>
      )}
      {t === 'pay' && (
        <small>
          {period?.payday1 ? 'Dates suggested from your Rhythm. ' : ''}Scheduled
          payments don’t confirm receipt.
        </small>
      )}
      {['fixed', 'target', 'pay'].includes(t) && (
        <label>
          Frequency
          <select {...register('freq')}>
            {options
              .filter((v) => t !== 'pay' || v !== 'daily')
              .map((v) => (
                <option key={v}>{v}</option>
              ))}
          </select>
        </label>
      )}
      {f === 'custom' &&
        field('dates', 'Dates in order (YYYY-MM-DD, comma separated)')}
      {f === 'semi-monthly' || (t === 'pay' && f === 'monthly')
        ? field('first', 'Day of month', 'number', 31)
        : null}
      {f === 'semi-monthly' &&
        field('second', 'Second day (31 for month end)', 'number', 31)}
      {t === 'weekly' && (
        <label>
          Weekday
          <select {...register('weekday', { valueAsNumber: true })}>
            {[
              'Sunday',
              'Monday',
              'Tuesday',
              'Wednesday',
              'Thursday',
              'Friday',
              'Saturday',
            ].map((v, i) => (
              <option key={v} value={i}>
                {v}
              </option>
            ))}
          </select>
        </label>
      )}
      {!['habit', 'bingo'].includes(t) &&
        field(
          'amount',
          {
            target: 'Target amount',
            income: 'Percent of actual income',
            change: 'Round up to multiples of',
            envelope: 'Envelope multiplier',
          }[t] || (progression ? 'Smallest amount' : 'Amount per contribution'),
        )}
      {t === 'target' && (
        <>
          {field('end', 'Target date', 'date')}
          {field('initial', 'First planned installment (0 for even split)')}
        </>
      )}
      {progression && (
        <>
          {field('step', 'Increase per step (0 for fixed)')}
          <button type="button" onClick={() => setValue('reverse', !c.reverse)}>
            Order · {c.reverse ? 'Largest first' : 'Smallest first'} ⇄
          </button>
        </>
      )}
      {t === 'starter' && (
        <button
          type="button"
          onClick={() => {
            setValue('amount', '10')
            setValue('step', '0')
            setValue('count', 30)
          }}
        >
          Try 10 daily for 30 days
        </button>
      )}
      {t === 'bingo' && (
        <>
          <label>
            Board size
            <select {...register('size', { valueAsNumber: true })}>
              <option value="3">3 × 3</option>
              <option value="5">5 × 5</option>
            </select>
          </label>
          {field('tiles', 'Tile amounts (comma separated, repeat to fill)')}
        </>
      )}
      {['pay', 'fixed'].includes(t) && f !== 'custom' && (
        <>
          <label>
            Plan until
            <select {...register('duration')}>
              <option>Count</option>
              <option>End date</option>
            </select>
          </label>
          {c.duration === 'End date' && field('end', 'End date', 'date')}
        </>
      )}
      {c.duration === 'Count' &&
        ![...events, 'target', 'bingo'].includes(t) &&
        f !== 'custom' &&
        field(
          'count',
          t === 'habit'
            ? 'Days'
            : t === 'envelope'
              ? 'Envelopes'
              : 'Number of contributions',
          'number',
        )}
      {error && <p role="alert">{error}</p>}
      <button disabled={!!error} className="primary">
        Review your plan
      </button>
    </form>
  )
}
export function Review({ c, money, begin, busy }) {
  const rows = schedule(c),
    { total, months, average, max } = preview(rows)
  return (
    <>
      <h2>{c.name}</h2>
      <p>{c.purpose}</p>
      {!!rows.length && <small>{rows.length} planned steps</small>}
      <div className="wash stack">
        <small>Potential savings · {c.freq}</small>
        <strong className="number">{total ? money(total) : 'Variable'}</strong>
        {total > 0 && (
          <p>
            Average {money(average)} · Highest {money(max)}
          </p>
        )}
        <p>
          From {c.start} {rows.at(-1)?.date && 'through ' + rows.at(-1).date}
        </p>
      </div>
      {rows[0]?.cents < rows.at(-1)?.cents && (
        <p className="warning">
          Amounts increase over time. Check the later months before you start.
        </p>
      )}
      {events.includes(c.type) && (
        <p>
          {c.type === 'income'
            ? c.amount + '% of recorded income'
            : 'Round expenses up to multiples of ' + c.amount}
          . Review each suggestion before recording. Future amounts are unknown.
        </p>
      )}
      {c.type === 'habit' && (
        <p>{c.habit} · Check-ins are separate from money set aside.</p>
      )}
      {!!total && (
        <>
          <h3>First steps</h3>
          {rows.slice(0, 5).map((r) => (
            <div key={r.id} className="row">
              <span>{r.date || '#' + r.id}</span>
              <strong>{money(r.cents)}</strong>
            </div>
          ))}
        </>
      )}
      {Object.keys(months).length > 0 && (
        <details open>
          <summary>Monthly commitment</summary>
          {Object.entries(months).map(([m, v]) => (
            <div key={m} className="row py-1">
              <span>{m}</span>
              <strong>{money(v)}</strong>
            </div>
          ))}
        </details>
      )}
      <p>
        You can pause or change future steps. Starting this plan records no
        savings.
      </p>
      <button className="primary" disabled={busy} onClick={begin}>
        Start challenge
      </button>
    </>
  )
}
