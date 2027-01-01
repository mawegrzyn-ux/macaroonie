// src/ai/tools/tables.js
//
// What a host asks all service long, beside staff.js's booking tools: which
// tables are free, a walk-in seated, a longer or shorter stay, and a booking
// moved to a table they name. Each goes through the page's own route (the
// Timeline's and the phone's), as the person, and the same rules say who has
// which table (tableFloor.js, shared/bookingTables.js).
//
//   free_tables            who has what at a time, and until when what is free is free
//   seat_walk_in           POST /bookings/admin-override, walk_in, seated now
//   change_booking_length  PATCH /bookings/:id/duration, with Undo
//   move_to_table          one table: PATCH /bookings/:id/relocate, tried first
//                          (dry_run), the card naming who would move and the run
//                          moving only them (expect_displaced); several joined, or
//                          none: PATCH /bookings/:id/tables
//
// Two parties are never put on one table here: a taken table is refused, saying
// who has it and what is free.

import { z } from 'zod'
import { sql, withTenant } from '../../config/db.js'
import { ToolError, callApi, requireStaffPermission } from '../context.js'
import { allocateBestFit } from '../../services/occupancySvc.js'
import { zonedInstant, addDays } from '../../../../shared/localInfo.js'
import { canEmailGuest } from '../../../../shared/bookingEmail.js'
import { INACTIVE_STATUSES, busyTables, seatsText, tableIdsOf, walkInNow } from '../../../../shared/bookingTables.js'
import {
  DateStr, TimeStr, StaffPartySize, SeenPin, audited, cardStamp, localParts, longDate, sameAsCard, staffReference, venueRules, whenText,
} from './util.js'
import { BookingRef, OVERRIDE_HINT, bookingRows, emailLine, people, staffBooking, staffVenue, staffView } from './staff.js'
import { fits, freeJoined, freeTables, freeWords, loadFloor, placeFor, tableWords, tablesNamed, whoHas } from './tableFloor.js'

const minutesBetween = (a, b) => Math.round((new Date(b) - new Date(a)) / 60_000)
/** "1 h 30 min", "45 min", "2 h". */
const lengthText = m => [Math.floor(m / 60) ? Math.floor(m / 60) + ' h' : '', m % 60 ? m % 60 + ' min' : ''].filter(Boolean).join(' ')
const TableNames = z.array(z.string().trim().min(1).max(80)).min(1).max(12)

/** A booking still on, as the tools' row (its tables too), or a refusal. */
async function openBooking(ctx, ref) {
  const b = await staffBooking(ctx, ref)
  const [row] = await bookingRows(ctx, sql`b.id = ${b.id}`, 1)
  if (INACTIVE_STATUSES.has(row.status)) {
    throw new ToolError('This booking is ' + (row.status === 'checked_out' ? 'marked as left' : row.status.replace('_', ' ')) + ', so it has no table to change.', 422)
  }
  return { b, row, venue: { id: b.t_venue_id, tenant_id: b.t_tenant_id, name: b.venue_name, timezone: b.venue_timezone || 'UTC' } }
}

/** When a booking would end: a time on the clock (past midnight is the next day), a length, or minutes more or less. */
function newEnd(row, venue, { until, minutes, add_minutes }) {
  const given = [until, minutes, add_minutes].filter(x => x !== undefined)
  if (given.length !== 1) throw new ToolError('Give one of until (the time it ends), minutes (how long in all) or add_minutes.', 422)
  const start = new Date(row.starts_at)
  let end
  if (until) {
    const day = localParts(start, venue.timezone).date
    end = zonedInstant(day, until, venue.timezone)
    if (end <= start) end = zonedInstant(addDays(day, 1), until, venue.timezone)
  } else if (minutes !== undefined) end = new Date(start.getTime() + minutes * 60_000)
  else end = new Date(new Date(row.ends_at).getTime() + add_minutes * 60_000)
  const long = minutesBetween(start, end)
  if (long < 15) throw new ToolError('That leaves them less than 15 minutes.', 422)
  if (long > 720) throw new ToolError('That is more than 12 hours. Say when it ends.', 422)
  if (end.getTime() === new Date(row.ends_at).getTime()) throw new ToolError('It already ends at ' + localParts(end, venue.timezone).time + '.', 422)
  return end
}

