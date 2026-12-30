// The signage screens' player (migration 166). Plain ES module, no build step:
// served with the shared files it imports by api/src/routes/screenSite.js on
// screens.<root domain>. Runs in Chrome (installed as an app, or a kiosk tab)
// and in Fully Kiosk Browser on Android.
//
//   not paired   asks /screen-api/pairings for a code, shows it big, and
//                checks every few seconds whether someone typed it into
//                Store tech > Digital signage. The secret never leaves this device.
//   paired       downloads its config (boards, playlist, live menus, sold
//                out), keeps the last one in localStorage, and shows boards
//                with shared/screenLayout.js, the same renderer as the admin
//                board designer. Updates arrive over the WebSocket (and a
//                poll every minute as a fallback); offline it keeps showing
//                the last config, with images, videos and fonts from the
//                cache (sw.js).
//
// Screens keep in step without talking to each other (migration 167): the
// clock is set from the server (a few /screen-api/time calls, lowest round
// trip wins), which board is on comes from that clock (playlistPosition()),
// the next board is drawn hidden a few seconds early so its transition can
// start on the second, and videos are nudged to where the clock says they
// should be. A screen in a wall shows only its own part of the board
// (wallRegion()), so the wall moves as one picture.
//
// Over the board: a message sent to the screen (config.messages, until its own end:
// showMessage()). Its heartbeat says which it has. How long each thing was on is
// counted for each day here (countPlays()) and sent now and then, also what was on
// while it was offline.
//
// Settings: five quick taps on the screen (or five presses of OK / Enter on
// a remote) open a small panel: what this screen is, Reload, and Disconnect
// this screen (asked twice), which tells Macaroonie (POST /screen-api/
// disconnect) and goes back to showing a pairing code.
//
// Live mode: the live kitchen view (Store tech > Kitchen screens > Live view,
// pos/src/kitchen/Live.jsx) shows the venue's order ready boards in frames of
// this player: ?board_live=<the view's signed link>&screen=<id> (a menu
// screen of the venue, as it shows now) or &board=<board station id | all>
// (a plain board of those numbers). Its data comes by that link
// (/screen-api/live/*), never a pairing. Read only and nothing kept: no
// pairing, no localStorage (the device's own pairing and config stay as they
// are), no heartbeat, no settings panel, no service worker, no full screen or
// wake lock (the view does those), no venue hub; boards upright, as people
// see them.

import {
  boardContext, renderBoardHtml, SCREEN_LAYOUT_CSS, boardFontsUrl, boardImageUrls, boardVideoUrls, itemsOnAt, localParts,
  clockText, playlistPosition, replayStart, wallRegion, transitionFrames, startBoardMotion, DEFAULT_TRANSITION_MS,
  orderChanges, keepOrderChanges, ORDER_CHANGE_KEEP_MS, TECH_EVERY_MS, TECH_STALE_MS,
} from '/lib/screenLayout.js'
import { CLOCK_BLOCKS, messageHtml, messageNow } from '/lib/signage.js'
import { nextTileChange } from '/lib/techBoard.js'
import { fontFaceCss } from '/lib/brandFonts.js'
import { qrSvg } from '/lib/qr.js'

const APP_VERSION = '1.6.0'
const PLAYER_VERSION = document.querySelector('meta[name="player-version"]')?.content || ''
const KEYS = { device: 'mcrn_screen_device', config: 'mcrn_screen_config', pairing: 'mcrn_screen_pairing', reloaded: 'mcrn_screen_reloaded_at', plays: 'mcrn_screen_plays' }
// How often to ask for changes (pushes do most of it): the location's times
// from the config (Store tech, Device updates, migration 216), else these.
const PULL_DEFAULT = { screen: 60, board: 15 }
const PULL_LIMITS = { screen: [30, 3600], board: [5, 300] }
const HEARTBEAT_MS = 60_000
// Inside Macaroonie Player, the Android app (android-app/), a WebView with a bridge.
const IN_APP = typeof window !== 'undefined' && !!window.ReactNativeWebView
function tellApp(msg) {
  try { window.ReactNativeWebView?.postMessage(JSON.stringify(msg)); return true } catch { return false }
}
const PAIR_POLL_MS = 3_000

const LIVE = (() => {
  const q = new URLSearchParams(location.search)
  const token = q.get('board_live')
  if (!token) return null
  const screen = q.get('screen')
  return { token, screen: screen || null, board: screen ? null : (q.get('board') || 'all') }
})()
const liveQuery = () => '?token=' + encodeURIComponent(LIVE.token) +
  (LIVE.screen ? '&screen=' + encodeURIComponent(LIVE.screen) : '&board=' + encodeURIComponent(LIVE.board))

const stage = document.getElementById('stage')
const identifyEl = document.getElementById('identify')
const settingsEl = document.getElementById('settings')
const hintEl = document.getElementById('hint')
const messageEl = document.getElementById('message')

let device = LIVE ? null : load(KEYS.device)       // { id, secret }
let config = LIVE ? null : load(KEYS.config)
let clockOffset = 0                   // server time - this device's time, ms
let clockKnown = false                // whether the server has set the clock at all
let clockRtt = null                   // round trip of the best time sample (null: not set from /time yet)
let offlineSince = null
let lastError = null
let showing = null                    // { design_id, name, playlist_item_id }

// ── Storage ──────────────────────────────────────────────────────

function load(key) {
  try { return JSON.parse(localStorage.getItem(key) || 'null') } catch { return null }
}
function save(key, value) {
  if (LIVE) return   // live mode keeps nothing on the device
  try { value == null ? localStorage.removeItem(key) : localStorage.setItem(key, JSON.stringify(value)) } catch { /* full or private */ }
}

const nowMs = () => Date.now() + clockOffset
const now = () => new Date(nowMs())

// A rough setting from any API answer, until /time has set it properly.
function setServerTime(iso) {
  if (clockRtt != null) return
  const t = Date.parse(iso)
  if (Number.isFinite(t)) { clockOffset = t - Date.now(); clockKnown = true }
}

// The server's clock to a few milliseconds: five round trips, keep the
// quickest (its half-way point is when the server read its clock).
async function syncClock() {
  let best = null
  for (let i = 0; i < 5; i++) {
    const t0 = Date.now()
    try {
      const r = await fetch('/screen-api/time', { cache: 'no-store' })
      const { now: server } = await r.json()
      const t1 = Date.now()
      if (Number.isFinite(server) && (!best || t1 - t0 < best.rtt)) best = { rtt: t1 - t0, offset: server + (t1 - t0) / 2 - t1 }
    } catch { /* offline: keep what we have */ }
    await new Promise(res => setTimeout(res, 120))
  }
  if (!best) return
  const moved = Math.abs(best.offset - clockOffset)
  clockOffset = best.offset
  clockRtt = best.rtt
  clockKnown = true
  if (moved > 250 && config) schedule()
}

// ── API ──────────────────────────────────────────────────────────

