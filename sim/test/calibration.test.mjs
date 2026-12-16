// The calibration (docs/SIMULATOR.md 9.5 "Done when", S4 part 3, as built in
// 9.17): friday-chain-load.json and its thresholds, and L2 and L3 shown
// failing without more runs, over two recorded reports of the calibration:
// the load scenario's passing run (recorded-friday-chain-load.json) and the
// run at three times the arrivals (recorded-friday-chain-x3.json), each
// trimmed to what recheckReport() and checkL3() read.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { LAG_P99_LIMIT_MS, checkL3, thresholdResults, thresholdsProblems } from '../lib/load.mjs'
import { planRun } from '../lib/plan.mjs'
import { recheckReport } from '../lib/report.mjs'
import { chainProblems, loadScenario } from '../lib/scenario.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const scen = name => path.join(here, '..', 'scenarios', name)
const support = name => JSON.parse(fs.readFileSync(path.join(here, 'support', name), 'utf8'))
const passing = () => support('recorded-friday-chain-load.json')
const bent = () => support('recorded-friday-chain-x3.json')
const clone = x => JSON.parse(JSON.stringify(x))
const loadScen = () => loadScenario(scen('friday-chain-load.json'))

// ── The load scenario ──

test('friday-chain-load: extends the 50-venue Friday, ramps it in three waves and sets thresholds the checks accept', () => {
  const s = loadScen()
  const base = loadScenario(scen('friday-chain.json'))
  assert.equal(s.extended_from, 'friday-chain.json')
  assert.deepEqual(chainProblems(s), [])
  assert.deepEqual(thresholdsProblems(s.load.thresholds), [])
  assert.equal(s.chain.venues, 50)
  assert.deepEqual(s.chain, base.chain, 'the chain is friday-chain\'s')
  // The same templates; each carries the scenario's real minutes.
  const own = t => Object.fromEntries(Object.entries(t).map(([k, v]) => [k, { ...v, real_minutes: null }]))
  assert.deepEqual(own(s.templates), own(base.templates))
  assert.equal(s.real_minutes, 10)
  assert.deepEqual(s.load.waves, [{ venues: 10, after_mins: 0 }, { venues: 20, after_mins: 2 }, { venues: 20, after_mins: 4 }])
  const plan = planRun(s, '42')
  assert.deepEqual([1, 2, 3].map(w => plan.venues.filter(v => v.wave === w).length), [10, 20, 20])
  // The waves are the only change to the plan: every venue's own plan is friday-chain's.
  const plain = planRun(base, '42')
  assert.equal(plain.hash, '884f7754a3862f23')
  assert.deepEqual(plan.venues.map(v => v.plan_hash), plain.venues.map(v => v.plan_hash))
  assert.match(s.about, /headroom/)
})

test('friday-chain-load: every threshold leaves headroom over the calibration run it came from', () => {
  const t = loadScen().load.thresholds
  const r = passing()
  // Each ms threshold is at least half again the recorded figure; the counts are 0.
  for (const k of ['p95_ms', 'p99_ms']) {
    for (const [g, ms] of Object.entries(t[k] || {})) {
      const fig = g === 'all' ? r.load.all : r.load.groups[g]
      const p = k === 'p95_ms' ? 'p95' : 'p99'
      assert.ok(fig.count > 0, `${k}.${g} has calls`)
      assert.ok(ms >= fig[p] * 1.5, `${k}.${g}: ${ms} ms over ${fig[p]} ms recorded`)
    }
  }
  assert.deepEqual([t.max_5xx, t.max_429, t.max_refused], [0, 0, 0])
  assert.ok(t.max_runner_lag_p99_ms < LAG_P99_LIMIT_MS)
  assert.ok(t.max_runner_lag_p99_ms >= r.load.runner.lag_p99 * 1.5)
  // Memory: a quarter over the most an API process used in the calibration (505 MB, with --venue-address).
  const top = Math.max(...Object.entries(r.load.usage.processes).filter(([n]) => n.startsWith('api-')).map(([, p]) => p.rss_peak))
  assert.ok(t.max_rss_mb >= 505 * 1.25 && t.max_rss_mb >= top * 1.25, `${t.max_rss_mb} MB over ${top} MB recorded`)
})

// ── L2 over the load scenario's passing run ──

test('the load scenario\'s recorded run: exit 0, every threshold met, L2 not skipped, the runner kept up', () => {
  const r = passing()
  assert.equal(r.exit_code, 0)
  assert.deepEqual(r.failed, [])
  assert.equal(r.scenario, 'friday-chain-load')
  const l = r.checks.filter(c => c.id.startsWith('L'))
  assert.deepEqual(l.map(c => [c.id, c.ok, !!c.skipped]), [['L1', true, false], ['L2', true, false], ['L3', true, false]])
  const as = recheckReport(r, { thresholds: loadScen().load.thresholds })
  assert.equal(as.exit_code, 0)
  assert.ok(as.thresholds.results.length >= 10)
  assert.ok(as.thresholds.results.every(x => x.ok), JSON.stringify(as.thresholds.results.filter(x => !x.ok)))
  assert.equal(as.thresholds.runner_kept_up, true)
  assert.deepEqual(r.load.usage.over_512mb, [])
})

