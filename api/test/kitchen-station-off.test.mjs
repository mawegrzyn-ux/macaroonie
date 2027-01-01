// A kitchen station switched off (Kitchen screens, Stations, In use off; the
// owner, 1 Jan 2027): a dish sent from then on skips it and goes on to the
// next station, by the venue's own flow and by a shared one, for the cloud's
// sequencer, the venue hub's set-up, the kitchen screens' config and the test
// kitchen alike. The rule's corners are in shared/pos/test/kitchen.test.mjs.
import test from 'node:test'
import assert from 'node:assert/strict'

const { as, ok, sql, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A } = await import('./support/seed.mjs')
const { linkDevice } = await import('./support/devices.mjs')
const { withTenant } = await import('../src/config/db.js')
const { sequencer } = await import('../src/services/posSvc.js')
const { kdsConfig, kitchenTestData, loadKitchenConfig, kitchenConfigNow } = await import('../src/services/kitchenSvc.js')
const { createBench } = await import('../../shared/pos/kitchenBench.js')
const { itemRoute, stationTickets } = await import('../../shared/pos/kitchen.js')
const { skipWords } = await import('../../shared/pos/flowWords.js')
const { ulid } = await import('../../shared/pos/ids.js')

let ids, owner, V, main
const st = {}
const link = (from, to) => ({ from: from?.id || null, to: to.id, targets: [] })
const inTenant = f => withTenant(ids.a, tx => f(tx, ids.a, V))
const station = (name, is_active) => ok(owner.patch('/api/pos/kds-stations/' + st[name].id, { name, kind: st[name].kind, colour: st[name].colour, settings: st[name].settings, is_active }))
const names = route => Object.keys(route).map(id => Object.keys(st).find(k => st[k].id === id)).sort()

let n = 0
/** The stations a dish sent now is on its way to, and the order's id. */
async function sent() {
  const orderId = crypto.randomUUID(), number = String(900 + ++n)
  const r = await sequencer(ids.a, V).submit({ id: ulid(), venue_id: V, device_id: null, staff_id: null, type: 'kitchen.order_in', client_at: new Date().toISOString(),
    payload: { order: { id: 'web-' + orderId, order_id: orderId, number, items: [{ id: 'i' + n, item_id: null, section_id: null, name: 'Soup', qty: 1 }] } } })
  assert.ok(r.ok, r.error)
  const [row] = await sql`SELECT state FROM kds_orders WHERE tenant_id = ${ids.a} AND venue_id = ${V} AND state->>'number' = ${number}`
  return names(row.state.items[0].route)
}

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  V = (await ok(owner.post('/api/venues', { name: 'Ware', slug: 'ware-off', timezone: 'Europe/London' }))).id
  for (const [name, kind] of [['Grill', 'prep'], ['Cold', 'prep'], ['Pass', 'expo']]) st[name] = await ok(owner.post(`/api/pos/venues/${V}/kds-stations`, { name, kind }))
  main = (await ok(owner.get(`/api/pos/venues/${V}/setup`))).kds_flows[0].id
  await ok(owner.put('/api/pos/kds-flows/' + main, { links: [link(null, st.Grill), link(st.Grill, st.Cold), link(st.Cold, st.Pass)], off_station_ids: [], layout: {}, timers: [] }))
  await linkDevice(owner, V, { kind: 'kds', name: 'Line screen' })
})
test.after(closeApp)

test('a dish skips a station switched off, in the middle and first, and comes back to it when it is on again', async () => {
  assert.deepEqual(await sent(), ['Cold', 'Grill', 'Pass'])
  await station('Cold', false)
  assert.deepEqual(await sent(), ['Grill', 'Pass'])
  // It keeps which one it skipped, and the pass's ticket says so.
  const orders = Object.fromEntries((await sql`SELECT id, state FROM kds_orders WHERE tenant_id = ${ids.a} AND venue_id = ${V} ORDER BY created_at DESC LIMIT 1`).map(r => [r.id, r.state])), cfg = await inTenant(kitchenConfigNow)
  assert.deepEqual(Object.values(orders)[0].items[0].skips, [{ id: st.Cold.id, name: 'Cold', from: [st.Grill.id] }])
  assert.equal(skipWords(stationTickets(orders, cfg.stations[st.Grill.id], new Date().toISOString(), cfg)[0].items[0].skipped), 'Cold is off')
  await station('Grill', false)
  assert.deepEqual(await sent(), ['Pass'])
  await station('Cold', true); await station('Grill', true)
  assert.deepEqual(await sent(), ['Cold', 'Grill', 'Pass'])
})

