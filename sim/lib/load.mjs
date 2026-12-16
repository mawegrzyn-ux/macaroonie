// The load figures (docs/SIMULATOR.md 9.5, S4 stories 1, 4 and 5), in every
// run's report: the time of every call by route group (http.mjs keeps the
// histograms), 429s and 5xx per group and per minute, accepted events per
// second per venue and for the chain (mean, and the peak over 10 s), refused
// events by code, conflicts per venue, duplicate answers, and the runner
// measured: its event-loop lag (monitorEventLoopDelay) and its late starts (a
// party or order that began more than 2 s of real time after its moment).
// From S4 part 2 also how close each venue's one address came to the API's
// limit (--venue-address, story 9), the thresholds a scenario may set, and
// the checks L1 to L3 (9.7; story 7). The usage of each process is
// report.mjs's (it reads the stack's usage.csv).
// The only sim file allowed node:perf_hooks (boundary.test.mjs and the sim
// area's imports key in areas.json hold this).

import { monitorEventLoopDelay } from 'node:perf_hooks'
import { GROUPS, ipOf, latencySummary, makeHistogram, mergeHistogram } from './http.mjs'
import { API_LIMIT } from './addresses.mjs'

/** A party or order that began more than this many real ms after its moment started late (L3). */
export const LATE_MS = 2000
/** The event-loop monitor's tick, in ms (Node's default). */
export const LAG_RESOLUTION_MS = 10
/** The window the peak rate is taken over. */
export const PEAK_WINDOW_MS = 10000

const tagOf = w => w.tag || 'v' + String(w.n).padStart(2, '0')
const round1 = v => Math.round(v * 10) / 10
const round2 = v => Math.round(v * 100) / 100

// ── The runner's event-loop lag ──

/**
 * The lag figures from an event-loop delay histogram (perf_hooks: values in
 * ns, with percentile(), max, mean and count). The monitor records the time
 * between its ticks, so a loop that keeps up reads about the resolution
 * (10 ms): the lag is each value less the resolution, never below 0. In ms,
 * as the report names them (9.5: lag_p99, lag_max).
 */
export function lagFigures(h, resolutionMs = LAG_RESOLUTION_MS) {
  const samples = Number(h?.count) || 0
  const none = { samples: 0, resolution_ms: resolutionMs, lag_p50: null, lag_p99: null, lag_max: null, lag_mean: null }
  if (!samples) return none
  const lag = ns => (Number.isFinite(ns) ? Math.max(0, round1(ns / 1e6 - resolutionMs)) : null)
  return {
    samples, resolution_ms: resolutionMs,
    lag_p50: lag(h.percentile(50)), lag_p99: lag(h.percentile(99)), lag_max: lag(h.max), lag_mean: lag(h.mean),
  }
}

/** Starts measuring the runner's event loop; stop() ends it and gives lagFigures() (the same each time). */
export function startLagMonitor({ resolution = LAG_RESOLUTION_MS } = {}) {
  const h = monitorEventLoopDelay({ resolution })
  h.enable()
  let figures = null
  return {
    stop() {
      if (!figures) {
        h.disable()
        figures = lagFigures(h, resolution)
      }
      return figures
    },
  }
}

// ── Late starts ──

/** A count of starts: how many, how many began more than lateMs after their moment, the latest. */
export function makeStarts(lateMs = LATE_MS) {
  return { starts: 0, late: 0, worst_ms: 0, late_ms: lateMs }
}

/** One party or order began, lateBy real ms after its moment (clock.until()'s answer). */
export function noteStart(st, lateBy) {
  if (!st) return
  st.starts++
  const v = Number(lateBy)
  if (!Number.isFinite(v)) return
  if (v > st.late_ms) st.late++
  if (v > st.worst_ms) st.worst_ms = Math.round(v)
}

