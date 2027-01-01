// src/routes/posApi.js
//
// The till app's API, /pos-api (docs/POS.md). A till is a paired device,
// not a signed-in user: it sends `Authorization: Device <device id>.<secret>`
// on every call. People on the till are identified by their PIN, checked on
// the till itself (shared/pos/pin.js); events carry their staff id and the
// sequencer checks what their POS role allows.
//
//   POST /pairings              { app?, device? } (no auth) a code for this device to show, with a
//                               QR code to the installer app: { id, code, secret, expires_at, link_url }
//                               (migration 184; someone signed in links it: POST /api/pos/venues/:id/link,
//                               from Store tech or the installer). The one way a device is set up
//   POST /pair                  { code, app? } -> { device_id, secret, ... }   (no auth). Only the hand-over
//                               code of POST /move, typed in by the app at the new address. `app` is the
//                               kind the address runs: a code for another kind is refused, naming its address
//   GET  /pairings/:id          `Authorization: Pairing <secret>`: { status: 'waiting' | 'paired' |
//                               'expired' }; once paired the device signs in as `Device <id>.<the same secret>`
//   POST /disconnect            the device forgets its pairing (its settings): the secret stops
//                               working, Store tech shows it not linked; linking a device showing a code sets it up again
//   POST /move                  a kitchen screen or kiosk still on another address moves to its
//                               own: a one-time pairing code (10 minutes) for its address
//   GET  /kiosk-preview?token=  a kiosk design's preview config (the signed link is the key, services/kioskSvc.js)
//   GET  /kiosk-share?token=    a kiosk design's shared preview (its lasting link, migration 187): the
//                               config plus { share: design, venue, company names }; counts the view
//   GET  /kitchen-test?token=   the kitchen test bench's data (signed link, services/kitchenSvc.js kitchenTestData())
//   GET  /kitchen-live?token=   the live kitchen view's setup: the kitchen screen's config and the venue's
//                               kitchen screens (signed link, kitchenLiveData()), can_bump; /kitchen-live/sync?token=&since=
//                               its kitchen orders, as GET /kitchen/sync
//   POST /kitchen-live/events?token=  { screen_id, events }: kitchen taps from the live view while its
//                               Allow bumping switch is on (a link made with Store tech manage only),
//                               each sent as the view's own screen ('live:<screen>'), as POST /events
//   GET  /me                    this till and its venue
//   GET  /config?version=       everything the till needs offline (unchanged: true when version matches);
//                               a kitchen screen (kind 'kds') gets the kitchen's config instead, a
//                               customer display (kind 'display') its design (services/displaySvc.js), a
//                               self-order kiosk (kind 'kiosk') its menus, design and languages
//                               (a kiosk may only call /me, /config and /events). A till's or kiosk's
//                               reply always carries sold_out and prices (an unchanged one too)
//   GET  /live                  { sold_out, prices } for a till or kiosk, pulled every 30 s: sold out
//                               now, and a stamp of what sets prices (a new one: fetch /config)
//   GET  /sync?since=<seq>      events and changed checks since seq; reset: true with all open checks;
//                               numbers: this till's highest numbers today (shared/pos/numbers.js),
//                               which a till that lost its storage carries on from
//   GET  /kitchen/sync?since=   kitchen orders since seq (shared/pos/kitchen.js; services/kitchenSvc.js),
//                               and flow: the kitchen flow in use { id, switched_at, switched_by }
//   PUT  /kitchen/flow          { flow_id } the same switch as a kitchen.flow_switched event from this
//                               screen, answered at once (migration 177; not when Store tech turned it
//                               off for that screen). The kitchen screen itself sends the event
//   POST /events                { events: [...] } -> per-event results, in order (till and kitchen
//                               events, kitchen.flow_switched from a kitchen screen; kitchen.order_in /
//                               order_status are refused from devices)
//   GET  /checks?status=closed  recent closed checks (reopen, refund, reprint)
//   GET  /checks/:id            one check
//   GET  /reports/day?day_id=   X report (the open day) or a past day's Z; waiting: the venue's
//                               devices with changes not sent yet or not heard from lately
//   Every call may say X-Pos-Pending: <n>, how many changes the device hasn't sent yet
//   GET  /days                  recent trading days
//   POST /presence              { check_id, staff_id } who has which check open (soft lock)
//   GET  /print-jobs            the venue's print queue
//   PUT  /sold-out/:itemId      { sold_out: 'today' | 'indefinite' | false, staff_id, approved_by? }
//                               (role permission sold_out; services/soldOut.js, online only)
//   POST /print-jobs/claim      takes queued jobs for the printers it prints for (migration
//                               191): a venue hub, the network printers (connection 'hub') and
//                               the USB printers plugged into it (migration 195); a till or
//                               kitchen screen, the printers plugged into it
//   POST /print-jobs/:id/status { status: 'printed' | 'failed', error }
//   POST /hub/status            a venue hub's report: its version, each printer's state, info
//                               about itself (computer, USB printers found, updates)
//   GET  /hub/release           (no auth) the hub's latest version: { version, sha256, size, url }
//   GET  /hub/release.tgz       (no auth) the hub's code (services/hubRelease.js)
//   GET  /hub/install.sh | /hub/install.ps1   (no auth) the hub's installer for Linux / Windows,
//                               with this cloud's address filled in
//   GET  /hub/setup             (no auth) the page a mini PC opens to download the installer
//                               (pos.<domain>/hub redirects here, routes/posSite.js)
//   GET  /hub/setup.cmd | /hub/setup.sh   (no auth) the downloads: a Windows file to double-click
//                               (asks to run as administrator, runs install.ps1, opens the hub's
//                               page) and install.sh, which runs itself with sudo from a file
//   POST /card/payments         { check_id?, payment_id, amount, tip?, staff_id? } start a payment on the
//                               device's card machine (migration 193, services/cardSvc.js); a kiosk sends
//                               no check (it pays before its order exists)
//   GET  /card/payments?check_id=  this check's card attempts (resume after a reload)
//   GET  /card/payments/:id     how it is going (asks the provider at most every 1.2 s)
//   POST /card/payments/:id/cancel | /signature { accepted } | /test { result: approve | decline }
//   POST /card/refunds          { sale_id, check_id, refund_id, amount, staff_id, approved_by?, purpose }
//                               money back to the card (role permission refund, or void to take it off)
//   POST /vouchers/lookup | /vouchers/holds[/:holdId/release | /keep] | /vouchers/issues[/:issueId/release]
//                               gift vouchers (migration 330, routes/voucherPos.js): a code looked up, a
//                               spend held, a voucher sale reserved on a check (the code in the body)
//
// The cloud sequences every venue's events until a venue hub is installed;
// the hub will serve this same API on the LAN (the till's transport picks
// the hub when it can reach it).

import crypto from 'node:crypto'
import { z } from 'zod'
import { sql, withTenant, systemSql, tenantSql } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import { broadcast } from '../config/ws.js'
import {
  tillConfig, hubConfig, liveFields, sequencer, sha256, normaliseCode, newDeviceSecret, loadDayChecks, fillReconFromDay, dayReport, loadTillStaff, openPairing,
} from '../services/posSvc.js'
import { deviceOrigin } from '../services/platformHost.js'
import { hubRelease, installScript, hubSetupPage } from '../services/hubRelease.js'
import { LINK_MINUTES, newLinkCode, linkCodeHash, linkCodeTaken, linkUrl } from '../services/linkCodes.js'
import { readSeat, startSeat } from '../services/deviceSeats.js'
import { dayFigures } from '../../../shared/pos/reports.js'
import { permissionProblem } from '../../../shared/pos/permissions.js'
import { withoutVoucherCode, voidProblem } from '../../../shared/pos/checks.js'
import { deviceEvent } from '../../../shared/pos/deviceRules.js'
import { printJobKey } from '../../../shared/pos/printing.js'
import { KITCHEN_DEVICE_EVENTS, BUMP_KINDS, FLOW_SWITCH_OFF } from '../../../shared/pos/kitchen.js'
import { cleanTaps, TAPS_KEEP_DAYS } from '../../../shared/pos/tillTaps.js'
import { kioskConfig, visitConfig, readPreviewToken, previewDevice } from '../services/kioskSvc.js'
import { saveVisits, MAX_VISITS } from '../services/kioskJourneySvc.js'
import { kioskReceipt, sendWaitingReceipts } from '../services/receiptSvc.js'
import { findAnywhere, serveVenue } from '../services/practice.js'
import { settleChangedChecks } from '../services/loyaltySvc.js'
import { settleChangedVoucherChecks } from '../services/tillVouchers.js'
import { hubFor, hubContext, hubSync, hubTime, HUB_DEVICE_KINDS } from '../services/hubFirstSvc.js'
import { loyaltyDeviceRoutes } from './loyaltyPos.js'
import { voucherDeviceRoutes } from './voucherPos.js'
import { displayDeviceRoutes } from './displayApi.js'
import { phoneDeviceRoutes } from './phoneOrders.js'
import { takesPhoneOrders } from '../services/phoneOrderSvc.js'
import { displayConfig, displaysForTill } from '../services/displaySvc.js'
import { setSoldOut, soldOutItemIds, announceSoldOut } from '../services/soldOut.js'
import { kdsConfig, kitchenSync, onlineMoves, applyOnlineMoves, switchFlow, readKitchenTestToken, kitchenTestData, readKitchenLiveToken, kitchenLiveData } from '../services/kitchenSvc.js'
import {
  startSale, refreshPayment, devicePayment, devicePayments, cancelSale, answerSignature, simulateSale, startRefund, paymentView, cardMachineOf,
} from '../services/cardSvc.js'
import { jobsWithLogos } from '../services/printDesignSvc.js'
import { loadBusinessNames } from '../services/businessNamesSvc.js'
import { JOB_DEVICE_KINDS } from '../../../shared/pos/printing.js'

const UUID = z.string().uuid()
const CHECK_ID = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/)
const MAX_BATCH = 200
const SYNC_WINDOW = 500

// ── Device auth ──────────────────────────────────────────────────

const deviceCache = new Map()   // id -> { device, at }
const CACHE_MS = 30_000

