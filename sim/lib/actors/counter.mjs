// Counter orders (docs/SIMULATOR.md section 5, step 4): take away, paid up
// front, one batch on the Counter till: open, lines, send, pay, close. From
// S3a the counter also takes the cash for a kiosk order paid at the counter
// (9.4 story 5): send, pay and close the kiosk's check in one batch.

import { event, send, ulid } from '../events.mjs'
import { checkTotal } from '../ledger.mjs'
import { cashTendered } from '../plan.mjs'
import { openCheckEvents, payEvents, roundEvents } from './server.mjs'

export async function serveCounter(world, o) {
  // Orders in turn over the venue's counters (9.3: the template's devices).
  const counters = world.v.counters || [world.v.devices.counter]
  const counter = counters[(o.n - 1) % counters.length]
  const server = world.v.staff.servers[o.server % world.v.staff.servers.length]
  const { check, events } = openCheckEvents(world, counter, {
    mode: 'counter', server, order_type_id: world.v.takeOut, plan: { cook: o.cook, kitchen: o.kitchen },
  })
  const round = roundEvents(world, counter, check, o.rounds[0])
  // The payment is worked out from the lines, so they go in the ledger first;
  // if the batch is refused, the check stays not opened in the ledger.
  round.commit()
  const pay = payEvents(check, o)
  try {
    await send(world.ledger, counter, [...events, ...round.events, ...pay.events])
  } catch (err) {
    // Events are sequenced one by one: the check may be open even so.
    if (world.ledger.events.some(e => e.id === events[0].id && e.ok)) check.opened = true
    throw err
  }
  check.opened = true
  pay.commit()
  return check
}

/**
 * The events that take a kiosk order's cash at the counter: its lines sent to
 * the kitchen (the kiosk's design sends a counter order only once paid:
 * send_counter is off by default), the cash (rounded up to a note) and the
 * close, by a server on the counter till.
 */
export function kioskCounterEvents(check, server) {
  const total = checkTotal(check)
  const send_id = ulid()
  const line_ids = check.lines.map(l => l.id)
  const payment = { id: ulid(), tender: 'cash', amount: total, tendered: cashTendered(total) }
  const events = [
    event('lines.sent', { check_id: check.id, staff_id: server, payload: { send_id, line_ids } }),
    event('payment.added', { check_id: check.id, staff_id: server, payload: { payment } }),
    event('check.closed', { check_id: check.id, staff_id: server, payload: {} }),
  ]
  const commit = () => {
    check.rounds.push({ send_id, line_ids, at: Date.now() })
    check.payments.push({ id: payment.id, tender: 'cash', amount: total, tip: 0, tendered: payment.tendered, by: server })
    check.closed = true
  }
  return { events, commit }
}

/** A kiosk order paid at the counter (o: the plan's kiosk order): the counter in turn, the planned server. */
export async function payKioskAtCounter(world, check, o) {
  const counters = world.v.counters || [world.v.devices.counter]
  const counter = counters[(o.n - 1) % counters.length]
  const server = world.v.staff.servers[(o.server || 0) % world.v.staff.servers.length]
  const pay = kioskCounterEvents(check, server)
  await send(world.ledger, counter, pay.events)
  pay.commit()
  return check
}
