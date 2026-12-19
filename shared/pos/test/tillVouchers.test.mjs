// Gift vouchers on a till check (docs/VOUCHERS.md 6.1 to 6.4, step T1):
// selling one (voucher.added / voucher.removed), the totals and the amount
// due, money for vouchers sold (D6), spending one as a payment or on dishes
// (D10, D22), the Other voucher reference (D3), the refund caps (D9), moves
// and merges, and the sequencer checking each against what the server
// reserved.
// Run: node --test shared/pos/test/

import test from 'node:test'
import assert from 'node:assert/strict'
import { ulid } from '../ids.js'
import {
  applyEvent, eventProblem, replay, TENDERS, VENUE_TENDERS, MONEY_TENDERS, GIFT_VOUCHER,
  otherVoucherRef, moneyPaid, hasVouchers, voucherDiscounts, summary, withoutVoucherCode, voidProblem,
  nonMoneyLeft, giftRefundLeft, moneyRefundLeft, soldVoucherText, voucherEventOn,
} from '../checks.js'
import { checkTotals, voucherTotals } from '../pricing.js'
import { checkBreakdowns } from '../reports.js'
import { createSequencer } from '../sequencer.js'
import { voucherNo, itemCoverValue, itemCoverProblem } from '../../vouchers.js'
import { billOps } from '../printing.js'
import { BUTTON_ACTIONS } from '../tillLayout.js'

const uuid = () => globalThis.crypto.randomUUID()
const VENUE = uuid()
const ANNA = uuid(), CARA = uuid(), KIOSK = uuid()
const staffById = {
  [ANNA]: { id: ANNA, name: 'Anna', permissions: { discount_max_pct: 0 } },
  [CARA]: { id: CARA, name: 'Cara', permissions: { void: true, comp: true, refund: true, manager: true, reopen: true, transfer: true, open_discount: true, discount_max_pct: 100 } },
  [KIOSK]: { id: KIOSK, name: 'Kiosk', kiosk: true, permissions: {} },
}
const ev = (type, payload, extra = {}) => ({ id: ulid(), venue_id: VENUE, type, payload, staff_id: ANNA, client_at: new Date().toISOString(), ...extra })
const line = (price = 1200, qty = 1) => ({ id: ulid(), item_id: uuid(), name: 'Pad Thai', qty, unit_price: price, modifiers: [], vat_rate: 20 })
const sold = (over = {}) => ({ id: uuid(), voucher_id: uuid(), kind: 'money', form: 'digital', amount: 2500, name: 'Gift voucher', hint: 'K7Q2', ...over })

/** A check run through events; each must pass (or say why). */
function run(events, ctx = {}) {
  let checks = {}
  for (const e of events) {
    const r = applyEvent(checks, e, { staffById, ...ctx })
    assert.ok(r.ok, (r.error || '') + ' on ' + e.type)
    // applyEvent returns the checks the event changed.
    checks = { ...checks, ...r.checks }
  }
  return checks
}
const apply = (checks, e, ctx = {}) => applyEvent(checks, e, { staffById, ...ctx })

test('tenders: Other voucher is the old key; a gift voucher is ours and not a venue tender', () => {
  assert.equal(TENDERS.find(t => t.key === 'voucher').label, 'Other voucher')
  assert.equal(TENDERS.find(t => t.key === GIFT_VOUCHER).label, 'Gift voucher')
  assert.ok(!VENUE_TENDERS.some(t => t.key === GIFT_VOUCHER), 'not set in Store tech: tills offer it while vouchers are on (T2, tillConfig())')
  assert.ok(VENUE_TENDERS.some(t => t.key === 'voucher'))
  assert.deepEqual(MONEY_TENDERS, ['cash', 'card_external', 'card_integrated'])
})

