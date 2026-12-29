// The restaurant scene's routes (docs/RESTAURANT_SCENE.md): who may watch,
// that a venue or a screen of another tenant or venue is not found, that an
// order says its number and progress and never who or what, that a menu
// screen's content is what the screen itself is told, and that the kitchen
// link can never bump. Then the venue's floor plan and which device is which
// thing on it: who may save them, what is refused, and what happens to a link
// when its device goes or the plan changes.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { linkDevice } from './support/devices.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { sequencer } from '../src/services/posSvc.js'
import { readKitchenLiveToken } from '../src/services/kitchenSvc.js'
import { ulid } from '../../shared/pos/ids.js'
import { SAMPLE_PLAN } from '../../shared/scene/plans/sample.js'

let ids, owner, V, V2, dish, wok, screen, screenAuth, numbers, till, kitchen, otherKitchen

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
  till = (await linkDevice(owner, V, { kind: 'terminal', name: 'Front till' })).id
  kitchen = (await linkDevice(owner, V, { kind: 'kds', name: 'Wok screen', settings: { station_ids: [wok] } })).id
  otherKitchen = (await linkDevice(owner, V2, { kind: 'kds', name: 'Other venue screen' })).id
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

// ── The floor plan and the links to it ────────────────────────────
const plan = (over = {}) => ({ ...SAMPLE_PLAN, name: 'Zq floor', ...over })
const savePlan = (p = plan(), v = V, c = owner) => c.put(`/api/scene/venues/${v}/plan`, { plan: p })
const link = (links, v = V, c = owner) => c.put(`/api/scene/venues/${v}/links`, { links })
const now = async (c = owner, v = V) => {
  const r = await ok(c.get('/api/scene/venues/' + v))
  return { version: r.plan_version, links: Object.fromEntries(r.links.map(l => [l.place, l.device_id || l.screen_id])) }
}

test('a floor plan is saved for the venue, read by whoever may watch, replaced and removed', async () => {
  assert.deepEqual(await now(), { version: null, links: {} })
  assert.equal((await owner.get(`/api/scene/venues/${V}/plan`)).status, 404)
  const saved = await ok(savePlan())
  assert.equal((await now()).version, saved.version)
  const watcher = as('a-scene-support', ids.a)
  const read = await ok(watcher.get(`/api/scene/venues/${V}/plan`))
  assert.deepEqual([read.plan, read.version], [plan(), saved.version])
  assert.equal((await now(owner, V2)).version, null, 'not the other venue\'s')
  const again = await ok(savePlan(plan({ name: 'Zq second' })))
  assert.notEqual(again.version, saved.version)
  await ok(owner.delete(`/api/scene/venues/${V}/plan`))
  assert.equal((await now()).version, null)
})

test('a plan that can\'t be drawn or kept is refused and changes nothing', async () => {
  const { version } = await ok(savePlan())
  for (const [bad, says] of [[plan({ rooms: [] }), /room/], [null, /floor plan/], [plan({ note: 'a\u0000b' }), /letter/], [plan({ note: '\ud800' }), /letter/]]) {
    const res = await savePlan(bad)
    assert.equal(res.status, 422, JSON.stringify(res.json))
    assert.match(res.json.error, says)
  }
  assert.equal((await now()).version, version)
})

