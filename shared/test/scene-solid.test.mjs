// Walls and things stop whoever walks inside the live restaurant (shared/scene/solid.js): they slide along
// them, come through doors, take the stairs, fly over a counter, and are never held where they already are.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeCamera } from '../scene/camera.js'
import { makeGround } from '../scene/ground.js'
import { makeSolid, solidsAt } from '../scene/solid.js'
import { makeWalk } from '../scene/walk.js'
import { doorstepsOf, onLevel } from '../scene/floor.js'
import { gatesOf } from '../scene/ways.js'
import { addLevel } from '../scene/levelEdit.js'
import { addThing, emptyRoom } from '../scene/edit.js'
import { GROUPS } from '../scene/things.js'
import { READY_PLANS } from '../scene/plans/index.js'
import { SAMPLE_PLAN } from '../scene/plans/sample.js'

// 10 by 8 m, a wall across at y = 4 with a door from x = 6.5 to 7.5, a counter at x 2 to 4, y 6 to 7.
const PLAN = {
  format: 2, view: [0, 0, 10000, 8000], levels: [{ id: 'ground', name: 'Ground floor', up: 0, high: 3000 }],
  rooms: [{ id: 'r', level: 'ground', outline: [[0, 0], [10000, 0], [10000, 8000], [0, 8000]] }],
  walls: [
    { id: 'w', level: 'ground', line: [[0, 4000], [10000, 4000]], thick: 100, z: [0, 3000] },
    { id: 'south', level: 'ground', line: [[0, 8000], [10000, 8000]], thick: 100, z: [0, 3000] },
  ],
  items: [
    { id: 'd', level: 'ground', kind: 'plainDoor', spot: [7000, 4000], size: [1000, 50], z: [0, 2100], faces: 'south', solid: false },
    { id: 'c', level: 'ground', kind: 'counter', spot: [3000, 6500], size: [2000, 1000], z: [0, 950], faces: 'south' },
    { id: 'l', level: 'ground', kind: 'hood', spot: [8500, 6500], size: [1000, 1000], z: [2000, 2560], faces: 'south', solid: false },
  ],
}
const near = (a, b, by = 0.06, what) => assert.ok(Math.abs(a - b) <= by, `${what || ''} ${a} is not ${b}`)
function inside(plan, at, up = 0) {
  const ground = makeGround(plan)
  const [x1, y1, x2, y2] = plan.view.map(v => v / 1000)
  const tops = plan.levels.map(l => l.up / 1000)
  const cam = makeCamera({ corners: [[x1, y1, 0], [x2, y2, 3]], box: [x1, y1, x2, y2], base: 0, low: Math.min(...tops), top: Math.max(...tops), ground, solid: makeSolid(plan, ground) }, { at, up })
  cam.walkIn(true)
  return cam
}
const to = (cam, x, y) => { cam.stand([x, y, cam.want.eye[2]]); return cam.want.eye }

test('a wall stops them, however fast they come, and its door lets them through', () => {
  const cam = inside(PLAN, [5, 6])
  near(to(cam, 5, 1)[1], 4.2)
  near(cam.want.eye[0], 5, 1e-6)
  const by = inside(PLAN, [7, 6])
  near(to(by, 7, 1)[1], 1, 1e-6, 'through the door')
  near(by.want.eye[2], 1.62, 1e-9)
})

test('they slide along what they walk into, and round nothing they cannot pass', () => {
  const cam = inside(PLAN, [5, 6])
  to(cam, 5, 1)
  const [x, y] = to(cam, 6, 3)
  near(x, 6, 0.1, 'along the wall'); near(y, 4.2)
  to(cam, 7, 4.2)
  assert.ok(to(cam, 7, 2)[1] < 2.01, 'and in at the door')
  // A wall that runs at a slant.
  const slant = { ...PLAN, items: [], walls: [{ id: 's', level: 'ground', line: [[2000, 7000], [8000, 1000]], thick: 100, z: [0, 3000] }] }
  const on = inside(slant, [6, 6])
  const [a, b] = to(on, 3, 6)
  assert.ok(a < 5 && b > 4 && (a + b) > 9, 'beside it: ' + [a, b])
  for (let i = 0; i < 40; i += 1) to(on, on.want.eye[0] - 0.05, on.want.eye[1])
  assert.ok(on.want.eye[0] + on.want.eye[1] > 9.25, 'never through it')
  assert.ok(on.want.eye[1] > b, 'on along it')
})

test('a counter stops who stands, not who flies over it; they come down on neither', () => {
  const cam = inside(PLAN, [5.5, 6.5])
  near(to(cam, 1, 6.5)[0], 4.2)
  cam.lift(1)
  near(to(cam, 3, 6.5)[0], 3, 1e-6, 'over it')
  const high = cam.want.eye[2]
  for (let i = 0; i < 10; i += 1) cam.lift(-0.1)
  assert.ok(cam.want.eye[2] > 1.75 && cam.want.eye[2] < high, 'not down into it: ' + cam.want.eye[2])
  near(to(cam, 1, 6.5)[0], 1, 1e-6)
  for (let i = 0; i < 10; i += 1) cam.lift(-0.1)
  assert.ok(cam.want.eye[2] < 1.4, 'down again beside it: ' + cam.want.eye[2])
  // A wall is as high as the room.
  const by = inside(PLAN, [5, 6]); by.lift(1)
  near(to(by, 5, 1)[1], 4.2)
  // What hangs over their head is walked under.
  near(to(inside(PLAN, [6, 6.5]), 9.5, 6.5)[0], 9.5, 1e-6)
})

