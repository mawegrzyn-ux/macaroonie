// Cold rooms (shared/scene/cold.js, frame.js coldRoomOf()): a fridge or a freezer, where
// its door is, and one that is reached through another.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { COLD, coldOf, coldWays } from '../scene/cold.js'
import { addFreezer, addThing, change, emptyRoom, find, moveTo, peopleOn, problemsOf, turnTo } from '../scene/edit.js'
import { coldRoomOf, footprintOf, frameOf, solidsOf } from '../scene/frame.js'
import { checkPlan } from '../scene/plan.js'
import { inside } from '../scene/shape.js'
import { groupThem, moveAll, turnAll } from '../scene/several.js'
import { GROUPS } from '../scene/things.js'
import { makeWalk } from '../scene/walk.js'

const thing = key => GROUPS.flatMap(g => g.things).find(t => t.key === key)
const add = (plan, key, at) => addThing(plan, thing(key), at)
const cold = (at = [6000, 5000], faces = 0) => { const { plan, id } = add(emptyRoom({ wide: 14000, deep: 11000 }), 'cold-room', at); return { plan: turnTo(moveTo(plan, id, at, 0).plan, id, faces), id } }
const inIt = (plan, id) => { const i = find(plan, id); return [...frameOf(i).mid, i.level] }
/** Someone gets from the door of the building to the middle of a cold room through no wall of any. */
function walksTo(plan, id) {
  const walk = makeWalk(plan)
  const from = [0.8, 10.2, plan.levels[0].id]
  const to = inIt(plan, id)
  if (!walk.isFree(...to) || !walk.reaches(from, to)) return false
  const line = [from, ...walk.path(from, to)]
  const walls = plan.items.filter(i => i.kind === 'coldRoom').flatMap(i => solidsOf(i).map(footprintOf))
  for (let i = 1; i < line.length; i += 1) for (let k = 0; k <= 60; k += 1) { const p = [0, 1].map(a => line[i - 1][a] + (line[i][a] - line[i - 1][a]) * k / 60); if (walls.some(w => inside(w, p))) return false }
  return Math.hypot(line.at(-1)[0] - to[0], line.at(-1)[1] - to[1]) < 0.4
}

test('a fridge or a freezer, each with its usual temperature until another is typed', () => {
  const { plan, id } = cold()
  assert.deepEqual(coldOf(find(plan, id)), { freezer: false, temp: COLD.fridge })
  const freezer = change(plan, id, { options: { cold: 'freezer' } })
  assert.deepEqual(coldOf(find(freezer, id)), { freezer: true, temp: -18 })
  const set = change(freezer, id, { options: { temp: -21.5 } })
  assert.equal(coldOf(find(set, id)).temp, -21.5)
  assert.equal(checkPlan(set), null)
  assert.equal(coldOf(add(plan, 'walk-in-freezer', [2000, 2000]).plan.items.at(-1)).freezer, true)
  for (const options of [{ cold: 'oven' }, { temp: -300 }, { temp: 'cold' }, { door: 'up' }, { ways: [{ side: 'front', at: 0, wide: 900 }] }, { ways: [{ side: 'back', at: 0.5, wide: 900 }] }, { ways: [null] }, { ways: {} }]) assert.match(checkPlan(change(plan, id, { options })) || '', /cold room settings/, JSON.stringify(options))
})

test('its door is on the left, in the middle or on the right, and people go in there', () => {
  for (const door of ['left', null, 'right']) for (const faces of [0, 90, 200]) {
    const { plan, id } = cold(undefined, faces)
    const next = change(plan, id, { options: { door } })
    const { at, gaps, walls } = coldRoomOf(find(next, id))
    assert.equal(Math.sign(at), { left: -1, right: 1 }[door] || 0)
    assert.equal(gaps.length, 1)
    assert.equal(walls.length, 5)
    assert.ok(walls.every(w => w.size.every(v => v > 0)))
    assert.ok(walksTo(next, id), [door, faces].join())
    assert.deepEqual(problemsOf(next), [])
  }
})

test('a freezer behind a cold room is reached through it, turned any way', () => {
  for (const faces of [0, 90, 180, 270, 30]) {
    const { plan, id } = cold(undefined, faces)
    const more = addFreezer(plan, id)
    assert.ok(!walksTo(more.plan, more.id), 'no way in before they are open')
    const next = peopleOn(more.plan)
    assert.equal(find(next, id).options.ways.length, 1)
    assert.equal(find(next, more.id).options.ways, undefined)
    assert.ok(coldOf(find(next, more.id)).freezer)
    assert.ok(walksTo(next, id) && walksTo(next, more.id), 'way in, ' + faces)
    assert.deepEqual(problemsOf(next), [])
    assert.equal(checkPlan(next), null)
    // Together they stay open wherever they go; apart the wall is whole again.
    const ids = [id, more.id]
    const both = groupThem(next, ids)
    const moved = peopleOn(turnAll(moveAll(both, ids, [600, 300], 0).plan, ids, 90))
    assert.equal(find(moved, id).options.ways.length, 1)
    assert.ok(walksTo(moved, more.id))
    const off = peopleOn(moveTo(next, more.id, [12000, 1500], 0).plan)
    assert.equal(find(off, id).options.ways, undefined)
    assert.equal(solidsOf(find(off, id)).length, 5)
  }
})

test('it goes beside the cold room when there is no room behind it', () => {
  const { plan, id } = cold([7000, 1250])
  const more = addFreezer(plan, id)
  const next = peopleOn(more.plan)
  assert.deepEqual(problemsOf(next), [])
  assert.ok(['left', 'right'].includes(find(next, id).options.ways[0].side))
  assert.ok(walksTo(next, more.id))
})

test('two that only stand side by side, or meet at a corner, stay shut', () => {
  const { plan, id } = cold()
  const beside = add(plan, 'walk-in-freezer', [6000, 9000])
  assert.equal(coldWays(beside.plan), beside.plan, 'nothing to change')
  const side = moveTo(beside.plan, beside.id, [8400, 5000], 0).plan
  assert.equal(find(coldWays(side), id).options?.ways, undefined, 'its door looks the same way')
  const corner = moveTo(beside.plan, beside.id, [7900, 2800], 0).plan
  assert.equal(find(coldWays(corner), id).options?.ways, undefined, 'half its door would be past the corner')
})

test('a door that nobody can get to is worth a look', () => {
  const { plan, id } = cold([6000, 9700])
  assert.match(problemsOf(plan).find(p => p.id === id).text, /door of Cold room 1?.*in front of it|door of Cold room/)
})

test('any size can be asked about, however small', () => {
  const { plan, id } = cold()
  for (const w of [20, 300, 500, 800, 1500]) for (const d of [10, 300, 1200]) {
    const item = { ...find(plan, id), size: [w, d] }
    assert.ok(solidsOf(item).every(p => p.size?.every(v => v > 0)))
    assert.ok(coldRoomOf(item).walls.length)
    coldWays({ ...plan, items: [item] })
  }
})
