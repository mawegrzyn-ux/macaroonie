// src/routes/guestChats.js: WhatsApp for guests in the office (docs/WHATSAPP.md,
// migration 434), and the address Meta calls.
//
// /api/guest-chats (module guest_chats):
//   GET    /                         the chats, newest first, waiting ones first (view)
//   GET    /:chatId                  one chat with its messages (view)
//   POST   /:chatId/dealt            off the waiting list (use)
//   GET    /numbers                  the group's numbers, how each is doing and this month's use (view)
//   POST   /numbers                  connect a number (manage)
//   PATCH  /numbers/:numberId        change it, switch it on or off; keys only when sent (manage)
//   POST   /numbers/:numberId/stop   the assistant stops at once (use)
//   POST   /numbers/:numberId/check  ask Meta whether the key works (manage)
//   DELETE /numbers/:numberId        disconnect it; its chats go with it (manage)
//
// No answer holds an access key or an app secret: only whether one is saved.
//
// /webhooks/whatsapp/:token (whatsappWebhookRoutes, no sign-in): GET is Meta's
// check of the address, POST its messages, signed over the raw body with the
// app's secret. Stored, answered, and only then worked on.

import { z } from 'zod'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { withTenant } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import { requireAuth, requirePermission, permissionLevel } from '../middleware/auth.js'
import { permissionAtLeast } from '../config/modules.js'
import { atPracticeLocation } from '../services/practice.js'
import { seal, unseal } from '../services/vault.js'
import { officeOrigin } from '../services/platformHost.js'
import { monthUsage } from '../ai/settings.js'
import { chatConfigured } from '../ai/apiKey.js'
import { webLink } from '../../../shared/links.js'
import { MONTHLY_UNITS, DEFAULT_MONTHLY_MESSAGES } from '../../../shared/whatsapp.js'
import { signatureOk, checkNumber, WhatsAppError } from '../services/whatsappApi.js'
import { numberByHook, receive, wake, sweepWaiting, SWEEP_MS } from '../services/whatsapp.js'

const PERM = {
  view:   requirePermission('guest_chats', 'view'),
  use:    requirePermission('guest_chats', 'use'),
  manage: requirePermission('guest_chats', 'manage'),
}
const Uuid = z.string().uuid()
const Phone = z.string().trim().min(5).max(40).regex(/^[\d\s()+.-]+$/, 'Digits and spaces only')
const Secret = z.string().trim().min(10).max(2000)
const Fields = {
  venue_id:         Uuid.nullable(),
  phone_number_id:  z.string().trim().regex(/^\d{5,30}$/, 'The Phone number ID from Meta: digits only'),
  display_phone:    Phone,
  contact_phone:    Phone,
  privacy_url:      z.string().trim().max(500).nullable(),
  monthly_messages: z.number().int().min(1).max(100_000),
  access_token:     Secret,
  app_secret:       Secret,
}
const NewNumber = z.object({ ...Fields, venue_id: Fields.venue_id.default(null), privacy_url: Fields.privacy_url.default(null), monthly_messages: Fields.monthly_messages.default(DEFAULT_MONTHLY_MESSAGES) })
const ChangeNumber = z.object({ ...Fields, is_on: z.boolean() }).partial()

const link = v => {
  if (!v) return null
  const url = webLink(v)
  if (!url) throw httpError(422, 'The privacy page needs a full web address, starting https://')
  return url
}

async function checkVenue(tx, tenantId, venueId) {
  if (!venueId) return
  const [v] = await tx`SELECT 1 FROM venues WHERE id = ${venueId} AND tenant_id = ${tenantId}`
  if (!v) throw httpError(404, 'Venue not found')
}

