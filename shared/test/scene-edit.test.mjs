// Changing a floor plan in the store designer (shared/scene/edit.js, things.js):
// a plan stays one the API takes after every kind of change, things stick where
// they should, and what is wrong with a floor is said.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkPlan } from '../scene/plan.js'
import { SAMPLE_PLAN } from '../scene/plans/sample.js'
import { ARENA_PLAN } from '../scene/plans/arena.js'
import { GROUPS, sortOf, sortsOf, standsOn } from '../scene/things.js'
import { addThing, boxOf, change, copyOf, degrees, edgesOf, emptyRoom, find, moveTo, peopleOn, problemsOf, sizeTo, sortTo, turnTo, without } from '../scene/edit.js'
import { addLevel } from '../scene/levelEdit.js'
import { placesOf } from '../scene/places.js'

const THINGS = GROUPS.flatMap(g => g.things)
const thing = key => THINGS.find(t => t.key === key)
const room = () => emptyRoom({ wide: 8000, deep: 6000 })
const put = (plan, key, at) => addThing(plan, thing(key), at)

test('everything in the list can be added to any floor, moved, turned, sized, copied and taken off', () => {
  assert.equal(new Set(THINGS.map(t => t.key)).size, THINGS.length)
  // Stairs and lifts need somewhere to go.
  for (const start of [room(), SAMPLE_PLAN, ARENA_PLAN].map(p => addLevel(p, 'over').plan)) {
    const was = JSON.stringify(start)
    let plan = start
    for (const t of THINGS) {
      const added = addThing(plan, t, [3000, 3000])
      plan = moveTo(added.plan, added.id, [2500, 2600]).plan
      plan = turnTo(plan, added.id, 45)
      plan = sizeTo(plan, added.id, { wide: 700 })
      const twice = copyOf(plan, added.id)
      plan = without(twice.plan, added.id)
      assert.equal(checkPlan(plan), null, t.key)
      assert.ok(find(plan, twice.id) && !find(plan, added.id))
    }
    assert.equal(checkPlan(peopleOn(plan)), null)
    assert.equal(JSON.stringify(start), was, 'the plan before is left alone')
  }
})

test('every thing already on a real floor can be changed, whichever way it is written down', () => {
  for (const { id } of ARENA_PLAN.items) {
    const mid = boxOf(find(ARENA_PLAN, id)).mid
    const there = moveTo(ARENA_PLAN, id, [mid[0] + 1000, mid[1]]).plan
    assert.equal(checkPlan(turnTo(sizeTo(there, id, { wide: 900, deep: 600, z: [0, 800] }), id, 30)), null, id)
  }
  // A thing written as two corners keeps its place when it is turned a quarter.
  const turned = turnTo(SAMPLE_PLAN, 'prep-bench', 180)
  assert.deepEqual(boxOf(find(turned, 'prep-bench')), { ...boxOf(find(SAMPLE_PLAN, 'prep-bench')) })
  assert.equal(find(turned, 'prep-bench').faces, 'north')
  assert.deepEqual(edgesOf(find(sizeTo(SAMPLE_PLAN, 'counter', { wide: 2100 }), 'counter')).map(Math.round), [2750, 1900, 4850, 4700])
})

test('a hob or a wok cooker is another sort of itself in one step, its back where it was', () => {
  assert.deepEqual(sortsOf('gasHob').map(t => t.sort), ['2', '4', '6'])
  assert.deepEqual(sortsOf('wokCooker').map(t => t.sort), ['1', '2', '3', '2+1', '3+2'])
  assert.deepEqual(sortsOf('fryer'), [])
  for (const faces of [0, 90, 180, 270, 30]) {
    const added = put(room(), 'wok-3', [4000, 3000])
    const start = turnTo(added.plan, added.id, faces)
    const backOf = plan => { const i = find(plan, added.id); const { mid, deep } = boxOf(i); const a = degrees(i) * Math.PI / 180; return [mid[0] - Math.sin(a) * deep / 2, mid[1] - Math.cos(a) * deep / 2] }
    for (const sort of ['3+2', '1', '2+1', '3']) {
      const plan = sortTo(start, added.id, sortsOf('wokCooker').find(t => t.sort === sort))
      const item = find(plan, added.id)
      assert.equal(sortOf(item).sort, sort)
      assert.deepEqual([boxOf(item).wide, boxOf(item).deep], sortOf(item).size)
      backOf(plan).forEach((v, k) => assert.ok(Math.abs(v - backOf(start)[k]) < 2, sort + ' at ' + faces))
      assert.equal(checkPlan(plan), null)
    }
  }
  const { plan, id } = put(room(), 'hob-4', [4000, 3000])
  assert.equal(find(plan, id).name, 'Gas hob 1')
  assert.equal(sortTo(plan, id, thing('wok-1')), plan, 'never another kind')
})

