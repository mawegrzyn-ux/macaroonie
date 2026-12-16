#!/usr/bin/env node
// The restaurant simulator (docs/SIMULATOR.md): one venue from nothing,
// one sped-up dinner service through the doors real guests, staff and
// devices use, then the read-back and the checks. Local API only: one API
// process, or several (a comma list of bases, each actor pinned to one), on
// the real clock or on a stack's faked one (stack.sh run).
//
//   node run.mjs --base http://127.0.0.1:3093 --scenario scenarios/s1-small.json --seed 42 --minutes 5
//   bash scripts/stack.sh run fri -- node run.mjs --seed 42 --minutes 5   (the stack's bases and clock)
//
// Prints one JSON report to stdout (progress to stderr) and writes it to
// --out or .runs/<run id>/report.json. Exit 0 all matched, 1 any fault, 2
// the run could not start (no request is made to a refused address).

import path from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import { localDateTime } from '../shared/localInfo.js'
import { posTax } from '../shared/pos/pricing.js'
import { actor, makeClient, parseBases, pinOf } from './lib/http.mjs'
import { loadScenario } from './lib/scenario.mjs'
import { buildPlan, planHash } from './lib/plan.mjs'
import { bookingPhaseWarning, clockProblems, makeServiceClock, scenarioClockProblem, serviceDate, skewMs, toMins, tradingDayWarning } from './lib/clock.mjs'
import { checkK1, checkP1, runCheckRows } from './lib/reconcileChain.mjs'
import { addFailure, makeLedger } from './lib/ledger.mjs'
import { SIM_AUTH, makeOffice, setupVenue } from './lib/setup.mjs'
import { bookGuests } from './lib/actors/guest.mjs'
import { checkOccupancy, readBookings, setStatus, walkIn } from './lib/actors/host.mjs'
import { serveTable } from './lib/actors/server.mjs'
import { serveCounter } from './lib/actors/counter.mjs'
import { startKitchen } from './lib/actors/kitchen.mjs'
import { closeDay } from './lib/actors/manager.mjs'
import { reconcile } from './lib/reconcile.mjs'
import { buildReport, writeReport } from './lib/report.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const log = msg => process.stderr.write(`[sim ${new Date().toISOString().slice(11, 19)}] ${msg}\n`)

const { values: args } = parseArgs({
  options: {
    // A comma list; when left out, SIM_BASES (stack.sh run), else S1's address.
    base: { type: 'string' },
    scenario: { type: 'string', default: path.join(here, 'scenarios', 's1-small.json') },
    seed: { type: 'string', default: '42' },
    minutes: { type: 'string' },
    out: { type: 'string' },
  },
})

function stop(code, error, extra = {}) {
  const report = { ok: false, exit_code: code, error, ...extra }
  process.stdout.write(JSON.stringify(report, null, 2) + '\n')
  process.exit(code)
}

// ── 0. Guard every address (no request yet), then probe each base's sign-in
// and clock (D1, D-a rule 2) ──
const { bases, problems: baseProblems } = parseBases(args.base, process.env)
if (baseProblems.length) stop(2, baseProblems.join('; '), { base: args.base ?? process.env.SIM_BASES ?? null })

let scenario
try { scenario = loadScenario(path.resolve(args.scenario)) } catch (err) { stop(2, String(err.message || err)) }
const minutes = Number(args.minutes ?? scenario.real_minutes ?? 5)
if (!(minutes > 0 && minutes <= 60)) stop(2, '--minutes must be more than 0 and at most 60')

const record = { errors: [], counts: { calls: 0, byStatus: {} } }
const http = makeClient({ bases, record })
const started = Date.now()
const seedText = String(args.seed)
const runId = new Date(started).toISOString().replace(/[-:]/g, '').slice(0, 15) + '-' + seedText.replace(/[^A-Za-z0-9]/g, '').slice(0, 12)