/** Every venue's starts together, with the share that began late. */
export function sumStarts(list, lateMs = LATE_MS) {
  const out = makeStarts(lateMs)
  for (const s of list.filter(Boolean)) {
    out.starts += s.starts
    out.late += s.late
    out.worst_ms = Math.max(out.worst_ms, s.worst_ms)
  }
  return { ...out, late_share: out.starts ? round2((out.late / out.starts) * 100) / 100 : 0 }
}

// ── Rates ──

/** The most of `times` (ms, sorted) inside any window of windowMs. */
export function peakCount(times, windowMs = PEAK_WINDOW_MS) {
  let most = 0
  for (let lo = 0, hi = 0; hi < times.length; hi++) {
    while (times[hi] - times[lo] >= windowMs) lo++
    most = Math.max(most, hi - lo + 1)
  }
  return most
}

/**
 * Accepted events per second from their times (ms), over the service: the
 * mean from `from` (the service's start) to `to` (its end; without one, the
 * last event), and the peak over any 10 s. Events after `to` (the kitchen
 * finishing its last rounds after the last guest has gone, and the close,
 * which waits for every venue's service to end) are not in either and are
 * counted apart (S4's review round).
 * Returns { accepted, seconds, mean_per_sec, peak_per_sec, after_service }.
 */
export function eventRate(times, { from = null, to = null, windowMs = PEAK_WINDOW_MS } = {}) {
  const all = times.filter(Number.isFinite).sort((a, b) => a - b)
  const sorted = to != null ? all.filter(t => t <= to) : all
  const after = all.length - sorted.length
  if (!sorted.length) return { accepted: 0, seconds: 0, mean_per_sec: 0, peak_per_sec: 0, after_service: after }
  const start = from != null ? Math.min(from, sorted[0]) : sorted[0]
  const end = to != null ? to : sorted[sorted.length - 1]
  const seconds = Math.max(0, (end - start) / 1000)
  return {
    accepted: sorted.length,
    seconds: round1(seconds),
    mean_per_sec: seconds > 0 ? round2(sorted.length / seconds) : null,
    peak_per_sec: round2(peakCount(sorted, windowMs) / (windowMs / 1000)),
    after_service: after,
  }
}

/** The times of a ledger's accepted events (not refused, not answered as a duplicate). */
export function acceptedTimes(ledger) {
  return (ledger?.events || []).filter(e => e.ok && !e.duplicate && e.at != null).map(e => e.at)
}

/**
 * Accepted events per second, per venue (by its tag) and for the chain (S4
 * story 4): each venue's over its own service window (its wave's start to
 * the end of its service), the chain's from the first start to the last
 * service's end, each with the events after it counted apart: { chain,
 * venues }. A venue whose service did not end has no end, and then neither
 * has the chain's.
 */
export function eventsPerSec(worlds) {
  const venues = {}
  const all = []
  let from = null
  let to = null
  let open = false
  for (const w of worlds) {
    const times = acceptedTimes(w.ledger)
    const start = w.service?.from ?? null
    const end = w.service?.to ?? null
    venues[tagOf(w)] = eventRate(times, { from: start, to: end })
    all.push(...times)
    if (start != null) from = from == null ? start : Math.min(from, start)
    if (w.service && end == null) open = true
    if (end != null) to = to == null ? end : Math.max(to, end)
  }
  return { window_s: PEAK_WINDOW_MS / 1000, chain: eventRate(all, { from, to: open ? null : to }), venues }
}

// ── Calls by group and by minute ──

/**
 * Each route group's figures (all of them, in order, so the shape never
 * changes): count, p50, p95, p99, max and mean in ms, 429s, 5xx, other
 * unexpected answers, calls with no answer and network retries.
 */
export function latencyByGroup(record) {
  const names = [...GROUPS, ...Object.keys(record?.groups || {}).filter(g => !GROUPS.includes(g))]
  const out = {}
  for (const g of names) {
    const x = record?.groups?.[g]
    out[g] = {
      ...latencySummary(x?.hist || makeHistogram()),
      s429: x?.s429 || 0, s5xx: x?.s5xx || 0, unexpected: x?.unexpected || 0, no_answer: x?.no_answer || 0, retries: x?.retries || 0,
    }
  }
  return out
}

