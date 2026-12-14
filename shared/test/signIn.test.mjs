// Signing in again (shared/signIn.js): which token errors send the person to
// sign in, and the guard that stops a loop. The error shapes are the ones
// auth0-spa-js 2.30.0 throws (GenericError / MissingRefreshTokenError carry
// the code in `error`), auth0-react's OAuthError, and the Office app's bridge
// (an Error with `error`, office-app/bridge.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SIGN_IN_AGAIN, needsSignIn, mayRenew, RENEWAL_GUARD_MS, RENEWAL_KEY, SIGN_IN_WORDS, leaveGuarded } from '../signIn.js'

const sdkError = (error, description) => Object.assign(new Error(description), { error, error_description: description })

test('a missing or refused refresh token, or a dropped sign-in, means signing in again', () => {
  assert.equal(needsSignIn(sdkError('missing_refresh_token', "Missing Refresh Token (audience: 'https://api.example.test', scope: 'openid profile email offline_access')")), true)
  assert.equal(needsSignIn(sdkError('invalid_grant', 'Unknown or invalid refresh token.')), true)
  assert.equal(needsSignIn(sdkError('invalid_grant', 'user is blocked')), true)
  assert.equal(needsSignIn(Object.assign(new Error('Signed out. Sign in again in the app.'), { error: 'login_required' })), true, 'the Office app\'s bridge')
  assert.equal(needsSignIn({ error: 'login_required' }), true, 'a plain object with the code, as auth0-react normalises one')
  assert.deepEqual([...SIGN_IN_AGAIN].sort(), ['invalid_grant', 'login_required', 'missing_refresh_token'])
})

test('no signal, a timeout, Auth0 down or an API refusal is not a reason to sign in again', () => {
  assert.equal(needsSignIn(new TypeError('Failed to fetch')), false)
  assert.equal(needsSignIn(new Error("Timeout when executing 'fetch'")), false)
  assert.equal(needsSignIn(sdkError('timeout', 'Timeout')), false)
  assert.equal(needsSignIn(new SyntaxError('Unexpected token < in JSON')), false, 'a 5xx page that isn\'t JSON')
  assert.equal(needsSignIn(sdkError('request_error', 'HTTP error. Unable to fetch https://x/oauth/token')), false)
  assert.equal(needsSignIn(sdkError('too_many_requests', 'Too many requests')), false)
  assert.equal(needsSignIn(Object.assign(new Error('No signal'), { error: 'network_error' })), false, 'the Office app\'s bridge with no signal')
  assert.equal(needsSignIn(Object.assign(new Error('HTTP 401'), { status: 401 })), false, 'the API\'s own 401 is the page\'s business')
  assert.equal(needsSignIn(null), false)
  assert.equal(needsSignIn(undefined), false)
  assert.equal(needsSignIn('missing_refresh_token'), false, 'a bare string is not an error')
  assert.equal(needsSignIn({ error: { code: 'invalid_grant' } }), false)
})

test('the guard: once, then not again for two minutes', () => {
  const now = 1_800_000_000_000
  assert.equal(mayRenew(null, now), true, 'never went: go')
  assert.equal(mayRenew('', now), true)
  assert.equal(mayRenew(String(now - 1000), now), false, 'went a second ago: show the screen instead')
  assert.equal(mayRenew(String(now - RENEWAL_GUARD_MS + 1), now), false)
  assert.equal(mayRenew(String(now - RENEWAL_GUARD_MS), now), true, 'two minutes on, a new renewal may go')
  assert.equal(mayRenew(String(now + 60_000), now), true, 'a stamp from a clock that was put back doesn\'t hold it off')
  assert.equal(mayRenew('nonsense', now), true)
  assert.equal(RENEWAL_GUARD_MS, 120_000)
  assert.equal(RENEWAL_KEY, 'maca_signin_renewal')
})

test('the words a page shows are plain, never the SDK\'s', () => {
  assert.match(SIGN_IN_WORDS, /sign-in needs renewing/i)
  assert.doesNotMatch(SIGN_IN_WORDS, /refresh token|audience|scope/i)
})

// A page with changes not saved holds a leave guard: a beforeunload listener
// that cancels the event (the designers' `e.preventDefault(); e.returnValue = ''`).
// leaveGuarded() asks the listeners with a synthetic event, which the browser
// never turns into its own Leave site? question.
test('a page whose leave guard holds is seen; one without, or with a listener that lets go, is not', () => {
  const designer = new EventTarget()
  designer.addEventListener('beforeunload', e => { e.preventDefault(); e.returnValue = '' })
  assert.equal(leaveGuarded(designer), true, 'the designers\' guard')

  const oldStyle = new EventTarget()
  oldStyle.addEventListener('beforeunload', e => { e.returnValue = '' })
  assert.equal(leaveGuarded(oldStyle), true, 'returnValue alone cancels too')

  const onlyPrevent = new EventTarget()
  onlyPrevent.addEventListener('beforeunload', e => { e.preventDefault() })
  assert.equal(leaveGuarded(onlyPrevent), true)

  const clean = new EventTarget()
  assert.equal(leaveGuarded(clean), false, 'no listener: nothing to keep')

  const lets = new EventTarget()
  lets.addEventListener('beforeunload', () => {})
  assert.equal(leaveGuarded(lets), false, 'a listener that doesn\'t cancel')

  const removed = new EventTarget()
  const warn = e => { e.preventDefault() }
  removed.addEventListener('beforeunload', warn)
  removed.removeEventListener('beforeunload', warn)
  assert.equal(leaveGuarded(removed), false, 'saved: the guard was taken off')

  assert.equal(leaveGuarded(null), false, 'no window (a worker, the server)')
  assert.equal(leaveGuarded({}), false, 'not an event target')
})