// The clock: real, or a stack's faked one (FAKETIME, set by stack.sh run for
// the runner as for the API processes). Skews are each base's Date header
// against the runner's clock, at the start and the end (K1).
const clock = {
  mode: process.env.FAKETIME ? 'faked' : 'real',
  at: process.env.SIM_CLOCK_AT || null,
  offset: process.env.FAKETIME || null,
  zone: scenario.venue.timezone,
  venue_date: null, weekday: null, server_now: null,
  same_day: !!scenario.clock,
  skew_ms: { start: null, end: null },
  warnings: [],
}
const probeOf = i => actor('probe-' + (i + 1), 0, i)
const probes = []
for (const [i, b] of bases.entries()) {
  let answer
  try {
    answer = await http.call(probeOf(i), 'GET', '/api/me', { auth: SIM_AUTH })
  } catch (err) {
    stop(2, `The sign-in probe failed at ${b} (is this a local API in test mode?): ` + (err.message || err), { http_errors: record.errors })
  }
  if (!answer.data?.is_platform_admin) stop(2, `The test sign-in is not a platform admin at ${b}: start the API with sim/scripts/local-api.sh or stack.sh (they add the row)`)
  probes.push({ base: b, probe: answer.status, at: answer.mid, skew_ms: skewMs(answer.date, answer.mid) })
}
clock.skew_ms.start = probes.map(p => ({ base: p.base, skew_ms: p.skew_ms }))
const offClock = clockProblems(probes)
if (offClock.length) {
  stop(2, 'The runner is not on the server\'s clock: ' + offClock.join('; ') + '. Run it on the stack\'s clock: bash sim/scripts/stack.sh run <name> -- node sim/run.mjs ...', { clock })
}
// The server's venue-local now (the first base's clock), for a scenario's clock.
const serverNow = new Date(Date.now() + (probes[0].skew_ms || 0))
const venueNow = localDateTime(serverNow, scenario.venue.timezone)
Object.assign(clock, { venue_date: venueNow.date, weekday: venueNow.weekday, server_now: serverNow.toISOString() })
const clockRefused = scenarioClockProblem(scenario.clock, serverNow, scenario.venue.timezone)
if (clockRefused) stop(2, clockRefused, { clock })
log(`${bases.length} base(s): ${bases.join(', ')}; clock ${clock.mode}${clock.offset ? ' (' + clock.offset + ')' : ''}, ${venueNow.date} ${venueNow.time} at the venue`)
const warning = tradingDayWarning(new Date(), scenario.venue.timezone)
if (warning) log('warning: ' + warning)

// Each actor pinned to one base (9.3, set-up step 5). S1's one venue is venue 1.
const VENUE_N = 1
const pin = (role, guest = 0) => pinOf(role, { venue: VENUE_N, count: bases.length, guest })

// ── 1. The plan ──
const plan = buildPlan(scenario, seedText)
const hash = planHash(plan)
log(`plan ${hash}: ${plan.guests.length} widget guests, ${plan.walkIns.length} walk-ins, ${plan.counter.length} counter orders; ${minutes} real minutes`)

const ledger = makeLedger()
const timings = {}
const mark = (name, t0) => { timings[name + '_ms'] = Date.now() - t0 }
const world = { http, s: scenario, plan, ledger, log, pin }
let readBack = null
let dayInfo = null
let kitchen = null

try {
  // ── 2. The venue and the devices ──
  let t0 = Date.now()
  const day = new Date(started).toISOString().slice(0, 10).replace(/-/g, '')
  const tag = `sim-${day}-${seedText.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12) || 'x'}-${randomBytes(2).toString('hex')}`
  world.v = await setupVenue({ http, scenario, tag, log, pin })
  world.host = makeOffice(http, actor('host', 2, pin('host')))
  world.host.tenant = world.v.tenantId
  // On a stack whose clock is the scenario's day, bookings and sales share it.
  world.date = serviceDate(new Date(), world.v.timezone, undefined, { sameDay: !!scenario.clock })
  const till = world.v.devices.till
  world.tillDate = till.config?.trading_day || localDateTime(new Date(), world.v.timezone).date
  world.dishes = {}
  for (const d of scenario.menu.sections.flatMap(sec => sec.items)) {
    const item = Object.values(till.config?.items || {}).find(i => i.name === d.name)
    if (item) world.dishes[d.name] = { item, price: d.price_pence }
  }
  mark('setup', t0)

  // ── 3. Bookings, before the service ──
  t0 = Date.now()
  log(`bookings for ${world.date}`)
  await bookGuests(world)
  await checkOccupancy(world, 'after the booking phase')
  mark('bookings', t0)
  if (scenario.clock) {
    const late = bookingPhaseWarning(new Date(), world.v.timezone, world.date, scenario.service.opens)
    if (late) { clock.warnings.push(late); log('warning: ' + late) }
  }

  // ── 4. The service ──
  t0 = Date.now()
  world.clock = makeServiceClock({ opens: scenario.service.opens, closes: scenario.service.closes, realMinutes: minutes })
  kitchen = startKitchen(world)
  log(`service ${scenario.service.opens} to ${scenario.service.closes} at ${world.clock.speed.toFixed(1)} times`)
  const tasks = []
  for (const b of Object.values(ledger.bookings).filter(x => x.source === 'widget')) {
    const g = plan.guests.find(x => x.n === b.plan_n)
    tasks.push(party(world, g, b.id))
  }
  for (const w of plan.walkIns) tasks.push(walkInParty(world, w))
  for (const o of plan.counter) tasks.push(counterOrder(world, o))
  await Promise.all(tasks)
  mark('service', t0)

  // ── 5. Closing ──
  t0 = Date.now()
  log('closing: waiting for the kitchen')
  if (!await kitchen.idle()) addFailure(ledger, 'kitchen', 'clear the kitchen', 'Rounds still waiting after 60 seconds')
  await kitchen.stop()
  dayInfo = await closeDay(world)
  log(`day closed (${dayInfo.day_id}), declared cash ${dayInfo.declared_cash}`)
  mark('close', t0)
} catch (err) {
  addFailure(ledger, 'run', 'the run', err)
  log('stopped: ' + (err.message || err))
}

