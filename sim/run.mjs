#!/usr/bin/env node
// The restaurant simulator (docs/SIMULATOR.md): a chain of venues of one
// tenant from nothing (a single-venue scenario is a chain of one), each
// venue's sped-up dinner service at the same time through the doors real
// guests, staff and devices use, then the read-back and the checks: A1 to A7,
// A10 (online orders) and A11 (kiosk orders) per venue, C1 to C3 for the
// chain, K1 the clock and P1 the processes.
// Local API only: one API process, or several (a comma list of bases, each
// actor pinned to one), on the real clock or on a stack's faked one
// (stack.sh run).
//
//   node run.mjs --base http://127.0.0.1:3093 --scenario scenarios/s1-small.json --seed 42 --minutes 5
//   node run.mjs --base http://127.0.0.1:3093 --scenario scenarios/chain-small.json --venues 10 --minutes 5
//   bash scripts/stack.sh run fri -- node run.mjs --scenario scenarios/friday-small.json --seed 42 --minutes 5
//   node run.mjs --base http://127.0.0.1:3093 --scenario scenarios/chain-small.json --minutes 3 --arrivals-x 2
//   bash scripts/stack.sh run fri -- node run.mjs --scenario scenarios/friday-small.json --minutes 3 --venue-address
//
// Every report holds `load` (S4, 9.5): each route group's latency, 429s and
// 5xx, per minute; accepted events per second; refused events by code;
// conflicts; duplicates; the runner's own event-loop lag and late starts;
// under stack.sh run each process's CPU and memory (its sampler), with any
// API process past 512 MB named; with --venue-address how close each
// venue's one address came to 200 a minute per process; and the checks L1
// to L3 (the figures gathered, the scenario's thresholds, the runner kept
// up). A run meant to bend exits 1 and still writes its report.
//
// Prints one JSON report to stdout (progress to stderr) and writes it to
// --out or .runs/<run id>/report.json. Exit 0 all matched, 1 any fault, 2
// the run could not start (no request is made to a refused address).

import path from 'node:path'
import { parseArgs } from 'node:util'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import { localDateTime } from '../shared/localInfo.js'
import { actor, actorLoad, ipOf, makeClient, parseBases } from './lib/http.mjs'
import { MAX_ARRIVALS_X, MAX_VENUES, arrivalsXProblem, isChain, loadScenario } from './lib/scenario.mjs'
import { planRun } from './lib/plan.mjs'
import { clockProblems, scenarioClockProblem, skewMs, tradingDayWarning } from './lib/clock.mjs'
import { checkC1, checkC2, checkC3, checkK1, checkP1, groupFigures, p1Untried } from './lib/reconcileChain.mjs'
import { addFailure, expectedChannels, expectedDay, expectedOnline, makeLedger, onlinePlaced } from './lib/ledger.mjs'
import { SIM_AUTH } from './lib/setup.mjs'
import { AT_ONCE, businessDateOf, makeWorlds, runChain } from './lib/chain.mjs'
import { venueReconcile } from './lib/venue.mjs'
import { buildReport, usageOf, writeReport } from './lib/report.mjs'
import { checkLoad, loadFailedHint, loadFigures, loadLine, loadNotes, startLagMonitor } from './lib/load.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const log = msg => process.stderr.write(`[sim ${new Date().toISOString().slice(11, 19)}] ${msg}\n`)
// Where the API's log is: a stack's (stack.sh run sets SIM_STACK) or local-api.sh's.
const apiLogs = () => (process.env.SIM_STACK ? `sim/.runs/stack-${process.env.SIM_STACK}/api-<port>.log` : 'sim/.runs/api-<name>.log for local-api.sh')

const USAGE = `usage: node sim/run.mjs [--base <url,...>] [--scenario <file>] [--seed <text>] [--minutes <n>]
                       [--out <file>] [--venues <1 to ${MAX_VENUES}>] [--at-once <1 to 32>]
                       [--arrivals-x <1 to ${MAX_ARRIVALS_X}>] [--venue-address] [--help]`

// The run could not start: exit 2 (or 0 for --help). The reason goes to
// stdout as JSON, to stderr, and to --out when given, so a report from an
// earlier run is never left there looking current.
function stop(code, error, extra = {}) {
  const report = { ok: false, exit_code: code, error, ...extra }
  log((code === 2 ? 'could not start: ' : '') + error)
  const out = typeof args?.out === 'string' ? path.resolve(args.out) : null
  if (out) {
    try { writeReport(out, report) } catch (err) { log('could not write ' + out + ': ' + (err.message || err)) }
  }
  process.stdout.write(JSON.stringify(report, null, 2) + '\n')
  process.exit(code)
}

