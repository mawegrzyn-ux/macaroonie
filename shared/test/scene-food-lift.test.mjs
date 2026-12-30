// A food lift (docs/RESTAURANT_SCENE.md 24): one shaft through any levels, an
// opening on each it serves, each at a height of its own, and nobody in it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkPlan } from '../scene/plan.js'
import { addThing, boxOf, change, changeWay, copyOf, degrees, emptyRoom, find, leanTo, leans, moveTo, peopleOn, placeThing, problemsOf, sizeTo, turnTo } from '../scene/edit.js'
import { GROUPS, findThings } from '../scene/things.js'
import { addLevel, copyLevel, growLevel, orderLevels, removeLevel, whatIsOn } from '../scene/levelEdit.js'
import { gatesOf, isWay, sillOf, spans, wayAt } from '../scene/ways.js'
import { holesOf, onLevel } from '../scene/floor.js'
import { makeWalk } from '../scene/walk.js'

const FOOD = GROUPS.flatMap(g => g.things).find(t => t.key === 'food-lift')
const room = () => emptyRoom({ wide: 8000, deep: 6000 })
const sound = plan => assert.equal(checkPlan(plan), null)
/** Basement, ground floor and first floor, with one from the ground floor up. */
function three() {
  const up = addLevel(room(), 'over')
  const down = addLevel(up.plan, 'under')
  const { plan, id } = addThing(down.plan, FOOD, [4000, 3000], 'ground')
  return { plan, id, up: up.id, down: down.id }
}
const says = plan => problemsOf(plan).map(p => p.text).join('\n')

test('it is found by its other names, goes with its back to a wall and opens 90 cm up', () => {
  assert.equal(findThings('dumbwaiter')[0].key, 'food-lift')
  assert.ok(spans(FOOD) && !isWay(FOOD))
  const { plan, id } = addThing(room(), FOOD, [4000, 1000])
  const item = find(plan, id)
  assert.deepEqual([item.joins, item.level, item.size], [['ground'], 'ground', [800, 750]], 'one level is enough')
  assert.deepEqual([boxOf(item).mid[1], degrees(item)], [375, 0], 'its back on the north wall, its front to the room')
  assert.equal(sillOf(item, 'ground'), 900)
  sound(plan)
  assert.deepEqual(problemsOf(plan), [])
  // Not over a door that is nearer.
  const door = addThing(room(), GROUPS.flatMap(g => g.things).find(t => t.key === 'door'), [4000, 0]).plan
  const beside = addThing(door, FOOD, [4000, 300])
  assert.ok(Math.abs(boxOf(find(beside.plan, beside.id)).mid[0] - 4000) >= 450 + 400 - 50)
  // A drawing or a plan read by Pepper doesn't place one.
  assert.equal(placeThing(room(), FOOD, { mid: [4000, 3000] }).id, null)
})

test('it goes through every floor between its first and its last, open only where it is told to, each at its own height', () => {
  const { plan, id, up, down } = three()
  assert.deepEqual(find(plan, id).joins, ['ground', up], 'to the next floor up at first')
  const all = changeWay(plan, id, { joins: [up, down], options: { sills: { [down]: 0, [up]: 1100 } } })
  const item = find(all, id)
  assert.deepEqual([item.joins, item.level], [[down, 'ground', up].filter(l => l !== 'ground'), down], 'from the bottom up')
  sound(all)
  const seen = [down, 'ground', up].map(l => wayAt(all, item, l))
  assert.deepEqual(seen.map(s => s.part), ['stop', 'shaft', 'stop'])
  assert.deepEqual(seen.map(s => sillOf(s, s.level)), [0, 0, 0], 'a view keeps the level its foot is on')
  assert.deepEqual([down, 'ground', up].map(l => sillOf(item, l)), [0, 900, 1100])
  // A hole in every floor over its foot, a shaft up to the ceiling below its last floor.
  assert.deepEqual([down, 'ground', up].map(l => holesOf(onLevel(all, l)).length), [0, 1, 1])
  assert.deepEqual(seen.map(s => s.z), [[0, 3000], [0, 3000], [0, 1100 + 800 + 900]])
  assert.deepEqual(gatesOf(all, item).map(g => g.level), [down, up], 'nobody needs to stand where it is shut')
  assert.equal(item.z[1], 6600 + 2800)
  // Ticked again, the floor between opens at the height it had.
  assert.deepEqual(find(changeWay(all, id, { joins: [down, 'ground', up] }), id).joins, [down, 'ground', up])
})

