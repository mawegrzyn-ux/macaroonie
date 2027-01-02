// The practice sweep (docs/PRACTICE_LOCATION.md 4): a group is filled through
// the API, then its practice location the same way (the same writes, sent from
// there). Its rows are in the database, and not one id or text that only they
// hold is in any answer to someone at a real location; what they are asked for
// reads as it did before. And from the practice location no real venue's row is
// given or changed.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, getApp, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant, KINDS } from './support/fixtures.mjs'
import { withTenant } from '../src/config/db.js'
import { atPractice, PRACTICE_HEADER } from '../src/config/venueLimit.js'
import { allAnswers } from '../src/venueAccess/index.js'
import { linkDevice, showCode } from './support/devices.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { isPractice } from '../src/services/practice.js'
import { sendEmail } from '../src/services/emailSvc.js'
import { startSale } from '../src/services/cardSvc.js'
import { stripeFor } from '../src/services/stripeConnect.js'
import { sendToDevices, pushSenders } from '../src/services/notices.js'
import { processNotification } from '../src/jobs/notifications.js'
import { nextPoNumber } from '../src/services/purchasingSvc.js'
import { linkCustomer } from '../src/routes/customers.js'
import { tillOrder, guestKioskOrder } from '../src/services/liveOrders.js'
import { placeDevices, placesOf } from '../../shared/scene/places.js'
import { hashPin } from '../../shared/pos/pin.js'
import { tillConfig } from '../src/services/posSvc.js'
import { ulid } from '../../shared/pos/ids.js'

const DATE = /^(date|week|week_start|weekStart|day)$/
const OTHER = { dow: ['1'], type: ['bounces'], email: ['nobody@zqx.test'], gateway: ['demo'], key: ['x'], token: ['x'], n: ['0'] }
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g
const DAYS = 'date=2026-10-19&from=2025-01-01&to=2027-12-31&week=2026-10-19&week_start=2026-10-19'
// What work at the practice location may change for the whole group, with why.
const FOR_EVERYONE = {
  kds_flows: 'a kitchen flow every venue may use', order_lists: 'the group\'s', order_list_items: 'the group\'s', purchasing_settings: 'the group\'s', voucher_designs: 'the group\'s',
  allergen_checks: 'worked out again with every real venue in view', calorie_checks: 'the same',
  reports: 'a person\'s own', report_schedules: 'a person\'s own', report_data_links: 'a person\'s own', user_notify: 'a person\'s own', reminders: 'a person\'s own',
}
let ctx

const rowsNow = (tenant, tables) => withTenant(tenant, async tx => {
  const out = {}
  for (const t of tables) out[t] = (await tx.unsafe(`SELECT to_jsonb(x) AS r FROM "${t}" x WHERE tenant_id = $1`, [tenant])).map(x => x.r)
  return out
})
const rowsOf = where => atPractice(where, 'the sweep reads each world', () => rowsNow(ctx.t, ctx.tables))
const strings = (v, out) => { if (typeof v === 'string') out.add(v); else if (v && typeof v === 'object') for (const x of Object.values(v)) strings(x, out); return out }
const print = rows => rows.map(r => JSON.stringify(r)).sort().join('\n')

/**
 * The practice location's rows, found without the rule that is being tested:
 * those that name it, and those that name one of those, and so on.
 * { ids, words (texts only they hold), tables }
 */
async function itsRows() {
  const all = await rowsOf('both')
  const mine = new Set([ctx.P])
  const taken = new Map(ctx.tables.map(t => [t, new Set()]))
  for (let grew = true; grew;) {
    grew = false
    for (const t of ctx.tables) for (const r of all[t]) {
      if (taken.get(t).has(r)) continue
      const names = Object.entries(r).some(([k, v]) => k !== 'id' && (/_id$/.test(k) || k === 'venue_ids') && (Array.isArray(v) ? v.length === 1 && mine.has(v[0]) : mine.has(String(v))))
      if (!names && !(t === 'venues' && r.id === ctx.P)) continue
      taken.get(t).add(r)
      if (r.id) mine.add(String(r.id))
      grew = true
    }
  }
  const rest = new Set()
  for (const t of ctx.tables) for (const r of all[t]) if (!taken.get(t).has(r)) strings(r, rest)
  const text = [...rest].join('\n')
  const ids = new Map(), words = new Map()
  for (const [t, rows] of taken) for (const r of rows) {
    // The office is told its id and name, and what belongs to the group may name it.
    if (r.id && r.id !== ctx.P) ids.set(String(r.id), t)
    for (const w of strings(r, new Set())) if (/Zpractice/.test(w) && w !== 'Zpractice place' && !text.includes(w)) words.set(w, t)
  }
  return { ids, words, tables: [...taken].filter(([, r]) => r.size).map(([t]) => t) }
}
const leaksIn = (body, sent, { ids, words }) => [...new Set([
  ...(body.match(UUID) || []).filter(id => ids.has(id) && !sent.includes(id)).map(id => 'id of ' + ids.get(id)),
  ...[...words].filter(([w]) => body.includes(JSON.stringify(w).slice(1, -1)) && !sent.includes(w)).map(([w, t]) => `"${w}" of ${t}`),
])].slice(0, 4)

