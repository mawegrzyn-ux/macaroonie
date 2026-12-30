// Rooms of any shape and several levels (docs/RESTAURANT_SCENE.md 12): cutting
// floors, changing rooms by their corners, walls with doors in them, stairs,
// escalators and lifts with real sizes, and people who use them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkPlan } from '../scene/plan.js'
import { addThing, change, changeWay, emptyRoom, find, moveTo, peopleOn, problemsOf, edgesOf, turnTo } from '../scene/edit.js'
import { GROUPS } from '../scene/things.js'
import { areaOf, crossesItself, cutOut, inside, sidesOf, triangles, turned } from '../scene/shape.js'
import { ROOM_SHAPES, addCorner, addRoom, addWall, bowSide, insideAngle, longSide, moveCorner, moveRoom, moveSide, moveWallEnd, outlineOf, removeCorner, removeRoom, roundCorner, splitWall, stickTo, turnSide, wallsAlong, wallsOf } from '../scene/rooms.js'
import { addLevel, changeLevel, copyLevel, growLevel, orderLevels, removeLevel } from '../scene/levelEdit.js'
import { gatesOf, lanesOf, settleWays, shapeOf, SHAPES } from '../scene/ways.js'
import { holesOf, onLevel, wallPieces } from '../scene/floor.js'
import { makeWalk } from '../scene/walk.js'
import { makeCast } from '../scene/people.js'
import { heightOf } from '../scene/rides.js'
import { makeGround } from '../scene/ground.js'
import { makeCamera } from '../scene/camera.js'
import { SAMPLE_PLAN } from '../scene/plans/sample.js'
import { READY_PLANS } from '../scene/plans/index.js'

const near = (a, b, by = 1e-6, what = '') => assert.ok(Math.abs(a - b) <= by, `${what} ${a} is not near ${b}`)
const thing = key => GROUPS.flatMap(g => g.things).find(t => t.key === key)
const put = (plan, key, at, level) => addThing(plan, thing(key), at, level)
const room = (over = {}) => emptyRoom({ wide: 12000, deep: 12000, ...over })
const two = (over = {}) => addLevel(room(over), 'over').plan
const sound = plan => assert.equal(checkPlan(plan), null)
/** Every side of every room has walls all along it. */
const closed = plan => { for (const r of plan.rooms) sidesOf(r.outline).forEach(([a, b], i) => near(wallsAlong(plan, r.id, i).reduce((n, w) => n + Math.hypot(w.line[1][0] - w.line[0][0], w.line[1][1] - w.line[0][1]), 0), Math.hypot(b[0] - a[0], b[1] - a[1]), 30, 'side ' + i)) }

test('a floor with holes in it: every piece without dents, none in a hole, nothing lost, whatever the holes do', () => {
  const l = outlineOf('l', { wide: 8, deep: 6 })
  const box = (x, y, w, d) => [[x, y], [x + w, y], [x + w, y + d], [x, y + d]]
  assert.equal(triangles(l).reduce((n, t) => n + areaOf(t), 0), areaOf(l))
  for (const [holes, left] of [
    [[], 36], [[box(1, 4, 2, 1)], 34], [[box(1, 4, 2, 1), box(2, 4, 2, 1)], 33], // over one another
    [[box(0, 4, 2, 1)], 34], [[box(-1, 4, 2, 1)], 35], [[box(20, 4, 2, 1)], 36], // against a side, through it, outside
    [[[[1, 4], [3, 4], [3, 5], [2, 4.5], [1, 5]]], 36 - 1.5], // with a dent
  ]) {
    const pieces = cutOut(l, holes)
    near(pieces.reduce((n, p) => n + areaOf(p), 0), left, 1e-6)
    for (const p of pieces) {
      assert.ok(!crossesItself(p) && turned(p) > 0)
      const mid = [0, 1].map(k => p.reduce((n, q) => n + q[k], 0) / p.length)
      assert.ok(!holes.some(h => inside(h, mid)))
    }
  }
  // One that crosses itself is still drawn as something.
  assert.ok(triangles([[0, 0], [4, 4], [4, 0], [0, 4]]).length)
})

