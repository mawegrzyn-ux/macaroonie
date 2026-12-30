// The restaurant scene's rules (docs/RESTAURANT_SCENE.md): where the screens
// are, laying real pages on them, how far back the camera stands, plans, places,
// walking, and the guests real orders bring.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fitView, footprintOf, frameOf, screenMatrix, sideSeen, slotsOf } from '../scene/frame.js'
import { makeWalk } from '../scene/walk.js'
import { lookOf, makeCast, standAt } from '../scene/people.js'
import { APART, makeCrowd } from '../scene/crowd.js'
import { FLATTEST, HOME, STEEPEST, makeCamera } from '../scene/camera.js'
import { asked, compared, served, together } from '../scene/asking.js'
import { checkPlan } from '../scene/plan.js'
import { hang, lostPlaces, placeDevices, placesOf, wallAt } from '../scene/places.js'
import { SAMPLE_PLAN } from '../scene/plans/sample.js'
import { READY_PLANS } from '../scene/plans/index.js'

const near = (a, b, by = 1e-6) => assert.ok(Math.abs(a - b) <= by, a + ' is not near ' + b)

// A camera at the south west corner, looking down at the floor, as three.js would give it:
// points are [x, z, y] there (z up is its y).
function camera({ from = [-6, 14, 9], to = [4, 4, 1], tan = 0.27, wide = 1.4 } = {}) {
  const sub = (a, b) => a.map((v, i) => v - b[i])
  const unit = a => { const l = Math.hypot(...a); return a.map(v => v / l) }
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0)
  const swap = ([x, y, z]) => [x, z, y]
  const [eye, at] = [swap(from), swap(to)]
  const forward = unit(sub(at, eye))
  const right = unit(cross(forward, [0, 1, 0]))
  const up = cross(right, forward)
  const rows = [[...right, -dot(right, eye)].map(v => v / (tan * wide)), [...up, -dot(up, eye)].map(v => v / tan), [0, 0, 0, 1], [...forward, -dot(forward, eye)]]
  const m = Array.from({ length: 16 }, (_, i) => rows[i % 4][Math.floor(i / 4)])
  const at2d = ([x, y, z], W, H) => { const c = [0, 1, 3].map(k => m[k] * x + m[k + 4] * z + m[k + 8] * y + m[k + 12]); return [(c[0] / c[2] + 1) / 2 * W, (1 - c[1] / c[2]) / 2 * H] }
  return { m, at2d, right: swap(right), up: swap(up), forward: swap(forward), tan: [tan * wide, tan] }
}

test('the sample restaurant: a sound plan, with a screen for every place that shows something', () => {
  assert.equal(checkPlan(SAMPLE_PLAN), null)
  const slots = slotsOf(SAMPLE_PLAN)
  assert.equal(slots.filter(s => s.key.startsWith('menu-screens:')).length, 3)
  assert.equal(new Set(slots.map(s => s.key)).size, slots.length)
  // The first menu screen is the one on the left as a guest at the counter sees it.
  const [first, , third] = slots
  assert.ok(first.o[0] < third.o[0])
  assert.deepEqual(first.n.map(Math.round), [0, 1, 0])
  assert.ok(first.o[1] > frameOf(SAMPLE_PLAN.items[0]).mid[1], 'in front of its frame')
})

test('a real page is laid exactly on its screen, whichever way that looks', () => {
  const { m, at2d } = camera()
  for (const slot of slotsOf(SAMPLE_PLAN)) {
    const css = screenMatrix(m, slot, 1920, 1080, 900, 640)
    // What a browser does with matrix3d(...) on the point (x, y, 0).
    const lay = (x, y) => { const [a, b, , w] = [0, 1, 2, 3].map(k => css[k] * x + css[k + 4] * y + css[k + 12]); return [a / w, b / w] }
    for (const [x, y] of [[0, 0], [1920, 0], [1920, 1080], [0, 1080], [700, 300]]) {
      const there = at2d(slot.o.map((v, i) => v + slot.u[i] * x / 1920 + slot.v[i] * y / 1080), 900, 640)
      lay(x, y).forEach((v, i) => near(v, there[i], 0.001))
    }
  }
})

