// The run's report and exit code (docs/SIMULATOR.md D8, 9.3 report
// additions). One of the two files allowed node:fs (the boundary test holds
// this). The top level keeps S1's fields: for a chain of one they are its
// one venue's, for a chain of more the chain's (ids) or the venues' summed
// (counts, expected). Beside them each venue as S1's report is (`venues`),
// the chain (`chain`), the clock, the processes and each actor's load. From
// S4 (9.5) also `load` (load.mjs) with each process's CPU and memory, summed
// up here from the stack's sampler (usage.csv, story 6), and the checks L1
// to L3; a recorded report can be checked again against other thresholds.

import fs from 'node:fs'
import path from 'node:path'
import { CHECKS, emailCounts } from './reconcile.mjs'
import { RUN_CHECKS, runCheckRows } from './reconcileChain.mjs'
import { kioskWaits } from './ledger.mjs'
import { LOAD_CHECKS, judgeThresholds, loadCheckRows } from './load.mjs'
import { ipOf } from './http.mjs'

/** The top level keeps this many mismatches and counts the rest (each venue keeps all of its own). */
export const MISMATCH_CAP = 200

/**
 * 0 when everything matched; 1 on any mismatch, refused event, failed step
 * or unexpected HTTP answer. (2, a run that could not start, is run.mjs's.)
 */
export function exitCode({ mismatches = [], refused = [], failures = [], httpErrors = [] }) {
  return mismatches.length || refused.length || failures.length || httpErrors.length ? 1 : 0
}

/** A1 to A7, A10 and A11 over every venue: a check is ok when it is ok at every venue. */
export function rollUp(venueChecks) {
  return CHECKS.map(([id, name]) => {
    const rows = venueChecks.map(list => (list || []).find(c => c.id === id))
    const mismatches = rows.reduce((s, r) => s + (r ? r.mismatches : 0), 0)
    return { id, name, ok: rows.length > 0 && rows.every(r => r && r.ok), mismatches }
  })
}

/** The first `cap` mismatches and how many more there were. */
export function capList(list, cap = MISMATCH_CAP) {
  return { kept: list.slice(0, cap), more: Math.max(0, list.length - cap) }
}

/**
 * The online counts for one venue (9.4, report additions): placed, turned
 * away, failed at payment, completed, finished by the kitchen. Empty for a
 * venue without online orders, so S1's counts keep their shape.
 */
export function onlineCounts(ledger) {
  const rows = Object.values(ledger.online || {})
  if (!rows.length) return {}
  const placed = rows.filter(r => r.state === 'placed')
  return {
    online_placed: placed.length,
    online_turned_away: (ledger.onlineTurnedAway || []).length,
    online_failed_payment: rows.filter(r => r.state === 'declined').length,
    online_not_placed: rows.filter(r => r.state === 'started').length,
    online_completed: placed.filter(r => r.completed).length,
    online_kitchen_finished: placed.filter(r => r.kitchen.length).length,
    online_pay_at_venue: placed.filter(r => r.method === 'pay_at_venue').length,
    online_demo: placed.filter(r => r.method === 'demo').length,
    online_total: placed.reduce((s, r) => s + r.total, 0),
  }
}

/**
 * The kiosk counts for one venue (9.4, report additions): orders placed (by
 * card, paid at the counter), declined (the guest left), card attempts and
 * declines tried again, the sales, and each kiosk's mean and longest wait in
 * its queue (kiosk_waits, by kiosk). Empty for a venue without kiosk orders.
 */
export function kioskCounts(ledger) {
  const rows = Object.values(ledger.kiosk || {})
  if (!rows.length) return {}
  const placed = rows.filter(r => r.state === 'placed')
  return {
    kiosk_orders: placed.length,
    kiosk_card: placed.filter(r => r.method === 'card').length,
    kiosk_paid_at_counter: placed.filter(r => r.method === 'counter' && r.closed).length,
    kiosk_declined: rows.filter(r => r.state === 'declined').length,
    kiosk_retried: placed.filter(r => r.attempts.length > 1).length,
    kiosk_not_placed: rows.filter(r => r.state === 'started').length,
    kiosk_card_attempts: rows.reduce((s, r) => s + r.attempts.length, 0),
    kiosk_total: placed.reduce((s, r) => s + r.total, 0),
    kiosk_waits: kioskWaits(ledger),
  }
}

