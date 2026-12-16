import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildPlan, cashTendered, planHash, tipOn } from '../lib/plan.mjs'
import { dishesOf, loadScenario, scenarioProblems } from '../lib/scenario.mjs'
import { fromMins, makeServiceClock, serviceDate, slotFloor, toMins, tradingDayWarning } from '../lib/clock.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const small = loadScenario(path.join(here, '..', 'scenarios', 's1-small.json'))
const busy = loadScenario(path.join(here, '..', 'scenarios', 's1-busy.json'))

test('the same scenario and seed give the same plan and hash', () => {
  const a = buildPlan(small, '42'), b = buildPlan(small, '42')
  assert.deepEqual(a, b)
  assert.equal(planHash(a), planHash(b))
  assert.equal(planHash(a), '4a3f0097be87d860', 'a change to the plan for seed 42 must be on purpose')
  assert.notEqual(planHash(buildPlan(small, '43')), planHash(a))
})

test('the plan has the scenario\'s numbers', () => {
  for (const s of [small, busy]) {
    const p = buildPlan(s, 'counts')
    assert.equal(p.guests.length, s.guests.widget)
    assert.equal(p.guests.filter(g => g.kind === 'leave').length, s.guests.leave)
    assert.equal(p.guests.filter(g => g.kind === 'no_show').length, s.guests.no_show)
    assert.equal(p.walkIns.length, s.guests.walk_ins)
    assert.equal(p.counter.length, s.guests.counter)
  }
})

test('every stay fits inside its booking, and times inside the service', () => {
  const s = busy
  const opens = toMins(s.service.opens), closes = toMins(s.service.closes), last = toMins(s.service.last_seating)
  for (const seed of ['1', '2', '3', '42', 'busy']) {
    const p = buildPlan(s, seed)
    for (const g of [...p.guests, ...p.walkIns]) {
      const stay = g.dwell.order + g.dwell.eat + (g.rounds[1] ? g.dwell.dessert_eat : 0) + g.dwell.pay
      assert.ok(stay + 10 <= s.service.table_mins, `${g.name} stays ${stay} minutes`)
      assert.ok(g.covers >= 1 && g.covers <= s.rules.max_covers)
      assert.equal(g.cook.length, g.rounds.length)
      assert.equal(g.kitchen.length, g.rounds.length)
      for (const k of g.kitchen) assert.ok(['items', 'bump'].includes(k))
      for (const c of g.cook) assert.ok(c >= s.dwell.cook[0] && c <= s.dwell.cook[1])
    }
    for (const g of p.guests) assert.ok(g.wish >= opens && g.wish <= last)
    for (const w of p.walkIns) {
      assert.ok(w.at >= opens && w.at <= last)
      assert.equal(w.rounds.length, 1, 'walk-ins have no dessert round in S1')
      assert.ok(slotFloor(w.at, s.service.slot_mins) + s.service.table_mins >= w.at + w.dwell.order + w.dwell.eat + w.dwell.pay + 10)
    }
    for (const o of p.counter) assert.ok(o.at >= opens && o.at <= closes - 30)
  }
})

test('dishes are the scenario\'s; desserts only in the second round; tips only on cards', () => {
  const names = new Set(dishesOf(small).map(d => d.name))
  const desserts = new Set(dishesOf(small).filter(d => d.dessert).map(d => d.name))
  const p = buildPlan(small, '42')
  let paths = new Set()
  for (const g of [...p.guests, ...p.walkIns]) {
    for (const line of g.rounds.flat()) assert.ok(names.has(line.dish) && line.qty >= 1)
    for (const line of g.rounds[0]) assert.ok(!desserts.has(line.dish))
    if (g.rounds[1]) for (const line of g.rounds[1]) assert.ok(desserts.has(line.dish))
    if (g.tender === 'cash') assert.equal(g.tip_pct, 0)
    g.kitchen.forEach(k => paths.add(k))
  }
  assert.deepEqual([...paths].sort(), ['bump', 'items'], 'both ways of finishing a round are planned')
  assert.ok(p.guests.some(g => g.rounds.length === 2), 'some tables have a dessert round')
})

test('tips, cash handed over and clock arithmetic', () => {
  assert.equal(tipOn(4250, 10), 425)
  assert.equal(tipOn(4255, 12.5), 532)
  assert.equal(tipOn(4250, 0), 0)
  assert.equal(cashTendered(450), 500)
  assert.equal(cashTendered(500), 500)
  assert.equal(cashTendered(1999), 2000)
  assert.equal(cashTendered(7310), 10000)
  assert.equal(toMins('17:30'), 1050)
  assert.equal(fromMins(1050), '17:30')
  assert.equal(slotFloor(1064, 15), 1050)
  const c = makeServiceClock({ opens: '17:30', closes: '22:00', realMinutes: 5, start: 1_000_000 })
  assert.equal(c.speed, 54)
  assert.equal(c.realAt(1050), 1_000_000)
  assert.equal(c.realAt(1050 + 54), 1_000_000 + 60_000)
  assert.equal(c.minuteAt(1_000_000 + 60_000), 1104)
  assert.equal(c.realMs(54), 60_000)
})

test('the service date is the venue\'s next open day; the early-hours warning', () => {
  // 23:30 UTC on 16 Dec is 23:30 in London: tomorrow is the 17th.
  assert.equal(serviceDate(new Date('2026-12-16T23:30:00Z'), 'Europe/London'), '2026-12-17')
  // 23:30 UTC is already the 17th in Paris.
  assert.equal(serviceDate(new Date('2026-12-16T23:30:00Z'), 'Europe/Paris'), '2026-12-18')
  // Open Fridays only (ISO 5): from Wednesday 16 Dec, Friday 18 Dec.
  assert.equal(serviceDate(new Date('2026-12-16T12:00:00Z'), 'Europe/London', [5]), '2026-12-18')
  assert.match(tradingDayWarning(new Date('2026-12-16T02:00:00Z'), 'Europe/London'), /2026-12-15's trading day/)
  assert.equal(tradingDayWarning(new Date('2026-12-16T12:00:00Z'), 'Europe/London'), null)
})

test('a scenario whose longest stay overruns a booking is refused', () => {
  const bad = structuredClone(small)
  bad.dwell.eat = [60, 80]
  assert.ok(scenarioProblems(bad).some(p => p.includes('longest stay')))
  assert.deepEqual(scenarioProblems(small), [])
  assert.deepEqual(scenarioProblems(busy), [])
})
