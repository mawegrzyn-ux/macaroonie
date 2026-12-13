// src/config/ws.js
// WebSocket server attached to the Fastify HTTP server.
// Staff connections are checked by the API's own token check (verifyAccessToken).
// Rooms are keyed by venue_id — each admin client subscribes to one venue.
// Broadcasts: booking.created | booking.updated | booking.deleted
//
// Usage from route handlers / webhook:
//   import { broadcast } from '../config/ws.js'
//   broadcast(venueId, { type: 'booking.created', data: booking })

//
// The API runs as several processes (PM2 cluster), and a client's socket is
// held by one of them. broadcast() delivers to this process's sockets and
// publishes on Redis; every other process relays it to its own sockets. If
// Redis is down, only this process's clients hear it (polling covers the rest).

import { WebSocketServer } from 'ws'
import IORedis from 'ioredis'
import { sql, systemSql, withTenant } from './db.js'
import { env } from './env.js'
import { permissionAtLeast } from './modules.js'
import { verifyAccessToken, levelsForUser } from '../middleware/auth.js'
import { verifyDevice } from '../routes/posApi.js'
import { verifyScreen } from '../services/screenAuth.js'
import { readLink } from '../services/previewLinks.js'
import { openAgent, openViewer } from '../services/remoteRelay.js'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
// setTimeout's longest wait is 2^31 - 1 ms (about 24.8 days). A staff socket
// whose token lasts longer closes after 24 days instead, and the admin
// reconnects with a token checked again.
const MAX_SOCKET_MS = 24 * 24 * 60 * 60 * 1000

// Map<venueId, Set<WebSocket>>
const rooms = new Map()

let wss = null

// ── Cross-process relay ──────────────────────────────────────
const CHANNEL = 'macaroonie:ws'
const ORIGIN  = `${process.pid}-${Math.random().toString(36).slice(2, 10)}`
let pub = null

function startRelay() {
  if (pub || !env.REDIS_URL) return
  let warned = false
  const quiet = err => {
    if (!warned) console.warn('[ws] Redis relay unavailable, live updates reach this process only:', err.message)
    warned = true
  }
  // Publishes fail fast while Redis is down rather than queue stale messages.
  pub = new IORedis(env.REDIS_URL, { enableOfflineQueue: false, maxRetriesPerRequest: 1 })
  const sub = new IORedis(env.REDIS_URL)
  pub.on('error', quiet)
  sub.on('error', quiet)
  pub.on('ready', () => { warned = false })
  sub.subscribe(CHANNEL).catch(quiet)
  sub.on('message', (_channel, raw) => {
    let m
    try { m = JSON.parse(raw) } catch { return }
    if (!m || m.origin === ORIGIN || typeof m.room !== 'string') return
    deliver(m.room, m.payload)
  })
}

/**
 * Attach WS server to an existing Fastify server instance.
 * Call once from server.js after app.listen().
 */
