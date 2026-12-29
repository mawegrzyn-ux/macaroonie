// A photo of a wall made into a piece that repeats, and what Pepper read in one
// made into a finish (shared/scene/photo.js, match.js; docs/RESTAURANT_SCENE.md 20).
import test from 'node:test'
import assert from 'node:assert/strict'
import { coloursOf, evenLight, flatten, isPiece, lighter, placeIn, repeating, shapeOf } from '../scene/photo.js'
import { finishFrom } from '../scene/match.js'
import { isFinish, repeatOf } from '../scene/finishes.js'

const near = (a, b, by, say) => assert.ok(Math.abs(a - b) <= by, `${say || ''} ${a} is not ${b} (within ${by})`)
const paint = (width, height, at) => {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data.set([...at(x, y), 255], (y * width + x) * 4)
  return { width, height, data }
}
const spot = (p, x, y) => [...p.data.slice((y * p.width + x) * 4, (y * p.width + x) * 4 + 3)]

/** Where a wall's corners are in a picture taken from somewhere: `wide` by 1 metre, turned and tipped, `away` metres off. */
function seen(wide, turn, tip, away, [w, h], lens = 0.85) {
  const f = Math.max(w, h) * lens
  return [[-wide / 2, -0.5], [wide / 2, -0.5], [wide / 2, 0.5], [-wide / 2, 0.5]].map(([x, y]) => {
    const [x1, z1] = [x * Math.cos(turn), x * Math.sin(turn)]
    const [y2, z2] = [y * Math.cos(tip) - z1 * Math.sin(tip), y * Math.sin(tip) + z1 * Math.cos(tip)]
    return [w / 2 + f * x1 / (z2 + away), h / 2 + f * y2 / (z2 + away)]
  })
}

test('four corners are a piece only when they go round it', () => {
  assert.ok(isPiece([[0, 0], [100, 10], [110, 90], [5, 100]]))
  assert.ok(!isPiece([[0, 0], [100, 100], [100, 0], [0, 100]]), 'crossed')
  assert.ok(!isPiece([[100, 0], [0, 0], [0, 100], [100, 100]]), 'mirrored')
  assert.ok(!isPiece([[0, 0], [100, 0], [20, 20], [0, 100]]), 'a corner pushed in')
  assert.ok(!isPiece([[0, 0], [3, 0], [3, 100], [0, 100]]), 'too thin')
})

test('its shape is told from how it is seen', () => {
  const size = [1600, 1200]
  near(shapeOf([[100, 100], [500, 100], [500, 300], [100, 300]], size), 2, 0.001, 'straight on')
  for (const [wide, turn, tip] of [[1.5, 0.5, 0.2], [0.7, -0.6, 0.3], [2, 0.3, -0.4], [1, 0.6, 0]]) near(shapeOf(seen(wide, turn, tip, 3, size), size) / wide, 1, 0.03, `${wide} wide, turned ${turn}, tipped ${tip}`)
})

test('a piece seen at a slant is laid flat', () => {
  const corners = [[20, 30], [180, 10], [170, 150], [30, 120]]
  const at = placeIn(corners)
  for (const [i, [u, v]] of [[0, 0], [1, 0], [1, 1], [0, 1]].entries()) at(u, v).forEach((n, k) => near(n, corners[i][k], 1e-6))
  // Four fields of colour, drawn as the slant has them.
  const back = (() => { // the photo's spots in the piece, by looking
    const grid = []
    for (let i = 0; i <= 200; i += 1) for (let j = 0; j <= 200; j += 1) grid.push([at(i / 200, j / 200), i / 200, j / 200])
    const map = new Map()
    for (const [[x, y], u, v] of grid) map.set(`${Math.floor(x)},${Math.floor(y)}`, [u, v])
    return map
  })()
  const photo = paint(200, 160, (x, y) => { const p = back.get(`${x},${y}`); return p ? [p[0] < 0.5 ? 200 : 40, p[1] < 0.5 ? 200 : 40, 90] : [0, 0, 0] })
  const flat = flatten(photo, corners, 64, 64)
  for (const [x, y, c] of [[16, 16, [200, 200, 90]], [48, 16, [40, 200, 90]], [16, 48, [200, 40, 90]], [48, 48, [40, 40, 90]]]) spot(flat, x, y).forEach((v, k) => near(v, c[k], 12, `${x},${y}`))
})