/** The group's numbers as the page shows them. The address and word for Meta only with Manage. */
async function numbersView(req) {
  const manage = permissionAtLeast(await permissionLevel(req, 'guest_chats'), 'manage')
  const rows = await withTenant(req.tenantId, tx => tx`
    SELECT n.*, v.name AS venue_name,
           (SELECT count(*)::int FROM whatsapp_messages m JOIN whatsapp_chats c ON c.id = m.chat_id
             WHERE c.number_id = n.id AND m.direction = 'out' AND m.status <> 'failed' AND m.created_at >= date_trunc('month', now())) AS sent_this_month
      FROM whatsapp_numbers n LEFT JOIN venues v ON v.id = n.venue_id AND v.tenant_id = n.tenant_id
     WHERE n.tenant_id = ${req.tenantId} ORDER BY n.created_at, n.id`)
  return rows.map(n => ({
    id: n.id, venue_id: n.venue_id, venue_name: n.venue_name, display_phone: n.display_phone, contact_phone: n.contact_phone,
    privacy_url: n.privacy_url, is_on: n.is_on, monthly_messages: n.monthly_messages, sent_this_month: n.sent_this_month,
    connected_at: n.connected_at, last_in_at: n.last_in_at, last_error: n.last_error, last_error_at: n.last_error_at,
    ...(manage ? {
      phone_number_id: n.phone_number_id, has_access_token: !!n.access_token, has_app_secret: !!n.app_secret,
      webhook_url: officeOrigin() + '/webhooks/whatsapp/' + n.hook_token, verify_word: n.verify_word,
    } : {}),
  }))
}

async function answerNumbers(req) {
  const [numbers, usage, configured] = await Promise.all([numbersView(req), monthUsage(req.tenantId), chatConfigured()])
  const used = usage.channels.guest_whatsapp?.units || 0
  return { numbers, assistant_ready: configured, assistant_used_pct: Math.min(100, Math.round(used / MONTHLY_UNITS * 100)) }
}

const taken = err => (err?.code === '23505' ? httpError(409, 'That Phone number ID is already connected.') : err)

