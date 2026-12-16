// Load mode's checks (docs/SIMULATOR.md 9.5 story 7, 9.7): the thresholds a
// scenario may set and their refusals, L1 (every figure gathered), L2 (each
// threshold met, skipped when none is set) and L3 (the runner kept up, and
// L2's failures marked as not the server's when it did not), over the
// recorded report of the S4 part 2 proof run (friday-small, 3 minutes, three
// processes, under stack.sh run) and over recorded lag figures.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  LAG_P99_LIMIT_MS, LATE_SHARE_LIMIT, LOAD_CHECKS, RUNNER_FELL_BEHIND, RUNNER_KEPT_UP, THRESHOLD_KEYS, checkL1, checkL2, checkL3, checkLoad,
  judgeThresholds, loadCheckRows, loadFailedHint, loadNotes, thresholdResults, thresholdsProblems,
} from '../lib/load.mjs'
import { failedList, recheckReport } from '../lib/report.mjs'
import { chainProblems, loadScenario } from '../lib/scenario.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const recordedFile = path.join(here, 'support', 'recorded-friday-small.json')
const recorded = () => JSON.parse(fs.readFileSync(recordedFile, 'utf8'))
const clone = x => JSON.parse(JSON.stringify(x))

// Thresholds that the recorded run met, each with room to spare.
const met = {
  p95_ms: { 'pos-events': 400, widget: 600, 'order-api': 800, 'kitchen-sync': 300 },
  p99_ms: { all: 1000 },
  max_5xx: 0, max_429: 0, max_refused: 0, max_runner_lag_p99_ms: 100, max_rss_mb: 512,
}

// ── The scenario's thresholds ──

test('thresholds: the design\'s example is accepted, as are p99, all and max_rss_mb', () => {
  const example = { p95_ms: { 'pos-events': 400, widget: 600, 'order-api': 800, 'kitchen-sync': 300 }, max_5xx: 0, max_429: 0, max_refused: 0, max_runner_lag_p99_ms: 100 }
  assert.deepEqual(thresholdsProblems(example), [])
  assert.deepEqual(thresholdsProblems(met), [])
  assert.deepEqual(thresholdsProblems(undefined), [])
  assert.deepEqual(thresholdsProblems({}), [])
  assert.deepEqual(THRESHOLD_KEYS, ['p95_ms', 'p99_ms', 'max_5xx', 'max_429', 'max_refused', 'max_runner_lag_p99_ms', 'max_rss_mb'])
})

test('thresholds: each wrong shape is refused with a sentence', () => {
  const says = (t, re) => {
    const p = thresholdsProblems(t)
    assert.ok(p.some(x => re.test(x)), `${JSON.stringify(t)}: ${p.join('; ')}`)
  }
  says([], /is an object/)
  says('fast', /is an object/)
  says({ p50_ms: { all: 10 } }, /p50_ms is not a threshold/)
  says({ p95_ms: 400 }, /p95_ms is route groups/)
  says({ p95_ms: {} }, /p95_ms is route groups/)
  says({ p95_ms: { tills: 400 } }, /p95_ms\.tills is not a route group/)
  says({ p99_ms: { widget: 0 } }, /p99_ms\.widget is a number of ms above 0/)
  says({ p95_ms: { widget: '400' } }, /a number of ms above 0/)
  says({ max_5xx: -1 }, /max_5xx is a whole number/)
  says({ max_429: 0.5 }, /max_429 is a whole number/)
  says({ max_refused: null }, /max_refused is a whole number/)
  says({ max_runner_lag_p99_ms: 0 }, /is a number above 0/)
  says({ max_rss_mb: 'lots' }, /max_rss_mb is a number above 0/)
})

test('thresholds: a chain scenario refuses a bad load.thresholds and takes a good one', () => {
  const s = loadScenario(path.join(here, '..', 'scenarios', 'friday-small.json'))
  assert.deepEqual(chainProblems({ ...s, load: { thresholds: met } }), [])
  assert.ok(chainProblems({ ...s, load: { thresholds: null } }).some(p => /load\.thresholds is an object/.test(p)))
  assert.ok(chainProblems({ ...s, load: { thresholds: { max_429: -2 } } }).some(p => /max_429 is a whole number/.test(p)))
})

// ── L2 over the recorded run ──

