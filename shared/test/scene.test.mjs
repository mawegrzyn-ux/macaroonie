// The restaurant scene's drawing rules (docs/RESTAURANT_SCENE.md): where a
// point of the floor lands in the picture, what hides what, the screens the
// page lays real ones on, walking, and the guests real orders bring.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeView, makeCanvas, screenMatrix, FACE } from '../scene/iso.js'
import { buildScene, coverOf, itemAt } from '../scene/build.js'
import { makeWalk } from '../scene/walk.js'
import { makeCast } from '../scene/people.js'
import { checkPlan } from '../scene/plan.js'
import { lostPlaces, placeDevices, placesOf } from '../scene/places.js'
import { SAMPLE_PLAN } from '../scene/plans/sample.js'

const scene = buildScene(SAMPLE_PLAN, { a: 16 })
const near = (a, b, by = 0.01) => assert.ok(Math.abs(a - b) <= by, a + ' is not near ' + b)

test('the view: two across for one down, and up is up', () => {
  const view = makeView({ box: [0, 0, 4, 4], high: 3, a: 16, pad: 4 })
  const [x0, y0] = view.at(1, 1, 0)
  const [x1, y1] = view.at(2, 1, 0)
  near(Math.abs(x1 - x0), 2 * Math.abs(y1 - y0))
  assert.equal(view.at(1, 1, 1)[0], x0)
  assert.ok(view.at(1, 1, 1)[1] < y0)
})

test('what is nearer hides what is behind, whichever is drawn first', () => {
  const view = makeView({ box: [0, 0, 4, 4], high: 2, a: 16, pad: 4 })
  const box = (c, x, y, paint, id) => c.prism([[x, y], [x + 1, y], [x + 1, y + 1], [x, y + 1]], [0, 1], { top: paint, side: paint }, id)
  const shot = order => {
    const c = makeCanvas(view)
    for (const [x, y, paint, id] of order) box(c, x, y, paint, id)
    return Array.from(c.owner)
  }
  // The scene is seen from the bottom left corner of the plan: low x, high y is near.
  const far = [2, 1, 0xff0000, 1]
  const close = [0.9, 2.1, 0x00ff00, 2]
  assert.deepEqual(shot([far, close]), shot([close, far]))
})

test('a real screen is laid exactly on the drawn one', () => {
  const view = makeView({ box: [0, 0, 4, 4], high: 3, a: 16, pad: 4 })
  const slot = { o: [1, 1, 2], u: [2, 0, 0], v: [0, 0, -1] }
  const [a, b, c, d, e, f] = screenMatrix(view, slot, 200, 100)
  const [x, y] = view.at(3, 1, 1)
  near(a * 200 + c * 100 + e, x)
  near(b * 200 + d * 100 + f, y)
})

test('the sample restaurant: a sound plan, its screens found, a tap on one finds it', () => {
  assert.equal(checkPlan(SAMPLE_PLAN), null)
  const seen = scene.screens.filter(s => s.seen)
  assert.equal(seen.filter(s => s.key.startsWith('menu-screens:')).length, 3)
  assert.equal(new Set(scene.screens.map(s => s.key)).size, scene.screens.length)
  const s = seen.find(x => x.key === 'menu-screens:2')
  const [x, y] = scene.view.at(...s.o.map((v, i) => v + (s.u[i] + s.v[i]) / 2))
  assert.equal(itemAt(scene, x, y).screen, 'menu-screens:2')
})

test('what covers a screen is only what stands in front of it', () => {
  const s = scene.screens.filter(x => x.seen)
  const cover = coverOf(scene, s)
  const own = new Set(s.map(x => x.owner))
  for (let i = 0; i < scene.canvas.color.length; i += 1) if (cover[i * 4 + 3]) assert.ok(!own.has(scene.canvas.owner[i]))
  assert.equal(coverOf(scene, []).some(v => v), false)
  assert.equal(typeof FACE.flat, 'number')
})

test('a plan that can\'t be drawn says why', () => {
  const plan = over => ({ ...SAMPLE_PLAN, ...over })
  assert.match(checkPlan(null), /floor plan/)
  assert.match(checkPlan(plan({ format: 2 })), /floor plan/)
  assert.match(checkPlan(plan({ view: [0, 0, 900000, 10] })), /which piece of floor/)
  assert.match(checkPlan(plan({ view: [0, 0, 50000, 5000] })), /40 metres/)
  assert.match(checkPlan(plan({ rooms: [] })), /room/)
  assert.match(checkPlan(plan({ items: [{ id: 'a', kind: 'till' }] })), /no place/)
  assert.match(checkPlan(plan({ items: [SAMPLE_PLAN.items[0], SAMPLE_PLAN.items[0]] })), /id of its own/)
  assert.match(checkPlan(plan({ items: Array(401).fill(SAMPLE_PLAN.items[0]) })), /at most 400/)
  // Saved plans are drawn in other people's browsers: nothing that stops the page gets in.
  const [screens, ...others] = SAMPLE_PLAN.items
  const row = count => plan({ items: [{ ...screens, options: { count } }, ...others] })
  assert.match(checkPlan(row(1e9)), /between 1 and 20/)
  assert.equal(checkPlan(row(6)), null)
  assert.match(checkPlan(plan({ name: { a: 1 } })), /name/)
  assert.match(checkPlan(plan({ items: [{ ...screens, name: ['x'] }] })), /name/)
  assert.match(checkPlan(plan({ items: [null] })), /id of its own/)
  assert.match(checkPlan(plan({ high: 1e5 })), /high/)
  assert.match(checkPlan(plan({ looks: [{ name: 'A' }] })), /look at closer/)
  assert.match(checkPlan(plan({ spots: { wait: [1] } })), /stand/)
  assert.match(checkPlan(plan({ walls: [{ line: [[0, 0], [1, 1]], z: 'high' }] })), /wall/)
  assert.match(checkPlan(plan({ rooms: [{ ...SAMPLE_PLAN.rooms[0], zones: [{}] }] })), /room/)
  // Only what a plan needs: the rest may be left out, and an odd kind is a plain box.
  const bare = { format: 1, view: [0, 0, 3000, 3000], rooms: [{ outline: [[0, 0], [3000, 0], [3000, 3000]], floor: 'constructor' }], items: [{ id: 'a', kind: 'constructor', at: [0, 0, 500, 500] }] }
  assert.equal(checkPlan(bare), null)
  buildScene(bare, { a: 8 })
  makeCast(bare, makeWalk(bare)).tick(0.1)
})

