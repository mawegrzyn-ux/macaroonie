// The restaurant scene's routes (docs/RESTAURANT_SCENE.md): who may watch,
// that a venue or a screen of another tenant or venue is not found, that an
// order says its number and progress and never who or what, that a menu
// screen's content is what the screen itself is told, and that the kitchen
// link can never bump.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { linkDevice } from './support/devices.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { sequencer } from '../src/services/posSvc.js'
import { readKitchenLiveToken } from '../src/services/kitchenSvc.js'
import { ulid } from '../../shared/pos/ids.js'

let ids, owner, V, V2, dish, wok, screen, screenAuth, numbers

async function inject(method, url, body, headers = {}) {
  const app = await getApp()
  const res = await app.inject({ method, url, payload: body ? JSON.stringify(body) : undefined, headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, ...(body ? { 'content-type': 'application/json' } : {}), ...headers } })
  return { status: res.statusCode, json: res.json() }
}
async function pair(name, design_id) {
  const p = (await inject('POST', '/screen-api/pairings', { device: { width: 1080, height: 1920 } })).json
  const s = await ok(owner.post('/api/screens/screens/claim', { code: p.code, name, venue_id: V, design_id }))
  return { id: s.id, auth: `Screen ${s.id}.${p.secret}` }
}

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  V = (await ok(owner.post('/api/venues', { name: 'Zq Corner', slug: 'zq-corner', timezone: 'Europe/London', currency: 'GBP' }))).id
  V2 = (await ok(owner.post('/api/venues', { name: 'Zq Station', slug: 'zq-station', timezone: 'Europe/London', currency: 'GBP' }))).id
  await ok(owner.get(`/api/pos/venues/${V}/setup`))
  wok = (await ok(owner.post(`/api/pos/venues/${V}/kds-stations`, { name: 'Wok', kind: 'prep' }))).id
  const setup = await ok(owner.get(`/api/pos/venues/${V}/setup`))
  await ok(owner.put('/api/pos/kds-flows/' + (setup.kds_active_flow_id || setup.kds_flows[0].id), {
    links: [{ from: null, to: wok, targets: [] }], layout: { start: { x: 28, y: 28 }, [wok]: { x: 378, y: 28 } },
  }))
  dish = { id: crypto.randomUUID(), section_id: crypto.randomUUID(), name: 'Zq secret dish' }
  await linkDevice(owner, V, { kind: 'terminal', name: 'Front till' })
  await linkDevice(owner, V, { kind: 'kds', name: 'Wok screen', settings: { station_ids: [wok] } })
  await linkDevice(owner, V2, { kind: 'kds', name: 'Other venue screen' })
  const plain = await ok(owner.post('/api/screens/designs', { name: 'Zq Board', width: 1080, height: 1920 }))
  const board = await ok(owner.post('/api/screens/designs', { name: 'Zq Numbers', layout: { blocks: [{ id: 'o', type: 'order_status', x: 0, y: 0, w: 900, h: 900, opts: {} }] } }))
  ;({ id: screen, auth: screenAuth } = await pair('Menu left', plain.id))
  numbers = (await pair('Order numbers', board.id)).id
  // Store tech at View and no Screens.
  const role = await ok(owner.post('/api/access/roles', { key: 'scene_support', label: 'Scene support', permissions: { pos_setup: 'view' } }))
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id) VALUES (${ids.a}, 'scene-support@test.local', 'operator', 'a-scene-support', ${role.id})`
})
after(closeApp)

const orderIn = n => {
  const orderId = crypto.randomUUID()
  return { id: ulid(), venue_id: V, device_id: null, staff_id: null, type: 'kitchen.order_in', client_at: new Date().toISOString(), payload: { order: {
    id: 'web-' + orderId, order_id: orderId, number: n, guest: 'Zq Private Guest', items: [{ id: 'i' + n, item_id: dish.id, section_id: dish.section_id, name: dish.name, qty: 2 }],
  } } }
}

test('the venue as it is now: its own tills, kitchen screens and menu screens', async () => {
  const r = await ok(owner.get('/api/scene/venues/' + V))
  assert.deepEqual(r.devices.map(d => d.name).sort(), ['Front till', 'Wok screen'], 'only this venue\'s')
  assert.deepEqual(r.screens.map(s => s.name), ['Menu left', 'Order numbers'])
  assert.equal(r.can_screens, true)
  for (const d of [...r.devices, ...r.screens]) assert.equal(typeof d.online, 'boolean')
  assert.ok(!/secret|hash|settings/.test(JSON.stringify(r)), 'nothing secret about a device')
})

test('an order gives its number and progress, never a name, a guest or a dish', async () => {
  const res = await sequencer(ids.a, V).submit(orderIn('W71'))
  assert.equal(res.ok, true, JSON.stringify(res))
  const { orders } = await ok(owner.get('/api/scene/venues/' + V))
  assert.equal(orders.length, 1)
  assert.deepEqual([orders[0].number, orders[0].status, orders[0].counter, orders[0].made], ['W71', 'active', false, 0])
  assert.ok(!/Private Guest|secret dish/.test(JSON.stringify(orders)))
  assert.deepEqual((await ok(owner.get('/api/scene/venues/' + V2))).orders, [], 'not at the other venue')
})

test('a menu screen is what the screen itself is told, with order numbers only on a board that shows them', async () => {
  const seen = await ok(owner.get(`/api/scene/venues/${V}/screens/${screen}`))
  const told = await inject('GET', '/screen-api/config', null, { authorization: screenAuth })
  assert.equal(told.status, 200)
  assert.equal(seen.config.design_id, told.json.design_id)
  assert.deepEqual(seen.config.designs, told.json.designs)
  assert.equal(seen.orders, null)
  const board = await ok(owner.get(`/api/scene/venues/${V}/screens/${numbers}`))
  assert.ok(Array.isArray(board.orders.preparing) && Array.isArray(board.orders.ready))
})

test('the kitchen link only watches, whoever asks', async () => {
  const link = await ok(owner.post(`/api/scene/venues/${V}/kitchen-link`, {}))
  const url = new URL(link.url)
  assert.equal(url.searchParams.get('watch'), '1')
  const token = url.searchParams.get('kitchen_live')
  assert.equal(!!(await readKitchenLiveToken(token)).canBump, false, 'an owner\'s link can\'t bump either')
  const setup = await inject('GET', '/pos-api/kitchen-live?token=' + encodeURIComponent(token))
  assert.equal(setup.status, 200)
  assert.equal(!!setup.json.can_bump, false)
})

test('who may watch: Store tech at View; menu screens need Screens; not a role without them', async () => {
  const client = as('a-scene-support', ids.a)
  const r = await ok(client.get('/api/scene/venues/' + V))
  assert.deepEqual([r.can_screens, r.screens], [false, []])
  assert.equal((await client.get(`/api/scene/venues/${V}/screens/${screen}`)).status, 403)
  await ok(client.post(`/api/scene/venues/${V}/kitchen-link`, {}))
  const none = await ok(owner.post('/api/access/roles', { key: 'scene_none', label: 'Scene none', permissions: { screens: 'view' } }))
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id) VALUES (${ids.a}, 'scene-none@test.local', 'operator', 'a-scene-none', ${none.id})`
  const other = as('a-scene-none', ids.a)
  assert.equal((await other.get('/api/scene/venues/' + V)).status, 403)
  assert.equal((await other.post(`/api/scene/venues/${V}/kitchen-link`, {})).status, 403)
})

test('another tenant\'s venue, and a screen of another venue, are not found', async () => {
  const b = as(B.owner, ids.b)
  for (const res of [await b.get('/api/scene/venues/' + V), await b.get(`/api/scene/venues/${V}/screens/${screen}`), await b.post(`/api/scene/venues/${V}/kitchen-link`, {}),
    await owner.get(`/api/scene/venues/${V2}/screens/${screen}`)]) assert.equal(res.status, 404, JSON.stringify(res.json))
})