// ── 6. Read back, whatever the run reached: a fault before the close still
// gets its bookings, checks and kitchen orders compared (D8). ──
if (kitchen && !kitchen.state.stopped) await kitchen.stop().catch(() => {})
if (world.v) {
  const t0 = Date.now()
  readBack = await readBackAll(world, dayInfo)
  mark('read_back', t0)
}

for (const d of Object.values(world.v?.devices || {})) d.closeSocket()

// ── 7. Each base at the end: /api/health and its clock (K1, P1) ──
const ends = []
for (const [i, b] of bases.entries()) {
  try {
    const a = await http.call(probeOf(i), 'GET', '/api/health')
    ends.push({ base: b, status: a.status, skew_ms: skewMs(a.date, a.mid) })
  } catch (err) {
    ends.push({ base: b, status: err.call?.status ?? 0, skew_ms: null })
  }
}
clock.skew_ms.end = ends.map(e => ({ base: e.base, skew_ms: e.skew_ms }))
timings.total_ms = Date.now() - started

const result = reconcile({ scenario, ledger, read: readBack || {}, httpErrors: record.errors })
const businessDate = readBack?.day?.business_date ? String(readBack.day.business_date).slice(0, 10) : null
const devices = world.v?.devices || {}
const runMismatches = [
  ...checkK1({
    clock: scenario.clock || null, skews: clock.skew_ms,
    venues: [{ n: VENUE_N, name: scenario.venue.name, service_date: world.date || null, business_date: businessDate }],
  }),
  ...checkP1({
    bases: bases.map((b, i) => ({ base: b, probe: probes[i]?.probe ?? null, health_at_end: ends[i]?.status ?? null, calls: record.byBase[i].calls })),
    venues: devices.till ? [{
      n: VENUE_N, till: devices.till.who.base, kitchen: devices.kitchen.who.base, counter: devices.counter.who.base,
      a5_ok: !!result.checks.find(c => c.id === 'A5')?.ok,
    }] : [],
  }),
]
result.checks.push(...runCheckRows(runMismatches))
result.mismatches.push(...runMismatches)
const processes = bases.map((b, i) => ({
  base: b,
  actors: Object.values(record.actors).filter(a => a.base === i).length,
  calls: record.byBase[i].calls, errors: record.byBase[i].errors, by_status: record.byBase[i].byStatus,
  probe: probes[i]?.probe ?? null, health_at_end: ends[i]?.status ?? null,
}))
const assign = Object.fromEntries(Object.entries(record.actors).map(([name, a]) => [name, { base: bases[a.base], addresses: a.addresses, calls: a.calls }]))
const checks = Object.values(ledger.checks)
const bookings = Object.values(ledger.bookings)
const report = buildReport({
  run: { id: runId, seed: seedText, base: http.base, bases: http.bases, minutes, started },
  scenario, plan, planHash: hash, ledger, result, record, timings,
  dates: { service_date: world.date || null, trading_day: readBack?.day?.business_date || null, till_date: world.tillDate || null, warning },
  clock, processes, assign,
  ids: world.v ? {
    tenant: world.v.tenantId, tenant_slug: world.v.tenantSlug, venue: world.v.venueId, menu: world.v.menuId,
    stream: world.v.streamId, station: world.v.stationId, day: dayInfo?.day_id || null,
    devices: Object.fromEntries(Object.entries(world.v.devices).map(([k, d]) => [k, d.id])),
  } : null,
  counts: {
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
    events_sent: ledger.events.length,
    events_refused: ledger.refused.length,
    highest_seq: ledger.maxSeq,
    socket_messages: Object.fromEntries(Object.entries(world.v?.devices || {}).map(([k, d]) => [k, d.socket.messages])),
    turned_away_list: ledger.turnedAway,
  },
})
const out = args.out ? path.resolve(args.out) : path.join(here, '.runs', runId, 'report.json')
writeReport(out, report)
process.stdout.write(JSON.stringify(report, null, 2) + '\n')
log(`${report.ok ? 'all checks passed' : report.mismatches.length + ' mismatch(es), ' + report.refused.length + ' refused'}; report ${out}`)
process.exitCode = report.exit_code

