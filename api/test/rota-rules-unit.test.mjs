// Rota rules by week (migration 342): the pure parts of services/rotaRules.js,
// with no database. timelines(), valueAt(), valueBefore(), normalise(),
// nextTimeline(), sameTimeline(), withoutPot() with potOffFrom() and
// offPotsOut(), potSwitchText() and noPotText() (the words where a Remove
// is refused), noneFrom(), changeWeek(), zeroLengthWeek(), pickFromWeek(), wcText(),
// PAY_RULES, RULE_GROUPS (groupOf(), ownerOf(), a group's fields) and each
// rule's value schema.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  RULES, SUBJECTS, subjectKey, subjectOf, timelines, valueIn, valueAt, valueBefore, normalise, nextTimeline,
  sameTimeline, zeroLengthWeek, pickFromWeek, sameValue, cleanSurcharges, personal, PAY_RULES, withoutPot,
  potOffFrom, offPotsOut, RULE_GROUPS, groupOf, ownerOf, noneFrom, changeWeek, wcText, potSwitchText, noPotText,
} from '../src/services/rotaRules.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const SHIFT = '11111111-1111-4111-8111-111111111111'
const STAFF = '22222222-2222-4222-8222-222222222222'
const POT = '33333333-3333-4333-8333-333333333333'
const row = (id, rule, from_week, value, subj = {}) => ({ id, rule, from_week, value, ...subj })

test('every rule in the registry is one the table allows, and the other way round', () => {
  const sql = fs.readFileSync(path.join(here, '../../migrations/342_rota_rule_changes.sql'), 'utf8')
  const check = sql.slice(sql.indexOf('rule        text'), sql.indexOf('shift_id    uuid'))
  const allowed = [...check.matchAll(/'([a-z_.]+)'/g)].map(m => m[1]).sort()
  assert.deepEqual(Object.keys(RULES).sort(), allowed)
  assert.equal(allowed.length, 20)
  for (const [name, def] of Object.entries(RULES)) {
    assert.ok(SUBJECTS[def.subject], name + ' has a known subject')
    assert.equal(typeof def.readTail, 'function', name + ' reads its live column')
    assert.equal(typeof def.writeTail, 'function', name + ' writes its live column')
    assert.ok(def.label, name + ' has a label')
    assert.equal(personal(name), name.startsWith('staff.'))
  }
})

test('subjectKey and subjectOf', () => {
  assert.equal(subjectKey({}), '::::')
  assert.equal(subjectKey({ shift_id: SHIFT, staff_id: STAFF }), SHIFT + '::' + STAFF + '::')
  assert.equal(subjectKey(row('x', 'staff.shift_rate', '-infinity', 1, { shift_id: SHIFT, role_id: null, staff_id: STAFF })),
    subjectKey({ staff_id: STAFF, shift_id: SHIFT }))
  assert.deepEqual(subjectOf('staff.shift_rate', { staff_id: STAFF, shift_id: SHIFT, pot_id: POT }), { staff_id: STAFF, shift_id: SHIFT })
  assert.deepEqual(subjectOf('tip_round_to', { pot_id: POT }), {})
  assert.deepEqual(subjectOf('pot.active', {}), { pot_id: null })
})

test('timelines group rows by field, oldest first, -infinity first', () => {
  const tl = timelines([
    row('b', 'shift.points', '2026-09-14', 3, { shift_id: SHIFT }),
    row('c', 'tip_round_to', '2026-09-21', null),
    row('a', 'shift.points', '-infinity', 2, { shift_id: SHIFT }),
    row('d', 'tip_round_to', '-infinity', 0.1),
    row('e', 'shift.points', '2026-09-07', 2.5, { shift_id: SHIFT }),
  ])
  assert.equal(tl.size, 2)
  assert.deepEqual(tl.get('shift.points|' + subjectKey({ shift_id: SHIFT })).map(e => [e.id, e.from, e.value]),
    [['a', '', 2], ['e', '2026-09-07', 2.5], ['b', '2026-09-14', 3]])
  assert.deepEqual(tl.get('tip_round_to|' + subjectKey({})).map(e => e.from), ['', '2026-09-21'])
})

test('valueAt: the latest row on or before the Monday, else the live value', () => {
  const tl = timelines([
    row('a', 'tip_round_to', '-infinity', 0.5),
    row('b', 'tip_round_to', '2026-09-14', null),
    row('c', 'tip_round_to', '2026-10-05', 1),
  ])
  const at = monday => valueAt(tl, 'tip_round_to', {}, monday, 1)
  assert.equal(at('2026-01-05'), 0.5, 'before the first change: the -infinity row')
  assert.equal(at('2026-09-07'), 0.5)
  assert.equal(at('2026-09-14'), null, 'the week a change starts')
  assert.equal(at('2026-09-28'), null)
  assert.equal(at('2026-10-05'), 1)
  assert.equal(at('2026-12-07'), 1)
  assert.equal(at(''), 0.5, "'' (every week's start) is the -infinity row")
  assert.equal(valueAt(tl, 'tip_round_mode', {}, '2026-09-14', 'up'), 'up', 'no rows: the live value')
  assert.equal(valueAt(tl, 'shift.points', { shift_id: SHIFT }, '2026-09-14', 2), 2, 'another subject: the live value')
  // A timeline without its -infinity row falls back to the live value before its first row.
  assert.equal(valueIn([{ from: '2026-09-14', value: 3 }], '2026-09-07', 2), 2)
  assert.equal(valueIn([], '2026-09-07', 'x'), 'x')
  assert.equal(valueIn(undefined, '2026-09-07', null), null)
})