/** Every group's calls together, as latencySummary() gives them. */
export function latencyAll(record) {
  const h = makeHistogram()
  for (const x of Object.values(record?.groups || {})) mergeHistogram(h, x.hist)
  return latencySummary(h)
}

/**
 * Calls, 429s and 5xx per real minute of the run, each with its groups' own
 * (minute 0 is the first minute with a call; a minute with none is listed
 * with zeros).
 */
export function perMinute(record) {
  const keys = Object.keys(record?.minutes || {}).map(Number).sort((a, b) => a - b)
  if (!keys.length) return []
  const out = []
  for (let k = keys[0]; k <= keys[keys.length - 1]; k++) {
    const m = record.minutes[k] || { calls: 0, s429: 0, s5xx: 0, groups: {} }
    const groups = {}
    for (const g of [...GROUPS, ...Object.keys(m.groups).filter(x => !GROUPS.includes(x))]) if (m.groups[g]) groups[g] = { ...m.groups[g] }
    out.push({ minute: k - keys[0], at: new Date(k * 60000).toISOString(), calls: m.calls, s429: m.s429, s5xx: m.s5xx, groups })
  }
  return out
}

// ── Refusals, conflicts and duplicates ──

/** Refused events by their code, over every venue. */
export function refusedByCode(worlds) {
  const out = {}
  for (const w of worlds) for (const r of w.ledger?.refused || []) out[r.code ?? 'none'] = (out[r.code ?? 'none'] || 0) + 1
  return out
}

/** Conflicts per venue as its read-back found them (null when not read), and the total. */
export function conflictsPerVenue(worlds) {
  const venues = {}
  let total = 0
  for (const w of worlds) {
    const list = w.readBack?.conflicts
    venues[tagOf(w)] = Array.isArray(list) ? list.length : null
    if (Array.isArray(list)) total += list.length
  }
  return { total, venues }
}

/** Duplicate answers: events the server answered as already taken (resent after a network fault), and the client's network retries. */
export function duplicates(worlds, record) {
  const events = worlds.reduce((s, w) => s + (w.ledger?.events || []).filter(e => e.duplicate).length, 0)
  const retries = Object.values(record?.groups || {}).reduce((s, g) => s + (g.retries || 0), 0)
  return { events, retries }
}

// ── The report's load block ──

/**
 * The report's `load` (9.5, report additions), in every run. record: the
 * client's; worlds: each venue's, after its read-back; runner: { service:
 * lagFigures() over the service, run: over the whole run }; arrivals: {
 * x, plan_hash_x1 }; waves: chain.waves (each wave's start and venues).
 */
export function loadFigures({ record, worlds, runner = {}, arrivals = { x: 1 }, waves = null, usage = null, bases = [] }) {
  const starts = sumStarts(worlds.map(w => w.starts))
  const lag = runner.service || lagFigures(null)
  return {
    arrivals_x: arrivals.x,
    ...(arrivals.x !== 1 ? { plan_hash_x1: arrivals.plan_hash_x1 ?? null } : {}),
    waves: waves || null,
    groups: latencyByGroup(record),
    all: latencyAll(record),
    per_minute: perMinute(record),
    events_per_sec: eventsPerSec(worlds),
    refused_by_code: refusedByCode(worlds),
    conflicts: conflictsPerVenue(worlds),
    duplicates: duplicates(worlds, record),
    runner: {
      ...lag,
      run: runner.run || null,
      starts: starts.starts, late_starts: starts.late, late_share: starts.late_share, worst_late_ms: starts.worst_ms, late_ms: starts.late_ms,
    },
    // Each process's CPU and memory from the stack's sampler (S4 story 6;
    // report.mjs usageOf()), or { sampled: false, why } off a stack.
    usage,
    // How close each venue's one address came to 200 a minute per process
    // (--venue-address, story 9); null without it.
    venue_address: venueAddressFigures({ record, worlds, bases }),
    // The scenario's thresholds and how each did (L2), set by checkLoad().
    thresholds: null,
  }
}

