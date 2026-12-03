// Remote support in the Macaroonie app (remote access, migration 239; the
// messages in shared/remote.js): the tablet's side. Linked by a code it
// shows (Store tech > Remote access > Link a device), it keeps a live link to
// the API; when someone in Store tech connects, it asks the person at the
// tablet first (unless Store tech says not to), shares the screen (Android's
// own Start now prompt, unless sharing is kept on) and sends its pictures,
// one at a time, the next once the viewer has drawn the last; Store tech's
// taps, swipes, buttons and typing are played by the accessibility service.
//
// Android itself is passed in (`native`: remote/native.js, the module in
// modules/remote-support), and so are WebSocket, fetch and storage, so this
// file runs in Node too (test/remote-agent.test.mjs).

export const LINK_KEY = 'macaroonie.remote'
export const ASK_SECS = 40
export const QUALITY = {
  low: { width: 960, jpeg: 45 },
  normal: { width: 1280, jpeg: 60 },
  high: { width: 1920, jpeg: 75 },
}
const PING_MS = 25_000
const QUIET_MS = 60_000
const STATUS_MS = 5_000

// base64 to bytes, without atob (not in every JavaScript engine).
const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const LOOKUP = new Uint8Array(256)
for (let i = 0; i < B64.length; i++) LOOKUP[B64.charCodeAt(i)] = i
export function base64ToBytes(s) {
  const len = s.length
  const pad = s.endsWith('==') ? 2 : s.endsWith('=') ? 1 : 0
  const out = new Uint8Array((len * 3) / 4 - pad)
  let o = 0
  for (let i = 0; i < len; i += 4) {
    const n = (LOOKUP[s.charCodeAt(i)] << 18) | (LOOKUP[s.charCodeAt(i + 1)] << 12) | (LOOKUP[s.charCodeAt(i + 2)] << 6) | LOOKUP[s.charCodeAt(i + 3)]
    if (o < out.length) out[o++] = (n >> 16) & 255
    if (o < out.length) out[o++] = (n >> 8) & 255
    if (o < out.length) out[o++] = n & 255
  }
  return out
}

/** A one-character key typed on its own (no Ctrl, Alt or Meta): its character. */
export function typedChar(e) {
  if (!e || typeof e.key !== 'string' || e.key.length !== 1 || e.ctrl || e.alt || e.meta) return null
  return e.key
}

