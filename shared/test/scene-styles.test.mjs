// A room dressed in one tap (shared/scene/styles.js), and what people walk
// into, through and behind: a cold room, new doors, a teppan table.

import test from 'node:test'
import assert from 'node:assert/strict'
import { addThing, copyOf, emptyRoom, find, moveTo, peopleOn, problemsOf, turnTo } from '../scene/edit.js'
import { footprintOf, solidsOf } from '../scene/frame.js'
import { cookAt } from '../scene/people.js'
import { checkPlan } from '../scene/plan.js'
import { SAMPLE_PLAN } from '../scene/plans/sample.js'
import { inside } from '../scene/shape.js'
import { ACCENT, STYLES, dress, guestRooms, isBack } from '../scene/styles.js'
import { GROUPS } from '../scene/things.js'
import { makeWalk } from '../scene/walk.js'

const thing = key => GROUPS.flatMap(g => g.things).find(t => t.key === key)
const room = () => emptyRoom({ wide: 9000, deep: 7000 })
const put = (plan, key, at = [4500, 3500]) => addThing(plan, thing(key), at)
const placed = (plan, key, at, faces = 0) => { const r = put(plan, key, at); return { id: r.id, plan: moveTo(turnTo(r.plan, r.id, faces), r.id, at, 0).plan } }

test('every style can be saved, on a floor with one of everything, in the brand\'s colour too', () => {
  let plan = room()
  for (const t of GROUPS.filter(g => ['Tables', 'Seating', 'Lights and plants', 'Counter, tills and kiosks', 'Outdoor', 'Signs, pictures and dividers'].includes(g.name)).flatMap(g => g.things)) plan = put(plan, t.key).plan
  for (const { key } of STYLES) for (const brand of [false, true]) {
    const next = dress(plan, key, plan.rooms.map(r => r.id), { brand })
    assert.equal(checkPlan(next), null, key)
    assert.ok(!JSON.stringify(next).includes(`:"${ACCENT}"`), key + ' has a colour left open')
    assert.equal(JSON.stringify(next).includes('brand:primary'), brand, key)
    assert.deepEqual(next.items.map(i => [i.id, i.kind, i.spot, i.size, i.z]), plan.items.map(i => [i.id, i.kind, i.spot, i.size, i.z]), 'nothing moves')
  }
})

test('a style goes on the rooms guests are in: the kitchen and glass walls stay as they are', () => {
  const [hall, kitchen] = ['hall', 'kitchen'].map(id => SAMPLE_PLAN.rooms.find(r => r.id === id))
  assert.deepEqual([isBack(SAMPLE_PLAN, hall), isBack(SAMPLE_PLAN, kitchen)], [false, true])
  assert.deepEqual(guestRooms(SAMPLE_PLAN, hall.level).map(r => r.id), ['hall'])
  const next = dress({ ...SAMPLE_PLAN, walls: SAMPLE_PLAN.walls.map(w => (w.id === 'north' ? { ...w, finish: 'glass' } : w)) }, 'diner', ['hall'])
  const by = (list, id) => list.find(x => x.id === id)
  assert.equal(by(next.rooms, 'hall').floor.bond, 'check')
  assert.equal(by(next.rooms, 'hall').zones[0].floor.bond, 'check')
  assert.equal(by(next.rooms, 'kitchen').floor, 'kitchen')
  assert.equal(by(next.walls, 'north').finish, 'glass')
  assert.deepEqual(by(next.items, 'fryer-1'), by(SAMPLE_PLAN.items, 'fryer-1'))
  assert.equal(dress(SAMPLE_PLAN, 'nothing known', ['hall']), SAMPLE_PLAN)
})

test('its seats are of its kind where they fit, and another style leaves nothing of the one before', () => {
  let plan = put(put(room(), 'table').plan, 'high-table', [2000, 2000]).plan
  const all = plan.rooms.map(r => r.id)
  const [low, high] = plan.items.map(i => i.id)
  const diner = dress(plan, 'diner', all)
  assert.equal(find(diner, low).options.chair, 'paddedChair')
  assert.notEqual(find(diner, high).options.chair, 'paddedChair')
  assert.deepEqual(dress(diner, 'fast', all).walls, dress(plan, 'fast', all).walls)
  assert.deepEqual(find(dress(diner, 'fast', all), low), find(dress(plan, 'fast', all), low))
})

