// The host (docs/SIMULATOR.md section 5, step 4, and D5): reads the
// bookings back, checks no two occupying bookings share a table (A2, at the
// moment of each allocation), sets statuses, and books walk-ins through the
// staff hold path.

import { zonedInstant } from '../../../shared/localInfo.js'
import { fromMins, slotFloor } from '../clock.mjs'
import { FREEING, addBooking, findOverlaps, placeBooking, setBookingStatus } from '../ledger.mjs'

/** Every booking on the service date (200 a page). */
export async function readBookings(world) {
  const out = []
  for (let offset = 0; ; offset += 200) {
    const rows = await world.host.call('GET', `/api/bookings?venue_id=${world.v.venueId}&date=${world.date}&limit=200&offset=${offset}`)
    out.push(...rows)
    if (rows.length < 200) return out
  }
}

/**
 * Re-reads the bookings, takes the server's tables into the ledger, and
 * records any two occupying bookings that share a table (A2). when: a label
 * for the report.
 */
export async function checkOccupancy(world, when) {
  const rows = await readBookings(world)
  for (const r of rows) placeBooking(world.ledger, r)
  const occupying = rows.filter(r => !FREEING.has(r.status)).map(r => ({
    id: r.id, table_id: r.table_id, combination_id: r.combination_id,
    starts_at: new Date(r.starts_at).toISOString(), ends_at: new Date(r.ends_at).toISOString(),
  }))
  const seen = world.ledger.overlaps
  for (const o of findOverlaps(occupying, { combos: world.v.combos, unallocated: new Set(world.v.unallocated) })) {
    if (!seen.some(x => x.a === o.a && x.b === o.b)) seen.push({ ...o, when })
  }
  return rows
}

export async function setStatus(world, id, status) {
  await world.host.call('PATCH', `/api/bookings/${id}/status`, { status })
  setBookingStatus(world.ledger, id, status)
}

/**
 * A walk-in (D5): the service date at the service clock's time rounded down
 * to the slot, the staff free times, a staff hold on that row's table or
 * combination (no move_others), then a walk-in booking. Returns the booking
 * id, or null when turned away.
 */
export async function walkIn(world, w) {
  const { v, date, s, ledger } = world
  const at = slotFloor(w.at, s.service.slot_mins)
  const target = zonedInstant(date, fromMins(at), v.timezone).getTime()
  const free = await world.host.call('GET', `/api/bookings/slots?venue_id=${v.venueId}&date=${date}&covers=${w.covers}&moves=false`)
  const rows = Array.isArray(free) ? free : free?.slots || []
  const row = rows.find(r => Date.parse(r.slot_time) === target && (r.table_id || r.combination_id))
  if (!row) {
    ledger.turnedAway.push({ who: w.name, covers: w.covers, why: 'no free table at ' + fromMins(at) })
    return null
  }
  const place = row.combination_id ? { combination_id: row.combination_id } : { table_id: row.table_id }
  const hold = await world.http.call(world.host.who, 'POST', '/api/bookings/holds', {
    auth: world.host.auth, tenant: v.tenantId,
    body: { venue_id: v.venueId, ...place, starts_at: new Date(target).toISOString(), covers: w.covers, guest_name: w.name },
    expect: [201, 409],
  })
  if (hold.status === 409) {
    ledger.turnedAway.push({ who: w.name, covers: w.covers, why: '409 on the hold' })
    return null
  }
  const made = await world.http.call(world.host.who, 'POST', '/api/bookings', {
    auth: world.host.auth, tenant: v.tenantId, body: { hold_id: hold.data.id, walk_in: true }, expect: [201, 409],
  })
  if (made.status === 409) {
    ledger.turnedAway.push({ who: w.name, covers: w.covers, why: '409 on the booking' })
    return null
  }
  const b = made.data
  addBooking(ledger, {
    id: b.id, source: 'walk_in', plan_n: w.n, name: w.name, covers: b.covers, table_id: b.table_id,
    combination_id: b.combination_id, starts_at: b.starts_at, ends_at: b.ends_at, status: b.status,
  })
  return b.id
}
