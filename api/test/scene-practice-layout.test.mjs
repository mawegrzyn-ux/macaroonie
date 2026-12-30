// A practice copy's floor plan used at its live venue (services/sceneSvc.js
// useLayout(), docs/RESTAURANT_SCENE.md 29): only when it is asked for, by
// someone who may change the live one, as it was shown to them; the plan before
// it is kept, the devices stay as they are and stand where they do in the copy,
// and it can be taken back. By Pepper too, wherever the person is. And bringing
// the copy up to date keeps the plan that was tried out there.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, sql, getApp, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { linkDevice } from './support/devices.mjs'
import { makeContext } from '../src/ai/context.js'
import { audienceTools, parseInput } from '../src/ai/tools/index.js'
import { atPractice } from '../src/config/venueLimit.js'
import { SAMPLE_PLAN } from '../../shared/scene/plans/sample.js'
import { addThing } from '../../shared/scene/edit.js'
import { GROUPS } from '../../shared/scene/things.js'

const NORTH = 'pl-north', LOOKS = 'pl-looks'
const thing = key => GROUPS.flatMap(g => g.things).find(t => t.key === key)
const quiet = { info() {}, warn() {}, error() {}, debug() {} }
let ids, owner, V, other, P, at, till, S, tried
const base = () => '/api/practice-location/' + P + '/layout'
const plan = async (v = V, h) => ok(owner.get(`/api/scene/venues/${v}/plan`, undefined, h))
const versions = async (v = V, h) => (await ok(owner.get(`/api/scene/venues/${v}/plan/versions`, undefined, h))).versions
const placed = async (v = V, h) => Object.fromEntries((await ok(owner.get('/api/scene/venues/' + v, undefined, h))).links.map(l => [l.place, l.device_id ?? l.screen_id]))
const seen = d => ({ live_version: d.live_version, practice_version: d.practice_version })
const devices = () => sql`SELECT id, name, settings, revoked_at FROM pos_devices WHERE venue_id = ${V} ORDER BY id`
const login = async (sub, role, permissions, venues) => {
  const r = await ok(owner.post('/api/access/roles', { key: sub, label: sub, permissions }))
  const [{ id }] = await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id) VALUES (${ids.a}, ${sub + '@test.local'}, ${role}, ${sub}, ${r.id}) RETURNING id`
  if (venues) await ok(owner.put(`/api/team/${id}/venues`, { venue_ids: venues, stock: {} }))
  return as(sub, ids.a)
}

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  V = (await ok(owner.post('/api/venues', { name: 'Ware', slug: 'ware', timezone: 'Europe/London' }))).id
  other = (await ok(owner.post('/api/venues', { name: 'North', slug: 'north', timezone: 'Europe/London' }))).id
  till = (await linkDevice(owner, V, { name: 'Front till' })).id
  S = (await ok(owner.post('/api/screens/screens', { venue_id: V, name: 'Window' }))).id
  await ok(owner.put(`/api/scene/venues/${V}/plan`, { plan: SAMPLE_PLAN }))
  await ok(owner.put(`/api/scene/venues/${V}/links`, { links: [{ place: 'menu-screens:1', screen_id: S }, { place: 'till-1', device_id: till }] }))
  P = (await ok(owner.post('/api/practice-location', { copy: V }))).id
  at = { 'x-practice-venue': P }
  // Tried out in practice: one till, a plant and a second place for a till, and the screen one to the right.
  const more = addThing(addThing(SAMPLE_PLAN, thing('plant'), [3000, 6000]).plan, thing('till'), [3000, 2200]).plan
  tried = { ...more, items: more.items.filter(i => i.id !== 'drinks-machine') }
})
after(closeApp)

test('just copied the two are the same; what is tried out there says what it would change, from either side', async () => {
  const d = await ok(owner.get(base()))
  assert.deepEqual([d.same, d.lines, d.live.name, d.practice.id], [true, [], 'Ware', P])
  await ok(owner.put(`/api/scene/venues/${P}/plan`, { plan: tried }, at))
  const its = await placed(P, at)
  await ok(owner.put(`/api/scene/venues/${P}/links`, { links: [{ place: 'menu-screens:2', screen_id: its['menu-screens:1'] }, { place: 'menu-screens:1', screen_id: null }] }, at))
  const [here, there] = [await ok(owner.get(base())), await ok(owner.get(base(), undefined, at))]
  assert.deepEqual(here, there)
  assert.equal(here.same, false)
  assert.match(here.lines.join(' '), /New: .*[Pp]lant.*Gone: Drinks machine\./)
  assert.deepEqual([here.places.length, here.unlinked], [1, 0])
  // Nothing at the live venue has changed by it.
  assert.deepEqual((await plan()).plan, (await sql`SELECT ${sql.json(SAMPLE_PLAN)}::jsonb AS p`)[0].p)
})

test('for someone who may change the live floor plan, at a venue that is theirs', async () => {
  const d = await ok(owner.get(base()))
  const looks = await login(LOOKS, 'operator', { pos_setup: 'view', ai_assistant: 'view' })
  assert.equal((await looks.get(base())).status, 200)
  assert.equal((await looks.post(base(), seen(d))).status, 403)
  assert.equal((await looks.post(base() + '/undo', { version: d.practice_version, kept: null, links: [] })).status, 403)
  const north = await login(NORTH, 'operator', { pos_setup: 'manage', ai_assistant: 'view' }, [other])
  for (const r of [await north.get(base()), await north.post(base(), seen(d)), await as(B.owner, ids.b).get(base()), await as(B.owner, ids.b).post(base(), seen(d))]) assert.equal(r.status, 404)
  assert.equal((await versions()).length, 0)
})

test('used at the live venue as it was shown, the plan before kept, each device where it stands in the copy', async () => {
  const [d, was] = [await ok(owner.get(base())), await devices()]
  const stale = await owner.post(base(), { ...seen(d), practice_version: crypto.randomUUID() })
  assert.equal(stale.status, 409)
  assert.match(JSON.stringify(stale), /plan_changed/)
  const done = await ok(owner.post(base(), seen(d), at))
  const [now, copy] = [await plan(), await plan(P, at)]
  assert.deepEqual([now.plan, now.version], [copy.plan, done.version])
  assert.deepEqual(await placed(), { 'till-1': till, 'menu-screens:2': S })
  assert.deepEqual(await devices(), was, 'no device or setting changed')
  assert.deepEqual((await versions()).map(v => v.id), [done.kept])
  assert.equal((await ok(owner.get(base()))).same, true)

  // Taken back, once: the plan and the places as they were.
  const undo = { version: done.version, kept: done.kept, links: done.before }
  await ok(owner.post(base() + '/undo', undo))
  assert.deepEqual([(await plan()).plan.items.length, await placed(), (await versions()).length], [SAMPLE_PLAN.items.length, { 'till-1': till, 'menu-screens:1': S }, 0])
  assert.equal((await owner.post(base() + '/undo', undo)).status, 409)
})

test('taking it back never puts another group\'s device or another venue\'s plan there', async () => {
  const d = await ok(owner.get(base()))
  const done = await ok(owner.post(base(), seen(d)))
  const theirs = (await ok(as(B.owner, ids.b).post('/api/screens/screens', { venue_id: (await ok(as(B.owner, ids.b).post('/api/venues', { name: 'Theirs', slug: 'theirs', timezone: 'Europe/London' }))).id, name: 'B' }))).id
  assert.equal((await owner.post(base() + '/undo', { version: done.version, kept: crypto.randomUUID(), links: [] })).status, 409)
  await ok(owner.post(base() + '/undo', { version: done.version, kept: done.kept, links: [...done.before, { place: 'menu-screens:3', device_id: null, screen_id: theirs }] }))
  assert.deepEqual(await placed(), { 'till-1': till, 'menu-screens:1': S })
})

test('Pepper says what is different, uses it on a card and takes it back, from the live side and from the copy', async () => {
  const run = async (name, input, step = 'run', where = null, sub = A.owner) => {
    const ctx = makeContext({
      app: await getApp(), channel: 'staff_mcp', tenantId: ids.a, log: quiet,
      auth: { authorization: 'Bearer test:' + sub }, principal: { sub, email: sub + '@test.local' }, actor: sub + '@test.local',
    })
    const t = audienceTools('staff').find(x => x.name === name)
    const go = async () => { try { return step === 'inverse' ? await t.inverse(ctx, input) : await t[step](ctx, parseInput(t, input)) } catch (err) { return { error: err.message, status: err.status } } }
    return where ? atPractice(where, 'the office is at the copy', go) : go()
  }
  const told = await run('practice_layout', {})
  assert.equal(told.error, undefined)
  assert.deepEqual([told.live_venue, told.new_places_without_a_device.length], ['Ware', 1])
  assert.match(told.different_in_practice.join(' '), /Gone: Drinks machine/)
  assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}/.test(JSON.stringify(told)), 'no ids')
  assert.match((await run('practice_layout', { venue: 'North' })).error, /North has no practice copy/)
  assert.equal((await run('use_practice_layout', {}, 'describe', null, LOOKS)).status, 403)
  for (const where of [null, P]) {
    const card = await run('use_practice_layout', { venue: 'Ware' }, 'describe', where)
    assert.match(card.title + ' ' + card.lines.join(' '), /^Use the practice layout at Ware\? New: .*Link one of the venue's own.*is kept as an earlier one\.$/)
    assert.match((await run('use_practice_layout', { venue: 'Ware', seen: 'another' }, 'run', where)).error, /changed since this card was made/)
    const done = await run('use_practice_layout', { venue: 'Ware', ...card.pin }, 'run', where)
    assert.match(done.message, /^Ware has the practice layout now\./)
    assert.equal((await ok(owner.get(base()))).same, true)
    assert.match((await run('use_practice_layout', {}, 'describe', where)).error, /nothing to change/)
    assert.match((await run('use_practice_layout', done._undo, 'inverse', where)).message, /from before/)
    assert.equal((await ok(owner.get(base()))).same, false)
  }
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM ai_actions WHERE tool = 'use_practice_layout' AND ok`
  assert.equal(n, 1, 'the one done from the live side is in the live record')
})

