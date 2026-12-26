// src/lib/api.js
// Thin fetch wrapper.
// useApi() hook returns an api object with token injected automatically.

import { useAuth0 } from '@auth0/auth0-react'
import { useCallback } from 'react'
import { needsSignIn, mayRenew, leaveGuarded, RENEWAL_KEY, SIGN_IN_WORDS } from '@shared/signIn.js'
import { sharedHeaders, askWho, forgetDevice, PERSON_CODES, OTHER_GROUP } from './sharedDevice'
import { inOfficeApp, saveFile } from './officeApp'

const BASE = '/api'

// Selected restaurant — identity is the Auth0 JWT, tenant is this pick.
// Sent as X-Tenant-Id on every request. The API only honours it when the
// caller is a member of that tenant (or a platform admin).
const SELECTED_TENANT_KEY = 'maca_selected_tenant'
const LEGACY_PLATFORM_KEY = 'maca_platform_tenant'

export function getSelectedTenant() {
  try {
    return localStorage.getItem(SELECTED_TENANT_KEY)
      ?? localStorage.getItem(LEGACY_PLATFORM_KEY)
      ?? null
  } catch {
    return null
  }
}

export function setSelectedTenant(id) {
  try {
    if (id) {
      localStorage.setItem(SELECTED_TENANT_KEY, id)
      localStorage.removeItem(LEGACY_PLATFORM_KEY)
    } else {
      localStorage.removeItem(SELECTED_TENANT_KEY)
      localStorage.removeItem(LEGACY_PLATFORM_KEY)
    }
  } catch {}
}

// Back-compat aliases — older sidebar code used the platform-admin names.
export function getPlatformTenantOverride() { return getSelectedTenant() }
export function setPlatformTenantOverride(id) { setSelectedTenant(id) }

// The group's practice location, while this tab's office is at it
// (docs/PRACTICE_LOCATION.md): sent with every request, or it isn't there for
// any of them. Kept for each group; the page is loaded again on a change, so
// no figure of the one world stays on screen in the other.
const practiceKey = () => 'maca_practice:' + (getSelectedTenant() ?? '')
const readPractice = () => { try { return sessionStorage.getItem(practiceKey()) } catch { return null } }
export const getPracticeVenue = readPractice
export function setPracticeVenue(id) {
  try { if (id) sessionStorage.setItem(practiceKey(), id); else sessionStorage.removeItem(practiceKey()) } catch { /* private mode */ }
}

class ApiError extends Error {
  constructor(status, body) {
    super(body?.error ?? `HTTP ${status}`)
    this.status = status
    this.body   = body
  }
}

function authHeaders(token, extra = {}) {
  const tenantId = getSelectedTenant()
  return {
    'Authorization': `Bearer ${token}`,
    ...(tenantId ? { 'X-Tenant-Id': tenantId } : {}),
    ...(readPractice() ? { 'X-Practice-Venue': readPractice() } : {}),
    // A shared device's token and the person switched in (lib/sharedDevice.js).
    ...sharedHeaders(),
    ...extra,
  }
}

/**
 * On a shared device (migration 280) a change can come back asking who this
 * is: ask (SharedDeviceLayer's PIN pad), then send it once more. A device
 * the server no longer knows stops being shared here, and the call goes again.
 * A device shared in another group than the one picked (the group switched
 * on it) is refused, 409 OTHER_GROUP: kept, never forgotten, and the call is
 * never sent again as the account; TenantGate asks to switch back.
 */
async function sharedRetry(send) {
  try {
    return await send()
  } catch (err) {
    if (err?.body?.code === OTHER_GROUP) throw err
    if (err?.status === 403 && PERSON_CODES.has(err.body?.code)) {
      await askWho(err.body.code)
      return send()
    }
    if (err?.status === 404 && err.body?.code === 'shared_device_unknown') {
      forgetDevice()
      return send()
    }
    throw err
  }
}

