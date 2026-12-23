// src/components/bookings/scheduleAsk.js
//
// When a day switch on the Schedule page asks first (outstanding 746). Both
// switches save at the tap. Switching a day off asks, because the weekly switch closes that day of the week every week
// (all but dates in an exception with its own open times for it), and an
// exception's switch closes the day on its dates (they don't go back to the
// weekly times). Switching a day on is one tap, but for an exception's day
// that used the weekly times: from then on it has only its own, so with no
// sitting yet it is closed. None of it touches bookings already made. Used by DayCard and
// ExceptionDayCard in pages/Schedule.jsx. No imports (api/test reads it).

const STAY = ' Bookings already made stay as they are.'

/** Whether day of week `dow` (0 Sunday to 6 Saturday) falls on a date from `from` to `to`. */
function hasWeekday(from, to, dow) {
  const d = new Date(from + 'T12:00:00Z')
  for (let i = 0; i < 7 && d.toISOString().slice(0, 10) <= to; i++) {
    if (d.getUTCDay() === dow) return true
    d.setUTCDate(d.getUTCDate() + 1)
  }
  return false
}

/**
 * The exceptions (GET /venues/:id/schedule/exceptions) that keep `dow`
 * bookable while the weekly day is off: open, with a sitting of their own for
 * it, and one of that day among their dates from `today` on.
 */
export function keepsDayOpen(exceptions, dow, today = '') {
  return (exceptions ?? []).filter(e => !e.is_closed
    && (e.day_templates ?? []).some(t => t.day_of_week === dow && t.is_open && (t.sittings ?? []).length > 0)
    && hasWeekday(today > e.date_from ? today : e.date_from, e.date_to, dow))
}

/**
 * The question before the weekly schedule's day switch saves, { title, text,
 * yes, no }, or null when the tap saves at once (switching on).
 *
 *   day          the day's name ('Monday'), dow its number (0 Sunday to 6)
 *   isOpen       whether the day is open now
 *   exceptions   the venue's exceptions, today the venue's day (YYYY-MM-DD)
 */
export function dayOffAsk({ day, dow, isOpen, exceptions = [], today = '' }) {
  if (!isOpen) return null
  const kept = keepsDayOpen(exceptions, dow, today)
  const but = !kept.length ? '' : kept.length === 1 ? ', except in "' + kept[0].name + '"' : ', except in ' + kept.length + ' schedule exceptions'
  return {
    title: 'Close every ' + day + '?',
    text: 'Guests can\'t book ' + day + 's until you switch it back on' + but + '.' + STAY,
    yes: 'Yes, close ' + day + 's',
    no: 'Keep it open',
  }
}

/**
 * The question before an exception's day switch saves, or null when the tap
 * saves at once. `name` is the exception's, `template` the day's own times in
 * it (none: it uses the weekly ones). Off with no sitting closes nothing that
 * was open, so it doesn't ask.
 */
export function exceptionDayAsk({ day, template, name }) {
  const has = (template?.sittings ?? []).length > 0
  if (!template) {
    return {
      title: 'Give ' + day + 's their own times in "' + name + '"?',
      text: 'They stop using the usual weekly times, and guests can\'t book ' + day + 's in these dates until you add a sitting.' + STAY,
      yes: 'Yes, set their own times',
      no: 'Keep the weekly times',
    }
  }
  if (!template.is_open || !has) return null
  return {
    title: 'Close ' + day + 's in "' + name + '"?',
    text: 'Guests can\'t book ' + day + 's in these dates, not even at the usual weekly times.' + STAY,
    yes: 'Yes, close ' + day + 's',
    no: 'Keep it open',
  }
}
