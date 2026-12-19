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
    env: { ...process.env, PORT: String(port) },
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
