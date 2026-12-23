// The self-order kiosk's state (docs/POS.md section 10, shared/kiosk.js).
//
// Same shape as the till's store (src/lib/store.js) where it can be: the
// config is kept on the device (IndexedDB) so the kiosk opens straight away,
// and refreshed on a pos.config push, every few minutes, and on a new prices
// stamp from the pull of prices and sold out (lib/livePull.js; how often is
// the location's choice, config.pull).
// Unlike the till,
// a guest's order lives here only until it is placed (a reload starts
// again), and placing it needs a connection: the order number comes from the
// sequencer. A card payment that went through but couldn't be sent waits in
// an outbox and is sent again until it arrives (so does an order a gift
// voucher paid, gift vouchers K1). Every picture the menu can
// show is kept on the device (photos.js); the connection is watched as
// described under Connection below.
//
// Preview (Store tech > Kiosks, the design editor): the app runs from a
// signed link without pairing, takes design changes from the editor by
// postMessage and never sends anything.
//
// Demo (macaroonie.com/try/kiosk, bootDemo()): a preview whose config comes
// from the kiosk designer demo framing it (demoSource.js), not the API.

import { useSyncExternalStore } from 'react'
import { ulid } from '@shared/pos/ids.js'
import {
  kioskOrder, normaliseDesign, uiText, payMethods, TK, emailHint,
  dishLevels, mergeLevels, itemLevels as sharedItemLevels, guestFit, countFits, cleanPrefs,
  kioskFlows, kioskPrompts, promptChoices, cardLeft,
} from '@shared/kiosk.js'
import { askedAfter } from '@shared/pos/orderFlows.js'
import { soldOutMap, comboCtx, configItem } from '@shared/pos/offers.js'
import { venueNow } from '@shared/promotions.js'
import { menusOnNow, nextStart } from '@shared/menuTimes.js'
import { billOps } from '@shared/pos/printing.js'
import { qrUses } from '@shared/pos/ticketLayout.js'
import * as idb from '../lib/idb.js'
import { createTransport, OfflineError } from '../lib/transport.js'
import { printTickets } from '../lib/print.js'
import { moveDevice, tellDisconnect, setMovedTo } from '../lib/appHost.js'
import { savePhotos, saveVideos } from './photos.js'
import { demoConfig, onDemoConfig } from './demoSource.js'
import { withLive, pricesChanged, keepStorage, createPullTimers } from '../lib/livePull.js'
import { takeNumbers, keepServerNumbers } from '../lib/numbers.js'

const CONFIG_KEY = 'kiosk_config'
const OUTBOX_KEY = 'kiosk_outbox'

let state = {
  phase: 'loading',        // 'loading' | 'ready'
  device: null,
  config: null,
  preview: false,
  replay: false,           // playing back a recorded visit (bootReplay)
  shared: null,       // a shared preview's names (bootShare): { design, venue, company, expires_at, menu }
  online: true,            // false shows ordering paused (link 'down')
  link: 'up',              // 'up' | 'checking' (trying the server again) | 'down'
  hub: null,               // the venue hub (hub first): true in use, false not answering, null none
  photos: null,            // { total, saved, busy } pictures kept on the device; saved null = can't keep them here
  videos: null,            // the same for the design's videos
  checked: null,           // { content, live }: when the whole config and prices / sold out were last pulled
  lang: 'en',
  screen: 'start',         // start | menu | basket | details | pay | card | placing | done | failed | allergens
  orderType: null,
  section: null,           // section id on the menu screen, 'home' for the home page, 'tiles' for the section tiles page
  basket: [],              // [{ key, item_id, selection, qty }]
  builder: null,           // { item_id, key (editing a basket entry), selection, qty }
  details: { name: '', tent: '' },
  method: null,            // 'card' | 'voucher' (a gift voucher paid it all) | 'counter'
  result: null,            // { order_no, provisional, check, totals, pending }
  error: null,
  reach: false,
  prefs: { avoid: [], diet: [] }, // the guest's allergens and diets (allergens screen), marked on the menu
  // The menus on now (Menus > Menu times, migration 230), kept for the whole
  // visit so the menu doesn't change under a guest; looked at again on the
  // start screen. null: every menu (a preview, which ignores the times).
  menuIds: null,
  outbox: [],
  toast: null,
  ended: null,             // { why, n }: the last restart() (journey.js ends the visit's record on it)
  doneHold: false,         // the design editor's example order done screen: no countdown
  // The guest's loyalty card (migration 211): { member (first name only), checkId (the order's id, fixed
  // once a reward is taken out for it), rewards: [{ redemption_id, reward }] }.
  loyalty: null,
  // The order's check id, made once per order (orderCheckId()): loyalty
  // rewards and a gift voucher are held for it before the order is sent.
  checkId: null,
  // A gift voucher held for this order (gift vouchers K1, voucherScan()):
  // { hold_id, payment_id, amount, hint, left_after, total, label }. Never
  // the code: the guest scans or types it again to use it again.
  voucher: null,
  // The guest had a voucher on the order and chose Pay at the counter:
  // the done screen asks them to show it there.
  voucherAtCounter: false,
  // Order flows (migration 236): what the guest took off of what flows put
  // on ({ [key]: true }), the prompts asked ({ [flow id]: { n, answer,
  // item_ids } }) and the prompt showing: { ids: [flow id] (it and the ones
  // after it), added: { [item id]: n }, paused (a dish's page is open from
  // it), building (that dish) }.
  flowsOff: {},
  flowsAsked: {},
  prompt: null,
}
const listeners = new Set()
let api = createTransport(null)

function setState(patch) {
  state = { ...state, ...patch }
  for (const l of listeners) l()
}
export const getState = () => state
const subscribe = fn => { listeners.add(fn); return () => listeners.delete(fn) }
export function useKiosk() { return useSyncExternalStore(subscribe, getState) }
/** For the journey recorder (journey.js): told after every change. */
export const subscribeKiosk = subscribe
/** The kiosk's connection to the server (journey.js sends its visits through it). */
export const kioskApi = () => api

let toastTimer = null
export function toast(text, ms = 2200) {
  clearTimeout(toastTimer)
  setState({ toast: { id: ulid(), text } })
  toastTimer = setTimeout(() => setState({ toast: null }), ms)
}

// ── Words ────────────────────────────────────────────────────────

/** The guest's language's words: t() for the menu's own words, ui() for the kiosk's. */
export function textsFor(s = state) {
  const design = s.config?.design
  const source = design?.languages?.source || 'en'
  const lang = s.lang || source
  const dict = s.config?.translations?.[lang] || {}
  const t = (key, fallback) => (lang !== source && dict[key]) || fallback || ''
  const ui = (key, vars) => uiText(lang, key, vars, dict)
  // narrowSymbol: '7,50 £' in Spanish, not '7,50 GBP'.
  const fmt = new Intl.NumberFormat(lang === 'en' ? 'en-GB' : lang, { style: 'currency', currency: 'GBP', currencyDisplay: 'narrowSymbol' })
  const money = pence => fmt.format((Number(pence) || 0) / 100)
  const itemName = it => t(TK.item(it.id, 'name'), it.name)
  return { lang, source, t, ui, money, itemName, dict }
}

// ── Start ────────────────────────────────────────────────────────

function withDesign(config) {
  if (!config) return config
  return { ...config, design: { id: config.design?.id ?? null, name: config.design?.name, ...normaliseDesign(config.design) } }
}

// The config as the server sent it (state.config has its design normalised):
// what is kept on the device.
let raw = null
// The open trading day's date from the last config reply (numbers.js).
let tradingDay = null

