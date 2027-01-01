// The prep and thaw list's rule (shared/prepList.js, docs/PROCESS_FLOWS.md step 8).
// Friday 8 Jan 2027, London (UTC). Trading days start at 04:00.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { atVenue, containerBase, levelProblem, listSays, needAt, prepLines, startWords, suggestAmounts, weekdayOf, weekText } from '../prepList.js'

const clock = { zone: 'Europe/London', day_starts_at: '04:00:00' }
const at = s => new Date('2027-01-' + s + ':00Z')
const all = n => [n, n, n, n, n, n, n]
const mayo = { id: 'L1', recipe_id: 'R1', item_id: null, state: 'made', amounts: all(3), need_at: '11:00', days_before: 0, each_qty: null, each_unit: null }
const thighs = { ...mayo, id: 'L2', recipe_id: null, item_id: 'I1', state: 'thawed', amounts: all(4) }
const thaw = { state: 'thawed', ready_after_mins: 1440, keeps_mins: 2880, counted_from: 'ready' }
const tub = (o = {}) => ({ recipe_id: 'R1', item_id: null, state: 'made', started_at: at('08T08:00'), created_at: at('08T08:00'), ready_at: null, use_by: at('10T08:00'), not_after: null, ended_at: null, ended_how: null, ...o })
const tray = (o = {}) => tub({ recipe_id: null, item_id: 'I1', state: 'thawed', started_at: at('07T09:00'), created_at: at('07T09:00'), ready_at: at('08T09:00'), use_by: at('10T09:00'), ...o })
const lines = (level, rows, now, more = {}) => prepLines({ level, rows, now: at(now), ...clock, ...more })
const line = (...a) => lines(...a)[0] || null
const times = (n, f) => Array.from({ length: n }, f)

test('made today for today: what is there, what is left, and when it is late', () => {
  const l = line(mayo, [tub()], '08T09:00')
  assert.deepEqual([l.day, l.ahead, l.wanted, l.there, l.make, l.key, l.from], ['2027-01-08', 0, 3, 1, 2, 'todo', 'labels'])
  assert.equal(l.start_by.toISOString(), '2027-01-08T11:00:00.000Z')
  assert.equal(line(mayo, [tub()], '08T11:30').key, 'late')
  const done = line(mayo, [tub(), tub(), tub()], '08T09:00')
  assert.deepEqual([done.make, done.key], [0, 'done'])
})

test('a tub used in service was there, so the line stays done; one finished in the morning was not', () => {
  const used = when => tub({ ended_at: at(when), ended_how: 'used' })
  assert.equal(line(mayo, [tub(), used('08T13:00'), used('08T19:00')], '08T20:00').make, 0)
  assert.equal(line(mayo, [tub(), tub(), used('08T09:00')], '08T10:00').make, 1)
  assert.equal(line(mayo, [tub(), tub(), tub({ ended_at: at('08T13:00'), ended_how: 'thrown' })], '08T14:00').make, 1, 'thrown away: make it again')
})

test('a tub that won\'t be good when it is needed isn\'t there; one only capped by its pack is good until then', () => {
  assert.equal(line(mayo, [tub({ use_by: at('08T10:30') })], '08T09:00').there, 0)
  assert.equal(line(mayo, [tub({ use_by: null, not_after: at('08T10:30') })], '08T09:00').there, 0)
  assert.equal(line(mayo, [tub({ use_by: null })], '08T09:00').there, 1)
})

test('food that takes a day to thaw is on the list the day before', () => {
  const l = line(thighs, [], '08T09:00', { keep: thaw })
  assert.deepEqual([l.day, l.ahead, l.make], ['2027-01-09', 1, 4])
  assert.equal(l.start_by.toISOString(), '2027-01-08T11:00:00.000Z', 'out by 11:00 today to be ready by 11:00 tomorrow')
  assert.equal(line(thighs, [], '08T09:00', { keep: { ...thaw, ready_after_mins: 2880 } }).day, '2027-01-10')
  const overnight = line(thighs, [], '08T09:00', { keep: { ...thaw, ready_after_mins: 720 } })
  assert.deepEqual([overnight.day, overnight.start_by.toISOString()], ['2027-01-09', '2027-01-08T23:00:00.000Z'])
  assert.equal(line(thighs, [], '08T09:00', { keep: { ...thaw, ready_after_mins: 30 } }).ahead, 0, 'half an hour fits in the morning')
})

