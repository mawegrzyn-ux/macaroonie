// The load figures (docs/SIMULATOR.md 9.5, S4 stories 1, 4 and 5), in every
// run's report: the time of every call by route group (http.mjs keeps the
// histograms), 429s and 5xx per group and per minute, accepted events per
// second per venue and for the chain (mean, and the peak over 10 s), refused
// events by code, conflicts per venue, duplicate answers, and the runner
// measured: its event-loop lag (monitorEventLoopDelay) and its late starts (a
// party or order that began more than 2 s of real time after its moment).
// The only sim file allowed node:perf_hooks (boundary.test.mjs and the sim
// area's imports key in areas.json hold this).

import { monitorEventLoopDelay } from 'node:perf_hooks'
import { GROUPS, latencySummary, makeHistogram, mergeHistogram } from './http.mjs'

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
 * Accepted events per second from their times (ms): the mean from `from`
 * (the service's start) to the last event, and the peak over any 10 s.
 * Returns { accepted, seconds, mean_per_sec, peak_per_sec }.
 */
export function eventRate(times, { from = null, windowMs = PEAK_WINDOW_MS } = {}) {
  const sorted = times.filter(Number.isFinite).sort((a, b) => a - b)
  if (!sorted.length) return { accepted: 0, seconds: 0, mean_per_sec: 0, peak_per_sec: 0 }
  const start = from != null ? Math.min(from, sorted[0]) : sorted[0]
  const seconds = Math.max(0, (sorted[sorted.length - 1] - start) / 1000)
  return {
    accepted: sorted.length,
    seconds: round1(seconds),
    mean_per_sec: seconds > 0 ? round2(sorted.length / seconds) : null,
    peak_per_sec: round2(peakCount(sorted, windowMs) / (windowMs / 1000)),
  }
}

/** The times of a ledger's accepted events (not refused, not answered as a duplicate). */
export function acceptedTimes(ledger) {
  return (ledger?.events || []).filter(e => e.ok && !e.duplicate && e.at != null).map(e => e.at)
}

/**
 * Accepted events per second, per venue (by its tag) and for the chain, over
 * each venue's service from its start (S4 story 4): { chain, venues }.
 */
export function eventsPerSec(worlds) {
  const venues = {}
  const all = []
  let from = null
  for (const w of worlds) {
    const times = acceptedTimes(w.ledger)
    const start = w.service?.from ?? null
    venues[tagOf(w)] = eventRate(times, { from: start })
    all.push(...times)
    if (start != null) from = from == null ? start : Math.min(from, start)
  }
  return { window_s: PEAK_WINDOW_MS / 1000, chain: eventRate(all, { from }), venues }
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
export function loadFigures({ record, worlds, runner = {}, arrivals = { x: 1 }, waves = null }) {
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
  }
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
