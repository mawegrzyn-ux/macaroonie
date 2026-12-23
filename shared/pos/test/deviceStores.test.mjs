// The till's and the kitchen screen's own stores (pos/src/lib/store.js,
// pos/src/kitchen/store.js), loaded as they are and run against a stand-in
// server: what they send leaves the device's list, a sync follows, and the
// connection's state is what the screens are told. (23 Dec 2026: a name used
// twice in the kitchen store's flush() threw after every tap that got
// through, and no test loaded it.)
// No bundler: '@shared' and React are resolved here, the browser is a few
// globals, and with no IndexedDB lib/idb.js keeps its list in memory.
// Run: node --test shared/pos/test

import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { pathToFileURL, fileURLToPath } from 'node:url'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..')
const REACT = 'data:text/javascript,export const useSyncExternalStore = (s, get) => get()'
registerHooks({
  resolve(spec, ctx, next) {
    if (spec.startsWith('@shared/')) return next(pathToFileURL(path.join(ROOT, 'shared', spec.slice(8))).href, ctx)
    return spec === 'react' ? { url: REACT, shortCircuit: true } : next(spec, ctx)
  },
})

const memory = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) } }
const events = () => ({ addEventListener() {}, removeEventListener() {} })
const set = (k, value) => Object.defineProperty(globalThis, k, { value, configurable: true, writable: true })
set('localStorage', memory())
set('sessionStorage', memory())
set('location', { protocol: 'https:', host: 'pos.example.test', hostname: 'pos.example.test', origin: 'https://pos.example.test', hash: '', search: '', pathname: '/', reload() {} })
set('window', { ...events(), location: globalThis.location, screen: {} })
set('document', { ...events(), hidden: false })
set('navigator', { onLine: true, userAgent: 'test' })
set('WebSocket', class { constructor() { this.readyState = 0 } send() {} close() {} })

// ── The server ──
const net = { up: true, calls: [], seq: 1, orders: {}, checks: {} }
set('fetch', async (url, { method, body }) => {
  const p = String(url).split('?')[0]
  net.calls.push(method + ' ' + p)
  if (!net.up) throw new TypeError('fetch failed')
  const sent = body ? JSON.parse(body) : null
  const reply = p === '/pos-api/events'
    ? { results: sent.events.map(e => ({ id: e.id, ok: true, seq: ++net.seq })), checks: [], kitchen: [], seq: net.seq }
    : p === '/pos-api/config' ? { ...net.config, unchanged: undefined }
      : p === '/pos-api/kitchen/sync' ? { seq: net.seq, orders: [], reset: false, source: 'cloud', flow: net.flow, server_time: new Date().toISOString() }
        : p === '/pos-api/sync' ? { seq: net.seq, checks: [], reset: false, source: 'cloud', day: null, presence: [] } : {}
  return { ok: true, status: 200, statusText: 'OK', text: async () => JSON.stringify(reply) }
})
const until = async (fn, ms = 3000) => { const end = Date.now() + ms; while (!fn() && Date.now() < end) await new Promise(r => setTimeout(r, 20)); return fn() }
const VENUE = '00000000-0000-4000-8000-000000000001'
after(() => setTimeout(() => process.exit(process.exitCode || 0), 50))

test('kitchen screen: a tap that got through leaves the device\'s list, the screen syncs, and it is online', async () => {
  const idb = await import(pathToFileURL(path.join(ROOT, 'pos/src/lib/idb.js')).href)
  const store = await import(pathToFileURL(path.join(ROOT, 'pos/src/kitchen/store.js')).href)
  const F1 = '00000000-0000-4000-8000-0000000000f1', F2 = '00000000-0000-4000-8000-0000000000f2'
  net.flow = { id: F1, switched_at: null, switched_by: null }
  net.config = {
    version: 'v1', kind: 'kds', venue: { timezone: 'Europe/London' }, device: { settings: {} }, stations: [], order_types: [],
    flows: [{ id: F1, name: 'Day', ready: true }, { id: F2, name: 'Night', ready: true }], flow_in_use: F1,
  }
  const warned = []
  const warn = console.warn
  console.warn = (...a) => warned.push(a.map(String).join(' '))
  try {
    await store.bootKitchen({ id: '00000000-0000-4000-8000-0000000000d1', secret: 's', venue_id: VENUE, kind: 'kds' })
    await until(() => store.getState().lastSync)
    net.calls.length = 0
    net.flow = { id: F2, switched_at: new Date().toISOString(), switched_by: 'Kitchen' }
    assert.equal(store.switchFlow(F2).ok, true)
    assert.equal(store.getState().outbox.length, 1)
    assert.ok(await until(() => net.calls.includes('GET /pos-api/kitchen/sync')), 'a sync follows: ' + net.calls)
    await until(() => store.flowNow().id === F2)
    assert.equal(store.flowNow().id, F2, 'the screen shows the new flow at once')
    assert.equal(store.getState().outbox.length, 0)
    assert.deepEqual(await idb.get('kds_outbox'), [], 'and off the device\'s own copy')
    assert.deepEqual(warned, [])
    // The connection goes: checking first (still online), then offline; back, it says so.
    net.up = false
    await store.pull()
    assert.deepEqual([store.getState().link, store.getState().online], ['checking', true])
    assert.ok(await until(() => store.getState().link === 'down', 5000))
    assert.equal(store.getState().online, false)
    net.up = true
    await store.pull()
    assert.deepEqual([store.getState().link, store.getState().online], ['up', true])
  } finally {
    console.warn = warn
  }
})

test('till: a dead connection is tried a few times, not hammered, while something waits to be sent', async () => {
  const store = await import(pathToFileURL(path.join(ROOT, 'pos/src/lib/store.js')).href)
  const idb = await import(pathToFileURL(path.join(ROOT, 'pos/src/lib/idb.js')).href)
  const { ulid } = await import('../ids.js')
  const STAFF = '00000000-0000-4000-8000-0000000000a1', ROLE_PIN = '4826'
  const { hashPin } = await import('../pin.js')
  net.config = {
    version: 't1', kind: 'terminal', venue: { id: VENUE, timezone: 'Europe/London' }, device: { kind: 'terminal', short_code: 'T1', settings: {} }, pin_salt: 'salt',
    staff: [{ id: STAFF, name: 'Anna', permissions: { open_drawer: true }, pin_hash: await hashPin(ROLE_PIN, 'salt') }], settings: {}, card_machine: { id: 'x' },
  }
  await idb.set('device', { id: '00000000-0000-4000-8000-0000000000d2', secret: 's', venue_id: VENUE, kind: 'terminal' })
  await store.boot()
  assert.equal((await store.signIn(ROLE_PIN)).ok, true)
  await until(() => store.getState().lastSync)
  net.up = false
  net.calls.length = 0
  const check = { id: ulid() }
  store.dispatch('check.opened', { mode: 'counter' }, { check_id: check.id })
  assert.equal(store.getState().outbox.length, 1)
  // Taking a card sends the check first, and waits for it.
  const r = await store.cardStart(check, 100)
  assert.equal(r.ok, false)
  assert.equal(store.getState().link, 'down')
  assert.ok(net.calls.length < 14, net.calls.length + ' requests in the seconds it took to be sure')
  net.up = true
  assert.ok(await until(() => store.getState().outbox.length === 0, 7000), 'sent by itself once it is back')
  assert.equal(store.getState().online, true)
})