test('what is here now is today\'s first: only what is left over counts for tomorrow', () => {
  const four = Array.from({ length: 4 }, () => tray())
  const morning = line(thighs, four, '08T09:30', { keep: thaw })
  assert.deepEqual([morning.here_now, morning.there, morning.make], [4, 0, 4])
  const night = line(thighs, [...four.slice(0, 1), ...Array.from({ length: 4 }, () => tray({ ended_at: at('08T18:00'), ended_how: 'used' }))], '08T22:00', { keep: thaw })
  assert.deepEqual([night.there, night.make], [1, 3], 'today has had its four, so the one left is tomorrow\'s')
  const short = line(thighs, [tray({ use_by: at('08T23:00') }), tray({ use_by: at('08T23:00') }), tray(), tray(), tray()], '08T09:30', { keep: thaw })
  assert.deepEqual([short.there, short.make], [1, 3], 'the two that go off tonight are used first')
})

test('trays taken out today count for tomorrow, and say when they are ready too late', () => {
  const out = when => tray({ started_at: at('08T' + when), ready_at: at('09T' + when), use_by: at('11T' + when) })
  const four = Array.from({ length: 4 }, () => out('10:00'))
  assert.deepEqual([line(thighs, four, '08T10:30', { keep: thaw }).key, line(thighs, four, '08T10:30', { keep: thaw }).ready_late], ['done', false])
  const late = line(thighs, Array.from({ length: 4 }, () => out('15:00')), '08T15:30', { keep: thaw })
  assert.deepEqual([late.key, late.ready_late, late.make], ['check', true, 0], 'nothing more to take out, and not done either')
  const extra = line(thighs, [...four, out('15:00')], '08T15:30', { keep: thaw })
  assert.deepEqual([extra.key, extra.ready_late], ['done', false], 'enough are in time: one too many is late for nobody')
})

test('a typed count is what is there, with what was logged since', () => {
  const counted = { ...mayo, count_day: '2027-01-08', count_left: '1.50', counted_at: at('08T09:00'), counted_by: 'Sam' }
  const l = line(counted, [tub(), tub(), tub()], '08T09:10')
  assert.deepEqual([l.there, l.make, l.from, l.counted_by], [1.5, 2, 'count', 'Sam'])
  const later = tub({ created_at: at('08T10:00') })
  assert.equal(line(counted, [tub(), later, later], '08T10:10').make, 0)
  assert.equal(line(counted, [later, { ...later, ended_at: at('08T12:00'), ended_how: 'used' }], '08T13:00').there, 3.5)
  assert.equal(line(counted, [tub({ ended_at: at('08T09:30'), ended_how: 'thrown' })], '08T10:00').there, 0.5, 'one thrown away since')
  assert.equal(line(counted, [], '09T09:00').from, 'labels', 'yesterday\'s count is yesterday\'s')
  const left = { ...thighs, count_day: '2027-01-09', count_left: 2, counted_at: at('08T22:00') }
  assert.equal(line(left, [tray()], '08T22:10', { keep: thaw }).make, 2)
})

