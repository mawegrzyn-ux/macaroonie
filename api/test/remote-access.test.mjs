// Remote access (migration 239): devices linked by the code they show, who
// may see, connect and set up, and sessions through real WebSockets with a
// stand-in device: asked, allowed, pictures and input relayed, and every way
// a session ends. Also the relay between two API processes (Redis). On a
// shared tablet a session is the person switched in's, never the signed-in
// account's (18 Dec 2026).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import WebSocket from 'ws'
import { getApp, as, ok, closeApp, sql } from './support/app.mjs'
import { resetAndSeed, A, B, PLATFORM } from './support/seed.mjs'
import { DEVICE_HEADER, ACT_HEADER } from '../src/middleware/sharedDevice.js'
import { attachWss } from '../src/config/ws.js'
import { _timing, _local } from '../src/services/remoteRelay.js'
import { endStaleSessions, verifyAgent, _agentCacheSize } from '../src/services/remoteSvc.js'
import { randomUUID } from 'node:crypto'

let ids, owner, other, V, VB
const USER = 'a-support', VIEWONLY = 'a-looker'
let user, looker
before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  other = as(B.owner, ids.b)
  V = (await ok(owner.post('/api/venues', { name: 'Ware', slug: 'thai-ware', timezone: 'Europe/London' }), 'venue')).id
  VB = (await ok(other.post('/api/venues', { name: 'Other', slug: 'other-v', timezone: 'Europe/London' }), 'venue b')).id
  // Support staff who connect but set nothing up, and someone who only sees.
  const support = await ok(owner.post('/api/access/roles', { key: 'support', label: 'Support', permissions: { remote_access: 'use' } }), 'support role')
  const look = await ok(owner.post('/api/access/roles', { key: 'looker', label: 'Looker', permissions: { remote_access: 'view' } }), 'looker role')
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id, full_name)
            VALUES (${ids.a}, 'support@test.local', 'operator', ${USER}, ${support.id}, 'Sam Support'),
                   (${ids.a}, 'looker@test.local', 'operator', ${VIEWONLY}, ${look.id}, NULL)`
  user = as(USER, ids.a)
  looker = as(VIEWONLY, ids.a)
})
const device = as(null, null)
const pairingHeaders = secret => ({ authorization: 'Pairing ' + secret })
const remoteHeaders = (id, secret) => ({ authorization: 'Remote ' + id + '.' + secret })

async function linked({ platform = 'windows', name = 'Back office PC', consent = 'ask', who = owner, venue = V } = {}) {
  const p = await ok(device.post('/remote-api/pairings', { platform, device: { os: 'Windows 11', hostname: 'OFFICE-PC' } }), 'pairing')
  const agent = await ok(who.post(`/api/pos/remote/venues/${venue}/link`, { code: p.code, name, consent }), 'link')
  return { agent, secret: p.secret, pairing: p }
}

// A WebSocket that keeps what it hears.
function client(url) {
  const ws = new WebSocket(url)
  const c = { ws, got: [], frames: [], code: null }
  ws.on('message', (d, binary) => { if (binary) c.frames.push(Buffer.from(d)); else c.got.push(JSON.parse(String(d))) })
  c.closed = new Promise(r => ws.on('close', code => { c.code = code; r(code) }))
  ws.on('error', () => {})
  c.open = new Promise(r => { ws.on('open', r); ws.on('close', r) })
  c.send = m => ws.send(typeof m === 'string' || Buffer.isBuffer(m) ? m : JSON.stringify(m))
  return c
}
async function until(fn, what, ms = 4000) {
  const end = Date.now() + ms
  for (;;) {
    const v = fn()
    if (v) return v
    if (Date.now() > end) throw new Error('Timed out waiting for ' + what)
    await new Promise(r => setTimeout(r, 15))
  }
}
const quiet = (ms = 200) => new Promise(r => setTimeout(r, ms))
const has = (c, pred) => c.got.find(pred)

// The relay writes a session's accept and end without waiting for them
// (acceptSession and endSession in remoteRelay.js), so the row can lag the
// message the viewer got by a moment: read it again until it shows.
async function rowWhen(read, done, ms = 4000) {
  const end = Date.now() + ms
  for (;;) {
    const [row] = await read()
    if ((row && done(row)) || Date.now() > end) return row
    await new Promise(r => setTimeout(r, 15))
  }
}

let server, wss, port
const opened = []
async function startWs() {
  if (server) return
  server = http.createServer()
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  wss = attachWss(server, async () => { throw new Error('no logins here') })
  port = server.address().port
}
after(async () => {
  for (const c of opened) c.ws.terminate()
  if (wss) {
    for (const c of wss.clients) c.terminate()
    await new Promise(r => wss.close(() => r()))
    await new Promise(r => server.close(() => r()))
  }
  await quiet(300)
  await closeApp()
})
function agentSocket(agent, secret, p = port) {
  const c = client(`ws://127.0.0.1:${p}/ws?remote_agent=${agent.id}&secret=${encodeURIComponent(secret)}`)
  opened.push(c)
  return c
}
function viewerSocket(token, p = port) {
  const c = client(`ws://127.0.0.1:${p}/ws?remote_view=${encodeURIComponent(token)}`)
  opened.push(c)
  return c
}
async function online(agent, secret, p) {
  const a = agentSocket(agent, secret, p)
  await until(() => has(a, m => m.type === 'connected'), 'connected')
  a.send({ type: 'hello', info: { os: 'Windows 11 Pro', version: '1.0', screens: [{ w: 1920, h: 1080, primary: true }] } })
  return a
}
async function startSession(who, agent, body = {}) {
  return ok(who.post(`/api/pos/remote/agents/${agent.id}/sessions`, body), 'start session')
}

