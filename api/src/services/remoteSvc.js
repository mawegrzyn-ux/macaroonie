// src/services/remoteSvc.js
//
// Remote access (migration 239; the rules in shared/remote.js): devices,
// their link codes and sessions. The live links themselves (device and
// viewer WebSockets, relayed between API processes) are services/remoteRelay.js;
// the routes are routes/remoteApi.js (the devices, /remote-api) and
// routes/remoteAccess.js (Store tech, /api/pos/remote).
//
// A device is linked the way tills are: it asks for a code (POST
// /remote-api/pairings), shows it, and someone links it in Store tech. The
// device keeps the secret made with the code; only its sha256 is stored, on
// the pairing and then on the remote_agents row.

import crypto from 'node:crypto'
import { systemSql } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import { sha256, sameHash, newSecret } from './screenAuth.js'
import { makeLink, readLink } from './previewLinks.js'
import { deviceOrigin } from './platformHost.js'
import { LINK_MINUTES, newLinkCode, linkCodeHash, linkCodeTaken } from './linkCodes.js'
import { cleanInfo, isOnline, STALE_SECS, REMOTE_PLATFORMS, sessionState } from '../../../shared/remote.js'

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const isUuid = v => typeof v === 'string' && UUID_RE.test(v)

/** Where a device's program talks to: the till address (pos.<root>), which
 *  passes everything to the API, WebSockets included. */
export const remoteApiOrigin = () => deviceOrigin('terminal')
/** The page with the Windows program's download (pos.<root>/remote). */
export const remoteSetupUrl = () => remoteApiOrigin() + '/remote'

// ── Link codes ──────────────────────────────────────────────────

/** A code for a device to show: { id, code, secret, expires_at }. */
export async function newPairing({ platform, device }) {
  if (!REMOTE_PLATFORMS.includes(platform)) throw httpError(400, 'Unknown kind of device')
  const secret = newSecret()
  await systemSql`DELETE FROM remote_pairings WHERE expires_at < now() - interval '1 day' AND claimed_at IS NULL`
  for (let i = 0; i < 6; i++) {
    const code = newLinkCode()
    const hash = linkCodeHash(code)
    if (await linkCodeTaken(systemSql, hash)) continue
    const [row] = await systemSql`
      INSERT INTO remote_pairings (code_hash, secret_hash, platform, device_info, expires_at)
      VALUES (${hash}, ${sha256(secret)}, ${platform}, ${systemSql.json(cleanInfo(device))},
              now() + make_interval(mins => ${LINK_MINUTES}))
      ON CONFLICT (code_hash) DO NOTHING
      RETURNING id, expires_at`
    if (row) return { id: row.id, code, secret, expires_at: row.expires_at }
  }
  throw httpError(503, 'Couldn\'t make a code, try again')
}

/** What became of a code, asked by the device with its secret. */
export async function pairingStatus(id, secret) {
  if (!isUuid(id) || !secret) return null
  const [p] = await systemSql`SELECT id, secret_hash, expires_at, agent_id FROM remote_pairings WHERE id = ${id}`
  if (!p || !sameHash(sha256(secret), p.secret_hash)) return null
  if (p.agent_id) {
    const [a] = await systemSql`
      SELECT a.id, a.name, a.secret_hash, a.removed_at, v.name AS venue_name, t.name AS tenant_name
        FROM remote_agents a JOIN venues v ON v.id = a.venue_id AND v.tenant_id = a.tenant_id
        JOIN tenants t ON t.id = a.tenant_id
       WHERE a.id = ${p.agent_id}`
    // Linked, and still with this code's secret (not linked again or removed since).
    if (a && !a.removed_at && sameHash(a.secret_hash || '', p.secret_hash)) {
      return { status: 'linked', agent_id: a.id, name: a.name, venue_name: a.venue_name, tenant_name: a.tenant_name }
    }
    return { status: 'expired' }
  }
  if (new Date(p.expires_at) <= new Date()) return { status: 'expired' }
  return { status: 'waiting', expires_at: p.expires_at }
}

/**
 * Link the device showing `code` at a venue (a tenant's transaction): a new
 * device, or `agent_id` = one already here (a new code for the same PC or
 * tablet: it keeps its name and settings, the old link stops).
 */
