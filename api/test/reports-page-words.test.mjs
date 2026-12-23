// The Reports pages in words (admin/src/components/reports/reportWords.js):
// the sentence under the page's name, who can open a report, and finding one
// by what somebody wants to know. No database.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  areasShown, findReports, foundSentence, needsWords, reportLine, reportsSentence, resultLine, sharedWords, whoseSentence,
} from '../../admin/src/components/reports/reportWords.js'

const starter = (name, area, description = '', more = {}) => ({ id: 'starter:' + name, kind: 'starter', name, area, description, runs: true, shared: 'everyone', is_starter: true, ...more })
const saved = (name, more = {}) => ({ id: name, kind: 'saved', name, area: 'till', runs: true, mine: true, shared: 'private', tags: [], ...more })
const AREAS = [{ key: 'till', label: 'Till sales' }, { key: 'bookings', label: 'Bookings' }, { key: 'staff', label: 'Staff and rota' }, { key: 'safety', label: 'Food safety and H&S' }, { key: 'stock', label: 'Stock' }, { key: 'menus', label: 'Menus' }]
const NAMES = Object.fromEntries(AREAS.map(a => [a.key, a.label]))
const LIST = [
  starter('Sales by day', 'till', 'Each trading day\'s closed checks: guests, gross and net sales, discounts, charges, the total and VAT.'),
  starter('Sales by hour and weekday', 'till', 'When the sales come in.'),
  starter('Sales by dish', 'till', 'How many of each dish were sold, and what they took.'),
  starter('Sales by server', 'till', 'Who sold what.'),
  starter('Payments by tender', 'till', 'Cash, card and the rest.'),
  starter('Voids, by whom and why', 'till', 'What was taken off a check.'),
  starter('Tips, by who took the payment', 'till', 'Tips left on cards.'),
  starter('Guests by day and time', 'bookings', 'How many guests are booked.'),
  starter('No-shows and cancellations', 'bookings', 'Bookings that didn\'t happen.'),
  starter('Hours and pay by person', 'staff', 'The hours on the rota and what they come to.'),
  starter('Time off by person', 'staff', 'Holiday and sickness.'),
  starter('Fridge and freezer readings out of range', 'safety', 'Readings too warm or too cold.'),
  starter('Waste by reason this week', 'stock', 'What was thrown away.'),
]
const first = q => findReports(LIST, q, NAMES).found[0]?.name

test('the sentence says how many reports there are, whose they are and which are shut', () => {
  assert.equal(reportsSentence({ reports: [], starters: [] }), 'No reports yet.')
  assert.equal(reportsSentence({ reports: [], starters: LIST }), '13 reports that come with Macaroonie.')
  assert.equal(reportsSentence({ reports: [saved('A'), saved('B'), saved('C', { mine: false })], starters: LIST }),
    '16 reports: 2 of your own, 1 from your team and 13 that come with Macaroonie.')
  assert.equal(reportsSentence({ reports: [], starters: [LIST[0], { ...LIST[1], runs: false }] }),
    '2 reports that come with Macaroonie. 1 needs access your role doesn\'t have.')
  assert.equal(reportsSentence({ reports: [saved('A')], starters: [] }), '1 report of your own.')
})

test('"only you" is said of the viewer\'s own report, never of somebody else\'s', () => {
  assert.equal(sharedWords(saved('A')), 'only you can open it')
  assert.equal(sharedWords(saved('A', { mine: false })), 'not shared')
  assert.equal(sharedWords(saved('A', { shared: 'roles' })), 'shared with some roles')
  assert.equal(sharedWords(saved('A', { shared: 'everyone', is_starter: true })), 'offered to the team')
  assert.equal(reportLine(saved('A'), 'Till sales'), 'Till sales, only you can open it')
  assert.equal(reportLine(saved('A', { mine: false, owner_email: 'jo@x.test' }), 'Till sales'), 'Till sales, by jo@x.test', 'no sharing words for someone who can\'t change it')
  assert.equal(reportLine(saved('A', { mine: false, owner_email: 'jo@x.test', can_share: true })), 'By jo@x.test, not shared')
  assert.equal(reportLine(saved('Pack', { report_kind: 'page' })), 'Several reports on one page, only you can open it')
  assert.equal(reportLine(LIST[0]), '')
  assert.equal(reportLine(LIST[0], 'Till sales'), 'Till sales')
})

