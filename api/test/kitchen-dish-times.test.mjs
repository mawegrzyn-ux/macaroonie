// Kitchen dish times (migration 322): a row per dish per station in
// kds_dish_times, written by the Postgres store whenever the sequencer saves a
// kitchen order (dishTimes(), shared/pos/kitchenTimes.js). Through the real
// routes: a till check sent, stations bumping, a dish marked done on its own,
// a recall, a remake, a void, a Sleeper on the way, a meal deal from online
// ordering, an online order set ready from the office, a till meal deal with
// over 60 parts; the rows match flowTimes(); a row the table refuses never
// refuses the kitchen (keepDishTimes()); the report subject's figures match
// the rows (dishes finished elsewhere left out of the times) and its starter
// runs for a role with only till reports; another group sees none; the
// learned prep times' query and the foreign keys' deletes read their indexes;
// the backfill fills orders kept before, once, and passes over a venue an
// event saved while it waited.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { linkDevice } from './support/devices.mjs'
import { runner, rowsOf, measures } from './support/reports.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { sequencer } from '../src/services/posSvc.js'
import { loadKitchenConfig, backfillDishTimes, keepDishTimes, dishTimesClock, DISH_TIMES_V } from '../src/services/kitchenSvc.js'
import { starterByKey } from '../src/reports/starters/index.js'
import { withTenant } from '../src/config/db.js'
import { ulid } from '../../shared/pos/ids.js'
import { flowTimes } from '../../shared/pos/kitchen.js'
import { dishTimes, dishTimeKey, ELSEWHERE_HOWS } from '../../shared/pos/kitchenTimes.js'
import { businessDate } from '../../shared/pos/reports.js'

let ids, owner, V, VB, d0, d1, grill, fryer, pass, nap, main, late, till, screen, staffId, clock

