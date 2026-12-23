// A guest's visit to a kiosk played back with the design and the menu as the
// guest saw them (migration 400): a copy of a design each time it changes,
// the kiosk told which copy and menu releases it shows, both kept with the
// visit, and a playback link that gives exactly those whatever changed since.
// Older visits play back as before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID as u } from 'node:crypto'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { linkDevice } from './support/devices.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { menuSaveBody } from '../src/routes/menus.js'
import { withTenant } from '../src/config/db.js'
import { previewToken, readPreviewToken } from '../src/services/kioskSvc.js'
import { cleanUpJourneys } from '../src/services/kioskJourneySvc.js'
import { ulid } from '../../shared/pos/ids.js'

let ids, owner, venue, design, menu, puddings, kiosk, seen, mainsOnly
const D = { burger: u(), wings: u(), brownie: u() }
const S = { mains: u(), puddings: u() }

async function call(method, url, { device = null, body } = {}) {
  const app = await getApp()
  const res = await app.inject({
    method, url,
    headers: {
      ...(device ? { authorization: `Device ${device.device_id}.${device.secret}` } : {}),
      [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, ...(body ? { 'content-type': 'application/json' } : {}),
    },
    payload: body ? JSON.stringify(body) : undefined,
  })
  return { status: res.statusCode, json: res.json() }
}
const configOf = async device => {
  const r = await call('GET', '/pos-api/config', { device })
  assert.equal(r.status, 200, JSON.stringify(r.json))
  return r.json
}
const START = { screen: 'start', lang: 'en', basket: [], builder: null, value: 0, result: null }
function visit({ menus = [menu.id, puddings.id], ...extra } = {}) {
  return {
    id: ulid(), started_at: new Date().toISOString(), design_id: design.id, names: { [D.burger]: 'Burger' },
    events: [{ t: 0, k: 'vp', w: 1201, h: 1922, p: [1200, 1920], z: 0.6664 }, { t: 0, k: 'v', p: { ...START, menus, off: [] } }, { t: 900, k: 'v', p: { screen: 'menu', section: S.mains } }, { t: 5000, k: 'end', why: 'guest' }],
    ...extra,
  }
}
const send = async (device, ...sessions) => {
  const r = await call('POST', '/pos-api/kiosk/journeys', { device, body: { sessions } })
  assert.equal(r.status, 200, JSON.stringify(r.json))
  return r.json
}
const stored = async id => (await sql`SELECT * FROM kiosk_sessions WHERE id = ${id}`)[0]
const open = id => ok(owner.get(`/api/pos/kiosk-analytics/sessions/${id}`))
/** The config the playback of an opened visit loads. */
async function playback(opened) {
  const token = new URL(opened.replay.url).searchParams.get('kiosk_preview')
  const r = await call('GET', '/pos-api/kiosk-preview?token=' + encodeURIComponent(token))
  assert.equal(r.status, 200, JSON.stringify(r.json))
  return r.json
}
const versions = id => sql`SELECT id, name, settings, saved_by, saved_at FROM kiosk_design_versions WHERE design_id = ${id} ORDER BY saved_at, id`

async function makeMenu(name, slug, section, items) {
  const m = await ok(owner.post('/api/menus', { name, slug }))
  const body = menuSaveBody(await ok(owner.get('/api/menus/' + m.id)))
  body.is_published = true
  body.sections = [{ id: section, title: name, items }]
  await ok(owner.patch('/api/menus/' + m.id, body))
  await ok(owner.post(`/api/menus/${m.id}/publish`, {}))
  return m
}

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  venue = await ok(owner.post('/api/venues', { name: 'Ware', slug: 'ware', timezone: 'Europe/London' }))
  menu = await makeMenu('Mains', 'mains', S.mains, [
    { id: D.burger, name: 'Burger', price_pence: 850, is_orderable: true, image_url: '/uploads/burger.jpg' },
    { id: D.wings, name: 'Wings', price_pence: 600, is_orderable: true },
  ])
  puddings = await makeMenu('Puddings', 'puddings', S.puddings, [{ id: D.brownie, name: 'Brownie', price_pence: 400, is_orderable: true }])
  design = await ok(owner.post('/api/pos/kiosk-designs', { name: 'Bright', settings: { start: { headline: 'Hungry?' } } }))
  kiosk = await linkDevice(owner, venue.id, { kind: 'kiosk', name: 'Kiosk 1', settings: { design_id: design.id } })
})
test.after(closeApp)

