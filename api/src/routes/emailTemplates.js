// src/routes/emailTemplates.js (emails)
//
// Guest emails: the designs, the look, previews and test sends, and the
// venues' email settings (the email designer's spec 5.2). Mounted at
// /api/email-templates (api/src/areas/emails.js).
//
// Reads need the Guest emails module's view level (email_templates), changes
// manage. A design is blocks (shared/emailDesign.js) for one kind
// (shared/emails/), per venue or for the group (venue_id null); nothing in a
// design is an id. Every draft gets the same checks before it is previewed,
// saved or test-sent: a registered kind, no venue for a group-only kind, the
// venue the tenant's, then designProblems() / lookProblems() (errors: 422
// { error, problems }). The preview and the test send are drawn by
// renderGuestEmail() (services/guestEmails.js) with the kind's sample and the
// real brand: the same code a sent email takes.
//
// Exported for Pepper's words in the designer (routes/emailAssistAi.js, the
// Pepper assist spec 7.5.3), so the kind and venue checks stay one
// implementation: Draft (a draft's body shapes), Refusal, draftTarget() (the
// kind, the venue and the brand of a draft) and guarded() (a Refusal as a 422).

import { z }  from 'zod'
import { withTenant } from '../config/db.js'
import { env } from '../config/env.js'
import { requireAuth, requirePermission, permissionLevel } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { sendEmail } from '../services/emailSvc.js'
import { seal, unseal } from '../services/vault.js'
import {
  emailContext, lookFor, buildGuestEmail, renderGuestEmail, mailVenue, mailFrom, DESIGN_COLUMNS,
} from '../services/guestEmails.js'
import { kindOf } from '../../../shared/emails/index.js'
import {
  LIMITS, normaliseDesign, normaliseLook, designProblems, lookProblems, hasErrors,
} from '../../../shared/emailDesign.js'

// Guest emails permission: view reads (secrets hidden), manage changes.
const PERM = {
  view:   requirePermission('email_templates', 'view'),
  manage: requirePermission('email_templates', 'manage'),
}

// Tests sent per tenant per hour (counted from email_log, rule 16).
const TESTS_PER_HOUR = 20

// ── Bodies ──────────────────────────────────────────────────
// The shapes only. v, the subject's being empty and the limits inside a
// design come back as problems (422) from designProblems(), so the designer
// shows them where they are; a body past these bounds is a 400.

const Design = z.object({
  v:      z.number(),
  blocks: z.array(z.unknown()).max(LIMITS.blocks),
}).passthrough()

const Look = z.object({
  v:      z.number(),
  header: z.array(z.unknown()).max(LIMITS.lookBlocks).optional(),
  footer: z.array(z.unknown()).max(LIMITS.lookBlocks).optional(),
}).passthrough()

export const Draft = {
  venue_id:  z.string().uuid().nullable().default(null),
  kind:      z.string().max(60),
  subject:   z.string().max(LIMITS.subject),
  preheader: z.string().max(LIMITS.preheader).default(''),
  design:    Design,
}

const PreviewBody = z.object({ ...Draft, look: Look.nullable().optional(), scheme: z.enum(['light', 'dark']).default('light') })
const DesignBody  = z.object(Draft)
const TestBody    = z.object({ ...Draft, look: Look.nullable().optional(), to: z.string().email() })
const LookBody    = z.object({ look: Look })
const ContextQuery = z.object({ venue_id: z.string().uuid().optional() })

// A check that refuses: 422 with the problems beside the words.
export class Refusal extends Error {
  constructor(message, problems) { super(message); this.problems = problems }
}
const refusal = (message, code, where = 'blocks') => new Refusal(message, [{ level: 'error', code, where, message }])

// A refused draft: 422 with its problems (objects, so not through
// httpError(), whose problems are sentences).
const refused = (reply, err) => reply.code(422).send({ error: err.message, problems: err.problems })