export async function bootKiosk(device) {
  api = createTransport(device, {
    pending: () => state.outbox.length,
    // Hub first (docs/POS.md section 11): orders go to the venue hub first.
    hub: () => raw?.hub || null,
    onHub: h => setState({ hub: h.ok }),
  })
  keepStorage()
  const [config, outbox] = await Promise.all([idb.get(CONFIG_KEY), idb.get(OUTBOX_KEY)])
  raw = config || null
  tradingDay = config?.trading_day ?? null
  const c = withDesign(config || null)
  setState({ device, config: c, outbox: outbox || [], lang: c?.design?.languages?.source || 'en', phase: c ? 'ready' : 'loading', menuIds: menusOnNowFor(c, false) })
  startSync()
  await loadConfig()
  setState({ phase: 'ready' })
  savePhotosSoon(0)
}

/** Preview from the design editor: config from the signed link, nothing is ever sent. */
export const bootPreview = token => bootPreviewFrom(fromServer('/pos-api/kiosk-preview?token=' + encodeURIComponent(token)), { live: true })

/**
 * The kiosk designer demo on macaroonie.com (demoSource.js): a preview whose
 * config comes from the page framing it, sent again when a dish's picture
 * changes there. Nothing is asked of the API or sent to it.
 */
export const bootDemo = () => bootPreviewFrom(demoConfig, { live: true, demo: true })

const fromServer = path => () => createTransport(null).get(path)

/**
 * A design's shared preview (its lasting link, migration 187): the design as
 * saved, nothing is ever sent, and design changes from the page around it are
 * ignored (it is our own share page, but what is shown must be what was saved).
 */
export const bootShare = token => bootPreviewFrom(fromServer('/pos-api/kiosk-share?token=' + encodeURIComponent(token)), { live: false })

/**
 * Playing back a guest's visit (Store tech > Kiosk analytics, journey.js):
 * a preview link with &replay=1. The page around it sends what the kiosk
 * showed moment by moment (kiosk.replay); nothing is ever sent and the
 * kiosk's own timers (the "Are you still there?" question, the order
 * number's countdown) stay still.
 */
export const bootReplay = token => bootPreviewFrom(fromServer('/pos-api/kiosk-preview?token=' + encodeURIComponent(token)), { live: false, replay: true })

async function bootPreviewFrom(load, { live, replay = false, demo = false }) {
  try {
    const res = await load()
    const c = withDesign(res)
    setState({ preview: true, replay, shared: res.share || null, device: c.device, config: c, lang: c.design.languages.source, phase: 'ready', online: true })
  } catch (err) {
    setState({ preview: true, replay, phase: 'ready', config: null, error: err.message || 'The preview couldn\'t load' })
  }
  // The demo's menu again (a dish's picture changed), keeping the design shown.
  if (demo) onDemoConfig(config => { if (state.config) setState({ config: { ...withDesign(config), design: state.config.design } }) })
  window.addEventListener('message', e => {
    if (e.source !== window.parent || !e.data || typeof e.data !== 'object') return
    if (demo && e.origin !== location.origin) return
    // A replay takes only what the player sends (journey.js listenForReplay()).
    if (replay) return
    if (live && e.data.type === 'kiosk.design' && state.config) {
      const design = { id: state.config.design.id, name: state.config.design.name, ...normaliseDesign(e.data.design) }
      const lang = design.languages.enabled.includes(state.lang) ? state.lang : design.languages.source
      setState({ config: { ...state.config, design }, lang })
    }
    if (e.data.type === 'kiosk.restart') restart('preview')
    // The editor's Menu button: back to the menu of the order being built,
    // else a new order with the first order type.
    if (e.data.type === 'kiosk.show' && e.data.screen === 'menu' && state.config) {
      if (['menu', 'basket', 'details', 'pay', 'card', 'voucher'].includes(state.screen)) go('menu', { builder: null })
      else startOrder(state.config.order_types?.[0]?.id || null)
    }
    // The editor's order done screen for an order type: an example order as a
    // guest of that type would have it (a name and a tent only where the
    // revenue stream asks for them), held on the screen while it's designed.
    if (e.data.type === 'kiosk.show' && e.data.screen === 'done' && state.config) showDoneExample(e.data)
  })
  try {
    window.parent.postMessage({ type: 'kiosk.ready', ...(state.shared ? { share: { ...state.shared, screen: state.config?.design?.screen || null } } : {}), ...(!state.config ? { error: state.error } : {}) }, demo ? location.origin : '*')
  } catch { /* not framed */ }
}

function showDoneExample({ order_type_id, method }) {
  const types = state.config.order_types || []
  const ty = types.find(x => x.id === order_type_id) || types[0] || null
  setState({
    screen: 'done', orderType: ty?.id || null, builder: null, method: method === 'counter' ? 'counter' : 'card',
    details: { name: ty && ty.ask_name !== 'off' ? 'Sam' : '', tent: ty && ty.ask_tent !== 'off' ? '12' : '' },
    result: { order_no: 57, provisional: null, check: null, totals: null, pending: false },
    error: null, doneHold: true,
  })
}

/** Get the config (only when it changed) and note whether the server answered. */
export async function loadConfig() {
  if (state.preview) return
  if (await fetchConfig()) linkOk()
  else linkTrouble()
}

// True when the server answered (a 4xx is an answer; 5xx and no reply aren't).
async function fetchConfig(opts) {
  try {
    const v = state.config?.version
    const res = await api.get('/pos-api/config' + (v ? '?version=' + encodeURIComponent(v) : ''), opts)
    keepServerNumbers(state.device?.id, res.numbers)
    if (res.trading_day !== undefined) tradingDay = res.trading_day
    if (!res.unchanged) {
      raw = res
      await idb.set(CONFIG_KEY, res)
      const c = withDesign(res)
      const keep = c.design.languages.enabled.includes(state.lang)
      setState({ config: c, ...(keep ? {} : { lang: c.design.languages.source }) })
      // New menu times: the next guest gets them (a guest ordering keeps theirs).
      refreshMenus()
      savePhotosSoon()
      pulls?.check()
    } else {
      // Unchanged, but sold out and the prices stamp travel with every reply.
      await applyLive(res, { prices: true })
      // So does the venue hub's address (hub first).
      if (raw && 'hub' in res && JSON.stringify(res.hub ?? null) !== JSON.stringify(raw.hub ?? null)) {
        raw = { ...raw, hub: res.hub ?? null }
        await idb.set(CONFIG_KEY, raw)
      }
    }
    setState({ checked: { ...state.checked, content: Date.now(), live: Date.now() } })
    return true
  } catch (err) {
    if (err instanceof OfflineError || err?.offline || err?.status >= 500) return false
    if (err?.status === 401) forget()
    else console.warn(err)
    return true
  }
}

/** Lay a reply's sold out list (and prices stamp) over the config, kept on the device. */
async function applyLive(reply, opts) {
  if (!raw || !state.config) return
  const next = withLive(raw, reply, opts)
  if (!next) return
  raw = next
  setState({ config: { ...state.config, sold_out: next.sold_out, prices: next.prices } })
  await idb.set(CONFIG_KEY, next)
}

/**
 * Prices and sold out (every config.pull.live): sold out changes in place; a
 * new prices stamp fetches the config, which brings the new prices.
 */
export async function pullLive() {
  if (state.preview || !state.config || !started) return
  try {
    const res = await api.get('/pos-api/live', { timeoutMs: 10000 })
    linkOk()
    const stale = pricesChanged(raw, res)
    await applyLive(res, { prices: false })
    setState({ checked: { ...state.checked, live: Date.now() } })
    if (stale) await loadConfig()
  } catch (err) {
    if (err instanceof OfflineError || err?.offline || err?.status >= 500) linkTrouble()
    else handleError(err)
  }
}

