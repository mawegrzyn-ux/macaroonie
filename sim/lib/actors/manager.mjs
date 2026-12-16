// The manager closes the day (docs/SIMULATOR.md section 5, step 5): no
// check left open, then day.closed from the Till with the cash the ledger
// says is in the drawer (cash payments plus cash tips: dayFigures()'s
// cash_expected).

import { setTimeout as sleep } from 'node:timers/promises'
import { event, send } from '../events.mjs'
import { expectedDay } from '../ledger.mjs'

export async function closeDay(world) {
  const till = world.v.devices.till
  const { data } = await till.get('/pos-api/checks?status=open')
  const open = Array.isArray(data) ? data : data?.checks || []
  if (open.length) throw new Error(open.length + ' check(s) still open: ' + open.map(c => c.id).join(', '))
  const declared_cash = expectedDay(world.ledger).cash_expected
  const [entry] = await send(world.ledger, till, [event('day.closed', { staff_id: world.v.staff.manager, payload: { declared_cash } })])
  // The sockets hear the last pos.seq.
  await sleep(1500)
  return { day_id: entry.day_id, declared_cash }
}
