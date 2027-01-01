// src/lib/officeApp.jsx
//
// The admin's pages inside the Macaroonie Office app (office-app/,
// OUTSTANDING 44 item 13). The app signs in natively, through the phone's
// browser (Google refuses sign-in inside an app's web view), then shows the
// phone pages (ops.<domain>/mobile) in a web view and puts a bridge on the
// page before it loads: window.MacaroonieOffice, with
//   auth.token()        the access token, refreshed by the app   -> Promise<string>
//                       never an expired one: it rejects with error 'login_required'
//                       (signed out) or 'network_error' (no signal), office-app/authCore.js
//   auth.user()         { sub, email, name }                     -> Promise<object>
//   auth.signIn()       the app's own sign-in, in the phone's browser -> Promise<user|null>
//   auth.signOut()      signs out in the app
//   push.token()        the app's Expo push token (lib/push.js)
//   speech.*            the phone's recognition and voice (lib/speech.js)
//   scanner.scan()      the camera's barcode scanner              -> Promise<string|null>
//   camera.permission() asks for the camera once                  -> Promise<boolean>
//   share.take(), share.onShared(fn)  what was shared to the app (below)
//   start.take(), start.onStart(fn)   what a tap on a home screen widget asked for (below)
//   files.save({ name, type, dataBase64 })  a download, saved or sent through the phone's share sheet (saveFile())
//   platform            'android' | 'ios' (step 6d: the iPhone build)
//
// OfficeAuthProvider stands in for Auth0Provider there: it fills Auth0's own
// context from the bridge, so every useAuth0() (useApi(), TenantGate, the
// shells' sign out) works unchanged. A sign-in error from auth.token() goes
// through lib/api.js as anywhere else: 'login_required' calls loginWithRedirect
// (the app's sign-in) once; it never leaves the page, so when it resolves with
// the person the page stays as it was (no reload: lib/api.js onSignedInAgain,
// TenantGate closes its box and reads the failed queries again);
// 'network_error' never does (shared/signIn.js needsSignIn()). Builds of the
// app before 13 Dec 2026 send a message only, so their errors never sign in.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Auth0Context } from '@auth0/auth0-react'

export const officeBridge = () => (typeof window !== 'undefined' ? window.MacaroonieOffice || null : null)
export const inOfficeApp = () => !!officeBridge()?.auth?.token

async function signInHere(user) {
  const who = await officeBridge().auth.signIn?.()
  if (who?.sub && user?.sub && who.sub !== user.sub) window.location.reload()
  return who
}

export function OfficeAuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let live = true
    officeBridge().auth.user()
      .then(u => { if (live) setUser(u || null) })
      .catch(() => { if (live) setUser(null) })
      .finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [])
  const value = useMemo(() => ({
    isAuthenticated: !!user,
    isLoading: loading,
    user: user || undefined,
    error: undefined,
    getAccessTokenSilently: () => officeBridge().auth.token(),
    getAccessTokenWithPopup: () => officeBridge().auth.token(),
    getIdTokenClaims: async () => user || undefined,
    // Signing in and out happen in the app, outside the page. The same person
    // signing in again keeps the page (lib/api.js onSignedInAgain); a
    // different person starts it afresh, so nothing of the first person's
    // stays on screen.
    loginWithRedirect: () => signInHere(user),
    loginWithPopup: () => signInHere(user),
    logout: () => officeBridge().auth.signOut(),
    handleRedirectCallback: async () => ({}),
    connectAccountWithRedirect: async () => {},
  }), [user, loading])
  return <Auth0Context.Provider value={value}>{children}</Auth0Context.Provider>
}

/** Scans a barcode with the app's camera; null when there is no app or nothing was scanned. */
export async function scanBarcode() {
  const s = officeBridge()?.scanner
  return s?.scan ? s.scan() : null
}
export const canScan = () => !!officeBridge()?.scanner?.scan

// Downloads (23 Dec 2026): the app's web view can't save a file the page
// made (a blob: address), so inside the app a download is handed to the app
// (MacaroonieOffice.files.save, office-app/saveCore.js), which opens the
// phone's share sheet to save it to the phone's files or Drive, or send it.
// Builds of the app before this have no files part: canSaveInApp() is false
// there, and a page says to download in the browser where it can.
export const canSaveInApp = () => typeof officeBridge()?.files?.save === 'function'