test('valueBefore: what the weeks before a Monday keep, never a change from that Monday', () => {
  const list = timelines([
    row('a', 'staff.default_rate', '-infinity', 12, { staff_id: STAFF }),
    row('b', 'staff.default_rate', '2026-12-07', 15, { staff_id: STAFF }),
  ]).get('staff.default_rate|' + subjectKey({ staff_id: STAFF }))
  // A second change from the week of the first: the weeks before keep 12,
  // not the 15 the week has now.
  assert.equal(valueIn(list, '2026-12-07', 16), 15)
  assert.equal(valueBefore(list, '2026-12-07', 16), 12)
  assert.equal(valueBefore(list, '2026-12-14', 16), 15)
  assert.equal(valueBefore(list, '2026-09-07', 16), 12)
  assert.equal(valueBefore([], '2026-12-07', 16), 16, 'no rows: the live value')
  assert.equal(valueBefore(undefined, '2026-12-07', null), null)
})

test('PAY_RULES: the rules that can move what the rota pays, never a tip rule', () => {
  assert.deepEqual([...PAY_RULES].sort(), [
    'shift.active', 'shift.end_time', 'shift.start_time',
    'staff.bank_amount', 'staff.default_rate', 'staff.pay_basis', 'staff.pay_method', 'staff.pay_type', 'staff.shift_rate',
  ])
  for (const rule of PAY_RULES) assert.ok(RULES[rule], rule + ' is a rule')
  for (const rule of ['tip_round_to', 'tip_round_mode', 'shift.points', 'role.points_multiplier', 'staff.role_id', 'source.pot']) {
    assert.ok(!PAY_RULES.has(rule), rule + ' is tips only')
  }
  assert.ok(Object.keys(RULES).filter(r => r.startsWith('pot.')).every(r => !PAY_RULES.has(r)), 'no pot rule')
})

test('normalise merges equal neighbours and drops a lone -infinity row', () => {
  const e = (from, value, id = from || 'inf') => ({ id, from, value })
  assert.deepEqual(normalise([e('', 1), e('2026-09-07', 2), e('2026-09-14', 2), e('2026-09-21', 1)]),
    [e('', 1), e('2026-09-07', 2), e('2026-09-21', 1)], 'the earlier of two equal rows stays')
  assert.deepEqual(normalise([e('', 1), e('2026-09-07', 1)]), [], 'back to the value before: no rows')
  assert.deepEqual(normalise([e('', 1)]), [], 'a lone -infinity row')
  assert.deepEqual(normalise([]), [])
  assert.deepEqual(normalise([e('2026-09-14', 3), e('', 1)]), [e('', 1), e('2026-09-14', 3)], 'sorted first')
  assert.deepEqual(normalise([e('2026-09-14', 3)]), [e('2026-09-14', 3)], 'a lone dated row stays')
  // Lists compare as JSON whatever the order of their keys (jsonb keeps its own).
  const a = [{ name: 'Card fees', pct: 2.5 }], b = [{ pct: 2.5, name: 'Card fees' }]
  assert.deepEqual(normalise([e('', a), e('2026-09-07', b)]), [])
  assert.ok(sameValue(a, b))
  assert.ok(!sameValue(a, [{ name: 'Card fees', pct: 3 }]))
  assert.ok(sameValue(null, undefined))
  assert.ok(!sameValue(null, 0))
  assert.ok(!sameValue('11:00:00', '11:00'))
})

test('nextTimeline: a change from a week, again from an earlier week, back, and for every week', () => {
  // First change of a field: the value before it is kept as -infinity.
  let r = nextTimeline([], { from: '2026-09-14', value: null, tail: 0.1 })
  assert.deepEqual(r.list, [{ from: '', value: 0.1 }, { from: '2026-09-14', value: null }])
  assert.deepEqual(r.replaces, [])
  const stored = [{ id: 'a', from: '', value: 0.1 }, { id: 'b', from: '2026-09-21', value: null }]
  // From an earlier week: the later change is replaced.
  r = nextTimeline(stored, { from: '2026-09-14', value: 0.5, tail: null })
  assert.deepEqual(r.list, [{ id: 'a', from: '', value: 0.1 }, { from: '2026-09-14', value: 0.5 }])
  assert.deepEqual(r.replaces.map(e => e.id), ['b'])
  // From a later week: the earlier change stays.
  r = nextTimeline(stored, { from: '2026-10-05', value: 1, tail: null })
  assert.deepEqual(r.list, [...stored, { from: '2026-10-05', value: 1 }])
  assert.deepEqual(r.replaces, [])
  // The same week again: folds into one row.
  r = nextTimeline(stored, { from: '2026-09-21', value: 2, tail: null })
  assert.deepEqual(r.list, [stored[0], { from: '2026-09-21', value: 2 }])
  assert.deepEqual(r.replaces.map(e => e.id), ['b'])
  // Back to the value before, from the week of the change: no rows left.
  r = nextTimeline(stored, { from: '2026-09-21', value: 0.1, tail: null })
  assert.deepEqual(r.list, [])
  // Every week: no rows, every dated change replaced.
  r = nextTimeline(stored, { from: 'start', value: 0.5, tail: null })
  assert.deepEqual(r.list, [])
  assert.deepEqual(r.replaces.map(e => e.id), ['b'])
})

