// What the cooks of the restaurant scene do with their hands (shared/scene/chores.js,
// docs/RESTAURANT_SCENE.md 32): every tool ends a visit where it began, hands stay
// where an arm can reach, and what someone carries is in one place at a time.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addTools, EDGE, handled, LETS, momentOf, REACH, roundsOf, secsOf, stationOf, tapping, toolsOf, trayAt, TURNS } from '../scene/chores.js'
import { oneLevel } from '../scene/levels.js'
import { cookAt, makeCast } from '../scene/people.js'
import { checkPlan } from '../scene/plan.js'
import { READY_PLANS } from '../scene/plans/index.js'
import { SAMPLE_PLAN } from '../scene/plans/sample.js'
import { makeWalk } from '../scene/walk.js'

const thing = (id, kind, x, more = {}) => ({ id, kind, name: id, z: [0, 900], at: [x, 200, x + 1200, 1000], faces: 'south', ...more })
const KITCHEN = [
  thing('fryer', 'fryer', 400), thing('bin', 'fryBin', 1700), thing('wok', 'wokCooker', 3000), thing('hob', 'gasHob', 4300), thing('grill', 'chargrill', 5600),
  thing('bench', 'plainBench', 6900), thing('pass', 'drawerBench', 8200), thing('sink', 'sinkTable', 9500), thing('basin', 'handBasin', 10800),
  thing('under', 'plainBench', 12100), thing('kebab', 'kebabGrill', 12400, { at: [12400, 300, 12900, 800], z: [900, 1650] }), thing('fridge', 'fridge', 13400, { z: [0, 2000] }),
].map(i => ({ level: 'ground', ...i }))
// What is drawn with a thing and moves with a hand, as station.js tells it: in the cook's own place.
const OWN = {
  fry: [{ id: 'basket0', name: 'basket', grip: [0.15, 1, 0.45] }, { id: 'basket1', name: 'basket', grip: [-0.15, 1, 0.45] }, { id: 'basket2', name: 'basket', grip: [0.7, 1, 0.45] }],
  toss: [{ id: 'wok0', name: 'wok', grip: [0, 1.05, 0.42], middle: [0, 0.97, 0.7], r: 0.2, moves: true }],
  stir: [{ id: 'pan0', name: 'pan', grip: [0.1, 0.97, 0.42], middle: [0, 0.93, 0.6], r: 0.12, moves: true }],
}
const at = (id, items = KITCHEN, under = 0) => { const i = items.find(x => x.id === id); return stationOf(i, items, cookAt(i), under) }
const all = KITCHEN.filter(i => i.id !== 'under').map(i => at(i.id))
const far = (a, b) => Math.hypot(...[0, 1, 2].map(i => a[i] - b[i]))

test('each thing in a kitchen is worked at as it is', () => {
  const work = Object.fromEntries(all.map(s => [s.id, s.work]))
  assert.deepEqual(work, { fryer: 'fry', bin: 'scoop', wok: 'toss', hob: 'stir', grill: 'flip', bench: 'chop', pass: 'pack', sink: 'wash', basin: 'rinse', kebab: 'carve', fridge: 'check' })
  // A bench with something in the way has no room for a board: what is free is wiped.
  const full = [...KITCHEN, { ...thing('box', 'box', 6900), level: 'ground', at: [6900, 200, 8100, 1000], z: [900, 1200] }]
  assert.equal(at('bench', full).work, 'wipe')
  assert.equal(at('bench', full).board, null)
  // What stands on the same place on another floor isn't in the way.
  assert.equal(at('bench', full.map(i => (i.id === 'box' ? { ...i, level: 'up' } : i))).work, 'chop')
  // Standing a step higher, the worktop is that much lower.
  assert.ok(Math.abs(at('bench', KITCHEN, 0.15).top - 0.75) < 1e-9)
})

test('the board and the tray lie side by side on the worktop, clear of what stands there', () => {
  const s = at('bench')
  assert.ok(s.board != null && s.tray != null)
  assert.ok(Math.abs(s.board - s.tray) >= (0.44 + 0.34) / 2, 'beside each other')
  const half = [...KITCHEN, { ...thing('box', 'box', 0), level: 'ground', at: [6900, 200, 7400, 1000], z: [900, 1200] }]
  const moved = at('bench', half)
  assert.notEqual(moved.board, s.board)
})

