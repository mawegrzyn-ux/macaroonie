// src/routes/testData.js
//
// Dev/test-data tooling for pre-prod QA:
//   - POST /:venueId/test-data/seed  — generate dummy bookings across a date
//     range at a target occupancy level, so operators can populate a month
//     of realistic-looking data to exercise Timeline/Bookings without
//     manually creating dozens of bookings.
//   - POST /:venueId/test-data/clear — delete the bookings the seed made
//     (bookings.is_generated, migration 370) for a date range or the whole
//     venue. Every other booking is left alone, and so is a generated one
//     with a payments row (a Stripe PaymentIntent: money is never removed
//     by a test tool). dry_run counts the same way before the destructive
//     call (the UI double-confirms on top of this).
//   - POST /:venueId/test-data/till/generate and /till/clear — past
//     trading days of till sales (services/tillTestDataSvc.js, migration 245).
//
// Bookings are inserted directly (bypassing holds/Stripe/slot-cap checks),
// same bypass precedent as POST /bookings/admin-override. Table assignment
// is a simple per-sitting random subset of active tables sized to the
// requested occupancy — it does not replicate get_available_slots()'s full
// allocation logic, which is unnecessary for synthetic test data.
//
// Mounted at /api/venues (see api/src/areas/bookings.js) — same prefix as venues/schedules/cashRecon.

import { z }          from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { requireOwnVenue } from '../middleware/venue.js'
import { httpError }  from '../middleware/error.js'
import { HS_KINDS, generateHsData, clearGenerated } from '../services/hsTestDataSvc.js'
import { localParts } from '../services/orderSvc.js'
import { generateTillSales, clearTillSales, tillRangeProblem, TILL_MAX_PER_DAY } from '../services/tillTestDataSvc.js'
import { ensureSettings } from '../services/posSvc.js'
import { businessDate } from '../../../shared/pos/reports.js'
import { bookingInstant } from '../services/guestBookingSvc.js'

const HS_MAX_DAYS = 366

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS  = 86_400_000
const MAX_RANGE_DAYS = 92 // ~3 months — keeps generation inside one request/transaction

const SEED_STATUSES = z.enum(['unconfirmed', 'confirmed', 'reconfirmed', 'arrived', 'seated', 'checked_out'])

// Resolves the day's sittings using the same Priority 1→2→3 cascade as
// GET /venues/:venueId/schedule/sittings-for-date (schedules.js) and
// get_available_slots(): named exception → single-date override → weekly
// template. Only opens_at/closes_at are needed here (no slot-cap or
// doors-close nuance — synthetic bookings don't go through slot resolution).
// Every query filters the tenant itself (rule 1; RLS is the backstop).
async function resolveSittingsForDate(tx, tenantId, venueId, date) {
  const dow = new Date(date + 'T12:00:00Z').getUTCDay()

  const [exception] = await tx`
    SELECT id, is_closed FROM schedule_exceptions
     WHERE venue_id = ${venueId} AND tenant_id = ${tenantId}
       AND ${date}::date BETWEEN date_from AND date_to
     ORDER BY priority DESC, (date_to - date_from) ASC LIMIT 1
  `
  if (exception) {
    if (exception.is_closed) return []
    const [excTemplate] = await tx`
      SELECT id, is_open FROM exception_day_templates
       WHERE exception_id = ${exception.id} AND tenant_id = ${tenantId} AND day_of_week = ${dow}
    `
    if (excTemplate) {
      if (!excTemplate.is_open) return []
      return tx`
        SELECT opens_at, closes_at FROM exception_sittings
         WHERE template_id = ${excTemplate.id} AND tenant_id = ${tenantId} ORDER BY opens_at
      `
    }
    // Exception found but no DOW template configured — fall through.
  }

  const [override] = await tx`
    SELECT id, is_open FROM schedule_date_overrides
     WHERE venue_id = ${venueId} AND tenant_id = ${tenantId} AND override_date = ${date}::date
  `
  if (override) {
    if (!override.is_open) return []
    return tx`
      SELECT opens_at, closes_at FROM override_sittings
       WHERE override_id = ${override.id} AND tenant_id = ${tenantId} ORDER BY opens_at
    `
  }

  const [template] = await tx`
    SELECT id, is_open FROM venue_schedule_templates
     WHERE venue_id = ${venueId} AND tenant_id = ${tenantId} AND day_of_week = ${dow}
  `
  if (!template || !template.is_open) return []
  return tx`
    SELECT opens_at, closes_at FROM venue_sittings
     WHERE template_id = ${template.id} AND tenant_id = ${tenantId} ORDER BY opens_at
  `
}

