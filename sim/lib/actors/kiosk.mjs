// Self-order kiosks (docs/SIMULATOR.md 9.4, story 5). Each kiosk is paired
// with settings naming the venue's stream and its own test card machine (made
// in pass 1); its config is read once, at pairing. A guest builds the order
// with kioskOrder() from shared/kiosk.js, as the kiosk app does
// (pos/src/kiosk/store.js placeOrder). By card: the totals first, a payment
// started on the card machine (POST /pos-api/card/payments) and the test
// card tapped (POST .../:id/test); approved, the order's events go with a
// card_integrated payment naming the attempt; declined, one more try when the
// plan says so, else the guest leaves and nothing is sent. A tap answered
// otherwise than the plan asked (a decline approved) is a fault of the kiosk
// step, and the order is not placed. To pay at the
// counter: the order goes without a payment, and the counter takes the cash
// once the guest walks there (counter.mjs).
//
// One guest at a time per kiosk (9.4, added in the attack round): a kiosk is
// one screen and its card machine refuses a second payment while one is
// pending (409 busy). A guest whose moment comes while the kiosk is busy
// waits in the kiosk's queue; the wait, from the plan's moment to the start
// of the order, is kept per order.

import { kioskOrder } from '../../../shared/kiosk.js'
import { nextNumbers } from '../../../shared/pos/numbers.js'
import { send, ulid } from '../events.mjs'
import { addCheck, addFailure, addKioskOrder } from '../ledger.mjs'
import { noteStart } from '../load.mjs'
import { dishesOf } from '../scenario.mjs'
import { payKioskAtCounter } from './counter.mjs'

/**
 * A kiosk's queue: run(task) starts each task only once the one before it
 * has ended, in the order they were given. active and most_at_once say how
 * many ran together (never more than one).
 */
export function makeKioskQueue() {
  let tail = Promise.resolve()
  const q = {
    waiting: 0, active: 0, most_at_once: 0, served: 0,
    run(task) {
      const before = tail
      let release
      tail = new Promise(resolve => { release = resolve })
      q.waiting++
      return before.then(async () => {
        q.waiting--
        q.active++
        q.most_at_once = Math.max(q.most_at_once, q.active)
        try {
          return await task()
        } finally {
          q.active--
          q.served++
          release()
        }
      })
    },
  }
  return q
}

/** The basket as the kiosk app holds it: one entry per dish of the plan, found in the kiosk's config by name. */
export function kioskBasket(config, lines) {
  const items = Object.values(config?.items || {})
  return lines.map((l, i) => {
    const it = items.find(x => x.name === l.dish)
    if (!it) throw new Error('The kiosk has no dish named ' + l.dish)
    return { key: 'k' + (i + 1), item_id: it.id, selection: { choices: {} }, qty: l.qty }
  })
}

/** The kiosk's order type for a take away order: the tenant's Take out when its stream offers it, else its default, else the first. */
export function kioskOrderType(config, takeOut) {
  const types = config?.order_types || []
  return (types.find(t => t.id === takeOut) || types.find(t => t.is_default) || types[0])?.id || takeOut || null
}

/** The card results a plan's order taps, in turn: approve; or decline, then approve when the guest tries again. */
export function cardResults(o) {
  if (o.method !== 'card') return []
  if (!o.decline) return ['approve']
  return o.retry ? ['decline', 'approve'] : ['decline']
}

/**
 * One guest's order at the kiosk, from the start of their turn to the
 * order's answer. Returns the ledger row. Throws a fault for the caller.
 */