test('a visit takes as long as its moves, and every tool is back where it was', () => {
  for (const s of all) for (let n = 0; n < 6; n += 1) {
    const own = OWN[s.work] || []
    const home = addTools(s, own)
    const secs = secsOf(s.work, n)
    assert.ok(roundsOf(s.work, n) >= 1)
    assert.ok(secs > TURNS + REACH + LETS + 1 && secs < 9, s.work + ' takes ' + secs)
    for (const u of [0, TURNS, secs - LETS, secs]) {
      const { tools } = momentOf(s, u, n, own)
      for (const [name, place] of Object.entries(tools)) {
        // A bite stays in the box until the next, and a patty is the same either way up.
        if (name === 'bite' && u >= secs - LETS) continue
        const was = home[name] || [0, 0, 0, 0, 0, 0]
        place.slice(0, name.startsWith('patty') ? 3 : 6).forEach((v, i) => assert.ok(Math.abs(v - was[i]) < 0.03, `${s.work}: ${name} at ${u.toFixed(2)} s is ${(v - was[i]).toFixed(3)} off`))
      }
    }
  }
})

test('nothing jumps: a tool moves as a hand does, from one picture to the next', () => {
  for (const s of all) for (const n of [0, 1]) {
    const own = OWN[s.work] || []
    const step = 1 / 60
    let was = momentOf(s, 0, n, own).tools
    for (let u = step; u < secsOf(s.work, n); u += step) {
      const now = momentOf(s, u, n, own).tools
      for (const name of Object.keys(now)) {
        // The bite is let go of in the box, and the next one is another.
        if (name === 'bite' || !was[name]) continue
        assert.ok(far(now[name], was[name]) / step < 3.2, `${s.work}: ${name} at ${u.toFixed(2)} s goes ${(far(now[name], was[name]) / step).toFixed(1)} m a second`)
      }
      was = now
    }
  }
})

test('hands stay where an arm reaches, hold nothing while they turn to it, and have let go at the end', () => {
  for (const s of all) for (const n of [0, 1, 2]) {
    const own = OWN[s.work] || []
    const secs = secsOf(s.work, n)
    for (const u of [0, 0.3, secs - 0.05]) for (const k of 'LR') assert.ok(!momentOf(s, u, n, own)[k]?.tool, s.work + ' holds something at ' + u)
    for (let u = 0; u < secs; u += 0.05) {
      const now = momentOf(s, u, n, own)
      for (const k of 'LR') {
        const h = now[k]
        if (!h) continue
        const p = h.at || now.tools[h.tool]
        assert.ok(p, s.work + ': no place for ' + JSON.stringify(h))
        if (!h.at && own.some(o => o.id === h.tool)) continue
        assert.ok(Math.abs(p[0]) < 0.65 && p[2] > 0.1 && p[2] < EDGE + 0.45 && p[1] > 0.7 && p[1] < 1.75, `${s.work}: ${k} at ${p.slice(0, 3).map(v => v.toFixed(2))}`)
      }
      assert.ok(now.lean >= 0 && now.lean < 0.3)
    }
  }
})

test('a thing with no tools drawn yet is stood at, and nothing breaks', () => {
  for (const s of all) assert.ok(momentOf(s, 1.5, 0, []).tools)
  assert.deepEqual(Object.keys(addTools(at('wok'), [])), [])
})

test('what they carry goes from their hands to the worktop and back', () => {
  assert.equal(handled(0, true).k, 1)
  assert.equal(handled(1.1, true).k, 0)
  assert.equal(handled(1.1, true).holds, false)
  assert.equal(handled(0, false).k, 0)
  assert.equal(handled(0, false).holds, false)
  assert.equal(handled(1.1, false).k, 1)
  // Held for as long as it moves.
  for (let u = 0; u < 1.1; u += 0.02) for (const down of [true, false]) { const { k, holds } = handled(u, down); if (k > 0 && k < 1) assert.ok(holds, 'moves by itself at ' + u) }
  const s = at('bench')
  assert.ok(trayAt(s)[1] >= s.top)
})

