// src/ai/tools/staff.js
//
// Booking tools for restaurant staff: the admin assistant panel and the
// staff MCP connector (/mcp/staff/:tenantSlug). Every tool works inside the
// caller's own tenant and checks the caller's Bookings permission (view to
// read, manage to change), the same permission the admin portal uses.
// Making a booking, changing its status, guest details and notes go through
// the admin booking routes in-process (callApi with the caller's own
// login), so the route's role checks and side effects are the admin's.
// Reads are direct SQL with an explicit tenant filter. Moving a booking to
// another date / time / party size uses services/guestBookingSvc.js (the
// same rules as the guest manage page, without the booking cutoff).
//
// override_limits (create_booking, change_booking): staff can book past any
// of the venue's guest limits (party size, covers, booking times, blocked
// times, cutoff, booking window: bookingLimits(), BK2 R3), the way the
// staff screens can. Without it the tool refuses and says which limits are
// in the way, so the assistant asks first; with it the Confirm card lists
// them. A time with a free table goes in through the staff hold; one with
// none goes through POST /bookings/admin-override ({ date, time }) on the
// best free table that fits, or the Unallocated row if none does. A table in
// use is never taken (no free table and no limit passed: refused).
//
// A table the person names (create_booking `tables`), or none yet
// (`no_table`), goes in through admin-override too, checked against who has it
// (tableFloor.js) and again by the route (only_if_free). Which tables are free,
// a walk-in, a longer stay and a move to another table are tables.js. A venue
// that takes deposits is booked like any other: a booking staff make takes
// none, and the card says what a guest online would pay.

import { asSystem } from '../../config/venueLimit.js'
import { z } from 'zod'
import { sql, withTenant, tenantSql } from '../../config/db.js'
import { ToolError, callApi, audit, requireStaffPermission, isStaff } from '../context.js'
import { loadBookingById, rescheduleBooking } from '../../services/guestBookingSvc.js'
import { allocateBestFit } from '../../services/occupancySvc.js'
import { depositAt, loadDepositRule, money } from '../../services/depositSvc.js'
import { zonedInstant } from '../../../../shared/localInfo.js'
import { tableClashes } from '../../../../shared/bookingTables.js'
import { canEmailGuest, isNewEmail } from '../../../../shared/bookingEmail.js'
import {
  DateStr, TimeStr, StaffPartySize, localParts, longDate, whenText, staffReference, refParts,
  venueRules, nearestTimes, asTool, surnameOf, remember,
} from './util.js'
import { loadFloor, placeFor } from './tableFloor.js'

const STATUSES = ['unconfirmed', 'confirmed', 'reconfirmed', 'arrived', 'seated', 'checked_out', 'cancelled', 'no_show']
const STATUS_LABELS = {
  unconfirmed: 'Unconfirmed', confirmed: 'Confirmed', reconfirmed: 'Re-confirmed', arrived: 'Arrived',
  seated: 'Seated', checked_out: 'Left', cancelled: 'Cancelled', no_show: 'No show',
}
export const BookingRef = z.string().min(6).max(40).describe('booking_id, or its reference: 8 characters, or as in the guest\'s email (CO-A3F2)')

/** An active venue of this tenant (shared with the H&S tools). */
export async function staffVenue(ctx, venueId) {
  const [v] = await tenantSql(ctx.tenantId)`
    SELECT id, tenant_id, name, timezone FROM venues
     WHERE id = ${venueId} AND tenant_id = ${ctx.tenantId} AND is_active = true
  `
  if (!v) throw new ToolError('Venue not found. Use list_venues.', 404)
  return remember(ctx, v)
}

/** The SQL of refParts() on bookings b and venues v. */
const referenceSql = r => (r.eight ? sql`(upper(b.reference) = ${r.eight} OR upper(left(b.id::text, 8)) = ${r.eight})`
  : sql`(upper(left(b.id::text, 4)) = ${r.four} AND upper(left(v.name, 2)) = ${r.venue})`)

/** Booking by id or by any reference it goes by (util.js staffReference()), in this tenant only. */
export async function staffBooking(ctx, idOrRef) {
  const key = String(idOrRef || '').trim().replace(/^#/, '')
  const isId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key)
  const ref = refParts(key)
  if (!isId && !ref) throw new ToolError('Give a booking_id or a reference: 8 characters, or the one in the guest\'s email (CO-A3F2).', 422)
  const rows = await tenantSql(ctx.tenantId)`
    SELECT b.id FROM bookings b JOIN venues v ON v.id = b.venue_id AND v.tenant_id = b.tenant_id
     WHERE b.tenant_id = ${ctx.tenantId}
       AND ${isId ? sql`b.id = ${key}::uuid` : referenceSql(ref)}
     LIMIT 2
  `
  if (!rows.length) throw new ToolError('Booking not found.', 404)
  if (rows.length > 1) throw new ToolError('More than one booking has that reference. Use find_bookings and the booking_id.', 409)
  const booking = await asSystem('a booking just found with the person\'s own venues', () => loadBookingById(rows[0].id))
  if (!booking || booking.t_tenant_id !== ctx.tenantId) throw new ToolError('Booking not found.', 404)
  return booking
}