export function forgetDevice(id) { deviceCache.delete(id) }

function sameHash(a, b) {
  if (!a || !b || a.length !== b.length) return false
  return crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b))
}

async function loadDevice(id, { fresh = false } = {}) {
  const hit = deviceCache.get(id)
  if (!fresh && hit && Date.now() - hit.at < CACHE_MS) return hit.device
  const [d] = await findAnywhere('a device by its id', tx => tx`
    SELECT d.id, d.tenant_id, d.venue_id, d.kind, d.name, d.short_code, d.secret_hash, d.revoked_at, d.settings, d.scene_place,
           t.is_active AS tenant_active,
           COALESCE((SELECT m.is_enabled FROM tenant_modules m WHERE m.tenant_id = d.tenant_id AND m.module_key = 'pos_setup'), true) AS pos_enabled,
           EXISTS (SELECT 1 FROM practice_venues p WHERE p.venue_id = d.venue_id) AS practice
      FROM pos_devices d
      JOIN tenants t ON t.id = d.tenant_id
     WHERE d.id = ${id}
     LIMIT 1`)
  if (d) deviceCache.set(id, { device: d, at: Date.now() })
  return d || null
}

/** The paired device for `Device <id>.<secret>`, or null. Used by the WebSocket too. */
export async function verifyDevice(id, secret) {
  if (!UUID.safeParse(id).success || !secret) return null
  const hash = sha256(secret)
  const remembered = deviceCache.has(id)
  let d = await loadDevice(id)
  // Another process gave it a new key since (a device linked again, or taken over in the live restaurant).
  if (remembered && d && !sameHash(hash, d.secret_hash)) d = await loadDevice(id, { fresh: true })
  if (!d || d.revoked_at || !d.secret_hash || !d.tenant_active) return null
  return sameHash(hash, d.secret_hash) ? d : null
}

const lastSeen = new Map()
// Changes a device says it hasn't sent yet (X-Pos-Pending), written when they change.
const lastPending = new Map()

const KIOSK_ROUTES = new Set(['GET /pos-api/me', 'GET /pos-api/config', 'GET /pos-api/live', 'POST /pos-api/events', 'POST /pos-api/disconnect', 'POST /pos-api/move',
  'POST /pos-api/kiosk/journeys', 'POST /pos-api/kiosk/receipts', 'POST /pos-api/display/show',
  'POST /pos-api/loyalty/lookup', 'POST /pos-api/loyalty/redemptions', 'POST /pos-api/loyalty/redemptions/:id/release',
  // Gift vouchers (migration 330): a kiosk looks a code up and holds a money voucher for its order.
  'POST /pos-api/vouchers/lookup', 'POST /pos-api/vouchers/holds', 'POST /pos-api/vouchers/holds/:holdId/release',
  'POST /pos-api/vouchers/holds/:holdId/keep',
  'POST /pos-api/card/payments', 'GET /pos-api/card/payments/:id', 'POST /pos-api/card/payments/:id/cancel', 'POST /pos-api/card/payments/:id/test'])
// A venue hub (hub/) prints and reports, and at a hub-first location keeps a
// copy of the venue (migration 218): its context, the cloud's log, its events.
const HUB_ROUTES = new Set(['GET /pos-api/me', 'GET /pos-api/config', 'POST /pos-api/print-jobs/claim', 'POST /pos-api/print-jobs/:id/status',
  'POST /pos-api/hub/status', 'POST /pos-api/disconnect', 'GET /pos-api/hub/context', 'GET /pos-api/hub/sync', 'POST /pos-api/hub/events'])
// A collected ticket nobody reported on (the device went off) is collected again.
const CLAIM_STALE = '2 minutes'

// A customer display (migration 440) faces the public: its design, what its
// till shows the guest, and what the guest enters.
const DISPLAY_ROUTES = new Set(['GET /pos-api/me', 'GET /pos-api/config', 'POST /pos-api/disconnect', 'POST /pos-api/move', 'GET /pos-api/display/now', 'POST /pos-api/display/entries'])

const KIND_NAME = { terminal: 'a till', kds: 'a kitchen screen', kiosk: 'a self-order kiosk', hub: 'a venue hub', display: 'a customer display' }

// What a device says about itself with its link code (shown in the installer).
const LinkDeviceInfo = z.object({
  width: z.number().int().min(0).max(20000).optional(),
  height: z.number().int().min(0).max(20000).optional(),
  dpr: z.number().min(0).max(10).optional(),
  ua: z.string().max(300).optional(),
  app_version: z.string().max(40).optional(),
}).partial()
const DEVICE_APPS = ['terminal', 'kds', 'kiosk', 'display']

// A venue hub's report (hub/src/service.js report()): what it says about itself.
const HubReport = z.object({
  app_version: z.string().max(40).nullable().optional(),
  printers: z.array(z.object({
    id: UUID,
    online: z.boolean(),
    paper_low: z.boolean().default(false),
    paper_out: z.boolean().default(false),
    cover_open: z.boolean().default(false),
    error: z.string().max(200).nullable().optional(),
  })).max(50).default([]),
  info: z.object({
    hostname: z.string().max(100).nullable().optional(),
    os: z.string().max(120).nullable().optional(),
    platform: z.string().max(20).nullable().optional(),
    arch: z.string().max(20).nullable().optional(),
    node: z.string().max(20).nullable().optional(),
    addresses: z.array(z.string().max(60)).max(20).default([]),
    status_port: z.number().int().min(1).max(65535).nullable().optional(),
    // Hub first (migration 218): the port devices on the venue network use,
    // and how its copy of the venue stands.
    lan_port: z.number().int().min(1).max(65535).nullable().optional(),
    mirror: z.object({
      on: z.boolean().optional(),
      rev: z.number().int().min(0).optional(),
      cloud_seq: z.number().int().min(0).optional(),
      pending: z.number().int().min(0).optional(),
      to_send: z.number().int().min(0).optional(),
      conflicts: z.number().int().min(0).optional(),
      devices: z.number().int().min(0).optional(),
      last_upload_at: z.string().max(40).nullable().optional(),
      last_follow_at: z.string().max(40).nullable().optional(),
      error: z.string().max(200).nullable().optional(),
    }).optional(),
    local_printers: z.array(z.object({
      id: z.string().max(200),
      name: z.string().max(120),
      model: z.string().max(120).nullable().optional(),
      escpos: z.boolean().optional(),
      path: z.string().max(200).nullable().optional(),
    })).max(20).default([]),
    update: z.object({
      updates: z.enum(['auto', 'manual']).optional(),
      available: z.string().max(40).nullable().optional(),
      state: z.string().max(20).optional(),
      error: z.string().max(200).nullable().optional(),
      at: z.string().max(40).nullable().optional(),
    }).optional(),
  }).optional(),
})
// What can show a link code: the apps, and the venue hub (it has no address of its own).
const CODE_APPS = [...DEVICE_APPS, 'hub']

async function requireDevice(req, reply) {
  const m = /^Device ([0-9a-f-]{36})\.([A-Za-z0-9_-]{20,})$/i.exec(req.headers.authorization || '')
  if (!m) return reply.code(401).send({ error: 'This till isn\'t linked', code: 'not_paired' })
  const d = await verifyDevice(m[1], m[2])
  if (!d) return reply.code(401).send({ error: 'This till isn\'t linked (or was removed)', code: 'not_paired' })
  if (!d.pos_enabled) return reply.code(403).send({ error: 'The till is switched off for this restaurant', code: 'pos_off' })
  // A kiosk is a public screen: it reads its own config and sends its own
  // orders, nothing else (no other checks, reports, print queue or sold out).
  const route = req.method + ' ' + (req.routeOptions?.url || req.routerPath)
  if (d.kind === 'kiosk' && !KIOSK_ROUTES.has(route)) {
    return reply.code(403).send({ error: 'A kiosk can\'t do this', code: 'kiosk' })
  }
  if (d.kind === 'display' && !DISPLAY_ROUTES.has(route)) {
    return reply.code(403).send({ error: 'A customer display can\'t do this', code: 'display' })
  }
  if (d.kind === 'hub' && !HUB_ROUTES.has(route)) {
    return reply.code(403).send({ error: 'A venue hub can\'t do this', code: 'hub' })
  }
  req.posDevice = d
  req.tenantId = d.tenant_id
  req.practiceVenue = d.practice ? d.venue_id : null
  // Members and vouchers are the group's real ones (docs/PRACTICE_LOCATION.md 3).
  if (d.practice && /^\/pos-api\/(loyalty|vouchers)\//.test(req.routeOptions?.url || '')) {
    return reply.code(422).send({ error: 'Loyalty and gift vouchers aren\'t used at the practice location', code: 'practice' })
  }
  const pendingHeader = req.headers['x-pos-pending']
  if (pendingHeader != null) {
    const pending = Math.max(0, Math.min(100000, parseInt(pendingHeader, 10) || 0))
    if (lastPending.get(d.id) !== pending) {
      lastPending.set(d.id, pending)
      tenantSql(d.tenant_id)`UPDATE pos_devices SET pending_changes = ${pending}, pending_at = now() WHERE id = ${d.id}`
        .catch(e => req.log.warn({ err: e }, 'pos pending update failed'))
    }
  }
  const seen = lastSeen.get(d.id) || 0
  if (Date.now() - seen > 60_000) {
    lastSeen.set(d.id, Date.now())
    const version = String(req.headers['x-pos-version'] || '').slice(0, 40) || null
    tenantSql(d.tenant_id)`UPDATE pos_devices SET last_seen_at = now(), app_version = COALESCE(${version}, app_version) WHERE id = ${d.id}`
      .catch(e => req.log.warn({ err: e }, 'pos last_seen update failed'))
  }
}

// ── Presence (soft locks) ────────────────────────────────────────

const presence = new Map()   // venueId -> Map(deviceId -> { check_id, staff_id, at, device_name })
const PRESENCE_MS = 45_000

function presenceFor(venueId) {
  const map = presence.get(venueId)
  if (!map) return []
  const now = Date.now()
  const out = []
  for (const [deviceId, p] of map) {
    if (now - p.at > PRESENCE_MS) { map.delete(deviceId); continue }
    if (p.check_id) out.push({ device_id: deviceId, ...p })
  }
  return out
}

