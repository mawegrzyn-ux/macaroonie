// src/components/cashRecon/submitWords.js
//
// What the cash-up asks before a week is sent in or opened again, what it says
// once that is done, and why a day's save failed. The counts come from
// weekSubmitPlan() (shared/cashRecon.js), the rule the server submits by.
// No React and no imports: api/test/cash-submit-week.test.mjs reads it.

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
  'November', 'December']

// A 'YYYY-MM-DD' day as itself, whatever time zone the browser is in.
const read = date => new Date(date + 'T00:00:00Z')
const month = date => MONTHS[read(date).getUTCMonth()]
const dayWords = date => WEEKDAYS[read(date).getUTCDay()] + ' ' + read(date).getUTCDate()
const dayList = dates => dates.map(dayWords).join(', ')
const daysCount = n => n + (n === 1 ? ' day' : ' days')

/**
 * Which days, after a count: ", Tue 3 November" for one, ", 2 to 8 November"
 * for days in a row, ": Mon 2, Wed 4 November" with gaps, so a span never
 * takes in a day that isn't sent.
 */
function whichDays(dates) {
  const first = dates[0], last = dates[dates.length - 1]
  const oneMonth = month(first) === month(last)
  if (dates.length === 1) return ', ' + dayWords(first) + ' ' + month(first)
  if ((read(last) - read(first)) / 86_400_000 === dates.length - 1) {
    return ', ' + read(first).getUTCDate() + (oneMonth ? '' : ' ' + month(first)) + ' to ' + read(last).getUTCDate() + ' ' + month(last)
  }
  return ': ' + (oneMonth ? dayList(dates) + ' ' + month(last) : dates.map(d => dayWords(d) + ' ' + month(d)).join(', '))
}

/**
 * What Send in the week asks, as { ask, detail, yes }; null when it would send
 * nothing. With nothing entered on any day it would send, it leads with that.
 */
export function submitWeekQuestion(plan, venueName) {
  const n = plan.submit.length, empty = plan.empty.length, figures = plan.with_figures.length
  if (!n) return null
  const send = 'Send in ' + daysCount(n) + ' for ' + venueName + whichDays(plan.submit)
  const yes = 'Yes, send in the week'
  if (!figures) {
    return { ask: (n === 1 ? 'Nothing is entered for this day. ' : 'Nothing is entered for any of these ' + n + ' days. ') + send + ', with no takings?', detail: '', yes }
  }
  const have = n === 1 ? 'It has figures.' : empty ? figures + (figures === 1 ? ' has figures.' : ' have figures.') : 'They all have figures.'
  const none = empty ? ' ' + empty + (empty === 1 ? ' has' : ' have') + ' nothing entered and will be sent in with no takings: ' + dayList(plan.empty) + '.' : ''
  return { ask: send + '?', detail: have + none, yes }
}

/** What Open the week again asks about the days sent in, in the same shape. */
export function unsubmitWeekQuestion(dates, venueName) {
  if (!dates.length) return null
  return {
    ask: 'Open ' + daysCount(dates.length) + ' again for ' + venueName + whichDays(dates) + '?',
    detail: 'The figures stay, can be changed again, and have to be sent in again.',
    yes: 'Yes, open the week again',
  }
}

/** Said where the button was: "Sent in 7 days.", from the days the server says it changed. */
export const submittedWords = dates => 'Sent in ' + daysCount(dates.length) + '.'
export const unsubmittedWords = dates => 'Opened ' + daysCount(dates.length) + ' again.'

/** Above a sent in day's locked boxes, for someone who can open it again (DAY_SUBMITTED in shared/cashRecon.js for everyone else). */
export const DAY_SUBMITTED_YOURS = 'This day is sent in. Open it again to change it.'

/** "Not saved" and why: the server's own words (an ApiError's body, lib/api.js), or that it couldn't be reached. */
export function saveFailedWords(err) {
  if (err?.body?.error) return 'Not saved. ' + err.body.error
  return err?.status
    ? 'Not saved. The server gave no reason. Try again.'
    : 'Not saved. Check the connection and try again.'
}
