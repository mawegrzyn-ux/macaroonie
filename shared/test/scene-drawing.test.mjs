// What was read on a drawing made into a floor plan: laid on the lines really
// drawn, rooms, walls, doors and things put where they are (shared/scene/drawing.js;
// docs/RESTAURANT_SCENE.md 22).
import test from 'node:test'
import assert from 'node:assert/strict'
import { DOORS, DRAWING_LETTERS, DRAWN, alignedTo, draftFrom, inkOf, isDraft, isDrawingPicture, onto, planFrom, scaleDraft, scaleOf } from '../scene/drawing.js'
import { checkPlan } from '../scene/plan.js'
import { emptyRoom, find, placeThing } from '../scene/edit.js'
import { addLevel } from '../scene/levelEdit.js'
import { GROUPS } from '../scene/things.js'

const near = (a, b, by, say) => assert.ok(Math.abs(a - b) <= by, `${say || ''} ${a} is not ${b} (within ${by})`)
const boxOf = pts => [0, 1].flatMap(k => [Math.min(...pts.map(p => p[k])), Math.max(...pts.map(p => p[k]))])

// A place of 12 x 8 metres from (1000, 1000), drawn at 20 mm a point: outer walls of 300, a kitchen of 5 x 4 at the top right behind walls of 100.
const MM = 20
const SIZE = [700, 500]
const lines = [ // in points: [x1, y1, x2, y2]
  [35, 35, 665, 35], [50, 50, 650, 50], [35, 465, 665, 465], [50, 450, 650, 450], [35, 35, 35, 465], [50, 50, 50, 450], [665, 35, 665, 465], [650, 50, 650, 450],
  [395, 50, 395, 255], [400, 50, 400, 250], [400, 250, 650, 250], [395, 255, 650, 255],
]
function sheet({ paper = 245, line = 30, shade = () => 1 } = {}) {
  const [width, height] = SIZE
  const data = new Uint8ClampedArray(width * height * 4)
  const dot = (x, y, v) => { const i = (y * width + x) * 4; data[i] = data[i + 1] = data[i + 2] = v * shade(x, y); data[i + 3] = 255 }
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) dot(x, y, paper)
  for (const [x1, y1, x2, y2] of lines) for (let y = y1; y <= y2; y += 1) for (let x = x1; x <= x2; x += 1) dot(x, y, line)
  return { width, height, data }
}
// Read by eye: every number some points out, and the shared wall on another face in each room.
const raw = {
  rooms: [
    { name: 'Restaurant', use: 'guests', corners: [[54, 47], [392, 52], [390, 258], [646, 262], [655, 446], [46, 455]] },
    { name: ' Kitchen\u0007 ', use: 'kitchen', corners: [[403, 53], [655, 46], [645, 247], [405, 245]] },
  ],
  walls: [{ from: [300, 400], to: [300, 452], low: true }, { from: [398, 60], to: [396, 240], low: false }],
  doors: [{ thing: 'swing-door', at: [500, 256], wide: 45 }, { thing: 'door', at: [560, 40], wide: 45 }, { thing: 'glass-door', at: [150, 452], wide: 50 }, { thing: 'window', at: [250, 200], wide: 50 }],
  things: [
    { thing: 'table', at: [150, 150], wide: 35, deep: 35, front: 3, seats: 4 }, { thing: 'counter', at: [500, 300], wide: 150, deep: 30, front: 1, seats: 0 },
    { thing: 'till', at: [460, 300], wide: 0, deep: 0, front: 0, seats: 0 }, { thing: 'hob-6', at: [430, 60], wide: 45, deep: 40, front: 0, seats: 0 },
    { thing: 'fridge', at: [690, 480], wide: 35, deep: 35, front: 270, seats: 0 }, { thing: 'a submarine', at: [100, 100], wide: 1, deep: 1, front: 0, seats: 0 },
  ],
}
const draft = () => draftFrom(raw, { mm: MM, size: SIZE })