async function api(path, { method = 'GET', body, auth } = {}) {
  const headers = { Accept: 'application/json' }
  if (body) headers['Content-Type'] = 'application/json'
  if (auth) headers.Authorization = auth
  let res
  try {
    res = await fetch(path, { method, headers, body: body ? JSON.stringify(body) : undefined, cache: 'no-store' })
  } catch (e) {
    const err = new Error('offline'); err.offline = true; throw err
  }
  let data = null
  try { data = await res.json() } catch { /* empty */ }
  if (!res.ok) {
    const err = new Error((data && data.error) || res.statusText)
    err.status = res.status; err.code = data && data.code
    throw err
  }
  if (offlineSince) offlineSince = null
  return data
}

const screenAuth = () => 'Screen ' + device.id + '.' + device.secret

function deviceInfo() {
  return {
    width: Math.round(window.screen?.width || window.innerWidth),
    height: Math.round(window.screen?.height || window.innerHeight),
    dpr: Math.round((window.devicePixelRatio || 1) * 100) / 100,
    ua: navigator.userAgent.slice(0, 280),
    kiosk: typeof window.fully !== 'undefined',
    app_version: APP_VERSION,
  }
}

// ── Panels (pairing, messages) ───────────────────────────────────

function panel(html) {
  clearBoard()
  let el = document.getElementById('panel')
  if (!el) {
    el = document.createElement('div')
    el.id = 'panel'
    el.className = 'panel'
    document.body.appendChild(el)
  }
  el.innerHTML = '<img class="logo" src="/icon.svg" alt="">' + html
}
function hidePanel() { document.getElementById('panel')?.remove() }

const escHtml = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

// ── Pairing ──────────────────────────────────────────────────────

let pairTimer = null

async function startPairing() {
  stopPaired()
  clearTimeout(pairTimer)
  let pairing = load(KEYS.pairing)
  if (!pairing || Date.parse(pairing.expires_at) - Date.now() < 30_000) {
    try {
      pairing = await api('/screen-api/pairings', { method: 'POST', body: { device: deviceInfo() } })
      save(KEYS.pairing, pairing)
    } catch (e) {
      panel('<h1>Can\'t reach Macaroonie</h1><p>Check this screen\'s internet connection. Trying again…</p>')
      pairTimer = setTimeout(startPairing, 10_000)
      return
    }
  }
  showCode(pairing)
  pollPairing(pairing)
}

// The QR code opens the installer app on this code (link_url, migration
// 184); a code kept from before it has none and shows without one.
let qrFor = null
function qrOf(url) {
  if (!url) return ''
  if (qrFor?.url !== url) {
    let svg = ''
    try { svg = qrSvg(url, { margin: 2, title: 'QR code: link this screen' }) } catch { svg = '' }
    qrFor = { url, svg }
  }
  return qrFor.svg
}

function showCode(p) {
  const info = deviceInfo()
  const left = Math.max(0, Math.round((Date.parse(p.expires_at) - Date.now()) / 60000))
  const qr = qrOf(p.link_url)
  let host = ''
  try { host = p.link_url ? new URL(p.link_url).host : '' } catch { host = '' }
  panel(
    '<h1>Link this screen</h1>' +
    '<div class="pair">' +
      (qr ? '<div class="qr" data-qr>' + qr + '</div>' : '') +
      '<div class="pair-text">' +
        '<div class="code" data-code>' + escHtml(p.code) + '</div>' +
        (host
          ? '<p>Scan the code with a phone signed in to Macaroonie, or open <strong>' + escHtml(host) + '</strong> and type this code.</p>'
          : '') +
        '<p>Or type this code in Macaroonie: <strong>Store tech</strong>, <strong>Digital signage</strong>, <strong>Add a screen</strong>.</p>' +
      '</div>' +
    '</div>' +
    '<p class="small">Screen ' + Math.round(info.width * info.dpr) + ' x ' + Math.round(info.height * info.dpr) + ' · code changes in about ' + Math.max(1, left) + ' min</p>' +
    (IN_APP ? '<p><button class="app-choose" data-app-choose>Change device type</button></p>' : '')
  )
}

// Macaroonie Player's question again, from the pairing screen.
document.addEventListener('click', e => {
  if (e.target.closest?.('[data-app-choose]')) tellApp({ type: 'macaroonie:choose-app' })
})

async function pollPairing(p) {
  clearTimeout(pairTimer)
  if (Date.parse(p.expires_at) <= Date.now()) { save(KEYS.pairing, null); startPairing(); return }
  try {
    const r = await api('/screen-api/pairings/' + p.id, { auth: 'Pairing ' + p.secret })
    if (r.status === 'paired' && r.screen_id) {
      device = { id: r.screen_id, secret: p.secret }
      save(KEYS.device, device)
      save(KEYS.pairing, null)
      save(KEYS.config, null)
      config = null
      panel('<h1>Linked</h1><p>Loading this screen\'s boards…</p>')
      startPaired()
      return
    }
    if (r.status === 'expired') { save(KEYS.pairing, null); startPairing(); return }
    showCode(p)
  } catch (e) {
    if (e.status === 404) { save(KEYS.pairing, null); startPairing(); return }
  }
  pairTimer = setTimeout(() => pollPairing(p), PAIR_POLL_MS)
}

function unpair(message) {
  save(KEYS.device, null)
  save(KEYS.config, null)
  device = null
  config = null
  // Paired again it may be another venue's (or tenant's) screen: keep nothing of this one's.
  tech = null
  techVenue = null
  orders = null
  plays = null
  playAt = null
  save(KEYS.plays, null)
  showMessage()
  stopPaired()
  if (message) panel('<h1>' + escHtml(message) + '</h1><p>Getting a new code…</p>')
  setTimeout(startPairing, message ? 2500 : 0)
}

// ── Paired ───────────────────────────────────────────────────────

let pollTimer = null
let beatTimer = null
let tickTimer = null
let clockTimer = null
let videoTimer = null
let ws = null
let wsTimer = null
// Order numbers for Order status blocks (config.needs_orders): fetched on
// start, on a kitchen.board push and every config.pull.board seconds as a check.
let orders = null
let orderMoves = []
let movesTimer = null
let ordersTimer = null
let ordersSoon = null
let pullKey = null
let wsDelay = 2000
let wsOpenedBefore = false
// The venue's kit for Store status blocks (config.needs_tech, 28 Nov 2026):
// fetched on start and every TECH_EVERY_MS (shared/screenLayout.js); drawn
// again after each try, whether it got through or not, and at the moment a
// tile's state runs out (its until: a till offline 5 minutes after it last
// called in), so the block judges the kit on this screen's clock as the
// Tech board does, says "Not updated since" when the answers stop coming
// (TECH_STALE_MS), and an offline tile's "seen 4 min ago" moves on.
let tech = null
let techVenue = null    // the venue the kit is from: moved to another, it is read again
let techTimer = null
let techAgeTimer = null

function startPaired() {
  if (config) applyConfig()
  syncClock().then(() => { if (config) schedule() })
  fetchConfig()
  connect()
  setPullTimers(true)
  clearInterval(beatTimer); beatTimer = setInterval(heartbeat, HEARTBEAT_MS)
  clearInterval(techTimer); techTimer = setInterval(fetchTech, TECH_EVERY_MS)
  clearInterval(tickTimer); tickTimer = setInterval(tick, 5000)
  clearInterval(clockTimer); clockTimer = setInterval(syncClock, 10 * 60_000)
  clearInterval(videoTimer); videoTimer = setInterval(syncVideos, 1000)
  setTimeout(heartbeat, 5000)
}

