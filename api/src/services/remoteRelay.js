// src/services/remoteRelay.js
//
// Remote access's live links (migration 239; the messages in shared/remote.js).
// A device keeps a WebSocket open (/ws?remote_agent=<id>&secret=<secret>);
// a viewer in Store tech opens one per session (/ws?remote_view=<signed
// link>). The API runs as several processes, and the device's link and the
// viewer's may be held by different ones, so everything for a device goes to
// its Redis channel (macaroonie:remote:a:<agent id>) and everything for a
// viewer to its session's (macaroonie:remote:v:<session id>); a process
// listens only on the channels of the links it holds. A link held by this
// process is sent to directly. With Redis down only links on one process
// reach each other (the viewer then says the device didn't answer).
//
// The viewer's process looks after the session: it asks the device, waits
// for the answer (ASK_SECS, or ANSWER_SECS when the device doesn't ask),
// writes when it was allowed and ended (services/remoteSvc.js), and checks
// every input event (cleanInput()) before passing it on. The device's
// process passes on what the device sends while it has a session: pictures
// (binary), its screens, its state.

import IORedis from 'ioredis'
import { env } from '../config/env.js'
import { systemSql } from '../config/db.js'
import {
  verifyAgent, markConnected, markDisconnected, touchAgent, saveAgentInfo, readViewerToken,
  endSession, acceptSession, touchSession, connectionId,
} from './remoteSvc.js'
import {
  cleanInput, createGestureRecorder, QUALITIES, ASK_SECS, ANSWER_SECS, SEEN_EVERY_SECS, FRAME_MAX_BYTES, TEXT_MAX_BYTES, END_REASONS,
} from '../../../shared/remote.js'

const PREFIX = 'macaroonie:remote:'
// How long the viewer waits for the device's answer (tests shorten it).
export const _timing = { ask: ASK_SECS * 1000, answer: ANSWER_SECS * 1000 }
// agent id -> { ws, tenantId, connId, sessionId, touched }
const agents = new Map()
// session id -> the viewer's state (see openViewer())
const viewers = new Map()

let pub = null
let sub = null
function redis() {
  if (pub || !env.REDIS_URL) return
  let warned = false
  const quiet = err => {
    if (!warned) console.warn('[remote] Redis relay unavailable, remote access links reach this process only:', err.message)
    warned = true
  }
  pub = new IORedis(env.REDIS_URL, { enableOfflineQueue: false, maxRetriesPerRequest: 1, lazyConnect: false })
  sub = new IORedis(env.REDIS_URL)
  pub.on('error', quiet)
  sub.on('error', quiet)
  pub.on('ready', () => { warned = false })
  sub.on('messageBuffer', (channelBuf, buf) => {
    const channel = channelBuf.toString()
    if (!buf || buf.length < 1) return
    const binary = buf[0] === 1
    const body = buf.subarray(1)
    if (channel.startsWith(PREFIX + 'a:')) {
      if (binary) return
      const msg = parse(body)
      if (msg) toLocalAgent(channel.slice(PREFIX.length + 2), msg)
    } else if (channel.startsWith(PREFIX + 'v:')) {
      toLocalViewer(channel.slice(PREFIX.length + 2), binary ? body : parse(body), binary)
    }
  })
}
const listen = ch => { if (sub) sub.subscribe(PREFIX + ch).catch(() => {}) }
const stopListening = ch => { if (sub) sub.unsubscribe(PREFIX + ch).catch(() => {}) }
function publish(ch, data, binary) {
  if (pub?.status !== 'ready') return false
  const head = Buffer.from([binary ? 1 : 0])
  const body = binary ? Buffer.from(data) : Buffer.from(JSON.stringify(data))
  pub.publish(PREFIX + ch, Buffer.concat([head, body])).catch(() => {})
  return true
}

function parse(data) {
  if (!data || data.length > TEXT_MAX_BYTES) return null
  try {
    const m = JSON.parse(String(data))
    return m && typeof m === 'object' && typeof m.type === 'string' ? m : null
  } catch { return null }
}
const sendJson = (ws, m) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(m)) }

// ── To a device / to a viewer, wherever its link is ─────────────

/** Send a message to a device's link, on this process or through Redis. */
export function toAgent(agentId, msg) {
  if (agents.has(agentId)) return toLocalAgent(agentId, msg), true
  return publish('a:' + agentId, msg, false)
}
function toViewer(sessionId, data, binary = false) {
  if (viewers.has(sessionId)) return toLocalViewer(sessionId, data, binary), true
  return publish('v:' + sessionId, data, binary)
}

function toLocalAgent(agentId, msg) {
  const a = agents.get(agentId)
  if (!a) return
  if (msg.type === 'session.request') a.sessionId = msg.session_id
  if (msg.type === 'session.end') {
    if (msg.session_id !== a.sessionId) return
    a.sessionId = null
  }
  if (msg.type === 'removed') {
    sendJson(a.ws, { type: 'removed' })
    a.ws.close(4004, 'Removed')
    return
  }
  if ((msg.type === 'input' || msg.type === 'ack' || msg.type === 'quality') && msg.session_id !== a.sessionId) return
  sendJson(a.ws, msg)
}