/** What staff see of a booking. */
export function staffView(b) {
  const tz = b.venue_timezone || b.timezone
  const start = localParts(b.starts_at, tz)
  const end = localParts(b.ends_at, tz)
  return {
    booking_id:  b.id,
    reference:   staffReference(b),
    venue:       b.venue_name,
    date:        start.date,
    time:        start.time,
    ends:        end.time,
    party_size:  b.covers,
    status:      b.status,
    guest_name:  b.guest_name,
    guest_email: b.guest_email || null,
    guest_phone: b.guest_phone || null,
    table:       b.combination_name || (b.table_is_unallocated ? 'No table yet' : (b.table_label || null)),
    guest_notes: b.guest_notes || null,
    staff_notes: b.operator_notes || null,
    ...(b.source ? { made_by: b.source.replace('_', ' ') } : {}),
  }
}

export const bookingRows = (ctx, where, limit) => tenantSql(ctx.tenantId)`
  SELECT b.*, v.name AS venue_name, v.timezone AS venue_timezone,
         t.label AS table_label, t.is_unallocated AS table_is_unallocated, tc.name AS combination_name,
         (SELECT json_agg(m.table_id) FROM table_combination_members m WHERE m.combination_id = b.combination_id) AS member_table_ids
    FROM bookings b
    JOIN venues v ON v.id = b.venue_id
    LEFT JOIN tables t ON t.id = b.table_id
    LEFT JOIN table_combinations tc ON tc.id = b.combination_id
   WHERE b.tenant_id = ${ctx.tenantId} AND ${where}
   ORDER BY b.starts_at
   LIMIT ${limit}
`

/** The staff grid for a day and party size (GET /api/bookings/slots): every
 *  time of the day with its free place (table_id / combination_id) and the
 *  guest limits it goes past (`limits`), each with `local` (HH:MM). */
async function staffSlots(ctx, venue, date, partySize) {
  const res = await callApi(ctx, 'GET', `/api/bookings/slots?venue_id=${venue.id}&date=${date}&covers=${partySize}&moves=false`)
  return (res?.slots || []).map(s => ({ ...s, local: localParts(s.slot_time, venue.timezone).time }))
}

const hasPlace = s => !!(s.table_id || s.combination_id)

/** Free times: a free table or combination and no guest limit passed. */
async function bookableSlots(ctx, venue, date, partySize) {
  return (await staffSlots(ctx, venue, date, partySize)).filter(s => hasPlace(s) && !(s.limits || []).length)
}

export const people = n => n + (n === 1 ? ' person' : ' people')

export const OVERRIDE_HINT = ' If the staff member wants it anyway, call the tool again with override_limits: true' +
  ' (they see the limits on the Confirm card).'

/**
 * How a new booking would go in. `limits` are the guest limits it goes past
 * (GET /api/bookings/limits, as text; [] = none). A free table or
 * combination at the time: { slot, limits, table } (the staff hold, then
 * confirm; table is the slot's table or combination by name). None, and
 * limits passed: { limits, date, time, tableIds, table }, booked through
 * admin-override on the best free fit (empty tableIds and no table = the
 * Unallocated row). None and no limit passed: refused with the nearest free
 * times (a table in use is never taken). Tables the person named, or none yet:
 * the second shape too, with `chosen` and the picker's `lines` (a join the
 * venue doesn't have yet, a party the table doesn't usually seat).
 */
async function newBookingPlan(ctx, venue, rules, { date, time, party_size, tables, no_table }) {
  if (tables?.length && no_table) throw new ToolError('Give the tables or no_table, not both.', 422)
  const lim = await callApi(ctx, 'GET', `/api/bookings/limits?venue_id=${venue.id}&date=${date}&time=${time}&covers=${party_size}`)
  const limits = (lim?.limits || []).map(l => l.text)
  if (no_table) return { limits, lines: [], chosen: true, date, time, tableIds: [], table: null }
  if (tables?.length) {
    const start = zonedInstant(date, time, venue.timezone || 'UTC')
    const end = new Date(start.getTime() + rules.slot_duration_mins * 60_000)
    const place = placeFor(await loadFloor(ctx, venue, date), venue, { names: tables, covers: party_size, start, end })
    return { limits, lines: place.lines, chosen: true, date, time, tableIds: place.ids, table: place.name }
  }
  const rows = await staffSlots(ctx, venue, date, party_size)
  const row = rows.find(s => s.local === time)
  if (row && hasPlace(row)) {
    // The place the hold takes, by name, for the card's table line.
    const [place] = await withTenant(ctx.tenantId, tx => row.table_id
      ? tx`SELECT label FROM tables WHERE id = ${row.table_id} AND tenant_id = ${ctx.tenantId}`
      : tx`SELECT name AS label FROM table_combinations WHERE id = ${row.combination_id} AND tenant_id = ${ctx.tenantId}`)
    return { slot: row, limits, table: place?.label ?? null }
  }

  if (!limits.length) {
    const free = rows.filter(s => hasPlace(s) && !(s.limits || []).length).map(s => s.local)
    throw new ToolError(time + ' has no free table for ' + party_size + '. ' +
      (free.length ? 'Nearest free times: ' + nearestTimes(free, time).join(', ') + '. ' : '') +
      'To book it anyway, use the timeline.', 409)
  }

  const startsAt = row ? new Date(row.slot_time) : zonedInstant(date, time, venue.timezone || 'UTC')
  const windowEnd = new Date(startsAt.getTime() + (rules.slot_duration_mins + rules.buffer_after_mins) * 60_000)
  const fit = await withTenant(ctx.tenantId, async tx => {
    const alloc = await allocateBestFit(tx, {
      venueId: venue.id, covers: party_size, startsAt, windowEnd, ignoreMinCovers: true,
    })
    if (!alloc) return { tableIds: [], table: null }
    if (!alloc.combinationId) return { tableIds: [alloc.tableId], table: alloc.label }
    const members = await tx`
      SELECT m.table_id FROM table_combination_members m
        JOIN table_combinations c ON c.id = m.combination_id
       WHERE m.combination_id = ${alloc.combinationId} AND c.tenant_id = ${ctx.tenantId}
    `
    return { tableIds: members.map(m => m.table_id), table: alloc.label }
  })
  return { limits, date, time, ...fit }
}