test('whole batches, and how much a tub holds', () => {
  const recipe = { id: 'R1', name: 'Lemon mayo', kind: 'prep', yield_qty: 4, yield_unit: 'l', loss_pct: 0 }
  const two = { ...mayo, each_qty: 2, each_unit: 'l' }
  const l = line(two, [], '08T09:00', { recipe })
  assert.deepEqual([l.make_batches, l.make], [2, 4], 'three tubs are a batch and a half, so two batches')
  assert.equal(line(two, [tub({ holds_qty: 4000, holds_unit: 'ml' })], '08T09:00', { recipe }).there, 2, 'a tub twice the size is two')
  assert.equal(line(two, [1, 2, 3].map(() => tub({ holds_qty: 1950, holds_unit: 'ml' })), '08T09:00', { recipe }).make, 0, 'a little short of full is full')
  assert.equal(line({ ...two, each_unit: 'kg' }, [], '08T09:00', { recipe }).make_batches, null, 'litres and kilos can\'t be compared')
  assert.equal(line(mayo, [], '08T09:00', { recipe }).make_batches, null)
})

test('nothing is wanted on a day with none, or when the venue is closed', () => {
  const weekdays = { ...mayo, amounts: [0, 3, 3, 3, 3, 0, 5] }
  assert.equal(line(weekdays, [], '08T09:00'), null)
  assert.equal(line({ ...weekdays, days_before: 1 }, [], '08T09:00').wanted, 5, 'made the day before: Saturday\'s five')
  assert.equal(line({ ...weekdays, days_before: 1 }, [], '08T09:00').start_by, null)
  assert.equal(line(mayo, [], '08T09:00', { isOpen: d => d !== '2027-01-08' }), null)
  const four = Array.from({ length: 4 }, () => tray())
  assert.equal(line(thighs, four, '08T09:30', { keep: thaw, isOpen: d => d !== '2027-01-08' }).there, 4, 'closed today: none of them are used')
})

test('the trading day: at 01:30 it is still yesterday\'s, and 01:00 is the night\'s end', () => {
  assert.equal(line(mayo, [], '09T01:30').day, '2027-01-08')
  assert.equal(needAt('2027-01-08', '01:00', clock).toISOString(), '2027-01-09T01:00:00.000Z')
  assert.equal(needAt('2027-07-09', '11:00', clock).toISOString(), '2027-07-09T10:00:00.000Z')
})

test('a venue\'s own amounts stand in for the group\'s, and a level says what is wrong with it', () => {
  const own = atVenue({ ...mayo, own_amounts: all(5), own_need_at: null })
  assert.deepEqual([own.amounts[0], own.need_at, own.own], [5, '11:00', true])
  assert.equal(atVenue(mayo).own, false)
  const ok = { state: 'made', amounts: all(2), need_at: '11:00' }
  assert.equal(levelProblem(ok), null)
  assert.match(levelProblem({ ...ok, state: 'delivered' }), /Pick what/)
  assert.match(levelProblem({ ...ok, amounts: [1, 2] }), /each day/)
  assert.match(levelProblem({ ...ok, amounts: all(1.5) }), /each day/)
  assert.match(levelProblem({ ...ok, need_at: '' }), /when it has to be ready/)
  assert.match(levelProblem({ ...ok, days_before: 4 }), /3 days before/)
  assert.match(levelProblem({ ...ok, each_qty: 2 }), /its unit/)
})

test('the list in figures and a week in words', () => {
  const three = [line(mayo, [], '08T09:00'), line({ ...mayo, need_at: '09:30' }, [], '08T10:00'), line(mayo, [tub(), tub(), tub()], '08T09:00')]
  const s = listSays(three)
  assert.deepEqual([s.todo, s.late, s.done, s.check, s.by.toISOString()], [2, 1, 1, 0, '2027-01-08T09:30:00.000Z'])
  assert.equal(listSays([]).by, null)
  assert.equal(weekText(all(3)), '3 every day')
  assert.equal(weekText([0, 3, 3, 3, 3, 5, 5]), 'Mon to Thu 3, Fri and Sat 5, Sun none')
  assert.equal(weekText(all(0)), 'None')
  assert.equal(weekdayOf('2027-01-08'), 5)
})

