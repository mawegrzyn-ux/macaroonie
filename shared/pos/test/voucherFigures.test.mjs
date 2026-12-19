// Gift vouchers in the till's day figures (docs/VOUCHERS.md 7, step R1):
// a voucher sold is never a sale (a money voucher carries no VAT, an item
// voucher its VAT when sold), a gift voucher payment is a tender of its own
// that the money taken leaves out, a dish an item voucher covers counts its
// units at nothing and is not a discount, and a voucher sale refunded.
// Run: node --test shared/pos/test/

import test from 'node:test'
import assert from 'node:assert/strict'
import { ulid } from '../ids.js'
import { applyEvent, GIFT_VOUCHER } from '../checks.js'
import { checkTotals, voucherVat } from '../pricing.js'
import { dayFigures, checkBreakdowns } from '../reports.js'

const uuid = () => globalThis.crypto.randomUUID()
const VENUE = uuid()
const DAY = uuid(), NEXT = uuid()
const ANNA = uuid(), CARA = uuid()
const staffById = {
  [ANNA]: { id: ANNA, name: 'Anna', permissions: { discount_max_pct: 0 } },
  [CARA]: { id: CARA, name: 'Cara', permissions: { void: true, comp: true, refund: true, manager: true, reopen: true, discount_max_pct: 100 } },
}
// Every event as the sequencer stamps it: on a trading day.
const ev = (type, payload, extra = {}) => ({
  id: ulid(), venue_id: VENUE, type, payload, staff_id: ANNA, client_at: new Date().toISOString(), assigned: { day_id: DAY }, ...extra,
})
const line = (name, price, qty = 1) => ({ id: ulid(), item_id: uuid(), name, qty, unit_price: price, modifiers: [], vat_rate: 20 })
const sold = (over = {}) => ({ id: uuid(), voucher_id: uuid(), kind: 'money', form: 'digital', amount: 5000, name: 'Gift voucher', hint: 'K7Q2', ...over })

function run(events, checks = {}) {
  for (const e of events) {
    const r = applyEvent(checks, e, { staffById })
    assert.ok(r.ok, (r.error || '') + ' on ' + e.type)
    checks = { ...checks, ...r.checks }
  }
  return checks
}
const day = (checks, id = DAY) => dayFigures(Object.values(checks), id)

test('a money voucher sold for cash: no sale and no VAT, the cash in takings', () => {
  const id = ulid()
  const open = run([
    ev('check.opened', { mode: 'counter' }, { check_id: id }),
    ev('voucher.added', { voucher: sold() }, { check_id: id }),
    ev('payment.added', { payment: { id: ulid(), tender: 'cash', amount: 5000 } }, { check_id: id }),
  ])
  assert.equal(day(open).vouchers.sold.count, 0, 'not sold until the check closes with it')

  const f = day(run([ev('check.closed', {}, { check_id: id })], open))
  assert.deepEqual(f.vouchers.sold, { count: 1, amount: 5000, by_kind: { money: { count: 1, amount: 5000 }, item: { count: 0, gross: 0, net: 0, vat: 0 } } })
  assert.equal(f.sales.gross, 0)
  assert.equal(f.sales.total, 0)
  assert.deepEqual(f.vat, [], 'a money voucher carries no VAT (multi-purpose)')
  assert.equal(f.tenders.find(t => t.tender === 'cash').amount, 5000)
  assert.equal(f.takings, 5000)
  assert.equal(f.takings_money, 5000)
  assert.equal(f.cash_expected, 5000)
  assert.deepEqual(f.vouchers.redeemed, { count: 0, amount: 0, refunds: 0 })
})

