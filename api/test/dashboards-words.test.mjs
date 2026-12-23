// The dashboards' words (Counter step 9, docs/OFFICE_UI.md).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { countCards, seenByWords } from '../../admin/src/components/dashboards/dashboardWords.js'

test('who sees a dashboard, by role', () => {
  const roles = [{ id: 'a', label: 'Operator' }, { id: 'b', label: 'Viewer' }, { id: 'c', label: 'Supervisor' }]
  assert.equal(seenByWords([], roles), 'everyone')
  assert.equal(seenByWords(null, roles), 'everyone')
  assert.equal(seenByWords(['b'], roles), 'everyone but Viewer')
  assert.equal(seenByWords(['a', 'b', 'c'], roles), 'everyone but Operator, Viewer and Supervisor')
  // Before the roles have loaded, how many.
  assert.equal(seenByWords(['a', 'b'], []), 'everyone but 2 roles')
  assert.equal(seenByWords(['x'], roles), 'everyone but 1 role')
})

test('how many cards', () => {
  assert.deepEqual([0, 1, 4].map(countCards), ['no cards', '1 card', '4 cards'])
})
