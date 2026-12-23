// Making a report and sending it, in words (Counter step 9). The words are
// plain modules in admin/src/components/reports. That every question's report
// runs on the real catalogue is checked in reports-build.test.mjs.
//   1  the questions a report can start from (builderWords.js)
//   2  what each folded setting says it is set to
//   3  a name for a report nobody named, whether it is kept, the rules' sentences in this page's words
//   4  a schedule in one sentence, and the Schedules page (scheduleWords.js)
//   5  Past runs, kept files, and how an email went
//   6  layouts and pages of reports
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as b from '../../admin/src/components/reports/builderWords.js'
import * as w from '../../admin/src/components/reports/scheduleWords.js'
import {
  addAlso, addColumn, addDrillLevel, addFilter, addRow, addValue, inputLabel, setCompare, setKind, setLimit, setOpen, setSort, setTotals, setView, startReport,
} from '../../shared/reports/build.js'
import { reportProblems } from '../../shared/reports/spec.js'
import { chartChoices } from '../../shared/reports/chart.js'

const f = (label, type, more = {}) => ({ label, type, ...more })
const keyed = o => Object.fromEntries(Object.entries(o).map(([key, v]) => [key, { key, ...v }]))
const CAT = {
  areas: [{ key: 'till', label: 'Till sales' }, { key: 'local', label: 'Local info' }, { key: 'empty', label: 'Nothing' }],
  subjects: {
    venue: { key: 'venue', label: 'Venues', one: 'venue', area: 'till', name: 'name', base: false, fields: keyed({ name: f('Name', 'text') }), measures: {}, links: {}, list: ['name'] },
    'till.streams': { key: 'till.streams', label: 'Revenue streams', one: 'revenue stream', area: 'till', base: true, dated: false, about: 'Restaurant, Bar.', fields: keyed({ name: f('Name', 'text') }), measures: {}, links: {}, list: ['name'] },
    'till.lines': {
      key: 'till.lines', label: 'Dishes sold', one: 'dish sold', area: 'till', name: 'name', base: true, dated: true, venue: true, about: 'Each dish on a check.',
      fields: keyed({ date: f('Trading day', 'date'), name: f('Dish', 'text'), qty: f('Quantity', 'number', { adds: true }), status: f('Status', 'choice', { labels: { sent: 'Sent' } }) }),
      measures: keyed({ qty_sold: f('Quantity sold', 'number', { agg: 'sum', across: true }), net_sales: f('Net sales', 'money', { agg: 'sum', across: true, synonyms: ['takings'] }) }),
      links: keyed({ venue: { label: 'Venue', to: 'venue' } }), list: ['date', 'name', 'qty'],
    },
    'local.weather': {
      key: 'local.weather', label: 'Weather', one: 'day of weather', area: 'local', base: true, dated: true, venue: true, about: 'The weather.',
      fields: keyed({ date: f('Day', 'date') }), measures: keyed({ rain: f('Rain', 'number', { agg: 'sum' }) }), links: keyed({ venue: { label: 'Venue', to: 'venue' } }), list: ['date'],
    },
  },
}
const start = () => startReport(CAT, 'till.lines')

test('1: a question starts a report, and only for someone who can see all of it', () => {
  const qs = b.questionsFor(CAT)
  assert.deepEqual(qs.map(q => q.key), ['dishes'])
  assert.equal(qs[0].ask, 'Which dishes sold best?')
  assert.deepEqual(qs[0].spec.rows, [{ field: 'name' }])
  assert.deepEqual(qs[0].spec.values.map(v => v.measure), ['qty_sold', 'net_sales'])
  assert.equal(qs[0].spec.limit.top, 20)
  assert.equal(b.questionReport(CAT, { subject: 'till.lines', rows: ['name'], values: ['gone'] }), null)
  assert.equal(b.questionReport(CAT, { subject: 'venue', rows: ['name'], values: [] }), null, 'not a subject this role reports on')
  // What happens on a day comes first, and an area with nothing in it isn't shown.
  const areas = b.areasOf(CAT)
  assert.deepEqual(areas.map(a => a.key), ['till', 'local'])
  assert.equal(b.areaSays(areas[0]), 'Dishes sold and revenue streams')
  // Found by a figure's other name, not only by its own.
  assert.equal(b.findSubjects(CAT, 'takings')[0].key, 'till.lines')
  assert.deepEqual(b.findSubjects(CAT, 'rain').map(s => s.key), ['local.weather'])
  assert.deepEqual(b.findSubjects(CAT, 'unicorns'), [])
})