/** A route handler whose Refusal is a 422 { error, problems }; any other error goes on. */
export const guarded = handler => async (req, reply) => {
  try { return await handler(req, reply) } catch (err) {
    if (err instanceof Refusal) return refused(reply, err)
    throw err
  }
}

/**
 * What a draft is for, inside the tenant's transaction: the kind (a
 * registered one), the venue (the tenant's, and none for a group-only kind)
 * and the brand it is drawn with. Throws a Refusal for the kind or the
 * venue; a venue that isn't the tenant's is a 404.
 * -> { kind, venue: { id, name } | null, brand }
 */
export async function draftTarget(tx, tenantId, body) {
  const kind = kindOf(body.kind)
  if (!kind) throw refusal('There is no guest email called ' + String(body.kind).slice(0, 60) + '.', 'kind')
  if (kind.venue === false && body.venue_id) {
    throw refusal('This email is the same at every location: make it for All locations.', 'venue')
  }
  let venue = null
  if (body.venue_id) {
    [venue] = await tx`SELECT id, name FROM venues WHERE id = ${body.venue_id} AND tenant_id = ${tenantId}`
    if (!venue) throw httpError(404, 'Venue not found')
  }
  const brand = await emailContext(tx, tenantId, venue?.id ?? null)
  return { kind, venue, brand }
}

/**
 * A draft's checks, inside the tenant's transaction: draftTarget() (the
 * kind, the venue, the brand), then the design's (and a draft look's)
 * problems. Throws a Refusal on an error; a missing venue is a 404.
 */
async function checkDraft(tx, tenantId, body, { look } = {}) {
  const { kind, venue, brand } = await draftTarget(tx, tenantId, body)
  const problems = [
    ...designProblems(body.design, kind, { subject: body.subject, preheader: body.preheader, brand, tenantId }),
    ...(look == null ? [] : lookProblems(look, { brand, tenantId })),
  ]
  if (hasErrors(problems)) throw new Refusal('This email has problems to put right first.', problems)
  return { kind, venue, brand, problems }
}

// The kind's sample, with the picked venue's name.
function sampleOf(kind, venue) {
  const fields = { ...(kind.sample?.fields || {}) }
  if (venue && kind.venue !== false) fields.venue_name = venue.name
  return { fields, details: kind.sample?.details || [] }
}

// A draft drawn as the designer shows it: the route's problems, and the
// render's size warning.
async function drawDraft({ tenantId, kind, venue, brand, problems }, body, look, { scheme = 'auto', fields: extra = {} } = {}) {
  const sample = sampleOf(kind, venue)
  const out = await renderGuestEmail({
    tenantId, kind, design: normaliseDesign(body.design), subject: body.subject, preheader: body.preheader,
    look, brand, fields: { ...sample.fields, ...extra }, details: sample.details,
  }, { scheme, strict: true })
  return { ...out, problems: [...problems, ...out.problems.filter(p => p.code === 'size')] }
}

async function logTest(tenantId, type, to, subject, provider, providerId, status, error) {
  await withTenant(tenantId, tx => tx`
    INSERT INTO email_log
      (tenant_id, booking_id, template_type, recipient, subject,
       provider, provider_id, status, error, sent_at)
    VALUES
      (${tenantId}, NULL, ${type}, ${to}, ${subject},
       ${provider}, ${providerId}, ${status}, ${error},
       ${status === 'sent' ? new Date() : null})
  `).catch(() => {})
}

// A test send's log row, taken as its place in the hourly count, marked sent or failed.
async function settleTest(tenantId, id, { subject, provider, providerId, status, error }) {
  await withTenant(tenantId, tx => tx`
    UPDATE email_log
       SET subject = ${subject}, provider = ${provider}, provider_id = ${providerId},
           status = ${status}, error = ${error}, sent_at = ${status === 'sent' ? new Date() : null}
     WHERE id = ${id} AND tenant_id = ${tenantId}
  `).catch(() => {})
}

