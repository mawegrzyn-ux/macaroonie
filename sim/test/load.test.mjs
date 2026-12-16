// Load mode's figures (docs/SIMULATOR.md 9.5, S4 stories 1, 4 and 5): route
// groups, percentiles from the latency histograms, the client's record per
// group and per minute, accepted events per second (mean and peak over 10 s),
// refusals, conflicts and duplicates, the runner's event-loop lag (a fake
// histogram and one short live block) and late starts, and the report's
// `load` block.

import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { GROUPS, LATENCY_BOUNDS, actor, addTime, bucketOf, latencySummary, makeClient, makeHistogram, mergeHistogram, percentile, routeGroup } from '../lib/http.mjs'
import {
  LATE_MS, acceptedTimes, conflictsPerVenue, duplicates, eventRate, eventsPerSec, lagFigures, latencyAll, latencyByGroup,
  loadFigures, loadLine, makeStarts, noteStart, peakCount, perMinute, refusedByCode, startLagMonitor, sumStarts,
} from '../lib/load.mjs'
import { makeLedger, recordResults } from '../lib/ledger.mjs'

const realFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = realFetch })

// ── Route groups ──

test('every call has a route group: the nine the design names', () => {
  assert.deepEqual(GROUPS, ['widget', 'office', 'pos-events', 'pos-sync', 'kitchen-sync', 'card', 'pairing', 'order-api', 'reports'])
  const cases = [
    ['GET', '/widget-api/venues/V/slots?date=2026-12-18&covers=2', 'widget'],
    ['POST', '/widget-api/venues/V/holds', 'widget'],
    ['GET', '/order-api/sim-venue-01/menu', 'order-api'],
    ['POST', '/pos-api/events', 'pos-events'],
    ['GET', '/pos-api/events', 'pos-sync'],
    ['GET', '/pos-api/sync?since=0', 'pos-sync'],
    ['GET', '/pos-api/config', 'pos-sync'],
    ['GET', '/pos-api/reports/day?day_id=D', 'pos-sync'],
    ['GET', '/pos-api/kitchen/sync?since=0', 'kitchen-sync'],
    ['POST', '/pos-api/card/payments', 'card'],
    ['GET', '/pos-api/card/payments/P', 'card'],
    ['POST', '/pos-api/pairings/claim', 'pairing'],
    ['POST', '/api/pos/venues/V/link', 'pairing'],
    ['POST', '/api/reports/preview', 'reports'],
    ['GET', '/api/forecast/sales?from=a&to=b', 'reports'],
    ['GET', '/api/pos/venues/V/checks?limit=500', 'office'],
    ['PATCH', '/api/bookings/B/status', 'office'],
    ['GET', '/api/me', 'office'],
  ]
  for (const [m, p, g] of cases) assert.equal(routeGroup(m, p), g, m + ' ' + p)
})

// ── Histograms and percentiles ──

test('the buckets: logarithmic from 1 ms to 30 s, each about 12% wider, then one past 30 s', () => {
  assert.equal(LATENCY_BOUNDS[0], 1)
  assert.equal(LATENCY_BOUNDS[LATENCY_BOUNDS.length - 1], 30000)
  for (let i = 1; i < LATENCY_BOUNDS.length - 1; i++) {
    assert.ok(Math.abs(LATENCY_BOUNDS[i] / LATENCY_BOUNDS[i - 1] - 10 ** (1 / 20)) < 1e-9)
  }
  assert.equal(makeHistogram().counts.length, LATENCY_BOUNDS.length + 1)
  assert.equal(bucketOf(0), 0)
  assert.equal(bucketOf(1), 0)
  assert.equal(bucketOf(1.01), 1)
  assert.equal(bucketOf(30000), LATENCY_BOUNDS.length - 1)
  assert.equal(bucketOf(30001), LATENCY_BOUNDS.length)
})

test('percentiles from a histogram are within one bucket of the true value, and never past the slowest call', () => {
  const h = makeHistogram()
  for (let ms = 1; ms <= 1000; ms++) addTime(h, ms)
  assert.equal(h.count, 1000)
  for (const [p, truth] of [[50, 500], [95, 950], [99, 990]]) {
    const got = percentile(h, p)
    assert.ok(got >= truth && got <= truth * 10 ** (1 / 20) + 1e-9, `p${p}: ${got} for ${truth}`)
  }
  assert.equal(percentile(h, 100), 1000, 'the top bucket is capped by the max')
  const s = latencySummary(h)
  assert.deepEqual(Object.keys(s), ['count', 'p50', 'p95', 'p99', 'max', 'mean'])
  assert.equal(s.max, 1000)
  assert.equal(s.mean, 500.5)
  // One call: every percentile is that call.
  const one = addTime(makeHistogram(), 3.2)
  assert.equal(percentile(one, 50), 3.2)
  assert.equal(percentile(one, 99), 3.2)
  // Past 30 s: the overflow bucket gives the max.
  const slow = addTime(addTime(makeHistogram(), 10), 45000)
  assert.equal(percentile(slow, 99), 45000)
  // Empty: no figures.
  assert.deepEqual(latencySummary(makeHistogram()), { count: 0, p50: null, p95: null, p99: null, max: null, mean: null })
  assert.equal(percentile(null, 50), null)
})

