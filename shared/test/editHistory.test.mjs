import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  startHistory, change, undo, redo, canUndo, canRedo, mapHistory, sameValue, stableJson,
  HISTORY_LIMIT, MERGE_MS, editKey
} from '../editHistory.js'

test('a change is a step: undo goes back, redo forward, a new change clears what was undone', () => {
  let h = startHistory({ n: 0 })
  assert.equal(canUndo(h), false)
  h = change(h, { n: 1 }, { now: 1 })
  h = change(h, s => ({ n: s.n + 1 }), { now: 2 })
  assert.deepEqual(h.present, { n: 2 })
  h = undo(h)
  assert.deepEqual(h.present, { n: 1 })
  assert.equal(canRedo(h), true)
  h = undo(h)
  assert.deepEqual(h.present, { n: 0 })
  assert.equal(canUndo(h), false)
  assert.equal(undo(h), h, 'nothing to undo')
  h = redo(h)
  assert.deepEqual(h.present, { n: 1 })
  h = change(h, { n: 5 }, { now: 3 })
  assert.equal(canRedo(h), false, 'a change after undo drops the undone steps')
  assert.deepEqual(undo(h).present, { n: 1 })
})

test('a change that changes nothing adds no step, also when only the key order differs', () => {
  const h = startHistory({ a: 1, b: { c: 2, d: 3 } })
  assert.equal(change(h, { b: { d: 3, c: 2 }, a: 1 }), h)
  assert.ok(sameValue([{ x: 1, y: [1, { p: 1, q: 2 }] }], [{ y: [1, { q: 2, p: 1 }], x: 1 }]))
  assert.ok(!sameValue([1, 2], [2, 1]), 'list order counts')
  assert.equal(stableJson({ b: 1, a: undefined }), '{"b":1}')
})

test('typing is one step: changes with one merge key close together merge', () => {
  let h = startHistory('')
  h = change(h, 'a', { merge: 'edit:1', now: 1000 })
  h = change(h, 'ab', { merge: 'edit:1', now: 1000 + MERGE_MS - 1 })
  h = change(h, 'abc', { merge: 'edit:1', now: 1000 + 2 * MERGE_MS - 2 })
  assert.equal(h.past.length, 1)
  assert.equal(undo(h).present, '')
  // A pause, another key or a change without a key starts a new step.
  const paused = change(h, 'abcd', { merge: 'edit:1', now: 1000 + 4 * MERGE_MS })
  assert.equal(paused.past.length, 2)
  const other = change(h, 'abcX', { merge: 'edit:2', now: 1000 + 2 * MERGE_MS })
  assert.equal(other.past.length, 2)
  const plain = change(h, 'abcY', { now: 1000 + 2 * MERGE_MS })
  assert.equal(plain.past.length, 2)
  // After an undo, typing again starts a new step.
  const again = change(undo(h), 'z', { merge: 'edit:1', now: 1000 + 2 * MERGE_MS })
  assert.equal(again.past.length, 1)
  assert.equal(undo(again).present, '')
})

test('the history keeps the last HISTORY_LIMIT steps', () => {
  let h = startHistory(0)
  for (let i = 1; i <= HISTORY_LIMIT + 20; i++) h = change(h, i, { now: i })
  assert.equal(h.past.length, HISTORY_LIMIT)
  assert.equal(h.past[0], 20)
})

test('mapHistory changes every state and adds no step', () => {
  let h = startHistory({ v: 1, style: 'x' })
  h = change(h, { v: 2, style: 'x' }, { now: 1 })
  h = undo(change(h, { v: 3, style: 'x' }, { now: 2 }))
  const m = mapHistory(h, s => ({ ...s, style: null }))
  assert.deepEqual([...m.past, m.present, ...m.future].map(s => s.style), [null, null, null])
  assert.equal(m.past.length, h.past.length)
  assert.equal(m.future.length, h.future.length)
})

test('a block change merges by the fields it touches: typing in one field is one step, separate choices are a step each', () => {
  const b = { id: 'h1', type: 'hero', data: { heading: 'Hi', heading_size: 'md', design: { bg: { type: 'colour' }, spacing: { top: 2 } } } }
  const typed = { ...b, data: { ...b.data, heading: 'Hi there' } }
  const typedMore = { ...b, data: { ...b.data, heading: 'Hi there you' } }
  assert.equal(editKey('h1', b, typed), 'edit:h1:heading')
  assert.equal(editKey('h1', typed, typedMore), editKey('h1', b, typed), 'the same field: one key, so typing merges')
  const sized = { ...b, data: { ...b.data, heading_size: 'xl' } }
  const weighted = { ...sized, data: { ...sized.data, heading_weight: '300' } }
  assert.notEqual(editKey('h1', b, sized), editKey('h1', sized, weighted), 'a size then a weight: two steps')
  const spaced = { ...b, data: { ...b.data, design: { ...b.data.design, spacing: { top: 4 } } } }
  assert.equal(editKey('h1', b, spaced), 'edit:h1:design.spacing', 'the Design tab\'s parts are fields of their own')
  assert.equal(editKey('h1', b, { ...b, anchor: 'top' }), 'edit:h1:@anchor')
  assert.equal(editKey('h2', b, typed), 'edit:h2:heading', 'the block\'s id is part of the key')
  // Through change(): two quick separate choices are two steps; quick typing one.
  let h = startHistory([b])
  h = change(h, [sized], { merge: editKey('h1', b, sized), now: 1000 })
  h = change(h, [weighted], { merge: editKey('h1', sized, weighted), now: 1100 })
  assert.equal(h.past.length, 2)
  assert.deepEqual(undo(h).present, [sized], 'Undo takes back only the weight')
})
