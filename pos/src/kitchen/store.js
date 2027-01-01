// The kitchen screen's state (KDS, docs/POS.md section 9).
//
// Same shape as the till's store (src/lib/store.js), for kitchen orders:
//   confirmed  kitchen orders as the sequencer has them (last sync)
//   outbox     this screen's taps (bump, done, recall ...) not yet accepted
//   orders     confirmed + outbox applied with shared/pos/kitchen.js: what
//              the screen shows
// A tap shows at once and is kept on the device (IndexedDB) until the
// sequencer (cloud now, venue hub later: lib/transport.js tries the hub
// first) accepts or refuses it. Another screen's tap reaches this one through
// the socket (pos.seq with kinds ['kitchen']) or the poll.
//
// Bench mode (the kitchen test bench, Bench.jsx): the screen runs inside the
// bench page and talks to the bench's pretend kitchen instead of the server
// (bench.transport, bench.subscribe in place of the socket). Nothing is kept
// on the device: no IndexedDB, and its choices (station, filter) only last
// for the browser tab, so a test never touches a real kitchen screen's data.
// The live kitchen view (Live.jsx) runs screens the same way with the venue's
// real orders. Its link says tap by tap whether the screen may change them
// (link.viewOnly, a function there: view only until the page's Allow bumping
// switch is on): taps that would change an order are refused here, before
// anything is shown or sent, with the page's words (link.viewOnlyText). The
// kitchen flow is never switched from the live view (link.switchFlows false).
//
// The kitchen flow in use (29 Nov 2026) comes with every kitchen sync (cloud
// or venue hub: state.flow), the config's only as a starting value. The flow
// button's switch is a tap like a bump: the event kitchen.flow_switched goes
// in the outbox and is sent with the other taps, so without a connection it
// waits on the screen (shown as waiting, and it can be taken back) and is
// decided when it arrives; through the venue hub it counts at once.

import { useSyncExternalStore } from 'react'
import {
  applyKitchenEvent, stationSettings, nodeState, STALE_HOURS, BUMP_KINDS,
  KITCHEN_FLOW_SWITCH, kitchenEventProblem, screenFlow, waitingFlowSwitch, flowNoticeStep, flowBeforeSync, FLOW_SWITCH_OFF, flowEmptyText,
} from '@shared/pos/kitchen.js'
import { ulid } from '@shared/pos/ids.js'
import { createDeviceLink, TRY_TIMEOUT_MS } from '@shared/pos/deviceLink.js'
import * as idb from '../lib/idb.js'
import { kept } from '../lib/seat.js'
import { createTransport, OfflineError } from '../lib/transport.js'
import { startDevicePrinting, hasOwnPrinter } from '../lib/devicePrint.js'
import { moveDevice, tellDisconnect, setMovedTo } from '../lib/appHost.js'
import { keepStorage, createPullTimers } from '../lib/livePull.js'

const CONFIG_KEY = 'kds_config'
const SNAPSHOT_KEY = 'kds_snapshot'
const OUTBOX_KEY = 'kds_outbox'
const PREFS_KEY = 'maca_kds_prefs'

let bench = null
let prefsKey = PREFS_KEY
// The device's own storage, left alone in bench mode.
const keep = {
  get: k => (bench ? Promise.resolve(null) : idb.get(k)),
  set: (k, v) => (bench ? Promise.resolve() : idb.set(k, v)),
  del: k => (bench ? Promise.resolve() : idb.del(k)),
}
const prefsStore = () => (bench ? sessionStorage : kept)

let state = {
  phase: 'loading',       // 'loading' | 'ready'
  device: null,
  config: null,
  confirmed: {},
  outbox: [],
  seq: 0,
  seqSource: null,        // 'cloud' or the venue hub ('hub:<id>'): another source starts the cursor again
  flow: null,             // the kitchen flow in use, from the last kitchen sync: { id, switched_at, switched_by }
  hub: null,              // the venue hub (hub first): true in use, false not answering, null none
  online: true,           // the cloud answers (link isn't 'down'); on the venue hub the screen works without it
  link: 'up',             // 'up' | 'checking' (trying the server again) | 'down' (shared/pos/deviceLink.js)
  socket: 'closed',
  syncing: false,
  lastSync: null,
  offset: 0,              // server clock minus this device's clock (ms)
  toasts: [],
  alerts: {},             // ticket key -> time it arrived (flash + beep)
  prefs: loadPrefs(),
}
const listeners = new Set()
let api = createTransport(null)