/** "Over the usual limits" card lines for a plan: the slot's place (held),
 *  admin-override's best fit, or the Unallocated row. */
const tableLine = plan => plan.table
  ? 'Table: ' + plan.table
  : plan.chosen ? 'No table yet: give it one later'
    : 'No free table fits: it goes on the No table yet row to seat on the timeline'

/**
 * What a venue that takes deposits means for a booking staff make: no deposit
 * is taken, and a guest booking it online would pay this. Null when they
 * wouldn't be asked for anything.
 */
async function depositLine(ctx, venue, { date, time, party_size }) {
  const rule = await withTenant(ctx.tenantId, tx => loadDepositRule(tx, ctx.tenantId, venue.id))
  const pence = rule ? depositAt(rule, party_size, zonedInstant(date, time, venue.timezone || 'UTC'), venue.timezone) : 0
  if (!pence) return null
  return 'No deposit is taken: online they would ' + (rule.collect === 'card_hold' ? 'leave a card for ' : 'pay ') +
    money(pence, rule.currency) + '. To ask for it, open the booking and press Ask for a deposit'
}

/** Whether the guest hears about a change, for its card: [] when they can't be emailed anyway. */
export const emailLine = (b, tell, startsAt = b.starts_at) => (canEmailGuest(b, { startsAt })
  ? [tell ? 'The guest is emailed the new details' : 'The guest is not emailed'] : [])

/** Free times on a day, for a failed move. */
async function freeTimesNote(ctx, venue, date, partySize, time) {
  const times = (await bookableSlots(ctx, venue, date, partySize).catch(() => [])).map(s => s.local)
  const near = time ? nearestTimes(times, time) : times.slice(0, 8)
  return near.length ? 'Free times that day: ' + near.join(', ') + '. ' : ''
}

/** What a move would need: the limits it goes past ([] = none) and where it
 *  would sit. Runs the real move as a dry run, so the card matches. */
async function moveCheck(ctx, b, { date, time, party_size }) {
  return asTool(() => rescheduleBooking(b, { date, time, covers: party_size }, { staff: true, overrideLimits: true, dryRun: true }))
}

/** A booking's notes with a line added: the staff's, or the guest's own (each to its route's length). */
function withNote(b, note, guests) {
  const now = guests ? b.guest_notes : b.operator_notes
  const next = (now ? now + '\n' : '') + note
  const max = guests ? 1000 : 2000
  if (next.length > max) throw new ToolError('The ' + (guests ? 'guest\'s' : 'staff') + ' notes would be over ' + max + ' characters. Edit them in the booking instead.', 422)
  return next
}


// What Pepper is told about this file's tools, gathered by tools/index.js:
// the place in the list (order, then the file name), the areas the tools
// belong to, and the file's lines in the system prompt (prompts.js).
export { staffTools as tools }
export const order = 10
export const sections = {
  bookings: { label: 'Table bookings', modules: ['bookings'] },
}
// The file's line(s) in the list of what Pepper can do.
export const promptLines = [
  'Table bookings: find_bookings, day_overview, check_availability, create_booking, change_booking, booking ' +
    'status, guest details and staff notes.',
]
// How to use them: a paragraph each, after the list.
export const promptNotes = [
  'Booking limits: staff can book past any of the venue\'s guest limits (party size, covers, booking times, ' +
    'blocked times, cutoff, booking window), once the staff member agrees. create_booking and change_booking refuse ' +
    'first and say which limits are in the way: tell the staff member; only if they still want it, call again with ' +
    'override_limits: true (the Confirm card lists the limits). check_availability lists free times and, under ' +
    'past_limits, times with a free table that go past a limit. A booking past the limits with no free table goes on ' +
    'the No table yet row to be given one later. A table in use is never taken.',
]

