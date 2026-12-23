// The API's own start and stop under PM2 (outstanding 283, 18 Dec 2026).
// PM2 reloads a worker (every deploy, and a worker over max_memory_restart)
// by starting the new one, waiting for its process.send('ready') (wait_ready
// in ecosystem.config.cjs), then sending the old one SIGINT and SIGKILL
// kill_timeout later. So the server must say ready only once it listens, and
// on SIGINT close every WebSocket with 1012 (service restart: devices
// reconnect at once, to the other worker) and exit by itself, well inside
// kill_timeout. Before this, an open socket held app.close() until the kill.
//
// Runs the real server (src/server.js with the test login) as a child process
// on a port of its own, against the test database and Redis of the run.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import net from 'node:net'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'
import WebSocket from 'ws'
import { as, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'

// The server's own limit is 8 s (SHUTDOWN_MS in server.js) and PM2's
// kill_timeout 12 s; a clean stop with nothing running takes well under this.
const STOP_WITHIN_MS = 6000

let ids, venueId, port, child
let readyAt = null               // when the server said 'ready'
let healthAtReady = null         // what /api/health answered at that moment
let exited = null                // { code, signal, at }
let stderr = ''

const sleep = ms => new Promise(r => setTimeout(r, ms))

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer()
    s.once('error', reject)
    s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)) })
  })
}

async function health() {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(2000) })
    return r.status
  } catch {
    return null
  }
}

/** A socket that completes the WebSocket handshake and then never answers
 *  anything, as a device whose network went away does: the server's close
 *  frame is never answered. */
function silentSocket(path) {
  return new Promise((resolve, reject) => {
    const s = net.connect(port, '127.0.0.1')
    const key = crypto.randomBytes(16).toString('base64')
    let buf = Buffer.alloc(0)
    const state = { socket: s, closedAt: null, data: () => buf }
    s.on('connect', () => s.write(
      `GET ${path} HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n` +
      `Sec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`))
    s.on('data', d => {
      buf = Buffer.concat([buf, d])
      if (buf.includes('"connected"')) resolve(state)
    })
    s.on('close', () => { state.closedAt = Date.now() })
    s.on('error', () => {})
    setTimeout(() => reject(new Error('the silent socket never connected')), 10000)
  })
}

/** The close code in a server's close frame (unmasked: 0x88, length, code). */
function closeCode(buf) {
  const i = buf.lastIndexOf(0x88)
  return i >= 0 && buf.length >= i + 4 ? buf.readUInt16BE(i + 2) : null
}

before(async () => {
  ids = await resetAndSeed()
  venueId = (await ok(as(A.owner, ids.a).post('/api/venues', { name: 'Zsd Shutdown', slug: 'zsd-shutdown', timezone: 'Europe/London' }), 'venue')).id
  port = await freePort()
  child = spawn(process.execPath, ['--import', './test/support/register.mjs', 'src/server.js'], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    // 127.0.0.1 only: this API takes the test sign-in (outstanding 384).
    env: { ...process.env, PORT: String(port), HOST: '127.0.0.1' },
    // An IPC channel, as PM2's cluster workers have: process.send exists.
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  })
  child.stderr.on('data', d => { stderr += d })
  child.on('message', m => {
    if (m !== 'ready' || readyAt) return
    readyAt = Date.now()
    health().then(s => { healthAtReady = s })
  })
  child.on('exit', (code, signal) => { exited = { code, signal, at: Date.now() } })
  const until = Date.now() + 60000
  while (await health() !== 200) {
    if (exited) throw new Error('the server stopped at start: ' + JSON.stringify(exited) + '\n' + stderr)
    if (Date.now() > until) throw new Error('the server never answered /api/health\n' + stderr)
    await sleep(200)
  }
})

after(async () => {
  if (child && !exited) child.kill('SIGKILL')
  await closeApp()
})

test('the server says ready (for PM2\'s wait_ready) once it listens, not before', async () => {
  const until = Date.now() + 5000
  while (!readyAt && Date.now() < until) await sleep(50)
  assert.ok(readyAt, 'no process.send(\'ready\') from the server')
  while (healthAtReady === null && Date.now() < until) await sleep(50)
  assert.equal(healthAtReady, 200, '/api/health answered when ready was said')
})

