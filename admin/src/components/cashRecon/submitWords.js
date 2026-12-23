// src/components/cashRecon/submitWords.js
//
// What Cash recon asks before Submit week and Unsubmit week, what it says
// once they are done, and why a day's save failed. The counts come from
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
 * What Submit week asks, as { ask, detail, yes }; null when it would send
 * nothing. With nothing entered on any day it would send, it leads with that.
 */
export function submitWeekQuestion(plan, venueName) {
  const n = plan.submit.length, empty = plan.empty.length, figures = plan.with_figures.length
  if (!n) return null
  const submit = 'Submit ' + daysCount(n) + ' for ' + venueName + whichDays(plan.submit)
  const yes = 'Yes, submit the week'
  if (!figures) {
    return { ask: (n === 1 ? 'Nothing is entered for this day. ' : 'Nothing is entered for any of these ' + n + ' days. ') + submit + ', with no takings?', detail: '', yes }
  }
  const have = n === 1 ? 'It has figures.' : empty ? figures + (figures === 1 ? ' has figures.' : ' have figures.') : 'They all have figures.'
  const none = empty ? ' ' + empty + (empty === 1 ? ' has' : ' have') + ' nothing entered and will be submitted with no takings: ' + dayList(plan.empty) + '.' : ''
  return { ask: submit + '?', detail: have + none, yes }
}

/** What Unsubmit week asks about the week's submitted days, in the same shape. */
export function unsubmitWeekQuestion(dates, venueName) {
  if (!dates.length) return null
  return {
    ask: 'Unsubmit ' + daysCount(dates.length) + ' for ' + venueName + whichDays(dates) + '?',
    detail: 'The figures stay, can be changed again, and have to be submitted again.',
    yes: 'Yes, unsubmit the week',
  }
}

/** Said where the button was: "Submitted 7 days.", from the days the server says it changed. */
export const submittedWords = dates => 'Submitted ' + daysCount(dates.length) + '.'
export const unsubmittedWords = dates => 'Unsubmitted ' + daysCount(dates.length) + '.'

/** Above a submitted day's locked boxes, for someone who can't unsubmit it (DAY_SUBMITTED in shared/cashRecon.js for those who can). */
export const DAY_SUBMITTED_ASK = 'This day is submitted. An owner or admin can unsubmit it to change it.'

/** "Save failed" and why: the server's own words (an ApiError's body, lib/api.js), or that it couldn't be reached. */
export function saveFailedWords(err) {
  if (err?.body?.error) return 'Save failed. ' + err.body.error
  return err?.status
    ? 'Save failed. The server gave no reason. Try again.'
    : 'Save failed. Check the connection and try again.'
}