test('2: a folded setting says what it is set to', () => {
  let s = start()
  assert.equal(b.sortSays(CAT, s), 'By trading day')
  assert.equal(b.limitSays(CAT, s), 'Every row')
  assert.equal(b.totalsSays(CAT, s), 'A total at the bottom')
  assert.equal(b.columnsSays(CAT, s), 'Nothing across the top')
  assert.equal(b.compareSays(CAT, s), 'Not compared')
  assert.equal(b.chartSays(CAT, s), 'The table only')
  assert.match(b.calcSays(CAT, s), /^None/)
  assert.match(b.alsoSays(CAT, s), /^None/)
  assert.equal(b.tapSays(CAT, s), 'Lists the dishes sold behind it')

  s = addValue(addRow(s, { field: 'name' }), { measure: 'net_sales' })
  s = setTotals(s, { subtotals: ['date'] })
  assert.equal(b.totalsSays(CAT, s), 'A total at the bottom, and one after each trading day')
  assert.equal(b.sortSays(CAT, setSort(s, [{ by: 'date', dir: 'desc' }, { by: 'name', dir: 'asc' }])), 'Trading day, newest first, then Dish, A to Z')
  assert.equal(b.limitSays(CAT, setLimit(s, { which: 'top', n: 5, by: 'net_sales', rest: 'Others' })), 'The top 5 by net sales, the rest together as "Others"')
  assert.equal(b.compareSays(CAT, setCompare(s, 'last_year')), 'With the same dates last year')
  assert.equal(b.chartSays(CAT, setView(s, { kind: 'bar', table_below: false })), 'Bars, without the table')
  assert.equal(b.calcSays(CAT, addValue(s, { calc: 'net_sales / qty_sold', label: 'Each' })), 'Each')
  assert.equal(b.alsoSays(CAT, addAlso(s, 'local.weather')), 'Weather')
  assert.equal(b.tapSays(CAT, addDrillLevel(s, { field: 'name' })), 'Lists the dishes sold behind it, or splits it by dish')
  assert.equal(b.columnsSays(CAT, addColumn(start(), { field: 'name' })), 'A column for each dish')
  assert.deepEqual(b.orderWords(CAT, s, 'net_sales'), { asc: 'Low to high', desc: 'High to low' })

  // A list opens nothing here: no page of these has an address.
  const list = setKind(start(), 'list', CAT)
  assert.equal(b.sortSays(CAT, list), 'Newest first, where they have a date')
  assert.equal(b.tapSays(CAT, setOpen(list, 'none')), 'Does nothing')

  // The days and the venues have a line of their own; what counts has another.
  const only = addFilter(start(), { field: 'status', op: 'in', value: ['sent'] })
  assert.deepEqual(only.filters.map(x => b.isWhenOrWhere(only, x, CAT)), [true, true, false])
  assert.equal(b.isWhenOrWhere(only, { field: 'date', op: 'in_period', value: { relative: 'today' } }, CAT), true)
  assert.equal(b.isWhenOrWhere(only, { field: 'date', bucket: 'weekday', op: 'in', value: [5] }, CAT), false)
})

