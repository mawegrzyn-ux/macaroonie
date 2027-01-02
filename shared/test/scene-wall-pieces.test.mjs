// Pieces of wall with a shape of their own (docs/RESTAURANT_SCENE.md 33): what a plan may say of one, changing its
// shape, what people walk into, and closing the gap beside a wall that leans.
import test from 'node:test'
import assert from 'node:assert/strict'
import { comparePlans, compareLines } from '../scene/compare.js'
import { addThing, change, copyOf, emptyRoom, find, moveTo, problemsOf, sizeTo, turnTo, without } from '../scene/edit.js'
import { looksOn } from '../scene/finishes.js'
import { footprintOf, solidsOf } from '../scene/frame.js'
import { copyAll, groupThem, moveAll, turnAll } from '../scene/several.js'
import { pointsOf, standsAt } from '../scene/piece.js'
import { addPoint, bowEdge, closeGap, dropPoint, fitsOf, flipped, gapsOf, movePoint, roundPoint, setPoints, slantsBy } from '../scene/pieceEdit.js'
import { checkPlan } from '../scene/plan.js'
import { ARENA_PLAN } from '../scene/plans/arena.js'
import { growLevel } from '../scene/levelEdit.js'
import { addWall, changeWall, moveRoom } from '../scene/rooms.js'
import { areaOf, far, inside } from '../scene/shape.js'
import { picturesOn } from '../scene/stuffs.js'
import { dress } from '../scene/styles.js'
import { GROUPS } from '../scene/things.js'
import { makeWalk } from '../scene/walk.js'

const thing = key => GROUPS.flatMap(g => g.things).find(t => t.key === key)
const room = () => emptyRoom({ wide: 8000, deep: 6000 })
const put = (key, plan = room()) => addThing(plan, thing(key), [4000, 3000])
const near = (a, b, by = 2) => assert.ok(a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) <= by), `${a} and ${b}`)
const allNear = (a, b, by) => { assert.equal(a.length, b.length); a.forEach((p, i) => near(p, b[i], by)) }

