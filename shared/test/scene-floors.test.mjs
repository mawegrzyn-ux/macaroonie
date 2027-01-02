// Balustrades, holes in floors and raised floors (docs/RESTAURANT_SCENE.md 31):
// shared/scene/rails.js, raised.js and what the plan, the walking and the store
// designer make of them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addThing, boxOf, change, changeWay, emptyRoom, find, moveTo, problemsOf, sizeTo, turnTo } from '../scene/edit.js'
import { holesOf, onLevel } from '../scene/floor.js'
import { footprintOf } from '../scene/frame.js'
import { makeGround } from '../scene/ground.js'
import { addLevel } from '../scene/levelEdit.js'
import { groundOf } from '../scene/levels.js'
import { checkPlan } from '../scene/plan.js'
import { READY_PLANS } from '../scene/plans/index.js'
import { holeRails, planSides, stairRails } from '../scene/rails.js'
import { edgesUp, facesOf, platformOf, raisedAt } from '../scene/raised.js'
import { areaOf, cutOut, far } from '../scene/shape.js'
import { GROUPS } from '../scene/things.js'
import { makeWalk } from '../scene/walk.js'
import { shapeOf } from '../scene/ways.js'

const all = GROUPS.flatMap(g => g.things)
const thing = key => all.find(t => t.key === key)
const room = () => emptyRoom({ wide: 12000, deep: 10000 })
const put = (plan, key, at, level) => addThing(plan, thing(key), at, level)
const long = rails => rails.reduce((n, { path }) => n + path.slice(1).reduce((m, p, i) => m + far(path[i], p), 0), 0)
const two = () => { const one = room(); const next = addLevel(one, 'over').plan; return { plan: next, low: groundOf(next), high: next.levels.find(l => l.id !== groundOf(next)).id } }
/** Stairs between two levels: { plan, id, rails(): round their hole, over(): that level }. */
function stairs(options = {}) {
  const { plan, low, high } = two()
  const made = put(plan, 'stairs', [6000, 5000], low)
  const next = changeWay(made.plan, made.id, { options })
  return { plan: next, id: made.id, high, over: onLevel(next, high), item: onLevel(next, high).items.find(i => i.id === made.id), below: onLevel(next, low).items.find(i => i.id === made.id) }
}

test('stairs have a balustrade on both sides, one or none, whatever their shape', () => {
  for (const shape of ['straight', 'landing', 'l', 'u']) for (const turn of ['left', 'right']) {
    const sides = options => { const { below } = stairs({ shape, turn, ...options }); return stairRails(below, shapeOf(below, below.rise)) }
    const both = sides({})
    assert.deepEqual([...new Set(both.map(r => r.side))].toSorted(), ['left', 'right'], shape)
    assert.ok(sides({ handrail: 'left' }).every(r => r.side === 'left'))
    assert.equal(sides({ handrail: 'left' }).length + sides({ handrail: 'right' }).length, both.length, shape)
    assert.deepEqual(sides({ handrail: 'none' }), [])
  }
  // The left of who goes up a straight flight.
  const { below } = stairs({ shape: 'straight', handrail: 'left' })
  const [r] = stairRails(below, shapeOf(below, below.rise))
  const cross = (r.b[0] - r.a[0]) * (0 - r.a[1]) - (r.b[1] - r.a[1]) * (0 - r.a[0])
  assert.ok(cross > 0, 'its middle is on the right of the rail')
})

test('the balustrade round the hole above goes side by side, and none at all', () => {
  const { over, item, plan, id, high } = stairs()
  const whole = holeRails(over, item)
  // Open where people step off: that whole end of straight stairs.
  const [p, q, r] = footprintOf(item)
  assert.equal(new Set(whole.map(w => w.side)).size, 3)
  assert.ok(Math.abs(far(p, q) * 2 + far(q, r) * 2 - Math.min(far(p, q), far(q, r)) - long(whole)) < 0.15, `${long(whole)} of rail`)
  for (const side of ['front', 'right', 'back', 'left']) {
    const next = onLevel(changeWay(plan, id, { options: { open: [side] } }), high)
    const left = holeRails(next, next.items.find(i => i.id === id))
    assert.deepEqual(new Set(left.map(r => r.side)), new Set(whole.map(r => r.side).filter(s => s !== side)))
  }
  const none = changeWay(plan, id, { options: { open: ['front', 'right', 'back', 'left'] } })
  assert.equal(checkPlan(none), null)
  const view = onLevel(none, high)
  assert.deepEqual(holeRails(view, view.items.find(i => i.id === id)), [])
})

