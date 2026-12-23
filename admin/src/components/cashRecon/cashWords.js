// src/components/cashRecon/cashWords.js
//
// The cash-up's words about figures: what a status is called, whether a day
// balances, and the sentence the week and the day open with. The sums are
// shared/cashRecon.js's. No React and no "@/" imports: api/test/
// cash-office-pages.test.mjs reads it.

/** A day's status as people say it, and the colour that goes with it. */
export const STATUS_WORDS = {
  none:      { words: 'Not started', tone: 'plain' },
  draft:     { words: 'Not sent in', tone: 'due' },
  submitted: { words: 'Sent in', tone: 'done' },
}

const money = n => '£' + Math.abs(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
/**
 * An amount as it was typed, as a number: "£1,240.50", "12,50" and "1.240,50"
 * alike. A last comma with one or two digits after it is a decimal comma (a
 * keypad set to a region that writes them so); any other comma parts the
 * thousands. 0 when it isn't an amount.
 */
export function readAmount(v) {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0
  let t = String(v ?? '').replace(/[^0-9.,-]/g, '')
  if (/,\d{1,2}$/.test(t)) t = t.slice(0, t.lastIndexOf(',')).replace(/[.,]/g, '') + '.' + t.slice(t.lastIndexOf(',') + 1)
  const n = parseFloat(t.replace(/,/g, ''))
  return Number.isNaN(n) ? 0 : n
}
/** What an amount's box keeps of what is typed: the comma too, until it is read. */
export const amountKeys = text => String(text).replace(/[^0-9.,-]/g, '')

const pence = n => Math.round((Number(n) || 0) * 100)

/** A variance in words: { state: 'balanced' | 'short' | 'over', text: '£12.40 short' }. Actual less expected. */
export function balanceWords(variance) {
  const p = pence(variance)
  if (!p) return { state: 'balanced', text: 'Balances' }
  return { state: p < 0 ? 'short' : 'over', text: money(p / 100) + (p < 0 ? ' short' : ' over') }
}

const count = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)
const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])

/**
 * What the week says under its name. days: [{ name: 'Tuesday', date, status, variance }]
 * (the days the venue is open; variance null with no figures), today: YYYY-MM-DD.
 */
export function weekSentence(days, today) {
  const due = days.filter(d => d.date <= today)
  if (!due.length) return 'This week hasn\'t started.'
  const sent = due.filter(d => d.status === 'submitted').length
  const first = sent === due.length ? (due.length === 1 ? 'The day so far is sent in.' : 'All ' + due.length + ' days so far are sent in.')
    : sent ? sent + ' of ' + count(due.length, 'day') + ' so far sent in.' : 'Nothing is sent in yet.'
  const off = due.filter(d => d.variance != null && balanceWords(d.variance).state !== 'balanced')
  if (!off.length) return first + (due.some(d => d.variance != null) ? ' Every day with figures balances.' : '')
  if (off.length > 2) return first + ' ' + off.length + ' days don\'t balance.'
  return first + ' ' + list(off.map(d => d.name + ' is ' + balanceWords(d.variance).text)) + '.'
}

/** What the day says under its name, from cashDay()'s figures. */
export function daySentence(figures, { started }) {
  if (!started) return 'Nothing is entered yet.'
  const b = balanceWords(figures.variance)
  return b.state === 'balanced' ? 'It balances: ' + money(figures.expected) + ' expected, and all of it is accounted for.'
    : b.text[0].toUpperCase() + b.text.slice(1) + ': ' + money(figures.expected) + ' expected, ' + money(figures.counted) + ' accounted for.'
}