function handleError(err) {
  if (err instanceof OfflineError || err?.offline) { linkTrouble(); return }
  if (err?.status === 401) { forget(); return }
  console.warn(err)
}

let photoTimer = null
function savePhotosSoon(ms = 3000) {
  if (state.preview) return
  clearTimeout(photoTimer)
  photoTimer = setTimeout(async () => {
    if (!state.config) return
    // Pictures first (the menu needs them), then the videos one at a time.
    await savePhotos(state.config, photos => setState({ photos }))
    if (state.config && started) saveVideos(state.config, videos => setState({ videos }))
  }, ms)
}

async function forget() {
  stopSync()
  await Promise.all([idb.del('device'), idb.del(CONFIG_KEY)])
  setTimeout(() => location.reload(), 2000)
}

// ── Disconnect, move (lib/appHost.js) ────────────────────────────

/** Send what is waiting (paid orders); true when nothing is left. */
async function sendWaiting() {
  for (let i = 0; i < 20 && state.outbox.length; i++) {
    const before = state.outbox.length
    await flush()
    if (state.outbox.length >= before) break
  }
  return !state.outbox.length
}

const waitingError = () => ({
  ok: false,
  error: state.outbox.length + (state.outbox.length === 1 ? ' paid order hasn\'t' : ' paid orders haven\'t') + ' reached the till yet: check the Wi-Fi first',
})

async function clearDevice() {
  stopSync()
  await Promise.all([idb.del('device'), idb.del(CONFIG_KEY), idb.del(OUTBOX_KEY)])
}

/**
 * Disconnect this kiosk (its staff panel): never while paid orders are
 * still waiting to reach the till. Macaroonie stops accepting its pairing,
 * the kiosk forgets it and shows the pairing screen.
 */
export async function disconnect() {
  if (state.preview) return { ok: false, error: 'Not in a preview' }
  if (!(await sendWaiting())) return waitingError()
  const told = await tellDisconnect(api)
  await clearDevice()
  setTimeout(() => location.reload(), told ? 300 : 6000)
  return { ok: true, told }
}

/** A kiosk paired on the till's address moves to kiosk.{root}, waiting orders sent first. */
export async function moveKiosk() {
  if (state.preview) return { ok: false, error: 'Not in a preview' }
  if (!(await sendWaiting())) return waitingError()
  const r = await moveDevice(api, 'kiosk')
  if (!r.ok) return r
  setMovedTo(r.url)
  await clearDevice()
  r.go()
  return { ok: true }
}

// ── Guest's way through ─────────────────────────────────────────

export function setLang(lang) {
  if (state.config?.design?.languages?.enabled?.includes(lang)) setState({ lang })
}

export function setReach(reach) { setState({ reach }) }

/** To another screen; an "Added" toast from the menu doesn't follow the guest there. */
export function go(screen, patch = {}) { setState({ screen, error: null, ...(screen !== state.screen ? { toast: null } : {}), ...patch }) }

/**
 * The menus on now at the venue (each kiosk menu carries its times, null =
 * any time): their ids, or null in a preview (every menu).
 */
export function menusOnNowFor(config, preview = state.preview) {
  if (!config || preview) return null
  return menusOnNow(config.menus || [], venueNow(config.venue?.timezone || 'Europe/London'))
}

/** When no menu is on now: the next time today one comes on (HH:MM), or null. */
export function nextMenuAt(config) {
  if (!config) return null
  return nextStart(config.menus || [], venueNow(config.venue?.timezone || 'Europe/London'))
}

/** No menu is on now (not in a preview; a visit played back: then): the kiosk doesn't take orders. */
export const noMenuOn = (s = state) => (!s.preview || s.replay) && Array.isArray(s.menuIds) && !s.menuIds.length

// The menus on now, looked at again while nobody is ordering (the start
// screen): the next guest gets the menus on when they start.
function refreshMenus() {
  // A visit played back keeps the menus the guest had (replayView()).
  if (state.screen !== 'start' || !state.config || state.replay) return
  const ids = menusOnNowFor(state.config)
  if (JSON.stringify(ids) !== JSON.stringify(state.menuIds)) setState({ menuIds: ids })
}
setInterval(refreshMenus, 30000)

/**
 * The menu's sections the kiosk shows, in order, with dishes it can sell:
 * the menus on now (menuIds; null = every menu).
 */
export function kioskSections(config, menuIds = state.menuIds) {
  const hidden = new Set(config?.design?.menu?.hidden_section_ids || [])
  const out = []
  const seen = new Set()
  const only = Array.isArray(menuIds) ? new Set(menuIds) : null
  for (const m of config?.menus || []) {
    if (only && !only.has(m.id)) continue
    for (const s of m.sections || []) {
      if (hidden.has(s.id) || seen.has(s.id)) continue
      const ids = (s.item_ids || []).filter(id => config.items?.[id])
      if (!ids.length) continue
      seen.add(s.id)
      out.push({ ...s, item_ids: ids })
    }
  }
  return out
}

export function hasHome(config) {
  const m = config?.design?.menu
  return !!(m?.home && (m.banners.length || m.featured.length))
}

/** Start an order: the order type picked on the start screen. */
export function startOrder(orderTypeId) {
  const config = state.config
  // The menus on now, fixed for this guest's visit.
  const menuIds = menusOnNowFor(config)
  // No sections down the side: the menu opens on the section tiles page.
  const first = config?.design?.menu?.rail === 'none' ? 'tiles' : hasHome(config) ? 'home' : kioskSections(config, menuIds)[0]?.id || null
  promptThen = null
  setState({
    screen: 'menu', orderType: orderTypeId, section: first, basket: [], builder: null, menuIds,
    details: { name: '', tent: '' }, method: null, result: null, error: null, doneHold: false,
    flowsOff: {}, flowsAsked: {}, prompt: null, checkId: null, voucher: null, voucherAtCounter: false,
  })
}

/**
 * Back to the start screen, order cleared. why (for the visit's record,
 * journey.js): 'guest' (Start again), 'timeout' (no answer to "Are you still
 * there?"), 'done' (the order number screen), 'preview' (the design editor).
 * A click passes its event: that is the guest.
 */
export function restart(why) {
  attempt = null
  promptThen = null
  // Rewards taken out for an order that never went: back to the guest.
  if (state.loyalty?.rewards?.length && !state.result?.check && !state.preview) {
    for (const x of state.loyalty.rewards) api.post('/pos-api/loyalty/redemptions/' + x.redemption_id + '/release', {}, { timeoutMs: 15000 }).catch(() => {})
  }
  // A gift voucher held for an order that never went: put back (if this
  // doesn't reach the server, the hold lapses after 30 minutes).
  if (state.voucher && !state.result?.check && !state.preview) releaseVoucherHold(state.voucher)
  setState({
    loyalty: null, checkId: null, voucher: null, voucherAtCounter: false,
    screen: 'start', orderType: null, basket: [], builder: null, details: { name: '', tent: '' },
    method: null, result: null, error: null, reach: false, prefs: { avoid: [], diet: [] }, lang: state.config?.design?.languages?.source || 'en',
    menuIds: menusOnNowFor(state.config),
    // The next guest starts on the menu's first page.
    section: null, detailStep: null, added: null, toast: null, doneHold: false,
    flowsOff: {}, flowsAsked: {}, prompt: null,
    ended: { why: typeof why === 'string' ? why : 'guest', n: (state.ended?.n || 0) + 1 },
  })
}