test('a device shows a code, is linked in Store tech and signs in with its secret', async () => {
  const p = await ok(device.post('/remote-api/pairings', { platform: 'windows', device: { os: 'Windows 11', hostname: 'OFFICE-PC', extra: 'x'.repeat(500) } }))
  assert.match(p.code, /^[A-Z0-9]{3}-[A-Z0-9]{3}$/)
  assert.ok(p.secret.length >= 32)
  assert.equal((await device.get(`/remote-api/pairings/${p.id}`, undefined, pairingHeaders(p.secret))).json.status, 'waiting')
  assert.equal((await device.get(`/remote-api/pairings/${p.id}`, undefined, pairingHeaders('wrong-secret-wrong-secret'))).status, 404)
  assert.equal((await device.post('/remote-api/pairings', { platform: 'mac' })).status, 400)

  // Another group can't link it to one of ours, or see it.
  assert.equal((await other.post(`/api/pos/remote/venues/${V}/link`, { code: p.code, name: 'x' })).status, 404)

  const agent = await ok(owner.post(`/api/pos/remote/venues/${V}/link`, { code: p.code.toLowerCase(), name: 'Back office PC' }))
  assert.equal(agent.platform, 'windows')
  assert.equal(agent.consent, 'ask', 'asks first unless set otherwise')
  assert.equal(agent.info.hostname, 'OFFICE-PC')
  assert.equal(agent.info.extra, undefined, 'only what the device may say is kept')
  const [row] = await sql`SELECT secret_hash FROM remote_agents WHERE id = ${agent.id}`
  assert.ok(row.secret_hash && !row.secret_hash.includes(p.secret), 'only the hash is stored')

  const st = (await device.get(`/remote-api/pairings/${p.id}`, undefined, pairingHeaders(p.secret))).json
  assert.equal(st.status, 'linked')
  assert.equal(st.name, 'Back office PC')
  assert.equal(st.tenant_name, 'Thai House')
  assert.equal((await owner.post(`/api/pos/remote/venues/${V}/link`, { code: p.code, name: 'Again' })).status, 409, 'a code links once')

  const me = await device.get('/remote-api/me', undefined, remoteHeaders(agent.id, p.secret))
  assert.equal(me.status, 200)
  assert.equal(me.json.venue_name, 'Ware')
  assert.equal((await device.get('/remote-api/me', undefined, remoteHeaders(agent.id, 'x'.repeat(40)))).status, 401)

  // A new code for the same PC: same device, the old secret stops.
  const p2 = await ok(device.post('/remote-api/pairings', { platform: 'windows' }))
  const again = await ok(owner.post(`/api/pos/remote/venues/${V}/link`, { code: p2.code, agent_id: agent.id }))
  assert.equal(again.id, agent.id)
  assert.equal(again.name, 'Back office PC', 'keeps its name')
  assert.equal((await device.get('/remote-api/me', undefined, remoteHeaders(agent.id, p.secret))).status, 401)
  assert.equal((await device.get('/remote-api/me', undefined, remoteHeaders(agent.id, p2.secret))).status, 200)
  assert.equal((await device.get(`/remote-api/pairings/${p.id}`, undefined, pairingHeaders(p.secret))).json.status, 'expired')

  // An Android code can't become a Windows PC; another group's device can't take a code.
  const p3 = await ok(device.post('/remote-api/pairings', { platform: 'android' }))
  assert.equal((await owner.post(`/api/pos/remote/venues/${V}/link`, { code: p3.code, agent_id: agent.id })).status, 422)
  assert.equal((await other.post(`/api/pos/remote/venues/${VB}/link`, { code: p3.code, agent_id: agent.id })).status, 404)
  assert.equal((await owner.post(`/api/pos/remote/venues/${V}/link`, { code: 'ZZZZZZ', name: 'x' })).status, 404)

  // The list, rename, and another group sees none of it.
  const list = await ok(owner.get(`/api/pos/remote/venues/${V}`))
  assert.ok(list.agents.some(a => a.id === agent.id && a.online === false))
  assert.match(list.setup_url, /\/remote$/)
  assert.equal(list.can_manage, true)
  assert.equal((await other.get(`/api/pos/remote/venues/${V}`)).status, 404)
  assert.equal((await other.get(`/api/pos/remote/agents/${agent.id}`)).status, 404)
  assert.equal((await other.patch(`/api/pos/remote/agents/${agent.id}`, { name: 'Mine' })).status, 404)
  assert.equal((await other.delete(`/api/pos/remote/agents/${agent.id}`)).status, 404)
  assert.equal((await other.post(`/api/pos/remote/agents/${agent.id}/sessions`, {})).status, 404)
  const renamed = await ok(owner.patch(`/api/pos/remote/agents/${agent.id}`, { name: 'Office PC', consent: 'unattended' }))
  assert.equal(renamed.name, 'Office PC')
  assert.equal(renamed.consent, 'unattended')
  assert.equal((await owner.patch(`/api/pos/remote/agents/${agent.id}`, { consent: 'sometimes' })).status, 400)
})