test('histograms merge by bucket', () => {
  const a = makeHistogram(), b = makeHistogram()
  for (let i = 0; i < 90; i++) addTime(a, 5)
  for (let i = 0; i < 10; i++) addTime(b, 800)
  const m = mergeHistogram(mergeHistogram(makeHistogram(), a), b)
  assert.equal(m.count, 100)
  assert.equal(m.max, 800)
  assert.equal(percentile(m, 50), LATENCY_BOUNDS[bucketOf(5)], 'the bucket\'s upper bound')
  assert.ok(percentile(m, 50) >= 5 && percentile(m, 50) < 5 * 10 ** (1 / 20))
  assert.equal(percentile(m, 95), 800, 'the top bucket is capped by the max')
})

// ── The client's record per group and per minute ──

test('the client times each call into its group, with 429s, 5xx and unexpected answers per group and per minute', async () => {
  globalThis.fetch = async url => {
    const p = new URL(url).pathname
    const status = p.endsWith('/busy') ? 429 : p.endsWith('/broken') ? 500 : p.endsWith('/odd') ? 422 : 200
    return { status, headers: { get: () => null }, text: async () => '{}' }
  }
  const record = { errors: [], counts: { calls: 0, byStatus: {} } }
  const http = makeClient({ bases: ['http://127.0.0.1:3151'], record })
  const who = actor('v01/till', 0, 0)
  await http.call(who, 'POST', '/pos-api/events', { body: {} })
  await http.call(who, 'POST', '/pos-api/events', { body: {} })
  await http.call(who, 'GET', '/widget-api/venues/V')
  await assert.rejects(http.call(who, 'GET', '/widget-api/busy'))
  await assert.rejects(http.call(who, 'GET', '/pos-api/kitchen/broken'))
  await assert.rejects(http.call(who, 'GET', '/api/odd'))
  const g = record.groups
  assert.equal(g['pos-events'].hist.count, 2)
  assert.equal(g.widget.hist.count, 2)
  assert.equal(g.widget.s429, 1)
  assert.equal(g.widget.unexpected, 0, 'a 429 is counted as a 429, not as unexpected')
  assert.equal(g['kitchen-sync'].s5xx, 1)
  assert.equal(g.office.unexpected, 1)
  const figures = latencyByGroup(record)
  assert.deepEqual(Object.keys(figures), GROUPS, 'every group, in order, even with no calls')
  assert.equal(figures.card.count, 0)
  assert.equal(figures.card.p95, null)
  assert.equal(figures['pos-events'].count, 2)
  assert.ok(figures['pos-events'].p50 >= 0)
  assert.equal(latencyAll(record).count, 6)
  const minutes = perMinute(record)
  assert.ok(minutes.length >= 1 && minutes.length <= 2)
  assert.equal(minutes.reduce((s, m) => s + m.calls, 0), 6)
  assert.equal(minutes.reduce((s, m) => s + m.s429, 0), 1)
  assert.equal(minutes.reduce((s, m) => s + m.s5xx, 0), 1)
  assert.equal(minutes.reduce((s, m) => s + (m.groups.widget?.s429 || 0), 0), 1)
  assert.equal(minutes[0].minute, 0)
})

test('per minute: a minute with no call is listed with zeros', () => {
  const record = { minutes: { 1000: { calls: 3, s429: 1, s5xx: 0, groups: { widget: { calls: 3, s429: 1, s5xx: 0 } } }, 1002: { calls: 1, s429: 0, s5xx: 1, groups: { office: { calls: 1, s429: 0, s5xx: 1 } } } } }
  const out = perMinute(record)
  assert.deepEqual(out.map(m => [m.minute, m.calls, m.s429, m.s5xx]), [[0, 3, 1, 0], [1, 0, 0, 0], [2, 1, 0, 1]])
  assert.equal(out[0].at, new Date(1000 * 60000).toISOString())
  assert.deepEqual(perMinute({}), [])
})

// ── Events per second ──