test('every shape to start from is a room with its walls, that can be saved and has nothing wrong with it', () => {
  for (const { value } of ROOM_SHAPES) {
    const plan = peopleOn(room({ shape: value }))
    sound(plan); closed(plan)
    assert.deepEqual(problemsOf(plan), [], value)
    assert.ok(turned(plan.rooms[0].outline) > 0)
  }
})

test('a corner takes its walls and what hangs on them along, and a room that shares it', () => {
  let { plan, id } = put(room(), 'menu-screens', [3000, 100])
  plan = moveCorner(plan, 'room-1', 1, [12000, 3000])
  closed(plan); sound(plan)
  const item = find(plan, id)
  assert.ok(typeof item.faces === 'number' && item.faces > 180, 'turned with its wall: ' + item.faces)
  assert.ok(!problemsOf(plan).length)
  near(moveCorner(plan, 'room-1', 1, [12000, 0]).items[0].spot[1], find(plan, id).spot[1], 1200)
  // Back again it hangs as it did.
  const back = find(moveCorner(plan, 'room-1', 1, [12000, 0]), id)
  assert.equal(back.faces, 'south')
  near(back.spot[1], 40, 3)

  const joined = addRoom(plan, 'ground', outlineOf('rect', { wide: 4000, deep: 5000 }), { at: [12000, 3000] })
  const both = moveCorner(joined.plan, 'room-1', 1, [13000, 2000])
  assert.deepEqual(both.rooms.map(r => r.outline.some(p => p[0] === 13000 && p[1] === 2000)), [true, true])
  sound(both)
  assert.equal(moveCorner(both, 'room-1', 1, [90000, 0]), both, 'never wider than a plan may be')
})

test('a corner in a side, taken out again; a side by its length, its angle and pushed', () => {
  const plan = room()
  const more = addCorner(plan, 'room-1', 0)
  assert.deepEqual([more.rooms[0].outline.length, more.walls.length], [5, 5])
  closed(more)
  const bent = moveCorner(more, 'room-1', 1, [6000, 2000])
  closed(bent); sound(bent)
  const again = removeCorner(bent, 'room-1', 1)
  closed(again)
  assert.deepEqual(again.rooms[0].outline, plan.rooms[0].outline)
  assert.equal(again.walls.length, 4)
  const three = removeCorner(plan, 'room-1', 0)
  assert.equal(removeCorner(three, 'room-1', 0), three, 'three corners are the least')

  const long = longSide(plan, 'room-1', 0, 9000)
  assert.deepEqual(long.rooms[0].outline, [[0, 0], [9000, 0], [9000, 12000], [0, 12000]])
  closed(long)
  assert.equal(insideAngle(plan.rooms[0].outline, 0), 90)
  const wedge = turnSide(plan, 'room-1', 0, 60)
  near(insideAngle(wedge.rooms[0].outline, 0), 60, 0.1)
  closed(wedge)
  const pushed = moveSide(plan, 'room-1', 0, 1500)
  assert.deepEqual(pushed.rooms[0].outline.slice(0, 2), [[0, -1500], [12000, -1500]])
  closed(pushed)
})

test('a rounded corner and a bowed side are short straight walls with the finish there was', () => {
  const plan = { ...room(), walls: room().walls.map((w, i) => ({ ...w, finish: i ? 'cream' : 'brick' })) }
  const soft = roundCorner(plan, 'room-1', 1, 2000)
  closed(soft); sound(soft)
  near(areaOf(soft.rooms[0].outline) / 1e6, 144 - (4 - Math.PI), 0.05)
  assert.ok(soft.rooms[0].outline.every(([x, y]) => x <= 12000 && y >= 0))
  const bowed = bowSide(put(plan, 'sign', [6000, 100]).plan, 'room-1', 0, 1500)
  closed(bowed); sound(bowed)
  assert.ok(Math.min(...bowed.rooms[0].outline.map(p => p[1])) === -1500 && !crossesItself(bowed.rooms[0].outline))
  assert.ok(bowed.walls.filter(w => w.finish === 'brick').length > 8)
  near(find(bowed, 'sign-1').spot[1], -1470, 40, 'it went out with the wall')
  const dent = bowSide(plan, 'room-1', 0, -1500)
  assert.equal(dent.rooms[0].outline.some(p => p[0] === 6000 && p[1] === 1500), true)
  closed(dent)
})