function toLocalViewer(sessionId, data, binary) {
  const v = viewers.get(sessionId)
  if (!v) return
  if (binary) {
    // Pictures only once allowed, and never queue up behind a slow viewer.
    if (v.state === 'connected' && v.ws.readyState === v.ws.OPEN && v.ws.bufferedAmount < 8 * 1024 * 1024) v.ws.send(data, { binary: true })
    return
  }
  const m = data
  if (!m) return
  if (m.type === 'session.accept') return v.accepted()
  if (m.type === 'session.decline') return v.finish('declined')
  if (m.type === 'session.end') return v.finish(END_REASONS[m.reason] ? m.reason : 'device')
  if (m.type === 'screen' || m.type === 'status') return sendJson(v.ws, m)
}

// ── A device's link ─────────────────────────────────────────────

export async function openAgent(ws, id, secret) {
  // Messages that arrive while the device is being checked wait.
  const early = []
  let onMessage = null
  ws.on('message', (d, isBinary) => (onMessage ? onMessage(d, isBinary) : early.length < 20 && early.push([d, isBinary])))
  redis()
  const agent = await verifyAgent(id, secret).catch(() => null)
  if (!agent) { ws.close(4003, 'Forbidden'); return }
  if (ws.readyState !== ws.OPEN) return
  const old = agents.get(agent.id)
  if (old && old.ws !== ws) old.ws.close(4009, 'Replaced by a newer link')
  const entry = { ws, tenantId: agent.tenant_id, connId: connectionId(), sessionId: null, touched: Date.now() }
  agents.set(agent.id, entry)
  listen('a:' + agent.id)
  await markConnected(agent.id, agent.tenant_id, entry.connId).catch(() => {})

  onMessage = (data, isBinary) => {
    if (isBinary) {
      if (entry.sessionId && data.length <= FRAME_MAX_BYTES) toViewer(entry.sessionId, data, true)
      return
    }
    const m = parse(data)
    if (!m) return
    if (m.type === 'ping') {
      sendJson(ws, { type: 'pong' })
      if (Date.now() - entry.touched > 60_000) {
        entry.touched = Date.now()
        touchAgent(agent.id, agent.tenant_id, entry.connId).catch(() => {})
      }
      return
    }
    if (m.type === 'hello') { saveAgentInfo(agent.id, agent.tenant_id, m.info).catch(() => {}); return }
    if (m.type === 'status') {
      saveAgentInfo(agent.id, agent.tenant_id, { control: !!m.control, sharing: m.sharing }).catch(() => {})
      if (entry.sessionId) toViewer(entry.sessionId, { type: 'status', control: !!m.control })
      return
    }
    if (!entry.sessionId || m.session_id !== entry.sessionId) return
    if (m.type === 'screen') {
      const n = v => Math.max(0, Math.min(20000, Math.round(Number(v) || 0)))
      const screens = Array.isArray(m.screens) ? m.screens.slice(0, 8).map(s => ({ w: n(s?.w), h: n(s?.h), primary: !!s?.primary })) : []
      toViewer(entry.sessionId, { type: 'screen', w: n(m.w), h: n(m.h), screens, index: Number.isInteger(m.index) ? m.index : 0 })
    } else if (m.type === 'session.accept') {
      toViewer(entry.sessionId, { type: 'session.accept' })
    } else if (m.type === 'session.decline') {
      toViewer(entry.sessionId, { type: 'session.decline' })
      entry.sessionId = null
    } else if (m.type === 'session.end') {
      // Stopped at the device (the reason is ours, not the device's).
      toViewer(entry.sessionId, { type: 'session.end', reason: 'device' })
      entry.sessionId = null
    }
  }
  for (const [d, b] of early.splice(0)) onMessage(d, b)

  ws.on('close', () => {
    if (agents.get(agent.id) === entry) {
      agents.delete(agent.id)
      stopListening('a:' + agent.id)
    }
    if (entry.sessionId) toViewer(entry.sessionId, { type: 'session.end', reason: 'lost' })
    markDisconnected(agent.id, agent.tenant_id, entry.connId).catch(() => {})
  })
  const ping = setInterval(() => { if (ws.readyState === ws.OPEN) ws.ping() }, 30_000)
  ws.on('close', () => clearInterval(ping))

  sendJson(ws, {
    type: 'connected', heartbeat: true, agent_id: agent.id, name: agent.name, platform: agent.platform,
    venue_name: agent.venue_name, tenant_name: agent.tenant_name, consent: agent.consent,
  })
}

// ── A viewer's link ─────────────────────────────────────────────

