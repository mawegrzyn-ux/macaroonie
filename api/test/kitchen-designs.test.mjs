// Kitchen screen designs (migration 355, routes/kitchenDesigns.js; KDS
// designer plan wave 1). Checked here: who may read and change designs; the
// first of a group is its default; the cap and taken names; a save is cleaned
// (never-hidden parts can't be switched off) and only warns; a stale save is
// refused; copy and make default; what can't be deleted; another group's
// designs are never touched or copied; the screens' config carries the looks
// (the venue colours are gone); the test bench's data. A screen's own pick
// goes through the till's device settings (T2: posSetup.js), tested here too:
// another group's design refused, the pick in the screen's config, a screen
// brought back after its design went, the venue settings without colours.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { linkDevice } from './support/devices.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { KDS_DESIGNS_MAX, lookFor } from '../../shared/pos/kitchenLook.js'

const BASE = '/api/pos/kds-designs'
let ids, owner, other, V, screen, theirs

/** A paired device's request. */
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

async function bench(token) {
  const app = await getApp()
  const res = await app.inject({
    method: 'GET', url: '/pos-api/kitchen-test?token=' + encodeURIComponent(token),
    headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET },
  })
  return { status: res.statusCode, json: res.json() }
}

const list = async (client = owner) => ok(client.get(BASE))
const byName = async name => (await list()).designs.find(d => d.name === name)
const save = (d, look, client = owner, extra = {}) => client.put(`${BASE}/${d.id}`, { name: d.name, look, version: d.version, ...extra })
/** A kitchen screen's own pick (T2), through the till's device settings: the whole settings, as Store tech sends them. */
const pick = (d, designId, client = owner) => client.patch(`/api/pos/devices/${d.device_id}`, { settings: { kds_design_id: designId } })

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  other = as(B.owner, ids.b)
  V = filled.ids.venue
  screen = await linkDevice(owner, V, { kind: 'kds', name: 'Zqd Grill screen' })
  // The other group makes designs of its own (no fixtures there).
  theirs = await ok(other.post(BASE, { name: 'Yyd Their look' }))
})
after(closeApp)

