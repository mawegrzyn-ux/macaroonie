// shared/bookingTables.js
//
// Who has which table, and what a choice of tables goes past: the one rule for
// the office's and the phone's table pickers, the Timeline and Pepper's table
// tools (api/src/ai/tools/tables.js). A booking is the day list's row (GET
// /bookings): starts_at, ends_at, status, table_id, and member_table_ids when
// it sits at joined tables.
//
//   INACTIVE_STATUSES  gone from the day's service
//   tableIdsOf         the tables a booking sits at
//   busyTables         who has each table from one moment to another
//   freeUntil          when each table's next booking starts
//   tableClashes       bookings at the same table at the same time
//   pickerLines        what a choice of tables goes past, in words (BK2 R5)
//   walkInNow          the moment a walk-in is seated

import { localDateTime } from './localInfo.js'

/** Gone from the day's service: hidden from the lists unless asked for, and off their table. */
export const INACTIVE_STATUSES = new Set(['cancelled', 'no_show', 'checked_out'])

/** The tables a booking sits at: a combination's, else its one table. */
export function tableIdsOf(booking) {
  return booking.member_table_ids?.length ? booking.member_table_ids : booking.table_id ? [booking.table_id] : []
}

/**
 * Who has each table from start to end (Dates or ISO strings): the first
 * booking in the list there that takes a table (not cancelled, no-show or
 * checked out), `leaveOut` (a booking's id) left out. Holds are not in the
 * lists, so they are not marked.
 */
export function busyTables(bookings, start, end, leaveOut = null) {
  const by = new Map()
  if (!start || !end) return by
  const s = new Date(start)
  const e = new Date(end)
  for (const b of bookings ?? []) {
    if (b.id === leaveOut || INACTIVE_STATUSES.has(b.status)) continue
    if (!(new Date(b.starts_at) < e && s < new Date(b.ends_at))) continue
    for (const id of tableIdsOf(b)) if (!by.has(id)) by.set(id, b)
  }
  return by
}

/** The next booking to start at each table at or after `from`: Map table id -> booking. */
export function freeUntil(bookings, from) {
  const at = new Date(from)
  const by = new Map()
  for (const b of bookings ?? []) {
    if (INACTIVE_STATUSES.has(b.status) || new Date(b.starts_at) < at) continue
    for (const id of tableIdsOf(b)) {
      const first = by.get(id)
      if (!first || new Date(b.starts_at) < new Date(first.starts_at)) by.set(id, b)
    }
  }
  return by
}

/**
 * Bookings that share a table while both are there: Map booking id -> the
 * first other booking on its table then.
 */
export function tableClashes(bookings) {
  const active = (bookings ?? []).filter(b => !INACTIVE_STATUSES.has(b.status))
  const peers = new Map()
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i], b = active[j]
      const at = new Set(tableIdsOf(a))
      if (!tableIdsOf(b).some(t => at.has(t))) continue
      if (!(new Date(a.starts_at) < new Date(b.ends_at) && new Date(b.starts_at) < new Date(a.ends_at))) continue
      if (!peers.has(a.id)) peers.set(a.id, b)
      if (!peers.has(b.id)) peers.set(b.id, a)
    }
  }
  return peers
}

/**
 * A walk-in's moment: the venue's day and its clock rounded down to 5
 * minutes, both read from the same instant (so a window open over midnight
 * never pairs the new day with the old time).
 */
export function walkInNow(tz, now = new Date()) {
  let zone = tz || 'UTC'
  try { new Intl.DateTimeFormat('en-GB', { timeZone: zone }) } catch { zone = 'UTC' }
  const c = localDateTime(new Date(now), zone)
  const mins = Math.floor(Number(c.time.slice(3, 5)) / 5) * 5
  return { day: c.date, time: c.time.slice(0, 3) + String(mins).padStart(2, '0') }
}

/** Floor order: the Tables page's sort order, then the label. */
export function byFloor(a, b) {
  return (Number(a.sort_order ?? 0) - Number(b.sort_order ?? 0)) || String(a.label ?? '').localeCompare(String(b.label ?? ''))
}

/** "2 to 4", or "4" when both ends are the same or there is no smallest. */
export function seatsText(min, max) {
  const lo = Number(min ?? 0)
  const hi = Number(max ?? 0)
  return lo && lo !== hi ? `${lo} to ${hi}` : String(hi)
}

// The picker lines (BK2 R5): what a staff choice of tables goes past, shown
// in the amber "Past the usual limits" box with the server's lines (GET
// /bookings/limits) before saving, and on Pepper's card. Read from the venue's
// tables (GET /venues/:id/tables) and combinations (GET /venues/:id/combinations,
// with their members) the picker already loads. Used by the phone's Table editor
// and Choose a table, the drawer's table edit, Manual allocation and Pepper.
//
// - Several tables that are not exactly one of the venue's combinations:
//   "T4 + T6 isn't one of the venue's combinations: it is added to them"
//   (the server's comboForTables() adds it on save).
// - The party outside the place's seats: for one table, outside its
//   min_covers to max_covers ("6 people at T4, which seats 2 to 4"); for
//   several tables, over their seats only (the matched combination's
//   max_covers, or a new join's seats added up: "9 people at T4 + T6, which
//   seats 8"). A combination's min_covers is not named: it keeps the guest
//   allocator off joined tables for small parties, and the joins the server
//   makes (comboForTables()) store one below their seats, so it would name an
//   ordinary party at tables staff joined on purpose (outstanding 183).
// The Unallocated row, or a table the lists don't have, gives no line.

/**
 * The picker's lines for tables `picked` (ids) and a party of `covers`, by
 * the venue's `tables` and `combinations`. Returns an array of strings.
 */
export function pickerLines(picked, covers, tables = [], combinations = []) {
  const ids = [...new Set((picked ?? []).filter(Boolean))]
  if (!ids.length) return []
  const byId = new Map((tables ?? []).map(t => [t.id, t]))
  const chosen = ids.map(id => byId.get(id))
  if (chosen.some(t => !t || t.is_unallocated)) return []
  chosen.sort(byFloor)
  const n = Number(covers)
  const lines = []
  let place = null
  if (chosen.length === 1) {
    const t = chosen[0]
    place = { name: t.label, min: t.min_covers, max: t.max_covers }
  } else {
    const key = ids.slice().sort().join(',')
    const matches = (combinations ?? []).filter(c =>
      (c.members ?? []).map(m => m.table_id).sort().join(',') === key)
    const combo = matches.find(c => c.is_active) ?? matches[0]
    const names = chosen.map(t => t.label).join(' + ')
    if (combo) place = { name: names, min: null, max: combo.max_covers }
    else {
      lines.push(`${names} isn't one of the venue's combinations: it is added to them`)
      const seats = chosen.reduce((sum, t) => sum + Number(t.max_covers ?? 0), 0)
      place = { name: names, min: null, max: seats }
    }
  }
  if (place && n > 0 && (n < Number(place.min ?? 1) || n > Number(place.max ?? n))) {
    lines.push(`${n} ${n === 1 ? 'person' : 'people'} at ${place.name}, which seats ${seatsText(place.min, place.max)}`)
  }
  return lines
}
