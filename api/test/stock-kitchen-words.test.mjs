// The central kitchen in words, and the amounts its windows start with (no database).
import test from 'node:test'
import assert from 'node:assert/strict'
import { typedFrom, needWords, shortWords, kitchenSays } from '../../admin/src/components/stock/kitchenWords.js'

const item = { base_unit: 'each', default_unit: 'tray', units: [{ key: 'each', base_qty: 1, kind: 'standard' }, { key: 'tray', base_qty: 12, kind: 'own' }] }
const food = { base_unit: 'g', default_unit: 'kg', units: [{ key: 'g', base_qty: 1, kind: 'standard' }, { key: 'kg', base_qty: 1000, kind: 'standard' }] }

test('an amount is filled in exactly, in the item\'s own unit where it comes out', () => {
  assert.deepEqual(typedFrom(24, item), { qty: 2, unit: 'tray' })
  assert.deepEqual(typedFrom(4, item), { qty: 4, unit: 'each' })
  assert.deepEqual(typedFrom(2500, food), { qty: 2.5, unit: 'kg' })
  assert.deepEqual(typedFrom(0, food), { qty: 0, unit: 'g' })
})

test('what is said', () => {
  assert.equal(needWords({ base_unit: 'g', asked_base: 9000, for_batches_base: 0, keep_base: 1000, on_hand: 3000 }), '9 kg asked for, 1 kg to keep here, 3 kg on hand')
  assert.equal(needWords({ base_unit: 'g', asked_base: 9000, on_hand: null }), '9 kg asked for, not counted yet')
  const a = { state: 'on_way', lines: [{ name: 'Chicken', base_unit: 'g', qty_base: 5000, sent_base: 4000, arrived_base: 0 }] }
  assert.equal(shortWords(a), 'Short: 1 kg Chicken')
  assert.equal(shortWords({ ...a, state: 'part_sent' }), '')
  assert.equal(kitchenSays({ days: [{ day: '2026-12-25', count: 1, late: true }, { day: '2026-12-29', count: 2 }] }), '3 requests to send, the first for Fri 25 Dec. 1 is late.')
})