before(async () => {
  const ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [])
  const tables = (await sql`
    SELECT DISTINCT c.table_name AS n FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema, table_name)
     WHERE c.table_schema = 'public' AND c.column_name = 'tenant_id' AND t.table_type = 'BASE TABLE' ORDER BY 1`).map(r => r.n)
  const owner = as(A.owner, ids.a)
  // Someone at the venue with a PIN of their own.
  const [sam] = await sql`SELECT id FROM cash_staff WHERE venue_id = ${filled.ids.venue} AND is_active AND left_on IS NULL ORDER BY id LIMIT 1`
  await ok(owner.put(`/api/pos/venues/${filled.ids.venue}/staff/${sam.id}/pos`, { pin: '482915' }))
  const first = await rowsNow(ids.a, tables)
  const made = await ok(owner.post('/api/practice-location', { copy: filled.ids.venue }))
  const P = made.id
  ctx = { first, made, t: ids.a, b: ids.b, V: filled.ids.venue, P, tables, owner, filled, app: await getApp(), at: { [PRACTICE_HEADER]: P } }
})
after(closeApp)

test('made by an owner or admin, and offered beside the real ones', async () => {
  assert.equal((await as(A.operator, ctx.t).post('/api/practice-location', { copy: ctx.V })).status, 403)
  const { practices, venues, pin } = await ok(ctx.owner.get('/api/practice-location'))
  assert.deepEqual([practices.map(p => p.id), venues.some(v => v.id === ctx.P), venues.length >= 2, pin], [[ctx.P], false, true, ctx.made.pin])
  assert.deepEqual((await ok(as(B.owner, ctx.b).get('/api/practice-location'))).practices, [])
})

test('it is a copy of a real one, on its menus, and copying again brings it up to date', async () => {
  const again = body => ctx.owner.post('/api/practice-location', body)
  const setup = async (v, h) => ok(ctx.owner.get(`/api/pos/venues/${v}/setup`, undefined, h))
  const names = l => (l || []).map(x => x.name).sort()
  assert.ok(ctx.made.devices > 0 && ctx.made.plan && /^\d{4}$/.test(ctx.made.pin) && ctx.made.staff > 0, JSON.stringify(ctx.made))
  // Making it wrote nothing that a real location sees, but a menu's words in other languages.
  const now = await rowsOf('')
  assert.deepEqual(ctx.tables.filter(x => !['menu_translations', 'practice_venues'].includes(x) && print(ctx.first[x]) !== print(now[x])), [])
  const [a, b] = [await setup(ctx.V, {}), await setup(ctx.P, ctx.at)]
  for (const k of ['streams', 'order_types', 'kds_stations', 'courses', 'roles']) assert.deepEqual(names(b[k]), names(a[k]), k)
  assert.ok(b.kds_stations.length && b.kds_stations.every(s => !a.kds_stations.some(x => x.id === s.id)), 'its own stations')
  // Nothing of it names a row only the real location has.
  const [only, inside] = [new Set(Object.values(now).flat().map(r => r.id)), await rowsOf(ctx.P)]
  for (const rows of Object.values(inside)) for (const r of rows) only.delete(r.id)
  const mine = await itsRows()
  const wrong = []
  for (const [t, rows] of Object.entries(inside)) for (const r of rows) if (t !== 'practice_venues' && mine.ids.has(String(r.id))) for (const id of JSON.stringify(r).match(UUID) || []) if (only.has(id) && id !== ctx.V) wrong.push(t + ' names ' + id + ' of ' + Object.keys(now).find(x => now[x].some(y => y.id === id)))
  assert.deepEqual([...new Set(wrong)].slice(0, 5), [])
  // Renamed at the real one, and copied again: the same rows.
  const st = a.kds_stations[0]
  await withTenant(ctx.t, tx => tx`UPDATE kds_stations SET name = 'Zqx renamed' WHERE id = ${st.id}`)
  const more = await ok(again({ copy: ctx.V }))
  assert.deepEqual([more.id, more.made, more.pin], [ctx.P, false, ctx.made.pin])
  const c = await setup(ctx.P, ctx.at)
  assert.deepEqual(c.kds_stations.map(s => s.id).sort(), b.kds_stations.map(s => s.id).sort())
  assert.ok(names(c.kds_stations).includes('Zqx renamed'))
  await withTenant(ctx.t, tx => tx`UPDATE kds_stations SET name = ${st.name} WHERE id = ${st.id}`)
  await ok(again({ copy: ctx.V }))
  assert.equal((await again({ copy: ctx.P })).status, 404)
  assert.equal((await as(A.operator, ctx.t).delete('/api/practice-location/' + ctx.P)).status, 403)
  assert.equal((await as(B.owner, ctx.b).delete('/api/practice-location/' + ctx.P)).status, 404)
})