test('SIGINT closes every WebSocket with 1012 and the process exits by itself, cleanly and quickly', async () => {
  const path = `/ws?token=test:${A.owner}&venue=${venueId}&topic=bookings`
  // A staff socket that answers the close (as a browser or a till does)...
  const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`)
  const closed = new Promise(resolve => ws.on('close', (code, reason) => resolve({ code, reason: String(reason), at: Date.now() })))
  ws.on('error', () => {})
  await new Promise((resolve, reject) => {
    ws.on('message', m => { if (JSON.parse(String(m)).type === 'connected') resolve() })
    setTimeout(() => reject(new Error('the staff socket never connected')), 10000)
  })
  // ...and one that never answers.
  const silent = await silentSocket(path)

  const sent = Date.now()
  child.kill('SIGINT')
  const until = sent + STOP_WITHIN_MS
  while (!exited && Date.now() < until) await sleep(50)
  if (!exited) child.kill('SIGKILL')
  const got = await Promise.race([closed, sleep(3000).then(() => null)])

  assert.ok(exited, `the process was still running ${STOP_WITHIN_MS} ms after SIGINT (PM2 would have killed it)`)
  assert.equal(exited.signal, null, 'it exited by itself')
  assert.equal(exited.code, 0, 'a clean stop, inside its own limit\n' + stderr)
  assert.ok(got, 'the staff socket was closed')
  assert.equal(got.code, 1012, 'closed as a service restart')
  assert.ok(got.at <= exited.at, 'closed before the process ended')
  assert.ok(silent.closedAt && silent.closedAt <= exited.at, 'the silent socket was cut, not waited on')
  assert.equal(closeCode(silent.data()), 1012, 'the silent socket was told 1012 too')
})

// Review of outstanding 283: nginx keeps its connections to the API alive.
// One that was busy when the stop began got its answer with keep-alive; its
// next request then got Fastify's 503 (which nginx passes on, never retried),
// and while nginx left it idle, app.close() waited for the 72 s keep-alive,
// so the stop ran into its own 8 s limit. The app the server builds, with the
// stop server.js makes (closeHttp()), on a port of its own, and a slow route.
test('a stop answers the next request on a connection that was busy, and closes an idle one at once', async () => {
  const http = await import('node:http')
  const { buildApp, closeHttp } = await import('../src/app.js')
  const app = await buildApp()
  app.get('/zsd-slow', async () => { await sleep(400); return { ok: true } })
  await app.listen({ port: 0, host: '127.0.0.1' })
  const at = app.server.address().port
  const agent = new http.Agent({ keepAlive: true, maxSockets: 2 })
  const ask = (method, path, body) => new Promise(resolve => {
    const r = http.request({ host: '127.0.0.1', port: at, path, method, agent, headers: body ? { 'content-type': 'application/json' } : {} }, res => {
      res.resume()
      res.on('end', () => resolve({ status: res.statusCode, connection: res.headers.connection, reused: r.reusedSocket }))
    })
    r.on('error', e => resolve({ error: e.code }))
    r.end(body ? JSON.stringify(body) : undefined)
  })
  try {
    // Two connections busy when the stop begins.
    const busy = [ask('GET', '/zsd-slow'), ask('GET', '/zsd-slow')]
    await sleep(100)
    const began = Date.now()
    let stoppedAt = null
    closeHttp(app).then(() => { stoppedAt = Date.now() })
    const answers = await Promise.all(busy)
    assert.deepEqual(answers.map(a => a.status), [200, 200], 'the running requests finish')
    // nginx sends its next request on one of them: answered, not 503, and
    // that connection then closes.
    const next = await ask('GET', '/api/health')
    assert.equal(next.reused, true, 'on a connection that was busy')
    assert.equal(next.status, 200, 'answered, not refused with 503')
    assert.equal(next.connection, 'close')
    // The other is left idle by its client: it closes soon, so the stop ends.
    for (let i = 0; i < 80 && !stoppedAt; i++) await sleep(50)
    assert.ok(stoppedAt, 'the stop ended within 4 s (it waited for the 72 s keep-alive before)')
    assert.ok(stoppedAt - began < 3000, 'within ' + (stoppedAt - began) + ' ms')
  } finally {
    agent.destroy()
    await app.close().catch(() => {})
  }
})

// Outstanding 416: a POST nginx wrote on an idle connection in the instant the
// stopping worker closed it came back as a 502. So the stop first drains
// (drainHttp()): nothing closes yet, and every answer ends its connection.
test('before anything closes, a stopping server answers with Connection: close, on old connections and new ones', async () => {
  const http = await import('node:http')
  const { buildApp, closeHttp, drainHttp, STOPPING_DRAIN_MS } = await import('../src/app.js')
  const app = await buildApp()
  app.post('/zsd-order', async () => ({ ok: true }))
  await app.listen({ port: 0, host: '127.0.0.1' })
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 })
  const post = with_ => new Promise(resolve => {
    const r = http.request({ host: '127.0.0.1', port: app.server.address().port, path: '/zsd-order', method: 'POST', agent: with_, headers: { 'content-type': 'application/json' } }, res => {
      res.resume()
      res.on('end', () => resolve({ status: res.statusCode, connection: res.headers.connection, reused: r.reusedSocket }))
    })
    r.on('error', e => resolve({ error: e.code }))
    r.end('{}')
  })
  try {
    assert.equal((await post(agent)).connection, 'keep-alive', 'kept while it runs')
    const began = Date.now()
    const drained = drainHttp(app).then(() => Date.now() - began)
    await sleep(300)
    const old = await post(agent)
    assert.deepEqual([old.status, old.connection, old.reused], [200, 'close', true], 'the idle connection was still open, and ends with its answer')
    const fresh = await post(new http.Agent())
    assert.deepEqual([fresh.status, fresh.connection], [200, 'close'])
    assert.ok(await drained >= STOPPING_DRAIN_MS - 20)
    const at = Date.now()
    await closeHttp(app)
    assert.ok(Date.now() - at < 1500, 'nothing left to wait for')
  } finally {
    agent.destroy()
    await app.close().catch(() => {})
  }
})
