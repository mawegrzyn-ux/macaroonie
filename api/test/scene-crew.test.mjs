// Staff and customers that run by themselves in a practice group
// (services/practiceCrew.js): customers order at the till and the kiosk by the
// real rules, are paid for, cooked and collected; a device someone has on is
// left alone, with customers of its own at a till; only one beat at a time; never in a real group.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A, PLATFORM } from './support/seed.mjs'
import { linkDevice } from './support/devices.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { withTenant } from '../src/config/db.js'
import { tillConfig } from '../src/services/posSvc.js'
import { takeEvents } from '../src/routes/posApi.js'
import { tillOrder } from '../src/services/liveOrders.js'
import { kitchenTaps } from '../src/services/practiceCrew.js'

let ids, P, there, V, realVenue, owner, url
const beat = () => ok(there.post(url + '/crew/beat', {}))
const crew = (running, pace = 'busy', c = there, u = url) => c.put(u + '/crew', { running, pace })
/** The clock moved on: the last beat a while ago, and a customer due (or not). */
const later = ({ due = true, secs = 60 } = {}) => sql`
  UPDATE scene_crews SET beat_at = now() - interval '10 seconds', next_guest_at = now() + make_interval(secs => ${due ? -1 : 600}) WHERE venue_id = ${V}`
    .then(() => sql`UPDATE pos_checks SET updated_at = updated_at - make_interval(secs => ${secs}) WHERE venue_id = ${V}`)
/** The kitchen's orders as if everything in them had happened a minute before. */
const cooked = async () => {
  for (const { id, state } of await sql`SELECT id, state FROM kds_orders WHERE venue_id = ${V}`) {
    const old = JSON.parse(JSON.stringify(state).replace(/"(\d{4}-\d\d-\d\dT[^"]+Z)"/g, (_, t) => JSON.stringify(new Date(Date.parse(t) - 60_000).toISOString())))
    await sql`UPDATE kds_orders SET state = ${sql.json(old)} WHERE id = ${id}`
  }
}
const checks = () => sql`SELECT c.id, c.status, c.total, c.paid, c.order_no, c.number, c.state, d.kind FROM pos_checks c JOIN pos_devices d ON d.id::text = c.state->>'opened_device_id' WHERE c.venue_id = ${V} ORDER BY c.opened_at`
const refused = () => sql`SELECT type, error FROM pos_event_rejections WHERE venue_id = ${V}`
const online = (kind, on) => sql`UPDATE pos_devices SET last_seen_at = ${on ? new Date() : null}, secret_hash = ${on ? 'x' : null} WHERE venue_id = ${V} AND kind = ${kind}`

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  const platform = as(PLATFORM, ids.a)
  realVenue = (await fillTenant(A.owner, ids.a, { loyalty: false, reports: false })).ids.venue
  P = (await ok(platform.post('/api/platform/tenants', { name: 'Practice', slug: 'practice', auto_provision: false, is_practice: true }))).id
  there = as(PLATFORM, P)
  V = (await ok(there.post(`/api/platform/tenants/${P}/copy-venue`, { copy: realVenue }))).venue_id
  url = '/api/scene/venues/' + V
  await linkDevice(there, V, { kind: 'kiosk', name: 'Kiosk 1' })
  await online('kiosk', false)
})
after(closeApp)

test('never in a real group, whoever asks', async () => {
  const real = '/api/scene/venues/' + realVenue
  assert.equal((await crew(true, 'busy', owner, real)).status, 422)
  assert.equal((await owner.post(real + '/crew/beat', {})).status, 422)
  assert.equal((await ok(owner.get(real))).crew, null)
  assert.equal((await crew(true, 'busy', owner)).status, 404, 'another group\'s venue')
})

test('nothing happens until they are started', async () => {
  const { crew: c } = await ok(there.get(url))
  assert.equal(c.running, false)
  assert.ok(c.tills.length && c.stations.length, JSON.stringify(c))
  assert.equal((await beat()).did, 0)
  assert.equal((await checks()).length, 0)
})

