import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  columnParts, stackOrder, columnsLayout, columnsClass, columnsCss, COLUMN_RATIOS, STACK_AT,
} from '../columnsBlock.js'

const cols = n => Array.from({ length: n }, (_, i) => ({ id: 'c' + i, blocks: [] }))

test('a ratio sets each column\'s share; one that doesn\'t fit the count is equal widths', () => {
  assert.deepEqual(columnParts(2, '1-2'), [1, 2])
  assert.deepEqual(columnParts(2, '3-1'), [3, 1])
  assert.deepEqual(columnParts(3, '1-2-1'), [1, 2, 1])
  assert.deepEqual(columnParts(3, '1-2'), [1, 1, 1], 'a two-column ratio on three columns')
  assert.deepEqual(columnParts(4, '1-2'), [1, 1, 1, 1])
  assert.deepEqual(columnParts(2, undefined), [1, 1])
  assert.deepEqual(columnParts(0, 'equal'), [])
  for (const [n, list] of Object.entries(COLUMN_RATIOS)) {
    for (const r of list) assert.equal(r.parts.length, Number(n), r.value)
  }
  assert.equal(columnsLayout({ columns: cols(2), ratio: '1-3' }).template, 'minmax(0, 1fr) minmax(0, 3fr)')
})

test('the order once stacked: listed ids first, then the rest in the row\'s order', () => {
  assert.deepEqual(stackOrder(cols(3), ['c2', 'c0', 'c1']), [1, 2, 0])
  assert.deepEqual(stackOrder(cols(3), ['c2']), [1, 2, 0], 'c2 first, then c0 and c1')
  assert.deepEqual(stackOrder(cols(3), ['zz', 'c1', 'c1']), [1, 0, 2], 'unknown and repeated ids left out')
  assert.deepEqual(stackOrder(cols(2), null), [0, 1])
  assert.deepEqual(stackOrder([{ id: null }, { id: 'b' }], ['b']), [1, 0])
})

test('the layout: gap, alignment, stacking width, background, each column\'s order', () => {
  const l = columnsLayout({ columns: cols(2), gap: 'wide', align: 'center', stackOn: 'tablet', background: 'accent', mobile_order: ['c1', 'c0'] })
  assert.equal(l.gap, 56)
  assert.equal(l.alignItems, 'center')
  assert.equal(l.stackAt, STACK_AT.tablet)
  assert.deepEqual(l.background, { bg: 'var(--c-accent)', fg: '#fff' })
  assert.deepEqual(l.columns.map(c => c.order), [1, 0])
  const plain = columnsLayout({ columns: cols(2), gap: 'nope', align: 'toString', stackOn: 'never', background: 'constructor' })
  assert.equal(plain.gap, 32)
  assert.equal(plain.alignItems, 'start')
  assert.equal(plain.stackAt, 0)
  assert.equal(plain.background, null)
  assert.equal(columnsLayout({}).template, 'minmax(0, 1fr)')
})

test('the CSS: the grid always, stacking in a container query with each column\'s order', () => {
  const l = columnsLayout({ columns: cols(2), ratio: '2-1', mobile_order: ['c1'] })
  const css = columnsCss('cols-a1', l)
  assert.match(css, /^\.cols-a1\{container-type:inline-size\}/)
  assert.match(css, /\.cols-a1 \.cols-grid\{display:grid;grid-template-columns:minmax\(0, 2fr\) minmax\(0, 1fr\);gap:32px;align-items:start\}/)
  assert.match(css, /@container \(max-width: 700px\)\{\.cols-a1 \.cols-grid\{grid-template-columns:minmax\(0, 1fr\)\}\.cols-a1 \.cols-col-0\{order:1\}\.cols-a1 \.cols-col-1\{order:0\}\}/)
  assert.match(css, /@supports not \(container-type: inline-size\)\{@media \(max-width: 700px\)\{\.cols-a1 \.cols-grid\{grid-template-columns:minmax\(0, 1fr\)\}.*\}\}$/,
    'an older browser stacks by the window')
  const scoped = columnsCss('cols-a1', l, { scope: '[data-preview="mobile"] ' })
  assert.match(scoped, /\[data-preview="mobile"\] \.cols-a1 \.cols-grid\{grid-template-columns:minmax\(0, 1fr\)\}/)
  assert.doesNotMatch(columnsCss('cols-a1', columnsLayout({ columns: cols(2), stackOn: 'never' })), /@container/)
})

test('the class keeps to safe characters', () => {
  assert.equal(columnsClass('3f2a-9b_x'), 'cols-3f2a-9b_x')
  assert.equal(columnsClass('a}b{c</style>'), 'cols-abcstyle')
  assert.equal(columnsClass(null, 7), 'cols-7')
  assert.equal(columnsClass('', '}'), 'cols-x')
})
