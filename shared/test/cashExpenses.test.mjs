import test from 'node:test'
import assert from 'node:assert/strict'
import { receiptParts, splitState, matchStatement, payments, byReceipt, cleanItems, itemsState, itemsToParts, expenseTotals, MAX_ITEMS } from '../cashExpenses.js'

const part = (description, amount, vat_amount, category_id) => ({ description, amount, vat_amount, category_id })

test('parts of a receipt: kept only when they are two kinds of thing that make up the total', () => {
  const two = [part('Milk', 20, 0, 'food'), part('Bleach', 12.4, 2.07, 'clean')]
  assert.deepEqual(receiptParts(two, { total: 32.4, vat: 2.07 }), two)
  assert.deepEqual(receiptParts(two, { total: 32.43, vat: 2.07 }), [], '3p out')
  assert.deepEqual(receiptParts(two, { total: 40 }), [])
  assert.deepEqual(receiptParts(two, {}), [], 'no total read')
  assert.deepEqual(receiptParts([two[0]], { total: 20 }), [], 'one thing')
  assert.deepEqual(receiptParts([part('Milk', 20, 0, 'food'), part('Eggs', 12.4, 0, 'food')], { total: 32.4 }), [], 'one category')
  assert.deepEqual(receiptParts([...two, part('?', undefined, 0, null)], { total: 32.4 }), [], 'a part that couldn\'t be read')
  assert.deepEqual(receiptParts(undefined, { total: 5 }), [])
})

test('parts of a receipt: a penny or two goes on the biggest, one category is one part', () => {
  const near = receiptParts([part('Milk', 20, 0, 'food'), part('Bleach', 12.38, 2, 'clean')], { total: 32.4, vat: 2.01 })
  assert.deepEqual(near.map(p => [p.amount, p.vat_amount]), [[20.02, 0], [12.38, 2.01]])
  const joined = receiptParts([part('Milk', 1.1, 0, 'food'), part('Bleach', 3, 0.5, 'clean'), part('Eggs', 2.2, 0, 'food')], { total: 6.3, vat: 0.5 })
  assert.deepEqual(joined, [part('Milk, Eggs', 3.3, 0, 'food'), part('Bleach', 3, 0.5, 'clean')])
})

test('parts of a receipt: VAT that doesn\'t fit the receipt\'s is left for the person', () => {
  const p = [part('Milk', 20, undefined, 'food'), part('Bleach', 12.4, 2.07, 'clean')]
  assert.deepEqual(receiptParts(p, { total: 32.4, vat: 2.07 }).map(x => x.vat_amount), [null, null])
  assert.deepEqual(receiptParts([part('Milk', 20, 1, 'food'), p[1]], { total: 32.4, vat: 2.07 }).map(x => x.vat_amount), [null, null])
  assert.deepEqual(receiptParts(p, { total: 32.4, vat: 0 }).map(x => x.vat_amount), [0, 0])
})

test('a split can be saved once it adds up', () => {
  const parts = [part('Milk', 20, 0), part('Bleach', 12.4, 2.07)]
  const at = (over, more = {}) => splitState({ total: 32.4, vat: 2.07, parts: parts.map((p, i) => ({ ...p, ...over[i] })), ...more })
  assert.deepEqual(at([]), { left: 0, vat_left: 0, ok: true, why: null })
  assert.deepEqual(at([{ amount: 19.9 }]), { left: 0.1, vat_left: 0, ok: false, why: 'left' })
  assert.equal(at([{ amount: 20.01 }]).left, -0.01)
  assert.equal(at([{ amount: 0 }]).why, 'amount')
  assert.equal(at([{ description: ' ' }]).why, 'description')
  assert.equal(at([{ vat_amount: 21 }]).why, 'vat')
  assert.equal(splitState({ total: 5, parts: [part('A', 5, 0)] }).why, 'few')
  assert.equal(at([{ vat_amount: 0.5 }]).ok, true, 'VAT left over is said, not refused')
  assert.equal(splitState({ total: 0.3, parts: [part('A', 0.1, 0), part('B', 0.2, 0)] }).ok, true, 'in pence')
})

