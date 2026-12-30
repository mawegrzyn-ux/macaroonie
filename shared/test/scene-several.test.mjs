// Several things of a floor plan at once: shared/scene/several.js.
import test from 'node:test'
import assert from 'node:assert/strict'
import { addThing, boxOf, copyOf, degrees, emptyRoom, find, moveTo, turnTo } from '../scene/edit.js'
import { copyLevel } from '../scene/levelEdit.js'
import { checkPlan } from '../scene/plan.js'
import { ARENA_PLAN } from '../scene/plans/arena.js'
import { boxed, copyAll, groupOf, groupThem, isGroup, moveAll, tapped, toggled, turnAll, ungroup, withGroup, withoutAll } from '../scene/several.js'
import { MAX_THINGS } from '../scene/sizes.js'
import { GROUPS } from '../scene/things.js'

const THINGS = GROUPS.flatMap(g => g.things)
const thing = key => THINGS.find(t => t.key === key) || assert.fail('no ' + key)
/** A room of 10 by 8 metres with things where the test wants them: { plan, ids }. */
function room(...list) {
  let plan = emptyRoom({ wide: 10000, deep: 8000 })
  const ids = list.map(([key, mid, faces]) => { const made = addThing(plan, thing(key), mid); plan = moveTo(made.plan, made.id, mid, 0).plan; if (faces) plan = turnTo(plan, made.id, faces); return made.id })
  return { plan, ids }
}
const mids = (plan, ids) => ids.map(id => boxOf(find(plan, id)).mid)
const apart = m => m.slice(1).map(p => [p[0] - m[0][0], p[1] - m[0][1]])

const floor = ['counter', 'till', 'plant']

test('a tap on one of a group picks them all, a second that one alone, a third them all again', () => {
  const { plan: p, ids } = room([floor[0], [3000, 3000]], [floor[2], [6000, 3000]], [floor[2], [8000, 6000]])
  const plan = groupThem(p, ids.slice(0, 2))
  assert.deepEqual(withGroup(plan, [ids[1]]).sort(), ids.slice(0, 2).sort())
  const [one, two] = [tapped(plan, [], [ids[1]]), tapped(plan, ids.slice(0, 2), [ids[1]])]
  assert.equal(one.length, 2)
  assert.deepEqual(two, [ids[1]])
  assert.equal(tapped(plan, two, [ids[1]]).length, 2)
  assert.deepEqual(tapped(plan, one, []), [], 'the floor lets go')
  assert.deepEqual(tapped(plan, one, [ids[2]]), [ids[2]])
  // Without a group more taps go through what is under the spot.
  assert.deepEqual(tapped(p, [], [ids[0], ids[2]]), [ids[0]])
  assert.deepEqual(tapped(p, [ids[0]], [ids[0], ids[2]]), [ids[2]])
  assert.deepEqual(tapped(p, [ids[2]], [ids[0], ids[2]]), [ids[0]])
})

test('while several are picked a tap adds one, with its group, or takes it out', () => {
  const { plan: p, ids } = room([floor[0], [3000, 3000]], [floor[2], [6000, 3000]], [floor[2], [8000, 6000]])
  const plan = groupThem(p, ids.slice(0, 2))
  const all = toggled(plan, toggled(plan, [], ids[2]), ids[0])
  assert.deepEqual([...all].sort(), [...ids].sort())
  assert.deepEqual(toggled(plan, all, ids[1]), [ids[2]])
  assert.equal(toggled(plan, [ids[0]], ids[1]).length, 2, 'the rest of its group joins')
})

test('a box takes what has its middle in it, and leaves the building alone', () => {
  const { id, plan: withDoor } = addThing(room([floor[0], [3000, 3000]], [floor[2], [8000, 6000]]).plan, THINGS.find(t => t.kind === 'plainDoor'), [3000, 0])
  const level = withDoor.levels[0].id
  const all = boxed(withDoor, level, [0, 0, 10000, 8000])
  assert.equal(all.length, 2)
  assert.ok(!all.includes(id))
  assert.equal(boxed(withDoor, level, [10000, 8000, 7000, 5000]).length, 1, 'drawn from any corner')
  const [x, y] = boxOf(find(withDoor, id)).mid
  assert.deepEqual(boxed(withDoor, level, [x - 50, y - 50, x + 50, y + 50]), [id], 'a door when there is nothing else')
})

