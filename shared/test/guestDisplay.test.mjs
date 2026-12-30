import test from 'node:test'
import assert from 'node:assert/strict'
import { createGuestDisplay } from '../../pos/src/lib/guestDisplay.js'

const wait = ms => new Promise(r => setTimeout(r, ms))

test('only the latest view goes, in order, and one that was lost goes again', async () => {
  const got = []
  let lose = false
  let on = true
  const g = createGuestDisplay({ on: () => on, post: async (path, body) => { await wait(5); if (lose) throw Object.assign(new Error('x'), { offline: true }); got.push(body) } })
  try {
    for (let i = 1; i <= 5; i++) g.show({ stage: 'order', total: i })
    await wait(400)
    assert.deepEqual(got.map(b => b.view.total), [1, 5], 'the first at once, then where it ended')
    assert.ok(got[1].n > got[0].n)
    await g.send()
    assert.equal(got.length, 2, 'nothing new, nothing sent')
    lose = true
    g.show({ stage: 'order', total: 6 })
    await wait(200)
    lose = false
    await g.send()
    assert.equal(got.at(-1).view.total, 6)
    // With no display nothing is sent, and one linked now is told what is on.
    on = false
    g.show({ stage: 'idle' })
    await wait(200)
    assert.equal(got.length, 3)
    on = true
    await g.send()
    assert.deepEqual(got.at(-1).view, { stage: 'idle' })
  } finally { g.stop() }
})

test('an order on show is said again every five minutes, a refused one is not', async () => {
  let t = 1_000_000
  let n = 0
  const g = createGuestDisplay({ on: () => true, now: () => t, post: async () => { n++; if (n === 3) throw Object.assign(new Error('no'), { status: 400 }) } })
  try {
    g.show({ stage: 'order' })
    await wait(5)
    t += 60_000
    await g.send()
    assert.equal(n, 1)
    t += 5 * 60_000
    await g.send()
    assert.equal(n, 2)
    t += 60_000
    g.show({ stage: 'pay' })
    await wait(5)
    await g.send()
    assert.equal(n, 3, 'refused: the same is not sent again and again')
  } finally { g.stop() }
})

test('a paid order is not said again and goes after four minutes; a till that starts says nobody is served; behind the server it goes on from there', async () => {
  let t = 1_000_000
  const got = []
  let behind = 0
  const g = createGuestDisplay({ on: () => true, now: () => t, post: async (p, b) => { got.push(b); return behind ? { behind } : {} } })
  try {
    g.begin()
    await wait(5)
    assert.deepEqual(got.at(-1).view, { stage: 'idle' })
    t += 1000
    g.show({ stage: 'thanks', total: 5 })
    await wait(5)
    g.begin()
    await g.send()
    assert.equal(got.length, 2, 'begin is only for the start')
    t += 4 * 60_000
    await g.send()
    assert.deepEqual([got.length, got.at(-1).view.stage], [3, 'idle'])
    t += 1000
    behind = 9_000_000
    g.show({ stage: 'order' })
    await wait(5)
    behind = 0
    await wait(250)
    assert.equal(got.at(-1).n, 9_000_001)
    assert.equal(got.at(-1).view.stage, 'order')
  } finally { g.stop() }
})
