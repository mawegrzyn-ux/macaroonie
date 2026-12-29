// Tables with their seats, and what hangs from a ceiling (shared/scene/seats.js, things.js, levelEdit.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addThing, boxOf, change, colourPart, copyOf, edgesOf, emptyRoom, find, moveTo, problemsOf, sizeTo, sortTo, turnTo } from '../scene/edit.js'
import { footprintOf, frameOf, tableOf } from '../scene/frame.js'
import { addLevel, growLevel } from '../scene/levelEdit.js'
import { checkPlan } from '../scene/plan.js'
import { chairLook, chairOf, chairsFor, mostSeats, partsOf, seatsOf } from '../scene/seats.js'
import { GROUPS } from '../scene/things.js'
import { makeWalk } from '../scene/walk.js'

const all = GROUPS.flatMap(g => g.things)
const thing = key => all.find(t => t.key === key)
const put = (key, plan = emptyRoom({ wide: 9000, deep: 7000 }), at = [4500, 3500]) => { const r = addThing(plan, thing(key), at); return { ...r, item: find(r.plan, r.id) } }
const withSeats = (key, seats, more = {}) => { const { plan, id } = put(key); return find(change(plan, id, { options: { seats, ...more } }), id) }
const spots = item => seatsOf(item, frameOf(item).size)
const near = (a, b, by = 0.02) => Math.abs(a - b) < by

test('seats face the table, all of them there are places for and no more', () => {
  for (const key of ['table', 'square-table', 'long-table', 'shared-table', 'high-table', 'window-bar']) {
    const item = put(key).item
    const most = mostSeats(item, frameOf(item).size)
    assert.ok(most >= item.options.seats, key)
    for (let n = 0; n <= most + 3; n += 1) {
      const list = spots(withSeats(key, n))
      assert.equal(list.length, Math.min(n, most), key + ' ' + n)
      const d = frameOf(item).size[1] / 2
      for (const s of list) {
        // One step the way it looks is nearer to the table's middle, or to its edge when it stands along it.
        const [x, z] = [s.x + Math.sin(s.turn) * 0.2, s.z + Math.cos(s.turn) * 0.2]
        assert.ok(Math.hypot(x, z) < Math.hypot(s.x, s.z), `${key} ${n}`)
        if (key === 'window-bar') assert.ok(s.z > d, 'all at its front')
      }
      // No two on the same spot.
      for (const [i, a] of list.entries()) for (const b of list.slice(i + 1)) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > 0.4, `${key} ${n}`)
    }
  }
})

test('a long table fills its long sides, then its ends; a square one a side each', () => {
  const at = item => spots(item).map(s => [Math.sign(Math.round(s.x * 10)), Math.sign(Math.round(s.z * 10))].join())
  assert.deepEqual(at(withSeats('long-table', 6)).filter(p => p.endsWith(',0')).length, 2)
  assert.deepEqual(spots(withSeats('long-table', 4)).map(s => Math.sign(s.z)), [1, 1, -1, -1])
  assert.deepEqual(at(withSeats('square-table', 4)).toSorted(), ['-1,0', '0,-1', '0,1', '1,0'])
})

test('it covers its seats on the floor: nothing goes there, nobody walks there, and it is turned with them', () => {
  const { plan, id, item } = put('long-table')
  const bare = find(change(plan, id, { options: { seats: 0 } }), id)
  const deep = i => { const [, y1, , y2] = edgesOf(i); return y2 - y1 }
  assert.equal(deep(bare), 750)
  assert.ok(near(deep(item), 750 + 2 * (580 - 160), 5), deep(item))
  assert.deepEqual([boxOf(item).wide, boxOf(item).deep], [1200, 750], 'its own size is the table\'s')
  const behind = [item.spot[0] / 1000 - 0.3, item.spot[1] / 1000 + 0.75]
  assert.ok(!makeWalk(plan).isFree(...behind))
  assert.ok(makeWalk(change(plan, id, { options: { seats: 0 } })).isFree(...behind))
  const [w, d] = (([a, b, c]) => [Math.hypot(a[0] - b[0], a[1] - b[1]), Math.hypot(b[0] - c[0], b[1] - c[1])])(footprintOf(find(turnTo(plan, id, 30), id)))
  assert.ok(near(w, 1.2) && near(d, 1.59), `${w} ${d}`)
  assert.equal(tableOf(item).seats.length, 4)
  assert.equal(tableOf(bare), null)
  // The next one finds a place of its own, and one pushed into it is said.
  const two = put('long-table', plan)
  assert.deepEqual(problemsOf(two.plan), [])
  assert.match(problemsOf(moveTo(two.plan, two.id, [item.spot[0], item.spot[1] + 1000], 0).plan).map(p => p.text).join(), /on top of each other/)
})

