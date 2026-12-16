// A recorded service that went right (docs/SIMULATOR.md A8), for the
// reconcile and chain tests: one widget booking and one walk-in, one table
// check by card with a tip, one counter check in cash, and every answer the
// read-back gave. Each call gives a fresh copy to put one fault in.

import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { vatIncluded } from '../../../shared/orderPricing.js'
import { addBooking, addCheck, addKioskOrder, addOnline, makeLedger, recordResults, setBookingStatus } from '../../lib/ledger.mjs'
import { dishesOf, loadScenario } from '../../lib/scenario.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
// The recorded service below has one widget booking and one walk-in, so the
// small scenario's own outcome floor (expect) is left out: the defaults ask
// for at least one of each.
const { expect: _floor, ...small } = loadScenario(path.join(here, '..', '..', 'scenarios', 's1-small.json'))
export const scenario = small
const at = (hhmm) => `2026-12-17T${hhmm}:00.000Z`

/** A small service that went right: one table check by card with a tip, one counter check in cash. */
export function world() {
  const dishes = dishesOf(scenario)
  const items = Object.fromEntries(dishes.map((d, i) => ['i' + i, { id: 'i' + i, name: d.name, price_pence: d.price_pence }]))
  const id = name => Object.values(items).find(i => i.name === name).id

  const ledger = makeLedger()
  addBooking(ledger, { id: 'b1', source: 'widget', covers: 2, table_id: 't1', starts_at: at('18:00'), ends_at: at('19:30') }, 1000)
  setBookingStatus(ledger, 'b1', 'seated', 2000)
  setBookingStatus(ledger, 'b1', 'checked_out', 5000)
  addBooking(ledger, { id: 'b2', source: 'walk_in', covers: 2, table_id: 't1', starts_at: at('19:00'), ends_at: at('20:30'), status: 'seated' }, 6000)
  setBookingStatus(ledger, 'b2', 'checked_out', 9000)

  const c1 = addCheck(ledger, { id: 'c1', mode: 'table', device: 'till', table_id: 't1', covers: 2, booking_id: 'b1' })
  c1.lines.push(
    { id: 'l1', item_id: id('Tomato soup'), qty: 2, unit_price: 650, vat_rate: 20 },
    { id: 'l2', item_id: id('Steak frites'), qty: 1, unit_price: 2450, vat_rate: 20 },
  )
  c1.rounds.push({ line_ids: ['l1', 'l2'] })
  c1.kitchen.push({ round: 0, path: 'items' })
  c1.payments.push({ tender: 'card_external', amount: 3750, tip: 375 })
  const c2 = addCheck(ledger, { id: 'c2', mode: 'counter', device: 'counter', covers: null })
  c2.lines.push({ id: 'l3', item_id: id('Chocolate brownie'), qty: 1, unit_price: 750, vat_rate: 20 })
  c2.rounds.push({ line_ids: ['l3'] })
  c2.kitchen.push({ round: 0, path: 'bump' })
  c2.payments.push({ tender: 'cash', amount: 750, tip: 0 })
  for (const c of [c1, c2]) { c.opened = true; c.closed = true }
  recordResults(ledger, 'till', [{ id: 'e1', type: 'check.opened', check_id: 'c1' }, { id: 'e2', type: 'check.closed', check_id: 'c1' }],
    { results: [{ id: 'e1', ok: true, seq: 11 }, { id: 'e2', ok: true, seq: 12 }] })

  const vat = vatIncluded(1300, 20) + vatIncluded(2450, 20) + vatIncluded(750, 20)
  const done = { k1: '2026-12-17T18:20:00Z' }
  const read = {
    expect: { stream_id: 's1', menu_id: 'm1', staff_ids: ['st1', 'st2'], device_ids: ['d1', 'd2'], table_ids: ['t1', 't2'] },
    setup: {
      revenue_streams: [{ id: 's1', menu_ids: ['m1'] }],
      staff: [{ id: 'st1', pos_role_id: 'r1' }, { id: 'st2', role_id: 'r2' }],
      devices: [{ id: 'd1', revoked_at: null }, { id: 'd2', revoked_at: null }],
      tables: [{ id: 't1' }, { id: 't2' }],
    },
    config: { items },
    taxes: [{ dish: 'Tomato soup', context: 'eat in', vat_rate: 20, rate_name: 'Standard' }],
    bookings: [
      { id: 'b1', status: 'checked_out', covers: 2, table_id: 't1', combination_id: null, starts_at: at('18:00'), ends_at: at('19:30') },
      { id: 'b2', status: 'checked_out', covers: 2, table_id: 't1', combination_id: null, starts_at: at('19:00'), ends_at: at('20:30') },
    ],
    combos: {},
    unallocated: ['un'],
    checks: [
      { id: 'c1', status: 'closed', covers: 2, table_id: 't1', total: 3750, paid: 3750, tips: 375 },
      { id: 'c2', status: 'closed', covers: 0, table_id: null, total: 750, paid: 750, tips: 0 },
    ],
    states: {
      c1: { lines: c1.lines.map(l => ({ ...l, status: 'sent' })) },
      c2: { lines: [{ ...c2.lines[0], status: 'sent' }, { id: 'lv', item_id: 'x', qty: 1, unit_price: 100, vat_rate: 20, status: 'voided' }] },
    },
    conflicts: [],
    station_id: 'k1',
    kitchenOrders: [
      { id: 'c1', items: [{ id: 'l1', done }, { id: 'l2', done }], bumps: [{ station_id: 'k1', by_items: true, recalled_at: null }] },
      { id: 'c2', items: [{ id: 'l3', done }], bumps: [{ station_id: 'k1', by_items: false, recalled_at: null }, { station_id: 'k1', by_items: true, recalled_at: '2026-12-17T18:25:00Z' }] },
    ],
    syncSeq: 12,
    sockets: { Till: { highest: 12 }, Counter: { highest: 12 }, Kitchen: { highest: 12 } },
    day: {
      id: 'day1',
      closed_at: '2026-12-17T22:10:00Z',
      figures: {
        counts: { closed: 2 },
        covers: 2,
        sales: { total: 4500, vat_total: vat },
        tenders: [{ tender: 'card_external', count: 1, amount: 3750, tips: 375 }, { tender: 'cash', count: 1, amount: 750, tips: 0 }],
        cash_expected: 750,
        open_checks: [],
        vat: [{ rate: 20, vat }],
      },
    },
  }
  return { scenario, ledger, read, httpErrors: [] }
}

