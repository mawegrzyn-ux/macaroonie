// What changes when one floor plan takes another's place: shared/scene/compare.js.
import test from 'node:test'
import assert from 'node:assert/strict'
import { addThing, boxOf, change, emptyRoom, find, moveTo, sizeTo, turnTo } from '../scene/edit.js'
import { copyLevel } from '../scene/levelEdit.js'
import { compareLines, comparePlans, namesOf } from '../scene/compare.js'
import { SAMPLE_PLAN } from '../scene/plans/sample.js'
import { ARENA_PLAN } from '../scene/plans/arena.js'
import { groupThem } from '../scene/several.js'
import { GROUPS } from '../scene/things.js'

const THINGS = GROUPS.flatMap(g => g.things)
const thing = key => THINGS.find(t => t.key === key) || assert.fail('no ' + key)
/** As Postgres keeps it: the fields in another order. */
const kept = v => (Array.isArray(v) ? v.map(kept) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, kept(x)])) : v)

test('a plan is the same as itself, whatever order its fields were kept in', () => {
  for (const plan of [SAMPLE_PLAN, ARENA_PLAN]) {
    const d = comparePlans(plan, kept(JSON.parse(JSON.stringify(plan))))
    assert.equal(d.same, true, JSON.stringify(d))
    assert.deepEqual(compareLines(d), [])
  }
})

test('what was added, taken away, moved, turned, resized and recoloured is told apart, by its id', () => {
  const till = SAMPLE_PLAN.items.find(i => i.id === 'till-1')
  const { mid } = boxOf(till)
  const added = addThing(SAMPLE_PLAN, thing('plant'), [3000, 6000])
  let next = moveTo(added.plan, 'till-1', [mid[0] - 400, mid[1]], 0).plan
  assert.notDeepEqual(boxOf(find(next, 'till-1')).mid, mid)
  next = turnTo(next, 'bottle-fridge', 30)
  next = sizeTo(next, 'back-counter', { wide: 3000 })
  next = change(next, 'counter', { options: { look: { all: 0xff0000 } } })
  next = { ...next, items: next.items.filter(i => i.id !== 'drinks-machine') }
  const d = comparePlans(SAMPLE_PLAN, next)
  assert.deepEqual([d.added, d.removed, d.changed.sort()], [[find(next, added.id).name], ['Drinks machine'], ['Back counter', 'Order counter']])
  assert.deepEqual(d.moved.sort(), ['Bottle fridge', till.name].sort())
  assert.deepEqual([d.same, d.rooms, d.walls, d.levels, d.places], [false, 0, 0, 0, []])
  assert.equal(compareLines(d).length, 4)
})

test('rooms, walls and levels are counted; a group alone is no change to say', () => {
  const next = copyLevel(SAMPLE_PLAN, SAMPLE_PLAN.levels[0].id).plan
  const d = comparePlans(SAMPLE_PLAN, next)
  assert.deepEqual([d.levels, d.rooms, d.walls], [1, SAMPLE_PLAN.rooms.length, SAMPLE_PLAN.walls.length])
  assert.match(compareLines(d).join(' '), /Changed in the building: 2 rooms, 3 walls, 1 level\./)
  const grouped = groupThem(SAMPLE_PLAN, SAMPLE_PLAN.items.slice(0, 2).map(i => i.id))
  assert.equal(comparePlans(SAMPLE_PLAN, grouped).same, true)
})

test('a new place for a device is named; with no plan before it everything is new', () => {
  const next = addThing(SAMPLE_PLAN, thing('till'), [3500, 2200]).plan
  assert.equal(comparePlans(SAMPLE_PLAN, next).places.length, 1)
  const first = comparePlans(null, SAMPLE_PLAN)
  assert.equal(first.same, false)
  assert.equal(first.added.length, SAMPLE_PLAN.items.length)
  assert.ok(first.places.length > 3)
  assert.deepEqual(comparePlans(null, emptyRoom({ wide: 4000, deep: 4000 })).same, false)
})

test('the same name is said once with how many, and a long list is cut', () => {
  assert.equal(namesOf(['Till', 'Fryer', 'Fryer']), 'Till, Fryer x 2')
  assert.match(namesOf(Array.from({ length: 11 }, (_, i) => 'Thing ' + i)), /Thing 7 and 3 more$/)
})