test('what was said becomes millimetres, and what can\'t be is left out', () => {
  const d = draft()
  assert.ok(isDraft(d))
  assert.deepEqual([d.rooms.map(r => r.name), d.walls.length, d.doors.length, d.things.map(t => t.key)], [['Restaurant', 'Kitchen'], 2, 4, ['table', 'counter', 'till', 'hob-6', 'fridge']])
  assert.deepEqual([d.things[0].at, d.things[0].wide, d.things[0].faces, d.things[0].seats, d.things[2].wide], [[3000, 3000], 700, 0, 4, null])
  const odd = draftFrom({ rooms: [{ name: 5, use: 'cave', corners: [[0, 0], [1e9, 0], [300, 300], [0, 300]] }, { corners: [[0, 0], [300, 300], [300, 0], [0, 300]] }, { corners: [[0, 0], [1, 0], [1, 1]] }, null], walls: [{ from: [1, 1], to: [1, 1] }], doors: 'x', things: [{ thing: 'table', at: ['a', 2] }] }, { mm: MM, size: SIZE })
  assert.deepEqual([odd.rooms.length, odd.rooms[0].use, odd.rooms[0].name, odd.walls.length, odd.doors.length, odd.things.length], [1, 'other', '', 0, 0, 0], 'crossed, tiny and empty ones go')
  assert.ok(odd.rooms[0].corners.every(p => p[0] <= SIZE[0] * MM * 1.02), 'none lies off the sheet')
  for (const bad of [null, {}, { ...d, rooms: [{ name: 'x', use: 'cave', corners: [] }] }, { ...d, things: [{ key: 'till', at: [1, NaN], wide: null, deep: null, faces: 0 }] }]) assert.ok(!isDraft(bad))
})

for (const [say, how] of [['ink on paper', {}], ['a photo in poor light', { shade: (x, y) => 0.9 - x / 1400 - y / 2000 }], ['white lines on blue', { paper: 70, line: 240 }]]) {
  test('its walls lie on the drawn ones: ' + say, () => {
    const d = onto(draft(), inkOf(sheet(how), MM))
    const [hall, kitchen] = d.rooms.map(r => boxOf(r.corners))
    for (const [a, b] of [[hall[0], 1000], [hall[1], 13000], [hall[2], 1000], [hall[3], 9000], [kitchen[1], 13000], [kitchen[2], 1000]]) near(a, b, 30, 'an inside face')
    near(kitchen[0], 7950, 60, 'the middle of the wall between them')
    near(kitchen[3], 5050, 60)
    // Straight, and the same numbers in both rooms.
    for (const r of d.rooms) r.corners.forEach((p, i) => { const q = r.corners[(i + 1) % r.corners.length]; assert.ok(p[0] === q[0] || p[1] === q[1], 'a side is straight') })
    assert.ok(d.rooms[0].corners.some(p => p[0] === kitchen[0] && p[1] === kitchen[3]), 'their corner is one')
    assert.equal(d.rooms[0].corners.length, 6)
  })
}

test('without the picture sides are straight and shared all the same; a slant stays one', () => {
  const d = onto(draft())
  const [hall, kitchen] = d.rooms.map(r => r.corners)
  assert.ok(hall.some(p => kitchen.some(q => p[0] === q[0] && p[1] === q[1])))
  const bay = onto({ rooms: [{ name: 'Bay', use: 'guests', corners: [[0, 0], [6000, 100], [6000, 3000], [4000, 6000], [0, 6000]] }], walls: [], doors: [], things: [] })
  assert.deepEqual(bay.rooms[0].corners.slice(2, 4), [[6000, 3000], [4000, 6000]])
  assert.equal(bay.rooms[0].corners[0][1], bay.rooms[0].corners[1][1])
})

test('a plan of it: rooms, doors in the walls, things where they are and as large as drawn', () => {
  const { plan, left } = planFrom(onto(draft(), inkOf(sheet(), MM)), { name: 'Zq' })
  assert.equal(checkPlan(plan), null)
  assert.deepEqual([plan.name, plan.rooms.length, plan.rooms.map(r => r.name)], ['Zq', 2, ['Restaurant', 'Kitchen']])
  assert.deepEqual(left, ['Window', 'Fridge'], 'a window in no wall, and what stands outside')
  const at = kind => plan.items.filter(i => i.kind === kind)
  const [table] = at('roundTable')
  assert.deepEqual([table.options.seats, table.faces], [4, 'south'])
  table.spot.forEach(v => near(v, 3000, 130))
  const [[till], [counter], [hob]] = ['till', 'counter', 'gasHob'].map(at)
  assert.deepEqual(counter.size, [3000, 600])
  assert.equal(till.z[0], counter.z[1], 'it stands on the counter')
  assert.ok(hob.spot[1] - hob.size[1] / 2 >= 990, 'brought out of the wall it was drawn into')
  assert.ok(plan.walls.some(w => w.z[1] === 1100), 'the low wall')
  assert.equal(plan.walls.filter(w => w.line.every(p => Math.abs(p[0] - 7950) < 70)).length, 2, 'each room its own, and none more for the side said again as a wall')
  // Guests come in by the glass door from the street, not by the back door of the kitchen.
  near(plan.spots.door[0], 3000, 700)
  assert.ok(plan.spots.door[1] > 8000)
})