test('floors and walls of its own are kept as written, and the brand colours come with the venue', async () => {
  const [room, ...rest] = SAMPLE_PLAN.rooms
  const tiles = { sort: 'tiles', size: [150, 75], joint: 2, bond: 'brick', colour: 'brand:primary', grout: 0xffffff, shine: 'gloss' }
  const dressed = finish => plan({ rooms: [{ ...room, floor: finish }, ...rest] })
  await ok(savePlan(dressed(tiles)))
  assert.deepEqual((await ok(owner.get(`/api/scene/venues/${V}/plan`))).plan.rooms[0].floor, tiles)
  const { brand } = await ok(owner.get('/api/scene/venues/' + V))
  assert.match(brand.primary, /^#[0-9a-f]{6}$/i)
  const res = await savePlan(dressed({ ...tiles, size: [0, 75] }))
  assert.equal(res.status, 422, JSON.stringify(res.json))
})

test('a picture on a plan is the group\'s own: from its Media, or on a plan here before; the logo comes with the venue', async () => {
  const media = (tenant, name) => sql.begin(async tx => {
    await tx`SELECT set_config('app.bypass_rls', 'on', true)`
    const url = `/uploads/${tenant}/images/${name}.png`
    await tx`INSERT INTO media_items (tenant_id, url, filename, scope, storage_key, mimetype, bytes) VALUES (${tenant}, ${url}, ${name + '.png'}, 'shared', ${url}, 'image/png', 1)`
    return url
  })
  const [mine, theirs] = [await media(ids.a, 'zq-mine'), await media(ids.b, 'zq-theirs')]
  const hung = url => plan({ items: [...SAMPLE_PLAN.items, { id: 'picture-1', level: SAMPLE_PLAN.levels[0].id, kind: 'picture', name: 'Picture', spot: [2000, 100], size: [800, 40], z: [1300, 1900], faces: 'south', solid: false, options: { image: url } }] })
  await ok(savePlan(hung(mine)))
  const { version } = await now()
  for (const url of [theirs, `/uploads/${ids.a}/images/never.png`, 'https://example.com/a.png']) {
    const res = await savePlan(hung(url))
    assert.equal(res.status, 422, url)
    assert.match(res.json.error, /Media/)
  }
  assert.equal((await savePlan(hung('javascript:alert(1)'))).status, 422)
  assert.equal((await now()).version, version, 'nothing was changed')
  // Deleted from Media since: the plan that has it still saves, and so does going back to it.
  await sql.begin(async tx => { await tx`SELECT set_config('app.bypass_rls', 'on', true)`; await tx`DELETE FROM media_items WHERE url = ${mine}` })
  await ok(savePlan({ ...hung(mine), name: 'Zq again' }))
  await ok(savePlan())
  await ok(savePlan(hung(mine)))
  const { brand } = await ok(owner.get('/api/scene/venues/' + V))
  assert.ok('logo' in brand)
})

test('a device is linked to its place, moves to another, and is unlinked; places not named stay', async () => {
  await ok(savePlan())
  await ok(link([{ place: 'till-2', device_id: till }, { place: 'pass-screen', device_id: kitchen }, { place: 'menu-screens:3', screen_id: screen }, { place: 'order-status', screen_id: numbers }]))
  assert.deepEqual((await now()).links, { 'till-2': till, 'pass-screen': kitchen, 'menu-screens:3': screen, 'order-status': numbers })
  await ok(link([{ place: 'till-1', device_id: till }]))
  // Two screens change places in one save.
  await ok(link([{ place: 'menu-screens:3', screen_id: numbers }, { place: 'order-status', screen_id: screen }]))
  assert.deepEqual((await now()).links, { 'till-1': till, 'pass-screen': kitchen, 'menu-screens:3': numbers, 'order-status': screen })
  await ok(link([{ place: 'pass-screen', device_id: null }]))
  assert.deepEqual(Object.keys((await now()).links).sort(), ['menu-screens:3', 'order-status', 'till-1'])
})

test('a link is refused for the wrong kind, place, venue or tenant, and nothing of that save is kept', async () => {
  await ok(savePlan())
  const before = (await now()).links
  const bad = [
    [422, [{ place: 'till-1', device_id: kitchen }]], [422, [{ place: 'till-1', screen_id: screen }]], [422, [{ place: 'menu-screens:1', device_id: till }]],
    [422, [{ place: 'menu-screens:4', screen_id: screen }]], [422, [{ place: 'fridge', device_id: till }]],
    [422, [{ place: 'pass-screen', device_id: kitchen }, { place: 'kitchen-screen-1', device_id: kitchen }]],
    [404, [{ place: 'pass-screen', device_id: otherKitchen }]], [404, [{ place: 'till-2', device_id: null }, { place: 'pass-screen', device_id: crypto.randomUUID() }]],
  ]
  for (const [status, links] of bad) assert.equal((await link(links)).status, status, JSON.stringify(links))
  assert.equal((await link([{ place: 'a', device_id: till, screen_id: screen }])).status >= 400, true)
  assert.deepEqual((await now()).links, before)
  assert.equal((await link([{ place: 'pass-screen', device_id: otherKitchen }], V2)).status, 422, 'no plan there yet')
  // Another tenant: its own venue and plan, this tenant's devices; and this tenant's venue.
  const b = as(B.owner, ids.b)
  const vb = (await ok(b.post('/api/venues', { name: 'Zq B', slug: 'zq-b', timezone: 'Europe/London', currency: 'GBP' }))).id
  await ok(savePlan(plan(), vb, b))
  assert.equal((await link([{ place: 'till-1', device_id: till }], vb, b)).status, 404)
  assert.equal((await link([{ place: 'menu-screens:1', screen_id: screen }], vb, b)).status, 404)
  for (const res of [await b.get(`/api/scene/venues/${V}/plan`), await savePlan(plan(), V, b), await b.delete(`/api/scene/venues/${V}/plan`), await link([{ place: 'till-1', device_id: null }], V, b)]) assert.equal(res.status, 404)
})

test('a device that is switched off keeps its place for when it is back; a deleted one doesn\'t', async () => {
  await ok(savePlan())
  const spare = (await linkDevice(owner, V, { kind: 'kds', name: 'Spare screen' })).id
  const old = (await pair('Old menu', null)).id
  await ok(link([{ place: 'kitchen-screen-1', device_id: spare }, { place: 'menu-screens:1', screen_id: old }]))
  await ok(owner.delete('/api/pos/devices/' + spare))
  assert.equal((await now()).links['kitchen-screen-1'], undefined)
  await sql`UPDATE pos_devices SET revoked_at = NULL WHERE id = ${spare}`
  assert.equal((await now()).links['kitchen-screen-1'], spare)
  // Off again, its place goes to another; back, it has none.
  await ok(owner.delete('/api/pos/devices/' + spare))
  await ok(link([{ place: 'kitchen-screen-1', device_id: kitchen }]))
  await sql`UPDATE pos_devices SET revoked_at = NULL WHERE id = ${spare}`
  assert.equal((await now()).links['kitchen-screen-1'], kitchen)
  await ok(owner.delete('/api/pos/devices/' + spare))
  await ok(owner.delete('/api/screens/screens/' + old))
  assert.equal((await now()).links['menu-screens:1'], undefined)
})

test('a menu screen moved to another venue is at no place here, and can be linked there', async () => {
  await ok(savePlan())
  await ok(savePlan(plan(), V2))
  await ok(link([{ place: 'menu-screens:2', screen_id: screen }]))
  await ok(owner.patch('/api/screens/screens/' + screen, { venue_id: V2 }))
  assert.equal((await now()).links['menu-screens:2'], undefined)
  assert.equal((await now(owner, V2)).links['menu-screens:2'], undefined)
  assert.equal((await link([{ place: 'menu-screens:2', screen_id: screen }])).status, 404)
  await ok(link([{ place: 'menu-screens:1', screen_id: screen }], V2))
  await ok(owner.patch('/api/screens/screens/' + screen, { venue_id: V }))
  assert.equal(Object.values((await now()).links).includes(screen), false, 'it was given a place at the other venue since')
  await ok(owner.delete(`/api/scene/venues/${V2}/plan`))
})

test('a new plan keeps the links it has places for and drops the others; removing the plan removes them all', async () => {
  await ok(savePlan())
  await ok(link([{ place: 'till-1', device_id: till }, { place: 'pass-screen', device_id: kitchen }, { place: 'menu-screens:3', screen_id: screen }, { place: 'order-status', screen_id: numbers }]))
  const items = SAMPLE_PLAN.items.filter(i => i.id !== 'pass-screen').map(i => (i.id === 'menu-screens' ? { ...i, options: { count: 2 } } : i))
  assert.equal((await ok(savePlan(plan({ items })))).unlinked, 2)
  assert.deepEqual((await now()).links, { 'till-1': till, 'order-status': numbers })
  await ok(owner.delete(`/api/scene/venues/${V}/plan`))
  await ok(savePlan())
  assert.deepEqual((await now()).links, {})
})

test('Store tech at View looks and changes nothing; menu screens are linked with Screens access only', async () => {
  await ok(savePlan())
  await ok(link([{ place: 'till-1', device_id: till }, { place: 'menu-screens:1', screen_id: screen }]))
  const watcher = as('a-scene-support', ids.a)
  for (const res of [await savePlan(plan(), V, watcher), await watcher.delete(`/api/scene/venues/${V}/plan`), await link([{ place: 'till-1', device_id: null }], V, watcher)]) assert.equal(res.status, 403)
  assert.deepEqual((await now(watcher)).links, { 'till-1': till }, 'a menu screen isn\'t named to them')
  const role = await ok(owner.post('/api/access/roles', { key: 'scene_tech', label: 'Scene tech', permissions: { pos_setup: 'manage' } }))
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id) VALUES (${ids.a}, 'scene-tech@test.local', 'operator', 'a-scene-tech', ${role.id})`
  const tech = as('a-scene-tech', ids.a)
  assert.equal((await link([{ place: 'menu-screens:1', screen_id: null }], V, tech)).status, 403)
  await ok(link([{ place: 'till-2', device_id: till }], V, tech))
  assert.deepEqual((await now()).links, { 'till-2': till, 'menu-screens:1': screen })
})

test('a save says what it was made from; the plans before are kept, the last ten, and open again', async () => {
  const url = `/api/scene/venues/${V}/plan`
  const put = body => owner.put(url, body)
  const named = name => plan({ name })
  await owner.delete(url)
  await sql`DELETE FROM scene_plan_versions WHERE venue_id = ${V}`
  const one = await ok(put({ plan: named('One'), base: null }))
  assert.equal((await put({ plan: named('Late'), base: null })).json.code, 'plan_changed', 'made when none was saved')
  const two = await ok(put({ plan: named('Two'), base: one.version }))
  const stale = await put({ plan: named('Theirs'), base: one.version })
  assert.deepEqual([stale.status, (await ok(owner.get(url))).plan.name], [409, 'Two'])
  await ok(put({ plan: named('Two'), base: one.version }), 'the same plan sent again is no clash')
  const versions = async () => (await ok(owner.get(url + '/versions'))).versions
  assert.deepEqual((await versions()).map(v => v.name), ['One'], 'and no version of its own')
  assert.ok(two.version)
  for (let i = 3; i <= 14; i += 1) await ok(put({ plan: named('No ' + i) }))
  assert.deepEqual([(await versions()).length, (await versions())[0].name], [10, 'No 13'])
  const [last] = await versions()
  assert.equal(last.things, SAMPLE_PLAN.items.length)
  assert.equal((await ok(owner.get(url + '/versions/' + last.id))).plan.name, 'No 13')
  assert.equal((await owner.get(`/api/scene/venues/${V2}/plan/versions/${last.id}`)).status, 404)
  assert.equal((await as('a-scene-support', ids.a).get(url + '/versions')).status, 403)
  await ok(owner.delete(url))
  assert.equal((await versions())[0].name, 'No 14', 'one that was removed too')
})

test('a menu screen is set up from the picture with no TV: from a menu, a part of it, a board or the order numbers', async () => {
  const base = `/api/scene/venues/${V}`
  const m = await ok(owner.post('/api/menus', { name: 'Zq Lunch', slug: 'zq-lunch' }))
  const full = await ok(owner.get('/api/menus/' + m.id))
  const [mains, drinks] = [crypto.randomUUID(), crypto.randomUUID()]
  await ok(owner.patch('/api/menus/' + m.id, { ...full, is_published: true, sections: [
    { id: mains, title: 'Mains', items: [{ id: crypto.randomUUID(), name: 'Zq noodles', price_pence: 900 }] },
    { id: drinks, title: 'Drinks', items: [{ id: crypto.randomUUID(), name: 'Zq cola', price_pence: 200 }] },
  ] }))
  assert.equal((await owner.post(base + '/screens', { name: 'Early', show: { menu_id: m.id } })).status, 422, 'not published yet')
  await ok(owner.post('/api/menus/' + m.id + '/publish', {}))
  const choices = await ok(owner.get(base + '/screen-choices'))
  assert.deepEqual(choices.menus.find(x => x.id === m.id)?.parts.map(p => p.title), ['Mains', 'Drinks'])
  assert.ok(choices.boards.some(b => b.name === 'Zq Board'))

  // No plan yet: it is made all the same, but can't be given a place.
  assert.equal((await owner.post(base + '/screens', { name: 'Nowhere', show: { menu_id: m.id }, place: 'menu-screens:2' })).status, 422)
  await ok(owner.put(base + '/plan', { plan: SAMPLE_PLAN }))
  const made = await ok(owner.post(base + '/screens', { name: 'Middle', show: { menu_id: m.id }, place: 'menu-screens:2' }))
  assert.deepEqual(made.left_out, [])
  const now = await ok(owner.get(base))
  assert.deepEqual((({ paired, online, name }) => ({ paired, online, name }))(now.screens.find(s => s.id === made.id)), { paired: false, online: false, name: 'Middle' })
  assert.equal(now.links.find(l => l.place === 'menu-screens:2').screen_id, made.id)
  const seen = async id => (await ok(owner.get(`${base}/screens/${id}`))).config
  const of = c => Object.values(c.designs)[0]
  assert.deepEqual(of(await seen(made.id)).layout.blocks.map(b => b.opts.section_id), [mains, drinks])
  assert.equal((await owner.post(base + '/screens', { name: 'Again', show: { orders: true }, place: 'menu-screens:2' })).json.code, 'place_taken')
  assert.equal((await owner.post(base + '/screens', { name: 'Till', show: { orders: true }, place: 'till-1' })).status, 422)

  // Changed: the board made before is used again when it is the same.
  const first = of(await seen(made.id)).id
  await ok(owner.put(`${base}/screens/${made.id}`, { show: { menu_id: m.id, section_id: drinks } }))
  assert.equal(of(await seen(made.id)).name, 'Zq Lunch: Drinks')
  await ok(owner.put(`${base}/screens/${made.id}`, { show: { orders: true } }))
  assert.equal((await seen(made.id)).needs_orders, true)
  await ok(owner.put(`${base}/screens/${made.id}`, { show: { menu_id: m.id } }))
  assert.equal(of(await seen(made.id)).id, first)

  // One with a TV is changed on Menu screens; another venue's or group's isn't found.
  assert.equal((await owner.put(`${base}/screens/${screen}`, { show: { orders: true } })).json.code, 'has_tv')
  assert.equal((await owner.put(`/api/scene/venues/${V2}/screens/${made.id}`, { show: { orders: true } })).status, 404)
  const b = as(B.owner, ids.b)
  assert.equal((await b.post(base + '/screens', { name: 'X', show: { orders: true } })).status, 404)
  const theirs = await ok(b.post('/api/screens/designs', { name: 'Theirs' }))
  assert.equal((await owner.post(base + '/screens', { name: 'X', show: { design_id: theirs.id } })).status, 422)
  // Store tech alone doesn't make menu screens.
  assert.equal((await as('a-scene-support', ids.a).post(base + '/screens', { name: 'X', show: { orders: true } })).status, 403)

  // A TV takes it over with its name and boards, and it is that TV's from then on.
  const p = (await inject('POST', '/screen-api/pairings', { device: { width: 1920, height: 1080 } })).json
  await ok(owner.post('/api/screens/screens/claim', { code: p.code, screen_id: made.id }))
  assert.equal((await owner.put(`${base}/screens/${made.id}`, { show: { orders: true } })).json.code, 'has_tv')
  await ok(owner.delete('/api/screens/screens/' + made.id))
  assert.equal((await ok(owner.get(base))).links.some(l => l.place === 'menu-screens:2'), false)
})
