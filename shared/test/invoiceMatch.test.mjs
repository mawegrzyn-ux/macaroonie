// A supplier's invoice against what came (shared/invoiceMatch.js, inventory.invoice-matching).
import test from 'node:test'
import assert from 'node:assert/strict'
import { invoiceMatch, creditWords } from '../invoiceMatch.js'

const L = (idx, o) => ({ idx, description: 'Line ' + idx, qty: 1, unit_price: null, line_total: null, vat_rate: 0, is_charge: false, ...o })
const line = (o = {}) => ({ id: 'l1', item_id: 'i1', item_name: 'Rice', pack_label: 'Sack', invoice_id: 'inv', invoice_idxs: [0], invoice_qty: 10, invoice_price: 20, invoice_vat_rate: 0, received_qty: 10, price: 20, qty: 10, ...o })
const inv = (o = {}) => ({ id: 'inv', lines: [L(0, { qty: 10, unit_price: 20 })], subtotal: 200, vat: 0, total: 200, applied_at: '2026-12-24', ...o })
const kinds = m => m.credits.map(c => [c.reason, c.qty, c.net])

test('what was charged and came at the ordered price owes nothing', () => {
  const m = invoiceMatch({ invoice: inv(), lines: [line()] })
  assert.deepEqual([m.goods, m.sums, m.credits, m.agrees], [200, { lines: true, total: true }, [], true])
})

test('short is asked at the price charged, too dear only on what came', () => {
  const m = invoiceMatch({ invoice: inv({ lines: [L(0, { qty: 10, unit_price: 22 })], subtotal: 220, total: 220 }), lines: [line({ invoice_price: 22, received_qty: 8 })] })
  assert.deepEqual(kinds(m), [['short', 2, 44], ['overcharged', 8, 16]])
  assert.equal(m.credit_net, 60)
  assert.deepEqual(m.credits.map(c => creditWords(c, n => '£' + n)), ['Charged for 10, 8 came', 'Charged £22 for one, ordered at £20'])
  // Without an order, or for a line nobody ordered, there is no price it should have been.
  assert.deepEqual(kinds(invoiceMatch({ invoice: inv(), lines: [line({ invoice_price: 22 })], noOrder: true })), [])
  assert.deepEqual(kinds(invoiceMatch({ invoice: inv(), lines: [line({ invoice_price: 22, added_on_receipt: true })] })), [])
  // Cheaper than ordered, or more than was charged for: nothing is owed.
  assert.deepEqual(kinds(invoiceMatch({ invoice: inv(), lines: [line({ invoice_price: 18, received_qty: 12 })] })), [])
})

test('a line nothing was booked in for counts once the invoice was used, never a charge', () => {
  const lines = [L(0, { qty: 10, unit_price: 20 }), L(1, { qty: 2, line_total: 12, vat_rate: 20 }), L(2, { line_total: 5, is_charge: true, description: 'Fuel' })]
  assert.deepEqual(kinds(invoiceMatch({ invoice: inv({ lines }), lines: [line()] })), [['not_ordered', 2, 12]])
  assert.deepEqual(kinds(invoiceMatch({ invoice: inv({ lines, applied_at: null }), lines: [line()] })), [])
})

test('a delivery charge above the one expected, given on a line, apart, or both, is counted once', () => {
  const charge = L(1, { line_total: 8, is_charge: true, description: 'Delivery' })
  for (const o of [{ lines: [L(0, { qty: 10, unit_price: 20 }), charge], subtotal: 208 }, { delivery_charge: 8 }, { lines: [L(0, { qty: 10, unit_price: 20 }), charge], delivery_charge: 8, subtotal: 208 }]) {
    const m = invoiceMatch({ invoice: inv({ ...o, total: 208 }), lines: [line()], deliveryCharge: 5 })
    assert.deepEqual([kinds(m), m.charges], [[['charge', 1, 3]], 8], JSON.stringify(o))
  }
  assert.deepEqual(kinds(invoiceMatch({ invoice: inv({ delivery_charge: 8 }), lines: [line()] })), [], 'nobody said what to expect')
})

test('sums are said wrong only when they are printed and wrong by more than rounding', () => {
  assert.deepEqual(invoiceMatch({ invoice: inv({ subtotal: 210, total: 200 }), lines: [line()] }).sums, { lines: false, total: false })
  assert.deepEqual(invoiceMatch({ invoice: inv({ subtotal: null, vat: null }), lines: [line()] }).sums, { lines: null, total: null })
  assert.equal(invoiceMatch({ invoice: inv({ subtotal: 200.01, total: 200.01 }), lines: [line()] }).sums.lines, true)
  assert.equal(invoiceMatch({ invoice: inv({ lines: [L(0, { qty: null })] }), lines: [line()] }).sums.lines, null, 'a line without an amount')
})
