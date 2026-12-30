// Digital signage (docs/SIGNAGE.md, migration 441): a picture straight on a screen,
// parts filled in for the venue, places and messages, a venue's own boards and turn in
// the group's playlist, what a screen showed, and who may do what.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { tidyMedia } from '../src/services/screenSvc.js'
import { itemsOnAt } from '../../shared/screenLayout.js'

let ids, owner, other, V, V2, VB
const S = {}
const call = async (method, url, body, headers = {}) => {
  const res = await (await getApp()).inject({ method, url, headers: { 'content-type': 'application/json', ...headers }, payload: body === undefined ? undefined : JSON.stringify(body) })
  return { status: res.statusCode, json: res.json() }
}
const inBoth = fn => sql.begin(async tx => { await tx`SELECT set_config('app.practice_venue', 'both', true)`; return fn(tx) })
const longAgo = (...of) => inBoth(async tx => {
  await tx`ALTER TABLE screen_designs DISABLE TRIGGER USER`
  await tx`UPDATE screen_designs SET updated_at = now() - interval '2 days' WHERE id = ANY(${of}::uuid[])`
  await tx`ALTER TABLE screen_designs ENABLE TRIGGER USER`
})
async function pair(name, venue_id, more = {}) {
  const p = (await call('POST', '/screen-api/pairings', { device: { width: 1920, height: 1080 } })).json
  const s = await ok(owner.post('/api/screens/screens/claim', { code: p.code, name, venue_id, ...more }))
  return { id: s.id, auth: { authorization: `Screen ${s.id}.${p.secret}` } }
}
const config = async s => (await call('GET', '/screen-api/config', undefined, s.auth)).json
const board = (name, blocks = [], more = {}) => ok(owner.post('/api/screens/designs', { name, layout: { blocks }, ...more }))
const block = (type, opts) => ({ id: type, type, x: 0, y: 0, w: 400, h: 400, opts })
const listOf = (id, name, items, more = {}) => owner.put('/api/screens/playlists/' + id, { name, items, ...more })

/** Someone with a level on signage, for all venues or only some. */
async function person(key, level, venues = null) {
  const [role] = await sql`INSERT INTO tenant_roles (tenant_id, key, label, permissions, is_builtin) VALUES (${ids.a}, ${key}, ${key}, ${sql.json({ screens: level, venues: 'view' })}, false) RETURNING id`
  const [u] = await sql`INSERT INTO users (tenant_id, email, role, custom_role_id, auth0_user_id, venues_limited)
    VALUES (${ids.a}, ${key + '@test.local'}, 'operator', ${role.id}, ${'a-' + key}, ${!!venues}) RETURNING id`
  for (const v of venues || []) await sql`INSERT INTO user_venues (tenant_id, user_id, venue_id) VALUES (${ids.a}, ${u.id}, ${v})`
  return as('a-' + key, ids.a)
}

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a); other = as(B.owner, ids.b)
  const venue = async (who, name) => (await ok(who.post('/api/venues', { name, slug: name.toLowerCase(), timezone: 'Europe/London' }))).id
  V = await venue(owner, 'Ware'); V2 = await venue(owner, 'Hertford'); VB = await venue(other, 'Else')
  S.window = await pair('Window', V, { place: 'Window' })
  S.staff = await pair('Staff', V, { place: 'Staff room' })
  S.far = await pair('Far', V2, { place: 'Window' })
})
after(closeApp)

