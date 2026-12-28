import { z } from 'zod'
import { parseMoney, MAX_CENTS } from '../horizon/services/horizonModel'
import { localDate, isIsoDate, shiftDate } from '../rhythm/services/rhythmModel'

export const catalog = [
  [
    'starter',
    '30-Day Starter',
    'Start small',
    'Try a short routine.',
    30,
    10,
    10,
  ],
  [
    'daily',
    '365-Day Peso',
    'Save a little every day',
    'Add a little more each day.',
    365,
    1,
    1,
  ],
  [
    'reverse',
    'Reverse 365-Day',
    'Save a little every day',
    'Begin with the largest amount.',
    365,
    1,
    1,
  ],
  [
    'fixed',
    'Fixed Savings',
    'Save a little every day',
    'Repeat an amount you choose.',
    365,
    20,
    0,
  ],
  [
    'weekly',
    '52-Week Savings',
    'Save every week',
    'Build up on your chosen weekday.',
    52,
    10,
    10,
    'weekly',
  ],
  [
    'pay',
    'Payday Savings',
    'Save when money arrives',
    'Plan around payments without assuming receipt.',
    24,
    500,
    0,
    'semi-monthly',
  ],
  [
    'income',
    'Percentage of Income',
    'Save when money arrives',
    'Choose a share of recorded income.',
    1,
    10,
    0,
    'per receipt',
  ],
  [
    'change',
    'Spare Change',
    'Save at your own pace',
    'Round recorded purchases up.',
    1,
    10,
    0,
    'per expense',
  ],
  [
    'habit',
    'No-Spend',
    'Save at your own pace',
    'Check in on a discretionary habit.',
    7,
    0,
    0,
  ],
  [
    'envelope',
    '100 Envelope',
    'Make saving fun',
    'Fill envelopes in any order.',
    100,
    1,
    0,
    'anytime',
  ],
  [
    'bingo',
    'Savings Bingo',
    'Make saving fun',
    'Complete rows and columns.',
    9,
    20,
    0,
    'anytime',
  ],
  [
    'target',
    'Custom Target',
    'Create your own',
    'Spread a goal across your dates.',
    180,
    30000,
    0,
  ],
].map(
  ([type, name, group, description, count, amount, step, freq = 'daily']) => ({
    type,
    name,
    group,
    description,
    count,
    amount: String(amount),
    step: String(step),
    freq,
  }),
)
export const events = ['income', 'change']
export const boards = ['bingo', 'envelope']
export const variable = [...events, 'habit']
export const options = [
  'daily',
  'weekly',
  'fortnightly',
  'monthly',
  'semi-monthly',
  'custom',
]
export function defaults(type, start = localDate(), period = {}) {
  const { name, count, amount, step, freq } = catalog.find(
    (t) => t.type === type,
  )
  const pay =
    type === 'pay' && ['monthly', 'semi_monthly'].includes(period?.type)
  return {
    type,
    name,
    start,
    count,
    amount,
    step,
    freq: pay && period.type === 'monthly' ? 'monthly' : freq,
    reverse: type === 'reverse',
    purpose: '',
    notes: '',
    end: shiftDate(start, type === 'pay' ? 364 : 179),
    duration: type === 'pay' && pay ? 'End date' : 'Count',
    initial: '0',
    weekday: new Date(start).getUTCDay(),
    first: pay ? Number(period.payday1) || 15 : 15,
    second: pay ? Number(period.payday2) || 30 : 30,
    dates: start,
    tiles: '20,50,100,200,500',
    size: 3,
    habit: 'Impulse shopping',
    reminder: '',
    native: false,
    cadence: 'Due dates',
  }
}
export function check(ok, message = 'Invalid challenge data.') {
  if (!ok) throw Error(message)
}
export const day = z
  .string()
  .refine((d) => isIsoDate(d) && d >= '1900-01-01' && d <= '9999-12-31')
const int = (min, max) => z.number().int().min(min).max(max)
const money = z.string().min(1).max(16)
export const config = z.strictObject({
  type: z.enum(catalog.map((c) => c.type)),
  name: z.string().trim().min(1).max(80),
  purpose: z.string().max(120),
  notes: z.string().max(500),
  start: day,
  end: day,
  duration: z.enum(['Count', 'End date']),
  count: int(1, 3660),
  amount: money,
  step: money,
  initial: money,
  weekday: int(0, 6),
  first: int(1, 31),
  second: int(1, 31),
  freq: z.enum([...options, 'anytime', 'per receipt', 'per expense']),
  reverse: z.boolean(),
  dates: z.string().max(42000),
  tiles: z.string().max(500),
  size: z.union([z.literal(3), z.literal(5)]),
  habit: z.enum([
    'Impulse shopping',
    'Food delivery extras',
    'Online shopping',
    'Entertainment extras',
    'Optional upgrades',
  ]),
  native: z.boolean(),
  reminder: z.string().regex(/^$|^([01]\d|2[0-3]):[0-5]\d$/),
  cadence: z.enum(['Due dates', 'Daily', 'Mondays']),
})
export const positive = (v) => parseMoney(v, { positive: true })
export const sum = (values) =>
  values.reduce((s, v) => {
    check(Number.isSafeInteger(s + v), 'Total is too large.')
    return s + v
  }, 0)
