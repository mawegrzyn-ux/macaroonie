// What floors and walls are made of (shared/scene/finishes.js): what can be saved, how it repeats, its colours and a wall's band.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BONDS, FRESH, IDEAS, MAX_LOOKS, SORTS, TILE_SIZES, colourIn, finishName, isDressed, isFinish, layersOf, lookIn, looksOn, repeatOf } from '../scene/finishes.js'
import { checkPlan } from '../scene/plan.js'
import { SAMPLE_PLAN } from '../scene/plans/sample.js'

const metro = FRESH.tiles('wall')
const with_ = change => { const p = structuredClone(SAMPLE_PLAN); change(p); return p }

test('every idea and every fresh sort can be saved and is named', () => {
  for (const { name, on, look } of IDEAS) { assert.ok(isFinish(look), name); assert.ok(SORTS[look.sort].on.includes(on), name); assert.ok(finishName(look).length > 3) }
  for (const [sort, { on }] of Object.entries(SORTS)) for (const where of on) assert.ok(isFinish(FRESH[sort](where)), sort)
  assert.equal(finishName(metro), 'Tiles, 15 x 7.5 cm')
  assert.equal(finishName('cream', { cream: 'Cream plaster' }), 'Cream plaster')
})

test('what can\'t be painted is refused', () => {
  const bad = [{ sort: 'fur', colour: 1 }, { sort: 'constructor', colour: 1 }, { ...metro, size: [150] }, { ...metro, size: [0, 75] }, { ...metro, size: [150, Infinity] }, { ...metro, joint: -1 }, { ...metro, bond: 'spiral' }, { ...metro, bond: 'check' }, { ...metro, bond: 'hex' },
    { ...metro, colour: 'red' }, { ...metro, colour: 'brand:__proto__' }, { ...metro, colour: 0x1000000 }, { ...metro, turn: 720 }, { sort: 'slats', wide: 27, gap: 0, colour: 1, back: 1 }, { sort: 'sheets', wide: 1220, strip: 30, stuff: 'gold', colour: 1 }, [metro], 7]
  for (const f of bad) assert.equal(isFinish(f), false, JSON.stringify(f))
  for (const w of [{ band: { from: 0, up: 0, finish: metro } }, { band: { from: 0, up: 1200 } }, { band: { from: 0, up: 1200, finish: { sort: 'x' } } }, { band: { from: 0, up: 1200, finish: metro, trim: 'gold' } }, { foot: 'toString' }]) assert.equal(isDressed(w), false, JSON.stringify(w))
  assert.ok(isDressed({ band: { from: 0, up: 1200, finish: metro, trim: 'wood' }, foot: 'none' }) && isDressed({}))
  assert.equal(checkPlan(with_(p => { p.walls[0].finish = metro; p.walls[0].band = { from: 0, up: 1200, finish: 'tile', trim: 'wood' }; p.rooms[0].floor = IDEAS.find(i => i.on === 'floor').look })), null)
  assert.match(checkPlan(with_(p => { p.walls[0].finish = { ...metro, joint: 99 } })), /wall/)
  assert.match(checkPlan(with_(p => { p.walls[0].band = { from: 5, up: 1 } })), /wall/)
  assert.match(checkPlan(with_(p => { p.rooms[0].floor = { sort: 'tiles' } })), /floor/)
  assert.match(checkPlan(with_(p => { p.rooms[0].zones[0].floor = 9 })), /floor/)
})

test('a plan has so many different finishes and no more; the same one twice is one', () => {
  const many = n => with_(p => { p.rooms[0].zones = Array.from({ length: n }, (_, i) => ({ ...p.rooms[0].zones[0], floor: { ...FRESH.tiles('floor'), colour: i } })) })
  assert.equal(looksOn(many(MAX_LOOKS)), MAX_LOOKS)
  assert.equal(checkPlan(many(MAX_LOOKS)), null)
  assert.match(checkPlan(many(MAX_LOOKS + 1)), /16 different/)
  assert.equal(looksOn(with_(p => { for (const w of p.walls) w.finish = { ...metro } })), 1)
})

test('one repeat is always whole tiles, and as many rows as its pattern needs', () => {
  for (const on of ['wall', 'floor']) for (const size of TILE_SIZES[on]) for (const { value: bond } of BONDS) {
    const look = { ...metro, size: bond === 'hex' ? [size[0]] : size, bond }
    const r = repeatOf(look)
    assert.ok(Number.isInteger(r.cols) && Number.isInteger(r.rows) && r.cols > 0 && r.rows > 0, bond + size)
    if (bond === 'brick' || bond === 'hex') assert.equal(r.rows % 2, 0)
    if (bond === 'third') assert.equal(r.rows % 3, 0)
    if (bond === 'check') assert.equal(r.rows % 2 + r.cols % 2, 0)
    if (bond === 'herringbone') assert.equal(r.cols % (2 * r.k), 0)
    if (!['hex', 'herringbone'].includes(bond)) { assert.equal(r.wide, r.cols * (size[0] + 2)); assert.equal(r.tall, r.rows * (size[1] + 2)) }
    assert.ok(r.wide >= 500 && r.wide <= 4900, `${bond} ${size}: ${r.wide}`)
  }
  // Tiny tiles are not thousands to a picture.
  const tiny = repeatOf({ ...metro, size: [20, 20] })
  assert.ok(tiny.cols * tiny.rows <= 1500)
})

test('a brand colour is whatever the group\'s is then', () => {
  assert.equal(colourIn('brand:primary', { primary: '#174f43' }), 0x174f43)
  assert.equal(colourIn('brand:primary', null), 0x630812)
  assert.equal(colourIn(0x123456, null), 0x123456)
  assert.deepEqual(lookIn({ ...metro, colour: 'brand:accent' }, { accent: '#010203' }).colour, 0x010203)
  assert.equal(lookIn('cream', {}), 'cream')
})

test('a band takes its piece of the wall, and each finish starts whole', () => {
  const band = { from: 0, up: 1200, finish: metro }
  assert.deepEqual(layersOf({ finish: 'cream', band }, 0, 3000).map(l => [l.low, l.high, l.from]), [[0, 1200, 0], [1200, 3000, 1200]])
  assert.deepEqual(layersOf({ finish: 'cream', band: { ...band, from: 900, up: 1500 } }, 0, 3000).map(l => [l.low, l.high]), [[0, 900], [900, 1500], [1500, 3000]])
  assert.deepEqual(layersOf({ finish: 'cream', band }, 2100, 3000).length, 1, 'over a door')
  assert.deepEqual(layersOf({ finish: 'cream', band }, 0, 1100).map(l => [l.low, l.high]), [[0, 1100]], 'a wall cut low')
  assert.equal(layersOf({ finish: 'glass', band }, 0, 3000).length, 1)
  assert.equal(layersOf({ finish: 'cream' }, 0, 3000).length, 1)
})