// ── Routes ───────────────────────────────────────────────────────

/**
 * A till's or kiosk's highest numbers today, as the sequencer saw them
 * (shared/pos/numbers.js), and the open trading day's date: a device counts
 * under that day while it is open (a day not closed by the next morning
 * keeps its numbers going), under its own clock's date once it is closed.
 */
async function deviceNumbers(d) {
  const q = tenantSql(d.tenant_id)
  const [[st], [day]] = await Promise.all([
    q`SELECT device_numbers FROM pos_venue_state WHERE venue_id = ${d.venue_id} AND tenant_id = ${d.tenant_id}`,
    q`SELECT business_date::text AS business_date FROM pos_days WHERE tenant_id = ${d.tenant_id} AND venue_id = ${d.venue_id} AND closed_at IS NULL LIMIT 1`,
  ])
  return { numbers: st?.device_numbers?.[d.id] || null, trading_day: day?.business_date || null }
}

// Not heard from for this long (but today): it may have changes made offline.
const QUIET_MINUTES = 10

/**
 * The venue's other devices that may hold changes not sent yet, for closing
 * the day: those that said so (X-Pos-Pending) and those not heard from lately.
 */
async function devicesWaiting(tx, d) {
  const rows = await tx`
    SELECT id, name, kind, short_code, pending_changes, pending_at, last_seen_at FROM pos_devices
     WHERE tenant_id = ${d.tenant_id} AND venue_id = ${d.venue_id} AND id <> ${d.id}
       AND kind IN ('terminal', 'kiosk', 'kds') AND revoked_at IS NULL AND secret_hash IS NOT NULL
       AND (pending_changes > 0
            -- One used from the office's picture says so while it is open; closed, it isn't at the venue to look at.
            OR (scene_place IS NULL AND last_seen_at < now() - make_interval(mins => ${QUIET_MINUTES}) AND last_seen_at > now() - interval '18 hours'))
     ORDER BY name`
  return rows.map(r => ({
    id: r.id, name: r.name, kind: r.kind, short_code: r.short_code,
    pending: r.pending_changes || 0, last_seen_at: r.last_seen_at,
  }))
}

async function currentDay(tx, tenantId, venueId) {
  const [day] = await tx`
    SELECT id, business_date::text AS business_date, opened_at FROM pos_days
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND closed_at IS NULL LIMIT 1`
  return day || null
}

/**
 * The address a hub installed from this request should use: the till
 * address (pos.<domain>), or the address asked on a local test server.
 */
function hubApi(req) {
  const host = String(req.headers.host || '')
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) return req.protocol + '://' + host
  return deviceOrigin('terminal')
}

