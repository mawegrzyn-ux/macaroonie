// Online collection orders (docs/SIMULATOR.md 9.4, stories 2 and 3). The
// guest, through /order-api as the ordering page does: the venue page (its
// menus, payment methods and privacy fingerprint), the day's collection
// times, the order for `asap` (every online order in a compressed run is
// asap: D-d), and for the demo gateway the payment confirmed (succeed, or
// fail for the planned share: that guest leaves). A 422 slot_unavailable is
// a turn-away; any other answer the page would not expect is A7's.
//
// The office side, by an actor of its own (v07/orders): once the kitchen has
// finished an order, the bump moves it to ready after the reply, so it reads
// the order every 2 s for up to 30 s until it is ready; then a pay-at-venue
// order is marked paid (cash or the card terminal, as planned) and the order
// is completed, as staff do at collection.

import { setTimeout as sleep } from 'node:timers/promises'
import { dishesOf } from '../scenario.mjs'
import { addFailure, addOnline, ONLINE_VAT_RATE } from '../ledger.mjs'
import { noteStart } from '../load.mjs'

/** How often, and for how long, the office reads an order waiting for ready (story 3). */
export const READY_POLL_MS = 2000
export const READY_WAIT_MS = 30000

/**
 * The orders desk's own timeout, as the failure says it (S4's review round:
 * it said the kitchen did not finish, which read as Macaroonie's kitchen
 * failing). The desk waits the order's cook time on the run's clock and a
 * minute; past that it stops, whatever the kitchen screen does later.
 */
export function kitchenNotFinished(orderNumber, waitMs) {
  return `The kitchen screen had not finished order ${orderNumber} after ${Math.round(waitMs / 1000)} s (its cook time on the run's clock and a minute), so the orders desk stopped waiting`
}

/** An online guest's email: never deliverable (D-g). */
export const onlineEmail = (world, n) => `online-${world.tag}-${n}@sim.invalid`

/** The dishes on the ordering page by name: [{ id, name, price_pence, vat_rate }]. */
export function pageItems(page) {
  return (page?.menus || []).flatMap(m => (m.sections || []).flatMap(s => s.items || []))
}

/** The order body the ordering page sends (orderApi.js OrderBody). */
export function orderBody(world, o, lines, fingerprint) {
  return {
    lines: lines.map(l => ({ item_id: l.item_id, qty: l.qty })),
    when: 'asap',
    customer: { name: 'Online guest ' + o.n, email: onlineEmail(world, o.n), phone: '07700 900' + String(o.n).padStart(3, '0') },
    data_consent: true,
    ...(fingerprint ? { consent_words: fingerprint } : {}),
    payment_method: o.method,
  }
}

/** A 422 that is a turn-away: no collection time left (orderSvc.js createOrder). */
export const isTurnAway = (status, data) => status === 422 && data?.code === 'slot_unavailable'

/**
 * One online guest's order. Returns the ledger row (state placed, declined
 * or turned_away); a fault is thrown for the caller to record.
 */
export async function orderOnline(world, o) {
  const { http, v, ledger } = world
  const who = world.onlineWho(o.n)
  const prices = new Map(dishesOf(world.s).map(d => [d.name, d.price_pence]))
  const row = addOnline(ledger, {
    n: o.n, who: who.name, base: who.base, method: o.method, collect: o.collect, demo_fail: o.demo_fail,
    cook: o.cook, kitchen: o.kitchen,
    lines: o.lines.map(l => ({ dish: l.dish, qty: l.qty, unit_price: prices.get(l.dish), vat_rate: ONLINE_VAT_RATE })),
  })
  const O = `/order-api/venues/${v.venueId}`
  const { data: page } = await http.call(who, 'GET', O)
  const items = pageItems(page)
  for (const l of row.lines) {
    const it = items.find(i => i.name === l.dish)
    if (!it) throw new Error('The ordering page has no dish named ' + l.dish)
    l.item_id = it.id
  }
  const methods = (page?.ordering?.payment_methods || []).map(m => m.key)
  if (!methods.includes(o.method)) throw new Error('The ordering page does not offer ' + o.method + ' (it offers ' + (methods.join(', ') || 'none') + ')')
  const date = page?.ordering?.today
  row.page_date = date ?? null
  const { data: day } = await http.call(who, 'GET', `${O}/slots?date=${date}`)
  row.asap_offered = !!day?.asap?.available

  const placed = await http.call(who, 'POST', `${O}/orders`, {
    body: orderBody(world, o, row.lines, page?.privacy?.fingerprint), expect: [201], allow: isTurnAway,
  })
  if (placed.status === 422) {
    row.state = 'turned_away'
    ledger.onlineTurnedAway.push({ who: who.name, n: o.n, why: placed.data?.error || 'slot_unavailable' })
    return row
  }
  row.token = placed.data?.token ?? null
  row.order_number = placed.data?.order_number ?? null
  row.statuses.push({ status: placed.data?.status ?? null, at: Date.now(), by: 'guest' })
  if (!row.token) throw new Error('The order was answered without a token')

  if (o.method === 'demo') {
    const pay = placed.data?.payment
    if (!pay?.payment_id) throw new Error('The demo gateway gave no payment to confirm')
    row.payment_id = pay.payment_id
    const outcome = o.demo_fail ? 'fail' : 'succeed'
    const { data: after } = await http.call(who, 'POST', `/order-api/orders/${row.token}/payments/${pay.payment_id}/confirm`, { body: { outcome } })
    row.attempts.push({ outcome, amount: pay.amount_pence ?? null, status: after?.status ?? null, payment_status: after?.payment_status ?? null, at: Date.now() })
    if (o.demo_fail) {
      row.state = 'declined'
      return row
    }
  }
  row.state = 'placed'
  return row
}