test('events per second: the mean over the service and the peak over any 10 s', () => {
  const from = 1_000_000
  const even = Array.from({ length: 100 }, (_, i) => from + (i + 1) * 1000)
  const r = eventRate(even, { from })
  assert.equal(r.accepted, 100)
  assert.equal(r.seconds, 100)
  assert.equal(r.mean_per_sec, 1)
  assert.equal(r.peak_per_sec, 1)
  // A burst of 50 in one second on top: the peak is 5 a second over 10 s.
  const burst = [...even, ...Array.from({ length: 50 }, (_, i) => from + 50_000 + i * 20)]
  assert.equal(eventRate(burst, { from }).peak_per_sec, 6)
  assert.equal(peakCount([0, 9999, 10000, 19999]), 2, 'a 10 s window holds what is under 10 s apart')
  assert.deepEqual(eventRate([], { from }), { accepted: 0, seconds: 0, mean_per_sec: 0, peak_per_sec: 0, after_service: 0 })
  // One event at the service's start: no time to take a mean over.
  assert.equal(eventRate([from], { from }).mean_per_sec, null)
})

test('events per second stay over the service: a close event after its end is counted apart (S4\'s review round)', () => {
  const from = 1_000_000
  const to = from + 100_000
  const service = Array.from({ length: 100 }, (_, i) => from + (i + 1) * 1000)
  // The day closed 60 s after the service ended, once every venue's service was over.
  const r = eventRate([...service, to + 60_000], { from, to })
  assert.deepEqual(r, { accepted: 100, seconds: 100, mean_per_sec: 1, peak_per_sec: 1, after_service: 1 })
  // Without the end (the old reading), the wait for the close pulled the mean down to 0.63.
  assert.equal(eventRate([...service, to + 60_000], { from }).mean_per_sec, 0.63)
  // The window ends at the service's end, not at its last event.
  assert.equal(eventRate(service.slice(0, 50), { from, to }).mean_per_sec, 0.5)
  // Per venue each over its own service, in waves; the chain from the first start to the last end.
  const ledger = (times, close) => ({ events: [...times, close].map(at => ({ ok: true, at })) })
  const wave1 = { n: 1, tag: 'v01', ledger: ledger(service, from + 300_000), service: { from, to } }
  const late = Array.from({ length: 100 }, (_, i) => from + 120_000 + (i + 1) * 1000)
  const wave2 = { n: 2, tag: 'v02', ledger: ledger(late, from + 300_500), service: { from: from + 120_000, to: from + 220_000 } }
  const eps = eventsPerSec([wave1, wave2])
  assert.equal(eps.venues.v01.mean_per_sec, 1, 'the first wave is not taken down by the wait for the last')
  assert.equal(eps.venues.v02.mean_per_sec, 1)
  assert.equal(eps.venues.v01.after_service, 1)
  assert.deepEqual([eps.chain.accepted, eps.chain.seconds, eps.chain.after_service], [200, 220, 2])
  // A venue whose service has not ended leaves the chain without an end.
  const open = eventsPerSec([wave1, { ...wave2, service: { from: from + 120_000, to: null } }])
  assert.equal(open.chain.after_service, 0)
  assert.equal(open.venues.v02.after_service, 0)
})

test('accepted events are the ones not refused and not answered as duplicates; per venue and for the chain', () => {
  const l1 = makeLedger(), l2 = makeLedger()
  const ev = id => ({ id, type: 'line.added', check_id: 'c1' })
  recordResults(l1, 'till', [ev('a'), ev('b'), ev('c')], { results: [{ id: 'a', ok: true, seq: 1 }, { id: 'b', ok: true, seq: 2, duplicate: true }, { id: 'c', ok: false, code: 'closed' }] })
  recordResults(l2, 'till', [ev('d'), ev('e')], { results: [{ id: 'd', ok: true, seq: 3 }, { id: 'e', ok: false, code: 'closed' }] })
  assert.ok(Number.isFinite(l1.events[0].at), 'each answer is timed')
  assert.equal(acceptedTimes(l1).length, 1)
  const worlds = [{ n: 1, tag: 'v01', ledger: l1, service: { from: Date.now() - 10000 } }, { n: 2, tag: 'v02', ledger: l2, service: { from: Date.now() - 5000 } }]
  const eps = eventsPerSec(worlds)
  assert.equal(eps.window_s, 10)
  assert.equal(eps.venues.v01.accepted, 1)
  assert.equal(eps.venues.v02.accepted, 1)
  assert.equal(eps.chain.accepted, 2)
  assert.ok(eps.chain.seconds >= 9.9, 'the chain is timed from the first venue\'s start')
  assert.deepEqual(refusedByCode(worlds), { closed: 2 })
  assert.deepEqual(duplicates(worlds, { groups: { 'pos-events': { retries: 2 }, widget: { retries: 1 } } }), { events: 1, retries: 3 })
})

test('conflicts per venue come from its read-back; a venue not read back has none to count', () => {
  const worlds = [{ n: 1, tag: 'v01', readBack: { conflicts: [{}, {}] } }, { n: 2, tag: 'v02', readBack: { conflicts: [] } }, { n: 3, readBack: null }]
  assert.deepEqual(conflictsPerVenue(worlds), { total: 2, venues: { v01: 2, v02: 0, v03: null } })
})

