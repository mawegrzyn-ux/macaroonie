// Counter orders (docs/SIMULATOR.md section 5, step 4): take away, paid up
// front, one batch on the Counter till: open, lines, send, pay, close.

import { send } from '../events.mjs'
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
