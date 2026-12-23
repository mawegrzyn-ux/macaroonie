// The Local info page in words (admin/src/components/localInfo/localInfoWords.js):
// the sentence under the page's name, a day's name, and what Pepper looks up.
// No database.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  aheadSentence, clearWords, clearedWords, clockWords, comingLine, dayTitle, howOften, learnResult, learnedLine, lookUpSentence, lookUpState,
  lookedWords, monthName, rangeWords, roughWords, searchWords, setUpWords, shortDay,
} from '../../admin/src/components/localInfo/localInfoWords.js'

const TODAY = '2026-12-23'   // a Wednesday
const event = (title, starts_on, more = {}) => ({ kind: 'events', severity: 'info', title, starts_on, ends_on: null, venue_id: 'ware', hidden: false, ...more })
const weather = (starts_on, severity, data, more = {}) => event('Weather', starts_on, { kind: 'weather', severity, data: { weather_code: 3, ...data }, ...more })
const says = (items, opts) => aheadSentence(items, TODAY, opts)

test('nothing known, and a quiet week', () => {
  assert.equal(says([]), 'Nothing is known for the next 7 days yet.')
  assert.equal(says([event('Too far off', '2026-12-30')]), 'Nothing is known for the next 7 days yet.')
  assert.equal(says([weather(TODAY, 'info')]), 'No warnings in the next 7 days, and nothing on nearby that is known.')
})

test('a warning comes first, and says when', () => {
  assert.equal(says([event('Street market', '2026-12-26'), event('High Street closed', '2026-12-24', { severity: 'warning' })]),
    'Warning: High Street closed tomorrow. Also Street market on Saturday.')
  assert.equal(says([event('High Street closed', '2026-12-24', { severity: 'warning' }), weather('2026-12-24', 'warning', { weather_code: 65 })]),
    '2 warnings for tomorrow: heavy rain and High Street closed.')
  assert.equal(says([event('A', TODAY, { severity: 'warning' }), event('B', '2026-12-25', { severity: 'warning' })]), '2 warnings: A today and B on Friday.')
  assert.equal(says(['2026-12-29', '2026-12-24', '2026-12-27'].map(d => event('Closed ' + d.slice(8), d, { severity: 'warning' }))),
    '3 warnings in the next 7 days, the first Closed 24 tomorrow.')
})

test('with no warning, what is on; one that began earlier is on today', () => {
  assert.equal(says([event('Roadworks', '2026-12-10', { ends_on: '2026-12-24' }), event('Football', '2026-12-26')]),
    'Coming up: Roadworks today and Football on Saturday. No warnings in the next 7 days.')
  assert.equal(says(['A', 'B', 'C', 'D', 'E'].map((t, i) => event(t, '2026-12-2' + (3 + i)))),
    'Coming up: A today, B tomorrow and 3 more. No warnings in the next 7 days.')
  assert.equal(says([event('Hidden', TODAY, { hidden: true })]), 'Nothing is known for the next 7 days yet.')
  assert.match(says([event('A very long title that goes on about everything there is to see and do at the fair.', TODAY)]), /^Coming up: A very long title that goes on about everything… today\./)
})

test('ordinary weather is not news; rough weather is one thing, last', () => {
  const rain = d => weather(d, 'notice', { weather_code: 61 })
  assert.equal(says([rain('2026-12-25'), event('Fair', '2026-12-27')]), 'Coming up: Fair on Sunday and light rain on Friday. No warnings in the next 7 days.')
  assert.equal(says([rain('2026-12-25'), rain('2026-12-26'), weather('2026-12-27', 'info')]), 'Coming up: light rain on 2 days. No warnings in the next 7 days.')
  assert.equal(says([rain('2026-12-25'), weather('2026-12-26', 'notice', { weather_code: 71 })]), 'Coming up: rough weather on 2 days. No warnings in the next 7 days.')
})