test('light that falls off to one side is evened', () => {
  const lit = paint(120, 80, x => [80 + x, 60 + x * 0.75, 50 + x * 0.6])
  const even = evenLight(lit)
  near(spot(even, 6, 40)[0], spot(even, 113, 40)[0], 8, 'the two ends')
  const plain = paint(60, 60, () => [120, 130, 140])
  assert.deepEqual(spot(evenLight(plain), 5, 5), [120, 130, 140], 'nothing to even: left alone')
  assert.equal(lighter(plain, 1), plain)
  const [low, high] = [spot(plain, 5, 5), spot(lighter(plain, 1.4), 5, 5)]
  assert.ok(high.every((v, k) => v > low[k] + 10) && high[0] < high[1] && lighter(plain, 1.4).data[3] === 255)
  assert.deepEqual(spot(lighter(paint(2, 2, () => [0, 255, 0]), 1.9), 0, 0), [0, 255, 0])
})

test('a piece meets itself where it repeats', () => {
  const photo = paint(240, 200, (x, y) => [120 + 40 * Math.sin(x / 17) + 25 * Math.cos(y / 11), 110 + 30 * Math.sin((x + y) / 23), 100 + 30 * Math.cos((x - y) / 19)])
  const corners = [[10, 10], [230, 10], [230, 190], [10, 190]]
  const step = p => { // how much the edges differ, against how much two spots beside each other do
    const off = (a, b) => a.reduce((n, v, k) => n + Math.abs(v - b[k]), 0)
    let [edge, inside] = [0, 0]
    for (let y = 0; y < p.height; y += 1) { edge += off(spot(p, 0, y), spot(p, p.width - 1, y)); inside += off(spot(p, 40, y), spot(p, 41, y)) }
    let [low, mid] = [0, 0]
    for (let x = 0; x < p.width; x += 1) { low += off(spot(p, x, 0), spot(p, x, p.height - 1)); mid += off(spot(p, x, 40), spot(p, x, 41)) }
    return [edge / (inside + p.height), low / (mid + p.width)]
  }
  for (const whole of [true, false]) {
    const { picture, part } = repeating(photo, corners, 110, 90, whole)
    step(picture).forEach(s => assert.ok(s < 2.5, `whole ${whole}: ${s}`))
    assert.deepEqual(part.map(v => v === 1), [whole, whole], 'part of a surface loses what is faded')
    near(picture.width, 110 * part[0], 0.001); near(picture.height, 90 * part[1], 0.001)
  }
})

