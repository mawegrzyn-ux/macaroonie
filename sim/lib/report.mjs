// The run's report and exit code (docs/SIMULATOR.md D8, 9.3 report
// additions). One of the two files allowed node:fs (the boundary test holds
// this). The top level keeps S1's fields: for a chain of one they are its
// one venue's, for a chain of more the chain's (ids) or the venues' summed
// (counts, expected). Beside them each venue as S1's report is (`venues`),
// the chain (`chain`), the clock, the processes and each actor's load.

import fs from 'node:fs'
import path from 'node:path'
import { CHECKS, emailCounts } from './reconcile.mjs'
import { RUN_CHECKS, runCheckRows } from './reconcileChain.mjs'
import { kioskWaits } from './ledger.mjs'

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
    addresses: { pooled: world.addresses?.pooled || {}, spare_left: world.addresses?.spareLeft ?? null },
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
  for (const [id] of RUN_CHECKS) {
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
 * K1 and P1; untried: P1's venues whose online part was not tried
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
    checks: [...rollUp(venues.map(v => v.checks)), ...runRows],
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

export function writeReport(file, report) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(report, null, 2) + '\n')
}