// Live mode (the live kitchen view's frames): the boards and their numbers, nothing else.
function startLive() {
  document.body.classList.add('live')
  syncClock().then(() => { if (config) schedule() })
  fetchConfig()
  connect()
  setPullTimers(true)
  clearInterval(tickTimer); tickTimer = setInterval(tick, 5000)
  clearInterval(clockTimer); clockTimer = setInterval(syncClock, 10 * 60_000)
  clearInterval(videoTimer); videoTimer = setInterval(syncVideos, 1000)
}

// The two pull times in ms from the config, within their limits.
function pullEvery() {
  const out = {}
  for (const k of Object.keys(PULL_DEFAULT)) {
    const v = Math.round(Number(config?.pull?.[k]))
    const [min, max] = PULL_LIMITS[k]
    out[k] = (Number.isFinite(v) && v > 0 ? Math.min(max, Math.max(min, v)) : PULL_DEFAULT[k]) * 1000
  }
  return out
}

// (Re)start the config and order number pulls when their times changed.
function setPullTimers(force) {
  const every = pullEvery()
  const key = every.screen + '/' + every.board
  if (!force && key === pullKey) return
  pullKey = key
  clearInterval(pollTimer); pollTimer = setInterval(fetchConfig, every.screen)
  clearInterval(ordersTimer); ordersTimer = setInterval(fetchOrders, every.board)
}

function stopPaired() {
  clearInterval(pollTimer); clearInterval(beatTimer); clearInterval(tickTimer); clearInterval(clockTimer); clearInterval(videoTimer)
  clearInterval(ordersTimer); clearTimeout(ordersSoon); clearInterval(techTimer); clearTimeout(techAgeTimer)
  clearTimeout(slotTimer); clearTimeout(prepTimer); clearTimeout(replayTimer); clearTimeout(wsTimer)
  if (ws) { ws.onclose = null; try { ws.close() } catch { /* closed */ } ws = null }
}

let fetching = false
async function fetchConfig() {
  if ((!device && !LIVE) || fetching) return
  fetching = true
  try {
    const r = LIVE
      ? await api('/screen-api/live/config' + liveQuery() + (config?.version ? '&version=' + encodeURIComponent(config.version) : ''))
      : await api('/screen-api/config' + (config?.version ? '?version=' + encodeURIComponent(config.version) : ''), { auth: screenAuth() })
    setServerTime(r.server_time)
    if (!r.unchanged) {
      config = r
      save(KEYS.config, r)
      if (maybeReloadForNewPlayer()) return
      applyConfig()
    } else {
      // The venue hub (hub first) is outside the version: it may move.
      if (config && JSON.stringify(config.hub || null) !== JSON.stringify(r.hub || null)) { config.hub = r.hub || null; save(KEYS.config, config) }
      if (!stage.firstChild && config) applyConfig()
    }
    lastError = null
  } catch (e) {
    if (LIVE && !e.offline) {
      // The link ran out (401), or the screen or board went (404): say so, keep nothing.
      if (e.status === 401 || e.status === 404) {
        stopPaired(); config = null; clearBoard(); current = null
        panel('<h1>' + escHtml(e.message) + '</h1>')
      } else lastError = e.message
      return
    }
    if (e.offline) { offlineSince = offlineSince || Date.now(); if (!config) panel('<h1>Can\'t reach Macaroonie</h1><p>This screen will show its boards as soon as it is back online.</p>') }
    else if (e.status === 401) unpair('This screen was removed')
    else if (e.status === 403) panel('<h1>' + escHtml(e.message) + '</h1>')
    else lastError = e.message
  } finally {
    fetching = false
  }
}

// After a deploy the config names a new player version: load it (at most
// once every five minutes, so a mismatch can't loop).
function maybeReloadForNewPlayer() {
  if (!config?.player_version || !PLAYER_VERSION || PLAYER_VERSION.startsWith('__') || config.player_version === PLAYER_VERSION) return false
  const last = Number(sessionStorage.getItem(KEYS.reloaded) || 0)
  if (Date.now() - last < 5 * 60_000) return false
  try { sessionStorage.setItem(KEYS.reloaded, String(Date.now())) } catch { /* private */ }
  location.reload()
  return true
}

function connect() {
  clearTimeout(wsTimer)
  if (!device && !LIVE) return
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:'
  const query = LIVE
    ? 'board_live=' + encodeURIComponent(LIVE.token) + (LIVE.screen ? '&screen=' + encodeURIComponent(LIVE.screen) : '')
    : 'screen=' + encodeURIComponent(device.id) + '&secret=' + encodeURIComponent(device.secret)
  try {
    ws = new WebSocket(proto + '//' + location.host + '/ws?' + query)
  } catch { scheduleReconnect(); return }
  // Back after a drop: a change made meanwhile was pushed to nobody, so ask.
  ws.onopen = () => { wsDelay = 2000; if (wsOpenedBefore) fetchConfig(); wsOpenedBefore = true }
  ws.onmessage = ev => {
    let m
    try { m = JSON.parse(ev.data) } catch { return }
    if (m.type === 'screens.changed' || m.type === 'menus.live' || m.type === 'screen.removed') fetchConfig()
    else if (m.type === 'screens.sold_out' && config) {
      config = { ...config, sold_out: Array.isArray(m.item_ids) ? m.item_ids : [] }
      save(KEYS.config, config)
      redraw()
    }
    else if (m.type === 'kitchen.board') { clearTimeout(ordersSoon); ordersSoon = setTimeout(fetchOrders, 250) }
    else if (m.type === 'screen.identify') identify(Number(m.seconds) || 20)
    else if (m.type === 'screen.reload') location.reload()
  }
  ws.onclose = ev => {
    ws = null
    if (ev.code === 4003) { fetchConfig() }   // refused: the config call says whether we were removed
    scheduleReconnect()
  }
}

function scheduleReconnect() {
  clearTimeout(wsTimer)
  wsTimer = setTimeout(connect, wsDelay)
  wsDelay = Math.min(30_000, wsDelay * 2)
}

async function heartbeat() {
  if (!device) return
  try {
    const r = await api('/screen-api/heartbeat', {
      method: 'POST', auth: screenAuth(),
      body: {
        app_version: APP_VERSION, showing, messages: messageOn ? [messageOn] : [],
        viewport: { w: Math.round(window.innerWidth), h: Math.round(window.innerHeight) },
        error: lastError, config_version: config?.version || null,
        offline_secs: offlineSince ? Math.round((Date.now() - offlineSince) / 1000) : 0,
        clock: clockRtt == null ? null : { offset_ms: Math.round(clockOffset), rtt_ms: Math.round(clockRtt) },
      },
    })
    setServerTime(r.server_time)
  } catch (e) {
    if (e.offline) offlineSince = offlineSince || Date.now()
    else if (e.status === 401) unpair('This screen was removed')
  }
}

