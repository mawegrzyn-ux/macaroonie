// Sign-in rules that need no React Native (auth.js does the sign-in itself
// with expo-auth-session): Auth0's endpoints, reading a token's claims, when
// to refresh, who is signed in, and (13 Dec 2026) which refresh errors drop
// the sign-in, the errors the pages get and the refresh's timeout. Tested in
// test/authCore.test.mjs.

export const SCOPES = ['openid', 'profile', 'email', 'offline_access']
export const REFRESH_KEY = 'macaroonie.office.refresh'
// Refresh this long before the access token runs out.
export const EARLY_SECS = 120

export function discoveryFor(domain) {
  const base = 'https://' + String(domain).replace(/^https?:\/\//, '').replace(/\/+$/, '')
  return {
    authorizationEndpoint: base + '/authorize',
    tokenEndpoint: base + '/oauth/token',
    revocationEndpoint: base + '/oauth/revoke',
    endSessionEndpoint: base + '/v2/logout',
  }
}

/** A JWT's claims (no checking: the API checks the token itself), or null. */
export function claimsOf(token) {
  try {
    const part = String(token).split('.')[1]
    if (!part) return null
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (part.length % 4)) % 4)
    const text = typeof atob === 'function' ? decodeURIComponent(escape(atob(b64))) : Buffer.from(b64, 'base64').toString('utf8')
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** Whether tokens ({ accessToken, issuedAt, expiresIn }) need refreshing at `now` (seconds). */
export function needsRefresh(tokens, now = Math.floor(Date.now() / 1000)) {
  if (!tokens?.accessToken) return true
  if (!tokens.expiresIn) {
    const exp = claimsOf(tokens.accessToken)?.exp
    return !exp || exp - EARLY_SECS <= now
  }
  return (tokens.issuedAt || 0) + tokens.expiresIn - EARLY_SECS <= now
}

/** The person signed in, from the id token: { sub, email, name } or null. */
export function userOf(idToken) {
  const c = claimsOf(idToken)
  if (!c?.sub) return null
  return { sub: c.sub, email: c.email || null, name: c.name || c.nickname || c.email || null, picture: c.picture || null }
}

// ── Refresh errors, the pages' errors and the timeout (13 Dec 2026) ─────
// What a refresh error means (auth.js restore()). Auth0 answers invalid_grant
// for a refresh token it no longer takes (revoked, past its lifetime, rotated
// away, the person blocked) and access_denied when a rule refuses the person:
// only then is the kept refresh token dropped. No signal (fetch's TypeError),
// the timeout below, a 5xx page that isn't JSON (SyntaxError) or any other
// answer (server_error, too_many_requests) keeps it, to try again: dropping
// it on any error signed people out whenever the app opened with no signal.
// expo-auth-session 58.0.19 throws a TokenError for an OAuth error body:
// `code` and `params.error` are the OAuth error.
export const DROP_ON = Object.freeze(['invalid_grant', 'access_denied'])

/** Whether a refresh error means the kept refresh token is useless (drop it: signed out). */
export function dropsSignIn(err) {
  if (!err || typeof err !== 'object') return false
  const code = typeof err.params?.error === 'string' ? err.params.error : err.code
  return typeof code === 'string' && DROP_ON.includes(code)
}

// The errors auth.token() gives the pages through the bridge: `error` is the
// code the admin's sign-in rule reads (shared/signIn.js needsSignIn();
// test/authCore.test.mjs checks both against it).
export const SIGNED_OUT = 'login_required'   // the sign-in was dropped: the page asks the app to sign in
export const NO_SIGNAL = 'network_error'     // couldn't refresh just now: the page shows its error, with Retry
export const SIGNED_OUT_WORDS = 'Signed out. Sign in again in the app.'
export const NO_SIGNAL_WORDS = 'Couldn\'t reach the sign-in service. Check the phone\'s signal and try again.'
// restore()'s answer when the kept sign-in couldn't be checked: still signed in.
export const UNREACHABLE = 'unreachable'

/** An Error with the code the page reads in `error`. */
export function authError(code, message) {
  const err = new Error(message)
  err.error = code
  return err
}

// expo-auth-session's requests have no timeout: a network that hangs left
// the start-up spinner for ever.
export const REFRESH_TIMEOUT_MS = 15_000

/** The promise, or a NO_SIGNAL error after ms (the request itself carries on: see keepsLate()). */
export function withTimeout(promise, ms = REFRESH_TIMEOUT_MS) {
  let timer
  const late = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(authError(NO_SIGNAL, NO_SIGNAL_WORDS)), ms)
  })
  return Promise.race([promise, late]).finally(() => clearTimeout(timer))
}

/**
 * Whether a refresh that answered after restore() gave up on it is kept. With
 * rotation the refresh token it sent is spent once Auth0 has answered, so its
 * new one is kept, unless the person signed in or out since (sameSignIn
 * false) or a newer refresh token is kept by then.
 */
export function keepsLate({ sent, kept, sameSignIn }) {
  return !!sameSignIn && (!kept || kept === sent)
}