/** The app's own words when it refused a file (too big, a phone that can't share): saveFile()'s error carries them. */
export const appSaid = err => (err?.fromApp && typeof err.message === 'string' && err.message) || null

/** A Blob's bytes as base64 (no data: prefix). */
function blobBase64(blob) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result || '').replace(/^data:[^,]*,/, ''))
    r.onerror = () => reject(r.error || new Error('Couldn\'t read the file.'))
    r.readAsDataURL(blob)
  })
}

/**
 * Saves a file the page made (a refusal by the app rejects with
 * { fromApp: true, message }: appSaid()): in a browser the usual download (a link with
 * `download`, the address let go of a little later); in the Office app, the
 * app's share sheet. `appType`: the type the app is told when the Blob's own
 * type is there only to stop a browser opening it (a slide deck's .html).
 * Rejects when the app refused it (its message says why).
 */
export async function saveFile(blob, name, { appType } = {}) {
  if (canSaveInApp()) {
    const dataBase64 = await blobBase64(blob)
    try {
      await officeBridge().files.save({ name, type: appType || blob.type || '', dataBase64 })
    } catch (err) {
      // The app's message is a sentence for the person (office-app/saveCore.js).
      const e = new Error(err?.message || 'The app couldn\'t save the file.')
      e.fromApp = true
      throw e
    }
    return
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  // Some browsers start the save after this tick: let go of the blob later.
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

// A photo input's capture attribute (photoCapture()): in a browser the
// camera opens straight away. Inside the app it does so only once the app
// has the camera: Android refuses the camera to an app that declares it until
// it is granted, so a Photo button did nothing at all (25 Nov 2026). The app
// is asked once, when the page loads; until it says yes, or in a build of the
// app without camera.permission, a photo input opens the phone's picker
// (camera or gallery) instead.
let cameraOk = null
if (typeof window !== 'undefined') {
  const ask = officeBridge()?.camera?.permission
  if (ask) Promise.resolve().then(ask).then(ok => { cameraOk = !!ok }, () => { cameraOk = false })
}
export const photoCapture = () => (!officeBridge() ? 'environment' : cameraOk ? 'environment' : undefined)

// Sharing to the app (26 Nov 2026): a picture shared from the gallery (or a
// link or a note from another app) waits in the app (office-app/shareCore.js)
// until the phone hub takes it into Capture. Builds of the app made before
// this have no share part: everything here is feature-detected, so the page
// works the same in them and in a browser.
//   share.take()       the waiting item, once -> Promise<{ kind: 'image', name, type, dataBase64, more } | { kind: 'text', text } | { kind: 'refused', message } | null>
//   share.onShared(fn) fn() when something arrives while the page is open -> unsubscribe
export const SHARED_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp']
const SHARED_MAX_BASE64 = Math.ceil(6 * 1024 * 1024 * 4 / 3)   // above the server's 5 MB photo limit; the app sends 5 MB at most
const NOT_KEPT = 'Capture keeps a photo or a few words. That was another kind of file, so it wasn\'t kept.'

export const canTakeShared = () => typeof officeBridge()?.share?.take === 'function'

/** Listens for a share arriving while the page is open; a no-op outside the app or in an older build. */
export function onShared(fn) {
  const on = officeBridge()?.share?.onShared
  return typeof on === 'function' ? on(fn) || (() => {}) : () => {}
}

/** What the app handed over, for Capture: { kind: 'image', file, more } | { kind: 'text', text } | { kind: 'refused', message } | null. */
export function sharedItem(got) {
  if (!got || typeof got !== 'object') return null
  if (got.kind === 'text') {
    const text = typeof got.text === 'string' ? got.text.trim().slice(0, 2000) : ''
    return text ? { kind: 'text', text } : null
  }
  if (got.kind === 'image') {
    const data = typeof got.dataBase64 === 'string' ? got.dataBase64 : ''
    if (!SHARED_TYPES.includes(got.type) || !data || data.length > SHARED_MAX_BASE64) return { kind: 'refused', message: NOT_KEPT }
    try {
      const bin = atob(data)
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      const name = (typeof got.name === 'string' && got.name.trim().slice(0, 100)) || 'shared-picture.jpg'
      return { kind: 'image', file: new File([bytes], name, { type: got.type }), more: Math.max(0, Number(got.more) || 0) }
    } catch {
      return { kind: 'refused', message: 'That picture couldn\'t be read. Try Photo or From phone instead.' }
    }
  }
  if (got.kind === 'refused') return { kind: 'refused', message: (typeof got.message === 'string' && got.message.slice(0, 300)) || NOT_KEPT }
  return null
}

/** Takes the waiting item from the app, once; null when there is none (or no app). */
export async function takeShared() {
  if (!canTakeShared()) return null
  try {
    return sharedItem(await officeBridge().share.take())
  } catch {
    return null
  }
}

/**
 * The phone hub's side: once ready (signed in, the person's permissions
 * known), takes what was shared, now and whenever something arrives while
 * the hub is open. Returns [item, clear].
 */
export function useSharedItem(ready) {
  const [item, setItem] = useState(null)
  const taking = useRef(false)
  useEffect(() => {
    if (!ready || !canTakeShared()) return undefined
    const take = () => {
      if (taking.current) return
      taking.current = true
      takeShared().then(got => { if (got) setItem({ ...got, key: Date.now() }) }).finally(() => { taking.current = false })
    }
    take()
    return onShared(take)
  }, [ready])
  return [item, useCallback(() => setItem(null), [])]
}

// The home screen widgets (1 Jan 2027, Android; office-app/widgets/,
// office-app/startCore.js): a tap opens the app, and what it asked for waits
// there until the phone shell takes it, once. Photo and From phone are the
// app's own work and arrive as a share (above). Older builds and browsers
// have no start part.
//   ask, talk    Pepper's page, its box ready to type or its microphone on
//   voice, text  Capture on the hub, listening or ready to type
// Each is the address and its state; a page takes its state off at once, so
// Back or a reload doesn't open the microphone again.
const WIDGET_GOES = {
  ask:   ['/mobile/assistant', { open: 'type' }],
  talk:  ['/mobile/assistant', { open: 'talk' }],
  voice: ['/mobile', { capture: 'voice' }],
  text:  ['/mobile', { capture: 'text' }],
}

/** The phone shell's side: once ready (the person known), goes where a widget's tap asked, now and while open. */
export function useWidgetStart(ready, navigate) {
  const go = useRef(navigate)
  go.current = navigate
  useEffect(() => {
    const s = officeBridge()?.start
    if (!ready || typeof s?.take !== 'function') return undefined
    const take = () => Promise.resolve(s.take()).then(what => {
      const to = Object.hasOwn(WIDGET_GOES, String(what)) ? WIDGET_GOES[what] : null
      // On that page already: no second entry for Back to step through.
      if (to) go.current(to[0], { state: { ...to[1] }, replace: window.location.pathname.replace(/\/$/, '') === to[0] })
    }).catch(() => {})
    take()
    const off = typeof s.onStart === 'function' ? s.onStart(take) : null
    return () => off?.()
  }, [ready])
}

/**
 * A page's side: the state a widget's tap came with (its key: open or
 * capture), held until done() and off the address at once. The same object
 * for one tap, so an effect on it runs once for each.
 */
export function useStartState(key) {
  const location = useLocation()
  const navigate = useNavigate()
  const [start, setStart] = useState(null)
  const state = location.state
  useEffect(() => {
    if (!state?.[key]) return
    setStart(state)
    navigate(location.pathname, { replace: true, state: null })
  }, [state])   // eslint-disable-line react-hooks/exhaustive-deps
  return [start, useCallback(() => setStart(null), [])]
}

/** The phone shell's side: a share arriving on any other phone page goes to the hub, which takes it. */
export function useSharedGoesToHub(isHub, goToHub) {
  const where = useRef({ isHub, goToHub })
  where.current = { isHub, goToHub }
  useEffect(() => onShared(() => { if (!where.current.isHub) where.current.goToHub() }), [])
}