test('doing a line that is for tomorrow clears it, whatever today is short of', () => {
  const out = (wait, when = '08T10:00') => tray({ started_at: at(when), created_at: at(when), ready_at: new Date(at(when).getTime() + wait * 60_000), use_by: at('12T10:00') })
  for (const wait of [720, 2160]) {
    const keep = { ...thaw, ready_after_mins: wait }
    assert.equal(line(thighs, [], '08T09:00', { keep }).make, 4)
    assert.deepEqual([line(thighs, times(4, () => out(wait)), '08T10:05', { keep }).key], ['done'], wait + ' minutes to thaw')
  }
  const before = { ...mayo, days_before: 1 }
  assert.equal(line(before, times(3, () => tub()), '08T09:00').key, 'done', 'made today for tomorrow')
  assert.equal(line(before, times(3, () => tub({ started_at: at('07T09:00') })), '08T09:00').make, 3, 'yesterday\'s are today\'s')
})

test('thawing with no time said is never done by the labels: the trays may still be frozen', () => {
  const now = times(4, () => tray({ started_at: at('08T10:55'), ready_at: null, use_by: null }))
  const l = line(thighs, now, '08T10:56')
  assert.deepEqual([l.key, l.make, l.wait_unknown], ['check', 0, true])
  assert.deepEqual([line(thighs, [], '08T10:00').key, line(thighs, [], '08T10:00').wait_unknown], ['todo', true])
  assert.equal(line(thighs, now, '08T10:56', { keep: { ...thaw, ready_after_mins: 0 } }).key, 'check', 'keeps for 2 days, and no wait said')
  assert.equal(line({ ...thighs, count_day: '2027-01-08', count_left: 4, counted_at: at('08T10:57') }, now, '08T10:58').key, 'done', 'somebody looked')
  assert.equal(line({ ...thighs, state: 'opened' }, [], '08T10:00').wait_unknown, false)
  assert.equal(listSays([l]).todo, 0)
  assert.equal(listSays([l]).check, 1)
})

test('closed on the day it would be started: it is on the list the last day somebody is in', () => {
  const open = (...closed) => ({ keep: thaw, isOpen: d => !closed.includes(d) })
  // The 8th is a Friday. A day to thaw: Saturday's is taken out on Friday, Sunday's on Saturday.
  assert.deepEqual(lines(thighs, [], '08T09:00', open()).map(l => l.day), ['2027-01-09'])
  const shut = lines(thighs, [], '08T12:00', open('2027-01-09'))
  assert.deepEqual(shut.map(l => [l.day, l.ahead, l.start_by]), [['2027-01-10', 2, null]], 'closed on Saturday: Sunday\'s, at any time today')
  assert.equal(lines(thighs, times(4, () => tray({ started_at: at('08T12:00'), ready_at: at('09T12:00'), use_by: at('11T12:00') })), '08T12:30', open('2027-01-09'))[0].key, 'done')
  const two = { ...open('2027-01-09'), keep: { ...thaw, ready_after_mins: 2880 } }
  assert.deepEqual(lines(thighs, [], '08T09:00', two).map(l => l.day), ['2027-01-10', '2027-01-11'], 'two days to thaw: nobody is in on Saturday for Monday\'s')
  const six = times(6, () => tray({ started_at: at('08T09:00'), ready_at: at('10T09:00'), use_by: at('12T12:00') }))
  assert.deepEqual(lines(thighs, six, '08T10:00', two).map(l => [l.there, l.make]), [[6, 0], [2, 2]], 'Sunday has its four first')
  assert.deepEqual(lines(thighs, [], '08T09:00', { ...two, keep: { ...two.keep, keeps_mins: 1440 } }).map(l => l.day), ['2027-01-10'], 'gone off by Monday: not one to take out now')
  assert.deepEqual(lines(mayo, [], '08T09:00', open('2027-01-09')).map(l => l.day), ['2027-01-08'], 'made on the day: nothing for a closed one')
})

