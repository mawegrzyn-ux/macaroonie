// src/components/bookings/walkInAsk.js
//
// When Walk In asks first (outstanding 742). A walk-in is a guest at the door
// now, but Walk In seats the time picked at once and the server takes any
// time for one, so the screen decides: a time within WALK_IN_NOW_MINS of now,
// either way, is one tap; any other asks. "Now" is a moment, not a day: 00:10
// picked at 23:50 is now. Used by both Walk In buttons of NewBookingModal.jsx
// (the times and Manual allocation). No imports (api/test reads it).

/** How far from now a walk-in's time may be and still be "now", in minutes. */
export const WALK_IN_NOW_MINS = 30

const count = (n, word) => n + ' ' + word + (n === 1 ? '' : 's')

/** "45 minutes", "1 hour", "about 12 hours", "about 3 days". */
function span(mins) {
  if (mins < 60) return count(mins, 'minute')
  if (mins < 24 * 60) return (mins % 60 ? 'about ' : '') + count(Math.round(mins / 60), 'hour')
  return (mins % 1440 ? 'about ' : '') + count(Math.round(mins / 1440), 'day')
}

/** "Thu 24 Dec" for a YYYY-MM-DD day, whatever zone the device is in. */
function dayText(date) {
  const d = new Date(String(date) + 'T12:00:00Z')
  if (Number.isNaN(d.getTime())) return String(date)
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(d)
}

/**
 * The question a Walk In tap must answer first, { title, text, yes, no }, or
 * null when the time is now and the tap seats at once.
 *
 *   date, time   the time picked, on the venue's clock (YYYY-MM-DD, HH:MM)
 *   startMs      that time as an instant (ms); one that can't be read asks
 *   today        the venue's today (YYYY-MM-DD)
 *   nowMs        the moment of the tap (ms)
 */
export function walkInAsk({ date, time, startMs, today, nowMs }) {
  const at = String(time ?? '').slice(0, 5)
  const known = Number.isFinite(startMs) && Number.isFinite(nowMs)
  const mins = known ? Math.round(Math.abs(startMs - nowMs) / 60_000) : null
  if (known && mins <= WALK_IN_NOW_MINS) return null
  const far = !known ? '' : startMs > nowMs ? 'That is ' + span(mins) + ' from now. ' : 'That was ' + span(mins) + ' ago. '
  return {
    title: 'Seat a walk-in at ' + at + (date && date !== today ? ' on ' + dayText(date) : '') + '?',
    text: far + 'A walk-in is marked as seated straight away.',
    yes: 'Yes, seat them at ' + at,
    no: 'Back',
  }
}