test('its live restaurant: devices switched on in the picture, staff and customers', async () => {
  const url = '/api/scene/venues/' + ctx.P
  const real = '/api/scene/venues/' + ctx.V
  assert.equal((await ok(ctx.owner.get(real))).practice, false)
  assert.equal((await ctx.owner.put(real + '/crew', { running: true, pace: 'busy' })).status, 422)
  const live = await ok(there.get(url))
  assert.ok(live.practice && live.plan_version)
  const { plan } = await ok(there.get(url + '/plan'))
  const place = placesOf(plan).find(p => p.takes === 'terminal').place
  // At the real venue one opened from the picture is a device of its own, never the one that stands there.
  assert.equal((await ok(ctx.owner.post(real + '/seat', { place }))).device_id, null)
  const seat = new URL((await ok(there.post(url + '/seat', { place }))).url).searchParams.get('seat')
  const inside = { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET }
  const shown = (await ctx.app.inject({ method: 'POST', url: '/pos-api/pairings', payload: { app: 'terminal', seat }, headers: inside })).json()
  // With no device at the place it shows a code to link; with one it is that device, no code typed in.
  const device = shown.linked ? await ok(there.get(url)).then(l => l.devices.find(d => l.links.some(x => x.place === place && x.device_id === d.id)))
    : (await ok(there.post(`/api/pos/venues/${ctx.P}/link`, { code: shown.code, name: 'Zpractice seat' }))).device
  assert.ok((await ok(there.get(url))).links.some(l => l.place === place && l.device_id === device.id))
  await ok(ctx.owner.put(url + '/crew', { running: true, pace: 'busy' }, ctx.at))
  await ok(there.post(url + '/seat/off', { place }))
  const before = await rowsOf('')
  let did = 0
  for (let i = 0; i < 6; i += 1) {
    await at(() => withTenant(ctx.t, tx => tx`UPDATE scene_crews SET beat_at = now() - interval '10 seconds', next_guest_at = now() - interval '1 second' WHERE venue_id = ${ctx.P}`))
    did += (await ok(there.post(url + '/crew/beat', {}))).did
  }
  assert.ok(did > 0, 'nobody ordered')
  await ok(ctx.owner.put(url + '/crew', { running: false, pace: 'busy' }, ctx.at))
  const now = await rowsOf('')
  assert.deepEqual(ctx.tables.filter(x => print(before[x]) !== print(now[x])), [])
})

test('its people sign in with their own PINs, or one PIN at every copy; none of their pay is there', async () => {
  const who = async (v, where, pin) => atPractice(where, 'a till\'s config', () => withTenant(ctx.t, async tx => {
    const c = await tillConfig(tx, ctx.t, v)
    const hash = await hashPin(pin, c.pin_salt)
    return c.staff.find(x => x.pin_hash === hash)?.name ?? null
  }))
  const sam = await who(ctx.V, '', '482915')
  assert.ok(sam)
  assert.equal(await who(ctx.P, ctx.P, '482915'), sam)
  assert.equal(await who(ctx.P, ctx.P, ctx.made.pin), 'Practice')
  assert.equal(await who(ctx.V, '', ctx.made.pin), null, 'it opens no real till')
  const pay = (await rowsOf(ctx.P)).cash_staff
  assert.ok(pay.length > 1 && pay.every(r => r.default_rate === null && r.bank_amount === null && !r.left_note))
})

test('another venue has a copy of its own: the same PIN, a ready made floor, and neither copy sees the other', async () => {
  const other = await ok(ctx.owner.post('/api/venues', { name: 'Zqx plain', slug: 'zqx-plain', timezone: 'Europe/London', currency: 'GBP' }))
  const two = await ok(ctx.owner.post('/api/practice-location', { copy: other.id }))
  assert.deepEqual([two.made, two.pin, two.plan], [true, ctx.made.pin, false])
  const at2 = { [PRACTICE_HEADER]: two.id }
  assert.deepEqual((await ok(ctx.owner.get('/api/venues', undefined, at2))).map(v => v.name), ['Zqx plain (practice)'])
  assert.deepEqual((await ok(ctx.owner.get('/api/venues', undefined, ctx.at))).map(v => v.id), [ctx.P])
  assert.equal((await ctx.owner.get('/api/scene/venues/' + ctx.P, undefined, at2)).status, 404)
  assert.equal((await ctx.owner.post('/api/bookings', { venue_id: ctx.P }, at2)).status, 404)
  const live = await ok(ctx.owner.get('/api/scene/venues/' + two.id, undefined, at2))
  assert.ok(live.plan_version && live.can_play)
  const [one, second] = [await rowsOf(ctx.P), await rowsOf(two.id)]
  const mine = new Set(Object.values(one).flat().map(r => r.id))
  const shared = new Set(Object.values(await rowsOf('')).flat().map(r => r.id))
  assert.deepEqual(Object.entries(second).filter(([t, rows]) => t !== 'practice_venues' && rows.some(r => r.id && mine.has(r.id) && !shared.has(r.id))).map(([t]) => t), [])
  // A menu screen set up in its picture: from the group's live menus, numbered apart, and nowhere else.
  const pic = '/api/scene/venues/' + two.id
  const { menus } = await ok(ctx.owner.get(pic + '/screen-choices', undefined, at2))
  assert.ok(menus.length)
  const set = await ok(ctx.owner.post(pic + '/screens', { name: 'Zqx wall', show: { menu_id: menus[0].id }, place: 'menu-screens:1' }, at2))
  const there = await ok(ctx.owner.get(pic, undefined, at2))
  assert.deepEqual([there.screens.map(x => [x.id, x.short_code, x.paired]), there.links.find(l => l.place === 'menu-screens:1')?.screen_id], [[[set.id, 'S1', false]], set.id])
  assert.ok((await ok(ctx.owner.get(pic + '/screens/' + set.id, undefined, at2))).config.menus.length)
  assert.equal((await ok(ctx.owner.get('/api/screens/screens'))).screens.some(x => x.id === set.id), false)
  assert.equal((await ok(ctx.owner.get('/api/practice-location'))).practices.length, 2)
  await ok(ctx.owner.delete('/api/practice-location/' + two.id))
  assert.deepEqual((await ok(ctx.owner.get('/api/practice-location'))).practices.map(p => p.id), [ctx.P])
})