test('a count, and what became of what was counted', () => {
  const counted = (left, when = '08T08:30', o = {}) => ({ ...mayo, count_day: '2027-01-08', count_left: left, counted_at: at(when), counted_by: 'Sam', ...o })
  const used = when => tub({ ended_at: at(when), ended_how: 'used' })
  const thrown = (when, o = {}) => tub({ ended_at: at(when), ended_how: 'thrown', ...o })
  assert.deepEqual([line(counted(3), [tub(), used('08T09:30'), used('08T09:30')], '08T10:00').there, line(counted(3), [tub(), used('08T09:30'), used('08T09:30')], '08T10:00').make], [1, 2], 'two used up before it was needed')
  const short = times(3, () => tub({ use_by: at('08T10:30') }))
  assert.equal(line(counted(3), short, '08T10:00').there, 3)
  assert.equal(line(counted(3), short, '08T12:00').there, 0, 'they have gone off since')
  assert.equal(line(counted(1), [...times(2, () => tub({ use_by: at('08T10:30') })), tub()], '08T12:00').there, 1, 'one was counted, and one can still be good')
  assert.equal(line(counted(4), [tub({ use_by: at('08T10:30') })], '08T12:00').there, 3, 'three had no label')
  assert.equal(line(counted(3), [tub(), tub(), tub(), thrown('08T09:00', { use_by: at('08T05:00') })], '08T10:00').there, 3, 'what had gone off already wasn\'t counted')
  assert.equal(line(counted(3), [tub(), tub(), tub({ ended_at: at('08T09:00'), ended_how: 'undone' })], '08T10:00').there, 3, 'a batch undone is a mistake in the log, not food gone')
  // For tomorrow: throwing away one of today's trays takes nothing off it.
  const ahead = { ...thighs, count_day: '2027-01-09', count_left: 2, counted_at: at('08T12:00') }
  assert.equal(line(ahead, [tray({ ended_at: at('08T13:00'), ended_how: 'thrown' })], '08T14:00', { keep: thaw }).there, 2)
  assert.equal(line(ahead, [tray({ started_at: at('08T10:00'), created_at: at('08T10:00'), ready_at: at('09T10:00'), use_by: at('11T10:00'), ended_at: at('08T13:00'), ended_how: 'thrown' })], '08T14:00', { keep: thaw }).there, 1)
})

test('during service the line says what was used, and a count of what is left doesn\'t ask for it again', () => {
  const used = when => tub({ ended_at: at(when), ended_how: 'used' })
  const rows = [tub(), used('08T13:00'), used('08T19:00')]
  const l = line(mayo, rows, '08T20:00')
  assert.deepEqual([l.there, l.used, l.key], [3, 2, 'done'])
  const c = line({ ...mayo, count_day: '2027-01-08', count_left: 1, counted_at: at('08T20:00') }, rows, '08T20:05')
  assert.deepEqual([c.there, c.used, c.key], [3, 2, 'done'])
  const later = line({ ...mayo, count_day: '2027-01-08', count_left: 3, counted_at: at('08T10:00') }, rows, '08T20:05')
  assert.deepEqual([later.there, later.used], [3, 2], 'counted before service: the same three')
  const none = line({ ...mayo, count_day: '2027-01-08', count_left: 0, counted_at: at('08T10:45') }, times(3, () => tub()), '08T10:50')
  assert.deepEqual([none.there, none.make], [0, 3], 'the labels were wrong: the person is right')
})

test('when food that has to wait is started, in words', () => {
  assert.equal(startWords('11:00', 360), 'by 05:00 the same day')
  assert.equal(startWords('11:00', 360, 1), 'at any time the day before')
  assert.equal(startWords('11:00', 1440), 'by 11:00 the day before')
  assert.equal(startWords('11:00', 1440, 1), 'by 11:00 the day before')
  assert.equal(startWords('11:00', 1440, 2), 'at any time 2 days before')
  assert.equal(startWords('11:30', 2160), 'by 23:30 2 days before')
  assert.equal(startWords('11:00', 660), 'by 00:00 the same day')
})