// ── Showing boards ───────────────────────────────────────────────

const PREP_MS = 3000      // draw the next board this long before it comes on

let slotTimer = null      // the next board
let prepTimer = null      // drawing the next board early
let replayTimer = null    // playing the block animations again
let current = null        // { key, list, index, item, startMs, endMs, design_id, html, layer, board }
let prepared = null       // the next board, drawn hidden: { key, index, item, startMs, layer, html, board }
let lastKey = null

function fontsFor(designs) {
  for (const d of designs) {
    const url = boardFontsUrl(d.layout)
    if (!url || document.querySelector('link[data-fonts="' + CSS.escape(url) + '"]')) continue
    const link = document.createElement('link')
    link.rel = 'stylesheet'; link.href = url; link.dataset.fonts = url
    document.head.appendChild(link)
  }
}

// The group's own fonts the boards name (brand fonts: config.fonts,
// screenSvc.js): their @font-face rules in one style element. The files come
// from /uploads on this player's own address, which sw.js keeps.
function ownFontsFor(fonts) {
  const css = fontFaceCss(fonts || [])
  let el = document.getElementById('own-fonts')
  if (!css) { el?.remove(); return }
  if (!el) {
    el = document.createElement('style')
    el.id = 'own-fonts'
    document.head.appendChild(el)
  }
  if (el.textContent !== css) el.textContent = css
}

// Every video this screen's boards play: sw.js keeps them on the device
// (and lets go of videos no board uses any more). Not in live mode.
function cacheVideos() {
  if (LIVE || !('serviceWorker' in navigator)) return
  const urls = [...new Set(Object.values(config?.designs || {}).flatMap(d => boardVideoUrls(d.layout)))]
    .map(u => new URL(u, location.href).href)
  navigator.serviceWorker.ready.then(reg => reg.active?.postMessage({ type: 'videos', urls })).catch(() => {})
}

// Hub first (docs/POS.md section 11): at a location with a venue hub the
// numbers come from the hub on the venue network, so a board keeps working
// with the internet down. Plain http, so only inside the Macaroonie Player Android
// app (or a player served over http); a hub that doesn't answer is asked
// again after 30 s, the cloud meanwhile.
const HUB_TIMEOUT_MS = 2500
const HUB_RETRY_MS = 30_000
const hubState = { key: null, url: null, ok: null, retryAt: 0 }
function hubCfg() {
  const h = config?.hub
  if (!h?.lan_key || !h?.urls?.length || !device?.id) return null
  if (!(IN_APP || location.protocol === 'http:')) return null
  const key = h.lan_key + '|' + h.urls.join(',')
  if (hubState.key !== key) Object.assign(hubState, { key, url: null, ok: null, retryAt: 0 })
  return h
}
async function hubOrders(h) {
  const urls = hubState.url ? [hubState.url, ...h.urls.filter(u => u !== hubState.url)] : h.urls
  for (const base of urls) {
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), HUB_TIMEOUT_MS)
    try {
      const res = await fetch(base + '/screen-api/orders', { headers: { Accept: 'application/json', Authorization: 'Lan ' + device.id + '.' + h.lan_key }, cache: 'no-store', signal: ctrl.signal })
      if (!res.ok) break   // switched off (409) or not one of its screens (401): the cloud
      const data = await res.json()
      Object.assign(hubState, { url: base, ok: true })
      return data
    } catch { /* this address doesn't answer: the next one */ } finally {
      clearTimeout(timer)
    }
  }
  Object.assign(hubState, { ok: false, retryAt: Date.now() + HUB_RETRY_MS })
  return null
}

// The order numbers (preparing / ready) the kitchen screens keep.
async function fetchOrders() {
  if ((!device && !LIVE) || !config?.needs_orders) return
  try {
    const h = LIVE ? null : hubCfg()
    let r = h && Date.now() >= hubState.retryAt ? await hubOrders(h) : null
    if (!r) {
      r = LIVE
        ? await api('/screen-api/live/orders?token=' + encodeURIComponent(LIVE.token))
        : await api('/screen-api/orders', { auth: screenAuth() })
      setServerTime(r.server_time)
    }
    const next = r.orders || { preparing: [], ready: [] }
    const changed = JSON.stringify(next) !== JSON.stringify(orders)
    // Numbers that changed status, for the blocks' change animation; drawn
    // again once the animations are over (the leaving numbers go).
    const t = Math.floor(nowMs())
    orderMoves = keepOrderChanges([...orderMoves, ...orderChanges(orders, next, t)], t)
    orders = next
    if (orderMoves.length) { clearTimeout(movesTimer); movesTimer = setTimeout(redraw, ORDER_CHANGE_KEEP_MS + 50) }
    // Ready numbers also leave the board by time (clear_mins): draw again.
    const anyReady = (orders.ready || []).length || Object.values(orders.boards || {}).some(b => (b.ready || []).length)
    if (changed || anyReady) redraw()
  } catch { /* offline: keep the last numbers */ }
}

// The venue's kit (Store status blocks): only this screen's venue, only the words the block draws.
async function fetchTech() {
  if (!device || LIVE || !config?.needs_tech) return
  const venue = config.venue?.id || null
  try {
    const r = await api('/screen-api/tech', { auth: screenAuth() })
    setServerTime(r.server_time)
    // The screen moved (or was paired again) while this was on its way: not its kit.
    if (!config || (config.venue?.id || null) !== venue) return
    // Only what the block draws: a screen's own answer is always its venue's real kit.
    tech = { tiles: Array.isArray(r.tiles) ? r.tiles : [], light: r.light || null, checked_at: r.checked_at || null }
    techVenue = venue
  } catch { /* offline: keep the last, and let the block judge it on this clock */ }
  if (tech) redrawTech()
}

// Draws the kit again now and once more when the next tile's state runs out
// (or the last answer gets too old), with no read in between.
function redrawTech() {
  clearTimeout(techAgeTimer)
  if (!tech || !config) return
  redraw()
  const t = nowMs()
  const stale = tech.checked_at ? Date.parse(tech.checked_at) + TECH_STALE_MS : NaN
  const next = [nextTileChange(tech.tiles, t), Number.isFinite(stale) && stale > t ? stale : null].filter(x => x != null)
  if (next.length) techAgeTimer = setTimeout(redrawTech, Math.max(1000, Math.min(...next) - t + 250))
}

function applyConfig() {
  hidePanel()
  showMessage()
  if (pollTimer) setPullTimers()
  if (config.needs_orders && !orders) fetchOrders()
  // Another venue's kit is never drawn: moved, the block waits for this one's ("Checking").
  if (tech && techVenue !== (config.venue?.id || null)) { tech = null; techVenue = null }
  if (config.needs_tech && !tech) fetchTech()
  fontsFor(Object.values(config.designs || {}))
  ownFontsFor(config.fonts)
  cacheVideos()
  schedule({ fresh: true })
  // The screen's own settings (turned, fit, its place on a wall) may have
  // changed while the board stayed the same: fit what is on screen again.
  for (const l of stage.querySelectorAll('.layer')) fit(l)
}

