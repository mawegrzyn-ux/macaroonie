// Things made of simple shapes (shared/scene/made.js, docs/RESTAURANT_SCENE.md
// 21): what a model answers is made drawable and as large as the real thing, what
// can't be drawn is refused, and a plan holds one, copies it and stretches it as any other.
import test from 'node:test'
import assert from 'node:assert/strict'
import { MADE_OF, MAX_DETAIL, MAX_LABELS, MAX_SHAPES, MAX_SOLIDS, PLAN_SHAPES, amended, asSaid, boundsOf, detailOf, isMade, madeFrom, madeThing, onLegs, solidsIn, tooMuchMade } from '../scene/made.js'
import { isOwnPicture, isOwnThing, ownThing } from '../scene/own.js'
import { addThing, colourPart, copyOf, emptyRoom, find, sizeTo } from '../scene/edit.js'
import { checkPlan } from '../scene/plan.js'
import { partsOf } from '../scene/seats.js'
import { standsOn, thingOf } from '../scene/things.js'

const full = o => ({ what: 'x', kind: 'box', part: 0, at: [0, 0, 0], size: [100, 100, 100], turn: [], edge: 0, top: 1, points: [], mirror: false, copies: 1, step: [], ...o })
const PARTS = [{ name: 'Body', of: 'paint', colour: '#c02020' }, { name: 'Top', of: 'marble', colour: '#ffffff' }, { name: 'Legs', of: 'wood', colour: '#8a5a33' }]
const table = { parts: PARTS, shapes: [
  full({ part: 1, at: [0, 740, 0], size: [1200, 20, 700] }),
  full({ kind: 'round', part: 2, at: [550, 365, 300], size: [50, 730, 50], top: 1.4, mirror: true, copies: 2, step: [0, 0, -600] }),
] }
const near = (a, b, by = 1.5) => a.every((v, i) => Math.abs(v - b[i]) <= by)

test('an answer becomes a thing exactly as large as the real one, its foot at 0', () => {
  const m = madeFrom(table, [1400, 760, 800])
  assert.ok(isMade(m))
  const [lo, hi] = boundsOf(m)
  assert.ok(near(lo, [-700, 0, -400]) && near(hi, [700, 760, 400]), JSON.stringify([lo, hi]))
  assert.equal(solidsIn(m).length, 5, 'a top and four legs, from two shapes')
  assert.deepEqual(m.parts, [{ name: 'Body', of: 'paint', colour: 0xc02020 }, { name: 'Top', of: 'marble' }, { name: 'Legs', of: 'wood', colour: 0x8a5a33 }])
  assert.deepEqual(Object.keys(m.shapes[0]).sort(), ['at', 'kind', 'part', 'size'], 'empty fields are left out')
})

test('sizes go the right way through a turn', () => {
  // A tube laid along x: made twice as wide it gets twice as long, not thicker.
  const m = madeFrom({ parts: PARTS, shapes: [full({ kind: 'round', at: [0, 25, 0], size: [50, 400, 50], turn: [0, 0, 90] })] }, [800, 50, 50])
  assert.ok(near(m.shapes[0].size, [50, 800, 50]), JSON.stringify(m.shapes[0].size))
  const bowl = madeFrom({ parts: PARTS, shapes: [full({ kind: 'turned', at: [0, 100, 0], size: [0, 0, 0], points: [[30, 0], [100, 60], [90, 60], [25, 8]] })] }, [400, 120, 400])
  assert.ok(near(boundsOf(bowl)[1], [200, 120, 200]))
  const tap = madeFrom({ parts: PARTS, shapes: [full({ kind: 'pipe', size: [20, 0, 0], points: [[0, 0, 0], [0, 200, 0], [0, 200, 100]] })] }, [20, 220, 120])
  assert.ok(near(boundsOf(tap)[1], [10, 220, 60], 4), JSON.stringify(boundsOf(tap)))
})

test('a board cut to an outline and a box that narrows reach as far as they are drawn', () => {
  const back = madeFrom({ parts: PARTS, shapes: [full({ kind: 'cut', at: [0, 0, 0], size: [0, 0, 20], points: [[-100, 0], [100, 0], [60, 200], [0, 260], [-60, 200]] })] }, [400, 520, 30])
  assert.ok(near(boundsOf(back)[0], [-200, 0, -15]) && near(boundsOf(back)[1], [200, 520, 15]))
  // Laid flat it becomes a seat: what was up goes to the back.
  const seat = madeFrom({ parts: PARTS, shapes: [full({ kind: 'cut', at: [0, 10, 100], size: [0, 0, 20], turn: [-90, 0, 0], points: [[-100, 0], [100, 0], [60, 200], [-60, 200]] })] }, [400, 20, 300])
  assert.ok(near(boundsOf(seat)[1], [200, 20, 150]) && near(seat.shapes[0].points[2], [120, 300]), JSON.stringify(seat.shapes))
  const cone = madeFrom({ parts: PARTS, shapes: [full({ top: 2 })] }, [400, 100, 400])
  assert.ok(near(cone.shapes[0].size, [200, 100, 200]), 'its top is what reaches furthest')
  assert.equal(detailOf(back), 20)
})