test('too late to be ready before the day ends: it says so, and asks for nothing', () => {
  const keep = { ...thaw, ready_after_mins: 360 }
  const evening = { ...thighs, need_at: '17:30' }
  assert.deepEqual([line(evening, [], '08T20:00', { keep }).key, line(evening, [], '08T20:00', { keep }).make], ['late', 4], 'late, and still of use tonight')
  const l = line(evening, [], '08T22:15', { keep })
  assert.deepEqual([l.key, l.make, l.too_late], ['check', 0, true], 'six hours from now is past 04:00')
  assert.equal(line(mayo, [], '09T03:30').too_late, false, 'what has no wait can be made to the last')
})

test('what sales suggest: whole containers, the usual for a standing week and each day as it will be', () => {
  const day = (d, usual, qty = usual, from = 'sales', how = 'weekday') => ({ day: d, weekday: 0, usual, qty, from, how })
  const days = [
    day('2027-01-08', 7400, 9000), day('2027-01-09', 7800), day('2027-01-10', 0, 0), day('2027-01-11', 5000, 0, 'closed'), day('2027-01-12', 60),
    day('2027-01-13', 6000, 7000, 'sales', 'average_day'), day('2027-01-14', 6000, 0, 'closed', 'average_day'), day('2027-01-15', 99999), day('2027-01-18', 7500),
  ]
  const { week, days: by } = suggestAmounts(days, 2500)
  assert.deepEqual(week, [0, 2, 1, null, null, 3, 4], 'Sunday none, Monday though it is closed once, Wednesday with no Wednesday behind it and Thursday never open left out')
  assert.deepEqual(by, { '2027-01-08': 4, '2027-01-09': 4, '2027-01-10': 0, '2027-01-12': 1, '2027-01-13': 3, '2027-01-15': 40, '2027-01-18': 3 })
  assert.equal(suggestAmounts([day('2027-01-08', 2700)], 2500).week[5], 1, 'a tenth of one over doesn\'t open another')
  assert.equal(suggestAmounts([day('2027-01-08', 2800)], 2500).week[5], 2)
  assert.equal(suggestAmounts([day('2027-01-08', 300)], 1).week[5], 300, 'said as it is: the boxes stop at 99')
})

test('what a container holds, in the unit the stock counts', () => {
  assert.equal(containerBase({ each_qty: 2.5, each_unit: 'kg' }, 'g'), 2500)
  assert.equal(containerBase({ each_qty: 2, each_unit: 'l' }, 'ml'), 2000)
  assert.equal(containerBase({ each_qty: 12, each_unit: 'each' }, 'each'), 12)
  assert.equal(containerBase({ each_qty: 6, each_unit: 'portion' }, 'each'), 6, 'a prep recipe\'s own unit is counted one by one')
  const prep = yield_unit => ({ kind: 'prep', yield_unit })
  assert.equal(containerBase({ each_qty: 2, each_unit: 'l' }, 'ml', prep('l')), 2000)
  assert.equal(containerBase({ each_qty: 500, each_unit: 'g' }, 'g', prep('kg')), 500)
  assert.equal(containerBase({ each_qty: 6, each_unit: 'portion' }, 'each', prep('portion')), 6)
  assert.equal(containerBase({ each_qty: 1, each_unit: 'each' }, 'each', prep('portion')), null, 'typed before the recipe changed what it makes')
  assert.equal(containerBase({ each_qty: null, each_unit: null }, 'g'), null)
  assert.equal(containerBase({ each_qty: 2, each_unit: 'l' }, 'g'), null)
})

test('a week in words leaves out the days that aren\'t known', () => {
  assert.equal(weekText([null, null, null, 8, 8, null, null]), 'Wed and Thu 8')
  assert.equal(weekText([0, null, 3, 3, 3, 3, 3]), 'Tue to Sat 3, Sun none')
})