// ── The runner measured ──

test('lag figures: the monitor\'s tick taken off, never below 0, in ms; none when nothing was sampled', () => {
  const fake = { count: 500, max: 120e6, mean: 12e6, percentile: p => (p === 50 ? 10.2e6 : p === 99 ? 60e6 : 0) }
  assert.deepEqual(lagFigures(fake), { samples: 500, resolution_ms: 10, lag_p50: 0.2, lag_p99: 50, lag_max: 110, lag_mean: 2 })
  const idle = { count: 3, max: 9.9e6, mean: 9.8e6, percentile: () => 9.7e6 }
  assert.deepEqual([lagFigures(idle).lag_p99, lagFigures(idle).lag_max], [0, 0])
  assert.deepEqual(lagFigures(null), { samples: 0, resolution_ms: 10, lag_p50: null, lag_p99: null, lag_max: null, lag_mean: null })
})

test('a live monitor sees a blocked event loop', async () => {
  const m = startLagMonitor()
  await new Promise(resolve => setTimeout(resolve, 60))
  const until = Date.now() + 150
  while (Date.now() < until) { /* the runner blocked for 150 ms */ }
  await new Promise(resolve => setTimeout(resolve, 60))
  const f = m.stop()
  assert.ok(f.samples > 0)
  assert.ok(f.lag_max >= 100, 'a 150 ms block shows: ' + f.lag_max)
  assert.ok(f.lag_p50 < 50, 'most ticks were on time: ' + f.lag_p50)
  assert.deepEqual(m.stop(), f, 'stop() gives the same figures again')
})

test('late starts: past 2 s of real time after the moment; a clock that answers nothing counts as on time', () => {
  assert.equal(LATE_MS, 2000)
  const a = makeStarts(), b = makeStarts()
  for (const v of [0, 1500, 2000, 2500]) noteStart(a, v)
  noteStart(b, undefined)
  noteStart(b, 9000)
  noteStart(null, 9000)
  assert.deepEqual([a.starts, a.late, a.worst_ms], [4, 1, 2500])
  const all = sumStarts([a, b, null])
  assert.deepEqual([all.starts, all.late, all.worst_ms, all.late_share], [6, 2, 9000, 0.3333])
  assert.equal(sumStarts([]).late_share, 0)
})

// ── The report's load block ──

test('the load block: every figure the design names, the x1 hash only when x is not 1', () => {
  const ledger = makeLedger()
  recordResults(ledger, 'till', [{ id: 'a', type: 'x', check_id: 'c' }], { results: [{ id: 'a', ok: true, seq: 1 }] })
  const worlds = [{ n: 1, tag: 'v01', ledger, service: { from: Date.now() - 1000 }, readBack: { conflicts: [] }, starts: makeStarts() }]
  const record = { groups: {}, minutes: {} }
  const runner = { service: { samples: 1, resolution_ms: 10, lag_p50: 0, lag_p99: 3, lag_max: 4, lag_mean: 1 }, run: { samples: 2, resolution_ms: 10, lag_p50: 0, lag_p99: 5, lag_max: 9, lag_mean: 1 } }
  const one = loadFigures({ record, worlds, runner, arrivals: { x: 1, plan_hash_x1: null } })
  assert.deepEqual(Object.keys(one), ['arrivals_x', 'waves', 'groups', 'all', 'per_minute', 'events_per_sec', 'refused_by_code', 'conflicts', 'duplicates', 'runner', 'usage', 'venue_address', 'thresholds'])
  assert.equal(one.venue_address, null, 'no venue address figures without --venue-address')
  assert.equal(one.arrivals_x, 1)
  assert.deepEqual(Object.keys(one.groups), GROUPS)
  assert.equal(one.runner.lag_p99, 3, 'L3 reads the service\'s lag')
  assert.equal(one.runner.run.lag_max, 9)
  assert.equal(one.runner.late_starts, 0)
  assert.equal(one.events_per_sec.venues.v01.accepted, 1)
  const two = loadFigures({ record, worlds, runner, arrivals: { x: 2, plan_hash_x1: '5325ad4512978b5f' }, waves: [{ wave: 1, after_mins: 0, venues: ['v01'] }] })
  assert.equal(two.plan_hash_x1, '5325ad4512978b5f')
  assert.equal(two.waves.length, 1)
  assert.match(loadLine(one), /^load: .*0 429, 0 5xx; events .*runner lag p99 3 ms, max 4 ms, 0 of 0 late$/)
  // Without the runner's figures (the run stopped before the service) the block is still whole.
  const none = loadFigures({ record: {}, worlds: [], arrivals: { x: 1 } })
  assert.equal(none.runner.lag_p99, null)
  assert.equal(none.events_per_sec.chain.accepted, 0)
})