// Outstanding 283: a device's sign-in kept a miss for any well-formed id in
// the cache, before the secret was checked, so made-up ids grew it without
// end. Only devices that exist are kept now.
test('made-up device ids never grow the sign-in cache', async () => {
  const { agent, secret } = await linked({ name: 'Cache PC' })
  const before = _agentCacheSize()
  for (let i = 0; i < 50; i++) assert.equal(await verifyAgent(randomUUID(), 'x'.repeat(40)), null)
  assert.equal((await device.get('/remote-api/me', undefined, remoteHeaders(randomUUID(), 'y'.repeat(40)))).status, 401)
  assert.equal(_agentCacheSize(), before, 'no misses kept')
  // A real device signs in and is kept; a wrong secret for it adds nothing.
  assert.equal((await verifyAgent(agent.id, secret))?.id, agent.id)
  const withIt = _agentCacheSize()
  assert.ok(withIt <= before + 1)
  assert.equal(await verifyAgent(agent.id, 'z'.repeat(40)), null)
  assert.equal(_agentCacheSize(), withIt)
  assert.equal((await device.get('/remote-api/me', undefined, remoteHeaders(agent.id, secret))).status, 200)
})

test('who may see, connect and set up', async () => {
  const { agent } = await linked({ name: 'Till PC' })
  // Built-in operators and viewers: nothing by default.
  assert.equal((await as(A.operator, ids.a).get(`/api/pos/remote/venues/${V}`)).status, 403)
  assert.equal((await as(A.viewer, ids.a).get(`/api/pos/remote/venues/${V}`)).status, 403)
  // Use: sees and connects, sets nothing up.
  const seen = await ok(user.get(`/api/pos/remote/venues/${V}`))
  assert.equal(seen.can_use, true)
  assert.equal(seen.can_manage, false)
  const p = await ok(device.post('/remote-api/pairings', { platform: 'windows' }))
  assert.equal((await user.post(`/api/pos/remote/venues/${V}/link`, { code: p.code, name: 'x' })).status, 403)
  assert.equal((await user.patch(`/api/pos/remote/agents/${agent.id}`, { name: 'x' })).status, 403)
  assert.equal((await user.delete(`/api/pos/remote/agents/${agent.id}`)).status, 403)
  assert.equal((await user.post(`/api/pos/remote/agents/${agent.id}/sessions`, {})).json.code, 'offline', 'may connect (offline here)')
  // View: sees, doesn't connect.
  const look = await ok(looker.get(`/api/pos/remote/venues/${V}`))
  assert.equal(look.can_use, false)
  assert.equal((await looker.post(`/api/pos/remote/agents/${agent.id}/sessions`, {})).status, 403)
  assert.equal((await looker.get(`/api/pos/remote/agents/${agent.id}`)).status, 200)
})

