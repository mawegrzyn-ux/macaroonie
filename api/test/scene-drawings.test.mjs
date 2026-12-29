// The drawings under a venue's floor plan (29 Dec 2026, migration 438):
// GET and PUT /api/scene/venues/:id/drawings keep one for each level, picture and
// place, for whoever sets up that venue's floor and nobody else.
import test from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'

const picture = 'data:image/jpeg;base64,/9j/4AAQSkZJRg=='
const drawing = (level, more = {}) => ({ level, x: -500, y: 0, wide: 15000, deep: 11000, picture, ...more })
let ids, V, W, URL, owner, watcher, limited, other
test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  other = as(B.owner, ids.b)
  const venue = slug => owner.post('/api/venues', { name: 'Zq ' + slug, slug: 'zq-' + slug, timezone: 'Europe/London', currency: 'GBP' })
  V = (await ok(venue('one'))).id
  W = (await ok(venue('two'))).id
  URL = `/api/scene/venues/${V}/drawings`
  for (const [key, level, only] of [['watcher', 'view', false], ['limited', 'manage', true]]) {
    const role = await ok(owner.post('/api/access/roles', { key: 'drawings_' + key, label: 'Drawings ' + key, permissions: { pos_setup: level } }))
    const [u] = await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id, venues_limited) VALUES (${ids.a}, ${'drawings-' + key + '@test.local'}, 'operator', ${'a-drawings-' + key}, ${role.id}, ${only}) RETURNING id`
    if (only) await sql`INSERT INTO user_venues (tenant_id, user_id, venue_id) VALUES (${ids.a}, ${u.id}, ${V})`
  }
  watcher = as('a-drawings-watcher', ids.a)
  limited = as('a-drawings-limited', ids.a)
})
test.after(closeApp)
const refused = async (asked, status, what = '') => { const res = await asked; assert.equal(res.status, status, what + ' ' + JSON.stringify(res.body)) }
const kept = async (who = owner, at = URL) => (await ok(who.get(at))).drawings.map(({ updated_at, updated_by, ...d }) => d)

test('one for each level, moved without sending its picture again, and gone when left out', async () => {
  assert.deepEqual(await kept(), [])
  await ok(owner.put(URL, { drawings: [drawing('ground'), drawing('level-2', { x: 10 })] }))
  assert.deepEqual(await kept(), [drawing('ground'), drawing('level-2', { x: 10 })])
  const { picture: _p, ...place } = drawing('ground', { x: 250, y: -40, wide: 15100 })
  await ok(owner.put(URL, { drawings: [place] }))
  assert.deepEqual(await kept(), [{ ...place, picture }])
  await ok(owner.put(URL, { drawings: [] }))
  assert.deepEqual(await kept(), [])
  await refused(owner.put(URL, { drawings: [place] }), 422, 'no picture to keep')
})

test('what isn\'t a drawing is refused, and nothing of the save stays', async () => {
  await ok(owner.put(URL, { drawings: [drawing('ground')] }))
  for (const [what, drawings] of [['a link', [drawing('ground', { picture: 'https://example.com/a.jpg' })]], ['a script', [drawing('ground', { picture: 'data:image/svg+xml;base64,AAAA' })]], ['too wide', [drawing('ground', { wide: 9e9 })]], ['two on a level', [drawing('ground'), drawing('ground')]], ['more', [drawing('ground', { more: 1 })]], ['no list', null]]) await refused(owner.put(URL, { drawings }), 400, what)
  const { picture: _p, ...none } = drawing('level-9')
  await refused(owner.put(URL, { drawings: [drawing('ground', { x: 999 }), none] }), 422)
  assert.deepEqual(await kept(), [drawing('ground')], 'all of it or none')
})

test('one as large as the page makes it is kept', async () => {
  const large = 'data:image/jpeg;base64,' + 'A'.repeat(2_300_000)
  await ok(owner.put(URL, { drawings: [drawing('ground', { picture: large })] }))
  assert.equal((await kept())[0].picture.length, large.length)
})

test('for who sets up that venue\'s floor, and no other', async () => {
  await refused(watcher.get(URL), 403)
  await refused(watcher.put(URL, { drawings: [] }), 403)
  await ok(limited.put(URL, { drawings: [drawing('ground')] }))
  assert.deepEqual(await kept(limited), [drawing('ground')])
  const theirs = `/api/scene/venues/${W}/drawings`
  await ok(owner.put(theirs, { drawings: [drawing('ground')] }))
  for (const asked of [limited.get(theirs), limited.put(theirs, { drawings: [] }), other.get(URL), other.put(URL, { drawings: [] })]) { const { status } = await asked; assert.ok([403, 404].includes(status), String(status)) }
  assert.equal((await kept(owner, theirs)).length, 1)
  assert.equal((await kept()).length, 1)
})

test('a venue\'s own go with it', async () => {
  await sql`DELETE FROM venues WHERE id = ${W}`.catch(() => {})
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM scene_drawings d WHERE NOT EXISTS (SELECT 1 FROM venues v WHERE v.id = d.venue_id)`
  assert.equal(n, 0)
})