function setState(patch) {
  state = { ...state, ...patch }
  for (const l of listeners) l()
}
export const getState = () => state
const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn) }
export function useKitchen() { return useSyncExternalStore(subscribe, getState) }

/** Now, on the server's clock (timers and taps use it, so every screen agrees). */
export const nowIso = () => new Date(Date.now() + (state.offset || 0)).toISOString()

function loadPrefs() {
  try { return { ...(JSON.parse(prefsStore().getItem(prefsKey)) || {}) } } catch { return {} }
}
export function setPrefs(patch) {
  const prefs = { ...state.prefs, ...patch }
  try { prefsStore().setItem(prefsKey, JSON.stringify(prefs)) } catch { /* private mode */ }
  setState({ prefs })
}

export function toast(text, kind = 'info', ms = 3500) {
  // The same words already showing: once is enough.
  if (state.toasts.some(t => t.text === text)) return
  const id = ulid()
  setState({ toasts: [...state.toasts, { id, text, kind }].slice(-3) })
  setTimeout(() => setState({ toasts: state.toasts.filter(t => t.id !== id) }), ms)
}

// ── Config ───────────────────────────────────────────────────────

/** Stations this screen may show (device settings), in setup order. Order
 *  ready boards have nothing to bump: they show on menu screens instead. */
export function myStations(s = state) {
  const all = (s.config?.stations || []).filter(x => BUMP_KINDS.includes(x.kind))
  const ids = s.config?.device?.settings?.station_ids || []
  const mine = ids.length ? all.filter(x => ids.includes(x.id)) : all
  return mine.length ? mine : all
}

/** The station on screen now (remembered per device). */
export function currentStation(s = state) {
  const list = myStations(s)
  return list.find(x => x.id === s.prefs.station_id) || list[0] || null
}

/**
 * The kitchen config the shared rules need on this screen: the stations (a
 * dish's way through the kitchen is worked out when it is sent and kept on
 * the dish, item.route) and the flow (for showing where dishes go).
 */
let cfgCache = { config: null, cfg: null }
export function kitchenCfg(config = state.config) {
  if (cfgCache.config === config && cfgCache.cfg) return cfgCache.cfg
  const stations = Object.fromEntries((config?.stations || []).map(x => [x.id, { ...x, settings: stationSettings(x) }]))
  const cfg = { enabled: true, stations, off: config?.off || {}, off_names: config?.off_names || {}, flow: config?.flow || [] }
  cfgCache = { config, cfg }
  return cfg
}
export function useCfg() {
  return kitchenCfg(useKitchen().config)
}

let derived = { confirmed: null, outbox: null, config: null, orders: {} }
/** Every kitchen order as the screen should show it. */
export function currentOrders(s = state) {
  if (derived.confirmed === s.confirmed && derived.outbox === s.outbox && derived.config === s.config) return derived.orders
  let orders = { ...s.confirmed }
  const cfg = kitchenCfg(s.config)
  for (const e of s.outbox) {
    const r = applyKitchenEvent(orders, e, cfg)
    if (r.ok) orders = { ...orders, ...r.orders }
  }
  derived = { confirmed: s.confirmed, outbox: s.outbox, config: s.config, orders }
  return orders
}
export function useOrders() {
  const s = useKitchen()
  return currentOrders(s)
}

// ── Start ────────────────────────────────────────────────────────

/**
 * Start the screen. benchLink (bench mode only): { transport, subscribe }
 * from the kitchen test bench.
 */