/**
 * The same service with online collection orders (A10, S3a): one paid at the
 * venue in cash and bumped, one paid by demo and finished by items, and one
 * whose demo payment failed (the guest left). Every answer the read-back gave
 * for them: the ordering settings, the day's orders, each order whole, the
 * kitchen orders web-<id> and the email log (failed, never sent).
 */
export function onlineWorld() {
  const w = world()
  w.scenario = { ...scenario, guests: { ...scenario.guests, online: 3 }, online: { pay_at_venue: 0.5, demo_fail: 0.3, basket: [1, 3] } }
  const { ledger, read } = w
  const id = name => Object.values(read.config.items).find(i => i.name === name).id
  const line = (dish, qty) => ({ dish, item_id: id(dish), qty, unit_price: read.config.items[id(dish)].price_pence, vat_rate: 20 })
  const done = { k1: '2026-12-17T18:40:00Z' }

  const o1 = addOnline(ledger, { n: 1, who: 'Online 1', method: 'pay_at_venue', collect: 'cash', lines: [line('Tomato soup', 1)], cook: [8], kitchen: ['bump'] })
  Object.assign(o1, { state: 'placed', token: 'tok1', order_number: 101, id: 'o1', service_date: '2026-12-17', kitchen: [{ path: 'bump' }], paid: 'cash', completed: true })
  const o2 = addOnline(ledger, { n: 2, who: 'Online 2', method: 'demo', lines: [line('Steak frites', 2)], cook: [12], kitchen: ['items'] })
  Object.assign(o2, { state: 'placed', token: 'tok2', order_number: 102, id: 'o2', service_date: '2026-12-17', payment_id: 'p2', kitchen: [{ path: 'items' }], paid: 'demo', completed: true })
  o2.attempts.push({ payment_id: 'p2', outcome: 'succeed', ok: true })
  const o3 = addOnline(ledger, { n: 3, who: 'Online 3', method: 'demo', demo_fail: true, lines: [line('Chocolate brownie', 1)], cook: [5], kitchen: ['bump'] })
  Object.assign(o3, { state: 'declined', token: 'tok3', order_number: 103, payment_id: 'p3' })
  o3.attempts.push({ payment_id: 'p3', outcome: 'fail', ok: false })

  const order = (r, status, payment_status) => ({
    id: r.id || 'o3', public_token: r.token, order_number: r.order_number, source: 'online', status, payment_status,
    payment_method: r.method, total_pence: r.total, vat_pence: r.vat, guest_email: 'online-sim-' + r.n + '@sim.invalid', service_date: '2026-12-17',
    items: r.lines.map((l, i) => ({
      id: r.n + '-' + i, menu_item_id: l.item_id, name: l.dish, qty: l.qty, unit_price_pence: l.unit_price,
      line_total_pence: l.qty * l.unit_price, discount_pence: 0, vat_rate: l.vat_rate, vat_pence: vatIncluded(l.qty * l.unit_price, l.vat_rate),
    })),
  })
  read.expect.collection_id = 'ot1'
  read.ordering = {
    sent: { payment_methods: ['pay_at_venue', 'demo'] },
    settings: { is_enabled: true, payment_methods: ['pay_at_venue', 'demo'], auto_accept: true, order_type_ids: { collection: 'ot1', delivery: null, eat_in: null }, revenue_stream_id: 's1' },
    online_menus: ['m1'],
  }
  read.online = {
    dates: ['2026-12-17'],
    orders: [order(o1, 'completed', 'paid'), order(o2, 'completed', 'paid'), order(o3, 'pending_payment', 'failed')],
    details: {
      o1: { payments: [{ id: 'pay1', gateway: 'cash', amount_pence: o1.total, refunded_pence: 0, status: 'succeeded' }] },
      o2: { payments: [{ id: 'p2', gateway: 'demo', amount_pence: o2.total, refunded_pence: 0, status: 'succeeded' }] },
    },
  }
  read.kitchenOrders.push(
    { id: 'web-o1', items: [{ id: '1-0', done }], bumps: [{ station_id: 'k1', by_items: false, recalled_at: null }] },
    { id: 'web-o2', items: [{ id: '2-0', done }], bumps: [{ station_id: 'k1', by_items: true, recalled_at: null }] },
  )
  read.emails = {
    summary: { local: { failed: 2 } },
    log: [
      { id: 'm1', order_id: 'o1', recipient: 'online-sim-1@sim.invalid', status: 'failed' },
      { id: 'm2', order_id: 'o2', recipient: 'online-sim-2@sim.invalid', status: 'failed' },
    ],
  }
  return w
}