test('a copy of a design each time it changes, and only then', async () => {
  const [d] = await ok(owner.get('/api/pos/kiosk-designs'))
  const first = await versions(d.id)
  assert.equal(first.length, 1, 'made with the design')
  assert.equal(first[0].name, 'Bright')
  assert.equal(first[0].settings.start.headline, 'Hungry?')
  assert.ok(first[0].saved_by, 'by the person who made it')

  // Saved again as it is, shared, unshared: no new copy.
  await ok(owner.put('/api/pos/kiosk-designs/' + d.id, { name: d.name, settings: d.settings }))
  await ok(owner.put(`/api/pos/kiosk-designs/${d.id}/share`, { venue_id: venue.id }))
  await ok(owner.delete(`/api/pos/kiosk-designs/${d.id}/share`))
  assert.equal((await versions(d.id)).length, 1)

  // A design of its own: changed by an admin, renamed, and changed by a migration (nobody's).
  const other = await ok(owner.post('/api/pos/kiosk-designs', { name: 'Other', settings: {} }))
  await ok(as(A.admin, ids.a).put('/api/pos/kiosk-designs/' + other.id, { name: 'Other', settings: { start: { headline: 'Two' } } }))
  await ok(owner.put('/api/pos/kiosk-designs/' + other.id, { name: 'Other, renamed', settings: { start: { headline: 'Two' } } }))
  await sql`UPDATE kiosk_designs SET settings = settings || '{"moved": true}' WHERE id = ${other.id}`
  const all = await versions(other.id)
  assert.deepEqual(all.map(v => [v.name, v.settings.start.headline || '', !!v.settings.moved]), [['Other', '', false], ['Other', 'Two', false], ['Other, renamed', 'Two', false], ['Other, renamed', 'Two', true]])
  assert.notEqual(all[1].saved_by, all[0].saved_by)
  assert.equal(all[2].saved_by, all[0].saved_by)
  assert.equal(all[3].saved_by, null)
  await ok(owner.delete('/api/pos/kiosk-designs/' + other.id))

  // Another group sees none of them.
  assert.equal((await withTenant(ids.b, tx => tx`SELECT count(*)::int AS n FROM kiosk_design_versions`))[0].n, 0)
  assert.ok((await withTenant(ids.a, tx => tx`SELECT count(*)::int AS n FROM kiosk_design_versions`))[0].n >= 5)
})

test('the kiosk is told which copy and releases it shows, and sends them with a visit', async () => {
  const config = await configOf(kiosk)
  const releases = await sql`SELECT id, menu_id FROM menu_releases WHERE tenant_id = ${ids.a}`
  assert.deepEqual(config.copies, { design_version_id: (await versions(design.id)).at(-1).id, release_ids: [menu, puddings].map(m => releases.find(r => r.menu_id === m.id).id) })
  // A preview is of now: nothing to keep.
  const link = await ok(owner.post(`/api/pos/kiosk-designs/${design.id}/preview`, { venue_id: venue.id }))
  assert.equal((await call('GET', '/pos-api/kiosk-preview?token=' + encodeURIComponent(link.token))).json.copies, null)

  assert.deepEqual(config.menus.map(m => m.release_id), config.copies.release_ids, 'each menu says its own')
  seen = visit({ copies: config.copies })
  // A guest there while the puddings weren't on (Menu times).
  mainsOnly = visit({ copies: config.copies, menus: [menu.id] })
  assert.equal((await send(kiosk, seen, mainsOnly)).saved, 2)
  const row = await stored(seen.id)
  assert.equal(row.design_version_id, config.copies.design_version_id)
  assert.deepEqual(row.release_ids, config.copies.release_ids)
  assert.equal(row.copies_changed, false)
  // The screen's own pixels and the zoom, with the visit and with its first size.
  assert.deepEqual(row.viewport, { w: 1201, h: 1922, p: [1200, 1920], z: 0.666 })
  assert.deepEqual(row.events[0], { t: 0, k: 'vp', w: 1201, h: 1922, p: [1200, 1920], z: 0.666 })
})