const EmailSettingsBody = z.object({
  email_provider:        z.enum(['sendgrid', 'postmark', 'mailgun', 'ses', 'smtp']).optional(),
  from_name:             z.string().max(200).nullable().optional(),
  from_email:            z.string().email().nullable().optional(),
  reply_to:              z.string().email().nullable().optional(),
  // Keys: a string replaces the saved one (stored sealed, migration 179),
  // null removes it, left out (or empty) keeps it.
  provider_api_key:      z.string().nullable().optional(),
  provider_secret:       z.string().nullable().optional(),   // SES secret access key
  provider_domain:       z.string().nullable().optional(),
  provider_region:       z.string().nullable().optional(),
  smtp_host:             z.string().nullable().optional(),
  smtp_port:             z.coerce.number().int().nullable().optional(),
  smtp_user:             z.string().nullable().optional(),
  smtp_pass:             z.string().nullable().optional(),
  smtp_secure:           z.boolean().optional(),
  reminder_enabled:      z.boolean().optional(),
  reminder_hours_before: z.coerce.number().int().min(1).max(168).optional(),
  allow_guest_modify:    z.boolean().optional(),
  allow_guest_cancel:    z.boolean().optional(),
  cancel_cutoff_hours:   z.coerce.number().int().min(0).optional(),
})

// Provider keys are never sent back, sealed or not: people who can change
// the settings see the last four characters, others nothing.
const SECRET_FIELDS = ['provider_api_key', 'provider_secret', 'smtp_pass']
function settingsView(row, manage) {
  const out = { ...row }
  for (const k of SECRET_FIELDS) {
    out[k] = null
    if (!manage || !row[k]) continue
    try { out[k + '_hint'] = unseal(row[k]).slice(-4) } catch { out[k + '_hint'] = '????' }
  }
  if (!manage) out.secrets_hidden = true
  return out
}

