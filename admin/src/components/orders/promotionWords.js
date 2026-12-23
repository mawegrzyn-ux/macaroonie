// Promotions in words: what an offer gives, when it runs, whether it is on
// now; and a schedule in words, which Menu times and the menu screens use too.
// Relative imports only: api/test reads this file. What an offer takes off is
// worked out by shared/promotions.js, never here.

import { daysLabel, isScheduled, menuOnAt } from '../../../../shared/menuSchedule.js'

const count = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)
export const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
/** "£15", "£3.50". */
export const pounds = p => { const n = (Number(p) || 0) / 100; return '£' + (Number.isInteger(n) ? n : n.toFixed(2)) }

// ── A schedule ({ from, until, times }, shared/menuSchedule.js) ──

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const dayMs = ymd => Date.parse(ymd + 'T12:00:00Z')

/** "31 Jan", with its year when it is more than half a year away. */
export function dateWords(ymd, today) {
  const [y, m, d] = ymd.split('-').map(Number)
  const near = today && Math.abs(dayMs(ymd) - dayMs(today)) < 183 * 86400_000
  return d + ' ' + MONTHS[m - 1] + (near ? '' : ' ' + y)
}

/** "Every day", "Mon to Thu", "Sat and Sun", "Mon, Wed and Fri". */
export const daysWords = days => list(daysLabel(days).split(', ').map(r => r.replace('–', ' to '))) || 'No days picked'

const allDay = t => t.start === '00:00' && t.end >= '23:59'
const timeWords = t => daysWords(t.days || []) + (allDay(t) ? '' : ' ' + t.start + ' to ' + t.end)

/** Its dates alone: "until 31 Jan", "from 1 Jan to 31 Jan", "since 1 Mar", "ended 3 Dec", or ''. */
export function datesWords(s, today) {
  const w = d => dateWords(d, today)
  if (s?.until && today && s.until < today) return 'ended ' + w(s.until)
  const begun = s?.from && today && s.from <= today
  if (s?.from && s.until) return begun ? 'until ' + w(s.until) : 'from ' + w(s.from) + ' to ' + w(s.until)
  if (s?.from) return (begun ? 'since ' : 'from ') + w(s.from)
  return s?.until ? 'until ' + w(s.until) : ''
}

/**
 * "Mon to Fri 11:00 to 15:00, and Sat 12:00 to 16:00, until 31 Jan"; `always`
 * when nothing is set, "Every day, until 31 Jan" when it has dates only.
 */
export function scheduleWords(s, today, always = 'Any time') {
  if (!isScheduled(s)) return always
  const times = (s.times || []).map(timeWords)
  const words = [times.length > 1 ? times.slice(0, -1).join(', ') + ', and ' + times[times.length - 1] : times[0] ?? 'Every day', datesWords(s, today)].filter(Boolean).join(', ')
  return words.charAt(0).toUpperCase() + words.slice(1)
}

const addDays = (ymd, n) => new Date(dayMs(ymd) + n * 86400_000).toISOString().slice(0, 10)
const mins = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m }

/** The next time in the week ahead it comes on after `at` ({ date, dow, minutes }): { days, date, start }, or null. */
export function nextOn(s, at) {
  for (let n = 0; n <= 7; n++) {
    const date = addDays(at.date, n)
    if ((s.from && date < s.from) || (s.until && date > s.until)) continue
    const starts = (s.times || []).filter(t => (t.days || []).includes((at.dow + n) % 7) && (n || mins(t.start) > at.minutes)).map(t => t.start).sort()
    if (starts.length) return { days: n, date, start: starts[0] }
  }
  return null
}

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

// ── An offer ─────────────────────────────────────────────────

/** Whether it runs at `at` ({ date, dow, minutes }): { key, label, tone }. */
export function promoStatus(p, at) {
  const s = p.schedule || {}
  if (!p.is_active) return { key: 'off', label: 'Switched off', tone: 'plain' }
  if (p.max_uses && p.uses >= p.max_uses) return { key: 'used', label: 'Used up', tone: 'due' }
  if (s.until && s.until < at.date) return { key: 'ended', label: 'Ended', tone: 'plain' }
  if (s.from && s.from > at.date) return { key: 'scheduled', label: 'Starts ' + dateWords(s.from, at.date), tone: 'info' }
  if (menuOnAt(s, at)) return { key: 'active', label: 'On now', tone: 'done' }
  const next = nextOn(s, at)
  if (!next) return { key: 'ended', label: 'Ended', tone: 'plain' }
  return { key: 'waiting', label: 'Next on ' + (next.days ? (next.days === 1 ? 'tomorrow' : DAYS[(at.dow + next.days) % 7]) + ' ' : 'at ') + next.start, tone: 'info' }
}