export function attachWss(httpServer) {
  startRelay()
  wss = new WebSocketServer({ server: httpServer, path: '/ws' })

  wss.on('connection', async (ws, req) => {
    const url    = new URL(req.url, `http://localhost`)

    // Remote access (migration 239, services/remoteRelay.js): a device's
    // live link (/ws?remote_agent=<id>&secret=<secret>) and a viewer's, one
    // per session (/ws?remote_view=<signed link>). They don't join rooms.
    const remoteAgent = url.searchParams.get('remote_agent')
    if (remoteAgent) { openAgent(ws, remoteAgent, url.searchParams.get('secret')).catch(() => ws.close(1011, 'Error')); return }
    const remoteView = url.searchParams.get('remote_view')
    if (remoteView) { openViewer(ws, remoteView).catch(() => ws.close(1011, 'Error')); return }

    // A paired till (docs/POS.md): /ws?pos_device=<id>&secret=<secret>.
    // Joins its venue's till room ('pos:<venueId>'), where the till API
    // announces new events ('pos.seq'), config changes and presence.
    const posDevice = url.searchParams.get('pos_device')
    if (posDevice) {
      const device = await verifyDevice(posDevice, url.searchParams.get('secret')).catch(() => null)
      if (!device) { ws.close(4003, 'Forbidden'); return }
      joinRoom(ws, 'pos:' + device.venue_id)
      // The device's heartbeat (pos/src/kiosk/store.js): a ping answered with
      // a pong, so a link that hangs is noticed within seconds. heartbeat: true
      // tells the device this server answers.
      ws.on('message', raw => {
        if (raw.length <= 32 && String(raw) === '{"type":"ping"}' && ws.readyState === ws.OPEN) ws.send('{"type":"pong"}')
      })
      ws.send(JSON.stringify({ type: 'connected', venueId: device.venue_id, heartbeat: true }))
      return
    }

    // A paired menu screen (migration 166): /ws?screen=<id>&secret=<secret>.
    // Its own room (identify, reload, removed, its settings changed), its
    // venue's screens (sold out), the tenant's screens (boards, playlists)
    // and the tenant's menus (published: menus.live).
    // (Not the live view's boards below, which name a screen too.)
    const screenId = url.searchParams.get('screen')
    if (screenId && !url.searchParams.has('board_live')) {
      const screen = await verifyScreen(screenId, url.searchParams.get('secret')).catch(() => null)
      if (!screen) { ws.close(4003, 'Forbidden'); return }
      joinRooms(ws, ['screen:' + screen.id, 'screens:' + screen.venue_id, 'screens-t:' + screen.tenant_id, 'menus:' + screen.tenant_id])
      ws.send(JSON.stringify({ type: 'connected', screenId: screen.id }))
      return
    }

    // The live kitchen view (Store tech > Kitchen screens > Live view,
    // pos/src/kitchen/Live.jsx): /ws?kitchen_live=<its signed link>. Joins the
    // venue's till room to hear that kitchen orders changed (pos.seq) and that
    // the setup changed (pos.config); the room carries signals only, and the
    // page sends nothing but pings (every 25 s, answered with a pong: that
    // keeps the link open through proxies that close quiet connections).
    const live = url.searchParams.get('kitchen_live')
    if (live) {
      const p = await readLink('kitchen_live', live).catch(() => null)
      const [venue] = p ? await systemSql`SELECT id FROM venues WHERE id = ${p.v} AND tenant_id = ${p.t} LIMIT 1`.catch(() => []) : []
      if (!venue) { ws.close(4003, 'Forbidden'); return }
      joinRoom(ws, 'pos:' + venue.id)
      ws.on('message', raw => {
        if (raw.length <= 32 && String(raw) === '{"type":"ping"}' && ws.readyState === ws.OPEN) ws.send('{"type":"pong"}')
      })
      ws.send(JSON.stringify({ type: 'connected', venueId: venue.id, heartbeat: true }))
      return
    }

    // The live view's order ready boards (screen/player.js in live mode, one
    // frame each): /ws?board_live=<the view's signed link>[&screen=<id>]. A
    // menu screen of the link's venue joins its screen's rooms (board,
    // playlist and menu changes, identify, reload); a plain board only the
    // venue's screens room (kitchen.board: the numbers changed). Signals
    // only: the frame only listens (a ping would be answered), and reads by
    // the same link.
    const boardLive = url.searchParams.get('board_live')
    if (boardLive) {
      const p = await readLink('kitchen_live', boardLive).catch(() => null)
      const [venue] = p ? await systemSql`SELECT id FROM venues WHERE id = ${p.v} AND tenant_id = ${p.t} LIMIT 1`.catch(() => []) : []
      if (!venue) { ws.close(4003, 'Forbidden'); return }
      const screenId = url.searchParams.get('screen')
      if (screenId) {
        const [screen] = /^[0-9a-f-]{36}$/i.test(screenId)
          ? await systemSql`SELECT id FROM screens WHERE id = ${screenId} AND venue_id = ${venue.id} AND tenant_id = ${p.t} LIMIT 1`.catch(() => [])
          : []
        if (!screen) { ws.close(4003, 'Forbidden'); return }
        joinRooms(ws, ['screen:' + screen.id, 'screens:' + venue.id, 'screens-t:' + p.t, 'menus:' + p.t])
      } else {
        joinRoom(ws, 'screens:' + venue.id)
      }
      ws.on('message', raw => {
        if (raw.length <= 32 && String(raw) === '{"type":"ping"}' && ws.readyState === ws.OPEN) ws.send('{"type":"pong"}')
      })
      ws.send(JSON.stringify({ type: 'connected', venueId: venue.id, heartbeat: true }))
      return
    }

    // The staff socket (the Timeline's live bookings, useRealtimeBookings):
    // /ws?token=<sign-in token>&venue=<id>. Its room carries every booking
    // with the guest's name, email, phone and notes, and the order events, so
    // anything that fails closes it: the token (the API's own check), then the
    // person by sub (never by email), then Bookings at View or above for
    // anyone but a platform admin. It closes itself when the token expires;
    // the admin reconnects with a fresh one and the checks run again.
    const token  = url.searchParams.get('token')
    const venueId = url.searchParams.get('venue')

    if (!token || !venueId) {
      ws.close(4001, 'Missing token or venue')
      return
    }

    let payload
    try {
      payload = await verifyAccessToken(token)
    } catch {
      ws.close(4001, 'Invalid token')
      return
    }
    let allowed
    try {
      allowed = await staffMayListen(payload.sub, venueId)
    } catch {
      ws.close(1011, 'Try again')
      return
    }
    if (!allowed) { ws.close(4003, 'Forbidden'); return }
    // Closed by the client while the checks ran: never join a room.
    if (ws.readyState !== ws.OPEN) return
    const left = Math.min(payload.exp * 1000 - Date.now(), MAX_SOCKET_MS)
    if (!(left > 0)) { ws.close(4001, 'Token expired'); return }

    joinRoom(ws, venueId)
    const expiry = setTimeout(() => ws.close(4001, 'Token expired'), left)
    ws.on('close', () => clearTimeout(expiry))
    ws.send(JSON.stringify({ type: 'connected', venueId }))
  })

  return wss
}