test('at a copy a change of Pepper\'s is made there, not at the live venue', async () => {
  const ctx = makeContext({ app: await getApp(), channel: 'staff_mcp', tenantId: ids.a, log: quiet, auth: { authorization: 'Bearer test:' + A.owner }, principal: { sub: A.owner }, actor: A.owner })
  const { callApi } = await import('../src/ai/context.js')
  const names = await atPractice(P, 'the office is at the copy', () => callApi(ctx, 'GET', '/api/venues'))
  assert.deepEqual(names.map(v => v.id), [P])
  assert.ok((await callApi(ctx, 'GET', '/api/venues')).every(v => v.id !== P))
})

test('brought up to date the copy has the live plan again, and what was tried out is one of its earlier plans', async () => {
  const before = (await versions(P, at)).length
  await ok(owner.post('/api/practice-location', { copy: V }))
  assert.equal((await ok(owner.get(base()))).same, true)
  const kept = await versions(P, at)
  assert.equal(kept.length, before + 1)
  assert.equal((await ok(owner.get(`/api/scene/venues/${P}/plan/versions/${kept[0].id}`, undefined, at))).plan.items.length, tried.items.length)
  // Again, with nothing changed: nothing more to keep.
  await ok(owner.post('/api/practice-location', { copy: V }))
  assert.equal((await versions(P, at)).length, before + 1)
})

test('a live venue with no floor plan takes the copy\'s, and has none again when it is taken back', async () => {
  const made = await ok(owner.post('/api/practice-location', { copy: other }))
  const url = '/api/practice-location/' + made.id + '/layout'
  const d = await ok(owner.get(url))
  assert.deepEqual([d.live_version, d.same], [null, false])
  const done = await ok(owner.post(url, seen(d)))
  assert.deepEqual([done.kept, (await plan(other)).plan.items.length], [null, SAMPLE_PLAN.items.length])
  await ok(owner.post(url + '/undo', { version: done.version, kept: null, links: done.before }))
  assert.equal((await owner.get(`/api/scene/venues/${other}/plan`)).status, 404)
  assert.equal((await owner.get('/api/practice-location/' + other + '/layout')).status, 404)
})