test('sameTimeline: a change that leaves every week as it was writes nothing; the same value from an earlier week does not', () => {
  // A rise to 13 this week (7 Dec), over 10 before.
  const stored = [{ id: 'a', from: '', value: 10 }, { id: 'b', from: '2026-12-07', value: 13 }]
  let r = nextTimeline(stored, { from: '2026-12-07', value: 13, tail: 13 })
  assert.ok(sameTimeline(stored, 13, r.list, 13), '13 from this week again: nothing to write')
  r = nextTimeline(stored, { from: '2026-12-14', value: 13, tail: 13 })
  assert.ok(sameTimeline(stored, 13, r.list, 13), 'from a later week that has it already')
  // 13 from 12 Oct: the rise moves back, in place of this week's row.
  r = nextTimeline(stored, { from: '2026-10-12', value: 13, tail: 13 })
  assert.deepEqual(r.list, [{ id: 'a', from: '', value: 10 }, { from: '2026-10-12', value: 13 }])
  assert.deepEqual(r.replaces.map(e => e.id), ['b'])
  assert.ok(!sameTimeline(stored, 13, r.list, 13))
  // No rows: the live value in every week.
  r = nextTimeline([], { from: '2026-10-12', value: 13, tail: 13 })
  assert.deepEqual(r.list, [])
  assert.ok(sameTimeline([], 13, r.list, 13))
  assert.ok(!sameTimeline([], 12, [], 13), 'a new value for every week')
  // Every week with this week's value: a field with history loses it.
  r = nextTimeline(stored, { from: 'start', value: 13, tail: 13 })
  assert.ok(!sameTimeline(stored, 13, r.list, 13))
  // Rows compare normalised, values as JSON whatever the order of their keys.
  assert.ok(sameTimeline([{ from: '', value: 1 }, { from: '2026-09-07', value: 1 }], 1, [], 1))
  assert.ok(sameTimeline(
    [{ from: '', value: [{ name: 'Fees', pct: 2 }] }, { from: '2026-09-07', value: [] }], [],
    [{ from: '', value: [{ pct: 2, name: 'Fees' }] }, { from: '2026-09-07', value: [] }], []))
  assert.ok(!sameTimeline([{ from: '', value: 1 }, { from: '2026-09-07', value: 2 }], 2,
    [{ from: '', value: 1 }, { from: '2026-09-14', value: 2 }], 2), 'the same values from another week')
})

test('withoutPot: a pot taken out of a source\'s timeline from a week, later moves kept', () => {
  const BAR = POT, FLOOR = '44444444-4444-4444-8444-444444444444'
  const [w2, w3, now] = ['2026-09-14', '2026-09-21', '2026-12-07']
  const out = (list, from) => normalise(withoutPot(BAR)(list, from))
  // Fed it in every week (the live column, no rows): no pot from w2.
  assert.deepEqual(out([{ from: '', value: BAR }], w2), [{ from: '', value: BAR }, { from: w2, value: null }])
  // Already unhooked from w3: the null moves back to w2, in place of w3's.
  assert.deepEqual(out([{ id: 'a', from: '', value: BAR }, { id: 'b', from: w3, value: null }], w2),
    [{ id: 'a', from: '', value: BAR }, { from: w2, value: null }])
  // Moved to Floor from w3: no pot in w2, Floor from w3 on.
  assert.deepEqual(out([{ id: 'a', from: '', value: BAR }, { id: 'b', from: w3, value: FLOOR }], w2),
    [{ id: 'a', from: '', value: BAR }, { from: w2, value: null }, { id: 'b', from: w3, value: FLOOR }])
  // Moved into it this week (a pot just made): back to Floor in every week.
  assert.deepEqual(out([{ id: 'a', from: '', value: FLOOR }, { id: 'b', from: now, value: BAR }], now), [])
  assert.deepEqual(withoutPot(BAR)([{ id: 'a', from: '', value: FLOOR }, { id: 'b', from: now, value: BAR }], w2),
    [{ id: 'a', from: '', value: FLOOR }])
  // Every week: rows naming it go, and the value before the first change is no pot.
  assert.deepEqual(out([{ id: 'a', from: '', value: BAR }, { id: 'b', from: w3, value: FLOOR }], ''),
    [{ from: '', value: null }, { id: 'b', from: w3, value: FLOOR }])
  // A source that never fed it in those weeks: as it was.
  const floor = [{ id: 'a', from: '', value: BAR }, { id: 'b', from: w2, value: FLOOR }]
  assert.deepEqual(out(floor, w3), floor)
})