test('a finger stays on the screen it taps, and touches it', () => {
  let least = 1
  for (let t = 0; t < 30; t += 0.02) {
    const { a, b, off } = tapping(t, 0.8, 3)
    assert.ok(a > 0.05 && a < 0.95 && b > 0.05 && b < 0.95)
    assert.ok(off > 0 && off < 0.1)
    least = Math.min(least, off)
  }
  assert.ok(least < 0.012)
})

test('the cooks of every ready plan have work, and a tray is in one place at a time', () => {
  for (const plan of [SAMPLE_PLAN, ...READY_PLANS.map(p => p.plan || p)]) {
    const cast = makeCast(plan, makeWalk(plan), { accent: 0x336699 })
    cast.orders(Array.from({ length: 6 }, (_, i) => ({ id: 'o' + i, number: String(i + 1), counter: true, status: 'active' })))
    assert.ok(cast.stations.length, plan.name)
    for (const s of cast.stations) if (s.work === 'chop' || s.work === 'pack') assert.ok(s.board != null)
    const worked = new Set()
    for (let t = 0; t < 90; t += 1 / 20) {
      cast.tick(1 / 20)
      const cooks = cast.people.filter(p => p.role === 'cook')
      for (const p of cooks) {
        if (p.task) { worked.add(p.task.work); assert.ok(cast.stations.includes(p.task.at), 'at a station of this plan') }
        if (p.task && !p.path.length && !['lift', 'down'].includes(p.task.work)) assert.ok(Math.hypot(p.pos[0] - p.task.at.at[0], p.pos[1] - p.task.at.at[1]) < 0.35, plan.name + ': works beside ' + p.task.at.id)
        assert.ok(!(p.tray && p.carry && !p.task), 'on a worktop and in their hands')
      }
      // Two cooks are never at one place.
      const places = cooks.filter(p => p.task).map(p => p.task.at)
      assert.equal(new Set(places).size, places.length)
    }
    assert.ok(worked.size >= 2, plan.name + ': ' + [...worked])
  }
})

test('a kitchen of every kind of work is a sound plan, and each is done', () => {
  const plan = oneLevel({
    name: 'Try', accent: 0x1f7a4c, view: [0, 0, 15000, 5000], rooms: [{ id: 'room', name: 'Kitchen', outline: [[0, 0], [15000, 0], [15000, 5000], [0, 5000]], floor: 'kitchen' }], walls: [],
    items: [...KITCHEN.map(({ level, ...i }) => i), { id: 'till-1', kind: 'till', name: 'Till 1', z: [900, 1330], at: [1500, 3520, 2300, 4080], faces: 'north', solid: false }],
    spots: { door: [14500, 4500], collect: [4000, 4500], collectLook: [0, -1], wait: [[7000, 4200]], tillStaff: 1, cooks: [['fryer', 'bin', 'wok'], ['hob', 'bench', 'pass'], ['grill', 'sink', 'basin'], ['kebab', 'fridge']] },
  })
  assert.equal(checkPlan(plan), null)
  const cast = makeCast(plan, makeWalk(plan), {})
  cast.orders(Array.from({ length: 8 }, (_, i) => ({ id: 'o' + i, number: String(i + 1), counter: true, status: 'active' })))
  const done = new Set()
  for (let t = 0; t < 120; t += 1 / 20) { cast.tick(1 / 20); for (const p of cast.people) if (p.task) done.add(p.task.work) }
  for (const work of ['fry', 'scoop', 'toss', 'stir', 'flip', 'chop', 'pack', 'wash', 'rinse', 'carve', 'check', 'lift', 'down']) assert.ok(done.has(work), work + ' is never done')
})

test('every tool they bring lies on or over the worktop, not in front of it', () => {
  for (const s of all) for (const [name, [x, y, z]] of Object.entries(toolsOf(s))) {
    assert.ok(y >= s.top, name)
    assert.ok(z > EDGE && Math.abs(x) < 0.6, name)
  }
})