test('L2: each threshold against the recorded figures, with the busiest API process for memory', () => {
  const r = recorded()
  const res = thresholdResults(r.load, met)
  assert.deepEqual(res.map(x => x.threshold), [
    'p95_ms.pos-events', 'p95_ms.widget', 'p95_ms.order-api', 'p95_ms.kitchen-sync', 'p99_ms.all',
    'max_5xx', 'max_429', 'max_refused', 'max_runner_lag_p99_ms', 'max_rss_mb',
  ])
  assert.ok(res.every(x => x.ok), JSON.stringify(res.filter(x => !x.ok)))
  const row = name => res.find(x => x.threshold === name)
  assert.equal(row('p95_ms.pos-events').value, r.load.groups['pos-events'].p95)
  assert.equal(row('p99_ms.all').value, r.load.all.p99)
  assert.equal(row('max_runner_lag_p99_ms').value, r.load.runner.lag_p99)
  const apis = Object.entries(r.load.usage.processes).filter(([n]) => n.startsWith('api-'))
  const top = apis.reduce((a, b) => (b[1].rss_peak > a[1].rss_peak ? b : a))
  assert.equal(row('max_rss_mb').value, top[1].rss_peak)
  assert.equal(row('max_rss_mb').process, top[0])
})

test('L2: a figure the run has none of does not meet its threshold, with the reason', () => {
  const r = recorded()
  const load = clone(r.load)
  load.groups.reports = { count: 0, p95: null }
  load.usage = { sampled: false, why: 'not run under stack.sh run' }
  delete load.runner.lag_p99
  const res = thresholdResults(load, { p95_ms: { reports: 500 }, max_rss_mb: 512, max_runner_lag_p99_ms: 100 })
  assert.deepEqual(res.map(x => [x.threshold, x.ok, x.value, x.why]), [
    ['p95_ms.reports', false, null, 'no calls in the group'],
    ['max_runner_lag_p99_ms', false, null, 'the runner\'s lag was not measured'],
    ['max_rss_mb', false, null, 'no usage sampled (run it under stack.sh run)'],
  ])
})

test('L2 skipped when no threshold is set; L1 to L3 rows in the report order', () => {
  const r = recorded()
  const j = judgeThresholds(r.load, null)
  assert.deepEqual(j.mismatches, [])
  assert.equal(j.thresholds.skipped, true)
  assert.equal(j.thresholds.runner_kept_up, true)
  assert.equal(j.thresholds.measured, 'the server')
  const rows = loadCheckRows([], j.thresholds)
  assert.deepEqual(rows.map(c => [c.id, c.ok, !!c.skipped]), [['L1', true, false], ['L2', true, true], ['L3', true, false]])
  assert.deepEqual(LOAD_CHECKS.map(([id]) => id), ['L1', 'L2', 'L3'])
  assert.deepEqual(judgeThresholds(r.load, {}).thresholds.skipped, true, 'an empty object sets nothing')
})

test('the recorded report re-checked: exit 0 as it ran and with thresholds it met', () => {
  const r = recorded()
  assert.equal(r.exit_code, 0)
  assert.deepEqual(r.checks.filter(c => c.id.startsWith('L')).map(c => [c.id, c.ok]), [['L1', true], ['L2', true], ['L3', true]])
  const as = recheckReport(r)
  assert.equal(as.exit_code, 0)
  assert.deepEqual(as.failed, [])
  assert.equal(as.checks.find(c => c.id === 'L2').skipped, true)
  const withMet = recheckReport(r, { thresholds: met })
  assert.equal(withMet.exit_code, 0)
  assert.equal(withMet.thresholds.results.length, 10)
  assert.equal(withMet.checks.find(c => c.id === 'L2').skipped, undefined)
})

test('the recorded report re-checked with one threshold made too tight: exit 1 on L2 alone', () => {
  const r = recorded()
  const p95 = r.load.groups['pos-events'].p95
  const tight = { ...met, p95_ms: { ...met.p95_ms, 'pos-events': Math.floor(p95 / 2) } }
  const out = recheckReport(r, { thresholds: tight })
  assert.equal(out.exit_code, 1)
  assert.deepEqual(out.failed, ['L2'])
  assert.deepEqual(out.mismatches, [{ check: 'L2', what: 'p95_ms.pos-events', expected: '<= ' + Math.floor(p95 / 2), actual: p95, ids: [] }])
  const l2 = out.checks.find(c => c.id === 'L2')
  assert.deepEqual([l2.ok, l2.mismatches, l2.not_server], [false, 1, undefined])
  assert.deepEqual(out.checks.filter(c => !c.ok).map(c => c.id), ['L2'], 'every other check as recorded')
  assert.equal(out.thresholds.runner_kept_up, true, 'the server\'s figure: the runner kept up')
  // Memory too tight: the busiest API process is named.
  const mem = recheckReport(r, { thresholds: { max_rss_mb: 100 } })
  assert.deepEqual(mem.failed, ['L2'])
  assert.match(mem.mismatches[0].what, /^max_rss_mb \(api-\d+\)$/)
})

