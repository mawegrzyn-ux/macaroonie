// Signing in to Macaroonie Office: Auth0 in the phone's own browser (a
// Custom Tab, through expo-auth-session with PKCE), never inside the web
// view, where Google refuses to sign in. The refresh token is kept in the
// phone's secure store, so the app stays signed in; the access token lives
// in memory and is refreshed shortly before it runs out. The pages get it
// through the bridge (auth.token), as the office gets its own from Auth0.
//
// A refresh that fails for no signal, a timeout or Auth0 being down keeps the
// refresh token (13 Dec 2026): only Auth0 refusing it (invalid_grant,
// access_denied: authCore.js dropsSignIn()) signs the person out. The pages
// never get an expired access token: token() throws NO_SIGNAL or SIGNED_OUT
// instead, which the admin tells apart (shared/signIn.js).
import * as AuthSession from 'expo-auth-session'
import * as WebBrowser from 'expo-web-browser'
import * as SecureStore from 'expo-secure-store'
import {
  discoveryFor, needsRefresh, userOf, SCOPES, REFRESH_KEY,
  dropsSignIn, withTimeout, keepsLate, authError,
  SIGNED_OUT, SIGNED_OUT_WORDS, NO_SIGNAL, NO_SIGNAL_WORDS, UNREACHABLE,
} from './authCore'

WebBrowser.maybeCompleteAuthSession()

export function createAuth({ domain, clientId, audience, scheme }) {
  const discovery = discoveryFor(domain)
  const redirectUri = AuthSession.makeRedirectUri({ scheme, path: 'callback' })
  let tokens = null   // { accessToken, idToken, refreshToken, issuedAt, expiresIn }
  let checking = null // the refresh under way: one at a time
  let signIns = 0     // counts sign-ins and sign-outs: a late refresh from before one is dropped

  async function keep(t) {
    tokens = { accessToken: t.accessToken, idToken: t.idToken || tokens?.idToken || null,
      refreshToken: t.refreshToken || tokens?.refreshToken || null, issuedAt: t.issuedAt, expiresIn: t.expiresIn }
    if (tokens.refreshToken) await SecureStore.setItemAsync(REFRESH_KEY, tokens.refreshToken)
    return tokens
  }

  /** Signs in through the browser; resolves with the person, or null if they backed out. */
  async function signIn() {
    const request = new AuthSession.AuthRequest({
      clientId, redirectUri, scopes: SCOPES, usePKCE: true,
      extraParams: { audience },
    })
    const result = await request.promptAsync(discovery)
    if (result.type !== 'success') return null
    const t = await AuthSession.exchangeCodeAsync({
      clientId, code: result.params.code, redirectUri,
      extraParams: { code_verifier: request.codeVerifier },
    }, discovery)
    signIns++
    await keep(t)
    return userOf(tokens.idToken)
  }

  async function check() {
    const refreshToken = tokens?.refreshToken || await SecureStore.getItemAsync(REFRESH_KEY)
    if (!refreshToken) return null
    const at = signIns
    const call = AuthSession.refreshAsync({ clientId, refreshToken, extraParams: { audience } }, discovery)
    try {
      const t = await withTimeout(call)
      // Not over a sign-in or sign-out that happened meanwhile.
      if (at === signIns) await keep({ ...t, refreshToken: t.refreshToken || refreshToken })
      return userOf(tokens?.idToken)
    } catch (e) {
      if (dropsSignIn(e)) {
        if (at === signIns) {
          await SecureStore.deleteItemAsync(REFRESH_KEY).catch(() => {})
          tokens = null
        }
        return null
      }
      // Kept: no signal, the timeout, Auth0 down. A refresh that ran out of
      // time may still answer; with rotation the token it sent is then spent,
      // so what it brings is kept (authCore.js keepsLate()).
      call.then(t => {
        if (keepsLate({ sent: refreshToken, kept: tokens?.refreshToken, sameSignIn: at === signIns })) {
          return keep({ ...t, refreshToken: t.refreshToken || refreshToken })
        }
      }).catch(() => {})
      return UNREACHABLE
    }
  }

  /**
   * The kept refresh token turned into fresh tokens: the person; null when
   * signed out (none kept, or Auth0 refused it and it was dropped);
   * UNREACHABLE when it couldn't be checked (no signal, the 15 s timeout,
   * Auth0 down: the refresh token is kept). One refresh at a time.
   */
  function restore() {
    checking = checking || check().finally(() => { checking = null })
    return checking
  }

  /** A current access token, refreshed first when it is about to run out. Never an expired one. */
  async function token() {
    if (tokens && !needsRefresh(tokens)) return tokens.accessToken
    const before = tokens
    const who = await restore()
    if (who === UNREACHABLE) throw authError(NO_SIGNAL, NO_SIGNAL_WORDS)
    // A refresh that worked kept new tokens. The same ones still (no refresh
    // token: signed in before Allow Offline Access was on) or none (dropped)
    // means signed out: the page asks the app to sign in.
    if (!tokens?.accessToken || tokens === before) throw authError(SIGNED_OUT, SIGNED_OUT_WORDS)
    return tokens.accessToken
  }

  async function signOut() {
    const refreshToken = tokens?.refreshToken || await SecureStore.getItemAsync(REFRESH_KEY)
    signIns++
    tokens = null
    await SecureStore.deleteItemAsync(REFRESH_KEY).catch(() => {})
    if (refreshToken) AuthSession.revokeAsync({ clientId, token: refreshToken }, discovery).catch(() => {})
    // End Auth0's own session too, so the next sign-in asks who it is.
    await WebBrowser.openAuthSessionAsync(
      discovery.endSessionEndpoint + '?client_id=' + encodeURIComponent(clientId) + '&returnTo=' + encodeURIComponent(redirectUri),
      redirectUri,
    ).catch(() => {})
  }

  return { signIn, restore, token, signOut, user: () => userOf(tokens?.idToken), redirectUri }
}
