// src/routes/emailMonitoring.js
//
// Email monitoring API — backs the /email-monitoring admin page.
// Combines our local email_log (what we tried to send) with the
// SendGrid Stats + Suppression APIs (delivery / bounces / spam).
//
// Mounted at /api/email-monitoring (api/src/areas/emails.js).
//
//   GET  /summary?venue_id=&days=30      — the local log's totals by status for
//                                          the venue (none: the group), and the
//                                          SendGrid stats + suppressions of the
//                                          venue's own key (its whole account)
//   GET  /stats?venue_id=...&days=30     — daily breakdown (delivered/bounced/etc)
//   GET  /suppressions/:type?venue_id    — bounces / blocks / spam_reports / invalid_emails
//   DELETE /suppressions/:type/:email?venue_id — remove from suppression
//   GET  /log?venue_id=&limit=100&before= — the local email_log, newest first, a
//                                          page at a time (before: the last row read)
//
// A row of email_log belongs to its booking's venue, else its online
// order's: the bookings.emails report subject's rule (venue in
// api/src/reports/catalogue/bookings.js). A row with neither (a test email
// from the designer or the Widget test page) belongs to no venue, so it is
// counted and listed only when no venue is asked for. Every venue_id is
// checked as the tenant's (rule 4): another tenant's, or an id that is no
// venue, is a 404. SendGrid is asked only with the venue's own key, never
// the platform's (loadSendgridKey()).

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requireRole, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import {
  getStats,
  getSuppressions,
  removeSuppression,
  pingApiKey,
} from '../services/sendgridSvc.js'
import { unseal } from '../services/vault.js'

// Guest emails permission: view reads. Clearing a suppression stays owner only.
const PERM = {
  view:        requirePermission('email_templates', 'view'),
  ownerManage: [requireRole('owner'), requirePermission('email_templates', 'manage')],
}

const SUPPRESSION_TYPES = ['bounces', 'blocks', 'spam_reports', 'invalid_emails']
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Days back the figures cover: 1 to 90, 30 when not given. */
const windowDays = d => Math.min(Math.max(Math.trunc(Number(d)) || 30, 1), 90)

/** The venue a request asks about (?venue_id), checked as the tenant's:
 *  null when none is asked for (the group), a 404 for an id that is not one
 *  of the tenant's venues. */
async function venueAsked(tx, tenantId, raw) {
  if (raw === undefined || raw === '') return null
  if (typeof raw !== 'string' || !UUID_RE.test(raw)) throw httpError(404, 'Venue not found')
  const [v] = await tx`SELECT id FROM venues WHERE id = ${raw} AND tenant_id = ${tenantId}`
  if (!v) throw httpError(404, 'Venue not found')
  return v.id
}

/** The row a page of the log starts after (?before, the last row read),
 *  checked as the tenant's: null for the first page. */
async function cursorAsked(tx, tenantId, raw) {
  if (raw === undefined || raw === '') return null
  if (typeof raw !== 'string' || !UUID_RE.test(raw)) throw httpError(404, 'Email not found')
  const [row] = await tx`SELECT id FROM email_log WHERE id = ${raw} AND tenant_id = ${tenantId}`
  if (!row) throw httpError(404, 'Email not found')
  return row.id
}

/** email_log with the booking or online order that places each row at a
 *  venue (the row's venue is COALESCE(b.venue_id, o.venue_id)). */
const logWithVenue = tx => tx`
  email_log el
  LEFT JOIN bookings b ON b.id = el.booking_id AND b.tenant_id = el.tenant_id
  LEFT JOIN orders   o ON o.id = el.order_id   AND o.tenant_id = el.tenant_id`

/** Only the venue's rows, or every row of the tenant when venueId is null. */
const atVenue = (tx, venueId) => venueId ? tx`AND COALESCE(b.venue_id, o.venue_id) = ${venueId}` : tx``

/** The checked venue of a SendGrid route, which needs one (its key). */
async function sendgridVenue(req) {
  const venueId = await withTenant(req.tenantId, tx => venueAsked(tx, req.tenantId, req.query.venue_id))
  if (!venueId) throw httpError(400, 'venue_id is required')
  return venueId
}

