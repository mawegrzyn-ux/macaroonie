// Remote support's logic (remote/agent.js) with a pretend clock, server,
// WebSocket and Android: linking by a code, the live link, asking first,
// pictures one at a time, input played, and every way a session ends.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRemoteAgent, base64ToBytes, typedChar, LINK_KEY, ASK_SECS } from '../remote/agent.js'

function clock() {
  let t = 1_000_000
  let id = 0
  const due = new Map()
  return {
    now: () => t,
    timers: {
      set: (fn, ms) => { const k = ++id; due.set(k, { at: t + ms, fn }); return k },
      clear: k => { due.delete(k) },
    },
    async tick(ms) {
      const end = t + ms
      for (;;) {
        await flush()
        const next = [...due.entries()].sort((a, b) => a[1].at - b[1].at)[0]
        if (!next || next[1].at > end) break
        t = next[1].at
        due.delete(next[0])
        next[1].fn()
      }
      t = end
      await flush()
    },
  }
}
const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve() }

class FakeSocket {
  static last = null
  constructor(url) {
    this.url = url
    this.readyState = 1
    this.sent = []
    FakeSocket.last = this
  }
  send(d) { this.sent.push(typeof d === 'string' ? JSON.parse(d) : { binary: new Uint8Array(d) }) }
  close() { this.readyState = 3 }
  hear(m) { this.onmessage?.({ data: JSON.stringify(m) }) }
  drop(code = 1006) { this.readyState = 3; this.onclose?.({ code }) }
  of(type) { return this.sent.filter(m => m.type === type) }
}

function fakeNative() {
  const n = {
    st: { sharing: false, control: true, os: 'Android 14', model: 'Lenovo Tab' },
    calls: [], grant: true, version: 0,
    status: () => ({ ...n.st }),
    requestCapture: async () => { n.calls.push(['requestCapture']); if (n.grant) n.st.sharing = true; return n.grant },
    stopCapture: () => { n.calls.push(['stopCapture']); n.st.sharing = false },
    frame: async (w, q, since) => {
      n.calls.push(['frame', w, q, since])
      if (!n.st.sharing || since === n.version) return null
      return { data: Buffer.from([0xff, 0xd8, n.version, 0xff, 0xd9]).toString('base64'), w: 1280, h: 800, version: n.version }
    },
    gesture: (p, d) => n.calls.push(['gesture', p, d]),
    nav: a => n.calls.push(['nav', a]),
    typeText: t => n.calls.push(['typeText', t]),
    key: k => n.calls.push(['key', k]),
    openAccessibilitySettings: () => n.calls.push(['settings']),
  }
  return n
}

function storage(init = {}) {
  const m = new Map(Object.entries(init))
  return { getItem: async k => m.get(k) ?? null, setItem: async (k, v) => { m.set(k, v) }, removeItem: async k => { m.delete(k) }, m }
}

const LINK = { agent_id: '7d3c0f2e-5b1a-4c9d-8e6f-1a2b3c4d5e6f', secret: 's'.repeat(43), name: 'Bar tablet', venue_name: 'Ware', tenant_name: 'Thai House' }

async function online(extra = {}) {
  const c = clock()
  const n = fakeNative()
  const st = storage({ [LINK_KEY]: JSON.stringify(LINK) })
  const agent = createRemoteAgent({ api: 'https://pos.macaroonie.com/', storage: st, native: n, WebSocketImpl: FakeSocket, now: c.now, timers: c.timers, appVersion: '1.4.0', ...extra })
  await agent.start()
  const ws = FakeSocket.last
  ws.hear({ type: 'connected', consent: 'ask', name: 'Bar tablet' })
  await c.tick(0)
  return { c, n, st, agent, ws }
}