export async function linkAgent(tx, tenantId, venueId, { code, name, consent, agent_id }, by) {
  const hash = linkCodeHash(code)
  const [p] = await tx`SELECT id, secret_hash, platform, device_info, expires_at, claimed_at FROM remote_pairings WHERE code_hash = ${hash} FOR UPDATE`
  if (!p) throw httpError(404, 'That code isn\'t right: check it against the device')
  if (p.claimed_at) throw httpError(409, 'That code has been used: the device shows a new one when it needs one')
  if (new Date(p.expires_at) <= new Date()) throw httpError(410, 'That code has run out: the device shows a new one')
  let agent
  if (agent_id) {
    const [a] = await tx`SELECT * FROM remote_agents WHERE id = ${agent_id} AND tenant_id = ${tenantId} AND venue_id = ${venueId}`
    if (!a) throw httpError(404, 'That device isn\'t at this venue')
    if (a.platform !== p.platform) throw httpError(422, 'That code is from ' + (p.platform === 'android' ? 'an Android tablet' : 'a Windows PC') + ', not the device picked')
    ;[agent] = await tx`
      UPDATE remote_agents
         SET secret_hash = ${p.secret_hash}, removed_at = NULL, connected = false, conn_id = NULL,
             info = info || ${tx.json(p.device_info || {})},
             name = COALESCE(${name ?? null}, name), consent = COALESCE(${consent ?? null}, consent)
       WHERE id = ${a.id} AND tenant_id = ${tenantId}
      RETURNING *`
  } else {
    if (!name) throw httpError(400, 'Give the device a name')
    ;[agent] = await tx`
      INSERT INTO remote_agents (tenant_id, venue_id, name, platform, consent, secret_hash, info, created_by)
      VALUES (${tenantId}, ${venueId}, ${name}, ${p.platform}, ${consent || 'ask'}, ${p.secret_hash},
              ${tx.json(p.device_info || {})}, ${by || null})
      RETURNING *`
  }
  await tx`UPDATE remote_pairings SET claimed_at = now(), agent_id = ${agent.id}, tenant_id = ${tenantId} WHERE id = ${p.id}`
  forgetAgent(agent.id)
  return agent
}

// ── A device signing in ─────────────────────────────────────────
// id -> { agent, at }: short, so a removed device stops within seconds
// (forgetAgent() clears it at once on this process). Only devices that
// exist are kept: an id nobody has is asked of the database each time, so
// ids a caller makes up (any well-formed one, before the secret is checked)
// never grow the cache. It holds at most one entry per linked device.
const cache = new Map()
const CACHE_MS = 15_000
export function forgetAgent(id) { cache.delete(id) }
/** For the tests: how many devices the cache holds. */
export const _agentCacheSize = () => cache.size

async function loadAgent(id) {
  const hit = cache.get(id)
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.agent
  if (hit) cache.delete(id)
  const [a] = await systemSql`
    SELECT a.*, v.name AS venue_name, t.name AS tenant_name, t.is_active AS tenant_active
      FROM remote_agents a JOIN venues v ON v.id = a.venue_id AND v.tenant_id = a.tenant_id
      JOIN tenants t ON t.id = a.tenant_id
     WHERE a.id = ${id}`
  if (a) cache.set(id, { agent: a, at: Date.now() })
  return a || null
}

/** The device row for an id and secret, or null (removed, disconnected, wrong secret). */
export async function verifyAgent(id, secret) {
  if (!isUuid(id) || !secret) return null
  const a = await loadAgent(id)
  if (!a || a.removed_at || !a.secret_hash || a.tenant_active === false) return null
  if (!sameHash(sha256(secret), a.secret_hash)) return null
  return a
}

// ── Presence ────────────────────────────────────────────────────