// ── The venue's one address (--venue-address, S4 story 9) ──

const pct1 = (v, of) => (of ? Math.round((v / of) * 1000) / 10 : null)

/**
 * How close each venue's one address came to the API's limit of 200 calls a
 * minute per address, per process (9.5 story 9), when every device of a
 * venue sends it: per venue, its devices' calls from that address in each
 * real minute, by base (each device is pinned to one; the limit counts per
 * process), the busiest minute on any base and its share of the limit, the
 * base it was on, the devices on each base, their 429s, and the plan's
 * busiest minute of those devices summed per base (an upper bound: their
 * busiest minutes need not fall together). Every call from the address is
 * counted, those to routes with a limit of their own (pairing, a card
 * payment) too, so the figure may sit a little above what the 200 counts.
 * Null without --venue-address.
 */
export function venueAddressFigures({ record, worlds, bases = [], limit = API_LIMIT }) {
  const shared = worlds.filter(w => w.addresses?.shared)
  if (!shared.length) return null
  const venues = {}
  for (const w of shared) {
    const ip = ipOf(w.addresses.shared.address)
    const byBase = {}
    for (const [name, a] of Object.entries(record?.actors || {})) {
      if (!name.startsWith(w.tag + '/') || !a.addresses.includes(ip)) continue
      const role = name.slice(w.tag.length + 1)
      const b = byBase[a.base] || (byBase[a.base] = { base: bases[a.base] ?? a.base, devices: [], minutes: {}, calls: 0, s429: 0, planned_peak: 0 })
      b.devices.push(role)
      b.planned_peak += w.peaks?.[role] || 0
      const busy = record.load?.[name]
      for (const [m, n] of Object.entries(busy?.byAddress?.[ip] || {})) {
        b.minutes[m] = (b.minutes[m] || 0) + n
        b.calls += n
      }
      b.s429 += busy?.s429 || 0
    }
    const list = Object.values(byBase).map(b => ({
      base: b.base, devices: b.devices.sort(), calls: b.calls,
      peak_per_min: Math.max(0, ...Object.values(b.minutes)), planned_peak: b.planned_peak, s429: b.s429,
    }))
    const top = list.reduce((best, b) => (!best || b.peak_per_min > best.peak_per_min ? b : best), null)
    venues[w.tag] = {
      address: ip,
      peak_per_min: top?.peak_per_min ?? 0,
      of_limit: pct1(top?.peak_per_min ?? 0, limit),
      base: top?.base ?? null,
      s429: list.reduce((s, b) => s + b.s429, 0),
      by_base: list,
    }
  }
  const rows = Object.entries(venues)
  const busiest = rows.reduce((best, r) => (!best || r[1].peak_per_min > best[1].peak_per_min ? r : best), null)
  return {
    limit,
    peak_per_min: busiest ? busiest[1].peak_per_min : 0,
    of_limit: busiest ? busiest[1].of_limit : 0,
    busiest: busiest ? busiest[0] : null,
    s429: rows.reduce((s, [, v]) => s + v.s429, 0),
    venues,
  }
}

// ── Thresholds and L1 to L3 (9.7, S4 story 7) ──

/**
 * The thresholds a scenario may set in load.thresholds (L2). p95_ms and
 * p99_ms: per route group (or `all`, every call), in ms; max_5xx, max_429:
 * answers over the run; max_refused: refused events; max_runner_lag_p99_ms:
 * the runner's lag over the service; max_rss_mb: the most any API process
 * used (the stack's sampler). A figure at or under its threshold meets it.
 */
export const THRESHOLD_KEYS = ['p95_ms', 'p99_ms', 'max_5xx', 'max_429', 'max_refused', 'max_runner_lag_p99_ms', 'max_rss_mb']
const GROUP_THRESHOLDS = ['p95_ms', 'p99_ms']
const COUNT_THRESHOLDS = ['max_5xx', 'max_429', 'max_refused']

