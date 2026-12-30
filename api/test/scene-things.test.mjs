// A group's own things for the store designer's list (29 Dec 2026, migration
// 437): /api/scene/things keeps what was built from a photo for every venue of the group,
// takes nothing that can't be drawn, and is the group's alone. A floor plan holds its own copy.
import test from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { MAX_OWN, ownThing } from '../../shared/scene/own.js'
import { addThing, emptyRoom, find } from '../../shared/scene/edit.js'
import { isMade, madeThing } from '../../shared/scene/made.js'

const URL = '/api/scene/things'
const made = { size: [600, 900, 400], parts: [{ name: 'Body', of: 'paint', colour: 0xaa3322 }], shapes: [{ kind: 'box', part: 0, at: [0, 450, 0], size: [600, 900, 400] }] }
const { key: _k, name: _n, ...thing } = madeThing('Box', made)
const picture = 'data:image/webp;base64,UklGRg=='
let ids, V, owner, watcher, limited, other
test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  other = as(B.owner, ids.b)
  V = (await ok(owner.post('/api/venues', { name: 'Zq Corner', slug: 'zq-things', timezone: 'Europe/London', currency: 'GBP' }))).id
  // Store tech at View, and at Manage for one venue only.
  for (const [key, level, only] of [['watcher', 'view', false], ['limited', 'manage', true]]) {
    const role = await ok(owner.post('/api/access/roles', { key: 'things_' + key, label: 'Things ' + key, permissions: { pos_setup: level } }))
    const [u] = await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id, venues_limited) VALUES (${ids.a}, ${'things-' + key + '@test.local'}, 'operator', ${'a-things-' + key}, ${role.id}, ${only}) RETURNING id`
    if (only) await sql`INSERT INTO user_venues (tenant_id, user_id, venue_id) VALUES (${ids.a}, ${u.id}, ${V})`
  }
  watcher = as('a-things-watcher', ids.a)
  limited = as('a-things-limited', ids.a)
})
test.after(closeApp)
const refused = async (asked, status, what = '') => { const res = await asked; assert.equal(res.status, status, what + ' ' + JSON.stringify(res.body)) }

test('kept, listed newest first, renamed and taken off', async () => {
  const one = await ok(owner.post(URL, { name: ' Cake stand ', thing, picture }))
  const two = await ok(owner.post(URL, { name: 'Menu holder', thing }))
  assert.deepEqual([one.name, one.thing, one.picture, two.picture], ['Cake stand', thing, picture, null])
  assert.deepEqual((await ok(watcher.get(URL))).things.map(t => t.name), ['Menu holder', 'Cake stand'], 'who may look at the plan sees them')
  assert.equal((await ok(owner.patch(URL + '/' + one.id, { name: 'Tall cake stand' }))).name, 'Tall cake stand')
  await ok(owner.delete(URL + '/' + two.id))
  assert.deepEqual((await ok(owner.get(URL))).things.map(t => t.name), ['Tall cake stand'])
  await refused(owner.delete(URL + '/' + two.id), 404)
})

test('a plan with one is saved, and keeps it when it goes off the list', async () => {
  const [row] = (await ok(owner.get(URL))).things
  const { plan, id } = addThing(emptyRoom({ wide: 8000, deep: 6000 }), ownThing(row), [4000, 3000])
  const at = `/api/scene/venues/${V}/plan`
  await ok(owner.put(at, { plan }))
  await ok(owner.delete(URL + '/' + row.id))
  assert.deepEqual(find((await ok(owner.get(at))).plan, id).options.made, made)
  const broken = { ...plan, items: plan.items.map(i => ({ ...i, options: { made: { ...made, shapes: [{ ...made.shapes[0], kind: 'code' }] } } })) }
  await refused(owner.put(at, { plan: broken }), 422)
})

test('what can\'t be drawn, a full list and those who may not are refused', async () => {
  for (const [what, body] of [['a till', { name: 'x', thing: { ...thing, kind: 'till' } }], ['shapes too large', { name: 'x', thing: { ...thing, options: { made: { ...made, size: [1, 1, 1e9] } } } }], ['a letter that can\'t be kept', { name: 'a\u0000b', thing }]]) await refused(owner.post(URL, body), 422, what)
  for (const [what, body] of [['no name', { name: ' ', thing }], ['a picture elsewhere', { name: 'x', thing, picture: 'https://example.com/a.png' }], ['more', { name: 'x', thing, more: 1 }], ['nothing', {}]]) await refused(owner.post(URL, body), 400, what)
  await refused(watcher.post(URL, { name: 'x', thing }), 403)
  await sql`INSERT INTO scene_things (tenant_id, name, thing) SELECT ${ids.a}, 'n' || g, ${sql.json(thing)} FROM generate_series(1, ${MAX_OWN}) g`
  await refused(owner.post(URL, { name: 'one more', thing }), 422, 'full')
})

test('someone limited to certain venues reads the list, changes nothing on it, and puts what they built on their own plan', async () => {
  const [row] = (await ok(limited.get(URL))).things
  await refused(limited.post(URL, { name: 'mine', thing }), 403)
  await refused(limited.patch(URL + '/' + row.id, { name: 'mine' }), 403)
  await refused(limited.delete(URL + '/' + row.id), 403)
  assert.equal((await ok(owner.get(URL))).things.length, MAX_OWN)
  const { plan, id } = addThing(emptyRoom({ wide: 8000, deep: 6000 }), madeThing('Theirs', made), [4000, 3000])
  await ok(limited.put(`/api/scene/venues/${V}/plan`, { plan }))
  assert.match(find((await ok(limited.get(`/api/scene/venues/${V}/plan`))).plan, id).name, /^Theirs/)
})

test('a plan full of them is more than the usual megabyte and is still saved', async () => {
  // As many shapes as a plan may hold, each with everything a shape can say.
  const shape = { kind: 'cut', part: 0, at: [-1234.5, 1234.5, -234.5], size: [0, 0, 123.5], turn: [-12.5, 12.5, -12.5], points: Array.from({ length: 12 }, (_, i) => [Math.round(Math.cos(i / 6 * Math.PI) * 1000), Math.round(Math.sin(i / 6 * Math.PI) * 1000)]) }
  const big = { size: [3000, 3000, 3000], parts: made.parts, shapes: Array.from({ length: 80 }, () => shape) }
  assert.ok(isMade(big))
  let plan = emptyRoom({ wide: 39000, deep: 39000 })
  for (let i = 0; i < 75; i += 1) ({ plan } = addThing(plan, madeThing('Big ' + i, big), [2500 + (i % 10) * 3500, 2500 + Math.floor(i / 10) * 4000]))
  assert.ok(JSON.stringify(plan).length > 1024 * 1024)
  await ok(owner.put(`/api/scene/venues/${V}/plan`, { plan }))
})

test('another group\'s are not there, by list or by id', async () => {
  const [row] = (await ok(owner.get(URL))).things
  assert.deepEqual((await ok(other.get(URL))).things, [])
  await refused(other.patch(URL + '/' + row.id, { name: 'mine' }), 404)
  await refused(other.delete(URL + '/' + row.id), 404)
})

test('a neon sign is kept with a picture from the group\'s own Media only', async () => {
  const { neonThing } = await import('../../shared/scene/neon.js')
  const sign = url => { const { key, name, ...rest } = neonThing('Late bar', url, 1200, 2); return { name: 'Late bar', thing: rest } }
  await refused(owner.post(URL, sign('/uploads/nobody/late.png')), 422, 'no such picture')
  await sql`INSERT INTO media_items (tenant_id, url, storage_key, filename, mimetype, bytes) VALUES (${ids.b}, '/uploads/other/late.png', 'other/late.png', 'late.png', 'image/png', 1), (${ids.a}, '/uploads/ours/late.png', 'ours/late.png', 'late.png', 'image/png', 1)`
  await refused(owner.post(URL, sign('/uploads/other/late.png')), 422, 'another group\'s picture')
  await sql`DELETE FROM scene_things WHERE tenant_id = ${ids.a}` // full, from the tests before
  const row = await ok(owner.post(URL, sign('/uploads/ours/late.png')))
  assert.equal(row.thing.options.image, '/uploads/ours/late.png')
  await ok(owner.delete(URL + '/' + row.id))
})