export async function orderAtKiosk(world, kiosk, o, row) {
  const { ledger, v } = world
  row.started_at = Date.now()
  row.wait_ms = row.arrived_at != null ? row.started_at - row.arrived_at : 0
  const config = kiosk.config
  if (!config?.stream?.id) throw new Error(kiosk.name + ' has no revenue stream in its config')
  const device = { id: kiosk.id, venue_id: v.venueId, short_code: config.device?.short_code || null, name: kiosk.name }
  const basket = kioskBasket(config, o.lines)
  const orderType = kioskOrderType(config, v.takeOut)
  const checkId = ulid()
  row.check_id = checkId
  const base = { device, checkId, newId: ulid, order_type_id: orderType, name: 'Kiosk guest ' + o.n, receipt: false }

  // A card: the totals first, then each attempt on the kiosk's own card machine.
  let approved = null
  if (o.method === 'card') {
    const first = kioskOrder(config, basket, { ...base, payment: null, send: false })
    if (!first.ok) throw new Error('The kiosk could not make the order: ' + first.error)
    const amount = first.totals.total
    for (const result of cardResults(o)) {
      const a = { payment_id: ulid(), card_payment_id: null, result, amount, status: null, started_at: Date.now(), ended_at: null }
      row.attempts.push(a)
      const { data: started } = await kiosk.post('/pos-api/card/payments', { payment_id: a.payment_id, amount })
      a.card_payment_id = started?.id ?? null
      if (!a.card_payment_id) throw new Error('The card machine gave no payment to tap')
      const { data: done } = await kiosk.post(`/pos-api/card/payments/${a.card_payment_id}/test`, { result })
      a.status = done?.status ?? null
      a.card_text = done?.card_text ?? null
      a.ended_at = Date.now()
      // The answer must be the one the plan asked for: a decline answered
      // approved is a fault, never a payment (A11 holds the read-back to the
      // planned result too).
      if (result === 'decline' && a.status !== 'declined') throw new Error(`The test card was asked to decline and answered ${a.status}`)
      if (result === 'approve' && a.status !== 'approved') throw new Error(`The test card was not approved (${a.status})`)
      if (a.status === 'approved') { approved = a; break }
    }
    if (!approved) {
      // Declined and not tried again: the guest leaves, nothing is sent.
      row.state = 'declined'
      return row
    }
  }

  // The kiosk numbers its own orders when it places them (shared/pos/numbers.js).
  const nums = nextNumbers(kiosk.numbers, { date: config.trading_day || world.tillDate, counter: true, range: config.device?.settings?.order_numbers || null })
  kiosk.numbers = nums.numbers
  const payment = approved
    ? { id: approved.payment_id, card_payment_id: approved.card_payment_id, ref: approved.card_text, label: config.card_machine?.name || null }
    : null
  const r = kioskOrder(config, basket, { ...base, number: nums.number, order_no: nums.order_no, payment, send: false })
  if (!r.ok) throw new Error('The kiosk could not make the order: ' + r.error)

  // The ledger's check: the lines at the scenario's prices (the independent
  // truth: A3 compares the server's lines with them), in the plan's order.
  const prices = new Map(dishesOf(world.s).map(d => [d.name, d.price_pence]))
  const check = addCheck(ledger, {
    id: checkId, mode: 'counter', device: kiosk.name, server_id: kiosk.id, order_type_id: orderType,
    revenue_stream_id: config.stream.id, number: nums.number, order_no: nums.order_no ?? null,
    plan: { cook: o.cook, kitchen: o.kitchen }, kiosk: { n: o.n, key: kiosk.key, method: o.method },
  })
  const lineEvents = r.events.filter(e => e.type === 'line.added')
  const lines = lineEvents.map((e, i) => ({ ...e.payload.line, unit_price: prices.get(o.lines[i].dish), name: o.lines[i].dish, round: 0 }))
  const sent = r.events.find(e => e.type === 'lines.sent')
  const paid = r.events.find(e => e.type === 'payment.added')
  try {
    await send(ledger, kiosk, r.events)
  } catch (err) {
    if (ledger.events.some(e => e.id === r.events[0].id && e.ok)) { check.opened = true; check.lines.push(...lines) }
    throw err
  }
  check.opened = true
  check.lines.push(...lines)
  if (sent) check.rounds.push({ send_id: sent.payload.send_id, line_ids: sent.payload.line_ids, at: Date.now() })
  if (paid) {
    const p = paid.payload.payment
    check.payments.push({ id: p.id, tender: p.tender, amount: p.amount, tip: 0, card_payment_id: p.card_payment_id ?? null })
    check.closed = true
    row.closed = true
  }
  row.state = 'placed'
  return row
}

/**
 * One planned kiosk guest: at their moment on the fast clock they join the
 * kiosk's queue and order when it is their turn; one paying at the counter
 * then walks there (o.walk service minutes) and the counter takes the cash.
 */
export async function kioskGuest(world, o) {
  const { ledger } = world
  try {
    noteStart(world.starts, await world.clock.until(o.at))
    const kiosks = world.v.kiosks || []
    const kiosk = kiosks[o.kiosk % kiosks.length]
    if (!kiosk) throw new Error('The venue has no kiosk')
    const prices = new Map(dishesOf(world.s).map(d => [d.name, d.price_pence]))
    const row = addKioskOrder(ledger, {
      n: o.n, kiosk: kiosk.key, device_id: kiosk.id, method: o.method, decline: o.decline, retry: o.retry,
      lines: o.lines.map(l => ({ dish: l.dish, qty: l.qty, unit_price: prices.get(l.dish) })),
      arrived_at: Date.now(),
    })
    await world.kioskQueues[kiosk.key].run(() => orderAtKiosk(world, kiosk, o, row))
    if (row.state !== 'placed' || o.method !== 'counter') return
    await world.clock.pause(o.walk || 0)
    await payKioskAtCounter(world, ledger.checks[row.check_id], o)
    row.closed = true
  } catch (err) {
    addFailure(ledger, 'kiosk order ' + o.n, 'kiosk', err)
  }
}
