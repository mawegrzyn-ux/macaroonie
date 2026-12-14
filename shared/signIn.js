// Signing in again (core, 13 Dec 2026): which token errors mean the person
// has to sign in again, and the guard that keeps the admin from bouncing to
// the sign-in page in a loop. The admin's token step (admin/src/lib/api.js
// freshToken() and renewSignIn()), TenantGate's renewal screen and the
// live-updates hooks read it. Inside the Macaroonie Office app the pages get
// their token through the app's bridge, whose errors carry codes this rule
// reads (office-app/authCore.js SIGNED_OUT and NO_SIGNAL; the app's test
// checks both against this file). Tested in shared/test/signIn.test.mjs.
//
// What auth0-spa-js 2.30.0 throws (the admin uses refresh tokens with no
// iframe fallback; the error's `error` is the code):
//   missing_refresh_token  the access token ran out and there is no refresh
//                          token (signed in before Allow Offline Access was
//                          on, or the cache lost it)
//   invalid_grant          Auth0 refused the refresh token: revoked, past its
//                          lifetime, rotated away, or the person blocked
// login_required comes from the Office app's bridge when the app's own
// sign-in was dropped (auth0-spa-js gives it, and consent_required, only from
// the iframe, which the admin doesn't use). No signal, a timeout or Auth0
// being down is none of these: the call fails and the page offers Retry.

export const SIGN_IN_AGAIN = Object.freeze(['missing_refresh_token', 'invalid_grant', 'login_required'])

/** Whether a token error means signing in again (`err.error`: auth0-spa-js, auth0-react, the Office app's bridge). */
export function needsSignIn(err) {
  const code = err != null && typeof err === 'object' ? err.error : undefined
  return typeof code === 'string' && SIGN_IN_AGAIN.includes(code)
}

// The guard: one automatic trip to the sign-in page per browser tab every two
// minutes (the time is kept in sessionStorage under RENEWAL_KEY). A sign-in
// error inside that time shows Your sign-in needs renewing with Sign in again
// instead, so a sign-in that comes back still broken can never loop.
export const RENEWAL_KEY = 'maca_signin_renewal'
export const RENEWAL_GUARD_MS = 2 * 60 * 1000

/** Whether an automatic trip to sign in may go now, given the stamp of the last one (ms since 1970, as stored). */
export function mayRenew(stamp, now = Date.now()) {
  if (stamp == null || stamp === '') return true
  const at = Number(stamp)
  if (!Number.isFinite(at)) return true
  const since = now - at
  // A stamp ahead of the clock (the clock was put back) doesn't hold it off.
  return since < 0 || since >= RENEWAL_GUARD_MS
}

/** What a page shows for such an error, in place of the SDK's words. */
export const SIGN_IN_WORDS = 'Your sign-in needs renewing. Sign in again to carry on.'

// A page with changes not saved (13 Dec 2026, fix round): the admin's
// designers and editors (the report builder and page editor, the page
// builder, the voucher designer, Vouchers' settings) add a beforeunload
// listener that cancels the event while they hold changes not saved. An
// automatic trip to sign in in a browser would leave such a page, so it
// doesn't go: the page stays and Your sign-in needs renewing shows over it,
// and Sign in again meets the page's own leave warning. leaveGuarded() asks
// those listeners with a synthetic, cancelable beforeunload event: a handler
// that calls preventDefault() or sets returnValue = '' cancels it, and the
// browser never shows its own question for an event a page dispatched. So a
// beforeunload listener in the admin only cancels, with nothing else to do.

/** Whether a listener on target (the page's window) holds a leave guard now. */
export function leaveGuarded(target) {
  if (!target || typeof target.dispatchEvent !== 'function' || typeof Event !== 'function') return false
  try {
    const ev = new Event('beforeunload', { cancelable: true })
    target.dispatchEvent(ev)
    return ev.defaultPrevented
  } catch {
    return false
  }
}