const span = (row, end, tz) => localParts(row.starts_at, tz).time + ' to ' + localParts(end, tz).time + ' (' + lengthText(minutesBetween(row.starts_at, end)) + ')'

/** Refused when someone else has the booking's table in its new time. */
async function roomToStay(ctx, venue, row, end) {
  if (row.table_is_unallocated) return
  const floor = await loadFloor(ctx, venue, localParts(row.starts_at, venue.timezone).date)
  const busy = busyTables(floor.bookings, row.starts_at, end, row.id)
  const other = tableIdsOf(row).map(id => busy.get(id)).find(Boolean)
  if (!other) return
  const next = new Date(other.starts_at) > new Date(row.starts_at) ? ' It can run until ' + localParts(other.starts_at, venue.timezone).time + '.' : ''
  throw new ToolError(staffView(row).table + ' is taken then: ' + whoHas(other, venue.timezone) + '.' + next +
    ' To stay longer, move one of them (move_to_table). ' + freeWords(floor, row.covers, row.starts_at, end, row.id), 409)
}

/** Where a walk-in sits: the tables named, or the app's pick for the party. */
async function walkInPlan(ctx, venue, { party_size, tables, until }) {
  const rules = await venueRules(venue)
  const now = walkInNow(venue.timezone)
  const start = zonedInstant(now.day, now.time, venue.timezone || 'UTC')
  let end = new Date(start.getTime() + rules.slot_duration_mins * 60_000)
  if (until) {
    end = zonedInstant(now.day, until, venue.timezone || 'UTC')
    if (end <= start) end = zonedInstant(addDays(now.day, 1), until, venue.timezone || 'UTC')
    if (minutesBetween(start, end) < 15 || minutesBetween(start, end) > 720) throw new ToolError('until has to be 15 minutes to 12 hours from now (' + now.time + ').', 422)
  }
  const lim = await callApi(ctx, 'GET', `/api/bookings/limits?venue_id=${venue.id}&date=${now.day}&time=${now.time}&covers=${party_size}&walk_in=true`)
  const limits = (lim?.limits || []).map(l => l.text)
  const floor = await loadFloor(ctx, venue, now.day)
  if (tables?.length) {
    const named = tablesNamed(floor, tables)
    const busy = busyTables(floor.bookings, start, end)
    // A table free now and booked later: seat them until then, if that suits.
    const here = busyTables(floor.bookings, start, new Date(start.getTime() + 60_000))
    const later = named.map(t => busy.get(t.id)).filter(Boolean)
    if (later.length && !named.some(t => here.has(t.id))) {
      const first = later.sort((a, b) => new Date(a.starts_at) - new Date(b.starts_at))[0]
      throw new ToolError(named.map(t => t.label).join(' + ') + ' is free now and booked later: ' + whoHas(first, venue.timezone) +
        '. Seat them until ' + localParts(first.starts_at, venue.timezone).time + ' (until), or pick another. ' + freeWords(floor, party_size, start, end), 409)
    }
    const place = placeFor(floor, venue, { names: tables, covers: party_size, start, end })
    return { now, start, end, limits, ...place }
  }
  const pick = ignoreMinCovers => withTenant(ctx.tenantId, tx => allocateBestFit(tx, {
    venueId: venue.id, covers: party_size, startsAt: start, windowEnd: end, ignoreMinCovers,
  }))
  const fit = await pick(false) || await pick(true)
  if (!fit) {
    const soon = floor.tables.filter(t => fits(t, party_size)).map(t => ({ t, b: busyTables(floor.bookings, start, end).get(t.id) }))
      .filter(x => x.b && !x.b.held).sort((a, b) => new Date(a.b.ends_at) - new Date(b.b.ends_at)).slice(0, 3)
    throw new ToolError('No table for ' + people(party_size) + ' is free until ' + localParts(end, venue.timezone).time + '. ' +
      (soon.length ? 'Who has the ones that fit: ' + soon.map(x => x.t.label + ', ' + whoHas(x.b, venue.timezone)).join('; ') + '. ' : '') +
      freeWords(floor, party_size, start, end), 409)
  }
  const combo = fit.combinationId ? floor.combinations.find(c => c.id === fit.combinationId) : null
  const ids = combo ? combo.members.map(m => m.table_id) : [fit.tableId]
  return { now, start, end, limits, ids, name: floor.tables.filter(t => ids.includes(t.id)).map(t => t.label).join(' + ') || fit.label, lines: [] }
}