test('the places that take a device are the screens the picture draws, and the tills', () => {
  const places = placesOf(SAMPLE_PLAN)
  assert.deepEqual(places.filter(p => p.kind !== 'till').map(p => p.place).sort(), scene.screens.map(s => s.key).sort())
  assert.deepEqual(places.filter(p => p.takes === 'terminal').map(p => p.name), ['Till 1', 'Till 2'])
  assert.equal(places.find(p => p.place === 'menu-screens:2').name, 'Menu screens, 2 of 3 from the left')
})

test('a linked device is at its place; the others take what is left by kind and order', () => {
  const devices = [
    { id: 't1', takes: 'terminal' }, { id: 't2', takes: 'terminal' }, { id: 'k1', takes: 'kds' }, { id: 'k2', takes: 'kds' },
    { id: 'm1', takes: 'screen' }, { id: 'n1', takes: 'screen', numbers: true }, { id: 'm2', takes: 'screen' },
  ]
  const ids = r => Object.fromEntries(Object.entries(r.at).map(([p, d]) => [p, d.id]))
  assert.deepEqual(ids(placeDevices(SAMPLE_PLAN, devices)), {
    'menu-screens:1': 'm1', 'menu-screens:2': 'm2', 'order-status': 'n1', 'till-1': 't1', 'till-2': 't2', 'kitchen-screen-1': 'k1', 'pass-screen': 'k2',
  })
  // The first till's place is taken: the other till goes to the one left. A numbers board may hang with the menus.
  const r = placeDevices(SAMPLE_PLAN, devices, { 'till-1': 't2', 'menu-screens:1': 'n1', 'pass-screen': 'k1' })
  assert.deepEqual(ids(r), { 'till-1': 't2', 'till-2': 't1', 'menu-screens:1': 'n1', 'menu-screens:2': 'm1', 'menu-screens:3': 'm2', 'pass-screen': 'k1', 'kitchen-screen-1': 'k2' })
  assert.deepEqual([...r.linked].sort(), ['menu-screens:1', 'pass-screen', 'till-1'])
  // A device that is gone, or of the wrong kind, counts as not linked.
  assert.deepEqual(ids(placeDevices(SAMPLE_PLAN, devices, { 'till-1': 'gone', 'till-2': 'k1' })), ids(placeDevices(SAMPLE_PLAN, devices)))
  // More than the plan has room for.
  assert.deepEqual(placeDevices({ items: [] }, devices).rest.length, 7)
})

test('a new plan unlinks only what it has no place for', () => {
  const links = [{ place: 'till-1', takes: 'terminal' }, { place: 'menu-screens:3', takes: 'screen' }, { place: 'kiosk-1', takes: 'kiosk' }]
  assert.deepEqual(lostPlaces(SAMPLE_PLAN, links), [])
  const items = SAMPLE_PLAN.items.filter(i => i.id !== 'kiosk-1').map(i => (i.id === 'menu-screens' ? { ...i, options: { count: 2 } } : i.id === 'till-1' ? { ...i, kind: 'kiosk' } : i))
  assert.deepEqual(lostPlaces({ ...SAMPLE_PLAN, items }, links), ['till-1', 'menu-screens:3', 'kiosk-1'])
})

test('every place people go can be walked to, round the furniture', () => {
  const walk = makeWalk(SAMPLE_PLAN)
  const { door, collect, wait } = SAMPLE_PLAN.spots
  for (const to of [collect, ...wait]) {
    const way = walk.path(door.map(v => v / 1000), to.map(v => v / 1000))
    assert.ok(way.length, 'a way to ' + to)
    for (const p of way) assert.ok(walk.isFree(...p), 'never through a thing: ' + p)
  }
})

test('a counter order brings one guest, who collects it and leaves; other orders bring none', () => {
  const cast = makeCast(SAMPLE_PLAN, makeWalk(SAMPLE_PLAN))
  const run = secs => { for (let i = 0; i < secs * 10; i += 1) cast.tick(0.1) }
  const guests = () => cast.people.filter(p => p.role === 'guest')
  cast.orders([])
  const order = { id: 'o1', number: '12', counter: true, status: 'active' }
  cast.orders([order, { id: 'o2', number: 'T4', counter: false, status: 'active' }])
  cast.orders([order])
  assert.equal(guests().length, 1)
  run(30)
  assert.deepEqual([guests()[0].id, guests()[0].number, !!guests()[0].paid, !!guests()[0].ready], ['o1', '12', true, false])
  cast.orders([{ ...order, status: 'ready' }])
  run(1)
  assert.equal(!!guests()[0].ready, true)
  run(60)
  assert.equal(guests().length, 0)
  cast.orders([{ ...order, status: 'ready' }])
  run(1)
  assert.equal(guests().length, 0, 'a finished order brings nobody back')
})