test('customers order at the tills and kiosks by the real rules, and pay', async () => {
  assert.equal((await ok(crew(true))).running, true)
  for (let i = 0; i < 14; i += 1) { await later({ secs: 0 }); await beat(); await cooked() }
  const made = await checks()
  assert.ok(made.length >= 8, 'only ' + made.length + ' orders')
  assert.deepEqual([...new Set(made.map(c => c.kind))].sort(), ['kiosk', 'terminal'])
  for (const c of made) {
    assert.ok(c.total > 0 && c.order_no > 0, JSON.stringify(c.state))
    if (c.status === 'closed') assert.equal(c.paid, c.total)
    else assert.equal(c.kind, 'kiosk', 'only a kiosk leaves the paying to a till')
  }
  assert.equal(new Set(made.map(c => c.state.opened_device_id + c.number)).size, made.length, 'each its own number')
  assert.deepEqual([...await refused()], [])
  const { orders } = await ok(there.get(url))
  assert.ok(orders.length && orders.every(o => o.device_id), 'the picture knows where each was ordered')
})

test('what a kiosk left to the till is paid, and the kitchen makes and hands over every order', async () => {
  for (let i = 0; i < 60; i += 1) {
    await later({ due: false })
    await cooked()
    if (!(await beat()).did) break
  }
  assert.deepEqual((await checks()).filter(c => c.status !== 'closed').map(c => c.id), [])
  const left = await sql`SELECT status, state FROM kds_orders WHERE venue_id = ${V} AND source = 'till' AND status <> 'collected'`
  assert.deepEqual([...left], [])
  assert.deepEqual([...await refused()], [])
})

test('a device someone has on is theirs: no customer goes to it, and its stations are left to them', async () => {
  await online('kiosk', true)
  await online('kds', true)
  const { crew: c } = await ok(there.get(url))
  assert.deepEqual([c.kiosks, c.stations], [[], []])
  assert.ok(c.yours.length >= 2)
  const before = await checks()
  for (let i = 0; i < 6; i += 1) { await later(); await beat(); await cooked() }
  const now = (await checks()).slice(before.length)
  assert.ok(now.length >= 4)
  assert.ok(now.every(x => x.kind === 'terminal'))
  const kitchen = await sql`SELECT state FROM kds_orders WHERE venue_id = ${V} AND id = ANY(${now.map(x => x.id)}::text[])`
  assert.ok(kitchen.length && kitchen.every(k => k.state.items.every(i => !Object.keys(i.done || {}).length)), 'nobody else bumps')
  await online('kiosk', false)
  await online('kds', false)
  assert.ok((await ok(there.get(url))).crew.kiosks.length, 'given back')
})

test('customers walk up to a till someone has, and the next order put through there is theirs', async () => {
  await ok(crew(false)); await ok(crew(true))
  const terminal = await sql`SELECT id, short_code FROM pos_devices WHERE venue_id = ${V} AND kind = 'terminal' ORDER BY created_at, id`
  await online('terminal', true)
  await online('kiosk', true)
  const asking = async () => (await ok(there.get(url))).crew.asking
  const before = (await checks()).length
  for (let i = 0; i < 30; i += 1) { await later(); await beat(); await cooked() }
  const line = await asking()
  assert.ok(line.length >= 2)
  assert.equal((await checks()).length, before, 'nobody else serves them')
  for (const t of terminal) assert.ok(line.filter(g => g.device_id === t.id).length <= 3, 'a line no longer than three')
  const [g] = line
  assert.ok(g.name && ['cash', 'card'].includes(g.pays) && g.lines.every(l => l.name && l.qty > 0 && !('key' in l)), JSON.stringify(g))
  // An order put through on that till, as a person would: made here with the till's own rules.
  const config = await withTenant(P, tx => tillConfig(tx, P, V))
  const device = config.devices.find(d => d.id === g.device_id)
  const put = async seed => {
    const { events } = tillOrder({ config, device, staff: config.staff[0], numbers: { date: '2020-01-01', check: 0, order: null }, date: '2020-01-02', seed })
    const from = { ...device, tenant_id: P, venue_id: V }
    const { results } = await takeEvents({ log: console }, from, events.map(raw => ({ raw, device: from })))
    assert.ok(results.every(r => r.ok), JSON.stringify(results))
    return events[0].check_id
  }
  const id = await put('someone')
  const now = await asking()
  assert.equal(now.find(x => x.id === g.id).served.check_id, id)
  assert.equal(now.filter(x => x.served).length, 1, 'one order, one customer')
  await later({ due: false }); await beat()
  assert.equal((await asking()).find(x => x.id === g.id).served.check_id, id, 'said for a moment')
  // Told a while ago: gone. Nobody serves the rest: they leave.
  await sql`UPDATE pos_events SET created_at = '2020-01-01' WHERE venue_id = ${V}`
  await sql`UPDATE scene_crews SET asking = (SELECT jsonb_agg(CASE WHEN x ? 'told_at' THEN x || '{"told_at":"2026-01-01T00:00:00Z"}' ELSE x || '{"came_at":"2026-01-01T00:00:00Z"}' END) FROM jsonb_array_elements(asking) x) WHERE venue_id = ${V}`
  await later({ due: false }); await beat()
  assert.deepEqual([await asking(), (await sql`SELECT asking FROM scene_crews WHERE venue_id = ${V}`)[0].asking], [[], []])
  await online('terminal', false)
  await online('kiosk', false)
})