test('they are never held where they are: put in a counter they walk out, and go to a spot near one that is taken', () => {
  const cam = inside(PLAN, [3, 6.5])
  to(cam, 3, 5.2)
  near(cam.want.eye[1], 5.2, 1e-6)
  near(to(cam, 3, 6.5)[1], 5.8, 0.06, 'and not back in')
  const ground = makeGround(PLAN)
  const solid = makeSolid(PLAN, ground)
  const spot = solid.near([3, 6.2], 1.62, 0)
  assert.ok(solid.clear(spot, 1.62, 0) && Math.hypot(spot[0] - 3, spot[1] - 6.2) < 0.55, String(spot))
  assert.deepEqual(solid.near([5, 6], 1.62, 0), [5, 6])
  // Close to a wall, further than others stand: away from it and along it, not nearer.
  const tight = inside(PLAN, [5, 4.1])
  near(to(tight, 5.5, 4.1)[0], 5.5, 1e-6)
  assert.ok(to(tight, 5.5, 3)[1] >= 4.1)
  near(to(tight, 5.5, 5)[1], 5, 1e-6)
})

test('stairs and escalators are climbed from their foot, not entered from the side, and a floor is not walked off', () => {
  for (const key of ['stairs', 'escalator']) {
    const { plan } = addThing(addLevel(emptyRoom({ wide: 12000, deep: 12000 }), 'over').plan, GROUPS.flatMap(g => g.things).find(t => t.key === key), [6000, 6000])
    const way = plan.items.find(i => i.kind === key)
    const [foot, head] = gatesOf(plan, way).map(g => ({ at: g.at.map(v => v / 1000), out: g.out, level: g.level }))
    const start = foot.at.map((v, i) => v + foot.out[i] * 0.2)
    const end = head.at.map((v, i) => v + head.out[i] * 0.2)
    const up = plan.levels.find(l => l.id === head.level).up / 1000
    const cam = inside(plan, start)
    to(cam, ...foot.at); to(cam, ...head.at); to(cam, ...end)
    near(cam.feet, up, 1e-6, key + ' up')
    near(cam.want.eye[0], end[0], 1e-3); near(cam.want.eye[1], end[1], 1e-3)
    to(cam, ...head.at); to(cam, ...foot.at); to(cam, ...start)
    near(cam.feet, 0, 1e-6, key + ' down')
    // From beside its middle, on the ground: not in under it, nor up on it.
    const mid = [0, 1].map(i => (foot.at[i] + head.at[i]) / 2)
    const along = [head.at[0] - foot.at[0], head.at[1] - foot.at[1]]
    const long = Math.hypot(...along)
    const side = [-along[1] / long, along[0] / long]
    const by = inside(plan, mid.map((v, i) => v + side[i] * 2))
    to(by, ...mid)
    near(by.feet, 0, 1e-6)
    assert.ok(Math.hypot(by.want.eye[0] - mid[0], by.want.eye[1] - mid[1]) > 0.35, key + ' from the side')
    // And upstairs not over the edge into its opening.
    const over = inside(plan, mid.map((v, i) => v + side[i] * 2), up)
    to(over, ...mid)
    near(over.feet, up, 1e-6, key + ' upstairs')
  }
})

test('the people and whoever walks about go by the same solids', () => {
  const walk = makeWalk(PLAN)
  assert.equal(walk.isFree(3, 6.5), false)
  assert.equal(walk.isFree(7, 4), true, 'the door')
  assert.equal(walk.isFree(8.5, 6.5), true, 'under the hood')
  assert.deepEqual(solidsAt(onLevel(PLAN, 'ground')).map(s => s.kind), ['counter', 'wall', 'wall', 'wall', 'wall'])
  // Every place the people of a ready-made plan walk to can be walked to inside.
  for (const plan of [SAMPLE_PLAN, ...READY_PLANS]) {
    const solid = makeSolid(plan, makeGround(plan))
    const people = makeWalk(plan)
    const [x1, y1, x2, y2] = plan.view.map(v => v / 1000)
    const held = []
    for (const l of plan.levels) for (let c = 0.5; x1 + c * 0.2 < x2; c += 1) for (let r = 0.5; y1 + r * 0.2 < y2; r += 1) {
      const [x, y] = [x1 + c * 0.2, y1 + r * 0.2]
      if (people.isFree(x + 1e-6, y + 1e-6, l.id) && !solid.clear([x, y], l.up / 1000 + 1.62, l.up / 1000)) held.push([l.id, x, y].join(' '))
    }
    assert.deepEqual(held.slice(0, 5), [], plan.name + ' ' + held.length)
    // A door upstairs has a floor under it: nobody falls through the thickness of a wall.
    const ground = makeGround(plan)
    for (const l of plan.levels) for (const step of doorstepsOf(onLevel(plan, l.id))) { const mid = [0, 1].map(k => (step[0][k] + step[2][k]) / 2); assert.equal(ground(...mid, l.up / 1000), l.up / 1000, plan.name + ' ' + l.name) }
  }
})