// ── The parties ──

function startMinute(world, b) {
  return toMins(localDateTime(new Date(b.starts_at), world.v.timezone).time)
}

async function party(world, g, id) {
  const { clock, ledger } = world
  try {
    const b = ledger.bookings[id]
    const at = startMinute(world, b)
    if (g.kind === 'no_show') {
      await clock.until(at + 15)
      await setStatus(world, id, 'no_show')
      return
    }
    await clock.until(at)
    await checkOccupancy(world, 'seating ' + g.name)
    await setStatus(world, id, 'arrived')
    await setStatus(world, id, 'seated')
    await serveTable(world, g, ledger.bookings[id])
    await setStatus(world, id, 'checked_out')
  } catch (err) {
    addFailure(ledger, g.name, 'service', err)
  }
}

async function walkInParty(world, w) {
  const { clock, ledger } = world
  try {
    await clock.until(w.at)
    const id = await walkIn(world, w)
    if (!id) return
    await checkOccupancy(world, 'walk-in ' + w.name)
    await setStatus(world, id, 'seated')
    await serveTable(world, w, ledger.bookings[id])
    await setStatus(world, id, 'checked_out')
  } catch (err) {
    addFailure(ledger, w.name, 'walk-in', err)
  }
}

async function counterOrder(world, o) {
  try {
    await world.clock.until(o.at)
    await serveCounter(world, o)
  } catch (err) {
    addFailure(world.ledger, 'counter order ' + o.n, 'counter', err)
  }
}

// ── The read-back, through the same doors ──

/**
 * Everything reconcile() compares, read as far as it can be. Each part that
 * fails is left undefined (reconcile reports it once as not read) and its
 * error is a failed step; the day report is read only when the day closed.
 */
async function readBackAll(world, dayInfo) {
  const { v, ledger } = world
  const auditor = makeOffice(world.http, actor('auditor', 3, world.pin('auditor')))
  auditor.tenant = v.tenantId
  const { till, kitchen: screen } = v.devices
  const part = async (what, read) => {
    try { return await read() } catch (err) { addFailure(ledger, 'auditor', 'read back ' + what, err); return undefined }
  }
  const bookings = await part('the bookings', () => readBookings({ ...world, host: auditor }))
  const checks = await part('the checks', () => auditor.call('GET', `/api/pos/venues/${v.venueId}/checks?limit=500`))
  const states = checks && await part('the check states', async () => {
    const out = {}
    for (const c of checks) out[c.id] = (await auditor.call('GET', `/api/pos/checks/${c.id}`)).check
    return out
  })
  const conflicts = await part('the conflicts', async () => {
    const answer = await auditor.call('GET', `/api/pos/venues/${v.venueId}/conflicts`)
    return Array.isArray(answer) ? answer : answer?.conflicts || []
  })
  const kitchenOrders = await part('the kitchen orders', async () => (await screen.get('/pos-api/kitchen/sync?since=0')).data?.orders || [])
  const day = dayInfo ? await part('the day report', async () => {
    const { data } = await till.get(`/pos-api/reports/day?day_id=${dayInfo.day_id}`)
    const days = (await till.get('/pos-api/days')).data
    return { ...data, business_date: data?.business_date || (Array.isArray(days) ? days.find(d => d.id === dayInfo.day_id)?.business_date : null) }
  }) : undefined
  const syncSeq = await part('the till sync', async () => (await till.get(`/pos-api/sync?since=${ledger.maxSeq}`)).data?.seq ?? null)
  const rates = till.config?.tax_rates || []
  const taxes = []
  for (const item of Object.values(till.config?.items || {})) {
    for (const [context, order_type_id] of [['eat in', v.eatIn], ['take out', v.takeOut]]) {
      const t = posTax(item, { order_type_id, revenue_stream_id: v.streamId }, till.config)
      taxes.push({ dish: item.name, context, vat_rate: t.vat_rate, rate_name: rates.find(r => r.id === t.tax_rate_id)?.name || null })
    }
  }
  const sockets = Object.fromEntries(Object.values(v.devices).map(d => [d.name, { highest: d.socket.highest, messages: d.socket.messages }]))
  return {
    setup: v.snapshot, config: till.config, taxes,
    expect: {
      stream_id: v.streamId, menu_id: v.menuId,
      staff_ids: [...v.staff.servers, v.staff.manager],
      device_ids: Object.values(v.devices).map(d => d.id),
      table_ids: Object.values(v.tables),
    },
    bookings, combos: v.combos, unallocated: v.unallocated,
    checks, states, conflicts, kitchenOrders, station_id: v.stationId,
    day, syncSeq, sockets,
  }
}