/**
 * Show a moment of a recorded visit (replay mode): the view the recorder
 * kept (shared/kioskJourney.js). What the guest typed was never kept, only
 * how long it was: it shows as dots. The menus on for the guest and the
 * dishes sold out then come with the view (visits from migration 396 on);
 * without them every menu shows, and what is sold out now.
 */
export function replayView(v = {}) {
  let c = state.config
  if (c && Array.isArray(v.off)) {
    // The same config object while the list is the same: what the screens work out from it is kept.
    const off = v.off.join()
    if (off !== (c.sold_out || []).map(x => x.item_id).join() || (c.sold_out || []).some(x => x.until)) {
      c = { ...c, sold_out: v.off.map(id => ({ item_id: id, until: null })) }
    }
  }
  const dots = n => '\u2022'.repeat(Math.max(0, Math.min(40, Number(n) || 0)))
  const langs = c?.design?.languages
  const r = v.result
  setState({
    config: c, menuIds: Array.isArray(v.menus) ? v.menus : null,
    screen: v.screen || 'start', section: v.section ?? null, orderType: v.orderType ?? null,
    lang: langs?.enabled?.includes(v.lang) ? v.lang : langs?.source || 'en',
    reach: !!v.reach, prefs: cleanPrefs(v.prefs || {}),
    basket: Array.isArray(v.basket) ? v.basket.filter(e => e && e.key && e.item_id) : [],
    builder: v.builder?.item_id ? { item_id: v.builder.item_id, key: v.builder.key || null, selection: v.builder.selection || { choices: {}, combo: {} }, qty: v.builder.qty || 1 } : null,
    details: { name: dots(v.details?.name), tent: dots(v.details?.tent) }, detailStep: v.detailStep ?? null,
    method: v.method ?? null,
    result: r ? { order_no: r.order_no ?? null, provisional: r.provisional ?? null, pending: !!r.pending, check: null, totals: { total: r.total ?? 0 } } : null,
    error: v.error ?? null, toast: v.toast ? { id: 'replay:' + v.toast, text: v.toast } : null, added: null,
    link: v.link || 'up', online: v.link !== 'down',
    flowsOff: Object.fromEntries((Array.isArray(v.flowsOff) ? v.flowsOff : []).map(k => [k, true])),
    prompt: v.prompt?.ids?.length ? { ids: v.prompt.ids, added: v.prompt.added || {}, paused: !!v.prompt.paused, building: null } : null,
  })
}

export function openSection(id) { setState({ section: id, screen: 'menu' }) }

export function openBuilder(itemId, entry = null, { fromPrompt = false } = {}) {
  // A toast from the last add would sit over the new item.
  setState({ toast: null, builder: { item_id: itemId, key: entry?.key || null, selection: entry?.selection || { choices: {}, combo: {} }, qty: entry?.qty || 1, ...(fromPrompt ? { fromPrompt: true } : {}) } })
}
export function closeBuilder() {
  const fromPrompt = !!state.builder?.fromPrompt
  setState({ builder: null })
  // Opened from an order flow's prompt and left without adding: on to the next prompt.
  if (fromPrompt) promptDone()
}

const sameEntry = (a, b) => a.item_id === b.item_id && JSON.stringify(a.selection || {}) === JSON.stringify(b.selection || {})

/**
 * Put a dish in the basket (or raise the quantity of the same one), or
 * replace the entry being edited. flew: the dish's picture is flying into
 * the order button (fly.js), which then bounces when it lands, not now.
 */
export function addToBasket({ item_id, selection = {}, qty = 1 }, key = null, { flew = false, fromPrompt = false } = {}) {
  // A dish's page opened from an order flow's prompt: adding it asks nothing more.
  const viaPrompt = fromPrompt || !!state.builder?.fromPrompt
  const pageFromPrompt = !!state.builder?.fromPrompt
  let basket = [...state.basket]
  let entry = { item_id, selection, qty }
  if (key) {
    basket = basket.map(e => (e.key === key ? { ...e, item_id, selection, qty } : e))
  } else {
    const twin = basket.find(e => sameEntry(e, { item_id, selection }))
    if (twin) basket = basket.map(e => (e === twin ? { ...e, qty: Math.min(99, e.qty + qty) } : e))
    else { entry = { key: ulid(), item_id, selection, qty }; basket.push(entry) }
  }
  // `added` changes on every add: the order button gives a little bounce.
  setState({ basket, builder: null, ...(key || flew ? {} : { added: Date.now() }) })
  if (!key) toast(textsFor().ui('added'), 1600)
  if (pageFromPrompt) {
    // The dish picked in a prompt, added from its page: on to the next prompt.
    const p = state.prompt
    if (p) promptDone({ ...p.added, [item_id]: (p.added[item_id] || 0) + 1 })
  } else if (!key && !viaPrompt) {
    // The prompts this dish sets off (order flows).
    askPrompts(promptsDue('dish_added', entry))
  }
}

export function setQty(key, qty) {
  const basket = qty <= 0 ? state.basket.filter(e => e.key !== key) : state.basket.map(e => (e.key === key ? { ...e, qty: Math.min(99, qty) } : e))
  setState({ basket })
}

export function setDetails(patch) { setState({ details: { ...state.details, ...patch } }) }

// ── Order flows (migration 236, shared/pos/orderFlows.js) ─────────
// The basket holds what the guest put in. What the kiosk's order flows put
// on by themselves (dishes, charges) is worked out from it (flowsNow()),
// shown on the order page and sent with the order: it comes off again by
// itself when the order stops matching. The guest may take off one that is
// removable (setFlowOff()). Prompts offer dishes after the guest adds one and
// before paying, one after another, each answered once on the order.

let flowsMemo = null
/** kioskFlows() for the order now, or null when no order flow runs on this kiosk. */
export function flowsNow(s = state) {
  const c = s.config
  if (!c?.settings?.flows?.length) return null
  const m = flowsMemo
  if (m && m.c === c && m.basket === s.basket && m.type === s.orderType && m.off === s.flowsOff && m.asked === s.flowsAsked && m.menus === s.menuIds && m.device === s.device) return m.value
  const value = kioskFlows(c, s.basket, {
    device: s.device, order_type_id: s.orderType, off: s.flowsOff, asked: s.flowsAsked,
    soldOut: soldOutMap(c), isOn: id => !itemOffNow(c, id, s.menuIds),
  })
  flowsMemo = { c, basket: s.basket, type: s.orderType, off: s.flowsOff, asked: s.flowsAsked, menus: s.menuIds, device: s.device, value }
  return value
}

/** The order's entries as it is sent: the guest's basket, then what order flows put on. */
export function orderEntries(s = state) {
  const f = flowsNow(s)
  return f && f.entries.length ? [...s.basket, ...f.entries] : s.basket
}

/** The charges order flows put on the order. */
export const orderCharges = (s = state) => flowsNow(s)?.charges || []

/** Take off something an order flow put on (a removable one), or put it back (off false). */
export function setFlowOff(key, off) {
  const flowsOff = { ...state.flowsOff }
  if (off) flowsOff[key] = true
  else delete flowsOff[key]
  setState({ flowsOff })
}

// The dishes a prompt may offer: on the menus on now (a dish on no menu isn't held back).
let shownMemo = null
function shownNow(s) {
  const c = s.config
  if (shownMemo && shownMemo.c === c && shownMemo.menus === s.menuIds) return shownMemo.value
  const value = new Set(Object.keys(c?.items || {}).filter(id => !itemOffNow(c, id, s.menuIds)))
  shownMemo = { c, menus: s.menuIds, value }
  return value
}

