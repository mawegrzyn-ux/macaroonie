import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeRandom, seedOf, splitmix32 } from '../lib/random.mjs'

test('the same seed gives the same numbers, on any machine', () => {
  const r = makeRandom(42)
  // A snapshot: a change to the generator changes every plan, so it must be on purpose.
  assert.deepEqual([r.u32(), r.u32(), r.u32()], [3825871779, 1851418855, 1383259262])
  const a = makeRandom('seed-a'), b = makeRandom('seed-a')
  for (let i = 0; i < 100; i++) assert.equal(a.float(), b.float())
})

test('different seeds give different numbers; a string seed is hashed', () => {
  assert.notEqual(makeRandom(1).u32(), makeRandom(2).u32())
  assert.equal(seedOf('42'), 2279835011)
  assert.equal(seedOf(42), 42)
  assert.notEqual(makeRandom('42').u32(), makeRandom(42).u32())
})

test('splitmix32 spreads neighbouring seeds', () => {
  assert.notEqual(splitmix32(1)(), splitmix32(2)())
})

test('helpers stay inside their bounds', () => {
  const r = makeRandom(7)
  const seen = new Set()
  for (let i = 0; i < 2000; i++) {
    const n = r.int(3, 6)
    assert.ok(n >= 3 && n <= 6 && Number.isInteger(n))
    seen.add(n)
    const f = r.float()
    assert.ok(f >= 0 && f < 1)
    const x = r.between(10, 12)
    assert.ok(x >= 10 && x < 12)
  }
  assert.deepEqual([...seen].sort(), [3, 4, 5, 6], 'both ends come up')
  assert.equal(r.int(5, 5), 5)
  assert.throws(() => r.pick([]))
  assert.throws(() => r.weighted([['a', 0]]))
})

test('weighted picks follow the weights', () => {
  const r = makeRandom(11)
  const n = { a: 0, b: 0, c: 0 }
  for (let i = 0; i < 10000; i++) n[r.weighted([['a', 1], ['b', 3], ['c', 0]])]++
  assert.equal(n.c, 0)
  assert.ok(n.b > n.a * 2.5 && n.b < n.a * 3.5, JSON.stringify(n))
})

test('shuffle is a permutation and leaves the list alone', () => {
  const r = makeRandom(5)
  const list = [1, 2, 3, 4, 5, 6, 7, 8]
  const out = r.shuffle(list)
  assert.deepEqual(list, [1, 2, 3, 4, 5, 6, 7, 8])
  assert.deepEqual([...out].sort((a, b) => a - b), list)
})

test('fork gives an independent, repeatable generator per label', () => {
  const r = makeRandom(42)
  assert.equal(r.fork('guest:0').u32(), 2415463771)
  assert.equal(makeRandom(42).fork('guest:0').u32(), 2415463771)
  assert.notEqual(r.fork('guest:0').u32(), r.fork('guest:1').u32())
  // Drawing from the parent does not move a fork.
  const p = makeRandom(42)
  p.u32(); p.u32()
  assert.equal(p.fork('guest:0').u32(), 2415463771)
})