let args
try {
  ({ values: args } = parseArgs({
    options: {
      // A comma list; when left out, SIM_BASES (stack.sh run), else S1's address.
      base: { type: 'string' },
      scenario: { type: 'string', default: path.join(here, 'scenarios', 's1-small.json') },
      seed: { type: 'string', default: '42' },
      minutes: { type: 'string' },
      out: { type: 'string' },
      // A chain's venue count and its set-up pool, over the scenario's.
      venues: { type: 'string' },
      'at-once': { type: 'string' },
      // S4: every venue's arrivals times x, over the scenario's load.arrivals_x.
      'arrivals-x': { type: 'string' },
      // S4: every device of a venue sends the venue's one address (no pools for them).
      'venue-address': { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  }))
} catch (err) {
  stop(2, String(err.message || err) + '\n' + USAGE)
}
if (args.help) {
  process.stdout.write(USAGE + '\n')
  process.exit(0)
}
// The runner's own event-loop lag over the whole run (S4 story 5); the
// service's is runChain()'s.
const runLag = startLagMonitor()

// ── 0. Guard every address (no request yet), read the scenario and plan the
// run (pure), then probe each base's sign-in and clock (D1, D-a rule 2) ──
const { bases, problems: baseProblems } = parseBases(args.base, process.env)
if (baseProblems.length) stop(2, baseProblems.join('; '), { base: args.base ?? process.env.SIM_BASES ?? null })

let scenario
try { scenario = loadScenario(path.resolve(args.scenario)) } catch (err) { stop(2, String(err.message || err)) }
const minutes = Number(args.minutes ?? scenario.real_minutes ?? 5)
if (!(minutes > 0 && minutes <= 60)) stop(2, '--minutes must be more than 0 and at most 60')
const whole = (text, lo, hi) => (/^\d+$/.test(String(text)) && Number(text) >= lo && Number(text) <= hi ? Number(text) : null)
let venueCount
if (args.venues != null) {
  if (!isChain(scenario)) stop(2, '--venues is for a chain scenario; ' + scenario.name + ' is one venue')
  venueCount = whole(args.venues, 1, MAX_VENUES)
  if (venueCount == null) stop(2, `--venues must be a whole number from 1 to ${MAX_VENUES}`)
}
let atOnce = scenario.chain?.at_once ?? AT_ONCE
if (args['at-once'] != null) {
  atOnce = whole(args['at-once'], 1, 32)
  if (atOnce == null) stop(2, '--at-once must be a whole number from 1 to 32')
}

// The arrival multiplier (S4 story 2): --arrivals-x over load.arrivals_x; at
// x other than 1 the plan (and its hash) changes, and the x1 hash is kept
// beside it in the report.
let arrivalsX = scenario.load?.arrivals_x ?? 1
if (args['arrivals-x'] != null) {
  const x = /^\d+(\.\d+)?$/.test(args['arrivals-x']) ? Number(args['arrivals-x']) : NaN
  if (arrivalsXProblem(x)) stop(2, `--arrivals-x must be a number from 1 to ${MAX_ARRIVALS_X}`)
  arrivalsX = x
}

const seedText = String(args.seed)
let planned, planHashX1 = null
try {
  planned = planRun(scenario, seedText, { venues: venueCount, arrivalsX })
  if (arrivalsX !== 1) planHashX1 = planRun(scenario, seedText, { venues: venueCount }).hash
} catch (err) {
  stop(2, String(err.message || err))
}
const zones = [...new Set(planned.venues.map(v => v.scenario.venue.timezone))]
const zone = planned.venues[0].scenario.venue.timezone

const record = { errors: [], counts: { calls: 0, byStatus: {} } }
const http = makeClient({ bases, record })
const started = Date.now()
const runId = new Date(started).toISOString().replace(/[-:]/g, '').slice(0, 15) + '-' + seedText.replace(/[^A-Za-z0-9]/g, '').slice(0, 12)

// Every venue's world, its addresses and their pools, before any request.
let worlds
try {
  worlds = makeWorlds({ http, scenario, planned, minutes, bases: bases.length, log, sameDay: !!scenario.clock, venueAddress: !!args['venue-address'] })
} catch (err) {
  stop(2, String(err.message || err))
}

// The clock: real, or a stack's faked one (FAKETIME, set by stack.sh run for
// the runner as for the API processes). Skews are each base's Date header
// against the runner's clock, at the start and the end (K1).
const clock = {
  mode: process.env.FAKETIME ? 'faked' : 'real',
  at: process.env.SIM_CLOCK_AT || null,
  offset: process.env.FAKETIME || null,
  zone,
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
const venueNow = localDateTime(serverNow, zone)
Object.assign(clock, { venue_date: venueNow.date, weekday: venueNow.weekday, server_now: serverNow.toISOString() })
for (const z of zones) {
  const clockRefused = scenarioClockProblem(scenario.clock, serverNow, z)
  if (clockRefused) stop(2, clockRefused, { clock })
}
log(`${bases.length} base(s): ${bases.join(', ')}; clock ${clock.mode}${clock.offset ? ' (' + clock.offset + ')' : ''}, ${venueNow.date} ${venueNow.time} at the venue`)
const warning = tradingDayWarning(new Date(), zone)
if (warning) log('warning: ' + warning)
if (arrivalsX !== 1) log(`arrivals x${arrivalsX}: plan ${planned.hash} (${planHashX1} at x1)`)
if (args['venue-address']) log('venue address: every device of a venue sends the venue\'s one address (no pools for them), ' + worlds.map(w => w.tag + ' ' + ipOf(w.addresses.shared.address)).join(', '))
log(`plan ${planned.hash}: ${worlds.length} venue(s), ` + worlds.map(w => `${w.tag} ${w.template || scenario.name} (${w.plan.guests.length} widget, ${w.plan.walkIns.length} walk-in, ${w.plan.counter.length} counter${w.plan.online ? ', ' + w.plan.online.length + ' online' : ''}${w.plan.kiosk ? ', ' + w.plan.kiosk.length + ' kiosk' : ''})`).join('; ') + `; ${minutes} real minutes`)

// ── 1. The chain's day: the tenant, the venues in two passes, every booking
// phase, every service, every close, each read-back, the chain's read-back ──
const day = new Date(started).toISOString().slice(0, 10).replace(/-/g, '')
const tag = `sim-${day}-${seedText.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12) || 'x'}-${randomBytes(2).toString('hex')}`
let chain
try {
  chain = await runChain({ http, scenario, worlds, tag, log, atOnce, calls: () => record.counts.calls })
} catch (err) {
  // runChain records its faults as failed steps; this is a fault in the runner itself.
  chain = { tenant: null, worlds, ledger: makeLedger(), read: null, timings: {}, booking_peak: 0 }
  addFailure(chain.ledger, 'run', 'the run', err)
  log('stopped: ' + (err.message || err))
}
chain.at_once = atOnce

// ── 2. Each base at the end: /api/health and its clock (K1, P1) ──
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
for (const w of worlds) clock.warnings.push(...w.warnings.map(x => w.tag + ': ' + x))
const timings = { ...chain.timings, total_ms: Date.now() - started }

// ── 3. The checks: A1 to A7, A10 and A11 per venue, then C1 to C3, K1 and P1 ──
for (const w of worlds) venueReconcile(w, record.errors)
const made = worlds.filter(w => w.v)
const anyOnline = worlds.some(w => w.plan.online?.length)
const anyKiosk = worlds.some(w => w.plan.kiosk?.length)
const c2Venues = made.map(w => ({
  n: w.n, id: w.v.venueId, name: w.name, date: businessDateOf(w), expected: expectedDay(w.ledger),
  ...(w.plan.online?.length ? { online: { ...expectedOnline(w.ledger), dates: [...new Set(onlinePlaced(w.ledger).map(r => r.service_date).filter(Boolean))] } } : {}),
  // The kiosk's closed checks (S3a): the reader's kiosk channel; the till channel is the rest of the Z.
  ...(w.plan.kiosk?.length ? { kiosk: expectedChannels(w.ledger).kiosk } : {}),
}))
const channels = ['till', ...(anyKiosk ? ['kiosk'] : []), ...(anyOnline ? ['online'] : [])]
const p1 = {
  bases: bases.map((b, i) => ({ base: b, probe: probes[i]?.probe ?? null, health_at_end: ends[i]?.status ?? null, calls: record.byBase[i].calls })),
  venues: made.filter(w => w.v.devices).map(w => ({
    n: w.n, till: w.v.devices.till.who.base, kitchen: w.v.devices.kitchen.who.base, counter: w.v.devices.counter.who.base,
    a5_ok: !!w.result?.checks.find(c => c.id === 'A5')?.ok,
    online_bases: onlinePlaced(w.ledger).map(r => r.base), a10_ok: !!w.result?.checks.find(c => c.id === 'A10')?.ok,
  })),
}
const untried = p1Untried(p1)
if (untried.length) log('P1: no online order crossed processes at ' + untried.join(', ') + ' (every order placed there was on the kitchen screen\'s base)')
const runMismatches = [
  ...checkC1({
    tenantId: chain.tenant?.tenantId || null, planned: worlds.length,
    made: made.map(w => ({ n: w.n, id: w.v.venueId, name: w.name, slug: w.slug })),
    venues: chain.read?.venues, menus: chain.read?.menus, menuId: chain.tenant?.menuId || null, menuLive: chain.read?.menu_live,
    streams: made.filter(w => w.v.snapshot).map(w => ({ n: w.n, menu_ids: (w.v.snapshot.revenue_streams || []).find(x => x.id === w.v.streamId)?.menu_ids || null })),
    errors: record.errors.filter(e => String(e.actor).startsWith('chain/')),
    failures: chain.ledger.failures,
  }),
  ...checkC2({ venues: c2Venues, forecast: chain.read?.forecast, reports: chain.read?.reports, channels }),
  ...checkC3({ venues: worlds.map(w => ({ n: w.n, name: w.name, checks: w.result?.checks })) }),
  ...checkK1({
    clock: scenario.clock || null, skews: clock.skew_ms,
    venues: worlds.map(w => ({ n: w.n, name: w.name, service_date: w.date || null, business_date: businessDateOf(w), booked_on: w.bookedOn || null, early_hours: !!w.earlyHours })),
  }),
  ...checkP1(p1),
]
chain.figures = groupFigures({ venues: c2Venues, forecast: chain.read?.forecast, reports: chain.read?.reports })

const processes = bases.map((b, i) => ({
  base: b,
  actors: Object.values(record.actors).filter(a => a.base === i).length,
  calls: record.byBase[i].calls, errors: record.byBase[i].errors, by_status: record.byBase[i].byStatus,
  probe: probes[i]?.probe ?? null, health_at_end: ends[i]?.status ?? null,
}))
const assign = Object.fromEntries(Object.entries(record.actors).map(([name, a]) => [name, { base: bases[a.base], addresses: a.addresses, calls: a.calls }]))
// Each actor's calls and busiest minute, beside the plan's busiest minute for it (9.3 step 4).
const actors = actorLoad(record, bases).map(a => {
  const w = a.venue ? worlds.find(x => x.n === a.venue) : null
  const role = String(a.name).split('/')[1]
  return { ...a, planned_peak: w?.peaks?.[role] ?? null }
})
// The load figures (S4, 9.5): in every run's report, with each process's
// usage from the stack's sampler when the run is under stack.sh run.
const underStack = !!process.env.SIM_STACK
const load = loadFigures({
  record, worlds, bases,
  runner: { service: chain.runner, run: runLag.stop() },
  arrivals: { x: arrivalsX, plan_hash_x1: planHashX1 },
  waves: chain.waves,
  usage: usageOf(process.env.SIM_USAGE || null, { from: started, to: Date.now() }),
})
// L1 to L3 (9.7): the figures gathered, the scenario's thresholds, the runner kept up.
const loadChecked = checkLoad(load, {
  thresholds: scenario.load?.thresholds || null,
  made: made.map(w => w.tag),
  sampled: underStack,
  ports: bases.map(b => new URL(b).port),
  venueAddress: !!args['venue-address'],
})
load.thresholds = loadChecked.thresholds
runMismatches.push(...loadChecked.mismatches)
const report = buildReport({
  run: { id: runId, seed: seedText, base: http.base, bases: http.bases, minutes, started },
  scenario, planned, worlds, chain, runMismatches, untried, record, clock, processes, assign, actors, timings, warning, bases, load,
})
const out = args.out ? path.resolve(args.out) : path.join(here, '.runs', runId, 'report.json')
writeReport(out, report)
process.stdout.write(JSON.stringify(report, null, 2) + '\n')
log(loadLine(load))
for (const line of loadNotes(load)) log(line)
log(`${report.ok ? 'all checks passed' : (report.mismatches.length + report.mismatches_more) + ' mismatch(es), ' + report.refused.length + ' refused'}; ${report.chain.venues_ok} of ${worlds.length} venue(s) passed; report ${out}`)
if (!report.ok) {
  // Where to look: the failing checks with their venues, then the API logs;
  // under load (or with a 429 or 5xx) the load block first, and whether the
  // runner kept up, so bending is not read as a wrong figure (S4's review round).
  const underLoad = loadFailedHint(load, { venueAddress: !!args['venue-address'] })
  log('failed: ' + report.failed.join('; ') + '. Read mismatches (check, what, expected, actual, venue) in the report, then the API logs (' + apiLogs() + ')' + (underLoad ? '. ' + underLoad : ''))
}
process.exitCode = report.exit_code