test('an area shows with its count and what is in it, and says when none of it is open', () => {
  const shut = LIST.map(r => (r.area === 'bookings' ? { ...r, runs: false, needs: 'Bookings' } : r))
  const areas = areasShown(AREAS, shut)
  assert.deepEqual(areas.map(a => a.key), ['till', 'bookings', 'staff', 'safety', 'stock'], 'Menus has no report here')
  assert.equal(areas[0].count, 7)
  assert.equal(areas[0].examples, 'Sales by day, Sales by hour and weekday, Sales by dish')
  assert.equal(areas[0].shut, false)
  assert.equal(areas[1].shut, true)
  assert.equal(needsWords(shut[7]), 'Needs Bookings')
  assert.equal(needsWords({}), 'Not open to your role')
})

test('a report is found by its name, and by what somebody wants to know', () => {
  for (const r of LIST) assert.equal(first(r.name), r.name)
  assert.equal(first('voids'), 'Voids, by whom and why')
  assert.equal(first('best sellers'), 'Sales by dish')
  assert.equal(first('most popular dishes'), 'Sales by dish')
  assert.equal(first('takings'), 'Sales by day')
  assert.deepEqual(findReports(LIST, 'how busy are we', NAMES).found.slice(0, 2).map(r => r.name), ['Sales by hour and weekday', 'Guests by day and time'])
  assert.equal(first('no shows'), 'No-shows and cancellations')
  assert.equal(first('noshow'), 'No-shows and cancellations')
  assert.equal(first('wages'), 'Hours and pay by person')
  assert.equal(first('who is on holiday'), 'Time off by person')
  assert.equal(first('fridge temperatures'), 'Fridge and freezer readings out of range')
  assert.equal(first('what did we bin'), 'Waste by reason this week')
  assert.equal(first('tax'), 'Sales by day')
})

test('words about when are put aside, and said to be', () => {
  const r = findReports(LIST, 'how many no shows last week', NAMES)
  assert.equal(r.found[0].name, 'No-shows and cancellations')
  assert.equal(r.when, true)
  assert.match(foundSentence(r, 'x'), /You pick the dates when it is open\.$/)
  // A name that says "week" is still found by it.
  const week = findReports(LIST, 'waste this week', NAMES)
  assert.deepEqual([week.found[0].name, week.when], ['Waste by reason this week', false])
})

test('with no report that has every word, the closest show and say so', () => {
  const r = findReports(LIST, 'voids zebra', NAMES)
  assert.deepEqual([r.found.map(x => x.name), r.near], [['Voids, by whom and why'], true])
  assert.equal(foundSentence(r, 'voids zebra'), 'No report has all of those words. This one comes closest.')
  const none = findReports(LIST, 'zebra', NAMES)
  assert.deepEqual([none.found, none.near], [[], false])
  assert.equal(foundSentence(none, ' zebra '), 'No report is about “zebra”.')
  assert.deepEqual(findReports(LIST, '  ', NAMES).found, [])
  assert.deepEqual(findReports(LIST, 'constructor', NAMES).found, [], 'a word every object has')
})

test('how many match is said, the closest first', () => {
  assert.equal(foundSentence(findReports(LIST, 'voids', NAMES), 'voids'), '1 report.')
  assert.match(foundSentence(findReports(LIST, 'sales', NAMES), 'sales'), /^\d+ reports, closest first\.$/)
})

test('a starred report goes first among equals, and one that is shut last', () => {
  const two = [starter('Sales by till', 'till', '', { runs: false }), starter('Sales by section', 'till'), starter('Sales by venue', 'till', '', { starred: true })]
  assert.deepEqual(findReports(two, 'sales', NAMES).found.map(r => r.name), ['Sales by venue', 'Sales by section', 'Sales by till'])
})

test('a result says how many rows, when they were read and what they are compared with', () => {
  const at = '2026-12-23T16:20:00Z'
  assert.match(resultLine({ rows: [{}], meta: { generated_at: at } }), /^1 row, read at \d\d:\d\d\.$/)
  assert.match(resultLine({ rows: [], meta: { row_count: 5230, generated_at: at, compare: { text: 'November 2026' } } }), /^5,230 rows, read at \d\d:\d\d\. Compared with November 2026\.$/)
  assert.equal(resultLine({ rows: [] }), '0 rows.')
})

test('whose a report is', () => {
  assert.equal(whoseSentence({ kind: 'starter' }, { canCustomise: true }), 'Starter report. Customise makes your own from it.')
  assert.equal(whoseSentence({ kind: 'saved', mine: true }), 'Your own report.')
  assert.equal(whoseSentence({ kind: 'saved', owner_email: 'jo@x.test' }), 'Made by jo@x.test.')
  assert.equal(whoseSentence({ kind: 'saved', mine: true, report_kind: 'page' }), 'Several reports on one page, put together by you.')
})
