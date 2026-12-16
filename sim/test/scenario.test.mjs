// The scenario's load block and extends (docs/SIMULATOR.md 9.5, S4 stories 2,
// 3 and 8): `extends` and its refusals (a loop, a second level, a file
// outside sim/scenarios/), the result checked as a whole; `load` checked; the
// arrival multiplier and its floors; the waves; and the four scenarios' plan
// hashes, which neither may move when a scenario has no load block.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { ARRIVALS, applyArrivals, assignWaves, buildChainPlan, planRun, scaleArrivals } from '../lib/plan.mjs'
import { MAX_ARRIVALS_X, SCENARIOS, arrivalsXProblem, loadProblems, loadScenario, outcomeFloor, scenarioProblems, wavesProblems } from '../lib/scenario.mjs'
import { waveList } from '../lib/chain.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const scen = name => path.join(here, '..', 'scenarios', name)
const read = name => JSON.parse(fs.readFileSync(scen(name), 'utf8'))

/** A folder of scenario files of a test's own under sim/.runs, removed after. */
function withFolder(fn) {
  const runs = path.join(here, '..', '.runs')
  fs.mkdirSync(runs, { recursive: true })
  const dir = fs.mkdtempSync(path.join(runs, 'test-scenario-'))
  const write = (name, obj) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true })
    fs.writeFileSync(path.join(dir, name), JSON.stringify(obj))
    return path.join(dir, name)
  }
  try { return fn({ dir, write }) } finally { fs.rmSync(dir, { recursive: true, force: true }) }
}

// ── The plan hashes hold without a load block ──

test('the four scenarios keep their plan hashes for seed 42 (no load block, x of 1)', () => {
  const want = { 's1-small': '4a3f0097be87d860', 'chain-small': '5325ad4512978b5f', 'friday-small': 'c2e4796249013040', 'friday-chain': '884f7754a3862f23' }
  for (const [name, hash] of Object.entries(want)) {
    const s = loadScenario(scen(name + '.json'))
    assert.equal(s.load, undefined, name + ' has no load block')
    assert.equal(planRun(s, '42').hash, hash, name)
    assert.equal(planRun(s, '42', { arrivalsX: 1 }).hash, hash, name + ' at x1')
  }
})

// ── extends (story 8) ──

test('extends: the other file\'s keys, then this one\'s; load is this one\'s own; checked as a whole', () => {
  withFolder(({ dir, write }) => {
    const small = read('s1-small.json')
    const root = dir
    write('base.json', { ...small, load: { arrivals_x: 3 } })
    const file = write('mine.json', { extends: 'base.json', name: 'mine', guests: { ...small.guests, walk_ins: 2 } })
    const s = loadScenario(file, { root })
    assert.equal(s.name, 'mine')
    assert.equal(s.guests.walk_ins, 2)
    assert.equal(s.guests.widget, small.guests.widget)
    assert.deepEqual(s.service, small.service, 'what it does not name comes from the other file')
    assert.equal(s.load, undefined, 'the other file\'s load is not taken')
    assert.equal(s.extends, undefined)
    assert.equal(s.extended_from, 'base.json')
    // Checked as a whole: a key that breaks the other's body is refused.
    const bad = write('bad.json', { extends: 'base.json', name: 'bad', guests: { ...small.guests, leave: 30, no_show: 30 } })
    assert.throws(() => loadScenario(bad, { root }), /leavers and no-shows are widget guests/)
    // Its own load is checked too.
    const badLoad = write('bad-load.json', { extends: 'base.json', name: 'x', load: { arrivals_x: 0.5 } })
    assert.throws(() => loadScenario(badLoad, { root }), /load\.arrivals_x: the arrival multiplier is a number from 1 to 10/)
  })
})