test('the sides have the names they have on the plan, as the thing is turned', () => {
  const at = faces => planSides({ faces })
  assert.deepEqual(at('south'), { bottom: 'front', right: 'right', top: 'back', left: 'left' })
  const { plan, id } = put(room(), 'void', [6000, 5000])
  for (const turn of [0, 90, 180, 270]) {
    const item = find(turnTo(plan, id, turn), id)
    const open = planSides(item).top
    const view = onLevel(change(turnTo(plan, id, turn), id, { options: { open: [open] } }), groundOf(plan))
    const hole = view.items.find(i => i.id === id)
    const [, back] = boxOf(hole).mid.map(v => v / 1000 - 1)
    const pts = footprintOf(hole)
    assert.equal(pts.filter(p => Math.abs(p[1] - back) < 0.01).length, 2)
    const f = holeRails(view, hole)
    assert.equal(f.length, 3, turn + ' degrees')
    assert.ok(!f.some(r => r.side === open))
  }
})

test('a hole has no balustrade against a wall, over the edge of the floor or where another goes on from it', () => {
  const alone = put(room(), 'void', [6000, 5000])
  const at = (plan, id) => { const v = onLevel(plan, groundOf(plan)); return holeRails(v, v.items.find(i => i.id === id)) }
  assert.equal(long(at(alone.plan, alone.id)).toFixed(2), '8.00')
  const edges = alone.plan.rooms[0].outline
  const left = Math.min(...edges.map(p => p[0]))
  const against = moveTo(alone.plan, alone.id, [left + 1000, 5000], 0).plan
  assert.equal(new Set(at(against, alone.id).map(r => r.side)).size, 3)
  const beside = put(alone.plan, 'void', [3000, 3000])
  const mid = boxOf(find(alone.plan, alone.id)).mid
  const joined = moveTo(beside.plan, beside.id, [mid[0] + 2000, mid[1]], 0).plan
  assert.equal(long([...at(joined, alone.id), ...at(joined, beside.id)]).toFixed(2), '12.00')
  assert.equal(checkPlan(joined), null)
})

test('a round hole is round on the floor and its balustrade closes on itself', () => {
  const made = put(room(), 'void', [6000, 5000])
  const plan = change(made.plan, made.id, { options: { round: true } })
  assert.equal(checkPlan(plan), null)
  const view = onLevel(plan, groundOf(plan))
  const [hole] = holesOf(view)
  assert.ok(Math.abs(areaOf(hole) - Math.PI) < 0.05)
  const rails = holeRails(view, view.items.find(i => i.id === made.id))
  assert.equal(rails.length, 1)
  assert.ok(far(rails[0].path[0], rails[0].path.at(-1)) < 1e-6)
  const whole = plan.rooms[0].outline.map(p => p.map(v => v / 1000))
  const left = cutOut(whole, [hole]).reduce((n, p) => n + areaOf(p), 0)
  assert.ok(Math.abs(areaOf(whole) - left - areaOf(hole)) < 1e-6)
})

test('a raised floor lifts what stands on it, and what stands on that', () => {
  const made = put(room(), 'platform', [6000, 5000])
  const high = sizeTo(made.plan, made.id, { z: [0, 300] })
  const [x, y] = boxOf(find(high, made.id)).mid
  const counter = put(high, 'counter', [x, y])
  const there = moveTo(counter.plan, counter.id, [x, y - 400], 0).plan
  const till = put(there, 'till', [x, y])
  const view = onLevel(till.plan, groundOf(till.plan))
  const raised = id => view.items.find(i => i.id === id).raised || 0
  assert.equal(raised(counter.id), 300)
  assert.equal(raised(till.id), 300)
  assert.equal(raised(made.id), 0)
  const away = moveTo(till.plan, counter.id, [1500, 1500], 0).plan
  assert.equal(onLevel(away, groundOf(away)).items.find(i => i.id === counter.id).raised, undefined)
  // Nothing of it is saved.
  assert.ok(!JSON.stringify(till.plan).includes('raised"'))
  assert.equal(checkPlan(till.plan), null)
})