export function createRemoteAgent({
  api, storage, native, WebSocketImpl = globalThis.WebSocket, fetchImpl = globalThis.fetch,
  now = () => Date.now(), timers = { set: setTimeout, clear: clearTimeout }, appVersion = '', log = () => {},
}) {
  const base = String(api).replace(/\/+$/, '')
  let state = {
    loaded: false, link: null, conn: 'off', consent: 'ask', code: null, linking: false, error: null,
    asking: null, session: null, control: false, sharing: false, keepSharing: false,
  }
  const listeners = new Set()
  const set = patch => { state = { ...state, ...patch }; listeners.forEach(f => { try { f(state) } catch { /* a listener's problem */ } }) }

  let ws = null
  let retry = 2000
  let retryTimer = null
  let pingTimer = null
  let lastHeard = 0
  let askTimer = null
  let statusTimer = null
  let stopped = false
  let linkRun = 0

  // The session's picture loop.
  let acked = true
  let lastSent = 0
  let version = -1
  let quality = 'normal'
  let size = null
  let loop = 0

  const wait = ms => new Promise(r => timers.set(r, ms))
  const send = m => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)) }

  async function saveLink(link) {
    try { link ? await storage.setItem(LINK_KEY, JSON.stringify(link)) : await storage.removeItem(LINK_KEY) } catch { /* storage full */ }
  }

  function info() {
    const st = safeStatus()
    return { os: st.os, model: st.model, app_version: appVersion, control: st.control, sharing: st.sharing }
  }
  function safeStatus() {
    try { return native.status() || {} } catch { return {} }
  }

  // ---- linking ---------------------------------------------------------

  async function link() {
    const run = ++linkRun
    set({ linking: true, error: null, code: null })
    while (run === linkRun && !stopped) {
      let p
      try {
        const res = await fetchImpl(base + '/remote-api/pairings', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ platform: 'android', device: info() }),
        })
        if (res.status !== 201) throw new Error('The server answered ' + res.status)
        p = await res.json()
      } catch (e) {
        set({ error: 'Can\'t get a code: ' + e.message + '. Trying again.' })
        await wait(10_000)
        continue
      }
      if (run !== linkRun) return
      set({ code: { code: p.code, expires_at: p.expires_at }, error: null })
      for (;;) {
        await wait(3000)
        if (run !== linkRun || stopped) return
        let st
        try {
          const res = await fetchImpl(base + '/remote-api/pairings/' + p.id, { headers: { authorization: 'Pairing ' + p.secret } })
          st = await res.json()
        } catch { continue }
        if (st.status === 'linked') {
          const l = { agent_id: st.agent_id, secret: p.secret, name: st.name, venue_name: st.venue_name, tenant_name: st.tenant_name }
          await saveLink(l)
          set({ link: l, linking: false, code: null })
          connect()
          return
        }
        if (st.status !== 'waiting') break
      }
    }
  }

  function cancelLink() {
    linkRun++
    set({ linking: false, code: null })
  }

  async function forget() {
    endSession(false)
    closeSocket()
    await saveLink(null)
    set({ link: null, conn: 'off', asking: null })
  }

  async function unlink() {
    const l = state.link
    if (l) {
      try { await fetchImpl(base + '/remote-api/disconnect', { method: 'POST', headers: { authorization: 'Remote ' + l.agent_id + '.' + l.secret } }) } catch { /* offline */ }
    }
    await forget()
  }

  // ---- the live link ---------------------------------------------------

  function closeSocket() {
    timers.clear(retryTimer)
    timers.clear(pingTimer)
    const s = ws
    ws = null
    if (s) { s.onclose = null; try { s.close() } catch { /* already */ } }
  }

  function connect() {
    closeSocket()
    const l = state.link
    if (!l || stopped) return
    set({ conn: 'connecting' })
    const url = base.replace(/^http/, 'ws') + '/ws?remote_agent=' + encodeURIComponent(l.agent_id) + '&secret=' + encodeURIComponent(l.secret)
    const s = new WebSocketImpl(url)
    s.binaryType = 'arraybuffer'
    ws = s
    lastHeard = now()
    s.onmessage = ev => {
      lastHeard = now()
      if (typeof ev.data !== 'string') return
      let m
      try { m = JSON.parse(ev.data) } catch { return }
      handle(m)
    }
    s.onclose = ev => {
      if (ws !== s) return
      ws = null
      timers.clear(pingTimer)
      endSession(false)
      set({ conn: 'off', asking: null })
      if (ev && (ev.code === 4003 || ev.code === 4004)) {
        log('The link was removed in Store tech')
        forget()
        return
      }
      retryTimer = timers.set(connect, retry)
      retry = Math.min(30_000, retry * 2)
    }
    s.onerror = () => { /* onclose follows */ }
    const ping = () => {
      if (ws !== s) return
      if (now() - lastHeard > QUIET_MS) { try { s.close() } catch { /* already */ } return }
      send({ type: 'ping' })
      pingTimer = timers.set(ping, PING_MS)
    }
    pingTimer = timers.set(ping, PING_MS)
  }

  function handle(m) {
    switch (m.type) {
      case 'connected':
        retry = 2000
        set({ conn: 'online', consent: m.consent || state.consent, link: state.link && { ...state.link, name: m.name || state.link.name } })
        send({ type: 'hello', info: info() })
        sendStatus(true)
        return
      case 'pong': return
      case 'settings':
        set({ consent: m.consent || state.consent })
        return
      case 'removed':
        forget()
        return
      case 'session.request':
        return request(m)
      case 'session.end':
        if (state.asking?.session_id === m.session_id) { timers.clear(askTimer); set({ asking: null }) }
        if (state.session?.id === m.session_id) endSession(false)
        return
      default:
        if (!state.session || m.session_id !== state.session.id) return
        if (m.type === 'ack') { acked = true; return }
        if (m.type === 'quality') { if (QUALITY[m.value]) quality = m.value; return }
        if (m.type === 'input' && !state.session.view_only) play(m.e)
    }
  }

  // ---- sessions ----------------------------------------------------------

  function request(m) {
    if (state.session) endSession(true)
    timers.clear(askTimer)
    const req = { session_id: m.session_id, by: m.by || 'Someone', group: m.group || '', view_only: !!m.view_only, ask: !!m.ask }
    if (!req.ask) { begin(req); return }
    set({ asking: { ...req, until: now() + ASK_SECS * 1000 } })
    askTimer = timers.set(() => decline(), ASK_SECS * 1000)
  }

  /** The person at the tablet allowed it: share the screen (Android asks too), then start. */
  async function allow() {
    const req = state.asking
    if (!req) return
    timers.clear(askTimer)
    set({ asking: null })
    begin(req)
  }

  function decline() {
    const req = state.asking
    timers.clear(askTimer)
    set({ asking: null })
    if (req) send({ type: 'session.decline', session_id: req.session_id })
  }

  async function begin(req) {
    send({ type: 'session.accept', session_id: req.session_id })
    acked = true
    lastSent = 0
    version = -1
    quality = 'normal'
    size = null
    set({ session: { id: req.session_id, by: req.by, group: req.group, view_only: req.view_only } })
    sendStatus(true)
    if (!safeStatus().sharing) {
      // Android's Start now prompt: someone at the tablet taps it.
      let ok = false
      try { ok = await native.requestCapture() } catch { ok = false }
      if (state.session?.id !== req.session_id) return
      if (!ok) {
        set({ error: 'Screen sharing wasn\'t started: Store tech can\'t see the screen.' })
      }
      sendStatus(true)
    }
    frames(++loop, req.session_id)
  }

  function endSession(tell) {
    const s = state.session
    if (!s) return
    loop++
    set({ session: null })
    if (tell) send({ type: 'session.end', session_id: s.id })
    // Sharing stops with the session unless the person kept it on.
    if (!state.keepSharing) { try { native.stopCapture() } catch { /* not sharing */ } }
    sendStatus(true)
  }

  /** Stop pressed on the tablet. */
  function stopSession() { endSession(true) }

  async function frames(run, sessionId) {
    while (run === loop && state.session?.id === sessionId) {
      if (!acked && now() - lastSent < 3000) { await wait(80); continue }
      const q = QUALITY[quality] || QUALITY.normal
      let f = null
      try { f = await native.frame(q.width, q.jpeg, version) } catch { f = null }
      if (run !== loop) return
      if (!f) { await wait(120); continue }
      version = f.version
      if (!size || size.w !== f.w || size.h !== f.h) {
        size = { w: f.w, h: f.h }
        send({ type: 'screen', session_id: sessionId, w: f.w, h: f.h, index: 0, screens: [{ w: f.w, h: f.h, primary: true }] })
      }
      if (!ws || ws.readyState !== 1) { await wait(250); continue }
      const bytes = base64ToBytes(f.data)
      ws.send(bytes.buffer)
      acked = false
      lastSent = now()
    }
  }

  function play(e) {
    if (!e) return
    try {
      if (e.kind === 'gesture') {
        if (e.type === 'tap') native.gesture([{ x: e.x, y: e.y }], 50)
        else if (e.type === 'press') native.gesture([{ x: e.x, y: e.y }], e.duration || 600)
        else if (e.type === 'swipe' && Array.isArray(e.points) && e.points.length) native.gesture(e.points, e.duration || 300)
      } else if (e.kind === 'nav') {
        native.nav(e.action)
      } else if (e.kind === 'text') {
        native.typeText(e.text)
      } else if (e.kind === 'key' && e.action === 'down') {
        const c = typedChar(e)
        if (c) native.typeText(c)
        else if (e.key === 'Backspace' || e.key === 'Enter') native.key(e.key)
      }
    } catch (err) { log('Input not played: ' + err.message) }
  }

  // ---- status (control switched on, screen shared) --------------------

  let lastStatus = ''
  function sendStatus(force) {
    const st = safeStatus()
    const control = !!st.control, sharing = !!st.sharing
    if (control !== state.control || sharing !== state.sharing) set({ control, sharing })
    const key = control + '|' + sharing
    if (!force && key === lastStatus) return
    lastStatus = key
    send({ type: 'status', control, sharing })
  }

  /** Keep the screen shared between sessions (until the tablet restarts), so Store tech can connect without anyone here. */
  async function keepSharing(on) {
    set({ keepSharing: on })
    if (on) {
      let ok = false
      try { ok = await native.requestCapture() } catch { ok = false }
      if (!ok) set({ keepSharing: false })
    } else if (!state.session) {
      try { native.stopCapture() } catch { /* not sharing */ }
    }
    sendStatus(false)
  }

  return {
    get state() { return state },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn) },
    async start() {
      stopped = false
      let l = null
      try { l = JSON.parse((await storage.getItem(LINK_KEY)) || 'null') } catch { l = null }
      set({ loaded: true, link: l && l.agent_id && l.secret ? l : null })
      if (state.link) connect()
      const poll = () => { sendStatus(false); statusTimer = timers.set(poll, STATUS_MS) }
      statusTimer = timers.set(poll, STATUS_MS)
    },
    stop() {
      stopped = true
      linkRun++
      timers.clear(statusTimer)
      timers.clear(askTimer)
      endSession(false)
      closeSocket()
    },
    link, cancelLink, unlink, allow, decline, stopSession, keepSharing,
    openSettings() { try { native.openAccessibilitySettings() } catch { /* no settings */ } },
  }
}