/** S1's counts for one venue, from its world, with the online and kiosk counts (S3a) where it has them. */
export function venueCounts(world) {
  const { ledger } = world
  const checks = Object.values(ledger.checks)
  const bookings = Object.values(ledger.bookings)
  return {
    ...onlineCounts(ledger),
    ...kioskCounts(ledger),
    widget_bookings: bookings.filter(b => b.source === 'widget').length,
    walk_ins: bookings.filter(b => b.source === 'walk_in').length,
    turned_away: ledger.turnedAway.length,
    left_holds: ledger.leftHolds,
    no_shows: bookings.filter(b => b.statuses.some(s => s.status === 'no_show')).length,
    checks_opened: checks.filter(c => c.opened).length,
    checks_closed: checks.filter(c => c.closed).length,
    lines: checks.reduce((s, c) => s + c.lines.length, 0),
    payments: checks.reduce((s, c) => s + c.payments.length, 0),
    kitchen_rounds: checks.reduce((s, c) => s + c.kitchen.length, 0),
    kitchen_by_items: checks.reduce((s, c) => s + c.kitchen.filter(k => k.path === 'items').length, 0),
    kitchen_pulls: world.kitchen?.state.polls ?? 0,
    kitchen_signals: world.kitchen?.state.signals ?? 0,
    events_sent: ledger.events.length,
    events_refused: ledger.refused.length,
    highest_seq: ledger.maxSeq,
    socket_messages: Object.fromEntries(Object.entries(world.v?.devices || {}).map(([k, d]) => [k, d.socket.messages])),
    turned_away_list: ledger.turnedAway,
  }
}

/** Each numeric count summed over the venues (lists and per-device maps stay in venues[]). */
export function sumCounts(list) {
  const out = {}
  for (const c of list) for (const [k, v] of Object.entries(c || {})) if (typeof v === 'number') out[k] = (out[k] || 0) + v
  return out
}

/** expectedDay() summed over the venues: totals, tenders and VAT per rate. */
export function sumExpected(list) {
  const out = { closed: 0, covers: 0, total: 0, tips: 0, tenders: {}, cash_expected: 0, vat: {}, vat_total: 0 }
  for (const e of list.filter(Boolean)) {
    for (const k of ['closed', 'covers', 'total', 'tips', 'cash_expected', 'vat_total']) out[k] += e[k] || 0
    for (const [t, x] of Object.entries(e.tenders || {})) {
      const o = out.tenders[t] || (out.tenders[t] = { count: 0, amount: 0, tips: 0 })
      o.count += x.count; o.amount += x.amount; o.tips += x.tips
    }
    for (const [r, v] of Object.entries(e.vat || {})) out.vat[r] = (out.vat[r] || 0) + v
  }
  return out
}

// ── Each process's CPU and memory (S4 story 6) ──

/**
 * An API process whose memory (RSS) passes this many MB is flagged by name:
 * on the server PM2 restarts a worker there (max_memory_restart: '512M',
 * ecosystem.config.cjs), so it would have been restarted mid-evening.
 */
export const RSS_FLAG_MB = 512
/** The sampler's columns (stack.sh sample_usage), in order. */
export const USAGE_COLUMNS = ['at_ms', 'process', 'pid', 'pids', 'cpu_ticks', 'hz', 'rss_kb']

