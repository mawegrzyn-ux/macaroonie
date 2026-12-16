// A chain of venues (docs/SIMULATOR.md 9.3): the chain plan (same seed, same
// plan; a venue added moves no other; S1's hash unchanged), chain scenarios
// and templates, the address plan and its pools, the kitchen pulling as the
// app does, the limits on requests in flight, C1 to C3 with faults put in,
// each venue checked on its own ledger and calls, and the report's shape.

import { test, afterEach } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildPlan, planHash, planRun } from '../lib/plan.mjs'
import { MAX_VENUES, chainProblems, loadScenario, scenarioProblems, templateProblems } from '../lib/scenario.mjs'
import { BLOCK, K, PER_ADDRESS, guestPlace, placeOf, plannedPeaks, poolSize, venueAddresses } from '../lib/addresses.mjs'
import { actor, actorLoad, ipOf, makeClient, venueOfActor } from '../lib/http.mjs'
import { makePuller, wantsPull } from '../lib/actors/kitchen.mjs'
import { PROGRESS_MS, pool, semaphore, serviceInWave, serviceProgress, venueNames } from '../lib/chain.mjs'
import { makeServiceClock } from '../lib/clock.mjs'
import { addCheck, addFailure, makeLedger } from '../lib/ledger.mjs'
import { paced, venueReconcile } from '../lib/venue.mjs'
import { checkC1, checkC2, checkC3, groupFigures, tillMarkOk } from '../lib/reconcileChain.mjs'
import { expectedDay } from '../lib/ledger.mjs'
import { MISMATCH_CAP, buildReport, failedList, rollUp } from '../lib/report.mjs'
import { world as recorded } from './support/service.mjs'

const here = path.dirname(fileURLToPath(import.meta.url))
const scen = name => path.join(here, '..', 'scenarios', name)
const chainSmall = loadScenario(scen('chain-small.json'))
const realFetch = globalThis.fetch
afterEach(() => { globalThis.fetch = realFetch })

// ── The plan ──

test('a chain plan: same seed, same plan; each venue from its own fork', () => {
  const a = planRun(chainSmall, '42')
  const b = planRun(chainSmall, '42')
  assert.equal(a.kind, 'chain')
  assert.equal(a.hash, b.hash)
  assert.deepEqual(a.venues.map(v => v.plan), b.venues.map(v => v.plan))
  assert.notEqual(planRun(chainSmall, '43').hash, a.hash)
  assert.equal(a.venues.length, chainSmall.chain.venues)
  for (const v of a.venues) {
    assert.ok(chainSmall.chain.mix.some(m => m.template === v.template), 'a template of the mix')
    assert.deepEqual(v.plan, buildPlan(chainSmall.templates[v.template], '42:v' + v.n), 'buildPlan(template, seed:vN)')
    assert.equal(v.plan_hash, planHash(v.plan))
    assert.equal(v.scenario.menu, chainSmall.menu, 'the chain\'s one menu')
  }
})

test('a venue added moves no other venue\'s plan', () => {
  const three = planRun(chainSmall, '42')
  const ten = planRun(chainSmall, '42', { venues: 10 })
  assert.equal(ten.venues.length, 10)
  assert.deepEqual(ten.venues.slice(0, 3).map(v => [v.template, v.plan_hash]), three.venues.map(v => [v.template, v.plan_hash]))
  assert.notEqual(ten.hash, three.hash)
  assert.ok(new Set(ten.venues.map(v => v.template)).size > 1, 'ten venues draw both templates')
})

test('a single-venue scenario keeps S1\'s path: its hash for seed 42 does not move', () => {
  const s = loadScenario(scen('s1-small.json'))
  const r = planRun(s, '42')
  assert.equal(r.kind, 'venue')
  assert.equal(r.hash, '4a3f0097be87d860')
  assert.equal(r.venues.length, 1)
  assert.equal(r.venues[0].plan_hash, r.hash)
  assert.equal(r.venues[0].scenario, s)
})

// ── Scenarios and templates ──

test('a chain scenario loads its templates, each with the chain\'s menu and real minutes', () => {
  assert.deepEqual(Object.keys(chainSmall.templates).sort(), ['venues/busy.json', 'venues/small.json'])
  for (const [key, t] of Object.entries(chainSmall.templates)) {
    assert.equal(t.name, key)
    assert.equal(t.menu, chainSmall.menu)
    assert.equal(t.real_minutes, chainSmall.real_minutes)
    assert.deepEqual(scenarioProblems(t), [])
  }
  const friday = loadScenario(scen('friday-small.json'))
  assert.deepEqual(friday.clock, { weekday: 5, before: '17:15' })
  assert.equal(chainSmall.expect_chain, undefined, 'no floor of venues: C3 asks every venue to pass')
})

