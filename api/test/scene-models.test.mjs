// A group's own 3D models (29 Dec 2026, migration 439): /api/scene/models keeps what a
// browser made of a GLB file, written anew, for the group alone. A plan and the group's
// list may only name one that is kept; one nothing names goes when the group has as many
// as it may; a practice copy has its own.
import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { as, ok, sql, closeApp, getApp } from './support/app.mjs'
import { resetAndSeed, A, B, PLATFORM } from './support/seed.mjs'
import { sendModel as send } from './support/fixtures/scene.mjs'
import { MAX_MODELS, MAX_SENT, openModel, ownModelThing, packModel } from '../../shared/scene/model.js'
import { addThing, emptyRoom, find } from '../../shared/scene/edit.js'

let ids, V, W, VB, owner, watcher, limited, other, png
const refused = async (asked, status, what = '') => { const res = await asked; assert.equal(res.status, status, what + ' ' + JSON.stringify(res.body)); return res }
/** A picture on a triangle; `mark` makes another of it. */
const model = (mark, looks) => packModel({
  size: [0.5, 0.9, 0.5 + mark / 1000], looks: looks ?? [{ colour: png, roughness: 0.5, metalness: 0 }],
  sets: [{ look: 0, at: Uint16Array.of(0, 0, 0, 65535, 0, 0, 0, 65535, 0), normal: Int8Array.of(0, 0, 0, 0, 0, 0), index: Uint16Array.of(0, 1, 2), uv: [0, 0, 1, 1], where: Uint16Array.of(0, 0, 65535, 0, 0, 65535), paint: 0xffffff }],
})
const get = async (sub, tenant, id) => { const res = await (await getApp()).inject({ url: '/api/scene/models/' + id, headers: { authorization: 'Bearer test:' + sub, 'x-tenant-id': tenant } }); return { status: res.statusCode, headers: res.headers, bytes: res.rawPayload } }
const onPlan = kept => addThing(emptyRoom({ wide: 8000, deep: 6000 }), ownModelThing('Lounge chair', kept, [500, 900, 500]), [4000, 3000])