test('base64 and typed characters', () => {
  assert.deepEqual([...base64ToBytes(Buffer.from([1, 2, 3, 4, 5]).toString('base64'))], [1, 2, 3, 4, 5])
  assert.deepEqual([...base64ToBytes(Buffer.from([255, 216]).toString('base64'))], [255, 216])
  const big = Buffer.from(Array.from({ length: 1000 }, (_, i) => i % 256))
  assert.ok(Buffer.from(base64ToBytes(big.toString('base64'))).equals(big))
  assert.equal(typedChar({ key: 'a' }), 'a')
  assert.equal(typedChar({ key: 'a', ctrl: true }), null)
  assert.equal(typedChar({ key: 'Enter' }), null)
})

test('linked by a code, then the live link says hello', async () => {
  const c = clock()
  const n = fakeNative()
  const st = storage()
  let polls = 0
  const fetchImpl = async (url, opt = {}) => {
    if (url.endsWith('/remote-api/pairings') && opt.method === 'POST') {
      const body = JSON.parse(opt.body)
      assert.equal(body.platform, 'android')
      assert.equal(body.device.model, 'Lenovo Tab')
      return { status: 201, json: async () => ({ id: 'p1', code: 'ABC-123', secret: 'pair-secret-pair-secret', expires_at: 'x' }) }
    }
    assert.equal(opt.headers.authorization, 'Pairing pair-secret-pair-secret')
    polls++
    return { status: 200, json: async () => (polls < 2 ? { status: 'waiting' } : { status: 'linked', agent_id: LINK.agent_id, name: 'Bar tablet', venue_name: 'Ware', tenant_name: 'Thai House' }) }
  }
  const agent = createRemoteAgent({ api: 'https://pos.macaroonie.com', storage: st, native: n, WebSocketImpl: FakeSocket, fetchImpl, now: c.now, timers: c.timers, appVersion: '1.4.0' })
  await agent.start()
  assert.equal(agent.state.link, null)
  FakeSocket.last = null
  agent.link()
  await c.tick(0)
  assert.equal(agent.state.code.code, 'ABC-123', 'shows the code')
  await c.tick(3000)
  assert.equal(agent.state.link, null, 'waiting')
  await c.tick(3000)
  assert.equal(agent.state.link.name, 'Bar tablet', 'linked')
  assert.equal(JSON.parse(st.m.get(LINK_KEY)).secret, 'pair-secret-pair-secret', 'kept on the tablet')
  const ws = FakeSocket.last
  assert.ok(ws.url.startsWith('wss://pos.macaroonie.com/ws?remote_agent=' + LINK.agent_id + '&secret='))
  ws.hear({ type: 'connected', consent: 'unattended' })
  await c.tick(0)
  assert.equal(agent.state.conn, 'online')
  assert.equal(agent.state.consent, 'unattended')
  const hello = ws.of('hello')[0]
  assert.equal(hello.info.os, 'Android 14')
  assert.equal(hello.info.app_version, '1.4.0')
  assert.deepEqual(ws.of('status')[0], { type: 'status', control: true, sharing: false })
  agent.stop()
})