/**
 * May this sub hear a venue's staff room? A platform admin may; anyone else
 * needs an active users row in the venue's group, found by sub, whose role
 * has Bookings at View or above. An inactive group's venues are refused.
 * Throws when the database fails (the socket then closes).
 */
async function staffMayListen(sub, venueId) {
  if (typeof sub !== 'string' || !sub || !UUID_RE.test(venueId)) return false
  // System mode: the venue is what says which group this is.
  const [venue] = await systemSql`
    SELECT v.id, v.tenant_id FROM venues v
      JOIN tenants t ON t.id = v.tenant_id AND t.is_active = true
     WHERE v.id = ${venueId}
     LIMIT 1
  `
  if (!venue) return false
  const [platformAdmin] = await sql`
    SELECT id FROM platform_admins
     WHERE auth0_user_id = ${sub} AND is_active = true
     LIMIT 1
  `
  if (platformAdmin) return true
  const [user] = await withTenant(venue.tenant_id, tx => tx`
    SELECT id FROM users
     WHERE tenant_id = ${venue.tenant_id} AND auth0_user_id = ${sub} AND is_active = true
     LIMIT 1
  `)
  if (!user) return false
  const levels = await levelsForUser(venue.tenant_id, user.id, ['bookings'])
  return permissionAtLeast(levels.bookings, 'view')
}

function joinRoom(ws, room) {
  joinRooms(ws, [room])
}

function joinRooms(ws, list) {
  for (const room of list) {
    if (!rooms.has(room)) rooms.set(room, new Set())
    rooms.get(room).add(ws)
  }

  ws.on('close', () => {
    for (const room of list) {
      rooms.get(room)?.delete(ws)
      if (rooms.get(room)?.size === 0) rooms.delete(room)
    }
  })

  // Keepalive ping every 30s
  const ping = setInterval(() => {
    if (ws.readyState === ws.OPEN) ws.ping()
  }, 30_000)
  ws.on('close', () => clearInterval(ping))
}

function deliver(room, payload) {
  const clients = rooms.get(room)
  if (!clients) return
  for (const ws of clients) {
    if (ws.readyState === ws.OPEN) ws.send(payload)
  }
}

/**
 * Broadcast a message to all clients subscribed to a venue (or room), on
 * every API process. Safe to call even when no clients are connected.
 */
export function broadcast(venueId, message) {
  const payload = JSON.stringify(message)
  deliver(venueId, payload)
  if (pub?.status === 'ready') {
    pub.publish(CHANNEL, JSON.stringify({ origin: ORIGIN, room: venueId, payload })).catch(() => {})
  }
}
