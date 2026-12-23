// A till's, kitchen screen's or kiosk's connection (shared/pos/deviceLink.js)
// on a clock of the test's own, with a stand-in socket and server: a lost
// connection noticed in seconds with nothing being sent, one failed request
// not counted as offline, and the way back.
// Run: node --test shared/pos/test

import test from 'node:test'
import assert from 'node:assert/strict'
import { createDeviceLink, HEARTBEAT_MS, HEARTBEAT_WAIT_MS, QUICK_TRIES_MS, CHECK_EVERY_MS } from '../deviceLink.js'

/** A clock, a server (net: 'up' | 'hangs' | 'off') and the sockets opened to it. */
function rig(opts = {}) {
  const r = { now: 0, net: 'up', reaches: 0, links: [], sockets: [], back: 0, opened: 0, got: [], sock: [], heartbeat: true }
  let timers = []
  const settle = async () => { for (let i = 0; i < 6; i++) await Promise.resolve() }
  class Sock {
    constructor() {
      this.readyState = 0
      this.sent = []
      r.sockets.push(this)
      r.after(20, () => {
        if (this.readyState === 3) return
        // Dropped packets: it stays opening. No network at all: refused at once.
        if (r.net === 'hangs') return
        if (r.net !== 'up') { this.readyState = 3; this.onclose?.(); return }
        this.readyState = 1
        this.onopen?.()
        this.onmessage?.({ data: JSON.stringify({ type: 'connected', heartbeat: r.heartbeat }) })
      })
    }
    send(x) { this.sent.push(x); if (r.net === 'up') r.after(10, () => this.onmessage?.({ data: '{"type":"pong"}' })) }
    close() { this.readyState = 3 }
    /** Closed by the server (a deploy). */
    drop() { this.readyState = 3; this.onclose?.() }
    push(m) { this.onmessage?.({ data: JSON.stringify(m) }) }
  }
  r.after = (ms, fn) => { const t = { at: r.now + ms, fn }; timers.push(t); return t }
  r.run = async ms => {
    const end = r.now + ms
    await settle()
    for (;;) {
      const next = timers.filter(t => t.at <= end).sort((a, b) => a.at - b.at)[0]
      if (!next) break
      timers = timers.filter(t => t !== next)
      r.now = Math.max(r.now, next.at)
      next.fn()
      await settle()
    }
    r.now = end
  }
  r.pending = () => timers.length
  r.link = createDeviceLink({
    reach: async () => { r.reaches++; return r.net === 'up' },
    socketUrl: () => 'ws://x', openSocket: () => new Sock(),
    onLink: l => r.links.push([r.now, l]), onBack: () => { r.back++ }, onOpen: () => { r.opened++ },
    onSocket: s => r.sock.push(s), onMessage: m => r.got.push(m.type),
    setTimer: (fn, ms) => r.after(ms, fn), clearTimer: t => { timers = timers.filter(x => x !== t) },
    ...opts,
  })
  return r
}
const names = r => r.links.map(x => x[1])

test('the internet goes with nothing being sent: offline within half a minute, by the heartbeat; back within seconds of its return', async () => {
  const r = rig()
  r.link.start()
  await r.run(1000)
  assert.deepEqual(r.sock, ['connecting', 'open'])
  await r.run(60_000)
  assert.deepEqual(r.links, [], 'nothing to report while it works')
  assert.ok(r.sockets[0].sent.length >= 3)
  // The router stays up: the link hangs, nothing closes it.
  r.net = 'hangs'
  const lost = r.now
  await r.run(HEARTBEAT_MS + HEARTBEAT_WAIT_MS + QUICK_TRIES_MS[0] + QUICK_TRIES_MS[1] + 100)
  assert.deepEqual(names(r), ['checking', 'down'])
  assert.ok(r.links[1][0] - lost <= 25_000, 'took ' + (r.links[1][0] - lost) + ' ms')
  assert.equal(r.sock.at(-1), 'connecting', 'a new live link is opening, and hangs too')
  await r.run(30_000)
  assert.deepEqual(names(r), ['checking', 'down'])
  r.net = 'up'
  const back = r.now
  await r.run(CHECK_EVERY_MS + 100)
  assert.equal(names(r).at(-1), 'up')
  assert.ok(r.links.at(-1)[0] - back <= CHECK_EVERY_MS)
  assert.equal(r.back, 1, 'send what waits')
  assert.equal(r.opened, 2, 'the live link is open again at once, not stuck behind the one that was opening')
  assert.equal(r.sock.at(-1), 'open')
})