export default async function guestChatRoutes(app) {
  app.addHook('preHandler', requireAuth)

  app.get('/', { preHandler: PERM.view }, async req => {
    const q = z.object({ venue_id: Uuid.optional() }).parse(req.query)
    const chats = await withTenant(req.tenantId, tx => tx`
      SELECT c.id, c.phone, c.profile_name, c.venue_id, v.name AS venue_name, c.needs_person_at, c.last_message_at, c.last_in_at,
             cardinality(c.booking_ids) AS bookings, m.body AS last_body, m.direction AS last_direction, m.kind AS last_kind
        FROM whatsapp_chats c
        LEFT JOIN venues v ON v.id = c.venue_id AND v.tenant_id = c.tenant_id
        LEFT JOIN LATERAL (SELECT body, direction, kind FROM whatsapp_messages WHERE chat_id = c.id ORDER BY sent_at DESC, created_at DESC, id LIMIT 1) m ON true
       WHERE c.tenant_id = ${req.tenantId} AND (${q.venue_id ?? null}::uuid IS NULL OR c.venue_id = ${q.venue_id ?? null}::uuid)
       ORDER BY (c.needs_person_at IS NULL), c.last_message_at DESC, c.id LIMIT 200`)
    return { chats: chats.map(c => ({ ...c, phone: c.phone ? '+' + c.phone : null })) }
  })

  app.get('/numbers', { preHandler: PERM.view }, answerNumbers)

  app.post('/numbers', { preHandler: PERM.manage }, async (req, reply) => {
    const b = NewNumber.parse(req.body)
    const privacy = link(b.privacy_url)
    if (await atPracticeLocation(req.tenantId)) throw httpError(409, 'A practice location has no WhatsApp number.')
    try {
      await withTenant(req.tenantId, async tx => {
        await checkVenue(tx, req.tenantId, b.venue_id)
        await tx`
          INSERT INTO whatsapp_numbers (tenant_id, venue_id, phone_number_id, display_phone, contact_phone, privacy_url, monthly_messages,
                                        access_token, app_secret, hook_token, verify_word)
          VALUES (${req.tenantId}, ${b.venue_id}, ${b.phone_number_id}, ${b.display_phone}, ${b.contact_phone}, ${privacy}, ${b.monthly_messages},
                  ${seal(b.access_token)}, ${seal(b.app_secret)}, ${randomBytes(24).toString('base64url')}, ${randomBytes(12).toString('hex')})`
      })
    } catch (err) { throw taken(err) }
    return reply.code(201).send(await answerNumbers(req))
  })

  app.patch('/numbers/:numberId', { preHandler: PERM.manage }, async req => {
    const id = Uuid.parse(req.params.numberId)
    const b = ChangeNumber.parse(req.body)
    const set = Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined))
    if ('privacy_url' in set) set.privacy_url = link(set.privacy_url)
    for (const k of ['access_token', 'app_secret']) if (set[k]) set[k] = seal(set[k])
    // Another key: what went wrong with the old one no longer says anything.
    if (set.access_token) Object.assign(set, { last_error: null, last_error_at: null, connected_at: null })
    if (!Object.keys(set).length) throw httpError(400, 'Nothing to change')
    try {
      await withTenant(req.tenantId, async tx => {
        await checkVenue(tx, req.tenantId, set.venue_id)
        const r = await tx`UPDATE whatsapp_numbers SET ${tx(set)}, updated_at = now() WHERE id = ${id} AND tenant_id = ${req.tenantId}`
        if (!r.count) throw httpError(404, 'Number not found')
        // Its chats go with it, to whoever works at the venue it is for now.
        if ('venue_id' in set) await tx`UPDATE whatsapp_chats SET venue_id = ${set.venue_id} WHERE number_id = ${id} AND tenant_id = ${req.tenantId}`
      })
    } catch (err) { throw taken(err) }
    return answerNumbers(req)
  })

  app.post('/numbers/:numberId/stop', { preHandler: PERM.use }, async req => {
    const id = Uuid.parse(req.params.numberId)
    const r = await withTenant(req.tenantId, tx => tx`UPDATE whatsapp_numbers SET is_on = false, updated_at = now() WHERE id = ${id} AND tenant_id = ${req.tenantId}`)
    if (!r.count) throw httpError(404, 'Number not found')
    return answerNumbers(req)
  })

  app.post('/numbers/:numberId/check', { preHandler: PERM.manage }, async req => {
    const id = Uuid.parse(req.params.numberId)
    const [n] = await withTenant(req.tenantId, tx => tx`SELECT * FROM whatsapp_numbers WHERE id = ${id} AND tenant_id = ${req.tenantId}`)
    if (!n) throw httpError(404, 'Number not found')
    let found = null, error = null
    try { found = await checkNumber({ ...n, access_token: unseal(n.access_token) }) } catch (err) {
      if (!(err instanceof WhatsAppError)) throw err
      error = err.message
    }
    await withTenant(req.tenantId, tx => tx`
      UPDATE whatsapp_numbers SET connected_at = ${error ? n.connected_at : new Date()}, last_error = ${error}, last_error_at = ${error ? new Date() : null}
       WHERE id = ${id} AND tenant_id = ${req.tenantId}`)
    return { ok: !error, error, found, ...(await answerNumbers(req)) }
  })

  app.delete('/numbers/:numberId', { preHandler: PERM.manage }, async req => {
    const id = Uuid.parse(req.params.numberId)
    const r = await withTenant(req.tenantId, tx => tx`DELETE FROM whatsapp_numbers WHERE id = ${id} AND tenant_id = ${req.tenantId}`)
    if (!r.count) throw httpError(404, 'Number not found')
    return answerNumbers(req)
  })

  app.get('/:chatId', { preHandler: PERM.view }, async req => {
    const id = Uuid.parse(req.params.chatId)
    const out = await withTenant(req.tenantId, async tx => {
      const [c] = await tx`
        SELECT c.id, c.phone, c.profile_name, c.venue_id, v.name AS venue_name, c.needs_person_at, c.last_message_at, c.last_in_at, c.booking_ids, n.display_phone
          FROM whatsapp_chats c JOIN whatsapp_numbers n ON n.id = c.number_id
          LEFT JOIN venues v ON v.id = c.venue_id AND v.tenant_id = c.tenant_id
         WHERE c.id = ${id} AND c.tenant_id = ${req.tenantId}`
      if (!c) return null
      const messages = await tx`
        SELECT * FROM (
          SELECT id, direction, author, kind, body, status, error, sent_at, created_at FROM whatsapp_messages
           WHERE chat_id = ${id} AND tenant_id = ${req.tenantId} ORDER BY sent_at DESC, created_at DESC, id DESC LIMIT 300) m
         ORDER BY sent_at, created_at, id`
      const bookings = await tx`
        SELECT b.id, upper(left(b.id::text, 8)) AS reference, b.guest_name, b.covers, b.status, b.starts_at, v.name AS venue_name, v.timezone
          FROM bookings b JOIN venues v ON v.id = b.venue_id
         WHERE b.id = ANY(${c.booking_ids}::uuid[]) AND b.tenant_id = ${req.tenantId} ORDER BY b.starts_at DESC, b.id LIMIT 20`
      const { booking_ids: _ids, ...chat } = c
      return { chat: { ...chat, phone: chat.phone ? '+' + chat.phone : null }, messages, bookings }
    })
    if (!out) throw httpError(404, 'Chat not found')
    return out
  })

  app.post('/:chatId/dealt', { preHandler: PERM.use }, async req => {
    const id = Uuid.parse(req.params.chatId)
    const r = await withTenant(req.tenantId, tx => tx`UPDATE whatsapp_chats SET needs_person_at = NULL WHERE id = ${id} AND tenant_id = ${req.tenantId}`)
    if (!r.count) throw httpError(404, 'Chat not found')
    return { ok: true }
  })
}