test('a picture goes on a screen with no board to design, and stays out of the boards', async () => {
  const pic = { name: 'Poster', url: '/uploads/poster.jpg', width: 1920, height: 1080 }
  const m = await ok(owner.post('/api/screens/designs/media', pic))
  assert.equal(m.kind, 'media')
  assert.equal((await ok(owner.post('/api/screens/designs/media', pic))).id, m.id, 'the same one again is that one')
  assert.ok(!(await ok(owner.get('/api/screens/designs'))).some(d => d.id === m.id))
  assert.ok((await ok(owner.get('/api/screens/designs?media=true'))).some(d => d.id === m.id))
  const s = await ok(owner.patch('/api/screens/screens/' + S.window.id, { design_id: m.id }))
  assert.deepEqual(s.shows, { kind: 'picture', name: 'Poster' })
  const c = await config(S.window)
  assert.deepEqual(c.designs[m.id].layout.blocks.map(b => [b.type, b.w, b.h, b.opts.url]), [['image', 1920, 1080, '/uploads/poster.jpg']])
  for (const url of ['javascript:alert(1)', 'uploads/x.jpg', '//evil.test/x.jpg']) assert.equal((await owner.post('/api/screens/designs/media', { ...pic, url })).status, 400, url)

  // One nothing shows goes, a day on; one on a screen stays.
  const loose = await ok(owner.post('/api/screens/designs/media', { ...pic, name: 'Loose' }))
  const names = async () => (await inBoth(tx => tx`SELECT name FROM screen_designs WHERE kind = 'media' ORDER BY name`)).map(r => r.name)
  await longAgo(m.id, loose.id)
  await ok(owner.post('/api/screens/designs/media', { ...pic, name: 'Next' }))
  await tidyMedia(ids.a)
  assert.deepEqual(await names(), ['Next', 'Poster'])

  // Neither the practice copy nor the real venues take what only the other shows for unused.
  const { id: P } = await ok(owner.post('/api/practice-location', { copy: V2 }))
  const at = { 'x-practice-venue': P }
  const [ps] = (await ok(owner.get('/api/screens/screens', undefined, at))).screens
  const drill = await ok(owner.post('/api/screens/designs/media', { ...pic, name: 'Drill' }))
  await ok(owner.patch('/api/screens/screens/' + ps.id, { design_id: drill.id }, at))
  await longAgo(m.id, drill.id)
  await ok(owner.post('/api/screens/designs/media', { ...pic, name: 'From practice' }, at))
  await ok(owner.post('/api/screens/designs/media', { ...pic, name: 'From the office' }))
  await tidyMedia(ids.a)
  assert.deepEqual(await names(), ['Drill', 'From practice', 'From the office', 'Next', 'Poster'])
  assert.equal((await config(S.window)).design_id, m.id)
  await ok(owner.delete('/api/practice-location/' + P))
})

test('the parts that fill themselves in come filled in for the screen\'s own venue', async () => {
  const at = await sql`SELECT id FROM website_config WHERE venue_id = ${V}`
  if (at.length) await sql`UPDATE website_config SET address_line1 = '1 Star Street', phone = '01920 1' WHERE venue_id = ${V}`
  else await sql`INSERT INTO website_config (tenant_id, venue_id, address_line1, phone) VALUES (${ids.a}, ${V}, '1 Star Street', '01920 1')`
  await sql`UPDATE venues SET google_place_id = 'PLACE' WHERE id = ${V}`
  const review = (text, approved, venue = V) => sql`INSERT INTO reviews (tenant_id, venue_id, rating, review_text, reviewer_name, is_approved) VALUES (${ids.a}, ${venue}, 5, ${text}, 'Jo', ${approved})`
  await review('Lovely', true); await review('Not looked at', false); await review('The other one', true, V2)
  const offer = (name, more = {}) => sql`INSERT INTO promotions ${sql({ tenant_id: ids.a, name, discount_value: 10, channels: ['online'], ...more })}`
  await offer('Ten off', { channels: ['pos'] }); await offer('Web only'); await offer('Friends', { apply_mode: 'code', code: 'SECRET1' }); await offer('Hertford only', { venue_ids: [V2] })

  const live = { hours: 'typed by a client' }
  const d = await board('All of them', [block('venue_details', {}), block('review', { min_rating: 4 }), block('offer', {}), block('qr', { to: 'review', live }), block('opening_times', { live })])
  assert.ok(!JSON.stringify(d.layout).includes('typed by a client'), 'what was filled in is never saved')
  await ok(owner.patch('/api/screens/screens/' + S.window.id, { design_id: d.id }))
  const c = await config(S.window)
  const got = Object.fromEntries(c.designs[d.id].layout.blocks.map(b => [b.type, b.opts.live]))
  assert.deepEqual([got.venue_details.venue.name, got.venue_details.venue.address, got.venue_details.venue.phone], ['Ware', ['1 Star Street'], '01920 1'])
  assert.deepEqual(got.review.reviews.map(r => r.text), ['Lovely'])
  assert.deepEqual(got.offer.offers.map(o => o.name), ['Ten off'])
  assert.match(got.qr.url, /writereview\?placeid=PLACE$/)
  assert.ok(!JSON.stringify(c).includes('SECRET1'))
  const data = await ok(owner.get('/api/screens/menu-data?venue_id=' + V))
  assert.equal(data.info.venue.name, 'Ware')
  assert.deepEqual(data.offers.map(o => [o.name, o.online_only]).sort(), [['Ten off', false], ['Web only', true]])
  assert.deepEqual(data.info.offers.map(o => [o.name, o.terms]).sort(), [['Ten off', ''], ['Web only', 'Online orders only']])
  assert.equal((await ok(owner.get('/api/screens/menu-data'))).info, null)
})