export async function bootKitchen(device, benchLink = null) {
  if (benchLink) {
    bench = benchLink
    prefsKey = (benchLink.prefsPrefix || 'maca_kds_bench_') + device.id
    api = benchLink.transport
  } else {
    api = createTransport(device, {
      pending: () => state.outbox.length,
      hub: () => state.config?.hub || null,
      onHub: h => { setState({ hub: h.ok }); if (h.ok) pull() },
    })
    keepStorage()
  }
  const [config, snapshot, outbox] = await Promise.all([keep.get(CONFIG_KEY), keep.get(SNAPSHOT_KEY), keep.get(OUTBOX_KEY)])
  setState({
    prefs: bench ? loadPrefs() : state.prefs,
    device, config: config || null,
    confirmed: snapshot?.orders || {}, seq: snapshot?.seq || 0, seqSource: snapshot?.source || null, offset: snapshot?.offset || 0,
    flow: snapshot?.flow || null,
    outbox: outbox || [], phase: 'ready',
  })
  // What it knew when it was turned off, before the config loads again: its first sync says what changed since.
  startFlow = flowNow()
  await loadConfig()
  startSync()
}

export async function loadConfig() {
  try {
    const v = state.config?.version
    const res = await api.get('/pos-api/config' + (v ? '?version=' + encodeURIComponent(v) : ''))
    if (!res.unchanged) {
      await keep.set(CONFIG_KEY, res)
      setState({ config: res })
      serverAnswered()
      pulls?.check()
    } else {
      serverAnswered()
      // The venue hub's address travels with every reply (hub first).
      if ('hub' in res && JSON.stringify(res.hub ?? null) !== JSON.stringify(state.config?.hub ?? null)) {
        const next = { ...state.config, hub: res.hub ?? null }
        setState({ config: next })
        await keep.set(CONFIG_KEY, next)
      }
    }
  } catch (err) {
    handleError(err)
  }
}

// ── Kitchen flows (migration 177) ────────────────────────────────

/** The flow in use as this screen knows it: its last kitchen sync, else its config ({ id, switched_at, switched_by }). */
export const flowNow = (s = state) => screenFlow(s.flow, s.config)

/** The flow in use (config.flows by flowNow()), or null with fewer than two flows. */
export function activeFlow(s = state) {
  const flows = s.config?.flows || []
  if (flows.length < 2) return null
  const id = flowNow(s).id
  return flows.find(f => f.id === id) || flows[0]
}

/** A switch this screen hasn't sent yet (no connection): { flow, event }, or null. */
export function pendingFlow(s = state) {
  // Being sent right now, with a connection: not waiting.
  if (s.syncing && (s.online || s.hub === true)) return null
  const flows = s.config?.flows || []
  const inUse = activeFlow(s)?.id || null
  const e = waitingFlowSwitch(s.outbox, inUse)
  const flow = e ? flows.find(f => f.id === e.payload?.flow_id) : null
  return flow ? { flow, event: e } : null
}

// This screen's own switch, once accepted: no "flow changed" notice for it.
let ownSwitch = null
// The flow in use this screen knew when it started (its saved sync, else its
// saved config): its first sync is compared with it (flowBeforeSync()).
let startFlow = null
// The flows in use this screen saw before through the same source (a switch
// not kept goes back to one of them): flowNoticeStep() keeps it.
let seenFlows = []

const flowNames = () => Object.fromEntries((state.config?.flows || []).map(f => [f.id, f.name]))

/**
 * Put another kitchen flow in use (the flow button): a tap like a bump, kept
 * in the outbox and sent with the other taps. Without a connection (and no
 * venue hub) it waits on the screen until the connection is back, and dishes
 * keep going the old way until it arrives. A switch already waiting is
 * replaced; switching back to the flow in use takes it back.
 * Returns { ok, name, waiting } or { ok: false, error }.
 */
export function switchFlow(flowId) {
  if (!flowSwitchHere()) return { ok: false, error: FLOWS_ELSEWHERE }
  if (state.config?.device?.settings?.can_switch_flow === false) return { ok: false, error: FLOW_SWITCH_OFF }
  const f = (state.config?.flows || []).find(x => x.id === flowId)
  if (!f) return { ok: false, error: 'Kitchen flow not found' }
  // The sequencer's rule, as the config has it worked out (flowReadyForScreens()).
  if (!f.ready && f.id !== activeFlow()?.id) return { ok: false, error: flowEmptyText(f.name) }
  const outbox = state.outbox.filter(e => e.type !== KITCHEN_FLOW_SWITCH)
  if (f.id === activeFlow()?.id) {
    if (outbox.length !== state.outbox.length) { setState({ outbox }); keep.set(OUTBOX_KEY, outbox) }
    return { ok: true, name: f.name, waiting: false, kept: true }
  }
  const e = {
    id: ulid(), venue_id: state.device?.venue_id, device_id: state.device?.id, staff_id: null,
    type: KITCHEN_FLOW_SWITCH, payload: { flow_id: f.id }, client_at: nowIso(),
  }
  const why = kitchenEventProblem(e)
  if (why) return { ok: false, error: why }
  const next = [...outbox, e]
  setState({ outbox: next })
  keep.set(OUTBOX_KEY, next)
  scheduleFlush(0)
  // Through the venue hub it counts at once, internet or not.
  return { ok: true, name: f.name, waiting: !state.online && state.hub !== true }
}

