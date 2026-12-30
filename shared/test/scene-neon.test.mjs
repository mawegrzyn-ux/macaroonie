// A neon sign from a picture (shared/scene/neon.js, docs/RESTAURANT_SCENE.md 28): the
// tubes of a photo, a logo or a drawing are found and nothing else is, a picture with
// none says so, and one goes on a plan and the group's list with a picture of its own.
import test from 'node:test'
import assert from 'node:assert/strict'
import { isNeon, neonFrom, neonThing } from '../scene/neon.js'
import { isOwnThing } from '../scene/own.js'
import { addThing, colourPart, change, emptyRoom, find } from '../scene/edit.js'
import { checkPlan } from '../scene/plan.js'
import { partsOf } from '../scene/seats.js'
import { picturesOn } from '../scene/stuffs.js'
import { standsOn } from '../scene/things.js'

/** A picture `w` by `h`: `at(x, y)` gives [r, g, b, a?]. */
function picture(w, h, at) {
  const data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) { const [r, g, b, a = 255] = at(x, y); data.set([r, g, b, a], (y * w + x) * 4) }
  return { data, width: w, height: h }
}
const dot = (p, x, y) => [...p.data.slice((y * p.width + x) * 4, (y * p.width + x) * 4 + 4)]
const ring = (x, y) => Math.abs(Math.hypot(x - 100, y - 75) - 40)

test('a photo of a sign that is on: its tubes in their colour, cut to size, the wall left out', () => {
  // A pink ring with a white middle and a glow round it, on a dark wall that isn't even.
  const p = picture(200, 150, (x, y) => { const d = ring(x, y); const wall = 25 + (x * 7 + y * 13) % 14; if (d < 1.5) return [255, 240, 250]; const g = Math.exp(-d / 5); return [wall + (255 - wall) * g, wall + 20 * g, wall + 120 * g] })
  const n = neonFrom(p, { keep: 0 })
  assert.equal(n.sort, 'lit')
  assert.ok(Math.abs(n.width - 86) < 14 && Math.abs(n.height - 86) < 14, n.width + ' by ' + n.height)
  assert.equal(dot(n, Math.round(n.width / 2), Math.round(n.height / 2))[3], 0, 'nothing in the middle of the ring')
  const more = neonFrom(p, { keep: 1 })
  assert.ok(more.width > n.width, 'more of its glow is wider')
  // White in the photo, the tubes alone are as pink as their glow.
  const pink = [...Array(n.width).keys()].map(x => dot(n, x, Math.round(n.height / 2))).find(c => c[3] > 200)
  assert.ok(pink[0] > 240 && pink[0] > pink[1] + 40, JSON.stringify(pink))
})

test('a solid logo gets a tube along its edges, or all of it; black becomes a white tube', () => {
  const logo = picture(200, 150, (x, y) => (Math.hypot(x - 100, y - 75) < 50 ? [200, 20, 20] : [255, 255, 255]))
  const edge = neonFrom(logo)
  assert.deepEqual([edge.sort, edge.lines], ['flat', false])
  assert.equal(dot(edge, Math.round(edge.width / 2), Math.round(edge.height / 2))[3], 0)
  assert.ok([...Array(12).keys()].some(x => dot(edge, x, Math.round(edge.height / 2))[3] > 200))
  assert.ok(dot(neonFrom(logo, { tubes: 'filled' }), 50, 50)[3] > 250)
  const ink = neonFrom(picture(200, 150, (x, y) => (Math.hypot(x - 100, y - 75) < 50 ? [10, 10, 10] : [255, 255, 255])), { tubes: 'filled' })
  assert.ok(dot(ink, 50, 50)[0] > 240)
})

test('a drawing in lines on nothing stays as it is drawn', () => {
  const n = neonFrom(picture(200, 150, (x, y) => (ring(x, y) < 2 ? [255, 176, 0, 255] : [0, 0, 0, 0])))
  assert.deepEqual([n.sort, n.lines], ['flat', true])
  assert.ok(Math.abs(n.width - 88) < 4)
})

test('nothing there, all of it, or only specks: no sign', () => {
  assert.equal(neonFrom(picture(120, 90, () => [30, 30, 32])), null)
  assert.equal(neonFrom(picture(120, 90, () => [255, 255, 255])), null)
  assert.equal(neonFrom(picture(120, 90, () => [0, 0, 0, 0])), null)
  assert.equal(neonFrom(picture(120, 90, (x, y) => (x === 60 && y === 45 ? [255, 0, 0] : [20, 20, 20]))), null)
})

test('one on a plan and on the list: a picture of its own, a colour, on or off, and nothing else', () => {
  const url = '/uploads/t/late.png'
  const t = neonThing('Late bar', url, 1200, 2)
  assert.deepEqual([t.size, t.z[1] - t.z[0], standsOn(t)], [[1200, 50], 600, 'wall'])
  const { key, name, ...kept } = t
  assert.ok(isOwnThing(kept))
  assert.ok(isOwnThing({ ...kept, options: { image: url, look: { all: 0xff3366 } } }))
  for (const options of [{}, { image: 'http://x/a.png' }, { image: 'brand:logo' }, { image: url, more: 1 }, { image: url, off: true }, { image: url, look: { all: 'red' } }, { image: url, look: { p0: 1 } }, null]) assert.equal(isOwnThing({ ...kept, options }), false, JSON.stringify(options))
  let { plan, id } = addThing(emptyRoom({ wide: 9000, deep: 7000 }), t, [4500, 3500])
  assert.equal(checkPlan(plan), null)
  assert.deepEqual([picturesOn(plan), partsOf(find(plan, id))], [[url], { all: ['Colour'] }])
  plan = change(colourPart(plan, id, 'all', 0x36d6ff), id, { options: { off: true } })
  assert.equal(checkPlan(plan), null)
  assert.ok(isNeon(find(plan, id).options))
  for (const options of [{}, { image: url, off: 'no' }, { image: 'made-here:1' }]) assert.match(checkPlan({ ...plan, items: [{ ...find(plan, id), options }] }), /picture/)
})