test('a message goes on the screens of the places picked, and comes off', async () => {
  const send = b => owner.post('/api/screens/messages', { venue_ids: [V], words: 'Kitchen closes at nine', lasts: '15', ...b })
  const [one] = await ok(send({ places: ['window'] }))
  const on = async s => (await config(s)).messages.map(m => m.words)
  assert.deepEqual([await on(S.window), await on(S.staff), await on(S.far)], [['Kitchen closes at nine'], [], []])
  assert.ok(Math.abs(Date.parse(one.ends_at) - Date.now() - 15 * 60_000) < 5000)
  await ok(send({ venue_ids: [V, V2], words: 'Everyone out', look: 'full', urgent: true, lasts: 'off' }))
  assert.deepEqual([await on(S.window), await on(S.staff), await on(S.far)], [['Everyone out', 'Kitchen closes at nine'], ['Everyone out'], ['Everyone out']])

  // The screen says which it has at once, though it has just been heard from.
  const beat = messages => call('POST', '/screen-api/heartbeat', { messages }, S.window.auth)
  const status = async () => (await ok(owner.get('/api/screens/screens'))).screens.find(s => s.id === S.window.id).status.messages
  await beat([]); await beat([one.id])
  assert.deepEqual(await status(), [one.id])

  for (const m of await ok(owner.get('/api/screens/messages'))) await ok(owner.delete('/api/screens/messages/' + m.id))
  assert.deepEqual([await on(S.window), await on(S.far)], [[], []])
  const [old] = await ok(send({}))
  await sql`UPDATE screen_messages SET ends_at = now() - interval '1 second' WHERE id = ${old.id}`
  assert.deepEqual(await on(S.window), [], 'its time is up')
  const [day] = await ok(send({ lasts: 'day' }))
  assert.ok(Date.parse(day.ends_at) > Date.now() && Date.parse(day.ends_at) < Date.now() + 25 * 3600_000)
  await ok(owner.delete('/api/screens/messages/' + day.id))
  for (const bad of [{ words: ' ' }, { words: 'x'.repeat(201) }, { lasts: 'year' }, { venue_ids: [VB] }, { venue_ids: [] }]) assert.ok((await send(bad)).status >= 400, JSON.stringify(bad))
  assert.equal((await other.delete('/api/screens/messages/' + day.id)).status, 404)
})