/** What moving a booking to one table would do (the route's own dry run): its table and who else moves. */
const tryMove = (ctx, row, table) => callApi(ctx, 'PATCH', `/api/bookings/${row.id}/relocate`, {
  body: { target_table_id: table.id, starts_at: new Date(row.starts_at).toISOString(), dry_run: true },
})

/** Where a booking would go: { ids, name, lines, moved, one }. */
async function movePlan(ctx, { row, venue }, { tables, no_table }) {
  if (!!tables?.length === !!no_table) throw new ToolError('Give the table, or no_table: true to take it off its table.', 422)
  const now = staffView(row).table
  if (no_table) {
    if (row.table_is_unallocated) throw new ToolError('It has no table already.', 422)
    return { now, ids: [], name: null, lines: [], moved: [] }
  }
  const floor = await loadFloor(ctx, venue, localParts(row.starts_at, venue.timezone).date)
  const named = tablesNamed(floor, tables)
  const at = new Set(tableIdsOf(row))
  if (!row.table_is_unallocated && named.length === at.size && named.every(t => at.has(t.id))) throw new ToolError('It is at ' + now + ' already.', 422)
  if (named.length > 1) {
    const place = placeFor(floor, venue, { names: named.map(t => t.label), covers: row.covers, start: row.starts_at, end: row.ends_at, leaveOut: row.id })
    return { now, ...place, moved: [] }
  }
  const dry = await tryMove(ctx, row, named[0]).catch(e => {
    throw new ToolError(e.message.replace(/\.?$/, '. ') + freeWords(floor, row.covers, row.starts_at, row.ends_at, row.id), e.status)
  })
  const grown = dry.moved.table !== named[0].label
  return {
    now, one: named[0], name: dry.moved.table, moved: dry.displaced,
    lines: grown ? [named[0].label + ' seats ' + seatsText(named[0].min_covers, named[0].max_covers) + ', so they go to ' + dry.moved.table]
      : fits(named[0], row.covers) ? [] : [people(row.covers) + ' at ' + tableWords(named[0])],
  }
}

const moveStamp = plan => cardStamp([plan.name, plan.ids ?? [], plan.moved.map(d => [d.id, d.from, d.to])])
const placeWord = p => (p === 'Unallocated' ? 'no table' : p)

export const order = 11
export const sections = {}
export const promptLines = [
  'Tables: free_tables (which are free at a time and until when, and who has the others), seat_walk_in, ' +
    'change_booking_length, move_to_table.',
]
export const promptNotes = [
  'Tables: which tables are free, who is at one or when one comes free is free_tables, never worked out from the lists ' +
    'of bookings. Someone at the door now is seat_walk_in, not create_booking: it needs only how many, and a name if ' +
    'they give one. "A bit longer" or "until ten" is change_booking_length. Another table for a booking is ' +
    'move_to_table: its card names anyone who would have to move. A table someone has is never double booked: say who ' +
    'has it and what is free.',
]