/**
 * The office side of the online orders (story 3): one actor per venue
 * (world.who('orders')). collect(row) runs one order to the end; the order's
 * id is found in the venue's list of the day by its token (the guest's page
 * has no id), once for every order the list holds.
 */
export function makeOrdersDesk(world) {
  const office = world.ordersOffice
  const ids = new Map()
  const V = world.v.venueId

  async function idOf(row) {
    if (ids.has(row.token)) return ids.get(row.token)
    const answer = await office.call('GET', `/api/orders?venue_id=${V}&include_unpaid=1`)
    for (const x of answer?.orders || []) if (x.public_token) ids.set(x.public_token, x.id)
    if (!ids.has(row.token)) throw new Error('Order ' + row.order_number + ' is not in the venue\'s orders of the day')
    return ids.get(row.token)
  }

  async function collect(row, { kitchenWaitMs }) {
    row.id = await idOf(row)
    // The kitchen finishes it first (on the fast clock); ready comes after the bump's reply.
    const until = Date.now() + kitchenWaitMs
    while (!row.kitchen.length && Date.now() < until) await sleep(250)
    if (!row.kitchen.length) throw new Error(kitchenNotFinished(row.order_number, kitchenWaitMs))
    let order = null
    const readyBy = Date.now() + READY_WAIT_MS
    for (;;) {
      order = await office.call('GET', `/api/orders/${row.id}`)
      row.service_date = order?.service_date ?? row.service_date
      if (order?.status === 'ready' || Date.now() >= readyBy) break
      await sleep(READY_POLL_MS)
    }
    row.statuses.push({ status: order?.status ?? null, at: Date.now(), by: 'office' })
    if (order?.status !== 'ready') throw new Error(`Order ${row.order_number} was not ready ${READY_WAIT_MS / 1000} s after the kitchen finished it (${order?.status})`)
    if (row.method === 'pay_at_venue') {
      const paid = await office.call('POST', `/api/orders/${row.id}/mark-paid`, { method: row.collect })
      row.paid = { method: row.collect, amount: Number(paid?.paid_pence) || null }
    } else {
      row.paid = { method: 'demo', amount: row.attempts.at(-1)?.amount ?? null }
    }
    const { order: done } = await office.call('POST', `/api/orders/${row.id}/status`, { to: 'completed' })
    row.statuses.push({ status: done?.status ?? null, at: Date.now(), by: 'office' })
    row.completed = done?.status === 'completed'
    if (!row.completed) throw new Error(`Order ${row.order_number} is ${done?.status} after completing it`)
  }

  return { collect }
}

/** One planned online guest at their moment on the fast clock, then the office side for an order placed. */
export async function onlineGuest(world, o) {
  try {
    noteStart(world.starts, await world.clock.until(o.at))
    const row = await orderOnline(world, o)
    if (row.state !== 'placed') return
    // The kitchen's cook time on the fast clock, and a minute for the sync to bring it in.
    const kitchenWaitMs = world.clock.realMs(o.cook?.[0] ?? 8) + 60000
    await world.ordersDesk.collect(row, { kitchenWaitMs })
  } catch (err) {
    addFailure(world.ledger, 'online order ' + o.n, 'online', err)
  }
}
