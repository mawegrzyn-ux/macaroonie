// shared/pos/deviceLink.js
//
// A till's, kitchen screen's or kiosk's connection to the cloud: the live
// link (a WebSocket), its heartbeat, and what happens when something doesn't
// get through. The one implementation for all three (pos/src/lib/store.js,
// pos/src/kitchen/store.js, pos/src/kiosk/store.js), with no browser of its
// own: the caller gives the socket's address and how to ask the server.
//
// The live link brings changes as they happen, and its heartbeat notices a
// lost connection within seconds: a router that loses the internet leaves the
// link hanging rather than closing it. When the link drops, misses its
// heartbeat, or a request gets no reply (trouble()), the device tries the
// server twice more, quickly; only when neither try gets through is it down,
// and then it tries every few seconds until the server answers again.
//
//   up        the server answers
//   checking  something didn't get through: the two quick tries (still online)
//   down      neither got through: offline
//
// Any request the server answers says so with ok(), whoever made it: from
// down that is the way back (onBack: send what waits, ask for changes).

export const QUICK_TRIES_MS = [1000, 2000]   // the wait before each of the two quick tries
export const CHECK_EVERY_MS = 5000           // while down
export const TRY_TIMEOUT_MS = 4000           // what the caller's reach() should give a try
export const HEARTBEAT_MS = 15000
export const HEARTBEAT_WAIT_MS = 6000
const SOCKET_RETRY_MS = 1000
const SOCKET_RETRY_MAX_MS = 30000

/**
 * opts:
 *   reach()          -> Promise<boolean>: ask the server now (TRY_TIMEOUT_MS); must not throw
 *   socketUrl()      -> the live link's address, or null (not paired)
 *   onLink(link)     the state changed: 'up' | 'checking' | 'down'
 *   onBack()         up again after being down
 *   onSocket(state)  the live link: 'connecting' | 'open' | 'closed'
 *   onOpen()         the live link opened (each time: changes may have been missed)
 *   onMessage(m)     a message on it (not the heartbeat's own)
 *   openSocket(url), setTimer, clearTimer   the browser's, or a test's
 */
export function createDeviceLink({
  reach, socketUrl, onLink = () => {}, onBack = () => {}, onSocket = () => {}, onOpen = () => {}, onMessage = () => {},
  openSocket = url => new WebSocket(url),
  setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = t => clearTimeout(t),
}) {
  let link = 'up'
  let started = false
  let socket = null
  let checkTimer = null
  let socketTimer = null
  let socketRetry = SOCKET_RETRY_MS
  let beat = null        // the next ping
  let beatWait = null    // waiting for its answer

  function set(next) {
    if (link === next) return
    link = next
    onLink(next)
  }

  /** The server answered: up (straight back when it was down). */
  function ok() {
    const was = link
    if (!started) return set('up')
    clearTimer(checkTimer)
    checkTimer = null
    set('up')
    if (was === 'down') {
      clearTimer(socketTimer)
      socketTimer = null
      socketRetry = SOCKET_RETRY_MS
      // A live link still opening was started while nothing got through, and
      // may hang for a minute yet: a new one instead.
      if (socket && socket.readyState === 0) { const ws = socket; socket = null; letGo(ws) }
      onBack()
    }
    if (!socket && !socketTimer) connect()
  }

  /** Something got no reply: two quick tries before it counts as down. */
  function trouble() {
    // Before the start nothing checks again: down until something answers.
    if (!started) return set('down')
    if (link !== 'up') return
    set('checking')
    quickTry(0)
  }

  function quickTry(n) {
    clearTimer(checkTimer)
    checkTimer = setTimer(async () => {
      const there = await reach()
      if (!started || link !== 'checking') return
      if (there) return ok()
      if (n + 1 < QUICK_TRIES_MS.length) return quickTry(n + 1)
      set('down')
      keepChecking(CHECK_EVERY_MS)
    }, QUICK_TRIES_MS[n])
  }

  function keepChecking(ms) {
    clearTimer(checkTimer)
    checkTimer = setTimer(async () => {
      const there = await reach()
      if (!started || link !== 'down') return
      if (there) ok()
      else keepChecking(CHECK_EVERY_MS)
    }, ms)
  }

  function connect() {
    const url = socketUrl()
    if (!url || socket || !started) return
    clearTimer(socketTimer)
    socketTimer = null
    let ws
    try { ws = openSocket(url) } catch { return dropped() }
    socket = ws
    onSocket('connecting')
    ws.onopen = () => { if (socket !== ws) return; socketRetry = SOCKET_RETRY_MS; onSocket('open'); onOpen() }
    ws.onmessage = msg => {
      if (socket !== ws) return
      heard()
      let m
      try { m = JSON.parse(msg.data) } catch { return }
      if (!m || m.type === 'pong') return
      if (m.type === 'connected') { if (m.heartbeat) startHeartbeat(ws); return }
      onMessage(m)
    }
    ws.onclose = () => { if (socket === ws) { socket = null; dropped() } }
    ws.onerror = () => { try { ws.close() } catch { /* ignore */ } }
  }

  // The live link closed (or failed to open, or stopped answering): try the
  // server, and open the link again later (straight away once the server
  // answers after being down: ok()).
  function dropped() {
    stopHeartbeat()
    onSocket('closed')
    if (!started) return
    trouble()
    if (link === 'down' || socketTimer) return
    socketTimer = setTimer(() => { socketTimer = null; connect() }, socketRetry)
    socketRetry = Math.min(socketRetry * 2, SOCKET_RETRY_MAX_MS)
  }

  function letGo(ws) {
    ws.onopen = ws.onclose = ws.onmessage = ws.onerror = null
    try { ws.close() } catch { /* ignore */ }
  }

  // Only once the server said it answers pings (its 'connected' message), so
  // a server without them never looks like a dead link.
  function startHeartbeat(ws) {
    stopHeartbeat()
    const next = () => {
      beat = setTimer(() => {
        if (socket !== ws) return
        next()
        if (ws.readyState !== 1) return
        try { ws.send('{"type":"ping"}') } catch { return }
        if (beatWait) return
        beatWait = setTimer(() => {
          beatWait = null
          if (socket !== ws) return
          // No answer: drop the link without waiting for it to close (a
          // hanging link may take minutes to report it has gone).
          socket = null
          letGo(ws)
          dropped()
        }, HEARTBEAT_WAIT_MS)
      }, HEARTBEAT_MS)
    }
    next()
  }

  function heard() { clearTimer(beatWait); beatWait = null }
  function stopHeartbeat() { clearTimer(beat); beat = null; heard() }

  return {
    start() {
      if (started) return
      started = true
      if (link === 'down') keepChecking(CHECK_EVERY_MS)
      connect()
    },
    stop() {
      started = false
      for (const t of [checkTimer, socketTimer]) clearTimer(t)
      checkTimer = socketTimer = null
      socketRetry = SOCKET_RETRY_MS
      stopHeartbeat()
      const ws = socket
      socket = null
      if (ws) { letGo(ws); onSocket('closed') }
    },
    ok,
    trouble,
    /** The browser says the network is back: ask now while down. Whether it did (else the caller asks for changes). */
    checkNow() {
      if (!started || link !== 'down') return false
      keepChecking(0)
      return true
    },
    get link() { return link },
  }
}