test('the camera stands as near as it can with the whole floor in the picture', () => {
  const cam = camera()
  const points = [0, 9.6].flatMap(x => [0, 8.2].flatMap(y => [0, 3.2].map(z => [x, y, z])))
  const about = [4.8, 4.1, 0]
  const { dist, side, rise } = fitView(points, about, cam, cam.tan)
  const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0)
  const at = d => points.map(p => p.map((v, i) => v - about[i])).map(p => { const z = d + dot(p, cam.forward); return [(dot(p, cam.right) - side) / z / cam.tan[0], (dot(p, cam.up) - rise) / z / cam.tan[1]] })
  const most = d => Math.max(...at(d).flat().map(Math.abs))
  near(most(dist), 1, 1e-4)
  assert.ok(most(dist * 0.95) > 1.01)
})

test('a plan that can\'t be drawn says why', () => {
  const plan = over => ({ ...SAMPLE_PLAN, ...over })
  assert.match(checkPlan(null), /floor plan/)
  assert.match(checkPlan(plan({ format: 3 })), /floor plan/)
  assert.match(checkPlan(plan({ format: 1 })), /before plans had levels/)
  assert.match(checkPlan(plan({ view: [0, 0, 900000, 10] })), /which piece of floor/)
  assert.match(checkPlan(plan({ view: [0, 0, 50000, 5000] })), /40 metres/)
  assert.match(checkPlan(plan({ rooms: [] })), /room/)
  assert.match(checkPlan(plan({ items: [{ id: 'a', kind: 'till' }] })), /on no level/)
  assert.match(checkPlan(plan({ items: [{ id: 'a', kind: 'till', level: 'ground' }] })), /no place/)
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
  const level = over => plan({ levels: [{ ...SAMPLE_PLAN.levels[0], ...over }] })
  assert.match(checkPlan(level({ high: 1e5 })), /high/)
  assert.match(checkPlan(level({ name: '' })), /name/)
  assert.match(checkPlan(level({ id: 'other' })), /level/)
  assert.match(checkPlan(plan({ looks: [{ name: 'A' }] })), /look at closer/)
  assert.match(checkPlan(plan({ spots: { wait: [1] } })), /stand/)
  assert.match(checkPlan(plan({ walls: [{ id: 'w', level: 'ground', line: [[0, 0], [1, 1]], z: 'high' }] })), /wall/)
  assert.match(checkPlan(plan({ rooms: [{ ...SAMPLE_PLAN.rooms[0], zones: [{}] }] })), /room/)
  // Only what a plan needs: the rest may be left out, and an odd kind is a plain box.
  const bare = { format: 2, levels: [{ id: 'g', name: 'G', up: 0, high: 3000 }], walls: [], view: [0, 0, 3000, 3000], rooms: [{ id: 'r', level: 'g', outline: [[0, 0], [3000, 0], [3000, 3000]], floor: 'constructor' }], items: [{ id: 'a', level: 'g', kind: 'constructor', at: [0, 0, 500, 500] }] }
  assert.equal(checkPlan(bare), null)
  assert.deepEqual([slotsOf(bare), placesOf(bare)], [[], []])
  makeCast(bare, makeWalk(bare)).tick(0.1)
})

