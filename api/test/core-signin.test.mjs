// The real sign-in check (middleware/auth.js itself, not the tests' stand-in
// in support/auth-stub.mjs) and the staff live-updates socket (config/ws.js),
// with tokens signed by an RSA key of this file's own: useKeySetForTests()
// points the key set at it. The other test files sign in with "test:<sub>".
//
// What the sign-in fixes of 13 Dec 2026 hold to:
//   - the token's audience and issuer are checked (fast-jwt's allowedAud and
//     allowedIss); an Auth0-style aud array with the API's audience passes;
//   - a database that doesn't answer, or a link that doesn't finish, is 503
//     (try again), never 401 and never a role guessed from the token;
//   - one person (one sub) has a row, and a role, in each group (migration 348);
//   - the socket checks the token as the API does, finds the person by sub
//     only, needs the level of the room it asks for (topic=bookings: Bookings
//     at View; topic=orders: Online orders at View; platform admins aside),
//     keeps the two rooms apart, and closes when the token expires or after
//     an hour at most (fix round, 13 Dec 2026).
// Times: every token's exp is set from the clock when it is signed (an hour
// on, an hour back, three seconds on), so nothing depends on the day or hour;
// socketLife() is given its clock.
// Issuers (issuers round, 13 Dec 2026): this file runs with no Auth0 custom
// domain (AUTH0_CUSTOM_DOMAIN empty, which is unset, written before the
// API's settings are read below), so only the tenant domain issues;
// core-signin-domains.test.mjs runs with one.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { generateKeyPairSync } from 'node:crypto'
import Fastify from 'fastify'
import WebSocket from 'ws'
import { createSigner } from 'fast-jwt'

process.env.AUTH0_CUSTOM_DOMAIN = ''

const { as, ok, sql, closeApp, getApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B, PLATFORM } = await import('./support/seed.mjs')
const real = await import('../src/middleware/auth.js?real')
const wsMod = await import('../src/config/ws.js')
const { attachWss, broadcast } = wsMod
const { env, authHost } = await import('../src/config/env.js')

const KID = 'core-signin'
const NS = 'https://macaroonie.com/claims/'
const ISS = `https://${env.AUTH0_DOMAIN}/`
const AUD = env.AUTH0_AUDIENCE
const ours = generateKeyPairSync('rsa', { modulusLength: 2048 })
const theirs = generateKeyPairSync('rsa', { modulusLength: 2048 })
const pem = k => k.export({ type: 'pkcs8', format: 'pem' })
real.useKeySetForTests(async () => ({ keys: [{ ...ours.publicKey.export({ format: 'jwk' }), kid: KID, use: 'sig', alg: 'RS256' }] }))

const now = () => Math.floor(Date.now() / 1000)

/** An Auth0-shaped access token for `sub`, signed with our key unless told otherwise. */
function token(sub, { key = ours.privateKey, aud = AUD, iss = ISS, exp = now() + 3600, email = null, drop = [] } = {}) {
  const payload = { sub, aud, iss, iat: now(), exp }
  if (email) payload[NS + 'email'] = email
  for (const claim of drop) delete payload[claim]
  return createSigner({ algorithm: 'RS256', key: pem(key), kid: KID, noTimestamp: true })(payload)
}

const CHECK_FAILED = 'We couldn\'t check your sign-in just now. Try again in a moment.'

let ids, venueA, who, server, wss, port
const sockets = []

/** A route behind the real requireAuth: who the request is. */
async function ask(tok, tenantId) {
  const res = await who.inject({
    method: 'GET', url: '/who',
    headers: { authorization: 'Bearer ' + tok, ...(tenantId ? { 'x-tenant-id': tenantId } : {}) },
  })
  return { status: res.statusCode, json: res.json() }
}