/** Take back a switch still waiting on this screen. Returns whether there was one. */
export function cancelFlowSwitch() {
  const outbox = state.outbox.filter(e => e.type !== KITCHEN_FLOW_SWITCH)
  if (outbox.length === state.outbox.length) return false
  setState({ outbox })
  keep.set(OUTBOX_KEY, outbox)
  return true
}

/**
 * Every kitchen sync: the flow in use may have changed (another screen, Store
 * tech, a switch not kept, the venue hub stopping or answering again, or,
 * on the first sync after starting, while the screen was off). prev: from
 * flowBeforeSync() (null: nothing to compare, nothing said).
 */
function flowNotice(prev, next, { from, to } = {}) {
  const step = flowNoticeStep(seenFlows, prev, next, { names: flowNames(), from, to })
  seenFlows = step.seen
  if (!step.text) return
  if (ownSwitch && ownSwitch.flowId === next?.id && Date.now() < ownSwitch.until) { ownSwitch = null; return }
  toast(step.text, 'ok', 8000)
}

function handleError(err) {
  if (err instanceof OfflineError || err?.offline) { if (bench) setState({ online: false }); else link.trouble(); return }
  if (err?.status === 401) { forget('This screen was taken off in Store tech. Link it again with the code it shows.'); return }
  if (err?.status === 403 && err.code === 'pos_off') { toast(err.message, 'bad', 8000); return }
  console.warn(err)
}

async function forget(message) {
  toast(message, 'bad', 10000)
  if (bench) return
  stopSync()
  await Promise.all([keep.del('device'), keep.del(CONFIG_KEY), keep.del(SNAPSHOT_KEY)])
  setTimeout(() => location.reload(), 3000)
}

// ── Disconnect, move (lib/appHost.js) ────────────────────────────

/** On the kitchen test bench or the live view (no pairing to disconnect or move). */
export const inBench = () => !!bench
/** In the live kitchen view (Live.jsx): the screen shows the venue's real orders. */
export const inLiveView = () => !!bench?.live
/**
 * Whether taps here change nothing now: the live view with its Allow bumping
 * switch off (or a link that can only watch). Asked at every tap.
 */
export const isViewOnly = () => {
  const v = bench?.viewOnly
  return typeof v === 'function' ? !!v() : !!v
}
export const VIEW_ONLY = 'This is the live view: nothing changes from here. Tap on the kitchen screen itself.'
const viewOnlyText = () => (typeof bench?.viewOnlyText === 'function' ? bench.viewOnlyText() : bench?.viewOnlyText) || VIEW_ONLY
/** The kitchen flow is switched here (not from the live view, never while view only). */
export const flowSwitchHere = () => !isViewOnly() && bench?.switchFlows !== false
export const FLOWS_ELSEWHERE = 'This is the live view: switch flows on a kitchen screen or in Macaroonie: Store tech, Kitchen flow designer.'

async function clearDevice() {
  stopSync()
  await Promise.all([keep.del('device'), keep.del(CONFIG_KEY), keep.del(SNAPSHOT_KEY), keep.del(OUTBOX_KEY)])
}

/**
 * Disconnect this screen (its settings): Macaroonie stops accepting its
 * pairing, the screen forgets it and shows the pairing screen. Taps not sent
 * yet are dropped (the caller warns first).
 */