test('a gale under a grey sky is strong wind, not overcast', () => {
  assert.equal(roughWords({ weather_code: 3, wind_kph: 70 }), 'Strong wind')
  assert.equal(roughWords({ weather_code: 3, wind_kph: 50 }), 'Strong wind')
  assert.equal(roughWords({ weather_code: 61, precip_mm: 25 }), 'Heavy rain')
  assert.equal(roughWords({ weather_code: 3, precip_mm: 6 }), 'Rain')
  assert.equal(roughWords({ weather_code: 75 }), 'Heavy snow')
})

test('every venue together names the venue, and one warning at two venues is one', () => {
  const venueName = id => ({ ware: 'Ware', hertford: 'Hertford' })[id]
  const gale = venue_id => weather('2026-12-24', 'warning', { wind_kph: 80 }, { venue_id })
  assert.equal(says([gale('ware')], { venueName }), 'Warning: strong wind tomorrow (Ware).')
  assert.equal(says([gale('ware'), gale('hertford')], { venueName }), 'Warning: strong wind tomorrow (2 venues).')
  assert.equal(says([event('Fair', TODAY, { venue_id: null })], { venueName }), 'Coming up: Fair today. No warnings in the next 7 days.')
})

test('days by name', () => {
  assert.equal(dayTitle(TODAY, TODAY), 'Today, Wednesday 23 December')
  assert.equal(dayTitle('2026-12-25', TODAY), 'Friday 25 December')
  assert.equal(dayTitle('2027-01-02', TODAY), 'Saturday 2 January 2027')
  assert.equal(monthName('2026-09'), 'September 2026')
  assert.equal(shortDay('2026-09-05'), 'Sat 5 Sep')
  assert.equal(rangeWords(event('x', TODAY, { ends_on: '2026-12-26' }), TODAY), 'Today to Sat 26 Dec')
  assert.equal(rangeWords(event('x', '2026-12-24', { ends_on: '2026-12-24' }), TODAY), 'Tomorrow')
})

const look = (more = {}) => ({
  id: 'x', kind: 'events', place: 'Ware', site: null, query: null, frequency: 'daily', every_hours: null, enabled: true, running: false,
  last_run_at: null, next_run_at: null, last_error: null, learn_auto: true, learned: null, learned_at: null, learn_error: null, flags: { relevant: 0, not_relevant: 0 }, ...more,
})

test('what Pepper looks up is a sentence', () => {
  assert.equal(lookUpSentence(look({ kind: 'weather' })), 'Weather for Ware, every day')
  assert.equal(lookUpSentence(look({ kind: 'traffic', frequency: 'hours', every_hours: 4 })), 'Traffic around Ware, every 4 hours')
  // Two of one kind at one place are told apart, also in the question before one is deleted.
  assert.equal(lookUpSentence(look({ kind: 'events', query: 'markets' })), 'Events around Ware (markets), every day')
  assert.equal(lookUpSentence(look({ kind: 'events', site: 'visitherts.co.uk' })), 'Events around Ware on visitherts.co.uk, every day')
  assert.equal(lookUpSentence(look({ kind: 'events', query: 'markets, fairs, concerts, football at home, school holidays and the river festival' })).length < 95, true)
  assert.equal(howOften(look({ frequency: 'hours', every_hours: 1 })), 'every hour')
  assert.equal(howOften(look({ frequency: 'weekly' })), 'every Monday')
  assert.equal(searchWords(look({ site: 'bbc.co.uk', query: 'markets' })), 'Only on bbc.co.uk. Also looks for: markets.')
})