/**
 * The venue's own SendGrid API key (stored sealed, migration 179), or null
 * when the venue uses another provider or has no key of its own. Never the
 * platform's SENDGRID_API_KEY, which sending falls back to (emailCredentials()
 * in emailSvc.js): that account holds every tenant's sends and suppressions,
 * so monitoring with it would show, and let an owner change, other tenants'
 * guests' addresses (outstanding 383). Whatever a key opens is that whole
 * SendGrid account: a key entered at several venues shows the same figures
 * at each.
 */
async function loadSendgridKey(tenantId, venueId) {
  const [settings] = await withTenant(tenantId, tx => tx`
    SELECT email_provider, provider_api_key
      FROM venue_email_settings
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}
     LIMIT 1
  `)
  const provider = settings?.email_provider || 'sendgrid'
  if (provider !== 'sendgrid') return { provider, apiKey: null }
  return { provider, apiKey: unseal(settings?.provider_api_key) || null }
}

function defaultDateRange(days = 30) {
  const end   = new Date()
  const start = new Date(end.getTime() - days * 24 * 60 * 60 * 1000)
  const fmt   = (d) => d.toISOString().slice(0, 10)
  return { startDate: fmt(start), endDate: fmt(end) }
}

export default async function emailMonitoringRoutes(app) {
  app.addHook('preHandler', requireAuth)

  // ── GET /summary ────────────────────────────────────────
  // One-shot: the local log's totals by status over the window (the
  // venue's rows, or with no venue_id the group's, test emails included),
  // and for a venue its SendGrid stats and suppression lists (its own key),
  // so the page needs no 5 round-trips. With no venue there is no key to
  // ask SendGrid with: sendgrid and suppressions are null.
  app.get('/summary', { preHandler: PERM.view}, async (req) => {
    const days  = windowDays(req.query.days)
    const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000)

    const { venueId, localTotals } = await withTenant(req.tenantId, async tx => {
      const venueId = await venueAsked(tx, req.tenantId, req.query.venue_id)
      const rows = await tx`
        SELECT el.status, COUNT(*)::int AS c
          FROM ${logWithVenue(tx)}
         WHERE el.tenant_id = ${req.tenantId}
           AND el.created_at >= ${since}
           ${atVenue(tx, venueId)}
         GROUP BY el.status
      `
      return { venueId, localTotals: Object.fromEntries(rows.map(r => [r.status, r.c])) }
    })

    if (!venueId) {
      return { venue_id: null, provider: null, configured: false, days, local: localTotals, sendgrid: null, suppressions: null }
    }

    const { provider, apiKey } = await loadSendgridKey(req.tenantId, venueId)

    if (provider !== 'sendgrid' || !apiKey) {
      return {
        venue_id:          venueId,
        provider,
        configured:        false,
        days,
        local:             localTotals,
        sendgrid:          null,
        suppressions:      null,
      }
    }

    const { startDate, endDate } = defaultDateRange(days)

    // Fetch in parallel; failures degrade gracefully (return nulls).
    const [stats, bounces, blocks, spam, invalid, ping] = await Promise.all([
      getStats({ apiKey, startDate, endDate }).catch(e => ({ __error: e.message })),
      getSuppressions({ apiKey, type: 'bounces',        limit: 100 }).catch(() => null),
      getSuppressions({ apiKey, type: 'blocks',         limit: 100 }).catch(() => null),
      getSuppressions({ apiKey, type: 'spam_reports',   limit: 100 }).catch(() => null),
      getSuppressions({ apiKey, type: 'invalid_emails', limit: 100 }).catch(() => null),
      pingApiKey({ apiKey }).then(() => true).catch(() => false),
    ])

    // Aggregate stats across the window
    let totals = null
    let series = null
    if (Array.isArray(stats)) {
      totals = stats.reduce((acc, day) => {
        for (const k of Object.keys(day)) {
          if (k === 'date') continue
          acc[k] = (acc[k] || 0) + (Number(day[k]) || 0)
        }
        return acc
      }, {})
      series = stats
    }

    return {
      venue_id:     venueId,
      provider:     'sendgrid',
      configured:   ping,
      days,
      local:        localTotals,
      sendgrid: {
        totals,
        series,
        statsError: stats?.__error ?? null,
      },
      suppressions: {
        bounces:        bounces        ?? [],
        blocks:         blocks         ?? [],
        spam_reports:   spam           ?? [],
        invalid_emails: invalid        ?? [],
      },
    }
  })

  // ── GET /stats ──────────────────────────────────────────
  app.get('/stats', { preHandler: PERM.view}, async (req) => {
    const venueId = await sendgridVenue(req)
    const days    = windowDays(req.query.days)
    const { provider, apiKey } = await loadSendgridKey(req.tenantId, venueId)
    if (provider !== 'sendgrid') throw httpError(400, `Venue is using ${provider}, not SendGrid`)
    if (!apiKey) throw httpError(400, 'No SendGrid API key configured for this venue')
    const { startDate, endDate } = defaultDateRange(days)
    return getStats({ apiKey, startDate, endDate })
  })

  // ── GET /suppressions/:type ─────────────────────────────
  app.get('/suppressions/:type', { preHandler: PERM.view}, async (req) => {
    if (!SUPPRESSION_TYPES.includes(req.params.type)) {
      throw httpError(400, 'Invalid suppression type')
    }
    const venueId = await sendgridVenue(req)
    const { provider, apiKey } = await loadSendgridKey(req.tenantId, venueId)
    if (provider !== 'sendgrid') throw httpError(400, `Venue is using ${provider}, not SendGrid`)
    if (!apiKey) throw httpError(400, 'No SendGrid API key configured')
    return getSuppressions({ apiKey, type: req.params.type, limit: Math.min(Number(req.query.limit) || 100, 500) })
  })

  // ── DELETE /suppressions/:type/:email ───────────────────
  app.delete('/suppressions/:type/:email', { preHandler: PERM.ownerManage}, async (req) => {
    if (!SUPPRESSION_TYPES.includes(req.params.type)) {
      throw httpError(400, 'Invalid suppression type')
    }
    const venueId = await sendgridVenue(req)
    const { provider, apiKey } = await loadSendgridKey(req.tenantId, venueId)
    if (provider !== 'sendgrid') throw httpError(400, `Venue is using ${provider}, not SendGrid`)
    if (!apiKey) throw httpError(400, 'No SendGrid API key configured')
    return removeSuppression({ apiKey, type: req.params.type, email: req.params.email })
  })

  // ── GET /log ────────────────────────────────────────────
  // Local email_log (what WE tried to send), newest first: the venue's rows
  // (each with venue_id and venue_name, its booking's or order's), or with
  // no venue_id every row of the group. A page is up to `limit` rows (1 to
  // 500, 100 when not given); before= the last row's id gives the rows
  // after it. The page starts after that row's own created_at and id,
  // compared in SQL: a time read back into JavaScript keeps milliseconds
  // only, so a cursor of it would skip or repeat rows (general.md). Fewer
  // rows than the limit: the last page. Still an array, as every caller
  // reads it (the page, Today's failed booking emails, the simulator).
  app.get('/log', { preHandler: PERM.view}, async (req) => {
    const limit = Math.min(Math.max(Math.trunc(Number(req.query.limit)) || 100, 1), 500)
    const rows = await withTenant(req.tenantId, async tx => {
      const venueId = await venueAsked(tx, req.tenantId, req.query.venue_id)
      const before  = await cursorAsked(tx, req.tenantId, req.query.before)
      return tx`
        SELECT el.*, b.guest_name, b.starts_at,
               COALESCE(b.venue_id, o.venue_id) AS venue_id, v.name AS venue_name
          FROM ${logWithVenue(tx)}
          LEFT JOIN venues v ON v.id = COALESCE(b.venue_id, o.venue_id) AND v.tenant_id = el.tenant_id
         WHERE el.tenant_id = ${req.tenantId}
           ${atVenue(tx, venueId)}
           ${before ? tx`AND (el.created_at, el.id) < (SELECT c.created_at, c.id FROM email_log c WHERE c.id = ${before} AND c.tenant_id = ${req.tenantId})` : tx``}
         ORDER BY el.created_at DESC, el.id DESC
         LIMIT ${limit}
      `
    })
    return rows
  })
}