/** The sampler's rows from usage.csv's text: the header and any line not whole are left out. */
export function parseUsage(text) {
  const rows = []
  for (const line of String(text || '').split('\n')) {
    const c = line.trim().split(',')
    if (c.length !== USAGE_COLUMNS.length || c[0] === 'at_ms') continue
    const [at, proc, pid, pids, ticks, hz, rss] = c
    const nums = [at, pid, pids, ticks, hz, rss].map(Number)
    if (!proc || nums.some(n => !Number.isFinite(n))) continue
    rows.push({ at_ms: nums[0], process: proc, pid: nums[1], pids: nums[2], cpu_ticks: nums[3], hz: nums[4] || 100, rss_kb: nums[5] })
  }
  return rows
}

const mb1 = kb => Math.round((kb / 1024) * 10) / 10
const r1 = v => Math.round(v * 10) / 10

/**
 * The sampler's rows summed up per process (9.5 story 6), over the run
 * (rows from `from` to `to`, ms on the runner's clock, which the sampler
 * shares): samples; pid; the most pids (Postgres's backends); CPU in % of
 * one core, its peak between two samples and its mean over the whole span
 * (a process whose pid changed, restarted, is counted per pid); memory (RSS,
 * MB) at its peak and on average; the last sample (gone when it stopped
 * being sampled more than two intervals before the last); over_512mb for an
 * API process past RSS_FLAG_MB. Also total_rss_peak (MB, the processes'
 * RSS summed per sample, the machine left out: an upper bound, as each
 * Postgres backend counts the shared buffers it touched), `machine` (its
 * cores, CPU in % of one core, memory in use) and over_512mb (the names).
 */
export function usageSummary(rows, { from = null, to = null, intervalS = 5 } = {}) {
  const inRun = rows.filter(r => (from == null || r.at_ms >= from) && (to == null || r.at_ms <= to))
  const times = [...new Set(inRun.map(r => r.at_ms))].sort((a, b) => a - b)
  const last = times[times.length - 1] ?? null
  const byProc = {}
  for (const r of inRun) (byProc[r.process] || (byProc[r.process] = [])).push(r)
  const processes = {}
  for (const [name, list] of Object.entries(byProc)) {
    list.sort((a, b) => a.at_ms - b.at_ms)
    let peak = null, busy = 0, span = 0
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1], b = list[i]
      const dt = (b.at_ms - a.at_ms) / 1000
      if (a.pid !== b.pid || !(dt > 0)) continue
      const sec = Math.max(0, (b.cpu_ticks - a.cpu_ticks) / (b.hz || 100))
      const pct = (sec / dt) * 100
      peak = peak == null ? pct : Math.max(peak, pct)
      busy += sec
      span += dt
    }
    const rss = list.map(x => x.rss_kb)
    const end = list[list.length - 1]
    processes[name] = {
      samples: list.length,
      pid: end.pid,
      ...(Math.max(...list.map(x => x.pids)) > 1 ? { pids_max: Math.max(...list.map(x => x.pids)) } : {}),
      cpu_peak: peak == null ? null : r1(peak),
      cpu_mean: span > 0 ? r1((busy / span) * 100) : null,
      rss_peak: mb1(Math.max(...rss)),
      rss_mean: mb1(rss.reduce((s, v) => s + v, 0) / rss.length),
      last_at: new Date(end.at_ms).toISOString(),
      ...(new Set(list.map(x => x.pid)).size > 1 ? { restarted: true } : {}),
      ...(last != null && end.at_ms < last - 2 * intervalS * 1000 ? { gone: true } : {}),
      ...(name.startsWith('api-') ? { over_512mb: mb1(Math.max(...rss)) > RSS_FLAG_MB } : {}),
    }
  }
  const totals = times.map(t => inRun.filter(r => r.at_ms === t && r.process !== 'machine').reduce((s, r) => s + r.rss_kb, 0))
  const m = processes.machine
  return {
    sampled: true,
    interval_s: intervalS,
    samples: times.length,
    from: times.length ? new Date(times[0]).toISOString() : null,
    to: last != null ? new Date(last).toISOString() : null,
    processes: Object.fromEntries(Object.entries(processes).filter(([n]) => n !== 'machine')),
    total_rss_peak: totals.length ? mb1(Math.max(...totals)) : null,
    machine: m ? { cores: Math.max(...(byProc.machine || []).map(x => x.pids)), cpu_peak: m.cpu_peak, cpu_mean: m.cpu_mean, rss_peak: m.rss_peak, rss_mean: m.rss_mean } : null,
    over_512mb: Object.entries(processes).filter(([, p]) => p.over_512mb).map(([n]) => n),
    rss_flag_mb: RSS_FLAG_MB,
  }
}