/** What is wrong with a scenario's load.thresholds, as sentences (none when it is left out). */
export function thresholdsProblems(t) {
  if (t === undefined || t === null) return []
  if (typeof t !== 'object' || Array.isArray(t)) return ['load.thresholds is an object (' + THRESHOLD_KEYS.join(', ') + ')']
  const out = []
  const groups = [...GROUPS, 'all']
  for (const [k, v] of Object.entries(t)) {
    if (!THRESHOLD_KEYS.includes(k)) { out.push(`load.thresholds.${k} is not a threshold (${THRESHOLD_KEYS.join(', ')})`); continue }
    if (GROUP_THRESHOLDS.includes(k)) {
      if (!v || typeof v !== 'object' || Array.isArray(v) || !Object.keys(v).length) {
        out.push(`load.thresholds.${k} is route groups and their ms, as {"pos-events": 400}`)
        continue
      }
      for (const [g, ms] of Object.entries(v)) {
        if (!groups.includes(g)) out.push(`load.thresholds.${k}.${g} is not a route group (${groups.join(', ')})`)
        if (!(typeof ms === 'number' && Number.isFinite(ms) && ms > 0)) out.push(`load.thresholds.${k}.${g} is a number of ms above 0`)
      }
    } else if (COUNT_THRESHOLDS.includes(k)) {
      if (!(Number.isInteger(v) && v >= 0)) out.push(`load.thresholds.${k} is a whole number, 0 or more`)
    } else if (!(typeof v === 'number' && Number.isFinite(v) && v > 0)) {
      out.push(`load.thresholds.${k} is a number above 0`)
    }
  }
  return out
}

const sumOf = (obj, key) => Object.values(obj || {}).reduce((s, g) => s + (Number(g?.[key]) || 0), 0)

/** The API processes' busiest memory in the sampler's summary: { value (MB), process } or null. */
function apiRssPeak(usage) {
  if (!usage?.sampled) return null
  let top = null
  for (const [name, p] of Object.entries(usage.processes || {})) {
    if (!name.startsWith('api-') || p.rss_peak == null) continue
    if (!top || p.rss_peak > top.value) top = { value: p.rss_peak, process: name }
  }
  return top
}

/**
 * Each threshold the scenario sets against the run's figures (L2): [{
 * threshold, limit, value, ok, why? }], in THRESHOLD_KEYS order. A figure
 * the run has none of (a group with no calls, a lag not measured, a run off
 * a stack for max_rss_mb) does not meet its threshold, with the reason.
 */
export function thresholdResults(load, t) {
  const out = []
  if (!t) return out
  const row = (threshold, limit, value, why = null) => out.push({ threshold, limit, value, ok: value != null && value <= limit, ...(value == null && why ? { why } : {}) })
  for (const k of THRESHOLD_KEYS) {
    const v = t[k]
    if (v === undefined) continue
    if (GROUP_THRESHOLDS.includes(k)) {
      const p = k === 'p95_ms' ? 'p95' : 'p99'
      for (const [g, ms] of Object.entries(v)) {
        const fig = g === 'all' ? load?.all : load?.groups?.[g]
        row(`${k}.${g}`, ms, fig?.count ? fig[p] : null, 'no calls in the group')
      }
    } else if (k === 'max_5xx') row(k, v, load?.groups ? sumOf(load.groups, 's5xx') : null, 'no route groups')
    else if (k === 'max_429') row(k, v, load?.groups ? sumOf(load.groups, 's429') : null, 'no route groups')
    else if (k === 'max_refused') row(k, v, load?.refused_by_code ? Object.values(load.refused_by_code).reduce((s, n) => s + n, 0) : null, 'refusals not counted')
    else if (k === 'max_runner_lag_p99_ms') row(k, v, load?.runner?.lag_p99 ?? null, 'the runner\'s lag was not measured')
    else if (k === 'max_rss_mb') {
      const top = apiRssPeak(load?.usage)
      row(k, v, top ? top.value : null, 'no usage sampled (run it under stack.sh run)')
      if (top) out[out.length - 1].process = top.process
    }
  }
  return out
}