test('every screen in a place shows something at once, but not one in a wall', async () => {
  const d = await board('Lunch')
  const extra = await ok(owner.post('/api/screens/screens', { venue_id: V, name: 'Window 2', place: 'window ' }))
  const wall = await ok(owner.post('/api/screens/walls', { venue_id: V, name: 'Wall', cols: 1, rows: 1 }))
  await ok(owner.put('/api/screens/walls/' + wall.id, { venue_id: V, name: 'Wall', cols: 1, rows: 1, gap: 0, places: [{ col: 0, row: 0, screen_id: extra.id }] }))
  assert.deepEqual(await ok(owner.post('/api/screens/screens/show', { venue_id: V, place: 'Window', design_id: d.id })), { changed: 1, in_walls: 1 })
  assert.equal((await config(S.window)).design_id, d.id)
  assert.deepEqual(await ok(owner.post('/api/screens/screens/show', { venue_id: V, screen_ids: [S.staff.id], design_id: d.id })), { changed: 1, in_walls: 0 })
  assert.equal((await owner.post('/api/screens/screens/show', { venue_id: V, screen_ids: [S.far.id], design_id: d.id })).status, 422, 'another venue\'s screen')
  assert.equal((await owner.post('/api/screens/screens/show', { venue_id: V, place: 'Roof', design_id: d.id })).status, 422)
  await ok(owner.delete('/api/screens/walls/' + wall.id))
  await ok(owner.delete('/api/screens/screens/' + extra.id))
})

test('a group\'s playlist holds the venue\'s turn, and something for when nothing is on', async () => {
  const [all, quiet, mine] = [await board('Everywhere'), await board('Quiet'), await board('Ware quiz', [block('tech_status', {})], { venue_id: V })]
  const group = await ok(owner.post('/api/screens/playlists', { name: 'Group' }))
  const own = await ok(owner.post('/api/screens/playlists', { name: 'Ware\'s', venue_id: V }))
  const evening = { times: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '18:00', end: '02:00' }] }
  assert.equal((await listOf(group.id, 'Group', [{ design_id: mine.id }])).status, 422, 'one venue\'s board in the group\'s list')
  assert.equal((await listOf(own.id, 'Ware\'s', [{ venue_turn: true }])).status, 422)
  assert.equal((await listOf(group.id, 'Group', [], { in_turn: true })).status, 422)
  assert.equal((await listOf(group.id, 'Group', [{ design_id: all.id, venue_turn: true }])).status, 422)
  await ok(listOf(own.id, 'Ware\'s', [{ design_id: mine.id, duration_secs: 20 }], { in_turn: true }))
  const lunch = { times: [{ days: [0, 1, 2, 3, 4, 5, 6], start: '12:00', end: '15:00' }] }
  await ok(listOf(group.id, 'Group', [{ design_id: all.id, schedule: lunch }, { venue_turn: true, schedule: evening }], { fallback_design_id: quiet.id }))
  for (const s of [S.window, S.far]) await ok(owner.patch('/api/screens/screens/' + s.id, { playlist_id: group.id }))
  assert.equal((await call('GET', '/screen-api/tech', undefined, S.window.auth)).status, 200, 'the turn\'s boards are read here too')
  const at = async (s, minutes) => {
    const c = await config(s)
    return itemsOnAt(c.playlist.items, { date: '2026-12-30', dow: 3, minutes }).map(i => c.designs[i.design_id].name)
  }
  assert.deepEqual([await at(S.window, 13 * 60), await at(S.window, 19 * 60), await at(S.window, 60), await at(S.window, 9 * 60)], [['Everywhere'], ['Ware quiz'], ['Ware quiz'], ['Quiet']])
  assert.deepEqual([await at(S.far, 13 * 60), await at(S.far, 19 * 60)], [['Everywhere'], ['Quiet']], 'a venue with none of its own')

  // One venue's own can't go on another's screen, and stays behind when a screen moves.
  assert.equal((await owner.patch('/api/screens/screens/' + S.far.id, { design_id: mine.id })).status, 422)
  await ok(owner.patch('/api/screens/screens/' + S.staff.id, { design_id: mine.id }))
  assert.equal((await ok(owner.patch('/api/screens/screens/' + S.staff.id, { venue_id: V2 }))).shows, null)
  await ok(owner.patch('/api/screens/screens/' + S.staff.id, { venue_id: V }))
})