test('3: a name to take, whether it is kept, and what is missing', () => {
  assert.equal(b.suggestName(CAT, start()), 'Quantity sold by trading day')
  assert.equal(b.suggestName(CAT, addValue(start(), { measure: 'net_sales' })), 'Quantity sold and net sales by trading day')
  assert.equal(b.suggestName(CAT, setKind(start(), 'list', CAT)), 'List of dishes sold')
  assert.equal(b.saveSays({ id: null, dirty: false }), 'Not saved yet.')
  assert.equal(b.saveSays({ id: 'x', dirty: false }), 'Saved.')
  assert.equal(b.saveSays({ id: 'x', dirty: true, why: 'Add a figure.' }), 'Your changes aren\'t saved yet. Add a figure.')
  assert.equal(b.saveSays({ id: 'x', dirty: true, saving: true }), 'Saving...')
  // No sentence the shared rules give this page speaks of values, groupings or a matrix.
  const empty = { ...start(), rows: [], values: [] }
  const said = [
    ...reportProblems(empty), ...reportProblems({ ...empty, kind: 'matrix' }), ...reportProblems({ ...empty, limit: { top: 3 } }),
    ...[start(), empty, addRow(addRow(start(), { field: 'name' }), { field: 'status' }), addColumn(start(), { field: 'name' })].flatMap(s => chartChoices(s).filter(k => !k.ok).map(k => k.why)),
  ]
  assert.ok(said.length > 5)
  for (const s of said) assert.doesNotMatch(b.plainly(s), /\bvalues?\b|grouping|group by|matrix|\bN\b/i, s)
  assert.equal(b.plainly('Something else entirely'), 'Something else entirely')
})

test('3: a report\'s one period is Period and its venues Venues, wherever they are asked for', () => {
  const day = { type: 'period', label: 'Trading day' }, venue = { type: 'venues', label: 'Venue' }, server = { type: 'value', label: 'Server' }
  assert.deepEqual([day, venue, server].map(i => inputLabel([day, venue, server], i)), ['Period', 'Venues', 'Server'])
  const booked = { type: 'period', label: 'Booked on' }
  assert.deepEqual([day, booked].map(i => inputLabel([day, booked], i)), ['Trading day', 'Booked on'], 'two of them say which is which')
  assert.equal(inputLabel([{ ...day, label: 'Payday', named: true }], { ...day, label: 'Payday', named: true }), 'Payday')
})