test('withoutPot with every pot\'s On: a source never falls back to a pot that is off, whatever order pots are binned in', () => {
  const FLOOR = POT, FRESH = '44444444-4444-4444-8444-444444444444', BAR = '55555555-5555-4555-8555-555555555555'
  const [w2, w3, now] = ['2026-09-14', '2026-09-21', '2026-12-07']
  // Floor tips off from this week (binned while Card tips was in Fresh).
  const floorOffNow = { list: [{ from: '', value: true }, { from: now, value: false }], tail: false }
  const on = new Map([[FLOOR, floorOffNow], [FRESH, { list: [], tail: true }], [BAR, { list: [], tail: true }]])
  // potOffFrom: the first week in [a, b) a pot is off; a pot it doesn't know is on.
  assert.equal(potOffFrom(on, FLOOR, w2, null), now)
  assert.equal(potOffFrom(on, FLOOR, w2, w3), null, 'on in every week of [w2, w3)')
  assert.equal(potOffFrom(on, FLOOR, now, null), now)
  assert.equal(potOffFrom(on, FRESH, '', null), null)
  assert.equal(potOffFrom(on, 'unknown', '', null), null)
  assert.equal(potOffFrom(new Map([[FLOOR, { list: [], tail: false }]]), FLOOR, '', null), '', 'off in every week')

  // Order 1: Card tips moved into Fresh this week, Floor binned, then Fresh
  // deleted: it would go back to Floor, which is off, so it feeds no pot.
  const card = [{ id: 'a', from: '', value: FLOOR }, { id: 'b', from: now, value: FRESH }]
  assert.deepEqual(withoutPot(FRESH, { on })(card, now), [{ id: 'a', from: '', value: FLOOR }, { from: now, value: null }])
  assert.deepEqual(withoutPot(FRESH)(card, now), [{ id: 'a', from: '', value: FLOOR }], 'without the On it went back to Floor')
  // Order 2: Fresh deleted first (Floor on), then Floor binned: the same end.
  const onBoth = new Map([[FLOOR, { list: [], tail: true }]])
  assert.deepEqual(normalise(withoutPot(FRESH, { on: onBoth })(card, now)), [], 'Floor tips in every week again')
  assert.deepEqual(withoutPot(FLOOR, { on: onBoth })([{ from: '', value: FLOOR }], now), [{ from: '', value: FLOOR }, { from: now, value: null }])
  // Floor off from a later week than the one picked: no pot from then on.
  const offW3 = new Map([[FLOOR, { list: [{ from: '', value: true }, { from: w3, value: false }], tail: false }]])
  assert.deepEqual(withoutPot(BAR, { on: offW3 })([{ id: 'a', from: '', value: FLOOR }, { id: 'b', from: w2, value: BAR }], w2),
    [{ id: 'a', from: '', value: FLOOR }, { from: w3, value: null }])
  // A later move to a pot that is on stays; one to a pot off from then is no pot.
  assert.deepEqual(withoutPot(BAR, { on })([{ id: 'a', from: '', value: BAR }, { id: 'b', from: w3, value: FRESH }], w2),
    [{ id: 'a', from: '', value: BAR }, { from: w2, value: null }, { id: 'b', from: w3, value: FRESH }])
  assert.deepEqual(withoutPot(BAR, { on })([{ id: 'a', from: '', value: BAR }, { id: 'b', from: now, value: FLOOR }], w2),
    [{ id: 'a', from: '', value: BAR }, { from: w2, value: null }, { from: now, value: null }])
  // Weeks before the one picked stay as they are, even where a pot is off.
  const offEarly = new Map([[FLOOR, { list: [{ from: '', value: false }, { from: w3, value: true }], tail: true }]])
  assert.deepEqual(withoutPot(BAR, { on: offEarly })([{ id: 'a', from: '', value: FLOOR }, { id: 'b', from: now, value: BAR }], now),
    [{ id: 'a', from: '', value: FLOOR }])
  // Every week, with the pot it falls back to off in every week: no pot at all.
  const allOff = new Map([[FLOOR, { list: [], tail: false }]])
  assert.deepEqual(withoutPot(FRESH, { on: allOff })(card, ''), [{ from: '', value: null }])
  assert.deepEqual(normalise(withoutPot(FRESH, { on: allOff })(card, '')), [])

  // offPotsOut alone (a change undone in Rule changes): from the week the
  // change covered, a pot that is off then gives no pot.
  const offFrom = (id, a, b) => potOffFrom(on, id, a, b)
  assert.deepEqual(offPotsOut([{ id: 'a', from: '', value: FLOOR }], now, offFrom),
    [{ id: 'a', from: '', value: FLOOR }, { from: now, value: null }])
  assert.deepEqual(offPotsOut([{ id: 'a', from: '', value: FLOOR }, { id: 'c', from: now, value: FLOOR }], now, offFrom),
    [{ id: 'a', from: '', value: FLOOR }, { from: now, value: null }], 'a row starting in an off week becomes no pot')
  assert.deepEqual(offPotsOut([{ id: 'a', from: '', value: FRESH }], w2, offFrom), [{ id: 'a', from: '', value: FRESH }])
})

test('potSwitchText: a pot\'s On or Off has no Remove; the words give the steps, and each later On or Off to make again', () => {
  const [w1, w2, w3, w4] = ['2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07']
  const tl = (...rows) => rows.map(([from, value]) => ({ from, value }))
  const head = (what, w) => `Switching Bar tips ${what} from ${wcText(w)} can't be removed. To undo it, `
  const binFrom = w => `open Bar tips in Tip pots, tap Delete tip pot and switch it off from ${wcText(w)}`
  const onFrom = w => `open Bar tips in Tip pots, tick On and its sources, and save from ${wcText(w)}`
  const noPotOf = w => `. Then, in Rule changes, remove the "no pot" change from ${wcText(w)} of each source Delete tip pot sends back to another pot, where it has one`
  const unused = 'Bar tips has never held money or been fed by a source before this week'
  const deleted = `. If ${unused}, Delete tip pot deletes it instead`
  // The bin judges the pot by its sources as they are now: undoing an Off,
  // the ones the switch-off took out go back in before the bin again.
  const stopOff = w => `. If the panel offers Yes, delete instead, tap Cancel: Delete tip pot judges Bar tips by its sources as they are now, and the switch-off took out the ones ticked into it from that week. Tick those into Bar tips and save from ${wcText(w)}, then tap Delete tip pot again. If it still offers Yes, delete, tap Cancel and stop there: no week's tips used Bar tips, so switching it back changes nothing, and deleting it would lose the pot`
  const stopOn = `. If the panel offers Yes, delete instead, tap Cancel and stop there: no week before this one has money in Bar tips or a source ticked into it now, so switching it back changes no week's tips, and deleting it would lose the pot`
  // An On: the bin from that week; a pot never used is deleted by it.
  assert.equal(potSwitchText('Bar tips', true, tl(['', false], [w3, true]), w3),
    head('on', w3) + binFrom(w3) + deleted + '.')
  // An Off, the pot off since: one save.
  assert.equal(potSwitchText('Bar tips', false, tl(['', true], [w3, false]), w3), head('off', w3) + onFrom(w3) + '.')
  // An Off, the pot on again this week: the bin first, as the editor saves
  // only what differs from this week.
  assert.equal(potSwitchText('Bar tips', false, tl(['', true], [w2, false], [w4, true]), w2),
    head('off', w2) + binFrom(w2) + ', as it is on this week' + stopOff(w2) + '. Then open it again, tick On and its sources, and save from ' + wcText(w2) + '.')
  // Off, On, Off: the save from w1 replaces the later On and Off; the On is
  // what it gives those weeks anyway, the Off is made again.
  const offOnOff = tl(['', true], [w1, false], [w2, true], [w4, false])
  assert.equal(potSwitchText('Bar tips', false, offOnOff, w1),
    head('off', w1) + onFrom(w1) + `. Then switch it off again from ${wcText(w4)} with Delete tip pot.`)
  // The On in the middle: the bin from w2 gives w4 its Off anyway, but not
  // the sources the Off at w4 took out: their "no pot" change from w4 goes.
  assert.equal(potSwitchText('Bar tips', true, offOnOff, w2),
    head('on', w2) + binFrom(w2) + deleted + ', and nothing more needs doing' + noPotOf(w4) + '.')
  // Off, On, Off, On (on this week): the bin first, then each later one again.
  assert.equal(potSwitchText('Bar tips', false, tl(['', true], [w1, false], [w2, true], [w3, false], [w4, true]), w1),
    head('off', w1) + binFrom(w1) + ', as it is on this week' + stopOff(w1) + '. Then open it again, tick On and its sources, and save from ' + wcText(w1)
    + `. Then switch it off again from ${wcText(w3)} with Delete tip pot. Then switch it on again from ${wcText(w4)}: tick On and its sources, and save from that week.`)
  // On, Off, On: the bin from w1, the Off's "no pot" changes, then the last On again.
  assert.equal(potSwitchText('Bar tips', true, tl(['', false], [w1, true], [w2, false], [w4, true]), w1),
    head('on', w1) + binFrom(w1) + stopOn + noPotOf(w2)
    + `. Then switch it on again from ${wcText(w4)}: tick On and its sources, and save from that week.`)
  // The rows can come in any order (Rule changes lists the latest first).
  assert.equal(potSwitchText('Bar tips', false, [...offOnOff].reverse(), w1), potSwitchText('Bar tips', false, offOnOff, w1))
})