/**
 * The same service with kiosk orders (A11, S3a) on one kiosk (kd1) and its
 * test card machine (cr1): one paid by card at the first tap (c3, bumped),
 * one paid at the counter in cash (c4, finished by items), and one whose
 * card was declined and not tried again (the guest left: its check c5 was
 * never sent). Every answer the read-back gave for them: the checks and
 * their states, the kitchen orders, the Z with the kiosk's card payment and
 * the counter's cash, the kiosk's set-up and each attempt read by id.
 */
export function kioskWorld() {
  const w = world()
  w.scenario = { ...scenario, guests: { ...scenario.guests, kiosk: 3 }, kiosk: { card: 0.7, decline: 0.3, retry: 0.5, basket: [1, 3] }, devices: { kiosks: 1 } }
  const { ledger, read } = w
  const id = name => Object.values(read.config.items).find(i => i.name === name).id
  const done = { k1: '2026-12-17T19:10:00Z' }
  const line = (lid, dish, qty) => ({ id: lid, item_id: id(dish), qty, unit_price: read.config.items[id(dish)].price_pence, vat_rate: 20 })

  const k1 = addKioskOrder(ledger, { n: 1, kiosk: 'kiosk', device_id: 'kd1', method: 'card', lines: [{ dish: 'Fish and chips', qty: 1, unit_price: 1750 }], arrived_at: 1000 })
  Object.assign(k1, { state: 'placed', check_id: 'c3', closed: true, started_at: 1000, wait_ms: 0 })
  k1.attempts.push({ payment_id: 'P1', card_payment_id: 'cp1', result: 'approve', amount: 1750, status: 'approved' })
  const c3 = addCheck(ledger, { id: 'c3', mode: 'counter', device: 'Kiosk', server_id: 'kd1', kiosk: { n: 1, key: 'kiosk', method: 'card' } })
  c3.lines.push(line('l4', 'Fish and chips', 1))
  c3.rounds.push({ line_ids: ['l4'] })
  c3.kitchen.push({ round: 0, path: 'bump' })
  c3.payments.push({ id: 'P1', tender: 'card_integrated', amount: 1750, tip: 0, card_payment_id: 'cp1' })

  const k2 = addKioskOrder(ledger, { n: 2, kiosk: 'kiosk', device_id: 'kd1', method: 'counter', lines: [{ dish: 'Bruschetta', qty: 2, unit_price: 700 }], arrived_at: 2000 })
  Object.assign(k2, { state: 'placed', check_id: 'c4', closed: true, started_at: 2500, wait_ms: 500 })
  const c4 = addCheck(ledger, { id: 'c4', mode: 'counter', device: 'Kiosk', server_id: 'kd1', kiosk: { n: 2, key: 'kiosk', method: 'counter' } })
  c4.lines.push(line('l5', 'Bruschetta', 2))
  c4.rounds.push({ line_ids: ['l5'] })
  c4.kitchen.push({ round: 0, path: 'items' })
  c4.payments.push({ id: 'P2', tender: 'cash', amount: 1400, tip: 0, tendered: 2000 })
  for (const c of [c3, c4]) { c.opened = true; c.closed = true }

  const k3 = addKioskOrder(ledger, { n: 3, kiosk: 'kiosk', device_id: 'kd1', method: 'card', decline: true, lines: [{ dish: 'Vanilla ice cream', qty: 1, unit_price: 600 }], arrived_at: 3000 })
  Object.assign(k3, { state: 'declined', check_id: 'c5', started_at: 3000, wait_ms: 0 })
  k3.attempts.push({ payment_id: 'P3', card_payment_id: 'cp3', result: 'decline', amount: 600, status: 'declined' })

  read.expect.card_readers = ['cr1']
  read.checks.push(
    { id: 'c3', status: 'closed', mode: 'counter', server_id: 'kd1', covers: 0, table_id: null, total: 1750, paid: 1750, tips: 0 },
    { id: 'c4', status: 'closed', mode: 'counter', server_id: 'kd1', covers: 0, table_id: null, total: 1400, paid: 1400, tips: 0 },
  )
  read.states.c3 = { opened_by: 'kd1', closed_by: 'kd1', lines: c3.lines.map(l => ({ ...l, status: 'sent' })), payments: [{ id: 'P1', tender: 'card_integrated', amount: 1750, card_payment_id: 'cp1' }] }
  read.states.c4 = { opened_by: 'kd1', closed_by: 'st1', lines: c4.lines.map(l => ({ ...l, status: 'sent' })), payments: [{ id: 'P2', tender: 'cash', amount: 1400, tendered: 2000 }] }
  read.kitchenOrders.push(
    { id: 'c3', items: [{ id: 'l4', done }], bumps: [{ station_id: 'k1', by_items: false, recalled_at: null }] },
    { id: 'c4', items: [{ id: 'l5', done }], bumps: [{ station_id: 'k1', by_items: true, recalled_at: null }] },
  )
  const f = read.day.figures
  const vat = vatIncluded(1750, 20) + vatIncluded(1400, 20)
  f.counts.closed += 2
  f.sales.total += 3150
  f.sales.vat_total += vat
  f.vat[0].vat += vat
  f.tenders.find(t => t.tender === 'cash').count += 1
  f.tenders.find(t => t.tender === 'cash').amount += 1400
  f.tenders.push({ tender: 'card_integrated', count: 1, amount: 1750, tips: 0 })
  f.cash_expected += 1400
  read.kiosk = {
    setup: [{ key: 'kiosk', id: 'kd1', reader: 'cr1', stream_id: 's1', card_machine: { id: 'cr1', test: true } }],
    attempts: {
      cp1: { id: 'cp1', status: 'approved', amount: 1750, tip: 0, on_check: true, card_text: 'Test card' },
      cp3: { id: 'cp3', status: 'declined', amount: 600, tip: 0, on_check: false, card_text: null },
    },
  }
  return w
}
