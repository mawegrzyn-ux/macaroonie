// src/components/texts/textWords.js: what the Texts page says. No React
// (test: api/test/texts-page-words.test.mjs).

import { measure, fillWords, SAMPLE } from '../../../../shared/texts.js'

export const STATUS = {
  queued:    { label: 'Waiting', tone: 'due' },
  sending:   { label: 'Going', tone: 'due' },
  sent:      { label: 'Sent', tone: 'info' },
  delivered: { label: 'Arrived', tone: 'done' },
  failed:    { label: 'Didn\'t arrive', tone: 'late' },
  skipped:   { label: 'Not sent', tone: 'plain' },
  unsure:    { label: 'Not known', tone: 'due' },
}

/** Why a text wasn't sent or didn't arrive (text_messages.reason). */
const WHY = {
  off: 'Texts were switched off.',
  late: 'It was over two hours old, so it was left out.',
  stopped: 'This number asked for no texts.',
  number_limit: 'This number had 6 texts in a day already.',
  day_limit: 'Your limit for the day was reached.',
  too_long: 'It was longer than 3 texts.',
  erased: 'The guest\'s details were erased.',
  booking_closed: 'The booking was closed by then.',
  moved: 'The booking moved to another time.',
  started: 'The booking was about to begin.',
  number_changed: 'The booking\'s number was changed.',
  confirmed: 'The guest had confirmed already.',
  order_closed: 'The order was paid, cancelled or out of time by then.',
  key: 'Twilio refused your account\'s token.',
  account: 'Twilio has your account on hold.',
  sender: 'Twilio refused the sender\'s name.',
  number: 'It isn\'t a number that takes texts.',
  phone_off: 'The phone was off or out of reach.',
  blocked: 'The number blocks texts from you.',
  filtered: 'The phone network took it for an unwanted message.',
  country: 'Your Twilio account isn\'t allowed to text the UK. Switch it on there, under Messaging, Geo permissions.',
  trial: 'A trial account only texts numbers you have checked with Twilio.',
  provider: 'Twilio couldn\'t send it.',
}
export const PROBLEM = {
  key: 'Twilio refused your Auth Token, so no texts are going out. Copy it again from your account there.',
  account: 'Twilio has your account on hold, so no texts are going out. Sign in there: most often the balance has run out.',
  sender: 'Twilio refused the sender\'s name, so no texts are going out. Choose another, or ask Twilio what it needs for this one.',
}

export const why = r => (r.provider === 'practice' ? 'Practice: nothing was sent.'
  : r.status === 'unsure' ? 'Twilio didn\'t answer in time. It isn\'t sent again, so nobody gets it twice.'
    : r.reason ? WHY[r.reason] || WHY.provider : null)

export const aboutPounds = (texts, pence) => '\u00a3' + (texts * pence / 100).toFixed(2)
export const textsText = n => n + (n === 1 ? ' text' : ' texts')

/** { shown, counted, tone }: the words as a guest gets them, and what one costs. */
export function preview(words, venue) {
  const shown = fillWords(words, { ...SAMPLE, venue: venue || SAMPLE.venue })
  const m = measure(shown)
  return {
    shown, parts: m.parts, tone: m.parts > 1 ? 'due' : 'plain',
    counted: m.length + ' characters, charged as ' + textsText(m.parts) + '.' + (m.plain ? '' : ' A letter or sign that isn\'t in the plain alphabet makes a text hold 70 characters, not 160.'),
  }
}

/** The page's sentence under its name. */
export function pageSays(a, v, venueName) {
  if (!a) return ' '
  if (!a.saved) return 'No texts go out yet: connect an account under Set up.'
  if (!a.is_on) return 'Switched off: no texts go out.'
  if (a.problem) return 'Not working: see Set up.'
  if (!v) return ' '
  const on = [v.made_on && 'when a booking is made', v.day_on && 'on the day at ' + v.day_at].filter(Boolean)
  return on.length ? venueName + ' texts guests ' + on.join(' and ') + '.' : venueName + ' sends no texts yet.'
}