test('asking first: allowed, Android asked to share, pictures one at a time, input played, stopped at the tablet', async () => {
  const { c, n, agent, ws } = await online()
  ws.hear({ type: 'session.request', session_id: 's1', by: 'Sam Support', group: 'Thai House', view_only: false, ask: true })
  await c.tick(0)
  assert.equal(agent.state.asking.by, 'Sam Support', 'the question shows')
  assert.equal(ws.of('session.accept').length, 0, 'nothing until allowed')
  await agent.allow()
  await c.tick(0)
  assert.equal(agent.state.asking, null)
  assert.deepEqual(ws.of('session.accept'), [{ type: 'session.accept', session_id: 's1' }])
  assert.ok(n.calls.some(x => x[0] === 'requestCapture'), 'Android asked to share the screen')
  await c.tick(50)
  const frames = ws.sent.filter(m => m.binary)
  assert.equal(frames.length, 1, 'the first picture')
  assert.deepEqual([...frames[0].binary.slice(0, 2)], [0xff, 0xd8])
  assert.deepEqual(ws.of('screen')[0], { type: 'screen', session_id: 's1', w: 1280, h: 800, index: 0, screens: [{ w: 1280, h: 800, primary: true }] })
  // The screen changes, but the viewer hasn't drawn the last picture yet.
  n.version = 1
  await c.tick(1000)
  assert.equal(ws.sent.filter(m => m.binary).length, 1, 'waits for the viewer')
  ws.hear({ type: 'ack', session_id: 's1' })
  await c.tick(200)
  assert.equal(ws.sent.filter(m => m.binary).length, 2, 'the next picture after the ack')
  // Nothing changed: nothing sent, even after an ack.
  ws.hear({ type: 'ack', session_id: 's1' })
  await c.tick(2000)
  assert.equal(ws.sent.filter(m => m.binary).length, 2, 'an unchanged screen isn\'t sent again')
  ws.hear({ type: 'quality', session_id: 's1', value: 'low' })
  n.version = 2
  await c.tick(500)
  assert.equal(n.calls.filter(x => x[0] === 'frame').at(-1)[1], 960, 'smaller pictures when asked')

  ws.hear({ type: 'input', session_id: 's1', e: { kind: 'gesture', type: 'tap', x: 0.5, y: 0.25 } })
  ws.hear({ type: 'input', session_id: 's1', e: { kind: 'gesture', type: 'press', x: 0.1, y: 0.1, duration: 800 } })
  ws.hear({ type: 'input', session_id: 's1', e: { kind: 'gesture', type: 'swipe', points: [{ x: 0.5, y: 0.8 }, { x: 0.5, y: 0.2 }], duration: 300 } })
  ws.hear({ type: 'input', session_id: 's1', e: { kind: 'nav', action: 'back' } })
  ws.hear({ type: 'input', session_id: 's1', e: { kind: 'text', text: 'Hello' } })
  ws.hear({ type: 'input', session_id: 's1', e: { kind: 'key', action: 'down', key: 'x' } })
  ws.hear({ type: 'input', session_id: 's1', e: { kind: 'key', action: 'up', key: 'x' } })
  ws.hear({ type: 'input', session_id: 's1', e: { kind: 'key', action: 'down', key: 'Backspace' } })
  ws.hear({ type: 'input', session_id: 'other', e: { kind: 'nav', action: 'home' } })
  const played = n.calls.filter(x => ['gesture', 'nav', 'typeText', 'key'].includes(x[0]))
  assert.deepEqual(played, [
    ['gesture', [{ x: 0.5, y: 0.25 }], 50],
    ['gesture', [{ x: 0.1, y: 0.1 }], 800],
    ['gesture', [{ x: 0.5, y: 0.8 }, { x: 0.5, y: 0.2 }], 300],
    ['nav', 'back'],
    ['typeText', 'Hello'],
    ['typeText', 'x'],
    ['key', 'Backspace'],
  ], 'played as sent; another session\'s input ignored')

  agent.stopSession()
  await c.tick(0)
  assert.deepEqual(ws.of('session.end'), [{ type: 'session.end', session_id: 's1' }])
  assert.equal(agent.state.session, null)
  assert.ok(n.calls.some(x => x[0] === 'stopCapture'), 'sharing stops with the session')
  const before = ws.sent.filter(m => m.binary).length
  n.version = 9
  await c.tick(2000)
  assert.equal(ws.sent.filter(m => m.binary).length, before, 'no pictures after it ended')
  agent.stop()
})

