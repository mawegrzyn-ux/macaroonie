// src/routes/screenApi.js
//
// The signage screens' player API, /screen-api (migration 166). A screen is a
// paired device, not a person (services/screenAuth.js).
//
//   POST /pairings              (no auth) a new pairing code for the screen
//                               to show: { id, code, secret, expires_at, link_url }
//                               (link_url: the installer app's page for the code, shown
//                               as a QR code; services/linkCodes.js)
//   GET  /pairings/:id          `Authorization: Pairing <secret>`:
//                               { status: 'waiting' | 'paired' | 'expired', screen_id }
//                               Once paired the screen signs in with
//                               `Screen <screen_id>.<the same secret>`.
//   GET  /config?version=       everything the screen shows (services/screenSvc.js);
//                               { unchanged: true } when the version matches
//   POST /heartbeat             { app_version, showing, viewport, error, clock } every
//                               minute: Screens shows online / what's on
//   POST /disconnect            the screen forgets its pairing (its settings panel): the
//                               secret stops working; Screens shows it not paired, and
//                               New device for this screen pairs it again with its boards
//   GET  /orders                order numbers for the Order status block (kitchen
//                               screens: services/kitchenSvc.js boardFor())
//   GET  /tech                  the venue's kit for the Store status block (28 Nov
//                               2026): shared/screenLayout.js blockTech(), the words its
//                               hexagons show (shared/techBoard.js screenTiles(): kind,
//                               name, tone, word, last seen, and until / then: when a
//                               tile's state runs out, so the screen ages it on its own
//                               clock) and the platform's light, with checked_at (the
//                               block says when an answer is old); only for a screen one of whose
//                               boards has the block (404 no_block otherwise); the
//                               tills and other kit only when a block's kit stamp
//                               says its placer has Store tech view, else the
//                               signage screens alone
//   GET  /time                  (no auth) { now } in ms: screens set their clock
//                               from a few of these (lowest round trip wins), so
//                               a wall's screens change boards together
//   GET  /live/config?token=&screen=<id> | &board=<board station id | all>&version=
//   GET  /live/orders?token=    the live kitchen view's order ready boards (Store
//                               tech > Kitchen screens > Live view): the player in
//                               live mode in a frame, its data by the view's signed
//                               link (kitchenSvc.js kitchenLiveToken()), never a
//                               screen's pairing. A venue's signage screen (its config,
//                               no venue hub) or a plain board (screenSvc.js
//                               liveBoardConfig()); the orders as boardFor() gives
//                               every screen.
//
// Live changes come over the WebSocket (/ws?screen=<id>&secret=<secret>):
// screens.changed, screens.sold_out, menus.live (all: fetch the config
// again), kitchen.board (fetch /orders), screen.identify, screen.reload,
// screen.removed.

import { z } from 'zod'
import { sql, withTenant, systemSql, tenantSql } from '../config/db.js'
import { serveVenue } from '../services/practice.js'
import { httpError } from '../middleware/error.js'
import {
  sha256, newSecret, newScreenCode, normaliseScreenCode, sameHash, verifyScreen, PAIRING_MINUTES,
  forgetScreen,
} from '../services/screenAuth.js'
import { screenConfig, liveScreenConfig, liveBoardConfig, screenBlocks } from '../services/screenSvc.js'
import { loadTechBoard } from '../services/techBoardSvc.js'
import { lightStatus } from '../services/platformStatus.js'
import { blockTech } from '../../../shared/screenLayout.js'
import { savePlays } from '../services/signageSvc.js'
import { hubFor } from '../services/hubFirstSvc.js'
import { linkCodeTaken, linkUrl } from '../services/linkCodes.js'
import { boardFor, readKitchenLiveToken } from '../services/kitchenSvc.js'

const UUID = z.string().uuid()

const DeviceInfo = z.object({
  width: z.number().int().min(0).max(20000).optional(),
  height: z.number().int().min(0).max(20000).optional(),
  dpr: z.number().min(0).max(10).optional(),
  ua: z.string().max(300).optional(),
  kiosk: z.boolean().optional(),
  app_version: z.string().max(40).optional(),
}).partial()

const lastSeen = new Map()
const lastMessages = new Map()

async function requireScreen(req, reply) {
  const m = /^Screen ([0-9a-f-]{36})\.([A-Za-z0-9_-]{20,})$/i.exec(req.headers.authorization || '')
  if (!m) return reply.code(401).send({ error: 'This screen isn\'t linked', code: 'not_paired' })
  const s = await verifyScreen(m[1], m[2])
  if (!s) return reply.code(401).send({ error: 'This screen isn\'t linked (or was removed)', code: 'not_paired' })
  if (!s.screens_enabled) return reply.code(403).send({ error: 'Digital signage is switched off for this restaurant', code: 'screens_off' })
  req.screen = s
  req.tenantId = s.tenant_id
  req.practiceVenue = s.practice ? s.venue_id : null
}

