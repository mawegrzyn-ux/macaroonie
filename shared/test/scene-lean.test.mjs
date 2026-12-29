// Things that lean and lie: how they stand (leanOf(), shared/scene/frame.js), and changing it (leanTo(), edit.js).
import test from 'node:test'
import assert from 'node:assert/strict'
import { addThing, edgesOf, emptyRoom, find, leanTo, leans, moveTo, problemsOf, sizeTo, turnTo } from '../scene/edit.js'
import { frameOf, footprintOf, leanOf, reachesOf, slotsOf, solidsOf } from '../scene/frame.js'
import { pulledTo } from '../scene/hand.js'
import { standAt } from '../scene/people.js'
import { checkPlan } from '../scene/plan.js'
import { GROUPS } from '../scene/things.js'
import { makeWalk } from '../scene/walk.js'

const thing = key => GROUPS.flatMap(g => g.things).find(t => t.key === key)
const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) <= by, `${a} is not ${b}`)
const all = (a, b, by) => a.forEach((v, i) => near(v, b[i], by))
const ROOM = emptyRoom({ wide: 8000, deep: 6000 })
/** One thing in the middle of an empty room. */
const alone = (key, more = {}) => { const { plan, id } = addThing(ROOM, thing(key), [4000, 3000]); return { plan: { ...plan, items: plan.items.map(i => ({ ...i, ...more })) }, id } }

test('a fridge on its side is as wide as it was tall, lies on the floor, and is in people\'s way there', () => {
  const { plan, id } = alone('fridge', { faces: 'south', spot: [4000, 3000] })
  assert.equal(leanOf(find(plan, id)), null)
  const next = leanTo(plan, id, { tip: 90 })
  const item = find(next, id)
  assert.equal(item.tip, 90)
  assert.equal('lean' in item, false)
  all(edgesOf(item), [3000, 2600, 5000, 3400], 1e-3)
  all(reachesOf(item), [0, 750], 1e-3)
  const [piece] = solidsOf(item)
  all(piece.z, [0, 750], 1e-3)
  assert.equal(makeWalk(plan).isFree(4.9, 3), true)
  assert.equal(makeWalk(next).isFree(4.9, 3), false)
  // Its top is at its right, as someone in front of it sees it: they look up the sheet.
  const top = leanOf(item).point([4, 3, 2])
  all(top, [5, 3, 0.375])
  assert.equal(checkPlan(next), null)
  assert.deepEqual(find(leanTo(next, id, { tip: 0 }), id), find(plan, id))
})

test('leant forward its top comes to the front whichever way it looks, and turning it keeps it as it lies', () => {
  for (const faces of ['south', 'east', 45, 200]) {
    const { plan, id } = alone('fridge', { faces, spot: [4000, 3000] })
    const item = find(leanTo(plan, id, { lean: 90 }), id)
    const { n } = frameOf(item)
    const top = leanOf(item).point([4, 3, 2])
    all(top, [4 + n[0], 3 + n[1], 0.4])
    near(Math.min(...solidsOf(item)[0].z), 0)
    const back = find(leanTo(plan, id, { lean: -90 }), id)
    all(leanOf(back).point([4, 3, 2]), [4 - n[0], 3 - n[1], 0.4])
    const turned = find(turnTo(leanTo(plan, id, { lean: 30, tip: 20 }), id, 100), id)
    assert.deepEqual([turned.lean, turned.tip], [30, 20])
  }
})

test('a place on a thing and a direction go with it: lengths and right angles stay, tipped before it is leant', () => {
  const item = { ...find(alone('fridge').plan, 'fridge-1'), faces: 30, lean: 40, tip: 70 }
  const lies = leanOf(item)
  const [a, b, c] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]].map(lies.way)
  const dot = (p, q) => p.reduce((s, v, i) => s + v * q[i], 0)
  for (const v of [a, b, c]) near(dot(v, v), 1)
  near(dot(a, b), 0); near(dot(b, c), 0); near(dot(a, c), 0)
  // Tipping goes round its own front, so its front is where leaning brought it.
  const { n } = frameOf(item)
  const [cl, sl] = [Math.cos(40 * Math.PI / 180), Math.sin(40 * Math.PI / 180)]
  all(lies.way([...n, 0]), [n[0] * cl, n[1] * cl, -sl])
  const { mid } = frameOf(item)
  all(footprintOf(item).reduce((s, p) => [s[0] + p[0], s[1] + p[1]], [0, 0]).map(v => v / footprintOf(item).length), mid, 1e-6)
  assert.equal(footprintOf(item).length, 6, 'a box seen from over it')
})

