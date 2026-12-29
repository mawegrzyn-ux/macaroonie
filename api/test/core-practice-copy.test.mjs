// A real restaurant copied into a practice group (services/practiceCopy.js):
// a group with everything in it (the sweep's fixtures) is copied, and nothing
// in the practice group names a row of the real one; its menu, till and kiosk
// read the same; copied again it is brought up to date and what was made there
// stays; nobody but a platform admin copies, and never into a real group.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A, PLATFORM } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { COPIED, copiedId, withIds } from '../src/services/practiceCopy.js'
import { loadMenuVersions } from '../src/services/menuReleases.js'
import { withTenant } from '../src/config/db.js'

let ids, P, platform, owner, there, V, first
// Asked from inside the practice group, as the office does: the venue is another group's.
const copy = (to = P, venue = V, who = there) => who.post(`/api/platform/tenants/${to}/copy-venue`, { copy: venue })
const count = (t, tenant) => sql`SELECT count(*)::int AS n FROM ${sql(t)} WHERE tenant_id = ${tenant}`.then(r => r[0].n)

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  platform = as(PLATFORM, ids.a)
  V = (await fillTenant(A.owner, ids.a, { loyalty: false, reports: false })).ids.venue
  // Two of its menu screens on the wall the fixtures make, one of them on the floor plan.
  const [wall] = await ok(owner.get('/api/screens/walls'))
  const on = []
  for (const name of ['Left', 'Right']) on.push((await ok(owner.post('/api/screens/screens', { venue_id: V, name }))).id)
  await ok(owner.put('/api/screens/walls/' + wall.id, { ...wall, playlist_id: (await ok(owner.get('/api/screens/playlists')))[0].id, design_id: null, places: on.map((screen_id, col) => ({ col, row: 0, screen_id })) }))
  await ok(owner.put(`/api/scene/venues/${V}/links`, { links: [{ place: 'menu-screens:2', screen_id: on[0] }] }))
  P = (await ok(platform.post('/api/platform/tenants', { name: 'Practice', slug: 'practice', auto_provision: false, is_practice: true }))).id
  there = as(PLATFORM, P)
})
after(closeApp)

test('ids change everywhere they are named, and an address is left as it is', () => {
  const id = '3f0e8a52-1111-4222-8333-944444444444'
  const now = copiedId('to', id)
  assert.match(now, /^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/)
  assert.equal(copiedId('to', id.toUpperCase()), now)
  assert.notEqual(copiedId('other', id), now)
  assert.deepEqual(withIds({ [id]: [1, null, 'item:' + id + ':name'], pic: '/uploads/' + id + '.jpg' }, x => copiedId('to', x)),
    { [now]: [1, null, 'item:' + now + ':name'], pic: '/uploads/' + id + '.jpg' })
})

test('only a platform admin copies, only a real venue, only into a practice group', async () => {
  assert.equal((await copy(P, V, owner)).status, 403)
  assert.equal((await owner.get('/api/platform/practice-sources')).status, 403)
  const { groups } = await ok(platform.get('/api/platform/practice-sources'))
  assert.ok(groups.find(g => g.id === ids.a).venues.some(v => v.id === V))
  assert.ok(!groups.some(g => g.id === P))
  assert.equal((await copy(ids.b)).status, 422, 'a real group is never written over')
  assert.equal((await copy(P, crypto.randomUUID())).status, 404)
  assert.equal(await count('menus', P), 0)
  assert.equal(await count('menus', ids.b), 0)
})

test('the venue is there, and nothing in it names a row of the real group', async () => {
  first = await ok(copy())
  assert.ok(first.menus > 0 && first.dishes > 0 && first.devices > 0 && first.plan, JSON.stringify(first))
  assert.match(first.staff.pin, /^\d{4}$/)
  // The fixtures make a row of everything that is copied, so what follows looks at all of it.
  for (const t of COPIED) {
    assert.ok(await count(t, ids.a) > 0, 'the fixtures make no ' + t)
    assert.ok(await count(t, P) > 0, t + ' is not copied')
  }
  const tables = (await sql`
    SELECT c.table_name AS t FROM information_schema.columns c JOIN information_schema.tables k USING (table_schema, table_name)
     WHERE c.table_schema = 'public' AND c.column_name = 'tenant_id' AND k.table_type = 'BASE TABLE'`).map(r => r.t)
  const theirs = new Set([ids.a])
  for (const t of tables) for (const r of await sql`SELECT to_jsonb(x)->>'id' AS id FROM ${sql(t)} x WHERE x.tenant_id = ${ids.a}`) if (r.id) theirs.add(r.id)
  const leaks = []
  for (const t of tables) {
    for (const { r } of await sql`SELECT to_jsonb(x) AS r FROM ${sql(t)} x WHERE x.tenant_id = ${P}`) {
      withIds(r, id => { if (theirs.has(id)) leaks.push(t + ' ' + JSON.stringify(r).slice(0, 200)); return id })
    }
  }
  assert.deepEqual(leaks, [])
})