/** The prompts due now (trigger 'dish_added' with the entry just added, or 'checkout'): flow ids. */
function promptsDue(trigger, entry = null, s = state) {
  const f = flowsNow(s)
  if (!f || s.replay) return []
  return kioskPrompts(s.config, f, { trigger, entry, soldOut: soldOutMap(s.config), shownIds: shownNow(s) }).map(x => x.id)
}

// What comes once every prompt showing is answered (beforePaying()).
let promptThen = null

// Show prompts one after another. false when there is none.
function askPrompts(ids, then = null) {
  if (!ids.length) return false
  promptThen = then
  setState({ prompt: { ids, added: {}, paused: false, building: null } })
  return true
}

/** Before paying: the checkout prompts due, then next() (again, until none is due). */
export function beforePaying(next) {
  if (!askPrompts(promptsDue('checkout'), () => beforePaying(next))) next()
}

/** The prompt showing: { flow, dishes, added }, or null. */
export function promptNow(s = state) {
  const p = s.prompt
  if (!p || p.paused || !p.ids.length) return null
  const flow = (s.config?.settings?.flows || []).find(x => x.id === p.ids[0])
  if (!flow) return null
  return { flow, dishes: promptChoices(s.config, flow, { soldOut: soldOutMap(s.config), shownIds: shownNow(s) }), added: p.added }
}

/** A dish picked in the prompt showing. One with choices opens its page, then the next prompt. */
export function promptPick(itemId) {
  const now = promptNow()
  const it = configItem(state.config, itemId)
  if (!now || !it) return
  if (it.kind === 'combo' || (it.pos_choices || []).length) {
    setState({ prompt: { ...state.prompt, paused: true, building: it.id } })
    openBuilder(it.id, null, { fromPrompt: true })
    return
  }
  addToBasket({ item_id: it.id, selection: {}, qty: 1 }, null, { fromPrompt: true })
  const added = { ...state.prompt.added, [it.id]: (state.prompt.added[it.id] || 0) + 1 }
  if (now.flow.ask.pick === 'one') promptDone(added)
  else setState({ prompt: { ...state.prompt, added } })
}

/** No thanks / Done on the prompt showing: its answer kept, on to the next one. */
export function promptDone(added = state.prompt?.added || {}) {
  const p = state.prompt
  if (!p) return
  const ids = Object.keys(added).filter(id => added[id] > 0)
  const flowsAsked = askedAfter(state.flowsAsked, p.ids[0], ids.length ? 'added' : 'declined', ids)
  const rest = p.ids.slice(1)
  setState({ flowsAsked, prompt: rest.length ? { ids: rest, added: {}, paused: false, building: null } : null })
  if (!rest.length) {
    const then = promptThen
    promptThen = null
    if (then) then()
  }
}

// ── Allergens ───────────────────────────────────────────────────
// The guest's allergens and diets (the allergens screen) stay for the order
// and mark the menu; restart() clears them. Level rules: shared/kiosk.js.

const ctxCache = new WeakMap()
const ctxOf = config => { if (!ctxCache.has(config)) ctxCache.set(config, comboCtx(config)); return ctxCache.get(config) }

export { dishLevels, mergeLevels }

/** What an allergen list shows for an item (a combo: every dish it can hold). */
export const itemLevels = (config, item) => sharedItemLevels(config, item, ctxOf(config))

/** How an item suits the guest's allergens and diets (shared guestFit()), null with none picked. */
export const fitOf = (config, item, prefs = state.prefs) => guestFit(config, item, prefs, ctxOf(config))

export function setPrefs(prefs) { setState({ prefs: cleanPrefs(prefs) }) }

/** The dishes on the kiosk's menu (the menus on now), each once: what the allergens screen counts. */
export function kioskItemIds(config, menuIds = state.menuIds) {
  return [...new Set(kioskSections(config, menuIds).flatMap(sec => sec.item_ids))]
}

/**
 * A dish only on menus that aren't on now (a dinner dish at lunch): the home
 * page's tiles, banners and "Anything else?" don't offer it. A dish on no
 * menu at all (a meal deal's part) isn't held back.
 */
export function itemOffNow(config, id, menuIds = state.menuIds) {
  if (!Array.isArray(menuIds)) return false
  let onSome = false
  for (const m of config?.menus || []) {
    for (const sec of m.sections || []) {
      if (!(sec.item_ids || []).includes(id)) continue
      if (menuIds.includes(m.id)) return false
      onSome = true
    }
  }
  // A dish an order flow puts on from a section hidden on the website
  // (services/posSvc.js tillMenuData() keepIds): on while one of its menus is.
  const hiddenIn = config?.items?.[id]?.hidden_menu_ids || []
  if (hiddenIn.some(m => menuIds.includes(m))) return false
  return onSome || hiddenIn.length > 0
}

/** { total, fits } for the guest's picks (sold out dishes left out). */
export const countFor = (config, prefs = state.prefs, menuIds = state.menuIds) => countFits(config, kioskItemIds(config, menuIds), prefs, ctxOf(config))

/** Dishes sold out now (services/soldOut.js), from the config. */
export const soldOut = (config = state.config) => soldOutMap(config)

export function methods(config = state.config) {
  return payMethods(config.design, config.device?.settings || {}, config.vouchers || null)
}

// ── The card machine (migration 193) ────────────────────────────
// The server drives the kiosk's card machine through its provider; the kiosk
// starts a payment for the order's total and asks how it is going. The order
// is sent once the machine approves (placeOrder('card', { id, card_payment_id })).

async function cardCall(fn) {
  try { return await fn() } catch (err) { handleError(err); throw err }
}
// With the order's check id and total, so the card may take what a gift voucher held for it leaves (K1).
export const cardStart = (paymentId, amount, order = {}) => cardCall(() => api.post('/pos-api/card/payments', { payment_id: paymentId, amount, ...order }, { timeoutMs: 30000 }))
export const cardCheck = id => cardCall(() => api.get('/pos-api/card/payments/' + id, { timeoutMs: 15000 }))
export const cardCancel = id => cardCall(() => api.post('/pos-api/card/payments/' + id + '/cancel', {}, { timeoutMs: 15000 }))
export const cardTest = (id, result) => cardCall(() => api.post('/pos-api/card/payments/' + id + '/test', { result }, { timeoutMs: 15000 }))
/** While the guest is at the card machine the kiosk doesn't time out (KioskApp's idle timer). */
export const setCardWaiting = on => { if (!!state.card_waiting !== !!on) setState({ card_waiting: !!on }) }

// ── Placing the order ────────────────────────────────────────────

// How long a printed receipt waits for the order's receipt page (a QR code of it).
const RECEIPT_LINK_WAIT_MS = 4000

async function printReceipt(check) {
  const c = state.config
  const by = rows => Object.fromEntries((rows || []).map(r => [r.id, r]))
  const layout = c.print_layouts?.receipt || null
  // A QR code of the order's receipt page ({receipt_link}, 29 Nov 2026): the
  // page first, as the done screen's QR code does. Without it (offline, an
  // order still in the outbox) the receipt prints without that code.
  let link = null
  if (qrUses(layout, 'receipt_link') && check?.id && check.id === state.result?.check?.id && !state.result?.pending) {
    link = await Promise.race([
      receiptLink().then(out => out?.url || null, () => null),
      new Promise(res => setTimeout(() => res(null), RECEIPT_LINK_WAIT_MS)),
    ])
  }
  printTickets([billOps(check, {
    venue: { name: c.venue?.name }, timezone: c.venue?.timezone || 'Europe/London', settings: c.settings, printers: {}, tables: {},
    staff: { [state.device.id]: { name: state.device.name } }, courses: {},
    order_types: by((c.all_order_types || []).map(t => ({ id: t.id, name: t.name }))), devices: {},
  }, { layout, receiptLink: link })])
}

