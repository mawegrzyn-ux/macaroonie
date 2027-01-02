// src/routes/texts.js
//
// Text messages (docs/TEXT_MESSAGES.md; services/textSvc.js).
//
// /api/texts (module texts):
//   GET    /account            the group's texting account, never its token, and what was used
//   PUT    /account            { account_id, auth_token, sender }: checked with the provider
//   PATCH  /account            { is_on?, daily_limit?, pence_each?, sender? }
//   DELETE /account
//   POST   /test               { venue_id, to }: one text, sent while the person waits
//   GET    /venues/:venueId    which booking texts it sends, when and in what words
//   PUT    /venues/:venueId
//   GET    /log                ?venue_id= &before=<id>: newest first, 100 at a time
//   GET    /stops              numbers that get no texts (their last three digits)
//   POST   /stops              { phone }
//   DELETE /stops/:stopId
// POST /webhooks/texts/:token/:textId   the provider's report on a text, signed

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import {
  accountView, saveAccount, changeAccount, removeAccount, sendTest, venueTexts, saveVenueTexts,
  stopTexts, stopsView, allowTexts, readReport,
} from '../services/textSvc.js'
import { senderProblem, wordsProblem, SAMPLE } from '../../../shared/texts.js'

const PERM = { view: requirePermission('texts', 'view'), manage: requirePermission('texts', 'manage') }
const Uuid = z.string().uuid()
const Sender = z.string().trim().superRefine((s, ctx) => { const p = senderProblem(s); if (p) ctx.addIssue({ code: 'custom', message: p }) })
const Account = z.object({ account_id: z.string().trim().min(1).max(100), auth_token: z.string().trim().min(1).max(200), sender: Sender })
const Change = z.object({ is_on: z.boolean(), daily_limit: z.number().int().min(1).max(5000), pence_each: z.number().min(0).max(100), sender: Sender }).partial()
const Words = z.string().trim().max(1000).nullable().transform(v => v || null)
const Venue = z.object({
  made_on: z.boolean(), made_to: z.enum(['everyone', 'no_email']), made_words: Words,
  day_on: z.boolean(), day_at: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/), day_words: Words,
  // The phone order's text. Left out: it stays as it is.
  order_words: Words.optional(),
})
const by = req => req.user?.email || null

export default async function textRoutes(app) {
  app.addHook('preHandler', requireAuth)
  const account = async tenantId => withTenant(tenantId, tx => accountView(tx, tenantId))
  const venueOf = async (tx, tenantId, id) => {
    const [v] = await tx`SELECT id, name FROM venues WHERE id = ${id} AND tenant_id = ${tenantId}`
    if (!v) throw httpError(404, 'Venue not found')
    return v
  }

  app.get('/account', { preHandler: PERM.view }, async req => account(req.tenantId))

  app.put('/account', { preHandler: PERM.manage, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async req => {
    const { checked } = await saveAccount(req.tenantId, Account.parse(req.body), by(req))
    return { ...(await account(req.tenantId)), checked }
  })

  app.patch('/account', { preHandler: PERM.manage }, async req => {
    await changeAccount(req.tenantId, Change.parse(req.body), by(req))
    return account(req.tenantId)
  })

  app.delete('/account', { preHandler: PERM.manage }, async req => {
    await removeAccount(req.tenantId)
    return account(req.tenantId)
  })

  app.post('/test', { preHandler: PERM.manage, config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async req => {
    const body = z.object({ venue_id: Uuid, to: z.string().trim().min(1).max(40) }).parse(req.body)
    const venue = await withTenant(req.tenantId, tx => venueOf(tx, req.tenantId, body.venue_id))
    const row = await sendTest(req.tenantId, venue, body.to)
    return { status: row?.status ?? 'queued', reason: row?.reason ?? null, provider: row?.provider ?? null }
  })

  app.get('/venues/:venueId', { preHandler: PERM.view }, async req => withTenant(req.tenantId, async tx => {
    const v = await venueOf(tx, req.tenantId, Uuid.parse(req.params.venueId))
    return venueTexts(tx, req.tenantId, v.id)
  }))

  app.put('/venues/:venueId', { preHandler: PERM.manage }, async req => {
    const body = Venue.parse(req.body)
    return withTenant(req.tenantId, async tx => {
      const v = await venueOf(tx, req.tenantId, Uuid.parse(req.params.venueId))
      if (body.order_words === undefined) body.order_words = (await venueTexts(tx, req.tenantId, v.id)).order_words
      for (const [kind, words] of [['booking_made', body.made_words], ['booking_day', body.day_words], ['order_pay', body.order_words]]) {
        const p = words && wordsProblem(words, { ...SAMPLE, venue: v.name }, kind)
        if (p) throw httpError(422, p)
      }
      await saveVenueTexts(tx, req.tenantId, v.id, body, by(req))
      return venueTexts(tx, req.tenantId, v.id)
    })
  })

  app.get('/log', { preHandler: PERM.view }, async req => {
    const q = z.object({ venue_id: Uuid.optional(), before: Uuid.optional() }).parse(req.query)
    return withTenant(req.tenantId, async tx => {
      if (q.venue_id) await venueOf(tx, req.tenantId, q.venue_id)
      return tx`
        SELECT m.id, m.kind, m.to_phone, m.body, m.parts, m.status, m.reason, m.provider, m.created_at, m.sent_at, m.venue_id, v.name AS venue_name, m.booking_id
          FROM text_messages m JOIN venues v ON v.id = m.venue_id AND v.tenant_id = m.tenant_id
         WHERE m.tenant_id = ${req.tenantId} AND (${q.venue_id ?? null}::uuid IS NULL OR m.venue_id = ${q.venue_id ?? null}::uuid)
           AND (${q.before ?? null}::uuid IS NULL OR (m.created_at, m.id) < (SELECT x.created_at, x.id FROM text_messages x WHERE x.id = ${q.before ?? null}::uuid AND x.tenant_id = ${req.tenantId}))
         ORDER BY m.created_at DESC, m.id DESC LIMIT 100`
    })
  })

  app.get('/stops', { preHandler: PERM.view }, async req => withTenant(req.tenantId, tx => stopsView(tx, req.tenantId)))

  app.post('/stops', { preHandler: PERM.manage }, async req => {
    const { phone } = z.object({ phone: z.string().trim().min(1).max(40) }).parse(req.body)
    return withTenant(req.tenantId, async tx => {
      if (!(await stopTexts(tx, req.tenantId, phone))) throw httpError(422, 'Type a UK mobile number, like 07700 900123.')
      return stopsView(tx, req.tenantId)
    })
  })

  app.delete('/stops/:stopId', { preHandler: PERM.manage }, async req => {
    const id = Uuid.parse(req.params.stopId)
    return withTenant(req.tenantId, async tx => {
      if (!(await allowTexts(tx, req.tenantId, id)).count) throw httpError(404, 'That number isn\'t on the list any more')
      return stopsView(tx, req.tenantId)
    })
  })
}

// The provider's calls: many groups' reports come from few addresses, so they are counted per group.
export async function textReportRoutes(app) {
  const config = { rateLimit: { max: 600, timeWindow: '1 minute', keyGenerator: req => 'texts:' + String(req.params?.token || '') } }
  app.post('/webhooks/texts/:token/:textId', { config }, async (req, reply) => {
    const code = await readReport(req.params.token, String(req.params.textId), { headers: req.headers, body: req.body || {} })
    return reply.code(code).send(code === 200 ? { ok: true } : { error: code === 404 ? 'Unknown address' : 'Not signed by the connected account' })
  })
}
