// Rota rules by week (migration 342): the pure parts of services/rotaRules.js,
// with no database. timelines(), valueAt(), valueBefore(), normalise(),
// nextTimeline(), sameTimeline(), withoutPot() with potOffFrom() and
// offPotsOut(), tookOf() / tookTimeline() / sameTook() / restoreFrom(),
// noneFrom(), changeWeek(), zeroLengthWeek(), pickFromWeek(), wcText(),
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
  potOffFrom, offPotsOut, RULE_GROUPS, groupOf, ownerOf, noneFrom, changeWeek, wcText, tookOf, tookTimeline, sameTook,
  restoreFrom,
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

test('tookOf: a source\'s timeline from a week on as a switch-off records it, compared from that week only', () => {
  const BAR = POT, FLOOR = '44444444-4444-4444-8444-444444444444'
  const [w1, w2, w3] = ['2026-11-23', '2026-11-30', '2026-12-07']
  // No rows: the live value in every week.
  assert.deepEqual(tookOf([], BAR, w2), [{ from_week: null, value: BAR }])
  // The value just before the week, then each row from it on.
  const moved = [{ id: 'a', from: '', value: FLOOR }, { id: 'b', from: w2, value: BAR }, { id: 'c', from: w3, value: null }]
  assert.deepEqual(tookOf(moved, null, w2), [{ from_week: null, value: FLOOR }, { from_week: w2, value: BAR }, { from_week: w3, value: null }])
  assert.deepEqual(tookOf(moved, null, w3), [{ from_week: null, value: BAR }, { from_week: w3, value: null }])
  assert.deepEqual(tookTimeline(tookOf(moved, null, w2)), [{ from: '', value: FLOOR }, { from: w2, value: BAR }, { from: w3, value: null }])
  assert.deepEqual(tookTimeline(null), [])
  // The same weeks from w2 on, however the rows are cut: the same.
  assert.ok(sameTook([{ from_week: null, value: FLOOR }, { from_week: w2, value: BAR }], [{ from_week: null, value: BAR }], w2))
  assert.ok(sameTook([{ from_week: null, value: BAR }], [{ from_week: null, value: BAR }, { from_week: w3, value: BAR }], w2))
  // What the weeks before w2 have isn't compared.
  assert.ok(sameTook(tookOf([{ id: 'a', from: '', value: BAR }, { id: 'b', from: w1, value: FLOOR }, { id: 'c', from: w2, value: null }], null, w2),
    tookOf([{ id: 'a', from: '', value: BAR }, { id: 'c', from: w2, value: null }], null, w2)))
  // A week from w2 on that differs: changed.
  assert.ok(!sameTook([{ from_week: null, value: FLOOR }], [{ from_week: null, value: FLOOR }, { from_week: w3, value: null }], w2))
  assert.ok(!sameTook([{ from_week: null, value: FLOOR }], [{ from_week: null, value: BAR }], w2))

  // restoreFrom: the weeks before as they are, the took list from the week on.
  const took = tookOf(moved, null, w2)
  assert.deepEqual(restoreFrom([{ id: 'a', from: '', value: FLOOR }], took, w2),
    [{ id: 'a', from: '', value: FLOOR }, { from: w2, value: BAR }, { from: w3, value: null }])
  // A value at the week equal to the one before it merges into it (the earlier row kept).
  assert.deepEqual(restoreFrom([{ id: 'a', from: '', value: BAR }, { id: 'b', from: w2, value: null }], [{ from_week: null, value: BAR }], w2),
    [{ id: 'a', from: '', value: BAR }])
  assert.deepEqual(restoreFrom([{ id: 'a', from: '', value: FLOOR }, { id: 'b', from: w1, value: null }], took, w2),
    [{ id: 'a', from: '', value: FLOOR }, { id: 'b', from: w1, value: null }, { from: w2, value: BAR }, { from: w3, value: null }])
  // Each value put back mapped (a pot deleted since: no pot).
  assert.deepEqual(restoreFrom([{ from: '', value: FLOOR }], took, w2, v => (v === BAR ? null : v)), [{ from: '', value: FLOOR }, { from: w2, value: null }])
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