// ── L3 over recorded lag figures ──

test('L3: the recorded runner kept up; a lag p99 at 100 ms or more fails', () => {
  const r = recorded()
  assert.ok(r.load.runner.lag_p99 < LAG_P99_LIMIT_MS)
  assert.deepEqual(checkL3(r.load), [])
  for (const lag of [100, 140.5]) {
    const load = clone(r.load)
    load.runner.lag_p99 = lag
    const m = checkL3(load)
    assert.equal(m.length, 1)
    assert.deepEqual([m[0].check, m[0].expected, m[0].actual], ['L3', '< 100', lag])
  }
  const none = clone(r.load)
  none.runner.lag_p99 = null
  assert.equal(checkL3(none)[0].actual, 'not measured')
})

test('L3: late starts at 1% or more of starts fail, under 1% pass', () => {
  const r = recorded()
  const at = (late, starts) => {
    const load = clone(r.load)
    Object.assign(load.runner, { late_starts: late, starts })
    return checkL3(load)
  }
  assert.equal(LATE_SHARE_LIMIT, 0.01)
  assert.deepEqual(at(3, 317), [], '0.95% passes')
  const m = at(4, 317)
  assert.equal(m.length, 1)
  assert.deepEqual([m[0].expected, m[0].actual], ['under 1% of 317', '4 (1.3%)'])
  assert.equal(at(1, 50).length, 1, 'one late start in 50 is 2%')
})

