// src/components/bookings/scheduleWords.js
//
// What the Booking hours page says about a venue's hours, and what the
// Timeline and Bookings say on a closed day. No React (api/test reads it).

export const WEEK = [1, 2, 3, 4, 5, 6, 0]          // Monday first
const NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

const listed = words => (words.length < 2 ? words.join('') : words.slice(0, -1).join(', ') + ' and ' + words[words.length - 1])
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many)

/** 'HH:MM' of a time column, which arrives as HH:MM:SS. */
export const hhmm = t => String(t ?? '').slice(0, 5)

/** "Fri 25 Dec", with the year when it isn't `today`'s. */
export function dayText(day, today = '') {
  const [y, m, d] = String(day).split('-').map(Number)
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay()
  return SHORT[dow] + ' ' + d + ' ' + MONTHS[m - 1] + (today && String(today).slice(0, 4) !== String(y) ? ' ' + y : '')
}

/** One day, or "Thu 24 Dec to Sat 26 Dec". */
export const datesText = (from, to, today) => (from === to ? dayText(from, today) : dayText(from, today) + ' to ' + dayText(to, today))

/** Whether guests can book that weekday: open, with a sitting. */
export const takesBookings = t => !!t?.is_open && (t.sittings ?? []).length > 0

/** The exceptions still to come or on now, soonest first, and the ones that are over, latest first. */
export function byDate(exceptions, today) {
  const list = exceptions ?? []
  return {
    ahead: list.filter(e => e.date_to >= today).sort((a, b) => a.date_from.localeCompare(b.date_from)),
    over: list.filter(e => e.date_to < today).sort((a, b) => b.date_to.localeCompare(a.date_to)),
  }
}

/** The page's opening sentence: which days take bookings, and the next closed one. */
export function hoursSentence(schedule, exceptions, today) {
  const open = WEEK.filter(d => takesBookings((schedule ?? []).find(t => t.day_of_week === d)))
  if (!open.length) return 'Guests can\'t book yet: open a day below and add the times it takes bookings.'
  const shut = WEEK.filter(d => !open.includes(d))
  const week = !shut.length ? 'Takes bookings every day.' : 'No bookings on ' + listed(shut.map(d => NAMES[d] + 's')) + '.'
  const next = byDate(exceptions, today).ahead.find(e => e.is_closed)
  if (!next) return week
  return week + (next.date_from <= today
    ? ' Closed now for ' + next.name + (next.date_to === today ? ', today only.' : ', until ' + dayText(next.date_to, today) + '.')
    : ' Next closed: ' + next.name + ', ' + datesText(next.date_from, next.date_to, today) + '.')
}

/** The bookings a closure leaves on its dates (GET exceptions' `taken`), or null. */
export function takenText(taken, today) {
  if (!taken?.bookings) return null
  return plural(taken.bookings, 'booking is', 'bookings are') + ' still on these dates (' + plural(taken.guests, 'guest', 'guests') + '), '
    + (taken.bookings === 1 ? 'on ' : 'the first on ') + dayText(taken.first_day, today)
    + '. Closing a day doesn\'t cancel them: ring the guests, then cancel each booking.'
}

/** What a day with no hours says on the Timeline and the Bookings list (sittings-for-date's `closed`), or null. */
export function closedDayText(closed, day) {
  if (!closed) return null
  if (closed.by === 'exception') return 'Closed: ' + closed.name + '. Guests can\'t book this day.'
  if (closed.by === 'date') return 'Closed on this date. Guests can\'t book it.'
  const [y, m, d] = String(day).split('-').map(Number)
  return 'No booking hours on ' + NAMES[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] + 's. Guests can\'t book this day.'
}

/** A sitting's facts after its times: "up to 40 guests at once, doors close 21:30". */
export function sittingText(s) {
  return [
    s.default_max_covers == null ? 'no guest limit' : 'up to ' + plural(s.default_max_covers, 'guest', 'guests') + ' at each time',
    ...(s.doors_close_time ? ['doors close ' + hhmm(s.doors_close_time)] : []),
  ].join(', ')
}

/** A sitting's form, from a sitting or for a new one, and the body the routes take. */
export const sittingForm = s => ({
  name: s?.name ?? '',
  opens_at: s ? hhmm(s.opens_at) : '12:00',
  closes_at: s ? hhmm(s.closes_at) : '15:00',
  default_max_covers: s?.default_max_covers ?? '',
  doors_close_time: s?.doors_close_time ? hhmm(s.doors_close_time) : '',
})
export const sittingBody = f => ({
  name: f.name.trim() || null,
  opens_at: f.opens_at,
  closes_at: f.closes_at,
  default_max_covers: f.default_max_covers === '' || f.default_max_covers == null ? null : Number(f.default_max_covers),
  doors_close_time: f.doors_close_time || null,
})
/** Why a sitting can't be saved, or null. A sitting may not run past midnight (its times are on one day). */
export function sittingProblem(f) {
  if (!f.opens_at || !f.closes_at) return 'Give the first and the last time guests can book.'
  if (f.closes_at <= f.opens_at) return 'The last time must be after the first.'
  return null
}