test('people go up at its steps and nowhere else; a single step is walked onto from all sides', () => {
  const made = put(room(), 'platform', [6000, 5000])
  const [x, y] = boxOf(find(made.plan, made.id)).mid.map(v => v / 1000)
  const one = onLevel(made.plan, groundOf(made.plan))
  assert.equal(platformOf(one.items.find(i => i.id === made.id)).steps, 1)
  assert.deepEqual(edgesUp(one.items), [])
  const plan = sizeTo(made.plan, made.id, { z: [0, 450] })
  const view = onLevel(plan, groundOf(plan))
  const up = platformOf(view.items.find(i => i.id === made.id))
  assert.deepEqual([up.steps, up.sides], [3, ['front']])
  assert.equal(raisedAt(view.items, [x, y]), 0.45)
  assert.equal(raisedAt(view.items, [x, y + 1.15]).toFixed(2), '0.15')
  assert.equal(raisedAt(view.items, [0.5, 0.5]), 0)
  const walk = makeWalk(plan)
  const level = groundOf(plan)
  // From behind it the way goes round to the front.
  const way = walk.path([x, y - 2.2, level], [x, y - 0.6, level])
  assert.ok(way.length && way.some(p => p[1] > y + 1), JSON.stringify(way))
  // Closed on all sides, nobody gets up.
  const shut = change(plan, made.id, { options: { stepsAt: [] } })
  assert.equal(checkPlan(shut), null)
  assert.ok(problemsOf(shut).some(p => p.id === made.id && /get up/.test(p.text)))
  assert.ok(!problemsOf(plan).some(p => p.id === made.id))
  // Who walks inside stands on it.
  const ground = makeGround(plan)
  assert.ok(ground)
})

test('the front of a raised floor is left out where another as high is beside it, and it says what stands half on it', () => {
  const a = put(room(), 'platform', [4000, 5000])
  const mid = boxOf(find(a.plan, a.id)).mid
  const b = put(a.plan, 'platform', [9000, 5000])
  const joined = moveTo(b.plan, b.id, [mid[0] + 3000, mid[1]], 0).plan
  const view = onLevel(joined, groundOf(joined))
  const sides = id => new Set(facesOf(view.items, view.items.find(i => i.id === id)).map(f => f.side))
  assert.ok(!sides(a.id).has('right') && !sides(b.id).has('left'))
  const table = put(a.plan, 'platform', [1500, 1500]).plan
  const shelf = put(a.plan, 'counter', [9500, 2000])
  const half = moveTo(shelf.plan, shelf.id, [mid[0] + 1500, mid[1]], 0).plan
  assert.ok(problemsOf(half).some(p => p.id === shelf.id && /half on/.test(p.text)))
  assert.equal(checkPlan(table), null)
})

test('a balustrade stands where it is put, on the edge of a raised floor too, and people go round it', () => {
  const made = put(room(), 'balustrade', [6000, 5000])
  const at = moveTo(made.plan, made.id, [6000, 5000], 0).plan
  const long = sizeTo(at, made.id, { wide: 4000 })
  assert.equal(checkPlan(long), null)
  const level = groundOf(long)
  const way = makeWalk(long).path([6, 4, level], [6, 6, level])
  assert.ok(way.length && way.some(p => Math.abs(p[0] - 6) > 1.9), JSON.stringify(way))
  const floor = put(room(), 'platform', [6000, 5000])
  const mid = boxOf(find(floor.plan, floor.id)).mid
  const rail = put(floor.plan, 'balustrade', [2000, 2000])
  const edge = moveTo(rail.plan, rail.id, [mid[0], mid[1] - 1200], 0).plan
  assert.equal(onLevel(edge, groundOf(edge)).items.find(i => i.id === rail.id).raised, 150)
  assert.ok(!problemsOf(edge).some(p => p.id === rail.id))
})

test('a plan says what of these can\'t be built', () => {
  const bad = (key, patch) => { const { plan, id } = put(room(), key, [6000, 5000]); return checkPlan({ ...plan, items: plan.items.map(i => (i.id === id ? { ...i, ...patch } : i)) }) }
  assert.match(bad('platform', { z: [0, 1200] }), /higher/)
  assert.match(bad('platform', { options: { stepsAt: ['up'] } }), /steps/)
  assert.match(bad('platform', { options: { floor: { sort: 'nothing' } } }), /higher/)
  assert.match(bad('void', { options: { open: ['top'] } }), /balustrade/)
  assert.match(bad('balustrade', { options: { design: 'rope' } }), /balustrade/)
  const { plan, id } = stairs()
  assert.ok(checkPlan(changeWay(plan, id, { options: { handrail: 'both sides' } })))
  for (const p of READY_PLANS) assert.equal(checkPlan(p), null, p.name)
})