export async function disconnect() {
  if (bench) return { ok: false, error: 'Not on the test page' }
  const told = await tellDisconnect(api)
  await clearDevice()
  if (!told) toast('Disconnected here. Macaroonie couldn\'t be told (offline): take the screen off in Store tech, or link the code it shows next.', 'bad', 8000)
  setTimeout(() => location.reload(), told ? 300 : 4000)
  return { ok: true, told }
}

/**
 * A kitchen screen paired on the till's address moves to kitchen.{root}:
 * waiting taps are sent first, then the new address pairs with a one-time code.
 */
export async function moveScreen() {
  if (bench) return { ok: false, error: 'Not on the test page' }
  if (state.outbox.length) await flush()
  if (state.outbox.length) return { ok: false, error: state.outbox.length + ' taps haven\'t been sent yet: check the Wi-Fi first' }
  const r = await moveDevice(api, 'kds')
  if (!r.ok) return r
  setMovedTo(r.url)
  await clearDevice()
  r.go()
  return { ok: true }
}

// ── Taps ─────────────────────────────────────────────────────────

/**
 * A kitchen tap: checked with the shared rules against what the screen
 * shows, applied at once, sent in the background. Returns { ok } or
 * { ok: false, error }.
 */
export function kitchen(type, payload) {
  if (isViewOnly()) {
    const text = viewOnlyText()
    toast(text, 'info', 4000)
    return { ok: false, error: text, code: 'view_only' }
  }
  const e = {
    id: ulid(), venue_id: state.device?.venue_id, device_id: state.device?.id, staff_id: null,
    type, payload, client_at: nowIso(),
  }
  const r = applyKitchenEvent(currentOrders(), e, kitchenCfg(state.config))
  if (!r.ok) return { ok: false, error: r.error, code: r.code }
  const outbox = [...state.outbox, e]
  setState({ outbox })
  keep.set(OUTBOX_KEY, outbox)
  scheduleFlush(0)
  return { ok: true }
}

export const bump = (orderId, stationId) => kitchen('kitchen.bumped', { order_id: orderId, station_id: stationId })
export const recall = (orderId, stationId) => kitchen('kitchen.recalled', { order_id: orderId, station_id: stationId })
// parts: places in the dish's parts (a meal deal's parts tapped one by one); left out, the whole dish.
const partsOf = parts => (Array.isArray(parts) && parts.length ? { parts } : {})
export const itemDone = (orderId, stationId, itemId, done, parts) => kitchen('kitchen.item_done', { order_id: orderId, station_id: stationId, item_id: itemId, done, ...partsOf(parts) })
// The pass and runners tick dishes off (the packing check) instead.
export const itemChecked = (orderId, stationId, itemId, checked, parts) => kitchen('kitchen.item_checked', { order_id: orderId, station_id: stationId, item_id: itemId, checked, ...partsOf(parts) })
export const remake = (orderId, stationId, itemId, reason) => kitchen('kitchen.remake', { order_id: orderId, station_id: stationId, item_id: itemId, reason: reason || null })
export const priority = (orderId, on) => kitchen('kitchen.priority', { order_id: orderId, on })
export const collected = orderId => kitchen('kitchen.collected', { order_id: orderId })

// ── Sync ─────────────────────────────────────────────────────────

let flushTimer = null
let flushing = false
let pollTimer = null
let pulling = null
let started = false

function scheduleFlush(ms = 400) {
  clearTimeout(flushTimer)
  flushTimer = setTimeout(flush, ms)
}

export async function flush() {
  if (flushing || !state.outbox.length || !state.device) return
  flushing = true
  setState({ syncing: true })
  try {
    const batch = state.outbox.slice(0, 100)
    const res = await api.post('/pos-api/events', { events: batch }, { timeoutMs: 20000 })
    const answered = new Set(res.results.map(r => r.id))
    const confirmed = { ...state.confirmed }
    for (const o of res.kitchen || []) confirmed[o.id] = o
    for (const r of res.results.filter(x => !x.ok)) {
      // Another screen got there first: nothing to tell the cook.
      if (['nothing', 'duplicate'].includes(r.code)) continue
      toast('Not saved: ' + r.error, 'bad', 6000)
    }
    // This screen's own switch of the kitchen flow, taken: say so once (not again when the sync brings it).
    for (const r of res.results.filter(x => x.ok && !x.duplicate)) {
      const e = batch.find(x => x.id === r.id)
      if (e?.type !== KITCHEN_FLOW_SWITCH) continue
      ownSwitch = { flowId: e.payload.flow_id, until: Date.now() + 20000 }
      toast('Kitchen flow now: ' + (flowNames()[e.payload.flow_id] || 'the new flow'), 'ok')
    }
    const outbox = state.outbox.filter(e => !answered.has(e.id))
    setState({ confirmed, outbox })
    // Through the venue hub the cloud may still be out of reach.
    if (!String(res.source || '').startsWith('hub:')) serverAnswered()
    await keep.set(OUTBOX_KEY, outbox)
    await pull()
  } catch (err) {
    handleError(err)
  } finally {
    flushing = false
    setState({ syncing: false })
    if (state.outbox.length && state.online) scheduleFlush(1500)
  }
}