test('a larger cabin leaves its back where it is; it isn\'t stretched, leant or laid down', () => {
  const { plan, id } = three()
  const was = find(plan, id)
  const large = changeWay(plan, id, { options: { wide: 900, deep: 800, high: 1200 } })
  const now = find(large, id)
  assert.deepEqual(now.size, [1100, 950])
  const back = i => { const { mid, deep } = boxOf(i); const r = degrees(i) * Math.PI / 180; return [mid[0] - Math.sin(r) * deep / 2, mid[1] - Math.cos(r) * deep / 2].map(Math.round) }
  assert.deepEqual(back(now), back(was))
  assert.equal(sizeTo(plan, id, { wide: 3000 }).items.find(i => i.id === id), was)
  assert.equal(leans(was), false)
  assert.deepEqual(leanTo(plan, id, { lean: 20 }).items, plan.items)
  // Its colours stay through all of it.
  const dyed = change(large, id, { options: { look: { doors: 0x336699 } } })
  assert.equal(find(changeWay(dyed, id, { options: { high: 900 } }), id).options.look.doors, 0x336699)
  // Two side by side, as they are often built.
  const pair = copyOf(plan, id)
  sound(pair.plan)
  assert.doesNotMatch(says(pair.plan), /on top of each other/)
})

test('nobody takes it: a floor with only a food lift can\'t be got to', () => {
  const { plan, id, up } = three()
  assert.match(says(peopleOn(plan)), /Nobody can get to First floor/)
  const walk = makeWalk(plan)
  assert.equal(walk.lanes.length, 0)
  assert.equal(walk.reaches([1, 5, 'ground'], [1, 5, up]), false)
  // They walk round it on every floor it goes through.
  const [x, y] = boxOf(find(plan, id)).mid.map(v => v / 1000)
  for (const l of ['ground', up]) assert.equal(walk.isFree(x, y, l), false)
})

test('levels that go, grow or change places take it along', () => {
  const { plan, id, up, down } = three()
  const all = changeWay(plan, id, { joins: [down, 'ground', up], options: { sills: { [up]: 700, [down]: 200 } } })
  assert.deepEqual(whatIsOn(all, up), { rooms: 1, things: 0, ways: 0 }, 'it stays when one floor of it goes')
  const less = removeLevel(all, up)
  assert.deepEqual([find(less, id).joins, find(less, id).options.sills], [[down, 'ground'], { [down]: 200 }])
  sound(less)
  const one = removeLevel(less, down)
  assert.deepEqual(find(one, id).joins, ['ground'], 'down to one it is still a food lift')
  sound(one)
  const alone = changeWay(plan, id, { joins: [up] })
  assert.equal(whatIsOn(alone, up).things, 1)
  assert.equal(find(removeLevel(alone, up), id), null)
  assert.equal(copyLevel(all, 'ground').plan.items.filter(i => i.kind === 'foodLift').length, 1, 'a copy of a floor has no second one')
  const turned = orderLevels(all, [up, 'ground', down])
  assert.deepEqual(find(turned, id).joins, [up, 'ground', down])
  sound(turned)
  assert.equal(find(growLevel(all, 'ground', 4000), id).z[1], find(all, id).z[1] + 1000)
})

test('it says when an opening can\'t work', () => {
  const { plan, id, up } = three()
  const with1 = options => says(changeWay(plan, id, { options }))
  assert.doesNotMatch(says(plan), /Food lift/)
  assert.match(with1({ sills: { [up]: 2400 } }), /Food lift 1 doesn't fit under the ceiling of First floor: its opening goes up to 320 cm\./)
  assert.match(with1({ sills: { ground: 1600 } }), /Food lift 1 opens 160 cm up on Ground floor: people can't reach into it/)
  // Turned to the wall, or with something in front of it.
  const back = turnTo(plan, id, degrees(find(plan, id)) + 180)
  assert.match(says(back), /Food lift 1 opens where Ground floor has no floor|Nobody can stand at Food lift 1/)
  const [x, y] = gatesOf(plan, find(plan, id)).find(g => g.level === up).at
  const counter = GROUPS.flatMap(g => g.things).find(t => t.key === 'fridge')
  const blocked = placeThing(plan, counter, { mid: [x, y] }, up)
  assert.match(says(blocked.plan), /Nobody can stand at Food lift 1 on First floor\. Move it, turn it, or clear the floor in front of it\./)
  // Out in the street it opens onto nothing.
  assert.match(says(moveTo(plan, id, [20000, 3000], 0).plan), /Food lift 1 opens where Ground floor has no floor\./)
})

test('a plan with one that can\'t be drawn is refused', () => {
  const { plan, id, up } = three()
  const as = more => checkPlan({ ...plan, items: plan.items.map(i => (i.id === id ? { ...i, ...more } : i)) })
  assert.equal(as({}), null)
  assert.match(as({ joins: [] }), /must open on one of the plan's levels/)
  assert.match(as({ joins: ['ground', 'gone'] }), /must open on one of the plan's levels/)
  assert.match(as({ joins: [up, 'ground'], level: up }), /from the bottom up/)
  for (const options of [{ wide: 100 }, { deep: 9000 }, { high: 'tall' }, { sills: [900] }, { sills: { gone: 900 } }, { sills: { ground: -5 } }, { sills: { ground: null } }, { sills: { ground: 9000 } }]) assert.match(as({ options }), /sizes that can't be built/, JSON.stringify(options))
})