/**
 * Place the guest's order. method 'card' (payment: { ref, label } from the
 * card reader, already taken, with any gift voucher held for the order),
 * 'voucher' (a gift voucher pays it all, voucherPay()) or 'counter'. Goes to 'done', or 'failed' with
 * the basket kept (nothing was sent), or 'done' with pending: true when a
 * card payment went through but the order couldn't be sent yet.
 */
// The last order sent that didn't come back (pay at the counter): trying
// again sends the very same events, so if the first try did reach the
// server the till doesn't get the order twice (the server skips events it
// already has).
let attempt = null

// ── Loyalty card (migration 211) ─────────────────────────────────
// The guest scans their card's QR code; the server says who it is (first
// name only on a kiosk) and which rewards they can spend. A reward is taken
// out for this order's check id (points come off then) and goes on the order
// as a discount; Start again puts back any the order didn't use.

/** What kioskOrder() gets: the member on the order and the rewards taken out. */
export function loyaltyForOrder(s) {
  const l = s.loyalty
  if (!l?.member) return null
  return { member: { id: l.member.id, no: l.member.member_no, name: l.member.name }, rewards: l.rewards }
}

async function loyaltyCall(path, body) {
  try {
    const out = await api.post(path, body, { timeoutMs: 15000 })
    linkOk()
    return { ok: true, data: out }
  } catch (err) {
    handleError(err)
    return { ok: false, error: err.message || null, status: err.status || null }
  }
}

/** A scanned card. -> { ok } or { ok: false, why: 'not_found' | 'error' } */
export async function loyaltyScan(raw) {
  if (state.preview) return { ok: false, why: 'preview' }
  const r = await loyaltyCall('/pos-api/loyalty/lookup', { code: String(raw || '').trim() })
  if (!r.ok) return { ok: false, why: r.status === 404 || r.status === 400 ? 'not_found' : 'error', error: r.error }
  const member = r.data.members[0]
  if (!member) return { ok: false, why: 'not_found' }
  // The scanned code stays in memory for this guest only (to look them up again), never in a visit's record.
  setState({ loyalty: { member, code: String(raw).trim(), earn: r.data.earn, redeem: r.data.redeem, checkId: state.loyalty?.checkId || orderCheckId(), rewards: state.loyalty?.rewards || [] } })
  return { ok: true }
}

/** Spend a reward on this order. reward: one of the member's (summary.rewards). */
export async function loyaltyUse(reward) {
  const l = state.loyalty
  if (!l?.member) return { ok: false }
  const r = await loyaltyCall('/pos-api/loyalty/redemptions', {
    member_id: l.member.id, check_id: l.checkId,
    ...(reward.member_reward_id ? { member_reward_id: reward.member_reward_id } : { reward_id: reward.reward_id }),
  })
  if (!r.ok) return { ok: false, error: r.error }
  const now = state.loyalty
  const held = reward.member_reward_id ? now.member.rewards.filter(x => x.key !== reward.key) : now.member.rewards
  const member = { ...now.member, points: r.data.points, rewards: held.map(x => ({ ...x, can_afford: !x.points_cost || x.points_cost <= r.data.points })) }
  setState({ loyalty: { ...now, member, rewards: [...now.rewards, { redemption_id: r.data.redemption.id, key: reward.key, reward: { ...reward, id: reward.reward_id } }] } })
  return { ok: true }
}

/** Take a reward off this order (it goes back to the guest). */
export async function loyaltyUnuse(redemptionId) {
  const l = state.loyalty
  if (!l) return
  await loyaltyCall('/pos-api/loyalty/redemptions/' + redemptionId + '/release', {})
  // Their points and held rewards as they are now.
  const again = await loyaltyCall('/pos-api/loyalty/lookup', { code: l.code })
  const now = state.loyalty
  if (!now) return
  setState({ loyalty: { ...now, member: again.ok && again.data.members[0] ? again.data.members[0] : now.member, rewards: now.rewards.filter(x => x.redemption_id !== redemptionId) } })
}

/** Take the card off this order: rewards taken out go back. */
export async function loyaltyForget() {
  const l = state.loyalty
  if (!l) return
  setState({ loyalty: null })
  for (const x of l.rewards) await loyaltyCall('/pos-api/loyalty/redemptions/' + x.redemption_id + '/release', {})
}

// ── Gift vouchers (gift vouchers K1, docs/VOUCHERS.md 6.6) ──────
// On the pay screen's Gift voucher the guest scans a money voucher's QR code
// (the kiosk's scanner or the camera) or types its code. The server looks it
// up (a kiosk is told what it would take off this order and what would be
// left, nothing more) and holds the lesser of what is left on it and the
// order's total for this order's check id, for 30 minutes. The code isn't
// kept: only the hold. The order pays with the hold first (payment.added
// gift_voucher), then by card for the rest. The hold is kept to 24 hours when
// the card is approved (the server does it) or, when the voucher pays it all,
// on Pay (voucherPay()), so a paid order waiting in the outbox still goes
// through. Back, Start again and Pay at the counter put it back.

/** The order's check id, made once per order: loyalty rewards and a gift voucher are held for it. */
export function orderCheckId() {
  const id = state.loyalty?.checkId || state.checkId || ulid()
  if (state.checkId !== id) setState({ checkId: id })
  return id
}

async function voucherCall(path, body) {
  try {
    const out = await api.post(path, body, { timeoutMs: 15000 })
    linkOk()
    return { ok: true, data: out }
  } catch (err) {
    handleError(err)
    return { ok: false, error: err.message || null, status: err.status || null, code: err.code || null }
  }
}

const releaseVoucherHold = v => {
  api.post('/pos-api/vouchers/holds/' + v.hold_id + '/release', {}, { timeoutMs: 15000 }).catch(() => {})
}

/**
 * Why a voucher the server looked up can't pay on this kiosk, as a word key
 * (kioskText.js): printed cards and item vouchers are taken at the counter.
 */
export function voucherRefusal(v) {
  if (v.form === 'card') return 'voucher_card'
  if (v.kind === 'item') return 'voucher_at_counter'
  if (v.state === 'used') return 'voucher_used'
  if (v.state === 'expired') return 'voucher_expired'
  return 'voucher_cant'
}

/**
 * A scanned or typed code, for an order of `total` (pence): looked up, then
 * held for this order. -> { ok } or { ok: false, why: 'preview' |
 * 'not_found' | 'tries' | 'error' | a word key from voucherRefusal() }.
 */
export async function voucherScan(raw, total) {
  if (state.preview) return { ok: false, why: 'preview' }
  const code = String(raw || '').trim()
  if (!code || !(total > 0)) return { ok: false, why: 'not_found' }
  const why = r => (r.status === 404 ? 'not_found' : r.status === 429 ? 'tries' : 'error')
  const look = await voucherCall('/pos-api/vouchers/lookup', { code, order_type_id: state.orderType || null, total })
  if (!look.ok) return { ok: false, why: why(look) }
  const v = look.data.voucher
  if (!v.can_spend || !(v.take_pence > 0)) return { ok: false, why: voucherRefusal(v) }
  // One voucher an order: a new one takes the place of the one held (put
  // back first; when that fails the first stays on the order).
  if (state.voucher && !(await voucherRemove()).ok) return { ok: false, why: 'voucher_remove_failed' }
  const paymentId = ulid()
  const hold = await voucherCall('/pos-api/vouchers/holds', { code, check_id: orderCheckId(), payment_id: paymentId, amount: v.take_pence })
  if (!hold.ok) return { ok: false, why: hold.status === 409 ? 'voucher_cant' : why(hold) }
  const h = hold.data.hold
  setState({
    voucher: {
      hold_id: h.id, payment_id: paymentId, amount: h.amount, hint: v.code_hint || h.code_hint || null,
      left_after: v.left_after_pence ?? null, total, label: h.label || null,
    },
  })
  return { ok: true }
}

