// src/ai/tools/tableFloor.js
//
// A venue's tables and who has them, for Pepper's table tools (tables.js) and
// for a booking on a table the person names (staff.js create_booking). A
// helper file: it exports no `tools`, so tools/index.js doesn't gather it.
//
// The rules are the table pickers' own (shared/bookingTables.js), read from
// what the pickers read: the venue's tables and combinations, and the day's
// bookings with the day before's and after's. A hold (a guest booking online
// at this moment) counts as having its table too, which the pickers don't show.
//
//   loadFloor(ctx, venue, date)       { tables, combinations, bookings }
//   tablesNamed(floor, names)         the tables a person's words mean
//   freeTables(floor, start, end)     free tables, the next booking at each
//   placeFor(floor, venue, opts)      a choice of tables checked: its ids, its
//                                     name and what it goes past, or a refusal
//                                     that says who has it and what is free
//   whoHas(b, tz)                     "Ann Lee, 4 people, 19:00 to 20:30"

import { ToolError, callApi } from '../context.js'
import { tenantSql } from '../../config/db.js'
import { addDays } from '../../../../shared/localInfo.js'
import { busyTables, byFloor, freeUntil, pickerLines, seatsText } from '../../../../shared/bookingTables.js'
import { localParts, pickByName } from './util.js'

const hm = (at, tz) => localParts(at, tz).time
const peopleText = n => n + (Number(n) === 1 ? ' person' : ' people')
const joined = list => list.map(t => t.label).join(' + ')

/** The venue's active tables in floor order, its combinations, and who is booked around `date`. */
export async function loadFloor(ctx, venue, date) {
  const [tables, combinations, holds, ...days] = await Promise.all([
    callApi(ctx, 'GET', `/api/venues/${venue.id}/tables`),
    callApi(ctx, 'GET', `/api/venues/${venue.id}/combinations`),
    // A guest at the widget's last step: the table is kept for them for a few minutes.
    tenantSql(ctx.tenantId)`
      SELECT h.id, h.table_id, h.starts_at, h.ends_at, h.covers, 'held' AS status, true AS held,
             (SELECT json_agg(m.table_id) FROM table_combination_members m WHERE m.combination_id = h.combination_id) AS member_table_ids
        FROM booking_holds h
       WHERE h.venue_id = ${venue.id} AND h.tenant_id = ${ctx.tenantId} AND h.expires_at > now()
    `,
    ...[-1, 0, 1].map(n => callApi(ctx, 'GET', `/api/bookings?venue_id=${venue.id}&date=${addDays(date, n)}`)),
  ])
  const byId = new Map(days.flat().map(b => [b.id, b]))
  return {
    tables: tables.filter(t => t.is_active && !t.is_unallocated).sort(byFloor),
    combinations: combinations || [],
    bookings: [...byId.values(), ...holds],
    unallocated: tables.find(t => t.is_unallocated)?.id ?? null,
  }
}

/** Who has a table: "Ann Lee, 4 people, 19:00 to 20:30, seated". */
export function whoHas(b, tz) {
  if (b.held) return 'a guest booking it online at this moment'
  return b.guest_name + ', ' + peopleText(b.covers) + ', ' + hm(b.starts_at, tz) + ' to ' + hm(b.ends_at, tz) +
    (b.status === 'seated' ? ', seated' : b.status === 'arrived' ? ', arrived' : '')
}

// "table 7", "T7" and "7" are the same table to whoever says it.
const norm = s => String(s ?? '').trim().toLowerCase().replace(/^(?:table|tbl|t)\s*\.?\s*(?=\d)/, '')