// A rough count from the plan alone, no server (outstanding 267): the widget
// guests book first, each at its wish or the nearest slot, on the smallest
// free place that fits for the whole table time; then each walk-in looks for
// one at its time. Tables never free early here, so it is harsher than a run.
function walkInsSeated(s, seed) {
  const toM = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m }
  const dur = s.service.table_mins, step = s.service.slot_mins
  const slots = []
  for (let m = toM(s.service.opens); m <= toM(s.service.last_seating); m += step) slots.push(m)
  const places = s.tables.map(t => ({ min: t.min, max: t.max, parts: [t.label] }))
  if (s.combination) places.push({ min: s.combination.min, max: s.combination.max, parts: s.combination.tables })
  const busy = []
  const take = (covers, at) => {
    const free = pl => pl.parts.every(t => !busy.some(b => b.t === t && b.from < at + dur && at < b.to))
    const fit = places.filter(pl => covers >= pl.min && covers <= pl.max && free(pl)).sort((a, b) => a.max - b.max)[0]
    if (fit) for (const t of fit.parts) busy.push({ t, from: at, to: at + dur })
    return Boolean(fit)
  }
  const p = buildPlan(s, seed)
  for (const g of p.guests.filter(g => g.kind !== 'leave')) {
    for (const at of [...slots].sort((a, b) => Math.abs(a - g.wish) - Math.abs(b - g.wish) || a - b)) if (take(g.covers, at)) break
  }
  return p.walkIns.filter(w => take(w.covers, Math.floor(w.at / step) * step)).length
}

test('the small template leaves room for walk-ins on almost every venue plan (outstanding 267)', () => {
  const small = chainSmall.templates['venues/small.json']
  const floor = small.expect.min_walk_ins
  const short = []
  for (let n = 1; n <= 200; n++) if (walkInsSeated(small, '42:v' + n) < floor) short.push(n)
  assert.ok(short.length <= 4, `at most 2% of 200 venue plans short of the walk-in floor, got ${short.length}: ${short.join(', ')}`)
  for (let n = 1; n <= 10; n++) assert.ok(walkInsSeated(small, '42:v' + n) >= floor, `venue ${n} of seed 42 seats a walk-in`)
  const room8 = { ...small, tables: small.tables.slice(0, 8) }
  assert.ok(walkInsSeated(room8, '42:v3') < floor, 'S1\'s room of eight tables is short for venue 3 of seed 42, as the runs found')
})

test('chain problems: the count, the mix, the paths', () => {
  const base = JSON.parse(fs.readFileSync(scen('chain-small.json'), 'utf8'))
  assert.deepEqual(chainProblems(base), [])
  const bad = (change, words) => {
    const s = structuredClone(base)
    change(s)
    const got = chainProblems(s)
    assert.ok(got.some(p => p.includes(words)), words + ': ' + got.join('; '))
  }
  bad(s => { s.chain.venues = MAX_VENUES + 1 }, 'chain.venues is 1 to 100')
  bad(s => { s.chain.venues = 0 }, 'chain.venues is 1 to 100')
  bad(s => { s.chain.mix[0].weight = 0 }, 'weight more than 0')
  bad(s => { s.chain.mix = [] }, 'chain.mix')
  bad(s => { s.chain.mix[0].template = '../s1-small.json' }, 'a path inside sim/scenarios')
  bad(s => { s.chain.at_once = 40 }, 'chain.at_once is 1 to 32')
  bad(s => { delete s.menu }, 'menu.sections')
  bad(s => { s.expect_chain = { venues_ok: 2 } }, 'expect_chain: there is no floor of venues')
  assert.deepEqual(templateProblems({ menu: {}, real_minutes: 5 }, 't.json'), ['t.json holds menu, which is the chain\'s own', 't.json holds real_minutes, which is the chain\'s own'])
  assert.deepEqual(templateProblems({ expect_chain: { venues_ok: 1 } }, 't.json'), ['t.json holds expect_chain: there is no floor of venues; C3 asks every venue to pass'])
})