async function request(token, method, path, body) {
  const hasBody = body != null
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: authHeaders(token, hasBody ? { 'Content-Type': 'application/json' } : {}),
    ...(hasBody ? { body: JSON.stringify(body) } : {}),
  })

  const data = res.status !== 204 ? await res.json().catch(() => null) : null
  if (!res.ok) throw new ApiError(res.status, data)
  return data
}

// ── Signing in again (shared/signIn.js, 13 Dec 2026) ───────────
// A token error that means signing in again (the refresh token missing or
// refused, or the Office app's sign-in dropped) takes the person to sign in
// once and back to the same page (main.jsx's onRedirectCallback reads
// appState.returnTo); Auth0 usually still has their session, so it is a
// quick bounce. sessionStorage keeps when that last happened in this tab:
// inside two minutes it doesn't go again, and TenantGate shows Your sign-in
// needs renewing with Sign in again over the page instead, so it can never
// loop. Without sessionStorage nothing goes by itself (it couldn't be
// guarded). Nor does it go from a page with changes not saved (its leave
// guard holds, shared/signIn.js leaveGuarded()): the trip would leave the
// page, so the box shows over it and the person decides, meeting the page's
// own leave warning if they sign in again (fix round, 13 Dec 2026).
// Inside the Office app loginWithRedirect is the app's own sign-in
// (lib/officeApp.jsx), which never leaves the page: when it resolves with the
// person, onSignedInAgain's watchers hear it (TenantGate closes the box and
// reads the failed queries again, the live-updates hooks reconnect), and the
// page stays as it was, so a Save that met the sign-in can be pressed again.
// The bridge asks for it only when the app's sign-in was dropped, never for
// no signal (office-app/authCore.js NO_SIGNAL).
let renewing = false
const signInWatchers = new Set()
const signedInWatchers = new Set()

/** fn(err) whenever a call needs the person to sign in again (TenantGate's renewal box). err.held: the page's leave guard kept the trip from going. Returns the unsubscribe. */
export function onSignInNeeded(fn) {
  signInWatchers.add(fn)
  return () => { signInWatchers.delete(fn) }
}

/** fn(person) when the Office app has signed the person in again without leaving the page. Returns the unsubscribe. */
export function onSignedInAgain(fn) {
  signedInWatchers.add(fn)
  return () => { signedInWatchers.delete(fn) }
}

/**
 * Goes to sign in and back to this page. Automatic (the default): at most
 * once in RENEWAL_GUARD_MS per tab. force: the person tapped Sign in again,
 * so the guard doesn't hold it (it still stamps). Returns whether it went.
 */
export function renewSignIn(loginWithRedirect, { force = false } = {}) {
  if (renewing) return true
  const now = String(Date.now())
  try {
    if (!force && !mayRenew(sessionStorage.getItem(RENEWAL_KEY))) return false
    sessionStorage.setItem(RENEWAL_KEY, now)
    if (!force && sessionStorage.getItem(RENEWAL_KEY) !== now) return false
  } catch {
    if (!force) return false
  }
  renewing = true
  Promise.resolve()
    .then(() => loginWithRedirect({ appState: { returnTo: window.location.pathname + window.location.search } }))
    // In a browser the page has left for Auth0 by now (or the person stayed,
    // at the page's leave warning). In the Office app the sign-in happened in
    // the app (the person, or null if they backed out) and the page is still
    // here: tell the watchers, and nothing is reloaded.
    .then(who => {
      if (!who || typeof who !== 'object' || !inOfficeApp()) return
      for (const fn of signedInWatchers) { try { fn(who) } catch { /* one watcher never stops the others */ } }
    })
    .catch(() => {})
    .finally(() => { renewing = false })
  return true
}

function signInNeeded(cause, loginWithRedirect) {
  const err = new Error(SIGN_IN_WORDS)
  err.error = cause?.error || 'login_required'
  err.cause = cause
  // A browser page with changes not saved stays: the box asks instead. The
  // Office app's sign-in doesn't leave the page, so it always goes.
  err.held = !inOfficeApp() && typeof window !== 'undefined' && leaveGuarded(window)
  err.renewing = err.held ? false : renewSignIn(loginWithRedirect)
  for (const fn of signInWatchers) { try { fn(err) } catch { /* a watcher never stops the call's own error */ } }
  return err
}