test.before(async () => {
  ids = await resetAndSeed()
  png = new Uint8Array(await sharp({ create: { width: 1500, height: 750, channels: 3, background: '#a04020' } }).withMetadata({ exif: { IFD0: { Copyright: 'secret-words' } } }).png().toBuffer())
  owner = as(A.owner, ids.a)
  other = as(B.owner, ids.b)
  const venue = async (who, name, slug) => (await ok(who.post('/api/venues', { name, slug, timezone: 'Europe/London', currency: 'GBP' }))).id
  ;[V, W, VB] = [await venue(owner, 'Zq Corner', 'zq-models'), await venue(owner, 'Zq Square', 'zq-models-2'), await venue(other, 'Zq Other', 'zq-models-3')]
  for (const [key, level, only] of [['watcher', 'view', false], ['limited', 'manage', true]]) {
    const role = await ok(owner.post('/api/access/roles', { key: 'models_' + key, label: 'Models ' + key, permissions: { pos_setup: level } }))
    const [u] = await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id, venues_limited) VALUES (${ids.a}, ${'models-' + key + '@test.local'}, 'operator', ${'a-models-' + key}, ${role.id}, ${only}) RETURNING id`
    if (only) await sql`INSERT INTO user_venues (tenant_id, user_id, venue_id) VALUES (${ids.a}, ${u.id}, ${V})`
  }
  watcher = as('a-models-watcher', ids.a)
  limited = as('a-models-limited', ids.a)
})
test.after(closeApp)

let kept
test('kept as it is drawn: its pictures made again, nothing else of what was sent', async () => {
  const res = await send(A.owner, ids.a, model(0))
  assert.equal(res.status, 201, JSON.stringify(res.body))
  kept = res.body
  assert.deepEqual([Object.keys(kept).sort(), kept.faces], [['faces', 'id'], 1])
  const back = await get('a-models-watcher', ids.a, kept.id)
  assert.deepEqual([back.status, back.headers['content-type'], back.headers['x-content-type-options']], [200, 'application/octet-stream', 'nosniff'])
  assert.match(back.headers['cache-control'], /private/)
  const { bytes } = back
  const read = openModel(new Uint8Array(bytes))
  const picture = await sharp(read.looks[0].colour).metadata()
  assert.deepEqual([picture.format, picture.width, picture.height], ['webp', 1024, 512])
  assert.equal(bytes.includes('secret-words'), false)
  assert.deepEqual((await send(A.owner, ids.a, model(0))).body, kept, 'the same one again is the one there is')
  const [row] = await sql`SELECT licence_by FROM scene_models WHERE id = ${kept.id}`
  assert.ok(row.licence_by, 'who said the group may use it')
})

test('another group\'s is not there, to look at or to put on a plan or a list', async () => {
  assert.equal((await get(B.owner, ids.b, kept.id)).status, 404)
  assert.equal((await get(A.owner, ids.a, 'x')).status, 400)
  const { key, name, ...thing } = ownModelThing('Chair', kept, [500, 900, 500])
  await refused(other.post('/api/scene/things', { name: 'Chair', thing }), 422)
  await refused(other.put(`/api/scene/venues/${VB}/plan`, { plan: onPlan(kept).plan }), 422)
  await refused(owner.post('/api/scene/things', { name: 'Chair', thing: { ...thing, options: { model: { ...kept, faces: 2 } } } }), 422, 'it says it is smaller than it is')
  const row = await ok(owner.post('/api/scene/things', { name: 'Chair', thing }))
  await ok(owner.delete('/api/scene/things/' + row.id))
})

test('what can\'t be drawn, no right to use it, and those who may not', async () => {
  const says = async (asked, status, words) => { const r = await asked; assert.equal(r.status, status, JSON.stringify(r.body)); if (words) assert.match(JSON.stringify(r.body), words) }
  await says(send(A.owner, ids.a, model(1), {}), 400, /right to use/)
  await says(send(A.owner, ids.a, null), 400, /Choose/)
  await says(send(A.owner, ids.a, new TextEncoder().encode('glTF and then something else altogether')), 422, /can't be drawn/)
  await says(send(A.owner, ids.a, model(1, [{ colour: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg">') }])), 422)
  await says(send(A.owner, ids.a, new Uint8Array(MAX_SENT + 10)), 413)
  await says(send('a-models-watcher', ids.a, model(1)), 403)
  await refused(owner.post('/api/scene/models', { licence: 'yes' }), 400)
  assert.equal((await sql`SELECT count(*)::int AS n FROM scene_models`)[0].n, 1)
})

test('someone limited to certain venues adds one for their own plan', async () => {
  const mine = await send('a-models-limited', ids.a, model(2))
  assert.equal(mine.status, 201, JSON.stringify(mine.body))
  assert.equal((await get('a-models-limited', ids.a, mine.body.id)).status, 200)
  const { plan, id } = onPlan(mine.body)
  await ok(limited.put(`/api/scene/venues/${V}/plan`, { plan }))
  assert.deepEqual(find((await ok(limited.get(`/api/scene/venues/${V}/plan`))).plan, id).options.model, mine.body)
  assert.equal((await ok(watcher.get(`/api/scene/venues/${V}/plan`))).plan.items.some(i => i.kind === 'model'), true)
})

test('those nothing has go when the group is full, and one more than that is refused', async () => {
  const [listed, before] = [(await send(A.owner, ids.a, model(3))).body, (await send(A.owner, ids.a, model(4))).body]
  const { key, name, ...thing } = ownModelThing('Listed', listed, [500, 900, 500])
  await ok(owner.post('/api/scene/things', { name: 'Listed', thing }))
  const at = `/api/scene/venues/${W}/plan`
  await ok(owner.put(at, { plan: onPlan(before).plan })); await ok(owner.put(at, { plan: onPlan(kept).plan })) // the first is one from before
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM scene_models WHERE tenant_id = ${ids.a}`
  await sql`INSERT INTO scene_models (tenant_id, file, faces, sha256) SELECT ${ids.a}, '\\x00', 1, 'n' || g FROM generate_series(1, ${MAX_MODELS - n}) g`
  const full = await send(A.owner, ids.a, model(5))
  assert.equal(full.status, 422, 'all of them came today')
  assert.match(JSON.stringify(full.body), /the most it can have/)
  await sql`UPDATE scene_models SET created_at = now() - interval '2 days'`
  // By someone who sees one venue: the others' plans keep theirs.
  assert.equal((await send('a-models-limited', ids.a, model(5))).status, 201)
  const left = await sql`SELECT id FROM scene_models WHERE tenant_id = ${ids.a}`
  assert.equal(left.length, n + 1)
  for (const m of [kept, listed, before]) assert.ok(left.some(r => r.id === m.id))
})

test('a practice copy has its own', async () => {
  const to = (await ok(as(PLATFORM, ids.a).post('/api/platform/tenants', { name: 'Practice models', slug: 'practice-models', auto_provision: false, is_practice: true }))).id
  await ok(as(PLATFORM, to).post(`/api/platform/tenants/${to}/copy-venue`, { copy: W }))
  const [p] = await sql`SELECT plan FROM scene_plans WHERE tenant_id = ${to}`
  const { model: m } = p.plan.items.find(i => i.kind === 'model').options
  assert.notEqual(m.id, kept.id)
  const [[was], [now]] = await Promise.all([sql`SELECT file FROM scene_models WHERE id = ${kept.id}`, sql`SELECT file, tenant_id FROM scene_models WHERE id = ${m.id}`])
  assert.equal(now.tenant_id, to)
  assert.ok(now.file.equals(was.file))
})