test('guests, tills and kiosks there see the same menu', async () => {
  const read = (tenant, venueId) => withTenant(tenant, tx => loadMenuVersions(tx, tenant, { venueId }))
  const shape = menus => menus.map(m => [m.name, m.sections.map(s => [s.title, s.items.map(i => [i.name, i.price_pence, i.dietary?.length || 0])])]).sort()
  const [real, copied] = [await read(ids.a, V), await read(P, first.venue_id)]
  assert.ok(real.length > 0)
  assert.deepEqual(shape(copied), shape(real))
  // Not a draft waiting: what was live there is live here.
  for (const m of copied) assert.ok((await ok(there.get('/api/menus/' + m.id))).id)
  const [a, b] = [await ok(owner.get(`/api/pos/venues/${V}/setup`)), await ok(there.get(`/api/pos/venues/${first.venue_id}/setup`))]
  const names = l => (l || []).map(x => x.name).sort()
  for (const k of ['streams', 'order_types', 'kds_stations', 'courses', 'roles']) assert.deepEqual(names(b[k]), names(a[k]), k)
})

test('its devices wait for a code at their places, with their settings and no secret', async () => {
  const s = await ok(there.get('/api/scene/venues/' + first.venue_id))
  assert.ok(s.practice && s.plan_version)
  assert.ok(s.links.some(l => l.place === 'till-1'))
  assert.ok(s.devices.length > 0 && s.devices.every(d => !d.online))
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM pos_devices WHERE tenant_id = ${P} AND (secret_hash IS NOT NULL OR pairing_code_hash IS NOT NULL)`
  assert.equal(n, 0)
  for (const t of ['customers', 'orders', 'pos_checks', 'pos_card_accounts', 'pos_printers', 'venue_email_settings']) assert.equal(await count(t, P), 0, t)
  assert.equal(await count('cash_staff', P), 1)
})

test('its menu screens show their boards, on their wall and at their places, with no TV yet', async () => {
  const { screens } = await ok(there.get('/api/screens/screens'))
  const real = (await ok(owner.get('/api/screens/screens'))).screens.filter(s => s.venue_id === V)
  const said = l => l.map(s => [s.short_code, s.name, s.shows?.kind, s.shows?.name, s.wall && [s.wall.name, s.wall.col]])
  assert.deepEqual(said(screens), said(real))
  assert.equal(first.screens, real.length)
  assert.ok(screens.every(s => !s.paired && s.venue_id === first.venue_id))
  const scene = await ok(there.get('/api/scene/venues/' + first.venue_id))
  const left = screens.find(s => s.name === 'Left')
  assert.equal(scene.links.find(l => l.place === 'menu-screens:2').screen_id, left.id)
  const { config } = await ok(there.get(`/api/scene/venues/${first.venue_id}/screens/${left.id}`))
  assert.ok(config.playlist.items.length > 0 && Object.keys(config.designs).length > 0)
  assert.deepEqual([config.wall.cols, config.wall.col], [2, 0])
})

test('copied again: brought up to date, nothing twice, and what was made or linked there stays', async () => {
  const mine = await ok(there.post('/api/menus', { name: 'Tried here', slug: 'tried-here' }))
  const [till] = await sql`UPDATE pos_devices SET secret_hash = 'x' WHERE tenant_id = ${P} AND kind = 'terminal' RETURNING id`
  const before = {}
  const counted = ['menus', 'menu_sections', 'menu_items', 'menu_dietary_tags', 'order_types', 'tax_rates', 'pos_devices', 'kds_stations', 'scene_links', 'menu_releases', 'cash_staff', 'venues', 'kiosk_designs', 'screens', 'screen_walls', 'screen_designs', 'screen_playlists', 'screen_playlist_items']
  for (const t of counted) before[t] = await count(t, P)
  const again = await ok(copy())
  assert.equal(again.venue_id, first.venue_id)
  assert.equal(again.staff, null, 'someone can sign in already')
  for (const t of counted) assert.equal(await count(t, P), before[t], t)
  // A dish renamed and one removed in the real one.
  const [gone, other] = await sql`SELECT i.id FROM menu_items i JOIN menu_sections s ON s.id = i.section_id JOIN menus m ON m.id = s.menu_id WHERE i.tenant_id = ${ids.a} AND (m.venue_id IS NULL OR m.venue_id = ${V}) ORDER BY i.id LIMIT 2`
  await sql`DELETE FROM menu_items WHERE id = ${gone.id}`
  await sql`UPDATE menu_items SET name = 'Zq renamed' WHERE id = ${other.id}`
  await ok(copy())
  assert.equal(await count('menu_items', P), before.menu_items - 1)
  assert.equal((await sql`SELECT count(*)::int AS n FROM menu_items WHERE tenant_id = ${P} AND name = 'Zq renamed'`)[0].n, 1)
  assert.equal((await sql`SELECT count(*)::int AS n FROM menus WHERE id = ${mine.id}`)[0].n, 1)
  assert.equal((await sql`SELECT secret_hash FROM pos_devices WHERE id = ${till.id}`)[0].secret_hash, 'x')
  // Never once it is a real group again.
  await ok(platform.patch('/api/platform/tenants/' + P, { is_practice: false }))
  assert.equal((await copy()).status, 422)
})