test('people walk into a cold room by its door, and shelves stand in it', () => {
  for (const faces of [0, 90, 180, 30]) {
    const { plan, id } = placed(room(), 'cold-room', [4500, 3500], faces)
    const walk = makeWalk(plan)
    const from = [0.8, 6.2, 'ground']
    const mid = [4.5, 3.5, 'ground']
    assert.ok(walk.isFree(...mid), 'room to stand in it, ' + faces)
    assert.ok(walk.reaches(from, mid), 'a way in, ' + faces)
    const way = walk.path(from, mid)
    assert.ok(Math.hypot(way.at(-1)[0] - 4.5, way.at(-1)[1] - 3.5) < 0.3)
    // Through the door, never a wall.
    const line = [from, ...way]
    const walls = solidsOf(find(plan, id)).map(footprintOf)
    assert.equal(walls.length, 5)
    for (let i = 1; i < line.length; i += 1) for (let k = 0; k <= 40; k += 1) { const p = [0, 1].map(a => line[i - 1][a] + (line[i][a] - line[i - 1][a]) * k / 40); assert.ok(!walls.some(w => inside(w, p)), 'through no wall, ' + faces) }
  }
  const cold = placed(room(), 'cold-room', [4500, 3500])
  const shelf = placed(cold.plan, 'wire-shelving', [4500, 2680])
  assert.deepEqual(problemsOf(shelf.plan), [])
  const through = placed(cold.plan, 'wire-shelving', [4500, 2300])
  assert.match(problemsOf(through.plan)[0].text, /on top of each other/)
  // One too small to go into is a box as before.
  assert.equal(solidsOf({ ...find(cold.plan, cold.id), size: [1000, 1000] }).length, 1)
})

test('cooks go behind a teppan table, to what stands on a counter and into the cold room', () => {
  const teppan = placed(room(), 'teppan', [4500, 3500])
  const cooks = plan => (peopleOn(plan).spots.cooks || []).flat()
  assert.deepEqual(cooks(teppan.plan), [teppan.id])
  const { at, look } = cookAt(find(teppan.plan, teppan.id))
  assert.ok(at[1] < 3.5 && look[1] > 0, 'behind it, looking at the guests')
  assert.deepEqual(cooks(placed(room(), 'teppan', [4500, 650]).plan), [], 'nobody fits behind it at a wall')
  const bench = placed(room(), 'bench', [4500, 3500])
  const griddle = put(bench.plan, 'griddle')
  assert.ok(cooks(griddle.plan).includes(griddle.id))
  const cold = placed(room(), 'cold-room', [4500, 3500])
  assert.deepEqual(cooks(cold.plan), [], 'nobody waits in the cold')
  const both = put(cold.plan, 'hob-4', [1500, 1500])
  assert.deepEqual(peopleOn(both.plan).spots.cooks, [[both.id, cold.id]])
})

test('people come in through a glass door, and not through a shop front', () => {
  const wall = plan => find(plan, plan.items.at(-1).id)
  for (const [key, open] of [['glass-door', true], ['swing-door', true], ['strip-curtain', true], ['shutter', true], ['shop-front', false]]) {
    const { plan } = put(room(), key, [4500, 7000])
    const i = wall(plan)
    const walk = makeWalk(plan)
    assert.equal(walk.isFree(...i.spot.map(v => v / 1000), 'ground'), open, key)
  }
  const { plan } = put(room(), 'glass-door', [4500, 7000])
  assert.ok(Math.abs(peopleOn(plan).spots.door[0] - wall(plan).spot[0]) < 300)
})

test('a sign says up to 24 letters', () => {
  const { plan, id } = put(room(), 'neon')
  assert.equal(find(plan, id).options.words, 'Eat here')
  const like = words => checkPlan({ ...plan, items: plan.items.map(i => ({ ...i, options: { words } })) })
  assert.equal(like('x'.repeat(24)), null)
  for (const words of ['x'.repeat(25), 7, { a: 1 }]) assert.match(like(words) || '', /24 letters/)
  assert.equal(copyOf(plan, id).plan.items.at(-1).options.words, 'Eat here')
})
