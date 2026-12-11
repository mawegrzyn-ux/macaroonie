// src/routes/bookings.js
// GET    /slots                     staff free times: the public slot list, and moves when moving others frees one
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
import { broadcastBooking } from '../services/broadcastSvc.js'
import { upsertCustomer } from './customers.js'
import {
  assertAllocationFree, ensureUnallocatedTable, combinationIsFree, canWidgetDisplace, tryDisplaceCombo,
} from '../services/occupancySvc.js'
import { venueSlots, slotWindowMins } from './slots.js'
import { scheduleReminder } from '../services/holdBooking.js'
import { cancelDepositIntent } from '../services/depositSvc.js'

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
})

const StatusBody = z.object({
  status: z.enum(['unconfirmed', 'confirmed', 'reconfirmed', 'arrived', 'seated', 'checked_out', 'cancelled', 'no_show']),
})

const SlotsQuery = z.object({
  venue_id: z.string().uuid(),
  date:     z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD'),
  covers:   z.coerce.number().int().min(1).default(1),
})

const ListQuery = z.object({
  venue_id: z.string().uuid().optional(),
  date:     z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  status:   z.enum(['pending_payment', 'unconfirmed', 'confirmed', 'reconfirmed', 'arrived', 'seated', 'checked_out', 'cancelled', 'no_show']).optional(),
  limit:    z.coerce.number().int().min(1).max(200).default(100),
  offset:   z.coerce.number().int().min(0).default(0),
})