test('one request lost: two quick tries, never offline', async () => {
  const r = rig()
  r.link.start()
  await r.run(100)
  r.link.trouble()
  assert.equal(r.link.link, 'checking')
  r.link.trouble()
  await r.run(5000)
  assert.deepEqual(names(r), ['checking', 'up'])
  assert.equal(r.reaches, 1)
  assert.equal(r.back, 0, 'it never went down')
  // Another request answered while it checks is enough.
  r.link.trouble()
  r.link.ok()
  await r.run(5000)
  assert.equal(r.reaches, 1)
})

test('a deploy: the server closes the live link and answers: no offline, the link opens again within a second or two', async () => {
  const r = rig()
  r.link.start()
  await r.run(500)
  r.sockets[0].drop()
  await r.run(1500)
  assert.deepEqual(names(r), ['checking', 'up'])
  assert.equal(r.sockets.length, 2)
  assert.equal(r.sock.at(-1), 'open')
  assert.equal(r.opened, 2)
})

test('messages reach the device, not the heartbeat\'s; a server without a heartbeat never looks dead', async () => {
  const r = rig()
  r.heartbeat = false
  r.link.start()
  await r.run(100)
  r.sockets[0].push({ type: 'pos.seq' })
  r.sockets[0].push({ type: 'pong' })
  r.sockets[0].onmessage({ data: 'not json' })
  assert.deepEqual(r.got, ['pos.seq'])
  await r.run(120_000)
  assert.equal(r.sockets[0].sent.length, 0)
  assert.deepEqual(r.links, [])
})

test('started with no connection: down from the start, checked until it is back; the browser saying it is back asks at once', async () => {
  const r = rig()
  r.net = 'off'
  r.link.trouble()
  assert.deepEqual(names(r), ['down'], 'the first request failed before the start')
  assert.equal(r.link.checkNow(), false, 'not started')
  r.link.start()
  await r.run(20_000)
  assert.equal(r.link.link, 'down')
  assert.ok(r.reaches >= 3 && r.reaches <= 4)
  r.net = 'up'
  assert.equal(r.link.checkNow(), true)
  await r.run(100)
  assert.equal(r.link.link, 'up')
  assert.equal(r.link.checkNow(), false, 'nothing to check')
  assert.equal(r.back, 1)
})

test('stopped: the link closes, no timer is left, a late answer changes nothing, and it can start again', async () => {
  const r = rig()
  r.link.start()
  await r.run(500)
  r.link.trouble()
  r.link.stop()
  assert.equal(r.sock.at(-1), 'closed')
  assert.equal(r.pending(), 0)
  await r.run(60_000)
  assert.equal(r.sockets.length, 1)
  r.link.ok()
  r.link.start()
  await r.run(500)
  assert.equal(r.sockets.length, 2)
  assert.equal(r.sock.at(-1), 'open')
})

test('no address (not paired), or a socket the browser refuses to make: nothing thrown', async () => {
  const none = rig({ socketUrl: () => null })
  none.link.start()
  await none.run(5000)
  assert.equal(none.sockets.length, 0)
  const bad = rig({ openSocket: () => { throw new Error('blocked') } })
  bad.link.start()
  await bad.run(5000)
  assert.equal(bad.link.link, 'up', 'the server itself still answers')
})