export default async function screenApiRoutes(app) {
  // ── Pairing (no auth: the code is typed into Screens by someone signed in) ──
  app.post('/pairings', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async req => {
    const body = z.object({ device: DeviceInfo.optional() }).parse(req.body || {})
    const secret = newSecret()
    await systemSql`DELETE FROM screen_pairings WHERE expires_at < now() - interval '1 day'`
    for (let i = 0; i < 6; i++) {
      const code = newScreenCode()
      const hash = sha256(normaliseScreenCode(code))
      // Never the code a till or kitchen screen is showing (the installer finds one device per code).
      if (await linkCodeTaken(systemSql, hash)) continue
      const [row] = await systemSql`
        INSERT INTO screen_pairings (code_hash, secret_hash, device_info, expires_at)
        VALUES (${hash}, ${sha256(secret)}, ${systemSql.json(body.device || {})},
                now() + make_interval(mins => ${PAIRING_MINUTES}))
        ON CONFLICT (code_hash) DO NOTHING
        RETURNING id, expires_at`
      if (row) return { id: row.id, code, secret, expires_at: row.expires_at, link_url: linkUrl(code) }
    }
    throw httpError(503, 'Couldn\'t make a code, try again')
  })

  // The server's clock, as close to the answer as possible (no database).
  app.get('/time', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
    reply.header('Cache-Control', 'no-store')
    return { now: Date.now() }
  })

  app.get('/pairings/:id', { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } }, async (req, reply) => {
    if (!UUID.safeParse(req.params.id).success) throw httpError(404, 'Not found')
    const m = /^Pairing ([A-Za-z0-9_-]{20,})$/.exec(req.headers.authorization || '')
    const [p] = await systemSql`SELECT id, secret_hash, expires_at, screen_id, claimed_at FROM screen_pairings WHERE id = ${req.params.id}`
    if (!p || !m || !sameHash(sha256(m[1]), p.secret_hash)) return reply.code(404).send({ error: 'Not found', status: 'expired' })
    if (p.screen_id) return { status: 'paired', screen_id: p.screen_id }
    if (new Date(p.expires_at) <= new Date()) return { status: 'expired' }
    return { status: 'waiting', expires_at: p.expires_at }
  })

  // The live kitchen view's order ready boards: read only, by the view's link.
  const LiveQuery = z.object({
    token: z.string().min(10).max(4000),
    screen: UUID.optional(),
    board: z.union([UUID, z.literal('all')]).optional(),
    version: z.string().max(40).optional(),
  })
  const liveLink = async (req, token) => {
    const p = token ? await readKitchenLiveToken(token).catch(() => null) : null
    if (!p) throw httpError(401, 'This live view has run out: open it again from Store tech, Kitchen screens', { code: 'link' })
    await serveVenue(req, p.tenantId, p.venueId)
    return p
  }
  app.get('/live/config', { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } }, async (req, reply) => {
    const q = LiveQuery.parse(req.query || {})
    if (!q.screen === !q.board) throw httpError(400, 'Name a screen or a board')
    const p = await liveLink(req, q.token)
    reply.header('Cache-Control', 'no-store')
    const config = await withTenant(p.tenantId, tx => q.screen
      ? liveScreenConfig(tx, p.tenantId, p.venueId, q.screen)
      : liveBoardConfig(tx, p.tenantId, p.venueId, q.board === 'all' ? null : q.board))
    if (!config) throw httpError(404, q.screen ? 'This screen isn\'t at this venue any more' : 'This board isn\'t in the kitchen any more', { code: 'gone' })
    const server_time = new Date().toISOString()
    if (q.version && q.version === config.version) return { unchanged: true, version: config.version, server_time }
    return { ...config, server_time }
  })
  app.get('/live/orders', { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } }, async (req, reply) => {
    const q = z.object({ token: z.string().min(10).max(4000) }).parse(req.query || {})
    const p = await liveLink(req, q.token)
    reply.header('Cache-Control', 'no-store')
    return { orders: await boardFor(p.tenantId, p.venueId, { clearMins: 120 }), server_time: new Date().toISOString() }
  })

  app.register(async scoped => {
    scoped.addHook('preHandler', requireScreen)

    scoped.get('/config', async req => {
      const s = req.screen
      const [config, hub] = await withTenant(s.tenant_id, async tx => [
        await screenConfig(tx, s.tenant_id, s.id),
        // Hub first (migration 218): an order ready board reads its numbers
        // from the venue hub when it can (outside the version: the hub's
        // address may move).
        await hubFor(tx, s.tenant_id, s.venue_id, { kind: 'screen', id: s.id, secretHash: s.secret_hash }),
      ])
      if (!config) throw httpError(401, 'This screen was removed')
      const server_time = new Date().toISOString()
      if (req.query.version && req.query.version === config.version) return { unchanged: true, version: config.version, server_time, hub }
      return { ...config, server_time, hub }
    })

    scoped.post('/disconnect', async req => {
      const s = req.screen
      await tenantSql(s.tenant_id)`UPDATE screens SET secret_hash = NULL WHERE id = ${s.id} AND tenant_id = ${s.tenant_id}`
      forgetScreen(s.id)
      return { ok: true }
    })

    // Order numbers for the Order status block (kitchen screens; services/kitchenSvc.js).
    scoped.get('/orders', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req, reply) => {
      const s = req.screen
      reply.header('Cache-Control', 'no-store')
      return { orders: await boardFor(s.tenant_id, s.venue_id, { clearMins: 120 }), server_time: new Date().toISOString() }
    })

    // The venue's kit for the Store status block: its own venue only, the
    // words the block draws only (no ids, addresses, serials or errors). The
    // tills and other kit only when a block was placed by someone who can see
    // them (Store tech view: the block's kit stamp, stampTechBlocks()), as the
    // Tech board shows them only to Store tech; the signage screens always.
    scoped.get('/tech', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) => {
      const s = req.screen
      reply.header('Cache-Control', 'no-store')
      const board = await withTenant(s.tenant_id, async tx => {
        const blocks = await screenBlocks(tx, s.tenant_id, s.id, 'tech_status')
        if (!blocks.length) return null
        return loadTechBoard(tx, s.tenant_id, s.venue_id, { kit: blocks.some(b => b.opts?.kit === true), screens: true })
      })
      if (!board) throw httpError(404, 'None of this screen\'s boards has a Store status block', { code: 'no_block' })
      const light = await lightStatus().catch(() => null)
      // The admin's previews draw the same (blockTech()), from the Tech board's own route.
      return { ...blockTech(board, { light }), checked_at: board.checked_at, server_time: new Date().toISOString() }
    })

    scoped.post('/heartbeat', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async req => {
      const s = req.screen
      const b = z.object({
        app_version: z.string().max(40).optional(),
        showing: z.object({
          design_id: UUID.nullable().optional(),
          name: z.string().max(120).nullable().optional(),
          playlist_item_id: UUID.nullable().optional(),
        }).nullable().optional(),
        viewport: z.object({ w: z.number().int().min(0).max(20000), h: z.number().int().min(0).max(20000) }).nullable().optional(),
        // The messages over its board now, so the office can say which screens have one.
        messages: z.array(UUID).max(20).optional(),
        error: z.string().max(300).nullable().optional(),
        config_version: z.string().max(40).nullable().optional(),
        offline_secs: z.number().int().min(0).max(10_000_000).optional(),
        clock: z.object({
          offset_ms: z.number().int().min(-1e10).max(1e10),
          rtt_ms: z.number().int().min(0).max(600_000),
        }).nullable().optional(),
      }).parse(req.body || {})
      // At most one write a minute per screen (several processes may each allow one).
      const seen = lastSeen.get(s.id) || 0
      const messages = b.messages || []
      if (Date.now() - seen > 50_000 || (lastMessages.get(s.id) ?? '') !== messages.join()) {
        lastSeen.set(s.id, Date.now())
        lastMessages.set(s.id, messages.join())
        const status = {
          showing: b.showing || null, messages, viewport: b.viewport || null, error: b.error || null,
          config_version: b.config_version || null, offline_secs: b.offline_secs ?? 0, clock: b.clock || null,
          at: new Date().toISOString(),
        }
        await tenantSql(s.tenant_id)`
          UPDATE screens SET last_seen_at = now(), app_version = COALESCE(${b.app_version ?? null}, app_version),
                 status = ${sql.json(status)}
           WHERE id = ${s.id} AND tenant_id = ${s.tenant_id}`
      }
      return { ok: true, server_time: new Date().toISOString() }
    })

    // How long it showed each thing each day, as it counted it (also while offline).
    scoped.post('/plays', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async req => {
      const s = req.screen
      const b = z.object({
        run: z.string().regex(/^[A-Za-z0-9-]{8,40}$/),
        rows: z.array(z.object({
          day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(d => Math.abs(Date.parse(d) - Date.now()) < 32 * 86400000, 'Not a day near today'),
          design_id: UUID,
          name: z.string().max(120).nullable().optional(),
          seconds: z.number().int().min(0).max(90000),
          times: z.number().int().min(0).max(100000),
        })).max(400),
      }).parse(req.body)
      await withTenant(s.tenant_id, tx => savePlays(tx, s, b.run, b.rows))
      return { ok: true }
    })
  })
}