test('not allowed, nobody answers, view only, and connecting without asking', async () => {
  const { c, n, agent, ws } = await online()
  ws.hear({ type: 'session.request', session_id: 's1', by: 'Sam', ask: true })
  agent.decline()
  assert.deepEqual(ws.of('session.decline'), [{ type: 'session.decline', session_id: 's1' }])

  ws.hear({ type: 'session.request', session_id: 's2', by: 'Sam', ask: true })
  await c.tick(ASK_SECS * 1000 - 100)
  assert.ok(agent.state.asking, 'still asking')
  await c.tick(200)
  assert.equal(agent.state.asking, null, 'closes by itself')
  assert.equal(ws.of('session.decline').at(-1).session_id, 's2')

  // The session ended in Store tech while asking: the question goes.
  ws.hear({ type: 'session.request', session_id: 's3', by: 'Sam', ask: true })
  ws.hear({ type: 'session.end', session_id: 's3', reason: 'viewer' })
  assert.equal(agent.state.asking, null)

  // View only: pictures, no input.
  ws.hear({ type: 'session.request', session_id: 's4', by: 'Sam', ask: false, view_only: true })
  await c.tick(100)
  assert.equal(ws.of('session.accept').at(-1).session_id, 's4', 'no question when Store tech says not to ask')
  ws.hear({ type: 'input', session_id: 's4', e: { kind: 'nav', action: 'home' } })
  assert.ok(!n.calls.some(x => x[0] === 'nav'), 'view only plays nothing')
  ws.hear({ type: 'session.end', session_id: 's4', reason: 'viewer' })
  await c.tick(0)
  assert.equal(agent.state.session, null)

  // Android's Start now refused: the session goes on, and Store tech hears sharing is off.
  n.grant = false
  ws.hear({ type: 'session.request', session_id: 's5', by: 'Sam', ask: false })
  await c.tick(100)
  assert.equal(agent.state.session.id, 's5')
  assert.match(agent.state.error, /Screen sharing wasn't started/)
  assert.equal(ws.of('status').at(-1).sharing, false)
  agent.stop()
})

test('keeping sharing on, the status sent when control changes, removed, and a dropped link', async () => {
  const { c, n, st, agent, ws } = await online()
  await agent.keepSharing(true)
  assert.equal(agent.state.keepSharing, true)
  ws.hear({ type: 'session.request', session_id: 's1', by: 'Sam', ask: false })
  await c.tick(100)
  assert.equal(n.calls.filter(x => x[0] === 'requestCapture').length, 1, 'already shared: not asked again')
  ws.hear({ type: 'session.end', session_id: 's1' })
  await c.tick(0)
  assert.ok(!n.calls.some(x => x[0] === 'stopCapture'), 'kept on between sessions')

  // Control switched off in Android's settings: Store tech hears within seconds.
  n.st.control = false
  await c.tick(5000)
  assert.deepEqual(ws.of('status').at(-1), { type: 'status', control: false, sharing: true })

  // A link that drops comes back, a little later each time.
  ws.drop(1006)
  assert.equal(agent.state.conn, 'off')
  await c.tick(2000)
  const ws2 = FakeSocket.last
  assert.notEqual(ws2, ws, 'connects again')
  ws2.hear({ type: 'connected', consent: 'ask' })
  await c.tick(0)
  assert.equal(agent.state.conn, 'online')

  // Removed in Store tech: the link is forgotten.
  ws2.drop(4004)
  await c.tick(0)
  assert.equal(agent.state.link, null)
  assert.equal(st.m.has(LINK_KEY), false)
  await c.tick(60_000)
  assert.equal(FakeSocket.last, ws2, 'and it doesn\'t try again')
  agent.stop()
})

test('unlinking tells the API, and a quiet link is closed and opened again', async () => {
  const calls = []
  const fetchImpl = async (url, opt) => { calls.push([url, opt.headers?.authorization]); return { status: 200, json: async () => ({}) } }
  const { c, agent, ws } = await online({ fetchImpl })
  // No message for a minute: the link is dropped and opened again.
  await c.tick(25_000 * 3)
  assert.ok(ws.of('ping').length >= 2, 'pings')
  assert.equal(ws.readyState, 3, 'closed after a minute without a word')
  await agent.unlink()
  assert.deepEqual(calls, [['https://pos.macaroonie.com/remote-api/disconnect', 'Remote ' + LINK.agent_id + '.' + LINK.secret]])
  assert.equal(agent.state.link, null)
  agent.stop()
})
