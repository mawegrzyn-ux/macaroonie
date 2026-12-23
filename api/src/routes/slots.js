// src/routes/slots.js
// GET /venues/:venueId/slots?date=YYYY-MM-DD&covers=N
//
// The public slot list (no sign-in): the reservations widget's test page and
// the office New booking modal read it. The work is venueSlots(), which the
// staff slot list (GET /api/bookings/slots, routes/bookings.js) calls too
// with { staff: true } for the staff grid (migration 346), and which
// bookingLimits() (services/guestBookingSvc.js) reads the limits from.

import { z } from 'zod'
import { withTenant, withSystem, sql } from '../config/db.js'
import { httpError } from '../middleware/error.js'

const QuerySchema = z.object({
  date:   z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date must be YYYY-MM-DD'),
  covers: z.coerce.number().int().min(1).default(1),
})

/** Minutes a booking keeps its table: the slot's length plus the buffer after it. */
export async function slotWindowMins(tx, venueId, tenantId) {
  const [rules] = await tx`
    SELECT slot_duration_mins, buffer_after_mins
      FROM booking_rules
     WHERE venue_id = ${venueId} AND tenant_id = ${tenantId}
  `
  return (rules?.slot_duration_mins ?? 90) + (rules?.buffer_after_mins ?? 0)
}

/**
 * A venue's slots for a day and party size, inside the venue's tenant's
 * transaction: get_available_slots() with the first free table, else the
 * smallest free combination, for each; `reason` 'no_table' when the sitting
 * has room but no table is free; and the slots past a sitting's doors-close
 * time left out unless the venue allows them.
 * venue: { id, tenant_id, timezone }.
 *
 * staff: the staff grid (migration 346): every slot of an open day, past the
 * book-ahead window and the cutoff, blocked (cap 0) times always listed as
 * 'unavailable', and no doors-close filter (bookingLimits() names those
 * instead). excludeBookingId: an edit's own booking is left out of the covers
 * count and its own tables count as free. excludeHoldId: the same for the
 * staff member's own hold (the office New booking's guest step). The guest
 * callers pass none of them.
 */
