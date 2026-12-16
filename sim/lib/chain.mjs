// The chain (docs/SIMULATOR.md 9.3): one tenant, N venues of it, each
// running S1's day at the same time in one runner. The tenant once; each
// venue's office writes (pass 1), then every venue's devices (pass 2),
// `at_once` venues at a time; every booking phase at once (at most 32
// requests in flight across the chain); every service at once on one clock
// start (from S4, or in waves, each `after_mins` real minutes after the
// first); every close; each venue's read-back, six at a time; then, once
// every day is closed, the chain's own read-back for C1 and C2. A
// single-venue scenario is a chain of one, with S1's names.

import { setTimeout as sleep } from 'node:timers/promises'
import { actor } from './http.mjs'
import { K, placeOf } from './addresses.mjs'
import { fromMins } from './clock.mjs'
import { makeOffice, pairVenue, setupTenant, setupVenueOffice } from './setup.mjs'
import { addFailure, makeLedger } from './ledger.mjs'
import { startLagMonitor } from './load.mjs'
import { makeWorld, phase, ready, venueBookings, venueClose, venueReadBack, venueService } from './venue.mjs'

/** At most this many requests in flight across the chain in the booking phase. */
export const BOOKING_IN_FLIGHT = 32
/** Venues read back at once. */
export const READ_AT_ONCE = 6
/** The set-up pool's default (chain.at_once). */
export const AT_ONCE = 6
/** A progress line this often in the service (real ms), so a long run never looks hung. */
export const PROGRESS_MS = 120000

/**
 * One progress line in the service: the service clock (the first venue still
 * serving), how many venues still serve, the checks closed, the calls so far
 * (calls: a number or null) and the failed steps so far. The service runs
 * until the last guest leaves, past --minutes, and the venues log nothing
 * until they close.
 */
export function serviceProgress({ worlds, serving, calls = null, now = Date.now() }) {
  const w = worlds.find(x => x.clock && serving.has(x.n)) || worlds.find(x => x.clock)
  const closed = worlds.reduce((s, x) => s + Object.values(x.ledger.checks).filter(c => c.closed).length, 0)
  const failures = worlds.reduce((s, x) => s + x.ledger.failures.length, 0)
  const parts = [
    w ? fromMins(w.clock.minuteAt(now)) + ' on the service clock' : null,
    `${serving.size} of ${worlds.length} venue(s) serving`,
    `${closed} check(s) closed`,
    calls != null ? `${calls} call(s)` : null,
    failures ? `${failures} failed step(s) so far` : 'no failed step so far',
  ]
  return 'service: ' + parts.filter(Boolean).join(', ')
}

/**
 * At most `limit` tasks at once; a slot freed is handed straight to the next
 * one waiting, so the limit is never passed. run.peak is the most at once.
 */
export function semaphore(limit) {
  let active = 0
  const waiting = []
  async function run(task) {
    if (active < limit) active++
    else await new Promise(resolve => waiting.push(resolve))
    run.peak = Math.max(run.peak, active)
    try {
      return await task()
    } finally {
      const next = waiting.shift()
      if (next) next()
      else active--
    }
  }
  run.peak = 0
  return run
}

/** fn over every item, at most `size` at once. */
export async function pool(items, size, fn) {
  const queue = [...items]
  await Promise.all(Array.from({ length: Math.max(0, Math.min(size, queue.length)) }, async () => {
    while (queue.length) await fn(queue.shift())
  }))
}

/** A venue's name and slug: S1's for a single-venue scenario, else `Sim Bistro 07` and `sim-venue-07`. */
export function venueNames(scenario, n) {
  if (!scenario.chain) return { name: scenario.venue.name, slug: 'sim-venue' }
  const p = String(n).padStart(2, '0')
  return { name: `${scenario.chain.venue_name} ${p}`, slug: `sim-venue-${p}` }
}

/** The tenant's name: S1's `Sim <tag>`, or the chain's name and the tag. */
export function tenantName(scenario, tag) {
  return scenario.chain ? `${scenario.chain.name || 'Sim Group'} ${tag}` : 'Sim ' + tag
}

/**
 * Every venue's world from the run's plan, before any request. Throws when a
 * venue's plan needs more addresses than its block has (the run cannot start).
 * venueAddress: --venue-address (S4), each venue's devices on one address.
 */
