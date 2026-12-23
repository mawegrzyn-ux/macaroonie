// The Test data page in words, and what it checks before it asks the server.
// Relative imports only: api/test reads this file (bookings-test-data-words.test.mjs).

const nf = n => Number(n || 0).toLocaleString('en-GB')
export const plural = (n, one, many = one + 's') => nf(n) + ' ' + (Number(n) === 1 ? one : many)

// ── Days ─────────────────────────────────────────────────────

/** The day it is at a venue, YYYY-MM-DD: at half past midnight in summer the UTC day is still yesterday. */
export const dayAt = (timezone, now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: timezone || 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now)
export function addDays(day, n) {
  const d = new Date(day + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
/** The days from one to another, both counted. */
export const daysIn = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1
/** "3 Dec 2026" from YYYY-MM-DD. */
export const dayWords = day => new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(day + 'T12:00:00Z'))
export const rangeWords = (from, to) => (from === to ? 'on ' + dayWords(from) : 'from ' + dayWords(from) + ' to ' + dayWords(to))

const rangeProblem = (from, to, most) => (!from || !to ? 'Pick the first and the last day.'
  : to < from ? 'The last day is before the first.'
    : most && daysIn(from, to) > most ? 'Pick ' + most + ' days at most at a time.' : null)

// ── Bookings ─────────────────────────────────────────────────

/** The booking statuses, in the words of the Bookings page. */
export const BOOKING_STATUSES = [
  { value: 'confirmed', label: 'Confirmed' }, { value: 'unconfirmed', label: 'Not confirmed' }, { value: 'reconfirmed', label: 'Re-confirmed' },
  { value: 'arrived', label: 'Arrived' }, { value: 'seated', label: 'Seated' }, { value: 'checked_out', label: 'Left' },
]
export const seedProblem = ({ from, to, pct }) => rangeProblem(from, to, 92) || (pct >= 1 && pct <= 100 ? null : 'Say how full, from 1 to 100%.')
export const seededWords = r => 'Added ' + plural(r.created, 'test booking') + ' on ' + r.daysOpen + ' of ' + plural(r.daysTotal, 'day') + '.' + (r.daysOpen < r.daysTotal ? ' The venue is closed on the others.' : '')
export const clearProblem = ({ all, from, to }) => (all ? null : rangeProblem(from, to))

// ── Food safety and checklists ───────────────────────────────

export const HS_KINDS = [
  { key: 'temps', label: 'Fridge and freezer temperatures', hint: 'One reading for each fridge or freezer at each check time.', one: 'fridge or freezer reading', many: 'fridge and freezer readings' },
  { key: 'holds', label: 'Hot and cold hold checks', hint: 'One reading for each station at each check time.', one: 'hold check', many: 'hold checks' },
  { key: 'cooking', label: 'Cooking checks', hint: 'The checks each session needs, on dishes picked from the published menus.', one: 'cooking check', many: 'cooking checks' },
  { key: 'orders', label: 'Past orders to suppliers', hint: 'From the venue\'s order lists, on each supplier\'s delivery days.', one: 'supplier order', many: 'supplier orders' },
  { key: 'deliveries', label: 'Delivery checks', hint: 'Books those orders in, with a temperature for each kind of storage.', one: 'delivery check', many: 'delivery checks' },
  { key: 'checklists', label: 'Checklists and audits', hint: 'Finished, with every task ticked.', one: 'checklist', many: 'checklists' },
]
const listed = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1))
/** "12 hold checks and 1 checklist", or "nothing". counts: { temps, holds, ... }. */
export const countWords = counts => listed(HS_KINDS.filter(k => counts?.[k.key] > 0).map(k => plural(counts[k.key], k.one, k.many))) || 'nothing'
export const countTotal = counts => HS_KINDS.reduce((n, k) => n + (Number(counts?.[k.key]) || 0), 0)
export const hsProblem = ({ from, to, kinds, today }) => rangeProblem(from, to, 366) || (to > today ? 'Only days up to today can be filled.' : null) || (kinds.length ? null : 'Tick what to make.')

// ── Till sales ───────────────────────────────────────────────

// The API makes at most 31 days and 10,000 orders a request; a busy day can
// be about 1.7 times the average (Saturdays, December), so a long range goes
// a few weeks at a time, one request after another.
const TILL_REQ_DAYS = 31
const TILL_REQ_ORDERS = 8000
const TILL_MAX_BACK = 1100

export function tillChunks(from, to, perDay) {
  const size = Math.max(1, Math.min(TILL_REQ_DAYS, Math.floor(TILL_REQ_ORDERS / (Math.max(1, perDay) * 1.75))))
  const out = []
  for (let d = from; d <= to; d = addDays(d, size)) {
    const end = addDays(d, size - 1)
    out.push([d, end < to ? end : to])
  }
  return out
}
export const tillProblem = ({ from, to, perDay, today }) => rangeProblem(from, to)
  || (to >= today ? 'Only days before today can be filled.' : null)
  || (daysIn(from, today) - 1 > TILL_MAX_BACK ? 'Three years back is about as far as it goes.' : null)
  || (perDay >= 1 && perDay <= 1000 ? null : 'Say how many orders a day, from 1 to 1,000.')

export const NO_SUMS = Object.freeze({ days: 0, orders: 0, left_out: 0, refused_count: 0, refused: [], closed_days: 0, real_days: [], replaced_days: 0, replaced_checks: 0 })
/** The run so far with one more answer of POST .../test-data/till/generate. */
export const addSums = (s, r) => ({
  days: s.days + r.days, orders: s.orders + r.orders,
  left_out: s.left_out + (r.left_out || 0), refused_count: s.refused_count + (r.refused_count || 0),
  refused: [...s.refused, ...(r.refused || [])].slice(0, 5),
  closed_days: s.closed_days + r.closed_days, real_days: [...s.real_days, ...r.real_days],
  replaced_days: s.replaced_days + (r.replaced?.days || 0), replaced_checks: s.replaced_checks + (r.replaced?.checks || 0),
})
/** The lines under a run's first one: what is left out, and what is made again. */
export function tillLines({ sums: x, dry }) {
  const out = []
  if (x.closed_days) out.push(plural(x.closed_days, 'day') + ' the venue is closed ' + (x.closed_days === 1 ? 'is' : 'are') + ' left out.')
  if (x.real_days.length) out.push(plural(x.real_days.length, 'day') + ' with real till sales ' + (x.real_days.length === 1 ? 'is' : 'are') + ' left alone: ' + x.real_days.slice(0, 5).map(dayWords).join(', ') + (x.real_days.length > 5 ? ' and more' : '') + '.')
  if (x.replaced_days) out.push(plural(x.replaced_days, 'test day') + ' made before ' + (dry ? 'would be' : (x.replaced_days === 1 ? 'was' : 'were')) + ' made again (' + plural(x.replaced_checks, 'check') + ').')
  return out
}
