// src/routes/bookings.js
// GET    /slots                     staff grid: every time of the day with its limits, and moves when moving others frees one
// GET    /limits                    the guest limits a staff booking or change goes past (bookingLimits())
// POST   /holds                     create hold (widget + admin); move_others frees a combination
// DELETE /holds/:holdId             release hold (cancel)
// POST   /bookings                  confirm free booking
// GET    /bookings                  list (admin timeline query)
// GET    /bookings/:id              single booking
// PATCH  /bookings/:id/status       admin: update status
// PATCH  /bookings/:id/notes        admin: update operator notes
// POST   /bookings/:id/cancel       cancel + optional refund trigger

import { z } from 'zod'
import { withTenant, sql } from '../config/db.js'
import { requireAuth, requireRole, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { notificationQueue } from '../jobs/queues.js'
import { broadcastBooking, withoutToken } from '../services/broadcastSvc.js'
import { linkCustomer } from './customers.js'
import {
  assertAllocationFree, ensureUnallocatedTable, combinationIsFree, canWidgetDisplace, planDisplaceCombo, tryDisplaceCombo,
} from '../services/occupancySvc.js'
import { venueSlots, slotWindowMins } from './slots.js'
import { scheduleReminder, rescheduleReminder } from '../services/holdBooking.js'
import { bookingInstant, bookingLimits, comboForTables, queueBookingEmail } from '../services/guestBookingSvc.js'
import { cancelDepositIntent } from '../services/depositSvc.js'
import { closeRequestsFor } from '../services/depositRequestSvc.js'
import { canEmailGuest, isNewEmail } from '../../../shared/bookingEmail.js'

// Bookings permission: view reads, manage changes. Deleting a booking also
// stays owner / admin (operators have manage by default).
const PERM = {
  view:        requirePermission('bookings', 'view'),
  manage:      requirePermission('bookings', 'manage'),
  adminManage: [requireRole('admin', 'owner'), requirePermission('bookings', 'manage')],
}

// ── Schemas ──────────────────────────────────────────────────

// A guest's email from a staff box: blank or spaces mean no email (NULL),
// anything else must be an email. No default: PATCH /:id/guest leaves a
// missing key untouched.
const GuestEmail = z.preprocess(
  v => (typeof v === 'string' ? (v.trim() || null) : v),
  z.string().email().max(254).nullable().optional(),
)

const HoldBody = z.object({
  venue_id:       z.string().uuid(),
  table_id:       z.string().uuid().optional(),
  combination_id: z.string().uuid().optional(),
  starts_at:      z.string().datetime(),
  covers:         z.number().int().min(1),
  guest_name:     z.string().min(1).max(200),
  guest_email:    GuestEmail,
  guest_phone:    z.string().max(30).nullable().optional(),
  // Free if others move (the phone): with combination_id, the bookings in the
  // way are moved to other tables first, as the widget's hold does.
  move_others:    z.boolean().optional(),
}).refine(d => d.table_id || d.combination_id, {
  message: 'Either table_id or combination_id is required',
})

const BOOKING_STATUSES = z.enum(['unconfirmed', 'confirmed', 'reconfirmed', 'arrived', 'seated', 'checked_out', 'cancelled', 'no_show'])

const BookingBody = z.object({
  hold_id:       z.string().uuid(),
  guest_name:    z.string().min(1).optional(),
  guest_email:   GuestEmail,
  guest_phone:   z.string().optional().nullable(),
  covers:        z.coerce.number().int().min(1).optional(),
  guest_notes:   z.string().max(1000).nullable().optional(),
  status:        BOOKING_STATUSES.optional(),
  // A walk-in (R13): source walk_in, and the name Walk In when none is given.
  walk_in:       z.boolean().optional(),
})

const StatusBody = z.object({
  status: z.enum(['unconfirmed', 'confirmed', 'reconfirmed', 'arrived', 'seated', 'checked_out', 'cancelled', 'no_show']),
})

// A query-string boolean: 'true' or 'false' (z.coerce.boolean reads 'false' as true).
const QueryFlag = dflt => z.enum(['true', 'false']).default(dflt).transform(v => v === 'true')

// A day and a time on the venue's clock, real ones: 2026-02-30, 2026-13-01
// and 25:00 are 400, never a Postgres cast error (500) or a day rolled on.
const realDay = d => { const t = Date.parse(d + 'T12:00:00Z'); return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === d }
const Day  = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD').refine(realDay, 'Not a real date')
const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'time must be HH:MM')

const SlotsQuery = z.object({
  venue_id: z.string().uuid(),
  date:     Day,
  covers:   z.coerce.number().int().min(1).default(1),
  moves:    QueryFlag('true'),
})

const LimitsQuery = z.object({
  venue_id:   z.string().uuid(),
  date:       Day,
  time:       Time,
  covers:     z.coerce.number().int().min(1).max(999),
  booking_id: z.string().uuid().optional(),
  hold_id:    z.string().uuid().optional(),
  walk_in:    QueryFlag('false'),
})

// The staff editors' email tick (R6): a JSON body boolean.
const Notify = z.boolean().optional()

const ListQuery = z.object({
  venue_id: z.string().uuid().optional(),
  date:     z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  status:   z.enum(['pending_payment', 'unconfirmed', 'confirmed', 'reconfirmed', 'arrived', 'seated', 'checked_out', 'cancelled', 'no_show']).optional(),
  limit:    z.coerce.number().int().min(1).max(200).default(100),
  offset:   z.coerce.number().int().min(0).default(0),
})

// What a staff change email is about: the start, end, covers, place or the
// guest's details moved (R6: the modification email goes only then).
const WATCHED = ['starts_at', 'ends_at', 'covers', 'table_id', 'combination_id', 'guest_name', 'guest_email', 'guest_phone']
function changedFrom(before, after) {
  if (!before || !after) return false
  return WATCHED.some(k => {
    const a = before[k], b = after[k]
    if (a instanceof Date || b instanceof Date) return new Date(a ?? 0).getTime() !== new Date(b ?? 0).getTime()
    return (a ?? null) !== (b ?? null)
  })
}

/** The name a walk-in gets when staff give none (R13). */
const WALK_IN_NAME = 'Walk In'

/**
 * The venue's places by name (R14), for who moves where: a table's label, a
 * combination its member tables' labels joined ' + ' in floor order.
 * Answers name(tableId, combinationId).
 */
async function placeNames(tx, tenantId, venueId) {
  const tables = await tx`SELECT id, label FROM tables WHERE venue_id = ${venueId} AND tenant_id = ${tenantId}`
  const combos = await tx`
    SELECT c.id, string_agg(t.label, ' + ' ORDER BY t.sort_order, t.label) AS label
      FROM table_combinations c
      JOIN table_combination_members m ON m.combination_id = c.id
      JOIN tables t ON t.id = m.table_id
     WHERE c.venue_id = ${venueId} AND c.tenant_id = ${tenantId}
     GROUP BY c.id
  `
  const byTable = new Map(tables.map(r => [r.id, r.label]))
  const byCombo = new Map(combos.map(r => [r.id, r.label]))
  return (tableId, combinationId) => (combinationId && byCombo.get(combinationId)) || byTable.get(tableId) || null
}

/**
 * A staff booking row as the screens read it (the day's list and GET /:id):
 * the booking with its table, section, venue, payment and combination. A
 * fragment of SELECT ... FROM; the caller adds its WHERE (tenant_id too).
 */
const staffRows = tx => tx`
  SELECT
    b.*,
    t.label          AS table_label,
    t.max_covers     AS table_max_covers,
    t.section_id,
    t.is_unallocated AS table_is_unallocated,
    s.name           AS section_name,
    v.name       AS venue_name,
    v.timezone   AS venue_timezone,
    p.id         AS payment_id,
    p.amount     AS payment_amount,
    p.status     AS payment_status,
    p.currency   AS payment_currency,
    p.refunded_amount     AS payment_refunded,
    p.refund_hours_before AS payment_refund_hours_before,
    p.kind                AS payment_kind,
    -- The booking's latest deposit request (wave 4, migration 391): its
    -- status flags the booking (open, expired, card held...).
    (SELECT json_build_object('id', dr.id, 'kind', dr.kind, 'status', dr.status, 'amount_pence', dr.amount_pence,
                              'currency', dr.currency, 'pay_by', dr.pay_by, 'charge_error', dr.charge_error)
       FROM deposit_requests dr
      WHERE dr.booking_id = b.id AND dr.tenant_id = b.tenant_id
      ORDER BY dr.created_at DESC, dr.id DESC LIMIT 1) AS deposit_request,
    -- All member table IDs for combination bookings (for timeline row expansion)
    CASE WHEN b.combination_id IS NOT NULL THEN (
      SELECT json_agg(m.table_id ORDER BY t2.sort_order, t2.label)
        FROM table_combination_members m
        JOIN tables t2 ON t2.id = m.table_id
       WHERE m.combination_id = b.combination_id
    ) END AS member_table_ids,
    -- Combination name + capacity for display
    tc.name       AS combination_name,
    tc.max_covers AS combination_max_covers
  FROM bookings b
  JOIN tables t         ON t.id = b.table_id
  JOIN venues v         ON v.id = b.venue_id
  LEFT JOIN venue_sections s        ON s.id = t.section_id
  -- The booking's newest payment (a deposit, or a no-show fee): one row a booking.
  LEFT JOIN LATERAL (
    SELECT * FROM payments px WHERE px.booking_id = b.id AND px.tenant_id = b.tenant_id
     ORDER BY px.created_at DESC, px.id DESC LIMIT 1
  ) p ON true
  LEFT JOIN table_combinations tc   ON tc.id = b.combination_id
`