test('the places that take a device are the screens in the picture', () => {
  const places = placesOf(SAMPLE_PLAN)
  assert.deepEqual(places.map(p => p.place).sort(), slotsOf(SAMPLE_PLAN).map(s => s.key).sort())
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

test('a menu screen hung somewhere leaves the others where they are seen, and changes places with one that hung there', () => {
  const at = { 'menu-screens:1': { id: 'a' }, 'menu-screens:2': { id: 'b' }, 'order-status': { id: 'n' }, 'till-1': { id: 't' } }
  const hung = (put, seen = at) => Object.fromEntries(hang(SAMPLE_PLAN, seen, put).map(l => [l.place, l.screen_id]))
  // One that hung nowhere: the one before it is out, and nobody else moves.
  assert.deepEqual(hung({ 'menu-screens:1': 'c' }), { 'menu-screens:1': 'c', 'menu-screens:2': 'b', 'menu-screens:3': null, 'order-status': 'n' })
  assert.deepEqual(hung({ 'menu-screens:1': 'b' }), { 'menu-screens:1': 'b', 'menu-screens:2': 'a', 'menu-screens:3': null, 'order-status': 'n' })
  assert.deepEqual(hung({ 'menu-screens:3': 'a' }), { 'menu-screens:1': null, 'menu-screens:2': 'b', 'menu-screens:3': 'a', 'order-status': 'n' })
  // A whole wall: each screen once, and only one pushed out has a place left to go to.
  assert.deepEqual(hung({ 'menu-screens:1': 'x', 'menu-screens:2': 'n' }), { 'menu-screens:1': 'x', 'menu-screens:2': 'n', 'menu-screens:3': null, 'order-status': 'a' })
  assert.deepEqual(hung({ 'menu-screens:1': 'b', 'menu-screens:2': 'a' }), { 'menu-screens:1': 'b', 'menu-screens:2': 'a', 'menu-screens:3': null, 'order-status': 'n' })
})

test('a wall hangs side by side where the row has room for it', () => {
  const wall = (cols, rows = 1) => ({ cols, rows, screens: Array.from({ length: cols }, (_, col) => ({ id: 's' + col, col })).reverse() })
  assert.deepEqual(wallAt(SAMPLE_PLAN, 'menu-screens:2', wall(3)), { 'menu-screens:1': 's0', 'menu-screens:2': 's1', 'menu-screens:3': 's2' })
  assert.deepEqual(wallAt(SAMPLE_PLAN, 'menu-screens:2', wall(2)), { 'menu-screens:2': 's0', 'menu-screens:3': 's1' })
  assert.deepEqual(wallAt(SAMPLE_PLAN, 'menu-screens:3', wall(2)), { 'menu-screens:2': 's0', 'menu-screens:3': 's1' })
  // A place on the wall with no screen yet, and one left from when it was wider.
  assert.deepEqual(wallAt(SAMPLE_PLAN, 'menu-screens:1', { cols: 2, rows: 1, screens: [{ id: 'b', col: 1 }, { id: 'old', col: 4 }] }), { 'menu-screens:2': 'b' })
  for (const [place, w] of [['menu-screens:1', wall(4)], ['menu-screens:1', wall(2, 2)], ['menu-screens:1', wall(1)], ['order-status', wall(2)], ['till-1', wall(2)], ['gone', wall(2)]]) assert.equal(wallAt(SAMPLE_PLAN, place, w), null, place)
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

test('a screen on an arm is thin: its face is by its middle, not at the front of the arm\'s reach', () => {
  const at = depth => slotsOf({ items: [{ id: 's', kind: 'screen', spot: [1000, 1000], size: [500, depth], z: [1500, 1900], faces: 'south' }] })[0].o[1]
  near(at(60), 1.036)
  near(at(320), 1.031)
})

test('every ready made plan is sound, has places for devices, and people can get about in it', () => {
  for (const plan of READY_PLANS) {
    assert.equal(checkPlan(plan), null, plan.name)
    assert.ok(placesOf(plan).length)
    const walk = makeWalk(plan)
    const { door, collect, wait } = plan.spots
    for (const to of [collect, ...wait]) for (const p of walk.path(door.map(v => v / 1000), to.map(v => v / 1000))) assert.ok(walk.isFree(...p), plan.name + ': never through a thing: ' + p)
  }
  assert.equal(new Set(READY_PLANS.map(p => p.name)).size, READY_PLANS.length)
})

test('tapped on its body, a two sided kiosk means the side seen from there; any other thing says nothing', () => {
  for (const faces of ['south', 'east', 40]) {
    const plan = { items: [{ id: 'k', kind: 'kiosk', level: 'g', spot: [3000, 3000], size: [450, 250], z: [0, 1750], faces, options: { sides: 2 } }, { id: 'one', kind: 'kiosk', level: 'g', spot: [5000, 3000], size: [450, 200], z: [0, 1750], faces }, { id: 'row', kind: 'menuScreens', level: 'g', spot: [3000, 100], size: [3000, 80], z: [2000, 2700], faces }] }
    const slots = slotsOf(plan)
    const { mid, n } = frameOf(plan.items[0])
    const from = (far, up) => [mid[0] + n[0] * far, mid[1] + n[1] * far, up]
    for (const up of [1.6, 14]) assert.deepEqual([sideSeen(slots, 'k', from(8, up)), sideSeen(slots, 'k', from(-8, up)), sideSeen(slots, 'k', from(0.05, up)), sideSeen(slots, 'k', from(-0.05, up))], ['k', 'k:back', 'k', 'k:back'], faces + ' from ' + up)
    assert.deepEqual([sideSeen(slots, 'one', from(-8, 2)), sideSeen(slots, 'row', from(8, 2)), sideSeen(slots, 'none', from(8, 2))], [null, null, null])
  }
})

test('a two sided kiosk is two kiosks: a place and a screen on each side, and the front keeps its link', () => {
  const one = { id: 'k', kind: 'kiosk', name: 'Kiosk', spot: [2000, 2000], size: [450, 200], z: [0, 1750], faces: 'south' }
  const two = { ...one, options: { sides: 2 } }
  assert.deepEqual(placesOf({ items: [one] }).map(p => p.place), ['k'])
  assert.deepEqual(placesOf({ items: [two] }).map(p => [p.place, p.name, p.takes]), [['k', 'Kiosk, front', 'kiosk'], ['k:back', 'Kiosk, back', 'kiosk']])
  const [front, back] = slotsOf({ items: [two] })
  assert.deepEqual([front, back].map(s => s.n.map(v => Math.round(v) + 0)), [[0, 1, 0], [0, -1, 0]])
  // Each starts at the left as someone in front of that side sees it.
  assert.ok(front.o[0] < 2 && front.u[0] > 0 && back.o[0] > 2 && back.u[0] < 0)
  assert.deepEqual(lostPlaces({ items: [two] }, [{ place: 'k', takes: 'kiosk' }]), [])
  assert.deepEqual(lostPlaces({ items: [one] }, [{ place: 'k:back', takes: 'kiosk' }]), ['k:back'])
  const sided = n => ({ ...SAMPLE_PLAN, items: [{ ...one, level: 'ground', options: { sides: n } }] })
  assert.equal(checkPlan(sided(2)), null)
  assert.match(checkPlan(sided(3)), /one side or two/)
})

test('stairs are in the way only where they stand, and flights that make no sense are refused', () => {
  const stairs = { id: 's', level: 'ground', kind: 'staircase', spot: [5000, 5000], size: [6000, 1000], z: [0, 4000], faces: 'south', options: { flights: [{ from: 0, to: 3000, steps: 12, up: [0, 2000] }], base: { spot: [3000, 5000], size: [2000, 1000] } } }
  assert.deepEqual(footprintOf(stairs).map(p => p.map(v => Math.round(v * 10) / 10)), [[2, 5.5], [4, 5.5], [4, 4.5], [2, 4.5]])
  const plan = o => ({ ...SAMPLE_PLAN, items: [{ ...stairs, options: o }] })
  assert.equal(checkPlan(plan(stairs.options)), null)
  assert.match(checkPlan(plan({ flights: [{ from: 0, to: 3000, steps: 1e9, up: [0, 2000] }] })), /flights/)
  assert.match(checkPlan(plan({ base: { spot: 1 } })), /flights/)
})

test('a guest stands where they ordered, and who works at a till a person takes steps aside', () => {
  const cast = makeCast(SAMPLE_PLAN, makeWalk(SAMPLE_PLAN))
  const until = (g, done) => { for (let i = 0; i < 400 && !done(g); i += 1) cast.tick(0.1) }
  const kiosk = SAMPLE_PLAN.items.find(i => i.kind === 'kiosk')
  cast.orders([])
  cast.orders([{ id: 'k', number: '7', counter: true, status: 'active', place: kiosk.id }, { id: 't', number: '8', counter: true, status: 'active', place: 'till-2' }])
  for (const [id, item, side, reach] of [['k', kiosk, 1, 0.5], ['t', SAMPLE_PLAN.items.find(i => i.id === 'till-2'), -1, 0.75]]) {
    const g = cast.guests.get(id)
    until(g, x => x.pause > 0)
    const { at } = standAt(item, side, reach)
    assert.ok(Math.hypot(g.pos[0] - at[0], g.pos[1] - at[1]) < 0.7, id + ' at ' + g.pos + ', not ' + at)
  }
  const staff = () => cast.people.filter(p => p.role === 'till').length
  const all = staff()
  cast.taken(['till-1'])
  assert.equal(staff(), all - 1)
  cast.taken([])
  assert.equal(staff(), all)
})

test('customers wait in line at a person\'s till; the first one served waits for their order, one who gives up leaves', () => {
  const cast = makeCast(SAMPLE_PLAN, makeWalk(SAMPLE_PLAN))
  const run = secs => { for (let i = 0; i < secs * 10; i += 1) cast.tick(0.1) }
  const who = id => cast.people.find(p => p.id === id)
  const line = [{ id: 'a', place: 'till-1' }, { id: 'b', place: 'till-1' }]
  cast.orders([]); cast.asking(line)
  run(20)
  const first = who('ask:a')
  const till = standAt(SAMPLE_PLAN.items.find(i => i.id === 'till-1'), -1, 0.75).at
  const far = p => Math.hypot(p.pos[0] - till[0], p.pos[1] - till[1])
  assert.ok(far(first) < 0.7 && far(who('ask:b')) > far(first))
  cast.orders([{ id: 'o', number: '9', counter: true, status: 'active', place: 'till-1', guest: 'a' }]); cast.asking(line.slice(1))
  assert.equal(who('o'), first, 'the same person')
  assert.equal(cast.people.filter(p => p.role === 'guest').length, 2)
  run(20)
  assert.ok(first.paid && far(who('ask:b')) < 0.7, 'the next one steps up')
  cast.asking([]); run(30)
  assert.equal(who('ask:b'), undefined)
  assert.equal(who('o'), first)
})

test('an order is right when the same dishes with the same choices are on it', () => {
  const mod = (option_id, label, prefix = null) => ({ group_id: 'g', group: 'Extras', option_id, label, prefix, price: 0, base: false, depth: 0 })
  const line = (item_id, name, qty = 1, modifiers = []) => ({ item_id, name, qty, modifiers, combo: null, status: 'sent' })
  const guest = (id, came_at, lines) => ({ id, device_id: 't', came_at, lines: lines.map(asked) })
  const burger = line('1', 'Burger', 2, [mod('x', 'Cheese'), mod('y', 'Onion', 'no')])
  assert.deepEqual(compared([asked(burger)], [asked({ ...burger, qty: 1 }), asked({ ...burger, qty: 1, modifiers: [...burger.modifiers].reverse() })]), { missing: [], extra: [] })
  assert.deepEqual(together([asked(line('2', 'Cola')), asked(line('1', 'Burger')), asked(line('2', 'Cola'))]).map(l => [l.name, l.qty]), [['Cola', 2], ['Burger', 1]])
  const wrong = compared([asked(burger)], [asked(line('1', 'Burger', 2)), asked(line('2', 'Cola'))])
  assert.match(wrong.missing[0], /^2 x Burger \(.*Cheese/)
  assert.deepEqual(wrong.extra, ['2 x Burger', 'Cola'])
  const check = (id, over = {}) => ({ id, mode: 'counter', opened_device_id: 't', put_at: '2026-01-01T12:05:00Z', cancelled: null, lines: [line('2', 'Cola')], ...over })
  const [a, b] = [guest('a', '2026-01-01T12:01:00Z', [line('2', 'Cola')]), guest('b', '2026-01-01T12:02:00Z', [line('2', 'Cola')])]
  const got = checks => served([b, a], checks).map(g => [g.id, g.served?.check_id ?? null])
  assert.deepEqual(got([check('1')]), [['a', '1'], ['b', null]], 'first come, first served')
  assert.deepEqual(got([check('1', { opened_device_id: 'other' }), check('2', { cancelled: {} }), check('3', { put_at: null })]), [['a', null], ['b', null]])
  assert.deepEqual(got([check('1', { put_at: '2026-01-01T12:00:30Z' })]), [['a', null], ['b', null]], 'put through before they came')
})

test('in a full restaurant nobody walks through a thing or stands in another, and everyone gets their food', () => {
  for (const plan of READY_PLANS.length ? [SAMPLE_PLAN, ...READY_PLANS] : [SAMPLE_PLAN]) {
    const walk = makeWalk(plan)
    const cast = makeCast(plan, walk)
    const places = plan.items.filter(i => ['till', 'kiosk'].includes(i.kind)).map(i => i.id)
    cast.orders([])
    let [list, made, close, seen] = [[], 0, 0, 0]
    for (let k = 0; k < 30 * 240; k += 1) {
      const t = k / 30
      if (t < 130 && k % 240 === 0) { list.push({ id: 'o' + made, number: String(made), counter: true, status: 'active', place: places[made % places.length], born: t }); made += 1 }
      list = list.map(o => (t - o.born > 60 ? { ...o, status: 'ready' } : o)).filter(o => t - o.born < 90)
      if (k % 90 === 0) cast.orders(list)
      cast.tick(1 / 30)
      // Whoever is on stairs or in a lift isn't on a floor: scene-levels.test.mjs has those.
      const here = cast.people.filter(p => !p.hidden && !p.ride)
      seen = Math.max(seen, here.length)
      for (const p of here) assert.ok(walk.isFree(...p.pos, p.level), plan.name + ': ' + p.id + ' in a thing at ' + p.pos)
      for (let i = 0; i < here.length; i += 1) for (let j = i + 1; j < here.length; j += 1) if (here[i].level === here[j].level && Math.hypot(here[i].pos[0] - here[j].pos[0], here[i].pos[1] - here[j].pos[1]) < 0.3) close += 1
    }
    assert.ok(seen > 9, 'a full restaurant: ' + seen)
    // Past each other in a narrow kitchen now and then, a second or two in four minutes.
    assert.ok(close < 150, plan.name + ': ' + close + ' times in one another')
    assert.equal(cast.people.filter(p => p.role === 'guest').length, 0, plan.name + ': still there')
  }
})

test('two who meet step round each other; one who is in the way of another\'s only path is passed', () => {
  const plan = { view: [0, 0, 10000, 3000], rooms: [{ id: 'r', outline: [[0, 0], [10000, 0], [10000, 3000], [0, 3000]] }], items: [], walls: [] }
  const walk = makeWalk(plan)
  const crowd = makeCrowd(walk)
  const person = (from, to) => ({ pos: from, look: [1, 0], path: to ? walk.path(from, to) : [], pace: 1.4, speed: 0, walked: 0 })
  const [a, b] = [person([1, 1.5], [9, 1.5]), person([9, 1.5], [1, 1.5])]
  let nearest = 9
  for (let i = 0; i < 300; i += 1) { crowd.step([a, b], 1 / 30); nearest = Math.min(nearest, Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1])) }
  assert.ok(nearest >= APART - 0.02, 'as near as ' + nearest)
  assert.ok(!a.path.length && !b.path.length && a.pos[0] > 8.7 && b.pos[0] < 1.3)
  assert.ok(a.walked > 7.5 && a.walked < 9, 'how far they walked: ' + a.walked)
  // A corridor as wide as one person, with someone standing in it.
  const thin = makeWalk({ ...plan, view: [0, 0, 6000, 700], rooms: [{ id: 'r', outline: [[0, 0], [6000, 0], [6000, 700], [0, 700]] }] })
  const c = { ...person([0.5, 0.3]), path: thin.path([0.5, 0.3], [5.5, 0.3]) }
  const tight = makeCrowd(thin)
  for (let i = 0; i < 600; i += 1) tight.step([c, person([3, 0.3])], 1 / 30)
  assert.ok(c.pos[0] > 5, 'stuck at ' + c.pos)
})

test('people look different, and each always the same', () => {
  const looks = Array.from({ length: 60 }, (_, i) => lookOf('order-' + i))
  assert.deepEqual(lookOf('order-7'), looks[7])
  for (const k of ['figure', 'top', 'legs', 'shoes', 'idles']) assert.ok(new Set(looks.map(l => l[k])).size >= 4, k)
  // Some wear glasses, a beard, a coat or a backpack: never most of them, a beard only men, a bag never over a coat.
  for (const k of ['glasses', 'beard', 'coat', 'pack']) { const n = looks.filter(l => l[k]).length; assert.ok(n >= 4 && n <= 30, k + ' ' + n) }
  assert.ok(looks.every(l => !(l.beard && l.woman) && !(l.coat && l.pack)))
  assert.equal(new Set(looks.map(l => l.woman)).size, 2)
})

const floorOf = plan => { const [x1, y1, x2, y2] = plan.view.map(v => v / 1000); return { box: [x1, y1, x2, y2], corners: [[x1, y1], [x2, y1], [x2, y2], [x1, y2]].flatMap(([x, y]) => [[x, y, 0], [x, y, 3]]) } }
const settle = cam => { for (let i = 0; i < 400; i += 1) cam.move(1 / 30); return cam }

test('from above: all of the floor to begin with; closer keeps what is pointed at where it is, and sliding what is held', () => {
  const cam = makeCamera(floorOf(SAMPLE_PLAN))
  cam.shape(1.6)
  const seen = p => { const { eye, axes: { forward, right, up }, tan } = cam.pose; const d = p.map((v, i) => v - eye[i]); const dot = a => a.reduce((s, v, i) => s + v * d[i], 0); return [dot(right) / dot(forward) / tan / 1.6, dot(up) / dot(forward) / tan] }
  for (const p of floorOf(SAMPLE_PLAN).corners) for (const v of seen(p)) assert.ok(Math.abs(v) <= 1, 'outside the picture: ' + v)
  const spot = cam.floorAt(0.4, -0.2)
  cam.closer(4, 0.4, -0.2); settle(cam)
  near(seen([...spot, 0])[0], 0.4, 0.01); near(seen([...spot, 0])[1], -0.2, 0.01)
  const held = cam.floorAt(0, 0)
  cam.slide([0, 0], [0.3, 0.1]); settle(cam)
  near(seen([...held, 0])[0], 0.3, 0.01); near(seen([...held, 0])[1], 0.1, 0.01)
  cam.turnBy(0, 9); settle(cam)
  near(cam.view.tilt, STEEPEST, 1e-2)
  cam.turnBy(0, -9); settle(cam)
  near(cam.view.tilt, FLATTEST, 1e-2)
  assert.ok(cam.pose.eye[2] > 0, 'never under the floor')
  // However far it is slid, the floor stays in reach.
  for (let i = 0; i < 40; i += 1) cam.slide([0, 0], [0.9, 0])
  settle(cam)
  assert.ok(Math.abs(cam.view.slide[0]) < 12 && Math.abs(cam.view.slide[1]) < 12)
  cam.reset(); settle(cam)
  near(cam.view.tilt, HOME.tilt, 1e-2); near(cam.view.near, 1, 1e-2)
  for (const p of floorOf(SAMPLE_PLAN).corners) for (const v of seen(p)) assert.ok(Math.abs(v) <= 1)
})

test('straight up and down: the same way looked, the floor still in the picture, and never under it', () => {
  const cam = makeCamera(floorOf(SAMPLE_PLAN))
  cam.shape(1.6)
  const rise = p => { const { eye, axes: { forward, up }, tan } = cam.pose; const dot = a => a.reduce((s, v, i) => s + v * (p[i] - eye[i]), 0); return dot(up) / dot(forward) / tan }
  const [x1, y1, x2, y2] = floorOf(SAMPLE_PLAN).box
  const middle = [(x1 + x2) / 2, (y1 + y2) / 2, 0]
  const from = cam.pose
  const moved = () => cam.pose.eye.map((v, i) => v - from.eye[i])
  cam.lift(1); settle(cam)
  near(moved()[0], 0, 1e-3); near(moved()[1], 0, 1e-3)
  assert.ok(moved()[2] > 0.5, 'a tap can be seen: ' + moved()[2])
  assert.deepEqual(cam.pose.axes, from.axes)
  cam.lift(-1); settle(cam)
  near(moved()[2], 0, 1e-2)
  // Held it goes on, and stops when it is let go.
  cam.go({ up: 1 }); for (let i = 0; i < 30; i += 1) assert.equal(cam.move(1 / 30), true)
  cam.go({ up: 0 }); settle(cam)
  const high = moved()[2]
  assert.ok(high > 3); settle(cam); near(moved()[2], high, 1e-6)
  // As far as it goes, either way, from any tilt and distance.
  for (const [closer, tilt] of [[1, 0], [1, 9], [1, -9], [6, 0], [6, -9]]) for (const way of [1, -1]) {
    cam.reset(); cam.turnBy(0, tilt); cam.closer(closer); cam.lift(way * 500); settle(cam)
    assert.ok(cam.pose.eye[2] > 0.2, 'over the floor: ' + cam.pose.eye[2])
    if (closer === 1) assert.ok(Math.abs(rise(middle)) < 1, 'the floor is in the picture: ' + rise(middle))
  }
  // Closer after going up: what is in the middle stays there.
  cam.reset(); cam.lift(3); settle(cam)
  const spot = cam.floorAt(0, 0)
  cam.closer(3); settle(cam)
  near(rise([...spot, 0]), 0, 0.02)
  cam.goTo(0, 0); assert.equal(cam.want.high, 0)
  cam.lift(2); cam.reset(); settle(cam)
  near(moved()[2], 0, 1e-2)
  cam.walkIn(true); settle(cam)
  const eyes = cam.pose.eye[2]
  cam.lift(1); settle(cam)
  near(cam.pose.eye[2] - eyes, 0.5, 1e-2)
})

test('inside: in at the door at the height of eyes, looking in; forward is where you look, and never far from the room', () => {
  const door = SAMPLE_PLAN.spots.door.slice(0, 2).map(v => v / 1000)
  const cam = makeCamera(floorOf(SAMPLE_PLAN), { at: door, up: 0 })
  cam.shape(1.6)
  cam.walkIn(true); settle(cam)
  const { eye, axes } = cam.pose
  near(eye[0], door[0], 0.02); near(eye[1], door[1], 0.02); near(eye[2], 1.62, 0.02)
  const [x1, y1, x2, y2] = floorOf(SAMPLE_PLAN).box
  assert.ok(axes.forward[0] * ((x1 + x2) / 2 - door[0]) + axes.forward[1] * ((y1 + y2) / 2 - door[1]) > 0, 'looks into the room')
  cam.go({ on: 1 }); for (let i = 0; i < 30; i += 1) cam.move(1 / 30)
  cam.go({ on: 0 }); settle(cam)
  const went = cam.pose.eye.map((v, i) => v - eye[i])
  near(Math.hypot(went[0], went[1]), 2.4, 0.15); near(went[2], 0, 0.01)
  assert.ok(went[0] * axes.forward[0] + went[1] * axes.forward[1] > 2)
  cam.go({ on: 1, fast: true }); for (let i = 0; i < 900; i += 1) cam.move(1 / 30)
  assert.ok(cam.pose.eye[1] > y1 - 6.1 && cam.pose.eye[1] < y2 + 6.1)
  cam.walkIn(false); settle(cam)
  near(cam.view.inside, 0); near(cam.view.tilt, HOME.tilt, 1e-2)
})