/** The load checks, in the report's order (9.7). */
export const LOAD_CHECKS = [
  ['L1', 'Load figures'],
  ['L2', 'Thresholds'],
  ['L3', 'The runner kept up'],
]
/** L3: the runner's lag p99 over the service must be under this (ms) ... */
export const LAG_P99_LIMIT_MS = 100
/** ... and fewer than this share of parties and orders may start late. */
export const LATE_SHARE_LIMIT = 0.01

/**
 * L1: every figure in `load` was gathered. Calls timed, and every one of
 * them in its minute (the minutes' calls add up to the calls timed); events
 * per second, with at least one event accepted when the devices posted any
 * (an event post answered); conflicts read back at every venue made (`made`:
 * their tags); the runner's lag over the service and the run; with `sampled`
 * (a run under stack.sh run) each API process's usage, at `ports`, sampled
 * at least twice; with `venueAddress` the venue address figures. (S4's
 * review round: the minutes and the events each fail on their own now.)
 */
export function checkL1(load, { made = [], sampled = false, ports = [], venueAddress = false } = {}) {
  const out = []
  const miss = (what, actual = 'not gathered') => out.push({ check: 'L1', what, expected: 'gathered', actual, ids: [] })
  if (!load) { miss('the load figures'); return out }
  const timed = load.all?.count || 0
  if (!(timed > 0)) miss('calls timed by route group', 'no call timed')
  const inMinutes = (load.per_minute || []).reduce((s, m) => s + (Number(m?.calls) || 0), 0)
  if (timed > 0 && inMinutes !== timed) miss('calls per minute', `${inMinutes} of the ${timed} calls timed`)
  const posted = load.groups?.['pos-events']?.count || 0
  if (!load.events_per_sec?.chain) miss('events per second')
  else if (posted > 0 && !(load.events_per_sec.chain.accepted > 0)) miss('events per second', `no event accepted of ${posted} event post(s) answered`)
  for (const tag of made) if (load.conflicts?.venues?.[tag] == null) miss('conflicts at ' + tag, 'not read back')
  if (!(load.runner?.samples > 0)) miss('the runner\'s lag over the service', 'not measured')
  if (!(load.runner?.run?.samples > 0)) miss('the runner\'s lag over the run', 'not measured')
  if (sampled) {
    if (!load.usage?.sampled) miss('each process\'s CPU and memory (the stack\'s sampler)', load.usage?.why || 'not sampled')
    else for (const p of ports) if (!(load.usage.processes?.['api-' + p]?.samples >= 2)) miss('the usage of api-' + p, 'not sampled twice')
  }
  if (venueAddress && !load.venue_address) miss('the venue address figures')
  return out
}

/**
 * L3: the runner kept up. Its event-loop lag p99 over the service is under
 * 100 ms and under 1% of the parties and orders started late (more than 2 s
 * after their moment). A lag not measured fails: the run cannot show it.
 */
export function checkL3(load) {
  const out = []
  const r = load?.runner
  const lag = r?.lag_p99
  if (lag == null || !(lag < LAG_P99_LIMIT_MS)) {
    out.push({ check: 'L3', what: 'the runner\'s event-loop lag p99 over the service (ms)', expected: '< ' + LAG_P99_LIMIT_MS, actual: lag ?? 'not measured', ids: [] })
  }
  const starts = r?.starts || 0
  const late = r?.late_starts || 0
  if (late && !(late < starts * LATE_SHARE_LIMIT)) {
    out.push({ check: 'L3', what: `parties and orders that started more than ${r?.late_ms ?? LATE_MS} ms after their moment`, expected: `under ${LATE_SHARE_LIMIT * 100}% of ${starts}`, actual: `${late} (${pct1(late, starts)}%)`, ids: [] })
  }
  return out
}

/**
 * L2: each threshold the scenario sets is met; with none set, skipped. When
 * the runner did not keep up (L3 failed), each failure is marked as not the
 * server's (not_server, and said in `what`): the run measured the runner.
 */