test('played back as the guest saw it, whatever changed since', async () => {
  const before = await configOf(kiosk)
  // The design changed; a dish renamed, dearer and without its photo; another gone; a menu off on kiosks.
  await ok(owner.put('/api/pos/kiosk-designs/' + design.id, { name: 'Dark', settings: { start: { headline: 'New look' } } }))
  const body = menuSaveBody(await ok(owner.get('/api/menus/' + menu.id)))
  Object.assign(body.sections[0].items[0], { name: 'Big burger', price_pence: 1250, image_url: null })
  body.sections[0].items.splice(1, 1)
  await ok(owner.patch('/api/menus/' + menu.id, body))
  await ok(owner.post(`/api/menus/${menu.id}/publish`, {}))
  await sql`INSERT INTO ordering_item_availability (tenant_id, venue_id, item_id) VALUES (${ids.a}, ${venue.id}, ${D.burger})`
  const now = await configOf(kiosk)
  assert.equal(now.items[D.burger].price_pence, 1250)
  assert.deepEqual(now.sold_out.map(x => x.item_id), [D.burger])
  assert.notDeepEqual(now.copies, before.copies)

  const opened = await open(seen.id)
  assert.equal(opened.replay.as_seen, true)
  assert.deepEqual(opened.notes, [], 'nothing to excuse')
  const cfg = await playback(opened)
  assert.equal(cfg.design.start.headline, 'Hungry?')
  assert.deepEqual([cfg.items[D.burger].name, cfg.items[D.burger].price_pence, cfg.items[D.burger].image_url], ['Burger', 850, '/uploads/burger.jpg'])
  assert.equal(cfg.items[D.wings]?.price_pence, 600)
  assert.deepEqual(cfg.menus.map(m => m.name), before.menus.map(m => m.name))
  assert.deepEqual(cfg.menus.map(m => m.sections), before.menus.map(m => m.sections))
  assert.deepEqual(cfg.sold_out, [], 'what was sold out is in the recording')
  assert.equal(cfg.preview, true)

  // The puddings switched off on kiosks: still on the playback's menu.
  await ok(owner.put(`/api/menu-times/venues/${venue.id}`, { rows: [{ menu_id: puddings.id, kiosk: { use: 'off' } }] }))
  assert.equal((await configOf(kiosk)).menus.length, 1, 'off now')
  assert.deepEqual((await playback(await open(seen.id))).menus.map(m => m.name), ['Mains', 'Puddings'])
  await ok(owner.put(`/api/menu-times/venues/${venue.id}`, { rows: [{ menu_id: puddings.id, kiosk: { use: 'menu' } }] }))

  // A visit whose design or menu changed under the guest says so.
  const moved = visit({ copies: now.copies, copies_changed: true })
  await send(kiosk, moved)
  assert.ok((await open(moved.id)).notes.some(n => /changed while this guest was ordering/.test(n)))
})

test('a visit without copies, or with any the group doesn\'t have, plays back as things are now', async () => {
  const { copies } = await configOf(kiosk)
  const theirs = await ok(as(B.owner, ids.b).post('/api/pos/kiosk-designs', { name: 'Theirs', settings: {} }))
  const [v] = await versions(theirs.id)
  const cases = {
    none: undefined,
    'another group\'s design copy': { ...copies, design_version_id: v.id },
    'a release that isn\'t there': { ...copies, release_ids: [...copies.release_ids, u()] },
    'not ids': { design_version_id: 'x', release_ids: copies.release_ids },
    'no releases': { design_version_id: copies.design_version_id },
    'too many': { ...copies, release_ids: Array.from({ length: 300 }, () => u()) },
  }
  for (const [what, value] of Object.entries(cases)) {
    const one = visit({ copies: value, copies_changed: true })
    assert.equal((await send(kiosk, one)).saved, 1, what)
    const row = await stored(one.id)
    assert.deepEqual([row.design_version_id, row.release_ids, row.copies_changed], [null, null, false], what)
    const opened = await open(one.id)
    assert.equal(opened.replay.as_seen, false, what)
    assert.ok(opened.notes.includes('Dishes and prices show as the menu is now.'), what)
    assert.equal((await readPreviewToken(new URL(opened.replay.url).searchParams.get('kiosk_preview'))).visitId, null)
    assert.equal((await playback(opened)).items[D.burger].price_pence, 1250, what)
  }
})

test('the standard look, before any design was made', async () => {
  const bOwner = as(B.owner, ids.b)
  await sql`DELETE FROM kiosk_designs WHERE tenant_id = ${ids.b}`
  const venueB = await ok(bOwner.post('/api/venues', { name: 'Elsewhere', slug: 'elsewhere', timezone: 'Europe/London' }))
  const kioskB = await linkDevice(bOwner, venueB.id, { kind: 'kiosk', name: 'Their kiosk', settings: {} })
  const { copies, design: look } = await configOf(kioskB)
  assert.equal(look.id, null)
  assert.deepEqual(copies, { design_version_id: null, release_ids: [] })
  const one = visit({ copies, design_id: null })
  await send(kioskB, one)
  await ok(bOwner.post('/api/pos/kiosk-designs', { name: 'Their first', settings: { start: { headline: 'Later' } } }))
  const opened = await ok(bOwner.get(`/api/pos/kiosk-analytics/sessions/${one.id}`))
  assert.equal(opened.replay.as_seen, true)
  assert.equal(opened.replay.design_name, 'Standard')
  const cfg = await playback(opened)
  assert.equal(cfg.design.id, null)
  assert.notEqual(cfg.design.start.headline, 'Later')
  // A link opens a visit of its own group only.
  const crossed = await previewToken({ tenantId: ids.b, venueId: venueB.id, designId: null, visitId: seen.id })
  assert.equal((await call('GET', '/pos-api/kiosk-preview?token=' + encodeURIComponent(crossed))).status, 404)
})