test('a small room against a long wall leaves that wall where it is: a balcony moves, goes and is painted on its own', () => {
  const start = room()
  const [wide, deep] = [Math.max(...start.rooms[0].outline.map(p => p[0])), Math.max(...start.rooms[0].outline.map(p => p[1]))]
  const { plan, id } = addRoom(start, 'ground', outlineOf('rect', { wide: 3000, deep: deep - 1000 }))
  const own = p => p.walls.filter(w => start.walls.some(v => v.id === w.id))
  assert.ok(plan.rooms[1].outline.some(p => p[0] === wide), 'it lands against the building')
  assert.equal(wallsOf(plan, plan.rooms[1]).length, 4)
  assert.equal(wallsOf(plan, plan.rooms[0]).length, start.walls.length)
  assert.deepEqual(own(moveRoom(plan, id, [500, 200])), start.walls)
  assert.deepEqual(removeRoom(plan, id).walls, start.walls)
  // A wall that stands in it, and one longer than its own side with nobody else's floor there, are still its own.
  const inside = addWall(plan, 'ground', [[wide + 1000, 1000], [wide + 2000, 1000]])
  assert.ok(wallsOf(inside.plan, inside.plan.rooms[1]).some(w => w.id === inside.id))
})

test('rooms side by side move and go on their own, and it says when shapes make no sense', () => {
  const { plan, id } = addRoom(put(room(), 'fridge', [3000, 3000]).plan, 'ground', outlineOf('rect', { wide: 4000, deep: 5000 }))
  assert.deepEqual(problemsOf(plan), [])
  assert.equal(wallsOf(plan, plan.rooms[1]).length, 4)
  const away = moveRoom(plan, 'room-1', [0, -7000])
  closed(away)
  assert.equal(find(away, 'fridge-1').spot[1], find(plan, 'fridge-1').spot[1] - 7000)
  assert.deepEqual(away.rooms[1], plan.rooms[1])
  const one = removeRoom(plan, 'room-1')
  assert.deepEqual([one.rooms.length, one.walls.length, one.items.length], [1, 4, 0])
  assert.equal(removeRoom(one, id), one, 'the last one stays')
  assert.match(problemsOf(moveRoom(plan, id, [-2000, 0])).map(p => p.text).join(), /lie over each other/)
  assert.match(problemsOf(moveCorner(plan, 'room-1', 0, [13000, 6000])).map(p => p.text).join(), /cross/)
  assert.match(problemsOf(longSide(room(), 'room-1', 0, 60)).map(p => p.text).join(), /too small/)
  assert.match(problemsOf(moveCorner(plan, 'room-1', 0, [6000, 6000])).map(p => p.text).join(), /Fridge 1 is outside/)
  // Corners line up with those there are, else with the grid.
  assert.deepEqual(stickTo(plan, 'ground', [11930, 777], 100), { at: [12000, 800], lines: [{ x: 12000 }] })
})

test('a door is a hole in its wall that people walk through; a window is one they don\'t', () => {
  const inner = addWall(room(), 'ground', [[6000, 0], [6000, 12000]])
  assert.equal(makeWalk(inner.plan).reaches([3, 6, 'ground'], [9, 6, 'ground']), false)
  const door = put(inner.plan, 'doorway', [6000, 5000])
  const wall = door.plan.walls.at(-1)
  const pieces = wallPieces(wall, door.plan.items)
  near(pieces.filter(p => p.low === 0).reduce((n, p) => n + p.to - p.from, 0), 11000, 1)
  assert.deepEqual(pieces.filter(p => p.low > 0).map(p => [p.to - p.from, p.low]), [[1000, 2100]])
  assert.ok(makeWalk(door.plan).reaches([3, 6, 'ground'], [9, 6, 'ground']))
  const pane = put(inner.plan, 'window', [6000, 5000])
  assert.equal(wallPieces(pane.plan.walls.at(-1), pane.plan.items).length, 4)
  assert.equal(makeWalk(pane.plan).reaches([3, 6, 'ground'], [9, 6, 'ground']), false)
  // A door between two rooms goes through the walls of both.
  const rooms = addRoom(room(), 'ground', outlineOf('rect', { wide: 4000, deep: 5000 }))
  const through = put(rooms.plan, 'door', [12000, 2500])
  assert.ok(makeWalk(through.plan).reaches([3, 6, 'ground'], [14, 2, 'ground']))
  assert.deepEqual(problemsOf(through.plan), [])
  // The end of a wall takes the door along.
  const moved = moveWallEnd(door.plan, wall.id, 1, [9000, 12000])
  assert.ok(makeWalk(moved).reaches([3, 6, 'ground'], [10, 3, 'ground']))
  assert.equal(splitWall(moved, wall.id).walls.length, moved.walls.length + 1)
})