export async function openViewer(ws, token) {
  const early = []
  let onMessage = null
  ws.on('message', (d, isBinary) => (onMessage ? onMessage(d, isBinary) : early.length < 20 && early.push([d, isBinary])))
  redis()
  const p = await readViewerToken(token).catch(() => null)
  const [s] = p ? await systemSql`
    SELECT s.*, a.name AS agent_name, a.consent, a.platform, a.removed_at, t.name AS tenant_name
      FROM remote_sessions s JOIN remote_agents a ON a.id = s.agent_id AND a.tenant_id = s.tenant_id
      JOIN tenants t ON t.id = s.tenant_id
     WHERE s.id = ${p.s} AND s.tenant_id = ${p.t} AND s.started_by = ${p.u}`.catch(() => []) : []
  if (!s || s.ended_at || s.accepted_at || s.removed_at || viewers.has(s.id)) { ws.close(4003, 'Forbidden'); return }
  if (ws.readyState !== ws.OPEN) return

  const ask = s.consent === 'ask'
  const v = { ws, agentId: s.agent_id, state: 'asking', done: false, timer: null, seen: null, inputs: 0, second: 0, gestures: createGestureRecorder() }
  viewers.set(s.id, v)
  listen('v:' + s.id)

  v.finish = reason => {
    if (v.done) return
    v.done = true
    clearTimeout(v.timer)
    clearInterval(v.seen)
    if (viewers.get(s.id) === v) {
      viewers.delete(s.id)
      stopListening('v:' + s.id)
    }
    endSession(s.id, reason).catch(() => {})
    if (!['declined', 'device', 'lost'].includes(reason)) toAgent(s.agent_id, { type: 'session.end', session_id: s.id, reason })
    sendJson(ws, { type: 'state', state: 'ended', reason })
    if (ws.readyState === ws.OPEN) ws.close(1000, 'Ended')
  }
  v.accepted = () => {
    if (v.done || v.state === 'connected') return
    v.state = 'connected'
    clearTimeout(v.timer)
    acceptSession(s.id).catch(() => {})
    sendJson(ws, { type: 'state', state: 'connected', view_only: s.view_only })
  }

  onMessage = (data, isBinary) => {
    if (isBinary || v.done) return
    const m = parse(data)
    if (!m) return
    if (m.type === 'ping') return sendJson(ws, { type: 'pong' })
    if (m.type === 'end') return v.finish('viewer')
    if (v.state !== 'connected') return
    if (m.type === 'ack') return toAgent(s.agent_id, { type: 'ack', session_id: s.id })
    if (m.type === 'quality') {
      if (QUALITIES[m.value]) toAgent(s.agent_id, { type: 'quality', session_id: s.id, value: m.value })
      return
    }
    if (m.type === 'input' && !s.view_only) {
      // At most 200 input events a second: a held key or a dragged mouse is far less.
      const sec = Math.floor(Date.now() / 1000)
      if (sec !== v.second) { v.second = sec; v.inputs = 0 }
      if (++v.inputs > 200) return
      const e = cleanInput(m.e)
      if (!e || (e.kind === 'nav' && s.platform !== 'android') || (e.kind === 'sas' && s.platform !== 'windows')) return
      // Android plays whole gestures: a pointer's down, moves and up (or a
      // wheel notch) become one tap, long press or swipe (shared/remote.js).
      if (s.platform === 'android' && (e.kind === 'pointer' || e.kind === 'wheel')) {
        const g = v.gestures.push(e)
        if (g) toAgent(s.agent_id, { type: 'input', session_id: s.id, e: { kind: 'gesture', ...g } })
        return
      }
      toAgent(s.agent_id, { type: 'input', session_id: s.id, e })
    }
  }
  for (const [d, b] of early.splice(0)) onMessage(d, b)
  ws.on('close', () => v.finish('viewer'))

  v.seen = setInterval(() => { touchSession(s.id).catch(() => {}) }, SEEN_EVERY_SECS * 1000)
  v.timer = setTimeout(() => v.finish(ask ? 'no_answer' : 'offline'), ask ? _timing.ask : _timing.answer)
  sendJson(ws, { type: 'state', state: 'asking', ask, device: s.agent_name, platform: s.platform, view_only: s.view_only, seconds: ask ? ASK_SECS : ANSWER_SECS })
  touchSession(s.id).catch(() => {})
  toAgent(s.agent_id, {
    type: 'session.request', session_id: s.id, by: s.started_by_name || 'Someone from Store tech',
    group: s.tenant_name, view_only: s.view_only, ask,
  })
}

/** End a session from outside its viewer (Store tech's End, a device removed). */
export function stopSession(sessionId, agentId, reason) {
  toViewer(sessionId, { type: 'session.end', reason })
  toAgent(agentId, { type: 'session.end', session_id: sessionId, reason })
}

/** Tests: the links this process holds. */
export const _local = { agents, viewers }