test('a session: asked at the device, allowed, pictures and input relayed, stopped at the device', async () => {
  await startWs()
  const { agent, secret } = await linked({ name: 'Front PC' })
  const dev = await online(agent, secret)
  assert.equal(dev.got[0].name, 'Front PC')
  assert.equal(dev.got[0].tenant_name, 'Thai House')
  await quiet(100)
  const listed = await ok(owner.get(`/api/pos/remote/venues/${V}`))
  const a = listed.agents.find(x => x.id === agent.id)
  assert.equal(a.online, true, 'online once its link is open')
  assert.equal(a.info.os, 'Windows 11 Pro', 'what it said about itself is kept')
  assert.equal(a.info.screens[0].w, 1920)

  const start = await startSession(user, agent)
  assert.equal(start.session.state, 'asking')
  assert.equal((await owner.post(`/api/pos/remote/agents/${agent.id}/sessions`, {})).json.code, 'busy', 'one session at a time')

  const view = viewerSocket(start.token)
  const asking = await until(() => has(view, m => m.type === 'state'), 'asking')
  assert.equal(asking.state, 'asking')
  assert.equal(asking.ask, true)
  const req = await until(() => has(dev, m => m.type === 'session.request'), 'request')
  assert.equal(req.session_id, start.session.id)
  assert.equal(req.by, 'Sam Support', 'the device names who is connecting')
  assert.equal(req.group, 'Thai House')
  assert.equal(req.ask, true)

  // Nothing passes before the device allows it.
  view.send({ type: 'input', e: { kind: 'pointer', action: 'down', x: 0.5, y: 0.5 } })
  dev.send(Buffer.from([0xff, 0xd8, 0xff, 0x01]))
  await quiet()
  assert.ok(!has(dev, m => m.type === 'input'))
  assert.equal(view.frames.length, 0)

  dev.send({ type: 'session.accept', session_id: start.session.id })
  await until(() => has(view, m => m.state === 'connected'), 'connected')
  const s1 = await rowWhen(() => sql`SELECT accepted_at FROM remote_sessions WHERE id = ${start.session.id}`, r => r.accepted_at)
  assert.ok(s1.accepted_at, 'when it was allowed is recorded')

  dev.send({ type: 'screen', session_id: start.session.id, w: 1280, h: 720, screens: [{ w: 1920, h: 1080, primary: true }, { w: 1280, h: 1024 }], index: 0 })
  const scr = await until(() => has(view, m => m.type === 'screen'), 'screen')
  assert.equal(scr.screens.length, 2)
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(5000, 7)])
  dev.send(jpeg)
  await until(() => view.frames.length, 'frame')
  assert.ok(view.frames[0].equals(jpeg), 'the picture arrives as sent')
  dev.send(Buffer.alloc(3 * 1024 * 1024 + 10))
  await quiet()
  assert.equal(view.frames.length, 1, 'too big a picture isn\'t passed on')

  view.send({ type: 'input', e: { kind: 'pointer', action: 'down', x: 0.25, y: 0.75, button: 0 } })
  view.send({ type: 'input', e: { kind: 'pointer', action: 'down', x: 2, y: 0.5 } })
  view.send({ type: 'input', e: { kind: 'nav', action: 'home' } })
  view.send({ type: 'input', e: { kind: 'sas' } })
  view.send({ type: 'input', e: { kind: 'text', text: 'hello' } })
  view.send({ type: 'ack' })
  view.send({ type: 'quality', value: 'high' })
  view.send({ type: 'quality', value: 'huge' })
  await until(() => dev.got.filter(m => m.type === 'input').length >= 3 && has(dev, m => m.type === 'quality'), 'inputs')
  await quiet()
  const inputs = dev.got.filter(m => m.type === 'input')
  assert.deepEqual(inputs.map(m => m.e.kind), ['pointer', 'sas', 'text'], 'bad and Android-only input left out')
  assert.deepEqual(inputs[0].e, { kind: 'pointer', action: 'down', x: 0.25, y: 0.75, button: 0 })
  assert.ok(inputs.every(m => m.session_id === start.session.id))
  assert.equal(dev.got.filter(m => m.type === 'ack').length, 1)
  assert.deepEqual(dev.got.filter(m => m.type === 'quality').map(m => m.value), ['high'])

  // The device's Stop.
  dev.send({ type: 'session.end', session_id: start.session.id })
  const ended = await until(() => has(view, m => m.state === 'ended'), 'ended')
  assert.equal(ended.reason, 'device')
  await view.closed
  const s2 = await rowWhen(() => sql`SELECT ended_at, end_reason FROM remote_sessions WHERE id = ${start.session.id}`, r => r.end_reason)
  assert.equal(s2.end_reason, 'device')

  // The record in Store tech.
  const after1 = await ok(owner.get(`/api/pos/remote/venues/${V}`))
  const rec = after1.sessions.find(x => x.id === start.session.id)
  assert.equal(rec.started_by_name, 'Sam Support')
  assert.equal(rec.agent_name, 'Front PC')
  assert.equal(rec.state, 'ended')
  assert.equal(after1.agents.find(x => x.id === agent.id).session, null)

  // A token is good for one viewer, once.
  const again = viewerSocket(start.token)
  assert.equal(await again.closed, 4003)
  dev.ws.close()
})