export function makeWorlds({ http, scenario, planned, minutes, bases, log, sameDay, venueAddress = false }) {
  return planned.venues.map(pv => {
    const { name, slug } = venueNames(scenario, pv.n)
    return makeWorld({
      http, n: pv.n, name, slug, template: pv.template, wave: pv.wave ?? null, scenario: pv.scenario, plan: pv.plan, planHash: pv.plan_hash,
      minutes, bases, log, sameDay, venueAddress,
    })
  })
}

/** The business date of a venue's closed day, as YYYY-MM-DD, or null. */
export function businessDateOf(world) {
  const d = world.readBack?.day?.business_date
  return d ? String(d).slice(0, 10) : null
}

/** A report result's rows as objects by column key ({ rows, totals }). */
export function reportRows(res) {
  const keys = (res?.columns || []).map(c => c.key)
  const rows = (res?.rows || []).filter(r => r.kind === 'row').map(r => Object.fromEntries(keys.map((k, i) => [k, r.cells[i]])))
  const totals = res?.totals?.cells ? Object.fromEntries(keys.map((k, i) => [k, res.totals.cells[i]])) : null
  return { rows, totals }
}

/**
 * The chain's read-back, by the chain's own auditor (block 0): the venues,
 * the menus and the shared menu's live version for C1; the forecast reader
 * (every venue, per channel) and the reports engine (till.checks and
 * till.days by venue, fresh) on the days the venues closed, for C2.
 */
export async function chainReadBack({ http, tenant, worlds, ledger }) {
  const auditor = makeOffice(http, actor('chain/auditor', placeOf(0, K.auditor), 0))
  auditor.tenant = tenant.tenantId
  const part = async (what, read) => {
    try { return await read() } catch (err) { addFailure(ledger, 'chain', 'read back ' + what, err); return undefined }
  }
  const venues = await part('the venues', () => auditor.call('GET', '/api/venues'))
  const menus = await part('the menus', () => auditor.call('GET', '/api/menus'))
  const menuLive = await part('the live menu', async () => (await http.call(auditor.who, 'GET', `/api/menus/${tenant.menuId}?version=live`, {
    auth: auditor.auth, tenant: auditor.tenant, expect: [200, 404],
  })).status)
  const dates = [...new Set(worlds.map(businessDateOf).filter(Boolean))].sort()
  let forecast, reports
  if (dates.length) {
    const from = dates[0]
    const to = dates[dates.length - 1]
    forecast = await part('the forecast reader', () => auditor.call('GET', `/api/forecast/sales?from=${from}&to=${to}`))
    reports = await part('the reports', async () => {
      const period = { field: 'date', op: 'in_period', value: { from, to } }
      const preview = (subject, measures) => auditor.call('POST', '/api/reports/preview', {
        spec: { subject, rows: ['venue.name'], values: measures.map(m => ({ measure: m })), filters: [period] },
        fresh: true,
      })
      const checks = reportRows(await preview('till.checks', ['checks', 'guests', 'net_sales', 'total_sales']))
      const days = reportRows(await preview('till.days', ['days_closed', 'expected_total']))
      return { checks, days }
    })
  }
  return { venues, menus, menu_live: menuLive, dates, forecast, reports }
}

/**
 * The waves as they ran (S4 story 3), for the report: each wave's number,
 * its after_mins, its start and its venues' tags; null without waves.
 */
export function waveList(waves, worlds, start) {
  if (!waves) return null
  return waves.map((w, i) => ({
    wave: i + 1,
    after_mins: w.after_mins,
    starts_at: start != null ? new Date(start + w.after_mins * 60000).toISOString() : null,
    venues: worlds.filter(x => x.wave === i + 1).map(x => x.tag),
  }))
}

/**
 * One venue's service at its wave's start (S4 story 3): the wait for the
 * wave is outside the service's phase and kept as timings.wave_wait_ms, so
 * timings.service_ms is the service alone (S4's review round: it held the
 * wait too). A venue already stopped waits for nothing. serve is
 * venueService, or a stand-in in the tests.
 */
export async function serviceInWave(w, at, serve = venueService) {
  if (!w.broken && at > Date.now()) {
    const t = Date.now()
    await sleep(at - Date.now())
    w.timings.wave_wait_ms = Date.now() - t
  }
  await phase(w, 'service', () => serve(w, at))
}

/**
 * The chain's day. client: the run's HTTP client; worlds from makeWorlds().
 * Returns { tenant, worlds, ledger (the chain's own failures), read, timings,
 * booking_peak, waves (S4: as they ran, or null), runner (S4: the runner's
 * event-loop lag over the service, lagFigures()) }. Faults are failed steps
 * (the chain's, or the venue's), never thrown.
 */