test('a statement\'s rows: each expense is only ever one row\'s, the nearest first', () => {
  const e1 = { date: '2026-12-01', amount: '4.50', description: 'Coffee' }
  const e2 = { date: '2026-12-10', amount: 9, description: 'Taxi' }
  const rows = [
    { date: '2026-12-04', amount: 4.5 }, { date: '2026-12-02', amount: 4.5 }, { date: '2026-12-14', amount: 9 }, { date: null, amount: 9 },
  ]
  assert.deepEqual(matchStatement(rows, [e1, e2]), [null, e1, null, null])
  assert.deepEqual(matchStatement([{ date: '2026-12-13', amount: 9 }], [e2]), [e2], 'three days either side')
  assert.deepEqual(matchStatement([{ date: '2026-12-10', amount: 9.01 }], [e2]), [null])
})

test('a receipt split into parts is one payment on a statement', () => {
  assert.deepEqual(payments([
    { date: '2026-12-01', amount: '20.10', description: 'Milk', receipt_url: '/r/1' },
    { date: '2026-12-01', amount: '12.30', description: 'Bleach', receipt_url: '/r/1' },
    { date: '2026-12-01', amount: '3.00', description: 'Ice', receipt_url: null },
    { date: '2026-12-01', amount: '3.00', description: 'Ice again', receipt_url: null },
  ]), [
    { date: '2026-12-01', amount: 32.4, description: 'Milk, Bleach' },
    { date: '2026-12-01', amount: 3, description: 'Ice' },
    { date: '2026-12-01', amount: 3, description: 'Ice again' },
  ])
})

test('the lines of a receipt: nothing is made up, empty ones go', () => {
  assert.deepEqual(cleanItems([{ what: ' Milk  2L ', qty: 2, amount: 2.499 }, { what: '', qty: 3, amount: null }, { amount: -1 }, { what: 'Eggs', qty: 0, amount: NaN }, null]),
    [{ what: 'Milk 2L', qty: 2, amount: 2.5 }, { what: 'Item', qty: null, amount: -1 }, { what: 'Eggs', qty: null, amount: null }])
  assert.deepEqual(cleanItems(undefined), [])
  assert.equal(cleanItems(Array(MAX_ITEMS + 5).fill({ what: 'x' })).length, MAX_ITEMS)
})

test('what the lines come to beside what was paid', () => {
  const items = [{ what: 'a', amount: 0.1 }, { what: 'b', amount: 0.2 }]
  assert.deepEqual(itemsState({ amount: 0.3, items }), { count: 2, unread: 0, total: 0.3, off: 0, adds_up: true })
  assert.equal(itemsState({ amount: 0.36, items }).off, 0.06)
  assert.equal(itemsState({ amount: '0.25', items }).off, -0.05)
  assert.deepEqual(itemsState({ amount: 0.3, items: [...items, { what: 'c', amount: null }] }), { count: 3, unread: 1, total: 0.3, off: 0, adds_up: false })
  assert.equal(itemsState({ amount: 5, items: [] }).adds_up, true, 'none is nothing to say')
})

test('each line goes on the part of its category, one of none on the biggest', () => {
  const parts = [{ amount: 3, category_id: 'clean' }, { amount: 5, category_id: 'food' }]
  const line = (what, category_id) => ({ what, qty: null, amount: 1, category_id })
  assert.deepEqual(itemsToParts([line('Milk', 'food'), line('Bleach', 'clean'), line('Bag')], parts).map(p => p.items.map(i => i.what)), [['Bleach'], ['Milk', 'Bag']])
  assert.deepEqual(itemsToParts([line('Milk')], []), [])
})

test('a receipt is one row with its parts, and a period keeps cash and card apart', () => {
  const list = [
    { id: 1, date: '2026-11-01', receipt_url: 'a', amount: '0.10', vat_amount: '0', category_id: 'f', category_name: 'Food' },
    { id: 2, date: '2026-11-01', receipt_url: null, amount: '5.00', category: 'Old name' },
    { id: 3, date: '2026-11-01', receipt_url: 'a', amount: '0.20', paid_by_card: true, category_id: 'c', category_name: 'Cleaning' },
    { id: 4, date: '2026-11-02', receipt_url: 'a', amount: '1.00', category_id: 'f', category_name: 'Food' },
  ]
  assert.deepEqual(byReceipt(list).map(r => [r.amount, r.parts.map(p => p.id)]), [[0.3, [1, 3]], [5, [2]], [1, [4]]])
  const t = expenseTotals(list)
  assert.deepEqual([t.cash, t.card, t.count, t.without_receipt], [6.1, 0.2, 4, 1])
  assert.deepEqual(t.by_category.map(c => [c.name, c.cash, c.card]), [['Old name', 5, 0], ['Food', 1.1, 0], ['Cleaning', 0, 0.2]])
})