const every = p => !p.item_ids?.length && !p.section_ids?.length

/** What it gives: "20% off orders of £30 or more", "Buy 1 get 1 free on chosen dishes". */
export function offerWords(p) {
  const offOf = v => (p.discount_type === 'amount' ? pounds(v) : (Number(v) || 0) + '%') + ' off'
  const min = Number(p.min_subtotal_pence) || 0
  const spend = 'orders of ' + pounds(min) + ' or more'
  const many = Math.max(1, Number(p.get_qty) || 1)
  const part = Number(p.get_percent) >= 100 ? 'free' : p.get_percent + '% off'
  let words
  if (p.kind === 'basket') words = offOf(p.discount_value) + ' ' + (min ? spend : 'the whole order')
  else if (p.kind === 'tiered') {
    const tiers = [...(p.tiers || [])].filter(t => Number(t.value) > 0).sort((a, b) => a.min_pence - b.min_pence)
    words = tiers.length ? 'Spend ' + tiers.map(t => pounds(t.min_pence) + ' for ' + offOf(t.value)).join(', ') : 'More off the more they spend'
  } else {
    if (p.kind === 'item') words = offOf(p.discount_value) + ' ' + (every(p) ? 'every dish' : 'each chosen dish')
    else if (p.kind === 'bogo') words = 'Buy ' + p.buy_qty + ' get ' + many + ' ' + part + ' on ' + (every(p) ? 'every dish' : 'chosen dishes')
    else if (p.kind === 'free_item') words = part === 'free' ? (many === 1 ? 'A free dish' : many + ' free dishes') : part + ' ' + count(many, 'dish', 'dishes')
    else {
      const parts = (p.bundle || []).map(c => (c.qty > 1 ? c.qty + ' x ' : '') + (String(c.label || '').trim() || 'a dish'))
      words = (list(parts) || 'A meal deal') + ' for ' + pounds(p.bundle_price_pence)
    }
    if (min) words += ', on ' + spend
  }
  if (p.required_item_ids?.length) words += ', with a certain dish in the basket'
  if (p.max_discount_pence) words += ', at most ' + pounds(p.max_discount_pence) + ' off'
  return words
}

/** The whole offer: "20% off orders of £30 or more, Mon to Thu, until 31 Jan." */
export function promoWords(p, today) {
  const s = p.schedule
  const when = !isScheduled(s) ? '' : s.times?.length ? scheduleWords(s, today) : datesWords(s, today)
  return offerWords(p) + (when ? ', ' + when.replace(/^Every\b/, 'every') : '') + '.'
}

/** How a guest gets it, and where: "Comes off by itself, online and on the till." */
export function howWords(p, venueNames = {}) {
  const channels = p.channels?.length ? p.channels : ['online']
  const where = channels.includes('online') ? (channels.includes('pos') ? 'online and on the till' : 'online') : 'on the till'
  const how = p.apply_mode === 'code' ? 'With the code ' + p.code : p.apply_mode === 'manual' ? 'The guest taps to use it' : 'Comes off by itself'
  const at = p.venue_ids?.length ? ', only at ' + list(p.venue_ids.map(id => venueNames[id] || 'a venue')) : ''
  return how + ', ' + where + at + '.' + (p.exclusive ? " Can't be combined with others." : '')
}

/** "Used 12 times, £34.50 off so far." */
export function usesWords(p) {
  const n = Number(p.uses) || 0
  if (!n) return 'Not used yet' + (p.max_uses ? ', ' + count(p.max_uses, 'use') + ' to give' : '') + '.'
  return 'Used ' + (p.max_uses ? n + ' of ' + count(p.max_uses, 'time') : count(n, 'time')) + ', ' + pounds(p.discount_given_pence) + ' off so far.'
}

/** The sentence under the page's name. */
export function promosSentence(promos, at) {
  if (!promos.length) return 'Money off, free dishes, meal deals and codes, online and on the till.'
  const by = key => promos.filter(p => promoStatus(p, at).key === key)
  const on = by('active'), later = by('scheduled').length + by('waiting').length
  const head = !on.length ? 'No promotion is on now.'
    : on.length <= 3 ? 'On now: ' + list(on.map(p => p.name)) + '.'
    : count(on.length, 'promotion') + ' are on now.'
  return head + (later ? ' ' + count(later, 'comes', 'come') + ' on later.' : '')
}