test('a template that is missing, holds a menu, or does not fit its block is refused at load', () => {
  const runs = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.runs')
  fs.mkdirSync(runs, { recursive: true })
  const dir = fs.mkdtempSync(path.join(runs, 'test-chain-'))
  try {
    fs.mkdirSync(path.join(dir, 'venues'))
    const small = JSON.parse(fs.readFileSync(scen('venues/small.json'), 'utf8'))
    const chain = JSON.parse(fs.readFileSync(scen('chain-small.json'), 'utf8'))
    const write = (name, obj) => fs.writeFileSync(path.join(dir, name), JSON.stringify(obj))
    const refused = (template, words) => {
      write('venues/t.json', template)
      write('c.json', { ...chain, chain: { ...chain.chain, mix: [{ weight: 1, template: 'venues/t.json' }] } })
      assert.throws(() => loadScenario(path.join(dir, 'c.json')), err => err.message.includes(words), words)
    }
    write('c.json', { ...chain, chain: { ...chain.chain, mix: [{ weight: 1, template: 'venues/none.json' }] } })
    assert.throws(() => loadScenario(path.join(dir, 'c.json')), /venues\/none\.json cannot be read/)
    refused({ ...small, menu: chain.menu }, 'holds menu')
    refused({ ...small, guests: { ...small.guests, widget: 251 } }, 'at most 250 widget guests')
    refused({ ...small, guests: { ...small.guests, widget: 200, walk_ins: 200, counter: 200 } }, 'at most 500 checks a venue')
    refused({ ...small, devices: { kitchens: 2 } }, 'devices.kitchens is 1')
    refused({ ...small, devices: { tills: 5 } }, 'devices.tills is 1 to 4')
    write('venues/t.json', small)
    write('c.json', { ...chain, chain: { ...chain.chain, mix: [{ weight: 1, template: 'venues/t.json' }] } })
    assert.equal(loadScenario(path.join(dir, 'c.json')).templates['venues/t.json'].guests.widget, small.guests.widget)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// ── Addresses, pools and pinning ──

test('each venue has its own block of 600, all inside 10.77.x.y; block 0 is the chain\'s', () => {
  const seen = new Set()
  for (let n = 0; n <= MAX_VENUES; n++) {
    for (const k of [0, K.till, K.kitchen, K.spareEnd, K.guest, BLOCK - 1]) {
      const ip = ipOf(placeOf(n, k))
      assert.ok(!seen.has(ip), 'no two places share an address: ' + ip)
      seen.add(ip)
      assert.match(ip, /^10\.77\.(\d+)\.(\d+)$/)
      const [, c, d] = /^10\.77\.(\d+)\.(\d+)$/.exec(ip).map(Number)
      assert.ok(c <= 255 && d >= 1 && d <= 250)
    }
  }
  assert.equal(placeOf(100, 599), 60599)
  assert.equal(guestPlace(7, 1), 600 * 7 + 100)
  assert.throws(() => guestPlace(7, 251))
  assert.throws(() => placeOf(1, 600))
  assert.equal(venueOfActor('v07/till'), 7)
  assert.equal(venueOfActor('chain/office'), null)
  assert.equal(venueOfActor('probe-1'), null)
  assert.deepEqual(venueNames(chainSmall, 7), { name: 'Sim Bistro 07', slug: 'sim-venue-07' })
  assert.deepEqual(venueNames(loadScenario(scen('s1-small.json')), 1), { name: 'Sim Bistro', slug: 'sim-venue' })
})

test('an actor planned past 150 calls a minute gets more addresses, none planned over 150', () => {
  assert.equal(poolSize(0), 1)
  assert.equal(poolSize(150), 1)
  assert.equal(poolSize(151), 2)
  assert.equal(poolSize(451), 4)
  const peaks = { kitchen: 400, host: 151, till: 120, 'till-2': 90, counter: 10 }
  const a = venueAddresses(3, { peaks, devices: { tills: 2, counters: 1 } })
  assert.equal(a.names.kitchen.length, 3)
  assert.equal(a.names.host.length, 2)
  assert.equal(a.names.till.length, 1)
  assert.deepEqual(a.names['till-2'], [placeOf(3, K.till + 1)])
  assert.deepEqual(a.pooled, { host: { peak: 151, addresses: 2 }, kitchen: { peak: 400, addresses: 3 } })
  for (const [role, list] of Object.entries(a.names)) {
    assert.ok((peaks[role] || 0) / list.length <= PER_ADDRESS, role + ' stays under 150 an address')
    for (const x of list) assert.ok(x >= placeOf(3, 0) && x < placeOf(3, K.guest), 'inside the venue\'s first 100 places')
  }
  const extra = [...a.names.host.slice(1), ...a.names.kitchen.slice(1)]
  assert.ok(extra.every(x => x >= placeOf(3, K.spare) && x <= placeOf(3, K.spareEnd)), 'pools from the spare places')
  assert.equal(new Set(Object.values(a.names).flat()).size, Object.values(a.names).flat().length, 'no address twice')
  assert.throws(() => venueAddresses(3, { peaks: { kitchen: 150 * 62 } }), /no spare addresses left/)
})

test('the plan\'s busiest minute per actor grows with the speed', () => {
  const v = planRun(chainSmall, '42').venues[0]
  const devices = { tills: 2, counters: 1 }
  const fast = plannedPeaks({ plan: v.plan, scenario: v.scenario, minutes: 2, devices })
  const slow = plannedPeaks({ plan: v.plan, scenario: v.scenario, minutes: 30, devices })
  assert.deepEqual(Object.keys(fast).sort(), ['counter', 'host', 'kitchen', 'till', 'till-2'])
  for (const k of ['host', 'till', 'kitchen']) assert.ok(fast[k] > slow[k], k + ' is busier when compressed')
  assert.deepEqual(plannedPeaks({ plan: v.plan, scenario: v.scenario, minutes: 2, devices }), fast, 'pure')
  assert.ok(plannedPeaks({ plan: v.plan, scenario: v.scenario, minutes: 30, devices, pollMs: 1000 }).kitchen > slow.kitchen, 'a quicker timer pulls more')
})

test('an address pool is used in turn, one call each, and each actor\'s busiest minute is kept', async () => {
  const seen = []
  globalThis.fetch = async (url, init) => {
    seen.push(init.headers['x-forwarded-for'])
    return { status: url.toString().endsWith('/busy') ? 429 : 200, headers: { get: () => null }, text: async () => '{}' }
  }
  const record = { errors: [], counts: { calls: 0, byStatus: {} } }
  const http = makeClient({ bases: ['http://127.0.0.1:3116'], record })
  const kitchen = actor('v02/kitchen', [placeOf(2, K.kitchen), placeOf(2, K.spare)], 0)
  for (let i = 0; i < 5; i++) await http.call(kitchen, 'GET', '/x')
  await assert.rejects(http.call(kitchen, 'GET', '/busy'))
  assert.deepEqual(seen, [0, 1, 0, 1, 0, 1].map(i => kitchen.ips[i]))
  const [row] = actorLoad(record, ['http://127.0.0.1:3116'])
  assert.equal(row.name, 'v02/kitchen')
  assert.equal(row.venue, 2)
  assert.equal(row.calls, 6)
  assert.ok(row.peak_per_min >= 3 && row.peak_per_min <= 6)
  assert.ok(row.address_peak >= 3 && row.address_peak <= row.peak_per_min)
  assert.equal(row.s429, 1)
  assert.deepEqual(row.addresses, kitchen.ips)
})

// ── The kitchen pulls as the app does; limits on requests at once ──

test('the kitchen screen pulls on a pos.seq for the kitchen from another device', () => {
  assert.equal(wantsPull({ type: 'pos.seq', seq: 4, from: 'till', kinds: ['checks', 'kitchen'] }, 'k'), true)
  assert.equal(wantsPull({ type: 'pos.seq', seq: 4, from: 'till' }, 'k'), true, 'no kinds: pull')
  assert.equal(wantsPull({ type: 'pos.seq', seq: 4, from: 'till', kinds: ['checks'] }, 'k'), false)
  assert.equal(wantsPull({ type: 'pos.seq', seq: 4, from: 'k', kinds: ['kitchen'] }, 'k'), false, 'not its own')
  assert.equal(wantsPull({ type: 'pos.config' }, 'k'), false)
})

test('one pull at a time: pulls asked for while one runs make one more pull after it', async () => {
  let running = 0, most = 0, pulls = 0
  let release
  const pull = makePuller(async () => {
    running++; most = Math.max(most, running); pulls++
    await new Promise(r => { release = r; setTimeout(r, 5) })
    running--
  })
  const first = pull()
  const asks = [pull(), pull(), pull()]
  await Promise.all([first, ...asks])
  assert.equal(most, 1)
  assert.equal(pulls, 2, 'the first, then one for every ask made while it ran')
  await pull()
  assert.equal(pulls, 3)
  assert.ok(release)
})

test('the booking phase\'s limit is never passed, and the pool keeps to its size', async () => {
  const run = semaphore(3)
  let now = 0, most = 0
  const task = async () => { now++; most = Math.max(most, now); await new Promise(r => setTimeout(r, 2)); now-- }
  await Promise.all(Array.from({ length: 20 }, () => run(task)))
  assert.equal(most, 3)
  assert.equal(run.peak, 3)
  now = 0; most = 0
  await pool([...Array(10).keys()], 4, task)
  assert.equal(most, 4)
})

test('the service prints a progress line every two minutes: the service clock, venues serving, checks closed, calls, failed steps', () => {
  assert.equal(PROGRESS_MS, 120000)
  const start = Date.UTC(2026, 11, 18, 16, 31)
  const clock = makeServiceClock({ opens: '17:00', closes: '22:30', realMinutes: 20, start })
  const mk = (n, closed, failed = 0) => {
    const ledger = makeLedger()
    for (let i = 0; i < closed + 1; i++) Object.assign(addCheck(ledger, { id: `c${n}-${i}`, mode: 'table' }), { closed: i < closed })
    for (let i = 0; i < failed; i++) addFailure(ledger, 'kiosk', 'kiosk order ' + i, 'boom')
    return { n, clock, ledger }
  }
  const worlds = [mk(1, 4), mk(2, 3), mk(3, 0)]
  // Eight real minutes into a 330-minute service played in 20: 17:00 plus 132 minutes.
  const line = serviceProgress({ worlds, serving: new Set([1, 2, 3]), calls: 1234, now: start + 8 * 60000 })
  assert.equal(line, 'service: 19:12 on the service clock, 3 of 3 venue(s) serving, 7 check(s) closed, 1234 call(s), no failed step so far')
  worlds.push(mk(4, 1, 2))
  const later = serviceProgress({ worlds, serving: new Set([4]), now: start + 22 * 60000 })
  assert.equal(later, 'service: 23:03 on the service clock, 1 of 4 venue(s) serving, 8 check(s) closed, 2 failed step(s) so far')
  assert.equal(serviceProgress({ worlds: [{ n: 1, clock: null, ledger: makeLedger() }], serving: new Set() }), 'service: 0 of 1 venue(s) serving, 0 check(s) closed, no failed step so far')
})

test('a paced auditor keeps its calls apart', async () => {
  const at = []
  const office = paced({ call: async () => { at.push(Date.now()) } }, 30)
  await Promise.all([office.call(), office.call(), office.call()])
  assert.ok(at[1] - at[0] >= 25 && at[2] - at[1] >= 25, at.join(' '))
})

// ── C1 to C3 ──

const T = 'ten-1'
const MENU = 'm-1'
const made = [1, 2, 3].map(n => ({ n, id: 'ven-' + n, name: 'Sim Bistro 0' + n, slug: 'sim-venue-0' + n }))
const c1Clean = () => ({
  tenantId: T, planned: 3, made: structuredClone(made),
  venues: made.map(v => ({ id: v.id, name: v.name, slug: v.slug, tenant_id: T })),
  menus: [{ id: MENU, venue_id: null }], menuId: MENU, menuLive: 200,
  streams: made.map(v => ({ n: v.n, menu_ids: [MENU] })), errors: [], failures: [],
})

test('C1: the chain\'s set-up, clean and with each fault put in', () => {
  assert.deepEqual(checkC1(c1Clean()), [])
  const fault = (change, words, venue) => {
    const input = c1Clean()
    change(input)
    const got = checkC1(input)
    assert.ok(got.length > 0 && got.every(m => m.check === 'C1'), words)
    const hit = got.find(m => m.what.includes(words))
    assert.ok(hit, words + ': ' + got.map(m => m.what).join('; '))
    if (venue) assert.equal(hit.venue, venue)
  }
  fault(i => { i.venues.splice(1, 1) }, 'a venue made is listed', 2)
  fault(i => { i.venues.push({ id: 'ven-x', name: 'Other', slug: 'other', tenant_id: T }) }, 'a venue the simulator did not make')
  fault(i => { i.venues[2].slug = 'sim-venue' }, 'the venue\'s slug', 3)
  fault(i => { i.venues[0].tenant_id = 'ten-2' }, 'the venue is the tenant\'s', 1)
  fault(i => { i.made.pop() }, 'venues set up')
  fault(i => { i.menus.push({ id: 'm-2', venue_id: 'ven-1' }) }, 'menus in the tenant')
  fault(i => { i.menus[0].venue_id = 'ven-1' }, 'the menu is tenant-wide')
  fault(i => { i.menuLive = 404 }, 'the menu is published')
  fault(i => { i.streams[1].menu_ids = ['m-2'] }, 'the venue\'s stream names the chain\'s menu', 2)
  fault(i => { i.venues = undefined }, 'read back: the venues')
  fault(i => { i.errors.push({ actor: 'chain/office', method: 'POST', path: '/api/menus', status: 500 }) }, 'an expected answer to POST /api/menus')
  fault(i => { i.failures.push({ who: 'chain', step: 'set up the tenant', error: 'x' }) }, 'a chain step finished')
  fault(i => { i.tenantId = null }, 'the tenant')
})

const DAY = '2026-12-16'
const c2Venues = () => made.map((v, i) => ({ ...v, date: DAY, expected: { closed: 10 + i, covers: 20 + i, total: 10000 * (i + 1), cash_expected: 3000 * (i + 1) } }))
function c2Clean() {
  const venues = c2Venues()
  const forecast = {
    sees_sales: true,
    days: {
      [DAY]: {
        total_pence: 60000, final: false, so_far: true, channels: { till: 60000 },
        venues: Object.fromEntries(venues.map(v => [v.id, { total_pence: v.expected.total, final: false, channels: { till: v.expected.total }, waiting: { till: 'so far', online: 'so far' } }])),
      },
    },
  }
  const row = v => ({ 'venue.name': v.name, checks: v.expected.closed, guests: v.expected.covers, net_sales: v.expected.total / 100, total_sales: v.expected.total / 100 })
  const reports = {
    checks: { rows: venues.map(row), totals: { 'venue.name': null, checks: 33, guests: 63, net_sales: 600, total_sales: 600 } },
    days: { rows: venues.map(v => ({ 'venue.name': v.name, days_closed: 1, expected_total: v.expected.cash_expected / 100 })), totals: { days_closed: 3, expected_total: 180 } },
  }
  return { venues, forecast, reports }
}

test('C2: the group figures, clean, and "so far" accepted on the day itself', () => {
  const input = c2Clean()
  assert.deepEqual(checkC2(input), [])
  assert.equal(tillMarkOk({ final: true }), true)
  assert.equal(tillMarkOk({ final: false, waiting: { till: 'so far' } }), true)
  assert.equal(tillMarkOk({ final: false, waiting: { online: 'so far' } }), true)
  assert.equal(tillMarkOk({ final: false, waiting: { till: 'The till\'s day is still open' } }), false)
  assert.deepEqual(groupFigures(input), {
    ledger: { closed: 33, covers: 63, total: 60000, cash_expected: 18000 },
    forecast: { till: 60000, total: 60000, so_far: true },
    reports: { checks: 33, guests: 63, net_sales: 60000, total_sales: 60000, days_closed: 3, cash_expected: 18000 },
  })
})

test('C2: a venue\'s forecast row 100p off, a venue missing, a mark, a report figure, a group total', () => {
  const fault = (change, words, venue) => {
    const input = c2Clean()
    change(input)
    const got = checkC2(input)
    assert.ok(got.length > 0 && got.every(m => m.check === 'C2'), words)
    const hit = got.find(m => m.what.includes(words))
    assert.ok(hit, words + ': ' + got.map(m => m.what).join('; '))
    if (venue !== undefined) assert.equal(hit.venue, venue)
    return got
  }
  const off = fault(i => { i.forecast.days[DAY].venues['ven-2'].channels.till += 100; i.forecast.days[DAY].venues['ven-2'].total_pence += 100 }, 'the till channel (pence, forecast reader)', 2)
  assert.deepEqual([off[0].expected, off[0].actual], [20000, 20100])
  fault(i => { delete i.forecast.days[DAY].venues['ven-3'] }, 'the forecast reader has the venue\'s day', 3)
  fault(i => { i.forecast.days[DAY].venues['ven-1'].waiting.till = 'Waiting for the till to send its day' }, 'the till\'s mark', 1)
  fault(i => { i.forecast.days[DAY].venues['ven-1'].channels.online = 500 }, 'a channel the simulator did not sell through: online', 1)
  fault(i => { i.forecast.days[DAY].channels.till += 1 }, 'the group\'s till channel')
  fault(i => { i.forecast = undefined }, 'read back: the forecast reader')
  fault(i => { i.reports.checks.rows.splice(2, 1) }, 'a till.checks row for the venue', 3)
  fault(i => { i.reports.checks.rows[0].checks += 1 }, 'checks closed (till.checks)', 1)
  fault(i => { i.reports.checks.rows[1].net_sales += 0.01 }, 'net sales (pence, till.checks)', 2)
  fault(i => { i.reports.checks.rows[1].guests -= 1 }, 'guests (till.checks)', 2)
  fault(i => { i.reports.days.rows[2].expected_total += 1 }, 'cash expected (pence, till.days)', 3)
  fault(i => { i.reports.days.rows[0].days_closed = 0 }, 'days closed (till.days)', 1)
  fault(i => { i.reports.checks.rows.push({ 'venue.name': 'Elsewhere', checks: 1 }) }, 'a till.checks row for a venue the simulator did not make')
  fault(i => { i.reports.checks.totals.net_sales += 1 }, 'the group\'s net sales')
  fault(i => { i.reports.days.totals.expected_total += 1 }, 'the group\'s cash expected')
  fault(i => { i.reports = undefined }, 'read back: the reports')
})

/** The clean C2 input with online orders at each venue (S3a): 1000p, 2000p, 3000p on the reader's online channel. */
function c2Online() {
  const input = c2Clean()
  const day = input.forecast.days[DAY]
  for (const v of input.venues) {
    const total = v.n * 1000
    v.online = { orders: v.n, total, dates: [v.date] }
    const row = day.venues[v.id]
    row.channels.online = total
    row.total_pence += total
  }
  day.channels.online = 6000
  day.total_pence += 6000
  return input
}

test('C2: online orders on the reader\'s online channel, clean and with faults put in', () => {
  const clean = c2Online()
  assert.deepEqual(checkC2({ ...clean, channels: ['till', 'online'] }), [])
  assert.deepEqual(groupFigures(clean).ledger, { closed: 33, covers: 63, total: 60000, cash_expected: 18000, online_orders: 6, online: 6000 })
  assert.equal(groupFigures(clean).forecast.online, 6000)
  // Without online among the channels, sales there are a channel the simulator did not sell through.
  assert.ok(checkC2(clean).some(m => m.what === 'a channel the simulator did not sell through: online'))
  const fault = (change, words, venue) => {
    const input = c2Online()
    change(input)
    const got = checkC2({ ...input, channels: ['till', 'online'] })
    assert.ok(got.length > 0 && got.every(m => m.check === 'C2'), words)
    const hit = got.find(m => m.what.includes(words))
    assert.ok(hit, words + ': ' + got.map(m => m.what).join('; '))
    if (venue !== undefined) assert.equal(hit.venue, venue)
  }
  fault(i => { i.forecast.days[DAY].venues['ven-2'].channels.online -= 500; i.forecast.days[DAY].venues['ven-2'].total_pence -= 500 }, 'the online channel (pence, forecast reader: the orders placed)', 2)
  fault(i => { i.venues[0].online.total += 100 }, 'the venue\'s total (pence, forecast reader)', 1)
  fault(i => { i.forecast.days[DAY].channels.online += 1 }, 'the group\'s online channel')
  fault(i => { i.venues[2].online.dates = ['2026-12-18'] }, 'online orders on the venue\'s closed day', 3)
})

/** The clean C2 input with kiosk orders at each venue (S3a): 500p, 1000p, 1500p of each venue's Z were the kiosk's checks. */
function c2Kiosk() {
  const input = c2Clean()
  const day = input.forecast.days[DAY]
  for (const v of input.venues) {
    const total = v.n * 500
    v.kiosk = { orders: v.n, total }
    const row = day.venues[v.id]
    row.channels.till -= total
    row.channels.kiosk = total
    row.waiting.kiosk = 'so far'
  }
  day.channels.till -= 3000
  day.channels.kiosk = 3000
  return input
}

test('C2: kiosk checks on the reader\'s kiosk channel, clean and with faults put in (a kiosk check in the wrong channel)', () => {
  const clean = c2Kiosk()
  assert.deepEqual(checkC2({ ...clean, channels: ['till', 'kiosk'] }), [])
  assert.deepEqual(groupFigures(clean).ledger, { closed: 33, covers: 63, total: 60000, cash_expected: 18000, till: 57000, kiosk_orders: 6, kiosk: 3000 })
  assert.equal(groupFigures(clean).forecast.kiosk, 3000)
  assert.equal(groupFigures(clean).forecast.till, 57000)
  // Without kiosk among the channels, sales there are a channel the simulator did not sell through.
  assert.ok(checkC2(clean).some(m => m.what === 'a channel the simulator did not sell through: kiosk'))
  const fault = (change, words, venue) => {
    const input = c2Kiosk()
    change(input)
    const got = checkC2({ ...input, channels: ['till', 'kiosk'] })
    assert.ok(got.length > 0 && got.every(m => m.check === 'C2'), words)
    const hit = got.find(m => m.what.includes(words))
    assert.ok(hit, words + ': ' + got.map(m => m.what).join('; '))
    if (venue !== undefined) assert.equal(hit.venue, venue)
    return got
  }
  // A kiosk check counted as the till's: the venue's total is right, both channels are not.
  const wrong = fault(i => { const r = i.forecast.days[DAY].venues['ven-2']; r.channels.kiosk -= 1000; r.channels.till += 1000 }, 'the kiosk channel (pence, forecast reader: the kiosk\'s checks)', 2)
  assert.ok(wrong.some(m => m.what.startsWith('the till channel') && m.venue === 2 && m.expected === 19000 && m.actual === 20000))
  assert.ok(!wrong.some(m => m.what.startsWith('the venue\'s total')))
  fault(i => { i.forecast.days[DAY].channels.kiosk -= 1 }, 'the group\'s kiosk channel')
  fault(i => { i.forecast.days[DAY].venues['ven-3'].waiting.kiosk = 'Waiting for the till to send its day' }, 'the kiosk\'s mark', 3)
  fault(i => { i.venues[0].kiosk.total += 100 }, 'the till channel (pence, forecast reader: table and counter checks)', 1)
})

test('C3: every venue passed, else each one that did not is named (no floor)', () => {
  const ok = [{ id: 'A1', ok: true }, { id: 'A3', ok: true }]
  const venues = [1, 2, 3].map(n => ({ n, name: 'Sim Bistro 0' + n, checks: ok }))
  assert.deepEqual(checkC3({ venues }), [])
  venues[1].checks = [{ id: 'A1', ok: true }, { id: 'A3', ok: false }]
  const got = checkC3({ venues })
  assert.equal(got[0].venue, 2)
  assert.equal(got[0].what, 'Sim Bistro 02 passed A1 to A7, A10 and A11')
  assert.equal(got[0].actual, 'failed A3')
  assert.equal(got.length, 1, 'one mismatch a venue, no floor row')
  venues[2].checks = undefined
  assert.deepEqual(checkC3({ venues }).map(m => [m.venue, m.actual]), [[2, 'failed A3'], [3, 'failed not checked']])
})

// ── Each venue on its own ledger and calls; the report ──

function venueWorld(n, fault) {
  const w = recorded()
  if (fault) fault(w)
  return {
    n, name: 'Sim Bistro 0' + n, slug: 'sim-venue-0' + n, template: 'venues/small.json', planHash: 'h' + n,
    s: w.scenario, ledger: w.ledger, readBack: w.read,
    plan: { guests: [1, 2], walkIns: [1], counter: [1, 2, 3] },
    v: { venueId: 'ven-' + n, streamId: 's' + n, stationId: 'k' + n, devices: {} },
    addresses: { pooled: {}, spareLeft: 60 }, timings: { service_ms: 1 }, warnings: [],
    date: '2026-12-17', tillDate: DAY, dayInfo: { day_id: 'day' + n },
  }
}

test('each venue is checked on its own ledger, read-back and its own calls (by the venue tag)', () => {
  const errors = [{ actor: 'v02/till', method: 'POST', path: '/pos-api/events', status: 500 }, { actor: 'chain/office', method: 'GET', path: '/api/venues', status: 500 }]
  const one = venueWorld(1)
  const two = venueWorld(2, w => { w.read.checks[0].total += 100 })
  venueReconcile(one, errors)
  venueReconcile(two, errors)
  assert.deepEqual(one.result.mismatches, [], 'venue 1 has no fault, and no other venue\'s call')
  assert.deepEqual(one.httpErrors, [])
  assert.deepEqual(two.httpErrors, [errors[0]])
  assert.deepEqual(two.result.checks.filter(c => !c.ok).map(c => c.id), ['A3', 'A7'])
  const roll = rollUp([one.result.checks, two.result.checks])
  assert.deepEqual(roll.filter(c => !c.ok).map(c => c.id), ['A3', 'A7'])
  assert.equal(roll.find(c => c.id === 'A3').mismatches, 1)
  assert.deepEqual(checkC3({ venues: [one, two].map(w => ({ n: w.n, name: w.name, checks: w.result.checks })) }).map(m => [m.venue, m.actual]), [[2, 'failed A3, A7']])
})

const run = { id: 'r1', seed: '42', base: 'http://127.0.0.1:3116', bases: ['http://127.0.0.1:3116'], minutes: 5, started: Date.parse('2026-12-16T11:00:00Z') }
const S1_KEYS = ['run_id', 'ok', 'exit_code', 'seed', 'scenario', 'plan_hash', 'base', 'bases', 'minutes', 'started_at', 'finished_at', 'dates', 'clock', 'processes', 'ids', 'counts', 'expected', 'checks', 'mismatches', 'refused', 'failures', 'http_errors', 'http', 'timings', 'assign', 'plan_size']
const tenant = { tenantId: T, tenantSlug: 'sim-x', menuId: MENU }
const chainOf = () => ({ tenant, ledger: { failures: [] }, read: { dates: [DAY] }, timings: {}, booking_peak: 4, at_once: 3, figures: null })

test('the report: a chain of one keeps S1\'s fields as its one venue\'s', () => {
  const w = venueWorld(1)
  venueReconcile(w, [])
  const r = buildReport({ run, scenario: { name: 's1-small' }, planned: { hash: '4a3f0097be87d860' }, worlds: [w], chain: chainOf(), record: { errors: [], counts: { calls: 1, byStatus: {} } } })
  for (const k of S1_KEYS) assert.ok(k in r, 'S1\'s ' + k)
  assert.equal(r.ok, true)
  assert.equal(r.exit_code, 0)
  assert.equal(r.plan_hash, '4a3f0097be87d860')
  assert.deepEqual(Object.keys(r.ids), ['tenant', 'tenant_slug', 'venue', 'menu', 'stream', 'station', 'day', 'devices'])
  assert.equal(r.ids.venue, 'ven-1')
  assert.equal(r.counts.checks_closed, 2)
  assert.equal(r.expected.total, expectedDay(w.ledger).total)
  assert.deepEqual(r.checks.map(c => c.id), ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A10', 'A11', 'C1', 'C2', 'C3', 'K1', 'P1'])
  assert.deepEqual(r.plan_size, { guests: 2, walk_ins: 1, counter: 3 })
  assert.equal(r.venues.length, 1)
  assert.deepEqual(Object.keys(r.venues[0]).slice(0, 6), ['n', 'name', 'slug', 'template', 'ok', 'plan_hash'])
  assert.equal(r.chain.venues_ok, 1)
  assert.deepEqual(r.failed, [], 'nothing failed')
  assert.deepEqual(r.venues[0].dates.booked_on, null)
})

test('the report: a chain of two sums its venues, rolls the checks up and keeps the first 200 mismatches', () => {
  const one = venueWorld(1)
  const two = venueWorld(2, w => { w.read.checks[1].paid += 1 })
  for (const w of [one, two]) venueReconcile(w, [])
  const runMismatches = Array.from({ length: MISMATCH_CAP + 49 }, (_, i) => ({ check: 'C2', what: 'x' + i, expected: 0, actual: 1, ids: [] }))
  const r = buildReport({ run, scenario: { name: 'chain-small' }, planned: { hash: 'c' }, worlds: [one, two], chain: chainOf(), runMismatches, record: { errors: [], counts: { calls: 1, byStatus: {} } } })
  assert.equal(r.exit_code, 1)
  assert.equal(r.ok, false)
  assert.deepEqual(r.ids, { tenant: T, tenant_slug: 'sim-x', menu: MENU })
  assert.equal(r.counts.checks_closed, 4)
  assert.equal(r.expected.total, 2 * expectedDay(one.ledger).total)
  assert.equal(r.mismatches.length, MISMATCH_CAP)
  assert.equal(r.mismatches_more, 50)
  assert.equal(r.mismatches[0].venue, 2, 'venues\' mismatches first, each with its venue')
  assert.deepEqual(r.checks.filter(c => !c.ok).map(c => c.id), ['A3', 'C2'])
  assert.equal(r.venues[1].mismatches.length, 1, 'each venue keeps all of its own')
  assert.equal(r.venues[0].ok, true)
  assert.equal(r.venues[1].ok, false)
  assert.equal(r.chain.venues_ok, 1)
  assert.deepEqual(r.chain.checks.map(c => c.id), ['C1', 'C2', 'C3'])
  assert.deepEqual(r.failed, ['A3 at v02', 'C2'], 'what failed, by check and venue, for the last line')
  assert.equal(r.dates.till_date, DAY, 'a date every venue shares')
  assert.deepEqual(r.plan_size, { guests: 4, walk_ins: 2, counter: 6 })
})

test('a failed step anywhere, or an HTTP error, gives exit 1 even with no mismatch', () => {
  const w = venueWorld(1)
  venueReconcile(w, [])
  const chain = chainOf()
  chain.ledger.failures.push({ who: 'chain', step: 'read back the venues', error: 'x' })
  const r = buildReport({ run, scenario: { name: 's1-small' }, planned: { hash: 'h' }, worlds: [w], chain, record: { errors: [], counts: {} } })
  assert.equal(r.exit_code, 1)
  assert.equal(r.failures.length, 1)
  assert.deepEqual(r.failed, ['1 step(s) failed'])
})

test('what failed names at most five venues a check, then how many more', () => {
  const venues = Array.from({ length: 8 }, (_, i) => ({ n: i + 1, checks: [{ id: 'A2', ok: false }, { id: 'A3', ok: true }] }))
  const runMismatches = [{ check: 'C3', venue: 2 }, { check: 'C3', venue: 1 }, { check: 'K1' }, { check: 'C3', venue: 2 }]
  assert.deepEqual(failedList({ venues, runMismatches }), ['A2 at v01, v02, v03, v04, v05 and 3 more', 'C3 at v01, v02', 'K1'])
  assert.deepEqual(failedList({ venues: [], runMismatches: [], refused: 2, httpErrors: 1 }), ['2 event(s) refused', '1 unexpected answer(s)'])
})

test('a venue in a later wave: its wait for the wave is kept apart, and service_ms is the service alone (S4\'s review round)', async () => {
  const world = () => ({ n: 1, tag: 'v01', broken: false, timings: {}, ledger: makeLedger(), log: () => {} })
  const serve = async () => { await new Promise(r => setTimeout(r, 60)) }
  const later = world()
  await serviceInWave(later, Date.now() + 200, serve)
  assert.ok(later.timings.wave_wait_ms >= 180, 'the wait for the wave: ' + later.timings.wave_wait_ms)
  assert.ok(later.timings.service_ms >= 55 && later.timings.service_ms < 180, 'the service alone: ' + later.timings.service_ms)
  // The first wave (its start now or past) waits for nothing and has no wait to report.
  const first = world()
  await serviceInWave(first, Date.now() - 5, serve)
  assert.equal(first.timings.wave_wait_ms, undefined)
  assert.ok(first.timings.service_ms >= 55)
  // A venue already stopped neither waits nor serves.
  const stopped = { ...world(), broken: true }
  let served = false
  await serviceInWave(stopped, Date.now() + 10_000, async () => { served = true })
  assert.equal(served, false)
  assert.deepEqual(stopped.timings, {})
})
