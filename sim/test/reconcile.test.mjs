// Reconciliation against recorded answers, clean and with one fault put in
// at a time (docs/SIMULATOR.md A8): each kind of fault must be reported
// under its own check and give exit 1.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { recordResults } from '../lib/ledger.mjs'
import { CHECKS, reconcile } from '../lib/reconcile.mjs'
import { exitCode } from '../lib/report.mjs'
import { kioskWorld, onlineWorld, world } from './support/service.mjs'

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

test('a service with kiosk orders that went right matches on every check and exits 0', () => {
  const r = run(kioskWorld())
  assert.deepEqual(r.mismatches, [])
  assert.ok(r.checks.every(c => c.ok))
  assert.equal(r.code, 0)
  // The Z holds the kiosk's checks: its card payment and the counter's cash.
  assert.equal(r.expected.total, 7650)
  assert.deepEqual(r.expected.tenders.card_integrated, { count: 1, amount: 1750, tips: 0 })
  assert.equal(r.expected.cash_expected, 2150)
})

test('a service with online orders that went right matches on every check and exits 0', () => {
  const r = run(onlineWorld())
  assert.deepEqual(r.mismatches, [])
  assert.ok(r.checks.every(c => c.ok))
  assert.equal(r.code, 0)
  // Online orders are never in the Z (A6 reads checks only).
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

/** Faults in the online orders (A10, and A1's ordering settings), put into the online service. */
const ONLINE_FAULTS = [
  ['A1', 'a payment method dropped by the settings', w => { w.read.ordering.settings.payment_methods = ['pay_at_venue'] }],
  ['A1', 'the menu not online', w => { w.read.ordering.online_menus = [] }],
  ['A1', 'online orders not under the Collection type', w => { w.read.ordering.settings.order_type_ids.collection = null }],
  ['A10', 'an online order missing', w => { w.read.online.orders.splice(1, 1) }],
  ['A10', 'an online order\'s total off', w => { w.read.online.orders[0].total_pence += 1 }],
  ['A10', 'an online order\'s VAT off', w => { w.read.online.orders[1].vat_pence -= 1 }],
  ['A10', 'an online order line at another price', w => { w.read.online.orders[1].items[0].unit_price_pence += 10 }],
  ['A10', 'an online order not completed', w => { w.read.online.orders[0].status = 'ready' }],
  ['A10', 'an online order left unpaid', w => { w.read.online.orders[0].payment_status = 'pending' }],
  ['A10', 'paid by another method than planned', w => { w.read.online.details.o1.payments[0].gateway = 'card_terminal' }],
  ['A10', 'paid twice', w => { w.read.online.details.o2.payments.push({ ...w.read.online.details.o2.payments[0], id: 'p9' }) }],
  ['A10', 'a failed demo payment placed', w => { Object.assign(w.read.online.orders[2], { status: 'placed', payment_status: 'paid' }) }],
  ['A10', 'a failed demo payment sent to the kitchen', w => { w.read.kitchenOrders.push({ id: 'web-o3', items: [], bumps: [] }) }],
  ['A10', 'an online order not in the kitchen', w => { w.read.kitchenOrders = w.read.kitchenOrders.filter(k => k.id !== 'web-o1') }],
  ['A10', 'an online order finished the other way', w => { w.read.kitchenOrders.find(k => k.id === 'web-o2').bumps[0].by_items = false }],
  ['A10', 'an online order finished twice', w => { w.read.kitchenOrders.find(k => k.id === 'web-o1').bumps.push({ station_id: 'k1', by_items: true, recalled_at: null }) }],
  ['A10', 'an online order the simulator did not place', w => { w.read.online.orders.push({ ...w.read.online.orders[0], id: 'o9', public_token: 'tok9', order_number: 109 }) }],
  // A check the simulator did not open is A3's too.
  ['A10', 'an online order made a check', w => { w.read.checks.push({ id: 'web-o1', status: 'closed', total: 0, paid: 0, tips: 0 }) }, ['A3']],
  ['A10', 'a guest email outside sim.invalid', w => { w.read.online.orders[0].guest_email = 'someone@example.com' }],
  ['A10', 'an email logged as sent', w => { w.read.emails.log[0].status = 'sent'; w.read.emails.summary.local = { failed: 1, sent: 1 } }],
  ['A10', 'an email to an address outside sim.invalid', w => { w.read.emails.log[1].recipient = 'guest@example.com' }],
  ['A10', 'fewer online orders than the scenario expects', w => { w.scenario = { ...w.scenario, expect: { min_online_orders: 3 } } }],
  ['A10', 'more online guests turned away than allowed', w => { w.scenario = { ...w.scenario, expect: { max_online_turned_away: 0 } }; w.ledger.onlineTurnedAway.push({ who: 'Online 4', why: 'slot_unavailable' }) }],
  ['A10', 'the online orders not read back', w => { delete w.read.online }],
]

// Kiosk orders (A11, S3a), each with the other checks it also trips.
const KIOSK_FAULTS = [
  // A check the simulator did not open is A3's too.
  ['A11', 'a kiosk decline that made a check', w => { w.read.checks.push({ id: 'c5', status: 'closed', mode: 'counter', server_id: 'kd1', total: 600, paid: 600, tips: 0 }) }, ['A3']],
  ['A11', 'a declined order sent to the kitchen', w => { w.read.kitchenOrders.push({ id: 'c5', items: [], bumps: [] }) }],
  ['A11', 'a declined attempt put on a check', w => { w.read.kiosk.attempts.cp3.on_check = true }],
  ['A11', 'a declined attempt approved after all', w => { w.read.kiosk.attempts.cp3.status = 'approved' }],
  // The live answer, not only the read-back: a tap planned to decline answered approved.
  ['A11', 'a planned decline answered approved at the kiosk', w => { w.ledger.kiosk[3].attempts[0].status = 'approved' }],
  ['A11', 'a planned decline answered approved, read back approved and put on a check', w => {
    w.ledger.kiosk[3].attempts[0].status = 'approved'
    Object.assign(w.read.kiosk.attempts.cp3, { status: 'approved', on_check: true })
  }],
  ['A11', 'the card payment naming another attempt', w => { w.read.states.c3.payments[0].card_payment_id = 'cp3' }],
  ['A11', 'the approved attempt for another amount', w => { w.read.kiosk.attempts.cp1.amount = 1700 }],
  ['A11', 'the approved attempt not on the check', w => { w.read.kiosk.attempts.cp1.on_check = false }],
  ['A11', 'a card order paid twice', w => { w.read.states.c3.payments.push({ id: 'P9', tender: 'card_integrated', amount: 1750, card_payment_id: 'cp1' }) }],
  ['A11', 'a kiosk order from the till, not its kiosk', w => { w.read.checks.find(c => c.id === 'c3').server_id = 'st1' }],
  ['A11', 'a kiosk order opened by someone else', w => { w.read.states.c4.opened_by = 'st1' }],
  ['A11', 'a counter-paid order paid by card', w => { w.read.states.c4.payments[0].tender = 'card_external' }],
  ['A11', 'a counter-paid order closed by the kiosk', w => { w.read.states.c4.closed_by = 'kd1' }],
  ['A11', 'a kiosk check the simulator did not place', w => { w.read.checks.push({ id: 'c9', status: 'closed', mode: 'counter', server_id: 'kd1', total: 0, paid: 0, tips: 0 }) }, ['A3']],
  ['A11', 'fewer kiosk orders than the scenario expects', w => { w.scenario = { ...w.scenario, expect: { min_kiosk_orders: 3 } } }],
  ['A11', 'the card machine attempts not read back', w => { w.read.kiosk.attempts = undefined }],
  ['A11', 'the kiosks not read back', w => { delete w.read.kiosk }],
  ['A1', 'a kiosk naming another card machine', w => { w.read.kiosk.setup[0].card_machine.id = 'cr9' }],
  ['A1', 'a kiosk selling another stream', w => { w.read.kiosk.setup[0].stream_id = 's9' }],
  ['A6', 'the Z without the kiosk\'s card payment', w => { w.read.day.figures.tenders = w.read.day.figures.tenders.filter(t => t.tender !== 'card_integrated') }],
]

const CASES = [
  ...FAULTS.map(([check, what, put]) => [check, what, put, [], world]),
  ...ONLINE_FAULTS.map(([check, what, put, also = []]) => [check, what, put, also, onlineWorld]),
  ...KIOSK_FAULTS.map(([check, what, put, also = []]) => [check, what, put, also, kioskWorld]),
]
for (const [check, what, put, also, make] of CASES) {
  test(`${check}: ${what} is reported and exits 1`, () => {
    const w = make()
    put(w)
    const r = run(w)
    const want = [...also, check]
    assert.ok(r.mismatches.length > 0, 'no mismatch reported')
    assert.deepEqual([...new Set(r.mismatches.map(m => m.check))].sort(), want.sort(), JSON.stringify(r.mismatches))
    assert.equal(r.checks.find(c => c.id === check).ok, false)
    assert.ok(r.checks.filter(c => !want.includes(c.id)).every(c => c.ok))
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
  const order = CHECKS.map(([id]) => id)
  assert.deepEqual([...new Set([...FAULTS, ...ONLINE_FAULTS, ...KIOSK_FAULTS].map(f => f[0]))].sort((a, b) => order.indexOf(a) - order.indexOf(b)), order)
})

test('a refused event or a failed step gives exit 1 on its own', () => {
  assert.equal(exitCode({ refused: [{}] }), 1)
  assert.equal(exitCode({ failures: [{}] }), 1)
  assert.equal(exitCode({ httpErrors: [{}] }), 1)
  assert.equal(exitCode({}), 0)
})
