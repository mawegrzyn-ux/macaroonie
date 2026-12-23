// src/components/bookings/dayList.js
//
// The Bookings page's day, worked out: which bookings each choice shows, who
// is late, the sentence the page opens with, and the rows under each sitting.
// Every time is the venue's clock (venueTime.js). No React (api/test reads it).

import { venueTime } from './venueTime.js'
import { guestsText } from './bookingText.js'

const EXPECTED = new Set(['unconfirmed', 'confirmed', 'reconfirmed'])
const HERE = new Set(['arrived', 'seated'])
const NOT_COMING = new Set(['cancelled', 'no_show'])

/** Ten minutes past its time and nobody has marked it arrived: late. */
export const LATE_AFTER_MIN = 10

/** The page's choices, each with the bookings it shows. `coming` is what it opens with. */
export const SHOWS = {
  coming:  b => !NOT_COMING.has(b.status) && b.status !== 'checked_out',
  ask:     b => b.status === 'unconfirmed',
  left:    b => b.status === 'checked_out',
  not:     b => NOT_COMING.has(b.status),
  all:     () => true,
}

const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many)

/** The choices to offer, with how many each holds: the ones with none are left out, but not the first. */
export function choices(bookings, picked = 'coming') {
  const words = { coming: 'Expected and here', ask: 'Not confirmed', left: 'Left', not: 'Cancelled or no show', all: 'All' }
  return Object.keys(words)
    .map(k => ({ value: k, n: bookings.filter(SHOWS[k]).length }))
    .filter(c => c.value === 'coming' || c.value === picked || (c.n > 0 && !(c.value === 'all' && bookings.every(SHOWS.coming))))
    .map(c => ({ value: c.value, label: words[c.value] + ' ' + c.n }))
}

/** How many minutes late a booking is, or null: nobody has marked it arrived, and its time is still running. */
export function minutesLate(b, now) {
  if (!EXPECTED.has(b.status)) return null
  const mins = Math.floor((now - Date.parse(b.starts_at)) / 60_000)
  return mins >= LATE_AFTER_MIN && now < Date.parse(b.ends_at) ? mins : null
}

const digits = v => String(v ?? '').replace(/\D/g, '')

/** Whether what was typed is in a booking's name, email, phone (its digits, however they are spaced) or reference. */
export function matches(b, typed) {
  const q = typed.trim().toLowerCase()
  if (!q) return true
  if ([b.guest_name, b.guest_email, b.guest_phone].some(v => String(v ?? '').toLowerCase().includes(q))) return true
  if (String(b.reference ?? '').toLowerCase().startsWith(q.replace(/^#/, '')) && q.replace(/^#/, '').length >= 3) return true
  const d = digits(q)
  return d.length >= 3 && /^[\d\s()+-]+$/.test(q) && digits(b.guest_phone).includes(d)
}

/** The sentence the page opens with. today: whether the day is the venue's today. */
export function daySentence(bookings, { today = false, past = false, now = 0 } = {}) {
  const on = bookings.filter(b => !NOT_COMING.has(b.status))
  const guests = on.reduce((n, b) => n + (Number(b.covers) || 0), 0)
  if (!on.length) return past ? 'No bookings that day.' : 'No bookings yet.'
  const parts = [plural(on.length, 'booking', 'bookings') + ', ' + guestsText(guests) + '.']
  if (today) {
    const here = on.filter(b => HERE.has(b.status)).length
    const late = on.filter(b => minutesLate(b, now) != null).length
    if (here) parts.push(here + (here === 1 ? ' is' : ' are') + ' here now.')
    if (late) parts.push(late + (late === 1 ? ' is' : ' are') + ' late.')
  }
  const ask = on.filter(SHOWS.ask).length
  if (ask && !past) parts.push(ask + ' not confirmed.')
  return parts.join(' ')
}

const mins = t => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m }

/**
 * The rows in time order under the sitting each starts in: [{ key, name, rows,
 * guests }]. Sittings can overlap (All day and Dinner): a booking goes under
 * the shortest that holds its time, and any left over under Other times. One
 * heading alone says nothing, so it has no name then.
 */
export function bySitting(rows, sittings, tz) {
  const list = [...rows].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at) || String(a.guest_name).localeCompare(String(b.guest_name)))
  const day = (sittings ?? []).map(s => ({ ...s, from: String(s.opens_at).slice(0, 5), to: String(s.closes_at).slice(0, 5) }))
    .sort((a, b) => (mins(a.to) - mins(a.from)) - (mins(b.to) - mins(b.from)))
  const groups = new Map()
  for (const b of list) {
    const at = venueTime(b.starts_at, tz)
    const s = day.find(x => at >= x.from && at <= x.to)
    const key = s ? s.from + '-' + s.to : 'other'
    if (!groups.has(key)) groups.set(key, { key, name: s ? s.name || s.from + ' to ' + s.to : 'Other times', rows: [], guests: 0 })
    const g = groups.get(key)
    g.rows.push(b)
    if (!NOT_COMING.has(b.status)) g.guests += Number(b.covers) || 0
  }
  const out = [...groups.values()]
  return out.length === 1 ? [{ ...out[0], name: null }] : out
}