test('a plan with more burners than a hob or a wok cooker has is refused', () => {
  const like = (key, options) => { const { plan, id } = put(room(), key, [4000, 3000]); return checkPlan({ ...plan, items: plan.items.map(i => (i.id === id ? { ...i, options } : i)) }) }
  for (const burners of [0, 3, 8, 1e9, '4']) assert.match(like('hob-4', { burners }), /2, 4 or 6 burners/)
  for (const options of [{ front: 0 }, { front: 4 }, { front: 2, back: 3 }, { front: 2.5 }]) assert.match(like('wok-1', options), /between 1 and 3 woks/)
  assert.equal(like('wok-1', undefined), null)
})

test('a pizza oven has 1 to 3 decks, and changes them on the floor', () => {
  assert.deepEqual(sortsOf('pizzaOven').map(t => t.sort), ['1', '2'])
  const { plan, id } = put(room(), 'pizza-oven-1', [4000, 3000])
  const two = sortTo(plan, id, sortsOf('pizzaOven')[1])
  assert.deepEqual([find(two, id).options.decks, find(two, id).z], [2, [0, 1300]], 'as high as it was made')
  for (const decks of [0, 4, 1.5, '2']) assert.match(checkPlan({ ...plan, items: [{ ...find(plan, id), options: { decks } }] }), /between 1 and 3 decks/)
})

test('cooks go to the grills and prep counters, and a griddle stands on a counter fridge', () => {
  let plan = room()
  for (const key of ['chargrill', 'pizza-counter']) plan = put(plan, key, [4000, 3000]).plan
  assert.deepEqual(peopleOn(plan).spots.cooks.flat().sort(), ['chargrill-1', 'pizza-counter-1'])
  const fridge = put(room(), 'counter-fridge', [4000, 3000])
  const on = put(fridge.plan, 'griddle', find(fridge.plan, fridge.id).spot)
  assert.equal(find(on.plan, on.id).z[0], find(fridge.plan, fridge.id).z[1])
})

test('cooks go to the hobs and woks too', () => {
  let plan = room()
  for (const key of ['hob-6', 'wok-3-2', 'fryer']) plan = put(plan, key, [4000, 3000]).plan
  const { cooks } = peopleOn(plan).spots
  assert.deepEqual(cooks.flat().sort(), plan.items.map(i => i.id).sort())
})

test('a thing sticks to a wall and to its neighbour, else to the grid', () => {
  let { plan, id } = put(room(), 'fridge', [4000, 3000])
  const at = (x, y) => { const r = moveTo(plan, id, [x, y]); return [...edgesOf(find(r.plan, id)).map(Math.round), r.lines.length] }
  assert.deepEqual(at(430, 460), [0, 0, 750, 800, 2], 'the corner')
  assert.deepEqual(at(4012, 3007), [3650, 2600, 4400, 3400, 0], 'the grid, 5 cm')
  const second = put(moveTo(plan, id, [375, 400]).plan, 'bench', [4000, 3000])
  const beside = moveTo(second.plan, second.id, [1580, 390])
  assert.deepEqual(edgesOf(find(beside.plan, second.id)).map(Math.round), [750, 0, 2250, 760])
  assert.deepEqual(problemsOf(beside.plan), [])
})

test('what hangs, hangs on the nearest wall with its back to it, along a slanted one too', () => {
  const { plan, id } = put(room(), 'menu-screens', [4000, 900])
  assert.equal(find(plan, id).faces, 'south')
  assert.deepEqual(boxOf(find(plan, id)).mid, [4000, 40])
  const right = find(moveTo(plan, id, [7800, 3000]).plan, id)
  assert.deepEqual([right.faces, boxOf(right).mid], ['west', [7960, 3000]])
  // Never past the wall's end.
  assert.ok(edgesOf(find(moveTo(plan, id, [200, 100]).plan, id))[0] >= -1)
  const s = put(ARENA_PLAN, 'sign', [5000, 7200])
  const item = find(s.plan, s.id)
  assert.ok(typeof item.faces === 'number', 'as slanted as its wall')
  assert.ok(!problemsOf(s.plan).some(p => p.id === s.id))
})