/**
 * The run's usage from the stack's sampler file (SIM_USAGE, set by stack.sh
 * run): usageSummary() over the run's own rows, with the file; or { sampled:
 * false, why } when the run was not under stack.sh run, or the file holds
 * none of the run's rows.
 */
export function usageOf(file, { from = null, to = null } = {}) {
  if (!file) return { sampled: false, why: 'not run under stack.sh run: the sampler is the stack\'s' }
  let text
  try { text = fs.readFileSync(file, 'utf8') } catch (err) { return { sampled: false, why: 'could not read ' + file + ': ' + (err.code || err.message) } }
  const summary = usageSummary(parseUsage(text), { from, to })
  if (!summary.samples) return { sampled: false, why: 'no sample in ' + file + ' during the run' }
  return { ...summary, file }
}

/** One venue as S1's report is (9.3, report additions): its own checks and all of its own mismatches. */
export function venueReport(world, { bases = [] } = {}) {
  const { v, ledger, result } = world
  const tagged = list => (list || []).map(x => ({ ...x, venue: world.n }))
  const devices = Object.fromEntries(Object.entries(v?.devices || {}).map(([k, d]) => [k, { id: d.id, name: d.name, base: bases[d.who.base] ?? d.who.base }]))
  return {
    n: world.n,
    name: world.name,
    slug: world.slug,
    template: world.template,
    ok: !!result && result.checks.every(c => c.ok),
    plan_hash: world.planHash,
    ids: v ? {
      venue: v.venueId, stream: v.streamId, station: v.stationId, day: world.dayInfo?.day_id || null,
      devices: Object.fromEntries(Object.entries(v.devices || {}).map(([k, d]) => [k, d.id])),
      // Each kiosk's test card machine (S3a), by the kiosk's key.
      ...(v.kiosks?.length ? { card_readers: Object.fromEntries(v.kiosks.map(k => [k.key, k.reader])) } : {}),
    } : null,
    dates: {
      service_date: world.date || null,
      // The venue's calendar date when the bookings were made, and whether that was before the trading day turned (K1).
      booked_on: world.bookedOn || null,
      early_hours: !!world.earlyHours,
      trading_day: world.readBack?.day?.business_date || null,
      till_date: world.tillDate || null,
      warnings: world.warnings || [],
    },
    counts: venueCounts(world),
    expected: result?.expected || null,
    checks: result?.checks || [],
    mismatches: tagged(result?.mismatches),
    refused: tagged(ledger.refused),
    failures: tagged(ledger.failures),
    http_errors: world.httpErrors || [],
    devices,
    addresses: {
      pooled: world.addresses?.pooled || {}, spare_left: world.addresses?.spareLeft ?? null,
      // --venue-address (S4): the one address every device of the venue sends.
      ...(world.addresses?.shared ? { venue_address: ipOf(world.addresses.shared.address), devices: world.addresses.shared.roles } : {}),
    },
    plan_size: {
      guests: world.plan.guests.length, walk_ins: world.plan.walkIns.length, counter: world.plan.counter.length,
      ...(world.plan.online ? { online: world.plan.online.length } : {}),
      ...(world.plan.kiosk ? { kiosk: world.plan.kiosk.length } : {}),
    },
    // A10's email log: totals by status (each guest email fails for want of a key).
    ...(world.plan.online ? { emails: emailCounts(world.readBack) } : {}),
    timings: world.timings || {},
  }
}

/**
 * What failed, for the last line of a failed run: each failing check with the
 * venues it failed at ('A2 at v03', 'C3 at v03', 'K1'), A1 to A7, A10 and A11 then the run's
 * checks, at most five venues named each. When no check failed but the run
 * still did (an event refused, a step failed, an answer not expected), those
 * counts. venues: venueReport()s; runMismatches: C1 to C3, K1 and P1.
 */
