// src/components/bookings/timelineDrag.js
//
// What a drag on the office Timeline does to a booking (outstanding 740): the
// new start and table, the words on the dragged tile, the line after the drop
// and its Undo. No React and no alias imports: the API tests read this file.
//
// The fault it answers: the time came from the pointer's travel plus what the
// grid had scrolled, and the grid scrolled by itself once the pointer was in
// its right-hand fifth, so one row down with a 3 px wobble moved a booking
// from 19:00 to 23:15. Now the time changes only after the pointer itself has
// moved sideways, and the grid scrolls sideways only for a deliberate drag.

import { tableIdsOf } from '../../../../shared/bookingTables.js'

const STEP_MINS = 15
/** Sideways travel of the pointer under this is a wobble: the time is kept. */
export const WOBBLE_PX = 16
/** The grid scrolls sideways only once the pointer has gone this far towards an edge... */
export const SCROLL_AFTER_PX = 48
/** ...and is this close to it, or past it. */
export const EDGE_PX = 48

/**
 * dnd-kit's own scrolling while dragging: up and down as before, never
 * sideways (a negative share puts that edge far outside the grid). Sideways is
 * sideScroll()'s: dnd-kit starts on any movement towards an edge, and its
 * speed has no limit past the edge.
 */
export const DRAG_AUTO_SCROLL = { threshold: { x: -1000, y: 0.2 } }

/**
 * Which way the grid scrolls sideways now: 1 right, -1 left, 0 not at all.
 * `travel` is the pointer's own sideways travel since the press, `x` where it
 * is, `left` and `right` the edges of the hours in view.
 */
export function sideScroll({ travel, x, left, right }) {
  if (travel >= SCROLL_AFTER_PX && x > right - EDGE_PX) return 1
  if (travel <= -SCROLL_AFTER_PX && x < left + EDGE_PX) return -1
  return 0
}

/**
 * The minutes a drag moves the start by, in steps of 15. Until the pointer
 * itself has moved sideways the time is kept, whatever the grid scrolled;
 * after that it follows the tile over the hours (the pointer's travel and the
 * scroll). `sideways` is the last answer's, so coming back towards the press
 * after a scroll doesn't jump back to the old time.
 */
export function dragMinutes({ travel, scrolled = 0, sideways = false, hourWidth }) {
  const on = sideways || Math.abs(travel) >= WOBBLE_PX
  const steps = on ? Math.round(((travel + scrolled) / hourWidth) * (60 / STEP_MINS)) : 0
  return { sideways: on, mins: steps * STEP_MINS || 0 }
}

/**
 * What letting go now saves. `row` is the table row under the tile
 * ({ tableId, isUnallocated }) or null: off the rows, and on the Unallocated
 * row, nothing is saved and the booking stays where it is.
 */
export function dropOf({ booking, row = null, mins = 0 }) {
  const own = tableIdsOf(booking)
  const onTable = !!row && !row.isUnallocated
  const newTable = onTable && !own.includes(row.tableId)
  const shift = onTable ? mins * 60_000 : 0
  return {
    booking,
    newTable,
    tableIds: newTable ? [row.tableId] : own,
    startsAt: new Date(new Date(booking.starts_at).getTime() + shift).toISOString(),
    endsAt: new Date(new Date(booking.ends_at).getTime() + shift).toISOString(),
    saves: newTable || shift !== 0,
  }
}

/** Two drops that save the same thing (so a drag draws only when that changes). */
export const sameDrop = (a, b) => !!a && !!b && a.booking.id === b.booking.id && a.startsAt === b.startsAt && a.tableIds.join() === b.tableIds.join()

const labels = (ids, tables) => ids.map(id => tables.find(t => t.id === id)?.label ?? '?').join(' + ')

/**
 * The dragged tile's words: '19:00 to 20:30 · T3'. A party too big for the
 * table is joined to more tables by the server (or refused): 'T3 + more'.
 * `clock` turns an instant into the venue's HH:MM.
 */
export function dropWords(drop, tables, clock) {
  const table = drop.newTable ? tables.find(t => t.id === drop.tableIds[0]) : null
  const more = table && drop.booking.covers > table.max_covers ? ' + more' : ''
  return `${clock(drop.startsAt)} to ${clock(drop.endsAt)} · ${labels(drop.tableIds, tables)}${more}`
}

/**
 * The line after a move, or after its Undo (`back`). `booking` and `others`
 * (moved to make room) are the rows as they are now.
 */
export function movedWords({ booking, others = [], back = false }, tables, clock) {
  const at = b => (b.table_is_unallocated ? null : labels(tableIdsOf(b), tables))
  const when = `${clock(booking.starts_at)} to ${clock(booking.ends_at)}`
  if (back) {
    return (at(booking) ? `Put ${booking.guest_name} back on ${at(booking)}, ${when}.` : `Put back: ${booking.guest_name} has no table yet, ${when}.`)
      + (others.length ? ` ${others.map(o => (at(o) ? `${o.guest_name} is back on ${at(o)}` : `${o.guest_name} has no table again`)).join(', ')}.` : '')
  }
  return (at(booking) ? `Moved ${booking.guest_name} to ${at(booking)}, ${when}.` : `${booking.guest_name} has no table yet, ${when}.`)
    + (others.length ? ` To make room: ${others.map(o => (at(o) ? `${o.guest_name} moved to ${at(o)}` : `${o.guest_name} has no table now`)).join(', ')}.` : '')
}

const samePlace = (a, b) => a.table_id === b.table_id && (a.combination_id ?? null) === (b.combination_id ?? null)
  && +new Date(a.starts_at) === +new Date(b.starts_at) && +new Date(a.ends_at) === +new Date(b.ends_at)

/**
 * Put a move back: the booking on its old tables at its old time, then
 * everyone who was moved to make room. Every step is a route that checks the
 * place is free, so an Undo never double-books: it stops with the API's
 * message. `get(path)` and `patch(path, body)` are the API client's; `before`
 * is the booking as it was, `after` the row the move answered, `displaced` the
 * others as they were and `others` as the move left them. Any of them changed
 * since, here or on another screen, and nothing is put back.
 */
export async function undoMove({ get, patch }, { before, after, displaced = [], others = [] }) {
  const path = (b, what) => `/bookings/${b.id}/${what}`
  const left = [after, ...others]
  const now = await Promise.all(left.map(b => get(`/bookings/${b.id}`)))
  const moved = left.find((b, i) => !samePlace(b, now[i]))
  if (moved) throw new Error(`${moved.guest_name || 'the booking'} has been changed since`)
  const place = b => (b.combination_id ? { combination_id: b.combination_id } : { table_id: b.table_id })
  const starts_at = new Date(before.starts_at).toISOString()
  let exact = (before.combination_id ?? null) === (after.combination_id ?? null)
  if (displaced.length && !before.table_is_unallocated) {
    // Someone moved to make room may sit on the old table now: make room again,
    // but only by moving those same bookings.
    const body = { target_table_id: before.table_id, starts_at }
    const inWay = (await patch(path(before, 'relocate'), { ...body, dry_run: true })).displaced.map(d => d.id)
    if (inWay.some(id => !displaced.some(d => d.id === id))) throw new Error('Another booking has the old table now')
    await patch(path(before, 'relocate'), { ...body, expect_displaced: inWay })
    exact = false
  } else {
    await patch(path(before, 'move'), { table_id: before.table_id, starts_at })
  }
  if (!exact) await patch(path(before, 'tables'), place(before))
  for (const d of displaced) await patch(path(d, 'tables'), place(d))
}