test('declined, view only, a device that connects without asking, the viewer leaving, a lost link', async () => {
  await startWs()
  const { agent, secret } = await linked({ name: 'Kiosk PC' })
  let dev = await online(agent, secret)

  // Declined at the device.
  let s = await startSession(owner, agent)
  let view = viewerSocket(s.token)
  let req = await until(() => has(dev, m => m.type === 'session.request' && m.session_id === s.session.id), 'request')
  dev.send({ type: 'session.decline', session_id: req.session_id })
  assert.equal((await until(() => has(view, m => m.state === 'ended'), 'ended')).reason, 'declined')
  assert.equal((await rowWhen(() => sql`SELECT end_reason FROM remote_sessions WHERE id = ${s.session.id}`, r => r.end_reason)).end_reason, 'declined')

  // View only: pictures, no input.
  s = await startSession(owner, agent, { view_only: true })
  view = viewerSocket(s.token)
  req = await until(() => has(dev, m => m.type === 'session.request' && m.session_id === s.session.id), 'request')
  assert.equal(req.view_only, true)
  dev.send({ type: 'session.accept', session_id: req.session_id })
  await until(() => has(view, m => m.state === 'connected'), 'connected')
  view.send({ type: 'input', e: { kind: 'text', text: 'no' } })
  view.send({ type: 'ack' })
  await until(() => dev.got.some(m => m.type === 'ack' && m.session_id === s.session.id), 'ack')
  await quiet()
  assert.ok(!dev.got.some(m => m.type === 'input' && m.session_id === s.session.id), 'view only sends no input')

  // The viewer leaving ends it, and the device hears.
  view.ws.close()
  const end1 = await until(() => has(dev, m => m.type === 'session.end' && m.session_id === s.session.id), 'end at device')
  assert.equal(end1.reason, 'viewer')
  await quiet()
  assert.equal((await rowWhen(() => sql`SELECT end_reason FROM remote_sessions WHERE id = ${s.session.id}`, r => r.end_reason)).end_reason, 'viewer')

  // Connect without asking: the device is told not to ask.
  await ok(owner.patch(`/api/pos/remote/agents/${agent.id}`, { consent: 'unattended' }))
  await until(() => has(dev, m => m.type === 'settings' && m.consent === 'unattended'), 'settings')
  s = await startSession(owner, agent)
  view = viewerSocket(s.token)
  assert.equal((await until(() => has(view, m => m.type === 'state'), 'state')).ask, false)
  req = await until(() => has(dev, m => m.type === 'session.request' && m.session_id === s.session.id), 'request')
  assert.equal(req.ask, false)
  dev.send({ type: 'session.accept', session_id: req.session_id })
  await until(() => has(view, m => m.state === 'connected'), 'connected')

  // The device's link drops mid-session.
  dev.ws.terminate()
  assert.equal((await until(() => has(view, m => m.state === 'ended'), 'ended')).reason, 'lost')
  await quiet(300)
  assert.equal((await rowWhen(() => sql`SELECT end_reason FROM remote_sessions WHERE id = ${s.session.id}`, r => r.end_reason)).end_reason, 'lost')
  assert.equal((await ok(owner.get(`/api/pos/remote/agents/${agent.id}`))).online, false, 'offline once its link closed')
  assert.equal((await owner.post(`/api/pos/remote/agents/${agent.id}/sessions`, {})).json.code, 'offline')

  // A device that looks online but whose link no process holds: no answer.
  dev = await online(agent, secret)
  dev.ws.terminate()
  await quiet(200)
  await sql`UPDATE remote_agents SET connected = true, last_seen_at = now() WHERE id = ${agent.id}`
  const was = _timing.answer
  _timing.answer = 300
  try {
    s = await startSession(owner, agent)
    view = viewerSocket(s.token)
    assert.equal((await until(() => has(view, m => m.state === 'ended'), 'ended')).reason, 'offline')
  } finally { _timing.answer = was }
})