test('its colours, the most of it first', () => {
  const p = paint(100, 100, (x, y) => (x % 25 < 2 || y % 25 < 2 ? [90, 90, 90] : (x + y) % 2 ? [228, 220, 200] : [232, 224, 206]))
  const [tile, joint, ...rest] = coloursOf(p)
  assert.equal(rest.length, 0)
  assert.match(tile.colour, /^#e[4-8]d[c-f]c[8-f]$|^#e[4-8]e0c[8-f]$/); assert.equal(joint.colour, '#5a5a5a')
  near(tile.share + joint.share, 1, 0.01); assert.ok(tile.share > 0.75)
  assert.equal(coloursOf(paint(10, 10, () => [1, 2, 3])).length, 1)
})

// ── Matched ──────────────────────────────────────────────────────

const read = more => ({ sort: 'tiles', pattern: '', along: 0, up: 0, one_wide_mm: 0, one_high_mm: 0, joint_mm: 0, colour: 'A', second_colour: '', joint_colour: '', shine: 'gloss', wood: '', painted: false, steel: false, stone: '', fits: 'good', what: '', differs: '', ...more })
const piece = { wide: 612, tall: 312, on: 'wall', colours: ['#e4dccb', '#8a857c', '#26262a'] }

test('tiles by how many lie in what was measured, as they are sold when that near', () => {
  const f = finishFrom(read({ pattern: 'brick', along: 4, up: 4, joint_mm: 3, joint_colour: 'B' }), piece)
  assert.deepEqual(f, { sort: 'tiles', size: [150, 75], joint: 3, bond: 'brick', colour: 0xe4dccb, grout: 0x8a857c, shine: 'gloss' })
  assert.deepEqual(finishFrom(read({ pattern: 'stack', along: 2, up: 1, joint_mm: 2 }), { ...piece, wide: 760, tall: 262 }).size, [378, 260], 'an odd size stays as measured')
  const check = finishFrom(read({ pattern: 'check', along: 2, up: 2, second_colour: 'C' }), { ...piece, wide: 600, tall: 600, on: 'floor' })
  assert.deepEqual([check.bond, check.second, check.size], ['check', 0x26262a, [300, 300]])
  assert.equal(finishFrom(read({ pattern: 'hex', along: 10, joint_mm: 2 }), { ...piece, wide: 620 }).size[0], 60)
  const bones = finishFrom(read({ pattern: 'herringbone', one_wide_mm: 90, one_high_mm: 610, wood: 'oak' }), { ...piece, on: 'floor' })
  assert.deepEqual([bones.bond, bones.of, bones.size[0] > bones.size[1] * 2], ['herringbone', 'oak', true])
})

test('boards, slats, sheets, bricks, paint and stone', () => {
  const as = (more, on = 'wall', p = {}) => finishFrom(read(more), { ...piece, on, ...p })
  assert.deepEqual(as({ sort: 'boards', along: 6, painted: true }, 'wall', { wide: 600 }), { sort: 'boards', wide: 100, colour: 0xe4dccb, painted: true })
  assert.deepEqual(as({ sort: 'boards', up: 3, wood: 'walnut' }, 'floor', { tall: 420 }), { sort: 'boards', wide: 140, colour: 0xe4dccb, of: 'walnut' })
  assert.deepEqual(as({ sort: 'slats', along: 12, joint_mm: 15, second_colour: 'C' }, 'wall', { wide: 600 }), { sort: 'slats', wide: 35, gap: 15, colour: 0xe4dccb, back: 0x26262a })
  assert.equal(as({ sort: 'sheets', along: 1, steel: true }, 'wall', { wide: 1200 }).stuff, 'steel')
  assert.equal(as({ sort: 'bricks', along: 2.8, up: 4, joint_mm: 10, joint_colour: 'B' }).sort, 'bricks')
  assert.deepEqual(as({ sort: 'paint', colour: 'C' }), { sort: 'paint', colour: 0x26262a })
  assert.deepEqual(as({ sort: 'stone', stone: 'terrazzo' }, 'floor'), { sort: 'stuff', of: 'terrazzo' })
  assert.deepEqual(as({ sort: 'stone', stone: 'concrete' }), { sort: 'stuff', of: 'concrete', colour: 0xe4dccb })
  for (const [more, on] of [[{ sort: 'other' }, 'wall'], [{ sort: 'stone', stone: 'carpet' }, 'wall'], [{ sort: 'stone' }, 'floor'], [{ sort: 'slats', along: 4 }, 'floor'], [{ sort: 'paint' }, 'floor'], [{ sort: 'bricks', along: 3, up: 4 }, 'floor']]) assert.equal(as(more, on), null, more.sort + ' on a ' + on)
})

test('whatever the model says, what comes out can be painted', () => {
  const odd = [-1, 0, 0.001, 1e9, NaN, Infinity, 'three', null, undefined, {}]
  let made = 0
  for (const sort of ['tiles', 'bricks', 'boards', 'slats', 'sheets', 'paint', 'stone', 'other', 'moon', undefined]) for (const pattern of ['brick', 'hex', 'herringbone', 'check', 'spiral', null]) for (const n of odd) for (const on of ['wall', 'floor']) {
    const f = finishFrom({ sort, pattern, along: n, up: n, one_wide_mm: n, one_high_mm: n, joint_mm: n, colour: n, second_colour: 'Z', joint_colour: 'brand:primary', shine: n, wood: n, stone: n }, { wide: 500, tall: 500, on, colours: ['red', '#12345'] })
    if (!f) continue
    made += 1
    assert.ok(isFinish(f), JSON.stringify(f))
    const r = repeatOf(f)
    assert.ok(r.wide > 0 && r.tall > 0)
  }
  assert.ok(made > 300, String(made))
})

test('a photo may lie on a floor as well, small, with a shine of its own', () => {
  const image = '/uploads/a/b.jpg'
  assert.ok(isFinish({ sort: 'picture', image, wide: 60, shine: 'gloss', relief: true, turn: 45 }))
  assert.ok(!isFinish({ sort: 'picture', image, wide: 10 }))
  assert.ok(!isFinish({ sort: 'picture', image, wide: 600, shine: 'wet' }))
  assert.ok(!isFinish({ sort: 'picture', image, wide: 600, relief: 3 }))
})