test('how one stands, on the venue\'s own clock', () => {
  const now = new Date('2026-07-10T23:30:00Z')   // 00:30 on the 11th in London
  assert.equal(clockWords('2026-07-11T04:30:00Z', 'Europe/London', now), 'today at 05:30')
  assert.equal(clockWords('2026-07-10T04:30:00Z', 'Europe/London', now), 'yesterday at 05:30')
  assert.equal(lookedWords(look({ last_run_at: '2026-07-06T04:30:00Z', next_run_at: '2026-07-12T04:30:00Z' }), 'Europe/London', now),
    'Last looked on Mon 6 Jul at 05:30. Looks again tomorrow at 05:30.')
  assert.equal(lookedWords(look({ next_run_at: '2026-07-10T23:29:00Z' }), 'Europe/London', now), "Hasn't looked yet. Looks in the next few minutes.")
  assert.equal(lookedWords(look({ enabled: false, next_run_at: '2026-07-12T04:30:00Z' }), 'Europe/London', now), "Hasn't looked yet.")
  assert.equal(lookUpState(look()), null)
  assert.equal(lookUpState(look({ last_error: 'x' })).label, "Didn't work")
  assert.equal(lookUpState(look({ last_error: 'x', enabled: false })).label, 'Switched off')
  assert.equal(lookUpState(look({ last_error: 'x', running: true })).label, 'Looking now')
})

test('the page says when nothing is set up, all is off, or one fails', () => {
  assert.match(setUpWords([], 'Ware').text, /^Pepper isn't looking anything up for Ware yet\./)
  assert.equal(setUpWords([], 'Ware').action, 'Set it up')
  assert.match(setUpWords([look({ enabled: false })], 'Ware').text, /is switched off\.$/)
  assert.equal(setUpWords([look({ enabled: false })], 'Ware').action, 'Switch it on')
  assert.equal(setUpWords([look()], 'Ware'), null)
  assert.deepEqual(setUpWords([look({ last_error: 'x' }), look({ kind: 'weather', last_error: 'x', enabled: false })], 'Ware'),
    { tone: 'due', action: 'See why', text: "Events around Ware couldn't be looked up last time." })
})

test('how the learning stands while it is folded', () => {
  const flags = { relevant: 1, not_relevant: 0 }
  assert.match(learnedLine(look()), /^No flags yet/)
  assert.match(learnedLine(look({ flags })), /^1 flag so far/)
  assert.match(learnedLine(look({ flags, learn_auto: false })), /^Switched off/)
  assert.match(learnedLine(look({ flags, learn_error: 'x' })), /couldn't learn/)
  const learned = { look_for: ['markets'], leave_out: [], relevant: 3, not_relevant: 1 }
  assert.equal(learnedLine(look({ flags, learned, learned_at: 'x' })), 'Pepper learned from 4 flags.')
  assert.match(learnedLine(look({ flags, learned: { look_for: [], leave_out: [] }, learned_at: 'x' })), /no pattern yet/)
  assert.match(learnResult({ learned }), /^Pepper learned from 4 flags/)
  assert.match(learnResult({ learned: { relevant: 1, not_relevant: 0 } }), /^Pepper read 1 flag and found no pattern/)
})

test('what a delete would do, and did', () => {
  const r = { deleted: 5, hidden: 2, kept: 1, handed_over: 1 }
  assert.equal(clearWords(r, TODAY, null), '7 entries start from Wed 23 Dec on: 5 will be deleted, 2 that people flagged will be hidden instead, so Pepper keeps learning from the flags. '
    + '1 that someone hid stays hidden. 1 of them was found by another search too: that report stays on the calendar.')
  assert.equal(clearWords({ deleted: 0, hidden: 0, kept: 2 }, TODAY, '2026-12-25'), 'Nothing it found starts between Wed 23 Dec and Fri 25 Dec (2 that someone hid stay hidden).')
  assert.equal(comingLine(r), '7 entries from today on.')
  assert.equal(comingLine({ deleted: 1, hidden: 0 }), '1 entry from today on.')
  assert.equal(clearedWords(r), '5 entries deleted, and 2 with flags hidden instead.')
  assert.equal(clearedWords({ deleted: 1, hidden: 0 }), '1 entry deleted.')
})