// The boards to take turns now: the playlist's items on at this time, or the one board.
function activeList() {
  if (!config) return []
  if (config.playlist) {
    const parts = localParts(now(), config.venue?.timezone)
    return itemsOnAt(config.playlist.items, parts).filter(i => config.designs[i.design_id])
  }
  if (config.design_id && config.designs[config.design_id]) return [{ id: null, design_id: config.design_id, duration_secs: 0, transition: 'none' }]
  return []
}
const listKey = list => list.map(i => (i.id || '') + ':' + i.design_id + ':' + i.duration_secs).join('|')

// Which board should be on now and when it came on. Several boards: from
// the clock, the same on every screen. One board: since it came on.
function positionNow(list, key) {
  if (list.length > 1) return playlistPosition(list, nowMs())
  const same = current && current.key === key && current.index === 0
  return { index: 0, startMs: same ? current.startMs : nowMs(), endMs: null }
}

/**
 * Puts the right board on (with its transition when one board follows
 * another) and sets the timers for the next one. fresh: the config
 * changed, so a board that stays on is drawn again.
 */
function schedule({ fresh = false } = {}) {
  clearTimeout(slotTimer)
  clearTimeout(prepTimer)
  if (!config) return
  const list = activeList()
  const key = listKey(list)
  lastKey = key
  if (!list.length) { showNothing(); return }
  hidePanel()
  if (fresh) dropPrepared()
  const pos = positionNow(list, key)
  const item = list[pos.index]
  const same = current && current.key === key && current.index === pos.index && current.design_id === item.design_id &&
    Math.abs(current.startMs - pos.startMs) < 1500 && current.layer?.isConnected
  if (same) {
    if (fresh) redraw()
  } else {
    show(list, key, pos, !!current?.layer?.isConnected)
  }
  if (pos.endMs) {
    slotTimer = setTimeout(() => schedule(), Math.max(50, pos.endMs - nowMs() + 30))
    prepTimer = setTimeout(() => prepareNext(list, key, pos), Math.max(0, pos.endMs - nowMs() - PREP_MS))
  }
}

// A board drawn into a layer, not yet on screen. Its videos wait for
// syncVideos() to start them at the right moment.
// A picture or a video put straight on the screen fills it, whatever size it was picked
// for; on a wall it is the wall's size already.
function sized(design) {
  if (design?.kind !== 'media' || config.wall) return design
  const turned = [90, 270].includes(Number(config.screen?.rotation) || 0) && !LIVE
  const [width, height] = turned ? [window.innerHeight, window.innerWidth] : [window.innerWidth, window.innerHeight]
  if (!(width >= 240 && height >= 240)) return design
  return { ...design, width, height, layout: { ...design.layout, blocks: (design.layout.blocks || []).map(b => ({ ...b, x: 0, y: 0, w: width, h: height })) } }
}

function buildLayer(item, { hidden = false } = {}) {
  const design = sized(config.designs[item.design_id])
  const ctx = boardContext(design.layout, {
    menus: config.menus, sold_out: config.sold_out, tags: config.tags, allergen_notice: config.allergen_notice,
    now: now(), tz: config.venue?.timezone, width: design.width, height: design.height,
    // A real screen never shows the designer's example numbers.
    orders: { ...(orders || { preparing: [], ready: [] }), changes: keepOrderChanges(orderMoves, nowMs()) },
    // Nor example kit: "Checking" until the first answer; the live view doesn't read the kit.
    tech: LIVE ? { hidden: true } : (tech || { pending: true }),
  })
  const html = renderBoardHtml(ctx)
  const layer = document.createElement('div')
  layer.className = 'layer' + (hidden ? ' prep' : '')
  layer.innerHTML = html
  layer.dataset.w = design.width
  layer.dataset.h = design.height
  for (const v of layer.querySelectorAll('video')) {
    v.removeAttribute('autoplay')
    v.autoplay = false
    v.addEventListener('loadedmetadata', () => { if (current?.layer === layer) syncVideos() })
  }
  return { layer, html, design, ctx, board: ctx.board }
}

function dropPrepared() {
  if (prepared?.layer) prepared.layer.remove()
  prepared = null
}

// The next board drawn again in its hidden layer (its pictures are loaded
// already); when it can't be, it is dropped, and show() draws it afresh.
function redrawPrepared() {
  if (!prepared) return
  if (!prepared.layer?.isConnected || !config.designs[prepared.item?.design_id]) { dropPrepared(); return }
  let built
  try { built = buildLayer(prepared.item, { hidden: true }) } catch { dropPrepared(); return }
  if (built.html === prepared.html) return
  prepared.layer.replaceWith(built.layer)
  fit(built.layer)
  prepared = { ...prepared, ...built }
}

// The next board, drawn hidden a few seconds early: its images and videos
// load while the current one shows, so the change happens on the second.
function prepareNext(list, key, pos) {
  if (!config || !pos.endMs || list.length < 2) return
  const next = playlistPosition(list, pos.endMs + 1)
  if (!next) return
  dropPrepared()
  try {
    const built = buildLayer(list[next.index], { hidden: true })
    stage.appendChild(built.layer)
    fit(built.layer)
    prepared = { ...built, key, index: next.index, item: list[next.index], startMs: next.startMs }
  } catch (e) {
    lastError = 'Next board: ' + e.message
  }
}

// The venue's turn and what shows when nothing is on aren't lines of the playlist by an id of their own.
const UUID_LIKE = /^[0-9a-f-]{36}$/i
let showSeq = 0
async function show(list, key, pos, animate) {
  const item = list[pos.index]
  const seq = ++showSeq
  let built
  if (prepared && prepared.key === key && prepared.index === pos.index && Math.abs(prepared.startMs - pos.startMs) < 1500 && prepared.layer.isConnected) {
    built = prepared
    prepared = null
  } else {
    dropPrepared()
    try {
      built = buildLayer(item, { hidden: true })
    } catch (e) {
      lastError = 'Board ' + (config.designs[item.design_id]?.name || '') + ': ' + e.message
      console.error(e)
      return
    }
    // Images first, so the board doesn't appear half drawn (shorter when
    // it is replacing another board, to stay on time).
    stage.appendChild(built.layer)
    fit(built.layer)
    await preload(boardImageUrls(built.design.layout, built.ctx), animate ? 1200 : 4000)
    if (seq !== showSeq || !built.layer.isConnected) return
  }
  const olds = [...stage.querySelectorAll('.layer')].filter(l => l !== built.layer && !l.classList.contains('prep'))
  built.layer.classList.remove('prep')
  countPlays()   // what was on until now
  current = {
    key, list, index: pos.index, item, startMs: pos.startMs, endMs: pos.endMs, design_id: item.design_id,
    html: built.html, layer: built.layer, board: built.board,
  }
  showing = { design_id: item.design_id, name: built.design.name, playlist_item_id: UUID_LIKE.test(item.id || '') ? item.id : null }
  countPlays()
  startMotion()
  syncVideos()

  const kind = animate ? (item.transition || 'fade') : 'none'
  const ms = Number(item.transition_ms ?? DEFAULT_TRANSITION_MS)
  const frames = transitionFrames(kind, built.design.width, built.design.height)
  const boardEl = built.layer.querySelector('.sl-board')
  if (frames && ms > 0 && boardEl?.animate) {
    // Every screen of a wall is at the same point of the change, whenever
    // its timer happened to fire.
    const into = Math.min(ms, Math.max(0, nowMs() - pos.startMs))
    const opts = { duration: ms, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'both' }
    const a = boardEl.animate(frames.in, opts)
    a.currentTime = into
    const outs = frames.out ? olds.map(o => o.querySelector('.sl-board')?.animate(frames.out, opts)).filter(Boolean) : []
    for (const o of outs) o.currentTime = into
    const done = () => { olds.forEach(o => o.remove()); try { a.cancel() } catch { /* gone */ } }
    a.finished.then(done, done)
    setTimeout(() => olds.forEach(o => o.remove()), ms + 1500)
  } else {
    olds.forEach(o => o.remove())
  }
}

