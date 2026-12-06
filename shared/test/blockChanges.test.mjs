// One page's block changes (shared/blockChanges.js, website S3 part 3):
// the Publish window's Show changes, the live page against what Publish
// would put live.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pageBlockChanges } from '../blockChanges.js'

const text = (id, words = id, extra = {}) => ({ id, type: 'text', data: { html: '<p>' + words + '</p>' }, ...extra })
const cols = (id, slots, extra = {}) => ({
  id, type: 'columns', data: { ratio: '1-1', columns: slots.map((blocks, i) => ({ id: id + 'c' + i, blocks })) }, ...extra,
})
const ids = list => list.map(x => x.id).sort()

test('nothing changed: the same blocks, keys in another order, read back from jsonb', () => {
  const before = [text('a'), cols('c', [[text('x')], []])]
  const after = JSON.parse(JSON.stringify(before))
  after[0] = { data: { html: '<p>a</p>' }, type: 'text', id: 'a' }
  const r = pageBlockChanges(before, after)
  assert.equal(r.count, 0)
  assert.deepEqual(r, { added: [], removed: [], changed: [], moved: [], parentChanged: [], count: 0 })
})

test('added, removed and changed, named by id, type and name', () => {
  const before = [text('a'), text('b'), text('c', 'old')]
  const after = [text('a'), text('c', 'new', { name: 'Welcome' }), { id: 'h', type: 'hero', data: {} }]
  const r = pageBlockChanges(before, after)
  assert.deepEqual(r.added, [{ id: 'h', type: 'hero', name: null }])
  assert.deepEqual(r.removed, [{ id: 'b', type: 'text', name: null }])
  assert.deepEqual(r.changed, [{ id: 'c', type: 'text', name: 'Welcome' }])
  assert.deepEqual(r.moved, [], 'a block removed above another doesn\'t move it')
  assert.equal(r.count, 3)
})

test('a hidden, renamed or locked block is changed; an empty value is no change', () => {
  const r = pageBlockChanges([text('a'), text('b'), text('c')], [text('a', 'a', { hidden: true }), text('b', 'b', { locked: true }), text('c', 'c', { name: null })])
  assert.deepEqual(ids(r.changed), ['a', 'b'])
})

test('moves: only the blocks out of order, with their direction', () => {
  const before = ['a', 'b', 'c', 'd', 'e'].map(id => text(id))
  // d goes to the top: one block moved up, not four moved down.
  let r = pageBlockChanges(before, ['d', 'a', 'b', 'c', 'e'].map(id => text(id)))
  assert.deepEqual(r.moved, [{ id: 'd', type: 'text', name: null, dir: 'up' }])
  // a goes to the bottom.
  r = pageBlockChanges(before, ['b', 'c', 'd', 'e', 'a'].map(id => text(id)))
  assert.deepEqual(r.moved, [{ id: 'a', type: 'text', name: null, dir: 'down' }])
  // A block added between two kept ones moves neither.
  r = pageBlockChanges(before, ['a', 'b', 'x', 'c', 'd', 'e'].map(id => text(id)))
  assert.deepEqual(r.moved, [])
  assert.deepEqual(ids(r.added), ['x'])
  // Two swapped: one of them moved.
  r = pageBlockChanges([text('a'), text('b')], [text('b'), text('a')])
  assert.equal(r.moved.length, 1)
  assert.equal(r.count, 1)
})

test('inside Columns: a child\'s change is the child\'s, and moving between columns or out is a parent change', () => {
  const before = [cols('c', [[text('x'), text('y')], [text('z')]]), text('t')]
  // The child changes: only the child is changed, not the Columns block.
  let r = pageBlockChanges(before, [cols('c', [[text('x', 'new'), text('y')], [text('z')]]), text('t')])
  assert.deepEqual(ids(r.changed), ['x'])
  assert.equal(r.count, 1)
  // y moves to the second column; t moves into the first.
  r = pageBlockChanges(before, [cols('c', [[text('t'), text('x')], [text('z'), text('y')]])])
  assert.deepEqual(r.changed, [])
  const byId = Object.fromEntries(r.parentChanged.map(p => [p.id, p]))
  assert.deepEqual(Object.keys(byId).sort(), ['t', 'y'])
  assert.deepEqual(byId.t.from, null, 'from the page')
  assert.deepEqual(byId.t.to, { id: 'c', type: 'columns', name: null })
  assert.deepEqual(byId.y.from, { id: 'c', type: 'columns', name: null })
  assert.deepEqual(byId.y.to, { id: 'c', type: 'columns', name: null })
  assert.deepEqual(r.moved, [], 'a block that changed place is not also moved')
  // A column's own settings changing is the Columns block's change.
  const wider = cols('c', [[text('x'), text('y')], [text('z')]])
  wider.data.ratio = '2-1'
  r = pageBlockChanges(before, [wider, text('t')])
  assert.deepEqual(ids(r.changed), ['c'])
})

test('Tabs are walked as Columns are; a container removed takes its children with it', () => {
  const tabs = (id, slots) => ({ id, type: 'tabs', data: { tabs: slots.map((blocks, i) => ({ id: id + 't' + i, label: 'T' + i, blocks })) } })
  const r = pageBlockChanges([tabs('tb', [[text('p')], [text('q')]])], [text('p')])
  assert.deepEqual(ids(r.removed), ['q', 'tb'])
  assert.deepEqual(r.parentChanged.map(p => [p.id, p.from?.id ?? null, p.to]), [['p', 'tb', null]])
})

test('empty, missing and odd input', () => {
  assert.equal(pageBlockChanges(null, undefined).count, 0)
  assert.deepEqual(ids(pageBlockChanges([], [text('a')]).added), ['a'])
  assert.deepEqual(ids(pageBlockChanges([text('a'), null, 'x', { type: 'text' }], []).removed), ['a'], 'only blocks with ids count')
  // A second block with an id already seen is left out (the first counts).
  assert.deepEqual(ids(pageBlockChanges([text('a')], [text('a'), text('a', 'copy')]).changed), [])
})
