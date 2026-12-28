import { it, expect } from 'vitest'
import { schedule, defaults, preview, suggest } from './engine'
const make = (type, patch = {}) =>
  schedule({ ...defaults(type, '2027-01-01'), ...patch })
it.each([
  ['daily', 66795],
  ['reverse', 66795],
  ['starter', 4650],
  ['weekly', 13780],
  ['fixed', 7300],
  ['envelope', 5050],
  ['income', 0],
  ['change', 0],
  ['habit', 0],
  ['pay', 12000],
  ['target', 30000],
  ['bingo', 1240],
])('%s example', (type, total) =>
  expect(preview(make(type)).total).toBe(total * 100),
)
it('monthly commitments', () => {
  const p = preview(make('daily'))
  expect(Object.values(p.months).map((v) => v / 100)).toEqual([
    496, 1274, 2325, 3165, 4216, 4995, 6107, 7068, 7755, 8959, 9585, 10850,
  ])
  expect([p.average, p.max]).toEqual([18300, 36500])
  expect(make('reverse')[0].cents).toBe(36500)
})
it('preserves anchors', () => {
  const leap = make('daily', { start: '2023-07-01' })
  expect(leap).toHaveLength(365)
  expect(leap.at(-1).date).toBe('2024-06-29')
  expect(
    make('fixed', { freq: 'monthly', start: '2024-01-31', count: 3 }).map(
      (r) => r.date,
    ),
  ).toEqual(['2024-01-31', '2024-02-29', '2024-03-31'])
  expect(make('weekly', { weekday: 1 })[0].date).toBe('2027-01-04')
  expect(make('pay', { freq: 'fortnightly' })[1].date).toBe('2027-01-15')
  expect(
    make('fixed', { freq: 'custom', dates: '2027-01-02,2028-01-02' }),
  ).toHaveLength(2)
})
it('exact cents and rounding', () => {
  expect(
    make('target', { amount: '10', end: '2027-01-03' }).map((r) => r.cents),
  ).toEqual([333, 333, 334])
  expect(preview(make('target', { initial: '25' })).total).toBe(3000000)
  expect(suggest(defaults('income'), 5000)).toBe(50000)
  expect(suggest(defaults('income'), 0.05)).toBe(1)
  expect(suggest(defaults('change'), 47)).toBe(300)
  expect(suggest(defaults('change'), 50)).toBe(0)
  expect(preview(make('envelope', { amount: '5' })).total).toBe(2525000)
  expect(preview(make('starter', { step: '0' })).total).toBe(30000)
  expect(
    preview(make('daily', { count: 3, amount: '2', step: '3' })).total,
  ).toBe(1500)
})
it.each(['0', '-1', '0.001', '9999999999999', 'NaN'])('rejects %s', (amount) =>
  expect(() => make('daily', { amount })).toThrow(),
)
it.each([10, 20, 50, 100, 500])('fixed %i', (v) => {
  const count = v === 500 ? 52 : 365
  expect(
    preview(
      make('fixed', {
        freq: v === 500 ? 'weekly' : 'daily',
        count,
        amount: String(v),
      }),
    ).total,
  ).toBe(v * 100 * count)
})
it('derives payday count from dates and preserves Rhythm anchors', () => {
  const monthly = defaults('pay', '2027-01-01', {
    type: 'monthly',
    payday1: 31,
  })
  const rows = schedule(monthly)
  expect(rows).toHaveLength(12)
  expect(rows[1].date).toBe('2027-02-28')
  expect(rows[2].date).toBe('2027-03-31')
  expect(
    make('fixed', { duration: 'End date', end: '2027-01-03' }),
  ).toHaveLength(3)
  expect(make('pay', { duration: 'End date', end: '2027-02-28' })).toHaveLength(
    4,
  )
})
it('rejects invalid schedules', () => {
  for (const patch of [
    { count: 0 },
    { count: 3661 },
    { start: '2027-02-29' },
    { amount: '1000000000', step: '1' },
  ])
    expect(() => make('daily', patch)).toThrow()
  expect(() => make('income', { amount: '100.01' })).toThrow()
  expect(() =>
    make('pay', { freq: 'custom', dates: '2027-01-02,2027-01-02' }),
  ).toThrow()
})
