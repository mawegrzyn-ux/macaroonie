// src/routes/remoteAccess.js
//
// Store tech > Remote access (migration 239): /api/pos/remote. Module
// remote_access: View sees the devices and the record of sessions, Use
// connects, Manage links, renames, removes and decides whether a device asks.
//
//   GET    /venues/:venueId                 the venue's devices, removed ones, the last 100 sessions,
//                                           the Windows download page
//   POST   /venues/:venueId/link            { code, name?, consent?, agent_id? } link the device
//                                           showing the code (agent_id: a new code for one already here)
//   GET    /agents/:id                      one device (the viewer page)
//   PATCH  /agents/:id                      { name?, consent? }
//   DELETE /agents/:id                      remove: its link stops, an open session ends
//   POST   /agents/:id/sessions             { view_only? } start a session: { session, token }; the
//                                           viewer then opens /ws?remote_view=<token> within 2 minutes
//                                           (409 code 'offline' / 'busy')
//   POST   /sessions/:id/end                end a session (your own, or any with Manage)
//
// On a shared device a session is the person switched in's (an office PIN):
// started, opened and ended as them, never as the signed-in account, and a
// platform admin's pass is for the platform admin in person only
// (platformAdminInPerson(); outstanding 57, 18 Dec 2026).

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission, permissionLevel, platformAdminInPerson } from '../middleware/auth.js'
import { requireOwnVenue } from '../middleware/venue.js'
import { httpError } from '../middleware/error.js'
import { permissionAtLeast } from '../config/modules.js'
import {
  linkAgent, agentView, sessionView, openSessionOf, viewerToken, endSession, forgetAgent, personName, remoteSetupUrl, isUuid,
} from '../services/remoteSvc.js'
import { toAgent, stopSession } from '../services/remoteRelay.js'
import { CONSENTS, isOnline } from '../../../shared/remote.js'

const canView = requirePermission('remote_access', 'view')
const canUse = requirePermission('remote_access', 'use')
const canManage = requirePermission('remote_access', 'manage')

const Name = z.string().trim().min(1).max(60)
const Consent = z.enum(CONSENTS)

/**
 * Who starts or ends a session: the person switched in on a shared device
 * (their own sub; a till PIN never gets this far, the change needs an
 * office PIN), else the signed-in account.
 */
const actorSub = req => (req.acting ? req.acting.sub || null : req.user.sub)

async function ownAgent(tx, tenantId, id) {
  if (!isUuid(id)) throw httpError(404, 'Device not found')
  const [a] = await tx`SELECT * FROM remote_agents WHERE id = ${id} AND tenant_id = ${tenantId}`
  if (!a) throw httpError(404, 'Device not found')
  return a
}

