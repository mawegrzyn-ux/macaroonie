// The Reports pages in words (admin/src/components/reports/reportWords.js):
// the sentence under the page's name, who can open a report, and finding one
// by what somebody wants to know. No database.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  areasShown, findReports, foundSentence, needsWords, reportLine, reportsSentence, resultLine, sharedWords, whoseSentence,
} from '../../admin/src/components/reports/reportWords.js'
import { QUESTIONS } from '../../admin/src/components/reports/builderWords.js'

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

// More of the starters as they are, with the descriptions that hold everybody's words.
const MORE = [
  ...LIST,
  starter('Sales by day, every till', 'till', 'Each trading day\'s sales on our till and on other tills together: checks and receipts, gross and net sales, discounts, the total and what other tills refunded.'),
  starter('Dishes sold, every till', 'till', 'Dishes sold on every till, best seller first. Quantity, sales before and after discounts, the average price and each dish\'s share of net sales.'),
  starter('Uncosted dishes by sales', 'stock', 'The dishes sold in the last 14 days that couldn\'t be costed as they were sold, most units first.'),
  starter('Discounts and comps, by whom and why', 'till', 'Discounts, comps, promotions, meal deal savings and loyalty rewards on closed checks: who gave them, what kind, and the reason written down.'),
  starter('Charges added and taken off', 'till', 'Service charges, deposits and other charges on closed checks, by name: how often each was charged and for how much, and how often it was taken off.'),
  starter('Average spend per check and per guest', 'till', 'What a closed check and a guest came to on average at each venue, against the period before.'),
  starter('Bookings by source', 'bookings', 'Where bookings came from: the website and staff, or Pepper. Bookings made, their guests, and those cancelled or not turned up for.'),
  starter('Online orders and sales by day and channel', 'online', 'Orders that count as sales, day by day: how many, and what they came to.'),
  starter('Spend by supplier', 'purchasing', 'Each supplier\'s orders and what they came to: goods, VAT and delivery charges.'),
  starter('Cash variance by day', 'cash', 'Each day\'s cash-up: income, takings, cash paid out of the till, and the variance (a minus is short).'),
  starter('Days the cash was short', 'cash', 'Every reported day whose variance was a minus, shortest first, with what was expected and counted.'),
]
const ANSWERS = {
  dishes: 'Sales by dish', takings: 'Sales by day', busiest: 'Sales by hour and weekday', paid: 'Payments by tender', servers: 'Sales by server',
  discounts: 'Discounts and comps, by whom and why', bookings: 'Bookings by source', online: 'Online orders and sales by day and channel',
  hours: 'Hours and pay by person', suppliers: 'Spend by supplier', cash: 'Days the cash was short', waste: 'Waste by reason this week',
}

test('the questions New report offers find the report that answers them', () => {
  for (const q of QUESTIONS) assert.equal(findReports(MORE, q.ask, NAMES).found[0]?.name, ANSWERS[q.key], q.ask)
})

test('a question in everyday words finds the report that answers it', () => {
  const top = q => findReports(MORE, q, NAMES).found[0]?.name
  const last = findReports(MORE, 'how much did we take last week', NAMES)
  assert.deepEqual([last.found[0].name, last.near, last.when], ['Sales by day', false, true])
  for (const [q, name] of [
    ['average bill', 'Average spend per check and per guest'], ['spend per head', 'Average spend per check and per guest'],
    ['food waste', 'Waste by reason this week'], ['sickness', 'Time off by person'], ['who was off sick', 'Time off by person'], ['who is on holiday', 'Time off by person'],
    ['how did we do yesterday', 'Sales by day'], ['best selling dishes', 'Sales by dish'], ['cancelled bookings', 'No-shows and cancellations'], ['cash short', 'Days the cash was short'],
  ]) assert.equal(top(q), name, q)
})

test('a word in a report\'s name counts for more than words that are only in descriptions', () => {
  const two = [starter('Till activity', 'till', 'Voids, cheese and the drawer.'), starter('Cheese by month', 'stock', 'What was bought.')]
  assert.deepEqual(findReports(two, 'cheese', {}).found.map(r => r.name), ['Cheese by month', 'Till activity'])
  // Both words are only in a description: the one named after a word still goes first, and the other stays.
  assert.deepEqual(findReports(two, 'cheese drawer', {}).found.map(r => r.name), ['Cheese by month', 'Till activity'])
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
  // Who can open it, for the people who can change that.
  assert.equal(whoseSentence(saved('A')), 'Your own report. Only you can open it.')
  assert.equal(whoseSentence(saved('A', { shared: 'everyone' })), 'Your own report. Shared with everyone.')
  assert.equal(whoseSentence(saved('A', { shared: 'roles', report_kind: 'page' })), 'Several reports on one page, put together by you. Shared with some roles.')
  assert.equal(whoseSentence(saved('A', { mine: false, owner_email: 'jo@x.test', can_share: true, shared: 'everyone', is_starter: true })), 'Made by jo@x.test. Offered to the team.')
  assert.equal(whoseSentence(saved('A', { mine: false, owner_email: 'jo@x.test', shared: 'everyone' })), 'Made by jo@x.test.')
})

test('a report of your own is found by its name as it is written, whatever the words ask for', () => {
  const own = ['Best sellers', 'Holiday pay', 'No show rate', '\u0e22\u0e2d\u0e14\u0e02\u0e32\u0e22\u0e23\u0e32\u0e22\u0e27\u0e31\u0e19'].map((name, i) => ({ id: 'own' + i, name, area: 'other', kind: 'saved', mine: true, runs: true, tags: [] }))
  const all = [...LIST, ...own]
  for (const r of own) {
    assert.equal(findReports(all, r.name, NAMES).found[0], r, r.name)
    assert.equal(findReports(all, r.name.toUpperCase() + ' ', NAMES).found[0], r, r.name + ', in capitals')
    assert.equal(findReports(all, r.name, NAMES).near, false)
  }
  assert.equal(findReports(all, 'best sell', NAMES).found.includes(own[0]), true, 'half typed')
  assert.equal(findReports(all, '\u0e02\u0e32\u0e22', NAMES).found[0], own[3], 'a word inside a Thai name')
  // The question is still answered, after the report with its name.
  assert.ok(findReports(all, 'Best sellers', NAMES).found.length > 1)
})