test('noPotText: a source\'s no-pot row while its pot is off says how to put it back, only in a way that is true', () => {
  const [w1, w2, w3, w4] = ['2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07']
  const tl = (...rows) => rows.map(([from, value]) => ({ from, value }))
  const who = 'Card tips (Ware)', P = 'pot-p', Q = 'pot-q'
  const head = w => `${who} stays in no pot while Bar tips is off from ${wcText(w)}. `
  const undoFirst = 'To put it back, undo that switch-off first (the line under it in Rule changes says how), then remove this change.'
  // On again later, to this week, and no later change of the source: tick it from then.
  const onAgain = tl(['', true], [w2, false], [w4, true])
  assert.equal(noPotText(who, 'Bar tips', onAgain, tl(['', P], [w2, null]), w2),
    head(w2) + `Bar tips is on again from ${wcText(w4)}: to put it back from then, open Bar tips in Tip pots, tick ${who} and save from ${wcText(w4)}.`)
  // Off from then to this week: switch it on again, then remove this change
  // (the Remove keeps the source's later move to Q).
  assert.equal(noPotText(who, 'Bar tips', tl(['', true], [w2, false]), tl(['', P], [w2, null], [w3, Q]), w2),
    head(w2) + `To put it back, switch Bar tips on again from ${wcText(w2)} in Tip pots, then remove this change.`)
  // On again later, but the source has a later change (ticking it would
  // replace that), or the pot goes off again after (the source would feed
  // an off pot): undo the switch-off first.
  assert.equal(noPotText(who, 'Bar tips', onAgain, tl(['', P], [w2, null], [w3, Q]), w2), head(w2) + undoFirst)
  assert.equal(noPotText(who, 'Bar tips', tl(['', true], [w1, false], [w2, true], [w4, false]), tl(['', P], [w1, null]), w1), head(w1) + undoFirst)
  // A row from a week after the pot's Off names the Off's week.
  assert.equal(noPotText(who, 'Bar tips', tl(['', true], [w1, false]), tl(['', P], [w3, null]), w3),
    head(w1) + `To put it back, switch Bar tips on again from ${wcText(w3)} in Tip pots, then remove this change.`)
  // Off before every week and no later row: no week to name, and never on,
  // so not "on again".
  const offAll = `${who} stays in no pot while Bar tips is off. `
  assert.equal(noPotText(who, 'Bar tips', tl(['', false]), tl(['', P], [w2, null]), w2),
    offAll + `To put it back, switch Bar tips on from ${wcText(w2)} in Tip pots, then remove this change.`)
  // A pot made from a later week (off before it, on from w3 to this week):
  // no switch-off to undo and never on before, so from its On, never "on
  // again"; with a later change of the source, that save replaces it, so it
  // is made again.
  const made = tl(['', false], [w3, true])
  assert.equal(noPotText(who, 'Bar tips', made, tl(['', P], [w1, null]), w1),
    offAll + `Bar tips is on from ${wcText(w3)}: to put it back from then, open Bar tips in Tip pots, tick ${who} and save from ${wcText(w3)}.`)
  assert.equal(noPotText(who, 'Bar tips', made, tl(['', P], [w1, null], [w4, Q]), w1),
    offAll + `Bar tips is on from ${wcText(w3)}: to put it back from then, open Bar tips in Tip pots, tick ${who} and save from ${wcText(w3)}, then make again the later changes its confirm says it replaces.`)
  // The source moved on at w2, before the pot's On: the pot is off in every
  // week of the change, so nothing to put it back into.
  const nothingUntil = w => offAll + `Bar tips is off in every week from then up to the next change of ${who}, from ${wcText(w)}, `
    + 'and that change sets which pot it feeds from then, so there is nothing to put it back into.'
  assert.equal(noPotText(who, 'Bar tips', made, tl(['', P], [w1, null], [w2, Q]), w1), nothingUntil(w2))
  // The source's next change in the very week the pot comes on: from then
  // that change decides, and before it the pot is off, so ticking it from
  // then and making that change again would change no week.
  assert.equal(noPotText(who, 'Bar tips', made, tl(['', P], [w1, null], [w3, Q]), w1), nothingUntil(w3))
  // Made from w2 and off again from w4: on from w2 until w4, so ticked from
  // w2 and unticked from w4 (a save of the sources alone, which leaves the
  // pot's On and Off as they are).
  assert.equal(noPotText(who, 'Bar tips', tl(['', false], [w2, true], [w4, false]), tl(['', P], [w1, null]), w1),
    offAll + `Bar tips is on from ${wcText(w2)} until ${wcText(w4)}: to put it back in those weeks, open Bar tips in Tip pots, `
    + `tick ${who} and save from ${wcText(w2)}, then untick it and save from ${wcText(w4)}.`)
  // On, off and on again, on this week: never "nothing to put it back into";
  // each week it is on, and only those.
  assert.equal(noPotText(who, 'Bar tips', tl(['', false], [w2, true], [w3, false], [w4, true]), tl(['', P], [w1, null]), w1),
    offAll + `Bar tips is on from ${wcText(w2)} until ${wcText(w3)} and from ${wcText(w4)}: to put it back in those weeks, `
    + `open Bar tips in Tip pots, tick ${who} and save from ${wcText(w2)}, then untick it and save from ${wcText(w3)}, `
    + `then tick it again and save from ${wcText(w4)}.`)
  // The same with the source moved on at w4: the stretch from w4 is the
  // change's own, and the change is made again after.
  assert.equal(noPotText(who, 'Bar tips', tl(['', false], [w2, true], [w3, false], [w4, true]), tl(['', P], [w1, null], [w4, Q]), w1),
    offAll + `Bar tips is on from ${wcText(w2)} until ${wcText(w3)}: to put it back in those weeks, `
    + `open Bar tips in Tip pots, tick ${who} and save from ${wcText(w2)}, then untick it and save from ${wcText(w3)}, `
    + 'then make again the later changes the first save\'s confirm says it replaces.')
  // The source ticked into the pot again at w3, so in it this week: the
  // editor shows it ticked, so it is unticked from w2 first; the change at
  // w3 is the one the saves leave in place, so nothing is made again.
  assert.equal(noPotText(who, 'Bar tips', tl(['', false], [w2, true]), tl(['', P], [w1, null], [w3, P]), w1),
    offAll + `Bar tips is on from ${wcText(w2)}: to put it back from then, open Bar tips in Tip pots, untick ${who} and save from `
    + `${wcText(w2)} (it is in Bar tips this week, and a save writes only what differs from this week), then tick it again and save from ${wcText(w2)}.`)
})