test('ending from Store tech, removing a device, the device leaving, the sweep', async () => {
  await startWs()
  const { agent, secret } = await linked({ name: 'Bar tablet', platform: 'android', consent: 'unattended' })
  let dev = await online(agent, secret)

  // Android: its buttons pass, Ctrl+Alt+Del doesn't.
  let s = await startSession(user, agent)
  let view = viewerSocket(s.token)
  let req = await until(() => has(dev, m => m.type === 'session.request' && m.session_id === s.session.id), 'request')
  dev.send({ type: 'session.accept', session_id: req.session_id })
  await until(() => has(view, m => m.state === 'connected'), 'connected')
  view.send({ type: 'input', e: { kind: 'sas' } })
  view.send({ type: 'input', e: { kind: 'nav', action: 'back' } })
  await until(() => has(dev, m => m.type === 'input' && m.e.kind === 'nav'), 'nav')
  await quiet()
  assert.ok(!has(dev, m => m.type === 'input' && m.e.kind === 'sas'))
  // Touches arrive as whole gestures: a tap, and a swipe along its path.
  view.send({ type: 'input', e: { kind: 'pointer', action: 'down', x: 0.5, y: 0.5 } })
  view.send({ type: 'input', e: { kind: 'pointer', action: 'up', x: 0.5, y: 0.5 } })
  view.send({ type: 'input', e: { kind: 'pointer', action: 'down', x: 0.5, y: 0.8 } })
  for (let i = 1; i <= 5; i++) view.send({ type: 'input', e: { kind: 'pointer', action: 'move', x: 0.5, y: 0.8 - i * 0.1 } })
  view.send({ type: 'input', e: { kind: 'pointer', action: 'up', x: 0.5, y: 0.3 } })
  view.send({ type: 'input', e: { kind: 'wheel', x: 0.5, y: 0.5, dy: 1 } })
  await until(() => dev.got.filter(m => m.type === 'input' && m.e.kind === 'gesture').length >= 3, 'gestures')
  const gestures = dev.got.filter(m => m.type === 'input' && m.e.kind === 'gesture').map(m => m.e)
  assert.deepEqual(gestures[0], { kind: 'gesture', type: 'tap', x: 0.5, y: 0.5 })
  assert.equal(gestures[1].type, 'swipe')
  assert.deepEqual(gestures[1].points[0], { x: 0.5, y: 0.8 })
  assert.deepEqual(gestures[1].points.at(-1), { x: 0.5, y: 0.3 })
  assert.equal(gestures[2].type, 'swipe', 'the wheel scrolls by a swipe')
  assert.ok(!dev.got.some(m => m.type === 'input' && m.e.kind === 'pointer'), 'no raw pointer events reach a tablet')
  dev.send({ type: 'status', control: false })
  assert.equal((await until(() => has(view, m => m.type === 'status'), 'status')).control, false, 'the viewer hears control is off')

  // Ending someone else's session needs Manage; your own, Use.
  assert.equal((await looker.post(`/api/pos/remote/sessions/${s.session.id}/end`)).status, 403)
  await ok(user.post(`/api/pos/remote/sessions/${s.session.id}/end`))
  assert.equal((await until(() => has(view, m => m.state === 'ended'), 'ended')).reason, 'viewer')
  await until(() => has(dev, m => m.type === 'session.end' && m.session_id === s.session.id), 'device told')
  assert.equal((await other.post(`/api/pos/remote/sessions/${s.session.id}/end`)).status, 404)

  // Removing it ends its session and its link.
  s = await startSession(owner, agent)
  view = viewerSocket(s.token)
  req = await until(() => has(dev, m => m.type === 'session.request' && m.session_id === s.session.id), 'request')
  dev.send({ type: 'session.accept', session_id: req.session_id })
  await until(() => has(view, m => m.state === 'connected'), 'connected')
  await ok(owner.delete(`/api/pos/remote/agents/${agent.id}`))
  assert.equal((await until(() => has(view, m => m.state === 'ended'), 'ended')).reason, 'removed')
  assert.equal(await dev.closed, 4004)
  assert.equal((await device.get('/remote-api/me', undefined, remoteHeaders(agent.id, secret))).status, 401)
  const list = await ok(owner.get(`/api/pos/remote/venues/${V}`))
  assert.ok(list.removed.some(a => a.id === agent.id))
  assert.ok(!list.agents.some(a => a.id === agent.id))
  const refused = agentSocket(agent, secret)
  assert.equal(await refused.closed, 4003)

  // Linked again by a new code, then it leaves by itself.
  const p = await ok(device.post('/remote-api/pairings', { platform: 'android' }))
  await ok(owner.post(`/api/pos/remote/venues/${V}/link`, { code: p.code, agent_id: agent.id }))
  dev = await online(agent, p.secret)
  assert.equal((await device.post('/remote-api/disconnect', undefined, remoteHeaders(agent.id, p.secret))).status, 200)
  assert.equal(await dev.closed, 4004)
  assert.equal((await ok(owner.get(`/api/pos/remote/agents/${agent.id}`))).linked, false)

  // The sweep closes sessions nobody looks after any more.
  const [old] = await sql`
    INSERT INTO remote_sessions (tenant_id, venue_id, agent_id, started_by, seen_at)
    VALUES (${ids.a}, ${V}, ${agent.id}, ${A.owner}, now() - interval '10 minutes') RETURNING id`
  assert.ok((await endStaleSessions()).length >= 1)
  assert.equal((await sql`SELECT end_reason FROM remote_sessions WHERE id = ${old.id}`)[0].end_reason, 'lost')
})

