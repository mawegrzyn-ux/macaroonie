// Locked website blocks (shared/blockLocks.js, website builder step E3):
// what a save does to them, which the API refuses unless an owner or an
// admin sent it, and the builder greys.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { lockedIds, lockedChanges, lockedChangesText, canLockBlocks, LOCK_ROLES, canonical } from '../blockLocks.js'

const text = (id, extra = {}) => ({ id, type: 'text', data: { html: '<p>' + id + '</p>' }, ...extra })
const cols = (id, slots, extra = {}) => ({
  id, type: 'columns', data: { columns: slots.map((blocks, i) => ({ id: id + 'c' + i, blocks })) }, ...extra,
})

test('only owners and admins lock and unlock', () => {
  assert.deepEqual([...LOCK_ROLES], ['owner', 'admin'])
  assert.equal(canLockBlocks('owner'), true)
  assert.equal(canLockBlocks('admin'), true)
  assert.equal(canLockBlocks('operator'), false)
  assert.equal(canLockBlocks('viewer'), false)
  assert.equal(canLockBlocks(undefined), false)
})

test('locked ids: a locked block and everything inside it', () => {
  const tree = [text('a'), cols('c', [[text('x')], [text('y', { locked: true })]], { locked: true }), cols('d', [[text('z', { locked: true })], [text('w')]])]
  assert.deepEqual([...lockedIds(tree)].sort(), ['c', 'x', 'y', 'z'])
  assert.deepEqual([...lockedIds(null)], [])
  assert.deepEqual([...lockedIds([null, 'x', { id: 'q', type: 'text' }])], [])
})

test('changes to a locked block: changed, removed, unlocked, locked; moves are not changes', () => {
  const before = [text('a'), text('b', { locked: true }), text('c')]
  assert.deepEqual(lockedChanges(before, before), [])
  // Moved, and the blocks around it changed: fine.
  assert.deepEqual(lockedChanges(before, [text('c', { data: { html: 'new' } }), text('b', { locked: true })]), [])
  // Its words changed.
  assert.deepEqual(lockedChanges(before, [text('a'), { ...text('b', { locked: true }), data: { html: 'x' } }]).map(x => x.what), ['changed'])
  // Renamed or hidden is a change too.
  assert.deepEqual(lockedChanges(before, [text('b', { locked: true, name: 'Intro' })]).map(x => x.what), ['changed'])
  assert.deepEqual(lockedChanges(before, [text('b', { locked: true, hidden: true })]).map(x => x.what), ['changed'])
  // Deleted, unlocked.
  assert.deepEqual(lockedChanges(before, [text('a')]).map(x => x.what), ['removed'])
  assert.deepEqual(lockedChanges(before, [text('b')]).map(x => x.what), ['unlocked'])
  // A block locked by this save.
  assert.deepEqual(lockedChanges([text('a')], [text('a', { locked: true })]).map(x => [x.id, x.what]), [['a', 'locked']])
  // A locked block that is new (pasted in) is locking too.
  assert.deepEqual(lockedChanges([], [text('n', { locked: true, name: 'N' })]), [{ id: 'n', type: 'text', name: 'N', what: 'locked' }])
})

test('a locked container: what is inside it is part of it; moving it out of the page is removing it', () => {
  const before = [cols('c', [[text('x')], []], { locked: true }), text('t')]
  // Adding a block into a locked column changes the container.
  assert.deepEqual(lockedChanges(before, [cols('c', [[text('x'), text('n')], []], { locked: true }), text('t')]).map(x => x.what), ['changed'])
  // Moving a block out of it changes it too.
  assert.deepEqual(lockedChanges(before, [cols('c', [[], []], { locked: true }), text('x'), text('t')]).map(x => x.id), ['c'])
  // A locked block moved from one unlocked column to another: not a change.
  const open = [cols('d', [[text('x', { locked: true })], []])]
  assert.deepEqual(lockedChanges(open, [cols('d', [[], [text('x', { locked: true })]])]), [])
})

test('a locked block taken off the site by the block around it, or a copy under its id, is a change', () => {
  const x = text('x', { locked: true })
  const before = [x, cols('c', [[], []])]
  const into = extra => [{ ...cols('c', [[x], []]), ...extra }]
  // Into a hidden Columns block: the site wouldn't draw it.
  assert.deepEqual(lockedChanges(before, into({ hidden: true })).map(b => [b.id, b.what]), [['x', 'changed']])
  // Into one shown on phones only.
  const phones = cols('c', [[x], []])
  phones.data.design = { visibility: { devices: ['mobile'] } }
  assert.deepEqual(lockedChanges(before, [phones]).map(b => b.id), ['x'])
  // Into a shown one: a move, not a change.
  assert.deepEqual(lockedChanges(before, into({})), [])
  // An edited copy in its place with the original hidden away.
  const copy = text('x', { locked: true, data: { html: '<p>edited</p>' } })
  assert.deepEqual(lockedChanges(before, [copy, ...into({ hidden: true })]).map(b => b.what), ['changed'])
  assert.deepEqual(lockedChanges(before, [x, ...into({})]).map(b => b.what), ['changed'], 'two blocks with its id')
})

test('jsonb order: keys read back in another order compare equal', () => {
  const sent = [{ id: 'b', type: 'hero', locked: true, data: { heading: 'Hi', ctas: [{ text: 'Go', link: '/' }], design: { scheme: 'dark' } } }]
  const back = [{ data: { design: { scheme: 'dark' }, ctas: [{ link: '/', text: 'Go' }], heading: 'Hi' }, locked: true, type: 'hero', id: 'b' }]
  assert.deepEqual(lockedChanges(sent, back), [])
  // An empty value left out is the same as a null one.
  assert.deepEqual(lockedChanges([{ ...sent[0], data: { ...sent[0].data, sub: null } }], sent), [])
})

test('the words for a refused save', () => {
  assert.match(lockedChangesText([{}]), /^This page has a locked block that only an owner or an admin can change/)
  assert.match(lockedChangesText([{}, {}]), /^This page has 2 locked blocks/)
})

test('canonical: the one compare (locks here, the website\'s publish status and History): key order and empty values ignored', () => {
  assert.equal(canonical({ b: 1, a: [2, { d: null, c: 'x' }] }), canonical({ a: [2, { c: 'x' }], b: 1 }))
  assert.equal(canonical({ a: 1, gone: undefined }), canonical({ a: 1 }), 'a field added since, still empty, compares equal')
  assert.notEqual(canonical({ a: 1 }), canonical({ a: '1' }))
  assert.notEqual(canonical([1, 2]), canonical([2, 1]), 'order in a list matters')
  assert.notEqual(canonical({ a: false }), canonical({}), 'false is a value, unlike null')
})
