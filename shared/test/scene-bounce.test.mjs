// Light that bounces (shared/scene/bounce.js): where it is brighter and darker, what colours
// what, and the numbers as a graphics chip keeps them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { allRound, fill, half, lightOf, makeGrid } from '../scene/bounce.js'

const whole = b => { const [sign, up, rest] = [b & 0x8000 ? -1 : 1, (b >> 10) & 31, b & 1023]; return up ? sign * 2 ** (up - 15) * (1 + rest / 1024) : 0 }
const here = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
/** A flat piece with these corners, seen from the side they go round. */
const flat = (a, b, c, d, colour, lit = 0) => ({ position: [...a, ...b, ...c, ...d], index: [0, 1, 2, 0, 2, 3], matrix: here, colour, lit })
const WHITE = [0.8, 0.8, 0.8]
/** A room 4 by 4 by 3 metres: its floor, its walls (the one at x = 0 in a colour of its own) and, with `lid`, its ceiling. */
const room = ({ left = WHITE, lid = false } = {}) => [
  flat([0, 0, 0], [0, 0, 4], [4, 0, 4], [4, 0, 0], WHITE),
  flat([0, 0, 0], [0, 3, 0], [0, 3, 4], [0, 0, 4], left), flat([4, 0, 0], [4, 0, 4], [4, 3, 4], [4, 3, 0], WHITE),
  flat([0, 0, 0], [4, 0, 0], [4, 3, 0], [0, 3, 0], WHITE), flat([0, 0, 4], [0, 3, 4], [4, 3, 4], [4, 0, 4], WHITE),
  ...(lid ? [flat([0, 3, 0], [4, 3, 0], [4, 3, 4], [0, 3, 4], WHITE)] : []),
]
const SKY = { level: [0.6, 0.6, 0.6], up: [1, 1, 1], under: [0, 0, 0] }
const DARK = { level: [0, 0, 0], up: [0, 0, 0], under: [0, 0, 0] }
const NONE = { to: [0, 1, 0], colour: [0, 0, 0] }
const light = (pieces, more = {}) => lightOf({ low: [-0.3, -0.3, -0.3], high: [4.3, 3.3, 4.3], side: 0.14, pieces, sun: NONE, sky: SKY, ...more })
/** How much light of each colour there is at a place, from all round. */
const at = (l, place) => { const p = place.map((v, i) => Math.min(l.n[i] - 1, Math.max(0, Math.round((v - l.low[i]) / l.size[i] * l.n[i] - 0.5)))); return l.colours.map(c => whole(c[(p[0] + l.n[0] * (p[1] + l.n[1] * p[2])) * 4])) }
const sum = v => v[0] + v[1] + v[2]

test('a number is kept in two bytes as a graphics chip reads it', () => {
  for (const v of [0, 1, -1, 0.5, 3.25, -7.5, 1000]) assert.equal(whole(half(v)), v)
  assert.ok(Math.abs(whole(half(0.1)) - 0.1) < 1e-4)
  assert.equal(whole(half(1e9)), 65504)
  assert.equal(whole(half(1e-9)), 0)
  assert.equal(half(NaN) & 0x7c00, 0x7800) // never one that isn't a number
})

test('lines go out evenly all round', () => {
  const d = allRound(96)
  const mid = [0, 1, 2].map(i => { let s = 0; for (let r = 0; r < 96; r += 1) s += d[r * 3 + i]; return s / 96 })
  for (const v of mid) assert.ok(Math.abs(v) < 0.03)
  for (let r = 0; r < 96; r += 1) assert.ok(Math.abs(Math.hypot(d[r * 3], d[r * 3 + 1], d[r * 3 + 2]) - 1) < 1e-5)
})

test('a surface fills the cubes it goes through, without a gap, and as much of them as it is large', () => {
  const g = makeGrid([-0.3, -0.3, -0.3], [4.3, 3.3, 4.3], 0.14)
  fill(g, room()[0])
  let area = 0
  for (const a of g.area) area += a
  assert.ok(Math.abs(area - 16) < 0.01)
  const flatOnes = new Set()
  for (let c = 0; c < g.full.length; c += 1) if (g.full[c]) flatOnes.add(Math.floor(c / g.n[0]) % g.n[1])
  assert.equal(flatOnes.size, 1)
  const row = [...flatOnes][0]
  for (let x = 0.1; x < 4; x += 0.1) for (let z = 0.1; z < 4; z += 0.1) assert.ok(g.full[Math.floor((x + 0.3) / 0.14) + g.n[0] * (row + g.n[1] * Math.floor((z + 0.3) / 0.14))])
})

test('a box with a lid is dark, one without is light', () => {
  const [open, shut] = [light(room()), light(room({ lid: true }))]
  assert.ok(sum(at(open, [2, 1, 2])) > 1)
  assert.ok(sum(at(shut, [2, 1, 2])) < sum(at(open, [2, 1, 2])) / 20)
})

test('it is darker under a table than beside it', () => {
  const l = light([...room(), flat([1, 0.8, 1], [1, 0.8, 3], [3, 0.8, 3], [3, 0.8, 1], WHITE), flat([1, 0.76, 1], [3, 0.76, 1], [3, 0.76, 3], [1, 0.76, 3], WHITE)])
  assert.ok(sum(at(l, [2, 0.3, 2])) < 0.7 * sum(at(l, [3.6, 0.3, 2])))
})

test('a red wall gives red light to what is beside it', () => {
  const l = light(room({ left: [0.8, 0.05, 0.05] }))
  const [near, far] = [at(l, [0.4, 1, 2]), at(l, [3.6, 1, 2])]
  assert.ok(near[0] / near[1] > 1.15)
  assert.ok(near[0] / near[1] > far[0] / far[1])
})

test('a lamp that is drawn lights a dark room, more so close by', () => {
  const lamp = flat([1.8, 2.6, 1.8], [2.2, 2.6, 1.8], [2.2, 2.6, 2.2], [1.8, 2.6, 2.2], [1, 0.9, 0.7], 6)
  const l = light([...room({ lid: true }), lamp], { sky: DARK })
  assert.ok(sum(at(l, [2, 1.8, 2])) > sum(at(l, [0.4, 0.4, 0.4])))
  assert.ok(sum(at(l, [0.4, 0.4, 0.4])) > 0)
})

test('a lamp the picture lights things with is only counted for what bounces', () => {
  const lamp = drawn => ({ at: [2, 2.4, 2], reach: 6, colour: [4, 4, 4], drawn })
  const [by, alone] = [true, false].map(d => sum(at(light(room({ lid: true }), { sky: DARK, lamps: [lamp(d)] }), [2, 1, 2])))
  assert.ok(by > 0 && alone > by)
})

test('nothing in it is ever anything but a number', () => {
  const l = light([...room(), { position: [1, 1, 1, 1, 1, 1, 1, 1, 1], matrix: here, colour: WHITE }, { position: [NaN, 0, 0, 1, 0, 0, 0, 1, 0], matrix: here, colour: WHITE }], { lamps: [{ at: [2, 2, 2], reach: 5, colour: [3, 3, 3] }], sun: { to: [0.4, 0.8, 0.4], colour: [2, 2, 2] } })
  for (const c of l.colours) for (const v of c) assert.notEqual(v & 0x7c00, 0x7c00)
})