export const staffTools = [
  {
    name: 'list_venues',
    title: 'List venues',
    activity: 'Looked up venues',
    core: true,
    open: true,
    description: 'The restaurant\'s venues (locations) with their venue_id and today\'s date at each. One marked training is for training staff: its figures are left out of reports and totals of every venue, so name it to get them.',
    input: z.object({}),
    readOnly: true,
    async run(ctx) {
      // Every area needs the venues, not only bookings: any staff member.
      if (!isStaff(ctx)) throw new ToolError('Not available here', 403)
      const rows = await tenantSql(ctx.tenantId)`
        SELECT id, name, timezone, is_training FROM venues
         WHERE tenant_id = ${ctx.tenantId} AND is_active = true ORDER BY name
      `
      return {
        venues: rows.map(v => {
          const now = localParts(new Date(), v.timezone)
          return { venue_id: v.id, name: v.name, today: now.date + ' (' + now.weekday + ')', time_now: now.time, ...(v.is_training ? { training: true } : {}) }
        }),
      }
    },
  },

  {
    name: 'find_bookings',
    title: 'Find bookings',
    activity: 'Searched bookings',
    core: true,
    description:
      'Search bookings by date, guest name, email, phone or reference. Without a date it looks from today on ' +
      '(set include_past to search older ones). Dates are the venue\'s local dates.',
    input: z.object({
      venue_id:     z.string().uuid().optional(),
      date:         DateStr.optional(),
      search:       z.string().max(100).optional().describe('Part of the guest\'s name, email or phone, or a reference'),
      status:       z.enum(STATUSES).optional(),
      include_past: z.boolean().optional(),
      limit:        z.number().int().min(1).max(50).optional(),
    }),
    readOnly: true,
    async run(ctx, { venue_id, date, search, status, include_past, limit = 20 }) {
      await requireStaffPermission(ctx, 'bookings', 'view')
      const q = (search || '').trim().toLowerCase()
      const like = '%' + q + '%'
      const conds = [sql`true`]
      if (venue_id) conds.push(sql`b.venue_id = ${venue_id}`)
      if (date) conds.push(sql`(b.starts_at AT TIME ZONE v.timezone)::date = ${date}::date`)
      else if (!include_past) conds.push(sql`b.starts_at >= date_trunc('day', now() AT TIME ZONE v.timezone) AT TIME ZONE v.timezone`)
      if (status) conds.push(sql`b.status = ${status}::booking_status`)
      if (q) {
        conds.push(sql`(lower(b.guest_name) LIKE ${like}
                    OR lower(COALESCE(b.guest_email, '')) LIKE ${like}
                    OR replace(COALESCE(b.guest_phone, ''), ' ', '') LIKE ${'%' + q.replace(/\s+/g, '') + '%'}
                    OR ${refParts(q) ? referenceSql(refParts(q)) : sql`false`})`)
      }
      const where = conds.reduce((acc, c) => sql`${acc} AND ${c}`)
      const rows = await bookingRows(ctx, where, limit)
      return {
        count: rows.length,
        bookings: rows.map(staffView),
        ...(rows.length === limit ? { note: 'Showing the first ' + limit + '. Narrow the search for more.' } : {}),
      }
    },
  },

  {
    name: 'get_booking',
    title: 'Booking details',
    activity: 'Looked up the booking',
    description: 'Full details of one booking.',
    input: z.object({ booking: BookingRef }),
    readOnly: true,
    async run(ctx, { booking }) {
      await requireStaffPermission(ctx, 'bookings', 'view')
      const b = await staffBooking(ctx, booking)
      const [row] = await bookingRows(ctx, sql`b.id = ${b.id}`, 1)
      return staffView(row)
    },
  },

  {
    name: 'day_overview',
    title: 'Day overview',
    activity: 'Looked at the day',
    core: true,
    description: 'A venue\'s day (default today): bookings, covers, a count per status and per hour, the list of bookings with when each ends, and any two on one table at once (double_booked).',
    input: z.object({ venue_id: z.string().uuid(), date: DateStr.optional() }),
    readOnly: true,
    async run(ctx, { venue_id, date: asked }) {
      await requireStaffPermission(ctx, 'bookings', 'view')
      const venue = await staffVenue(ctx, venue_id)
      const date = asked || localParts(new Date(), venue.timezone).date
      const rows = await bookingRows(ctx,
        sql`b.venue_id = ${venue.id} AND (b.starts_at AT TIME ZONE v.timezone)::date = ${date}::date`, 300)
      const active = rows.filter(r => r.status !== 'cancelled' && r.status !== 'no_show')
      const byStatus = {}
      for (const r of rows) byStatus[r.status] = (byStatus[r.status] || 0) + 1
      const byHour = {}
      for (const r of active) {
        const h = localParts(r.starts_at, venue.timezone).time.slice(0, 2) + ':00'
        byHour[h] = byHour[h] || { bookings: 0, covers: 0 }
        byHour[h].bookings += 1
        byHour[h].covers += r.covers
      }
      // Two parties on one table at once, as the Timeline marks them.
      const seated = rows.filter(r => !r.table_is_unallocated)
      const clashes = tableClashes(seated)
      const byId = new Map(seated.map(r => [r.id, r]))
      const both = new Set()
      const double = []
      for (const [id, other] of clashes) {
        const key = [id, other.id].sort().join()
        if (both.has(key)) continue
        both.add(key)
        double.push([byId.get(id), other].map(r => { const v = staffView(r); return v.guest_name + ' (' + v.time + ' to ' + v.ends + ', ' + v.table + ')' }).join(' and '))
      }
      return {
        venue: venue.name,
        date, day: longDate(date),
        bookings: active.length,
        covers: active.reduce((s, r) => s + r.covers, 0),
        by_status: byStatus,
        by_hour: byHour,
        ...(double.length ? { double_booked: double } : {}),
        list: rows.slice(0, 100).map(r => {
          const v = staffView(r)
          return { reference: v.reference, booking_id: v.booking_id, time: v.time, ends: v.ends, guest_name: v.guest_name, party_size: v.party_size, table: v.table, status: v.status }
        }),
      }
    },
  },

  {
    name: 'check_availability',
    title: 'Check availability',
    activity: 'Checked availability',
    core: true,
    description:
      'Times with a free table at a venue on a date for a party size (restaurant local times), inside the venue\'s ' +
      'guest limits; past_limits lists times with a free table that go past a limit (party size, covers, booking ' +
      'times, blocked times, cutoff, booking window), with the limits, which can be booked with override_limits.',
    input: z.object({
      venue_id:   z.string().uuid(),
      date:       DateStr,
      party_size: StaffPartySize,
      time:       TimeStr.optional(),
    }),
    readOnly: true,
    async run(ctx, { venue_id, date, party_size, time }) {
      await requireStaffPermission(ctx, 'bookings', 'view')
      const venue = await staffVenue(ctx, venue_id)
      const rules = await venueRules(venue)
      const base = { venue: venue.name, date, day: longDate(date), party_size }
      if (party_size < rules.min_covers || party_size > rules.max_covers) {
        base.usual_party_sizes = rules.min_covers + ' to ' + rules.max_covers
      }
      const rows = await staffSlots(ctx, venue, date, party_size)
      const times = rows.filter(s => hasPlace(s) && !(s.limits || []).length).map(s => s.local)
      // Times still ahead with a free table that go past a limit (a time that
      // has started is left out: on today they would fill the list).
      const now = Date.now()
      const past = rows
        .filter(s => hasPlace(s) && (s.limits || []).length && new Date(s.slot_time).getTime() > now)
        .slice(0, 12)
        .map(s => ({ time: s.local, limits: s.limits.map(l => l.text) }))
      const extra = past.length
        ? { past_limits: past, past_limits_note: 'These have a free table but go past the venue\'s guest limits: they can be booked with override_limits once the staff member agrees.' }
        : {}
      if (time) {
        const ok = times.includes(time)
        return { ...base, time, available: ok, ...(ok ? {} : { nearest_free_times: nearestTimes(times, time) }), ...extra }
      }
      return { ...base, available_times: times, ...(times.length ? {} : { message: 'Nothing free inside the usual limits for that party size.' }), ...extra }
    },
  },

  {
    name: 'create_booking',
    class: 'consequential',
    title: 'Make a booking',
    description:
      'Books a table at a free time (check_availability first). The app picks the table, or name one: tables takes one, or ' +
      'several to join (free_tables says which are free); no_table: true leaves it with no table yet. Email and phone are optional. ' +
      'Read the details back and only call this once the staff member has agreed them. ' +
      'If the booking goes past any of the venue\'s guest limits (party size, covers, booking times, blocked times, ' +
      'cutoff, booking window), it refuses and says which: tell the staff member, and only if they still want it ' +
      'set override_limits: true.',
    input: z.object({
      venue_id:    z.string().uuid(),
      date:        DateStr,
      time:        TimeStr,
      party_size:  StaffPartySize,
      guest_name:  z.string().min(1).max(200),
      guest_email: z.string().email().optional(),
      guest_phone: z.string().max(30).optional(),
      notes:       z.string().max(1000).optional().describe('Notes from the guest (allergies, occasion)'),
      status:      z.enum(['unconfirmed', 'confirmed', 'reconfirmed']).optional(),
      tables:      z.array(z.string().trim().min(1).max(80)).min(1).max(12).optional()
        .describe('The table the staff member asked for, by name ("T7"), or several to join. Leave out to let the app pick.'),
      no_table:    z.boolean().optional().describe('Book it with no table yet, to be given one later'),
      override_limits: z.boolean().optional()
        .describe('Book past any of the venue\'s guest limits (party size, covers, booking times, blocked times, cutoff, booking window). Only when the staff member has asked for it.'),
    }),
    confirm: true,
    // Changed in place on the card (step 4b): checked again before it books.
    editable: { time: { label: 'Time', kind: 'time' }, party_size: { label: 'Party size', kind: 'number' }, notes: { label: 'Notes', kind: 'note' } },
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'bookings', 'manage')
      const venue = await staffVenue(ctx, input.venue_id)
      const rules = await venueRules(venue)
      const plan = await newBookingPlan(ctx, venue, rules, input)
      if (plan.limits.length && !input.override_limits) throw new ToolError(plan.limits.join('. ') + '.' + OVERRIDE_HINT, 409)
      const warnings = [...plan.limits, ...(plan.lines || [])]
      const over = warnings.length > 0
      const deposit = await depositLine(ctx, venue, input)
      return {
        title: over ? 'Book past the usual limits?' : 'Make this booking?',
        lines: [
          venue.name,
          longDate(input.date) + ' at ' + input.time,
          people(input.party_size),
          input.guest_name + [input.guest_email, input.guest_phone].filter(Boolean).map(s => ', ' + s).join(''),
          ...(input.notes ? ['Notes: ' + input.notes] : []),
          ...(input.status ? ['Status: ' + STATUS_LABELS[input.status]] : []),
          tableLine(plan),
          ...(deposit ? [deposit] : []),
        ],
        ...(over ? { warningTitle: 'Past the usual limits', warnings } : {}),
        confirmLabel: over ? 'Book anyway' : 'Make booking',
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'bookings', 'manage')
      const venue = await staffVenue(ctx, input.venue_id)
      const rules = await venueRules(venue)
      const audited = { ...input }
      try {
        const plan = await newBookingPlan(ctx, venue, rules, input)
        if (plan.limits.length && !input.override_limits) throw new ToolError(plan.limits.join('. ') + '.' + OVERRIDE_HINT, 409)

        let bk
        if (plan.slot) {
          const hold = await callApi(ctx, 'POST', '/api/bookings/holds', {
            body: {
              venue_id:  venue.id,
              ...(plan.slot.table_id ? { table_id: plan.slot.table_id } : { combination_id: plan.slot.combination_id }),
              starts_at: new Date(plan.slot.slot_time).toISOString(),
              covers:    input.party_size,
              guest_name:  input.guest_name,
              guest_email: input.guest_email ?? null,
              guest_phone: input.guest_phone ?? null,
            },
          })
          bk = await callApi(ctx, 'POST', '/api/bookings', {
            body: {
              hold_id: hold.id,
              guest_phone: input.guest_phone ?? null,
              guest_notes: input.notes ?? null,
              ...(input.status ? { status: input.status } : {}),
            },
          })
        } else {
          // A table they named, or past the usual limits: straight in, like the
          // timeline's manual allocation, but never on a table someone has.
          bk = await callApi(ctx, 'POST', '/api/bookings/admin-override', {
            body: {
              venue_id:    venue.id,
              date:        plan.date,
              time:        plan.time,
              covers:      input.party_size,
              table_ids:   plan.tableIds,
              only_if_free: true,
              guest_name:  input.guest_name,
              guest_email: input.guest_email ?? null,
              guest_phone: input.guest_phone ?? null,
              guest_notes: input.notes ?? null,
              ...(input.status ? { status: input.status } : {}),
            },
          })
        }
        await tenantSql(ctx.tenantId)`UPDATE bookings SET source = ${ctx.channel} WHERE id = ${bk.id} AND tenant_id = ${ctx.tenantId}`
        const [row] = await bookingRows(ctx, sql`b.id = ${bk.id}`, 1)
        const view = staffView(row)
        const result = plan.limits.length ? { ...view, overridden_limits: plan.limits } : view
        await audit(ctx, { tool: 'create_booking', input: audited, ok: true, result, bookingId: bk.id })
        const deposit = await depositLine(ctx, venue, input)
        const message = 'Booked' + (plan.limits.length ? ' past the usual limits' : '') + '. Reference ' + view.reference + '.' +
          (plan.tableIds && !plan.tableIds.length ? ' It has no table yet: give it one with move_to_table or on the timeline.' : '') +
          (deposit ? ' ' + deposit + '.' : '')
        return { ...result, message }
      } catch (err) {
        await audit(ctx, { tool: 'create_booking', input: audited, ok: false, result: { error: err.message } })
        throw err
      }
    },
  },

  {
    name: 'change_booking',
    class: 'consequential',
    title: 'Move a booking',
    description:
      'Moves a booking to another date, time or party size (give only what changes). It needs a free table; keeps ' +
      'the table when it can, and the card says which one it gets (another table, or a different length, is move_to_table and ' +
      'change_booking_length). The guest is emailed the new details unless email_guest is false. If the change goes past any of the venue\'s ' +
      'guest limits (party size, covers, booking times, blocked times, cutoff, booking window), it refuses and says ' +
      'which: tell the staff member, and only if they still want it set override_limits: true.',
    input: z.object({
      booking:    BookingRef,
      date:       DateStr.optional(),
      time:       TimeStr.optional(),
      party_size: StaffPartySize.optional(),
      email_guest: z.boolean().optional().describe('false: the guest is not emailed the new details (they were told, or are on the phone)'),
      override_limits: z.boolean().optional()
        .describe('Move it past any of the venue\'s guest limits (party size, covers, booking times, blocked times, cutoff, booking window). Only when the staff member has asked for it.'),
    }),
    confirm: true,
    editable: { time: { label: 'Time', kind: 'time' }, party_size: { label: 'Party size', kind: 'number' } },
    async describe(ctx, { booking, date, time, party_size, email_guest, override_limits }) {
      await requireStaffPermission(ctx, 'bookings', 'manage')
      const b = await staffBooking(ctx, booking)
      const cur = localParts(b.starts_at, b.venue_timezone)
      const plan = await moveCheck(ctx, b, { date, time, party_size })
      if (plan.limits.length && !override_limits) throw new ToolError(plan.limits.join('. ') + '.' + OVERRIDE_HINT, 409)
      const over = plan.limits.length > 0
      const [row] = await bookingRows(ctx, sql`b.id = ${b.id}`, 1)
      const now = staffView(row).table
      return {
        title: over ? 'Move it past the usual limits?' : 'Move this booking?',
        lines: [
          b.guest_name + ', ' + b.venue_name + ' (' + staffReference(b) + ')',
          plan.table && plan.table !== now && !row.table_is_unallocated ? 'Table: ' + now + ' to ' + plan.table : tableLine(plan),
          ...emailLine(b, email_guest !== false, zonedInstant(date || cur.date, time || cur.time, b.venue_timezone || 'UTC')),
        ],
        before: [whenText(b.starts_at, b.venue_timezone) + ', ' + people(b.covers)],
        after:  [longDate(date || cur.date) + ' at ' + (time || cur.time) + ', ' + people(party_size ?? b.covers)],
        ...(over ? { warningTitle: 'Past the usual limits', warnings: plan.limits } : {}),
        confirmLabel: over ? 'Move anyway' : 'Move booking',
      }
    },
    async run(ctx, { booking, date, time, party_size, email_guest, override_limits }) {
      await requireStaffPermission(ctx, 'bookings', 'manage')
      const b = await staffBooking(ctx, booking)
      const input = { booking: staffReference(b), date, time, party_size, ...(email_guest === false ? { email_guest } : {}), ...(override_limits ? { override_limits } : {}) }
      let moved
      try {
        moved = await asTool(() => rescheduleBooking(b, { date, time, covers: party_size }, { staff: true, overrideLimits: !!override_limits, notify: email_guest !== false }))
      } catch (err) {
        await audit(ctx, { tool: 'change_booking', input, ok: false, result: { error: err.message }, bookingId: b.id })
        if (!(err instanceof ToolError)) throw err
        // Would it go through past the limits? Then say so instead of only listing times.
        if (!override_limits) {
          const plan = await moveCheck(ctx, b, { date, time, party_size }).catch(() => null)
          if (plan?.limits.length) throw new ToolError(plan.limits.join('. ') + '.' + OVERRIDE_HINT, err.status)
        }
        const venue = { id: b.t_venue_id, tenant_id: b.t_tenant_id, name: b.venue_name, timezone: b.venue_timezone }
        const cur = localParts(b.starts_at, venue.timezone)
        throw new ToolError(err.message + '. ' + await freeTimesNote(ctx, venue, date || cur.date, party_size ?? b.covers, time), err.status)
      }
      const [row] = await bookingRows(ctx, sql`b.id = ${b.id}`, 1)
      const view = staffView(row)
      const over = moved?.limits?.length > 0
      const result = over ? { ...view, overridden_limits: moved.limits } : view
      await audit(ctx, { tool: 'change_booking', input, ok: true, result, bookingId: b.id })
      return {
        ...result,
        message: over
          ? 'Moved past the usual limits.' + (moved.unallocated ? ' It has no table yet: seat it on the timeline.' : '')
          : 'Moved.',
      }
    },
  },

  {
    name: 'set_booking_status',
    class: 'consequential',
    title: 'Set booking status',
    description:
      'Sets a booking\'s status: unconfirmed, confirmed, reconfirmed, arrived, seated, checked_out, cancelled or no_show. ' +
      'Cancelling emails the guest.',
    input: z.object({ booking: BookingRef, status: z.enum(STATUSES) }),
    confirm: true,
    async describe(ctx, { booking, status }) {
      await requireStaffPermission(ctx, 'bookings', 'manage')
      const b = await staffBooking(ctx, booking)
      return {
        title: status === 'cancelled' ? 'Cancel this booking?' : 'Change the status?',
        lines: [
          b.guest_name + ', ' + whenText(b.starts_at, b.venue_timezone) + ', ' + b.covers + ' people (' + staffReference(b) + ')',
          STATUS_LABELS[b.status] + ' to ' + STATUS_LABELS[status],
        ],
        confirmLabel: status === 'cancelled' ? 'Cancel booking' : 'Set to ' + STATUS_LABELS[status],
        destructive: status === 'cancelled' || status === 'no_show',
      }
    },
    async run(ctx, { booking, status }) {
      await requireStaffPermission(ctx, 'bookings', 'manage')
      const b = await staffBooking(ctx, booking)
      try {
        await callApi(ctx, 'PATCH', `/api/bookings/${b.id}/status`, { body: { status } })
      } catch (err) {
        await audit(ctx, { tool: 'set_booking_status', input: { booking: staffReference(b), status }, ok: false, result: { error: err.message }, bookingId: b.id })
        throw err
      }
      await audit(ctx, { tool: 'set_booking_status', input: { booking: staffReference(b), status }, ok: true, bookingId: b.id })
      return { reference: staffReference(b), status, message: 'Status set to ' + STATUS_LABELS[status] + '.' }
    },
  },

  {
    name: 'update_guest_details',
    class: 'destructive',
    title: 'Update guest details',
    description: 'Changes the guest\'s name, email or phone on a booking (party size: use change_booking).',
    input: z.object({
      booking:     BookingRef,
      guest_name:  z.string().min(1).max(200).optional(),
      guest_email: z.string().email().optional(),
      guest_phone: z.string().max(30).optional(),
    }),
    confirm: true,
    async describe(ctx, { booking, ...fields }) {
      await requireStaffPermission(ctx, 'bookings', 'manage')
      const b = await staffBooking(ctx, booking)
      const lines = [b.guest_name + ', ' + whenText(b.starts_at, b.venue_timezone) + ' (' + staffReference(b) + ')']
      const before = [], after = []
      const field = (label, was, now) => { if (now) { before.push(label + ': ' + (was || 'none')); after.push(label + ': ' + now) } }
      field('Name', b.guest_name, fields.guest_name)
      field('Email', b.guest_email, fields.guest_email)
      field('Phone', b.guest_phone, fields.guest_phone)
      if (!after.length) throw new ToolError('Nothing to change.', 422)
      // A new email on an open booking still ahead gets the confirmation (R6).
      if (isNewEmail(b, fields.guest_email) && canEmailGuest(b, { email: fields.guest_email })) lines.push('The booking confirmation is emailed to ' + fields.guest_email + '.')
      // A person's details (destructive): the person types the guest's surname.
      return { title: 'Update the guest details?', lines, before, after, confirmLabel: 'Update', confirm_word: surnameOf(b.guest_name) }
    },
    async run(ctx, { booking, ...fields }) {
      await requireStaffPermission(ctx, 'bookings', 'manage')
      const b = await staffBooking(ctx, booking)
      const body = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined))
      if (!Object.keys(body).length) throw new ToolError('Nothing to change.', 422)
      // A new email: the server sends the confirmation to it when the booking
      // is open and still ahead (R6). Name and phone changes send nothing.
      const send = isNewEmail(b, body.guest_email) ? { send_confirmation: true } : {}
      await callApi(ctx, 'PATCH', `/api/bookings/${b.id}/guest`, { body: { ...body, ...send } })
      await audit(ctx, { tool: 'update_guest_details', input: { booking: staffReference(b), ...body }, ok: true, bookingId: b.id })
      const [row] = await bookingRows(ctx, sql`b.id = ${b.id}`, 1)
      return { ...staffView(row), message: 'Updated.' }
    },
  },

  {
    name: 'add_booking_note',
    class: 'consequential',
    title: 'Add a note to a booking',
    description: 'Adds a line to a booking\'s notes, kept with the earlier ones: the staff notes (guests never see them), or ' +
      'with guests_notes: true the guest\'s own notes, for what the guest asked for or told you (an allergy, a birthday, a high chair), ' +
      'which every booking screen shows beside their name.',
    input: z.object({
      booking: BookingRef, note: z.string().min(1).max(500),
      guests_notes: z.boolean().optional().describe('true: in the guest\'s own notes (what they told you: allergies, an occasion)'),
    }),
    confirm: true,
    editable: { note: { label: 'Note', kind: 'note' } },
    async describe(ctx, { booking, note, guests_notes }) {
      await requireStaffPermission(ctx, 'bookings', 'manage')
      const b = await staffBooking(ctx, booking)
      withNote(b, note, guests_notes)
      return {
        title: guests_notes ? 'Add this to the guest\'s notes?' : 'Add this note?',
        lines: [b.guest_name + ', ' + whenText(b.starts_at, b.venue_timezone) + ' (' + staffReference(b) + ')', note,
          ...(guests_notes && b.guest_notes ? ['Already there: ' + b.guest_notes] : [])],
        confirmLabel: 'Add note',
      }
    },
    async run(ctx, { booking, note, guests_notes }) {
      await requireStaffPermission(ctx, 'bookings', 'manage')
      const b = await staffBooking(ctx, booking)
      const next = withNote(b, note, guests_notes)
      if (guests_notes) await callApi(ctx, 'PATCH', `/api/bookings/${b.id}/guest`, { body: { guest_notes: next } })
      else await callApi(ctx, 'PATCH', `/api/bookings/${b.id}/notes`, { body: { operator_notes: next } })
      await audit(ctx, { tool: 'add_booking_note', input: { booking: staffReference(b), note, ...(guests_notes ? { guests_notes } : {}) }, ok: true, bookingId: b.id })
      return { reference: staffReference(b), ...(guests_notes ? { guest_notes: next } : { staff_notes: next }), message: 'Note added.' }
    },
  },
]
