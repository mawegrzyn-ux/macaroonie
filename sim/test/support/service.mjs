// A recorded service that went right (docs/SIMULATOR.md A8), for the
// reconcile and chain tests: one widget booking and one walk-in, one table
// check by card with a tip, one counter check in cash, and every answer the
// read-back gave. Each call gives a fresh copy to put one fault in.

import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { vatIncluded } from '../../../shared/orderPricing.js'
import { addBooking, addCheck, makeLedger, recordResults, setBookingStatus } from '../../lib/ledger.mjs'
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