test('Store tech view reads designs; only manage changes them; a group\'s first design is its default', async () => {
  const role = await ok(owner.post('/api/access/roles', { key: 'zqd_view', label: 'Store tech view', permissions: { pos_setup: 'view' } }))
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id) VALUES (${ids.a}, 'zqd-view@test.local', 'operator', 'zqd-view', ${role.id})`
  const viewer = as('zqd-view', ids.a)
  const seen = await list(viewer)
  assert.equal(seen.max, KDS_DESIGNS_MAX)
  assert.ok(Array.isArray(seen.section_names) && seen.section_names.length > 0, 'the group\'s menu section names')
  const pass = seen.designs.find(d => d.name === 'Zqx Pass look')
  assert.ok(pass, 'the fixtures\' design')
  assert.equal(pass.is_default, true, 'the fixtures made it first')
  assert.equal(seen.designs.filter(d => d.is_default).length, 1)
  assert.equal(pass.look.course_bands, true)
  assert.equal(pass.look.colours.states.allergy, '#b91c1c')
  // Every screen with no pick of its own is on the default.
  assert.ok(pass.used_on.screens.some(s => s.id === screen.id && s.own === false && s.venue_id === V && s.venue_name))
  assert.ok(pass.used_on.venues >= 1)
  for (const [method, url, body] of [
    ['post', BASE, { name: 'Zqd nope' }],
    ['put', `${BASE}/${pass.id}`, { name: pass.name, look: pass.look, version: pass.version }],
    ['put', `${BASE}/${pass.id}/default`, {}],
    ['delete', `${BASE}/${pass.id}`, undefined],
  ]) {
    const res = await viewer[method](url, body)
    assert.equal(res.status, 403, method + ' ' + url)
  }
  assert.equal((await as(A.operator, ids.a).get(BASE)).status, 403, 'no Store tech: nothing to read')
  // The other group's first design was made its default; its second isn't.
  assert.equal(theirs.is_default, true)
  assert.equal(theirs.version, 1)
  assert.deepEqual(theirs.used_on, { screens: [], venues: 0 })
  const second = await ok(other.post(BASE, { name: 'Yyd Second' }))
  assert.equal(second.is_default, false)
  assert.equal(second.look.head.number, true, 'a new design is the Standard look')
  await ok(other.delete(`${BASE}/${second.id}`))
})

test('at most 20 designs; a name taken in any case is refused', async () => {
  const have = (await list()).designs.length
  const made = []
  for (let i = have; i < KDS_DESIGNS_MAX; i++) made.push(await ok(owner.post(BASE, { name: 'Zqd cap ' + i })))
  const over = await owner.post(BASE, { name: 'Zqd one too many' })
  assert.equal(over.status, 422)
  assert.equal(over.json.code, 'max')
  for (const d of made) await ok(owner.delete(`${BASE}/${d.id}`))

  const taken = await owner.post(BASE, { name: 'zqx PASS LOOK' })
  assert.equal(taken.status, 422)
  assert.equal(taken.json.code, 'name')
  const grill = await byName('Zqx Grill look')
  const renamed = await save({ ...grill, name: '  ZQX pass look ' }, grill.look)
  assert.equal(renamed.status, 422, 'a rename onto another design\'s name')
  assert.equal(renamed.json.code, 'name')
  assert.equal((await owner.post(BASE, { name: '' })).status, 400)
  assert.equal((await owner.post(BASE, { name: 'x'.repeat(61) })).status, 400)
})

test('a save is the whole design, cleaned, with warnings that never refuse it', async () => {
  const grill = await byName('Zqx Grill look')
  assert.equal((await owner.put(`${BASE}/${grill.id}`, { name: grill.name, version: grill.version })).status, 400, 'no look: refused, never a part-save')
  assert.equal((await owner.put(`${BASE}/${grill.id}`, { name: grill.name, look: grill.look })).status, 400, 'no version')
  const res = await save(grill, {
    colours: { states: { todo: '#123456', held: 'grey', option_added: '#fde047' }, sections: [{ name: ' Zqx Sides ', colour: '#FFCC00' }] },
    head: { covers: false, timer: false, title: false },
    body: { allergies: false, notes: false, seats: false },
    course_bands: true,
    font_size: 4,
  })
  assert.equal(res.status, 200, res.body)
  const d = res.json
  assert.equal(d.version, grill.version + 1)
  assert.deepEqual(d.look, {
    v: 1,
    colours: { states: { todo: '#123456', option_added: '#fde047' }, sections: [{ name: 'Zqx Sides', colour: '#ffcc00' }] },
    head: { number: true, covers: false, server: true, promised: true, source: true },
    body: { seats: false, elsewhere: true, route_lines: true },
    course_bands: true,
    type_edge: false,
  }, 'unknown keys, a colour that isn\'t a code and never-hidden parts are dropped')
  assert.deepEqual(d.problems.map(p => p.code), ['option'], 'the option colour reads badly on white: a warning, saved all the same')
  assert.match(d.problems[0].message, /^Option added: #fde047 reads \d\.\d to 1 on white/)
  assert.equal(d.updated_by, 'a-owner@test.local')
  const [row] = await sql`SELECT look, version FROM kds_designs WHERE id = ${grill.id} AND tenant_id = ${ids.a}`
  assert.deepEqual(row.look, d.look, 'stored cleaned, not as sent')
  assert.equal(row.version, d.version)
})

test('a save from an older version is refused as stale, naming who saved', async () => {
  const grill = await byName('Zqx Grill look')
  const first = await ok(save(grill, { ...grill.look, type_edge: true }))
  const second = await save(grill, { ...grill.look, course_bands: false })
  assert.equal(second.status, 409)
  assert.equal(second.json.code, 'stale')
  assert.equal(second.json.updated_by, first.updated_by)
  assert.ok(second.json.updated_at)
  assert.equal((await byName('Zqx Grill look')).look.type_edge, true, 'the first save stands')
})

test('copy keeps the look; make default moves the mark', async () => {
  const pass = await byName('Zqx Pass look')
  const copy = await ok(owner.post(BASE, { name: 'Zqd Copy of pass', copy_from: pass.id }))
  assert.deepEqual(copy.look, pass.look)
  assert.equal(copy.is_default, false)
  assert.equal(copy.version, 1)
  await ok(owner.put(`${BASE}/${copy.id}/default`, {}))
  let all = (await list()).designs
  assert.deepEqual(all.filter(d => d.is_default).map(d => d.id), [copy.id], 'exactly one default')
  assert.ok(all.find(d => d.id === copy.id).used_on.screens.some(s => s.id === screen.id), 'screens with no pick follow the default')
  assert.equal(all.find(d => d.id === pass.id).used_on.screens.length, 0)
  await ok(owner.put(`${BASE}/${copy.id}/default`, {}), 'already the default: nothing changes')
  await ok(owner.put(`${BASE}/${pass.id}/default`, {}))
  all = (await list()).designs
  assert.deepEqual(all.filter(d => d.is_default).map(d => d.id), [pass.id])
  await ok(owner.delete(`${BASE}/${copy.id}`))
})

test('the default can\'t be deleted, nor a design a screen picks; a free design can', async () => {
  const pass = await byName('Zqx Pass look')
  const res = await owner.delete(`${BASE}/${pass.id}`)
  assert.equal(res.status, 422)
  assert.equal(res.json.code, 'default')
  assert.equal(res.json.error, 'Make another design the default first')
  // The fixtures' screen picks the Grill look (T2).
  const grill = await byName('Zqx Grill look')
  const busy = await owner.delete(`${BASE}/${grill.id}`)
  assert.equal(busy.status, 422)
  assert.equal(busy.json.code, 'in_use')
  assert.deepEqual(busy.json.screens.map(x => [x.name, x.own]), [['Zqx Pass screen', true]])
  assert.match(busy.json.error, /^Zqx Pass screen at .+ uses this design: pick another design for it first$/)
  assert.ok(await byName('Zqx Grill look'), 'still there')
  const free = await ok(owner.post(BASE, { name: 'Zqd Free' }))
  await ok(owner.delete(`${BASE}/${free.id}`))
  assert.equal((await owner.delete(`${BASE}/${free.id}`)).status, 404)
})

test('another group\'s design is not found here, and never copied', async () => {
  const before = (await list()).designs.length
  for (const [method, url, body] of [
    ['put', `${BASE}/${theirs.id}`, { name: 'Zqd mine now', look: {}, version: theirs.version }],
    ['put', `${BASE}/${theirs.id}/default`, {}],
    ['delete', `${BASE}/${theirs.id}`, undefined],
    ['post', BASE, { name: 'Zqd stolen', copy_from: theirs.id }],
  ]) {
    const res = await owner[method](url, body)
    assert.equal(res.status, 404, method + ' ' + url)
  }
  assert.equal((await list()).designs.length, before, 'nothing made')
  // Nor a screen's pick (T2): through the device's settings, or its settings when linked.
  const theirsPick = await pick(screen, theirs.id)
  assert.equal(theirsPick.status, 422)
  assert.equal(theirsPick.json.code, 'kds_design')
  const shown = await device(screen, 'GET', '/pos-api/config')
  assert.equal(shown.json.device.settings.kds_design_id, undefined, 'the screen keeps what it had')
  await assert.rejects(linkDevice(owner, V, { kind: 'kds', name: 'Zqd Stolen look screen', settings: { kds_design_id: theirs.id } }), /422/)
  const [row] = await sql`SELECT name, is_default, version FROM kds_designs WHERE id = ${theirs.id}`
  assert.deepEqual(row, { name: 'Yyd Their look', is_default: true, version: 1 }, 'theirs is untouched')
  // And theirs list only their own.
  assert.deepEqual((await list(other)).designs.map(d => d.name), ['Yyd Their look'])
})

test('a kitchen screen\'s config carries the designs it may draw; the venue colours are gone', async () => {
  const pass = await byName('Zqx Pass look')
  const first = await device(screen, 'GET', '/pos-api/config')
  assert.equal(first.status, 200, first.body)
  const c = first.json
  const grill = await byName('Zqx Grill look')
  assert.equal(c.colours, undefined)
  assert.equal(c.look_default, pass.id)
  assert.deepEqual(Object.keys(c.looks).sort(), [pass.id, grill.id].sort(), 'the default and the fixtures\' screen\'s pick')
  assert.equal(lookFor(c, c.device.settings).id, pass.id, 'no pick of its own: the default')
  assert.equal(c.looks[pass.id].name, 'Zqx Pass look')
  assert.equal(c.looks[pass.id].look.course_bands, true)
  assert.equal(c.looks[pass.id].look.colours.states.allergy, '#b91c1c')
  assert.equal(Array.isArray(c.looks[pass.id].look.colours.sections), false, 'sections by id on a screen')
  // A save is a new config for the venue's screens.
  await ok(save(pass, { ...pass.look, type_edge: true }))
  const after = await device(screen, 'GET', '/pos-api/config?version=' + encodeURIComponent(c.version))
  assert.notEqual(after.json.unchanged, true, 'a design change is a new config')
  assert.equal(after.json.looks[pass.id].look.type_edge, true)
  const same = await device(screen, 'GET', '/pos-api/config?version=' + encodeURIComponent(after.json.version))
  assert.equal(same.json.unchanged, true, 'and steady while nothing changes')

  // A screen's own pick (K3, T2): this screen draws the Grill look, the venue's others still the default.
  const picked = await ok(pick(screen, grill.id))
  assert.equal(picked.settings.kds_design_id, grill.id)
  const mine = await device(screen, 'GET', '/pos-api/config?version=' + encodeURIComponent(after.json.version))
  assert.notEqual(mine.json.unchanged, true, 'a new pick is a new config for the screen')
  assert.equal(lookFor(mine.json, mine.json.device.settings).id, grill.id)
  const otherScreen = await linkDevice(owner, V, { kind: 'kds', name: 'Zqd Fryer screen' })
  const theirsNow = await device(otherScreen, 'GET', '/pos-api/config')
  assert.equal(lookFor(theirsNow.json, theirsNow.json.device.settings).id, pass.id)
  // Back to the default (null): the screen draws the default again.
  await ok(pick(screen, null))
  const back = await device(screen, 'GET', '/pos-api/config')
  assert.equal(lookFor(back.json, back.json.device.settings).id, pass.id)
  await ok(owner.delete(`/api/pos/devices/${otherScreen.device_id}`))
})

test('a screen brought back after its design was deleted comes back on the default', async () => {
  const look = await ok(owner.post(BASE, { name: 'Zqd Gone soon' }))
  const s = await linkDevice(owner, V, { kind: 'kds', name: 'Zqd Gone screen', settings: { kds_design_id: look.id } })
  assert.equal(s.device.settings.kds_design_id, look.id)
  await ok(owner.delete(`/api/pos/devices/${s.device_id}`))
  await ok(owner.delete(`${BASE}/${look.id}`), 'a removed screen doesn\'t hold its design')
  const again = await linkDevice(owner, V, { kind: 'kds', deviceId: s.device_id })
  assert.equal(again.device.id, s.device_id, 'the same screen, brought back')
  assert.equal(again.device.settings.kds_design_id, null)
  const c = await device(again, 'GET', '/pos-api/config')
  assert.equal(c.status, 200)
  assert.equal(lookFor(c.json, c.json.device.settings).name, 'Zqx Pass look')
  await ok(owner.delete(`/api/pos/devices/${s.device_id}`))
})

test('the venue settings no longer keep ticket colours (T2)', async () => {
  const res = await owner.patch(`/api/pos/venues/${V}/settings`, { kds_colours: { states: { todo: '#123456' }, sections: [] } })
  assert.equal(res.status, 200, 'an old client\'s colours are stripped, not refused')
  assert.equal('kds_colours' in res.json, false)
  const setup = await ok(owner.get(`/api/pos/venues/${V}/setup`))
  assert.equal('kds_colours' in setup.settings, false)
  const cols = await sql`SELECT 1 FROM information_schema.columns WHERE table_name = 'pos_settings' AND column_name = 'kds_colours'`
  assert.equal(cols.length, 0, 'the column is gone (migration 356)')
})

test('the test bench\'s data has the looks and the venue\'s sections', async () => {
  const link = await ok(owner.post(`/api/pos/venues/${V}/kitchen-test`, {}))
  const res = await bench(link.token)
  assert.equal(res.status, 200)
  const d = res.json
  const pass = await byName('Zqx Pass look')
  assert.equal(d.colours, undefined)
  assert.equal(d.look_default, pass.id)
  assert.ok(d.looks[pass.id])
  assert.ok(d.sections.length > 0 && d.sections.every(s => s.id && typeof s.title === 'string'), 'every section by id and name')
})
