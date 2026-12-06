// A stand-in cloud for testing Macaroonie Remote on a real Windows machine
// (.github/workflows/remote-windows.yml): serves this checkout's installer,
// links any code a second after it is made, and plays Store tech's viewer
// over the device's live link. The test (install-test.ps1) drives it:
//
//   GET  /__state        what the device has said: connected, hello, accepted, frames, the last frame's size
//   POST /__session      { ask?, view_only? } ask the device for a session
//   POST /__input        { e } an input event          POST /__ack    the viewer drew the last picture
//   POST /__end          end the session               GET  /__calls  the API calls made
//
// node remote/test/windows/standin.mjs <port>   (needs the ws package: npm install ws in the workflow)
import http from 'node:http'
import crypto from 'node:crypto'
import { WebSocketServer } from 'ws'
import { remoteInstallScript } from '../../../api/src/services/remoteInstall.js'

const port = Number(process.argv[2] || 8791)
const api = 'http://127.0.0.1:' + port
const AGENT = '7d3c0f2e-5b1a-4c9d-8e6f-1a2b3c4d5e6f'
const pairings = new Map()
const calls = []
const state = { connected: 0, hello: null, accepted: null, declined: null, ended: null, frames: 0, last: null, screens: [], messages: [] }
let device = null
let session = null
let secret = null

function jpegSize(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null
  for (let i = 2; i + 9 < buf.length;) {
    if (buf[i] !== 0xff) { i++; continue }
    const m = buf[i + 1]
    if (m >= 0xc0 && m <= 0xc3) return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) }
    i += 2 + buf.readUInt16BE(i + 2)
  }
  return null
}

const json = (res, code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
const send = m => { if (device && device.readyState === 1) device.send(JSON.stringify(m)) }
const readBody = req => new Promise(r => { let d = ''; req.on('data', c => { d += c }); req.on('end', () => { try { r(JSON.parse(d || '{}')) } catch { r({}) } }) })

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, api)
  calls.push(req.method + ' ' + url.pathname)
  if (url.pathname === '/remote-api/windows/install.ps1') {
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' })
    return res.end(remoteInstallScript('ps1', api))
  }
  if (req.method === 'POST' && url.pathname === '/remote-api/pairings') {
    const id = crypto.randomUUID(), s = crypto.randomBytes(32).toString('base64url')
    pairings.set(id, { secret: s, at: Date.now() })
    return json(res, 201, { id, code: 'ABC-' + String(pairings.size).padStart(3, '0'), secret: s, expires_at: new Date(Date.now() + 900e3).toISOString() })
  }
  const pm = /^\/remote-api\/pairings\/([0-9a-f-]{36})$/.exec(url.pathname)
  if (pm) {
    const p = pairings.get(pm[1])
    if (!p || req.headers.authorization !== 'Pairing ' + p.secret) return json(res, 404, { status: 'expired' })
    if (Date.now() - p.at < 1000) return json(res, 200, { status: 'waiting' })
    secret = p.secret
    return json(res, 200, { status: 'linked', agent_id: AGENT, name: 'Test PC', venue_name: 'Ware', tenant_name: 'Thai House' })
  }
  const authed = () => secret && req.headers.authorization === 'Remote ' + AGENT + '.' + secret
  if (url.pathname === '/remote-api/me') {
    if (!authed()) return json(res, 401, { error: 'not linked' })
    return json(res, 200, { agent_id: AGENT, name: 'Test PC', platform: 'windows', consent: 'ask', venue_name: 'Ware', tenant_name: 'Thai House' })
  }
  if (req.method === 'POST' && url.pathname === '/remote-api/disconnect') {
    if (!authed()) return json(res, 401, { error: 'not linked' })
    secret = null
    if (device) device.close(4004, 'Removed')
    return json(res, 200, { ok: true })
  }
  if (url.pathname === '/__state') return json(res, 200, { ...state, linked: !!secret, device_open: !!device && device.readyState === 1, session })
  if (url.pathname === '/__calls') return json(res, 200, calls)
  if (req.method === 'POST' && url.pathname === '/__session') {
    const b = await readBody(req)
    session = crypto.randomUUID()
    state.accepted = state.declined = state.ended = null
    send({ type: 'session.request', session_id: session, by: 'Sam Support', group: 'Thai House', view_only: !!b.view_only, ask: !!b.ask })
    return json(res, 200, { session })
  }
  if (req.method === 'POST' && url.pathname === '/__input') {
    const b = await readBody(req)
    send({ type: 'input', session_id: session, e: b.e })
    return json(res, 200, { ok: true })
  }
  if (req.method === 'POST' && url.pathname === '/__ack') { send({ type: 'ack', session_id: session }); return json(res, 200, { ok: true }) }
  if (req.method === 'POST' && url.pathname === '/__end') { send({ type: 'session.end', session_id: session, reason: 'viewer' }); return json(res, 200, { ok: true }) }
  json(res, 404, { error: 'Not found' })
})

const wss = new WebSocketServer({ server, path: '/ws' })
wss.on('connection', (ws, req) => {
  const url = new URL(req.url, api)
  if (url.searchParams.get('remote_agent') !== AGENT || !secret || url.searchParams.get('secret') !== secret) { ws.close(4003, 'Forbidden'); return }
  if (device) device.terminate()
  device = ws
  state.connected++
  ws.on('message', (d, binary) => {
    if (binary) {
      state.frames++
      state.last = { bytes: d.length, ...(jpegSize(Buffer.from(d)) || { w: 0, h: 0, bad: true }) }
      return
    }
    let m
    try { m = JSON.parse(String(d)) } catch { return }
    if (m.type === 'ping') return ws.send('{"type":"pong"}')
    state.messages.push(m.type)
    if (m.type === 'hello') state.hello = m.info
    if (m.type === 'screen') state.screens.push({ w: m.w, h: m.h, index: m.index, screens: m.screens })
    if (m.type === 'session.accept' && m.session_id === session) state.accepted = Date.now()
    if (m.type === 'session.decline' && m.session_id === session) state.declined = Date.now()
    if (m.type === 'session.end' && m.session_id === session) state.ended = Date.now()
  })
  ws.on('close', () => { if (device === ws) device = null })
  ws.send(JSON.stringify({ type: 'connected', heartbeat: true, agent_id: AGENT, name: 'Test PC', platform: 'windows', venue_name: 'Ware', tenant_name: 'Thai House', consent: 'ask' }))
})

server.listen(port, '127.0.0.1', () => console.log('stand-in cloud on ' + api))