export function failedList({ venues = [], runMismatches = [], refused = 0, failures = 0, httpErrors = 0 }) {
  const tag = n => 'v' + String(n).padStart(2, '0')
  const named = (id, list) => {
    const tags = [...new Set(list)].sort((a, b) => a - b).map(tag)
    if (!tags.length) return id
    return id + ' at ' + tags.slice(0, 5).join(', ') + (tags.length > 5 ? ' and ' + (tags.length - 5) + ' more' : '')
  }
  const out = []
  for (const [id] of CHECKS) {
    const at = venues.filter(v => (v.checks || []).some(c => c.id === id && !c.ok)).map(v => v.n)
    if (at.length) out.push(named(id, at))
  }
  for (const [id] of [...RUN_CHECKS, ...LOAD_CHECKS]) {
    const ms = runMismatches.filter(m => m.check === id)
    if (ms.length) out.push(named(id, ms.map(m => m.venue).filter(n => n != null)))
  }
  if (!out.length) {
    if (refused) out.push(refused + ' event(s) refused')
    if (failures) out.push(failures + ' step(s) failed')
    if (httpErrors) out.push(httpErrors + ' unexpected answer(s)')
  }
  return out
}

/** The one value every venue shares, else null. */
function common(list) {
  const set = new Set(list.filter(x => x != null))
  return set.size === 1 ? [...set][0] : null
}

/**
 * The whole report. worlds: each venue's world, reconciled; chain: what
 * runChain() returned (with figures: C2's totals); runMismatches: C1 to C3,
 * K1 and P1, and from S4 L1 to L3 (load.mjs checkLoad()); untried: P1's venues whose online part was not tried
 * (p1Untried()). bases: the run's bases (each device's base by address).
 * load: loadFigures() (S4).
 */