/**
 * Take the gift voucher off this order: put back on the server first, then
 * off the order. -> { ok } or { ok: false } when it couldn't be put back (no
 * answer): the voucher stays on the order, as its hold still counts against
 * the card's amount (cardSvc's check), and the guest can try again. A hold
 * the server no longer has, or can't put back, is taken off the order.
 */
export async function voucherRemove() {
  const v = state.voucher
  if (!v) return { ok: true }
  if (!state.preview) {
    const r = await voucherCall('/pos-api/vouchers/holds/' + v.hold_id + '/release', {})
    if (!r.ok && r.status !== 404 && r.status !== 409) return { ok: false }
  }
  if (state.voucher?.hold_id === v.hold_id) setState({ voucher: null })
  return { ok: true }
}

/**
 * Pay with the gift voucher alone (it covers the order): its hold is kept to
 * 24 hours first, then the order is placed. -> { ok: false, why: 'released'
 * | 'error' } when the hold couldn't be kept (released: scan it again).
 */
export async function voucherPay() {
  const v = state.voucher
  if (!v) return { ok: false, why: 'released' }
  if (!state.preview) {
    const r = await voucherCall('/pos-api/vouchers/holds/' + v.hold_id + '/keep', {})
    if (!r.ok) {
      const gone = r.status === 409 || r.status === 404
      if (gone) setState({ voucher: null })
      return { ok: false, why: gone ? 'released' : 'error' }
    }
  }
  await placeOrder('voucher')
  return { ok: true }
}

/** What is left to pay by card once the gift voucher held for this order is taken off (shared/kiosk.js cardLeft()). */
export const leftToPay = (total, s = state) => cardLeft(total, s.voucher?.amount)

export async function placeOrder(method, payment = null) {
  const { config, device, basket, details, orderType } = state
  const design = config.design
  const loyalty = loyaltyForOrder(state)
  // Pay at the counter takes no gift voucher: the till takes it there (K1).
  if (method === 'counter' && state.voucher) {
    if (!state.preview) releaseVoucherHold(state.voucher)
    setState({ voucher: null, voucherAtCounter: true })
  }
  const voucher = method !== 'counter' && state.voucher ? state.voucher : null
  // A card was charged: the order must reach the till, refused or not. A
  // gift voucher alone charged nothing: refused, the guest is told it wasn't
  // used (Failed), its hold stays for Try again and Start again puts it back.
  const paid = method === 'card'
  // A card approved with a gift voucher on the order: the server kept the
  // hold on approval; asked again in case that didn't reach it.
  if (voucher && method === 'card' && !state.preview) {
    api.post('/pos-api/vouchers/holds/' + voucher.hold_id + '/keep', {}, { timeoutMs: 15000 }).catch(() => {})
  }
  const key = method === 'counter' ? JSON.stringify([basket, details, orderType, loyalty?.rewards?.map(x => x.redemption_id) || null, state.flowsOff, state.flowsAsked]) : null
  const again = key && attempt?.key === key ? attempt : null
  // The kiosk numbers its own orders (lib/numbers.js): the guest's number is
  // known at once, even when the order has to wait to reach the till.
  const nums = again ? again.nums : state.preview ? { number: 7, order_no: 7 } : takeNumbers(device, config, { counter: true, day: tradingDay })
  // With what its order flows put on, the prompts answered and what the guest took off.
  const r = again ? again.r : kioskOrder(config, orderEntries(state), {
    device, checkId: orderCheckId(), newId: () => ulid(), order_type_id: orderType, loyalty,
    charges: orderCharges(state), asked: state.flowsAsked, flows_off: state.flowsOff,
    name: details.name, tent: details.tent, number: nums.number, order_no: nums.order_no,
    payment: method === 'card' ? payment || { ref: null } : null,
    voucher: voucher ? { hold_id: voucher.hold_id, payment_id: voucher.payment_id, amount: voucher.amount, label: voucher.label } : null,
    send: method === 'counter' && design.checkout.send_counter,
    receipt: false,
  })
  if (!r.ok) {
    setState({ screen: 'failed', error: r.error, method })
    return
  }
  attempt = key ? { key, r, nums } : null
  setState({ screen: 'placing', method })
  if (state.preview) {
    await new Promise(res => setTimeout(res, 600))
    setState({ screen: 'done', result: { order_no: nums.order_no, provisional: null, check: r.check, totals: r.totals, pending: false } })
    return
  }
  try {
    const res = await api.post('/pos-api/events', { events: r.events }, { timeoutMs: 20000 })
    const refused = res.results.filter(x => !x.ok && !x.duplicate)
    if (refused.length) {
      if (paid) return paidButNotSent(r, nums.order_no, refused[0].error)
      setState({ screen: 'failed', error: refused[0].error })
      return
    }
    attempt = null
    // A resent order's first event comes back as a duplicate: its number is on the check.
    const sent = (res.checks || []).find(c => c.id === r.check.id)
    const orderNo = sent?.order_no ?? nums.order_no
    const check = sent || { ...r.check, order_no: orderNo }
    linkOk()
    setState({ screen: 'done', result: { order_no: orderNo, provisional: null, check, totals: r.totals, pending: false } })
    if (design.checkout.receipt === 'always') printReceipt(check).catch(() => {})
  } catch (err) {
    handleError(err)
    // No answer: it may have arrived. Paid by card or by a gift voucher (its
    // hold kept to 24 hours), it waits in the outbox and is sent again.
    if (method !== 'counter') return paidButNotSent(r, nums.order_no, null)
    setState({ screen: 'failed', error: null })
  }
}

// The card was charged: the order must reach the till. Keep it and send it
// again until it is accepted; the guest shows the kiosk's own number at the counter.
async function paidButNotSent(r, orderNo, error) {
  const outbox = [...state.outbox, { at: new Date().toISOString(), order_no: orderNo, events: r.events, error }]
  setState({ outbox, screen: 'done', result: { order_no: orderNo, provisional: null, check: { ...r.check, order_no: orderNo }, totals: r.totals, pending: true } })
  await idb.set(OUTBOX_KEY, outbox)
  scheduleFlush(3000)
}

export function printResultReceipt() {
  if (state.result?.check) printReceipt({ ...state.result.check, order_no: state.result.order_no }).catch(() => {})
}

// ── Receipts on the guest's phone (migration 209) ────────────────
// The order just placed has a receipt page of its own on the server: the done
// screen shows a QR code of it, or the server emails it (design.done
// receipt_qr / receipt_email). An order still waiting in the outbox isn't on
// the server yet, so it has none. A preview never asks the server.

async function receiptCall(body, timeoutMs) {
  const id = state.result?.check?.id
  if (!id || state.result?.pending) throw new Error('This order has no receipt yet')
  try {
    const out = await api.post('/pos-api/kiosk/receipts', { check_id: id, ...body }, { timeoutMs })
    linkOk()
    return out
  } catch (err) { handleError(err); throw err }
}

/** { url } of the order's receipt page. */
export async function receiptLink() {
  if (state.preview) return { url: location.origin + '/receipt/example', example: true }
  return receiptCall({}, 15000)
}