export default async function posApiRoutes(app) {
  // ── The venue hub's code and installers (no auth; services/hubRelease.js) ──
  // The code holds no secrets (the till app's is public too); a hub checks
  // the download against the sha256 in its own config before using it.
  app.get('/hub/release', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async () => {
    const r = hubRelease()
    return { version: r.version, sha256: r.sha256, size: r.size, url: '/pos-api/hub/release.tgz' }
  })
  app.get('/hub/release.tgz', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) => {
    const r = hubRelease()
    return reply
      .header('content-type', 'application/gzip')
      .header('content-disposition', `attachment; filename="macaroonie-hub-${r.version.replace(/[^\w.-]/g, '_')}.tgz"`)
      .header('x-hub-version', r.version)
      .header('cache-control', 'no-cache')
      .send(r.buffer)
  })
  for (const kind of ['sh', 'ps1']) {
    app.get('/hub/install.' + kind, { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) =>
      reply.header('content-type', 'text/plain; charset=utf-8').header('cache-control', 'no-cache').send(installScript(kind, hubApi(req))))
  }
  // The files people download on the mini PC (pos.<domain>/hub): a Windows
  // setup file to double-click, and the Linux installer to run with sh.
  for (const [kind, file] of [['cmd', 'macaroonie-hub-setup.cmd'], ['sh', 'macaroonie-hub-setup.sh']]) {
    app.get('/hub/setup.' + kind, { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req, reply) =>
      reply
        .header('content-type', 'application/octet-stream')
        .header('content-disposition', `attachment; filename="${file}"`)
        .header('cache-control', 'no-cache')
        .send(installScript(kind, hubApi(req))))
  }
  app.get('/hub/setup', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req, reply) => {
    const ua = String(req.headers['user-agent'] || '')
    return reply
      .header('content-type', 'text/html; charset=utf-8')
      .header('cache-control', 'no-cache')
      .header('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
      .send(hubSetupPage({ api: hubApi(req), windowsFirst: /Windows/i.test(ua) || !/Linux|X11/i.test(ua) }))
  })

  // ── Move hand-over (no auth: the one-time code is the key) ───────
  // A device moving to its own address (POST /move below) hands this code
  // to the app there, which pairs as the same device. People never type
  // these: a device is set up by the code it shows (/pairings).
  app.post('/pair', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async req => {
    const body = z.object({
      code: z.string().min(4).max(20),
      // The kind of device the address runs (pos/src/lib/appHost.js); none
      // (a test or local address) takes any kind.
      app: z.enum(DEVICE_APPS).optional(),
      app_version: z.string().max(40).optional(),
      user_agent: z.string().max(300).optional(),
    }).parse(req.body)
    const hash = sha256(normaliseCode(body.code))
    const bad = () => httpError(422, 'That code isn\'t right or has run out: move the device again from its old address, or link it with the code it shows')
    const [found] = await findAnywhere('a device by its code', tx => tx`
      SELECT id, kind FROM pos_devices
       WHERE pairing_code_hash = ${hash} AND pairing_expires_at > now() AND revoked_at IS NULL`)
    if (!found) throw bad()
    // Each kind of device has its own address: a code for a kitchen screen
    // typed on the till's address would leave the kitchen screen running
    // from the wrong place. The code stays usable on the right address.
    if (body.app && found.kind !== body.app) {
      const url = deviceOrigin(found.kind)
      const err = httpError(422, `This code is for ${KIND_NAME[found.kind] || 'another device'}: open ${url.replace(/^https?:\/\//, '')} on this device and type it there`)
      err.code = 'wrong_address'
      err.errors = [{ device_kind: found.kind, url }]
      throw err
    }
    const secret = newDeviceSecret()
    const [d] = await findAnywhere('the device that code found', tx => tx`
      UPDATE pos_devices
         SET secret_hash = ${sha256(secret)}, pairing_code_hash = NULL, pairing_expires_at = NULL, paired_at = now(),
             last_seen_at = now(), app_version = ${body.app_version ?? null}, user_agent = ${body.user_agent ?? null}
       WHERE id = ${found.id} AND pairing_code_hash = ${hash} AND pairing_expires_at > now() AND revoked_at IS NULL
       RETURNING id, tenant_id, venue_id, kind, name, short_code`)
    if (!d) throw bad()
    deviceCache.delete(d.id)
    await serveVenue(req, d.tenant_id, d.venue_id)
    const [v] = await tenantSql(d.tenant_id)`SELECT name FROM venues WHERE id = ${d.venue_id} AND tenant_id = ${d.tenant_id}`
    return { device_id: d.id, secret, name: d.name, kind: d.kind, short_code: d.short_code, venue_id: d.venue_id, venue_name: v?.name || null }
  })

  // ── Link codes (migration 184; services/linkCodes.js) ───────────
  // The device shows a code and a QR code to the installer app; someone
  // signed in links it (POST /api/pos/venues/:venueId/link). The secret is
  // made here, given to the device only, and kept as its hash.
  // Limits are per address, and a venue's devices share one: room for a
  // dozen being set up at once, each polling every 4 s.
  app.post('/pairings', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async req => {
    const body = z.object({ app: z.enum(CODE_APPS).optional(), device: LinkDeviceInfo.optional(), seat: z.string().max(1400).optional() }).parse(req.body || {})
    // Switched on in the live restaurant's picture: the code is for that place, and at one
    // that has its device already it starts as that, with `linked` (services/deviceSeats.js).
    const seat = body.seat ? await readSeat(body.seat) : null
    if (body.seat && !seat) throw httpError(401, 'This device has been open too long: switch it off and on again in the live restaurant')
    if (seat && body.app && body.app !== seat.app) throw httpError(422, 'Another kind of device stands here')
    const secret = newDeviceSecret()
    await systemSql`DELETE FROM pos_pairings WHERE expires_at < now() - interval '1 day'`
    for (let i = 0; i < 6; i++) {
      const code = newLinkCode()
      const hash = linkCodeHash(code)
      if (await linkCodeTaken(systemSql, hash)) continue
      const [row] = await systemSql`
        INSERT INTO pos_pairings (code_hash, secret_hash, app, device_info, expires_at, seat_venue_id, seat_place)
        VALUES (${hash}, ${sha256(secret)}, ${body.app ?? seat?.app ?? null}, ${systemSql.json(body.device || {})},
                now() + make_interval(mins => ${LINK_MINUTES}), ${seat?.venueId ?? null}, ${seat?.place ?? null})
        ON CONFLICT (code_hash) DO NOTHING
        RETURNING id, expires_at`
      if (!row) continue
      const linked = await startSeat(seat, { pairingId: row.id, secretHash: sha256(secret), info: body.device })
      if (linked) forgetDevice(seat.deviceId)
      return { id: row.id, code, secret, expires_at: row.expires_at, link_url: linkUrl(code), linked }
    }
    throw httpError(503, 'Couldn\'t make a code, try again')
  })

  app.get('/pairings/:id', { config: { rateLimit: { max: 240, timeWindow: '1 minute' } } }, async (req, reply) => {
    if (!UUID.safeParse(req.params.id).success) throw httpError(404, 'Not found')
    const m = /^Pairing ([A-Za-z0-9_-]{20,})$/.exec(req.headers.authorization || '')
    const [p] = await systemSql`SELECT id, secret_hash, expires_at, device_id FROM pos_pairings WHERE id = ${req.params.id}`
    if (!p || !m || !sameHash(sha256(m[1]), p.secret_hash)) return reply.code(404).send({ error: 'Not found', status: 'expired' })
    if (p.device_id) {
      const [d] = await findAnywhere('the device its code was linked as', tx => tx`
        SELECT d.id, d.venue_id, d.kind, d.name, d.short_code, d.secret_hash, d.revoked_at, v.name AS venue_name, t.name AS tenant_name
          FROM pos_devices d JOIN venues v ON v.id = d.venue_id AND v.tenant_id = d.tenant_id
          JOIN tenants t ON t.id = d.tenant_id
         WHERE d.id = ${p.device_id}`)
      // Linked, and still with this code's secret (not linked again or removed since).
      if (d && !d.revoked_at && sameHash(d.secret_hash, p.secret_hash)) {
        return { status: 'paired', device_id: d.id, name: d.name, kind: d.kind, short_code: d.short_code, venue_id: d.venue_id, venue_name: d.venue_name, tenant_name: d.tenant_name }
      }
      return { status: 'expired' }
    }
    if (new Date(p.expires_at) <= new Date()) return { status: 'expired' }
    return { status: 'waiting', expires_at: p.expires_at }
  })

  // The kiosk design editor's live preview (Store tech > Kiosks): the link
  // the admin made is the key (services/kioskSvc.js, 12 hours). A preview
  // never places orders; the editor sends unsaved changes to the preview
  // itself (postMessage), so this only gives the menu and the saved design.
  app.get('/kiosk-preview', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async req => {
    const p = await readPreviewToken(req.query.token)
    if (!p) throw httpError(401, 'This preview link has run out: open the preview again from Store tech')
    await serveVenue(req, p.tenantId, p.venueId)
    return withTenant(p.tenantId, async tx => {
      if (p.visitId) {
        // A guest's visit played back as they saw it (Kiosk analytics, migration 401).
        const config = await visitConfig(tx, p.tenantId, p.visitId)
        if (!config) throw httpError(404, 'This visit can\'t be played back any more')
        return config
      }
      const device = previewDevice(p)
      const [d] = await tx`SELECT id FROM kiosk_designs WHERE id = ${p.designId} AND tenant_id = ${p.tenantId}`
      if (!d) throw httpError(404, 'Kiosk design not found')
      return kioskConfig(tx, p.tenantId, p.venueId, device, { preview: true, menuVersion: p.menuVersion })
    })
  })

  // A kiosk design's lasting link for people outside the group (Share in the
  // kiosk designer, migration 187). The token is the key: found in system
  // mode (it names its tenant), then everything else in that tenant. Like the
  // editor's preview it never places an order; the app ignores design
  // messages in this mode, so what is shown is the design as saved. The
  // share page's company is the group's Brand name from the names rule
  // (loadBusinessNames(), docs/BUSINESS_NAMES.md decision 11), read live:
  // the Account name only while no Brand name is set, and never a
  // location's own Site name (that names its web pages only).
  app.get('/kiosk-share', { config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async req => {
    const token = String(req.query.token || '')
    if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) throw httpError(404, 'This preview link isn\'t right: check you have all of it')
    const [d] = await systemSql`
      SELECT id, tenant_id, name, share_venue_id, share_stream_id, share_menu, share_expires_at
        FROM kiosk_designs WHERE share_token = ${token}`
    if (!d) throw httpError(404, 'This preview link doesn\'t work any more: ask for a new one')
    if (d.share_expires_at && new Date(d.share_expires_at) <= new Date()) throw httpError(410, 'This preview link has run out: ask for a new one')
    if (!d.share_venue_id) throw httpError(404, 'This preview isn\'t set up any more: ask for a new link')
    await serveVenue(req, d.tenant_id, d.share_venue_id)
    const out = await withTenant(d.tenant_id, async tx => {
      const [v] = await tx`SELECT v.name FROM venues v WHERE v.id = ${d.share_venue_id} AND v.tenant_id = ${d.tenant_id}`
      if (!v) throw httpError(404, 'This preview isn\'t set up any more: ask for a new link')
      const names = await loadBusinessNames(tx, d.tenant_id)
      const device = previewDevice({ designId: d.id, streamId: d.share_stream_id })
      const config = await kioskConfig(tx, d.tenant_id, d.share_venue_id, device, { preview: true, menuVersion: d.share_menu })
      await tx`UPDATE kiosk_designs SET share_views = share_views + 1, share_last_viewed_at = now() WHERE id = ${d.id} AND tenant_id = ${d.tenant_id}`
      return { ...config, share: { design: d.name, venue: v.name, company: names?.brand.name || null, expires_at: d.share_expires_at, menu: config.menu_version } }
    })
    return out
  })

  // The kitchen test bench (Store tech > Kitchen screens > Test the kitchen):
  // the link the admin made is the key (8 hours). It only reads the venue's
  // kitchen setup and dishes; the bench runs its pretend kitchen in the
  // browser, so test orders never reach the real screens or the reports.
  app.get('/kitchen-test', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async req => {
    const p = await readKitchenTestToken(req.query.token)
    if (!p) throw httpError(401, 'This test link has run out: open the test kitchen again from Store tech, Kitchen screens')
    await serveVenue(req, p.tenantId, p.venueId)
    const data = await withTenant(p.tenantId, tx => kitchenTestData(tx, p.tenantId, p.venueId))
    return { ...data, expires_at: p.expiresAt }
  })

  // The live kitchen view (Store tech > Kitchen screens > Live view): the
  // link the admin made is the key (12 hours). Its setup, then its kitchen
  // orders as a kitchen screen gets them. It sends kitchen taps only while its
  // Allow bumping switch is on, and only with a link made by someone with
  // Store tech manage (can_bump).
  const liveLink = async req => {
    const p = await readKitchenLiveToken(req.query.token)
    if (!p) throw httpError(401, 'This live view has run out: open it again from Store tech, Kitchen screens', { code: 'link' })
    await serveVenue(req, p.tenantId, p.venueId)
    return p
  }
  app.get('/kitchen-live', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async req => {
    const p = await liveLink(req)
    const data = await withTenant(p.tenantId, tx => kitchenLiveData(tx, p.tenantId, p.venueId))
    return { ...data, can_bump: p.canBump, expires_at: p.expiresAt, server_time: new Date().toISOString() }
  })
  // Kitchen taps from the live view (bump, done, tick off, recall, remake,
  // rush, collected), the same events a kitchen screen sends, decided by the
  // sequencer the same way. Each goes as the view's own screen ('live:<screen
  // or station id>', never the real device's id: the real screen then hears
  // the change like any other screen's), and an online order it finishes says
  // the live view did it, with the email of the person who made the link.
  const LiveEvents = z.object({ screen_id: UUID, events: z.array(z.record(z.any())).min(1).max(MAX_BATCH) })
  app.post('/kitchen-live/events', { bodyLimit: 2 * 1024 * 1024, config: { rateLimit: { max: 240, timeWindow: '1 minute' } } }, async req => {
    const p = await liveLink(req)
    if (!p.canBump) {
      throw httpError(403, 'This live view link can only watch. Open the live view again from Store tech, Kitchen screens (with Manage) to get a link that can bump.', { code: 'view_only' })
    }
    const { screen_id: screenId, events } = LiveEvents.parse(req.body)
    // A kitchen screen of the venue as set up in Store tech, or one of its
    // stations that kitchen screens show (One per station).
    const screen = await withTenant(p.tenantId, async tx => {
      const [v] = await tx`SELECT id FROM venues WHERE id = ${p.venueId} AND tenant_id = ${p.tenantId}`
      if (!v) throw httpError(404, 'Venue not found')
      const [d] = await tx`
        SELECT id, name FROM pos_devices
         WHERE id = ${screenId} AND tenant_id = ${p.tenantId} AND venue_id = ${p.venueId} AND kind = 'kds' AND revoked_at IS NULL`
      if (d) return d
      const [st] = await tx`
        SELECT id, name FROM kds_stations
         WHERE id = ${screenId} AND tenant_id = ${p.tenantId} AND venue_id = ${p.venueId} AND is_active AND kind = ANY(${BUMP_KINDS}::text[])`
      return st || null
    })
    if (!screen) throw httpError(404, 'This screen is no longer in the live view')
    const from = {
      id: 'live:' + screen.id, kind: 'kds', name: screen.name, tenant_id: p.tenantId, venue_id: p.venueId,
      actor: 'Live kitchen view' + (p.by ? ' (' + p.by + ')' : ''),
    }
    const refused = []
    const items = []
    for (const raw of events) {
      // The kitchen flow is never switched from here: kitchen.flow_switched
      // is deliberately not one of KITCHEN_DEVICE_EVENTS.
      if (KITCHEN_DEVICE_EVENTS.includes(raw?.type)) items.push({ raw, device: from })
      else refused.push({ id: raw?.id ?? null, ok: false, error: 'Only kitchen taps can be sent from the live view', code: 'view_only' })
    }
    const out = items.length ? await takeEvents(req, from, items) : { results: [], seq: null, checks: [], kitchen: [] }
    return { ...out, results: [...refused, ...out.results], source: 'cloud' }
  })
  app.get('/kitchen-live/sync', { config: { rateLimit: { max: 300, timeWindow: '1 minute' } } }, async req => {
    const p = await liveLink(req)
    const since = Math.max(0, Number(req.query.since) || 0)
    const out = await withTenant(p.tenantId, async tx => {
      const [v] = await tx`SELECT id FROM venues WHERE id = ${p.venueId} AND tenant_id = ${p.tenantId}`
      if (!v) throw httpError(404, 'Venue not found')
      return kitchenSync(tx, p.tenantId, p.venueId, since)
    })
    return { ...out, source: 'cloud' }
  })

  app.register(async scoped => {
    scoped.addHook('preHandler', requireDevice)

    // The device forgets its pairing (Disconnect in its settings). Its row
    // stays, with its name and settings: linking a device showing a code to
    // it (Store tech or the installer) sets it up again.
    scoped.post('/disconnect', async req => {
      const d = req.posDevice
      await tenantSql(d.tenant_id)`
        UPDATE pos_devices SET secret_hash = NULL, pairing_code_hash = NULL, pairing_expires_at = NULL
         WHERE id = ${d.id} AND tenant_id = ${d.tenant_id}`
      deviceCache.delete(d.id)
      return { ok: true }
    })

    // Guests' visits a kiosk recorded (migration 208, pos/src/kiosk/journey.js):
    // stored once each (the kiosk's own id), summed up on arrival. The reply's
    // accepted are the visits the kiosk can forget.
    scoped.post('/kiosk/journeys', { bodyLimit: 8 * 1024 * 1024, config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async req => {
      const d = req.posDevice
      if (d.kind !== 'kiosk') throw httpError(403, 'Only a self-order kiosk records visits')
      const { sessions } = z.object({ sessions: z.array(z.record(z.any())).min(1).max(MAX_VISITS) }).parse(req.body)
      return saveVisits(d, sessions)
    })

    // The receipt of an order the kiosk just placed (migration 209,
    // services/receiptSvc.js): its page's link for the QR code on the order
    // done screen, and with an email address the receipt sent there (or, for
    // an order paid at the counter, sent once the till takes payment).
    // Loyalty (migration 211): look members up, take rewards out, put them back.
    loyaltyDeviceRoutes(scoped)
    // Gift vouchers (migration 330, routes/voucherPos.js): look a code up, hold
    // a spend, keep or put it back; a till reserves a voucher sale.
    voucherDeviceRoutes(scoped)
    // Customer displays (migration 440, routes/displayApi.js): a till or kiosk says
    // what its guest sees; the display shows it and sends what the guest enters.
    displayDeviceRoutes(scoped, {
      submit: async (req, device, raw) => (await takeEvents(req, device, [{ raw, device }])).results[0],
    })

    // Phone orders (migration 445, routes/phoneOrders.js): taken at a till, paid through a texted link.
    phoneDeviceRoutes(scoped)

    scoped.post('/kiosk/receipts', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async req => {
      const d = req.posDevice
      if (d.kind !== 'kiosk') throw httpError(403, 'Only a self-order kiosk gives guests receipts this way')
      const body = z.object({ check_id: z.string().min(1).max(64), email: z.string().max(254).nullable().optional() }).parse(req.body)
      return kioskReceipt(d, body)
    })

    // A kitchen screen or kiosk paired before it had its own address moves
    // there: a one-time code for its address, typed in for it by the app
    // (pos/src/lib/appHost.js). The old copy's secret works until the code is
    // used, so a move that never arrives can be tried again.
    scoped.post('/move', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async req => {
      const d = req.posDevice
      if (!DEVICE_APPS.includes(d.kind)) throw httpError(422, 'This device has no address of its own')
      const code = await withTenant(d.tenant_id, tx => openPairing(tx, d.tenant_id, d.id, 10))
      deviceCache.delete(d.id)
      return { url: deviceOrigin(d.kind) + '/#pair=' + encodeURIComponent(code), code, kind: d.kind }
    })

    scoped.get('/me', async req => {
      const d = req.posDevice
      const [v] = await tenantSql(d.tenant_id)`
        SELECT v.name, v.timezone, t.name AS tenant_name FROM venues v JOIN tenants t ON t.id = v.tenant_id
         WHERE v.id = ${d.venue_id} AND v.tenant_id = ${d.tenant_id}`
      // tenant_name: the restaurant group, which the venue hub's installer names before moving it elsewhere.
      return { device_id: d.id, name: d.name, kind: d.kind, short_code: d.short_code, settings: d.settings || {}, venue_id: d.venue_id, venue_name: v?.name, tenant_name: v?.tenant_name || null, timezone: v?.timezone }
    })

    scoped.get('/config', async req => {
      const d = req.posDevice
      const [own] = await tenantSql(d.tenant_id)`SELECT name, short_code, settings FROM pos_devices WHERE id = ${d.id} AND tenant_id = ${d.tenant_id}`
      const device = { id: d.id, kind: d.kind, name: own?.name, short_code: own?.short_code, settings: own?.settings || {} }
      // A kitchen screen gets the kitchen's config (no menus, no PINs). Its
      // own settings count towards the version, so a change made in Till
      // setup reaches it. A kiosk gets its menus, design and languages
      // (services/kioskSvc.js), no staff and no PINs.
      const config = d.kind === 'hub'
        ? await withTenant(d.tenant_id, tx => hubConfig(tx, d.tenant_id, d.venue_id, d.id))
        : d.kind === 'kds'
        ? await withTenant(d.tenant_id, async tx => {
          const c = await kdsConfig(tx, d.tenant_id, d.venue_id)
          return { ...c, version: c.version + '.' + sha256(JSON.stringify(device)).slice(0, 8) }
        })
        : d.kind === 'display'
        ? await withTenant(d.tenant_id, tx => displayConfig(tx, d.tenant_id, d.venue_id, device))
        : d.kind === 'kiosk'
          ? await withTenant(d.tenant_id, tx => kioskConfig(tx, d.tenant_id, d.venue_id, device))
          : await withTenant(d.tenant_id, async tx => {
            const c = await tillConfig(tx, d.tenant_id, d.venue_id)
            // The till's card machine (migration 193) counts towards the version.
            const card = await cardMachineOf(tx, d.tenant_id, d.venue_id, device.settings.card_reader)
            return { ...c, card_machine: card, version: card ? c.version + '.' + sha256(JSON.stringify(card)).slice(0, 8) : c.version }
          })
      // Sold out and the prices stamp (liveFields()) aren't in the version:
      // an unchanged reply still carries them.
      // A till's or kiosk's own numbers today (shared/pos/numbers.js): not in
      // the version either, so a device that lost its storage carries on.
      const numbers = d.kind === 'terminal' || d.kind === 'kiosk' ? await deviceNumbers(d) : {}
      // Hub first (migration 218): where the venue hub is and this device's
      // key for it, outside the version too (the hub's address may move). One
      // used from the office's picture isn't on the venue's network.
      const hub = HUB_DEVICE_KINDS.includes(d.kind)
        ? { hub: d.scene_place ? null : await withTenant(d.tenant_id, tx => hubFor(tx, d.tenant_id, d.venue_id, { kind: 'device', id: d.id, secretHash: d.secret_hash })) }
        : {}
      // The customer displays that show this till's or kiosk's order (null: none), outside the version too.
      const displays = d.kind === 'terminal' || d.kind === 'kiosk' ? { displays: await withTenant(d.tenant_id, tx => displaysForTill(tx, d.tenant_id, d.venue_id, d.id)) } : {}
      // Whether this venue takes phone orders (Online ordering setup): the same way.
      const phone = d.kind === 'terminal' ? { phone_orders: await withTenant(d.tenant_id, tx => takesPhoneOrders(tx, d.venue_id)) } : {}
      if (req.query.version && req.query.version === config.version) {
        return { unchanged: true, version: config.version, ...(config.prices ? { sold_out: config.sold_out, prices: config.prices } : {}), ...numbers, ...hub, ...displays, ...phone }
      }
      return { ...config, device, ...numbers, ...hub, ...displays, ...phone }
    })

    // What changes during service (a till or kiosk asks every 30 s): dishes
    // sold out now and the prices stamp. A stamp other than its config's
    // means prices changed: the device fetches the config (services/posSvc.js liveFields()).
    scoped.get('/live', async req => {
      const d = req.posDevice
      if (d.kind !== 'terminal' && d.kind !== 'kiosk') throw httpError(403, 'Only tills and kiosks ask for this', { code: 'kind' })
      return withTenant(d.tenant_id, tx => liveFields(tx, d.tenant_id, d.venue_id))
    })

    // Kitchen orders since a sequence number (a kitchen screen, or a till
    // showing what is ready). shared/pos/kitchen.js has their shape.
    scoped.get('/kitchen/sync', async req => {
      const d = req.posDevice
      const since = fromSource(req) ? Math.max(0, Number(req.query.since) || 0) : 0
      return { ...(await withTenant(d.tenant_id, tx => kitchenSync(tx, d.tenant_id, d.venue_id, since))), source: 'cloud' }
    })

    // A switch of the kitchen flow from this screen, answered at once: the
    // event kitchen.flow_switched, decided by the sequencer as if the screen
    // had sent it (the kitchen screen's flow button sends the event itself,
    // offline too). Dishes sent from then on follow the flow put in use;
    // switchFlow() tells the screens (pos.seq, kitchen).
    scoped.put('/kitchen/flow', async req => {
      const d = req.posDevice
      if (d.kind !== 'kds') throw httpError(403, 'Only a kitchen screen can switch the kitchen flow')
      const { flow_id } = z.object({ flow_id: UUID }).parse(req.body)
      const [own] = await withTenant(d.tenant_id, tx => tx`SELECT settings FROM pos_devices WHERE id = ${d.id} AND tenant_id = ${d.tenant_id}`)
      if (own?.settings?.can_switch_flow === false) throw httpError(403, FLOW_SWITCH_OFF)
      return switchFlow(d.tenant_id, d.venue_id, flow_id, { device: d })
    })

    // Sold out: the signed-in person's role needs sold_out (or approved_by
    // names someone whose role has it). Online only: it changes what the
    // website, the orders board and the menu screens show straight away.
    scoped.put('/sold-out/:itemId', async req => {
      const d = req.posDevice
      if (!UUID.safeParse(req.params.itemId).success) throw httpError(404, 'Dish not found')
      const b = z.object({
        sold_out: z.union([z.literal('today'), z.literal('indefinite'), z.literal(false)]),
        staff_id: UUID,
        approved_by: UUID.nullable().optional(),
      }).parse(req.body)
      const { venue, res, ids } = await withTenant(d.tenant_id, async tx => {
        const staff = await loadTillStaff(tx, d.tenant_id, d.venue_id, { signIn: true })
        const problem = permissionProblem(Object.fromEntries(staff.map(s => [s.id, s])),
          { staff_id: b.staff_id, approved_by: b.approved_by || null }, 'sold_out')
        if (problem) throw httpError(403, problem)
        const [venue] = await tx`SELECT id, tenant_id, timezone FROM venues WHERE id = ${d.venue_id} AND tenant_id = ${d.tenant_id}`
        if (!venue) throw httpError(404, 'Venue not found')
        const res = await setSoldOut(tx, venue, req.params.itemId, b.sold_out)
        return { venue, res, ids: await soldOutItemIds(tx, d.tenant_id, venue.id) }
      })
      announceSoldOut(venue.id, req.params.itemId, res, ids)
      return res
    })

    // ── Card machines (migration 193, services/cardSvc.js) ─────────
    // The device asks, the server drives the card machine through its
    // provider and keeps the attempt; the payment reaches the check only as
    // payment.added naming the approved attempt (shared/pos/cards.js).
    scoped.post('/card/payments', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async req => {
      const d = req.posDevice
      if (!['terminal', 'kiosk'].includes(d.kind)) throw httpError(403, 'Only a till or a kiosk takes card payments')
      const b = z.object({
        check_id: CHECK_ID.nullable().optional(),
        payment_id: CHECK_ID,
        amount: z.number().int().min(1).max(10_000_000),
        tip: z.number().int().min(0).max(1_000_000).default(0),
        staff_id: UUID.nullable().optional(),
        // A kiosk's order total with its check id (gift vouchers K1): the card pays what its vouchers leave.
        total: z.number().int().min(0).max(10_000_000).nullable().optional(),
      }).parse(req.body)
      if (d.kind === 'kiosk' && b.tip) throw httpError(422, 'A kiosk takes no tips')
      const [own] = await withTenant(d.tenant_id, tx => tx`SELECT settings FROM pos_devices WHERE id = ${d.id} AND tenant_id = ${d.tenant_id}`)
      const device = { ...d, settings: own?.settings || {} }
      return startSale(device, { ...b, reference: d.kind === 'kiosk' ? 'Kiosk ' + (d.short_code || d.name || '') : (d.name || 'Till') })
    })

    scoped.get('/card/payments', async req => {
      const d = req.posDevice
      const check = req.query.check_id ? CHECK_ID.parse(req.query.check_id) : null
      return devicePayments(d, { check_id: check })
    })

    scoped.get('/card/payments/:id', async req => {
      const d = req.posDevice
      if (!UUID.safeParse(req.params.id).success) throw httpError(404, 'Card payment not found')
      const row = await devicePayment(d, req.params.id)
      if (d.kind === 'kiosk' && row.device_id !== d.id) throw httpError(404, 'Card payment not found')
      return paymentView(await refreshPayment(d.tenant_id, row.id))
    })

    scoped.post('/card/payments/:id/cancel', async req => {
      const d = req.posDevice
      if (!UUID.safeParse(req.params.id).success) throw httpError(404, 'Card payment not found')
      const row = await devicePayment(d, req.params.id)
      if (d.kind === 'kiosk' && row.device_id !== d.id) throw httpError(404, 'Card payment not found')
      return cancelSale(d, row.id)
    })

    scoped.post('/card/payments/:id/signature', async req => {
      const d = req.posDevice
      if (!UUID.safeParse(req.params.id).success) throw httpError(404, 'Card payment not found')
      const { accepted } = z.object({ accepted: z.boolean() }).parse(req.body)
      return answerSignature(d, req.params.id, accepted)
    })

    scoped.post('/card/payments/:id/test', async req => {
      const d = req.posDevice
      if (!UUID.safeParse(req.params.id).success) throw httpError(404, 'Card payment not found')
      const { result } = z.object({ result: z.enum(['approve', 'decline']) }).parse(req.body)
      const row = await devicePayment(d, req.params.id)
      if (d.kind === 'kiosk' && row.device_id !== d.id) throw httpError(404, 'Card payment not found')
      return simulateSale(d, row.id, result)
    })

    // Money back to the card: a refund (role permission refund) or taking a
    // card payment off an open check (permission void). The till records
    // refund.added / payment.voided naming the approved refund afterwards.
    scoped.post('/card/refunds', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async req => {
      const d = req.posDevice
      if (d.kind !== 'terminal') throw httpError(403, 'Only a till refunds')
      const b = z.object({
        sale_id: UUID,
        check_id: CHECK_ID,
        refund_id: CHECK_ID,
        amount: z.number().int().min(1).max(10_000_000),
        staff_id: UUID,
        approved_by: UUID.nullable().optional(),
        purpose: z.enum(['refund', 'void']).default('refund'),
      }).parse(req.body)
      await withTenant(d.tenant_id, async tx => {
        const staff = await loadTillStaff(tx, d.tenant_id, d.venue_id, { signIn: true })
        const problem = permissionProblem(Object.fromEntries(staff.map(s => [s.id, s])),
          { staff_id: b.staff_id, approved_by: b.approved_by || null }, b.purpose)
        if (problem) throw httpError(403, problem)
        // Taking a card payment off: refused before any money goes back when
        // the check's own rule would refuse the void (refunded against, or it
        // pays for gift vouchers sold and kept; T1 review fixes).
        if (b.purpose === 'void') {
          const [row] = await tx`SELECT state FROM pos_checks WHERE tenant_id = ${d.tenant_id} AND venue_id = ${d.venue_id} AND id = ${b.check_id}`
          const pay = (row?.state?.payments || []).find(x => x.card_payment_id === b.sale_id && !x.voided)
          const why = pay ? voidProblem(row.state, pay) : null
          if (why) throw httpError(409, why.error, { code: why.code })
        }
      })
      return startRefund(d, b)
    })

    scoped.get('/sync', async req => {
      const d = req.posDevice
      const since = fromSource(req) ? Math.max(0, Number(req.query.since) || 0) : 0
      return withTenant(d.tenant_id, async tx => {
        const [st] = await tx`SELECT last_seq, device_numbers FROM pos_venue_state WHERE venue_id = ${d.venue_id} AND tenant_id = ${d.tenant_id}`
        const seq = Number(st?.last_seq || 0)
        const day = await currentDay(tx, d.tenant_id, d.venue_id)
        const extra = { source: 'cloud', day, presence: presenceFor(d.venue_id), server_time: new Date().toISOString(), numbers: st?.device_numbers?.[d.id] || null }
        if (since === 0 || since > seq || seq - since > SYNC_WINDOW) {
          // Start again: every open check, plus this trading day's closed ones.
          const rows = await tx`
            SELECT state FROM pos_checks
             WHERE tenant_id = ${d.tenant_id} AND venue_id = ${d.venue_id}
               AND (status = 'open' ${day ? tx`OR day_id = ${day.id}` : tx``})`
          return { reset: true, seq, events: [], checks: rows.map(r => r.state), ...extra }
        }
        if (since === seq) return { seq, events: [], checks: [], ...extra }
        const events = await tx`
          SELECT id, seq, type, check_id, device_id, staff_id, approved_by, payload, assigned, client_at
            FROM pos_events
           WHERE tenant_id = ${d.tenant_id} AND venue_id = ${d.venue_id} AND seq > ${since}
           ORDER BY seq LIMIT ${SYNC_WINDOW}`
        const checks = await tx`
          SELECT state FROM pos_checks
           WHERE tenant_id = ${d.tenant_id} AND venue_id = ${d.venue_id} AND last_seq > ${since}`
        return { seq, events: events.map(e => ({ ...e, seq: Number(e.seq) })), checks: checks.map(r => r.state), ...extra }
      })
    })

    scoped.post('/events', { bodyLimit: 2 * 1024 * 1024 }, async req => {
      const d = req.posDevice
      const { events } = z.object({ events: z.array(z.record(z.any())).min(1).max(MAX_BATCH) }).parse(req.body)
      return takeEvents(req, d, events.map(raw => ({ raw, device: d })))
    })

    scoped.get('/checks', async req => {
      const d = req.posDevice
      const q = z.object({ status: z.enum(['open', 'closed', 'void']).default('closed'), limit: z.coerce.number().int().min(1).max(200).default(60) }).parse(req.query)
      return withTenant(d.tenant_id, tx => tx`
        SELECT id, number, number_code, order_no, mode, table_id, joined_table_ids, tab_name, covers, server_id, status, opened_at, closed_at, total, vouchers_pence, paid, refunded, day_id
          FROM pos_checks
         WHERE tenant_id = ${d.tenant_id} AND venue_id = ${d.venue_id} AND status = ${q.status} AND NOT is_generated
         ORDER BY COALESCE(closed_at, opened_at) DESC
         LIMIT ${q.limit}`)
    })

    scoped.get('/checks/:id', async req => {
      const d = req.posDevice
      const id = CHECK_ID.parse(req.params.id)
      // Test checks (migration 245) are the admin's only, never a till's.
      const [c] = await withTenant(d.tenant_id, tx => tx`SELECT state FROM pos_checks WHERE id = ${id} AND tenant_id = ${d.tenant_id} AND venue_id = ${d.venue_id} AND NOT is_generated`)
      if (!c) throw httpError(404, 'Check not found')
      return c.state
    })

    scoped.get('/reports/day', async req => {
      const d = req.posDevice
      return withTenant(d.tenant_id, async tx => {
        let dayId = req.query.day_id ? UUID.parse(req.query.day_id) : null
        if (!dayId) {
          const day = await currentDay(tx, d.tenant_id, d.venue_id)
          if (!day) return { day: null, figures: dayFigures([], null), waiting: await devicesWaiting(tx, d) }
          dayId = day.id
          return { ...(await dayReport(tx, d.tenant_id, d.venue_id, dayId)), waiting: await devicesWaiting(tx, d) }
        }
        return dayReport(tx, d.tenant_id, d.venue_id, dayId)
      })
    })

    scoped.get('/days', async req => {
      const d = req.posDevice
      return withTenant(d.tenant_id, tx => tx`
        SELECT id, business_date::text AS business_date, z_number, opened_at, closed_at, declared_cash, recon_filled_at, recon_error,
               (figures->'sales'->>'total')::int AS total
          FROM pos_days WHERE tenant_id = ${d.tenant_id} AND venue_id = ${d.venue_id} AND NOT is_generated
         ORDER BY opened_at DESC LIMIT 30`)
    })

    scoped.post('/presence', async req => {
      const d = req.posDevice
      const body = z.object({ check_id: CHECK_ID.nullable().optional(), staff_id: UUID.nullable().optional() }).parse(req.body || {})
      let map = presence.get(d.venue_id)
      if (!map) presence.set(d.venue_id, (map = new Map()))
      const before = map.get(d.id)?.check_id || null
      map.set(d.id, { check_id: body.check_id || null, staff_id: body.staff_id || null, at: Date.now(), device_name: d.name })
      if (before !== (body.check_id || null)) broadcast('pos:' + d.venue_id, { type: 'pos.presence' })
      return { presence: presenceFor(d.venue_id) }
    })

    // Taps on the till layout's buttons (migration 266, shared/pos/tillTaps.js):
    // counts the till kept since its last upload, added to the day's. Rows
    // naming a person or layout that isn't this venue's / tenant's are left
    // out; rows past TAPS_KEEP_DAYS go. Returns { kept } (rows taken).
    scoped.post('/till-taps', async req => {
      const d = req.posDevice
      if (d.kind !== 'terminal') throw httpError(403, 'Only tills count taps')
      const rows = cleanTaps(z.object({ taps: z.array(z.any()).max(1000) }).parse(req.body || {}).taps)
      if (!rows.length) return { kept: 0 }
      return withTenant(d.tenant_id, async tx => {
        const staffIds = [...new Set(rows.map(r => r.staff_id).filter(Boolean))]
        const layoutIds = [...new Set(rows.map(r => r.layout_id))]
        const [staff, layouts] = await Promise.all([
          staffIds.length ? tx`SELECT id FROM cash_staff WHERE tenant_id = ${d.tenant_id} AND venue_id = ${d.venue_id} AND id = ANY(${staffIds}::uuid[])` : [],
          tx`SELECT id FROM pos_till_layouts WHERE tenant_id = ${d.tenant_id} AND id = ANY(${layoutIds}::uuid[])`,
        ])
        const people = new Set(staff.map(r => r.id))
        const known = new Set(layouts.map(r => r.id))
        const keep = rows.filter(r => known.has(r.layout_id) && (!r.staff_id || people.has(r.staff_id))
          && Date.parse(r.day) >= Date.now() - TAPS_KEEP_DAYS * 86400000)
        for (const r of keep) {
          await tx`
            INSERT INTO pos_till_taps (tenant_id, venue_id, device_id, staff_id, layout_id, zone_id, zone_type, cell, label, day, taps)
            VALUES (${d.tenant_id}, ${d.venue_id}, ${d.id}, ${r.staff_id}, ${r.layout_id}, ${r.zone_id}, ${r.zone_type}, ${r.cell}, ${r.label}, ${r.day}, ${r.n})
            ON CONFLICT (device_id, (COALESCE(staff_id, '00000000-0000-0000-0000-000000000000'::uuid)), layout_id, zone_id, cell, day)
            DO UPDATE SET taps = pos_till_taps.taps + EXCLUDED.taps, label = COALESCE(EXCLUDED.label, pos_till_taps.label),
                          zone_type = EXCLUDED.zone_type, updated_at = now()`
        }
        await tx`DELETE FROM pos_till_taps WHERE tenant_id = ${d.tenant_id} AND venue_id = ${d.venue_id} AND day < current_date - ${TAPS_KEEP_DAYS}::int`
        return { kept: keep.length }
      })
    })

    // A till's waiting tickets (Print here prints one): logos' dots put back.
    scoped.get('/print-jobs', async req => {
      const d = req.posDevice
      const status = z.enum(['queued', 'printing', 'printed', 'failed', 'cancelled']).default('queued').parse(req.query.status || undefined)
      return withTenant(d.tenant_id, async tx => jobsWithLogos(tx, d.tenant_id, d.venue_id, await tx`
        SELECT id, printer_id, kind, title, ops, status, attempts, error, check_id, created_at, printed_at
          FROM pos_print_jobs
         WHERE tenant_id = ${d.tenant_id} AND venue_id = ${d.venue_id} AND status = ${status}
         ORDER BY created_at DESC LIMIT 100`))
    })

    // Take queued jobs for printing: a venue hub the network printers', a
    // till or kitchen screen the ones plugged into it (pos_printers.connection,
    // migration 191). A job collected but never reported on is collected again.
    // A kept logo's dots are put back from its design (jobsWithLogos()).
    scoped.post('/print-jobs/claim', async req => {
      const d = req.posDevice
      if (!JOB_DEVICE_KINDS.includes(d.kind)) throw httpError(403, 'This device doesn\'t print tickets')
      const body = z.object({ limit: z.number().int().min(1).max(50).default(20) }).parse(req.body || {})
      // Handed over oldest first (an UPDATE's RETURNING has no order of its
      // own): the hub and devices print in this order, so an order's slips
      // come out 1, 2, 3 (kitchenSlips(), 28 Nov 2026).
      return withTenant(d.tenant_id, async tx => jobsWithLogos(tx, d.tenant_id, d.venue_id, await tx`
        WITH taken AS (
          UPDATE pos_print_jobs SET status = 'printing', claimed_by = ${d.id}, claimed_at = now(), attempts = attempts + 1
           WHERE id IN (
             SELECT j.id FROM pos_print_jobs j
               JOIN pos_printers p ON p.id = j.printer_id AND p.tenant_id = j.tenant_id AND p.venue_id = j.venue_id
              WHERE j.tenant_id = ${d.tenant_id} AND j.venue_id = ${d.venue_id}
                AND (j.status = 'queued' OR (j.status = 'printing' AND j.claimed_at < now() - ${CLAIM_STALE}::interval))
                AND (${d.kind === 'hub'} AND p.connection = 'hub' OR p.connection = 'device' AND p.device_id = ${d.id})
              ORDER BY j.created_at LIMIT ${body.limit} FOR UPDATE OF j SKIP LOCKED)
          RETURNING id, printer_id, kind, title, ops, check_id, created_at)
        SELECT * FROM taken ORDER BY created_at`))
    })

    scoped.post('/print-jobs/:id/status', async req => {
      const d = req.posDevice
      const id = UUID.parse(req.params.id)
      const body = z.object({ status: z.enum(['printed', 'failed', 'cancelled']), error: z.string().max(300).nullable().optional() }).parse(req.body)
      // The device that collected it reports on it; a waiting one can be
      // marked printed from a till (printed there by hand, its printer down).
      const [row] = await withTenant(d.tenant_id, tx => tx`
        UPDATE pos_print_jobs
           SET status = ${body.status}, error = ${body.error ?? null},
               printed_at = ${body.status === 'printed' ? new Date() : null}
         WHERE id = ${id} AND tenant_id = ${d.tenant_id} AND venue_id = ${d.venue_id}
           AND (claimed_by = ${d.id} OR status = 'queued' AND ${d.kind === 'terminal'})
         RETURNING id, status`)
      if (!row) throw httpError(404, 'Print job not found')
      return row
    })

    // A venue hub's report (every minute): its version, how each of its
    // printers is (network printers and the USB printers plugged into it),
    // and what it says about itself (migration 195: computer, USB printers
    // found, updates), shown in Store tech -> Venue hub.
    scoped.post('/hub/status', async req => {
      const d = req.posDevice
      if (d.kind !== 'hub') throw httpError(403, 'Only a venue hub reports printers')
      const body = HubReport.parse(req.body || {})
      let latest = null
      try { latest = hubRelease().version } catch { /* no release on this server */ }
      await withTenant(d.tenant_id, async tx => {
        await tx`UPDATE pos_devices
                    SET last_seen_at = now(), app_version = COALESCE(${body.app_version ?? null}, app_version),
                        info = COALESCE(${body.info ? tx.json(body.info) : null}, info),
                        info_at = CASE WHEN ${!!body.info} THEN now() ELSE info_at END,
                        update_requested_at = CASE WHEN ${!!latest && body.app_version === latest} THEN NULL ELSE update_requested_at END
                  WHERE id = ${d.id} AND tenant_id = ${d.tenant_id}`
        for (const p of body.printers) {
          const status = { online: p.online, paper_low: p.paper_low, paper_out: p.paper_out, cover_open: p.cover_open, error: p.error ?? null }
          await tx`
            UPDATE pos_printers SET status = ${tx.json(status)}, status_at = now()
             WHERE id = ${p.id} AND tenant_id = ${d.tenant_id} AND venue_id = ${d.venue_id}
               AND (connection = 'hub' OR connection = 'device' AND device_id = ${d.id})`
        }
      })
      return { ok: true }
    })

    // ── Hub first (migration 218, docs/POS.md section 11) ──

    // What the hub decides with (services/hubFirstSvc.js hubContext()):
    // unchanged: true when its version matches.
    scoped.get('/hub/context', async req => {
      const d = req.posDevice
      if (d.kind !== 'hub') throw httpError(403, 'Only a venue hub asks for this')
      const ctx = await withTenant(d.tenant_id, tx => hubContext(tx, d.tenant_id, d.venue_id, d.id))
      if (req.query.version && req.query.version === ctx.version) return { unchanged: true, version: ctx.version }
      return ctx
    })

    // The cloud's log and state since the hub's last look (hubSync()).
    scoped.get('/hub/sync', async req => {
      const d = req.posDevice
      if (d.kind !== 'hub') throw httpError(403, 'Only a venue hub asks for this')
      const since = Math.max(0, Number(req.query.since) || 0)
      return withTenant(d.tenant_id, tx => hubSync(tx, d.tenant_id, d.venue_id, since, presenceFor(d.venue_id)))
    })

    // The events the hub decided first, in its order, each for the device that
    // made it: decided again here with the same device rules as POST /events,
    // at the hub's time. hub_printed: the hub printed the tickets (they are
    // kept as printed). rejections: changes the hub refused itself, for the
    // managers' Refused changes list.
    scoped.post('/hub/events', { bodyLimit: 4 * 1024 * 1024 }, async req => {
      const d = req.posDevice
      if (d.kind !== 'hub') throw httpError(403, 'Only a venue hub sends events for other devices')
      const body = z.object({
        events: z.array(z.record(z.any())).max(MAX_BATCH).default([]),
        rejections: z.array(z.object({
          event: z.record(z.any()),
          error: z.string().max(300),
          code: z.string().max(40).nullable().optional(),
        })).max(MAX_BATCH).default([]),
      }).parse(req.body || {})
      const rows = await withTenant(d.tenant_id, tx => tx`
        SELECT id, tenant_id, venue_id, kind, name, short_code, revoked_at FROM pos_devices
         WHERE tenant_id = ${d.tenant_id} AND venue_id = ${d.venue_id} AND kind = ANY(${HUB_DEVICE_KINDS}::text[])`)
      const devices = new Map(rows.map(r => [r.id, r]))
      const items = []
      const refused = []
      for (const raw of body.events) {
        const dev = devices.get(raw.device_id)
        // A device removed after it made the change still counts (the sale happened).
        if (!dev || (dev.revoked_at && hubTime(raw.hub_at) > dev.revoked_at)) {
          refused.push({ id: raw.id, ok: false, error: 'This device isn\'t one of the location\'s', code: 'device' })
          continue
        }
        items.push({ raw, device: dev })
      }
      const out = items.length ? await takeEvents(req, d, items, { hubId: d.id, kiosks: rows.filter(r => r.kind === 'kiosk') }) : { results: [], seq: null, checks: [], kitchen: [] }
      if (body.rejections.length) {
        await withTenant(d.tenant_id, async tx => {
          for (const { event: e, error, code } of body.rejections) {
            const dev = devices.get(e.device_id)
            if (!dev || typeof e.id !== 'string' || !e.id || e.id.length > 64) continue
            await tx`
              INSERT INTO pos_event_rejections (id, tenant_id, venue_id, check_id, device_id, staff_id, type, payload, client_at, error, code, hub_id)
              VALUES (${e.id}, ${d.tenant_id}, ${d.venue_id}, ${typeof e.check_id === 'string' ? e.check_id.slice(0, 64) : null}, ${dev.id},
                      ${UUID.safeParse(e.staff_id).success ? e.staff_id : null}, ${String(e.type || 'unknown').slice(0, 60)},
                      ${tx.json(e.payload && typeof e.payload === 'object' ? withoutVoucherCode(e.payload) : {})}, ${validTime(e.client_at)}, ${error}, ${code ?? null}, ${d.id})
              ON CONFLICT (id) DO NOTHING`
          }
        })
      }
      const byId = new Map(out.results.map(r => [r.id, r]))
      return { ...out, results: body.events.map(e => byId.get(e.id) || refused.find(r => r.id === e.id)).filter(Boolean) }
    })
  })
}

