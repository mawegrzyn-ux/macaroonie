import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanSurcharges } from '../tipPots.js'

test('cleanSurcharges: percentages to 2 decimal places', () => {
  assert.deepEqual(cleanSurcharges([{ name: 'Card fees', pct: 2.501 }]), [{ name: 'Card fees', pct: 2.5 }])
  assert.deepEqual(cleanSurcharges([{ name: 'Card fees', pct: '2.50' }]), [{ name: 'Card fees', pct: 2.5 }])
  assert.deepEqual(cleanSurcharges([{ name: 'Tax', pct: '12.345' }]), [{ name: 'Tax', pct: 12.35 }])
})

test('cleanSurcharges: 0%, blank and rounded-away rows are left out', () => {
  assert.deepEqual(cleanSurcharges([
    { name: 'Nothing', pct: 0 },
    { name: 'Blank', pct: '' },
    { name: 'Tiny', pct: 0.004 },
    { name: 'Not a number', pct: 'abc' },
    { name: 'Kept', pct: 1 },
  ]), [{ name: 'Kept', pct: 1 }])
})

test('cleanSurcharges: blank names become null, names are trimmed', () => {
  assert.deepEqual(cleanSurcharges([{ name: '  ', pct: 3 }, { pct: 4 }, { name: ' Fees ', pct: 5 }]),
    [{ name: null, pct: 3 }, { name: null, pct: 4 }, { name: 'Fees', pct: 5 }])
})

test('cleanSurcharges: the order is kept, and no list is an empty one', () => {
  assert.deepEqual(cleanSurcharges([{ name: 'B', pct: 20 }, { name: 'A', pct: 2 }]).map(s => s.name), ['B', 'A'])
  assert.deepEqual(cleanSurcharges(null), [])
  assert.deepEqual(cleanSurcharges(undefined), [])
})