test('extends: refused for a loop, a second level, a file outside sim/scenarios/, a name that is not a file', () => {
  withFolder(({ dir, write }) => {
    const small = read('s1-small.json')
    const root = path.join(dir, 'scenarios')
    write('scenarios/plain.json', small)
    write('outside.json', small)
    const self = write('scenarios/self.json', { extends: 'self.json', name: 'self' })
    assert.throws(() => loadScenario(self, { root }), /self\.json is this file \(a loop\)/)
    write('scenarios/a.json', { extends: 'b.json', name: 'a' })
    const b = write('scenarios/b.json', { extends: 'a.json', name: 'b' })
    assert.throws(() => loadScenario(b, { root }), /a\.json extends b\.json back \(a loop\)/)
    write('scenarios/mid.json', { extends: 'plain.json', name: 'mid' })
    const two = write('scenarios/two.json', { extends: 'mid.json', name: 'two' })
    assert.throws(() => loadScenario(two, { root }), /mid\.json extends plain\.json \(a second level/)
    const out = write('scenarios/out.json', { extends: '../outside.json', name: 'out' })
    assert.throws(() => loadScenario(out, { root }), /outside\.json is outside sim\/scenarios\//)
    const none = write('scenarios/none.json', { extends: 'missing.json', name: 'none' })
    assert.throws(() => loadScenario(none, { root }), /missing\.json cannot be read \(ENOENT\)/)
    const notFile = write('scenarios/nf.json', { extends: 42, name: 'nf' })
    assert.throws(() => loadScenario(notFile, { root }), /names one scenario file/)
    // One level is fine.
    const one = write('scenarios/one.json', { extends: 'plain.json', name: 'one' })
    assert.equal(loadScenario(one, { root }).name, 'one')
  })
})

test('extends from sim/scenarios/: a file elsewhere is refused by default; the Friday chain reads its templates from its own folder', () => {
  withFolder(({ write }) => {
    const away = write('away.json', read('s1-small.json'))
    const near = write('near.json', { extends: path.basename(away), name: 'near' })
    assert.throws(() => loadScenario(near), /is outside sim\/scenarios\//)
    const rel = path.relative(path.dirname(near), scen('friday-chain.json'))
    const load = write('friday-chain-x.json', { extends: rel, name: 'friday-chain-x', load: { arrivals_x: 2, waves: [{ venues: 10, after_mins: 0 }, { venues: 40, after_mins: 2 }] } })
    const s = loadScenario(load)
    assert.equal(path.join(SCENARIOS, s.extended_from), scen('friday-chain.json'))
    assert.equal(s.chain.venues, 50)
    assert.ok(s.templates['venues/friday-high-street.json'], 'the templates are read from the Friday chain\'s folder')
    // The same venues, the same plans, at x1 and without waves, whatever the scenario is called.
    const base = buildChainPlan(loadScenario(scen('friday-chain.json')), '42', { venues: 3 })
    const mine = buildChainPlan({ ...s, load: undefined }, '42', { venues: 3 })
    assert.deepEqual(mine.venues, base.venues)
  })
})

test('a template may not hold load or extends: they are the scenario\'s own', () => {
  withFolder(({ write }) => {
    const small = read('venues/small.json')
    const chain = read('chain-small.json')
    for (const [extra, words] of [[{ load: { arrivals_x: 2 } }, 'holds load'], [{ extends: 'x.json' }, 'holds extends']]) {
      write('venues/t.json', { ...small, ...extra })
      const file = write('c.json', { ...chain, chain: { ...chain.chain, mix: [{ weight: 1, template: 'venues/t.json' }] } })
      assert.throws(() => loadScenario(file), err => err.message.includes(words), words)
    }
  })
})

// ── load (stories 2, 3 and 7's shape) ──

test('load: its keys, the multiplier\'s range, waves only on a chain, thresholds an object', () => {
  const small = loadScenario(scen('s1-small.json'))
  const chain = loadScenario(scen('chain-small.json'))
  assert.deepEqual(loadProblems(small), [])
  assert.deepEqual(loadProblems({ load: { arrivals_x: 2, thresholds: { max_5xx: 0 } } }), [])
  assert.deepEqual(loadProblems({ load: [] }), ['load is an object (arrivals_x, waves, thresholds)'])
  assert.match(loadProblems({ load: { arrival_x: 2 } })[0], /load\.arrival_x is not a load key/)
  for (const x of [0, 0.5, 11, '2', NaN, Infinity]) assert.equal(loadProblems({ load: { arrivals_x: x } }).length, 1, String(x))
  assert.equal(arrivalsXProblem(1), null)
  assert.equal(arrivalsXProblem(MAX_ARRIVALS_X), null)
  assert.equal(arrivalsXProblem(2.5), null)
  assert.match(scenarioProblems({ ...small, load: { waves: [{ venues: 1, after_mins: 0 }] } }).join('; '), /load\.waves is for a chain/)
  assert.deepEqual(loadProblems({ ...chain, load: { waves: [{ venues: 1, after_mins: 0 }, { venues: 2, after_mins: 2 }] } }, { chain: true }), [])
  assert.match(loadProblems({ load: { thresholds: [1] } })[0], /load\.thresholds is an object/)
})

test('waves: a list, the first at 0, none before the one ahead, whole venues, 0 to 60 minutes', () => {
  assert.deepEqual(wavesProblems([{ venues: 10, after_mins: 0 }, { venues: 20, after_mins: 2 }, { venues: 20, after_mins: 4 }]), [])
  assert.deepEqual(wavesProblems([{ venues: 1, after_mins: 0 }, { venues: 1, after_mins: 0.5 }]), [], 'half a minute is fine')
  assert.match(wavesProblems([]).join(), /one to twenty waves/)
  assert.match(wavesProblems([{ venues: 1, after_mins: 1 }]).join(), /waves\[0\]\.after_mins is 0/)
  assert.match(wavesProblems([{ venues: 1, after_mins: 0 }, { venues: 1, after_mins: 5 }, { venues: 1, after_mins: 3 }]).join(), /waves\[2\] starts no earlier than the wave before it/)
  assert.match(wavesProblems([{ venues: 0, after_mins: 0 }]).join(), /venues is a whole number, 1 or more/)
  assert.match(wavesProblems([{ venues: 1, after_mins: 0 }, { venues: 1, after_mins: 61 }]).join(), /after_mins is 0 to 60/)
  assert.match(wavesProblems([{ venues: 1, after_mins: 0, at: 1 }]).join(), /waves\[0\]\.at is not a wave key/)
})

test('waves: venues in order; those past the last wave\'s share join it; a wave past the count is empty', () => {
  const waves = [{ venues: 2, after_mins: 0 }, { venues: 3, after_mins: 1 }]
  assert.deepEqual(assignWaves(waves, 5), [1, 1, 2, 2, 2])
  assert.deepEqual(assignWaves(waves, 7), [1, 1, 2, 2, 2, 2, 2])
  assert.deepEqual(assignWaves(waves, 1), [1])
  const s = loadScenario(scen('chain-small.json'))
  const plain = buildChainPlan(s, '42')
  const waved = buildChainPlan({ ...s, load: { waves } }, '42')
  assert.deepEqual(waved.venues.map(v => v.wave), [1, 1, 2])
  assert.deepEqual(waved.venues.map(v => v.plan), plain.venues.map(v => v.plan), 'the waves move no venue\'s plan')
  assert.ok(!('wave' in plain.venues[0]), 'without waves the plan has no wave key (its hash holds)')
  const worlds = [{ tag: 'v01', wave: 1 }, { tag: 'v02', wave: 1 }, { tag: 'v03', wave: 2 }]
  assert.deepEqual(waveList(waves, worlds, Date.UTC(2026, 11, 18, 18, 0)), [
    { wave: 1, after_mins: 0, starts_at: '2026-12-18T18:00:00.000Z', venues: ['v01', 'v02'] },
    { wave: 2, after_mins: 1, starts_at: '2026-12-18T18:01:00.000Z', venues: ['v03'] },
  ])
  assert.equal(waveList(null, worlds, 0), null)
})

// ── The arrival multiplier (story 2) ──

test('the multiplier: every arrival times x; order floors scale; the booking floor stays, the walk-in floor is waived; the turned-away limits grow by the guests added', () => {
  const f = loadScenario(scen('friday-small.json')).templates['venues/friday-high-street.json']
  const x2 = scaleArrivals(f, 2)
  for (const k of ARRIVALS) assert.equal(x2.guests[k], Math.round(f.guests[k] * 2), k)
  assert.equal(x2.expect.min_widget_bookings, f.expect.min_widget_bookings, 'the room caps the bookings')
  assert.equal(x2.expect.min_walk_ins, 0, 'above x1 the widget guests fill the room first (outstanding 278)')
  assert.equal(x2.expect.min_online_orders, Math.floor(f.expect.min_online_orders * 2))
  assert.equal(x2.expect.min_kiosk_orders, Math.floor(f.expect.min_kiosk_orders * 2))
  assert.equal(x2.expect.max_turned_away, f.expect.max_turned_away + f.guests.widget + f.guests.walk_ins)
  assert.equal(x2.expect.max_online_turned_away, f.expect.max_online_turned_away + f.guests.online)
  assert.deepEqual(x2.guests.party, f.guests.party, 'only the counts change')
  assert.equal(scaleArrivals(f, 1), f, 'x of 1 is the same scenario')
  // Rounding never makes leavers and no-shows more than the widget guests.
  const odd = scaleArrivals({ guests: { widget: 3, leave: 1, no_show: 2, walk_ins: 0, counter: 0 } }, 1.5)
  assert.deepEqual([odd.guests.widget, odd.guests.leave, odd.guests.no_show], [5, 2, 3])
  const tight = scaleArrivals({ guests: { widget: 1, leave: 1, no_show: 0 } }, 1.5)
  assert.ok(tight.guests.leave + tight.guests.no_show <= tight.guests.widget)
})

test('the walk-in floor above x1: waived on every template, set even where expect leaves it out, and no plan moves with it (outstanding 278)', () => {
  // The neighbourhood Friday template asks for one walk-in at x1, and so does a scenario without expect (the default).
  const n = loadScenario(scen('friday-small.json')).templates['venues/friday-neighbourhood.json']
  assert.equal(outcomeFloor(n).min_walk_ins, 1)
  assert.equal(outcomeFloor(scaleArrivals(n, 2)).min_walk_ins, 0)
  assert.equal(outcomeFloor(scaleArrivals(n, 1)).min_walk_ins, 1, 'x1 is the scenario as written')
  const bare = { guests: { widget: 4, leave: 0, no_show: 0, walk_ins: 2, counter: 0 } }
  assert.equal(outcomeFloor(bare).min_walk_ins, 1)
  const bareX3 = scaleArrivals(bare, 3)
  assert.deepEqual(bareX3.expect, { min_walk_ins: 0 })
  assert.equal(outcomeFloor(bareX3).min_widget_bookings, 1, 'every other floor keeps its default')
  assert.equal(outcomeFloor(bareX3).max_turned_away, null)
  // The floors are not in the plan: chain-small at x2 keeps the hash S4 part 1 ran (9.15).
  assert.equal(planRun(loadScenario(scen('chain-small.json')), '42', { arrivalsX: 2 }).hash, 'ce8c9950ecced3ba')
})

test('the multiplier changes the plan hash, says so, and is seeded as before; a venue that no longer fits is refused', () => {
  const chain = loadScenario(scen('chain-small.json'))
  const x1 = planRun(chain, '42')
  const x2 = planRun(chain, '42', { arrivalsX: 2 })
  assert.notEqual(x2.hash, x1.hash)
  assert.equal(planRun(chain, '42', { arrivalsX: 2 }).hash, x2.hash, 'same seed, same x, same plan')
  assert.deepEqual(x2.venues.map(v => v.template), x1.venues.map(v => v.template), 'each venue keeps its template')
  for (const [i, v] of x2.venues.entries()) {
    assert.equal(v.plan.guests.length, x1.venues[i].plan.guests.length * 2)
    assert.equal(v.scenario.guests.widget, v.plan.guests.length, 'the venue\'s scenario is the scaled one')
  }
  const small = loadScenario(scen('s1-small.json'))
  assert.notEqual(planRun(small, '42', { arrivalsX: 2 }).hash, planRun(small, '42').hash)
  // s1-small at x10: 160 widget, 60 walk-ins and 120 counter orders still fit; x16 is past the 250 a block holds.
  assert.ok(planRun(small, '42', { arrivalsX: 10 }).hash)
  assert.throws(() => applyArrivals(small, 10.5), /--arrivals-x: the arrival multiplier is a number from 1 to 10/)
  assert.throws(() => applyArrivals({ ...small, guests: { ...small.guests, widget: 130 } }, 2), /At 2 times the arrivals, s1-small no longer fits: at most 250 widget guests/)
  // The Friday chain at x8: a template's checks pass the 500 the checks route reads.
  const fc = loadScenario(scen('friday-chain.json'))
  assert.throws(() => planRun(fc, '42', { arrivalsX: 8 }), /At 8 times the arrivals, the template venues\/friday-[a-z-]+\.json no longer fits: .*at most 500 checks a venue/)
})