const isFresh = (o, now) => o.status === 'active' || (Date.parse(now) - Date.parse(o.updated_at || o.created_at || 0) < STALE_HOURS * 3600_000)

/**
 * Orders with dishes new to this station (for the beep and flash): sent
 * straight here, passed on from an earlier station, or (when it shows them)
 * newly on their way.
 */
function newArrivals(before, after) {
  const cur = currentStation()
  if (!cur) return []
  const cfg = kitchenCfg()
  const st = cfg.stations[cur.id] || cur
  const early = stationSettings(st).show_upcoming
  const now = nowIso()
  const here = o => new Set((o?.items || []).filter(i => {
    const s = nodeState(i, st.id, cfg, now)
    return s === 'active' || (early && s === 'upcoming')
  }).map(i => i.id))
  const out = []
  for (const o of Object.values(after)) {
    if (o.status !== 'active') continue
    const was = here(before[o.id])
    if ([...here(o)].some(id => !was.has(id))) out.push(o.id)
  }
  return out
}

export async function pull() {
  if (!state.device) return
  if (pulling) return pulling
  pulling = (async () => {
    const sent = Date.now()
    try {
      const res = await api.get('/pos-api/kitchen/sync?since=' + (state.seq || 0) + '&source=' + encodeURIComponent(state.seqSource || 'cloud'))
      const source = res.source || 'cloud'
      const rtt = Date.now() - sent
      const offset = res.server_time ? Date.parse(res.server_time) + rtt / 2 - Date.now() : state.offset
      let confirmed = res.reset ? {} : { ...state.confirmed }
      for (const o of res.orders || []) confirmed[o.id] = o
      const now = new Date(Date.now() + offset).toISOString()
      confirmed = Object.fromEntries(Object.entries(confirmed).filter(([, o]) => isFresh(o, now)))
      const arrivals = state.lastSync ? newArrivals(state.confirmed, confirmed) : []
      const alerts = { ...state.alerts }
      for (const id of arrivals) alerts[id] = Date.now()
      // The flow in use, as whoever answered has it (the venue hub's view, or the cloud's).
      // The first sync since starting compares with what the screen knew when it was turned off.
      const prevFlow = flowBeforeSync({ first: !state.lastSync, started: startFlow, now: flowNow() })
      const flow = 'flow' in res ? (res.flow || null) : state.flow
      const from = state.seqSource || 'cloud'
      setState({ confirmed, seq: res.seq, seqSource: source, offset, lastSync: Date.now(), alerts, flow })
      if (source === 'cloud') serverAnswered()
      flowNotice(prevFlow, flow?.id ? flow : prevFlow, { from, to: source })
      if (arrivals.length) chime()
      saveSnapshot()
    } catch (err) {
      handleError(err)
    } finally {
      pulling = null
    }
  })()
  return pulling
}

let snapTimer = null
function saveSnapshot() {
  clearTimeout(snapTimer)
  snapTimer = setTimeout(() => keep.set(SNAPSHOT_KEY, { seq: state.seq, source: state.seqSource, orders: state.confirmed, offset: state.offset, flow: state.flow }), 600)
}

function onMessage(m) {
  if (m.type === 'pos.seq' && m.from !== state.device?.id && (!m.kinds || m.kinds.includes('kitchen'))) pull()
  else if (m.type === 'pos.config') loadConfig()
  else if (m.type === 'pos.print') devicePrinting?.nudge()
  else if (m.type === 'pos.revoked' && m.device_id === state.device?.id) forget('This screen was taken off in Store tech.')
}