export async function venueSlots(tx, venue, date, covers, { staff = false, excludeBookingId = null, excludeHoldId = null } = {}) {
  const windowMins = await slotWindowMins(tx, venue.id, venue.tenant_id)

  const slots = await tx`
    SELECT
      s.slot_time,
      s.available,
      s.available_covers,
      s.reason,
      s.sitting_closes_at,
      s.sitting_doors_close,
      -- First available individual table for these covers at this slot
      (
        SELECT t.id
          FROM tables t
         WHERE t.venue_id       = ${venue.id}
           AND t.tenant_id      = ${venue.tenant_id}
           AND t.is_active      = true
           AND t.is_unallocated = false
           AND t.max_covers >= ${covers}
           AND t.min_covers <= ${covers}
           AND table_is_free(
                 t.id,
                 s.slot_time,
                 s.slot_time + (${windowMins} || ' minutes')::interval,
                 ${excludeBookingId}::uuid, ${excludeHoldId}::uuid, false
               )
         ORDER BY t.sort_order, t.label
         LIMIT 1
      ) AS table_id,
      -- First available combination for these covers at this slot
      (
        SELECT c.id
          FROM table_combinations c
         WHERE c.venue_id  = ${venue.id}
           AND c.tenant_id = ${venue.tenant_id}
           AND c.is_active = true
           AND c.max_covers >= ${covers}
           AND c.min_covers <= ${covers}
           AND combination_is_free(
                 c.id,
                 s.slot_time,
                 s.slot_time + (${windowMins} || ' minutes')::interval,
                 ${excludeBookingId}::uuid, ${excludeHoldId}::uuid, false
               )
         ORDER BY c.max_covers  -- prefer smallest fitting combination
         LIMIT 1
      ) AS combination_id
    FROM get_available_slots(
      ${venue.id}::uuid,
      ${date}::date,
      ${covers}::int,
      ${staff}::boolean,
      ${excludeBookingId}::uuid,
      ${excludeHoldId}::uuid
    ) s
    ORDER BY s.slot_time
  `

  const enriched = slots.map(s => ({
    ...s,
    // Prefer individual table; fall back to combination
    table_id:       s.table_id ?? null,
    combination_id: s.table_id ? null : (s.combination_id ?? null),
    available:      s.available && (s.table_id !== null || s.combination_id !== null),
    reason:         s.available && s.table_id === null && s.combination_id === null
                      ? 'no_table'
                      : s.reason,
  }))

  // Staff pass doors close: bookingLimits() names it from the rows'
  // sitting_doors_close instead.
  if (staff) return enriched

  // ── Doors close: hide slots past per-sitting doors_close_time ─
  // When allow_widget_bookings_after_doors_close = false, each slot is
  // matched to its sitting and filtered against that sitting's doors_close_time.
  const [doorRule] = await tx`
    SELECT allow_widget_bookings_after_doors_close FROM booking_rules
     WHERE venue_id = ${venue.id} AND tenant_id = ${venue.tenant_id}
  `
  if (doorRule?.allow_widget_bookings_after_doors_close ?? false) return enriched

  const dayOfWeek = new Date(date + 'T12:00:00Z').getUTCDay()
  let sittings = []

  // Mirror the same priority chain the PG slot resolver uses:
  // 1. schedule_exceptions  2. date overrides  3. weekly template

  const [exception] = await tx`
    SELECT id, is_closed FROM schedule_exceptions
     WHERE venue_id = ${venue.id} AND tenant_id = ${venue.tenant_id}
       AND ${date}::date BETWEEN date_from AND date_to
     ORDER BY priority DESC, (date_to - date_from) ASC
     LIMIT 1
  `

  if (exception && !exception.is_closed) {
    const [excTemplate] = await tx`
      SELECT id FROM exception_day_templates
       WHERE exception_id = ${exception.id}
         AND tenant_id    = ${venue.tenant_id}
         AND day_of_week  = ${dayOfWeek}
         AND is_open      = true
    `
    if (excTemplate) {
      sittings = await tx`
        SELECT opens_at, closes_at, doors_close_time
          FROM exception_sittings WHERE template_id = ${excTemplate.id} AND tenant_id = ${venue.tenant_id}
      `
    }
  }

  if (sittings.length === 0) {
    const [override] = await tx`
      SELECT id FROM schedule_date_overrides
       WHERE venue_id      = ${venue.id}
         AND tenant_id     = ${venue.tenant_id}
         AND override_date = ${date}::date
         AND is_open       = true
       LIMIT 1
    `
    if (override) {
      sittings = await tx`
        SELECT opens_at, closes_at, doors_close_time
          FROM override_sittings WHERE override_id = ${override.id} AND tenant_id = ${venue.tenant_id}
      `
    }
  }

  if (sittings.length === 0) {
    sittings = await tx`
      SELECT s.opens_at, s.closes_at, s.doors_close_time
        FROM venue_sittings s
        JOIN venue_schedule_templates t ON t.id = s.template_id
       WHERE t.venue_id    = ${venue.id}
         AND t.tenant_id   = ${venue.tenant_id}
         AND t.day_of_week = ${dayOfWeek}
    `
  }

  if (!sittings.some(s => s.doors_close_time)) return enriched

  const hhmm = new Intl.DateTimeFormat('en-GB', {
    timeZone: venue.timezone || 'UTC',
    hour: '2-digit', minute: '2-digit', hour12: false,
  })
  return enriched.filter(slot => {
    const d = slot.slot_time instanceof Date ? slot.slot_time : new Date(slot.slot_time)
    const slotHHMM = hhmm.format(d)

    const sitting = sittings.find(s => {
      const opHHMM = String(s.opens_at).slice(0, 5)
      const clHHMM = String(s.closes_at).slice(0, 5)
      return slotHHMM >= opHHMM && slotHHMM < clHHMM
    })

    if (!sitting?.doors_close_time) return true
    return slotHHMM < String(sitting.doors_close_time).slice(0, 5)
  })
}

export default async function slotsRoutes(app) {

  // ── GET /venues/:venueId/slots ──────────────────────────
  // Public endpoint — no sign-in.
  app.get('/:venueId/slots', async (req) => {
    const { date, covers } = QuerySchema.parse(req.query)
    const { venueId } = req.params

    // Resolve tenant from venue slug or direct venueId.
    // Widget calls pass venue slug; admin calls use UUID directly.
    // Guard UUID comparison in JS first — passing a slug to v.id = $1
    // would throw a PG cast error (22P02) before the OR branch is tried.
    const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
    const isUuid = UUID_RE.test(venueId)

    const [venue] = await withSystem(tx => tx`
      SELECT v.id, v.tenant_id, v.is_active, v.timezone
        FROM venues v
       WHERE ${isUuid ? sql`v.id = ${venueId}::uuid` : sql`v.slug = ${venueId}`}
       LIMIT 1
    `)
    if (!venue) throw httpError(404, 'Venue not found')
    if (!venue.is_active) throw httpError(404, 'Venue not found')

    const slots = await withTenant(venue.tenant_id, tx => venueSlots(tx, venue, date, covers))

    return {
      venue_id:  venue.id,
      date,
      covers,
      timezone:  venue.timezone,
      slots,
    }
  })
}
