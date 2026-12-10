import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanSurcharges, potSwitchSteps } from '../tipPots.js'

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

test('potSwitchSteps: the steps that switch a pot back from a week, with each later On or Off made again', () => {
  const wc = w => 'w/c ' + w
  const tl = (...rows) => rows.map(([from, value]) => ({ from, value }))
  const bin = w => `open Bar in Tip pots, tap Delete tip pot and switch it off from w/c ${w}`
  // Back to off from a week: the bin (a pot never used is deleted).
  assert.deepEqual(potSwitchSteps('Bar', tl(['', false], ['B', true]), 'B', false, wc), [bin('B') + ', or delete it if it has never been used'])
  // Back to off with a later Off: the bin gives the pot that Off anyway, and
  // the "no pot" changes that Off left on the sources the bin sends back go.
  assert.deepEqual(potSwitchSteps('Bar', tl(['', false], ['B', true], ['C', false]), 'B', false, wc), [
    bin('B') + ', or delete it if it has never been used',
    'Then, in Rule changes, remove the "no pot" change from w/c C of each source Delete tip pot sends back to another pot, where it has one',
  ])
  // Back to on, off this week: one save with its sources.
  assert.deepEqual(potSwitchSteps('Bar', tl(['', true], ['B', false]), 'B', true, wc),
    ['open Bar in Tip pots, tick On and its sources, and save from w/c B'])
  // Back to on, on this week: the bin from the week first.
  assert.deepEqual(potSwitchSteps('Bar', tl(['', true], ['B', false], ['D', true]), 'B', true, wc),
    [bin('B') + ', as it is on this week', 'Then open it again, tick On and its sources, and save from w/c B'])
  // Later rows after the first are made again, each from its own week.
  assert.deepEqual(potSwitchSteps('Bar', tl(['', true], ['A', false], ['B', true], ['C', false], ['D', true]), 'A', true, wc), [
    bin('A') + ', as it is on this week', 'Then open it again, tick On and its sources, and save from w/c A',
    'Then switch it off again from w/c C with Delete tip pot', 'Then switch it on again from w/c D: tick On and its sources, and save from that week',
  ])
  // The rows in any order.
  assert.deepEqual(potSwitchSteps('Bar', tl(['D', true], ['B', false], ['', true]), 'B', true, wc),
    potSwitchSteps('Bar', tl(['', true], ['B', false], ['D', true]), 'B', true, wc))
})