async function device(d, method, url, body) {
  const app = await getApp()
  const res = await app.inject({
    method, url,
    headers: {
      authorization: `Device ${d.device_id}.${d.secret}`,
      [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    payload: body !== undefined ? JSON.stringify(body) : undefined,
  })
  let json = null
  try { json = res.json() } catch { json = null }
  return { status: res.statusCode, json, body: res.body }
}
const ev = (type, payload, extra = {}) => ({ id: ulid(), type, payload, client_at: new Date().toISOString(), staff_id: staffId, ...extra })
async function send(events) {
  const r = await device(till, 'POST', '/pos-api/events', { events })
  assert.equal(r.status, 200, r.body)
  for (const x of r.json.results) assert.ok(x.ok, JSON.stringify(x))
  return r.json.results
}
async function tap(type, payload) {
  const r = await device(screen, 'POST', '/pos-api/events', { events: [{ id: ulid(), type, payload, client_at: new Date().toISOString() }] })
  assert.equal(r.status, 200, r.body)
  assert.ok(r.json.results[0].ok, type + ': ' + JSON.stringify(r.json.results[0]))
}
const line = dish => ({ id: ulid(), item_id: dish.id, section_id: dish.section_id, name: dish.name, qty: 1, unit_price: 900, modifiers: [], vat_rate: 20 })

/** A till check with these dishes, sent to the kitchen: { check, lines } (the kitchen order's id is the check's). */
async function sendCheck(dishes) {
  const check = ulid()
  const lines = dishes.map(line)
  await send([
    ev('check.opened', { mode: 'tab', tab_name: 'Zdt ' + check.slice(-4), number: Math.floor(Math.random() * 9000) + 1 }, { check_id: check }),
    ...lines.map(l => ev('line.added', { line: l }, { check_id: check })),
    ev('lines.sent', { send_id: ulid(), line_ids: lines.map(l => l.id), held_course_ids: [] }, { check_id: check }),
  ])
  return { check, lines }
}
const bump = (orderId, station) => tap('kitchen.bumped', { order_id: orderId, station_id: station.id })
const rowsFor = orderId => sql`SELECT *, trading_day::text AS trading_day, qty::float8 AS qty FROM kds_dish_times WHERE tenant_id = ${ids.a} AND kitchen_order_id = ${orderId} ORDER BY station_name, item_key, part_index NULLS FIRST`
const stored = async orderId => (await sql`SELECT state, dish_times_v FROM kds_orders WHERE tenant_id = ${ids.a} AND id = ${orderId}`)[0]
const at = (rows, itemKey, station, part = null) => rows.find(r => r.item_key === itemKey && r.station_id === station.id && (r.part_index ?? null) === part)
const iso = v => (v ? new Date(v).toISOString() : null)

/** Every row of an order is the dish's own flowTimes() at its station, kept as the store keeps it. */
async function matchesFlowTimes(orderId) {
  const rows = await rowsFor(orderId)
  const { state } = await stored(orderId)
  const cfg = await loadKitchenConfig(sql, ids.a, V)
  const [v] = await sql`SELECT v.timezone, s.day_starts_at FROM venues v JOIN pos_settings s ON s.venue_id = v.id WHERE v.id = ${V}`
  for (const r of rows) {
    const item = state.items.find(i => i.id === r.item_key)
    const f = flowTimes(item, cfg, new Date().toISOString())
    assert.equal(iso(r.reached_at), f.arrived(r.station_id), r.station_name + ' ' + r.item_name + ': reached by the one rule')
    assert.equal(iso(r.done_at), item.done[r.station_id])
    assert.equal(r.seconds_at_station, Math.max(0, Math.round((Date.parse(item.done[r.station_id]) - Date.parse(f.arrived(r.station_id))) / 1000)))
    assert.equal(r.trading_day, businessDate(f.arrived(r.station_id), v.timezone || 'Europe/London', v.day_starts_at), 'the venue\'s trading day of reaching the station, not midnight\'s')
    assert.equal(r.venue_id, V)
  }
  return rows
}

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  const other = await fillTenant(B.owner, ids.b, { mark: 'Yyd', slug: 'yyd' })
  assert.deepEqual(other.failed, [], 'fixtures B')
  owner = as(A.owner, ids.a)
  V = filled.ids.venue
  VB = other.ids.venue
  const menu = await ok(owner.get('/api/menus/' + filled.ids.menu))
  const dishes = menu.sections.flatMap(s => s.items.map(i => ({ ...i, section_id: s.id }))).filter(i => i.kind !== 'combo')
  ;[d0, d1] = dishes
  assert.ok(d0 && d1, 'two dishes in the fixtures\' menu')
  grill = await ok(owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Zdt Grill', kind: 'prep' }))
  fryer = await ok(owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Zdt Fryer', kind: 'prep' }))
  pass = await ok(owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Zdt Pass', kind: 'expo' }))
  nap = await ok(owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Zdt Wait', kind: 'sleeper', settings: { delay_mins: 1 } }))
  const setup = await ok(owner.get(`/api/pos/venues/${V}/setup`))
  main = setup.kds_flows.find(f => f.name === 'Main flow')
  await ok(owner.put(`/api/pos/kds-flows/${main.id}`, {
    links: [
      { from: null, to: grill.id, targets: [{ kind: 'item', id: d0.id }] },
      { from: null, to: fryer.id, targets: [{ kind: 'item', id: d1.id }] },
      { from: grill.id, to: pass.id, targets: [] },
      { from: fryer.id, to: pass.id, targets: [] },
    ],
    layout: {},
  }))
  // A second flow: every dish waits at the Sleeper, then the pass.
  late = await ok(owner.post(`/api/pos/venues/${V}/kds-flows`, { name: 'Zdt Late' }))
  await ok(owner.put(`/api/pos/kds-flows/${late.id}`, { links: [{ from: null, to: nap.id, targets: [] }, { from: nap.id, to: pass.id, targets: [] }], layout: {} }))
  await ok(owner.put(`/api/pos/venues/${V}/kds-flows/active`, { flow_id: main.id }))
  staffId = filled.ids.staff
  const role = await ok(owner.post('/api/pos/roles', { name: 'Zdt Server', permissions: { void: true } }))
  await ok(owner.put(`/api/pos/venues/${V}/staff/${staffId}/pos`, { pos_role_id: role.id, pin: '3691' }))
  till = await linkDevice(owner, V, { kind: 'terminal', name: 'Zdt Till' })
  screen = await linkDevice(owner, V, { kind: 'kds', name: 'Zdt Screen', settings: {} })
})
after(closeApp)

test('a till check: a row per dish per station, timed by flowTimes(), each finished its own way', async () => {
  const { check, lines: [a, b, c] } = await sendCheck([d0, d1, d0])
  assert.equal((await rowsFor(check)).length, 0, 'nothing done yet')
  assert.equal((await stored(check)).dish_times_v, DISH_TIMES_V)
  // The fryer marks its one dish done; the grill bumps both of its own; the pass the lot.
  await tap('kitchen.item_done', { order_id: check, station_id: fryer.id, item_id: b.id, done: true })
  await bump(check, grill)
  await bump(check, pass)
  const rows = await matchesFlowTimes(check)
  assert.equal(rows.length, 6, 'two at the grill, one at the fryer, three at the pass')
  assert.equal(at(rows, b.id, fryer).how, 'tapped')
  assert.deepEqual([at(rows, a.id, grill).how, at(rows, c.id, grill).how], ['with_ticket', 'with_ticket'])
  assert.ok(rows.filter(r => r.station_id === pass.id).every(r => r.how === 'with_ticket'))
  const g = at(rows, a.id, grill)
  assert.deepEqual([g.order_source, g.item_id, g.section_id, g.station_name, g.station_kind, g.voided, g.remade, g.recalled, g.asleep_seconds],
    ['till', d0.id, d0.section_id, 'Zdt Grill', 'prep', false, 0, 0, 0])
  assert.ok(Number.isInteger(g.hour) && g.hour >= 0 && g.hour <= 23)

  // Bumped alone: a check with one dish for the grill.
  const one = await sendCheck([d0])
  await bump(one.check, grill)
  assert.equal(at(await matchesFlowTimes(one.check), one.lines[0].id, grill).how, 'alone')
})

test('a recall and a remake rewrite the rows: one row a passage, counted where it happened', async () => {
  const { check, lines: [a] } = await sendCheck([d0])
  await bump(check, grill)
  await tap('kitchen.recalled', { order_id: check, station_id: grill.id })
  assert.equal((await rowsFor(check)).length, 0, 'brought back: not done at the grill any more')
  await bump(check, grill)
  let rows = await matchesFlowTimes(check)
  assert.deepEqual([rows.length, at(rows, a.id, grill).recalled, at(rows, a.id, grill).how], [1, 1, 'alone'])
  await bump(check, pass)
  await tap('kitchen.remake', { order_id: check, station_id: pass.id, item_id: a.id, reason: 'Zdt cold' })
  // The screen says only which ticket and line: which dish and how many are kept from the ticket (usage takes it off again).
  const [again] = await sql`SELECT line_id, dish_id, qty::float8 AS qty FROM kds_log WHERE tenant_id = ${ids.a} AND kitchen_order_id = ${check} AND kind = 'remake'`
  assert.deepEqual([again.line_id, again.dish_id, again.qty], [a.id, (await stored(check)).state.items.find(i => i.id === a.id).item_id, 1])
  assert.equal((await rowsFor(check)).length, 0, 'made again from the start of its way')
  await bump(check, grill)
  await bump(check, pass)
  rows = await matchesFlowTimes(check)
  assert.equal(rows.length, 2)
  assert.equal(at(rows, a.id, pass).remade, 1, 'the pass asked for it')
  assert.equal(at(rows, a.id, grill).remade, 0)
  const { state } = await stored(check)
  assert.equal(iso(at(rows, a.id, grill).reached_at), state.items[0].since, 'the grill\'s time runs from the remake')
})

test('a dish voided after the grill did it keeps its row, marked voided', async () => {
  const { check, lines: [a, b] } = await sendCheck([d0, d1])
  await bump(check, grill)
  await send([ev('line.voided', { line_id: a.id, reason: 'Zdt guest left' }, { check_id: check })])
  const rows = await matchesFlowTimes(check)
  assert.equal(rows.length, 1, 'the fries were never done anywhere')
  assert.equal(at(rows, a.id, grill).voided, true)
  assert.ok(at(rows, a.id, grill).voided_at)
  assert.equal(rows.some(r => r.item_key === b.id), false)
})

test('a Sleeper on the way: what it held the dish for is kept, never in the time at the station', async () => {
  await ok(owner.put(`/api/pos/venues/${V}/kds-flows/active`, { flow_id: late.id }))
  try {
    const { check, lines: [a] } = await sendCheck([d0])
    const { state } = await stored(check)
    const sent = Date.parse(state.items[0].sent_at)
    // The pass bumps 90 seconds after the dish was sent: the Sleeper let it go at 60.
    clock = new Date(sent + 90_000)
    const r = await sequencer(ids.a, V).submit({ id: ulid(), venue_id: V, device_id: screen.device_id, staff_id: null, type: 'kitchen.bumped', payload: { order_id: check, station_id: pass.id }, client_at: clock.toISOString() }, { now: clock })
    assert.ok(r.ok, r.error)
    const rows = await rowsFor(check)
    assert.equal(rows.length, 1, 'no row for the Sleeper itself')
    const p = at(rows, a.id, pass)
    assert.equal(p.asleep_seconds, 60)
    assert.equal(p.seconds_at_station, 30, 'from the Sleeper letting it go to the bump')
    assert.equal(iso(p.reached_at), new Date(sent + 60_000).toISOString())
  } finally {
    await ok(owner.put(`/api/pos/venues/${V}/kds-flows/active`, { flow_id: main.id }))
  }
})

test('a meal deal from online ordering: a row per part where its parts are made apart, one at the pass', async () => {
  const orderId = crypto.randomUUID()
  const id = 'web-' + orderId
  const r = await sequencer(ids.a, V).submit({
    id: ulid(), venue_id: V, device_id: null, staff_id: null, type: 'kitchen.order_in', client_at: new Date().toISOString(),
    payload: { order: { id, order_id: orderId, number: '9301', items: [{
      id: 'zdt-meal', item_id: null, section_id: d0.section_id, name: 'Zdt meal', qty: 2,
      parts: [{ item_id: d0.id, section_id: d0.section_id, name: d0.name }, { item_id: d1.id, section_id: d1.section_id, name: d1.name }],
    }] } },
  })
  assert.ok(r.ok, r.error)
  await bump(id, grill)
  await bump(id, fryer)
  await bump(id, pass)
  const rows = await matchesFlowTimes(id)
  assert.equal(rows.length, 3)
  const g = at(rows, 'zdt-meal', grill, 0)
  assert.deepEqual([g.item_id, g.item_name, g.meal_name, g.qty, g.how, g.order_source], [d0.id, d0.name, 'Zdt meal', 2, 'alone', 'online'])
  assert.equal(at(rows, 'zdt-meal', fryer, 1).item_id, d1.id)
  const p = at(rows, 'zdt-meal', pass)
  assert.deepEqual([p.item_name, p.part_index, p.meal_name], ['Zdt meal', null, null])
})

test('an online order set ready from the office: its dishes were finished elsewhere, not by the stations', async () => {
  const orderId = crypto.randomUUID()
  const id = 'web-' + orderId
  const order = { id, order_id: orderId, number: '9302', items: [{ id: 'zdt-ready', item_id: d0.id, section_id: d0.section_id, name: d0.name, qty: 1 }] }
  const seq = sequencer(ids.a, V)
  const r = await seq.submit({ id: ulid(), venue_id: V, device_id: null, staff_id: null, type: 'kitchen.order_in', client_at: new Date().toISOString(), payload: { order } })
  assert.ok(r.ok, r.error)
  const ready = await sequencer(ids.a, V).submit({ id: ulid(), venue_id: V, device_id: null, staff_id: null, type: 'kitchen.order_status', client_at: new Date().toISOString(), payload: { order_id: id, status: 'ready' } })
  assert.ok(ready.ok, ready.error)
  const rows = await matchesFlowTimes(id)
  assert.deepEqual(rows.map(x => [x.station_name, x.how]), [['Zdt Grill', 'order_ready'], ['Zdt Pass', 'order_ready']])
})

test('a till meal deal with more parts than an online one may have: its rows are kept and the fryer bumps', async () => {
  const check = ulid()
  const deal = { ...line(d0), combo: [d0, ...Array.from({ length: 60 }, () => d1)].map(d => ({ name: d.name, item_id: d.id, section_id: d.section_id, upcharge: 0 })) }
  await send([
    ev('check.opened', { mode: 'tab', tab_name: 'Zdt deal', number: 9303 }, { check_id: check }),
    ev('line.added', { line: deal }, { check_id: check }),
    ev('lines.sent', { send_id: ulid(), line_ids: [deal.id], held_course_ids: [] }, { check_id: check }),
  ])
  await bump(check, grill)
  await bump(check, fryer)
  const { state } = await stored(check)
  assert.ok(state.items[0].done[fryer.id], 'the fryer\'s bump went through')
  const rows = await rowsFor(check)
  const fried = rows.filter(r => r.station_id === fryer.id)
  assert.equal(fried.length, 60)
  assert.equal(Math.max(...fried.map(r => r.part_index)), 60)
  assert.equal(fried.reduce((n, r) => n + r.remade + r.recalled, 0), 0)
})

test('dish times that can\'t be written never refuse the kitchen: logged, and left to the backfill', async () => {
  const one = await sendCheck([d0])
  await bump(one.check, grill)
  const { state } = await stored(one.check)
  const kept = await rowsFor(one.check)
  assert.equal(kept.length, 1)
  // A station the table doesn't know (its foreign key refuses the row).
  const ghost = crypto.randomUUID()
  const o = JSON.parse(JSON.stringify(state).replaceAll(grill.id, ghost))
  const cfg = { ...(await loadKitchenConfig(sql, ids.a, V)) }
  cfg.stations = { ...cfg.stations, [ghost]: { ...cfg.stations[grill.id], id: ghost } }
  const after = await withTenant(ids.a, async tx => {
    const n = await keepDishTimes(tx, ids.a, V, { [o.id]: o }, { cfg, ...(await dishTimesClock(tx, ids.a, V)), at: new Date().toISOString() })
    const [{ dish_times_v }] = await tx`SELECT dish_times_v FROM kds_orders WHERE tenant_id = ${ids.a} AND id = ${o.id}`
    return { n, dish_times_v }
  })
  assert.deepEqual(after, { n: 0, dish_times_v: 0 }, 'the transaction goes on; the backfill writes the order again')
  assert.equal((await rowsFor(one.check)).length, 1, 'its rows as they were')
  await sql`UPDATE kds_orders SET dish_times_v = ${DISH_TIMES_V} WHERE tenant_id = ${ids.a} AND id = ${one.check}`
})

test('the report subject\'s figures are the rows\'; the starter runs for till reports alone; another group sees none', async () => {
  const all = await sql`SELECT *, trading_day::text AS trading_day FROM kds_dish_times WHERE tenant_id = ${ids.a} AND venue_id = ${V}`
  const live = all.filter(r => !r.voided)
  const days = all.map(r => r.trading_day).sort()
  const period = { field: 'date', op: 'in_period', value: { from: days[0], to: days[days.length - 1] } }
  const run = runner(ids.a)
  const res = await run({
    subject: 'kitchen.dish_times', rows: ['station_name'],
    values: measures(['lines', 'average_time', 'median_time', 'longest_time', 'on_time_count', 'voided_dishes', 'own_dishes', 'remakes', 'brought_back', 'finished_elsewhere']),
    filters: [period, { field: 'venue', op: 'in', value: [V] }],
  })
  const median = list => {
    const s = [...list].sort((x, y) => x - y)
    const m = (s.length - 1) / 2
    return (s[Math.floor(m)] + s[Math.ceil(m)]) / 2
  }
  for (const st of [grill, fryer, pass]) {
    const mine = live.filter(r => r.station_id === st.id)
    // The times are the station's own: dishes another station or the office finished are left out.
    const here = mine.filter(r => !ELSEWHERE_HOWS.includes(r.how))
    const got = rowsOf(res).find(x => x.station_name === st.name)
    const secs = here.map(r => r.seconds_at_station)
    assert.equal(got.lines, here.length, st.name)
    assert.equal(got.finished_elsewhere, mine.length - here.length)
    assert.ok(Math.abs(got.average_time - secs.reduce((x, y) => x + y, 0) / secs.length) < 0.01)
    assert.equal(got.median_time, median(secs))
    assert.equal(got.longest_time, Math.max(...secs))
    assert.equal(got.on_time_count, here.filter(r => r.seconds_at_station <= 8 * 60).length)
    assert.equal(got.own_dishes, mine.filter(r => ['tapped', 'alone'].includes(r.how)).length)
    assert.equal(got.voided_dishes, all.filter(r => r.station_id === st.id && r.voided).length)
    assert.equal(got.remakes, mine.reduce((x, r) => x + r.remade, 0))
    assert.equal(got.brought_back, mine.reduce((x, r) => x + r.recalled, 0))
  }
  assert.equal(rowsOf(res).find(x => x.station_name === 'Zdt Grill').voided_dishes, 1)
  assert.ok(rowsOf(res).find(x => x.station_name === 'Zdt Grill').finished_elsewhere >= 1, 'the order set ready from the office')

  // The starter, as someone who may only see till reports.
  const s = starterByKey('kitchen_dish_times')
  const started = await run(s.spec, { period: { from: days[0], to: days[days.length - 1] } }, { levels: { pos_reports: 'view' } })
  const passRow = rowsOf(started).find(x => x.station_name === 'Zdt Pass' && x.dish === d0.name)
  assert.ok(passRow, 'grouped by station, then dish')
  assert.equal(passRow.lines, live.filter(r => r.station_id === pass.id && r.item_name === d0.name && !ELSEWHERE_HOWS.includes(r.how)).length)

  // Another group: none of these rows, by the report or by the table itself.
  const theirs = await runner(ids.b)({ subject: 'kitchen.dish_times', kind: 'list', rows: ['station_name', 'dish'], filters: [period] })
  assert.ok(!theirs.rows.some(r => r.cells.some(c => typeof c === 'string' && c.startsWith('Zdt'))), 'none of group A\'s dishes')
  const seen = await withTenant(ids.b, tx => tx`SELECT tenant_id FROM kds_dish_times`)
  assert.ok(seen.length >= 1, 'group B has its own (its fixtures\' bumped order)')
  assert.ok(seen.every(r => r.tenant_id === ids.b), 'row-level security keeps A\'s out')
  assert.equal((await withTenant(ids.b, tx => tx`SELECT count(*)::int AS n FROM kds_dish_times WHERE venue_id = ${V}`))[0].n, 0)
  assert.ok((await sql`SELECT count(*)::int AS n FROM kds_dish_times WHERE tenant_id = ${ids.b} AND venue_id = ${VB}`)[0].n >= 1)
})

test('learned prep times: the median of a dish\'s own times at a station reads its index', async () => {
  const learned = await withTenant(ids.a, async tx => {
    await tx`SET LOCAL enable_seqscan = off`
    const q = (explain) => tx.unsafe((explain ? 'EXPLAIN ' : '') + `
      SELECT station_id, item_id, count(*)::int AS n,
             percentile_cont(0.5) WITHIN GROUP (ORDER BY seconds_at_station) AS median_secs
        FROM kds_dish_times
       WHERE tenant_id = $1 AND venue_id = $2 AND trading_day >= $3::date
         AND how IN ('tapped', 'alone') AND NOT voided
       GROUP BY station_id, item_id`, [ids.a, V, '2026-01-01'])
    const plan = (await q(true)).map(r => r['QUERY PLAN']).join('\n')
    return { plan, rows: await q(false) }
  })
  assert.match(learned.plan, /kds_dish_times_own/, learned.plan)
  // The foreign keys' own deletes (a station deleted, an order's cascade) name only their column.
  const fk = await withTenant(ids.a, async tx => {
    await tx`SET LOCAL enable_seqscan = off`
    const plan = async q => (await tx.unsafe('EXPLAIN ' + q, [crypto.randomUUID()])).map(r => r['QUERY PLAN']).join('\n')
    return {
      station: await plan('UPDATE kds_dish_times SET station_id = NULL WHERE station_id = $1'),
      order: await plan('DELETE FROM kds_dish_times WHERE kitchen_order_id = $1::text'),
    }
  })
  assert.match(fk.station, /kds_dish_times_station/, fk.station)
  assert.match(fk.order, /kds_dish_times_order/, fk.order)
  const own = await sql`SELECT station_id, item_id, seconds_at_station FROM kds_dish_times WHERE tenant_id = ${ids.a} AND venue_id = ${V} AND how IN ('tapped', 'alone') AND NOT voided`
  const grillD0 = learned.rows.find(r => r.station_id === grill.id && r.item_id === d0.id)
  assert.equal(grillD0.n, own.filter(r => r.station_id === grill.id && r.item_id === d0.id).length)
  assert.ok(grillD0.n >= 2, 'the dish bumped alone, and the meal deal\'s part')
})

test('the backfill fills kitchen orders kept before, once, with the rows the store writes', async () => {
  const orders = await sql`SELECT id FROM kds_orders WHERE tenant_id = ${ids.a} AND venue_id = ${V}`
  const before = await sql`SELECT * FROM kds_dish_times WHERE tenant_id = ${ids.a} AND venue_id = ${V}`
  assert.ok(before.length >= 10)
  const plain = r => ({ key: dishTimeKey(r), how: r.how, reached: iso(r.reached_at), done: iso(r.done_at), secs: r.seconds_at_station, asleep: r.asleep_seconds, remade: r.remade, recalled: r.recalled, voided: r.voided, day: String(r.trading_day) })
  // As if kept before migration 322: no rows, no version.
  await sql`DELETE FROM kds_dish_times WHERE tenant_id = ${ids.a} AND venue_id = ${V}`
  await sql`UPDATE kds_orders SET dish_times_v = 0 WHERE tenant_id = ${ids.a} AND venue_id = ${V}`
  const warned = []
  const n = await backfillDishTimes({ info() {}, warn: (...x) => warned.push(x) }, { batch: 3 })
  assert.ok(n >= orders.length, 'every order of the venue (and any other kept before)')
  assert.deepEqual(warned, [])
  const after = await sql`SELECT * FROM kds_dish_times WHERE tenant_id = ${ids.a} AND venue_id = ${V}`
  const sortBy = list => list.map(plain).sort((x, y) => x.key.localeCompare(y.key))
  // The Sleeper's row was written at its own moment; the backfill's clock is now: same times.
  assert.deepEqual(sortBy(after), sortBy(before))
  assert.equal((await sql`SELECT count(*)::int AS n FROM kds_orders WHERE dish_times_v < ${DISH_TIMES_V}`)[0].n, 0)
  assert.equal(await backfillDishTimes({ info() {}, warn() {} }), 0, 'nothing left: a second run does nothing')
  // The shared rule over the stored order gives the stored rows.
  const { state } = await stored(orders[0].id)
  const cfg = await loadKitchenConfig(sql, ids.a, V)
  assert.equal(dishTimes(state, cfg, new Date().toISOString()).length, after.filter(r => r.kitchen_order_id === orders[0].id).length)
})

test('the backfill goes on to the next venue when the one it picked was saved while it waited', async () => {
  const venues = await sql`SELECT DISTINCT venue_id FROM kds_orders WHERE venue_id = ANY(${[V, VB]}::uuid[])`
  assert.equal(venues.length, 2, 'kitchen orders at two venues')
  await sql`UPDATE kds_orders SET dish_times_v = 0 WHERE venue_id = ANY(${[V, VB]}::uuid[])`
  let picked = null
  // A kitchen event at the venue picked saves its orders (with their rows) between the pick and the lock.
  const n = await backfillDishTimes({ info() {}, warn() {} }, {
    afterPick: async v => {
      if (picked) return
      picked = v.venue_id
      await sql`UPDATE kds_orders SET dish_times_v = ${DISH_TIMES_V} WHERE venue_id = ${v.venue_id}`
    },
  })
  assert.ok(picked)
  const other = picked === V ? VB : V
  const [{ total }] = await sql`SELECT count(*)::int AS total FROM kds_orders WHERE venue_id = ${other}`
  assert.ok(n >= total, 'the other venue\'s orders were filled too')
  assert.equal((await sql`SELECT count(*)::int AS n FROM kds_orders WHERE dish_times_v < ${DISH_TIMES_V}`)[0].n, 0)
})