// Every shape of a pot's On over five weeks, every week of a source's no-pot
// row while that pot is off, and every later change of the source (one or
// two, to the pot, another pot or none): the words are followed with the
// real timeline functions, as the pot editor's saves write them (a tick or
// untick from a week replaces the source's later rows; a tick of a source
// the pot already has, or an untick of one it hasn't, changes nothing, so
// each is checked to be possible), and the source must then feed the pot in
// exactly the weeks from the row to its next change that the pot is on, with
// every other week as before. Words that say nothing can be done must be
// true too.
test('noPotText: following the words gives the source back in every week the pot is on, in every shape', () => {
  const W = ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30']
  const weekOf = new Map(W.map(w => [wcText(w), w]))
  const P = 'pot-p', Q = 'pot-q'
  const WC = '(w\\/c \\d{1,2} [A-Za-z]+ \\d{4})'
  const tick = new RegExp(`^(?:open Bar in Tip pots, )?tick (?:Src|it again) and save from ${WC}$`)
  const untick = new RegExp(`^(?:open Bar in Tip pots, )?untick (?:Src|it) and save from ${WC}(?: \\(it is in Bar this week, and a save writes only what differs from this week\\))?$`)
  const redo = new RegExp(`^make again the later changes (?:its|the first save's) confirm says it replaces(?:, from ${WC} on)?$`)
  const seen = { steps: 0, switchOn: 0, undoFirst: 0, nothing: 0 }
  for (let mask = 0; mask < 64; mask++) {
    let v = (mask & 1) === 1
    const pot = [{ from: '', value: v }]
    W.forEach((w, i) => { if (mask & (2 << i)) { v = !v; pot.push({ from: w, value: v }) } })
    const potOn = w => valueIn(pot, w, true)
    for (const from of W.filter(w => potOn(w) === false)) {
      const after = W.filter(w => w > from)
      const tails = [[]]
      for (const a of after) {
        for (const x of [P, Q]) {
          tails.push([[a, x]])
          for (const b of after.filter(w => w > a)) for (const y of [P, Q, null].filter(y => y !== x)) tails.push([[a, x], [b, y]])
        }
      }
      for (const tail of tails) {
        let id = 0
        const src = [{ from: '', value: P }, { from, value: null }, ...tail.map(([w, value]) => ({ from: w, value }))]
          .map(e => ({ id: 'r' + ++id, ...e }))
        const words = noPotText('Src', 'Bar', pot, src, from)
        const label = `${JSON.stringify(pot)} ${JSON.stringify(src)}: ${words}`
        const next = tail[0]?.[0]
        const inChange = w => w >= from && (next === undefined || w < next)
        const since = pot.filter(e => e.from <= from).at(-1).from
        if (words.includes('undo that switch-off first')) {
          // potSwitchSteps() words that; here only that there is one.
          assert.ok(since !== '', label)
          seen.undoFirst++
          continue
        }
        if (words.includes('nothing to put it back into')) {
          assert.ok(W.every(w => !inChange(w) || !potOn(w)), label)
          seen.nothing++
          continue
        }
        const on = words.match(/To put it back, switch Bar on (?:again )?from (w\/c .+) in Tip pots, then remove this change\.$/)
        if (on) {
          // The pot editor's On from that week, then the Remove: the source
          // back to the pot it fed while that pot is on (offPotsOut()).
          assert.equal(weekOf.get(on[1]), from, label)
          const potAfter = normalise(nextTimeline(pot, { from, value: true, tail: true }).list)
          const onMap = new Map([[P, { list: potAfter, tail: true }]])
          const rest = src.filter(e => !(e.from === from && e.value === null))
          const out = offPotsOut(rest, from, (potId, a, b) => potOffFrom(onMap, potId, a, b))
          for (const w of ['', ...W]) {
            assert.equal(valueIn(out, w, P), inChange(w) ? P : valueIn(src, w, P), `${label} at ${w}`)
            if (inChange(w)) assert.equal(valueIn(potAfter, w, true), true, `${label}: the pot on at ${w}`)
          }
          seen.switchOn++
          continue
        }
        const m = words.match(/: to put it back (?:from then|in those weeks), (.+)\.$/)
        assert.ok(m, label)
        let list = src.map(e => ({ ...e }))
        const live = () => { const n = normalise(list); return n.length ? n[n.length - 1].value : P }
        let replaced = null
        for (const part of m[1].split(', then ')) {
          const t = part.match(tick), u = part.match(untick)
          if (t || u) {
            const week = weekOf.get((t ?? u)[1])
            assert.ok(week, `${label}: ${part}`)
            if (t) assert.notEqual(live(), P, `${label}: ${part} (already ticked)`)
            else assert.equal(live(), P, `${label}: ${part} (not ticked)`)
            const step = nextTimeline(list, { from: week, value: t ? P : null, tail: P })
            replaced ??= step.replaces
            list = step.list
          } else {
            // Each change the first save replaced made again, from the week
            // named on; each one a change from what the source has then.
            const r = part.match(redo)
            assert.ok(r && next !== undefined && replaced?.length, `${label}: ${part}`)
            const start = r[1] ? weekOf.get(r[1]) : replaced[0].from
            assert.ok(start === replaced[0].from || start === replaced[1]?.from, `${label}: ${part}`)
            for (const e of replaced.filter(e => e.from >= start)) {
              assert.ok(!sameValue(live(), e.value), `${label}: making again ${e.from} changes nothing`)
              list = nextTimeline(list, { from: e.from, value: e.value, tail: P }).list
            }
          }
        }
        for (const w of ['', ...W]) {
          const want = inChange(w) ? (potOn(w) ? P : null) : valueIn(src, w, P)
          assert.equal(valueIn(list, w, P), want, `${label} at ${w}`)
        }
        seen.steps++
      }
    }
  }
  // Each kind of words came up.
  for (const [k, n] of Object.entries(seen)) assert.ok(n > 0, k)
})