test('an item voucher sold: its VAT on the day it is sold, by rate and marked as vouchers', () => {
  const id = ulid()
  const pad = line('Pad Thai', 1200)
  const f = day(run([
    ev('check.opened', { mode: 'counter' }, { check_id: id }),
    ev('line.added', { line: pad }, { check_id: id }),
    ev('voucher.added', { voucher: sold({ kind: 'item', amount: 1500, vat_rate: 20 }) }, { check_id: id }),
    ev('payment.added', { payment: { id: ulid(), tender: 'card_external', amount: 2700 } }, { check_id: id }),
    ev('check.closed', {}, { check_id: id }),
  ]))
  assert.deepEqual(f.vouchers.sold.by_kind.item, { count: 1, gross: 1500, net: 1250, vat: 250 })
  assert.equal(f.vouchers.sold.amount, 1500)
  assert.equal(f.sales.gross, 1200, 'the dish is the only sale')
  assert.equal(f.sales.total, 1200)
  assert.deepEqual(f.vat, [
    { rate: 20, net: 1000, vat: 200, gross: 1200 },
    { rate: 20, net: 1250, vat: 250, gross: 1500, item_vouchers: true },
  ])
  assert.equal(f.takings, 2700)
})

test('an item voucher spent on a dish: units at nothing, no VAT, not a discount', () => {
  const id = ulid()
  const pad = line('Pad Thai', 1200), rice = line('Rice', 300)
  const voucherDisc = { id: ulid(), scope: 'line', type: 'amount', value: 1200, line_ids: [pad.id], name: 'Gift voucher', voucher_hold_id: uuid() }
  const checks = run([
    ev('check.opened', { mode: 'counter' }, { check_id: id }),
    ev('line.added', { line: pad }, { check_id: id }),
    ev('line.added', { line: rice }, { check_id: id }),
    // The sequencer stamps what the voucher was sold for from the voucher itself.
    ev('discount.applied', { discount: voucherDisc }, { check_id: id, assigned: { day_id: DAY, voucher_face: 1500 } }),
    ev('payment.added', { payment: { id: ulid(), tender: 'cash', amount: 300 } }, { check_id: id }),
    ev('check.closed', {}, { check_id: id }),
  ])
  assert.equal(checks[id].discounts[0].face, 1500)
  const t = checkTotals(checks[id])
  assert.equal(t.voucher_cover, 1200)
  assert.equal(t.lines.find(l => l.id === pad.id).voucher, 1200)

  const f = day(checks)
  assert.deepEqual(f.vouchers.items_redeemed, { count: 1, cover: 1200, face: 1500 })
  assert.equal(f.sales.gross, 300, 'the covered dish is not a sale')
  assert.equal(f.sales.discounts, 0)
  assert.equal(f.sales.total, 300)
  assert.deepEqual(f.discounts, [], 'nor a discount')
  assert.deepEqual(f.items.find(i => i.name === 'Pad Thai'), { item_id: pad.item_id, name: 'Pad Thai', qty: 1, net: 0 })
  assert.deepEqual(f.vat, [{ rate: 20, net: 250, vat: 50, gross: 300 }], 'no VAT on the dish: it was paid when the voucher was sold')
  assert.equal(f.revenue_streams[0].gross, 300)
  assert.equal(f.revenue_streams[0].discount, 0)
  assert.equal(f.takings, 300)
  assert.equal(f.vouchers.sold.count, 0)
  assert.deepEqual(f.vouchers.redeemed, { count: 0, amount: 0, refunds: 0 })
  // The stored breakdown keeps it apart from the discounts too.
  assert.deepEqual(checkBreakdowns(checks[id]).discounts.map(d => [d.kind, d.amount]), [['voucher', 1200]])

  // A discount stamped without a face (a till offline, an older event) counts nothing for it.
  const id2 = ulid()
  const other = line('Pad Thai', 1200)
  const f2 = day(run([
    ev('check.opened', { mode: 'counter' }, { check_id: id2 }),
    ev('line.added', { line: other }, { check_id: id2 }),
    ev('discount.applied', { discount: { ...voucherDisc, id: ulid(), line_ids: [other.id], voucher_hold_id: uuid() } }, { check_id: id2 }),
    ev('check.closed', {}, { check_id: id2 }),
  ]))
  assert.deepEqual(f2.vouchers.items_redeemed, { count: 1, cover: 1200, face: 0 })
})

