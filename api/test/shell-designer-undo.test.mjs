// Undo and Redo in the designers (admin/src/components/layout/undoRule.js):
// what is one step, where it goes, and which keys it leaves alone. And what a
// designer does when the server's copy changes under it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { MAX_STEPS, RUN_MS, emptyHistory, freshCopy, historyAfter, noted, othersSaved, stepBack, stepForward, undoKey } from '../../admin/src/components/layout/undoRule.js'

const d = n => ({ n })

test('a run of quick changes is one step, a pause starts another', () => {
  let h = noted(emptyHistory(), d(0), d(1), 1000)
  h = noted(h, d(1), d(2), 1000 + RUN_MS - 1)
  assert.equal(h.past.length, 1, 'typing goes back in one')
  h = noted(h, d(2), d(3), 5000)
  assert.deepEqual(h.past, [d(0), d(2)])
})

test('the same content twice is no step, and nothing loaded yet is none', () => {
  const h = noted(emptyHistory(), d(0), d(1), 1000)
  assert.equal(noted(h, d(1), { n: 1 }, 9000), h)
  assert.equal(noted(h, null, d(1), 9000), h)
})

test('back and forward again, and a new change ends the way forward', () => {
  let h = noted(noted(emptyHistory(), d(0), d(1), 0), d(1), d(2), 5000)
  const one = stepBack(h, d(2))
  assert.deepEqual(one.draft, d(1))
  const two = stepBack(one.history, one.draft)
  assert.deepEqual(two.draft, d(0))
  assert.equal(stepBack(two.history, two.draft), null)
  assert.deepEqual(stepForward(two.history, two.draft).draft, d(1))
  // A change straight after an undo is a step of its own, however quick.
  h = noted(one.history, one.draft, d(9), 5001)
  assert.deepEqual([h.past, h.future], [[d(0), d(1)], []])
})

test('it keeps the last ' + MAX_STEPS + ' steps', () => {
  let h = emptyHistory()
  for (let i = 0; i < MAX_STEPS + 20; i++) h = noted(h, d(i), d(i + 1), i * 10_000)
  assert.equal(h.past.length, MAX_STEPS)
  assert.deepEqual(h.past[0], d(20))
})

test('the keys: never in a box that has an undo of its own', () => {
  const key = (k, tagName, more = {}) => undoKey({ key: k, ctrlKey: true, target: { tagName, ...more } })
  assert.equal(key('z', 'DIV'), 'undo')
  assert.equal(key('y', 'BUTTON'), 'redo')
  assert.equal(undoKey({ key: 'Z', metaKey: true, shiftKey: true, target: { tagName: 'BODY' } }), 'redo')
  assert.equal(key('z', 'INPUT', { type: 'range' }), 'undo')
  assert.equal(key('z', 'INPUT', { type: 'text' }), null)
  assert.equal(key('z', 'TEXTAREA'), null)
  assert.equal(undoKey({ key: 'z', target: { tagName: 'DIV' } }), null)
})

test('a fresh copy goes on screen, unless something here is unsaved', () => {
  const base = { name: 'Menu', parts: [1] }, theirs = { name: 'Menu', parts: [1, 2] }, mine = { name: 'Mine', parts: [1] }
  assert.equal(freshCopy({ base, draft: base, fresh: theirs }), 'take')
  assert.equal(freshCopy({ base, draft: mine, fresh: theirs }), 'theirs', 'mine stays, and Discard goes to theirs')
  // Read again with nothing new in it: what is typed is only typed. The order of the keys is Postgres's own.
  assert.equal(freshCopy({ base, draft: mine, fresh: { parts: [1], name: 'Menu' } }), 'same')
  // They saved what is on screen here.
  assert.equal(freshCopy({ base, draft: mine, fresh: { ...mine } }), 'take')
  assert.match(othersSaved('this board'), /^Someone else saved this board .*Discard changes shows you theirs\.$/)
})

// Undo after somebody else's save, then Save, wiped out their work with no word (Counter step 11).
test('their version starts a new history: Undo never puts a whole old draft over it', () => {
  // I change it twice and save; the save comes back as it is on screen.
  let h = noted(noted(emptyHistory(), d(0), d(1), 0), d(1), d(2), 5000)
  const mine = d(2)
  h = historyAfter(h, { draft: mine, fresh: { n: 2 } })
  assert.equal(h.past.length, 2, 'my own save coming back keeps my steps')
  // Nothing of mine is unsaved, and a colleague's save arrives.
  const theirs = { n: 2, colour: 'red' }
  assert.equal(freshCopy({ base: mine, draft: mine, fresh: theirs }), 'take')
  h = historyAfter(h, { draft: mine, fresh: theirs })
  assert.equal(stepBack(h, theirs), null, 'no way back past what they saved')
  assert.equal(stepForward(h, theirs), null)
  // What I do from there goes back to theirs, and no further.
  h = noted(h, theirs, { ...theirs, n: 3 }, 9000)
  const back = stepBack(h, { ...theirs, n: 3 })
  assert.deepEqual(back.draft, theirs)
  assert.equal(stepBack(back.history, back.draft), null)
})