test('RULE_GROUPS: a person\'s pay type, paid per, rate and own shift rates are one pay, all of them pay rules', async () => {
  assert.deepEqual(RULE_GROUPS.map(g => [g.name, g.rules, g.owner]),
    [['pay', ['staff.pay_type', 'staff.pay_basis', 'staff.default_rate', 'staff.shift_rate'], ['staff_id']]])
  for (const g of RULE_GROUPS) {
    for (const rule of g.rules) {
      assert.ok(RULES[rule], rule)
      assert.ok(PAY_RULES.has(rule), rule + ' moves pay')
      assert.equal(groupOf(rule), g)
      for (const col of g.owner) assert.ok(SUBJECTS[RULES[rule].subject].includes(col), rule + ' has the owner\'s ' + col)
    }
  }
  assert.equal(groupOf('staff.role_id'), null)
  assert.equal(groupOf('staff.pay_method'), null, 'how pay is paid out is not its unit')
  assert.deepEqual(ownerOf(RULE_GROUPS[0], { staff_id: STAFF, shift_id: SHIFT }), { staff_id: STAFF })
  // A person's fields: pay type, paid per, rate, and an own rate for each
  // shift held now (from the database) or with changes (rows), once each.
  const OTHER = '44444444-4444-4444-8444-444444444444'
  const held = async () => [{ shift_id: OTHER }]
  const rows = [row('r1', 'staff.shift_rate', '2026-09-14', 11, { staff_id: STAFF, shift_id: SHIFT }),
    row('r2', 'staff.shift_rate', '2026-09-14', 12, { staff_id: OTHER, shift_id: SHIFT }),
    row('r3', 'staff.shift_rate', '-infinity', 10, { staff_id: STAFF, shift_id: OTHER })]
  assert.deepEqual(await RULE_GROUPS[0].fields(held, 'tenant', { staff_id: STAFF }, rows), [
    { rule: 'staff.pay_type', subj: { staff_id: STAFF } },
    { rule: 'staff.pay_basis', subj: { staff_id: STAFF } },
    { rule: 'staff.default_rate', subj: { staff_id: STAFF } },
    { rule: 'staff.shift_rate', subj: { staff_id: STAFF, shift_id: SHIFT } },
    { rule: 'staff.shift_rate', subj: { staff_id: STAFF, shift_id: OTHER } },
  ])
})

test('noneFrom: the first week a source feeds no pot after a change and fed one before', () => {
  const FLOOR = 'floor', MID = 'mid'
  const before = [{ from: '', value: FLOOR }, { from: '2026-09-14', value: MID }]
  const after = [{ from: '', value: FLOOR }, { from: '2026-09-21', value: null }]
  assert.equal(noneFrom(before, null, after, null, '2026-09-14'), '2026-09-21', 'back to Floor, then no pot')
  assert.equal(noneFrom(before, null, after, null, '2026-09-28'), '2026-09-28', 'read from a later week')
  assert.equal(noneFrom(before, null, before, null, ''), null, 'no change')
  assert.equal(noneFrom([], FLOOR, [{ from: '', value: FLOOR }, { from: '2026-09-14', value: null }], null, '2026-09-07'), '2026-09-14',
    'a field with no rows reads its live value')
  assert.equal(noneFrom([{ from: '', value: null }], null, [], null, ''), null, 'no pot before either')
})

test('changeWeek: the first week from a start two timelines differ in, else null', () => {
  const before = [{ from: '', value: 'A' }, { from: '2026-11-30', value: 'B' }, { from: '2026-12-07', value: 'C' }]
  // Only the week of 7 Dec moves (C back to B): never the start itself.
  const after = [{ from: '', value: 'A' }, { from: '2026-11-30', value: 'B' }]
  assert.equal(changeWeek(before, 'C', after, 'B', '2026-11-30'), '2026-12-07')
  assert.equal(changeWeek(before, 'C', after, 'B', ''), '2026-12-07')
  assert.equal(changeWeek(before, 'C', before, 'C', '2026-11-30'), null, 'the same timeline moves no week')
  // No rows: the live value in every week.
  assert.equal(changeWeek([], 'A', [{ from: '', value: 'A' }, { from: '2026-11-23', value: null }], null, '2026-11-16'), '2026-11-23')
  assert.equal(changeWeek([], 'A', [], 'A', '2026-11-16'), null)
  assert.equal(wcText('2026-12-07'), 'w/c 7 Dec 2026')
})