test('a meal paid by gift voucher: a tender of its own, in takings, not in the money taken', () => {
  const id = ulid()
  const pay = ulid()
  const checks = run([
    ev('check.opened', { mode: 'counter' }, { check_id: id }),
    ev('line.added', { line: line('Curry', 3000) }, { check_id: id }),
    ev('payment.added', { payment: { id: pay, tender: GIFT_VOUCHER, amount: 2000, voucher_hold_id: uuid() } }, { check_id: id }),
    ev('payment.added', { payment: { id: ulid(), tender: 'cash', amount: 1000 } }, { check_id: id }),
    ev('check.closed', {}, { check_id: id }),
  ])
  let f = day(checks)
  assert.equal(f.sales.total, 3000, 'the meal is a sale as usual')
  assert.deepEqual(f.vat, [{ rate: 20, net: 2500, vat: 500, gross: 3000 }])
  const gift = f.tenders.find(t => t.tender === GIFT_VOUCHER)
  assert.equal(gift.amount, 2000)
  assert.equal(gift.label, 'Gift voucher')
  assert.equal(f.takings, 3000)
  assert.equal(f.takings_money, 1000)
  assert.equal(f.cash_expected, 1000)
  assert.deepEqual(f.vouchers.redeemed, { count: 1, amount: 2000, refunds: 0 })

  // Part put back on the voucher the next day.
  const back = run([ev('refund.added', { refund: { id: ulid(), tender: GIFT_VOUCHER, amount: 500, payment_id: pay, reason: 'Cold' } }, { check_id: id, staff_id: CARA, assigned: { day_id: NEXT } })], checks)
  f = day(back, NEXT)
  assert.deepEqual(f.vouchers.redeemed, { count: 0, amount: 0, refunds: 500 })
  assert.equal(f.takings, -500)
  assert.equal(f.takings_money, 0, 'no money went back')
  assert.equal(day(back).vouchers.redeemed.refunds, 0, 'the first day is as it was')
})

test('a voucher sale refunded: counted on the day of the refund, as the refund itself', () => {
  const id = ulid()
  const money = sold({ amount: 2500 }), item = sold({ kind: 'item', amount: 1500, vat_rate: 20, hint: 'ZZ99' })
  let checks = run([
    ev('check.opened', { mode: 'counter' }, { check_id: id }),
    ev('voucher.added', { voucher: money }, { check_id: id }),
    ev('voucher.added', { voucher: item }, { check_id: id }),
    ev('payment.added', { payment: { id: ulid(), tender: 'card_external', amount: 4000 } }, { check_id: id }),
    ev('check.closed', {}, { check_id: id }),
  ])
  checks = run([
    ev('refund.added', { refund: { id: ulid(), tender: 'card_external', amount: 2500, voucher_ids: [money.voucher_id], reason: 'Not wanted' } }, { check_id: id, staff_id: CARA, assigned: { day_id: NEXT } }),
    ev('refund.added', { refund: { id: ulid(), tender: 'cash', amount: 1500, voucher_ids: [item.voucher_id], reason: 'Not wanted' } }, { check_id: id, staff_id: CARA, assigned: { day_id: NEXT } }),
  ], checks)

  const first = day(checks)
  assert.equal(first.vouchers.sold.count, 2, 'still sold on the day they were sold')
  assert.equal(first.vouchers.sold.amount, 4000)
  assert.equal(first.vouchers.refunded.count, 0)
  assert.deepEqual(first.vat, [{ rate: 20, net: 1250, vat: 250, gross: 1500, item_vouchers: true }])

  const next = day(checks, NEXT)
  assert.equal(next.vouchers.sold.count, 0)
  assert.deepEqual(next.vouchers.refunded, { count: 2, amount: 4000, by_kind: { money: { count: 1, amount: 2500 }, item: { count: 1, gross: 1500, net: 1250, vat: 250 } } })
  assert.equal(next.refunds.amount, 4000, 'the refunds as any other')
  assert.equal(next.takings, -4000)
  assert.equal(next.cash_expected, -1500)
  assert.deepEqual(next.vat, [], 'VAT by rate is on what was sold that day')
  assert.equal(next.sales.total, 0)
})