// The live link, its heartbeat and the tries that decide whether the screen
// is online (shared/pos/deviceLink.js, the same as the till's and the
// kiosk's). The test bench and the live view have a link of their own.
const link = createDeviceLink({
  reach: async () => {
    try {
      // The cloud itself, never the venue hub: online means the cloud answers.
      await api.get('/pos-api/me', { timeoutMs: TRY_TIMEOUT_MS, via: 'cloud' })
      return true
    } catch (err) {
      if (err?.offline || err?.status >= 500) return false
      handleError(err)
      return true
    }
  },
  socketUrl: () => api.socketUrl(),
  onLink: l => setState({ link: l, online: l !== 'down' }),
  onBack: () => { tick(); loadConfig() },
  onSocket: socket => setState({ socket }),
  onOpen: () => pull(),
  onMessage,
})

/** The server answered. */
function serverAnswered() {
  if (!bench) link.ok()
  else if (!state.online) setState({ online: true })
}

function connect() {
  if (!bench) return link.start()
  // The bench tells its screens about changes straight away.
  bench.subscribe(onMessage)
  setState({ socket: 'open' })
}

function tick() {
  if (!state.device) return
  if (state.outbox.length) flush()
  else pull()
}

// A printer plugged into this screen (Store tech > Printers, migration 191):
// it prints the tickets queued for it (lib/devicePrint.js). Never on the bench.
let devicePrinting = null
let pulls = null

const onBrowserOnline = () => { if (bench || !link.checkNow()) tick() }
const onBrowserOffline = () => { if (!bench) link.trouble() }
const onVisible = () => { if (!document.hidden) { tick(); loadConfig() } }

function startSync() {
  if (started) return
  started = true
  if (!bench && !devicePrinting) {
    devicePrinting = startDevicePrinting({ post: (p, b, o) => api.post(p, b, o), onHub: () => api.onHub?.() }, () => hasOwnPrinter(state.config, state.device?.id))
  }
  window.addEventListener('online', onBrowserOnline)
  window.addEventListener('offline', onBrowserOffline)
  document.addEventListener('visibilitychange', onVisible)
  connect()
  const loop = () => {
    // On the venue hub ask it every 2 s (it has no push); without the
    // socket ask every 3 s; with it every 20 s as a check.
    const ms = api.onHub?.() ? 2000 : state.socket === 'open' ? 20000 : 3000
    pollTimer = setTimeout(() => { tick(); loop() }, ms)
  }
  loop()
  // Its config as often as the location says (config.pull.content), as well
  // as on a pos.config push (lib/livePull.js).
  pulls = createPullTimers(() => state.config, { content: loadConfig })
  tick()
}

function stopSync() {
  started = false
  window.removeEventListener('online', onBrowserOnline)
  window.removeEventListener('offline', onBrowserOffline)
  document.removeEventListener('visibilitychange', onVisible)
  devicePrinting?.stop()
  devicePrinting = null
  clearTimeout(pollTimer)
  pulls?.stop()
  pulls = null
  link.stop()
}

// ── Sound ────────────────────────────────────────────────────────

let audio = null
/** Browsers only play sound after a tap: the first tap on the screen unlocks it. */
export function unlockAudio() {
  if (audio) return
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext
    if (Ctx) audio = new Ctx()
  } catch { audio = null }
}

export function chime() {
  if (state.config?.device?.settings?.sound === false) return
  // In the live view the page plays it (a tap there unlocks sound for every screen).
  if (bench?.chime) { bench.chime(); return }
  if (!audio) return
  try {
    const t = audio.currentTime
    for (const [i, f] of [880, 1320].entries()) {
      const o = audio.createOscillator()
      const g = audio.createGain()
      o.frequency.value = f
      o.type = 'sine'
      g.gain.setValueAtTime(0.0001, t + i * 0.18)
      g.gain.exponentialRampToValueAtTime(0.4, t + i * 0.18 + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 0.16)
      o.connect(g).connect(audio.destination)
      o.start(t + i * 0.18)
      o.stop(t + i * 0.18 + 0.18)
    }
  } catch { /* no sound */ }
}