test('the design deleted, a menu deleted', async () => {
  const design2 = await ok(owner.post('/api/pos/kiosk-designs', { name: 'Calm', settings: {} }))
  await ok(owner.patch('/api/pos/devices/' + kiosk.device_id, { settings: { design_id: design2.id } }))
  await ok(owner.delete('/api/pos/kiosk-designs/' + design.id))
  const opened = await open(seen.id)
  assert.equal(opened.replay.as_seen, true)
  assert.equal(opened.session.design_name, 'Bright', 'called what it was')
  assert.equal((await playback(opened)).design.start.headline, 'Hungry?')

  await ok(owner.delete('/api/menus/' + puddings.id))
  const after = await open(seen.id)
  assert.ok(after.notes.some(n => /^A menu this guest saw has been deleted since/.test(n)), JSON.stringify(after.notes))
  assert.deepEqual((await open(mainsOnly.id)).notes, [], 'a menu that wasn\'t on for this guest: nothing is missing')
  const cfg = await playback(after)
  assert.deepEqual(cfg.menus.map(m => m.name), ['Mains'])
  assert.equal(cfg.items[D.burger].price_pence, 850)
})

test('one broken visit doesn\'t cost the others sent with it', async () => {
  const half = visit()
  half.events.splice(2, 0, { t: 500, k: 'tap', x: 1, y: 1, el: 'Hot wings \ud83c', id: 'k-item', hit: 1 })
  half.events[3].p = { ...half.events[3].p, toast: 'Nul \u0000 and half \ud83c' }
  half.names = { [D.burger]: 'Burger \ud83c' }
  const odd = visit({ events: [{ t: 0, k: 'v', p: { ...START, basket: [] } }, { t: 5, k: 'v', p: { screen: 'menu', basket: 7 } }] })
  const good = visit()
  const dear = visit()
  dear.events.splice(3, 0, { t: 2000, k: 'v', p: { screen: 'done', result: { order_no: 3, total: 99999999999 } } })
  const r = await send(kiosk, half, odd, good, dear)
  assert.equal(r.saved, 3)
  assert.deepEqual(r.refused.map(x => x.id), [odd.id])
  assert.ok(r.accepted.includes(odd.id), 'the kiosk forgets it')
  const row = await stored(half.id)
  assert.equal(row.events[2].el, 'Hot wings \ufffd')
  assert.equal(row.events[3].p.toast, 'Nul  and half \ufffd')
  assert.equal(row.names[D.burger], 'Burger \ufffd')
})

test('clean-up: a copy stays while it is the newest, or a visit that can be played back used it, or 400 days', async () => {
  const d = await ok(owner.post('/api/pos/kiosk-designs', { name: 'Old', settings: {} }))
  for (const headline of ['Two', 'Three', 'Four']) await ok(owner.put('/api/pos/kiosk-designs/' + d.id, { name: 'Old', settings: { start: { headline } } }))
  const [one, two, three, four] = await versions(d.id)
  // Saved 900, 800, 700 and 390 days ago: the third was the design until 390 days ago.
  for (const [v, days] of [[one, 900], [two, 800], [three, 700], [four, 390]]) await sql`UPDATE kiosk_design_versions SET saved_at = now() - ${days} * interval '1 day' WHERE id = ${v.id}`
  const used = visit({ copies: { design_version_id: two.id, release_ids: [] } })
  await send(kiosk, used)
  const seenCopy = (await stored(seen.id)).design_version_id
  await sql`UPDATE kiosk_design_versions SET saved_at = now() - interval '500 days' WHERE id = ${seenCopy}`
  assert.equal((await cleanUpJourneys()).copies, 1)
  assert.deepEqual((await versions(d.id)).map(v => v.id), [two.id, three.id, four.id], 'the first: moved on from 800 days ago, and no visit used it')
  assert.ok((await sql`SELECT 1 FROM kiosk_design_versions WHERE id = ${seenCopy}`).length, 'a deleted design\'s copy a visit still plays back from')

  // Their playbacks cleared after 90 days: neither copy is needed any more, and the visits stay.
  await sql`UPDATE kiosk_sessions SET started_at = now() - interval '91 days' WHERE id IN (${used.id}, ${seen.id}, ${mainsOnly.id})`
  const link = new URL((await open(seen.id)).replay.url).searchParams.get('kiosk_preview')
  const r = await cleanUpJourneys()
  assert.deepEqual([r.cleared, r.copies], [3, 2])
  assert.deepEqual((await versions(d.id)).map(v => v.id), [three.id, four.id])
  const late = await open(seen.id)
  assert.equal(late.replay, null)
  assert.ok(late.notes.some(n => /older than 90 days/.test(n)))
  assert.equal((await call('GET', '/pos-api/kiosk-preview?token=' + encodeURIComponent(link))).status, 404, 'a link from before')
})