/** A dry run's answer, thrown to roll its transaction back (PATCH /:id/relocate). */
class DryRun extends Error {
  constructor(answer) { super('dry run'); this.answer = answer }
}

export default async function bookingsRoutes(app) {
  app.addHook('preHandler', requireAuth)
  // No staff answer carries a guest's manage link (R9): the hook is local
  // to this plugin, so every /api/bookings/* answer goes through it.
  app.addHook('preSerialization', async (req, reply, payload) => withoutToken(payload))

  // ── GET /slots ──────────────────────────────────────────
  // The staff grid (the phone's New booking, the Timeline's grey strips,
  // Pepper): every time of an open day (venueSlots() with staff: started
  // times, blocked times, past the booking window and doors close too).
  // Each row adds `limits`, the guest limits a booking then goes past
  // (bookingLimits(), worked from the same rows), and `moves`: for a time
  // still ahead with no free place, whether moving other bookings would free
  // a combination (the widget's dry run, canWidgetDisplace()): moves is
  // { combination_id, bookings: [{ guest_name, covers, from, to }] } (who
  // moves where, from planDisplaceCombo(): R14) or null. Nothing is written.
  app.get('/slots', { preHandler: PERM.view }, async (req) => {
    const q = SlotsQuery.parse(req.query)

    return withTenant(req.tenantId, async tx => {
      const [venue] = await tx`
        SELECT id, tenant_id, is_active, timezone FROM venues
         WHERE id = ${q.venue_id} AND tenant_id = ${req.tenantId}
      `
      if (!venue || !venue.is_active) throw httpError(404, 'Venue not found')

      const [rules] = await tx`SELECT * FROM booking_rules WHERE venue_id = ${venue.id}`
      const windowMins = await slotWindowMins(tx, venue.id)
      const rows = await venueSlots(tx, venue, q.date, q.covers, { staff: true })
      const hhmm = new Intl.DateTimeFormat('en-GB', { timeZone: venue.timezone || 'UTC', hour: '2-digit', minute: '2-digit', hour12: false })
      const slots = []
      let name = null
      for (const s of rows) {
        const limits = await bookingLimits(tx, {
          venue, rules: rules ?? {}, date: q.date, time: hhmm.format(new Date(s.slot_time)), covers: q.covers, rows,
        })
        let moves = null
        if (q.moves && !s.table_id && !s.combination_id && new Date(s.slot_time).getTime() > Date.now()) {
          const windowEnd = new Date(new Date(s.slot_time).getTime() + windowMins * 60_000)
          const plan = await canWidgetDisplace(tx, venue.id, q.covers, s.slot_time, windowEnd)
          if (plan) {
            // Who moves where: the plan for the combination chosen.
            const full = await planDisplaceCombo(tx, venue.id, plan.combinationId, s.slot_time, windowEnd)
            const list = full?.displacements ?? []
            name ??= await placeNames(tx, req.tenantId, venue.id)
            const guests = list.length
              ? await tx`SELECT id, guest_name FROM bookings WHERE id = ANY(${list.map(d => d.bookingId)}::uuid[]) AND tenant_id = ${req.tenantId}`
              : []
            const guestOf = new Map(guests.map(g => [g.id, g.guest_name]))
            moves = {
              combination_id: plan.combinationId,
              bookings: list.map(d => ({
                guest_name: guestOf.get(d.bookingId) ?? null,
                covers:     d.covers,
                from:       name(d.fromTableId, d.fromComboId),
                to:         name(d.newTableId, d.newComboId),
              })),
            }
          }
        }
        slots.push({ ...s, limits, moves })
      }
      return { venue_id: venue.id, date: q.date, covers: q.covers, timezone: venue.timezone, slots }
    })
  })

  // ── GET /limits ─────────────────────────────────────────
  // The guest limits a staff booking or change goes past (R3), for the amber
  // box above each staff save button: bookingLimits() for a day, time and
  // party size; with booking_id an edit of that booking (its own covers and
  // tables left out), with hold_id the staff member's own hold (the office
  // New booking's guest step: its covers are the booking's, left out of the
  // count), with walk_in=true a walk-in. Answers { limits }.
  app.get('/limits', { preHandler: PERM.view }, async (req) => {
    const q = LimitsQuery.parse(req.query)
    return withTenant(req.tenantId, async tx => {
      const [venue] = await tx`
        SELECT id, tenant_id, is_active, timezone FROM venues
         WHERE id = ${q.venue_id} AND tenant_id = ${req.tenantId}
      `
      if (!venue || !venue.is_active) throw httpError(404, 'Venue not found')
      let booking = null
      if (q.booking_id) {
        [booking] = await tx`
          SELECT id, starts_at, covers FROM bookings
           WHERE id = ${q.booking_id} AND tenant_id = ${req.tenantId} AND venue_id = ${venue.id}
        `
        if (!booking) throw httpError(404, 'Booking not found')
      }
      if (q.hold_id) {
        const [hold] = await tx`
          SELECT id FROM booking_holds
           WHERE id = ${q.hold_id} AND tenant_id = ${req.tenantId} AND venue_id = ${venue.id}
        `
        if (!hold) throw httpError(404, 'Hold not found')
      }
      const limits = await bookingLimits(tx, {
        venue, date: q.date, time: q.time, covers: q.covers, booking, walkIn: q.walk_in, holdId: q.hold_id ?? null,
      })
      return { limits }
    })
  })

  // ── POST /holds ─────────────────────────────────────────
  // Creates a temporary lock on a slot.
  // Available to any authenticated user (operator booking on behalf of guest).
  app.post('/holds', { preHandler: PERM.manage }, async (req, reply) => {
    const body = HoldBody.parse(req.body)

    const { hold, moved } = await withTenant(req.tenantId, async tx => {
      // Load booking rules for this venue
      const [rules] = await tx`
        SELECT r.hold_ttl_secs, r.slot_duration_mins, r.buffer_after_mins
          FROM booking_rules r
         WHERE r.venue_id = ${body.venue_id}
      `
      if (!rules) throw httpError(404, 'Venue booking rules not configured')

      // Staff pass the guest limits (party size, cutoff, ...: R1); the
      // screens name them first (GET /limits). A table must be the venue's.
      if (body.table_id) {
        const [own] = await tx`
          SELECT id FROM tables
           WHERE id = ${body.table_id} AND venue_id = ${body.venue_id} AND tenant_id = ${req.tenantId}
             AND is_active = true AND is_unallocated = false
        `
        if (!own) throw httpError(422, 'That table is not at this venue')
      }

      const startsAt  = new Date(body.starts_at)
      const endsAt    = new Date(startsAt.getTime() + rules.slot_duration_mins * 60_000)
      const expiresAt = new Date(Date.now() + rules.hold_ttl_secs * 1_000)

      // For combination holds: resolve the first member table to use as
      // canonical table_id (keeps UNIQUE (table_id, starts_at) guard intact).
      // combination_id is stored for reference; the slot query blocks all
      // member tables via JOIN to table_combination_members.
      let tableId = body.table_id ?? null
      let moved = null
      if (body.combination_id) {
        // Free if others move: when the combination isn't free, move the
        // bookings in the way to other tables (tryDisplaceCombo, the widget's
        // hold), then carry on as below. They stay moved if the hold is let
        // go; a 409 below rolls the moves back with the hold.
        if (body.move_others) {
          const windowEnd = new Date(startsAt.getTime() + (rules.slot_duration_mins + (rules.buffer_after_mins ?? 0)) * 60_000)
          if (!await combinationIsFree(tx, body.combination_id, startsAt, windowEnd, { lock: true })) {
            const disp = await tryDisplaceCombo(tx, body.venue_id, body.combination_id, startsAt, windowEnd)
            if (!disp) throw httpError(409, 'No longer free, pick another time')
            moved = disp.displaced
          }
          // Who was moved where (R14): none when the combination had come free.
          const name = moved?.length ? await placeNames(tx, req.tenantId, body.venue_id) : null
          moved = (moved ?? []).map(b => ({ row: b, to: name(b.table_id, b.combination_id) }))
        }
        const [firstMember] = await tx`
          SELECT m.table_id FROM table_combination_members m
            JOIN tables t ON t.id = m.table_id
           WHERE m.combination_id = ${body.combination_id}
           ORDER BY t.sort_order, t.label
           LIMIT 1
        `
        if (!firstMember) throw httpError(404, 'Combination not found or has no tables')
        tableId = firstMember.table_id
      }

      await assertAllocationFree(tx, {
        tableId,
        combinationId: body.combination_id ?? null,
        startsAt,
        endsAt,
        lock: true,
      })

      // Insert hold — UNIQUE (table_id, starts_at) + table_occupancy GiST guard races
      const [newHold] = await tx`
        INSERT INTO booking_holds
          (venue_id, table_id, combination_id, tenant_id, starts_at, ends_at, covers,
           guest_name, guest_email, guest_phone, expires_at)
        VALUES
          (${body.venue_id}, ${tableId}, ${body.combination_id ?? null}, ${req.tenantId},
           ${startsAt.toISOString()}, ${endsAt.toISOString()}, ${body.covers},
           ${body.guest_name}, ${body.guest_email ?? null}, ${body.guest_phone ?? null},
           ${expiresAt.toISOString()})
        RETURNING *
      `
      return { hold: newHold, moved }
    })

    for (const m of moved ?? []) broadcastBooking('booking.updated', m.row)
    // A move_others hold also says who it moved and where (R14): [] when the
    // combination had come free since the time was listed, so the screens
    // say "Moved for this time" only when some were. Any other hold answers
    // as before, with no moved key.
    if (!body.move_others) return reply.code(201).send(hold)
    return reply.code(201).send({
      ...hold,
      moved: (moved ?? []).map(m => ({ booking_id: m.row.id, guest_name: m.row.guest_name, covers: m.row.covers, to: m.to })),
    })
  })

  // ── DELETE /holds/:holdId ────────────────────────────────
  // Guest cancels during payment flow → slot freed immediately.
  app.delete('/holds/:holdId', { preHandler: PERM.manage }, async (req) => {
    const [hold] = await withTenant(req.tenantId, tx => tx`
      DELETE FROM booking_holds
       WHERE id = ${req.params.holdId}
         AND tenant_id = ${req.tenantId}
      RETURNING id, stripe_pi_id, stripe_si_id, stripe_account, stripe_livemode
    `)
    if (!hold) throw httpError(404, 'Hold not found')
    // A deposit started on this hold can't be paid any more (best effort; in
    // the hold's own mode, test or live: after the keys moved, logged in words).
    if (hold.stripe_pi_id || hold.stripe_si_id) {
      cancelDepositIntent(req.tenantId, hold)
        .then(r => { if (r?.words) req.log.info({ hold: hold.id }, r.words) })
        .catch(() => {})
    }
    return { ok: true }
  })

  // ── POST /bookings ────────────────────────────────────────
  // Staff confirm a hold. No deposit is taken here, even at a venue whose
  // guests pay one in the reservations widget (services/depositSvc.js): the
  // host stand has no card form.
  app.post('/', { preHandler: PERM.manage }, async (req, reply) => {
    const body = BookingBody.parse(req.body)

    const booking = await withTenant(req.tenantId, async tx => {
      // confirm_hold() does the FOR UPDATE NOWAIT + conflict re-check.
      // Only select is_valid + reason — the `hold` column is a composite type
      // which postgres.js returns as a raw string, not a parsed object.
      const [result] = await tx`
        SELECT is_valid, reason FROM confirm_hold(${body.hold_id}::uuid, ${req.tenantId}::uuid)
      `

      if (!result.is_valid) {
        const reasons = {
          hold_not_found: [404, 'Hold not found or already used'],
          hold_expired:   [422, 'Hold has expired — please start again'],
          slot_conflict:  [409, 'Slot conflict detected — please try again'],
        }
        const [code, msg] = reasons[result.reason] ?? [409, 'Could not confirm booking']
        throw httpError(code, msg)
      }

      // Fetch hold data as a plain row (composite type from confirm_hold is unparseable)
      const [h] = await tx`
        SELECT * FROM booking_holds WHERE id = ${body.hold_id}
      `
      if (!h) throw httpError(404, 'Hold not found after confirmation')

      // Determine initial status: unconfirmed when the venue has the call-to-confirm flow enabled
      const [bookingRules] = await tx`
        SELECT enable_unconfirmed_flow FROM booking_rules WHERE venue_id = ${h.venue_id}
      `
      const defaultStatus = bookingRules?.enable_unconfirmed_flow ? 'unconfirmed' : 'confirmed'
      const initialStatus = body.status ?? defaultStatus

      const [booking] = await tx`
        INSERT INTO bookings
          (venue_id, table_id, combination_id, tenant_id, starts_at, ends_at, covers,
           guest_name, guest_email, guest_phone, guest_notes, status, source)
        VALUES
          (${h.venue_id}, ${h.table_id}, ${h.combination_id ?? null}, ${req.tenantId},
           ${h.starts_at}, ${h.ends_at}, ${body.covers ?? h.covers},
           ${body.guest_name ?? (body.walk_in ? WALK_IN_NAME : h.guest_name)}, ${body.guest_email !== undefined ? body.guest_email : h.guest_email}, ${body.guest_phone ?? h.guest_phone ?? null},
           ${body.guest_notes ?? null}, ${initialStatus}::booking_status, ${body.walk_in ? 'walk_in' : null})
        RETURNING *
      `

      await tx`DELETE FROM booking_holds WHERE id = ${body.hold_id}`

      return booking
    })

    // The customer link (R8; fire-and-forget, never block the response): by
    // email, else by a phone exactly one customer has.
    withTenant(req.tenantId, async tx => {
      const customerId = await linkCustomer(tx, req.tenantId, {
        name:  booking.guest_name,
        email: booking.guest_email,
        phone: booking.guest_phone,
      })
      if (customerId) {
        await tx`UPDATE bookings SET customer_id = ${customerId} WHERE id = ${booking.id} AND tenant_id = ${req.tenantId}`
      }
    }).catch(e => req.log.warn({ err: e }, 'customer link failed — booking created without customer link'))

    // Enqueue confirmation email (fire-and-forget — never block the response)
    notificationQueue.add('booking_email', {
      bookingId: booking.id, tenantId: req.tenantId,
      venueId: booking.venue_id, type: 'confirmation',
      guestEmail: booking.guest_email,
    }).catch(e => req.log.warn({ err: e }, 'notification queue unavailable — confirmation email skipped'))

    // Schedule reminder email (delayed job)
    scheduleReminder(req.tenantId, booking).catch(() => {})

    broadcastBooking('booking.created', booking)

    return reply.code(201).send(booking)
  })

  // ── POST /bookings/admin-override ────────────────────────
  // Staff book a place directly (Manual allocation, Choose a table, Walk-in,
  // Pepper past the limits): no guest limit is checked (R1; the screens name
  // them first through GET /limits). The day and time are the venue's wall
  // clock (date YYYY-MM-DD, time HH:MM); the start is made on its zone.
  // Table assignment is explicit: one table, several (one of the venue's
  // combinations, made when there is none: comboForTables()), or none (the
  // Unallocated row). A busy table is taken: the screens ask first.
  app.post('/admin-override', { preHandler: PERM.manage}, async (req, reply) => {
    const body = z.object({
      venue_id:    z.string().uuid(),
      date:        Day,
      time:        Time,
      covers:      z.number().int().min(1),
      table_ids:   z.array(z.string().uuid()).default([]),      // empty → unallocated row
      guest_name:  z.string().min(1).max(200).optional(),
      guest_email: GuestEmail,
      guest_phone: z.string().max(30).nullable().optional(),
      guest_notes:        z.string().max(1000).nullable().optional(),
      status:             BOOKING_STATUSES.optional(),
      // A walk-in (R13): source walk_in, and the name Walk In when none is given.
      walk_in:            z.boolean().optional(),
    }).refine(b => b.guest_name || b.walk_in, { message: 'Required', path: ['guest_name'] }).parse(req.body)

    const booking = await withTenant(req.tenantId, async tx => {
      // The venue and tables must be this tenant's (RLS alone doesn't stop it).
      const [venue] = await tx`
        SELECT id, timezone FROM venues WHERE id = ${body.venue_id} AND tenant_id = ${req.tenantId}
      `
      if (!venue) throw httpError(404, 'Venue not found')
      if (body.table_ids.length) {
        const [{ n }] = await tx`
          SELECT count(*)::int AS n FROM tables
           WHERE id = ANY(${body.table_ids}::uuid[])
             AND venue_id = ${body.venue_id} AND tenant_id = ${req.tenantId}
        `
        if (n !== new Set(body.table_ids).size) throw httpError(422, 'Some of those tables are not at this venue')
      }

      const [rules] = await tx`
        SELECT slot_duration_mins, enable_unconfirmed_flow
          FROM booking_rules WHERE venue_id = ${body.venue_id}
      `
      const durationMins  = rules?.slot_duration_mins ?? 90
      const defaultStatus = rules?.enable_unconfirmed_flow ? 'unconfirmed' : 'confirmed'
      const initialStatus = body.status ?? defaultStatus
      // Day and Time are real ones, so this is never null.
      const startsAt = await bookingInstant(tx, body.date + 'T' + body.time, venue.timezone)
      const endsAt   = new Date(startsAt.getTime() + durationMins * 60_000)

      // ── Resolve table / combination ──────────────────────
      let tableId       = null
      let combinationId = null

      if (body.table_ids.length === 0) {
        // Unallocated — the venue's Unallocated row (made if it has none yet)
        tableId = await ensureUnallocatedTable(tx, body.venue_id, req.tenantId)
      } else if (new Set(body.table_ids).size === 1) {
        tableId = body.table_ids[0]
      } else {
        // Several tables: one of the venue's combinations (made when none fits).
        const combo = await comboForTables(tx, req.tenantId, body.venue_id, body.table_ids)
        combinationId = combo.combinationId
        tableId       = combo.tableId
      }

      const [bk] = await tx`
        INSERT INTO bookings
          (venue_id, table_id, combination_id, tenant_id,
           starts_at, ends_at, covers,
           guest_name, guest_email, guest_phone, guest_notes, status, source)
        VALUES
          (${body.venue_id}, ${tableId}, ${combinationId ?? null}, ${req.tenantId},
           ${startsAt.toISOString()}, ${endsAt.toISOString()}, ${body.covers},
           ${body.guest_name ?? WALK_IN_NAME}, ${body.guest_email ?? null},
           ${body.guest_phone ?? null}, ${body.guest_notes ?? null},
           ${initialStatus}::booking_status, ${body.walk_in ? 'walk_in' : null})
        RETURNING *
      `
      return bk
    })

    // The customer link (R8; fire-and-forget, never block the response), from
    // the stored row as POST / does: a walk-in sent without a name is stored
    // as Walk In, and postgres.js refuses an undefined value.
    withTenant(req.tenantId, async tx => {
      const customerId = await linkCustomer(tx, req.tenantId, {
        name:  booking.guest_name,
        email: booking.guest_email,
        phone: booking.guest_phone,
      })
      if (customerId) {
        await tx`UPDATE bookings SET customer_id = ${customerId} WHERE id = ${booking.id} AND tenant_id = ${req.tenantId}`
      }
    }).catch(e => req.log.warn({ err: e }, 'customer link failed — booking created without customer link'))

    // Fire-and-forget — never block the response
    notificationQueue.add('booking_email', {
      bookingId: booking.id, tenantId: req.tenantId,
      venueId: booking.venue_id, type: 'confirmation',
      guestEmail: booking.guest_email,
    }).catch(e => req.log.warn({ err: e }, 'notification queue unavailable — booking created but confirmation email skipped'))
    scheduleReminder(req.tenantId, booking).catch(() => {})
    broadcastBooking('booking.created', booking)
    return reply.code(201).send(booking)
  })

  // ── GET /bookings ─────────────────────────────────────────
  // Admin timeline query — filter by venue + date + status. The date is the
  // venue's day: bookings that start from 00:00 to 24:00 on its own clock
  // (venues.timezone), so a 00:30 London booking is on the next London day.
  app.get('/', { preHandler: PERM.view }, async (req) => {
    const q = ListQuery.parse(req.query)

    return withTenant(req.tenantId, tx => tx`
      ${staffRows(tx)}
     WHERE b.tenant_id = ${req.tenantId}
       AND (${q.venue_id ?? null}::uuid IS NULL OR b.venue_id = ${q.venue_id ?? null}::uuid)
       AND (${q.date ?? null}::date    IS NULL OR (
             b.starts_at >= (${q.date ?? null}::date)::timestamp AT TIME ZONE v.timezone
         AND b.starts_at <  (${q.date ?? null}::date + 1)::timestamp AT TIME ZONE v.timezone))
       AND (${q.status ?? null}::text  IS NULL OR b.status = ${q.status ?? null}::booking_status)
     ORDER BY b.starts_at
     LIMIT  ${q.limit}
     OFFSET ${q.offset}
    `)
  })

  // ── GET /bookings/:id ─────────────────────────────────────
  // The same row as the day's list (staffRows()), so the phone's sheet can
  // follow a booking moved to another day by its id (R15).
  app.get('/:id', { preHandler: PERM.view }, async (req) => {
    const [booking] = await withTenant(req.tenantId, tx => tx`
      ${staffRows(tx)}
       WHERE b.id = ${req.params.id}
         AND b.tenant_id = ${req.tenantId}
    `)
    if (!booking) throw httpError(404, 'Booking not found')
    return booking
  })

  // ── PATCH /bookings/:id/status ────────────────────────────
  app.patch('/:id/status', { preHandler: PERM.manage}, async (req) => {
    const { status } = StatusBody.parse(req.body)

    const [booking] = await withTenant(req.tenantId, tx => tx`
      UPDATE bookings
         SET status = ${status}::booking_status, updated_at = now()
       WHERE id = ${req.params.id}
         AND tenant_id = ${req.tenantId}
      RETURNING *
    `)
    if (!booking) throw httpError(404, 'Booking not found')

    if (status === 'cancelled') {
      notificationQueue.add('booking_email', {
        bookingId: booking.id, tenantId: req.tenantId,
        venueId: booking.venue_id, type: 'cancellation',
      }).catch(e => req.log.warn({ err: e }, 'notification queue unavailable — cancellation email skipped'))
    }
    // A closed booking's open deposit links stop, their payments let go (wave 4; best effort).
    if (['cancelled', 'no_show', 'checked_out'].includes(status)) closeRequestsFor(req.tenantId, booking.id).catch(() => {})
    broadcastBooking('booking.updated', booking)

    return booking
  })

  // ── DELETE /bookings/:id ──────────────────────────────────
  // Hard-delete a booking. Restricted to admin/owner only.
  // Broadcasts booking.deleted so the timeline removes the card immediately.
  app.delete('/:id', { preHandler: PERM.adminManage}, async (req, reply) => {
    const [booking] = await withTenant(req.tenantId, tx => tx`
      DELETE FROM bookings
       WHERE id        = ${req.params.id}
         AND tenant_id = ${req.tenantId}
      RETURNING *
    `)
    if (!booking) throw httpError(404, 'Booking not found')

    broadcastBooking('booking.deleted', booking)
    return reply.code(204).send()
  })

  // ── PATCH /bookings/:id/move ──────────────────────────────
  // Drag on the timeline, or a staff editor's new start: { table_id,
  // starts_at }, keeping the booking's length, or with `ends_at` a new end
  // too (the drawer's date and time save: the start and the end in one
  // change, so one email carries both and nothing is half saved). The table
  // sent is the booking's own and the booking is joined: the whole
  // combination is checked and the join kept. Another table: that table is
  // checked and the join cleared. No guest limit is checked (R1). A new start
  // clears reminder_sent_at and moves the reminder (R7); `notify` emails the
  // guest the new details (R6).
  app.patch('/:id/move', { preHandler: PERM.manage}, async (req) => {
    const { table_id, starts_at, ends_at, notify } = z.object({
      table_id:  z.string().uuid(),
      starts_at: z.string().datetime(),
      ends_at:   z.string().datetime().optional(),
      notify:    Notify,
    }).parse(req.body)
    if (ends_at && new Date(ends_at) <= new Date(starts_at)) throw httpError(422, 'ends_at must be after starts_at')

    const { before, updated } = await withTenant(req.tenantId, async tx => {
      const [booking] = await tx`
        SELECT b.*
          FROM bookings b
         WHERE b.id        = ${req.params.id}
           AND b.tenant_id = ${req.tenantId}
           AND b.status NOT IN ('cancelled')
      `
      if (!booking) throw httpError(404, 'Booking not found')

      const [table] = await tx`
        SELECT id FROM tables
         WHERE id        = ${table_id}
           AND venue_id  = ${booking.venue_id}
           AND tenant_id = ${req.tenantId}
           AND is_active = true
      `
      if (!table) throw httpError(404, 'Table not found in this venue')

      // Preserve the booking's actual duration (may differ from slot_duration_mins
      // if the end time was manually extended via the resize handle), unless
      // a new end is sent.
      const originalDurationMs = new Date(booking.ends_at).getTime() - new Date(booking.starts_at).getTime()
      const newStart = new Date(starts_at)
      const newEnd   = ends_at ? new Date(ends_at) : new Date(newStart.getTime() + originalDurationMs)
      const keepJoin = !!booking.combination_id && table_id === booking.table_id
      const comboId  = keepJoin ? booking.combination_id : null

      await assertAllocationFree(tx, {
        tableId: table_id,
        combinationId: comboId,
        startsAt: newStart,
        endsAt: newEnd,
        excludeBookingId: req.params.id,
        lock: true,
      })

      const moved = newStart.getTime() !== new Date(booking.starts_at).getTime()
      const [row] = await tx`
        UPDATE bookings
           SET table_id         = ${table_id},
               combination_id   = ${comboId},
               starts_at        = ${newStart.toISOString()},
               ends_at          = ${newEnd.toISOString()},
               reminder_sent_at = ${moved ? null : sql`reminder_sent_at`},
               updated_at       = now()
         WHERE id        = ${req.params.id}
           AND tenant_id = ${req.tenantId}
        RETURNING *
      `
      return { before: booking, updated: row }
    })
    broadcastBooking('booking.updated', updated)
    rescheduleReminder(req.tenantId, before, updated).catch(() => {})
    if (notify && changedFrom(before, updated)) queueBookingEmail(updated, 'modification')
    return updated
  })

  // ── PATCH /bookings/:id/guest ────────────────────────────
  // Edit guest name, email, phone, covers (only these columns are written).
  // A new email links the booking to that email's customer (made when there
  // is none: R8); a cleared email keeps the link; a new phone on a booking
  // with no customer and no email links by phone. `send_confirmation` with a
  // new email on an open booking still ahead sends the booking confirmation
  // to it (and no modification); `notify` emails the new details (R6).
  // A new name, email or phone makes a test booking (is_generated, migration
  // 370) a real guest's, so the mark goes and Clear test bookings
  // (routes/testData.js) keeps it. Pepper's update_guest_details comes here.
  app.patch('/:id/guest', { preHandler: PERM.manage}, async (req) => {
    const body = z.object({
      guest_name:  z.string().min(1).max(200).optional(),
      guest_email: GuestEmail,
      guest_phone: z.string().max(30).nullable().optional(),
      covers:      z.coerce.number().int().min(1).optional(),
      guest_notes: z.string().max(1000).nullable().optional(),
      notify:            Notify,
      send_confirmation: z.boolean().optional(),
    }).parse(req.body)
    const set = {}
    for (const k of ['guest_name', 'guest_email', 'guest_phone', 'covers', 'guest_notes']) {
      if (body[k] !== undefined) set[k] = body[k]
    }
    const fields = Object.keys(set)
    if (!fields.length) throw httpError(400, 'No fields to update')

    const { before, booking } = await withTenant(req.tenantId, async tx => {
      const [before] = await tx`
        SELECT * FROM bookings
         WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}
         FOR UPDATE
      `
      if (!before) throw httpError(404, 'Booking not found')
      const lower = v => (v == null ? null : String(v).trim().toLowerCase())
      const email = 'guest_email' in set ? set.guest_email : before.guest_email
      const phone = 'guest_phone' in set ? set.guest_phone : before.guest_phone
      let customerId = before.customer_id
      if (set.guest_email && lower(set.guest_email) !== lower(before.guest_email)) {
        customerId = await linkCustomer(tx, req.tenantId, {
          name: set.guest_name ?? before.guest_name, email: set.guest_email, phone,
        }, { relink: true })
      } else if ('guest_phone' in set && set.guest_phone !== before.guest_phone && !before.customer_id && !email) {
        customerId = await linkCustomer(tx, req.tenantId, { name: set.guest_name ?? before.guest_name, email: null, phone })
      }
      const newGuest = ['guest_name', 'guest_email', 'guest_phone']
        .some(k => k in set && (set[k] ?? null) !== (before[k] ?? null))
      const [row] = await tx`
        UPDATE bookings SET ${tx(set, ...fields)}, customer_id = ${customerId},
               is_generated = ${before.is_generated && !newGuest}, updated_at = now()
         WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}
        RETURNING *
      `
      return { before, booking: row }
    })
    broadcastBooking('booking.updated', booking)
    // The confirmation to a new address (R6; the rule in shared/bookingEmail.js).
    if (body.send_confirmation && isNewEmail(before, booking.guest_email) && canEmailGuest(booking)) {
      queueBookingEmail(booking, 'confirmation')
    } else if (body.notify && changedFrom(before, booking)) {
      queueBookingEmail(booking, 'modification')
    }
    return booking
  })

  // ── PATCH /bookings/:id/duration ──────────────────────────
  // Admin override: change ends_at (resize from timeline or drawer).
  // `notify` emails the guest the new details (R6).
  app.patch('/:id/duration', { preHandler: PERM.manage}, async (req) => {
    const { ends_at, notify } = z.object({ ends_at: z.string().datetime(), notify: Notify }).parse(req.body)

    const { before, booking } = await withTenant(req.tenantId, async tx => {
      const [b] = await tx`
        SELECT * FROM bookings
         WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}
      `
      if (!b) throw httpError(404, 'Booking not found')
      if (new Date(ends_at) <= new Date(b.starts_at)) throw httpError(422, 'ends_at must be after starts_at')
      await assertAllocationFree(tx, {
        tableId: b.table_id,
        combinationId: b.combination_id,
        startsAt: b.starts_at,
        endsAt: ends_at,
        excludeBookingId: req.params.id,
        lock: true,
      })
      const [row] = await tx`
        UPDATE bookings SET ends_at = ${ends_at}, updated_at = now()
         WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}
        RETURNING *
      `
      return { before: b, booking: row }
    })
    broadcastBooking('booking.updated', booking)
    if (notify && changedFrom(before, booking)) queueBookingEmail(booking, 'modification')
    return booking
  })

  // ── PATCH /bookings/:id/tables ────────────────────────────
  // Admin override: reassign to a different table or combination at the
  // booking's own venue (anything else is 422 That table is not at this venue).
  // Accepts:
  //   { table_id }              — single table
  //   { combination_id }        — one of the venue's combinations
  //   { table_ids: [id, id…] }  — several tables: one of the venue's
  //                               combinations, made when none has exactly
  //                               these tables (comboForTables())
  // `notify` emails the guest the new details (R6).
  app.patch('/:id/tables', { preHandler: PERM.manage}, async (req) => {
    const body = z.object({
      table_id:       z.string().uuid().optional(),
      combination_id: z.string().uuid().nullable().optional(),
      table_ids:      z.array(z.string().uuid()).min(1).optional(),
      notify:         Notify,
    }).refine(
      d => d.table_id || d.combination_id || (d.table_ids && d.table_ids.length > 0),
      'Provide table_id, combination_id, or table_ids'
    ).parse(req.body)

    const { before, booking } = await withTenant(req.tenantId, async tx => {
      const [current] = await tx`
        SELECT * FROM bookings
         WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}
      `
      if (!current) throw httpError(404, 'Booking not found')

      let tableId = null
      let comboId = null
      const ids = body.table_ids ? [...new Set(body.table_ids)] : null
      if (ids && ids.length > 1) {
        const combo = await comboForTables(tx, req.tenantId, current.venue_id, ids)
        comboId = combo.combinationId
        tableId = combo.tableId
      } else if (ids || (body.table_id && !body.combination_id)) {
        const single = ids ? ids[0] : body.table_id
        const [own] = await tx`
          SELECT id FROM tables
           WHERE id = ${single} AND venue_id = ${current.venue_id}
             AND tenant_id = ${req.tenantId} AND is_active = true
        `
        if (!own) throw httpError(422, 'That table is not at this venue')
        tableId = single
      } else {
        const [combo] = await tx`
          SELECT id FROM table_combinations
           WHERE id = ${body.combination_id} AND venue_id = ${current.venue_id}
             AND tenant_id = ${req.tenantId}
        `
        if (!combo) throw httpError(422, 'That table is not at this venue')
        const [first] = await tx`
          SELECT m.table_id FROM table_combination_members m
            JOIN tables t ON t.id = m.table_id
           WHERE m.combination_id = ${combo.id}
           ORDER BY t.sort_order, t.label LIMIT 1
        `
        if (!first) throw httpError(404, 'Combination not found')
        comboId = combo.id
        tableId = first.table_id
      }

      await assertAllocationFree(tx, {
        tableId,
        combinationId: comboId,
        startsAt: current.starts_at,
        endsAt: current.ends_at,
        excludeBookingId: req.params.id,
        lock: true,
      })

      const [row] = await tx`
        UPDATE bookings
           SET table_id = ${tableId}, combination_id = ${comboId}, updated_at = now()
         WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}
        RETURNING *
      `
      if (!row) throw httpError(404, 'Booking not found')
      return { before: current, booking: row }
    })
    broadcastBooking('booking.updated', booking)
    if (body.notify && changedFrom(before, booking)) queueBookingEmail(booking, 'modification')
    return booking
  })

  // ── PATCH /bookings/:id/relocate ─────────────────────────────
  // Smart drag-to-table from the timeline.
  //
  // Algorithm:
  //   1. Try single table if target alone fits covers
  //   2. Try smallest combination that contains target table and fits covers
  //   3. Fall back to physically-adjacent tables (expand outward by sort_order)
  //   4. Verify a pre-configured combination exists (never auto-create)
  //   5. If manual_mode: skip conflict resolution, move directly (overlaps allowed)
  //   6. Otherwise find conflicts; for each:
  //      a. Try to move to a free single table
  //      b. Try to move to a fully-free existing combination
  //      c. Chain-displacement: try a combination whose occupants can each move to a
  //         free individual table (one extra cascade level, e.g. T8+T9 where T8 has
  //         a 2-person that can go to T11 once the primary frees it)
  //      d. If nothing works → assign to venue's Unallocated table (auto-created)
  //   7. Execute all moves atomically; broadcast every change
  //
  // Returns: { moved: Booking, displaced: Booking[] }
  //
  // dry_run (the phone's Table editor, R15): everything above runs, then a
  // DryRun is thrown so the transaction rolls back (no broadcast, email or
  // reminder), and the answer is what would happen:
  // { moved: { table }, displaced: [{ id, guest_name, covers, from, to }] }.
  app.patch('/:id/relocate', { preHandler: PERM.manage}, async (req) => {
    const body = z.object({
      target_table_id: z.string().uuid(),
      starts_at:       z.string().datetime().optional(),
      manual_mode:     z.boolean().optional(),
      notify:          Notify,
      dry_run:         z.boolean().optional(),
    }).parse(req.body)
    let before = null

    // The would-be answer of a dry run, made inside the transaction.
    async function dryRun(tx, moved, moves) {
      const name = await placeNames(tx, req.tenantId, moved.venue_id)
      return new DryRun({
        moved: { table: name(moved.table_id, moved.combination_id) },
        displaced: moves.map(({ from, row }) => ({
          id: row.id, guest_name: row.guest_name, covers: row.covers,
          from: name(from.table_id, from.combination_id), to: name(row.table_id, row.combination_id),
        })),
      })
    }

    const result = await withTenant(req.tenantId, async tx => {

      // ── 1. Load booking ──────────────────────────────────────
      const [booking] = await tx`
        SELECT b.* FROM bookings b
         WHERE b.id        = ${req.params.id}
           AND b.tenant_id = ${req.tenantId}
           AND b.status NOT IN ('cancelled')
      `
      if (!booking) throw httpError(404, 'Booking not found')
      before = booking

      const durationMs = new Date(booking.ends_at) - new Date(booking.starts_at)
      const newStart   = new Date(body.starts_at ?? booking.starts_at)
      const newEnd     = new Date(newStart.getTime() + durationMs)
      // A new start: its reminder is still to send (R7).
      const resetReminder = newStart.getTime() !== new Date(booking.starts_at).getTime()
        ? null : sql`reminder_sent_at`

      // ── 2. Verify target table ───────────────────────────────
      const [targetTable] = await tx`
        SELECT * FROM tables
         WHERE id             = ${body.target_table_id}
           AND venue_id       = ${booking.venue_id}
           AND tenant_id      = ${req.tenantId}
           AND is_active      = true
           AND is_unallocated = false
      `
      if (!targetTable) throw httpError(404, 'Target table not found')

      // ── 2b. Load allocation rules & disallowed pairs ─────────
      const [allocRules] = await tx`
        SELECT allow_cross_section_combo, allow_non_adjacent_combo
          FROM booking_rules
         WHERE venue_id = ${booking.venue_id} AND tenant_id = ${req.tenantId}
      `
      const crossSection = allocRules?.allow_cross_section_combo ?? false
      const nonAdjacent  = allocRules?.allow_non_adjacent_combo  ?? false

      const disallowedPairs = await tx`
        SELECT table_id_a, table_id_b FROM disallowed_table_pairs
         WHERE venue_id = ${booking.venue_id} AND tenant_id = ${req.tenantId}
      `
      const hasDisallowedPair = (ids) => {
        const s = new Set(ids)
        return disallowedPairs.some(p => s.has(p.table_id_a) && s.has(p.table_id_b))
      }

      // Load all active tables once — used for adjacency checks in 3b and expansion in 3c
      const allTables = await tx`
        SELECT id, max_covers, sort_order, section_id FROM tables
         WHERE venue_id       = ${booking.venue_id}
           AND tenant_id      = ${req.tenantId}
           AND is_active      = true
           AND is_unallocated = false
         ORDER BY sort_order, label
      `
      const tableIndexMap = new Map(allTables.map((t, i) => [t.id, i]))
      const isAdjacentSet = (ids) => {
        const indices = ids.map(id => tableIndexMap.get(id)).filter(i => i !== undefined)
        if (indices.length !== ids.length) return false
        indices.sort((a, b) => a - b)
        return indices.every((idx, i) => i === 0 || idx === indices[i - 1] + 1)
      }

      // ── 3. Choose allocation (list of table IDs to occupy) ───
      let allocationTableIds = null   // string[]
      let allocationComboId  = null   // string | null

      // 3a. Single table — target alone is sufficient
      if (targetTable.max_covers >= booking.covers) {
        allocationTableIds = [body.target_table_id]
        allocationComboId  = null
      }

      // 3b. Smallest existing combination containing target table that fits covers
      if (!allocationTableIds) {
        const combos = await tx`
          SELECT c.id, c.max_covers,
                 array_agg(m.table_id   ORDER BY t2.sort_order, t2.label) AS table_ids,
                 array_agg(t2.section_id ORDER BY t2.sort_order, t2.label) AS section_ids
            FROM table_combinations c
            JOIN table_combination_members m ON m.combination_id = c.id
            JOIN tables t2                   ON t2.id = m.table_id
           WHERE c.tenant_id  = ${req.tenantId}
             AND c.venue_id   = ${booking.venue_id}
             AND c.is_active  = true
             AND c.max_covers >= ${booking.covers}
             AND EXISTS (
                   SELECT 1 FROM table_combination_members
                    WHERE combination_id = c.id
                      AND table_id       = ${body.target_table_id}
                 )
           GROUP BY c.id, c.max_covers
           ORDER BY c.max_covers ASC
        `
        for (const combo of combos) {
          // Cross-section rule still applies to pre-configured combos
          if (!crossSection && combo.section_ids.some(s => s !== targetTable.section_id)) continue
          // Disallowed pairs: skip if any member pair is blocked
          if (hasDisallowedPair(combo.table_ids)) continue
          // Non-adjacent rule is NOT applied here — this combo was explicitly configured
          // by the operator, so they've already decided the table set is valid regardless
          // of physical adjacency. The non-adjacent rule only gates auto-expansion (3c).

          allocationTableIds = combo.table_ids
          allocationComboId  = combo.id
          break
        }
      }

      // 3c. Adjacency expansion — build contiguous run outward from target by sort_order
      // Respects cross-section and disallowed-pair rules; always stays physically contiguous.
      if (!allocationTableIds) {
        const targetIdx = allTables.findIndex(t => t.id === body.target_table_id)
        if (targetIdx !== -1) {
          let lo = targetIdx, hi = targetIdx
          let total = Number(allTables[targetIdx].max_covers)
          let expandHi = true  // alternate direction each iteration

          const tryExpandHi = () => {
            if (hi >= allTables.length - 1) return false
            const candidate = allTables[hi + 1]
            if (!crossSection && candidate.section_id !== targetTable.section_id) return false
            const newIds = allTables.slice(lo, hi + 2).map(t => t.id)
            if (hasDisallowedPair(newIds)) return false
            hi++; total += Number(candidate.max_covers)
            return true
          }

          const tryExpandLo = () => {
            if (lo <= 0) return false
            const candidate = allTables[lo - 1]
            if (!crossSection && candidate.section_id !== targetTable.section_id) return false
            const newIds = allTables.slice(lo - 1, hi + 1).map(t => t.id)
            if (hasDisallowedPair(newIds)) return false
            lo--; total += Number(candidate.max_covers)
            return true
          }

          while (total < booking.covers) {
            const expanded = expandHi
              ? (tryExpandHi() || tryExpandLo())
              : (tryExpandLo() || tryExpandHi())
            if (!expanded) break
            expandHi = !expandHi
          }

          if (total >= booking.covers) {
            allocationTableIds = allTables.slice(lo, hi + 1).map(t => t.id)
            allocationComboId  = null
          }
        }
      }

      if (!allocationTableIds || allocationTableIds.length === 0) {
        throw httpError(422, 'No suitable table arrangement found for this booking size')
      }

      // ── 4. Find existing combination for multi-table (never auto-create) ─────
      // Adjacency expansion finds a table set but no combo ID.
      // Only use a combo_id if a pre-configured combination already exists.
      // If none exists, fall back to the single target table rather than creating one.
      if (allocationTableIds.length > 1 && !allocationComboId) {
        const sorted = [...allocationTableIds].sort()
        const [existing] = await tx`
          SELECT c.id FROM table_combinations c
           WHERE c.tenant_id = ${req.tenantId}
             AND c.is_active = true
             AND (SELECT COUNT(*) FROM table_combination_members m WHERE m.combination_id = c.id) = ${sorted.length}
             AND (SELECT COUNT(*) FROM table_combination_members m
                   WHERE m.combination_id = c.id
                     AND m.table_id = ANY(${sorted}::uuid[])) = ${sorted.length}
           LIMIT 1
        `
        if (existing) {
          allocationComboId = existing.id
        } else {
          // Step 3a already confirmed the target table alone is insufficient.
          // No pre-configured combination covers this table set, so there is no
          // valid allocation — surface a clear error rather than silently booking
          // onto a table that can't hold the party.
          throw httpError(422,
            'No table combination is configured for the required tables. ' +
            'Go to Tables → Table combinations and create one first, then try again.'
          )
        }
      }

      // Resolve canonical table_id (first member by sort order, or the single table)
      let canonicalTableId
      if (allocationComboId) {
        const [first] = await tx`
          SELECT m.table_id FROM table_combination_members m
            JOIN tables t ON t.id = m.table_id
           WHERE m.combination_id = ${allocationComboId}
           ORDER BY t.sort_order, t.label LIMIT 1
        `
        canonicalTableId = first.table_id
      } else {
        canonicalTableId = allocationTableIds[0]
      }

      // ── 5. Manual mode: skip conflict resolution, move directly ─
      if (body.manual_mode) {
        const [moved] = await tx`
          UPDATE bookings
             SET table_id       = ${canonicalTableId},
                 combination_id = ${allocationComboId},
                 starts_at      = ${newStart.toISOString()},
                 ends_at        = ${newEnd.toISOString()},
                 reminder_sent_at = ${resetReminder},
                 updated_at     = now()
           WHERE id        = ${req.params.id}
             AND tenant_id = ${req.tenantId}
          RETURNING *
        `
        if (body.dry_run) throw await dryRun(tx, moved, [])
        return { moved, displaced: [] }
      }

      // ── 6. Find conflicts at the new time for all allocated tables ─
      const conflicts = await tx`
        SELECT b.id, b.table_id, b.combination_id, b.covers,
               b.starts_at, b.ends_at, b.guest_name, b.table_locked
          FROM bookings b
         WHERE b.tenant_id = ${req.tenantId}
           AND b.status NOT IN ('cancelled', 'no_show', 'checked_out')
           AND b.id     != ${req.params.id}
           AND b.starts_at < ${newEnd.toISOString()}
           AND b.ends_at   > ${newStart.toISOString()}
           AND (
                 b.table_id = ANY(${allocationTableIds}::uuid[])
                 OR (b.combination_id IS NOT NULL AND EXISTS (
                       SELECT 1 FROM table_combination_members m
                        WHERE m.combination_id = b.combination_id
                          AND m.table_id = ANY(${allocationTableIds}::uuid[])
                     ))
               )
      `

      // ── 6b. Reject immediately if any conflict has table_locked = true ──
      const locked = conflicts.find(c => c.table_locked)
      if (locked) {
        const name = locked.guest_name ? `"${locked.guest_name}"` : 'A booking'
        throw httpError(422, `${name} on the target table has table locking enabled — unlock it first before moving this booking.`)
      }

      // ── 7. Resolve each conflict — free table, free combo, or unallocated ─
      // usedTableIds tracks all tables committed in this transaction so we
      // don't move two conflicts to the same table or overlapping combinations.
      const usedTableIds = new Set(allocationTableIds)
      const resolutions  = []

      for (const conflict of conflicts) {
        const usedArr = [...usedTableIds]

        // 6a. Try smallest free single table that fits.
        // Exclude both the conflict booking AND the primary booking being moved
        // (req.params.id) — the primary is vacating its table in this transaction,
        // so that table must be treated as free when finding a home for the conflict.
        const excludeIds = [conflict.id, req.params.id]
        const [freeTable] = await tx`
          SELECT t.id FROM tables t
           WHERE t.venue_id       = ${booking.venue_id}
             AND t.tenant_id      = ${req.tenantId}
             AND t.is_active      = true
             AND t.is_unallocated = false
             AND t.max_covers     >= ${conflict.covers}
             AND t.id != ALL(${usedArr}::uuid[])
             AND NOT EXISTS (
                   -- Check both direct table_id bookings AND combination bookings
                   -- where this table is a member (e.g. T2 occupied via T1+T2 combo).
                   SELECT 1 FROM bookings b2
                    WHERE b2.tenant_id = ${req.tenantId}
                      AND b2.id != ALL(${excludeIds}::uuid[])
                      AND b2.status NOT IN ('cancelled', 'no_show', 'checked_out')
                      AND b2.starts_at < ${conflict.ends_at}
                      AND b2.ends_at   > ${conflict.starts_at}
                      AND (
                            b2.table_id = t.id
                            OR (b2.combination_id IS NOT NULL AND EXISTS (
                                  SELECT 1 FROM table_combination_members m
                                   WHERE m.combination_id = b2.combination_id
                                     AND m.table_id = t.id
                                ))
                          )
                 )
           ORDER BY t.max_covers ASC
           LIMIT 1
        `
        if (freeTable) {
          usedTableIds.add(freeTable.id)
          resolutions.push({ conflict, newTableId: freeTable.id, comboId: null, unallocated: false })
          continue
        }

        // 6b. No single table — try smallest free combination that fits
        const [freeCombo] = await tx`
          SELECT c.id,
                 (SELECT array_agg(m2.table_id)
                    FROM table_combination_members m2
                   WHERE m2.combination_id = c.id) AS member_table_ids
            FROM table_combinations c
           WHERE c.tenant_id  = ${req.tenantId}
             AND c.venue_id   = ${booking.venue_id}
             AND c.is_active  = true
             AND c.max_covers >= ${conflict.covers}
             -- None of the combination's member tables are already claimed
             AND NOT EXISTS (
                   SELECT 1 FROM table_combination_members m2
                    WHERE m2.combination_id = c.id
                      AND m2.table_id = ANY(${usedArr}::uuid[])
                 )
             -- None of the combination's member tables have a conflicting booking.
             -- Exclude both the conflict and the primary booking being moved (its
             -- table is vacating in this transaction so must be treated as free).
             -- Check BOTH direct table_id bookings AND combination bookings where
             -- the member table is used (e.g. T2 occupied via a T1+T2 combo booking).
             AND NOT EXISTS (
                   SELECT 1 FROM table_combination_members m3
                    WHERE m3.combination_id = c.id
                      AND EXISTS (
                            SELECT 1 FROM bookings b2
                             WHERE b2.tenant_id = ${req.tenantId}
                               AND b2.status NOT IN ('cancelled', 'no_show', 'checked_out')
                               AND b2.id != ALL(${excludeIds}::uuid[])
                               AND b2.starts_at < ${conflict.ends_at}
                               AND b2.ends_at   > ${conflict.starts_at}
                               AND (
                                     b2.table_id = m3.table_id
                                     OR (b2.combination_id IS NOT NULL AND EXISTS (
                                           SELECT 1 FROM table_combination_members m4
                                            WHERE m4.combination_id = b2.combination_id
                                              AND m4.table_id = m3.table_id
                                         ))
                                   )
                          )
                 )
           ORDER BY c.max_covers ASC
           LIMIT 1
        `
        if (freeCombo) {
          for (const tid of freeCombo.member_table_ids) usedTableIds.add(tid)
          resolutions.push({ conflict, newTableId: null, comboId: freeCombo.id, unallocated: false })
        } else {
          // 6c. Chain-displacement: find a combo where every occupant can be moved
          //     to a free individual table (one extra cascade level).
          //     E.g. T8+T9 for a 4-person, but T8 has a 2-person that can move to T11.
          //     alreadyMovingIds treats primary + all planned conflicts as vacating,
          //     so their original tables appear free to the sub-resolution search.
          const alreadyMovingIds = [req.params.id, conflict.id, ...resolutions.map(r => r.conflict.id)]

          const potCombos = await tx`
            SELECT c.id, c.max_covers,
                   array_agg(m.table_id ORDER BY t3.sort_order, t3.label) AS member_table_ids
              FROM table_combinations c
              JOIN table_combination_members m ON m.combination_id = c.id
              JOIN tables t3 ON t3.id = m.table_id
             WHERE c.tenant_id  = ${req.tenantId}
               AND c.venue_id   = ${booking.venue_id}
               AND c.is_active  = true
               AND c.max_covers >= ${conflict.covers}
               AND NOT EXISTS (
                     SELECT 1 FROM table_combination_members m2
                      WHERE m2.combination_id = c.id
                        AND m2.table_id = ANY(${usedArr}::uuid[])
                   )
             GROUP BY c.id, c.max_covers
             ORDER BY c.max_covers ASC
          `

          let chainResolved = false
          for (const potCombo of potCombos) {
            const memberIds = potCombo.member_table_ids

            const occupants = await tx`
              SELECT b.id, b.table_id, b.combination_id, b.covers,
                     b.starts_at, b.ends_at, b.table_locked
                FROM bookings b
               WHERE b.tenant_id = ${req.tenantId}
                 AND b.status NOT IN ('cancelled', 'no_show', 'checked_out')
                 AND b.id != ALL(${alreadyMovingIds}::uuid[])
                 AND b.starts_at < ${conflict.ends_at}
                 AND b.ends_at   > ${conflict.starts_at}
                 AND (
                       b.table_id = ANY(${memberIds}::uuid[])
                       OR (b.combination_id IS NOT NULL AND EXISTS (
                             SELECT 1 FROM table_combination_members m5
                              WHERE m5.combination_id = b.combination_id
                                AND m5.table_id = ANY(${memberIds}::uuid[])
                           ))
                     )
            `

            if (occupants.length === 0) continue  // caught by freeCombo above

            const tentativeUsed = new Set([...usedTableIds, ...memberIds])
            const subResolutions = []
            let allCanMove = true

            for (const occupant of occupants) {
              if (occupant.table_locked) { allCanMove = false; break }
              const tentativeUsedArr = [...tentativeUsed]
              const subExcluded = [...alreadyMovingIds, occupant.id]

              const [subFree] = await tx`
                SELECT t.id FROM tables t
                 WHERE t.venue_id       = ${booking.venue_id}
                   AND t.tenant_id      = ${req.tenantId}
                   AND t.is_active      = true
                   AND t.is_unallocated = false
                   AND t.max_covers     >= ${occupant.covers}
                   AND t.id != ALL(${tentativeUsedArr}::uuid[])
                   AND NOT EXISTS (
                         SELECT 1 FROM bookings b2
                          WHERE b2.tenant_id = ${req.tenantId}
                            AND b2.id != ALL(${subExcluded}::uuid[])
                            AND b2.status NOT IN ('cancelled', 'no_show', 'checked_out')
                            AND b2.starts_at < ${occupant.ends_at}
                            AND b2.ends_at   > ${occupant.starts_at}
                            AND (
                                  b2.table_id = t.id
                                  OR (b2.combination_id IS NOT NULL AND EXISTS (
                                        SELECT 1 FROM table_combination_members m6
                                         WHERE m6.combination_id = b2.combination_id
                                           AND m6.table_id = t.id
                                      ))
                                )
                       )
                 ORDER BY t.max_covers ASC
                 LIMIT 1
              `

              if (!subFree) { allCanMove = false; break }
              tentativeUsed.add(subFree.id)
              subResolutions.push({ conflict: occupant, newTableId: subFree.id, comboId: null, unallocated: false })
            }

            if (allCanMove) {
              for (const tid of memberIds) usedTableIds.add(tid)
              for (const sr of subResolutions) usedTableIds.add(sr.newTableId)
              resolutions.push({ conflict, newTableId: null, comboId: potCombo.id, unallocated: false })
              resolutions.push(...subResolutions)
              chainResolved = true
              break
            }
          }

          if (!chainResolved) {
            // 6d. Nothing works — send to Unallocated
            resolutions.push({ conflict, newTableId: null, comboId: null, unallocated: true })
          }
        }
      }

      // ── 8. Get or create Unallocated table if needed ─────────
      let unallocatedTableId = null
      if (resolutions.some(r => r.unallocated)) {
        const [existing] = await tx`
          SELECT id FROM tables
           WHERE venue_id       = ${booking.venue_id}
             AND tenant_id      = ${req.tenantId}
             AND is_unallocated = true
           LIMIT 1
        `
        if (existing) {
          unallocatedTableId = existing.id
        } else {
          const [created] = await tx`
            INSERT INTO tables
              (venue_id, tenant_id, label, min_covers, max_covers,
               is_active, is_unallocated, sort_order)
            VALUES
              (${booking.venue_id}, ${req.tenantId}, 'Unallocated',
               1, 9999, true, true, -999)
            RETURNING id
          `
          unallocatedTableId = created.id
        }
      }

      // ── 9. Execute all moves ─────────────────────────────────
      const displaced = []
      const moves = []   // where each displaced booking was, for a dry run
      for (const { conflict, newTableId, comboId, unallocated } of resolutions) {
        let destTableId, destComboId

        if (unallocated) {
          destTableId = unallocatedTableId
          destComboId = null
        } else if (comboId) {
          // Resolve canonical table_id for the destination combination
          const [firstMember] = await tx`
            SELECT m.table_id FROM table_combination_members m
              JOIN tables t ON t.id = m.table_id
             WHERE m.combination_id = ${comboId}
             ORDER BY t.sort_order, t.label LIMIT 1
          `
          destTableId = firstMember.table_id
          destComboId = comboId
        } else {
          destTableId = newTableId
          destComboId = null
        }

        const [updated] = await tx`
          UPDATE bookings
             SET table_id       = ${destTableId},
                 combination_id = ${destComboId},
                 updated_at     = now()
           WHERE id        = ${conflict.id}
             AND tenant_id = ${req.tenantId}
          RETURNING *
        `
        displaced.push(updated)
        moves.push({ from: conflict, row: updated })
      }

      // Move the primary booking
      const [moved] = await tx`
        UPDATE bookings
           SET table_id       = ${canonicalTableId},
               combination_id = ${allocationComboId},
               starts_at      = ${newStart.toISOString()},
               ends_at        = ${newEnd.toISOString()},
               reminder_sent_at = ${resetReminder},
               updated_at     = now()
         WHERE id        = ${req.params.id}
           AND tenant_id = ${req.tenantId}
        RETURNING *
      `
      if (body.dry_run) throw await dryRun(tx, moved, moves)
      return { moved, displaced }
    }).catch(e => { if (e instanceof DryRun) return e; throw e })
    if (result instanceof DryRun) return result.answer

    // Broadcast all changes over WebSocket
    broadcastBooking('booking.updated', result.moved)
    for (const d of result.displaced) broadcastBooking('booking.updated', d)
    rescheduleReminder(req.tenantId, before, result.moved).catch(() => {})
    if (body.notify && changedFrom(before, result.moved)) queueBookingEmail(result.moved, 'modification')

    return result
  })

  // ── PATCH /bookings/:id/lock ──────────────────────────────
  // Toggle table_locked. When locked, /relocate will refuse to cascade-
  // displace this booking to make room for another booking.
  app.patch('/:id/lock', { preHandler: PERM.manage}, async (req) => {
    const { locked } = z.object({ locked: z.boolean() }).parse(req.body)

    const [booking] = await withTenant(req.tenantId, tx => tx`
      UPDATE bookings
         SET table_locked = ${locked}, updated_at = now()
       WHERE id        = ${req.params.id}
         AND tenant_id = ${req.tenantId}
      RETURNING id, table_locked, updated_at
    `)
    if (!booking) throw httpError(404, 'Booking not found')
    return booking
  })

  // ── PATCH /bookings/:id/notes ─────────────────────────────
  // Staff notes: the whole row back, and on the timeline's socket. No email.
  app.patch('/:id/notes', { preHandler: PERM.manage }, async (req) => {
    const { operator_notes } = z.object({
      operator_notes: z.string().max(2000),
    }).parse(req.body)

    const [booking] = await withTenant(req.tenantId, tx => tx`
      UPDATE bookings
         SET operator_notes = ${operator_notes}, updated_at = now()
       WHERE id = ${req.params.id}
         AND tenant_id = ${req.tenantId}
      RETURNING *
    `)
    if (!booking) throw httpError(404, 'Booking not found')
    broadcastBooking('booking.updated', booking)
    return booking
  })
}