export function buildReport({ run, scenario, planned, worlds, chain = null, runMismatches = [], untried = [], record, clock = null, processes = null, assign = null, actors = null, timings = {}, warning = null, bases = [], load = null }) {
  const venues = worlds.map(w => venueReport(w, { bases }))
  const one = venues.length === 1 ? venues[0] : null
  const all = [...venues.flatMap(v => v.mismatches), ...runMismatches]
  const refused = venues.flatMap(v => v.refused)
  const failures = [...venues.flatMap(v => v.failures), ...(chain?.ledger?.failures || [])]
  const code = exitCode({ mismatches: all, refused, failures, httpErrors: record.errors })
  const { kept, more } = capList(all)
  const runRows = runCheckRows(runMismatches, { untried })
  const tenant = chain?.tenant || null
  const w1 = worlds[0]
  let ids = null
  if (tenant) {
    ids = one && w1?.v
      ? {
          tenant: tenant.tenantId, tenant_slug: tenant.tenantSlug, venue: w1.v.venueId, menu: tenant.menuId, stream: w1.v.streamId, station: w1.v.stationId, day: w1.dayInfo?.day_id || null, devices: one.ids.devices,
          ...(one.ids.card_readers ? { card_readers: one.ids.card_readers } : {}),
        }
      : { tenant: tenant.tenantId, tenant_slug: tenant.tenantSlug, menu: tenant.menuId }
  }
  return {
    run_id: run.id,
    ok: code === 0,
    exit_code: code,
    seed: run.seed,
    scenario: scenario.name,
    // The file it started from (S4, extends), when it names one.
    ...(scenario.extended_from ? { scenario_extends: scenario.extended_from } : {}),
    plan_hash: planned.hash,
    base: run.base,
    bases: run.bases || [run.base],
    minutes: run.minutes,
    started_at: new Date(run.started).toISOString(),
    finished_at: new Date().toISOString(),
    dates: one
      ? { service_date: one.dates.service_date, trading_day: one.dates.trading_day, till_date: one.dates.till_date, warning }
      : {
          service_date: common(venues.map(v => v.dates.service_date)),
          trading_day: common(venues.map(v => v.dates.trading_day && String(v.dates.trading_day).slice(0, 10))),
          till_date: common(venues.map(v => v.dates.till_date)),
          warning,
        },
    // The server's clock against the runner's, and the API processes (9.3, report additions).
    clock,
    processes,
    ids,
    counts: one ? one.counts : sumCounts(venues.map(v => v.counts)),
    expected: one ? one.expected : sumExpected(venues.map(v => v.expected)),
    // L1 to L3 (S4) with the load figures; their mismatches are among runMismatches.
    checks: [...rollUp(venues.map(v => v.checks)), ...runRows, ...(load ? loadCheckRows(runMismatches, load.thresholds) : [])],
    // What failed, by check and venue (empty when the run passed).
    failed: code === 0 ? [] : failedList({ venues, runMismatches, refused: refused.length, failures: failures.length, httpErrors: record.errors.length }),
    mismatches: kept,
    mismatches_more: more,
    refused,
    failures,
    http_errors: record.errors,
    http: record.counts,
    // The load figures (S4, 9.5): latency, 429s and 5xx per route group and
    // per minute, events per second, refusals, conflicts, duplicates and the
    // runner measured (load.mjs loadFigures()).
    load,
    timings,
    // Each actor's base and addresses (9.3, set-up steps 4 and 5), and its busiest minute.
    assign,
    actors,
    plan_size: one ? one.plan_size : {
      guests: venues.reduce((s, v) => s + v.plan_size.guests, 0),
      walk_ins: venues.reduce((s, v) => s + v.plan_size.walk_ins, 0),
      counter: venues.reduce((s, v) => s + v.plan_size.counter, 0),
      ...(venues.some(v => v.plan_size.online != null) ? { online: venues.reduce((s, v) => s + (v.plan_size.online || 0), 0) } : {}),
      ...(venues.some(v => v.plan_size.kiosk != null) ? { kiosk: venues.reduce((s, v) => s + (v.plan_size.kiosk || 0), 0) } : {}),
    },
    venues,
    chain: {
      tenant: tenant ? { id: tenant.tenantId, slug: tenant.tenantSlug, menu: tenant.menuId } : null,
      venues: venues.length,
      venues_ok: venues.filter(v => v.ok).length,
      at_once: chain?.at_once ?? null,
      booking_peak_in_flight: chain?.booking_peak ?? null,
      dates: chain?.read?.dates || [],
      totals: chain?.figures || null,
      checks: runRows.filter(r => r.id.startsWith('C')),
      failures: chain?.ledger?.failures || [],
      timings: chain?.timings || {},
    },
  }
}

/**
 * A recorded report checked again with other thresholds (S4, 9.5 "Done
 * when": L2 and L3 shown failing without more runs). L2 is worked out again
 * from the report's own figures (load) against `thresholds`, and L3 from its
 * runner figures; every other check keeps its recorded outcome, and the
 * recorded refusals, failed steps and unexpected answers still count.
 * Returns { exit_code, failed (the ids of the checks not ok), checks,
 * mismatches (L2's and L3's), thresholds (as load.thresholds) }.
 */
export function recheckReport(report, { thresholds = null } = {}) {
  const { mismatches, thresholds: block } = judgeThresholds(report?.load || null, thresholds)
  const fresh = loadCheckRows(mismatches, block).filter(r => r.id !== 'L1')
  const checks = (report?.checks || []).map(c => fresh.find(r => r.id === c.id) || c)
  for (const r of fresh) if (!checks.some(c => c.id === r.id)) checks.push(r)
  const bad = checks.some(c => !c.ok) || (report?.refused || []).length || (report?.failures || []).length || (report?.http_errors || []).length
  return { exit_code: bad ? 1 : 0, failed: checks.filter(c => !c.ok).map(c => c.id), checks, mismatches, thresholds: block }
}

export function writeReport(file, report) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(report, null, 2) + '\n')
}