/** A staff socket (topic bookings: the Timeline's; orders: the orders board's): resolves once it is connected or closed. */
function listen(tok, venueId = venueA, topic = null) {
  return new Promise(resolve => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?token=${encodeURIComponent(tok)}&venue=${venueId}${topic ? '&topic=' + topic : ''}`)
    sockets.push(ws)
    const out = { ws, connected: false, closed: null, msgs: [] }
    out.whenClosed = new Promise(done => ws.on('close', (code, reason) => {
      out.closed = { code, reason: String(reason) }
      done(out.closed)
      resolve(out)
    }))
    ws.on('message', raw => {
      const msg = JSON.parse(String(raw))
      out.msgs.push(msg)
      if (msg.type === 'connected') { out.connected = true; resolve(out) }
    })
    ws.on('error', () => {})
  })
}

/** Resolves with the socket's messages once one of `type` has come. */
async function heard(s, type, ms = 3000) {
  const end = Date.now() + ms
  while (!s.msgs.some(m => m.type === type)) {
    if (Date.now() > end) throw new Error('Timed out waiting for ' + type + ': ' + JSON.stringify(s.msgs))
    await new Promise(r => setTimeout(r, 20))
  }
  return s.msgs.map(m => m.type)
}

const within = (p, ms, what) => Promise.race([
  p, new Promise((_, rej) => setTimeout(() => rej(new Error('Timed out waiting for ' + what)), ms)),
])

/** A users row made straight in the database (the invite route needs Auth0). */
async function person(tenantId, { sub = null, email, role = 'operator' }) {
  const [row] = await sql`
    INSERT INTO users (tenant_id, email, role, auth0_user_id)
    VALUES (${tenantId}, ${email}, ${role}, ${sub}) RETURNING id`
  return row.id
}

before(async () => {
  ids = await resetAndSeed()
  const owner = as(A.owner, ids.a)
  venueA = (await ok(owner.post('/api/venues', { name: 'Signin Ware', slug: 'signin-ware', timezone: 'Europe/London' }), 'venue')).id

  // A role of A's own with no Bookings, and a person on it.
  const role = await ok(owner.post('/api/access/roles', { key: 'no_bookings', label: 'No bookings', permissions: { bookings: 'none' } }), 'role')
  const noBook = await person(ids.a, { sub: 'a-nobook', email: 'a-nobook@test.local' })
  await ok(owner.patch('/api/team/' + noBook, { role: role.id }), 'give the role')
  // A person taken off the team.
  const gone = await person(ids.a, { sub: 'a-gone', email: 'a-gone@test.local' })
  await ok(owner.patch('/api/team/' + gone, { is_active: false }), 'deactivate')
  // Online orders at View and no Bookings (the orders board's people), and
  // the other way round.
  const ordersOnly = await ok(owner.post('/api/access/roles', { key: 'orders_only', label: 'Orders only', permissions: { bookings: 'none', web_orders: 'view' } }), 'role')
  await ok(owner.patch('/api/team/' + await person(ids.a, { sub: 'a-orders', email: 'a-orders@test.local' }), { role: ordersOnly.id }), 'give the role')
  const noOrders = await ok(owner.post('/api/access/roles', { key: 'no_orders', label: 'No orders', permissions: { bookings: 'view', web_orders: 'none' } }), 'role')
  await ok(owner.patch('/api/team/' + await person(ids.a, { sub: 'a-noorders', email: 'a-noorders@test.local' }), { role: noOrders.id }), 'give the role')

  who = Fastify({ logger: false })
  who.get('/who', { preHandler: real.requireAuth }, async req => ({
    sub: req.user.sub, role: req.user.role, tenantId: req.tenantId, isPlatformAdmin: req.isPlatformAdmin,
  }))
  await who.ready()

  server = http.createServer()
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  port = server.address().port
  wss = attachWss(server)
})

after(async () => {
  for (const ws of sockets) ws.terminate()
  for (const ws of wss?.clients ?? []) ws.terminate()
  await new Promise(r => wss ? wss.close(r) : r())
  await new Promise(r => server ? server.close(r) : r())
  await who?.close()
  await closeApp()
})

// ── The token ──────────────────────────────────────────────

test('a good token passes, with the role of the person\'s row', async () => {
  const r = await ask(token(A.admin), ids.a)
  assert.equal(r.status, 200, JSON.stringify(r.json))
  assert.deepEqual(r.json, { sub: A.admin, role: 'admin', tenantId: ids.a, isPlatformAdmin: false })
})

test('an expired token is 401', async () => {
  const r = await ask(token(A.admin, { exp: now() - 3600 }), ids.a)
  assert.equal(r.status, 401)
  assert.equal(r.json.error, 'Invalid or expired token')
})

test('a token signed by another key is 401', async () => {
  const r = await ask(token(A.admin, { key: theirs.privateKey }), ids.a)
  assert.equal(r.status, 401)
})

test('a token for another audience is 401', async () => {
  const r = await ask(token(A.admin, { aud: 'https://api.someone-else.invalid' }), ids.a)
  assert.equal(r.status, 401)
})

test('a token from another issuer is 401', async () => {
  const r = await ask(token(A.admin, { iss: 'https://someone-else.invalid/' }), ids.a)
  assert.equal(r.status, 401)
})

test('a token with no audience or no issuer is 401', async () => {
  assert.equal((await ask(token(A.admin, { drop: ['aud'] }), ids.a)).status, 401)
  assert.equal((await ask(token(A.admin, { drop: ['iss'] }), ids.a)).status, 401)
})

test('an Auth0-style aud array holding the API audience passes', async () => {
  const r = await ask(token(A.admin, { aud: [AUD, ISS + 'userinfo'] }), ids.a)
  assert.equal(r.status, 200, JSON.stringify(r.json))
  assert.equal(r.json.role, 'admin')
  const wrong = await ask(token(A.admin, { aud: ['https://api.someone-else.invalid', ISS + 'userinfo'] }), ids.a)
  assert.equal(wrong.status, 401)
})

// ── Issuers: the tenant domain, and a custom domain when set ──

test('with no custom domain (empty is unset) only the tenant domain issues: a custom domain\'s token is 401', async () => {
  assert.equal(env.AUTH0_CUSTOM_DOMAIN, undefined)
  assert.deepEqual(real.allowedIssuers(), [ISS])
  const r = await ask(token(A.admin, { iss: 'https://auth.custom.invalid/' }), ids.a)
  assert.equal(r.status, 401)
  assert.equal(r.json.error, 'Invalid or expired token')
  await assert.rejects(real.verifyAccessToken(token(A.admin, { iss: 'https://auth.custom.invalid/' })))
  assert.equal((await ask(token(A.admin), ids.a)).status, 200)
})

test('authHost(): a scheme, trailing slashes, spaces and capitals dropped; empty stays empty', () => {
  for (const raw of ['auth.example.com', 'https://auth.example.com', 'https://auth.example.com/', 'HTTPS://Auth.Example.COM//',
    'http://auth.example.com/', '  auth.example.com  ', ' https://auth.example.com/ ']) {
    assert.equal(authHost(raw), 'auth.example.com', JSON.stringify(raw))
  }
  for (const raw of ['', '   ', undefined, null, 'https://', '/']) assert.equal(authHost(raw), '', JSON.stringify(raw))
})

test('allowedIssuers(): the tenant domain, then the custom domain when set, each once and made plain', () => {
  assert.deepEqual(real.allowedIssuers('tenant.example.com'), ['https://tenant.example.com/'])
  assert.deepEqual(real.allowedIssuers('tenant.example.com', ''), ['https://tenant.example.com/'])
  assert.deepEqual(real.allowedIssuers('tenant.example.com', '  '), ['https://tenant.example.com/'])
  assert.deepEqual(real.allowedIssuers('tenant.example.com', 'auth.example.com'), ['https://tenant.example.com/', 'https://auth.example.com/'])
  assert.deepEqual(real.allowedIssuers('https://Tenant.Example.com/', ' HTTPS://Auth.Example.com// '), ['https://tenant.example.com/', 'https://auth.example.com/'])
  assert.deepEqual(real.allowedIssuers('tenant.example.com', 'https://TENANT.example.com/'), ['https://tenant.example.com/'])
})

// ── One person, two groups (migration 348) ─────────────────

test('one person in two groups gets each group\'s own role', async () => {
  await person(ids.a, { sub: 'two-groups', email: 'two@test.local', role: 'viewer' })
  await person(ids.b, { sub: 'two-groups', email: 'two@test.local', role: 'admin' })
  const inA = await ask(token('two-groups'), ids.a)
  const inB = await ask(token('two-groups'), ids.b)
  assert.equal(inA.status, 200, JSON.stringify(inA.json))
  assert.equal(inB.status, 200, JSON.stringify(inB.json))
  assert.deepEqual([inA.json.tenantId, inA.json.role], [ids.a, 'viewer'])
  assert.deepEqual([inB.json.tenantId, inB.json.role], [ids.b, 'admin'])
})

test('a person linked in one group is linked to their invitation in a second', async () => {
  await person(ids.a, { sub: 'linker', email: 'linker@test.local', role: 'operator' })
  const pending = await person(ids.b, { email: 'linker@test.local', role: 'admin' })
  const r = await ask(token('linker', { email: 'linker@test.local' }), ids.b)
  assert.equal(r.status, 200, JSON.stringify(r.json))
  assert.deepEqual([r.json.tenantId, r.json.role], [ids.b, 'admin'])
  const [row] = await sql`SELECT auth0_user_id FROM users WHERE id = ${pending} AND tenant_id = ${ids.b}`
  assert.equal(row.auth0_user_id, 'linker')
})

// ── A database that doesn't answer ─────────────────────────

test('a database that doesn\'t answer is 503, not 401', async () => {
  // The platform admin look-up waits on the lock past its 3 s limit.
  await sql.begin(async tx => {
    await tx`LOCK TABLE platform_admins IN ACCESS EXCLUSIVE MODE`
    const r = await ask(token(A.admin), ids.a)
    assert.equal(r.status, 503, JSON.stringify(r.json))
    assert.equal(r.json.error, CHECK_FAILED)
  })
  assert.equal((await ask(token(A.admin), ids.a)).status, 200)
})

test('a link that doesn\'t finish is 503, never a role guessed from the token', async () => {
  await person(ids.a, { sub: 'slow-link', email: 'slow-link@test.local', role: 'viewer' })
  const pending = await person(ids.b, { email: 'slow-link@test.local', role: 'viewer' })
  const tok = token('slow-link', { email: 'slow-link@test.local' })
  // The invitation's row is held, so linking it waits past its 2 s limit.
  await sql.begin(async tx => {
    await tx`SELECT id FROM users WHERE id = ${pending} AND tenant_id = ${ids.b} FOR UPDATE`
    const r = await ask(tok, ids.b)
    assert.equal(r.status, 503, JSON.stringify(r.json))
    assert.equal(r.json.error, CHECK_FAILED)
  })
  // The link sent before the 503 finishes once the row is free; then the
  // row's own role.
  const deadline = Date.now() + 5000
  while ((await sql`SELECT auth0_user_id FROM users WHERE id = ${pending} AND tenant_id = ${ids.b}`)[0].auth0_user_id !== 'slow-link') {
    assert.ok(Date.now() < deadline, 'the held link to finish')
    await new Promise(r => setTimeout(r, 50))
  }
  const again = await ask(tok, ids.b)
  assert.equal(again.status, 200, JSON.stringify(again.json))
  assert.equal(again.json.role, 'viewer')
})

// ── The staff live-updates socket ──────────────────────────

test('socket: a member with Bookings at View connects', async () => {
  const s = await within(listen(token(A.viewer)), 5000, 'the socket')
  assert.equal(s.connected, true, JSON.stringify(s.closed))
  s.ws.close()
})

test('socket: a member whose role has no Bookings is refused', async () => {
  const s = await within(listen(token('a-nobook')), 5000, 'the socket')
  assert.equal(s.connected, false)
  assert.equal(s.closed.code, 4003)
})

test('socket: a deactivated member is refused', async () => {
  const s = await within(listen(token('a-gone')), 5000, 'the socket')
  assert.equal(s.connected, false)
  assert.equal(s.closed.code, 4003)
})

test('socket: someone from another group is refused', async () => {
  const s = await within(listen(token(B.owner)), 5000, 'the socket')
  assert.equal(s.connected, false)
  assert.equal(s.closed.code, 4003)
})

test('socket: a token whose email is a member\'s but whose sub is nobody\'s is refused', async () => {
  const s = await within(listen(token('not-a-member', { email: A.viewer + '@test.local' })), 5000, 'the socket')
  assert.equal(s.connected, false)
  assert.equal(s.closed.code, 4003)
})

test('socket: a platform admin connects', async () => {
  const s = await within(listen(token(PLATFORM)), 5000, 'the socket')
  assert.equal(s.connected, true, JSON.stringify(s.closed))
  s.ws.close()
})

test('socket: an expired token or one for another audience is refused', async () => {
  for (const tok of [token(A.viewer, { exp: now() - 3600 }), token(A.viewer, { aud: 'https://api.someone-else.invalid' })]) {
    const s = await within(listen(tok), 5000, 'the socket')
    assert.equal(s.connected, false)
    assert.equal(s.closed.code, 4001)
  }
})

test('socket: it closes itself when the token expires', async () => {
  const s = await within(listen(token(A.viewer, { exp: now() + 3 })), 5000, 'the socket')
  assert.equal(s.connected, true, JSON.stringify(s.closed))
  const closed = await within(s.whenClosed, 8000, 'the socket to close at the token\'s expiry')
  assert.deepEqual(closed, { code: 4001, reason: 'Token expired' })
})

// ── Two rooms: bookings and orders (fix round, 13 Dec 2026) ──

test('socket: an orders-only role connects to the orders room and hears no booking', async () => {
  const s = await within(listen(token('a-orders'), venueA, 'orders'), 5000, 'the socket')
  assert.equal(s.connected, true, JSON.stringify(s.closed))
  broadcast(venueA, { type: 'booking.created', data: { guest_name: 'Secret Sam', guest_phone: '0700' } })
  broadcast(venueA, { type: 'ordering.settings', data: { is_paused: true } })
  broadcast(venueA, { type: 'order.created', data: { id: 'o1' } })
  const types = await heard(s, 'order.created')
  assert.deepEqual(types, ['connected', 'ordering.settings', 'order.created'])
  s.ws.close()
})

test('socket: the bookings room hears bookings and no order events', async () => {
  for (const topic of [null, 'bookings']) {
    const s = await within(listen(token(A.viewer), venueA, topic), 5000, 'the socket')
    assert.equal(s.connected, true, JSON.stringify(s.closed))
    broadcast(venueA, { type: 'order.created', data: { id: 'o2' } })
    broadcast(venueA, { type: 'ordering.availability', data: { item_id: 'i1' } })
    broadcast(venueA, { type: 'something.else' })
    broadcast(venueA, { type: 'booking.updated', data: { id: 'b1' } })
    assert.deepEqual(await heard(s, 'booking.updated'), ['connected', 'booking.updated'], 'topic ' + topic)
    s.ws.close()
  }
})

test('socket: the orders room needs Online orders at View, the bookings room Bookings', async () => {
  const noOrders = await within(listen(token('a-noorders'), venueA, 'orders'), 5000, 'the socket')
  assert.equal(noOrders.connected, false)
  assert.equal(noOrders.closed.code, 4003)
  const noBookings = await within(listen(token('a-orders'), venueA, 'bookings'), 5000, 'the socket')
  assert.equal(noBookings.connected, false)
  assert.equal(noBookings.closed.code, 4003)
  const unknown = await within(listen(token(A.owner), venueA, 'everything'), 5000, 'the socket')
  assert.equal(unknown.connected, false)
  assert.equal(unknown.closed.code, 4003)
})

test('socket: with Bookings switched off for a group, its orders board still connects', async () => {
  const b = as(B.owner, ids.b)
  const venueB = (await ok(b.post('/api/venues', { name: 'Signin Bee', slug: 'signin-bee', timezone: 'Europe/London' }), 'venue')).id
  await ok(b.patch('/api/access/module-groups/bookings', { is_enabled: false }), 'bookings off')
  try {
    const orders = await within(listen(token(B.owner), venueB, 'orders'), 5000, 'the socket')
    assert.equal(orders.connected, true, JSON.stringify(orders.closed))
    orders.ws.close()
    const bookings = await within(listen(token(B.owner), venueB, 'bookings'), 5000, 'the socket')
    assert.equal(bookings.connected, false)
    assert.equal(bookings.closed.code, 4003)
  } finally {
    await ok(b.patch('/api/access/module-groups/bookings', { is_enabled: true }), 'bookings back on')
  }
})

test('socketLife: an hour at most, the token\'s expiry when that is sooner', () => {
  assert.equal(typeof wsMod.socketLife, 'function')
  const exp = 1_900_000_000
  assert.deepEqual(wsMod.socketLife(exp, (exp - 86400) * 1000), { ms: 3_600_000, reason: 'Check again' })
  assert.deepEqual(wsMod.socketLife(exp, (exp - 3600) * 1000), { ms: 3_600_000, reason: 'Token expired' })
  assert.deepEqual(wsMod.socketLife(exp, (exp - 600) * 1000), { ms: 600_000, reason: 'Token expired' })
  assert.ok(!(wsMod.socketLife(exp, exp * 1000 + 1).ms > 0))
})

// A platform admin's access token (mcp_..., the staff connector's) passes
// requirePlatformAdmin() and nothing else of a platform admin's (15 Dec 2026,
// for Pepper's Backlog tools, which read GET /api/backlog through callApi()):
// its role, module levels and the cross-tenant views stay its person's own
// membership in the token's group (req.platformAdminToken; req.isPlatformAdmin
// stays false). Only the connector and the server's own in-process calls take
// a token, so the routes are asked in process. Looked up on every request.
test('a platform admin\'s access token passes the platform-admin gate and nothing else', async () => {
  const app = await getApp()
  const call = (tok, url, internal = true) => app.inject({
    method: 'GET', url,
    headers: { authorization: 'Bearer ' + tok, ...(internal ? { [real.INTERNAL_CALL_HEADER]: real.INTERNAL_CALL_SECRET } : {}) },
  })
  // The platform admin is an operator of group A (a token is a team member's).
  const [member] = await sql`
    INSERT INTO users (tenant_id, email, role, auth0_user_id) VALUES (${ids.a}, 'platform@test.local', 'operator', ${PLATFORM}) RETURNING id`
  const issues = [], tokens = []
  const made = async (sub, name) => {
    const row = await ok(as(sub, ids.a).post('/api/ai/tokens', { name }), name)
    tokens.push(row.id)
    return row.token
  }
  try {
    const adminToken = await made(PLATFORM, 'Claude')
    const ownerToken = await made(A.owner, 'Owner app')
    assert.equal((await call(adminToken, '/api/backlog')).statusCode, 200, 'the platform admin\'s token passes requirePlatformAdmin')
    assert.equal((await call(ownerToken, '/api/backlog')).statusCode, 403, 'an owner\'s token doesn\'t')
    // Still only for the connector and in-process calls.
    assert.equal((await call(adminToken, '/api/backlog', false)).statusCode, 401)
    await sql`UPDATE platform_admins SET is_active = false WHERE auth0_user_id = ${PLATFORM}`
    try {
      assert.equal((await call(adminToken, '/api/backlog')).statusCode, 403, 'taken off the platform admins: the next request')
    } finally {
      await sql`UPDATE platform_admins SET is_active = true WHERE auth0_user_id = ${PLATFORM}`
    }
    assert.equal((await call(adminToken, '/api/backlog')).statusCode, 200, 'back on: the next request')

    // Nothing else: requireRole('admin', 'owner') (GET /api/team) passes the
    // platform admin's sign-in and refuses their token, an operator's.
    assert.equal((await as(PLATFORM, ids.a).get('/api/team')).status, 200, 'the sign-in passes')
    assert.equal((await as(A.operator, ids.a).get('/api/team')).status, 403, 'an operator doesn\'t')
    assert.equal((await call(adminToken, '/api/team')).statusCode, 403, 'the token has its person\'s role')
    // ...and the cross-tenant view (GET /api/issues?scope=all) stays the sign-in's.
    issues.push((await ok(as(A.owner, ids.a).post('/api/issues', { title: 'Token gate A' }), 'issue A')).id)
    issues.push((await ok(as(B.owner, ids.b).post('/api/issues', { title: 'Token gate B' }), 'issue B')).id)
    const all = await ok(as(PLATFORM, ids.a).get('/api/issues?scope=all'), 'all groups')
    assert.ok(all.some(i => i.title === 'Token gate B'), 'the sign-in sees every group\'s issues')
    const res = await call(adminToken, '/api/issues?scope=all')
    assert.equal(res.statusCode, 200)
    const titles = res.json().map(i => i.title)
    assert.ok(titles.includes('Token gate A'))
    assert.ok(!titles.includes('Token gate B'), 'the token sees its own group\'s only')
  } finally {
    if (issues.length) await sql`DELETE FROM issue_log WHERE id IN ${sql(issues)}`
    if (tokens.length) await sql`DELETE FROM ai_access_tokens WHERE tenant_id = ${ids.a} AND id IN ${sql(tokens)}`
    await sql`DELETE FROM users WHERE id = ${member.id}`
  }
})
