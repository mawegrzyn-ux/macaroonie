// The customer display's state (docs/CUSTOMER_DISPLAY.md; the rules are
// shared/customerDisplay.js). It is told what to show, and shows it:
//   config   its design and the words for the newsletter (kept on the device)
//   now      { view, ask, n } what its till or kiosk shows its guest: pushed on the
//            live link ('display.now'), and asked for as well
// What a guest types or draws is never here: it lives in the open sheet
// (Sheets.jsx) and goes with it.

import { useSyncExternalStore } from 'react'
import { createDeviceLink, TRY_TIMEOUT_MS } from '@shared/pos/deviceLink.js'
import * as idb from '../lib/idb.js'
import { createTransport } from '../lib/transport.js'
import { moveDevice, tellDisconnect, setMovedTo } from '../lib/appHost.js'
import { keepStorage } from '../lib/livePull.js'

const CONFIG_KEY = 'display_config'
const IDLE = { view: { stage: 'idle' }, ask: null, n: 0 }

let state = { device: null, config: null, now: IDLE, online: true, socket: 'closed', ready: false }
const listeners = new Set()
function setState(patch) {
  state = { ...state, ...patch }
  for (const l of listeners) l()
}
const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn) }
export const getState = () => state
export const useDisplay = () => useSyncExternalStore(subscribe, getState)

let api = createTransport(null)
const lost = err => !!err?.offline || err?.status >= 500

let pushes = 0
function take(now) {
  if (now && JSON.stringify(now) !== JSON.stringify(state.now)) setState({ now })
}

export async function loadConfig() {
  try {
    const v = state.config?.version
    const res = await api.get('/pos-api/config' + (v ? '?version=' + encodeURIComponent(v) : ''))
    link.ok()
    if (!res.unchanged) {
      setState({ config: res })
      await idb.set(CONFIG_KEY, res)
    }
  } catch (err) { failed(err) }
}

async function loadNow(opts) {
  try {
    const dpr = window.devicePixelRatio || 1
    const before = pushes
    const now = await api.get(`/pos-api/display/now?w=${Math.round(window.innerWidth * dpr)}&h=${Math.round(window.innerHeight * dpr)}`, opts)
    // Something newer was pushed while this was on its way.
    if (pushes === before) take(now)
    link.ok()
    return true
  } catch (err) {
    failed(err)
    return !lost(err)
  }
}

function failed(err) {
  if (lost(err)) link.trouble()
  else if (err?.status === 401) forget()
  else console.warn(err)
}

const link = createDeviceLink({
  reach: async () => {
    try {
      await api.get('/pos-api/me', { timeoutMs: TRY_TIMEOUT_MS })
      return true
    } catch (err) { return !lost(err) }
  },
  socketUrl: () => api.socketUrl(),
  // Down: the order it last heard may be long over, so it isn't shown any more.
  onLink: l => setState({ online: l !== 'down', ...(l === 'down' ? { now: IDLE } : {}) }),
  onBack: () => { loadNow(); loadConfig() },
  onSocket: socket => setState({ socket }),
  onOpen: () => { loadNow(); loadConfig() },
  onMessage: m => {
    if (m.type === 'display.now') { pushes++; take(m.now) }
    else if (m.type === 'pos.config') { loadConfig(); loadNow() }
    else if (m.type === 'pos.revoked' && m.device_id === state.device?.id) forget()
  },
})

let timers = []
export async function bootDisplay(device) {
  api = createTransport(device)
  keepStorage()
  const config = await idb.get(CONFIG_KEY)
  setState({ device, config: config || null })
  await loadConfig()
  setState({ ready: true })
  link.start()
  loadNow()
  // Pushes bring every change; it asks as well, often while there is no live link.
  const ask = () => { timers[0] = setTimeout(async () => { if (state.online) await loadNow({ timeoutMs: 8000 }); ask() }, state.socket === 'open' ? 20_000 : 2500) }
  ask()
  timers[1] = setInterval(loadConfig, 5 * 60_000)
}

/** What a guest entered: { ok, ...answer } or { ok: false, error, over }. */
export async function sendEntry(body) {
  try {
    const res = await api.post('/pos-api/display/entries', body, { timeoutMs: 20_000 })
    link.ok()
    return { ...res, ok: true }
  } catch (err) {
    if (lost(err)) { failed(err); return { ok: false, error: 'No connection just now. Please try again.' } }
    return { ok: false, error: err.message || 'That didn\'t work. Please try again.', over: err.code === 'over' }
  }
}

function stop() {
  link.stop()
  clearTimeout(timers[0])
  clearInterval(timers[1])
}
async function forget() {
  stop()
  await Promise.all([idb.del('device'), idb.del(CONFIG_KEY)])
  setTimeout(() => location.reload(), 1000)
}
export async function disconnect() {
  const told = await tellDisconnect(api)
  await forget()
  return { ok: true, told }
}
export async function moveDisplay() {
  const r = await moveDevice(api, 'display')
  if (!r.ok) return r
  setMovedTo(r.url)
  stop()
  await Promise.all([idb.del('device'), idb.del(CONFIG_KEY)])
  r.go()
  return { ok: true }
}
