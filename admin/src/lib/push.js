// src/lib/push.js
//
// This device's push notices for the Today tasks (migration 262,
// api/src/services/notices.js). In the Macaroonie Office app the app's own
// push token is used (window.MacaroonieOffice.push); in a browser, a Web
// Push subscription on the admin's service worker (public/push-sw.js),
// signed for the platform's VAPID key. Nothing is sent to the API until the
// person turns notices on for the device, and the browser asks them first.
//
//   pushSupport()            'app' | 'web' | null
//   turnOnHere(api, publicKey, label)   asks, subscribes, registers -> the device row
//   turnOffHere(api, deviceId)          unsubscribes here and removes the row
//   currentSubscription()    this browser's subscription, if any
//   pushDevice() / keepPushDevice(id, sub)   this browser's row and whose it is, kept here
//   offHere()                no notice comes to this browser any more, without asking us
//   offAtSignOut(api, sub)   before a sign-out: that, and the row taken off (a reminder's
//                            words would come up for whoever sits down next)
//   pushAddress()            where this browser's notices go, when they are on
//   backAtSignIn(api, sub)   the same person back on this browser: on again, as it was

import { sharedDevice } from './sharedDevice'

const bridge = () => (typeof window !== 'undefined' ? window.MacaroonieOffice : null)

export function pushSupport() {
  if (bridge()?.push?.token) return 'app'
  if (typeof window === 'undefined') return null
  return ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) ? 'web' : null
}

/** base64url -> Uint8Array, for applicationServerKey. */
function keyBytes(base64url) {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4)
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'))
  return Uint8Array.from(raw, c => c.charCodeAt(0))
}

async function registration() {
  const reg = await navigator.serviceWorker.getRegistration()
  if (!reg) throw new Error('Notices need the app installed or opened from its own address (no service worker here yet). Reload the page and try again.')
  return reg
}

export async function currentSubscription() {
  if (pushSupport() !== 'web') return null
  try { return await (await registration()).pushManager.getSubscription() } catch { return null }
}

export async function turnOnHere(api, publicKey, label) {
  const kind = pushSupport()
  if (kind === 'app') {
    const token = await bridge().push.token()
    if (!token) throw new Error('The app couldn\'t get a push token. Allow notifications for Macaroonie Office in the phone\'s settings.')
    return api.post('/notices/devices', { kind: 'app', token, label: label || appLabel() })
  }
  if (kind !== 'web') throw new Error('This browser can\'t show notices.')
  const allowed = await Notification.requestPermission()
  if (allowed !== 'granted') throw new Error('Notices are blocked for this site. Allow them in the browser\'s settings.')
  return api.post('/notices/devices', { kind: 'web', token: (await subscribe(publicKey)).toJSON(), label: label || browserLabel() })
}

/** This browser's subscription, made when there is none. */
async function subscribe(publicKey) {
  const reg = await registration()
  return (await reg.pushManager.getSubscription())
    || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) })
}

export async function turnOffHere(api, deviceId) {
  if (pushSupport() === 'web') {
    const sub = await currentSubscription()
    try { await sub?.unsubscribe() } catch { /* already gone */ }
  }
  if (deviceId) await api.delete('/notices/devices/' + deviceId)
}

const DEVICE_KEY = 'maca_push_device'
const OWNER_KEY = 'maca_push_owner'   // whose they are: someone else may sign in here without a sign-out between
const BACK_KEY = 'maca_push_back'     // whose come back when they sign in again
const read = key => { try { return localStorage.getItem(key) } catch { return null } }
const write = (key, v) => { try { v ? localStorage.setItem(key, v) : localStorage.removeItem(key) } catch { /* private mode */ } }
export const pushDevice = () => read(DEVICE_KEY)
export const keepPushDevice = (id, sub = null) => { write(DEVICE_KEY, id); write(OWNER_KEY, id ? sub : null) }

// Long enough for a slow line, short enough that nobody waits to be signed out.
const SIGN_OUT_MS = 2500
const inTime = p => Promise.race([p.catch(() => {}), new Promise(r => setTimeout(r, SIGN_OUT_MS))])

// Whose notices this page load already tried to bring back: once is enough, whatever came of it.
let tried = null

/** Where notices for this browser go (its push address, or the app's token), when they are on here: null if not. */
export async function pushAddress() {
  if (pushSupport() === 'app') return pushDevice() ? bridge().push.token().catch(() => null) : null
  return (await currentSubscription())?.endpoint ?? null
}

/** The row goes from here, and its owner is who gets theirs back (`sub` where it was turned on before owners were kept). */
function letGo(sub) {
  if (!pushDevice()) return
  write(BACK_KEY, read(OWNER_KEY) || sub || null)
  keepPushDevice(null)
  tried = null
}

/**
 * No notice comes to this browser any more, whoever it was for and in whichever
 * group: its subscription ends here, with no call to us, so it works when the
 * sign-in has ended too (the push service then says it is gone, and the API
 * drops the row). The Office app can't do this: its token is the phone's.
 */
export function offHere(sub = null) {
  if (pushSupport() !== 'web' || sharedDevice()) return Promise.resolve()
  letGo(sub)   // before anything is waited for: a second tap on Sign out goes at once
  return inTime((async () => { await (await currentSubscription())?.unsubscribe() })())
}

/** A person signs out of the office: nothing comes here any more, and their row is taken off. */
export async function offAtSignOut(api, sub) {
  // On a shared device the row is the device's, and no person's words go to it.
  if (sharedDevice()) return
  const id = pushDevice()
  if (pushSupport() === 'app') letGo(sub)
  else await offHere(sub)
  if (id) await inTime(api.delete('/notices/devices/' + id))
}

/**
 * At a sign-in: notices somebody else left on here end (they come back at their
 * own next sign-in), and this person's own come back with no question, while the
 * browser still allows them.
 */
export async function backAtSignIn(api, sub) {
  if (!sub || sharedDevice()) return
  const owner = read(OWNER_KEY)
  if (pushDevice() && owner && owner !== sub) await offHere()
  if (tried === sub || read(BACK_KEY) !== sub || pushDevice()) return
  tried = sub
  let d = null
  if (pushSupport() === 'app') {
    // Turned off for the app on the phone since: it says no, and that is the end of it.
    const token = await bridge().push.token().catch(() => null)
    if (token) d = { kind: 'app', token, label: appLabel() }
  } else if (pushSupport() === 'web' && Notification.permission === 'granted') {
    const { vapid_public_key: key } = await api.get('/notices/settings')
    d = { kind: 'web', token: (await subscribe(key)).toJSON(), label: browserLabel() }
  }
  if (d) keepPushDevice((await api.post('/notices/devices', d)).id, sub)
  write(BACK_KEY, null)
}

/** The Office app's own name for a phone. */
function appLabel() {
  // The same Expo push token kind on Android and an iPhone (Expo sends to FCM or APNs).
  const phone = bridge().platform === 'ios' ? 'iPhone' : bridge().platform === 'android' ? 'Android' : null
  return 'Macaroonie Office app' + (phone ? ' on ' + phone : '')
}

function browserLabel() {
  const ua = navigator.userAgent || ''
  const os = /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iPhone' : /Mac/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : 'this device'
  const br = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Firefox\//.test(ua) ? 'Firefox' : /Safari\//.test(ua) ? 'Safari' : 'Browser'
  return br + ' on ' + os
}