test('Other voucher: a number or the last 4, never a whole code (D3)', () => {
  const no = voucherNo(1234)
  assert.equal(otherVoucherRef(no), no)
  assert.equal(otherVoucherRef(' ' + no.toLowerCase() + ' '), no)
  assert.equal(otherVoucherRef('k7qo'), 'K7Q0', 'O read as 0')
  assert.equal(otherVoucherRef('7KIL'), '7K11', 'I and L read as 1')
  assert.equal(otherVoucherRef('7KU2'), null, 'U is not in the code alphabet')
  assert.equal(otherVoucherRef(''), null)
  assert.equal(otherVoucherRef('ABCDE'), null)
  assert.equal(otherVoucherRef('7K2Q-9XWD-M4PB-3HZ5'), null, 'a whole code')
  assert.equal(otherVoucherRef('MV1.7K2Q9XWDM4PB3HZ5'), null)

  const pay = x => eventProblem(ev('payment.added', { payment: { id: ulid(), tender: 'voucher', amount: 500, ...x } }, { check_id: ulid() }))
  assert.equal(pay({ voucher_no: no }), null)
  assert.equal(pay({ voucher_no: 'K7Q2' }), null)
  assert.match(pay({ voucher_no: '7K2Q-9XWD-M4PB-3HZ5' }), /whole voucher code can't be taken/)
  assert.match(pay({ voucher_no: 'hello' }), /V and 8 digits/)
  assert.match(pay({ voucher_no: 12 }), /voucher_no/)
  assert.match(eventProblem(ev('payment.added', { payment: { id: ulid(), tender: 'cash', amount: 500, voucher_no: 'K7Q2' } }, { check_id: ulid() })), /voucher_no/)

  const id = ulid()
  const checks = run([ev('check.opened', { mode: 'counter' }, { check_id: id }), ev('line.added', { line: line() }, { check_id: id }),
    ev('payment.added', { payment: { id: ulid(), tender: 'voucher', amount: 1200, voucher_no: 'k7qo' } }, { check_id: id })])
  assert.equal(checks[id].payments[0].voucher_no, 'K7Q0', 'kept as stored')

  // A refused event is stored without a whole code; a number or last 4 stays.
  const whole = { payment: { id: 'p1', tender: 'voucher', amount: 500, voucher_no: '7K2Q-9XWD-M4PB-3HZ5' } }
  assert.equal(withoutVoucherCode(whole).payment.voucher_no, null)
  assert.equal(whole.payment.voucher_no, '7K2Q-9XWD-M4PB-3HZ5', 'the event itself is not changed')
  const ref = { payment: { id: 'p2', tender: 'voucher', amount: 500, voucher_no: 'K7Q2' } }
  assert.equal(withoutVoucherCode(ref), ref)
  assert.equal(withoutVoucherCode({ payment: { id: 'p3', voucher_no: 12 } }).payment.voucher_no, null)
  assert.equal(withoutVoucherCode(null), null)
})

test('shape: selling a voucher, a gift voucher payment and refund, a sale refund', () => {
  const add = v => eventProblem(ev('voucher.added', { voucher: v }, { check_id: ulid() }))
  assert.equal(add(sold()), null)
  assert.equal(add(sold({ kind: 'item', vat_rate: 20, voucher_no: voucherNo(7), design_id: uuid() })), null)
  assert.match(add(sold({ id: 'x' })), /voucher\.id/)
  assert.match(add(sold({ voucher_id: undefined })), /voucher_id/)
  assert.match(add(sold({ kind: 'cash' })), /voucher\.kind/)
  assert.match(add(sold({ form: 'paper' })), /voucher\.form/)
  assert.match(add(sold({ amount: 0 })), /voucher\.amount/)
  assert.match(add(sold({ vat_rate: 120 })), /vat_rate/)
  assert.match(add(sold({ hint: 'k7q2' })), /hint/)
  assert.match(add(sold({ voucher_no: 'V12345670' })), /voucher_no/)
  assert.match(eventProblem(ev('voucher.removed', { id: 'nope' }, { check_id: ulid() })), /id/)

  const pay = x => eventProblem(ev('payment.added', { payment: { id: ulid(), amount: 500, ...x } }, { check_id: ulid() }))
  assert.match(pay({ tender: GIFT_VOUCHER }), /voucher_hold_id/)
  assert.equal(pay({ tender: GIFT_VOUCHER, voucher_hold_id: uuid() }), null)
  assert.match(pay({ tender: 'cash', voucher_hold_id: uuid() }), /voucher_hold_id/)
  assert.match(pay({ tender: GIFT_VOUCHER, voucher_hold_id: uuid(), tip: 100 }), /no tip and gives no change/)
  assert.match(pay({ tender: GIFT_VOUCHER, voucher_hold_id: uuid(), tendered: 1000 }), /no change/)

  const refund = r => eventProblem(ev('refund.added', { refund: { id: ulid(), amount: 500, reason: 'x', ...r } }, { check_id: ulid() }))
  assert.match(refund({ tender: GIFT_VOUCHER }), /payment_id/)
  assert.equal(refund({ tender: GIFT_VOUCHER, payment_id: ulid() }), null)
  assert.match(refund({ tender: 'cash', payment_id: ulid() }), /payment_id/)
  assert.equal(refund({ tender: 'cash', voucher_ids: [uuid()] }), null)
  assert.match(refund({ tender: 'voucher', voucher_ids: [uuid()] }), /refunded in cash, card or card machine/)
  const v = uuid()
  assert.match(refund({ tender: 'cash', voucher_ids: [v, v] }), /voucher_ids/)
  assert.match(refund({ tender: 'cash', voucher_ids: [] }), /voucher_ids/)
  assert.match(refund({ tender: 'cash', voucher_ids: [v], line_ids: [ulid()] }), /line_ids/)

  const disc = d => eventProblem(ev('discount.applied', { discount: { id: ulid(), scope: 'line', type: 'amount', value: 1200, line_ids: [ulid()], name: 'Gift voucher', ...d } }, { check_id: ulid() }))
  assert.equal(disc({ voucher_hold_id: uuid() }), null)
  assert.match(disc({ voucher_hold_id: 'x' }), /voucher_hold_id/)
  assert.match(disc({ voucher_hold_id: uuid(), type: 'percent', value: 100 }), /voucher_hold_id/)
  assert.match(disc({ voucher_hold_id: uuid(), scope: 'check', line_ids: undefined }), /voucher_hold_id/)
})

test('selling: the vouchers add to what is due, not to the check total; VAT only on item vouchers', () => {
  const id = ulid()
  const money = sold()
  const item = sold({ kind: 'item', amount: 1500, vat_rate: 20, hint: 'AB12' })
  const checks = run([
    ev('check.opened', { mode: 'counter' }, { check_id: id }),
    ev('line.added', { line: line(1200) }, { check_id: id }),
    ev('voucher.added', { voucher: money }, { check_id: id }),
    ev('voucher.added', { voucher: item }, { check_id: id }),
  ])
  const c = checks[id]
  assert.equal(c.vouchers.length, 2)
  assert.equal(c.vouchers[0].locked, false)
  const t = checkTotals(c)
  assert.equal(t.total, 1200, 'sales stay the dishes')
  assert.equal(t.vouchers.total, 4000)
  assert.equal(t.due, 5200)
  assert.equal(t.balance, 5200)
  assert.deepEqual(t.vouchers.vat, [{ rate: 20, net: 1250, vat: 250, gross: 1500 }], 'a money voucher carries no VAT when sold')
  assert.equal(voucherTotals({ vouchers: [] }).total, 0)
  assert.equal(summary(c).vouchers, 4000)
  assert.ok(hasVouchers(c))

  // The same sale twice is refused, by its issue or by its voucher.
  assert.equal(apply(checks, ev('voucher.added', { voucher: money }, { check_id: id })).code, 'duplicate')
  assert.equal(apply(checks, ev('voucher.added', { voucher: sold({ voucher_id: money.voucher_id }) }, { check_id: id })).code, 'duplicate')

  // Taken off before the check closes.
  const off = apply(checks, ev('voucher.removed', { id: money.id }, { check_id: id }))
  assert.ok(off.ok, off.error)
  assert.equal(off.checks[id].vouchers.length, 1)
  assert.equal(apply(off.checks, ev('voucher.removed', { id: money.id }, { check_id: id })).code, 'missing')
})

test('the sell_voucher switch (D19) and the kiosk', () => {
  const id = ulid()
  const checks = run([ev('check.opened', { mode: 'counter' }, { check_id: id })])
  const on = { settings: { approvals: { sell_voucher: true } } }
  const r = apply(checks, ev('voucher.added', { voucher: sold() }, { check_id: id }), on)
  assert.equal(r.ok, false)
  assert.equal(r.code, 'manager')
  assert.ok(apply(checks, ev('voucher.added', { voucher: sold() }, { check_id: id, approved_by: CARA }), on).ok)
  assert.ok(apply(checks, ev('voucher.added', { voucher: sold() }, { check_id: id })).ok, 'off: anyone on the till')

  const k = ulid()
  const kiosk = run([ev('check.opened', { mode: 'counter' }, { check_id: k, staff_id: KIOSK })])
  const no = apply(kiosk, ev('voucher.added', { voucher: sold() }, { check_id: k, staff_id: KIOSK }))
  assert.equal(no.code, 'kiosk')
  const gift = apply(kiosk, ev('payment.added', { payment: { id: ulid(), tender: GIFT_VOUCHER, amount: 500, voucher_hold_id: uuid() } }, { check_id: k, staff_id: KIOSK }))
  // K1: a kiosk takes a gift voucher held for its order; this check has
  // nothing to pay yet, so the payment is refused for that, not for the kiosk.
  assert.notEqual(gift.code, 'kiosk', 'K1 brings vouchers to the kiosk')
  assert.equal(gift.code, 'paid')
})

test('vouchers sold are paid in money (D6), at payment and at close; locked once closed', () => {
  const id = ulid()
  const v = sold()
  let checks = run([
    ev('check.opened', { mode: 'counter' }, { check_id: id }),
    ev('line.added', { line: line(1200) }, { check_id: id }),
    ev('voucher.added', { voucher: v }, { check_id: id }),
  ])
  // Due 37.00, of which 25.00 must be money: an Other voucher may pay 12.00 at most.
  const tooMuch = apply(checks, ev('payment.added', { payment: { id: ulid(), tender: 'voucher', amount: 1300 } }, { check_id: id }))
  assert.equal(tooMuch.code, 'voucher_money')
  assert.match(tooMuch.error, /Only £12 can be paid this way/)
  const gift = apply(checks, ev('payment.added', { payment: { id: ulid(), tender: GIFT_VOUCHER, amount: 1300, voucher_hold_id: uuid() } }, { check_id: id }))
  assert.equal(gift.code, 'voucher_money', 'a gift voucher can\'t buy a gift voucher')
  let r = apply(checks, ev('payment.added', { payment: { id: ulid(), tender: 'voucher', amount: 1200 } }, { check_id: id }))
  assert.ok(r.ok, r.error)
  checks = r.checks
  const rest = apply(checks, ev('payment.added', { payment: { id: ulid(), tender: 'account', amount: 100 } }, { check_id: id }))
  assert.equal(rest.code, 'voucher_money')
  assert.match(rest.error, /paid in cash or by card/)
  r = apply(checks, ev('payment.added', { payment: { id: ulid(), tender: 'cash', amount: 2500, tendered: 3000 } }, { check_id: id }))
  assert.ok(r.ok, r.error)
  assert.equal(moneyPaid(r.checks[id]), 2500)
  r = apply(r.checks, ev('check.closed', {}, { check_id: id }))
  assert.ok(r.ok, r.error)
  const c = r.checks[id]
  assert.equal(c.status, 'closed')
  assert.equal(c.vouchers[0].locked, true)
  assert.equal(c.final.vouchers, 2500)

  // Opened again, the voucher stays sold: refund it instead.
  const again = apply(r.checks, ev('check.reopened', { reason: 'Add a drink' }, { check_id: id, staff_id: CARA }))
  assert.ok(again.ok, again.error)
  const off = apply(again.checks, ev('voucher.removed', { id: v.id }, { check_id: id }))
  assert.equal(off.code, 'locked')

  // Close checks D6 too: an Other voucher taken when nothing was sold, then a voucher added.
  const id2 = ulid()
  let other = run([
    ev('check.opened', { mode: 'counter' }, { check_id: id2 }),
    ev('line.added', { line: line(1200) }, { check_id: id2 }),
    ev('payment.added', { payment: { id: ulid(), tender: 'voucher', amount: 1200 } }, { check_id: id2 }),
  ])
  const lineId = other[id2].lines[0].id
  r = apply(other, ev('line.deleted', { line_id: lineId }, { check_id: id2 }))
  assert.ok(r.ok, r.error)
  r = apply(r.checks, ev('voucher.added', { voucher: sold({ amount: 1200 }) }, { check_id: id2 }))
  assert.ok(r.ok, r.error)
  const close = apply(r.checks, ev('check.closed', {}, { check_id: id2 }))
  assert.equal(close.code, 'voucher_money')
  assert.match(close.error, /£12 of them is paid another way/)
})

test('a check that only sells a voucher closes, and cancelling one with vouchers on is refused', () => {
  const id = ulid()
  const v = sold()
  const checks = run([
    ev('check.opened', { mode: 'counter' }, { check_id: id }),
    ev('voucher.added', { voucher: v }, { check_id: id }),
  ])
  assert.equal(apply(checks, ev('check.closed', {}, { check_id: id })).code, 'balance')
  const cancel = apply(checks, ev('check.closed', { cancel_reason: 'Changed their mind' }, { check_id: id, staff_id: CARA }))
  assert.equal(cancel.code, 'vouchers')
  let r = apply(checks, ev('payment.added', { payment: { id: ulid(), tender: 'card_external', amount: 2500 } }, { check_id: id }))
  assert.ok(r.ok, r.error)
  r = apply(r.checks, ev('check.closed', {}, { check_id: id }))
  assert.ok(r.ok, r.error)
  assert.equal(r.checks[id].status, 'closed', 'not void: something was sold')
})

test('a gift voucher payment: once per hold, no change, and it counts as paid', () => {
  const id = ulid()
  const hold = uuid()
  let checks = run([
    ev('check.opened', { mode: 'counter' }, { check_id: id }),
    ev('line.added', { line: line(3000) }, { check_id: id }),
    ev('payment.added', { payment: { id: ulid(), tender: GIFT_VOUCHER, amount: 1000, voucher_hold_id: hold } }, { check_id: id }),
  ])
  const c = checks[id]
  assert.equal(c.payments[0].voucher_hold_id, hold)
  assert.equal(checkTotals(c).balance, 2000)
  assert.equal(moneyPaid(c), 0)
  assert.ok(hasVouchers(c))
  const twice = apply(checks, ev('payment.added', { payment: { id: ulid(), tender: GIFT_VOUCHER, amount: 1000, voucher_hold_id: hold } }, { check_id: id }))
  assert.equal(twice.code, 'duplicate')
  const over = apply(checks, ev('payment.added', { payment: { id: ulid(), tender: GIFT_VOUCHER, amount: 2500, voucher_hold_id: uuid() } }, { check_id: id }))
  assert.equal(over.code, 'overpaid', 'no change from a voucher (D5): the till takes at most what is left')
})

test('an item voucher on its dishes: the rules around it (D10, D22) and its breakdown kind', () => {
  const id = ulid()
  const a = line(1200), b = line(900, 2)
  const hold = uuid()
  let checks = run([
    ev('check.opened', { mode: 'counter' }, { check_id: id }),
    ev('line.added', { line: a }, { check_id: id }),
    ev('line.added', { line: b }, { check_id: id }),
  ])
  const vd = (over = {}) => ({ id: ulid(), scope: 'line', type: 'amount', value: 1200, line_ids: [a.id], name: 'Gift voucher', voucher_hold_id: hold, ...over })

  const tooMuch = apply(checks, ev('discount.applied', { discount: vd({ value: 1300 }) }, { check_id: id }))
  assert.equal(tooMuch.code, 'voucher')
  assert.match(tooMuch.error, /more than these dishes cost/)

  // Another discount on the dish first: refused.
  const other = ev('discount.applied', { discount: { id: ulid(), scope: 'line', type: 'percent', value: 10, line_ids: [a.id], name: 'Staff' } }, { check_id: id, staff_id: CARA })
  let r = apply(checks, other)
  assert.ok(r.ok, r.error)
  assert.match(apply(r.checks, ev('discount.applied', { discount: vd() }, { check_id: id })).error, /has a discount on it/)

  // A comp on the check: refused.
  r = apply(checks, ev('discount.applied', { discount: { id: ulid(), scope: 'check', comp: true, reason: 'Birthday', name: 'Comp' } }, { check_id: id, staff_id: CARA }))
  assert.ok(r.ok, r.error)
  assert.match(apply(r.checks, ev('discount.applied', { discount: vd() }, { check_id: id })).error, /comped/)

  // A dish typed in at another price: refused here as the hold refuses it (one rule, voucherLineProblem(); review fix F10).
  const typedChecks = structuredClone(checks)
  Object.assign(typedChecks[id].lines.find(l => l.id === a.id), { price_override: true, unit_price: 1300 })
  const typed = apply(typedChecks, ev('discount.applied', { discount: vd() }, { check_id: id }))
  assert.equal(typed.code, 'voucher')
  assert.match(typed.error, /typed price/)

  // Anna has no discount permission; the voucher needs none.
  r = apply(checks, ev('discount.applied', { discount: vd() }, { check_id: id }))
  assert.ok(r.ok, r.error)
  checks = r.checks
  const c = checks[id]
  assert.equal(voucherDiscounts(c).length, 1)
  assert.equal(c.discounts[0].voucher_hold_id, hold)
  const t = checkTotals(c)
  assert.equal(t.total, 1800, 'the dish to nothing')
  const kinds = checkBreakdowns(c, t).discounts.map(d => d.kind)
  assert.deepEqual(kinds, ['voucher'])

  assert.equal(apply(checks, ev('discount.applied', { discount: vd({ id: ulid() }) }, { check_id: id })).code, 'duplicate')
  const second = apply(checks, ev('discount.applied', { discount: { id: ulid(), scope: 'line', type: 'percent', value: 10, line_ids: [a.id], name: 'Staff' } }, { check_id: id, staff_id: CARA }))
  assert.match(second.error, /gift voucher on it/)
  const comp = apply(checks, ev('discount.applied', { discount: { id: ulid(), scope: 'check', comp: true, reason: 'Late', name: 'Comp' } }, { check_id: id, staff_id: CARA }))
  assert.match(comp.error, /take it off before comping/)
  // A check discount (not a comp) still goes on: it comes off what is left.
  assert.ok(apply(checks, ev('discount.applied', { discount: { id: ulid(), scope: 'check', type: 'percent', value: 10, name: 'Ten' } }, { check_id: id, staff_id: CARA })).ok)

  // The covered dish: its price stays; modifiers may change; never deleted or fewer than the voucher takes.
  assert.equal(apply(checks, ev('line.changed', { line_id: a.id, unit_price: 1000 }, { check_id: id, staff_id: CARA })).code, 'voucher')
  assert.equal(apply(checks, ev('line.changed', { line_id: a.id, price_override: true, unit_price: 1300 }, { check_id: id, staff_id: CARA })).code, 'voucher')
  assert.ok(apply(checks, ev('line.changed', { line_id: a.id, modifiers: [{ name: 'Extra egg', price: 100 }] }, { check_id: id })).ok)
  assert.equal(apply(checks, ev('line.deleted', { line_id: a.id }, { check_id: id })).code, 'voucher')
  assert.ok(apply(checks, ev('line.deleted', { line_id: b.id }, { check_id: id })).ok, 'another dish is free to go')
  assert.ok(apply(checks, ev('line.changed', { line_id: a.id, qty: 2 }, { check_id: id })).ok)

  // Two of a dish under a voucher for both: one less leaves too little.
  const id2 = ulid()
  const two = line(600, 2)
  let r2 = apply(run([ev('check.opened', { mode: 'counter' }, { check_id: id2 }), ev('line.added', { line: two }, { check_id: id2 })]),
    ev('discount.applied', { discount: vd({ line_ids: [two.id], value: 1200, voucher_hold_id: uuid() }) }, { check_id: id2 }))
  assert.ok(r2.ok, r2.error)
  assert.equal(apply(r2.checks, ev('line.changed', { line_id: two.id, qty: 1 }, { check_id: id2 })).code, 'voucher')

  // Sent dishes: a void is refused while the voucher is on.
  r2 = apply(r2.checks, ev('lines.sent', { send_id: ulid(), line_ids: [two.id] }, { check_id: id2 }))
  assert.ok(r2.ok, r2.error)
  assert.equal(apply(r2.checks, ev('line.voided', { line_id: two.id, reason: 'Cold' }, { check_id: id2, staff_id: CARA })).code, 'voucher')
  const dId = r2.checks[id2].discounts[0].id
  const off = apply(r2.checks, ev('discount.removed', { discount_id: dId }, { check_id: id2, staff_id: CARA }))
  assert.ok(off.ok, off.error)
  assert.ok(apply(off.checks, ev('line.voided', { line_id: two.id, reason: 'Cold' }, { check_id: id2, staff_id: CARA })).ok)
})

test('moves and merges: a check with gift vouchers on stays whole', () => {
  const a = ulid(), b = ulid()
  const l1 = line()
  const checks = run([
    ev('check.opened', { mode: 'counter' }, { check_id: a }),
    ev('line.added', { line: l1 }, { check_id: a }),
    ev('voucher.added', { voucher: sold() }, { check_id: a }),
    ev('check.opened', { mode: 'counter' }, { check_id: b }),
    ev('line.added', { line: line() }, { check_id: b }),
  ])
  const move = apply(checks, ev('lines.moved', { line_ids: [l1.id], to_check_id: b }, { check_id: a, staff_id: CARA }))
  assert.equal(move.code, 'vouchers')
  const merge = apply(checks, ev('check.merged', { into_check_id: a }, { check_id: b, staff_id: CARA }))
  assert.equal(merge.code, 'vouchers', 'nor onto one that has them')
})

test('refunds: back on the gift voucher that paid, money capped (D9), sale refunds name the vouchers', () => {
  // A meal of 30.00: 20.00 by gift voucher, 10.00 cash.
  const id = ulid()
  const giftPay = ulid()
  let checks = run([
    ev('check.opened', { mode: 'counter' }, { check_id: id }),
    ev('line.added', { line: line(3000) }, { check_id: id }),
    ev('payment.added', { payment: { id: giftPay, tender: GIFT_VOUCHER, amount: 2000, voucher_hold_id: uuid() } }, { check_id: id }),
    ev('payment.added', { payment: { id: ulid(), tender: 'cash', amount: 1000 } }, { check_id: id }),
    ev('check.closed', {}, { check_id: id }),
  ])
  const refund = (r, extra = {}) => apply(checks, ev('refund.added', { refund: { id: ulid(), reason: 'Cold', ...r } }, { check_id: id, staff_id: CARA, ...extra }))
  let r = refund({ tender: 'cash', amount: 1100 })
  assert.equal(r.code, 'voucher_refund')
  assert.match(r.error, /At most £10 can go back this way: the rest was paid by gift voucher/)
  assert.ok(refund({ tender: 'cash', amount: 1000 }).ok)
  assert.equal(refund({ tender: GIFT_VOUCHER, amount: 500, payment_id: ulid() }).code, 'voucher')
  assert.match(refund({ tender: GIFT_VOUCHER, amount: 2100, payment_id: giftPay }).error, /more than (this gift voucher paid|was paid)/)
  r = refund({ tender: GIFT_VOUCHER, amount: 1500, payment_id: giftPay })
  assert.ok(r.ok, r.error)
  checks = r.checks
  assert.equal(checks[id].refunds[0].payment_id, giftPay)
  const more = apply(checks, ev('refund.added', { refund: { id: ulid(), tender: GIFT_VOUCHER, amount: 600, payment_id: giftPay, reason: 'x' } }, { check_id: id, staff_id: CARA }))
  assert.equal(more.code, 'voucher_refund')
  assert.match(more.error, /£5 can go back on it/)

  // Only paid by gift voucher: nothing in money.
  const id2 = ulid()
  const only = run([
    ev('check.opened', { mode: 'counter' }, { check_id: id2 }),
    ev('line.added', { line: line(1200) }, { check_id: id2 }),
    ev('payment.added', { payment: { id: ulid(), tender: GIFT_VOUCHER, amount: 1200, voucher_hold_id: uuid() } }, { check_id: id2 }),
    ev('check.closed', {}, { check_id: id2 }),
  ])
  const cash = apply(only, ev('refund.added', { refund: { id: ulid(), tender: 'cash', amount: 500, reason: 'x' } }, { check_id: id2, staff_id: CARA }))
  assert.match(cash.error, /refund it to the voucher/)
})

test('a payment refunded against, or paying for vouchers sold and kept, is not taken off (D9, D6; T1 review fixes)', () => {
  // A meal of 20.00 paid by gift voucher; 20.00 back on the voucher; opened again.
  const id = ulid()
  const giftPay = ulid()
  let checks = run([
    ev('check.opened', { mode: 'counter' }, { check_id: id }),
    ev('line.added', { line: line(2000) }, { check_id: id }),
    ev('payment.added', { payment: { id: giftPay, tender: GIFT_VOUCHER, amount: 2000, voucher_hold_id: uuid() } }, { check_id: id }),
    ev('check.closed', {}, { check_id: id }),
    ev('refund.added', { refund: { id: ulid(), tender: GIFT_VOUCHER, amount: 500, payment_id: giftPay, reason: 'Cold' } }, { check_id: id, staff_id: CARA }),
    ev('check.reopened', { reason: 'Wrong voucher' }, { check_id: id, staff_id: CARA }),
  ])
  // Taking it off would give the voucher its 20.00 back on top of the 5.00 refunded.
  const voided = apply(checks, ev('payment.voided', { payment_id: giftPay, reason: 'Wrong voucher' }, { check_id: id, staff_id: CARA }))
  assert.equal(voided.code, 'refunded')
  assert.match(voided.error, /refunded already/)
  assert.equal(voidProblem(checks[id], checks[id].payments[0]).code, 'refunded')
  // Not refunded: it comes off as before.
  const id1 = ulid()
  const free = ulid()
  checks = run([
    ev('check.opened', { mode: 'counter' }, { check_id: id1 }),
    ev('line.added', { line: line(2000) }, { check_id: id1 }),
    ev('payment.added', { payment: { id: free, tender: GIFT_VOUCHER, amount: 2000, voucher_hold_id: uuid() } }, { check_id: id1 }),
  ])
  assert.ok(apply(checks, ev('payment.voided', { payment_id: free, reason: 'Wrong voucher' }, { check_id: id1, staff_id: CARA })).ok)

  // A 50.00 voucher sold for cash, the check closed (the voucher sold and kept), opened again.
  const id2 = ulid()
  const v = sold({ amount: 5000 })
  const cashId = ulid(), cardId = ulid()
  checks = run([
    ev('check.opened', { mode: 'counter' }, { check_id: id2 }),
    ev('line.added', { line: line(1000) }, { check_id: id2 }),
    ev('voucher.added', { voucher: v }, { check_id: id2 }),
    ev('payment.added', { payment: { id: cashId, tender: 'cash', amount: 5000 } }, { check_id: id2 }),
    ev('payment.added', { payment: { id: cardId, tender: 'card_external', amount: 1000 } }, { check_id: id2 }),
    ev('check.closed', {}, { check_id: id2 }),
    ev('check.reopened', { reason: 'Add a drink' }, { check_id: id2, staff_id: CARA }),
  ])
  const cash = apply(checks, ev('payment.voided', { payment_id: cashId, reason: 'Given back' }, { check_id: id2, staff_id: CARA }))
  assert.equal(cash.code, 'voucher_money', 'the guest would have the voucher and the cash')
  assert.match(cash.error, /refund the voucher sale instead/)
  // The dish's card payment can come off: the cash still covers the voucher.
  const card = apply(checks, ev('payment.voided', { payment_id: cardId, reason: 'Wrong card' }, { check_id: id2, staff_id: CARA }))
  assert.ok(card.ok, card.error)
  // While the check is open and the voucher not sold yet (not locked), the close checks D6 instead.
  const id3 = ulid()
  const v3 = sold({ amount: 2500 })
  const cash3 = ulid()
  checks = run([
    ev('check.opened', { mode: 'counter' }, { check_id: id3 }),
    ev('voucher.added', { voucher: v3 }, { check_id: id3 }),
    ev('payment.added', { payment: { id: cash3, tender: 'cash', amount: 2500 } }, { check_id: id3 }),
  ])
  assert.ok(apply(checks, ev('payment.voided', { payment_id: cash3, reason: 'Wrong amount' }, { check_id: id3, staff_id: CARA })).ok)
})

test('a sale refund: the vouchers sold here, for what they were sold for; the rest stays live', () => {
  const id = ulid()
  const v1 = sold({ amount: 2500 }), v2 = sold({ amount: 1000, hint: 'ZZ99' })
  const events = [
    ev('check.opened', { mode: 'counter' }, { check_id: id }),
    ev('line.added', { line: line(3000) }, { check_id: id }),
    ev('voucher.added', { voucher: v1 }, { check_id: id }),
    ev('voucher.added', { voucher: v2 }, { check_id: id }),
    ev('payment.added', { payment: { id: ulid(), tender: 'card_external', amount: 6500 } }, { check_id: id }),
    ev('check.closed', {}, { check_id: id }),
  ]
  const checks = run(events)
  const refund = (r, from = checks) => apply(from, ev('refund.added', { refund: { id: ulid(), reason: 'Not wanted', tender: 'card_external', ...r } }, { check_id: id, staff_id: CARA }))
  // The meal back is fine; more than the meal would turn live vouchers into money.
  assert.ok(refund({ amount: 3000 }).ok)
  const over = refund({ amount: 3100 })
  assert.equal(over.code, 'voucher_refund')
  assert.match(over.error, /stay live/)
  assert.equal(refund({ amount: 2000, voucher_ids: [v1.voucher_id] }).code, 'voucher_refund', 'the face, no less')
  assert.match(refund({ amount: 2500, voucher_ids: [uuid()] }).error, /wasn't sold on this check/)
  let r = refund({ amount: 2500, voucher_ids: [v1.voucher_id] })
  assert.ok(r.ok, r.error)
  const c = r.checks[id]
  assert.equal(c.vouchers.find(v => v.id === v1.id).refunded, c.refunds[0].id)
  assert.deepEqual(c.refunds[0].voucher_ids, [v1.voucher_id])
  assert.equal(voucherTotals(c).list.find(v => v.id === v1.id).refunded, c.refunds[0].id)
  assert.match(refund({ amount: 2500, voucher_ids: [v1.voucher_id] }, r.checks).error, /\.\.\.K7Q2 was refunded already/)
  // The meal can still go back, and no more while the other voucher stays live.
  assert.ok(refund({ amount: 3000 }, r.checks).ok)
  assert.equal(refund({ amount: 3100 }, r.checks).code, 'voucher_refund')

  // Replayed from the events, the same check.
  const all = [...events, ev('refund.added', { refund: { id: ulid(), reason: 'x', tender: 'cash', amount: 1000, voucher_ids: [v2.voucher_id] } }, { check_id: id, staff_id: CARA })]
  const replayed = replay({}, all, { staffById })
  assert.deepEqual(replayed.refused, [])
  assert.ok(replayed.checks[id].vouchers.find(v => v.id === v2.id).refunded)
  assert.equal(replayed.checks[id].vouchers.find(v => v.id === v1.id).refunded, null)
})

test('the sequencer: each voucher event checked against the server\'s reservation; none without it', async () => {
  const events = new Map()
  const checks = {}
  let seq = 0
  const used = []
  const rows = new Map()
  const store = {
    run: (_v, fn) => fn(),
    findEvent: id => events.get(id) || null,
    findRejection: () => null,
    context: () => ({ staffById, print: {}, timezone: 'Europe/London', settings: {} }),
    venueState: () => ({ last_seq: seq, numbers: {}, day: { id: 'D1', business_date: '2026-12-18' } }),
    openDay: () => ({ id: 'D1', business_date: '2026-12-18' }),
    loadChecks: ids => Object.fromEntries(ids.filter(i => checks[i]).map(i => [i, checks[i]])),
    openCheckCount: () => 0,
    saveEvent: e => { events.set(e.id, e) },
    saveChecks: c => Object.assign(checks, c),
    saveJobs: () => {},
    saveRejection: () => {},
    saveVenueState: v => { seq = v.last_seq },
    closeDay: () => {},
    loadVoucher: need => rows.get(need.id) || null,
    useVoucher: (need, e) => { used.push([need.kind, need.id, e.id]) },
  }
  const s = createSequencer(store)
  const id = ulid()
  for (const e of [ev('check.opened', { mode: 'counter' }, { check_id: id }), ev('line.added', { line: line(3000) }, { check_id: id })]) {
    assert.ok((await s.submit(e)).ok)
  }
  // A sale the server reserved.
  const v = sold()
  rows.set(v.id, { id: v.id, venue_id: VENUE, check_id: id, status: 'reserved', event_id: null, voucher_id: v.voucher_id, kind: 'money', form: 'digital', amount_pence: 2500, vat_rate: null })
  const wrong = await s.submit(ev('voucher.added', { voucher: { ...v, voucher_id: uuid() } }, { check_id: id }))
  assert.equal(wrong.ok, false)
  assert.equal(wrong.code, 'voucher')
  assert.match(wrong.error, /doesn't match the sale/)
  const sale = ev('voucher.added', { voucher: v }, { check_id: id })
  assert.ok((await s.submit(sale)).ok)
  assert.deepEqual(used, [['issue', v.id, sale.id]])

  // A gift voucher payment on a hold for this check.
  const hold = uuid()
  const payId = ulid()
  rows.set(hold, { id: hold, venue_id: VENUE, check_id: id, status: 'reserved', used_event_id: null, kind: 'money', payment_id: payId, amount_pence: 1000 })
  const off = await s.submit(ev('payment.added', { payment: { id: payId, tender: GIFT_VOUCHER, amount: 900, voucher_hold_id: hold } }, { check_id: id }))
  assert.equal(off.code, 'voucher')
  assert.match(off.error, /holds £10.00, not £9.00/)
  const pay = ev('payment.added', { payment: { id: payId, tender: GIFT_VOUCHER, amount: 1000, voucher_hold_id: hold } }, { check_id: id })
  assert.ok((await s.submit(pay)).ok)
  assert.deepEqual(used[1], ['hold', hold, pay.id])
  const unknown = await s.submit(ev('payment.added', { payment: { id: ulid(), tender: GIFT_VOUCHER, amount: 500, voucher_hold_id: uuid() } }, { check_id: id }))
  assert.match(unknown.error, /wasn't found/)

  // A hub (no voucher loader) refuses every voucher event: they wait for the cloud (D28).
  const hub = createSequencer({ ...store, loadVoucher: undefined, useVoucher: undefined })
  const id2 = ulid()
  await hub.submit(ev('check.opened', { mode: 'counter' }, { check_id: id2 }))
  await hub.submit(ev('line.added', { line: line() }, { check_id: id2 }))
  for (const e of [
    ev('voucher.added', { voucher: sold() }, { check_id: id2 }),
    ev('payment.added', { payment: { id: ulid(), tender: GIFT_VOUCHER, amount: 500, voucher_hold_id: uuid() } }, { check_id: id2 }),
  ]) {
    const r = await hub.submit(e)
    assert.equal(r.ok, false)
    assert.equal(r.code, 'voucher')
    assert.match(r.error, /Gift vouchers need the internet/)
  }
  // Other events still go through on the hub.
  assert.ok((await hub.submit(ev('payment.added', { payment: { id: ulid(), tender: 'cash', amount: 1200 } }, { check_id: id2 }))).ok)
})

// ── Step T2: the till's screens ─────────────────────────────────────────────

test('T2: a digital voucher\'s send date rides on voucher.added, for the receipt\'s words', () => {
  const add = v => eventProblem(ev('voucher.added', { voucher: v }, { check_id: ulid() }))
  assert.equal(add(sold({ send_on: '2026-12-24' })), null)
  assert.equal(add(sold({ send_on: null })), null)
  assert.match(add(sold({ send_on: '24/12/2026' })), /send_on/)
  assert.match(add(sold({ send_on: 20261224 })), /send_on/)
  const id = ulid()
  const v = sold({ for: 'Sam', send_on: '2026-12-24' })
  const checks = run([ev('check.opened', { mode: 'counter' }, { check_id: id }), ev('voucher.added', { voucher: v }, { check_id: id }),
    ev('voucher.added', { voucher: sold() }, { check_id: id })])
  assert.equal(checks[id].vouchers[0].send_on, '2026-12-24')
  assert.equal(checks[id].vouchers[1].send_on, null)
})

test('T2: a voucher sold, in words (docs/VOUCHERS.md 6.1)', () => {
  assert.equal(soldVoucherText({ kind: 'money', form: 'card', hint: '8RWC' }), 'Gift voucher, card ...8RWC')
  assert.equal(soldVoucherText({ kind: 'money', form: 'card' }), 'Gift voucher, card')
  assert.equal(soldVoucherText({ kind: 'money', form: 'digital', for: 'Sam', send_on: '2026-12-12' }), 'Gift voucher for Sam, emailed 12 Dec')
  assert.equal(soldVoucherText({ kind: 'item', name: 'Afternoon tea', form: 'digital', send_on: '2027-01-03' }), 'Gift voucher: Afternoon tea, emailed 3 Jan')
  assert.equal(soldVoucherText({ kind: 'item', name: 'Afternoon tea', form: 'card', hint: 'AB12' }), 'Gift voucher: Afternoon tea, card ...AB12')
  assert.equal(soldVoucherText({ kind: 'money', form: 'digital' }), 'Gift voucher, emailed', 'no day known')
  // Sold today and sent when the check is paid: the day it was sold, on the venue's clock.
  assert.equal(soldVoucherText({ kind: 'money', form: 'digital', for: 'Jo', at: '2026-12-19T14:00:00Z' }), 'Gift voucher for Jo, emailed 19 Dec')
  // Half past midnight in London in June is still the 10th in UTC: the venue's day (review fix F6).
  const late = { kind: 'money', form: 'digital', at: '2026-06-10T23:30:00Z' }
  assert.equal(soldVoucherText(late), 'Gift voucher, emailed 11 Jun', 'London by default')
  assert.equal(soldVoucherText(late, 'Europe/London'), 'Gift voucher, emailed 11 Jun')
  assert.equal(soldVoucherText(late, 'America/New_York'), 'Gift voucher, emailed 10 Jun')
  // A day that isn't one is left out, never "45 undefined".
  assert.equal(soldVoucherText({ kind: 'money', form: 'digital', send_on: '2026-13-45' }), 'Gift voucher, emailed')
  assert.equal(soldVoucherText({ kind: 'money', form: 'digital', send_on: '2026-02-30' }), 'Gift voucher, emailed')
  assert.equal(soldVoucherText({ kind: 'money', form: 'digital', at: 'not a time' }), 'Gift voucher, emailed')
})

test('T2: a check waits for a gift voucher event only while what it names is still on the check (D28; review fix F2)', () => {
  const id = ulid()
  const v = sold()
  const pay = { id: ulid(), tender: GIFT_VOUCHER, amount: 1000, voucher_hold_id: uuid() }
  const added = ev('voucher.added', { voucher: v }, { check_id: id })
  const paid = ev('payment.added', { payment: pay }, { check_id: id })
  let checks = run([
    ev('check.opened', { mode: 'counter' }, { check_id: id }),
    ev('line.added', { line: line(3000) }, { check_id: id }),
    added, paid,
  ])
  assert.equal(voucherEventOn(checks[id], added), true)
  assert.equal(voucherEventOn(checks[id], paid), true)
  // Staff take the sale off and the payment off: neither waits any more.
  checks = apply(checks, ev('voucher.removed', { id: v.id }, { check_id: id })).checks
  checks = apply(checks, ev('payment.voided', { payment_id: pay.id, reason: 'Wrong voucher' }, { check_id: id, staff_id: CARA })).checks
  assert.equal(voucherEventOn(checks[id], added), false)
  assert.equal(voucherEventOn(checks[id], paid), false)
  // An item voucher's discount, then taken off.
  const a = checks[id].lines[0]
  const disc = { id: ulid(), scope: 'line', type: 'amount', value: 1000, line_ids: [a.id], name: 'Gift voucher', voucher_hold_id: uuid() }
  const applied = ev('discount.applied', { discount: disc }, { check_id: id })
  checks = apply(checks, applied).checks
  assert.equal(voucherEventOn(checks[id], applied), true)
  checks = apply(checks, ev('discount.removed', { discount_id: disc.id }, { check_id: id, staff_id: CARA })).checks
  assert.equal(voucherEventOn(checks[id], applied), false)
  // Anything else, and a check it can't see, waits.
  assert.equal(voucherEventOn(checks[id], ev('refund.added', { refund: { id: ulid() } }, { check_id: id })), true)
  assert.equal(voucherEventOn(null, added), true)
})

test('T2: what a gift voucher may pay, and what can go back where (D6, D9)', () => {
  // A meal of 12.00 and a 25.00 voucher sold: 37.00 due, a gift voucher pays the meal only.
  const id = ulid()
  const v = sold()
  let checks = run([
    ev('check.opened', { mode: 'counter' }, { check_id: id }),
    ev('line.added', { line: line(1200) }, { check_id: id }),
    ev('voucher.added', { voucher: v }, { check_id: id }),
  ])
  assert.equal(checkTotals(checks[id]).balance, 3700)
  assert.equal(nonMoneyLeft(checks[id]), 1200)
  let r = apply(checks, ev('payment.added', { payment: { id: ulid(), tender: 'cash', amount: 1000 } }, { check_id: id }))
  assert.ok(r.ok, r.error)
  checks = { ...checks, ...r.checks }
  assert.equal(nonMoneyLeft(checks[id]), 1200, 'cash pays the voucher first')
  r = apply(checks, ev('payment.added', { payment: { id: ulid(), tender: 'cash', amount: 1500 } }, { check_id: id }))
  checks = { ...checks, ...r.checks }
  assert.equal(nonMoneyLeft(checks[id]), 1200, 'the voucher is paid now; the meal is left')
  const giftPay = ulid()
  r = apply(checks, ev('payment.added', { payment: { id: giftPay, tender: GIFT_VOUCHER, amount: 1300, voucher_hold_id: uuid() } }, { check_id: id }))
  assert.equal(r.code, 'overpaid')
  r = apply(checks, ev('payment.added', { payment: { id: giftPay, tender: GIFT_VOUCHER, amount: 1200, voucher_hold_id: uuid(), label: 'Gift voucher ...8RWC (£5.00 left)' } }, { check_id: id }))
  assert.ok(r.ok, r.error)
  checks = { ...checks, ...r.checks }
  assert.equal(checks[id].payments.at(-1).label, 'Gift voucher ...8RWC (£5.00 left)', 'the hold\'s words label the payment')
  assert.equal(nonMoneyLeft(checks[id]), 0)
  r = apply(checks, ev('check.closed', {}, { check_id: id }))
  assert.ok(r.ok, r.error)
  checks = { ...checks, ...r.checks }
  const c = checks[id]
  assert.equal(giftRefundLeft(c, giftPay), 1200)
  assert.equal(giftRefundLeft(c, ulid()), 0, 'not one of its payments')
  assert.equal(moneyRefundLeft(c), 0, 'the money paid the voucher, which stays live')
  assert.equal(moneyRefundLeft(c, [v.voucher_id]), 2500, 'refunding the voucher sale frees its money')
  r = apply(checks, ev('refund.added', { refund: { id: ulid(), tender: GIFT_VOUCHER, amount: 200, payment_id: giftPay, reason: 'Cold' } }, { check_id: id, staff_id: CARA }))
  assert.ok(r.ok, r.error)
  assert.equal(giftRefundLeft(r.checks[id], giftPay), 1000)
})

test('T2: the receipt lists the vouchers sold before TOTAL, which is what was due', () => {
  const id = ulid()
  const checks = run([
    ev('check.opened', { mode: 'counter' }, { check_id: id }),
    ev('line.added', { line: line(1200) }, { check_id: id }),
    ev('voucher.added', { voucher: sold({ for: 'Sam', send_on: '2026-12-12' }) }, { check_id: id }),
    ev('voucher.added', { voucher: sold({ kind: 'item', form: 'card', amount: 1500, vat_rate: 20, name: 'Afternoon tea', hint: 'AB12' }) }, { check_id: id }),
    ev('payment.added', { payment: { id: ulid(), tender: 'cash', amount: 5200 } }, { check_id: id }),
  ])
  const ops = billOps(checks[id], { settings: {}, venue: { name: 'Thai Cafe' } })
  const pairs = ops.filter(o => o.t === 'pair').map(o => o.left + ' | ' + o.right)
  const at = name => pairs.findIndex(x => x.startsWith(name))
  assert.ok(at('Gift voucher for Sam, emailed 12 Dec | ') >= 0, pairs.join('\n'))
  // Sold late in the evening, sent when paid: the receipt says the venue's day, from the print config's time zone.
  const late = run([
    ev('check.opened', { mode: 'counter' }, { check_id: id }),
    ev('voucher.added', { voucher: sold({ for: 'Jo' }) }, { check_id: id, client_at: '2026-06-10T23:30:00Z' }),
  ])
  const words = cfg => billOps(late[id], cfg).filter(o => o.t === 'pair').map(o => o.left).find(x => x.startsWith('Gift voucher for Jo'))
  assert.equal(words({ settings: {}, venue: { name: 'Thai Cafe' }, timezone: 'Europe/London' }), 'Gift voucher for Jo, emailed 11 Jun')
  assert.equal(words({ settings: {}, venue: { name: 'Thai Cafe' }, timezone: 'America/New_York' }), 'Gift voucher for Jo, emailed 10 Jun')
  assert.ok(pairs.some(x => /^Gift voucher: Afternoon tea, card \.\.\.AB12 \| .*15\.00/.test(x)), pairs.join('\n'))
  assert.ok(at('Gift voucher for Sam') < at('TOTAL'))
  assert.match(pairs[at('TOTAL')], /52\.00/, 'TOTAL is the meal and the vouchers')
  // The dish's VAT and the item voucher's VAT, one 20% row: 12.00 + 15.00 gross is 22.50 net, 4.50 VAT.
  const vat = pairs.filter(x => x.startsWith('VAT'))
  assert.deepEqual(vat, ['VAT 20% on £22.50 | £4.50'])
})

test('T2: Sell a gift voucher is a till layout button for the order', () => {
  const a = BUTTON_ACTIONS.find(x => x.key === 'sell_voucher')
  assert.ok(a)
  assert.equal(a.check, true)
  assert.equal(a.label, 'Sell a gift voucher')
})

test('T2: an item voucher takes off its dearest dishes\' own price (D22)', () => {
  const a = { id: 'a', item_id: 'tea', qty: 1, unit_price: 1800 }
  const b = { id: 'b', item_id: 'tea', qty: 2, unit_price: 2200 }
  const c = { id: 'c', item_id: 'tea', qty: 1, unit_price: 1500 }
  const check = { lines: [a, b, c], discounts: [] }
  const rules = { item: { qty: 2, item_ids: ['tea'], section_ids: [] } }
  assert.equal(itemCoverValue(rules, check, ['a']), 1800)
  assert.equal(itemCoverValue(rules, check, ['a', 'b']), 4400, 'the two dearest units: both of line b')
  assert.equal(itemCoverValue(rules, check, ['a', 'c']), 3300)
  assert.equal(itemCoverValue(rules, check, []), 0)
  assert.equal(itemCoverValue(rules, check, ['nope']), 0)
  assert.equal(itemCoverValue({ item: { qty: 1 } }, check, ['a', 'b']), 2200)
  // What it gives is what the server's check allows, and no more.
  for (const ids of [['a'], ['a', 'b'], ['a', 'c']]) {
    const value = itemCoverValue(rules, check, ids)
    assert.equal(itemCoverProblem(rules, check, ids, value), null)
    assert.match(itemCoverProblem(rules, check, ids, value + 1), /at most/)
  }
})