/** The access token for a call; a sign-in error becomes SIGN_IN_WORDS with its code, after starting the renewal. */
async function freshToken(getAccessTokenSilently, loginWithRedirect) {
  let token
  try {
    token = await getAccessTokenSilently()
  } catch (err) {
    if (needsSignIn(err)) throw signInNeeded(err, loginWithRedirect)
    throw err
  }
  // auth0-spa-js answers with no token once it has ended its own sign-in
  // (a session_expiry ceiling): only signing in again helps.
  if (!token) throw signInNeeded({ error: 'login_required' }, loginWithRedirect)
  return token
}

export function useApi() {
  const { getAccessTokenSilently, loginWithRedirect } = useAuth0()
  const getToken = useCallback(
    () => freshToken(getAccessTokenSilently, loginWithRedirect),
    [getAccessTokenSilently, loginWithRedirect],
  )

  const call = useCallback(async (method, path, body) => {
    const token = await getToken()
    return sharedRetry(() => request(token, method, path, body))
  }, [getToken])

  // download: fetches a binary resource with auth and saves it: a browser's
  // Save, or the Office app's share sheet (saveFile() in lib/officeApp.jsx).
  const download = useCallback(async (path, filename) => {
    const token = await getToken()
    const res   = await fetch(`${BASE}${path}`, {
      headers: authHeaders(token),
    })
    if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null))
    await saveFile(await res.blob(), filename ?? path.split('/').pop())
  }, [getToken])

  // upload: posts multipart/form-data (file + optional fields) to the API.
  //   api.upload('/website/upload', file, { kind: 'images' })
  // Returns the parsed JSON response (e.g. { url, kind, bytes, mimetype }).
  const upload = useCallback(async (path, file, extraFields = {}) => {
    const token = await getToken()
    return sharedRetry(async () => {
      const fd    = new FormData()
      // The fields go first: a route that checks the file as it arrives (its
      // type, for a kind: POST /website/upload) has read only what came before it.
      for (const [k, v] of Object.entries(extraFields)) {
        if (v != null) fd.append(k, String(v))
      }
      fd.append('file', file)
      const res = await fetch(`${BASE}${path}`, {
        method: 'POST',
        headers: authHeaders(token),   // do NOT set Content-Type; fetch handles the boundary
        body: fd,
      })
      const data = res.status !== 204 ? await res.json().catch(() => null) : null
      if (!res.ok) throw new ApiError(res.status, data)
      return data
    })
  }, [getToken])

  // sendForm: sends a FormData the page built (fields and several files)
  // with any method, for a save that carries its files with its record:
  //   api.sendForm('PATCH', '/platform/testing/manual/runs/7', fd)
  // Returns the parsed JSON response.
  const sendForm = useCallback(async (method, path, fd) => {
    const token = await getToken()
    return sharedRetry(async () => {
      const res = await fetch(`${BASE}${path}`, {
        method,
        headers: authHeaders(token),   // do NOT set Content-Type; fetch handles the boundary
        body: fd,
      })
      const data = res.status !== 204 ? await res.json().catch(() => null) : null
      if (!res.ok) throw new ApiError(res.status, data)
      return data
    })
  }, [getToken])

  // blob: fetches a file the API serves behind auth (an image to show, a PDF
  // to open), as a Blob.
  const blob = useCallback(async (path) => {
    const token = await getToken()
    const res   = await fetch(`${BASE}${path}`, { headers: authHeaders(token) })
    if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null))
    return res.blob()
  }, [getToken])

  // postBlob: POSTs JSON and returns the file the API sends back (an export
  // built from what's on screen), as a Blob.
  const postBlob = useCallback(async (path, body) => {
    const token = await getToken()
    const res   = await fetch(`${BASE}${path}`, {
      method: 'POST',
      headers: authHeaders(token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(body),
    })
    if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null))
    return res.blob()
  }, [getToken])

  // postDownload: POSTs JSON and saves the file the API sends back under the
  // name the API gave it (content-disposition), else `fallbackName`.
  const postDownload = useCallback(async (path, body, fallbackName) => {
    const token = await getToken()
    const res   = await fetch(`${BASE}${path}`, {
      method: 'POST',
      headers: authHeaders(token, { 'Content-Type': 'application/json' }),
      body: JSON.stringify(body ?? {}),
    })
    if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => null))
    const named = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') || '')
    const name  = named?.[1] || fallbackName || 'download'
    await saveFile(await res.blob(), name)
    return name
  }, [getToken])

  // stream: POSTs JSON asking for server-sent events and calls onEvent with
  // each one ({ type, ...data }). Resolves with the `done` event's data;
  // rejects with the `error` event's (an ApiError), or with status 0 and
  // `lost` set when the connection ends without either. A server that
  // answers with plain JSON (an early refusal) is handled like post().
  const stream = useCallback(async (path, body, onEvent) => {
    const token = await getToken()
    const controller = new AbortController()
    const res   = await fetch(`${BASE}${path}`, {
      method: 'POST',
      headers: authHeaders(token, { 'Content-Type': 'application/json', 'Accept': 'text/event-stream' }),
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    if (!(res.headers.get('content-type') || '').includes('text/event-stream')) {
      const data = res.status !== 204 ? await res.json().catch(() => null) : null
      if (!res.ok) throw new ApiError(res.status, data)
      return data
    }
    return readEvents(res.body, onEvent, controller)
  }, [getToken])

  return {
    get:      (path)        => call('GET',    path),
    post:     (path, body)  => call('POST',   path, body),
    patch:    (path, body)  => call('PATCH',  path, body),
    put:      (path, body)  => call('PUT',    path, body),
    delete:   (path, body)  => call('DELETE', path, body),
    download,
    upload,
    sendForm,
    blob,
    postBlob,
    postDownload,
    stream,
  }
}

// The server sends something at least every 15 s while a stream is open, so
// this long without a byte means the connection has died without closing (a
// phone changing networks): give up on it rather than wait for ever.
const STREAM_IDLE_MS = 45_000

/** Reads a server-sent event stream to its `done` or `error` event. */
async function readEvents(body, onEvent, controller) {
  const reader  = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let idle
  const arm = () => { clearTimeout(idle); idle = setTimeout(() => controller?.abort(), STREAM_IDLE_MS) }
  try {
    arm()
    for (;;) {
      let chunk
      try {
        chunk = await reader.read()
      } catch {
        break   // the network went: treated as a dropped connection
      }
      arm()
      if (chunk.value) buffer += decoder.decode(chunk.value, { stream: true })
      let end
      while ((end = /\r?\n\r?\n/.exec(buffer))) {
        const lines = buffer.slice(0, end.index).split(/\r?\n/)
        buffer = buffer.slice(end.index + end[0].length)
        const data = lines.filter(l => l.startsWith('data:')).map(l => l.slice(5).replace(/^ /, '')).join('\n')
        if (!data) continue   // a comment (keep-alive)
        let event
        try { event = JSON.parse(data) } catch { continue }
        if (event.type === 'done') return event
        if (event.type === 'error') throw new ApiError(event.status || 500, event)
        onEvent?.(event)
      }
      if (chunk.done) break
    }
  } finally {
    clearTimeout(idle)
  }
  const lost = new ApiError(0, { error: 'The connection dropped before the reply finished.' })
  lost.lost = true
  throw lost
}

// Public fetch — no auth (used for widget slots endpoint)
export async function publicGet(path) {
  const res = await fetch(`${BASE}${path}`)
  const data = await res.json().catch(() => null)
  if (!res.ok) throw new ApiError(res.status, data)
  return data
}