export default async function bookingsRoutes(app) {
  app.addHook('preHandler', requireAuth)

  // ── GET /slots ──────────────────────────────────────────
  // Staff free times (the phone's New booking): the public slot list
  // (routes/slots.js venueSlots(), so the same times, cutoff and doors-close
  // filter) and, for each time whose sitting has room but no table free
  // (reason 'no_table'), whether moving other bookings would free a
  // combination, from the widget's dry run (canWidgetDisplace()): moves is
  // { combination_id } or null. Nothing is written; no guest names.
  app.get('/slots', { preHandler: PERM.view }, async (req) => {
    const q = SlotsQuery.parse(req.query)

    return withTenant(req.tenantId, async tx => {
      const [venue] = await tx`
        SELECT id, tenant_id, is_active, timezone FROM venues
         WHERE id = ${q.venue_id} AND tenant_id = ${req.tenantId}
      `
      if (!venue || !venue.is_active) throw httpError(404, 'Venue not found')

      const windowMins = await slotWindowMins(tx, venue.id)
      const slots = []
      for (const s of await venueSlots(tx, venue, q.date, q.covers)) {
        let moves = null
        if (s.reason === 'no_table') {
          const windowEnd = new Date(new Date(s.slot_time).getTime() + windowMins * 60_000)
          const plan = await canWidgetDisplace(tx, venue.id, q.covers, s.slot_time, windowEnd)
          if (plan) moves = { combination_id: plan.combinationId }
        }
        slots.push({ ...s, moves })
      }
      return { venue_id: venue.id, date: q.date, covers: q.covers, timezone: venue.timezone, slots }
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
        SELECT r.hold_ttl_secs, r.slot_duration_mins, r.buffer_after_mins,
               r.min_covers, r.max_covers, r.cutoff_before_mins
          FROM booking_rules r
         WHERE r.venue_id = ${body.venue_id}
      `
      if (!rules) throw httpError(404, 'Venue booking rules not configured')

      // Covers check
      if (body.covers < rules.min_covers || body.covers > rules.max_covers) {
        throw httpError(422, `Covers must be between ${rules.min_covers} and ${rules.max_covers}`)
      }

      const startsAt  = new Date(body.starts_at)
      const endsAt    = new Date(startsAt.getTime() + rules.slot_duration_mins * 60_000)
      const expiresAt = new Date(Date.now() + rules.hold_ttl_secs * 1_000)

      // Cutoff check
      const cutoffMs = rules.cutoff_before_mins * 60_000
      if (Date.now() > startsAt.getTime() - cutoffMs) {
        throw httpError(422, 'Booking cutoff has passed for this slot')
      }

      // For combination holds: resolve the first member table to use as
      // canonical table_id (keeps UNIQUE (table_id, starts_at) guard intact).
      // combination_id is stored for reference; the slot query blocks all
      // member tables via JOIN to table_combination_members.
      let tableId = body.table_id ?? null
      let moved = []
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

    for (const b of moved) broadcastBooking('booking.updated', b)
    // A move_others hold also says how many bookings it moved (0 when the
    // combination had come free since the time was listed), so the phone
    // says "were moved" only when some were. Who moved is not listed
    // (outstanding 174). Any other hold answers as before.
    return reply.code(201).send(body.move_others ? { ...hold, moved: moved.length } : hold)
  })

  // ── DELETE /holds/:holdId ────────────────────────────────
  // Guest cancels during payment flow → slot freed immediately.
  app.delete('/holds/:holdId', { preHandler: PERM.manage }, async (req) => {
    const [hold] = await withTenant(req.tenantId, tx => tx`
      DELETE FROM booking_holds
       WHERE id = ${req.params.holdId}
         AND tenant_id = ${req.tenantId}
      RETURNING id, stripe_pi_id, stripe_account
    `)
    if (!hold) throw httpError(404, 'Hold not found')
    // A deposit started on this hold can't be paid any more (best effort).
    if (hold.stripe_pi_id) cancelDepositIntent(req.tenantId, hold).catch(() => {})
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
           guest_name, guest_email, guest_phone, guest_notes, status)
        VALUES
          (${h.venue_id}, ${h.table_id}, ${h.combination_id ?? null}, ${req.tenantId},
           ${h.starts_at}, ${h.ends_at}, ${body.covers ?? h.covers},
           ${body.guest_name ?? h.guest_name}, ${body.guest_email !== undefined ? body.guest_email : h.guest_email}, ${body.guest_phone ?? h.guest_phone ?? null},
           ${body.guest_notes ?? null}, ${initialStatus}::booking_status)
        RETURNING *
      `

      await tx`DELETE FROM booking_holds WHERE id = ${body.hold_id}`

      return booking
    })

    // Auto-upsert customer record (fire-and-forget — never block the response)
    withTenant(req.tenantId, async tx => {
      const customerId = await upsertCustomer(tx, req.tenantId, {
        name:  body.guest_name  ?? booking.guest_name,
        email: body.guest_email ?? booking.guest_email,
        phone: body.guest_phone ?? booking.guest_phone,
      })
      if (customerId) {
        await tx`UPDATE bookings SET customer_id = ${customerId} WHERE id = ${booking.id}`
      }
    }).catch(e => req.log.warn({ err: e }, 'customer upsert failed — booking created without customer link'))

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
  // Admin creates a booking directly, bypassing slot availability, booking
  // window, and capacity checks. Table assignment is explicit (one table,
  // multi-table auto-combo, or unallocated row).
  // Requires operator+ role.
  app.post('/admin-override', { preHandler: PERM.manage}, async (req, reply) => {
    const body = z.object({
      venue_id:    z.string().uuid(),
      starts_at:   z.string().min(1),                          // YYYY-MM-DDTHH:MM:SS (server-local TZ)
      covers:      z.number().int().min(1),
      table_ids:   z.array(z.string().uuid()).default([]),      // empty → unallocated row
      guest_name:  z.string().min(1).max(200),
      guest_email: GuestEmail,
      guest_phone: z.string().max(30).nullable().optional(),
      guest_notes:        z.string().max(1000).nullable().optional(),
      status:             BOOKING_STATUSES.optional(),
      displace_conflicts: z.boolean().optional(),
    }).parse(req.body)

    const { bk: booking, displaced: displacedBookings } = await withTenant(req.tenantId, async tx => {
      // The venue and tables must be this tenant's (RLS alone doesn't stop it).
      const [venue] = await tx`
        SELECT id FROM venues WHERE id = ${body.venue_id} AND tenant_id = ${req.tenantId}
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
      const startsAt = new Date(body.starts_at)
      const endsAt   = new Date(startsAt.getTime() + durationMins * 60_000)

      // ── Resolve table / combination ──────────────────────
      let tableId       = null
      let combinationId = null

      if (body.table_ids.length === 0) {
        // Unallocated — the venue's Unallocated row (made if it has none yet)
        tableId = await ensureUnallocatedTable(tx, body.venue_id, req.tenantId)

      } else if (body.table_ids.length === 1) {
        tableId = body.table_ids[0]

      } else {
        // Multiple tables — find an existing combination or auto-create one
        const sortedIds = [...body.table_ids].sort()

        const [existing] = await tx`
          SELECT tc.id
            FROM table_combinations tc
           WHERE tc.venue_id = ${body.venue_id}
             AND (
               SELECT array_agg(m.table_id ORDER BY m.table_id)
                 FROM table_combination_members m
                WHERE m.combination_id = tc.id
             ) = ${sortedIds}::uuid[]
           LIMIT 1
        `

        if (existing) {
          combinationId = existing.id
        } else {
          const tableRows = await tx`
            SELECT id, label, min_covers, max_covers
              FROM tables
             WHERE id = ANY(${body.table_ids}::uuid[])
               AND venue_id = ${body.venue_id}
          `
          const maxCovers = tableRows.reduce((s, t) => s + Number(t.max_covers), 0)
          const minCovers = Math.max(1, maxCovers - 1)
          const comboName = tableRows.map(t => t.label).join(' + ')

          const [newCombo] = await tx`
            INSERT INTO table_combinations (venue_id, tenant_id, name, min_covers, max_covers)
            VALUES (${body.venue_id}, ${req.tenantId}, ${comboName}, ${minCovers}, ${maxCovers})
            RETURNING id
          `
          combinationId = newCombo.id

          for (const tid of body.table_ids) {
            await tx`
              INSERT INTO table_combination_members (combination_id, table_id)
              VALUES (${combinationId}, ${tid})
              ON CONFLICT DO NOTHING
            `
          }
        }

        // Canonical table_id = first member (keeps timeline JOIN intact)
        const [first] = await tx`
          SELECT m.table_id FROM table_combination_members m
            JOIN tables t ON t.id = m.table_id
           WHERE m.combination_id = ${combinationId}
           ORDER BY t.sort_order, t.label LIMIT 1
        `
        tableId = first.table_id
      }

      // ── Cascade displacement (displace_conflicts: true) ──────────────
      // When the operator selects a slot blocked by unlocked bookings,
      // atomically displace each conflicting booking before inserting the new one.
      const displaced = []
      if (body.displace_conflicts && body.table_ids.length > 0) {
        const targetIds = body.table_ids
        const conflicts = await tx`
          SELECT b.id, b.table_id, b.combination_id, b.covers,
                 b.starts_at, b.ends_at, b.guest_name, b.table_locked
            FROM bookings b
           WHERE b.tenant_id = ${req.tenantId}
             AND b.status NOT IN ('cancelled', 'no_show', 'checked_out')
             AND b.starts_at < ${endsAt.toISOString()}
             AND b.ends_at   > ${startsAt.toISOString()}
             AND (
                   b.table_id = ANY(${targetIds}::uuid[])
                   OR (b.combination_id IS NOT NULL AND EXISTS (
                         SELECT 1 FROM table_combination_members m
                          WHERE m.combination_id = b.combination_id
                            AND m.table_id = ANY(${targetIds}::uuid[])
                       ))
                 )
        `
        const locked = conflicts.find(c => c.table_locked)
        if (locked) {
          const name = locked.guest_name ? `"${locked.guest_name}"` : 'A booking'
          throw httpError(422, `${name} on the target table has table locking enabled — unlock it first.`)
        }

        const usedTableIds = new Set(targetIds)
        for (const conflict of conflicts) {
          const usedArr    = [...usedTableIds]
          const excludeIds = [conflict.id]

          // 1. Try smallest free single table
          const [freeTable] = await tx`
            SELECT t.id FROM tables t
             WHERE t.venue_id       = ${body.venue_id}
               AND t.tenant_id      = ${req.tenantId}
               AND t.is_active      = true
               AND t.is_unallocated = false
               AND t.max_covers     >= ${conflict.covers}
               AND t.id != ALL(${usedArr}::uuid[])
               AND NOT EXISTS (
                     SELECT 1 FROM bookings b2
                      WHERE b2.table_id  = t.id
                        AND b2.tenant_id = ${req.tenantId}
                        AND b2.id != ALL(${excludeIds}::uuid[])
                        AND b2.status NOT IN ('cancelled', 'no_show')
                        AND b2.starts_at < ${conflict.ends_at}
                        AND b2.ends_at   > ${conflict.starts_at}
                   )
             ORDER BY t.max_covers ASC LIMIT 1
          `
          if (freeTable) {
            usedTableIds.add(freeTable.id)
            const [updated] = await tx`
              UPDATE bookings SET table_id = ${freeTable.id}, combination_id = NULL, updated_at = now()
               WHERE id = ${conflict.id} AND tenant_id = ${req.tenantId} RETURNING *
            `
            displaced.push(updated)
            continue
          }

          // 2. Try smallest free combination
          const [freeCombo] = await tx`
            SELECT c.id,
                   (SELECT array_agg(m2.table_id) FROM table_combination_members m2
                     WHERE m2.combination_id = c.id) AS member_table_ids
              FROM table_combinations c
             WHERE c.tenant_id  = ${req.tenantId}
               AND c.venue_id   = ${body.venue_id}
               AND c.is_active  = true
               AND c.max_covers >= ${conflict.covers}
               AND NOT EXISTS (
                     SELECT 1 FROM table_combination_members m2
                      WHERE m2.combination_id = c.id AND m2.table_id = ANY(${usedArr}::uuid[])
                   )
               AND NOT EXISTS (
                     SELECT 1 FROM table_combination_members m3
                      JOIN bookings b2 ON b2.table_id = m3.table_id
                     WHERE m3.combination_id = c.id
                       AND b2.tenant_id = ${req.tenantId}
                       AND b2.status NOT IN ('cancelled', 'no_show')
                       AND b2.id != ALL(${excludeIds}::uuid[])
                       AND b2.starts_at < ${conflict.ends_at}
                       AND b2.ends_at   > ${conflict.starts_at}
                   )
             ORDER BY c.max_covers ASC LIMIT 1
          `
          if (freeCombo) {
            for (const tid of freeCombo.member_table_ids) usedTableIds.add(tid)
            const [firstMember] = await tx`
              SELECT m.table_id FROM table_combination_members m
                JOIN tables t ON t.id = m.table_id
               WHERE m.combination_id = ${freeCombo.id}
               ORDER BY t.sort_order, t.label LIMIT 1
            `
            const [updated] = await tx`
              UPDATE bookings SET table_id = ${firstMember.table_id}, combination_id = ${freeCombo.id}, updated_at = now()
               WHERE id = ${conflict.id} AND tenant_id = ${req.tenantId} RETURNING *
            `
            displaced.push(updated)
            continue
          }

          // 3. Fallback: unallocated row
          const unallocId = await ensureUnallocatedTable(tx, body.venue_id, req.tenantId)
          const [updated] = await tx`
            UPDATE bookings SET table_id = ${unallocId}, combination_id = NULL, updated_at = now()
             WHERE id = ${conflict.id} AND tenant_id = ${req.tenantId} RETURNING *
          `
          displaced.push(updated)
        }
      }

      const [bk] = await tx`
        INSERT INTO bookings
          (venue_id, table_id, combination_id, tenant_id,
           starts_at, ends_at, covers,
           guest_name, guest_email, guest_phone, guest_notes, status)
        VALUES
          (${body.venue_id}, ${tableId}, ${combinationId ?? null}, ${req.tenantId},
           ${startsAt.toISOString()}, ${endsAt.toISOString()}, ${body.covers},
           ${body.guest_name}, ${body.guest_email ?? null},
           ${body.guest_phone ?? null}, ${body.guest_notes ?? null},
           ${initialStatus}::booking_status)
        RETURNING *
      `
      return { bk, displaced }
    })

    // Auto-upsert customer record (fire-and-forget — never block the response)
    withTenant(req.tenantId, async tx => {
      const customerId = await upsertCustomer(tx, req.tenantId, {
        name:  body.guest_name,
        email: body.guest_email,
        phone: body.guest_phone,
      })
      if (customerId) {
        await tx`UPDATE bookings SET customer_id = ${customerId} WHERE id = ${booking.id}`
      }
    }).catch(e => req.log.warn({ err: e }, 'customer upsert failed — booking created without customer link'))

    // Fire-and-forget — never block the response
    notificationQueue.add('booking_email', {
      bookingId: booking.id, tenantId: req.tenantId,
      venueId: booking.venue_id, type: 'confirmation',
      guestEmail: booking.guest_email,
    }).catch(e => req.log.warn({ err: e }, 'notification queue unavailable — booking created but confirmation email skipped'))
    scheduleReminder(req.tenantId, booking).catch(() => {})
    broadcastBooking('booking.created', booking)
    for (const d of displacedBookings) broadcastBooking('booking.updated', d)
    return reply.code(201).send(booking)
  })

  // ── GET /bookings ─────────────────────────────────────────
  // Admin timeline query — filter by venue + date + status. The date is the
  // venue's day: bookings that start from 00:00 to 24:00 on its own clock
  // (venues.timezone), so a 00:30 London booking is on the next London day.
  app.get('/', { preHandler: PERM.view }, async (req) => {
    const q = ListQuery.parse(req.query)

    return withTenant(req.tenantId, tx => tx`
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
      LEFT JOIN payments p              ON p.booking_id = b.id
      LEFT JOIN table_combinations tc   ON tc.id = b.combination_id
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
  app.get('/:id', { preHandler: PERM.view }, async (req) => {
    const [booking] = await withTenant(req.tenantId, tx => tx`
      SELECT b.*, t.label AS table_label, v.name AS venue_name,
             v.timezone AS venue_timezone
        FROM bookings b
        JOIN tables t ON t.id = b.table_id
        JOIN venues v ON v.id = b.venue_id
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
  // Admin drag-and-drop reschedule from the timeline.
  app.patch('/:id/move', { preHandler: PERM.manage}, async (req) => {
    const { table_id, starts_at } = z.object({
      table_id:  z.string().uuid(),
      starts_at: z.string().datetime(),
    }).parse(req.body)

    const updated = await withTenant(req.tenantId, async tx => {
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
      // if the end time was manually extended via the resize handle).
      const originalDurationMs = new Date(booking.ends_at).getTime() - new Date(booking.starts_at).getTime()
      const newStart = new Date(starts_at)
      const newEnd   = new Date(newStart.getTime() + originalDurationMs)

      await assertAllocationFree(tx, {
        tableId: table_id,
        startsAt: newStart,
        endsAt: newEnd,
        excludeBookingId: req.params.id,
        lock: true,
      })

      const [row] = await tx`
        UPDATE bookings
           SET table_id   = ${table_id},
               starts_at  = ${newStart.toISOString()},
               ends_at    = ${newEnd.toISOString()},
               updated_at = now()
         WHERE id        = ${req.params.id}
           AND tenant_id = ${req.tenantId}
        RETURNING *
      `
      return row
    })
    broadcastBooking('booking.updated', updated)
    return updated
  })

  // ── PATCH /bookings/:id/guest ────────────────────────────
  // Edit guest name, email, phone, covers.
  app.patch('/:id/guest', { preHandler: PERM.manage}, async (req) => {
    const body = z.object({
      guest_name:  z.string().min(1).max(200).optional(),
      guest_email: GuestEmail,
      guest_phone: z.string().max(30).nullable().optional(),
      covers:      z.coerce.number().int().min(1).optional(),
    }).parse(req.body)
    const fields = Object.keys(body)
    if (!fields.length) throw httpError(400, 'No fields to update')

    const [booking] = await withTenant(req.tenantId, tx => tx`
      UPDATE bookings SET ${tx(body, ...fields)}, updated_at = now()
       WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}
      RETURNING *
    `)
    if (!booking) throw httpError(404, 'Booking not found')
    broadcastBooking('booking.updated', booking)
    return booking
  })

  // ── PATCH /bookings/:id/duration ──────────────────────────
  // Admin override: change ends_at (resize from timeline or drawer).
  app.patch('/:id/duration', { preHandler: PERM.manage}, async (req) => {
    const { ends_at } = z.object({ ends_at: z.string().datetime() }).parse(req.body)

    const booking = await withTenant(req.tenantId, async tx => {
      const [b] = await tx`
        SELECT starts_at, table_id, combination_id FROM bookings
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
      return row
    })
    broadcastBooking('booking.updated', booking)
    return booking
  })

  // ── PATCH /bookings/:id/tables ────────────────────────────
  // Admin override: reassign to a different table or combination.
  // Accepts:
  //   { table_id }              — single table
  //   { combination_id }        — pre-configured combination
  //   { table_ids: [id, id…] }  — ad-hoc multi-table: finds matching combo or auto-creates one
  app.patch('/:id/tables', { preHandler: PERM.manage}, async (req) => {
    const body = z.object({
      table_id:       z.string().uuid().optional(),
      combination_id: z.string().uuid().nullable().optional(),
      table_ids:      z.array(z.string().uuid()).min(1).optional(),
    }).refine(
      d => d.table_id || d.combination_id || (d.table_ids && d.table_ids.length > 0),
      'Provide table_id, combination_id, or table_ids'
    ).parse(req.body)

    const booking = await withTenant(req.tenantId, async tx => {
      let tableId = body.table_id ?? null
      let comboId = body.combination_id ?? null

      // ── Multi-table ad-hoc path ───────────────────────────
      if (body.table_ids && body.table_ids.length > 0) {
        if (body.table_ids.length === 1) {
          // Single item in the array — treat as a plain table assignment
          tableId = body.table_ids[0]
          comboId = null
        } else {
          // Multiple tables: find or create a matching combination
          const sorted = [...new Set(body.table_ids)].sort()

          // Verify all tables belong to this tenant
          const owned = await tx`
            SELECT id FROM tables
             WHERE id = ANY(${sorted}::uuid[]) AND tenant_id = ${req.tenantId}
          `
          if (owned.length !== sorted.length) throw httpError(404, 'One or more tables not found')

          // Look for existing combination with exactly this member set
          const [existing] = await tx`
            SELECT c.id FROM table_combinations c
             WHERE c.tenant_id = ${req.tenantId}
               AND c.is_active = true
               AND (SELECT COUNT(*) FROM table_combination_members m
                     WHERE m.combination_id = c.id) = ${sorted.length}
               AND (SELECT COUNT(*) FROM table_combination_members m
                     WHERE m.combination_id = c.id
                       AND m.table_id = ANY(${sorted}::uuid[])) = ${sorted.length}
             LIMIT 1
          `

          if (existing) {
            comboId = existing.id
          } else {
            // Auto-create an ad-hoc combination under the booking's venue
            const tableRows = await tx`
              SELECT id, label, min_covers, max_covers, sort_order
                FROM tables
               WHERE id = ANY(${sorted}::uuid[]) AND tenant_id = ${req.tenantId}
               ORDER BY sort_order, label
            `
            const [bk] = await tx`SELECT venue_id FROM bookings WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}`
            if (!bk) throw httpError(404, 'Booking not found')

            const name       = tableRows.map(t => t.label).join(' + ')
            const maxCovers  = tableRows.reduce((s, t) => s + Number(t.max_covers), 0)
            // min = total capacity minus 1: the combo is only appropriate when
            // the party is too large for any single member table alone.
            const minCovers  = Math.max(1, maxCovers - 1)

            const [newCombo] = await tx`
              INSERT INTO table_combinations (venue_id, tenant_id, name, min_covers, max_covers)
              VALUES (${bk.venue_id}, ${req.tenantId}, ${name}, ${minCovers}, ${maxCovers})
              RETURNING id
            `
            // Insert members in DB sort order
            for (const t of tableRows) {
              await tx`INSERT INTO table_combination_members (combination_id, table_id) VALUES (${newCombo.id}, ${t.id})`
            }
            comboId = newCombo.id
          }

          // Use first member table as canonical table_id
          const [first] = await tx`
            SELECT m.table_id FROM table_combination_members m
              JOIN tables t ON t.id = m.table_id
             WHERE m.combination_id = ${comboId}
             ORDER BY t.sort_order, t.label LIMIT 1
          `
          tableId = first.table_id
        }
      }

      // ── combination_id with no table_id ──────────────────
      if (comboId && !tableId) {
        const [first] = await tx`
          SELECT m.table_id FROM table_combination_members m
            JOIN tables t ON t.id = m.table_id
           WHERE m.combination_id = ${comboId}
           ORDER BY t.sort_order, t.label LIMIT 1
        `
        if (!first) throw httpError(404, 'Combination not found')
        tableId = first.table_id
      }

      const [current] = await tx`
        SELECT starts_at, ends_at FROM bookings
         WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}
      `
      if (!current) throw httpError(404, 'Booking not found')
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
      return row
    })
    broadcastBooking('booking.updated', booking)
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
  app.patch('/:id/relocate', { preHandler: PERM.manage}, async (req) => {
    const body = z.object({
      target_table_id: z.string().uuid(),
      starts_at:       z.string().datetime().optional(),
      manual_mode:     z.boolean().optional(),
    }).parse(req.body)

    const result = await withTenant(req.tenantId, async tx => {

      // ── 1. Load booking ──────────────────────────────────────
      const [booking] = await tx`
        SELECT b.* FROM bookings b
         WHERE b.id        = ${req.params.id}
           AND b.tenant_id = ${req.tenantId}
           AND b.status NOT IN ('cancelled')
      `
      if (!booking) throw httpError(404, 'Booking not found')

      const durationMs = new Date(booking.ends_at) - new Date(booking.starts_at)
      const newStart   = new Date(body.starts_at ?? booking.starts_at)
      const newEnd     = new Date(newStart.getTime() + durationMs)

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
                 updated_at     = now()
           WHERE id        = ${req.params.id}
             AND tenant_id = ${req.tenantId}
          RETURNING *
        `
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
      }

      // Move the primary booking
      const [moved] = await tx`
        UPDATE bookings
           SET table_id       = ${canonicalTableId},
               combination_id = ${allocationComboId},
               starts_at      = ${newStart.toISOString()},
               ends_at        = ${newEnd.toISOString()},
               updated_at     = now()
         WHERE id        = ${req.params.id}
           AND tenant_id = ${req.tenantId}
        RETURNING *
      `
      return { moved, displaced }
    })

    // Broadcast all changes over WebSocket
    broadcastBooking('booking.updated', result.moved)
    for (const d of result.displaced) broadcastBooking('booking.updated', d)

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
  app.patch('/:id/notes', { preHandler: PERM.manage }, async (req) => {
    const { operator_notes } = z.object({
      operator_notes: z.string().max(2000),
    }).parse(req.body)

    const [booking] = await withTenant(req.tenantId, tx => tx`
      UPDATE bookings
         SET operator_notes = ${operator_notes}, updated_at = now()
       WHERE id = ${req.params.id}
         AND tenant_id = ${req.tenantId}
      RETURNING id, operator_notes, updated_at
    `)
    if (!booking) throw httpError(404, 'Booking not found')
    return booking
  })
}