test('a counter sale of gift vouchers alone is not a meal: Checks, Average check, order types and staff count the food checks', () => {
  const food = ulid(), counter = ulid()
  const checks = run([
    ev('check.opened', { mode: 'counter', covers: 2 }, { check_id: food }),
    ev('line.added', { line: line('Pad Thai', 3000) }, { check_id: food }),
    ev('payment.added', { payment: { id: ulid(), tender: 'cash', amount: 3000 } }, { check_id: food }),
    ev('check.closed', {}, { check_id: food }),
    ev('check.opened', { mode: 'counter', covers: 1 }, { check_id: counter }),
    ev('voucher.added', { voucher: sold() }, { check_id: counter }),
    ev('payment.added', { payment: { id: ulid(), tender: 'cash', amount: 5000 } }, { check_id: counter }),
    ev('check.closed', {}, { check_id: counter }),
  ])
  assert.equal(checks[counter].status, 'closed')
  const f = day(checks)
  assert.equal(f.counts.closed, 1, 'the voucher-only check is not one of the day\'s checks')
  assert.equal(f.vouchers.checks, 1, 'it is counted with the vouchers')
  assert.equal(f.covers, 2)
  assert.equal(f.sales.total, 3000)
  assert.equal(f.sales.average_check, 3000, 'the average is over the food checks')
  assert.deepEqual(f.order_types.map(o => o.checks), [1])
  assert.deepEqual(f.staff.map(x => [x.checks, x.covers]), [[1, 2]])
  assert.equal(f.takings, 8000, 'its money is taken as any other')
  assert.equal(f.vouchers.sold.amount, 5000)
})

test('a voucher\'s VAT has one rule: the X and Z\'s by rate is the check\'s own (voucherVat())', () => {
  assert.deepEqual(voucherVat({ kind: 'item', amount: 1500, vat_rate: 20 }), { amount: 1500, rate: 20, vat: 250, net: 1250 })
  assert.deepEqual(voucherVat({ kind: 'item', amount: '1050', vat_rate: '5' }), { amount: 1050, rate: 5, vat: 50, net: 1000 })
  assert.deepEqual(voucherVat({ kind: 'item', amount: 1500, vat_rate: null }), { amount: 1500, rate: null, vat: 0, net: 1500 })
  assert.deepEqual(voucherVat({ kind: 'money', amount: 5000, vat_rate: 20 }), { amount: 5000, rate: null, vat: 0, net: 5000 }, 'a money voucher never carries VAT')

  const id = ulid()
  const checks = run([
    ev('check.opened', { mode: 'counter' }, { check_id: id }),
    ev('voucher.added', { voucher: sold({ kind: 'item', amount: 1599, vat_rate: 20 }) }, { check_id: id }),
    ev('voucher.added', { voucher: sold({ kind: 'item', amount: 1001, vat_rate: 20 }) }, { check_id: id }),
    ev('voucher.added', { voucher: sold({ kind: 'item', amount: 1050, vat_rate: 5 }) }, { check_id: id }),
    ev('voucher.added', { voucher: sold({ amount: 2000 }) }, { check_id: id }),
    ev('payment.added', { payment: { id: ulid(), tender: 'card_external', amount: 5650 } }, { check_id: id }),
    ev('check.closed', {}, { check_id: id }),
  ])
  const own = checkTotals(checks[id]).vouchers.vat
  const z = day(checks).vat.filter(v => v.item_vouchers).map(({ item_vouchers, ...v }) => v)
  assert.deepEqual(z, own, 'the Z\'s VAT on item vouchers sold is the check\'s')
  assert.equal(day(checks).vouchers.sold.by_kind.item.vat, own.reduce((n, v) => n + v.vat, 0))
})