test('L3 failing marks L2\'s failures as not the server\'s, and the report says the run measured the runner', () => {
  const r = recorded()
  r.load.runner.lag_p99 = 180
  r.load.runner.late_starts = 12
  const tight = { p95_ms: { 'pos-events': 1 }, max_429: 0 }
  const out = recheckReport(r, { thresholds: tight })
  assert.equal(out.exit_code, 1)
  assert.deepEqual(out.failed, ['L2', 'L3'])
  const l2 = out.mismatches.filter(m => m.check === 'L2')
  assert.equal(l2.length, 1, 'max_429 was met')
  assert.equal(l2[0].not_server, true)
  assert.match(l2[0].what, /^p95_ms\.pos-events \(not the server's: the runner fell behind, L3\)$/)
  assert.equal(out.mismatches.filter(m => m.check === 'L3').length, 2, 'the lag and the late starts')
  assert.equal(out.checks.find(c => c.id === 'L2').not_server, true)
  assert.equal(out.thresholds.runner_kept_up, false)
  assert.match(out.thresholds.measured, /^the runner/)
  const notes = loadNotes({ ...r.load, thresholds: out.thresholds })
  assert.ok(notes.some(n => /^thresholds: p95_ms\.pos-events .* over 1$/.test(n)), notes.join('\n'))
  assert.equal(notes.at(-1), RUNNER_FELL_BEHIND, 'the L3 verdict is the last line')
  assert.equal(loadFailedHint({ ...r.load, thresholds: out.thresholds }).includes('the runner fell behind (L3)'), true)
  // checkL2 on its own, with the runner keeping up: no mark.
  assert.equal(checkL2([{ threshold: 'max_5xx', limit: 0, value: 2, ok: false }])[0].not_server, undefined)
})

// ── L1 ──

test('L1: the recorded load block has every figure; each one missing is named', () => {
  const r = recorded()
  const ports = Object.keys(r.load.usage.processes).filter(n => n.startsWith('api-')).map(n => n.slice(4))
  const opts = { made: ['v01', 'v02', 'v03'], sampled: true, ports }
  assert.deepEqual(checkL1(r.load, opts), [])
  const whats = load => checkL1(load, opts).map(m => m.what)
  assert.deepEqual(whats(null), ['the load figures'])
  const gone = clone(r.load)
  gone.all.count = 0
  delete gone.events_per_sec.chain
  delete gone.conflicts.venues.v02
  gone.runner.samples = 0
  delete gone.runner.run
  gone.usage.processes['api-' + ports[1]].samples = 1
  assert.deepEqual(whats(gone), [
    'calls timed by route group', 'events per second', 'conflicts at v02',
    'the runner\'s lag over the service', 'the runner\'s lag over the run', 'the usage of api-' + ports[1],
  ])
  const off = clone(r.load)
  off.usage = { sampled: false, why: 'no sample in usage.csv during the run' }
  assert.deepEqual(checkL1(off, opts).map(m => [m.what, m.actual]), [['each process\'s CPU and memory (the stack\'s sampler)', 'no sample in usage.csv during the run']])
  assert.deepEqual(checkL1(off, { ...opts, sampled: false }), [], 'off a stack the usage is not asked for')
  assert.deepEqual(whats({ ...r.load, venue_address: null }).length, 0)
  assert.deepEqual(checkL1({ ...r.load, venue_address: null }, { ...opts, venueAddress: true }).map(m => m.what), ['the venue address figures'])
})

test('L1: the minutes and the events each fail on their own (S4\'s review round)', () => {
  const r = recorded()
  const opts = { made: ['v01', 'v02', 'v03'] }
  const one = load => checkL1(load, opts).map(m => [m.what, m.actual])
  // Every call timed is in its minute; a minute lost, or none listed, fails alone.
  const short = clone(r.load)
  short.per_minute = short.per_minute.slice(1)
  const lost = r.load.per_minute[0].calls
  assert.deepEqual(one(short), [['calls per minute', `${r.load.all.count - lost} of the ${r.load.all.count} calls timed`]])
  assert.deepEqual(one({ ...r.load, per_minute: [] }), [['calls per minute', `0 of the ${r.load.all.count} calls timed`]])
  // Event posts answered but none accepted: the devices had no event taken, and L1 says so.
  const none = clone(r.load)
  none.events_per_sec.chain = { accepted: 0, seconds: 0, mean_per_sec: 0, peak_per_sec: 0, after_service: 0 }
  assert.deepEqual(one(none), [['events per second', `no event accepted of ${r.load.groups['pos-events'].count} event post(s) answered`]])
  // No event posted at all (a run whose venues never served): nothing to accept, so no failure on it.
  none.groups['pos-events'].count = 0
  assert.deepEqual(one(none), [])
})

test('the log: the L3 verdict always; Postgres\'s summed RSS and a CPU past the cores marked; the failed line\'s hint under load', () => {
  const r = recorded()
  const kept = loadNotes(r.load)
  assert.equal(kept.at(-1), RUNNER_KEPT_UP)
  assert.match(kept[0], /postgres [\d.]+ MB \(its backends' RSS summed, an upper bound, outstanding 280\)/)
  const busy = clone(r.load)
  busy.usage.machine.cpu_peak = 505.3
  busy.usage.processes.postgres.cpu_peak = 411.9
  const line = loadNotes(busy)[0]
  assert.match(line, /the machine 505\.3% \(past 400%: the sampler's timing, outstanding 284\) of 400%/)
  assert.match(line, /cpu 411\.9% \(past 400%: the sampler's timing, outstanding 284\)/)
  assert.doesNotMatch(loadNotes(r.load)[0], /sampler's timing/, 'a figure under the cores is left as it is')
  // A plain run with no 429 or 5xx: no hint. A load run, or one with 429s: the hint, the runner kept up.
  assert.equal(loadFailedHint(r.load), '')
  assert.match(loadFailedHint({ ...r.load, arrivals_x: 3 }), /^This was a load run \(x3; 0 429, 0 5xx\) and the runner kept up \(L3\): 429s, slow route groups and online orders the kitchen screen had not finished in time are where the server bent under the load, not a wrong figure\. Read the report's load block/)
  assert.match(loadFailedHint(r.load, { venueAddress: true }), /^This was a load run \(one address a venue; /)
  const bent = clone(r.load)
  bent.groups.card.s429 = 12
  assert.match(loadFailedHint(bent), /^The stack answered 12 429 and 0 5xx and the runner kept up \(L3\)/)
})

test('checkLoad: L1 first, then L2 and L3; the rows, and failedList names L2', () => {
  const r = recorded()
  const tight = { max_runner_lag_p99_ms: r.load.runner.lag_p99 / 2 }
  const c = checkLoad(r.load, { thresholds: tight, made: ['v01', 'v02', 'v03'] })
  assert.deepEqual(c.mismatches.map(m => m.check), ['L2'])
  assert.equal(c.thresholds.set, tight)
  const missing = checkLoad({ ...r.load, per_minute: [] }, { thresholds: tight })
  assert.deepEqual(missing.mismatches.map(m => m.check), ['L1', 'L2'])
  const rows = loadCheckRows(c.mismatches, c.thresholds)
  assert.deepEqual(rows.map(x => [x.id, x.ok, x.mismatches]), [['L1', true, 0], ['L2', false, 1], ['L3', true, 0]])
  assert.deepEqual(failedList({ runMismatches: c.mismatches }), ['L2'])
})