// Draws the board on screen again (sold out, a changed board, the kit read
// again or a tile's time up), in place, with no transition; nothing happens
// when it would look the same. The next board, when it is already drawn
// (PREP_MS early), is drawn again too, so it comes on as things are then,
// not as they were when it was drawn.
function redraw() {
  if (!config) return
  if (!current?.layer?.isConnected) { schedule(); return }
  if (!config.designs[current.item.design_id]) { schedule(); return }
  redrawPrepared()
  let built
  try { built = buildLayer(current.item) } catch (e) { lastError = e.message; return }
  if (built.html === current.html) return
  current.layer.replaceWith(built.layer)
  fit(built.layer)
  current = { ...current, html: built.html, layer: built.layer, board: built.board }
  showing = { ...(showing || {}), name: built.design.name }
  startMotion()
  syncVideos()
}

// Block animations: entrances from when the board came on (or its last
// replay), movement on the shared clock.
function startMotion() {
  clearTimeout(replayTimer)
  if (!current?.layer) return
  const t = nowMs()
  startBoardMotion(current.layer.querySelector('.sl-board'), { startMs: replayStart(current.board, current.startMs, t), nowMs: t })
  const every = (current.board?.replay_secs || 0) * 1000
  if (every) replayTimer = setTimeout(startMotion, every - (t % every) + 20)
}

/**
 * Keeps videos where the clock says: from when the board came on in a
 * playlist, else from 1 January 1970, so a wall's screens play the same
 * frame. Small differences are caught up by speeding up or slowing down
 * a little, big ones by jumping.
 */
function syncVideos() {
  if (!current?.layer || !config) return
  const vids = current.layer.querySelectorAll('video')
  if (!vids.length) return
  const t = nowMs()
  const from = current.list.length > 1 ? current.startMs : 0
  const jumpAt = config.wall ? 0.5 : 1.5
  for (const v of vids) {
    let o = {}
    try { o = JSON.parse(v.dataset.slVideo || '{}') } catch { /* defaults */ }
    const loop = o.loop !== false
    if (o.sound && v.muted && !v.dataset.soundTried) { v.dataset.soundTried = '1'; v.muted = false }
    const play = () => v.play().catch(() => { if (!v.muted) { v.muted = true; v.play().catch(() => {}) } })
    const d = v.duration
    if (!(d > 0) || !Number.isFinite(d)) { if (v.paused) play(); continue }
    const elapsed = Math.max(0, (t - from) / 1000)
    const want = loop ? elapsed % d : Math.min(elapsed, Math.max(0, d - 0.05))
    let diff = v.currentTime - want
    if (loop && Math.abs(diff) > d / 2) diff -= Math.sign(diff) * d
    if (Math.abs(diff) > jumpAt) {
      try { v.currentTime = want } catch { /* not seekable yet */ }
      v.playbackRate = 1
    } else if (Math.abs(diff) > 0.03) {
      v.playbackRate = Math.min(1.1, Math.max(0.9, 1 - diff * 0.5))
    } else if (v.playbackRate !== 1) {
      v.playbackRate = 1
    }
    if (v.paused && (loop || want < d - 0.1)) play()
  }
}

function showNothing() {
  clearTimeout(slotTimer)
  clearTimeout(prepTimer)
  clearTimeout(replayTimer)
  dropPrepared()
  countPlays()
  current = null
  showing = null
  clearBoard()
  if (!config.playlist && !config.design_id) {
    panel('<h1>' + escHtml(config.screen?.name || 'Screen') + ' (' + escHtml(config.screen?.short_code || '') + ')</h1>' +
      '<p>Linked. Pick a board or a playlist for this screen in Macaroonie: Store tech, Digital signage, its Settings.</p>')
  }
}

function clearBoard() {
  stage.innerHTML = ''
}

function preload(urls, ms) {
  if (!urls.length) return Promise.resolve()
  return Promise.race([
    Promise.all(urls.map(u => new Promise(res => { const i = new Image(); i.onload = i.onerror = res; i.src = u }))),
    new Promise(res => setTimeout(res, ms)),
  ])
}

/**
 * Scales the board to the screen, turned by the screen's rotation. A
 * screen in a wall shows only its part of the board (wallRegion()),
 * filling the screen with it.
 */
function fit(layer) {
  const W = Number(layer.dataset.w), H = Number(layer.dataset.h)
  const r = wallRegion(W, H, config?.wall)
  // Live mode shows the board upright, as people see it (the frame has the screen's own shape).
  const rot = LIVE ? 0 : (Number(config?.screen?.rotation) || 0)
  const turned = rot === 90 || rot === 270
  const vw = window.innerWidth, vh = window.innerHeight
  // In the board's own axes: its width runs along the screen's height when turned.
  const alongW = turned ? vh : vw
  const alongH = turned ? vw : vh
  const fitMode = config?.screen?.fit || 'contain'
  let sx, sy
  if (fitMode === 'stretch') { sx = alongW / r.w; sy = alongH / r.h }
  else {
    const s = fitMode === 'cover' ? Math.max(alongW / r.w, alongH / r.h) : Math.min(alongW / r.w, alongH / r.h)
    sx = sy = s
  }
  const tx = W / 2 - (r.x + r.w / 2)
  const ty = H / 2 - (r.y + r.h / 2)
  layer.style.width = W + 'px'
  layer.style.height = H + 'px'
  layer.style.marginLeft = (-W / 2) + 'px'
  layer.style.marginTop = (-H / 2) + 'px'
  layer.style.transform = 'rotate(' + rot + 'deg) scale(' + sx + ',' + sy + ') translate(' + tx + 'px,' + ty + 'px)'
}

function tick() {
  if (!config) return
  showMessage()
  countPlays()
  // A new time of day can change the playlist's boards.
  const key = listKey(activeList())
  if (key !== lastKey || (key && !current)) { schedule(); return }
  if (!current?.layer) return
  // Words that change with the clock alone: open until, the next review, an offer that ends.
  if (current.board?.blocks.some(b => CLOCK_BLOCKS.includes(b.type))) redraw()
  const tz = config.venue?.timezone
  for (const el of current.layer.querySelectorAll('[data-sl-clock]')) {
    let o = {}
    try { o = JSON.parse(el.getAttribute('data-sl-clock')) } catch { /* default */ }
    const text = clockText(o, now(), tz)
    if (el.textContent !== text) el.textContent = text
  }
}