const fromSource = req => !req.query.source || req.query.source === 'cloud'

function validTime(v) {
  const t = v ? new Date(v) : null
  return t && !Number.isNaN(t.getTime()) ? t.toISOString() : null
}

/**
 * Events for the venue's sequencer, in order: a device's own (POST /events)
 * or a venue hub's for its devices (POST /hub/events, `hubId`). The device
 * rules apply (deviceEvent(): each event belongs to its device whatever it
 * says, online orders reach the kitchen from the server only, a kiosk only
 * sends its own check events, nobody else acts as a kiosk), then the
 * sequencer decides it. After the batch: the venue's
 * devices are told, kitchen and loyalty follow-ups run.
 */
export async function takeEvents(req, from, items, { hubId = null, kiosks = null } = {}) {
  const seqr = sequencer(from.tenant_id, from.venue_id, { deviceId: from.id, hubId })
  const results = []
  const byDevice = new Map()
  const changed = {}
  const kitchen = {}
  const kinds = new Set()
  let accepted = 0
  let printing = false
  let kioskIds = kiosks ? new Set(kiosks.map(k => k.id)) : null
  const zs = []
  for (const { raw, device: d } of items) {
    // The device rules (shared/pos/deviceRules.js), the same at the venue hub.
    if (d.kind !== 'kiosk' && raw.staff_id && kioskIds === null) {
      kioskIds = new Set((await withTenant(from.tenant_id, tx => tx`
        SELECT id FROM pos_devices WHERE tenant_id = ${from.tenant_id} AND venue_id = ${from.venue_id} AND kind = 'kiosk'`)).map(r => r.id))
    }
    const ruled = deviceEvent(raw, d, from.venue_id, kioskIds)
    if (!ruled.event) {
      results.push({ id: raw.id, ok: false, error: ruled.error, code: ruled.code })
      continue
    }
    const e = ruled.event
    seqr.opts.deviceId = d.id
    seqr.opts.printed = !!(hubId && raw.hub_printed)
    // The keys of the tickets the hub printed (mirror.js): the cloud's other jobs are queued.
    const hubJobs = seqr.opts.printed && Array.isArray(raw.hub_jobs) ? raw.hub_jobs.filter(k => typeof k === 'string').slice(0, 500) : null
    seqr.opts.printedJobs = hubJobs
    const r = await seqr.submit(e, { now: hubId ? hubTime(raw.hub_at) : new Date() })
    if (!byDevice.has(d.id)) byDevice.set(d.id, { device: d, results: [] })
    byDevice.get(d.id).results.push(r)
    if (r.jobs?.length && !r.duplicate) {
      const printedHere = new Set(hubJobs || [])
      if (!seqr.opts.printed || (hubJobs && r.jobs.some(j => !printedHere.has(printJobKey(j))))) printing = true
    }
    if (r.ok) {
      if (!r.duplicate) accepted++
      for (const [id, c] of Object.entries(r.checks || {})) { changed[id] = c; kinds.add('checks') }
      for (const [id, o] of Object.entries(r.kitchen || {})) { kitchen[id] = o; kinds.add('kitchen') }
      // A switch of the kitchen flow: kitchen screens pull the flow in use with their orders.
      if (r.flow && !r.duplicate) kinds.add('kitchen')
      results.push({ id: e.id, ok: true, seq: r.seq, duplicate: !!r.duplicate, assigned: r.event?.assigned || null })
      if (e.type === 'day.closed') zs.push({ device: d, dayId: r.event?.assigned?.day_id, again: !!r.duplicate })
    } else {
      results.push({ id: e.id, ok: false, error: r.error, code: r.code, duplicate: !!r.duplicate })
    }
  }
  const [st] = await withTenant(from.tenant_id, tx => tx`SELECT last_seq FROM pos_venue_state WHERE venue_id = ${from.venue_id} AND tenant_id = ${from.tenant_id}`)
  const seq = Number(st?.last_seq || 0)
  if (accepted) {
    broadcast('pos:' + from.venue_id, { type: 'pos.seq', seq, from: from.id, kinds: kinds.size ? [...kinds] : ['checks'] })
    if (kinds.has('kitchen')) broadcast('screens:' + from.venue_id, { type: 'kitchen.board' })
  }
  // Tickets to print: whoever prints for those printers collects them now.
  if (printing) broadcast('pos:' + from.venue_id, { type: 'pos.print' })
  for (const { device, results: rs } of byDevice.values()) afterKitchen(req, device, rs)
  // A check that was paid or cancelled may have a kiosk receipt waiting to
  // be emailed (migration 210). The minute sweep catches anything missed.
  if (Object.values(changed).some(c => c?.status && c.status !== 'open')) {
    sendWaitingReceipts({ tenantId: from.tenant_id, venueId: from.venue_id, log: req.log })
      .catch(err => req.log.warn({ err }, 'kiosk receipts after payment failed'))
  }
  // Loyalty on the checks that changed: rewards used or put back, points
  // and stamps worked out again (migration 211; the minute sweep catches
  // anything missed).
  settleChangedChecks(from.tenant_id, from.venue_id, changed, req.log)
  // Gift vouchers on them (T1, tillVouchers.js): sales activated at the
  // close, sales and holds taken off, value given back (the minute sweep
  // catches anything missed).
  settleChangedVoucherChecks(from.tenant_id, from.venue_id, changed, req.log)
  // The Z's Cash Recon fill is done before the till has its answer: a worker
  // stopped before the fill never answered, so the till sends the Z again,
  // and the Z sent again (a duplicate) fills a day not filled yet.
  if (zs.length) await Promise.all(zs.map(z => afterZ(req, z.device, z.dayId, z.again)))
  return { results, seq, checks: Object.values(changed), kitchen: Object.values(kitchen) }
}