/** The tables a person's words mean: labels ("T7", "table 7", "7"), "T1 + T2", or a combination's name. */
export function tablesNamed(floor, names) {
  const out = new Map()
  const add = text => {
    const same = floor.tables.filter(t => norm(t.label) === norm(text))
    const exact = same.length > 1 ? same.filter(t => t.label.toLowerCase() === String(text).trim().toLowerCase()) : same
    if (exact.length === 1) return out.set(exact[0].id, exact[0])
    const combo = floor.combinations.find(c => c.is_active && String(c.name ?? '').trim().toLowerCase() === String(text).trim().toLowerCase())
    const members = (combo?.members ?? []).map(m => floor.tables.find(t => t.id === m.table_id))
    if (members.length && members.every(Boolean)) return members.forEach(t => out.set(t.id, t))
    if (String(text).includes('+')) return String(text).split('+').map(s => s.trim()).filter(Boolean).forEach(add)
    const t = pickByName(floor.tables, text, x => x.label, 'table', 'No tables are set up at this venue yet.')
    out.set(t.id, t)
  }
  names.forEach(add)
  return [...out.values()].sort(byFloor)
}

/** The free tables from start to end, each with when its next booking starts (null = none that day or the next). */
export function freeTables(floor, start, end, leaveOut = null) {
  const busy = busyTables(floor.bookings, start, end, leaveOut)
  const next = freeUntil(floor.bookings.filter(b => b.id !== leaveOut), end)
  return floor.tables.filter(t => !busy.has(t.id)).map(t => ({ ...t, next: next.get(t.id) ?? null }))
}

/** The venue's joined tables that seat `covers` and are all free from start to end, smallest first. */
export function freeJoined(floor, covers, start, end, leaveOut = null) {
  const busy = busyTables(floor.bookings, start, end, leaveOut)
  return floor.combinations
    .filter(c => c.is_active && covers >= Number(c.min_covers) && covers <= Number(c.max_covers))
    .map(c => ({ ...c, at: (c.members ?? []).map(m => floor.tables.find(t => t.id === m.table_id)) }))
    .filter(c => c.at.length && c.at.every(t => t && !busy.has(t.id)))
    .sort((a, b) => Number(a.max_covers) - Number(b.max_covers))
}

export const fits = (t, covers) => covers >= Number(t.min_covers) && covers <= Number(t.max_covers)
export const tableWords = t => t.label + ' (seats ' + seatsText(t.min_covers, t.max_covers) + ')'

/** "Free then for 4: T5 (seats 2 to 4), T8 (seats 4 to 6)." */
export function freeWords(floor, covers, start, end, leaveOut = null) {
  const free = freeTables(floor, start, end, leaveOut)
  const good = free.filter(t => fits(t, covers))
  const pairs = good.length ? [] : freeJoined(floor, covers, start, end, leaveOut)
  const list = good.length ? good.map(tableWords) : pairs.map(c => joined(c.at) + ' (seats ' + seatsText(c.min_covers, c.max_covers) + ')')
  if (list.length) return 'Free then for ' + peopleText(covers) + ': ' + list.slice(0, 8).join(', ') + '.'
  return free.length ? 'Nothing that fits ' + peopleText(covers) + ' is free then. Free: ' + free.slice(0, 8).map(tableWords).join(', ') + '.'
    : 'No table is free then.'
}

/**
 * The tables a person named for a party, checked: { ids, name, lines } with
 * the picker's lines (a new join, more or fewer people than it seats). A table
 * someone else has then is refused, saying who and what is free: Pepper never
 * puts two parties on one table.
 */
export function placeFor(floor, venue, { names, covers, start, end, leaveOut = null }) {
  const chosen = tablesNamed(floor, names)
  const busy = busyTables(floor.bookings, start, end, leaveOut)
  const taken = chosen.filter(t => busy.has(t.id))
  if (taken.length) {
    throw new ToolError(taken.map(t => t.label + ' is taken then: ' + whoHas(busy.get(t.id), venue.timezone)).join('. ') + '. ' +
      freeWords(floor, covers, start, end, leaveOut), 409)
  }
  const ids = chosen.map(t => t.id)
  return { ids, name: joined(chosen), lines: pickerLines(ids, covers, floor.tables, floor.combinations) }
}