test('a menu screen leans over the counter with its back to the wall, and the page on it with it', () => {
  const { plan, id } = addThing(ROOM, thing('menu-screens'), [4000, 200])
  const was = find(plan, id)
  const next = leanTo(plan, id, { lean: 15 })
  const item = find(next, id)
  const { n } = frameOf(item)
  const backOf = i => { const { mid, size } = frameOf(i); return mid[0] * n[0] + mid[1] * n[1] + (leanOf(i)?.spread[2] ?? -size[1] / 2) }
  near(backOf(item), backOf(was), 0.0011)
  const [a, b] = [plan, next].map(p => slotsOf(p).find(s => s.item === id))
  near(b.n[2], -Math.sin(15 * Math.PI / 180))
  near(Math.hypot(...b.v), Math.hypot(...a.v))
  const mid = s => s.o[2] + s.v[2] / 2 + s.u[2] / 2
  assert.ok(Math.abs(mid(a) - mid(b)) < 0.02, 'as high as it was')
  // Moved to another wall it still leans, its back to that one.
  const moved = find(moveTo(next, id, [200, 3000]).plan, id)
  assert.equal(moved.lean, 15)
  near(edgesOf(moved)[0], 0, 1.1)
})

test('from the ceiling its highest place stays there, and on a counter its lowest', () => {
  const lamp = find(leanTo(alone('cone-lamp').plan, 'cone-lamp-1', { lean: 20 }), 'cone-lamp-1')
  near(reachesOf(lamp)[1], lamp.z[1], 1e-3)
  const till = { ...find(alone('fridge').plan, 'fridge-1'), kind: 'till', z: [950, 1380], tip: 30 }
  near(reachesOf(till)[0], 950, 1e-3)
})

test('doors, stairs and openings stay as they are, and angles go round', () => {
  for (const key of ['door', 'stairs', 'opening']) { const t = thing(key); if (t) assert.equal(leans({ kind: t.kind }), false, key) }
  const door = addThing(ROOM, thing('door'), [4000, 0])
  assert.deepEqual(leanTo(door.plan, door.id, { lean: 20 }), door.plan)
  const { plan, id } = alone('fridge')
  for (const [to, is] of [[190, -170], [-180, 180], [360, undefined], [540, 180], [-15, -15], [12.34, 12.3]]) assert.equal(find(leanTo(plan, id, { lean: to }), id).lean, is)
})

test('what lies is asked about as it lies: what is on top of what, and who can stand at it', () => {
  const { plan, id } = alone('fridge', { faces: 'south', spot: [4000, 3000] })
  const two = { ...plan, items: [...plan.items, { ...find(plan, id), id: 'fridge-2', name: 'Fridge 2', spot: [5200, 3000] }] }
  const said = p => problemsOf(p).filter(x => /on top of/.test(x.text)).length
  assert.equal(said(two), 0)
  assert.equal(said(leanTo(two, id, { tip: 90 })), 1)
  assert.equal(said(leanTo(two, id, { tip: 10 })), 0)
  const lying = find(leanTo(plan, id, { lean: 90 }), id)
  near(standAt(lying, 1, 0.5).at[1], 3 + 1 + 0.5)
  // Its own sizes are as they were typed.
  assert.deepEqual(find(sizeTo(leanTo(plan, id, { lean: 90 }), id, { wide: 600 }), id).size, [600, 800])
})

test('a plan with an angle that is none is refused', () => {
  const { plan } = alone('fridge')
  for (const bad of ['30', 200, -181, NaN, Infinity, {}]) for (const k of ['lean', 'tip']) assert.match(checkPlan({ ...plan, items: [{ ...plan.items[0], [k]: bad }] }) || '', /leans or lies/, k + ' ' + bad)
  assert.equal(checkPlan({ ...plan, items: [{ ...plan.items[0], lean: -180, tip: 180 }] }), null)
})

test('the handle that leans it goes where it is pulled, and seen from its side it takes the nearer angle', () => {
  const round = a => [100 * Math.sin(a * Math.PI / 180), -100 * Math.cos(a * Math.PI / 180)]
  for (const a of [-170, -90, 0, 35, 90, 180]) assert.equal(pulledTo(round, round(a), 0), a)
  const line = a => [0, round(a)[1]]
  assert.equal(pulledTo(line, line(60), 10), 60)
  assert.equal(pulledTo(line, line(60), -10), -60)
  assert.equal(pulledTo(() => null, [0, 0], 25), 25)
})