// ── A message over everything ────────────────────────────────────

let messageOn = null      // the id of the one shown
let messageKey = ''
let messageTimer = null
/** The newest message that isn't over, drawn over the board and turned as it is; none, and it goes. */
function showMessage() {
  clearTimeout(messageTimer)
  const m = messageNow(config?.messages, nowMs())
  // Taken off at its second, not at the next tick.
  if (m?.ends_at) messageTimer = setTimeout(showMessage, Math.min(2 ** 31 - 1, Math.max(50, Date.parse(m.ends_at) - nowMs() + 50)))
  const rot = LIVE ? 0 : (Number(config?.screen?.rotation) || 0)
  const turned = rot === 90 || rot === 270
  const [w, h] = turned ? [window.innerHeight, window.innerWidth] : [window.innerWidth, window.innerHeight]
  const key = m ? [m.id, m.words, m.look, m.urgent, rot, w, h].join('|') : ''
  if (key !== messageKey) {
    messageKey = key
    messageEl.classList.toggle('on', !!m)
    messageEl.style.cssText = m ? 'width:' + w + 'px;height:' + h + 'px;margin:' + -h / 2 + 'px 0 0 ' + -w / 2 + 'px;transform:rotate(' + rot + 'deg)' : ''
    messageEl.innerHTML = m ? messageHtml(m, w, h) : ''
  }
  if ((m?.id || null) !== messageOn) {
    messageOn = m?.id || null
    // Said at once, so whoever sent it sees that it is here.
    if (device && !LIVE) heartbeat()
  }
}

// ── What was shown, and how long ─────────────────────────────────

const PLAYS_EVERY_MS = 10 * 60_000
const PLAYS_ROWS = 400    // in one request
const PLAYS_DAYS = 31     // kept for a screen that is offline that long
let plays = null          // { run, venue, days: { [day]: { [design id]: { name, seconds, times } } }, sent: { [day]: what was sent } }
let playAt = null         // when the count last ran, and of which showing
// Not all together after a deploy: many screens share one internet connection.
let playsSentAt = Date.now() - Math.random() * PLAYS_EVERY_MS
const daysApart = (a, b) => Math.abs(Date.parse(a) - Date.parse(b)) / 86400000
const newRun = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + '-' + String(Math.random()).slice(2, 12))
function countPlays() {
  if (!device || LIVE) return
  plays = plays || load(KEYS.plays) || { run: newRun(), days: {}, sent: {} }
  // Moved to another venue, it starts afresh: a count is one venue's.
  const at = config?.venue?.id
  if (at && (plays.venue || at) !== at) { plays = { run: newRun(), days: {}, sent: {} }; playAt = null }
  if (at) plays.venue = at
  const t = nowMs()
  const day = localParts(new Date(t), config?.venue?.timezone).date
  const on = current?.layer?.isConnected && document.visibilityState !== 'hidden' ? current : null
  // Up to a minute at a time: a device that slept wasn't showing anything.
  const gone = playAt && on && playAt.id === on.design_id ? Math.min(60, (t - playAt.at) / 1000) : 0
  if (on) {
    const list = (plays.days[day] = plays.days[day] || {})
    const first = !list[on.design_id]   // a day's first is once, though it was on since yesterday
    const row = (list[on.design_id] = list[on.design_id] || { name: '', seconds: 0, times: 0 })
    row.name = config.designs[on.design_id]?.name || row.name
    row.seconds += Math.max(0, gone)
    if (first || !playAt || playAt.id !== on.design_id || playAt.start !== on.startMs) row.times += 1
  }
  playAt = on ? { id: on.design_id, start: on.startMs, at: t } : null
  // Only by a clock the server has set: one that is wrong would throw the good days away.
  for (const d of clockKnown ? Object.keys(plays.days) : []) if (daysApart(d, day) > PLAYS_DAYS) { delete plays.days[d]; delete plays.sent[d] }
  save(KEYS.plays, plays)
  if (clockKnown && Math.abs(Date.now() - playsSentAt) > PLAYS_EVERY_MS) sendPlays(day)
}
/** Each day's whole count so far: one that is sent twice is still that count. Whole days at a time, as many as one request takes. */
async function sendPlays(today) {
  playsSentAt = Date.now()
  const { run } = plays
  const due = Object.keys(plays.days).sort().filter(d => JSON.stringify(plays.days[d]) !== plays.sent[d])
  try {
    while (due.length) {
      const was = {}
      const rows = []
      while (due.length && (!rows.length || rows.length + Object.keys(plays.days[due[0]] || {}).length <= PLAYS_ROWS)) {
        const day = due.shift()
        was[day] = JSON.stringify(plays.days[day])
        for (const [design_id, p] of Object.entries(plays.days[day] || {})) rows.push({ day, design_id, name: p.name, seconds: Math.min(90000, Math.round(p.seconds)), times: p.times })
      }
      if (!rows.length) continue
      await api('/screen-api/plays', { method: 'POST', auth: screenAuth(), body: { run, rows: rows.slice(0, PLAYS_ROWS) } })
      if (plays?.run !== run) return   // unlinked or moved meanwhile
      for (const d of Object.keys(was)) {
        // A day that is over and sent whole is done with.
        if (d < today && JSON.stringify(plays.days[d]) === was[d]) { delete plays.days[d]; delete plays.sent[d] } else plays.sent[d] = was[d]
      }
      save(KEYS.plays, plays)
    }
  } catch { /* offline: with the next */ }
}

// ── Identify, full screen, wake lock, cursor ─────────────────────

let identifyTimer = null
function identify(seconds) {
  const s = config?.screen || {}
  identifyEl.querySelector('.id').textContent = s.short_code || ''
  identifyEl.querySelector('.name').textContent = s.name || ''
  identifyEl.querySelector('.meta').textContent = (config?.venue?.name || '') + ' · ' + (s.width || '') + ' x ' + (s.height || '') +
    (s.rotation ? ' · turned ' + s.rotation + '°' : '') + (showing?.name ? ' · showing ' + showing.name : '')
  identifyEl.classList.add('on')
  clearTimeout(identifyTimer)
  identifyTimer = setTimeout(() => identifyEl.classList.remove('on'), Math.min(120, seconds) * 1000)
}
identifyEl.addEventListener('click', () => identifyEl.classList.remove('on'))

// ── Settings (five taps, or five OK presses) ─────────────────────

let settingsTimer = null
const taps = []
/** Counts a tap or OK press; true when this one opened the settings. */
function countTap() {
  const t = Date.now()
  while (taps.length && t - taps[0] > 3000) taps.shift()
  taps.push(t)
  if (taps.length < 5 || !device) return false
  taps.length = 0
  openSettings()
  return true
}

function secsText(n) {
  if (n < 60) return n + ' seconds'
  const m = Math.round(n / 60)
  return m + (m === 1 ? ' minute' : ' minutes')
}