test('either kind goes on a plan as high as its level, and saves; a shape that can\'t be drawn doesn\'t', () => {
  for (const key of ['wall-above', 'wall-front']) {
    const { plan, id } = put(key)
    assert.equal(checkPlan(plan), null, key)
    assert.deepEqual(find(plan, id).z, [0, plan.levels[0].high])
    assert.equal(find(plan, id).name, 'Wall piece 1')
    assert.deepEqual(find(growLevel(plan, plan.levels[0].id, 2400), id).z, [0, 2400])
    assert.deepEqual(checkPlan(JSON.parse(JSON.stringify(plan))), null)
    for (const shape of [null, [], [[0, 0], [1, 1]], [[0, 0], [1, 1], [1, 0], [0, 1]], [[0, 0], [2, 0], [0, 1]], [[0, 0], ['x', 0], [0, 1]], [[0, 0], [0, 0], [1, 1]], [[0, 0], [0.5, 0], [1, 0]], Array.from({ length: 61 }, (_, i) => [Math.sin(i / 61 * 6.28) / 2 + 0.5, Math.cos(i / 61 * 6.28) / 2 + 0.5])]) {
      assert.match(checkPlan({ ...plan, items: plan.items.map(i => ({ ...i, options: { ...i.options, shape } })) }) || '', /shape that can't be drawn/, JSON.stringify(shape)?.slice(0, 60))
    }
    assert.match(checkPlan(change(plan, id, { options: { finish: { sort: 'nonsense' } } })), /made of something/)
    assert.match(checkPlan(change(plan, id, { options: { band: { from: 5, up: 1, finish: 'tile' } } })), /made of something/)
    assert.match(checkPlan({ ...plan, items: plan.items.map(({ spot, size, ...i }) => ({ ...i, at: [0, 0, 100, 100] })) }), /shape that can't be drawn/)
  }
})

test('a corner goes where it is put and the others stay, whichever way the piece is turned', () => {
  for (const key of ['wall-above', 'wall-front']) for (const turn of [0, 90, 157.9, 247.9]) {
    const { plan: start, id } = put(key)
    const plan = turnTo(start, id, turn)
    const was = pointsOf(find(plan, id))
    const where = (p, i = find(plan, id)) => (i.options.from === 'front' ? null : footprintOf(i)[p].map(v => v * 1000))
    const to = [was[1][0] + 300, was[1][1] + (key === 'wall-front' ? 0 : 150)]
    const next = movePoint(plan, id, 1, to)
    const item = find(next, id)
    assert.equal(checkPlan(next), null)
    // Every other corner is where it was on the plan: looked at through the sides, as the middle of its box moved.
    const now = pointsOf(item)
    allNear(now.map(p => [p[0] - now[0][0], p[1]]).filter((_, i) => i !== 1 && key === 'wall-front'), was.map(p => [p[0] - was[0][0], p[1]]).filter((_, i) => i !== 1 && key === 'wall-front'))
    if (key === 'wall-above') for (const i of [0, 2]) near(where(i, item), where(i))
    assert.ok(far(now[1], now[0]) > 0)
  }
})

test('corners are added, taken out, rounded and bowed; what would cross itself or vanish changes nothing', () => {
  for (const key of ['wall-above', 'wall-front']) {
    const { plan, id } = put(key)
    const n = p => pointsOf(find(p, id)).length
    const size = p => areaOf(pointsOf(find(p, id)))
    const more = addPoint(plan, id, 0)
    assert.equal(n(more), n(plan) + 1)
    assert.ok(Math.abs(size(more) - size(plan)) < 5000)
    assert.equal(n(dropPoint(more, id, 1)), n(plan))
    const rounded = roundPoint(plan, id, 0, 200)
    assert.ok(n(rounded) > n(plan) + 1 && size(rounded) < size(plan))
    const [out, inwards] = [300, -100].map(b => bowEdge(plan, id, 1, b))
    if (key === 'wall-above') assert.ok(size(out) > size(plan) && size(inwards) < size(plan), `${size(out)} ${size(plan)} ${size(inwards)}`)
    for (const p of [more, rounded, inwards]) assert.equal(checkPlan(p), null)
    const pts = pointsOf(find(plan, id))
    assert.equal(setPoints(plan, id, [pts[0], pts[2], pts[1], [pts[1][0] + 50, pts[0][1] - 90]].slice(0, 2)), plan)
    assert.equal(movePoint(plan, id, 0, pts[1]), plan)
  }
  const { plan, id } = put('wall-above')
  let three = plan
  for (let i = 0; i < 5; i += 1) three = dropPoint(three, id, 0)
  assert.equal(three, plan)
  let full = plan
  for (let i = 0; i < 90; i += 1) full = addPoint(full, id, i % pointsOf(find(full, id)).length)
  assert.ok(pointsOf(find(full, id)).length <= 60)
  assert.equal(checkPlan(full), null)
  // Under the floor is nowhere for a wall.
  const f = put('wall-front')
  const low = pointsOf(find(f.plan, f.id)).findIndex(p => p[1] === 0)
  assert.equal(movePoint(f.plan, f.id, low, [0, -200]), f.plan)
})

test('its shape stays through a hundred small changes', () => {
  const { plan: start, id } = put('wall-above')
  let plan = turnTo(start, id, 33)
  const was = footprintOf(find(plan, id)).map(p => p.map(v => v * 1000))
  for (let i = 0; i < 100; i += 1) { const p = pointsOf(find(plan, id))[1]; plan = movePoint(plan, id, 1, [p[0] + (i % 2 ? -7 : 7), p[1]]) }
  allNear(footprintOf(find(plan, id)).map(p => p.map(v => v * 1000)), was, 12)
})

test('it is moved, turned, sized, copied, grouped and removed as any thing is', () => {
  const { plan: one, id } = put('wall-above')
  const { plan, id: other } = addThing(one, thing('wall-front'), [1500, 1500])
  const shape = i => JSON.stringify(find(plan, i).options.shape)
  const moved = moveTo(plan, id, [5000, 2000], 0).plan
  assert.equal(JSON.stringify(find(moved, id).options.shape), shape(id))
  const wide = sizeTo(plan, id, { wide: 1600 })
  assert.ok(Math.abs(areaOf(pointsOf(find(wide, id))) - 2 * areaOf(pointsOf(find(plan, id)))) < 2000)
  const copy = copyOf(plan, other)
  assert.deepEqual(find(copy.plan, copy.id).options, find(plan, other).options)
  const grouped = groupThem(plan, [id, other])
  const all = turnAll(moveAll(grouped, [id, other], [200, 200]).plan, [id, other], 90)
  const twice = copyAll(all, [id, other])
  for (const p of [moved, wide, copy.plan, all, twice.plan, without(plan, id)]) assert.equal(checkPlan(p), null)
  assert.equal(twice.ids.length, 2)
  const back = flipped(flipped(plan, other), other)
  allNear(pointsOf(find(back, other)).toSorted((a, b) => a[0] - b[0] || a[1] - b[1]), pointsOf(find(plan, other)).toSorted((a, b) => a[0] - b[0] || a[1] - b[1]))
})

test('people go round what stands on the floor and under what starts over their heads', () => {
  const { plan, id } = put('wall-above')
  const at = find(plan, id)
  const [x, y] = [0, 1].map(k => footprintOf(at).reduce((n, p) => n + p[k], 0) / 3)
  assert.equal(makeWalk(plan).isFree(x, y), false)
  // The empty half of its box, well off its long side, is floor.
  const { spot } = at
  const empty = [spot[0] / 1000 + 0.39, spot[1] / 1000 + 0.39]
  assert.equal(inside(footprintOf(at), empty), false)
  assert.equal(makeWalk(plan).isFree(...empty), true)
  // A wedge, nothing at its foot and wide at its top: walked under where it is high enough.
  const f = put('wall-front')
  const wedge = setPoints(f.plan, f.id, [[0, 0], [0, 2600], [2000, 2600]])
  const slices = solidsOf(find(wedge, f.id))
  assert.ok(slices.length > 3 && slices.length <= 26)
  assert.ok(slices.some(s => s.z[0] < 300) && slices.some(s => s.z[0] > 1800))
  const w = find(wedge, f.id)
  const on = a => [(w.spot[0] + a) / 1000, w.spot[1] / 1000]
  assert.equal(makeWalk(wedge).isFree(...on(-900)), false)
  assert.equal(makeWalk(wedge).isFree(...on(800)), true)
  assert.deepEqual(standsAt([[0, 0], [10, 0], [10, 10], [6, 10], [6, 4], [4, 4], [4, 10], [0, 10]], 5), [[0, 4]])
})

test('it may stand out of the room or in another wall; a door on it is said, as nothing is cut out of it', () => {
  const { plan, id } = put('wall-above')
  const edge = moveTo(plan, id, [8200, 3000], 0).plan
  assert.deepEqual(problemsOf(edge).filter(p => p.id === id), [])
  const away = { ...plan, items: plan.items.map(i => ({ ...i, spot: [12000, 3000] })) }
  assert.match(problemsOf(away).find(p => p.id === id).text, /outside the room/)
  const door = { id: 'door', level: plan.levels[0].id, kind: 'plainDoor', name: 'Door 1', spot: find(plan, id).spot, size: [900, 50], z: [0, 2100], faces: 'south', solid: false }
  assert.ok(problemsOf({ ...plan, items: [...plan.items, door] }).some(p => p.id === 'door' && /can't have a door or a window/.test(p.text)))
})

test('its finish, band and pictures count as a wall\'s, a style goes on it, and a comparison names it', () => {
  const { plan, id } = put('wall-front')
  const own = { sort: 'picture', image: '/uploads/a/b.png', wide: 500 }
  const made = change(plan, id, { options: { finish: own, band: { from: 0, up: 1000, finish: { sort: 'paint', colour: 1 } } } })
  assert.equal(checkPlan(made), null)
  assert.deepEqual(picturesOn(made), ['/uploads/a/b.png'])
  assert.equal(looksOn(made), looksOn(plan) + 2)
  const styled = dress(made, 'evening', [plan.rooms[0].id])
  assert.deepEqual(find(styled, id).options.finish, styled.walls[0].finish)
  assert.deepEqual(find(styled, id).options.shape, find(plan, id).options.shape)
  const d = comparePlans(room(), plan)
  assert.deepEqual(compareLines(d), ['New: Wall piece 1.'])
  assert.deepEqual(comparePlans(plan, movePoint(plan, id, 0, [-900, 2600])).changed, ['Wall piece 1'])
})

/** A room with a wall of glass across it that leans 600 out, and one that stops before it. */
function withGlass() {
  const { plan, id } = addWall(room(), 'ground', [[1000, 2000], [5000, 2000]])
  const glass = changeWall(plan, id, { lean: [[0, -600], [0, -600]], finish: 'glass', z: [0, 3000] })
  return { plan: glass, id }
}

test('a leaning wall offers to close the gap at each end: nothing at the foot, as wide as it leans at the top', () => {
  const { plan, id } = withGlass()
  assert.deepEqual(gapsOf(plan, id).map(g => g.key), ['left', 'right'])
  const { plan: one, id: made } = closeGap(plan, id, 'left')
  assert.equal(checkPlan(one), null)
  const pts = pointsOf(find(one, made))
  const widthAt = z => { const s = pts.filter(p => p[1] === z).map(p => p[0]); return Math.max(...s) - Math.min(...s) }
  assert.equal(widthAt(0), 90)
  assert.ok(Math.abs(widthAt(3000) - 690) <= 2)
  const foot = footprintOf(find(one, made)).flat()
  assert.ok(Math.min(...foot.filter((_, i) => i % 2)) * 1000 > 1300 && Math.max(...foot.filter((_, i) => i % 2)) * 1000 <= 2002)
  // Once closed it isn't offered again, and with both closed nothing is.
  assert.deepEqual(gapsOf(one, id).map(g => g.key), ['right'])
  assert.deepEqual(gapsOf(closeGap(one, id, 'right').plan, id), [])
  assert.deepEqual(gapsOf(room(), room().walls[0].id), [])
  assert.equal(closeGap(one, id, 'left').id, null)
})

test('an upright wall that stops before a leaning one is taken on to it, in what it is made of', () => {
  const { plan } = withGlass()
  const { plan: two, id } = addWall(plan, 'ground', [[3000, 4500], [3000, 2100]])
  const tiled = changeWall(two, id, { finish: 'tile', z: [0, 2600] })
  const gaps = gapsOf(tiled, id)
  assert.deepEqual(gaps.map(g => g.key), ['right'])
  const { plan: made, id: piece } = closeGap(tiled, id, 'right')
  assert.equal(checkPlan(made), null)
  const item = find(made, piece)
  assert.equal(item.options.finish, 'tile')
  const pts = pointsOf(item)
  const across = z => { const s = pts.filter(p => p[1] === z).map(p => p[0]); return Math.max(...s) - Math.min(...s) }
  // 100 short at the foot, and 520 further at 2.6 m; a little into the glass at both.
  assert.ok(Math.abs(across(2600) - across(0) - 520) < 3 && across(0) >= 100 && across(0) < 160, across(0) + ' ' + across(2600))
})

test('the end of a piece that is there is brought to the leaning wall it would meet', () => {
  const { plan } = withGlass()
  const { plan: two, id } = addThing(plan, thing('wall-front'), [3000, 4000])
  const wide = { ...two, items: two.items.map(i => (i.id === id ? { ...i, spot: [3000, 3000], size: [1500, 100], faces: 'east', options: { ...i.options, shape: [[0, 0], [1, 0], [1, 1], [0, 1]] } } : i)) }
  const fits = fitsOf(wide, find(wide, id))
  assert.deepEqual(fits.map(f => f.end), ['right'])
  assert.equal(slantsBy(wide, find(wide, id)).length, 1)
  const next = setPoints(wide, id, fits[0].pts)
  assert.equal(checkPlan(next), null)
  assert.deepEqual(fitsOf(next, find(next, id)), [])
  const foot = footprintOf(find(next, id)).map(p => p[1] * 1000)
  assert.ok(Math.min(...foot) < 1500, String(foot))
})

test('the Arena\'s entrance: both sides of its door and the piece over it close, and nothing new is in the way', () => {
  let plan = ARENA_PLAN
  const keys = id => gapsOf(plan, id).map(g => g.key)
  assert.deepEqual(keys('glass-door-over'), ['under'])
  assert.ok(keys('glass-door-left').includes('left') && !keys('glass-door-left').includes('right'))
  assert.deepEqual(['left', 'over'].filter(k => !keys('glass-door-left').includes(k)), [])
  const made = []
  for (const [wall, key] of [['glass-door-left', 'left'], ['glass-door-right', 'right'], ['glass-door-left', 'over']]) { const r = closeGap(plan, wall, key); assert.ok(r.id, wall); plan = r.plan; made.push(r.id) }
  assert.equal(checkPlan(plan), null)
  // The sides stop where the glass over the door begins.
  assert.deepEqual(made.map(id => find(plan, id).z), [[0, 3000], [0, 3000], [2948, 2998]])
  assert.deepEqual(problemsOf(plan).map(p => p.text), problemsOf(ARENA_PLAN).map(p => p.text))
  // People still come in, and the pieces go with the room.
  const [x, y, on] = plan.spots.door
  assert.ok(makeWalk(plan).isFree(x / 1000, y / 1000, on))
  const gone = moveRoom(plan, 'restaurant', [100, 0])
  for (const id of made) assert.equal(find(gone, id).spot[0], find(plan, id).spot[0] + 100)
})