test('a level goes over, under and half way; its order, height, copy and removal', () => {
  const plan = put(put(room(), 'counter', [6000, 3000]).plan, 'till', [6000, 3000]).plan
  const up = addLevel(plan, 'over')
  assert.deepEqual(up.plan.levels.map(l => [l.name, l.up]), [['Ground floor', 0], ['First floor', 3300]])
  assert.deepEqual([up.plan.rooms.length, up.plan.walls.length, up.plan.items.length], [2, 8, 2])
  const down = addLevel(up.plan, 'under')
  assert.deepEqual(down.plan.levels.map(l => [l.name, l.up]), [['Basement', -3300], ['Ground floor', 0], ['First floor', 3300]])
  const mid = addLevel(down.plan, 'mezzanine')
  assert.deepEqual(mid.plan.levels.map(l => [l.name, l.up]), [['Basement', -3300], ['Ground floor', 0], ['Mezzanine', 2700], ['First floor', 5400]])
  sound(mid.plan)
  const lift = put(down.plan, 'lift', [6000, 9000], 'ground')
  const stops = changeWay(lift.plan, lift.id, { joins: ['ground', down.id, up.id] })
  assert.deepEqual(find(stops, lift.id).joins, [down.id, 'ground', up.id], 'from the bottom up')
  sound(stops)
  const less = removeLevel(stops, down.id)
  assert.deepEqual([find(less, lift.id).joins, find(less, lift.id).level], [['ground', up.id], 'ground'])
  sound(less)
  assert.equal(find(removeLevel(less, up.id), lift.id), null, 'a lift with nowhere to go is gone')
  assert.equal(removeLevel(plan, 'ground'), plan)
  const turnedOver = orderLevels(stops, [up.id, 'ground', down.id])
  assert.deepEqual(turnedOver.levels.map(l => [l.id, l.up]), [[up.id, -3300], ['ground', 0], [down.id, 3300]])
  sound(turnedOver)
  const twice = copyLevel(plan, 'ground')
  assert.equal(twice.plan.items.length, 4)
  assert.equal(new Set(twice.plan.items.map(i => i.id)).size, 4)
  sound(twice.plan)
  const high = growLevel(stops, 'ground', 4000)
  assert.deepEqual(high.levels.map(l => l.up), [-3300, 0, 4300])
  assert.equal(find(high, lift.id).z[1], 7600)
  assert.equal(changeLevel(stops, up.id, { up: 10 }).levels[2].up, 300, 'never into the one below')
})

test('stairs, escalators and lifts have the sizes of real ones, on both levels, with a hole over them', () => {
  const plan = two()
  const [, first] = plan.levels
  for (const shape of SHAPES) {
    const { plan: with1, id } = put(plan, 'stairs', [6000, 6000])
    const stairs = changeWay(with1, id, { options: { shape } })
    const s = shapeOf(find(stairs, id), 3300)
    near(s.riser * s.steps, 3300)
    assert.ok(s.riser > 150 && s.riser <= 175, shape)
    assert.ok(s.treads.every(t => areaOf(t.pts) > 0.1e6))
    // The line climbs all the way and never goes back.
    s.line.forEach((p, i) => i && assert.ok(p[2] >= s.line[i - 1][2], shape))
    near(s.line.at(-1)[2], 3300)
    const [foot, top] = [onLevel(stairs, 'ground'), onLevel(stairs, first.id)]
    assert.deepEqual([foot.items[0].part, top.items[0].part, holesOf(foot).length, holesOf(top).length], ['foot', 'top', 0, 1])
    sound(stairs)
    assert.deepEqual(problemsOf(peopleOn(stairs)).filter(p => !/no landing/.test(p.text)), [], shape)
    for (const [i, g] of gatesOf(stairs, find(stairs, id)).entries()) assert.equal(g.level, ['ground', first.id][i])
  }
  const e = shapeOf({ kind: 'escalator', options: { runs: 'pair' } }, 3300)
  near(Math.atan2(3300, e.size[1] - 4400) * 180 / Math.PI, 30, 0.01)
  assert.deepEqual([e.size[0], lanesOf(plan, { id: 'e', kind: 'escalator', joins: ['ground', first.id], spot: [6000, 6000], size: e.size, faces: 'south', options: { runs: 'pair' } }).map(l => l.to)], [2720, [first.id, 'ground']])
})