function openSettings(confirm = false) {
  if (!device) return
  const s = config?.screen || {}
  const online = !offlineSince && (!ws || ws.readyState === 1)
  const facts = [
    ['Screen', (s.name || 'Signage screen') + (s.short_code ? ' (' + s.short_code + ')' : '')],
    ['Venue', config?.venue?.name || ''],
    ['Showing', showing?.name || 'Nothing'],
    ['Connection', online ? 'Online' : 'Offline'],
    ...(hubCfg() && config?.needs_orders ? [['Order numbers', hubState.ok ? 'from the venue hub' : hubState.ok === false ? 'from the cloud (the venue hub isn\'t answering)' : 'from the venue hub, when it answers']] : []),
    ['Checks for changes', 'every ' + secsText(pullEvery().screen / 1000) + (config?.needs_orders ? ', order numbers every ' + secsText(pullEvery().board / 1000) : '')],
    ['Player', APP_VERSION],
  ]
  settingsEl.querySelector('.box').innerHTML =
    '<h2>This screen</h2>' +
    '<div class="facts">' + facts.map(([k, v]) => '<span>' + escHtml(k) + '</span><span>' + escHtml(v) + '</span>').join('') + '</div>' +
    (confirm
      ? '<p class="note"><b>Disconnect this screen?</b> It stops showing boards and shows a new code. It keeps its name and boards in Macaroonie: to link it again, press Link a device on its row in Store tech, Digital signage.</p>' +
        '<div class="row"><button data-act="disconnect" class="bad">Yes, disconnect</button><button data-act="back">Cancel</button></div>'
      : '<div class="row"><button data-act="close">Close</button><button data-act="reload">Reload</button>' +
        // In Macaroonie Player: back to its What is this device? question.
        (IN_APP ? '<button data-act="app">Change device type</button>' : '') +
        '<button data-act="ask" class="bad">Disconnect this screen</button></div>')
  settingsEl.classList.add('on')
  settingsEl.querySelector('button')?.focus()
  armSettingsTimer()
}
function closeSettings() {
  settingsEl.classList.remove('on')
  clearTimeout(settingsTimer)
}
// Nobody touching it: the panel closes by itself.
function armSettingsTimer() {
  clearTimeout(settingsTimer)
  settingsTimer = setTimeout(closeSettings, 60_000)
}

async function disconnectScreen() {
  closeSettings()
  let told = false
  try { await api('/screen-api/disconnect', { method: 'POST', auth: screenAuth() }); told = true } catch { /* offline: forget anyway */ }
  unpair(told ? 'Disconnected' : 'Disconnected here (Macaroonie couldn\'t be told: take the screen off in Store tech, Digital signage, or link the code it shows next)')
}

settingsEl.addEventListener('click', e => {
  e.stopPropagation()
  armSettingsTimer()
  const act = e.target.closest('button')?.dataset.act
  if (act === 'close') closeSettings()
  else if (act === 'reload') location.reload()
  else if (act === 'ask') openSettings(true)
  else if (act === 'back') openSettings(false)
  else if (act === 'disconnect') disconnectScreen()
  else if (act === 'app') { closeSettings(); tellApp({ type: 'macaroonie:choose-app' }) }
  else if (e.target === settingsEl) closeSettings()
})
document.addEventListener('keydown', e => {
  if (settingsEl.classList.contains('on')) {
    armSettingsTimer()
    if (e.key === 'Escape' || e.key === 'Backspace' || e.key === 'GoBack') { e.preventDefault(); closeSettings(); return }
    // A remote's arrows move between the buttons.
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
      e.preventDefault()
      const btns = [...settingsEl.querySelectorAll('button')]
      const i = btns.indexOf(document.activeElement)
      const next = e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? i - 1 : i + 1
      btns[(next + btns.length) % btns.length]?.focus()
    }
    return
  }
  // The press that opens the panel focuses its first button: keep that same
  // press from also pressing it.
  if ((e.key === 'Enter' || e.key === ' ' || e.key === 'Select') && countTap()) e.preventDefault()
})

let wakeLock = null
async function keepAwake() {
  if (LIVE) return
  try {
    if ('wakeLock' in navigator && document.visibilityState === 'visible' && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen')
      wakeLock.addEventListener('release', () => { wakeLock = null })
    }
  } catch { /* not allowed here (Fully Kiosk keeps the screen on itself) */ }
}
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') { keepAwake(); if (device || LIVE) fetchConfig() }
})

const standalone = () => window.matchMedia('(display-mode: fullscreen)').matches || window.matchMedia('(display-mode: standalone)').matches
function offerFullscreen() {
  if (LIVE || standalone() || typeof window.fully !== 'undefined' || document.fullscreenElement || !document.documentElement.requestFullscreen) return
  hintEl.classList.add('on')
  setTimeout(() => hintEl.classList.remove('on'), 12_000)
}
document.addEventListener('click', () => {
  if (LIVE) return
  countTap()
  hintEl.classList.remove('on')
  if (!document.fullscreenElement && document.documentElement.requestFullscreen && !standalone()) {
    document.documentElement.requestFullscreen().catch(() => {})
  }
  keepAwake()
})

let idleTimer = null
function wake() {
  document.body.classList.remove('idle')
  clearTimeout(idleTimer)
  idleTimer = setTimeout(() => document.body.classList.add('idle'), 3000)
}
document.addEventListener('mousemove', wake)
wake()

window.addEventListener('resize', () => { for (const l of stage.children) fit(l); showMessage(); if (config && current) redraw() })
// Fonts arriving change text widths: measure the scrolling text again.
document.fonts?.addEventListener?.('loadingdone', () => { if (current?.layer) startMotion() })
window.addEventListener('online', () => { if (device || LIVE) { fetchConfig(); if (!ws) connect() } })

// ── Start ────────────────────────────────────────────────────────

const style = document.createElement('style')
style.textContent = SCREEN_LAYOUT_CSS
document.head.appendChild(style)

if ('serviceWorker' in navigator && !LIVE) {
  navigator.serviceWorker.register('/sw.js').catch(() => {})
}

keepAwake()
offerFullscreen()
if (LIVE) startLive()
else if (device?.id && device?.secret) startPaired()
else startPairing()

// For tests and support: what this screen is doing.
window.__screen = {
  get device() { return device ? { id: device.id } : null },
  get live() { return LIVE ? { screen: LIVE.screen, board: LIVE.board } : null },
  get orders() { return orders },
  get config() { return config },
  get showing() { return showing },
  get message() { return messageOn },
  get plays() { return plays },
  countPlays: () => { playsSentAt = 0; countPlays() },
  get socket() { return ws ? ws.readyState : -1 },
  get clock() { return { offset_ms: clockOffset, rtt_ms: clockRtt, now: nowMs() } },
  get current() { return current ? { index: current.index, startMs: current.startMs, endMs: current.endMs, design_id: current.design_id } : null },
  get prepared() { return prepared ? { index: prepared.index, startMs: prepared.startMs } : null },
  openSettings: () => openSettings(),
  version: PLAYER_VERSION,
}