test('a till goes on the counter, at its height, and looks at the staff', () => {
  const c = put(room(), 'counter', [4000, 1500])
  const one = put(c.plan, 'till', [4000, 3000])
  const till = find(one.plan, one.id)
  assert.deepEqual([till.z[0], till.faces, till.name], [950, 'north', 'Till 1'])
  const two = put(one.plan, 'till', [4000, 3000])
  assert.equal(find(two.plan, two.id).name, 'Till 2')
  assert.deepEqual(problemsOf(two.plan), [], 'beside the first, with room behind it')
  const low = sizeTo(c.plan, c.id, { z: [0, 800] })
  assert.equal(find(put(low, 'till', [4000, 1500]).plan, 'till-1').z[0], 800)
  assert.match(problemsOf(moveTo(two.plan, one.id, [1000, 5000]).plan)[0].text, /nothing to stand on/)
  assert.match(problemsOf(moveTo(two.plan, c.id, [4000, 300]).plan).map(p => p.text).join(), /nothing to stand on|Nobody can stand/)
})

test('it says what is worth a look, and nothing about a floor that is fine', () => {
  assert.deepEqual(problemsOf(SAMPLE_PLAN), [])
  const a = put(room(), 'fridge', [4000, 3000])
  const b = put(a.plan, 'fryer', [4000, 3000])
  assert.deepEqual(problemsOf(b.plan), [], 'added beside it')
  assert.match(problemsOf(moveTo(b.plan, b.id, [4000, 3000], 0).plan)[0].text, /^Fryer 1 and Fridge 1 are on top of each other/)
  assert.match(problemsOf(moveTo(a.plan, a.id, [9500, 3000]).plan)[0].text, /outside the room/)
  const k = put(room(), 'kiosk', [4000, 300])
  assert.deepEqual(problemsOf(k.plan), [])
  const f = put(k.plan, 'fridge', [1000, 4000])
  assert.match(problemsOf(moveTo(f.plan, f.id, [4000, 900], 0).plan).map(p => p.text).join(), /Nobody can stand at Kiosk 1/)
})

test('things added one after the other are never in each other\'s way', () => {
  for (const start of [room(), SAMPLE_PLAN]) {
    let plan = start
    const [x1, y1, x2, y2] = start.view
    for (const key of ['counter', 'till', 'till', 'fryer', 'fryer', 'bench', 'drinks-machine', 'fridge', 'kiosk', 'kiosk-two', 'table', 'menu-screens', 'order-screen', 'kitchen-screen']) plan = put(plan, key, [(x1 + x2) / 2, (y1 + y2) / 2]).plan
    assert.deepEqual(problemsOf(plan), [], start.name)
  }
  // On an L shaped counter a third till stands along it, with its staff on the others' side.
  const third = put(SAMPLE_PLAN, 'till', [4800, 4100])
  assert.deepEqual(problemsOf(third.plan), [])
})

test('a kiosk with two sides is two places, and options are kept within what can be drawn', () => {
  const { plan, id } = put(room(), 'kiosk', [4000, 3000])
  assert.equal(placesOf(plan).length, 1)
  assert.deepEqual(placesOf(change(plan, id, { options: { sides: 2 } })).map(p => p.place), [id, id + ':back'])
  assert.equal(find(change(change(plan, id, { options: { sides: 2 } }), id, { options: { sides: null } }), id).options, undefined)
  const s = put(plan, 'menu-screens', [4000, 100])
  assert.equal(find(change(s.plan, s.id, { options: { count: 99 } }), s.id).options.count, 20)
})

test('people follow the tills and the kitchen while they are left to it', () => {
  let plan = put(room(), 'counter', [4000, 1500]).plan
  plan = put(put(plan, 'till', [4000, 1500]).plan, 'fryer', [1000, 500]).plan
  const now = peopleOn(plan)
  assert.equal(now.spots.tillStaff, 1)
  assert.deepEqual(now.spots.cooks, [['fryer-1']])
  assert.ok(now.spots.collect[1] > 1800, 'on the guests\' side of the counter')
  assert.ok(now.spots.wait.length > 2)
  assert.equal(peopleOn(SAMPLE_PLAN), SAMPLE_PLAN)
  assert.equal(degrees(find(plan, 'fryer-1')), 0)
  assert.equal(standsOn({ kind: 'nothing known' }), null)
})