// ── Meta's calls ─────────────────────────────────────────────

const same = (a, b) => { const x = Buffer.from(String(a ?? '')), y = Buffer.from(String(b ?? '')); return x.length === y.length && timingSafeEqual(x, y) }
const BODY_MAX = 4 * 1024 * 1024   // Meta batches up to 1,000 updates in a call

export async function whatsappWebhookRoutes(app) {
  // The signature is over the exact bytes, so JSON comes in raw, in this plugin only.
  app.addContentTypeParser('application/json', { parseAs: 'buffer' }, (req, body, done) => done(null, body))
  // Meta calls for every group from a few addresses: counted per number, not per address.
  const limit = max => ({ rateLimit: { max, timeWindow: '1 minute', keyGenerator: req => 'wa:' + String(req.params?.token || '') } })

  app.get('/webhooks/whatsapp/:token', { config: limit(30) }, async (req, reply) => {
    const number = await numberByHook(req.params.token)
    if (!number || req.query['hub.mode'] !== 'subscribe' || !same(req.query['hub.verify_token'], number.verify_word)) {
      return reply.code(403).send({ error: 'Unknown address' })
    }
    return reply.type('text/plain').send(String(req.query['hub.challenge'] ?? '').slice(0, 200))
  })

  app.post('/webhooks/whatsapp/:token', { bodyLimit: BODY_MAX, config: limit(1200) }, async (req, reply) => {
    const number = await numberByHook(req.params.token)
    if (!number) return reply.code(404).send({ error: 'Unknown address' })
    if (!signatureOk(req.body, req.headers['x-hub-signature-256'], number.app_secret)) return reply.code(401).send({ error: 'Not signed by the connected app' })
    let payload
    try { payload = JSON.parse(req.body.toString('utf8')) } catch { return reply.code(400).send({ error: 'Not JSON' }) }
    const waiting = await receive(number, payload, req.log)
    // Answered first; what waits is in Postgres, so nothing is lost if this process stops here.
    reply.send({ ok: true })
    for (const id of waiting) wake(req.server, number.tenant_id, id)
    return reply
  })

  // Only on a server that listens, never in a test's app.
  let timer = null
  app.addHook('onListen', async () => {
    timer = setInterval(() => { sweepWaiting(app).catch(err => app.log.warn({ err: err?.message }, 'WhatsApp sweep failed')) }, SWEEP_MS)
    timer.unref?.()
  })
  app.addHook('onClose', async () => clearInterval(timer))
}