export function suggest(c, amount) {
  const unit = positive(c.amount),
    value = positive(amount)
  if (c.type === 'change') return (unit - (value % unit)) % unit
  check(unit <= 10000, 'Choose up to 100%.')
  return Math.floor((value * unit + 5000) / 10000)
}
function datesFor(c) {
  const { start, end, freq, type, count } = c
  const target =
    type === 'target' ||
    (['pay', 'fixed'].includes(type) &&
      c.duration === 'End date' &&
      freq !== 'custom')
  if (target) check(end >= start, 'Choose a target date on or after the start.')
  if (freq === 'custom') {
    const dates = c.dates.split(',').map((d) => d.trim())
    check(
      dates.length <= 3660 &&
        dates.every(
          (d, i) =>
            day.safeParse(d).success &&
            d >= start &&
            (!target || d <= end) &&
            (!i || d > dates[i - 1]),
        ),
      'Enter unique dates in order within your plan.',
    )
    return dates
  }
  const anchor = new Date(start),
    y = anchor.getUTCFullYear(),
    m = anchor.getUTCMonth(),
    d = anchor.getUTCDate()
  const offset =
    type === 'weekly' ? (c.weekday - anchor.getUTCDay() + 7) % 7 : 0
  const dates = []
  const semi = freq === 'semi-monthly'
  if (semi)
    check(
      c.first < c.second && c.first <= 27,
      'Use two different days. Choose the first by day 27.',
    )
  for (let i = 0; i <= 3663; i++) {
    let date
    if (semi || freq === 'monthly') {
      const month = m + (semi ? Math.floor(i / 2) : i)
      const dom = semi
        ? i % 2
          ? c.second
          : c.first
        : type === 'pay'
          ? c.first
          : d
      date = new Date(
        Date.UTC(
          y,
          month,
          Math.min(dom, new Date(Date.UTC(y, month + 1, 0)).getUTCDate()),
        ),
      )
        .toISOString()
        .slice(0, 10)
    } else
      date = shiftDate(
        start,
        offset + i * { daily: 1, weekly: 7, fortnightly: 14 }[freq],
      )
    check(day.safeParse(date).success, 'Dates outside supported range.')
    if (target && date > end) break
    if (date >= start) dates.push(date)
    check(dates.length <= 3660, 'Use up to 3,660 contributions.')
    if (!target && dates.length === count) break
  }
  check(dates.length, 'No dates in this range.')
  return dates
}
export function schedule(input) {
  const parsed = config.safeParse(input)
  check(
    parsed.success,
    'Check the name, dates and whole-number settings (1–3,660 steps).',
  )
  const c = parsed.data,
    t = c.type
  const template = catalog.find((v) => v.type === t)
  check(
    ['pay', 'fixed', 'target'].includes(t)
      ? options.includes(c.freq) && !(t === 'pay' && c.freq === 'daily')
      : template.freq === c.freq,
  )
  const a = t === 'habit' ? 0 : positive(c.amount),
    step = parseMoney(c.step),
    initial = parseMoney(c.initial)
  if (events.includes(t)) {
    suggest(c, 1)
    return []
  }
  const tiles = t === 'bingo' ? c.tiles.split(',').map(positive) : []
  check(tiles.length <= c.size ** 2, 'Use at most one amount per tile.')
  const dates = boards.includes(t)
    ? Array(t === 'bingo' ? c.size ** 2 : c.count).fill(null)
    : datesFor(c)
  const n = dates.length
  let base = a
  if (t === 'target') {
    check(
      initial === 0 || (initial < a && n > 1),
      'Leave room for at least one more installment.',
    )
    base = Math.floor((a - initial) / (n - Number(initial > 0)))
    check(base > 0, 'Increase the target or use fewer dates.')
  }
  const rows = dates.map((date, i) => {
    let cents = base
    if (t === 'target')
      cents =
        i === n - 1
          ? a - initial - base * (n - 1 - Number(initial > 0))
          : !i && initial
            ? initial
            : base
    if (t === 'bingo') cents = tiles[i % tiles.length]
    if (t === 'envelope') cents = a * (i + 1)
    if (['starter', 'daily', 'weekly', 'reverse'].includes(t))
      cents = a + step * (c.reverse ? n - i - 1 : i)
    check(cents <= MAX_CENTS, 'Reduce the amount or increment.')
    return { id: String(i + 1), date, cents }
  })
  check(sum(rows.map((r) => r.cents)) <= MAX_CENTS, 'Reduce the planned total.')
  return rows
}
export function preview(rows) {
  const months = {}
  for (const r of rows)
    if (r.date && r.cents) {
      const m = r.date.slice(0, 7)
      months[m] = (months[m] || 0) + r.cents
    }
  const total = sum(rows.map((r) => r.cents))
  return {
    total,
    months,
    max: Math.max(0, ...rows.map((r) => r.cents)),
    average: total ? Math.round(total / rows.length) : 0,
  }
}