export const tools = [
  {
    name: 'free_tables',
    section: 'bookings',
    title: 'Free tables',
    activity: 'Looked at the tables',
    core: true,
    description:
      'Which tables are free at a venue at a time (default now) and until when, and who has each of the others until when, by ' +
      'name. With party_size it says which fit, and the joined tables that do. Bookings with no table yet at that time ' +
      'are listed. For times that are free on a day use check_availability.',
    input: z.object({
      venue_id:   z.string().uuid(),
      date:       DateStr.optional(),
      time:       TimeStr.optional().describe('Default now'),
      party_size: StaffPartySize.optional(),
      minutes:    z.number().int().min(15).max(720).optional().describe('How long they want it (default the venue\'s usual length)'),
    }),
    readOnly: true,
    async run(ctx, { venue_id, date: asked, time: at, party_size, minutes }) {
      await requireStaffPermission(ctx, 'bookings', 'view')
      const venue = await staffVenue(ctx, venue_id)
      const tz = venue.timezone || 'UTC'
      const rules = await venueRules(venue)
      const now = localParts(new Date(), tz)
      const date = asked || now.date
      if (!at && date !== now.date) throw new ToolError('Give a time for another day.', 422)
      const time = at || now.time
      const start = zonedInstant(date, time, tz)
      const long = minutes ?? rules.slot_duration_mins
      const end = new Date(start.getTime() + long * 60_000)
      const [floor, lim] = await Promise.all([
        loadFloor(ctx, venue, date),
        callApi(ctx, 'GET', `/api/bookings/limits?venue_id=${venue.id}&date=${date}&time=${time}&covers=${party_size ?? rules.min_covers}&walk_in=true`),
      ])
      if (!floor.tables.length) return { venue: venue.name, message: 'No tables are set up at ' + venue.name + ' yet (the Tables page).' }
      const busy = busyTables(floor.bookings, start, end)
      const atStart = busyTables(floor.bookings, start, new Date(start.getTime() + 60_000))
      const clock = i => { const p = localParts(i, tz); return p.date === date ? p.time : p.time + ' on ' + longDate(p.date) }
      const free = freeTables(floor, start, end).map(t => ({
        table: t.label, seats: seatsText(t.min_covers, t.max_covers), ...(t.section_name ? { section: t.section_name } : {}),
        ...(party_size ? { fits: fits(t, party_size) } : {}),
        ...(t.next ? { free_until: clock(t.next.starts_at) } : {}),
      }))
      const joins = party_size ? freeJoined(floor, party_size, start, end).slice(0, 8).map(c => ({
        tables: c.at.map(t => t.label).join(' + '), seats: seatsText(c.min_covers, c.max_covers),
      })) : []
      const waiting = floor.bookings.filter(b => !b.held && !INACTIVE_STATUSES.has(b.status) && b.table_id === floor.unallocated &&
        new Date(b.starts_at) < end && start < new Date(b.ends_at))
      const shut = (lim?.limits || []).filter(l => l.code === 'closed' || l.code === 'blocked').map(l => l.text)
      return {
        venue: venue.name, date, day: longDate(date), time, for: lengthText(long),
        ...(party_size ? { party_size } : {}),
        ...(shut.length ? { note: shut.join('. ') + '.' } : {}),
        free: party_size ? [...free].sort((a, b) => Number(b.fits) - Number(a.fits)) : free,
        ...(joins.length ? { joined: joins } : {}),
        taken: floor.tables.filter(t => busy.has(t.id)).map(t => {
          const b = busy.get(t.id)
          return {
            table: t.label, seats: seatsText(t.min_covers, t.max_covers), by: whoHas(b, tz), ...(b.held ? {} : { booking_id: b.id }),
            // Free now, and someone is due before they would be done.
            ...(atStart.has(t.id) ? {} : { free_until: clock(b.starts_at) }),
          }
        }),
        ...(waiting.length ? { no_table_yet: waiting.map(b => whoHas(b, tz)) } : {}),
        ...(free.length ? {} : { message: 'No table is free for that long then.' }),
      }
    },
  },

  {
    name: 'seat_walk_in',
    section: 'bookings',
    class: 'consequential',
    title: 'Seat a walk-in',
    description:
      'Seats a party that has just come in, now: marked as a walk-in and seated. Give how many; the app picks a table that ' +
      'fits, or name one (several are joined). A name and a phone are optional. until makes the stay shorter when the table ' +
      'is booked later. It refuses a table someone has and says what is free.',
    input: z.object({
      venue_id:    z.string().uuid(),
      party_size:  StaffPartySize,
      tables:      TableNames.optional().describe('The table asked for, by name ("T3"), or several to join. Leave out to let the app pick.'),
      guest_name:  z.string().trim().min(1).max(200).optional(),
      guest_phone: z.string().max(30).optional(),
      notes:       z.string().max(1000).optional().describe('Allergies, a high chair'),
      until:       TimeStr.optional().describe('When they will be done (default the venue\'s usual length)'),
      override_limits: z.boolean().optional().describe('Seat them past the venue\'s limits (closed, a blocked time, party size, covers). Only when the staff member has asked for it.'),
    }),
    confirm: true,
    editable: { party_size: { label: 'Party size', kind: 'number' }, notes: { label: 'Notes', kind: 'note' } },
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'bookings', 'manage')
      const venue = await staffVenue(ctx, input.venue_id)
      const plan = await walkInPlan(ctx, venue, input)
      if (plan.limits.length && !input.override_limits) throw new ToolError(plan.limits.join('. ') + '.' + OVERRIDE_HINT, 409)
      const warnings = [...plan.limits, ...plan.lines]
      return {
        title: 'Seat them now?',
        lines: [
          venue.name,
          people(input.party_size) + (input.guest_name ? ', ' + input.guest_name : ', walk-in') + (input.guest_phone ? ', ' + input.guest_phone : ''),
          'Table: ' + plan.name,
          plan.now.time + ' to ' + localParts(plan.end, venue.timezone).time,
          ...(input.notes ? ['Notes: ' + input.notes] : []),
        ],
        ...(warnings.length ? { warningTitle: 'Past the usual limits', warnings } : {}),
        confirmLabel: warnings.length ? 'Seat anyway' : 'Seat them',
        // The table and the end the card named, also when the app picked them.
        pin: { tables: plan.name.split(' + '), until: localParts(plan.end, venue.timezone).time },
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'bookings', 'manage')
      const venue = await staffVenue(ctx, input.venue_id)
      return audited(ctx, 'seat_walk_in', input, async () => {
        const plan = await walkInPlan(ctx, venue, input)
        if (plan.limits.length && !input.override_limits) throw new ToolError(plan.limits.join('. ') + '.' + OVERRIDE_HINT, 409)
        const made = await callApi(ctx, 'POST', '/api/bookings/admin-override', {
          body: {
            venue_id: venue.id, date: plan.now.day, time: plan.now.time, covers: input.party_size, table_ids: plan.ids,
            walk_in: true, status: 'seated', only_if_free: true, duration_mins: minutesBetween(plan.start, plan.end),
            ...(input.guest_name ? { guest_name: input.guest_name } : {}),
            guest_phone: input.guest_phone ?? null, guest_notes: input.notes ?? null,
          },
        })
        const [row] = await bookingRows(ctx, sql`b.id = ${made.id}`, 1)
        const view = staffView(row)
        return { ...view, message: 'Seated at ' + view.table + ' until ' + view.ends + '.' }
      })
    },
  },

  {
    name: 'change_booking_length',
    section: 'bookings',
    class: 'reversible',
    title: 'Change how long a booking is',
    description:
      'Makes a booking longer or shorter: until (the time it ends), minutes (how long in all) or add_minutes (30, or -30 for ' +
      'shorter), one of them. Refused when someone else has the table then, saying who. The guest is not emailed unless ' +
      'email_guest is true.',
    input: z.object({
      booking:     BookingRef,
      until:       TimeStr.optional().describe('The time it ends, restaurant local time'),
      minutes:     z.number().int().min(15).max(720).optional().describe('How long in all'),
      add_minutes: z.number().int().min(-600).max(600).optional().describe('How much longer, or shorter with a minus'),
      email_guest: z.boolean().optional(),
    }),
    confirm: true,
    async describe(ctx, { booking, email_guest, ...how }) {
      await requireStaffPermission(ctx, 'bookings', 'manage')
      const { row, venue } = await openBooking(ctx, booking)
      const end = newEnd(row, venue, how)
      await roomToStay(ctx, venue, row, end)
      return {
        title: end > new Date(row.ends_at) ? 'Make it longer?' : 'Make it shorter?',
        lines: [row.guest_name + ', ' + whenText(row.starts_at, venue.timezone) + ', ' + people(row.covers) + ' (' + staffReference(row) + ')',
          'Table: ' + staffView(row).table, ...emailLine(row, !!email_guest)],
        before: [span(row, row.ends_at, venue.timezone)],
        after: [span(row, end, venue.timezone)],
        confirmLabel: end > new Date(row.ends_at) ? 'Make it longer' : 'Make it shorter',
        // "add 30" means from the end the card showed, whatever has changed since.
        pin: { until: localParts(end, venue.timezone).time, minutes: undefined, add_minutes: undefined },
      }
    },
    async run(ctx, { booking, email_guest, ...how }) {
      await requireStaffPermission(ctx, 'bookings', 'manage')
      const { row, venue } = await openBooking(ctx, booking)
      return audited(ctx, 'change_booking_length', { booking: staffReference(row), ...how, ...(email_guest ? { email_guest } : {}) }, async () => {
        const end = newEnd(row, venue, how)
        await roomToStay(ctx, venue, row, end)
        const tell = !!email_guest && canEmailGuest(row)
        await callApi(ctx, 'PATCH', `/api/bookings/${row.id}/duration`, { body: { ends_at: end.toISOString(), notify: tell } })
        const [now] = await bookingRows(ctx, sql`b.id = ${row.id}`, 1)
        return {
          ...staffView(now), message: 'It ends at ' + localParts(end, venue.timezone).time + ' now.',
          _undo: { booking_id: row.id, was: new Date(row.ends_at).toISOString(), now: end.toISOString(), told: tell },
        }
      })
    },
    // Undo: the end goes back, unless someone has changed it since.
    async inverse(ctx, undo) {
      await requireStaffPermission(ctx, 'bookings', 'manage')
      const { row, venue } = await openBooking(ctx, undo.booking_id)
      if (new Date(row.ends_at).toISOString() !== undo.now) throw new ToolError('Its time has been changed since, so it stays as it is.', 409)
      await callApi(ctx, 'PATCH', `/api/bookings/${row.id}/duration`, { body: { ends_at: undo.was, notify: !!undo.told && canEmailGuest(row) } })
      return { message: 'It ends at ' + localParts(undo.was, venue.timezone).time + ' again.' }
    },
  },

  {
    name: 'move_to_table',
    section: 'bookings',
    class: 'consequential',
    title: 'Move a booking to another table',
    description:
      'Puts a booking at a table the staff member names, at its own time: one table, several to join, or no_table: true to ' +
      'take it off its table for now. With one table, other bookings in the way move to tables that fit them and the card ' +
      'names them; a party already seated is never moved. Joined tables have to be free. The guest is not emailed unless ' +
      'email_guest is true. Another day, time or party size is change_booking.',
    input: z.object({
      booking:     BookingRef,
      tables:      TableNames.optional().describe('The table by name ("T12"), or several to join'),
      no_table:    z.boolean().optional(),
      email_guest: z.boolean().optional(),
      seen:        SeenPin,
    }),
    confirm: true,
    async describe(ctx, { booking, email_guest, ...where }) {
      await requireStaffPermission(ctx, 'bookings', 'manage')
      const open = await openBooking(ctx, booking)
      const plan = await movePlan(ctx, open, where)
      const { row, venue } = open
      return {
        title: plan.name ? 'Move them to ' + plan.name + '?' : 'Take them off their table?',
        lines: [
          row.guest_name + ', ' + whenText(row.starts_at, venue.timezone) + ', ' + people(row.covers) + ' (' + staffReference(row) + ')',
          ...plan.moved.map(d => 'Moves too: ' + d.guest_name + ' (' + d.covers + '), ' + placeWord(d.from) + ' to ' + placeWord(d.to)),
          ...(plan.one && !plan.moved.length ? ['No one else moves'] : []),
          ...emailLine(row, !!email_guest),
        ],
        before: [plan.now], after: [plan.name || 'No table yet'],
        ...(plan.lines.length ? { warningTitle: 'Past the usual limits', warnings: plan.lines } : {}),
        confirmLabel: plan.name ? 'Move to ' + plan.name : 'Take them off',
        pin: { seen: moveStamp(plan) },
      }
    },
    async run(ctx, { booking, email_guest, ...input }) {
      await requireStaffPermission(ctx, 'bookings', 'manage')
      const open = await openBooking(ctx, booking)
      const { row } = open
      const { seen, ...where } = input
      return audited(ctx, 'move_to_table', { booking: staffReference(row), ...where, ...(email_guest ? { email_guest } : {}) }, async () => {
        const plan = await movePlan(ctx, open, where)
        sameAsCard({ seen }, moveStamp(plan), 'Who is on which table')
        const notify = !!email_guest && canEmailGuest(row)
        if (plan.one) {
          await callApi(ctx, 'PATCH', `/api/bookings/${row.id}/relocate`, {
            body: { target_table_id: plan.one.id, starts_at: new Date(row.starts_at).toISOString(), notify, expect_displaced: plan.moved.map(d => d.id) },
          })
        } else await callApi(ctx, 'PATCH', `/api/bookings/${row.id}/tables`, { body: { table_ids: plan.ids, notify } })
        const [now] = await bookingRows(ctx, sql`b.id = ${row.id}`, 1)
        return {
          ...staffView(now),
          ...(plan.moved.length ? { also_moved: plan.moved.map(d => d.guest_name + ': ' + placeWord(d.from) + ' to ' + placeWord(d.to)) } : {}),
          message: plan.name ? 'They are at ' + plan.name + ' now.' : 'They have no table now: give them one before they come.',
        }
      })
    },
  },
]