test('the other side of a shape is its mirror image, also when it is a board of its own shape turned on its edge', () => {
  // A chair's back post seen from the side: upright, its top leaning back. Both posts stand at the back.
  const post = madeFrom({ parts: PARTS, shapes: [
    full({ at: [0, 450, 0], size: [430, 20, 540] }),
    full({ kind: 'cut', at: [195, 0, -200], size: [0, 0, 40], turn: [0, -90, 0], points: [[-30, 0], [10, 0], [10, 450], [-30, 960], [-70, 960], [-30, 450]], mirror: true }),
  ] }, [430, 960, 540])
  const seen = solidsIn(post).filter(s => s.kind === 'cut').map(s => boundsOf({ ...post, shapes: [{ ...s, mirror: undefined }] }))
  assert.equal(seen.length, 2)
  const [[a, b], [c, d]] = seen
  assert.ok(near([c[0], c[1], c[2]], [-b[0], a[1], a[2]]) && near([d[0], d[1], d[2]], [-a[0], b[1], b[2]]), JSON.stringify(seen))
  assert.ok(b[2] < 0, 'at the back')
})

test('nonsense in an answer is left out; nothing left is no thing', () => {
  const size = [500, 500, 500]
  const m = madeFrom({ parts: [{ name: '', of: 'gold', colour: 'red' }], shapes: [
    full({}), full({ kind: 'sphere' }), full({ at: [NaN, 0, 0] }), full({ kind: 'pipe', points: [[0, 0, 0]] }), full({ kind: 'turned', points: [] }),
    full({ part: 7, at: [0, 200, 0] }), full({ size: [-80, 80, 80], at: [200, 0, 0] }), full({ copies: 9000, step: [0, 10, 0] }), null,
  ] }, size)
  assert.ok(isMade(m))
  assert.deepEqual([m.parts, m.shapes.length], [[{ name: 'Part 1', of: 'paint', colour: 0xb9bcc0 }], 4])
  assert.equal(m.shapes[1].part, 0, 'a part there isn\'t is the first')
  assert.equal(m.shapes[3].copies, 100)
  for (const bad of [null, {}, { parts: PARTS, shapes: [] }, { parts: [], shapes: [full({})] }, { parts: PARTS, shapes: [full({ kind: 'pipe' })] }]) assert.equal(madeFrom(bad, size), null)
})

test('more than one thing may be is cut from its end', () => {
  const m = madeFrom({ parts: PARTS, shapes: Array.from({ length: 200 }, (_, i) => full({ kind: 'ball', at: [i * 10, 0, 0], copies: 5, step: [0, 200, 0] })) }, [500, 500, 500])
  assert.ok(isMade(m) && m.shapes.length <= MAX_SHAPES && detailOf(m) <= MAX_DETAIL)
})

test('only what can be drawn passes', () => {
  const good = madeFrom(table, [1400, 760, 800])
  assert.ok(isMade(JSON.parse(JSON.stringify(good))))
  const shape = o => ({ ...good, shapes: [{ kind: 'box', part: 0, at: [0, 0, 0], size: [10, 10, 10], ...o }] })
  assert.ok(isMade(shape({})))
  for (const o of [{ kind: 'constructor' }, { part: 3 }, { part: -1 }, { at: [0, 0] }, { at: [0, 0, '1'] }, { size: [0, 1, 1] }, { size: [1, 1, 1e9] }, { turn: [0, 0, 720] }, { copies: 0 }, { copies: 101 }, { copies: 2.5 }, { mirror: false }, { points: [[0, 0]] }, { edge: -1 }]) assert.equal(isMade(shape(o)), false, JSON.stringify(o))
  assert.equal(isMade({ ...good, parts: [{ name: 'A', of: 'toString', colour: 1 }] }), false)
  assert.equal(isMade({ ...good, parts: [{ name: 'A', of: 'marble', colour: 1 }] }), false, 'marble has the colour it has')
  assert.equal(isMade({ ...good, on: 'roof' }), false)
  assert.equal(isMade({ ...good, size: [0, 1, 1] }), false)
})