export default async function emailTemplateRoutes(app) {
  app.addHook('preHandler', requireAuth)

  // ── GET /context?venue_id= ──────────────────────────────
  // What the designer draws with: the brand (for the location, else the
  // group), the look, and the group's and that location's design rows.
  app.get('/context', { preHandler: PERM.view }, async (req) => {
    const { venue_id: venueId = null } = ContextQuery.parse(req.query)
    return withTenant(req.tenantId, async tx => {
      if (venueId) {
        const [v] = await tx`SELECT id FROM venues WHERE id = ${venueId} AND tenant_id = ${req.tenantId}`
        if (!v) throw httpError(404, 'Venue not found')
      }
      const [brand, [look], designs] = await Promise.all([
        emailContext(tx, req.tenantId, venueId),
        tx`SELECT look, updated_at, updated_by FROM email_look WHERE tenant_id = ${req.tenantId}`,
        tx`
          SELECT ${tx(DESIGN_COLUMNS)} FROM email_templates
           WHERE tenant_id = ${req.tenantId}
             AND (venue_id IS NULL OR venue_id = ${venueId}::uuid)
           ORDER BY kind, venue_id NULLS FIRST`,
      ])
      return { venue_id: venueId, brand, look: look || null, designs }
    })
  })

  // ── POST /preview ───────────────────────────────────────
  // The draft drawn with the kind's sample and the real brand; writes
  // nothing. The draft look, else the saved one.
  app.post('/preview', { preHandler: PERM.view }, guarded(async (req) => {
    const body = PreviewBody.parse(req.body)
    const data = await withTenant(req.tenantId, async tx => {
      const checked = await checkDraft(tx, req.tenantId, body, { look: body.look })
      const look = body.look != null ? normaliseLook(body.look) : await lookFor(tx, req.tenantId)
      return { ...checked, look }
    })
    const out = await drawDraft({ tenantId: req.tenantId, ...data }, body, data.look, { scheme: body.scheme })
    return { subject: out.subject, preheader: out.preheader, html: out.html, text: out.text, problems: out.problems, bytes: out.bytes }
  }))

  // ── PUT /designs ────────────────────────────────────────
  // A kind's design for a location (venue_id) or the group (null): the
  // whole design, subject and inbox line in one save (rule 13).
  app.put('/designs', { preHandler: PERM.manage }, guarded(async (req) => {
    const body = DesignBody.parse(req.body)
    const by = req.user?.email ?? null
    const { row, problems } = await withTenant(req.tenantId, async tx => {
      const { problems } = await checkDraft(tx, req.tenantId, body)
      const design = normaliseDesign(body.design)
      const [row] = await tx`
        INSERT INTO email_templates (tenant_id, venue_id, kind, subject, preheader, design, updated_by)
        VALUES (${req.tenantId}, ${body.venue_id}, ${body.kind}, ${body.subject}, ${body.preheader}, ${tx.json(design)}, ${by})
        ON CONFLICT (tenant_id, venue_id, kind) DO UPDATE
          SET subject = EXCLUDED.subject, preheader = EXCLUDED.preheader, design = EXCLUDED.design,
              updated_by = EXCLUDED.updated_by, updated_at = now()
        RETURNING ${tx(DESIGN_COLUMNS)}`
      return { row, problems }
    })
    return { ...row, problems }
  }))

  // ── DELETE /designs/:designId ───────────────────────────
  // Reset: the location falls back to the group's design, the group to the
  // built-in.
  app.delete('/designs/:designId', { preHandler: PERM.manage }, async (req) => {
    const [row] = await withTenant(req.tenantId, tx => tx`
      DELETE FROM email_templates
       WHERE id = ${req.params.designId} AND tenant_id = ${req.tenantId}
      RETURNING id`)
    if (!row) throw httpError(404, 'Design not found')
    return { ok: true }
  })

  // ── PUT /look, DELETE /look ─────────────────────────────
  // The header and footer round every guest email (per tenant).
  app.put('/look', { preHandler: PERM.manage }, guarded(async (req) => {
    const body = LookBody.parse(req.body)
    const by = req.user?.email ?? null
    const out = await withTenant(req.tenantId, async tx => {
      const brand = await emailContext(tx, req.tenantId, null)
      const problems = lookProblems(body.look, { brand, tenantId: req.tenantId })
      if (hasErrors(problems)) throw new Refusal('The look has problems to put right first.', problems)
      const look = normaliseLook(body.look)
      const [row] = await tx`
        INSERT INTO email_look (tenant_id, look, updated_by)
        VALUES (${req.tenantId}, ${tx.json(look)}, ${by})
        ON CONFLICT (tenant_id) DO UPDATE
          SET look = EXCLUDED.look, updated_by = EXCLUDED.updated_by, updated_at = now()
        RETURNING look, updated_at, updated_by`
      return { ...row, problems }
    })
    return out
  }))

  app.delete('/look', { preHandler: PERM.manage }, async (req) => {
    await withTenant(req.tenantId, tx => tx`DELETE FROM email_look WHERE tenant_id = ${req.tenantId}`)
    return { ok: true }
  })

  // ── POST /test ──────────────────────────────────────────
  // Sends what is on screen, saved or not, with the sample fields, through
  // the location's sender (a group-only kind, or All locations: mailVenue()),
  // subject "[TEST] ...", logged as <kind>_test. At most 20 an hour per
  // tenant: the count and this send's log row (queued, its place in the
  // count) are made under one lock per tenant in one transaction, so tests
  // sent at once can't all read the same count. The row is then marked sent
  // or failed.
  app.post('/test', { preHandler: PERM.manage }, guarded(async (req, reply) => {
    const body = TestBody.parse(req.body)
    const type = body.kind + '_test'
    const data = await withTenant(req.tenantId, async tx => {
      await tx`SELECT pg_advisory_xact_lock(hashtext(${'email-test:' + req.tenantId}))`
      const [{ n }] = await tx`
        SELECT count(*)::int AS n FROM email_log
         WHERE tenant_id = ${req.tenantId}
           AND template_type LIKE '%\_test'
           AND created_at > now() - interval '1 hour'`
      if (n >= TESTS_PER_HOUR) return { limited: true }
      const checked = await checkDraft(tx, req.tenantId, body, { look: body.look })
      const look = body.look != null ? normaliseLook(body.look) : await lookFor(tx, req.tenantId)
      let sender
      if (checked.kind.venue !== false && checked.venue) {
        const [settings] = await tx`
          SELECT * FROM venue_email_settings WHERE venue_id = ${checked.venue.id} AND tenant_id = ${req.tenantId}`
        sender = { venue: checked.venue, settings: settings || null }
      } else {
        sender = await mailVenue(tx, req.tenantId, null)
      }
      const [slot] = await tx`
        INSERT INTO email_log (tenant_id, booking_id, template_type, recipient, subject, status)
        VALUES (${req.tenantId}, NULL, ${type}, ${body.to}, ${'[TEST] ' + body.subject}, 'queued')
        RETURNING id`
      return { ...checked, look, sender, slot: slot.id }
    })
    if (data.limited) return reply.code(429).send({ error: 'That is ' + TESTS_PER_HOUR + ' test emails in the last hour: try again later.' })

    const { provider, credentials, from, replyTo } = mailFrom(data.sender.settings, data.sender.venue?.name)
    let subject = '[TEST] ' + body.subject
    let result
    try {
      const out = await drawDraft({ tenantId: req.tenantId, ...data }, body, data.look, { fields: { guest_email: body.to } })
      subject = '[TEST] ' + out.subject
      try {
        result = await sendEmail({ tenantId: req.tenantId, provider, credentials, from, to: body.to, replyTo, subject, html: out.html, text: out.text })
      } catch (err) {
        throw httpError(422, `Test email failed: ${err.message}`)
      }
    } catch (err) {
      await settleTest(req.tenantId, data.slot, { subject, provider, providerId: null, status: 'failed', error: err.message })
      throw err
    }
    await settleTest(req.tenantId, data.slot, { subject, provider: result.provider, providerId: result.providerId, status: 'sent', error: null })
    return { ok: true, provider: result.provider, messageId: result.providerId, to: body.to, subject }
  }))

  // ── POST /send-test ─────────────────────────────────────
  // The Widget test page's send: a booking email's saved design (the
  // venue's, the group's or the built-in) with sample fields, through the
  // venue's sender. Logged as <type>_test with booking_id NULL.
  //
  // Body: { venue_id, type: 'confirmation'|'reminder'|'modification'|'cancellation', to: string }
  app.post('/send-test', { preHandler: PERM.manage }, async (req) => {
    const body = z.object({
      venue_id: z.string().uuid(),
      type:     z.enum(['confirmation', 'reminder', 'modification', 'cancellation']),
      to:       z.string().email(),
    }).parse(req.body)
    const kindId = 'booking.' + body.type

    const data = await withTenant(req.tenantId, async tx => {
      const [venue] = await tx`
        SELECT id, name FROM venues WHERE id = ${body.venue_id} AND tenant_id = ${req.tenantId}`
      if (!venue) return null
      const [settings] = await tx`
        SELECT * FROM venue_email_settings
         WHERE venue_id = ${body.venue_id}
           AND tenant_id = ${req.tenantId}
      `
      const sample = kindOf(kindId).sample
      const fields = {
        ...sample.fields,
        venue_name:  venue.name,
        guest_email: body.to,
        manage_link: `${env.PUBLIC_SITE_SCHEME}://${env.PUBLIC_ROOT_DOMAIN}/manage/00000000-0000-0000-0000-000000000000`,
      }
      const email = await buildGuestEmail(tx, { tenantId: req.tenantId, venueId: venue.id, kindId, fields, details: sample.details })
      return { venue, settings, email }
    })

    if (!data) throw httpError(404, 'Venue not found')
    const { venue, settings, email } = data
    const out = await renderGuestEmail(email)
    const subject = '[TEST] ' + out.subject
    const { provider, credentials, from, replyTo } = mailFrom(settings, venue.name)

    let result
    try {
      result = await sendEmail({ tenantId: req.tenantId, provider, credentials, from, to: body.to, replyTo, subject, html: out.html, text: out.text })
    } catch (err) {
      await logTest(req.tenantId, body.type + '_test', body.to, subject, provider, null, 'failed', err.message)
      throw httpError(422, `Test email failed: ${err.message}`)
    }
    await logTest(req.tenantId, body.type + '_test', body.to, subject, result.provider, result.providerId, 'sent', null)

    return {
      ok:        true,
      provider:  result.provider,
      messageId: result.providerId,
      to:        body.to,
      subject,
    }
  })

  // ── GET /email-templates/log?limit=50 ───────────────────
  // The whole group's newest rows: the Sent emails tab and Pepper's
  // email_log tool. A venue's rows, and older pages: /api/email-monitoring/log.
  app.get('/log', { preHandler: PERM.view }, async (req) => {
    const limit = Math.min(Number(req.query.limit) || 50, 200)
    return withTenant(req.tenantId, tx => tx`
      SELECT el.*, b.guest_name, b.covers, b.starts_at
        FROM email_log el
        LEFT JOIN bookings b ON b.id = el.booking_id
       WHERE el.tenant_id = ${req.tenantId}
       ORDER BY el.created_at DESC
       LIMIT ${limit}
    `)
  })

  // ── Venue email settings ────────────────────────────────

  app.get('/settings/:venueId', { preHandler: PERM.view }, async (req) => {
    const [row] = await withTenant(req.tenantId, tx => tx`
      SELECT * FROM venue_email_settings
       WHERE venue_id = ${req.params.venueId}
         AND tenant_id = ${req.tenantId}
    `)
    if (!row) return {}
    return settingsView(row, await permissionLevel(req, 'email_templates') === 'manage')
  })

  // POST + PATCH are aliases — both upsert the venue_email_settings row
  // with whatever body fields are supplied. Originally POST ignored the
  // body (only persisted email_provider) which silently dropped credentials
  // on the first save. Now both go through the same upsert.
  const upsertSettings = async (req, reply, statusCode) => {
    const body = EmailSettingsBody.parse(req.body)
    for (const k of SECRET_FIELDS) {
      if (body[k] === '' || body[k] === undefined) delete body[k]
      else if (body[k] !== null) body[k] = seal(body[k])
    }
    const fields = Object.keys(body)

    const [row] = await withTenant(req.tenantId, async tx => {
      const [venue] = await tx`
        SELECT id FROM venues WHERE id = ${req.params.venueId} AND tenant_id = ${req.tenantId}
      `
      if (!venue) throw httpError(404, 'Venue not found')

      // Ensure a row exists, then dynamically UPDATE the supplied fields.
      // Two-step (rather than INSERT...ON CONFLICT DO UPDATE SET ...) so we
      // don't have to enumerate every column twice.
      await tx`
        INSERT INTO venue_email_settings (tenant_id, venue_id, email_provider)
        VALUES (${req.tenantId}, ${req.params.venueId}, ${body.email_provider || 'sendgrid'})
        ON CONFLICT (venue_id) DO NOTHING
      `

      if (fields.length) {
        return tx`
          UPDATE venue_email_settings
             SET ${tx(body, ...fields)}, updated_at = now()
           WHERE venue_id = ${req.params.venueId}
             AND tenant_id = ${req.tenantId}
          RETURNING *
        `
      } else {
        return tx`
          SELECT * FROM venue_email_settings
           WHERE venue_id = ${req.params.venueId} AND tenant_id = ${req.tenantId}
        `
      }
    })

    return reply.code(statusCode).send(settingsView(row, true))
  }

  app.post('/settings/:venueId',  { preHandler: PERM.manage},
    (req, reply) => upsertSettings(req, reply, 201))

  app.patch('/settings/:venueId', { preHandler: PERM.manage},
    (req, reply) => upsertSettings(req, reply, 200))
}