test('the same by a flow every venue shares', async () => {
  const shared = await ok(owner.post(`/api/pos/venues/${V}/kds-flows`, { name: 'Everywhere', copy_from: main, shared: true }))
  await ok(owner.put(`/api/pos/venues/${V}/kds-flows/active`, { flow_id: shared.id }))
  await station('Grill', false)
  assert.deepEqual(await sent(), ['Cold', 'Pass'])
  // Another Grill in use counts before the one switched off.
  st.Second = await ok(owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'GRILL', kind: 'prep' }))
  assert.deepEqual(await sent(), ['Cold', 'Pass', 'Second'])
  await ok(owner.delete('/api/pos/kds-stations/' + st.Second.id)); delete st.Second
  await ok(owner.put(`/api/pos/venues/${V}/kds-flows/active`, { flow_id: main }))
  await station('Grill', true)
})

test('a dish never skips straight to the guests\' board: somebody makes it, or it isn\'t called ready', async () => {
  st.Board = await ok(owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Board', kind: 'board' }))
  const links = [{ ...link(null, st.Cold), always: false, targets: [{ kind: 'order_type', id: (await ok(owner.get(`/api/pos/venues/${V}/setup`))).order_types[0].id }], exclude: true }, link(null, st.Grill), link(st.Cold, st.Board), link(st.Grill, st.Board)]
  await ok(owner.put('/api/pos/kds-flows/' + main, { links, off_station_ids: [], layout: {}, timers: [] }))
  assert.deepEqual(await sent(), ['Board', 'Cold'])
  await station('Cold', false)
  assert.deepEqual(await sent(), ['Board', 'Grill'])
  const [row] = await sql`SELECT state->>'status' AS status FROM kds_orders WHERE tenant_id = ${ids.a} AND venue_id = ${V} ORDER BY created_at DESC LIMIT 1`
  assert.notEqual(row.status, 'ready')
  await station('Cold', true)
  await ok(owner.delete('/api/pos/kds-stations/' + st.Board.id)); delete st.Board
  await ok(owner.put('/api/pos/kds-flows/' + main, { links: [link(null, st.Grill), link(st.Grill, st.Cold), link(st.Cold, st.Pass)], off_station_ids: [], layout: {}, timers: [] }))
})

test('the venue hub, the kitchen screens and the test kitchen get what they need for it', async () => {
  await station('Cold', false)
  const now = await inTenant(kitchenConfigNow)
  assert.deepEqual([Object.keys(now.stations).length, now.off, now.off_names], [2, { [st.Cold.id]: 'prep' }, { [st.Cold.id]: 'Cold' }])
  assert.deepEqual(names(itemRoute({}, now)), ['Grill', 'Pass'], 'what the hub routes with')
  const screen = await inTenant(kdsConfig), flow = screen.flows.find(f => f.id === main)
  assert.deepEqual([flow.station_ids, flow.ready, screen.stations.length, screen.off, screen.off_names], [[st.Grill.id, st.Pass.id], true, 2, now.off, now.off_names])
  const bench = createBench(await inTenant(kitchenTestData))
  assert.deepEqual(names(itemRoute({}, bench.cfg())), ['Grill', 'Pass'])
  assert.deepEqual([bench.cfg().off_names, bench.screenConfig({ id: 'x', name: 'X' }).off_names], [now.off_names, now.off_names])
  // Everything off but the Pass: dishes still come in. The Pass off too, and nothing does.
  await station('Grill', false)
  assert.equal((await inTenant(kdsConfig)).flows.find(f => f.id === main).ready, true)
  await station('Pass', false)
  assert.deepEqual((await inTenant(loadKitchenConfig)).enabled, false)
  for (const name of Object.keys(st)) await station(name, true)
  assert.deepEqual((await inTenant(loadKitchenConfig)).off, {})
})
