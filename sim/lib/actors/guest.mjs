// Widget guests (docs/SIMULATOR.md section 5, step 3): before the service,
// each planned guest books the service date through /widget-api, as the
// reservations widget does, or leaves its hold. No email, no phone (D11).

import { actor } from '../http.mjs'
import { toMins } from '../clock.mjs'
import { zonedInstant } from '../../../shared/localInfo.js'
import { addBooking, addFailure } from '../ledger.mjs'

/** The open slot nearest a wish (service minutes), earlier first on a tie. */
export function nearestSlot(rows, wish) {
  const open = rows.filter(r => r.available && (r.table_id || r.combination_id) && r.slot_time)
  open.sort((a, b) => Math.abs(toMins(a.slot_time) - wish) - Math.abs(toMins(b.slot_time) - wish) || toMins(a.slot_time) - toMins(b.slot_time))
  return open[0] || null
}

async function bookOne(world, g) {
  const { http, v, date, ledger } = world
  const who = actor('guest-' + g.n, 100 + g.n, world.pin ? world.pin('guest', g.n) : 0)
  const W = `/widget-api/venues/${v.venueId}`
  await http.call(who, 'GET', W)
  await http.call(who, 'GET', `${W}/schedule-summary`)
  // A guest told the time was just taken looks at the times again once.
  let hold = null
  for (let attempt = 1; attempt <= 2 && !hold; attempt++) {
    const { data } = await http.call(who, 'GET', `${W}/slots?date=${date}&covers=${g.covers}`)
    const rows = Array.isArray(data) ? data : data?.slots || []
    const slot = nearestSlot(rows, g.wish)
    if (!slot) {
      ledger.turnedAway.push({ who: g.name, covers: g.covers, why: 'no free slot' })
      return
    }
    const starts_at = zonedInstant(date, slot.slot_time, v.timezone).toISOString()
    const tried = await http.call(who, 'POST', `${W}/holds`, {
      body: { starts_at, covers: g.covers, guest_name: g.name, table_id: slot.table_id ?? null, combination_id: slot.combination_id ?? null },
      // 409 is the time taken. A 422 (covers, a deposit, the cutoff) is never
      // right for S1's set-up, so it is an unexpected answer (A7), not a turn-away.
      expect: [201, 409],
    })
    if (tried.status === 201) hold = tried
    else if (attempt === 2) {
      ledger.turnedAway.push({ who: g.name, covers: g.covers, why: tried.status + ' ' + (tried.data?.error || '') })
      return
    }
  }
  if (g.kind === 'leave') {
    await http.call(who, 'DELETE', `${W}/holds/${hold.data.id}`, { expect: [200, 204] })
    ledger.leftHolds++
    return
  }
  const { data: b } = await http.call(who, 'POST', `${W}/holds/${hold.data.id}/confirm`, { body: {}, expect: [200, 201] })
  addBooking(ledger, { id: b.id, source: 'widget', plan_n: g.n, name: g.name, covers: b.covers ?? g.covers, starts_at: b.starts_at, status: b.status || 'confirmed' })
}

/** Every planned widget guest, a few at a time. */
export async function bookGuests(world, { together = 4 } = {}) {
  const queue = [...world.plan.guests]
  const workers = Array.from({ length: together }, async () => {
    while (queue.length) {
      const g = queue.shift()
      try { await bookOne(world, g) } catch (err) { addFailure(world.ledger, g.name, 'booking', err) }
    }
  })
  await Promise.all(workers)
}
