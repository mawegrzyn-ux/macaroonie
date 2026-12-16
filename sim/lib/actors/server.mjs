// Servers on the till (docs/SIMULATOR.md section 5, step 4): open a check,
// send each round to the kitchen, take the payment and close. The counter
// uses the same pieces in one batch. Every event goes through events.send().

import { nextNumbers } from '../../../shared/pos/numbers.js'
import { event, lineFor, send, ulid } from '../events.mjs'
import { addCheck, checkTotal } from '../ledger.mjs'
import { cashTendered, tipOn } from '../plan.mjs'

/** The check.opened event and the ledger's check (not yet opened: the answer decides). */
export function openCheckEvents(world, device, { mode, table_id = null, covers = null, booking_id = null, server, order_type_id, plan }) {
  const counter = mode === 'counter'
  const range = device.config?.device?.settings?.order_numbers || null
  const n = nextNumbers(device.numbers, { date: world.tillDate, counter, range })
  device.numbers = n.numbers
  const check = addCheck(world.ledger, {
    id: ulid(), mode, device: device.name, table_id, covers, booking_id, server_id: server,
    order_type_id, revenue_stream_id: world.v.streamId, number: n.number, order_no: n.order_no, plan,
  })
  const payload = {
    mode, ...(table_id ? { table_id } : {}), ...(covers != null ? { covers } : {}),
    revenue_stream_id: world.v.streamId, order_type_id, server_id: server, number: n.number,
    ...(n.order_no != null ? { order_no: n.order_no } : {}),
    number_code: device.config?.device?.short_code || null,
  }
  return { check, events: [event('check.opened', { check_id: check.id, staff_id: server, payload })] }
}

/** line.added per dish and one lines.sent; the round goes in the ledger once accepted. */
export function roundEvents(world, device, check, round) {
  const lines = round.map(({ dish, qty }) => {
    const d = world.dishes[dish]
    if (!d) throw new Error('No till dish named ' + dish)
    return lineFor(d.item, qty, d.price, check, device.config)
  })
  const send_id = ulid()
  const events = [
    ...lines.map(line => event('line.added', { check_id: check.id, staff_id: check.server_id, payload: { line } })),
    event('lines.sent', { check_id: check.id, staff_id: check.server_id, payload: { send_id, line_ids: lines.map(l => l.id) } }),
  ]
  const commit = () => {
    check.lines.push(...lines.map((l, i) => ({ ...l, round: check.rounds.length, name: round[i].dish })))
    check.rounds.push({ send_id, line_ids: lines.map(l => l.id), at: Date.now() })
  }
  return { events, commit }
}

/** payment.added for the whole bill (cash rounded up to a note, card with a ref and maybe a tip) and check.closed. */
export function payEvents(check, { tender, tip_pct }) {
  const total = checkTotal(check)
  const tip = tender === 'card_external' ? tipOn(total, tip_pct) : 0
  const payment = {
    id: ulid(), tender, amount: total,
    ...(tip ? { tip } : {}),
    ...(tender === 'cash' ? { tendered: cashTendered(total) } : { ref: 'SIM-' + check.id.slice(-8) }),
  }
  const events = [
    event('payment.added', { check_id: check.id, staff_id: check.server_id, payload: { payment } }),
    event('check.closed', { check_id: check.id, staff_id: check.server_id, payload: {} }),
  ]
  const commit = () => {
    check.payments.push({ id: payment.id, tender, amount: total, tip, tendered: payment.tendered ?? null })
    check.closed = true
  }
  return { events, commit }
}

/**
 * A seated party at a table, on the Till: open, order, maybe dessert, pay.
 * Dwell times are service minutes on the fast clock. Returns the check.
 */
export async function serveTable(world, p, booking) {
  const { clock, ledger } = world
  // Servers spread over the venue's tills (9.3: the template's devices).
  const tills = world.v.tills || [world.v.devices.till]
  const till = tills[p.server % tills.length]
  const server = world.v.staff.servers[p.server % world.v.staff.servers.length]
  const { check, events } = openCheckEvents(world, till, {
    mode: 'table', table_id: booking.table_id, covers: p.covers, booking_id: booking.id,
    server, order_type_id: world.v.eatIn, plan: { cook: p.cook, kitchen: p.kitchen },
  })
  await send(ledger, till, events)
  check.opened = true

  await clock.pause(p.dwell.order)
  const first = roundEvents(world, till, check, p.rounds[0])
  await send(ledger, till, first.events)
  first.commit()

  await clock.pause(p.dwell.eat)
  if (p.rounds[1]) {
    const sweet = roundEvents(world, till, check, p.rounds[1])
    await send(ledger, till, sweet.events)
    sweet.commit()
    await clock.pause(p.dwell.dessert_eat)
  }

  await clock.pause(p.dwell.pay)
  const pay = payEvents(check, p)
  await send(ledger, till, pay.events)
  pay.commit()
  return check
}