test('a device is its person\'s the moment it is switched on in the picture, and given back the moment it is off', async () => {
  const [k] = await sql`SELECT id FROM pos_devices WHERE venue_id = ${V} AND kind = 'kiosk'`
  await ok(there.put(url + '/links', { links: [{ place: 'kiosk-1', device_id: k.id }] }))
  await sql`UPDATE pos_devices SET secret_hash = 'x', last_seen_at = now() - interval '1 day' WHERE id = ${k.id}`
  const state = async () => { const { crew: c } = await ok(there.get(url)); return [c.works.includes(k.id), c.yours.includes('Kiosk 1')] }
  assert.deepEqual(await state(), [true, false])
  await ok(there.post(url + '/seat', { place: 'kiosk-1' }))
  assert.deepEqual(await state(), [false, true])
  await ok(there.post(url + '/seat/off', { place: 'kiosk-1' }))
  assert.deepEqual(await state(), [true, false])
  assert.equal((await owner.post('/api/scene/venues/' + realVenue + '/seat/off', { place: 'kiosk-1' })).status, 422, 'never in a real group')
})

test('one beat at a time, however many pages ask; one that never ended is given up', async () => {
  await later()
  const before = (await checks()).length
  await Promise.all([beat(), beat(), beat(), beat()])
  assert.ok((await checks()).length <= before + 1)
  await sql`UPDATE scene_crews SET busy_until = now() + interval '30 seconds', beat_at = now() - interval '10 seconds' WHERE venue_id = ${V}`
  assert.equal((await beat()).did, 0)
  await sql`UPDATE scene_crews SET busy_until = now() - interval '1 second', beat_at = now() - interval '10 seconds', next_guest_at = now() WHERE venue_id = ${V}`
  await beat()
  assert.equal((await sql`SELECT busy_until FROM scene_crews WHERE venue_id = ${V}`)[0].busy_until, null)
})

test('stopped, and left for a day, nothing more is made', async () => {
  await ok(crew(false))
  await later()
  assert.equal((await beat()).did, 0)
  await ok(crew(true, 'quiet'))
  await sql`UPDATE scene_crews SET beat_at = now() - interval '1 day' WHERE venue_id = ${V}`
  assert.equal((await beat()).did, 0)
  assert.equal((await ok(there.get(url))).crew.running, false)
})

test('the pass waits for the whole order, and a station takes its time', () => {
  const at = s => new Date(Date.UTC(2026, 0, 1, 12, 0, s)).toISOString()
  const cfg = { stations: { p: { id: 'p', kind: 'prep', settings: {} }, x: { id: 'x', kind: 'expo', settings: {} } }, flow: [] }
  const item = (id, done = {}) => ({ id, qty: 1, route: { p: ['start'], x: ['p'] }, done, reset: {}, fired_at: at(0), since: at(0) })
  const order = items => ({ o: { id: 'o', source: 'till', status: 'active', created_at: at(0), items } })
  const stations = Object.values(cfg.stations)
  const says = (orders, s) => kitchenTaps(orders, stations, cfg, at(s)).map(t => t.type + ' ' + t.payload.station_id)
  assert.deepEqual(says(order([item('a'), item('b')]), 5), [])
  assert.deepEqual(says(order([item('a'), item('b')]), 50), ['kitchen.bumped p'])
  assert.deepEqual(says(order([item('a', { p: at(10) }), item('b')]), 50), ['kitchen.bumped p'], 'half of it is not passed')
  assert.deepEqual(says(order([item('a', { p: at(10) }), item('b', { p: at(20) })]), 50), ['kitchen.bumped x'])
})