export async function runChain({ http: client, scenario, worlds, tag, log, atOnce = AT_ONCE, calls = null, progressMs = PROGRESS_MS }) {
  // In the booking phase every call waits for one of the chain's 32 slots.
  const limiter = { run: null }
  const http = { ...client, call: (...a) => (limiter.run ? limiter.run(() => client.call(...a)) : client.call(...a)) }
  for (const w of worlds) w.http = http
  const chain = { tenant: null, worlds, ledger: makeLedger(), read: null, timings: {}, booking_peak: 0, waves: null, runner: null }
  const mark = (name, t0) => { chain.timings[name + '_ms'] = Date.now() - t0 }
  const minutes = worlds[0]?.minutes

  // ── The tenant, once ──
  let t0 = Date.now()
  try {
    chain.tenant = await setupTenant({
      http, name: tenantName(scenario, tag), slug: tag, menu: scenario.menu, log,
      who: actor('chain/office', placeOf(0, K.office), 0),
    })
  } catch (err) {
    addFailure(chain.ledger, 'chain', 'set up the tenant', err)
    log('stopped: the tenant: ' + (err.message || err))
    for (const w of worlds) w.broken = true
  }
  mark('tenant', t0)

  // ── Pass 1: every office write; pass 2: every device (9.3, set-up 2 and 3) ──
  t0 = Date.now()
  await pool(worlds, atOnce, w => phase(w, 'setup', async () => {
    w.v = await setupVenueOffice({ http, tenant: chain.tenant, scenario: w.s, name: w.name, slug: w.slug, log, who: w.who('office'), clock: scenario.clock || null })
  }))
  await pool(worlds, atOnce, w => phase(w, 'setup', async () => {
    await pairVenue({ http, v: w.v, scenario: w.s, log, whoOf: (key, role) => w.who(key, role) })
    ready(w)
  }))
  mark('setup', t0)

  // ── Every booking phase at once ──
  t0 = Date.now()
  limiter.run = semaphore(BOOKING_IN_FLIGHT)
  await Promise.all(worlds.map(w => phase(w, 'bookings', () => venueBookings(w))))
  chain.booking_peak = limiter.run.peak
  limiter.run = null
  mark('bookings', t0)

  // ── Every service at once, on one clock start, or in waves (S4: each wave
  // after_mins real minutes after the first), with a progress line every two
  // minutes (the service runs until the last guest leaves); the runner's
  // event-loop lag is measured over it ──
  t0 = Date.now()
  const start = Date.now()
  const waves = scenario.load?.waves || null
  const startOf = w => (waves && w.wave ? start + waves[w.wave - 1].after_mins * 60000 : start)
  chain.waves = waveList(waves, worlds, start)
  const serving = new Set(worlds.filter(w => !w.broken).map(w => w.n))
  const inWaves = chain.waves ? ` in ${chain.waves.length} wave(s) (` + chain.waves.map(w => `${w.venues.length} at ${w.after_mins} min`).join(', ') + ')' : ''
  log(`service at ${serving.size} venue(s)${inWaves}, ${minutes} real minutes, until the last guest leaves (a progress line every ${Math.round(progressMs / 60000)} minutes)`)
  const ticker = setInterval(() => log(serviceProgress({ worlds, serving, calls: calls ? calls() : null })), progressMs)
  const lag = startLagMonitor()
  try {
    await Promise.all(worlds.map(w => serviceInWave(w, startOf(w)).finally(() => serving.delete(w.n))))
  } finally {
    clearInterval(ticker)
    chain.runner = lag.stop()
  }
  mark('service', t0)

  // ── Every close ──
  t0 = Date.now()
  await Promise.all(worlds.map(w => phase(w, 'close', () => venueClose(w))))
  for (const w of worlds) if (w.kitchen && !w.kitchen.state.stopped) await w.kitchen.stop().catch(() => {})
  mark('close', t0)

  // ── Each venue's read-back, six at a time, whatever it reached (D8) ──
  t0 = Date.now()
  await pool(worlds.filter(w => w.v), READ_AT_ONCE, async w => {
    const t = Date.now()
    w.readBack = await venueReadBack(w)
    w.timings.read_back_ms = Date.now() - t
  })
  for (const w of worlds) for (const d of Object.values(w.v?.devices || {})) d.closeSocket()
  mark('read_back', t0)

  // ── The chain's read-back ──
  if (chain.tenant) {
    t0 = Date.now()
    chain.read = await chainReadBack({ http, tenant: chain.tenant, worlds, ledger: chain.ledger })
    mark('chain_read_back', t0)
  }
  return chain
}
