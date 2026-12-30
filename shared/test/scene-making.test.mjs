// Pepper looks at what it built and puts it right (shared/scene/making.js): a few
// times at most, the best one is kept and not simply the last, and whatever stops it
// leaves what there was.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ROUNDS, improve } from '../scene/making.js'

/** Goes through `answers` in turn and writes down what each was asked. */
async function go(answers, more = {}) {
  const [asked, told] = [[], []]
  const out = await improve({
    first: 'a', rounds: 2, draw: async it => 'picture of ' + it, tell: t => told.push([t.doing, t.round, t.shown, ...t.wrong]),
    ask: async q => { asked.push([q.now.it, q.now.drawn, q.before?.it ?? null, q.before?.drawn ?? null, q.last]); const a = answers[asked.length - 1]; if (a instanceof Error) throw a; return a }, ...more,
  })
  return { ...out, asked, told }
}
const fix = (next, more) => ({ better: 'now', done: false, wrong: ['w ' + next], next, ...more })

test('two rounds and a last choice between the best and the newest', async () => {
  const r = await go([fix('b'), fix('c'), { better: 'now', next: null }])
  assert.equal(r.best, 'c')
  assert.deepEqual(r.asked, [['a', 'picture of a', null, null, false], ['b', 'picture of b', 'a', 'picture of a', false], ['c', 'picture of c', 'b', 'picture of b', true]])
  assert.deepEqual(r.told, [['looking', 1, 'a'], ['fixed', 1, 'b', 'w b'], ['looking', 2, 'b'], ['fixed', 2, 'c', 'w c'], ['comparing', 2, 'c']])
  assert.equal(r.asked.length, ROUNDS.built + 1)
})

test('one that did harm isn\'t kept, and what comes next is held against the best', async () => {
  assert.equal((await go([fix('b'), fix('c'), { better: 'before' }])).best, 'b')
  const r = await go([fix('b'), fix('c', { better: 'before' }), { better: 'before' }])
  assert.equal(r.best, 'a')
  assert.deepEqual(r.asked[2].slice(0, 3), ['c', 'picture of c', 'a'])
})

test('it stops early when nothing is left to do', async () => {
  for (const a of [{ better: 'now', done: true, next: null }, { better: 'now', done: false, next: null }]) { const r = await go([a]); assert.deepEqual([r.best, r.asked.length], ['a', 1]) }
  const r = await go([fix('b', { done: true }), { better: 'now', next: null }])
  assert.deepEqual([r.best, r.asked.length, r.asked[1][4]], ['b', 2, true], 'a change made with the last word is looked at, and only chosen')
})

test('what fails or is stopped leaves the best there was', async () => {
  const failed = await go([fix('b'), fix('c'), new Error('busy')])
  assert.deepEqual([failed.best, failed.error.message], ['b', 'busy'])
  const blind = await go([], { draw: async () => { throw new Error('no 3D') } })
  assert.deepEqual([blind.best, blind.error.message], ['a', 'no 3D'])
  let n = 0
  const stopped = await go([fix('b'), fix('c')], { stopped: () => (n += 1) > 2 })
  assert.deepEqual([stopped.best, stopped.error, stopped.asked.length], ['a', null, 1])
})