export async function markConnected(agentId, tenantId, connId) {
  await systemSql`UPDATE remote_agents SET connected = true, conn_id = ${connId}, last_seen_at = now() WHERE id = ${agentId} AND tenant_id = ${tenantId}`
}
export async function markDisconnected(agentId, tenantId, connId) {
  await systemSql`UPDATE remote_agents SET connected = false, last_seen_at = now() WHERE id = ${agentId} AND tenant_id = ${tenantId} AND conn_id = ${connId}`
}
export async function touchAgent(agentId, tenantId, connId) {
  await systemSql`UPDATE remote_agents SET last_seen_at = now(), connected = true WHERE id = ${agentId} AND tenant_id = ${tenantId} AND conn_id = ${connId}`
}
export async function saveAgentInfo(agentId, tenantId, info) {
  const clean = cleanInfo(info)
  if (!Object.keys(clean).length) return
  await systemSql`UPDATE remote_agents SET info = info || ${systemSql.json(clean)} WHERE id = ${agentId} AND tenant_id = ${tenantId}`
}

// ── What Store tech sees ────────────────────────────────────────

export function agentView(a, open = null) {
  return {
    id: a.id,
    venue_id: a.venue_id,
    name: a.name,
    platform: a.platform,
    consent: a.consent,
    info: a.info || {},
    linked: !!a.secret_hash,
    online: !!a.secret_hash && isOnline(a),
    last_seen_at: a.last_seen_at,
    created_at: a.created_at,
    removed_at: a.removed_at,
    session: open ? sessionView(open) : null,
  }
}

export function sessionView(s) {
  return {
    id: s.id,
    agent_id: s.agent_id,
    agent_name: s.agent_name ?? undefined,
    started_by: s.started_by,
    started_by_name: s.started_by_name,
    view_only: s.view_only,
    asked: s.asked,
    started_at: s.started_at,
    accepted_at: s.accepted_at,
    ended_at: s.ended_at,
    end_reason: s.end_reason,
    state: sessionState(s),
  }
}

// ── Sessions ────────────────────────────────────────────────────

/** A session that is open and still being looked after (its viewer's process writes seen_at). */
export async function openSessionOf(tx, agentId) {
  const [s] = await tx`
    SELECT * FROM remote_sessions
     WHERE agent_id = ${agentId} AND ended_at IS NULL AND seen_at > now() - make_interval(secs => ${STALE_SECS})
     ORDER BY started_at DESC LIMIT 1`
  return s || null
}

/** A signed link for the viewer's WebSocket: its session only, two minutes to connect. */
export function viewerToken({ sessionId, tenantId, sub }) {
  return makeLink('remote_view', { s: sessionId, t: tenantId, u: sub }, 2 / 60)
}
export async function readViewerToken(token) {
  const p = await readLink('remote_view', token)
  return p && isUuid(p.s) && isUuid(p.t) ? p : null
}

/** End a session if it is still open (any reason); true when this call ended it. */
export async function endSession(sessionId, reason) {
  const rows = await systemSql`
    UPDATE remote_sessions SET ended_at = now(), end_reason = ${reason}
     WHERE id = ${sessionId} AND ended_at IS NULL
    RETURNING id`
  return rows.length > 0
}
export async function acceptSession(sessionId) {
  await systemSql`UPDATE remote_sessions SET accepted_at = COALESCE(accepted_at, now()), seen_at = now() WHERE id = ${sessionId} AND ended_at IS NULL`
}
export async function touchSession(sessionId) {
  await systemSql`UPDATE remote_sessions SET seen_at = now() WHERE id = ${sessionId} AND ended_at IS NULL`
}

/**
 * The minute sweep (jobs/remote-sessions.js): sessions whose viewer's process
 * stopped looking after them, ended as lost. Returns them ({ id, agent_id }),
 * so the job can tell their devices.
 */
export async function endStaleSessions() {
  return systemSql`
    UPDATE remote_sessions SET ended_at = now(), end_reason = 'lost'
     WHERE ended_at IS NULL AND seen_at < now() - make_interval(secs => ${STALE_SECS})
    RETURNING id, agent_id`
}

/** Who is connecting, as the device shows it: their name, else their email. */
export async function personName(tx, tenantId, user) {
  const [u] = await tx`SELECT full_name, email FROM users WHERE auth0_user_id = ${user.sub} AND tenant_id = ${tenantId} LIMIT 1`
  return (u?.full_name || '').trim() || u?.email || user.email || 'Someone from Store tech'
}

export const connectionId = () => crypto.randomUUID()