export function checkL2(results, { runnerKeptUp = true } = {}) {
  return results.filter(r => !r.ok).map(r => ({
    check: 'L2',
    what: r.threshold + (r.process ? ' (' + r.process + ')' : '') + (runnerKeptUp ? '' : ' (not the server\'s: the runner fell behind, L3)'),
    expected: '<= ' + r.limit,
    actual: r.value ?? r.why ?? null,
    ids: [],
    ...(runnerKeptUp ? {} : { not_server: true }),
  }))
}

/**
 * L2 and L3 over a load block and thresholds (the scenario's load.thresholds,
 * or null). Returns { mismatches, thresholds }: the second is the report's
 * load.thresholds: what was set, each threshold's result, whether L2 was
 * skipped (none set), whether the runner kept up (L3) and so whether the
 * figures measured the server or the runner.
 */
export function judgeThresholds(load, thresholds = null) {
  const l3 = checkL3(load)
  const kept = l3.length === 0
  const set = thresholds && Object.keys(thresholds).length ? thresholds : null
  const results = thresholdResults(load, set)
  return {
    mismatches: [...checkL2(results, { runnerKeptUp: kept }), ...l3],
    thresholds: {
      set, skipped: !set, results,
      runner_kept_up: kept,
      measured: kept ? 'the server' : 'the runner: it fell behind (L3), so L2\'s failures are not the server\'s',
    },
  }
}

/** L1 to L3 over a run's load block (9.7): judgeThresholds() with L1 first (its options as checkL1()'s). */
export function checkLoad(load, { thresholds = null, ...l1 } = {}) {
  const j = judgeThresholds(load, thresholds)
  return { mismatches: [...checkL1(load, l1), ...j.mismatches], thresholds: j.thresholds }
}

/** The L1 to L3 rows of the report's checks: L2 skipped when no threshold is set, and marked not the server's when L3 failed. */
export function loadCheckRows(mismatches, thresholds = null) {
  return LOAD_CHECKS.map(([id, name]) => {
    const mine = mismatches.filter(m => m.check === id)
    const row = { id, name, ok: mine.length === 0, mismatches: mine.length }
    if (id === 'L2' && thresholds?.skipped) row.skipped = true
    if (id === 'L2' && mine.some(m => m.not_server)) row.not_server = true
    return row
  })
}

/** The L3 verdict, as the log says it (always, under the load line). */
export const RUNNER_KEPT_UP = 'the runner kept up (L3): these figures are the server\'s under the load asked'
export const RUNNER_FELL_BEHIND = 'the runner fell behind (L3): the run measured the runner, not the server'

/**
 * A CPU peak as the log gives it: past what the computer has (cores times
 * 100%) it is the sampler's timing when the computer is busy, not the
 * process's (outstanding 284), and says so.
 */
function cpuText(v, cores) {
  return cores && v > cores * 100 ? `${v}% (past ${cores * 100}%: the sampler's timing, outstanding 284)` : `${v}%`
}

/**
 * The log's lines after the load line: each process's peak CPU and memory
 * with any API process past 512 MB named (Postgres's memory marked as its
 * backends' RSS summed, an upper bound, and a CPU figure past the cores as
 * the sampler's timing); the busiest venue address; the thresholds' outcome;
 * and always the L3 verdict, so a run's own output says whether its figures
 * are the server's. Empty lines are left out.
 */