function shuffled(arr) {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

export default async function testDataRoutes(app) {
  app.addHook('preHandler', requireAuth)
  // The venue in the URL must be the caller's tenant's (middleware/venue.js).
  app.addHook('preHandler', requireOwnVenue('venueId'))

  // ── POST /:venueId/test-data/seed ──────────────────────────
  app.post('/:venueId/test-data/seed', { preHandler: requirePermission('test_data', 'manage') }, async (req) => {
    const { venueId } = req.params
    const body = z.object({
      date_from:     z.string().regex(DATE_RE),
      date_to:       z.string().regex(DATE_RE),
      occupancy_pct: z.number().int().min(1).max(100),
      status:        SEED_STATUSES.optional().default('confirmed'),
    }).parse(req.body)

    const dateFrom = new Date(body.date_from + 'T00:00:00Z')
    const dateTo   = new Date(body.date_to   + 'T00:00:00Z')
    if (dateTo < dateFrom) throw httpError(422, 'The last day must be on or after the first')
    const dayCount = Math.round((dateTo - dateFrom) / DAY_MS) + 1
    if (dayCount > MAX_RANGE_DAYS) throw httpError(422, `Range too large — max ${MAX_RANGE_DAYS} days at a time`)

    return withTenant(req.tenantId, async tx => {
      const [venue] = await tx`SELECT id, timezone FROM venues WHERE id = ${venueId} AND tenant_id = ${req.tenantId}`
      if (!venue) throw httpError(404, 'Venue not found')

      const [rules] = await tx`SELECT slot_duration_mins FROM booking_rules WHERE venue_id = ${venueId} AND tenant_id = ${req.tenantId}`
      const durationMins = rules?.slot_duration_mins ?? 90

      const tables = await tx`
        SELECT id, min_covers, max_covers FROM tables
         WHERE venue_id = ${venueId} AND tenant_id = ${req.tenantId}
           AND is_active = true AND is_unallocated = false
         ORDER BY sort_order
      `
      if (tables.length === 0) throw httpError(422, 'This venue has no active tables configured')

      let created  = 0
      let daysOpen = 0
      let guestSeq = 0

      for (let i = 0; i < dayCount; i++) {
        const dateStr = new Date(dateFrom.getTime() + i * DAY_MS).toISOString().slice(0, 10)

        const sittings = await resolveSittingsForDate(tx, req.tenantId, venueId, dateStr)
        if (sittings.length === 0) continue
        daysOpen++

        for (const sitting of sittings) {
          // opens_at/closes_at are `time` columns → 'HH:MM:SS' strings, on
          // the venue's clock: bookingInstant() reads them on venues.timezone
          // as the slot grid does, whatever zone the API runs in. A sitting
          // that closes at or before it opens closes the next day.
          const closesNextDay = String(sitting.closes_at) <= String(sitting.opens_at)
          const closeDay = closesNextDay
            ? new Date(Date.parse(dateStr + 'T00:00:00Z') + DAY_MS).toISOString().slice(0, 10)
            : dateStr
          const windowStart = await bookingInstant(tx, `${dateStr}T${sitting.opens_at}`, venue.timezone)
          const windowEnd   = await bookingInstant(tx, `${closeDay}T${sitting.closes_at}`, venue.timezone)
          if (!windowStart || !windowEnd) continue
          const windowMins  = Math.round((windowEnd - windowStart) / 60_000)
          if (windowMins < 15) continue

          const targetCount = Math.round(tables.length * body.occupancy_pct / 100)
          const picked = shuffled(tables).slice(0, targetCount)

          for (const table of picked) {
            const slotSteps = Math.max(1, Math.floor(windowMins / 15))
            const startsAt  = new Date(windowStart.getTime() + Math.floor(Math.random() * slotSteps) * 15 * 60_000)
            const endsAt    = new Date(startsAt.getTime() + durationMins * 60_000)
            const covers    = table.min_covers + Math.floor(Math.random() * (table.max_covers - table.min_covers + 1))

            guestSeq++
            await tx`
              INSERT INTO bookings
                (venue_id, table_id, tenant_id, starts_at, ends_at, covers,
                 guest_name, guest_email, guest_notes, status, is_generated)
              VALUES
                (${venueId}, ${table.id}, ${req.tenantId},
                 ${startsAt.toISOString()}, ${endsAt.toISOString()}, ${covers},
                 ${'Test Guest ' + guestSeq}, ${'seed+test' + guestSeq + '@macaroonie.test'},
                 'Seeded test booking — generated by test data tool', ${body.status}::booking_status, true)
            `
            created++
          }
        }
      }

      return { created, daysOpen, daysTotal: dayCount }
    })
  })

  // ── POST /:venueId/test-data/clear ─────────────────────────
  // Removes only the bookings the seed above made (is_generated), in the
  // range or at the whole venue. A generated booking with a payments row is
  // skipped: every payments row is a Stripe PaymentIntent (stripe_pi_id is
  // NOT NULL), and money taken is never removed here. The answer counts
  // what it removes (count), what it skipped for a payment (skipped) and
  // the bookings it left because the generator didn't make them (others).
  // dry_run: true counts the same way and removes nothing (no confirm
  // needed); dry_run: false requires confirm: true. expected_count (the dry
  // run's count, which the page sends) ties the delete to what the person
  // confirmed: when the test bookings to delete are no longer that many, it
  // deletes nothing and answers 409 code count_changed.
  app.post('/:venueId/test-data/clear', { preHandler: requirePermission('test_data', 'manage') }, async (req) => {
    const { venueId } = req.params
    const body = z.object({
      mode:      z.enum(['range', 'all']),
      date_from: z.string().regex(DATE_RE).optional(),
      date_to:   z.string().regex(DATE_RE).optional(),
      dry_run:   z.boolean().optional().default(false),
      confirm:   z.boolean().optional().default(false),
      expected_count: z.number().int().min(0).optional(),
    }).parse(req.body)

    if (body.mode === 'range' && (!body.date_from || !body.date_to)) {
      throw httpError(422, 'date_from and date_to are required for range mode')
    }
    if (!body.dry_run && body.confirm !== true) {
      throw httpError(422, 'confirm must be true to delete (or use dry_run to preview)')
    }

    const result = await withTenant(req.tenantId, async tx => {
      const [venue] = await tx`SELECT id FROM venues WHERE id = ${venueId} AND tenant_id = ${req.tenantId}`
      if (!venue) throw httpError(404, 'Venue not found')

      // The range is the venue's days, as the Timeline shows them (GET
      // /bookings?date= is the venue's day): from 00:00 on date_from to 24:00
      // on date_to on venues.timezone, never the database session's zone.
      const inRange = body.mode === 'all'
        ? tx`true`
        : tx`b.starts_at >= (${body.date_from}::date)::timestamp AT TIME ZONE v.timezone
             AND b.starts_at < (${body.date_to}::date + 1)::timestamp AT TIME ZONE v.timezone`
      const rows = await tx`
        SELECT b.id, b.is_generated,
               EXISTS (SELECT 1 FROM payments p WHERE p.booking_id = b.id) AS paid
          FROM bookings b
          JOIN venues v ON v.id = b.venue_id AND v.tenant_id = b.tenant_id
         WHERE b.venue_id = ${venueId} AND b.tenant_id = ${req.tenantId}
           AND ${inRange}
      `
      const ids     = rows.filter(r => r.is_generated && !r.paid).map(r => r.id)
      const skipped = rows.filter(r => r.is_generated && r.paid).length
      const others  = rows.filter(r => !r.is_generated).length

      if (body.dry_run) return { count: ids.length, deleted: 0, skipped, others }
      if (body.expected_count !== undefined && body.expected_count !== ids.length) {
        throw httpError(409, 'The test bookings changed since they were counted: check the new count before deleting.', { code: 'count_changed' })
      }
      if (ids.length === 0) return { count: 0, deleted: 0, skipped, others }

      // None of these has a payments row (ON DELETE RESTRICT); the booking's
      // other rows cascade or are set null.
      const gone = await tx`
        DELETE FROM bookings
         WHERE id = ANY(${ids}::uuid[]) AND tenant_id = ${req.tenantId} AND is_generated
           AND NOT EXISTS (SELECT 1 FROM payments p WHERE p.booking_id = bookings.id)
        RETURNING id
      `
      return { count: ids.length, deleted: gone.length, skipped, others }
    })
    return result
  })

  // ── H&S logs for past dates (see services/hsTestDataSvc.js) ───
  // Past only: date_to may not be after the venue's today.
  async function hsRange(tx, req, body) {
    const [venue] = await tx`
      SELECT id, timezone FROM venues WHERE id = ${req.params.venueId} AND tenant_id = ${req.tenantId}
    `
    if (!venue) throw httpError(404, 'Venue not found')
    if (body.date_to < body.date_from) throw httpError(422, 'The last day must be on or after the first')
    const today = localParts(new Date(), venue.timezone || 'UTC').date
    if (body.date_to > today) throw httpError(422, 'Only past dates (up to today) can be filled')
    const days = Math.round((Date.parse(body.date_to) - Date.parse(body.date_from)) / DAY_MS) + 1
    if (days > HS_MAX_DAYS) throw httpError(422, `Range too large — max ${HS_MAX_DAYS} days at a time`)
  }

  const HsKinds = z.array(z.enum(HS_KINDS)).min(1)

  // POST /:venueId/test-data/hs/generate  { dry_run: true } previews the counts.
  app.post('/:venueId/test-data/hs/generate', { preHandler: requirePermission('test_data', 'manage') }, async (req) => {
    const body = z.object({
      date_from:  z.string().regex(DATE_RE),
      date_to:    z.string().regex(DATE_RE),
      kinds:      HsKinds,
      issue_pct:  z.number().int().min(0).max(30).optional().default(0),
      skip_closed: z.boolean().optional().default(true),
      checklist_template_ids: z.array(z.string().uuid()).nullable().optional(),
      dry_run:    z.boolean().optional().default(false),
    }).parse(req.body)

    return withTenant(req.tenantId, async tx => {
      await hsRange(tx, req, body)
      return generateHsData(tx, req.tenantId, req.params.venueId, {
        dateFrom: body.date_from, dateTo: body.date_to, kinds: body.kinds,
        issuePct: body.issue_pct, skipClosed: body.skip_closed,
        checklistTemplateIds: body.checklist_template_ids ?? null,
        fallbackRecorder: req.user?.email ?? null, dryRun: body.dry_run,
      })
    })
  })

  // POST /:venueId/test-data/hs/clear — only rows the generator made.
  app.post('/:venueId/test-data/hs/clear', { preHandler: requirePermission('test_data', 'manage') }, async (req) => {
    const body = z.object({
      date_from: z.string().regex(DATE_RE),
      date_to:   z.string().regex(DATE_RE),
      kinds:     HsKinds,
      dry_run:   z.boolean().optional().default(false),
      confirm:   z.boolean().optional().default(false),
    }).parse(req.body)
    if (!body.dry_run && body.confirm !== true) {
      throw httpError(422, 'confirm must be true to delete (or use dry_run to preview)')
    }
    if (body.date_to < body.date_from) throw httpError(422, 'The last day must be on or after the first')

    return withTenant(req.tenantId, async tx => {
      const [venue] = await tx`SELECT id FROM venues WHERE id = ${req.params.venueId} AND tenant_id = ${req.tenantId}`
      if (!venue) throw httpError(404, 'Venue not found')
      return clearGenerated(tx, req.tenantId, req.params.venueId, {
        dateFrom: body.date_from, dateTo: body.date_to, kinds: body.kinds, dryRun: body.dry_run,
      })
    })
  })

  // ── Till sales (migration 245) ──────────────────────────────

  // POST /:venueId/test-data/till/generate  { dry_run: true } says what it would make.
  app.post('/:venueId/test-data/till/generate', { preHandler: requirePermission('test_data', 'manage') }, async (req) => {
    const body = z.object({
      date_from:   z.string().regex(DATE_RE),
      date_to:     z.string().regex(DATE_RE),
      per_day:     z.number().int().min(1).max(TILL_MAX_PER_DAY),
      skip_closed: z.boolean().optional().default(true),
      seed:        z.string().max(40).optional().default(''),
      dry_run:     z.boolean().optional().default(false),
    }).parse(req.body)

    return withTenant(req.tenantId, async tx => {
      const [venue] = await tx`SELECT id, timezone FROM venues WHERE id = ${req.params.venueId} AND tenant_id = ${req.tenantId}`
      if (!venue) throw httpError(404, 'Venue not found')
      // "Today" is the trading day open now (after midnight it is still
      // yesterday's until the day starts): a till opens its day on that date,
      // so test sales never share a date with a real day.
      const settings = await ensureSettings(tx, req.tenantId, venue.id)
      const today = businessDate(new Date(), venue.timezone || 'Europe/London', settings.day_starts_at)
      const why = tillRangeProblem(body.date_from, body.date_to, today)
      if (why) throw httpError(422, why, { code: 'range' })
      return generateTillSales(tx, req.tenantId, req.params.venueId, {
        dateFrom: body.date_from, dateTo: body.date_to, perDay: body.per_day,
        skipClosed: body.skip_closed, seed: body.seed, dryRun: body.dry_run,
      })
    })
  })

  // POST /:venueId/test-data/till/clear — only the trading days the generator made.
  app.post('/:venueId/test-data/till/clear', { preHandler: requirePermission('test_data', 'manage') }, async (req) => {
    const body = z.object({
      date_from: z.string().regex(DATE_RE).optional(),
      date_to:   z.string().regex(DATE_RE).optional(),
      all:       z.boolean().optional().default(false),
      dry_run:   z.boolean().optional().default(false),
      confirm:   z.boolean().optional().default(false),
    }).parse(req.body)
    if (!body.dry_run && body.confirm !== true) {
      throw httpError(422, 'confirm must be true to delete (or use dry_run to preview)')
    }
    const from = body.all ? '1900-01-01' : body.date_from
    const to = body.all ? '2999-12-31' : body.date_to
    if (!from || !to) throw httpError(422, 'Give date_from and date_to, or all')
    if (to < from) throw httpError(422, 'The last day must be on or after the first')

    return withTenant(req.tenantId, tx => clearTillSales(tx, req.tenantId, req.params.venueId, {
      dateFrom: from, dateTo: to, dryRun: body.dry_run,
    }))
  })
}
