// The real sign-in check with an Auth0 custom domain set (issuers round,
// 13 Dec 2026). AUTH0_DOMAIN and AUTH0_CUSTOM_DOMAIN are written below, the
// untidy ways a .env can hold them, before the API's settings are read: the
// file runs in a process of its own (node --test runs one per file), and
// core-signin.test.mjs runs with no custom domain. Tokens are signed by an
// RSA key of this file's own (useKeySetForTests(), as core-signin does).
//
// What it holds to:
//   - both settings are made plain once (no scheme, no trailing slash, lower
//     case), and the issuers allowed are the tenant domain and the custom one;
//   - a token issued on either passes; any other issuer is 401, also one that
//     differs only by scheme, case or the closing slash;
//   - the staff socket's check (verifyAccessToken) takes the same two;
//   - a token with no email is sent to the userinfo of its own issuer.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync } from 'node:crypto'
import Fastify from 'fastify'
import { createSigner } from 'fast-jwt'

process.env.AUTH0_DOMAIN = '  HTTPS://Tenant.Signin.Invalid//  '
process.env.AUTH0_CUSTOM_DOMAIN = ' https://Auth.Signin.Invalid/ '

const { sql, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A } = await import('./support/seed.mjs')
const real = await import('../src/middleware/auth.js?real')
const { env } = await import('../src/config/env.js')

const KID = 'core-signin-domains'
const TENANT = 'https://tenant.signin.invalid/'
const CUSTOM = 'https://auth.signin.invalid/'
const AUD = env.AUTH0_AUDIENCE
const ours = generateKeyPairSync('rsa', { modulusLength: 2048 })
real.useKeySetForTests(async () => ({ keys: [{ ...ours.publicKey.export({ format: 'jwk' }), kid: KID, use: 'sig', alg: 'RS256' }] }))

const now = () => Math.floor(Date.now() / 1000)

/** An Auth0-shaped access token for `sub` issued on `iss`, with no email claim. */
function token(sub, iss) {
  return createSigner({ algorithm: 'RS256', key: ours.privateKey.export({ type: 'pkcs8', format: 'pem' }), kid: KID, noTimestamp: true })(
    { sub, aud: AUD, iss, iat: now(), exp: now() + 3600 })
}

let ids, who

/** A route behind the real requireAuth: who the request is. */
async function ask(tok, tenantId) {
  const res = await who.inject({
    method: 'GET', url: '/who',
    headers: { authorization: 'Bearer ' + tok, ...(tenantId ? { 'x-tenant-id': tenantId } : {}) },
  })
  return { status: res.statusCode, json: res.json() }
}

before(async () => {
  ids = await resetAndSeed()
  who = Fastify({ logger: false })
  who.get('/who', { preHandler: real.requireAuth }, async req => ({
    sub: req.user.sub, email: req.user.email, role: req.user.role, tenantId: req.tenantId,
  }))
  await who.ready()
})

after(async () => {
  await who?.close()
  await closeApp()
})

test('the settings are made plain, and both domains issue', () => {
  assert.equal(env.AUTH0_DOMAIN, 'tenant.signin.invalid')
  assert.equal(env.AUTH0_CUSTOM_DOMAIN, 'auth.signin.invalid')
  assert.deepEqual(real.allowedIssuers(), [TENANT, CUSTOM])
})

test('a token issued on the custom domain passes', async () => {
  const r = await ask(token(A.admin, CUSTOM), ids.a)
  assert.equal(r.status, 200, JSON.stringify(r.json))
  assert.deepEqual([r.json.sub, r.json.role, r.json.tenantId], [A.admin, 'admin', ids.a])
})

test('a token issued on the tenant domain still passes with the custom domain set', async () => {
  const r = await ask(token(A.admin, TENANT), ids.a)
  assert.equal(r.status, 200, JSON.stringify(r.json))
  assert.deepEqual([r.json.sub, r.json.role, r.json.tenantId], [A.admin, 'admin', ids.a])
})

test('any other issuer is 401, also one that differs only by scheme, case or the closing slash', async () => {
  for (const iss of ['https://someone-else.invalid/', 'http://auth.signin.invalid/', 'https://Auth.Signin.Invalid/',
    'https://auth.signin.invalid', 'https://tenant.signin.invalid//', 'tenant.signin.invalid', '']) {
    const r = await ask(token(A.admin, iss), ids.a)
    assert.equal(r.status, 401, JSON.stringify(iss))
    assert.equal(r.json.error, 'Invalid or expired token')
  }
})

test('the socket\'s check (verifyAccessToken) takes both domains and no other', async () => {
  assert.equal((await real.verifyAccessToken(token(A.viewer, CUSTOM))).iss, CUSTOM)
  assert.equal((await real.verifyAccessToken(token(A.viewer, TENANT))).iss, TENANT)
  await assert.rejects(real.verifyAccessToken(token(A.viewer, 'https://someone-else.invalid/')))
})

test('a token with no email is sent to the userinfo of its own issuer', async () => {
  // Two invitations (rows with an email and no sign-in yet); each token
  // carries no email, so the API asks Auth0's userinfo. The stand-in answers
  // each domain's address with a different email, so a token sent to the
  // wrong domain links the wrong invitation.
  const pending = {}
  for (const [key, role] of [['custom', 'viewer'], ['tenant', 'admin']]) {
    const [row] = await sql`
      INSERT INTO users (tenant_id, email, role) VALUES (${ids.a}, ${'userinfo-' + key + '@test.local'}, ${role}) RETURNING id`
    pending[key] = row.id
  }
  const answers = { [CUSTOM + 'userinfo']: 'userinfo-custom@test.local', [TENANT + 'userinfo']: 'userinfo-tenant@test.local' }
  const calls = []
  const realFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    const where = String(url)
    if (!where.endsWith('/userinfo')) return realFetch(url, init)
    calls.push({ url: where, authorization: init?.headers?.Authorization })
    if (!answers[where]) return new Response('{}', { status: 404 })
    return Response.json({ sub: 'x', email: answers[where] })
  }
  try {
    const custom = token('ui-custom', CUSTOM)
    const r1 = await ask(custom, ids.a)
    assert.equal(r1.status, 200, JSON.stringify(r1.json))
    assert.deepEqual([r1.json.email, r1.json.role], ['userinfo-custom@test.local', 'viewer'])
    assert.deepEqual(calls, [{ url: CUSTOM + 'userinfo', authorization: 'Bearer ' + custom }])

    const tenant = token('ui-tenant', TENANT)
    const r2 = await ask(tenant, ids.a)
    assert.equal(r2.status, 200, JSON.stringify(r2.json))
    assert.deepEqual([r2.json.email, r2.json.role], ['userinfo-tenant@test.local', 'admin'])
    assert.deepEqual(calls[1], { url: TENANT + 'userinfo', authorization: 'Bearer ' + tenant })
    assert.equal(calls.length, 2)
  } finally {
    globalThis.fetch = realFetch
  }
  const linked = await sql`SELECT id, auth0_user_id FROM users WHERE tenant_id = ${ids.a} AND id IN ${sql([pending.custom, pending.tenant])} ORDER BY email`
  assert.deepEqual(linked.map(r => [r.id, r.auth0_user_id]), [[pending.custom, 'ui-custom'], [pending.tenant, 'ui-tenant']])
})