export function loadNotes(load) {
  const out = []
  const u = load?.usage
  if (u?.sampled) {
    const cores = u.machine?.cores || null
    const procs = Object.entries(u.processes || {}).filter(([n]) => n !== 'machine')
    out.push('usage (peaks): ' + procs.map(([n, p]) => `${n} ${p.rss_peak} MB${n === 'postgres' ? ' (its backends\' RSS summed, an upper bound, outstanding 280)' : ''}, cpu ${cpuText(p.cpu_peak, cores)}`).join('; ')
      + (u.machine ? `; the machine ${cpuText(u.machine.cpu_peak, cores)} of ${u.machine.cores * 100}%, ${u.machine.rss_peak} MB in use` : '')
      + (u.over_512mb.length ? `; past 512 MB: ${u.over_512mb.join(', ')} (PM2 would restart it on the server)` : '; no API process past 512 MB'))
  }
  const va = load?.venue_address
  if (va) {
    const busiest = va.venues[va.busiest]
    const on = busiest?.by_base.find(b => b.base === busiest.base)
    out.push(`venue address: the busiest, ${va.busiest}, ${va.peak_per_min} calls a minute on one process (${va.of_limit}% of ${va.limit})`
      + (on ? ` from ${on.devices.join(', ')}` : '') + `; ${va.s429} 429`)
  }
  const t = load?.thresholds
  if (t?.set) {
    const failed = t.results.filter(r => !r.ok)
    out.push('thresholds: ' + (failed.length ? failed.map(r => `${r.threshold} ${r.value ?? r.why} over ${r.limit}`).join(', ') : 'all ' + t.results.length + ' met'))
  }
  if (t) out.push(t.runner_kept_up ? RUNNER_KEPT_UP : RUNNER_FELL_BEHIND)
  return out
}

/**
 * The end of a failed run's last line when it ran under load (above x1, in
 * waves, with --venue-address or with thresholds) or the stack bent (any
 * 429 or 5xx): where to read first, and whether the failures are the
 * server's bending or the runner's; '' otherwise (S4's review round).
 */
export function loadFailedHint(load, { venueAddress = false } = {}) {
  if (!load) return ''
  const s429 = Object.values(load.groups || {}).reduce((s, g) => s + (g.s429 || 0), 0)
  const s5xx = Object.values(load.groups || {}).reduce((s, g) => s + (g.s5xx || 0), 0)
  const how = [
    load.arrivals_x > 1 ? 'x' + load.arrivals_x : null,
    load.waves?.length ? load.waves.length + ' waves' : null,
    venueAddress ? 'one address a venue' : null,
    load.thresholds?.set ? 'thresholds set' : null,
  ].filter(Boolean)
  if (!how.length && !s429 && !s5xx) return ''
  const what = (how.length ? 'This was a load run (' + how.join(', ') + `; ${s429} 429, ${s5xx} 5xx)` : `The stack answered ${s429} 429 and ${s5xx} 5xx`)
  if (load.thresholds && !load.thresholds.runner_kept_up) {
    return what + ' and the runner fell behind (L3): the run measured the runner, not the server; run fewer venues or a lower --arrivals-x before reading the figures.'
  }
  return what + ' and the runner kept up (L3): 429s, slow route groups and online orders the kitchen screen had not finished in time are where the server bent under the load, not a wrong figure. Read the report\'s load block (load.groups, load.per_minute, load.usage, load.thresholds) before the logs.'
}

/** One line for the log: the busiest groups' p95, 429s and 5xx, the chain's events a second, the runner's lag and late starts. */
export function loadLine(load) {
  if (!load) return ''
  const groups = Object.entries(load.groups).filter(([, g]) => g.count).sort((a, b) => b[1].count - a[1].count).slice(0, 4)
  const s429 = Object.values(load.groups).reduce((s, g) => s + g.s429, 0)
  const s5xx = Object.values(load.groups).reduce((s, g) => s + g.s5xx, 0)
  const ev = load.events_per_sec.chain
  const r = load.runner
  return 'load: ' + [
    groups.map(([name, g]) => `${name} p95 ${g.p95} ms`).join(', '),
    `${s429} 429, ${s5xx} 5xx`,
    `events ${ev.mean_per_sec ?? 0}/s mean, ${ev.peak_per_sec}/s peak over ${load.events_per_sec.window_s} s`,
    `runner lag p99 ${r.lag_p99 ?? '?'} ms, max ${r.lag_max ?? '?'} ms, ${r.late_starts} of ${r.starts} late`,
  ].join('; ')
}
