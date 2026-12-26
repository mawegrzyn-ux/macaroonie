// Venues per person (docs/VENUE_ACCESS.md): what the sweep can't show. Who is
// limited and who sets it, a day's work at one's own venue, a list changed, the
// doors with no request of the person's (a print page, a schedule, a rule, a
// socket), tokens, shared devices, and that nobody else notices anything.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, sql, getApp, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B, PLATFORM } from './support/seed.mjs'
import { withTenant, systemSql, tenantSql } from '../src/config/db.js'
import { runAs, asSystem, wholeGroup, serveRequest } from '../src/config/venueLimit.js'
import { personLimit } from '../src/middleware/venueLimit.js'
import { newAccessToken } from '../src/middleware/auth.js'
import { MODULES, levelsOf } from '../src/config/modules.js'
import { runReport, forgetReportResults } from '../src/reports/run.js'
import { fireRules } from '../src/ai/ruleRunner.js'
import { sweepSchedules } from '../src/reports/schedules.js'
import { wants } from '../src/services/notices.js'

const SAM = 'a-sam'
let t, tb, owner, sam, samId, North, South, East, role
const names = rows => rows.map(r => r.name).sort()
const setVenues = (ids, who = samId) => owner.put(`/api/team/${who}/venues`, { venue_ids: ids, stock: {} })

before(async () => {
  const ids = await resetAndSeed()
  t = ids.a
  tb = ids.b
  owner = as(A.owner, t)
  sam = as(SAM, t)
  for (const [name, slug] of [['North', 'n'], ['South', 's'], ['East', 'e']]) {
    const v = await ok(owner.post('/api/venues', { name, slug, timezone: 'Europe/London' }), name)
    if (name === 'North') North = v.id; else if (name === 'South') South = v.id; else East = v.id
  }
  const permissions = Object.fromEntries(MODULES.map(m => [m.key, levelsOf(m.key).includes('manage') ? 'manage' : levelsOf(m.key).at(-1)]))
  role = await ok(owner.post('/api/access/roles', { key: 'everything', label: 'Everything', permissions }), 'role')
  const [u] = await sql`INSERT INTO users (tenant_id, email, role, custom_role_id, auth0_user_id) VALUES (${t}, 'sam@test.local', 'operator', ${role.id}, ${SAM}) RETURNING id`
  samId = u.id
  for (const [v, name] of [[North, 'Norma'], [South, 'Sotiris'], [East, 'Esther']]) await sql`INSERT INTO cash_staff (tenant_id, venue_id, name) VALUES (${t}, ${v}, ${name})`
})

test('nobody is limited to begin with, and only an owner sets a list, never their own', async () => {
  assert.deepEqual(names((await sam.get('/api/venues')).json), ['East', 'North', 'South'])
  assert.equal((await sam.get('/api/me')).json.venues_limited, false)
  assert.equal((await sam.put(`/api/team/${samId}/venues`, { venue_ids: null })).status, 403, 'not an owner')
  assert.equal((await as(A.admin, t).put(`/api/team/${samId}/venues`, { venue_ids: [North], stock: {} })).status, 403)
  const team = (await owner.get('/api/team')).json
  const me = team.find(m => m.auth0_user_id === A.owner), admin = team.find(m => m.auth0_user_id === A.admin)
  assert.equal((await setVenues([North], me.id)).status, 422)
  assert.equal((await setVenues([North], admin.id)).status, 422, 'an admin has every venue')
  assert.equal((await setVenues([])).status, 400, 'none ticked')
  assert.equal((await setVenues(['00000000-0000-4000-8000-000000000000'])).status, 404)
})

test('another group\'s owner can\'t set it, nor tick another group\'s venue', async () => {
  assert.equal((await as(B.owner, tb).put(`/api/team/${samId}/venues`, { venue_ids: null })).status, 404)
  const [other] = await sql`INSERT INTO users (tenant_id, email, role) VALUES (${tb}, 'o@test.local', 'operator') RETURNING id`
  assert.equal((await as(B.owner, tb).put(`/api/team/${other.id}/venues`, { venue_ids: [North], stock: {} })).status, 404)
  assert.equal((await sql`SELECT count(*)::int AS n FROM user_venues`)[0].n, 0)
})