test('what a screen showed is its own count, not added twice', async () => {
  const [d] = await ok(owner.get('/api/screens/designs'))
  const today = new Date().toISOString().slice(0, 10)
  const send = (seconds, times, run = 'run-00001') => call('POST', '/screen-api/plays', { run, rows: [{ day: today, design_id: d.id, name: 'x', seconds, times }] }, S.window.auth)
  for (const [sec, times] of [[60, 1], [600, 3], [600, 3], [60, 1]]) assert.equal((await send(sec, times)).status, 200)
  await send(30, 1, 'run-00002')
  assert.deepEqual(await ok(owner.get(`/api/screens/screens/${S.window.id}/plays?days=2`)), [{ day: today, name: d.name, seconds: 630, times: 4 }])
  // A day from a wrong clock is left out, and the rest is kept.
  const row = (day, seconds) => ({ day, design_id: d.id, seconds, times: 1 })
  const past = new Date(Date.now() - 86400000).toISOString().slice(0, 10)
  assert.equal((await call('POST', '/screen-api/plays', { run: 'run-00001', rows: [row('2015-01-01', 5), row('2026-02-31', 5), row('2026-13-45', 5), row(past, 90)] }, S.window.auth)).status, 200)
  assert.deepEqual((await sql`SELECT day::text AS day, seconds FROM screen_plays WHERE run = 'run-00001' ORDER BY day`).map(r => [r.day, r.seconds]), [[past, 90], [today, 600]])
  assert.equal((await other.get(`/api/screens/screens/${S.window.id}/plays`)).status, 404)
})

test('who may do what: Use, and someone with only some venues', async () => {
  const [use, view, some] = [await person('user', 'use'), await person('looker', 'view'), await person('ware', 'manage', [V])]
  const d = await board('Shared')
  const message = venue => ({ venue_ids: [venue], words: 'Hello', lasts: '15' })
  assert.equal((await use.post('/api/screens/messages', message(V))).status, 200)
  assert.equal((await use.post('/api/screens/screens/show', { venue_id: V, design_id: d.id })).status, 200)
  assert.equal((await use.post('/api/screens/designs', { name: 'No' })).status, 403)
  assert.equal((await use.patch('/api/screens/screens/' + S.window.id, { name: 'No' })).status, 403)
  assert.equal((await view.post('/api/screens/messages', message(V))).status, 403)
  assert.equal((await view.get('/api/screens/messages')).status, 200)

  // Limited to Ware: its own boards and playlists, the group's to see and not to change.
  assert.equal((await some.post('/api/screens/designs', { name: 'For all' })).status, 403)
  const own = await ok(some.post('/api/screens/designs', { name: 'Ours', venue_id: V }))
  assert.ok((await some.post('/api/screens/designs', { name: 'Theirs', venue_id: V2 })).status >= 400)
  const save = id => some.put('/api/screens/designs/' + id, { name: 'Changed', width: 1920, height: 1080, layout: {} })
  assert.equal((await save(own.id)).status, 200)
  assert.equal((await save(d.id)).status, 403)
  assert.equal((await some.delete('/api/screens/designs/' + d.id)).status, 403)
  const [group] = (await ok(owner.get('/api/screens/playlists'))).filter(p => !p.venue_id)
  assert.equal((await some.put('/api/screens/playlists/' + group.id, { name: 'Taken over', items: [] })).status, 403)
  assert.equal((await ok(owner.get('/api/screens/playlists'))).find(p => p.id === group.id).items.length, 2, 'its boards are still there')
  assert.equal((await some.delete('/api/screens/playlists/' + group.id)).status, 403)
  const list = await ok(some.post('/api/screens/playlists', { name: 'Ours', venue_id: V }))
  assert.equal((await some.put('/api/screens/playlists/' + list.id, { name: 'Ours', in_turn: true, items: [{ design_id: own.id }, { design_id: d.id }] })).status, 200)
  assert.equal((await some.post('/api/screens/messages', message(V))).status, 200)
  assert.ok((await some.post('/api/screens/messages', message(V2))).status >= 400)
  assert.equal((await some.delete('/api/screens/designs/' + own.id)).status, 200)
})