test('the load scenario\'s recorded run re-checked with each threshold in turn made too tight: exit 1 on L2 alone, naming it', () => {
  const r = passing()
  const t = loadScen().load.thresholds
  const results = thresholdResults(r.load, t)
  let tried = 0
  for (const row of results) {
    // Under the recorded figure: a ms threshold at half of it, a count or memory threshold one below.
    if (!(row.value > 0)) continue
    const tight = clone(t)
    const [k, g] = row.threshold.split('.')
    const below = k.endsWith('_ms') && g ? row.value / 2 : row.value - 1
    if (!(below > 0)) continue
    if (g) tight[k][g] = below
    else tight[k] = below
    const out = recheckReport(r, { thresholds: tight })
    assert.equal(out.exit_code, 1, row.threshold)
    assert.deepEqual(out.failed, ['L2'], row.threshold)
    assert.equal(out.mismatches.length, 1, row.threshold)
    assert.match(out.mismatches[0].what, new RegExp('^' + row.threshold.replace('.', '\\.')))
    assert.equal(out.mismatches[0].not_server, undefined, 'the runner kept up: the figure is the server\'s')
    tried++
  }
  assert.ok(tried >= 8, `${tried} thresholds made too tight`)
})

// ── L3 at three times the arrivals ──

test('the run at three times the arrivals: recorded as it bent, with the runner keeping up', () => {
  const r = bent()
  assert.equal(r.exit_code, 1)
  assert.equal(r.load.arrivals_x, 3)
  assert.equal(r.plan_hash, '3fafd3a17f6d75c9')
  assert.equal(r.load.plan_hash_x1, '884f7754a3862f23')
  assert.equal(r.minutes, 5)
  // Where it bent: events past 500 ms at p95, 429s, every API process past 512 MB.
  assert.ok(r.load.groups['pos-events'].p95 > 500)
  assert.ok(r.load.groups.card.s429 > 0)
  assert.deepEqual(r.load.usage.over_512mb.slice().sort(), ['api-3163', 'api-3164', 'api-3165'])
  for (const id of ['A4', 'A10', 'C3', 'P1']) assert.ok(r.failed.some(f => f.startsWith(id + ' ')), id)
  // The orders desk's timeout, in the words it had when the run was recorded (from S4's review round,
  // kitchenNotFinished(): the kitchen screen had not finished it in time, so the desk stopped waiting).
  assert.ok(r.failures.some(f => /^The kitchen did not finish order /.test(f.error)))
  // The runner kept up, so L3 passed as recorded, and with no thresholds L2 was skipped.
  assert.deepEqual(checkL3(r.load), [])
  const row = id => r.checks.find(c => c.id === id)
  assert.equal(row('L3').ok, true)
  assert.equal(row('L2').skipped, true)
})

test('the x3 run re-checked against the load scenario\'s thresholds: L2 fails as the server\'s, the runner having kept up', () => {
  const r = bent()
  const out = recheckReport(r, { thresholds: loadScen().load.thresholds })
  assert.equal(out.exit_code, 1)
  assert.ok(out.failed.includes('L2'))
  assert.ok(!out.failed.includes('L3'))
  const l2 = out.mismatches.filter(m => m.check === 'L2')
  for (const t of ['p95_ms.pos-events', 'p95_ms.office', 'p99_ms.all', 'max_429', 'max_rss_mb']) {
    assert.ok(l2.some(m => m.what.startsWith(t)), t)
  }
  assert.ok(l2.every(m => m.not_server === undefined))
  assert.equal(out.thresholds.runner_kept_up, true)
  assert.equal(out.thresholds.measured, 'the server')
})

// The runner kept up at x3 (lag p99 22.8 ms, none of 12,517 starts late), so
// L3 failing is shown over its recorded figures with the lag or the late
// starts put past L3's limits: the same failures of L2 become the runner's.
for (const [name, runner] of [
  ['the lag p99 past 100 ms', r => ({ ...r, lag_p99: LAG_P99_LIMIT_MS * 1.5 })],
  ['2% of its starts late', r => ({ ...r, late_starts: Math.ceil(r.starts * 0.02), worst_late_ms: 4000 })],
]) {
  test(`the x3 run with ${name}: L3 fails and L2's failures are marked as not the server's`, () => {
    const r = bent()
    const load = { ...clone(r.load), runner: runner(r.load.runner) }
    assert.equal(checkL3(load).length, 1)
    const out = recheckReport({ ...r, load }, { thresholds: loadScen().load.thresholds })
    assert.equal(out.exit_code, 1)
    assert.ok(out.failed.includes('L2') && out.failed.includes('L3'), out.failed.join(', '))
    const l2 = out.mismatches.filter(m => m.check === 'L2')
    assert.ok(l2.length >= 5)
    assert.ok(l2.every(m => m.not_server === true && / \(not the server's: the runner fell behind, L3\)$/.test(m.what)))
    assert.equal(out.checks.find(c => c.id === 'L2').not_server, true)
    assert.equal(out.thresholds.runner_kept_up, false)
    assert.match(out.thresholds.measured, /^the runner/)
    // The other rows stay as recorded.
    assert.equal(out.checks.find(c => c.id === 'A10').ok, false)
    assert.equal(out.checks.find(c => c.id === 'A1').ok, true)
  })
}