test('it says when a size can\'t work, when nobody can get on, and when a level can\'t be reached', () => {
  const plan = peopleOn(two())
  const says = (p, what) => assert.match(problemsOf(p).map(x => x.text).join('\n'), what)
  says(plan, /Nobody can get to First floor/)
  const { plan: s, id } = put(plan, 'stairs', [6000, 6000])
  assert.ok(!/Nobody can get/.test(problemsOf(s).map(p => p.text).join()))
  const way = options => changeWay(s, id, { options })
  says(way({ steps: 12 }), /28 cm high/)
  says(way({ going: 180 }), /18 cm deep/)
  says(way({ wide: 600 }), /60 cm wide/)
  says(way({ shape: 'straight' }), /no landing/)
  assert.deepEqual(problemsOf(way({ shape: 'u' })), [])
  says(moveTo(s, id, [6000, 11000], 0).plan, /no room to step|comes out where/)
  const l = put(plan, 'lift', [6000, 6000])
  assert.deepEqual(problemsOf(l.plan), [])
  says(changeWay(l.plan, l.id, { options: { wide: 700 } }), /too small to stand in/)
  says(growLevel(l.plan, 'ground', 2000), /doesn't fit under the ceiling/)
  says(put(peopleOn(addLevel(emptyRoom({ wide: 6000, deep: 6000 }), 'over').plan), 'escalator', [3000, 3000]).plan, /comes out where|has no floor|no room to step/)
  // Sizes nobody could draw are refused.
  const holed = put(plan, 'void', [3000, 3000])
  const hole = find(holed.plan, holed.id)
  assert.match(checkPlan({ ...holed.plan, items: [{ ...hole, outline: [[0, 0], [1, 0], [1, 1]] }] }), /a rectangle/)
  assert.match(checkPlan({ ...holed.plan, items: Array.from({ length: 41 }, (_, i) => ({ ...hole, id: 'v' + i })) }), /over 40 openings/)
  assert.match(checkPlan({ ...holed.plan, items: [{ ...hole, id: '__proto__' }] }), /id of its own/)
  assert.match(checkPlan(way({ steps: 1e9 })), /can't be built/)
  assert.match(checkPlan({ ...s, items: s.items.map(i => ({ ...i, joins: ['ground', 'gone'] })) }), /join two levels/)
  assert.match(checkPlan({ ...s, items: s.items.map(i => ({ ...i, joins: [...i.joins].reverse() })) }), /bottom up/)
})

/** Ground floor with a counter and the door; up there the tables, kiosks and a till. */
function busy(ways) {
  let plan = two()
  const up = plan.levels[1].id
  for (const [key, at] of ways) plan = put(plan, key, at, 'ground').plan
  plan = put(plan, 'counter', [3000, 2500], 'ground').plan
  plan = put(plan, 'till', [3000, 2500], 'ground').plan
  plan = put(plan, 'kiosk', [9000, 9000], up).plan
  plan = put(plan, 'fryer', [9000, 1000], up).plan
  plan = put(plan, 'bench', [2000, 600], 'ground').plan
  return { plan: peopleOn(plan), up }
}

test('a guest upstairs orders at the kiosk there, comes down for the food and leaves; the cook goes between the levels', () => {
  for (const ways of [[['stairs', [6000, 6500]]], [['escalators', [6000, 6000]]], [['lift', [6000, 6000]]], [['lift', [9500, 5000]], ['stairs', [6000, 6500]]]]) {
    const { plan, up } = busy(ways)
    const name = ways.map(w => w[0]).join(' and ')
    sound(plan)
    assert.ok(!problemsOf(plan).some(p => /Nobody|no floor|no room/.test(p.text)), name + ': ' + problemsOf(plan).map(p => p.text))
    const walk = makeWalk(plan)
    const cast = makeCast(plan, walk)
    cast.orders([])
    const orders = Array.from({ length: 5 }, (_, i) => ({ id: 'o' + i, number: String(i), counter: true, status: 'active', place: 'kiosk-1' }))
    cast.orders(orders)
    const was = new Map()
    let [upstairs, between] = [0, 0]
    const cooks = new Set()
    const run = secs => {
      for (let i = 0; i < secs * 30; i += 1) {
        cast.tick(1 / 30)
        for (const p of cast.people.filter(x => !x.hidden)) {
          const h = heightOf(plan, p)
          const b = was.get(p)
          // Nobody jumps: not across the floor, not up or down.
          if (b) assert.ok(Math.hypot(p.pos[0] - b[0], p.pos[1] - b[1]) < 0.25 && Math.abs(h - b[2]) < 0.12, `${name}: ${p.id} jumped from ${b} to ${p.pos},${h}`)
          was.set(p, [...p.pos, h])
          if (!p.ride) { assert.ok(walk.isFree(...p.pos, p.level), `${name}: ${p.id} in a thing on ${p.level}`); near(p.up, 0) } else between += 1
          if (p.role === 'guest' && p.level === up && !p.ride) upstairs += 1
          if (p.role === 'cook') cooks.add(p.level)
        }
      }
    }
    run(200)
    assert.ok(upstairs > 200 && between > 200, name + ': ' + upstairs + ' ' + between)
    assert.deepEqual([...cast.guests.values()].map(g => !!g.paid), [true, true, true, true, true], name)
    assert.ok(cooks.size === 2, name + ': the cooks work on both levels')
    cast.orders(orders.map(o => ({ ...o, status: 'ready' })))
    run(200)
    assert.equal(cast.people.filter(p => p.role === 'guest').length, 0, name + ': still there')
    cast.orders([])
    run(120)
    for (const s of Object.values(cast.ways)) if (s.doors) assert.ok(Object.values(s.doors).every(d => d === 0), 'its doors are shut again')
    assert.equal(cast.busy, false, name + ': at rest nothing asks to be drawn')
  }
})

test('with no way up a guest is there all the same, and leaves', () => {
  const { plan } = busy([])
  const cast = makeCast(plan, makeWalk(plan))
  cast.orders([])
  cast.orders([{ id: 'o', number: '1', counter: true, status: 'active', place: 'kiosk-1' }])
  for (let i = 0; i < 900; i += 1) cast.tick(0.05)
  assert.ok(cast.guests.get('o').paid)
  cast.orders([{ id: 'o', number: '1', counter: true, status: 'ready' }])
  for (let i = 0; i < 900; i += 1) cast.tick(0.05)
  assert.equal(cast.guests.size, 0)
})

test('walking inside, stairs and escalators carry you to the next level, and a level can be gone to', () => {
  for (const key of ['stairs', 'escalator']) {
    const { plan, id } = put(two(), key, [6000, 6000])
    const [[x, y], [x2, y2]] = gatesOf(plan, find(plan, id)).map(g => g.at.map(v => v / 1000))
    const ground = makeGround(plan)
    assert.equal(ground(x, y, 0), 0)
    assert.equal(ground(x2, y2, 3.3), 3.3)
    assert.equal(ground((x + x2) / 2, (y + y2) / 2, 0) < 0.5, true, 'under the stairs, not on them')
    assert.equal(ground(-5, -5, 0), null)
    const cam = makeCamera({ corners: [[0, 0, 0], [12, 12, 3]], box: [0, 0, 12, 12], base: 0, low: 0, top: 3.3, ground }, { at: [x, y], up: 0 })
    cam.walkIn(true)
    const n = 60
    const walk = (a, b) => { for (let i = 1; i <= n; i += 1) cam.stand([a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n, cam.want.eye[2]]) }
    walk([x, y], [x2, y2])
    near(cam.feet, 3.3, 1e-6, key)
    near(cam.want.eye[2], 3.3 + 1.62, 1e-6)
    walk([x2, y2], [x, y])
    near(cam.feet, 0, 1e-6)
    cam.rise(3.3, ground, [x2, y2])
    near(cam.want.eye[2], 3.3 + 1.62, 1e-6)
    assert.equal(ground(cam.want.eye[0], cam.want.eye[1], 3.3), 3.3, 'on a floor, not over the hole')
  }
})

test('what a review found: corners in one spot, a mezzanine under the street, no ground floor, tills upstairs, and plans too large to save', () => {
  const { plan } = addRoom(room(), 'ground', outlineOf('rect', { wide: 4000, deep: 5000 }))
  const one = removeCorner(moveCorner(plan, 'room-1', 0, plan.rooms[0].outline[1]), 'room-1', 0)
  assert.equal(one.rooms[0].outline.length, 3)
  problemsOf(one); sound(one)
  assert.equal(removeCorner(one, 'room-1', 0), one)
  assert.deepEqual(triangles([[0, 0], [1, 1]]), [])

  const cellar = addLevel(room(), 'under')
  const mid = addLevel(cellar.plan, 'mezzanine', { beside: cellar.id }).plan
  sound(mid)
  assert.deepEqual(mid.levels.map(l => [l.name, l.up]), [['Basement', -5400], ['Mezzanine', -2700], ['Ground floor', 0]])

  const top = removeLevel(two(), 'ground')
  assert.deepEqual(top.levels.map(l => l.up), [0])
  assert.deepEqual(addLevel(top, 'under').plan.levels.map(l => l.up), [-3300, 0])

  const shop = put(put(room(), 'counter', [6000, 3000]).plan, 'till', [6000, 3000]).plan
  assert.equal(peopleOn(copyLevel(shop, 'ground').plan).spots.collect[2], 'ground')

  let many = room()
  for (let i = 0; i < 20; i += 1) many = addRoom(many, 'ground', outlineOf('round', { wide: 1500, deep: 1500 }), { at: [(i % 8) * 1500, Math.floor(i / 8) * 1500] }).plan
  sound(many)
  assert.ok(many.walls.length > 380 && many.walls.length <= 400)
  assert.deepEqual([addLevel(many, 'over').id, copyLevel(many, 'ground').id], [null, null])
  assert.equal(bowSide(many, 'room-1', 0, 3000), many)
})

test('the Arena has its guests\' floor upstairs, by stairs and two food lifts, and none of its staff rooms', () => {
  const arena = READY_PLANS.find(p => p.name === 'Arena')
  assert.equal(settleWays(arena), arena, 'the sizes written down are those worked out')
  assert.deepEqual(arena.items.filter(i => i.joins).map(i => i.kind), ['stairs', 'foodLift', 'foodLift'])
  const walk = makeWalk(arena)
  const door = [...arena.spots.door.slice(0, 2).map(v => v / 1000), 'ground']
  for (const [x, y] of [[13.5, 12], [15, 5.6], [17.5, 16.8]]) assert.ok(walk.isFree(x, y, 'upstairs') && walk.reaches(door, [x, y, 'upstairs']), x + ', ' + y)
  assert.ok(!arena.items.some(i => i.level === 'upstairs' && /staff|office|changing|prep|back stairs/i.test(i.name)))
})

test('the ready made plans have nothing wrong with their levels, and the plan before a change is left alone', () => {
  for (const plan of READY_PLANS) assert.ok(!problemsOf(plan).some(p => /Nobody can get|no floor|step on|is not in a wall/.test(p.text)), plan.name + problemsOf(plan).map(p => p.text))
  const was = JSON.stringify(SAMPLE_PLAN)
  const plan = moveCorner(addLevel(SAMPLE_PLAN, 'over').plan, 'hall', 0, [500, 500])
  change(turnTo(plan, 'till-1', 30), 'till-1', { name: 'X' })
  assert.ok(edgesOf(find(plan, 'counter')).length)
  assert.equal(JSON.stringify(SAMPLE_PLAN), was)
})