test('several people play at once: with View, limited to the venue, each told who has what', async () => {
  const url = '/api/scene/venues/' + ctx.P
  const role = await ok(ctx.owner.post('/api/access/roles', { key: 'zq_player', label: 'Player', permissions: { pos_setup: 'view' } }))
  const [u] = await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id) VALUES (${ctx.t}, 'zq-player@test.local', 'operator', 'a-zq-player', ${role.id}) RETURNING id`
  await ok(ctx.owner.put(`/api/team/${u.id}/venues`, { venue_ids: [ctx.V], stock: {} }))
  const op = as('a-zq-player', ctx.t)
  const its = await ok(op.get('/api/practice-location'))
  assert.deepEqual([its.practices.map(p => p.id), its.venues.map(v => v.id)], [[ctx.P], [ctx.V]])
  assert.deepEqual((await ok(op.get('/api/venues'))).map(v => v.id), [ctx.V])
  const live = await ok(op.get(url, undefined, ctx.at))
  assert.equal(live.can_play, true)
  assert.equal((await ok(op.get('/api/scene/venues/' + ctx.V))).can_play, false)
  assert.equal((await op.post('/api/scene/venues/' + ctx.V + '/seat', { place: 'x' })).status, 403)
  const { plan } = await ok(there.get(url + '/plan'))
  const now = await ok(there.get(url))
  const { at } = placeDevices(plan, now.devices.map(d => ({ ...d, takes: d.kind })), Object.fromEntries(now.links.filter(l => l.device_id).map(l => [l.place, l.device_id])))
  const tills = placesOf(plan).filter(p => p.takes === 'terminal').map(p => p.place)
  const place = tills.find(p => at[p])
  const show = async (c, at = place, take = false) => {
    const seat = at ? new URL((await ok(c.post(url + '/seat', { place: at, take }, ctx.at))).url).searchParams.get('seat') : undefined
    return (await ctx.app.inject({ method: 'POST', url: '/pos-api/pairings', payload: { app: 'terminal', seat }, headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET } })).json()
  }
  const link = (c, code) => c.post(`/api/pos/venues/${ctx.P}/link`, { code, name: 'Zpractice shared' }, ctx.at)
  assert.equal((await link(op, (await show(op, null)).code)).status, 403, 'a real tablet is linked by a manager')
  // A place with no device: View is enough to set one up there.
  const [bare] = placesOf(plan).filter(p => p.takes === 'kiosk' && !at[p.place])
  if (bare) assert.equal((await ok(op.post(url + '/seat', { place: bare.place }, ctx.at))).device_id, null)
  const id = at[place].id
  const has = async () => (await ok(there.get(url))).devices.find(d => d.id === id)
  assert.equal((await show(op)).linked, true)
  const name = (await has()).taken_by
  assert.equal(name, 'zq-player')
  // The owner opens the same till: it stays the other's until the owner says they take it.
  assert.equal((await ctx.owner.post(url + '/seat', { place }, ctx.at)).status, 409)
  await ok(ctx.owner.post(url + '/seat/off', { place }, ctx.at))
  assert.deepEqual([(await has()).taken_by, (await has()).online], [name, true])
  assert.equal((await show(ctx.owner, place, true)).linked, true)
  assert.notEqual((await has()).taken_by, name)
  assert.equal((await op.post(url + '/seat', { place }, ctx.at)).status, 409)
  await ok(ctx.owner.post(url + '/seat/off', { place }, ctx.at))
  assert.equal((await has()).taken_by, null)
})

test('every table that holds a venue\'s rows has the rule', async () => {
  const rows = await sql`
    SELECT c.table_name AS t FROM information_schema.columns c JOIN information_schema.tables k USING (table_schema, table_name)
     WHERE c.table_schema = 'public' AND k.table_type = 'BASE TABLE' AND c.column_name = 'venue_id'
       AND NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.tablename = c.table_name AND p.policyname = 'practice_limit')`
  // user_venues: who may work where; practice_venues: what is one.
  assert.deepEqual(rows.map(r => r.t).filter(t => !['practice_venues', 'user_venues'].includes(t)), [], 'call practice_policy() in the migration')
})

test('it isn\'t there: not in the list, not by its id, in system mode neither', async () => {
  assert.ok(!(await ok(ctx.owner.get('/api/venues'))).some(v => v.id === ctx.P))
  assert.equal((await ctx.owner.get('/api/venues/' + ctx.P)).status, 404)
  assert.equal((await sql`SELECT 1 FROM venues WHERE id = ${ctx.P}`).length, 0)
  // At it, it is the only one; and naming what is no practice location counts for nothing.
  assert.deepEqual((await ok(ctx.owner.get('/api/venues', undefined, ctx.at))).map(v => v.id), [ctx.P])
  const real = (await ok(ctx.owner.get('/api/venues'))).map(v => v.id)
  assert.deepEqual((await ok(ctx.owner.get('/api/venues', undefined, { [PRACTICE_HEADER]: ctx.V }))).map(v => v.id), real)
  assert.ok(!(await ok(as(B.owner, ctx.b).get('/api/venues', undefined, ctx.at))).some(v => v.id === ctx.P), 'another group\'s')
})

test('filled as a real location is, from the practice location: no real venue\'s row changes', { timeout: 10 * 60_000 }, async t => {
  const before = await rowsOf('')
  const swap = s => s.replaceAll(ctx.V, ctx.P).replaceAll('Zqx', 'Zpractice')
  const said = {}, crashes = []
  for (const w of ctx.filled.writes) {
    if (!(w.url + JSON.stringify(w.body ?? null)).includes(ctx.V)) continue
    const res = await ctx.owner.request(w.method, swap(w.url), w.body === undefined ? undefined : JSON.parse(swap(JSON.stringify(w.body))), ctx.at)
    said[res.status] = (said[res.status] || 0) + 1
    if (res.status === 500) crashes.push(w.method + ' ' + w.url.replaceAll(ctx.V, 'V') + ' ' + res.body.slice(0, 160))
  }
  t.diagnostic('statuses: ' + JSON.stringify(said))
  const now = await rowsOf('')
  const changed = ctx.tables.filter(x => print(before[x]) !== print(now[x]))
  t.diagnostic('changed for real locations: ' + changed.join(' '))
  assert.deepEqual(crashes, [])
  assert.deepEqual(changed.filter(x => !FOR_EVERYONE[x]), [], 'a real location\'s rows, or the group\'s, changed')
})

/** A call a device makes: signed as itself, and nothing about where it is. */
async function device(d, method, url, body) {
  const res = await ctx.app.inject({
    method, url, payload: body === undefined ? undefined : JSON.stringify(body),
    headers: { authorization: `Device ${d.id}.${d.secret}`, [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
  })
  let json = null
  try { json = res.json() } catch { /* a page */ }
  return { status: res.statusCode, json, body: res.body }
}
const there = { get: u => ctx.owner.get(u, undefined, ctx.at), post: (u, b) => ctx.owner.post(u, b, ctx.at) }
const at = fn => atPractice(ctx.P, 'work at the practice location', fn)

test('a till, a kiosk and a kitchen screen sell and cook there, and only there', async () => {
  const link = (kind, name) => linkDevice(there, ctx.P, { kind, name })
  const [till, kiosk, kds] = [await link('terminal', 'Zpractice till'), await link('kiosk', 'Zpractice kiosk'), await link('kds', 'Zpractice pass')]
  const real = await linkDevice(ctx.owner, ctx.V, { kind: 'terminal', name: 'Zq real till' })
  assert.equal((await device(till, 'GET', '/pos-api/me')).json.venue_id, ctx.P)
  assert.equal((await device(real, 'GET', '/pos-api/me')).json.venue_id, ctx.V)
  // Its kitchen cooks everything at one station: a flow of its own.
  const setup = await ok(there.get(`/api/pos/venues/${ctx.P}/setup`))
  const wok = setup.kds_stations.find(x => x.kind === 'prep')
  const flow = await ok(there.post(`/api/pos/venues/${ctx.P}/kds-flows`, { name: 'Zpractice all' }))
  await ok(ctx.owner.put(`/api/pos/kds-flows/${flow.id}`, { links: [{ from: null, to: wok.id, targets: [] }], layout: {} }, ctx.at))
  await ok(ctx.owner.put(`/api/pos/venues/${ctx.P}/kds-flows/active`, { flow_id: flow.id }, ctx.at))
  const before = await rowsOf('')
  const put = async (d, make) => {
    const { json: config } = await device(d, 'GET', '/pos-api/config')
    assert.equal(config.venue.id, ctx.P)
    assert.deepEqual([config.loyalty, config.vouchers], [null, null], 'the group has both on')
    const { events, error } = make(config)
    assert.equal(error, undefined)
    const res = await device(d, 'POST', '/pos-api/events', { events })
    assert.ok(res.json.results?.length && res.json.results.every(r => r.ok), res.body.slice(0, 400))
    return events[0].check_id
  }
  const same = { numbers: { date: '2020-01-01', check: 0, order: null }, date: '2020-01-02', seed: 'zq' }
  const made = [
    await put(till, config => tillOrder({ config, device: config.device, staff: config.staff[0], ...same })),
    await put(kiosk, config => guestKioskOrder({ config, device: config.device, ...same })),
  ]
  const { json: kitchen } = await device(kds, 'GET', '/pos-api/kitchen/sync')
  const { json: screens } = await device(kds, 'GET', '/pos-api/config')
  assert.ok(kitchen.orders.length >= 1, JSON.stringify(kitchen).slice(0, 300))
  const ready = kitchen.orders.flatMap(o => Object.values(screens.stations).filter(s => ['prep', 'expo'].includes(s.kind))
    .filter(s => o.items.some(i => i.route?.[s.id]?.includes('start') && !i.done?.[s.id])).map(s => [o, s]))[0]
  assert.ok(ready, JSON.stringify([kitchen.orders.map(o => o.items.map(i => [i.name, i.route])), Object.values(screens.stations).map(s => [s.id, s.kind])]).slice(0, 1800))
  const [order, station] = ready
  const bump = await device(kds, 'POST', '/pos-api/events', { events: [{ id: ulid(), type: 'kitchen.bumped', client_at: new Date().toISOString(), payload: { station_id: station.id, order_id: order.id } }] })
  assert.ok(bump.json.results[0].ok, bump.body)
  const checks = where => atPractice(where, 'its checks', () => withTenant(ctx.t, tx => tx`SELECT id FROM pos_checks WHERE id = ANY(${made})`)).then(r => r.length)
  assert.deepEqual([await checks(''), await checks(ctx.P)], [0, 2])
  const now = await rowsOf('')
  assert.deepEqual(ctx.tables.filter(x => print(before[x]) !== print(now[x])), [], 'a real row changed')
  // Another venue's till can't be moved over by its header, and the office's own list keeps them apart.
  const forged = await ctx.app.inject({ url: '/pos-api/config', headers: { authorization: `Device ${real.id}.${real.secret}`, [PRACTICE_HEADER]: ctx.P, [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET } })
  assert.equal(forged.json().venue.id, ctx.V)
  // Its live kitchen view opens by its link alone.
  // A menu screen there.
  const inside = { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET }
  const shown = (await ctx.app.inject({ method: 'POST', url: '/screen-api/pairings', payload: {}, headers: inside })).json()
  const wall = await ok(there.post('/api/screens/screens/claim', { code: shown.code, name: 'Zpractice wall', venue_id: ctx.P }))
  const seen = await ctx.app.inject({ url: '/screen-api/config', headers: { ...inside, authorization: `Screen ${wall.id ?? wall.screen.id}.${shown.secret}` } })
  assert.equal(seen.statusCode, 200, seen.body.slice(0, 300))
  const { token } = await ok(there.post(`/api/pos/venues/${ctx.P}/kitchen-live`, {}))
  assert.equal((await ctx.app.inject({ url: '/pos-api/kitchen-live?token=' + encodeURIComponent(token), headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET } })).statusCode, 200)
  Object.assign(ctx, { till, kiosk })
})

test('what the group counts up is counted apart, so neither side stands in the other\'s way', async () => {
  for (const at of [ctx.at, ctx.at, {}, ctx.at, {}]) {
    const shown = (await ctx.app.inject({ method: 'POST', url: '/screen-api/pairings', payload: {}, headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET } })).json()
    await ok(ctx.owner.post('/api/screens/screens/claim', { code: shown.code, name: 'Zpractice or not', venue_id: at === ctx.at ? ctx.P : ctx.V }, at))
    const word = at === ctx.at ? ctx.P : ''
    await atPractice(word, 'a number taken', () => withTenant(ctx.t, async tx => {
      const n = await nextPoNumber(tx, ctx.t)
      await tx`INSERT INTO purchase_orders (tenant_id, venue_id, supplier_id, number, delivery_date)
               SELECT ${ctx.t}, ${word || ctx.V}, id, ${n}, current_date FROM suppliers WHERE tenant_id = ${ctx.t} LIMIT 1`
    }))
  }
  // An index over a whole group on a venue's rows would let a hidden row refuse a real one.
  const wide = await sql`
    SELECT i.indexname AS n FROM pg_indexes i JOIN pg_policies p ON p.tablename = i.tablename AND p.policyname = 'practice_limit'
     WHERE i.indexdef LIKE 'CREATE UNIQUE%(tenant_id%' AND i.indexdef !~ 'venue_id|save_key|gf_order_id|check_id|line_id|external_id|kiosk_sessions'`
  // A code typed by hand, a slug and a page or pin of a person's or the group's own.
  assert.deepEqual(wide.map(r => r.n).filter(n => !['promotions_code_uniq', 'venues_tenant_id_slug_key', 'website_pages_system_key_uq', 'home_pins_tenant_id_user_sub_sort_order_key', 'rota_rule_changes_key'].includes(n)), [], 'stamp it with practice_venue_id (migration 424)')
})

test('nothing leaves it, and no guest, member or voucher is touched', async t => {
  assert.deepEqual([await isPractice(ctx.t), await at(() => isPractice(ctx.t)), await at(() => isPractice(ctx.b))], [false, true, false])
  const mail = { tenantId: ctx.t, provider: 'smtp', credentials: {}, from: 'a@zqx.test', to: 'b@zqx.test', subject: 'x', html: 'x' }
  assert.equal((await at(() => sendEmail(mail))).provider, 'practice')
  t.mock.method(pushSenders, 'web', async () => assert.fail('a notice went out'))
  assert.equal(await at(() => sendToDevices(ctx.t, [{ id: ctx.P, kind: 'web', token: 'x' }], {})), 0)
  t.mock.method(globalThis, 'fetch', async () => assert.fail('something was sent out'))
  // Payments: the test card machine and test keys only.
  await atPractice('both', 'a real provider\'s machine there', () => withTenant(ctx.t, async tx => {
    const [a] = await tx`INSERT INTO pos_card_accounts (tenant_id, provider, name, mode) VALUES (${ctx.t}, 'sumup', 'Zpractice', 'live') RETURNING id`
    ctx.reader = (await tx`INSERT INTO pos_card_readers (tenant_id, venue_id, account_id, provider, provider_reader_id, name) VALUES (${ctx.t}, ${ctx.P}, ${a.id}, 'sumup', 'zqr1', 'Zpractice real') RETURNING id`)[0].id
  }))
  await assert.rejects(at(() => startSale({ id: ctx.till.id, tenant_id: ctx.t, venue_id: ctx.P, kind: 'terminal', name: 'Till', settings: { card_reader: ctx.reader } },
    { check_id: ulid(), payment_id: ulid(), amount: 500, tip: 0 })), /only the test card machine/)
  await sql`UPDATE tenants SET stripe_mode = 'own', stripe_own_livemode = true WHERE id = ${ctx.t}`
  assert.deepEqual([(await stripeFor(ctx.t)).problem, (await at(() => stripeFor(ctx.t))).problem], ['keys', 'practice'])
  // Tickets are kept as printed; no hub.
  const jobs = await atPractice('both', 'every ticket', () => withTenant(ctx.t, tx => tx`SELECT DISTINCT status FROM pos_print_jobs WHERE venue_id = ${ctx.P}`))
  assert.ok(jobs.every(j => !['queued', 'printing'].includes(j.status)), JSON.stringify(jobs))
  const hub = await showCode('hub')
  assert.equal((await there.post(`/api/pos/venues/${ctx.P}/link`, { code: hub.code, name: 'Hub' })).status, 422)
  // The group's guests.
  const kept = ['customers', 'loyalty_members', 'loyalty_ledger', 'vouchers']
  const before = await rowsOf('')
  assert.ok(kept.every(x => before[x].length), 'none to touch')
  const inside = await rowsOf(ctx.P)
  assert.deepEqual(kept.map(x => inside[x].length), [0, 0, 0, 0])
  assert.equal(await at(() => withTenant(ctx.t, tx => linkCustomer(tx, ctx.t, { name: 'New', email: before.customers[0].email, phone: '07700900123' }))), null)
  assert.equal((await there.post('/api/customers', { name: 'New guest', email: 'new@zqx.test' })).status, 422)
  assert.equal((await device(ctx.till, 'POST', '/pos-api/loyalty/lookup', { q: 'a' })).json.code, 'practice')
  assert.equal((await device(ctx.kiosk, 'POST', '/pos-api/vouchers/lookup', { code: 'ABCD' })).json.code, 'practice')
  const after = await rowsOf('')
  assert.deepEqual(kept.filter(x => print(before[x]) !== print(after[x])), [])
  // An email asked for there is worked on there.
  const b = (await atPractice(ctx.P, 'its bookings', () => withTenant(ctx.t, tx => tx`SELECT id FROM bookings LIMIT 1`)))[0]
  if (b) await processNotification({ name: 'booking_email', data: { bookingId: b.id, tenantId: ctx.t, venueId: ctx.P, type: 'confirmation', practice: ctx.P } }, { info() {}, warn() {}, error() {} })
})

test('no answer at a real location holds anything of the practice one', { timeout: 20 * 60_000 }, async t => {
  const only = await itsRows()
  const filled = only.tables
  t.diagnostic('its rows: ' + only.ids.size + ' ids, ' + only.words.size + ' texts, in ' + filled.length + ' tables')
  assert.ok(only.ids.size > 50 && filled.length > 40, 'too little to look for')
  const real = await rowsOf('')
  const leaks = [], crashes = [], statuses = {}
  const calls = []
  for (const key of allAnswers().keys()) {
    const [method, url] = key.split(' ')
    if (method !== 'GET') continue
    const names = [...url.matchAll(/:([A-Za-z_]+)/g)].map(m => m[1])
    const parts = url.split('/')
    const word = parts.filter(w => w && !w.startsWith(':') && w !== 'api').map(w => w.replace(/-/g, '_').replace(/s$/, '')).filter(w => w.length > 2)
    const pick = n => DATE.test(n) ? '2026-10-19' : OTHER[n]?.[0] ?? (n === 'tenantSlug' ? 'thai-house' : n === 'venueId' || (n === 'id' && parts[2] === 'venues') ? ctx.V
      : (KINDS[n] || ctx.tables.filter(x => word.some(w => x.includes(w)))).map(x => real[x]?.find(r => r.id)?.id).find(Boolean) ?? '00000000-0000-0000-0000-000000000000')
    let u = url
    for (const n of names) u = u.replace(':' + n, encodeURIComponent(pick(n)))
    for (const q of ['', '?' + DAYS]) calls.push({ key, url: u + q })
    // And by the practice location's own ids: not found, never shown.
    if (names.includes('venueId')) calls.push({ key, url: url.replace(':venueId', ctx.P).replace(/:([A-Za-z_]+)/g, (_, n) => encodeURIComponent(pick(n))) + '?' + DAYS })
  }
  const one = async c => {
    const res = await ctx.owner.get(c.url)
    statuses[res.status] = (statuses[res.status] || 0) + 1
    if (res.status === 500) crashes.push(c.url.replaceAll(ctx.V, 'V').replaceAll(ctx.P, 'P') + ' ' + res.body.slice(0, 120))
    const found = leaksIn(res.body || '', c.url, only)
    if (found.length) leaks.push(c.key + ' ' + res.status + ': ' + found.join('; '))
  }
  for (let i = 0; i < calls.length; i += 8) await Promise.all(calls.slice(i, i + 8).map(one))
  t.diagnostic('calls: ' + calls.length + ', statuses: ' + JSON.stringify(statuses))
  assert.deepEqual([...new Set(leaks)], [])
  assert.deepEqual(crashes, [])
})

test('a report counts the sales of the world it is asked in, and what was run stays there', async () => {
  const both = fn => atPractice('both', 'a sale in each', () => withTenant(ctx.t, fn))
  // One sale at the real location, three at the practice one, all today: the venues' day, as the
  // report reads it, which from midnight to 01:00 in a London summer isn't the database's.
  const [{ today }] = await sql`SELECT (now() AT TIME ZONE 'Europe/London')::date::text AS today`
  await both(async tx => {
    for (const [v, n] of [[ctx.V, 1], [ctx.P, 3]]) {
      const [d] = await tx`INSERT INTO pos_days (tenant_id, venue_id, business_date, opened_at, closed_at) VALUES (${ctx.t}, ${v}, ${today}, now(), now()) RETURNING id`
      for (let i = 0; i < n; i += 1) {
        await tx`INSERT INTO pos_checks (id, tenant_id, venue_id, day_id, mode, status, state, last_seq, total, opened_at, closed_at)
                 VALUES (${'zq' + v + i}, ${ctx.t}, ${v}, ${d.id}, 'counter', 'closed', '{}', ${900000 + i}, 1000, now(), now())`
      }
    }
  })
  const spec = { subject: 'till.checks', rows: ['venue.name'], values: [{ measure: 'checks' }], filters: [{ field: 'date', op: 'in_period', value: { relative: 'today' } }] }
  const saved = await ok(ctx.owner.post('/api/reports', { name: 'Zq today', spec }))
  const run = async at => (await ok(ctx.owner.post(`/api/reports/${saved.id ?? saved.report.id}/run`, {}, at))).rows.map(r => r.cells.at(-1)).map(Number)
  const inWorld = async where => (await atPractice(where, 'each world\'s checks', () => withTenant(ctx.t, tx => tx`SELECT 1 FROM pos_checks c JOIN pos_days d ON d.id = c.day_id WHERE d.business_date = ${today}`))).length
  const [real, there] = [await inWorld(''), await inWorld(ctx.P)]
  assert.ok(real >= 1 && there >= 3 && real !== there, real + ' and ' + there)
  assert.deepEqual(await run({}), [real])
  assert.deepEqual(await run(ctx.at), [there], 'asked in the same minute: not the kept answer of the other world')
  assert.deepEqual(await run({}), [real])
  const runs = async where => (await atPractice(where, 'each world\'s runs', () => withTenant(ctx.t, tx => tx`SELECT id FROM report_runs WHERE report_name = 'Zq today'`))).length
  assert.deepEqual([await runs(''), await runs(ctx.P)], [2, 1])
})

test('taken away, it goes with everything done there, and nothing real does', async () => {
  // The group's own design, shared as it looks there: it stays.
  const [design] = await sql`UPDATE kiosk_designs SET share_venue_id = ${ctx.P} WHERE id = (SELECT id FROM kiosk_designs WHERE tenant_id = ${ctx.t} LIMIT 1) RETURNING id`
  const before = await rowsOf('')
  assert.ok((await itsRows()).ids.size > 100)
  await ok(ctx.owner.delete('/api/practice-location/' + ctx.P))
  const [all, now] = [await rowsOf('both'), await rowsOf('')]
  assert.equal((await sql`SELECT share_venue_id FROM kiosk_designs WHERE id = ${design.id}`)[0].share_venue_id, null)
  assert.deepEqual(ctx.tables.filter(x => !['practice_venues', 'pos_pairings', 'screen_pairings', 'kiosk_designs'].includes(x) && print(before[x]) !== print(now[x])), [])
  assert.deepEqual(ctx.tables.filter(x => all[x].length !== now[x].length), [], 'left behind')
  assert.equal((await ok(ctx.owner.get('/api/practice-location'))).practices.length, 0)
  const again = await ok(ctx.owner.post('/api/practice-location', { copy: ctx.V }))
  assert.ok(again.made && again.id !== ctx.P)
})