test('all of them move as they stand to each other, stick to the wall together, and not on an axis they stay on', () => {
  const { plan, ids } = room([floor[0], [3000, 3000]], [floor[2], [6010, 3370]])
  const was = mids(plan, ids)
  const { plan: next, lines } = moveAll(plan, ids, [500, 0], 0)
  assert.deepEqual(apart(mids(next, ids)), apart(was))
  assert.deepEqual(mids(next, ids).map(m => m[1]), was.map(m => m[1]))
  assert.deepEqual(lines, [])
  const far = moveAll(plan, ids, [0, 8000 - 3370 - 400], 400)
  assert.deepEqual(far.lines, [{ y: 8000 }])
  assert.deepEqual(apart(mids(far.plan, ids)), apart(was))
})

test('a till goes with its counter, and one left without sits as high as what is under it', () => {
  const { plan, ids: [counter, till] } = room([floor[0], [3000, 3000]], ['till', [3000, 3000]])
  const high = find(plan, till).z[0]
  assert.ok(high > 500)
  assert.equal(find(moveAll(plan, [counter, till], [1000, 1000]).plan, till).z[0], high)
})

test('they turn about their middle: four quarters bring them back', () => {
  const { plan, ids } = room([floor[0], [3000, 3000], 30], [floor[2], [6000, 3400]], ['till', [5000, 6000]])
  const once = turnAll(plan, ids, 90)
  assert.equal(degrees(find(once, ids[0])), 120)
  const [a, b] = [apart(mids(plan, ids)), apart(mids(once, ids))]
  a.forEach(([x, y], i) => assert.ok(Math.hypot(b[i][0] - y, b[i][1] + x) < 5, 'a quarter to the left on the sheet'))
  const back = [90, 90, 90].reduce((p, d) => turnAll(p, ids, d), once)
  mids(back, ids).forEach((m, i) => assert.ok(Math.hypot(m[0] - mids(plan, ids)[i][0], m[1] - mids(plan, ids)[i][1]) < 10))
  assert.equal(checkPlan(back), null)
})

test('copies stand beside them where there is room, with a group of their own', () => {
  const { plan: p, ids } = room([floor[0], [8000, 3000]], [floor[2], [8600, 4500]])
  const plan = groupThem(p, ids)
  const { plan: next, ids: made } = copyAll(plan, ids)
  assert.equal(made.length, 2)
  assert.ok(mids(next, made)[0][0] < mids(next, ids)[0][0], 'to the left: right of them is outside')
  assert.ok(isGroup(next, made) && isGroup(next, ids))
  assert.notEqual(find(next, made[0]).group, find(next, ids[0]).group)
  assert.equal(new Set(next.items.map(i => i.name)).size, next.items.length)
  assert.equal(checkPlan(next), null)
  assert.equal(find(copyOf(plan, ids[0]).plan, copyOf(plan, ids[0]).id).group, undefined, 'one copied alone is in no group')
  const full = { ...plan, items: Array.from({ length: MAX_THINGS - 1 }, (_, i) => ({ ...plan.items[0], id: 'x-' + i })) }
  assert.equal(copyAll(full, ['x-1', 'x-2']).ids, null)
})

test('a group is taken apart, one left alone is in none, and a copied level has groups of its own', () => {
  const { plan: p, ids } = room([floor[0], [3000, 3000]], [floor[2], [6000, 3000]], [floor[2], [8000, 6000]])
  const plan = groupThem(p, ids.slice(0, 2))
  assert.equal(groupOf(ungroup(plan, ids), ids[0]), null)
  assert.equal(groupOf(withoutAll(plan, [ids[1]]), ids[0]), null)
  assert.ok(isGroup(groupThem(plan, ids), ids), 'a group in a larger one becomes part of it')
  const { plan: two } = copyLevel(plan, plan.levels[0].id)
  const groups = two.items.filter(i => i.group).map(i => i.group)
  assert.equal(groups.length, 4)
  assert.equal(new Set(groups).size, 2)
  assert.match(checkPlan({ ...plan, items: plan.items.map(i => ({ ...i, group: 7 })) }), /group/)
})

test('the whole of the Arena plan\'s kitchen is moved and copied without breaking the plan', () => {
  const ids = boxed(ARENA_PLAN, ARENA_PLAN.levels[0].id, ARENA_PLAN.view)
  assert.ok(ids.length > 40)
  assert.equal(checkPlan(moveAll(ARENA_PLAN, ids, [150, -200], 100).plan), null)
  assert.equal(checkPlan(turnAll(ARENA_PLAN, ids, 15)), null)
  const { plan, ids: made } = copyAll(ARENA_PLAN, ids)
  assert.equal(made.length, ids.length)
  assert.equal(checkPlan(plan), null)
})