/**
 * After kitchen events: an online order the kitchen finished becomes ready
 * (the guest's "ready" email goes out), one handed over becomes collected,
 * when the venue wants it (pos_settings.kds_online_ready). A GloriaFood order
 * (migration 178) moves on the Online orders board the same way (our board
 * status only). kitchenSvc applyOnlineMoves() does it. A worker killed before
 * it finishes, or an event sent again (a duplicate has no moves), is caught
 * up by orderSvc catchUpOnlineOrders() within a minute. Never fails the events.
 */
function afterKitchen(req, device, results) {
  const moves = onlineMoves(results)
  if (!moves.length) return
  // Who moved the order on: the kitchen screen, or the live view (device.actor).
  const actor = device.actor || 'Kitchen screen ' + device.name
  applyOnlineMoves(device.tenant_id, device.venue_id, moves, { actor, log: req.log })
    .catch(err => req.log.warn({ err }, 'kitchen: online order moves failed'))
}

/**
 * After a Z report: fill Cash Recon when the venue wants it, once (again: the
 * Z sent again, which keeps the figures a manager typed since). Never fails
 * the Z: the promise always resolves.
 */
function afterZ(req, device, dayId, again = false) {
  if (!dayId) return null
  return (async () => {
    const [s] = await withTenant(device.tenant_id, tx => tx`
      SELECT recon_auto_fill FROM pos_settings WHERE venue_id = ${device.venue_id} AND tenant_id = ${device.tenant_id}`)
    if (!s?.recon_auto_fill) return
    await fillReconFromDay(device.tenant_id, device.venue_id, dayId, 'Till ' + device.name, { once: true, keepHandEdits: again })
  })().catch(async err => {
    req.log.warn({ err }, 'pos: Cash-up fill after Z failed')
    await withTenant(device.tenant_id, tx => tx`
      UPDATE pos_days SET recon_error = ${String(err.message || err).slice(0, 300)}
       WHERE id = ${dayId} AND tenant_id = ${device.tenant_id}`).catch(() => {})
  })
}

export { loadDayChecks }
