// The address the API listens on (outstanding 268, 18 Dec 2026). server.js
// listens on HOST from the API's settings (config/env.js, made plain by
// listenHost()): unset, 0.0.0.0, every interface, as on the server, where
// nginx reaches the API on 127.0.0.1:3000; 127.0.0.1, this computer only,
// which the simulator's launchers give the APIs they start with the test
// sign-in (sim/scripts/common.sh, sim_api_env).
//
// What it holds to:
//   - listenHost(): unset or empty is 0.0.0.0, a value is trimmed, an IP
//     address or localhost is kept, anything else (a machine name, an address
//     with a port, a link) is '' and the settings refuse it;
//   - server.js started with HOST=127.0.0.1 answers on 127.0.0.1 and not on
//     this computer's other addresses; started with no HOST it answers on both;
//   - server.js started with HOST set to a machine name stops at start with
//     the reason, rather than listening wherever the name resolves.
//
// Each API is started the way CI's "Start the API" step starts one (node
// src/server.js, without the test sign-in), on a free port and with a queue
// prefix of its own, and stopped with SIGTERM. The address checks need an
// address that isn't loopback, and are skipped on a computer without one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import net from 'node:net'
import os from 'node:os'
import { fileURLToPath } from 'node:url'

const API_DIR = fileURLToPath(new URL('..', import.meta.url))

// The first IPv4 address of this computer that isn't loopback, or null.
function otherAddress() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) return a.address
  }
  return null
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = net.createServer().once('error', reject)
    s.listen(0, '0.0.0.0', () => { const { port } = s.address(); s.close(() => resolve(port)) })
  })
}

// 'open' when something takes a connection at host:port, else the error's code.
function reach(host, port) {
  return new Promise(resolve => {
    const socket = net.connect({ host, port })
    socket.setTimeout(3000, () => { socket.destroy(); resolve('timeout') })
    socket.once('connect', () => { socket.destroy(); resolve('open') })
    socket.once('error', err => resolve(err.code ?? err.message))
  })
}

// server.js in a process of its own, with HOST as given (undefined: not set).
function startApi(host, port) {
  const env = { ...process.env, PORT: String(port), QUEUE_PREFIX: `${process.env.QUEUE_PREFIX || 'bull'}_listen` }
  delete env.HOST
  if (host !== undefined) env.HOST = host
  const child = spawn(process.execPath, ['src/server.js'], { cwd: API_DIR, env, stdio: ['ignore', 'pipe', 'pipe'] })
  let out = ''
  child.stdout.on('data', d => { out += d })
  child.stderr.on('data', d => { out += d })
  const exited = new Promise(resolve => child.once('exit', (code, signal) => resolve({ code, signal })))
  return { child, exited, output: () => out }
}

// { ready: true } once the API answers its health check on 127.0.0.1, or
// { stopped: { code, signal } } when it stops first.
async function ready(api, port) {
  let stopped = null
  api.exited.then(e => { stopped = e })
  const until = Date.now() + 30000
  while (Date.now() < until) {
    if (stopped) return { stopped }
    try {
      if ((await fetch(`http://127.0.0.1:${port}/api/health`)).ok) return { ready: true }
    } catch { /* not listening yet */ }
    await new Promise(r => setTimeout(r, 150))
  }
  return { timedOut: true }
}

async function stop(api) {
  if (api.child.exitCode !== null || api.child.signalCode !== null) return
  api.child.kill('SIGTERM')
  const done = await Promise.race([api.exited, new Promise(r => setTimeout(() => r(null), 10000))])
  if (!done) { api.child.kill('SIGKILL'); await api.exited }
}

test('listenHost(): unset or empty is every interface, an IP address or localhost is kept, anything else is refused', async () => {
  // Imported here so that the other tests still run against an API without it.
  const { listenHost } = await import('../src/config/env.js')
  assert.equal(typeof listenHost, 'function', 'config/env.js exports listenHost()')
  for (const v of [undefined, '', '   ']) assert.equal(listenHost(v), '0.0.0.0', JSON.stringify(v))
  for (const v of ['127.0.0.1', '0.0.0.0', '::1', '::', '192.0.2.2', 'localhost']) assert.equal(listenHost(v), v)
  assert.equal(listenHost(' 127.0.0.1 '), '127.0.0.1')
  for (const v of ['macaroonie-office', 'api.example.com', '127.0.0.1:3000', 'http://127.0.0.1', '127.0.0.1 ::1']) {
    assert.equal(listenHost(v), '', v)
  }
})

test('HOST=127.0.0.1: the API answers on 127.0.0.1 and not on this computer\'s other addresses', async t => {
  const other = otherAddress()
  if (!other) return t.skip('this computer has no address but loopback')
  const port = await freePort()
  const api = startApi('127.0.0.1', port)
  try {
    const r = await ready(api, port)
    assert.ok(r.ready, `the API started: ${JSON.stringify(r)}\n${api.output()}`)
    assert.equal(await reach('127.0.0.1', port), 'open')
    assert.equal(await reach(other, port), 'ECONNREFUSED', `nothing answers on ${other}:${port}`)
  } finally {
    await stop(api)
  }
})

test('no HOST: the API answers on every address, as on the server (nginx reaches it on 127.0.0.1)', async t => {
  const other = otherAddress()
  if (!other) return t.skip('this computer has no address but loopback')
  const port = await freePort()
  const api = startApi(undefined, port)
  try {
    const r = await ready(api, port)
    assert.ok(r.ready, `the API started: ${JSON.stringify(r)}\n${api.output()}`)
    assert.equal((await fetch(`http://${other}:${port}/api/health`)).status, 200)
  } finally {
    await stop(api)
  }
})

test('HOST set to a machine name: the API stops at start with the reason, and answers nowhere', async () => {
  const port = await freePort()
  const api = startApi('macaroonie-office', port)
  try {
    const r = await ready(api, port)
    assert.ok(r.stopped, `the API refused to start: ${JSON.stringify(r)}`)
    assert.equal(r.stopped.code, 1)
    assert.match(api.output(), /HOST/)
  } finally {
    await stop(api)
  }
})