test('one goes on a plan, is copied, stretched and coloured as any other, and the plan passes', () => {
  const made = madeFrom(table, [1400, 760, 800])
  const thing = madeThing('Corner table', made)
  assert.ok(isOwnThing((({ key, name, ...rest }) => rest)(thing)))
  let { plan, id } = addThing(emptyRoom({ wide: 9000, deep: 7000 }), thing, [4500, 3500])
  assert.equal(checkPlan(plan), null)
  assert.deepEqual([find(plan, id).kind, find(plan, id).size, find(plan, id).z], ['made', [1400, 800], [0, 760]])
  assert.match(find(plan, id).name, /^Corner table/)
  assert.deepEqual(partsOf(find(plan, id)), { p0: ['Body'], p1: ['Top'], p2: ['Legs', 'wood'] })
  plan = colourPart(sizeTo(plan, id, { wide: 2000 }), id, 'p0', 0x112233)
  const two = copyOf(plan, id)
  assert.equal(checkPlan(two.plan), null)
  assert.deepEqual([find(two.plan, two.id).size, find(two.plan, two.id).options.look], [[2000, 800], { p0: 0x112233 }])
  assert.match(checkPlan({ ...plan, items: plan.items.map(i => ({ ...i, options: {} })) }), /shapes that can't be drawn/)
})

test('it stands, hangs or lies where it is said to', () => {
  const at = on => madeThing('x', madeFrom(table, [600, 400, 100], on))
  assert.deepEqual(['floor', 'top', 'wall', 'ceiling'].map(on => [at(on).on ?? null, at(on).solid ?? true]), [[null, true], ['top', false], ['wall', false], ['ceiling', false]])
  assert.equal(madeThing('rug', madeFrom(table, [2000, 12, 1500])).solid, false, 'a rug is walked on')
  const room = emptyRoom({ wide: 9000, deep: 7000 })
  const lamp = addThing(room, at('ceiling'), [4000, 3000])
  assert.equal(find(lamp.plan, lamp.id).z[1], room.levels[0].high, 'right under its own ceiling')
  assert.equal(standsOn(find(lamp.plan, lamp.id)), 'ceiling')
  assert.equal(thingOf({ kind: 'made' }), undefined, 'one without its shapes is nothing known')
})

test('legs lay no dark under all of it; a solid one does', () => {
  assert.equal(onLegs(madeFrom(table, [1400, 760, 800])), true)
  assert.equal(onLegs(madeFrom({ parts: PARTS, shapes: [full({})] }, [600, 900, 600])), false)
})

test('a frame, a tray, a bent sheet, a label and rows reach as far as they are drawn', () => {
  const one = (o, size) => { const m = madeFrom({ parts: PARTS, shapes: [full(o)] }, size); assert.ok(isMade(m), JSON.stringify(o)); return m }
  const frame = one({ kind: 'frame', size: [600, 1800, 40], wall: 50 }, [600, 1800, 40])
  assert.deepEqual([solidsIn(frame).length, frame.shapes[0].wall], [4, 50])
  assert.ok(near(boundsOf(frame)[1], [300, 1800, 20]))
  // Turned a quarter it opens to the front: its floor is at the back.
  const tray = one({ kind: 'tray', size: [600, 400, 900], wall: 20, turn: [90, 0, 0] }, [600, 900, 400])
  const floor = solidsIn(tray)[0]
  assert.ok(near(boundsOf(tray)[0], [-300, 0, -200]) && near(floor.at, [0, 450, -190]), JSON.stringify(floor))
  const hood = one({ kind: 'bent', size: [1000, 0, 4], points: [[-300, 0], [-300, 300], [300, 0]], edge: 60 }, [1000, 400, 700])
  assert.ok(near(boundsOf(hood)[1], [500, 400, 350]) && near(boundsOf(hood)[0], [-500, 0, -350]))
  const knobs = one({ kind: 'round', size: [30, 20, 30], copies: 4, step: [100, 0, 0], rows: 3, apart: [0, 0, 100] }, [330, 20, 230])
  assert.equal(solidsIn(knobs).length, 12)
  const sign = one({ kind: 'label', size: [200, 60, 0], text: '  Soup \u00a9<b> of the day, every day ', mirror: true }, [200, 60, 1])
  assert.deepEqual([sign.shapes[0].text, sign.shapes[0].mirror], ['Soup b of the day, every', undefined], 'plain letters only, and never the wrong way round')
})

test('walls thicker than the thing, too many labels and too many boards are put right or left out', () => {
  const m = madeFrom({ parts: PARTS, shapes: [full({ kind: 'tray', size: [100, 30, 100], wall: 90 }), full({ kind: 'frame', wall: 0 }), full({ kind: 'label', text: '<>' }), ...Array.from({ length: 9 }, (_, i) => full({ kind: 'label', at: [0, i * 10, 0], text: 'No ' + i }))] }, [20, 900, 500])
  assert.ok(isMade(m))
  assert.deepEqual([m.shapes.length, m.shapes.filter(s => s.kind === 'label').length], [2 + MAX_LABELS, MAX_LABELS])
  const grid = madeFrom({ parts: PARTS, shapes: [full({}), full({ kind: 'frame', wall: 5, copies: 100, step: [200, 0, 0], rows: 2, apart: [0, 200, 0] })] }, [500, 500, 500])
  assert.equal(grid.shapes.length, 1, 'more than ' + MAX_SOLIDS + ' boards is left out')
  const shape = o => ({ ...grid, shapes: [{ kind: 'box', part: 0, at: [0, 0, 0], size: [100, 100, 100], ...o }] })
  for (const o of [{ text: 'x' }, { wall: 5 }, { kind: 'frame' }, { kind: 'frame', wall: 50 }, { kind: 'label' }, { kind: 'label', text: '<b>' }, { kind: 'label', text: 'x'.repeat(25) }, { kind: 'bent', points: [[0, 0], [0, 0]] }, { rows: 0 }, { apart: [1, 2] }]) assert.equal(isMade(shape(o)), false, JSON.stringify(o))
})

test('what is changed on one: a shape in the place of another, a new one, one gone; the rest as it was', () => {
  const was = madeFrom(table, [1400, 760, 800])
  const said = asSaid(was)
  assert.deepEqual([said.parts[0].colour, said.shapes.map(s => s.n)], ['#c02020', [0, 1]])
  const thin = amended(was, { parts: [], shapes: [{ ...full(said.shapes[1]), n: 1, size: [30, 740, 30], top: 1 }] }, was.size)
  assert.ok(near(thin.shapes[0].size, was.shapes[0].size) && near(thin.shapes[1].size, [30, 740, 30], 3), JSON.stringify(thin.shapes))
  const more = amended(was, { parts: [...PARTS, { name: 'Knob', of: 'metal', colour: '#111111' }], shapes: [{ ...full({ kind: 'ball', part: 3, at: [0, 700, 380], size: [30, 30, 30] }), n: -1 }], drop: [0] }, was.size)
  assert.deepEqual([more.parts.length, more.shapes.map(s => s.kind)], [4, ['round', 'ball']])
  assert.equal(amended(was, { parts: [], shapes: [], drop: [] }, was.size), null, 'nothing changed')
  assert.equal(amended(was, { shapes: [{ ...full({ kind: 'sphere' }), n: 0 }], drop: [] }, was.size), null, 'one that can\'t be drawn leaves what was there')
  assert.equal(amended(was, { drop: [0, 1] }, was.size), null, 'nothing left')
  assert.equal(amended(madeFrom(table, [1400, 760, 800], 'wall'), { drop: [1] }, was.size).on, 'wall')
})

test('a plan holds only so much of them', () => {
  const made = madeFrom({ parts: PARTS, shapes: Array.from({ length: 60 }, (_, i) => full({ at: [i * 10, 0, 0] })) }, [600, 600, 600])
  const items = n => Array.from({ length: n }, () => ({ kind: 'made', options: { made } }))
  assert.equal(tooMuchMade(items(PLAN_SHAPES / 60)), null)
  assert.match(tooMuchMade(items(PLAN_SHAPES / 60 + 1)), /too much detail/)
})

test('what the group\'s list keeps', () => {
  const { key, name, ...thing } = madeThing('Box', madeFrom({ parts: PARTS, shapes: [full({})] }, [600, 900, 600]))
  for (const bad of [null, [], { ...thing, kind: 'till' }, { ...thing, more: 1 }, { ...thing, size: [600.5, 600] }, { ...thing, z: [900, 0] }, { ...thing, solid: true }, { ...thing, on: 'floor' }, { ...thing, options: { made: thing.options.made, image: 'https://x' } }, { ...thing, options: {} }]) assert.equal(isOwnThing(bad), false, JSON.stringify(bad)?.slice(0, 80))
  assert.ok(isOwnPicture('data:image/webp;base64,UklGRg=='))
  for (const bad of ['https://example.com/a.png', 'data:image/svg+xml;base64,PHN2Zz4=', 'data:image/webp;base64,UklG"); x', 'data:image/webp;base64,' + 'A'.repeat(60000), 5]) assert.equal(isOwnPicture(bad), false)
  assert.deepEqual(Object.keys(ownThing({ id: '1', name: 'Box', thing, picture: null })).slice(-3), ['key', 'name', 'picture'])
  assert.ok(Object.values(MADE_OF).every(m => m.name && m.about))
})