test('a slant of a photo: two lengths give both ways', () => {
  assert.deepEqual(scaleOf([[[0, 0], [100, 0]], 5000]), [50, 50])
  const [x, y] = scaleOf([[[10, 10], [110, 14]], Math.hypot(100 * 50, 4 * 40)], [[[20, 0], [23, 200]], Math.hypot(3 * 50, 200 * 40)])
  near(x, 50, 1e-6); near(y, 40, 1e-6)
  for (const bad of [[[[[0, 0], [0, 0]], 100]], [[[[0, 0], [9, 0]], 0]], [[[[0, 0], [100, 0]], 100], [[[0, 5], [100, 5]], 900]], [[[[0, 0], [100, 0]], 10], [[[0, 0], [0, 100]], 9000]]]) assert.equal(scaleOf(...bad), null)
  assert.deepEqual(scaleOf([[[0, 0], [100, 0]], 5000], [[[0, 0], [0, 9]], null]), [50, 50], 'not measured yet')
  const d = scaleDraft(draft(), [2, 1])
  assert.deepEqual([d.things[0].at, d.things[0].wide, d.rooms[0].corners[0]], [[6000, 3000], 1050, [2160, 940]])
  assert.equal(scaleDraft(d, [1, 1]), d)
})

test('a level is drawn anew where it was; the others, and the stairs, stay', () => {
  const two = addLevel(emptyRoom({ wide: 14000, deep: 10000 }), 'above').plan
  const [ground, up] = two.levels.map(l => l.id)
  const d = onto(draft())
  const at = alignedTo(two, ground, d)
  const { plan } = planFrom(d, { base: two, level: ground, at })
  assert.equal(checkPlan(plan), null)
  assert.deepEqual(plan.rooms.filter(r => r.level === up), two.rooms.filter(r => r.level === up))
  const now = boxOf(plan.rooms.filter(r => r.level === ground).flatMap(r => r.outline))
  const was = boxOf(two.rooms.filter(r => r.level === ground).flatMap(r => r.outline))
  assert.deepEqual([now[0], now[2]], [was[0], was[2]], 'it begins where the level did')
  assert.equal(plan.rooms.filter(r => r.level === ground).length, 2)
  assert.deepEqual(alignedTo(null, null, d), [0, 0])
  assert.equal(planFrom({ rooms: [], walls: [], doors: [], things: [] }), null)
})

test('everything Pepper may name can be placed so', () => {
  const room = emptyRoom({ wide: 12000, deep: 10000 })
  for (const t of [...DRAWN, ...DOORS]) {
    const { plan, id } = placeThing(room, t, { mid: t.on === 'wall' ? [6000, 80] : [6000, 5000], faces: 90, wide: t.size[0] })
    assert.ok(id && find(plan, id), t.key)
    assert.equal(checkPlan(plan), null, t.key)
  }
  const stairs = GROUPS.flatMap(g => g.things).find(t => t.key === 'stairs')
  assert.equal(placeThing(room, stairs, { mid: [6000, 5000] }).id, null)
})

test('the picture kept is a JPEG of a size', () => {
  assert.ok(isDrawingPicture('data:image/jpeg;base64,/9j/4AAQ'))
  for (const bad of [null, '', 'https://example.com/a.jpg', 'data:image/svg+xml;base64,AAAA', 'data:image/jpeg;base64,"x', 'data:image/jpeg;base64,' + 'A'.repeat(DRAWING_LETTERS)]) assert.ok(!isDrawingPicture(bad))
})
