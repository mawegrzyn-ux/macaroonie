// Reconciliation against recorded answers, clean and with one fault put in
// at a time (docs/SIMULATOR.md A8): each kind of fault must be reported
// under its own check and give exit 1.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { vatIncluded } from '../../shared/orderPricing.js'
import { addBooking, addCheck, makeLedger, recordResults, setBookingStatus } from '../lib/ledger.mjs'
import { CHECKS, reconcile } from '../lib/reconcile.mjs'
import { exitCode } from '../lib/report.mjs'
import { dishesOf, loadScenario } from '../lib/scenario.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
// The recorded service below has one widget booking and one walk-in, so the
// small scenario's own outcome floor (expect) is left out: the defaults ask
// for at least one of each.
const { expect: _floor, ...scenario } = loadScenario(path.join(here, '..', 'scenarios', 's1-small.json'))
const at = (hhmm) => `2026-12-17T${hhmm}:00.000Z`

/** A small service that went right: one table check by card with a tip, one counter check in cash. */
function world() {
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

function run(w) {
  const result = reconcile({ scenario: w.scenario, ledger: w.ledger, read: w.read, httpErrors: w.httpErrors })
  const code = exitCode({ mismatches: result.mismatches, refused: w.ledger.refused, failures: w.ledger.failures, httpErrors: w.httpErrors })
  return { ...result, code }
}

test('a service that went right matches on every check and exits 0', () => {
  const r = run(world())
  assert.deepEqual(r.mismatches, [])
  assert.deepEqual(r.checks.map(c => c.id), CHECKS.map(([id]) => id))
  assert.ok(r.checks.every(c => c.ok))
  assert.equal(r.code, 0)
  assert.equal(r.expected.total, 4500)
})

/** Each fault, the check it belongs to, and how it is put in. */
const FAULTS = [
  ['A1', 'a dish on the till at another price', w => { Object.values(w.read.config.items)[0].price_pence += 1 }],
  ['A1', 'a dish missing from the till', w => { delete w.read.config.items.i9 }],
  ['A1', 'a staff member with no till role', w => { w.read.setup.staff[1].role_id = null }],
  ['A1', 'a dish taxed at another rate', w => { w.read.taxes[0].vat_rate = 5 }],
  ['A2', 'a booking with another status', w => { w.read.bookings[0].status = 'seated' }],
  ['A2', 'a booking the simulator did not make', w => { w.read.bookings.push({ ...w.read.bookings[0], id: 'b9' }) }],
  ['A2', 'an overlap seen during the run', w => { w.ledger.overlaps.push({ when: 'a walk-in', a: 'b1', b: 'b2', tables: ['t1'] }) }],
  ['A2', 'two bookings on one table at once by the ledger\'s times', w => { w.ledger.bookings.b2.made_at = 3000 }],
  ['A2', 'no walk-in given a table when walk-ins were planned', w => { w.ledger.bookings.b2.source = 'widget'; w.ledger.turnedAway.push({ who: 'Walk-in 1', why: 'no free table' }) }],
  ['A2', 'fewer widget bookings than the scenario expects', w => { w.scenario = { ...w.scenario, expect: { min_widget_bookings: 2 } } }],
  ['A2', 'more guests turned away than the scenario allows', w => { w.scenario = { ...w.scenario, expect: { max_turned_away: 0 } }; w.ledger.turnedAway.push({ who: 'Guest 3', why: 'no free slot' }) }],
  ['A3', 'a check total that differs', w => { w.read.checks[0].total = 3751 }],
  ['A3', 'a check left open', w => { w.read.checks[1].status = 'open' }],
  ['A3', 'a line at another price', w => { w.read.states.c1.lines[0].unit_price = 600 }],
  ['A3', 'a check the simulator did not open', w => { w.read.checks.push({ id: 'c9', status: 'closed' }) }],
  ['A3', 'a check\'s tips that differ', w => { w.read.checks[0].tips = 0 }],
  ['A3', 'the check states not read back', w => { delete w.read.states }],
  ['A4', 'a refused event', w => { recordResults(w.ledger, 'till', [{ id: 'e9', type: 'line.added', check_id: 'c1' }], { results: [{ id: 'e9', ok: false, code: 'conflict', error: 'No' }] }) }],
  ['A4', 'a conflict at the venue', w => { w.read.conflicts.push({ id: 'x', type: 'line.added', error: 'No' }) }],
  ['A5', 'a round finished the other way', w => { w.read.kitchenOrders[0].bumps[0].by_items = false }],
  ['A5', 'a dish not done', w => { w.read.kitchenOrders[1].items[0].done = {} }],
  ['A5', 'a second live bump', w => { w.read.kitchenOrders[1].bumps[1].recalled_at = null }],
  ['A5', 'a socket that missed the last seq', w => { w.read.sockets.Kitchen.highest = 11 }],
  ['A6', 'a sales total that differs', w => { w.read.day.figures.sales.total += 1 }],
  ['A6', 'card tips that differ', w => { w.read.day.figures.tenders[0].tips = 0 }],
  ['A6', 'VAT that differs', w => { w.read.day.figures.vat[0].vat += 1; w.read.day.figures.sales.vat_total += 1 }],
  ['A6', 'cash expected that differs', w => { w.read.day.figures.cash_expected = 700 }],
  ['A6', 'the day not closed', w => { w.read.day.closed_at = null }],
  ['A6', 'the day report not read back', w => { delete w.read.day }],
  ['A7', 'an unexpected answer', w => { w.httpErrors.push({ actor: 'host', method: 'GET', path: '/api/bookings', status: 500, error: 'boom' }) }],
]

for (const [check, what, put] of FAULTS) {
  test(`${check}: ${what} is reported and exits 1`, () => {
    const w = world()
    put(w)
    const r = run(w)
    assert.ok(r.mismatches.length > 0, 'no mismatch reported')
    assert.deepEqual([...new Set(r.mismatches.map(m => m.check))], [check], JSON.stringify(r.mismatches))
    assert.equal(r.checks.find(c => c.id === check).ok, false)
    assert.ok(r.checks.filter(c => c.id !== check).every(c => c.ok))
    assert.equal(r.code, 1)
  })
}

test('a run stopped before the read-back gives one "not read" per check, not one per item', () => {
  const w = world()
  w.read = {}
  recordResults(w.ledger, 'till', [{ id: 'e9', type: 'check.closed', check_id: 'c1' }],
    { results: [{ id: 'e9', ok: false, code: 'refused', error: 'There is still 1.00 to pay' }] })
  const r = run(w)
  const notRead = r.mismatches.filter(m => m.what.startsWith('read back: '))
  assert.deepEqual(notRead.map(m => m.check), ['A1', 'A2', 'A3', 'A4', 'A5', 'A6'])
  assert.equal(notRead.find(m => m.check === 'A3').what, 'read back: the checks, the check states')
  const rest = r.mismatches.filter(m => !m.what.startsWith('read back: '))
  assert.deepEqual(rest.map(m => [m.check, m.what]), [['A4', 'event accepted: check.closed']])
  assert.equal(r.mismatches.length, 7, JSON.stringify(r.mismatches))
  assert.equal(r.checks.find(c => c.id === 'A7').ok, true)
  assert.equal(r.code, 1)
})

test('a server that turns every guest away does not pass', () => {
  const w = world()
  // Nothing booked, nothing on the server: no double booking is trivially true.
  w.ledger.bookings = {}
  w.read.bookings = []
  w.ledger.turnedAway.push({ who: 'Guest 1', why: 'no free slot' }, { who: 'Walk-in 1', why: 'no free table at 18:00' })
  const r = run(w)
  const a2 = r.mismatches.filter(m => m.check === 'A2').map(m => m.what)
  assert.deepEqual(a2, ['widget bookings made (at least)', 'walk-ins given a table (at least)'])
  assert.equal(r.code, 1)
})

test('every check has at least one fault put in', () => {
  assert.deepEqual([...new Set(FAULTS.map(f => f[0]))].sort(), CHECKS.map(([id]) => id))
})

test('a refused event or a failed step gives exit 1 on its own', () => {
  assert.equal(exitCode({ refused: [{}] }), 1)
  assert.equal(exitCode({ failures: [{}] }), 1)
  assert.equal(exitCode({ httpErrors: [{}] }), 1)
  assert.equal(exitCode({}), 0)
})
