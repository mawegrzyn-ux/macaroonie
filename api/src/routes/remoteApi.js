// src/routes/remoteApi.js
//
// Remote access (migration 239), for the devices: /remote-api, reached on
// the till address (pos.<root>), which passes everything to the API.
//
//   POST /pairings                { platform, device? } (no auth) a code to show: { id, code, secret, expires_at }
//   GET  /pairings/:id            `Authorization: Pairing <secret>`: { status: 'waiting' | 'linked' | 'expired', ... }
//   GET  /me                      `Authorization: Remote <id>.<secret>`: the device as linked
//   POST /disconnect              the device leaves (its link stops; Store tech shows it Not linked)
//   GET  /setup                   the page a Windows PC opens to get Macaroonie Remote (pos.<root>/remote)
//   GET  /windows/setup.cmd       the file to download and open (asks to run as administrator)
//   GET  /windows/install.ps1     the installer it runs (carries the program's source, compiled on the PC)
//
// The device's live link is a WebSocket: /ws?remote_agent=<id>&secret=<secret>
// (services/remoteRelay.js).

import { z } from 'zod'
import { systemSql } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import { newPairing, pairingStatus, verifyAgent, forgetAgent, remoteApiOrigin } from '../services/remoteSvc.js'
import { stopSession, toAgent } from '../services/remoteRelay.js'
import { remoteInstallScript, remoteSetupPage } from '../services/remoteInstall.js'
import { REMOTE_PLATFORMS } from '../../../shared/remote.js'

/** The address a program installed from this request should use: the till
 *  address, or the address asked on a local test server. */
function apiFor(req) {
  const host = String(req.headers.host || '')
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) return req.protocol + '://' + host
  return remoteApiOrigin()
}

async function agentFrom(req) {
  const m = /^Remote ([0-9a-f-]{36})\.([A-Za-z0-9_-]{20,})$/i.exec(req.headers.authorization || '')
  const agent = m ? await verifyAgent(m[1], m[2]) : null
  if (!agent) throw httpError(401, 'This device isn\'t linked any more: link it again')
  return agent
}

export default async function remoteApiRoutes(app) {
  app.post('/pairings', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async (req, reply) => {
    const body = z.object({
      platform: z.enum(REMOTE_PLATFORMS),
      device: z.record(z.any()).optional(),
    }).parse(req.body || {})
    reply.code(201)
    return newPairing(body)
  })

  app.get('/pairings/:id', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
    const m = /^Pairing ([A-Za-z0-9_-]{20,})$/.exec(req.headers.authorization || '')
    const status = m ? await pairingStatus(req.params.id, m[1]) : null
    if (!status) return reply.code(404).send({ error: 'Not found', status: 'expired' })
    return status
  })

  app.get('/me', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async req => {
    const a = await agentFrom(req)
    return {
      agent_id: a.id, name: a.name, platform: a.platform, consent: a.consent,
      venue_name: a.venue_name, tenant_name: a.tenant_name,
    }
  })

  app.post('/disconnect', { config: { rateLimit: { max: 20, timeWindow: '1 minute' } } }, async req => {
    const a = await agentFrom(req)
    const open = await systemSql`
      UPDATE remote_sessions SET ended_at = now(), end_reason = 'device'
       WHERE agent_id = ${a.id} AND tenant_id = ${a.tenant_id} AND ended_at IS NULL RETURNING id`
    await systemSql`UPDATE remote_agents SET secret_hash = NULL, connected = false WHERE id = ${a.id} AND tenant_id = ${a.tenant_id}`
    forgetAgent(a.id)
    for (const s of open) stopSession(s.id, a.id, 'device')
    toAgent(a.id, { type: 'removed' })
    return { ok: true }
  })

  app.get('/setup', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) =>
    reply
      .header('content-type', 'text/html; charset=utf-8')
      .header('cache-control', 'no-cache')
      .header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
      .send(remoteSetupPage({ api: apiFor(req) })))

  app.get('/windows/install.ps1', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) =>
    reply.header('content-type', 'text/plain; charset=utf-8').header('cache-control', 'no-cache')
      .send(remoteInstallScript('ps1', apiFor(req))))

  app.get('/windows/setup.cmd', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) =>
    reply
      .header('content-type', 'application/octet-stream')
      .header('content-disposition', 'attachment; filename="macaroonie-remote-setup.cmd"')
      .header('cache-control', 'no-cache')
      .send(remoteInstallScript('cmd', apiFor(req))))
}
