// src/components/bookings/venueTime.js
//
// Booking times on the venue's own clock (venues.timezone), whatever the
// device's zone is: a host on holiday, or the Office app on a phone set to
// UTC, still sees and types London times for a London venue. Every booking
// time shown on the phone pages, the office Timeline, the booking drawer and
// the New booking modal goes through here, and every wall time typed or
// picked there is turned into an instant with venueInstantIso() before it is
// sent. Never getHours() or date-fns format() on a booking time: both read
// the device's zone. A missing or unknown zone is shown as UTC.
//
// Built on the shared rules in shared/localInfo.js (localDateTime(),
// zonedInstant()), which the local info captures use for the same job, by its
// path and not the alias: api/test reads this file.

import { localDateTime, zonedInstant } from '../../../../shared/localInfo.js'

const known = new Map()

/** The zone if this browser knows it, else 'UTC'. */
export function safeZone(tz) {
  if (!tz) return 'UTC'
  if (!known.has(tz)) {
    let ok = true
    try { new Intl.DateTimeFormat('en-GB', { timeZone: tz }) } catch { ok = false }
    known.set(tz, ok)
  }
  return known.get(tz) ? tz : 'UTC'
}

const asDate = at => (at instanceof Date ? at : new Date(at))

/** { date: 'YYYY-MM-DD', time: 'HH:MM', weekday: 1 (Monday) to 7 } at the venue. */
export function venueClock(at, tz) {
  return localDateTime(asDate(at), safeZone(tz))
}

/** 'HH:MM' at the venue. */
export function venueTime(at, tz) {
  return venueClock(at, tz).time
}

/** 'YYYY-MM-DD' at the venue. */
export function venueDay(at, tz) {
  return venueClock(at, tz).date
}

/** Today at the venue, 'YYYY-MM-DD'. */
export function venueToday(tz) {
  return venueDay(new Date(), tz)
}

/** The venue's hour as a number (19.5 for 19:30), for the timeline axes. */
export function venueHours(at, tz) {
  const [h, m] = venueTime(at, tz).split(':').map(Number)
  return h + m / 60
}

/** The instant a venue day and wall time happen, as an ISO string for the API. */
export function venueInstantIso(date, time, tz) {
  return zonedInstant(date, String(time).slice(0, 5), safeZone(tz)).toISOString()
}

// ── A new booking's time (useNewBooking.js) ──

const hhmm = mins => String(Math.floor(mins / 60)).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0')
const minutesOf = (at, tz) => { const [h, m] = venueTime(at, tz).split(':').map(Number); return h * 60 + m }

/** The next quarter hour on the venue's clock ('' past the last one of the day). */
export function nextQuarter(tz, now = new Date()) {
  const q = (Math.floor(minutesOf(now, tz) / 15) + 1) * 15
  return q < 24 * 60 ? hhmm(q) : ''
}

/**
 * A walk-in's moment: the venue's day and its clock rounded down to 5
 * minutes, both read from the same instant (so a window open over midnight
 * never pairs the new day with the old time).
 */
export function walkInNow(tz, now = new Date()) {
  const c = venueClock(now, tz)
  const [h, m] = c.time.split(':').map(Number)
  return { day: c.date, time: hhmm(Math.floor((h * 60 + m) / 5) * 5) }
}