test('4: a schedule says who gets what, when, in one sentence', () => {
  const daily = { report: 'Sales by day', names: ['you'], timing: { every: 'day', time: '07:30' }, condition: { when: 'always' }, delivery: { in_message: true, attach: 'none' } }
  assert.equal(w.scheduleSentence(daily), 'Emails Sales by day to you, every day at 07:30.')
  assert.equal(w.scheduleSentence({ ...daily, names: ['you', 'Ann'], timing: { every: 'week', days: [1, 5], time: '08:00' }, delivery: { in_message: true, attach: 'xlsx', today: true } }),
    'Emails Sales by day to you and Ann, on Mondays and Fridays at 08:00, with an Excel file, and puts a task on Home.')
  assert.equal(w.scheduleSentence({ ...daily, timing: { every: 'week', days: [1, 2, 3, 4, 5], time: '08:00' }, delivery: { in_message: false, attach: 'csv' } }), 'Emails Sales by day as a CSV file to you, on weekdays at 08:00.')
  assert.equal(w.scheduleSentence({ ...daily, timing: { every: 'month', on: { day: 1 }, time: '08:00' }, condition: { when: 'rows' } }), 'Emails Sales by day to you, on the 1st of every month at 08:00, when there are rows to show.')
  assert.equal(w.scheduleSentence({ ...daily, condition: { when: 'figure', value: 'n', op: 'under', than: 500, scope: 'any' }, figure: { label: 'Net sales', type: 'money' }, currency: 'GBP' }),
    'Emails Sales by day to you, every day at 07:30, only when Net sales is under £500.00 on any row.')
  assert.match(w.scheduleSentence({ ...daily, names: [] }), /to nobody yet/)
  assert.match(w.scheduleSentence({ ...daily, names: [], delivery: { in_message: true, attach: 'none', today: true } }), /^Puts a task for Sales by day on Home/)
  assert.match(w.scheduleSentence({ ...daily, names: [], posts: true }), /^Posts Sales by day to your web address/)
  assert.equal(w.namesText(['you', 'Ann', 'Bo', 'Cy', 'Di']), 'you, Ann and 3 others')

  const saved = { report: { name: 'Sales by day' }, recipients: [{ email: 'ann@x.y', name: 'Ann' }, { email: 'me@x.y' }], timing: daily.timing, delivery: daily.delivery, condition: { when: 'rows' }, condition_text: 'Only when there are rows',
    enabled: true, next_run_at: '2026-12-28T07:30:00.000Z', time_zone: 'Europe/London' }
  assert.equal(w.savedSentence(saved, 'me@x.y'), 'Emails Sales by day to you and Ann, every day at 07:30, only when there are rows.')
  assert.equal(w.schedulesSentence([]), 'None of your reports is sent by itself yet.')
  assert.match(w.schedulesSentence([saved, { ...saved, enabled: false, last_status: 'failed' }]), /^1 report is sent by itself\. The next goes Mon 28 Dec .*1 is paused\. 1 didn't send last time\.$/)
  const now = new Date('2026-12-23T10:00:00Z')
  assert.equal(w.whenText('2026-12-28T07:30:00Z', 'Europe/London', { now, zone: 'Europe/London' }), 'Mon 28 Dec at 07:30')
  assert.equal(w.whenText('2027-01-04T07:30:00Z', 'Europe/Paris', { now, zone: 'Europe/London' }), 'Mon 4 Jan 2027 at 08:30, Paris time')
  assert.equal(w.whenText(null), null)
})

test('5: past runs say what was done, and a file until when it is kept', () => {
  const run = more => ({ what: 'ran', rows: 12, ms: 400, ...more })
  assert.equal(w.whatText(run()), 'Ran on screen')
  assert.equal(w.whatText({ what: 'kept', format: 'pdf' }), 'Kept a file (PDF)')
  assert.equal(w.runFacts(run()), '12 rows in under a second.')
  assert.equal(w.runFacts(run({ rows: 1, ms: 2300, opened_up: true })), '1 row in 2.3 seconds, with rows opened up.')
  assert.equal(w.runFacts({ what: 'emailed' }), '')
  assert.equal(w.runsSentence([]), 'Nothing here yet.')
  assert.equal(w.runsSentence([run(), run({ error: 'x', file: { mine: true } })], { everyone: true }), '2 runs by everyone, newest first. 1 file to download. 1 went wrong.')
  assert.equal(w.runsSentence([run(), run()], { more: true }), 'The last 2 runs, newest first.')
  assert.equal(w.choicesText([{ label: 'Period', text: 'Last week' }, { label: 'Venues', text: 'Ware' }]), 'Period: Last week. Venues: Ware.')
  const day = () => 'Fri 1 Jan'
  assert.equal(w.fileSays({ bytes: 2048, rows: 3, expires_at: 'x', downloads: 1 }, day), '2 KB, 3 rows, downloaded once, kept until Fri 1 Jan.')
  assert.equal(w.fileSays({ bytes: 10, removed: true }, day), '10 bytes, no longer kept.')
  const sent = d => w.sentHead({ what: 'scheduled', sent: { to: 2, sent: 2, failed: 0, held: 0, ...d } })
  assert.deepEqual(sent({}), { status: 'sent', head: 'Sent to 2 people.' })
  assert.deepEqual(sent({ sent: 1, failed: 1 }), { status: 'partly', head: 'Sent to 1 of 2.' })
  assert.equal(sent({ sent: 0 }).status, 'failed')
  assert.equal(w.sentHead({ what: 'skipped', sent: { why: 'No rows' } }).head, 'Nothing was sent: its condition wasn\'t met. No rows.')
})

test('6: layouts and pages of reports', () => {
  assert.equal(b.layoutSays('A4, upright · striped · footer words'), 'A4, upright, striped, footer words')
  assert.equal(b.layoutsSentence([]), 'No layouts yet, so reports print as they come.')
  assert.equal(b.layoutsSentence([{ name: 'Board pack', is_default: true }, { name: 'B' }]), '2 layouts. Reports print with Board pack unless they pick another.')
  assert.match(b.layoutsSentence([{ name: 'B' }]), /^1 layout\. None is the usual one/)
  assert.match(b.pageSentence([]), /Add the first report\.$/)
  assert.equal(b.pageSentence([{ type: 'report' }, { type: 'break' }, { type: 'text' }]), '1 report and 1 note on the page.')
})
