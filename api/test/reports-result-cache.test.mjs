// The minute's report results (src/reports/resultCache.js) are bounded by
// rows, so a few big results never pile up under the API's heap cap
// (outstanding 283).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resultCache, rowsOf } from '../src/reports/resultCache.js'
import { CACHE_ROWS, EXPORT_ROWS } from '../src/reports/run.js'
import { LINK_LIMITS } from '../src/reports/dataLinks.js'

const res = n => ({ kind: 'list', rows: Array.from({ length: n }, (_, i) => [i]) })

test('a result with more rows than the bound is not kept, and one at the bound is', () => {
  const c = resultCache({ ms: 60000, max: 10, rows: 100 })
  assert.equal(c.set('big', res(101), 0), false)
  assert.equal(c.get('big', 1), null)
  assert.equal(c.rows, 0)
  assert.equal(c.set('full', res(100), 0), true)
  assert.equal(c.get('full', 1).result.rows.length, 100)
  assert.equal(c.rows, 100)
})

test('older results make room for a new one, by rows and by count', () => {
  const c = resultCache({ ms: 60000, max: 3, rows: 100 })
  c.set('a', res(40), 0)
  c.set('b', res(40), 1)
  c.set('c', res(40), 2)
  assert.equal(c.get('a', 3), null, 'the oldest went to keep 100 rows')
  assert.deepEqual([c.get('b', 3) && 'b', c.get('c', 3) && 'c'], ['b', 'c'])
  assert.equal(c.rows, 80)
  c.set('d', res(1), 4)
  c.set('e', res(1), 5)
  assert.equal(c.size, 3)
  assert.equal(c.get('b', 6), null, 'the oldest went to keep 3 results')
  assert.equal(c.rows, 42)
})

test('a result set again counts once and becomes the newest', () => {
  const c = resultCache({ ms: 60000, max: 10, rows: 100 })
  c.set('a', res(30), 0)
  c.set('b', res(30), 1)
  c.set('a', res(30), 2)
  assert.equal(c.rows, 60)
  c.set('c', res(30), 3)
  c.set('d', res(30), 4)
  assert.equal(c.get('b', 5), null, 'b was the oldest after a was set again')
  assert.ok(c.get('a', 5))
  assert.equal(c.rows, 90)
})

test('results past their minute go when another is added, not only when read', () => {
  const c = resultCache({ ms: 1000, max: 10, rows: 100 })
  c.set('old', res(60), 0)
  assert.ok(c.get('old', 999))
  c.set('new', res(10), 1000)
  assert.equal(c.size, 1)
  assert.equal(c.rows, 10)
  assert.equal(c.get('new', 1999).result.rows.length, 10)
  assert.equal(c.get('new', 2000), null)
  assert.equal(c.rows, 0)
})

test('clear forgets every result and its rows', () => {
  const c = resultCache({ ms: 60000, max: 10, rows: 100 })
  c.set('a', res(50), 0)
  c.clear()
  assert.equal(c.size, 0)
  assert.equal(c.rows, 0)
  assert.equal(c.set('b', res(100), 1), true)
})

test('the bound keeps a whole data link result and leaves a file out', () => {
  assert.equal(rowsOf({ kind: 'summary', rows: [1, 2] }), 2)
  assert.equal(rowsOf(null), 0)
  assert.ok(CACHE_ROWS >= LINK_LIMITS.rows, 'a client paging through a data link reads the database once')
  assert.ok(CACHE_ROWS < EXPORT_ROWS, 'a file of the most rows is never kept')
})