export default async function remoteAccessRoutes(app) {
  app.addHook('preHandler', requireAuth)

  app.get('/venues/:venueId', { preHandler: [canView, requireOwnVenue()] }, async req => {
    const level = await permissionLevel(req, 'remote_access')
    return withTenant(req.tenantId, async tx => {
      const agents = await tx`
        SELECT * FROM remote_agents WHERE tenant_id = ${req.tenantId} AND venue_id = ${req.params.venueId}
         ORDER BY removed_at IS NOT NULL, lower(name), created_at`
      const open = await tx`
        SELECT DISTINCT ON (agent_id) * FROM remote_sessions
         WHERE tenant_id = ${req.tenantId} AND venue_id = ${req.params.venueId} AND ended_at IS NULL
           AND seen_at > now() - interval '2 minutes'
         ORDER BY agent_id, started_at DESC`
      const openBy = new Map(open.map(s => [s.agent_id, s]))
      const sessions = await tx`
        SELECT s.*, a.name AS agent_name FROM remote_sessions s
          JOIN remote_agents a ON a.id = s.agent_id AND a.tenant_id = s.tenant_id
         WHERE s.tenant_id = ${req.tenantId} AND s.venue_id = ${req.params.venueId}
         ORDER BY s.started_at DESC LIMIT 100`
      return {
        agents: agents.filter(a => !a.removed_at).map(a => agentView(a, openBy.get(a.id))),
        removed: agents.filter(a => a.removed_at).map(a => agentView(a)),
        sessions: sessions.map(sessionView),
        setup_url: remoteSetupUrl(),
        can_use: platformAdminInPerson(req) || permissionAtLeast(level, 'use'),
        can_manage: platformAdminInPerson(req) || permissionAtLeast(level, 'manage'),
      }
    })
  })

  app.post('/venues/:venueId/link', { preHandler: [canManage, requireOwnVenue()] }, async req => {
    const body = z.object({
      code: z.string().trim().min(4).max(20),
      name: Name.optional(),
      consent: Consent.optional(),
      agent_id: z.string().uuid().optional(),
    }).parse(req.body || {})
    const agent = await withTenant(req.tenantId, tx =>
      linkAgent(tx, req.tenantId, req.params.venueId, body, req.user.email || req.user.sub))
    return agentView(agent)
  })

  app.get('/agents/:id', { preHandler: canView }, async req => {
    const level = await permissionLevel(req, 'remote_access')
    return withTenant(req.tenantId, async tx => {
      const a = await ownAgent(tx, req.tenantId, req.params.id)
      const [v] = await tx`SELECT name FROM venues WHERE id = ${a.venue_id} AND tenant_id = ${req.tenantId}`
      return {
        ...agentView(a, await openSessionOf(tx, a.id)),
        venue_name: v?.name || null,
        can_use: platformAdminInPerson(req) || permissionAtLeast(level, 'use'),
      }
    })
  })

  app.patch('/agents/:id', { preHandler: canManage }, async req => {
    const body = z.object({ name: Name.optional(), consent: Consent.optional() }).parse(req.body || {})
    const a = await withTenant(req.tenantId, async tx => {
      const cur = await ownAgent(tx, req.tenantId, req.params.id)
      if (cur.removed_at) throw httpError(409, 'This device has been removed: link it again first')
      const [row] = await tx`
        UPDATE remote_agents SET name = ${body.name ?? cur.name}, consent = ${body.consent ?? cur.consent}
         WHERE id = ${cur.id} AND tenant_id = ${req.tenantId} RETURNING *`
      return row
    })
    forgetAgent(a.id)
    toAgent(a.id, { type: 'settings', name: a.name, consent: a.consent })
    return agentView(a)
  })

  app.delete('/agents/:id', { preHandler: canManage }, async req => {
    const { agent, open } = await withTenant(req.tenantId, async tx => {
      const cur = await ownAgent(tx, req.tenantId, req.params.id)
      const [agent] = await tx`
        UPDATE remote_agents SET removed_at = COALESCE(removed_at, now()), secret_hash = NULL, connected = false
         WHERE id = ${cur.id} AND tenant_id = ${req.tenantId} RETURNING *`
      const open = await tx`
        UPDATE remote_sessions SET ended_at = now(), end_reason = 'removed'
         WHERE agent_id = ${cur.id} AND tenant_id = ${req.tenantId} AND ended_at IS NULL RETURNING id`
      return { agent, open }
    })
    forgetAgent(agent.id)
    for (const s of open) stopSession(s.id, agent.id, 'removed')
    toAgent(agent.id, { type: 'removed' })
    return agentView(agent)
  })

  app.post('/agents/:id/sessions', { preHandler: canUse, config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const body = z.object({ view_only: z.boolean().optional() }).parse(req.body || {})
    const sub = actorSub(req)
    if (!sub) throw httpError(403, 'Connecting needs your office PIN on a shared device', { code: 'office_pin_needed' })
    const result = await withTenant(req.tenantId, async tx => {
      const a = await ownAgent(tx, req.tenantId, req.params.id)
      if (a.removed_at || !a.secret_hash) throw httpError(409, 'This device isn\'t linked: link it again with the code it shows', { code: 'unlinked' })
      if (!isOnline(a)) throw httpError(409, a.name + ' isn\'t online: check it is switched on and connected', { code: 'offline' })
      const open = await openSessionOf(tx, a.id)
      if (open) throw httpError(409, (open.started_by_name || 'Someone') + ' is connected to ' + a.name + ' now', { code: 'busy', session_id: open.id })
      // The person's name as the switch has it (their full name, else email), as personName() gives it.
      const by = req.acting ? req.acting.name : await personName(tx, req.tenantId, req.user)
      const [s] = await tx`
        INSERT INTO remote_sessions (tenant_id, venue_id, agent_id, started_by, started_by_name, view_only, asked)
        VALUES (${req.tenantId}, ${a.venue_id}, ${a.id}, ${sub}, ${by}, ${!!body.view_only}, ${a.consent === 'ask'})
        RETURNING *`
      return { session: { ...s, agent_name: a.name } }
    })
    // The viewer's link opens only for whoever started it (openViewer() matches started_by).
    const token = await viewerToken({ sessionId: result.session.id, tenantId: req.tenantId, sub })
    reply.code(201)
    return { session: sessionView(result.session), token }
  })

  app.post('/sessions/:id/end', { preHandler: canUse }, async req => {
    if (!isUuid(req.params.id)) throw httpError(404, 'Session not found')
    const level = await permissionLevel(req, 'remote_access')
    const s = await withTenant(req.tenantId, async tx => {
      const [s] = await tx`SELECT * FROM remote_sessions WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}`
      if (!s) throw httpError(404, 'Session not found')
      // Your own: the person switched in on a shared device, never the account
      // signed in on it; the platform admin's pass is theirs in person only.
      if (s.started_by !== actorSub(req) && !platformAdminInPerson(req) && !permissionAtLeast(level, 'manage')) {
        throw httpError(403, 'Only the person who connected, or someone who manages remote access, can end this session')
      }
      return s
    })
    if (!s.ended_at) {
      await endSession(s.id, 'viewer')
      stopSession(s.id, s.agent_id, 'viewer')
    }
    return { ok: true }
  })
}