test('the device and the viewer on two API processes (relayed through Redis)', async t => {
  if (!process.env.REDIS_URL) return t.skip('no Redis')
  await startWs()
  const child = spawn(process.execPath, ['--import', './test/support/register.mjs', 'test/support/ws-process.mjs'], {
    cwd: fileURLToPath(new URL('..', import.meta.url)), env: process.env, stdio: ['ignore', 'pipe', 'pipe'],
  })
  try {
    const p2 = await new Promise((resolve, reject) => {
      let out = ''
      child.stdout.on('data', d => { out += d; const m = /\{"port":(\d+)\}/.exec(out); if (m) resolve(Number(m[1])) })
      child.on('exit', code => reject(new Error('second process stopped: ' + code)))
      setTimeout(() => reject(new Error('second process didn\'t start')), 20000)
    })
    const { agent, secret } = await linked({ name: 'Far PC' })
    const dev = await online(agent, secret, p2)
    assert.ok(!_local.agents.has(agent.id), 'the device\'s link is held by the other process')
    await quiet(300)
    const s = await startSession(owner, agent)
    const view = viewerSocket(s.token)
    const req = await until(() => has(dev, m => m.type === 'session.request' && m.session_id === s.session.id), 'request through Redis')
    dev.send({ type: 'session.accept', session_id: req.session_id })
    await until(() => has(view, m => m.state === 'connected'), 'connected through Redis')
    const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8]), Buffer.alloc(200000, 3)])
    dev.send(jpeg)
    await until(() => view.frames.length, 'frame through Redis')
    assert.ok(view.frames[0].equals(jpeg))
    view.send({ type: 'input', e: { kind: 'key', action: 'down', key: 'a', code: 'KeyA' } })
    assert.equal((await until(() => has(dev, m => m.type === 'input'), 'input through Redis')).e.code, 'KeyA')
    dev.ws.terminate()
    assert.equal((await until(() => has(view, m => m.state === 'ended'), 'ended')).reason, 'lost')
  } finally {
    child.kill('SIGTERM')
  }
})

test('the Windows download page and installer', async () => {
  const app = await getApp()
  const page = await app.inject({ method: 'GET', url: '/remote-api/setup', headers: { host: 'localhost:3000' } })
  assert.equal(page.statusCode, 200)
  assert.match(page.body, /macaroonie-remote-setup\.cmd/)
  assert.match(page.headers['content-security-policy'], /default-src 'none'/)
  const ps1 = await app.inject({ method: 'GET', url: '/remote-api/windows/install.ps1', headers: { host: 'localhost:3000' } })
  assert.equal(ps1.statusCode, 200)
  assert.match(ps1.body, /namespace Macaroonie/, 'carries the program\'s source')
  assert.doesNotMatch(ps1.body, /__MACAROONIE_(API|REMOTE_CS)__/)
  assert.match(ps1.body, /http:\/\/localhost:3000/)
  const cmd = await app.inject({ method: 'GET', url: '/remote-api/windows/setup.cmd', headers: { host: 'localhost:3000' } })
  assert.match(cmd.headers['content-disposition'], /macaroonie-remote-setup\.cmd/)
  assert.ok(!/[^\r]\n/.test(cmd.body), 'Windows line endings')
  // The short address on the till host.
  const short = await app.inject({ method: 'GET', url: '/remote', headers: { host: 'pos.macaroonie.com', 'x-forwarded-proto': 'https' } })
  assert.equal(short.statusCode, 302)
  assert.equal(short.headers.location, '/remote-api/setup')
})

