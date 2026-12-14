// Sign-in rules (authCore.js): Auth0's endpoints, a token's claims, refreshing early,
// and keeping the sign-in through a bad signal (the codes checked against shared/signIn.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  discoveryFor, claimsOf, needsRefresh, userOf, SCOPES, EARLY_SECS,
  dropsSignIn, DROP_ON, withTimeout, REFRESH_TIMEOUT_MS, keepsLate, authError,
  SIGNED_OUT, NO_SIGNAL, SIGNED_OUT_WORDS, NO_SIGNAL_WORDS, UNREACHABLE,
} from '../authCore.js'
import { needsSignIn } from '../../shared/signIn.js'

const jwt = claims => 'h.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.s'

test('Auth0\'s endpoints, and offline access for a refresh token', () => {
  const d = discoveryFor('https://obscurekitty.uk.auth0.com/')
  assert.equal(d.authorizationEndpoint, 'https://obscurekitty.uk.auth0.com/authorize')
  assert.equal(d.tokenEndpoint, 'https://obscurekitty.uk.auth0.com/oauth/token')
  assert.ok(SCOPES.includes('offline_access'))
})

test('who is signed in, from the id token', () => {
  assert.deepEqual(userOf(jwt({ sub: 'auth0|1', email: 'jo@x.test', name: 'Jo' })), { sub: 'auth0|1', email: 'jo@x.test', name: 'Jo', picture: null })
  assert.equal(userOf('nonsense'), null)
  assert.equal(claimsOf(jwt({ name: 'Zoë' })).name, 'Zoë', 'non-ASCII names read right')
})

test('the access token is refreshed before it runs out', () => {
  const now = 1_000_000
  assert.equal(needsRefresh(null, now), true)
  assert.equal(needsRefresh({ accessToken: 'a', issuedAt: now, expiresIn: 3600 }, now), false)
  assert.equal(needsRefresh({ accessToken: 'a', issuedAt: now - 3600 + EARLY_SECS - 1, expiresIn: 3600 }, now), true)
  assert.equal(needsRefresh({ accessToken: jwt({ exp: now + 600 }) }, now), false, 'from the token when no lifetime was given')
  assert.equal(needsRefresh({ accessToken: jwt({ exp: now + 60 }) }, now), true)
})

// Keeping the sign-in through a bad signal (13 Dec 2026).

/** What expo-auth-session 58 throws for an OAuth error body: a TokenError. */
const tokenError = (error, description) => Object.assign(new Error(description || error), { code: error, params: { error, error_description: description } })

test('the refresh token is dropped only when Auth0 refuses it', () => {
  assert.deepEqual([...DROP_ON], ['invalid_grant', 'access_denied'])
  assert.equal(dropsSignIn(tokenError('invalid_grant', 'Unknown or invalid refresh token.')), true)
  assert.equal(dropsSignIn(tokenError('access_denied')), true)
  assert.equal(dropsSignIn({ params: { error: 'invalid_grant' } }), true, 'from the body when there is no code')
  assert.equal(dropsSignIn({ code: 'invalid_grant' }), true, 'from the code when there is no body')
  // Kept: no signal, a hang, Auth0 down or busy, a page that isn't JSON, anything else.
  assert.equal(dropsSignIn(new TypeError('Network request failed')), false)
  assert.equal(dropsSignIn(authError(NO_SIGNAL, NO_SIGNAL_WORDS)), false, 'the timeout below')
  assert.equal(dropsSignIn(new SyntaxError('JSON Parse error: Unexpected character: <')), false)
  assert.equal(dropsSignIn(tokenError('server_error')), false)
  assert.equal(dropsSignIn(tokenError('too_many_requests')), false)
  assert.equal(dropsSignIn(tokenError('temporarily_unavailable')), false)
  assert.equal(dropsSignIn({ code: 'ERR_TOKEN', params: { error: 'server_error' } }), false, 'the body wins over a generic code')
  assert.equal(dropsSignIn(null), false)
  assert.equal(dropsSignIn('invalid_grant'), false, 'a bare string is not an OAuth error')
})

test('a refresh that never answers gives up after the timeout, as no signal', async () => {
  assert.equal(REFRESH_TIMEOUT_MS, 15_000)
  const started = Date.now()
  const err = await withTimeout(new Promise(() => {}), 30).then(() => null, e => e)
  assert.ok(err, 'it gave up')
  assert.equal(err.error, NO_SIGNAL)
  assert.equal(err.message, NO_SIGNAL_WORDS)
  assert.equal(dropsSignIn(err), false, 'the refresh token is kept')
  assert.ok(Date.now() - started < 1000)
})

test('a refresh that answers in time is passed through, and its error too', async () => {
  assert.deepEqual(await withTimeout(Promise.resolve({ accessToken: 'a' }), 1000), { accessToken: 'a' })
  const refused = tokenError('invalid_grant')
  await assert.rejects(withTimeout(Promise.reject(refused), 1000), e => e === refused)
})

test('a late refresh is kept only for the same sign-in and the token it was sent with', () => {
  assert.equal(keepsLate({ sent: 'r1', kept: 'r1', sameSignIn: true }), true)
  assert.equal(keepsLate({ sent: 'r1', kept: null, sameSignIn: true }), true, 'nothing newer kept')
  assert.equal(keepsLate({ sent: 'r1', kept: 'r2', sameSignIn: true }), false, 'a newer refresh token is kept by then')
  assert.equal(keepsLate({ sent: 'r1', kept: 'r1', sameSignIn: false }), false, 'signed in or out since')
})

test('the codes the pages get are in step with the admin\'s sign-in rule (shared/signIn.js)', () => {
  const out = authError(SIGNED_OUT, SIGNED_OUT_WORDS)
  const offline = authError(NO_SIGNAL, NO_SIGNAL_WORDS)
  assert.ok(out instanceof Error)
  assert.equal(out.message, SIGNED_OUT_WORDS)
  assert.equal(needsSignIn(out), true, 'signed out: the admin asks the app to sign in')
  assert.equal(needsSignIn(offline), false, 'no signal: never a sign-in, the page shows its error')
  assert.notEqual(UNREACHABLE, null)
  assert.notEqual(SIGNED_OUT, NO_SIGNAL)
})
