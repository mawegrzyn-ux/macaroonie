// Walls that lean (things that do: scene-lean.test.mjs): what a plan may say of one, and that it goes on leaning
// however the designer cuts, turns or moves it; and the Arena's glass front.
import test from 'node:test'
import assert from 'node:assert/strict'
import { checkPlan } from '../scene/plan.js'
import { SAMPLE_PLAN } from '../scene/plans/sample.js'
import { ARENA_PLAN } from '../scene/plans/arena.js'
import { addWall, moveRoom, moveWall, moveWallEnd, splitWall, wallById } from '../scene/rooms.js'
import { makeWalk } from '../scene/walk.js'

const LEVEL = SAMPLE_PLAN.levels[0].id
/** The sample with a wall of its own, 4 metres along x, that leans 300 out at one end and 900 at the other. */
function leaning() {
  const { plan, id } = addWall(SAMPLE_PLAN, LEVEL, [[1000, 2000], [5000, 2000]])
  return { id, plan: { ...plan, walls: plan.walls.map(w => (w.id === id ? { ...w, lean: [[0, 300], [0, 900]] } : w)) } }
}

test('a wall may lean, by numbers and not further than it could', () => {
  const { plan, id } = leaning()
  assert.equal(checkPlan(plan), null)
  const with_ = lean => checkPlan({ ...plan, walls: plan.walls.map(w => (w.id === id ? { ...w, lean } : w)) })
  for (const wrong of [[[0, 300]], [[0, 300], [0, 'x']], [[0, 300], [0, 5001]], [[0, NaN], [0, 1]], 300, [[0, 1], [0, 1], [0, 1]]]) assert.match(with_(wrong), /leans in a way/)
  assert.equal(with_(null), null)
})

test('a leaning wall cut in two leans as one, moved it leans the same, and turned it turns', () => {
  const { plan, id } = leaning()
  const cut = splitWall(plan, id)
  const two = cut.walls.filter(w => !plan.walls.some(v => v.id === w.id) || w.id === id)
  assert.deepEqual(two.map(w => [w.line, w.lean]), [[[[1000, 2000], [3000, 2000]], [[0, 300], [0, 600]]], [[[3000, 2000], [5000, 2000]], [[0, 600], [0, 900]]]])
  assert.deepEqual(wallById(moveWall(plan, id, [0, 500]), id).lean, [[0, 300], [0, 900]])
  const turned = wallById(moveWallEnd(plan, id, 1, [1000, 6000]), id) // a quarter turn: what was down the sheet is now to its left
  assert.deepEqual(turned.lean.map(p => p.map(v => v + 0)), [[-300, 0], [-900, 0]])
  assert.equal(checkPlan(cut), null)
})

test('a room moved with its leaning wall keeps it leaning', () => {
  const room = ARENA_PLAN.rooms.find(r => r.id === 'restaurant')
  const was = ARENA_PLAN.walls.find(w => w.id === 'glass-stairs')
  const now = moveRoom(ARENA_PLAN, room.id, [100, 100]).walls.find(w => w.id === 'glass-stairs')
  assert.deepEqual([now.line, now.lean], [was.line.map(p => p.map(v => v + 100)), was.lean])
})

test('the Arena has its glass front over both floors, one leaning on from the other', () => {
  const [ground, upstairs] = ARENA_PLAN.levels
  const wall = id => wallById(ARENA_PLAN, id)
  const top = (w, end) => w.line[end].map((v, k) => v + w.lean[end][k])
  const near = (a, b) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) <= 3, a + ' and ' + b)
  const front = ['glass-stairs', 'glass-door-left', 'glass-door-over', 'glass-door-right'].map(wall)
  for (const w of front) assert.deepEqual([w.finish, w.z[1], w.level], ['glass', upstairs.up, ground.id])
  // Where the ground floor's glass ends, the upper floor's begins.
  near(top(wall('glass-stairs'), 0), wall('up-glass-stairs').line[0])
  near(top(wall('glass-stairs'), 1), wall('up-glass-stairs').line[1])
  near(top(wall('glass-door-right'), 0), wall('up-glass-entrance').line[0])
  near(top(wall('glass-door-left'), 1), wall('up-glass-entrance').line[1])
  // The two sides meet in the corner, at the street and at the roof.
  near(wall('glass-stairs').line[0], wall('glass-door-left').line[1])
  near(top(wall('up-glass-stairs'), 0), top(wall('up-glass-entrance'), 1))
})

test('guests can get to both toilets upstairs in the Arena', () => {
  const walk = makeWalk(ARENA_PLAN)
  const door = [...ARENA_PLAN.spots.door.slice(0, 2).map(v => v / 1000), 'ground']
  for (const [x, y] of [[16.6, 4.6], [16.6, 6.6]]) assert.ok(walk.isFree(x, y, 'upstairs') && walk.reaches(door, [x, y, 'upstairs']), x + ', ' + y)
})