// The support person (Use) switches in with their office PIN on a tablet
// another account signed in and marked shared at the venue (outstanding 57,
// 18 Dec 2026).
async function sharedTablet(who, name) {
  const tablet = await ok(who.post('/api/shared-devices', { venue_id: V, name }), 'marks ' + name)
  const [me] = await sql`SELECT id FROM users WHERE tenant_id = ${ids.a} AND auth0_user_id = ${USER}`
  const sw = await ok(who.post('/api/shared-devices/act', { person: 'user:' + me.id, pin: '6283' }, { [DEVICE_HEADER]: tablet.token }), 'switched in')
  return { tablet, h: { [DEVICE_HEADER]: tablet.token, [ACT_HEADER]: sw.token } }
}
async function dropTablets(tablets) {
  for (const t of tablets) {
    if (t) await sql`DELETE FROM shared_devices WHERE id = ${t.device.id} AND tenant_id = ${ids.a}`
  }
}

test('on a shared tablet a session is the person\'s, never the signed-in account\'s', async () => {
  // Started on the owner's tablet: recorded as the person, who opens it and ends it.
  await startWs()
  const { agent, secret } = await linked({ name: 'Shared desk PC', consent: 'unattended' })
  const dev = await online(agent, secret)
  const made = {}
  try {
    await ok(user.put('/api/shared-devices/my-pin', { pin: '6283' }), 'support office PIN')
    const { tablet, h } = await sharedTablet(owner, 'Office tablet')
    made.tablet = tablet
    const s = await ok(owner.post(`/api/pos/remote/agents/${agent.id}/sessions`, {}, h), 'start')
    assert.equal(s.session.started_by, USER, 'the person, not the account')
    assert.equal(s.session.started_by_name, 'Sam Support')
    const view = viewerSocket(s.token)
    const asked = await until(() => has(dev, m => m.type === 'session.request' && m.session_id === s.session.id), 'request')
    assert.equal(asked.by, 'Sam Support', 'the device is told who')
    dev.send({ type: 'session.accept', session_id: asked.session_id })
    await until(() => has(view, m => m.state === 'connected'), 'the viewer opens for the person')
    await ok(owner.post(`/api/pos/remote/sessions/${s.session.id}/end`, {}, h), 'theirs to end')
    assert.equal((await until(() => has(view, m => m.state === 'ended'), 'ended')).reason, 'viewer')
  } finally {
    await dropTablets([made.tablet])
    await user.delete('/api/shared-devices/my-pin')
    await sql`UPDATE remote_sessions SET ended_at = now(), end_reason = 'viewer' WHERE agent_id = ${agent.id} AND ended_at IS NULL`
  }
})

test('on a shared tablet someone else\'s session needs Manage for the person, whoever signed the tablet in', async () => {
  // The owner's own session, started from their own device. The support
  // person (Use) switched in may not end it: not because the owner signed
  // the tablet in (its sub matched the account's), nor through the platform
  // admin's pass on a tablet a platform admin signed in.
  const { agent } = await linked({ name: 'Back desk PC' })
  const pa = as(PLATFORM, ids.a)
  const made = {}
  try {
    await ok(user.put('/api/shared-devices/my-pin', { pin: '6283' }), 'support office PIN')
    const [other] = await sql`
      INSERT INTO remote_sessions (tenant_id, venue_id, agent_id, started_by, started_by_name)
      VALUES (${ids.a}, ${V}, ${agent.id}, ${A.owner}, 'The owner') RETURNING id`
    const endIt = (who, headers) => who.post(`/api/pos/remote/sessions/${other.id}/end`, {}, headers)
    const stillGoing = async () => (await sql`SELECT ended_at FROM remote_sessions WHERE id = ${other.id}`)[0].ended_at === null

    const onOwners = await sharedTablet(owner, 'Office tablet')
    made.ownerTablet = onOwners.tablet
    assert.equal((await endIt(owner, onOwners.h)).status, 403, 'not on the owner\'s tablet')
    assert.ok(await stillGoing(), 'still going')

    const onPa = await sharedTablet(pa, 'Platform tablet')
    made.paTablet = onPa.tablet
    const flags = await ok(pa.get(`/api/pos/remote/venues/${V}`, undefined, onPa.h))
    assert.deepEqual([flags.can_use, flags.can_manage], [true, false], 'the person\'s own level, no platform admin pass')
    assert.equal((await endIt(pa, onPa.h)).status, 403, 'not on the platform admin\'s tablet')
    assert.ok(await stillGoing(), 'still going')

    // The platform admin in person still may.
    await ok(endIt(pa), 'the platform admin on their own device')
    assert.ok(!(await stillGoing()), 'ended')
  } finally {
    await dropTablets([made.ownerTablet, made.paTablet])
    await user.delete('/api/shared-devices/my-pin')
    await sql`UPDATE remote_sessions SET ended_at = now(), end_reason = 'viewer' WHERE agent_id = ${agent.id} AND ended_at IS NULL`
  }
})