test('zeroLengthWeek finds a week a shift would have no length', () => {
  const starts = [{ from: '', value: '17:00:00' }, { from: '2026-09-14', value: '18:00:00' }]
  const ends = [{ from: '', value: '23:00:00' }, { from: '2026-09-21', value: '18:00:00' }]
  assert.equal(zeroLengthWeek(starts, [], '18:00:00', '23:00:00', '2026-09-14'), null)
  assert.equal(zeroLengthWeek(starts, ends, '18:00:00', '18:00:00', '2026-09-14'), '2026-09-21')
  assert.equal(zeroLengthWeek(starts, ends, '18:00:00', '18:00:00', '2026-10-05'), '2026-10-05')
  assert.equal(zeroLengthWeek([], [], '11:00:00', '15:00:00', ''), null)
  assert.equal(zeroLengthWeek([], [], '11:00:00', '11:00', ''), '', 'HH:MM and HH:MM:SS compare by minute')
})

test('pickFromWeek: this week by default, a day snaps to its Monday, no later week', () => {
  const thisMonday = '2026-12-07'
  assert.equal(pickFromWeek(undefined, thisMonday), thisMonday)
  assert.equal(pickFromWeek(null, thisMonday), thisMonday)
  assert.equal(pickFromWeek('start', thisMonday), 'start')
  assert.equal(pickFromWeek('2026-12-09', thisMonday), thisMonday, 'a day this week')
  assert.equal(pickFromWeek('2026-12-13', thisMonday), thisMonday, 'Sunday is still this week')
  assert.equal(pickFromWeek('2026-09-16', thisMonday), '2026-09-14')
  assert.equal(pickFromWeek('2026-11-30', thisMonday), '2026-11-30')
  assert.throws(() => pickFromWeek('2026-12-14', thisMonday), e => e.statusCode === 422 && /this week or an earlier one/.test(e.message))
  assert.throws(() => pickFromWeek('2026-13-01', thisMonday), e => e.statusCode === 400)
  assert.throws(() => pickFromWeek('next week', thisMonday), e => e.statusCode === 400)
})

test('each rule checks and tidies its value', () => {
  const ok = (rule, value, want) => assert.deepEqual(RULES[rule].value.parse(value), want, rule + ' ' + JSON.stringify(value))
  const bad = (rule, value) => assert.throws(() => RULES[rule].value.parse(value), undefined, rule + ' refuses ' + JSON.stringify(value))

  ok('tip_round_to', 0.5, 0.5); ok('tip_round_to', '1', 1); ok('tip_round_to', null, null); ok('tip_round_to', 0.104, 0.1); bad('tip_round_to', '')
  bad('tip_round_to', 0); bad('tip_round_to', -1); bad('tip_round_to', 1001)
  ok('tip_round_mode', 'up', 'up'); bad('tip_round_mode', 'sideways'); bad('tip_round_mode', null)

  ok('shift.points', 2, 2); ok('shift.points', '1.257', 1.26); ok('shift.points', 0, 0)
  bad('shift.points', -1); bad('shift.points', 101); bad('shift.points', null); bad('shift.points', ''); bad('shift.points', true)
  ok('shift.start_time', '11:00', '11:00:00'); ok('shift.end_time', '02:30:00', '02:30:00'); ok('shift.end_time', '24:00', '24:00:00')
  bad('shift.start_time', '25:00'); bad('shift.start_time', '11'); bad('shift.end_time', null)
  ok('shift.active', false, false); bad('shift.active', 'no'); bad('shift.active', null)

  ok('role.points_multiplier', 1.5, 1.5); bad('role.points_multiplier', -0.5); bad('role.points_multiplier', null)

  ok('staff.role_id', SHIFT, SHIFT); ok('staff.role_id', null, null); bad('staff.role_id', 'chef')
  ok('staff.pay_type', 'hourly', 'hourly'); bad('staff.pay_type', 'salary')
  ok('staff.pay_basis', 'shift', 'shift'); bad('staff.pay_basis', 'month')
  ok('staff.default_rate', 12.5, 12.5); ok('staff.default_rate', null, null); bad('staff.default_rate', -1)
  ok('staff.pay_method', 'split', 'split'); bad('staff.pay_method', 'cheque')
  ok('staff.bank_amount', '100', 100); ok('staff.bank_amount', null, null); bad('staff.bank_amount', 2_000_000)
  ok('staff.shift_rate', 14, 14); ok('staff.shift_rate', null, null); bad('staff.shift_rate', -2)

  ok('pot.distribution', 'manual', 'manual'); bad('pot.distribution', 'equal')
  ok('pot.surcharges', [{ name: ' Card fees ', pct: '2.5' }, { name: '', pct: 20 }, { name: 'None', pct: 0 }],
    [{ name: 'Card fees', pct: 2.5 }, { name: null, pct: 20 }])
  ok('pot.surcharges', [], [])
  bad('pot.surcharges', [{ name: 'Too much', pct: 101 }]); bad('pot.surcharges', null)
  ok('pot.payout_method', 'bank', 'bank'); bad('pot.payout_method', 'card')
  ok('pot.payout_to', 'people', 'people'); bad('pot.payout_to', 'everyone')
  ok('pot.active', true, true); bad('pot.active', 1)
  ok('source.pot', POT, POT); ok('source.pot', null, null); bad('source.pot', 'bar')
})

test('cleanSurcharges keeps the order and rounds to 2 places', () => {
  assert.deepEqual(cleanSurcharges([{ name: 'Fees', pct: 2.554 }, { pct: 20 }]), [{ name: 'Fees', pct: 2.55 }, { name: null, pct: 20 }])
  assert.deepEqual(cleanSurcharges(null), [])
})