test('from the next request on they have only their venues', async () => {
  await ok(setVenues([North]))
  assert.deepEqual(names((await sam.get('/api/venues')).json), ['North'])
  assert.equal((await sam.get('/api/me')).json.venues_limited, true)
  assert.equal((await owner.get('/api/team')).json.find(m => m.id === samId).venue_ids[0], North)
  for (const url of [`/api/venues/${South}`, `/api/venues/${South}/tables`, `/api/bookings?venue_id=${South}`, `/api/stock/venues/${South}`]) {
    const r = await sam.get(url)
    assert.equal(r.status, 403, url)
    assert.match(r.json.error, /don't have access to that venue/)
    assert.equal(r.json.code, 'venue_limit')
  }
  assert.equal((await owner.get(`/api/venues/${South}`)).status, 200)
})

test('their own venue works: a section, a table, a booking', async () => {
  const s = await ok(sam.post(`/api/venues/${North}/sections`, { name: 'Main' }), 'section')
  await ok(sam.post(`/api/venues/${North}/tables`, { label: 'T1', section_id: s.id, min_covers: 1, max_covers: 4 }), 'table')
  assert.equal((await sam.get(`/api/venues/${North}/tables`)).json.length >= 1, true)
})

test('what every venue shares is read, not changed, and says why', async () => {
  const r = await sam.post('/api/suppliers', { name: 'New Co' })
  assert.equal(r.status, 403)
  assert.match(r.json.error, /shared by every venue/)
  assert.equal((await sam.get('/api/suppliers')).status, 200)
  assert.match((await sam.get('/api/loyalty/members')).json.error, /isn't available yet/)
  assert.equal((await sam.post('/api/venues', { name: 'West', slug: 'w', timezone: 'Europe/London' })).status, 403)
})

test('a venue added later is not theirs until it is ticked, and a list of a venue gone is none', async () => {
  const v = await ok(owner.post('/api/venues', { name: 'Late', slug: 'late', timezone: 'Europe/London' }))
  assert.deepEqual(names((await sam.get('/api/venues')).json), ['North'])
  await ok(setVenues([v.id]))
  await sql`DELETE FROM venues WHERE id = ${v.id}`
  assert.deepEqual((await sam.get('/api/venues')).json, [])
  assert.deepEqual(await personLimit(t, { sub: SAM }), [])
  await ok(setVenues([North]))
})

test('made an admin they have every venue; given the role back, the list holds again', async () => {
  await ok(owner.patch('/api/team/' + samId, { role: 'admin' }))
  assert.equal((await sam.get('/api/venues')).json.length, 3)
  await ok(owner.patch('/api/team/' + samId, { role: role.id }))
  assert.equal((await sam.get('/api/venues')).json.length, 1)
})

test('an invitation can carry the venues', async () => {
  await sql`UPDATE tenants SET auth0_org_id = 'org_test' WHERE id = ${t}`
  const r = await ok(owner.post('/api/team/invite', { email: 'new@test.local', role: 'operator', venue_ids: [South] }), 'invite')
  assert.deepEqual([r.venues_limited, r.venue_ids], [true, [South]])
  assert.equal((await owner.post('/api/team/invite', { email: 'x@test.local', role: 'operator', venue_ids: ['00000000-0000-4000-8000-000000000000'] })).status, 404)
  assert.equal((await owner.get('/api/team')).json.some(m => m.email === 'x@test.local'), false, 'nothing kept of a refused one')
  await sql`UPDATE tenants SET auth0_org_id = NULL WHERE id = ${t}`
})

test('an access token and the connector have their person\'s venues', async () => {
  const { token, hash, prefix } = newAccessToken()
  await sql`INSERT INTO ai_access_tokens (tenant_id, user_id, name, token_hash, token_prefix, expires_at) VALUES (${t}, ${samId}, 'x', ${hash}, ${prefix}, now() + interval '1 day')`
  const r = await as(null, t).get('/api/venues', undefined, { authorization: 'Bearer ' + token })
  assert.deepEqual(names(r.json), ['North'])
  const call = await as(null, null).post('/mcp/staff/thai-house', { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'list_venues', arguments: {} } },
    { authorization: 'Bearer ' + token, accept: 'application/json, text/event-stream' })
  assert.equal(call.status, 200, call.body)
  assert.match(call.body, /North/)
  assert.doesNotMatch(call.body, /South|East/)
})

test('a shared device shows its own venue with nobody switched in, once anyone is limited', async () => {
  const d = await ok(owner.post('/api/shared-devices', { name: 'Tablet', venue_id: South }), 'device')
  const device = { 'x-shared-device': d.token || d.device_token || d.device?.token }
  assert.ok(device['x-shared-device'], JSON.stringify(d))
  assert.deepEqual(names((await owner.get('/api/venues', undefined, device)).json), ['South'])
  assert.deepEqual((await sam.get('/api/venues', undefined, device)).json, [], 'Sam has North, the tablet is South\'s')
  await sql`UPDATE users SET venues_limited = false WHERE tenant_id = ${t}`
  assert.equal((await owner.get('/api/venues', undefined, device)).json.length, 3, 'nobody limited: as before')
  await ok(setVenues([North]))
})

const LIST = { v: 1, subject: 'staff.people', kind: 'list', rows: ['name'] }

test('a transfer: sent to a venue they can\'t look into, and only their own end is theirs to act at', async () => {
  const item = await ok(owner.post('/api/inventory/items', { name: 'Rice', base_unit: 'g', storage: 'ambient' }), 'item')
  const list = await ok(sam.get(`/api/stock/venues/${North}/transfers`))
  assert.deepEqual(names(list.venues), ['East', 'South'], 'where it may go, by name')
  assert.deepEqual(Object.keys(list.venues[0]).sort(), ['id', 'name'])
  const line = { item_id: item.id, qty: 5, unit: 'kg' }
  // One between two venues that aren't theirs takes the first number.
  const theirs = await ok(owner.post(`/api/stock/venues/${South}/transfers`, { to_venue_id: East, lines: [line] }), 'theirs')
  const out = await ok(sam.post(`/api/stock/venues/${North}/transfers`, { to_venue_id: South, lines: [line] }), 'send')
  assert.equal(out.to_name, 'South')
  assert.equal(out.number, theirs.number + 1, 'numbered after the ones they can\'t see')
  assert.equal((await sam.get('/api/stock/transfers/' + theirs.id)).status, 404)
  const lines = [{ line_id: out.lines[0].id, qty: 5, unit: 'kg' }]
  const r = await sam.post(`/api/stock/transfers/${out.id}/receive`, { lines })
  assert.equal(r.status, 403, 'it arrives at South: ' + r.body)
  const back = await ok(owner.post(`/api/stock/venues/${South}/transfers`, { to_venue_id: North, lines: [line] }), 'in')
  assert.equal((await sam.post(`/api/stock/transfers/${back.id}/cancel`, {})).status, 403, 'South sent it')
  assert.equal((await sam.post(`/api/stock/transfers/${out.id}/cancel`, {})).status, 200)
  const today = await ok(sam.get(`/api/stock/venues/${North}/today?date=${new Date().toISOString().slice(0, 10)}`))
  assert.deepEqual(today.incoming.map(x => x.from_name), ['South'], JSON.stringify(Object.keys(today)))
})

test('a delivery\'s price can become their venue\'s, never every venue\'s', async () => {
  const item = await ok(owner.post('/api/inventory/items', { name: 'Oil', base_unit: 'ml', storage: 'ambient' }), 'item')
  const supplier = await ok(owner.post('/api/suppliers', { name: 'Fresh Co' }), 'supplier')
  const q = (await ok(owner.post(`/api/inventory/items/${item.id}/quotes`, { supplier_id: supplier.id, pack_name: 'Tin', pack_qty: 5, pack_unit: 'l', price: 12 }), 'quote')).quotes[0]
  await assert.rejects(runAs([North], () => tenantSql(t)`UPDATE inv_quotes SET price = 99 WHERE id = ${q.id}`), { code: '42501' })
  await assert.rejects(runAs([North], () => tenantSql(t)`INSERT INTO suppliers (tenant_id, name) VALUES (${t}, 'x')`), { code: '42501' })
  const [now] = await sql`SELECT price::float8 AS price FROM inv_quotes WHERE id = ${q.id}`
  assert.equal(now.price, 12)
})

test('Stock at each venue is the lower of the role and the venue\'s own level, judged at the record\'s venue', async () => {
  const levels = stock => ok(owner.put(`/api/team/${samId}/venues`, { venue_ids: [North, South], stock }))
  await levels({ [North]: 'manage', [South]: 'use' })
  assert.deepEqual((await sam.get('/api/me')).json.stock_at, { [North]: 'manage', [South]: 'use' })
  assert.deepEqual((await owner.get('/api/team')).json.find(m => m.id === samId).stock, { [North]: 'manage', [South]: 'use' })
  const area = v => sam.post(`/api/stock/venues/${v}/areas`, { name: 'Shelf' })
  assert.equal((await area(North)).status, 201)
  const no = await area(South)
  assert.deepEqual([no.status, no.json.code], [403, 'stock_level'], no.body)
  // By the record's own id: an area made at South by the owner.
  const theirs = await ok(owner.post(`/api/stock/venues/${South}/areas`, { name: 'Fridge' }))
  assert.equal((await sam.patch('/api/stock/areas/' + theirs.id, { name: 'x' })).json.code, 'stock_level')
  assert.equal((await sam.patch('/api/stock/areas/' + theirs.id + '?venue_id=' + North, { name: 'x' })).json.code, 'stock_level', 'a venue in the address isn\'t the record\'s')
  assert.equal((await area(South.toUpperCase())).json.code, 'stock_level', 'an id in capitals is the same venue')
  assert.equal((await sam.get('/api/stock/meta?venue_id=' + South.toUpperCase())).json.can_manage, false)
  assert.equal((await owner.put(`/api/team/${samId}/venues`, { venue_ids: [North, South] })).status, 400, 'levels left out are not wiped')
  assert.equal((await sam.post('/api/stock/key-lists', { name: 'South list', venue_id: South, item_ids: [] })).status, 403)
  // What the page is told.
  assert.equal((await sam.get('/api/stock/meta?venue_id=' + South)).json.can_manage, false)
  assert.equal((await sam.get('/api/stock/meta?venue_id=' + North)).json.can_manage, true)
  // Use is enough to send; looking only isn't.
  const [item] = (await ok(owner.get('/api/inventory/items'))).items ?? await ok(owner.get('/api/inventory/items'))
  const send = v => sam.post(`/api/stock/venues/${v}/transfers`, { to_venue_id: East, lines: [{ item_id: item.id, qty: 1, unit: item.base_unit }] })
  const out = await send(South)
  assert.equal(out.status, 201, out.body)
  await levels({ [South]: 'view' })
  assert.equal((await send(South)).json.code, 'stock_level')
  assert.equal((await sam.post(`/api/stock/transfers/${out.json.id}/cancel`, {})).status, 403, 'by the transfer\'s own id')
  assert.equal((await sam.get('/api/stock/venues/' + South)).status, 200, 'still seen')
  assert.equal((await area(North)).status !== 403, true, 'no level: the role')
  // Never more than the role: a viewer with Manage at a venue still only looks.
  const [v] = await sql`SELECT id FROM users WHERE auth0_user_id = ${A.viewer} AND tenant_id = ${t}`
  await ok(owner.put(`/api/team/${v.id}/venues`, { venue_ids: [North], stock: { [North]: 'manage' } }))
  assert.equal((await as(A.viewer, t).post(`/api/stock/venues/${North}/areas`, { name: 'No' })).status, 403)
  await ok(owner.put(`/api/team/${v.id}/venues`, { venue_ids: null }))
  await ok(setVenues([North]))
})

test('every stock route that changes a record says which venue it is at', async () => {
  const { allAnswers } = await import('../src/venueAccess/index.js')
  const kinds = ['counts', 'areas', 'adjustments', 'periods', 'production', 'waste', 'key-lists', 'transfers']
  const unknown = [...allAnswers()].filter(([k, a]) => a.is === 'open' && !k.startsWith('GET ') && k.includes(' /api/stock/') && !k.includes(':venueId'))
    .map(([k]) => k.split('/')).filter(p => p[4]?.startsWith(':') && !kinds.includes(p[3])).map(p => p.join('/'))
  assert.deepEqual(unknown, [], 'add its table to RECORDS in src/middleware/stockLevel.js')
})

test('a live socket opens at their venue only, and ends once the venue is taken away', async () => {
  const { createServer } = await import('node:http')
  const { attachWss, closeWss } = await import('../src/config/ws.js')
  process.env.WS_RECHECK_MS = '100'
  const server = createServer()
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  attachWss(server)
  const listen = venue => new Promise(resolve => {
    const ws = new WebSocket(`ws://127.0.0.1:${server.address().port}/ws?token=test:${SAM}&venue=${venue}`)
    const closed = new Promise(done => { ws.onclose = e => { done(e.code); resolve({ open: false, code: e.code }) } })
    ws.onmessage = () => resolve({ open: true, closed })
  })
  try {
    assert.deepEqual(await listen(South), { open: false, code: 4003 })
    const s = await listen(North)
    assert.equal(s.open, true)
    await ok(setVenues([South]))
    assert.equal(await s.closed, 4003)
  } finally {
    delete process.env.WS_RECHECK_MS
    await ok(setVenues([North]))
    await closeWss()
    await new Promise(r => server.close(r))
  }
})

test('a report counts their venues, and a kept result never crosses a changed list', async () => {
  const ctx = { tenantId: t, userKey: SAM, levels: Object.fromEntries(MODULES.map(m => [m.key, 'manage'])) }
  const spec = LIST
  forgetReportResults()
  const all = await runAs(null, () => runReport(ctx, spec))
  const one = await runAs([North], () => runReport(ctx, spec))
  assert.equal(all.rows.length, 3)
  assert.equal(one.rows.length, 1, 'not the kept result of every venue')
})

test('a run kept with every venue is hidden from them, one of their own is not', async () => {
  const add = limit => runAs(limit, () => tenantSql(t)`INSERT INTO report_runs (tenant_id, kind, user_sub) VALUES (${t}, 'run', ${SAM}) RETURNING id, venue_scope`)
  await add(null); await add([North, South]); await add([North])
  const seen = await runAs([North], () => tenantSql(t)`SELECT venue_scope FROM report_runs WHERE tenant_id = ${t}`)
  assert.deepEqual(seen.map(r => r.venue_scope), [[North]])
})

test('a chat is stamped with the widest limit any message had', async () => {
  const [c] = await runAs([North], () => tenantSql(t)`INSERT INTO ai_conversations (tenant_id, channel, user_sub, system_prompt) VALUES (${t}, 'staff_chat', ${SAM}, 'x') RETURNING id`)
  const say = (limit, seq) => runAs(limit, () => tenantSql(t)`INSERT INTO ai_messages (tenant_id, conversation_id, seq, role, content) VALUES (${t}, ${c.id}, ${seq}, 'user', '[]')`)
  const open = limit => runAs(limit, () => tenantSql(t)`SELECT 1 FROM ai_conversations WHERE id = ${c.id}`).then(r => r.length)
  await say([North], 1)
  assert.equal(await open([North]), 1)
  await say([North, South], 2)
  assert.equal(await open([North]), 0)
  assert.equal(await open([North, South]), 1)
  await say(null, 3)
  assert.equal(await open([North, South]), 0)
  assert.equal(await open(null), 1)
})

test('a print page is drawn with the venues its person has when it is opened', async () => {
  const list = (await sam.get('/api/reports')).json
  assert.ok(list)
  const link = limit => runAs(limit, () => tenantSql(t)`
    INSERT INTO report_print_links (tenant_id, report_ref, name, spec, user_sub, levels, expires_at)
    VALUES (${t}, 'x', 'Venues', ${sql.json(LIST)}, ${SAM}, ${sql.json(Object.fromEntries(MODULES.map(m => [m.key, 'manage'])))}, now() + interval '5 minutes') RETURNING id`)
  const [l] = await link(null)
  const page = await as(null, null).get('/api/reports/print/' + l.id)
  assert.equal(page.status, 200, page.body.slice(0, 300))
  assert.match(page.body, /Norma/)
  assert.doesNotMatch(page.body, /Sotiris|Esther/)
})

test('a rule runs with its maker\'s venues, whoever sets it off', async () => {
  await sql`INSERT INTO pepper_rules (tenant_id, name, trigger, conditions, action_tool, action_input, created_by, per_day, sentence)
            VALUES (${t}, 'r', 'waste_logged', '{}', 'send_notice', '{}', ${samId}, 5, 'x')`.catch(async e => {
    await sql`INSERT INTO pepper_rules (tenant_id, name, trigger, conditions, action_tool, action_input, created_by, per_day)
              VALUES (${t}, 'r', 'waste_logged', '{}', 'send_notice', '{}', ${samId}, 5)`.catch(() => { throw e })
  })
  const fire = venue => runAs([South], async () => fireRules(await getApp(), t, { trigger: 'waste_logged', key: 'k' + venue, day: '2026-12-26', venue_id: venue, value: 1000000 }))
  const s = await fire(South)
  assert.equal(s.length ? s[0].status : 'none', 'not_theirs')
  const n = await fire(North)
  assert.notEqual(n[0]?.status, 'not_theirs')
})

test('a notice goes only to someone who has the venue', () => {
  const p = { settings: { enabled: true, venue_ids: [], areas: [], late: true, due_soon: true }, levels: {}, venues: [North] }
  assert.equal(wants(p, { venueId: South, task: { area: 'x' }, kind: 'late', time: '12:00' }), false)
})

test('a due schedule of theirs runs without failing on its own bookkeeping', async () => {
  const [r] = await sql`INSERT INTO report_schedules (tenant_id, starter_key, owner_sub, owner_email, timing, recipients, delivery, next_run_at, enabled)
    VALUES (${t}, 'nope', ${SAM}, 'sam@test.local', ${sql.json({ every: 'day', at: '07:00' })}, '[]', '{}', now() - interval '1 minute', true) RETURNING id`
  const out = await sweepSchedules()
  assert.equal(out.claimed, 1)
  assert.equal(out.failed, 0, JSON.stringify(out))
  const [after] = await sql`SELECT running_until, last_status FROM report_schedules WHERE id = ${r.id}`
  assert.equal(after.running_until, null)
  assert.equal(after.last_status, 'paused')
})

test('system mode and an unknown limit are refused, and one limit never stays on a connection', async () => {
  assert.throws(() => runAs([North], () => systemSql`SELECT 1`), { code: 'venue_limit_system' })
  assert.throws(() => runAs([North], () => systemSql.begin(() => {})), { code: 'venue_limit_system' })
  await runAs([North], () => asSystem('a test', () => systemSql`SELECT 1`))
  await assert.rejects(async () => serveRequest({ user: { sub: 'x' }, tenantId: t, method: 'GET', url: '/' }, () => withTenant(t, tx => tx`SELECT 1`)), /no venue limit/)
  const venues = () => tenantSql(t)`SELECT id FROM venues WHERE tenant_id = ${t}`
  for (let i = 0; i < 60; i++) {
    const [a, b] = await Promise.all([runAs([North], venues), venues()])
    assert.deepEqual([a.length, b.length], [1, 3])
  }
  const [n] = await runAs([North], () => withTenant(t, async tx => {
    const inside = await wholeGroup(tx, () => tx`SELECT count(*)::int AS n FROM venues WHERE tenant_id = ${t}`)
    const after = await tx`SELECT count(*)::int AS n FROM venues WHERE tenant_id = ${t}`
    return [[inside[0].n, after[0].n]]
  }))
  assert.deepEqual(n, [3, 1])
})

test('a platform admin has every venue', async () => {
  assert.equal((await as(PLATFORM, t).get('/api/venues')).json.length, 3)
})

after(closeApp)