/**
 * Email the order's receipt: { url, sent_to } once sent (sent_to: the address
 * shown back, 's***@gmail.com'), or { url, sent_to: null, will_send_to } for an
 * order paid at the counter (the server sends it once the till takes payment,
 * migration 210).
 */
export async function emailReceipt(email) {
  if (state.preview) {
    await new Promise(res => setTimeout(res, 700))
    return state.method !== 'counter'
      ? { url: null, sent_to: emailHint(email), example: true }
      : { url: null, sent_to: null, will_send_to: emailHint(email), example: true }
  }
  return receiptCall({ email }, 25000)
}

// ── Sync: config pushes, the outbox ──────────────────────────────

let flushTimer = null
let flushing = false
let socket = null
let socketRetry = 1000
let started = false
let pulls = null

function scheduleFlush(ms) {
  clearTimeout(flushTimer)
  flushTimer = setTimeout(flush, ms)
}

async function flush() {
  if (flushing || !state.outbox.length || state.preview) return
  flushing = true
  try {
    const [first, ...rest] = state.outbox
    const res = await api.post('/pos-api/events', { events: first.events }, { timeoutMs: 20000 })
    // Sent (or refused: then it is listed in Till reports as a conflict, and
    // sending it again would only be refused again).
    if (res.results.some(x => !x.ok && !x.duplicate)) console.warn('kiosk order refused', res.results.filter(x => !x.ok))
    linkOk()
    setState({ outbox: rest })
    await idb.set(OUTBOX_KEY, rest)
  } catch (err) {
    handleError(err)
  } finally {
    flushing = false
    if (state.outbox.length) scheduleFlush(state.online ? 5000 : 15000)
  }
}

// ── Connection ───────────────────────────────────────────────────
//
// The live link (a WebSocket) brings menu changes as they happen, and its
// heartbeat notices a lost connection within seconds: a router that loses
// the internet leaves the link hanging rather than closing it. When the link
// drops, misses its heartbeat or a request gets no reply, the kiosk tries
// the server twice more, quickly; only when neither try gets through does it
// show ordering paused (link 'down'), and then it tries every few seconds
// until the server answers again.

const QUICK_TRIES_MS = [1000, 2000]   // the wait before each of the two quick tries
const CHECK_EVERY_MS = 5000           // while offline
const TRY_TIMEOUT_MS = 4000
const HEARTBEAT_MS = 15000
const HEARTBEAT_WAIT_MS = 6000

let checkTimer = null
let socketTimer = null
let beat = null
let beatWait = null

function setLink(link) {
  if (state.link !== link || state.online !== (link !== 'down')) setState({ link, online: link !== 'down' })
}

/** The server answered: online again (a link that was down comes straight back). */
function linkOk() {
  if (!started) return
  const was = state.link
  clearTimeout(checkTimer)
  checkTimer = null
  setLink('up')
  if (was === 'down') {
    clearTimeout(socketTimer)
    socketTimer = null
    socketRetry = 1000
    scheduleFlush(0)
    savePhotosSoon(0)
  }
  if (!socket && !socketTimer) connectSocket()
}

/** Something didn't get through: two quick tries before ordering pauses. */
function linkTrouble() {
  if (!started || state.link !== 'up') return
  setLink('checking')
  quickTry(0)
}

/** Can the kiosk take orders: the cloud answers, or the venue hub (hub first) takes them. */
async function reachable() {
  return (await fetchConfig({ timeoutMs: TRY_TIMEOUT_MS })) || (await api.pingHub?.())
}

function quickTry(n) {
  clearTimeout(checkTimer)
  checkTimer = setTimeout(async () => {
    const ok = await reachable()
    if (!started || state.link !== 'checking') return
    if (ok) return linkOk()
    if (n + 1 < QUICK_TRIES_MS.length) return quickTry(n + 1)
    setLink('down')
    keepChecking(CHECK_EVERY_MS)
  }, QUICK_TRIES_MS[n])
}

function keepChecking(ms) {
  clearTimeout(checkTimer)
  checkTimer = setTimeout(async () => {
    const ok = await reachable()
    if (!started || state.link !== 'down') return
    if (ok) linkOk()
    else keepChecking(CHECK_EVERY_MS)
  }, ms)
}

function connectSocket() {
  const url = api.socketUrl()
  if (!url || socket || !started) return
  clearTimeout(socketTimer)
  socketTimer = null
  let ws
  try { ws = new WebSocket(url) } catch { return linkDropped() }
  socket = ws
  ws.onopen = () => { socketRetry = 1000; loadConfig() }
  ws.onmessage = msg => {
    heard()
    let m
    try { m = JSON.parse(msg.data) } catch { return }
    if (m.type === 'connected' && m.heartbeat) startHeartbeat(ws)
    else if (m.type === 'pos.config') loadConfig()
    else if (m.type === 'pos.revoked' && m.device_id === state.device?.id) forget()
  }
  ws.onclose = () => { if (socket === ws) { socket = null; linkDropped() } }
  ws.onerror = () => { try { ws.close() } catch { /* ignore */ } }
}

// The link closed (or failed to open, or stopped answering): try the server,
// and open the link again later (straight away once the server answers after
// being down: linkOk()).
function linkDropped() {
  stopHeartbeat()
  if (!started) return
  linkTrouble()
  if (state.link === 'down' || socketTimer) return
  socketTimer = setTimeout(() => { socketTimer = null; connectSocket() }, socketRetry)
  socketRetry = Math.min(socketRetry * 2, 30000)
}

// Only once the server said it answers pings (its 'connected' message), so a
// server without them never looks like a dead link.
function startHeartbeat(ws) {
  stopHeartbeat()
  beat = setInterval(() => {
    if (socket !== ws || ws.readyState !== 1) return
    try { ws.send('{"type":"ping"}') } catch { return }
    if (beatWait) return
    beatWait = setTimeout(() => {
      beatWait = null
      if (socket !== ws) return
      // No answer: drop the link without waiting for it to close (a hanging
      // link may take minutes to report it has gone).
      socket = null
      ws.onclose = ws.onmessage = ws.onerror = null
      try { ws.close() } catch { /* ignore */ }
      linkDropped()
    }, HEARTBEAT_WAIT_MS)
  }, HEARTBEAT_MS)
}

function heard() { clearTimeout(beatWait); beatWait = null }
function stopHeartbeat() { clearInterval(beat); beat = null; heard() }

const onBrowserOnline = () => { if (state.link === 'down') keepChecking(0); else loadConfig() }
const onBrowserOffline = () => linkTrouble()

function startSync() {
  if (started) return
  started = true
  window.addEventListener('online', onBrowserOnline)
  window.addEventListener('offline', onBrowserOffline)
  connectSocket()
  // Pushes bring changes at once; the kiosk asks as well, so it never
  // depends on them: the whole config every few minutes (with any order
  // waiting to be sent) and prices and sold out more often (the location's
  // times, config.pull). While the link is down the connection check
  // (keepChecking()) does the asking.
  pulls = createPullTimers(() => raw, {
    content: () => { if (state.link !== 'down') loadConfig(); scheduleFlush(0) },
    live: async () => { if (state.link === 'up') await pullLive() },
  })
  scheduleFlush(0)
}

function stopSync() {
  started = false
  window.removeEventListener('online', onBrowserOnline)
  window.removeEventListener('offline', onBrowserOffline)
  for (const t of [checkTimer, socketTimer, flushTimer, photoTimer]) clearTimeout(t)
  pulls?.stop()
  pulls = null
  stopHeartbeat()
  const ws = socket
  socket = null
  if (ws) {
    ws.onclose = ws.onmessage = ws.onerror = null
    try { ws.close() } catch { /* ignore */ }
  }
}

export { uiText }