test('a small thing stands on the table, not on its chairs', () => {
  const { plan, item } = put('long-table')
  const plant = put('small-plant', plan, item.spot)
  assert.equal(plant.item.z[0], 750)
  const off = find(moveTo(plant.plan, plant.id, [item.spot[0], item.spot[1] + 700], 0).plan, plant.id)
  assert.equal(off.z[0], 750, 'left as high as it was: there is no top under it')
})

test('which seats suit follows how high it is, and a kind that no longer does gives way', () => {
  const { plan, id, item } = put('long-table')
  assert.ok(chairsFor(item).some(c => c.value === 'woodenChair') && !chairsFor(item).some(c => c.value === 'highStool'))
  const high = find(sizeTo(plan, id, { z: [0, 1050] }), id)
  assert.equal(chairOf(high), 'highStool')
  assert.equal(checkPlan(sizeTo(plan, id, { z: [0, 1050] })), null)
})

test('its seats take colours of their own, kept when it is copied', () => {
  const { plan, id, item } = put('long-table')
  assert.deepEqual(Object.keys(partsOf(item)), ['top', 'base', 'chair-seat', 'chair-frame'])
  assert.deepEqual(Object.keys(partsOf(withSeats('long-table', 0))), ['top', 'base'])
  assert.deepEqual(partsOf(withSeats('long-table', 2, { chair: 'plasticChair' }))['chair-all'][0], 'Chairs')
  const done = colourPart(plan, id, 'chair-seat', 'brand:primary')
  assert.deepEqual(chairLook(find(done, id)), { seat: 'brand:primary' })
  const { plan: two, id: other } = copyOf(done, id)
  assert.deepEqual(find(two, other).options, find(done, id).options)
  assert.equal(checkPlan(two), null)
})

test('seats and shades that can\'t be drawn are refused', () => {
  const { plan, id } = put('table')
  for (const options of [{ seats: 2.5 }, { seats: -1 }, { seats: 25 }, { seats: 'two' }, { chair: 'throne' }, { chair: 7 }]) assert.match(checkPlan(change(plan, id, { options })), /seats/, JSON.stringify(options))
  const lamp = put('cone-lamp')
  assert.match(checkPlan(change(lamp.plan, lamp.id, { options: { shade: 'hat' } })), /shade/)
  const bell = find(sortTo(colourPart(lamp.plan, lamp.id, 'shade', 0x123456), lamp.id, thing('bell-lamp')), lamp.id)
  assert.deepEqual(bell.options, { shade: 'bell', look: { shade: 0x123456 } })
})

test('what hangs follows its ceiling: a cable grows, a light under it goes along, and other levels keep theirs', () => {
  const lamp = put('globe-lamp')
  const { plan, id: panel } = put('ceiling-panel', lamp.plan)
  const level = plan.levels[0]
  assert.deepEqual(find(plan, panel).z, [level.high - 40, level.high])
  const high = growLevel(plan, level.id, level.high + 1000)
  assert.deepEqual([find(high, lamp.id).z, find(high, panel).z], [[1900, level.high + 1000], [level.high + 960, level.high + 1000]])
  const low = growLevel(plan, level.id, 2200)
  assert.deepEqual([find(low, lamp.id).z, find(low, panel).z], [[1600, 2200], [2160, 2200]])
  const { plan: two, id: up } = addLevel(plan, 'over')
  assert.deepEqual(find(growLevel(two, up, 4000), lamp.id).z, find(plan, lamp.id).z)
  const half = addLevel(plan, 'mezzanine').plan
  assert.equal(find(half, panel).z[1], half.levels[0].high)
})
