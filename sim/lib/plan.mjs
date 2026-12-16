// The plan of a service (docs/SIMULATOR.md D6): from a scenario and a seed,
// who books for when, party sizes, dishes, dwell times, tenders, tips and
// how the kitchen finishes each round. Plain data, no requests, no clock:
// the same scenario and seed always give the same plan (and the same hash).
// From S4 (9.5) also the arrival multiplier and a chain's waves; a scenario
// with neither plans, and hashes, as before.

import { createHash } from 'node:crypto'
import { makeRandom } from './random.mjs'
import { toMins } from './clock.mjs'
import { arrivalsXProblem, dishesOf, scenarioProblems } from './scenario.mjs'

/** One line per dish, in menu order: [{ dish, qty }]. */
function countDishes(names, order) {
  const n = new Map()
  for (const name of names) n.set(name, (n.get(name) || 0) + 1)
  return [...n.entries()].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([dish, qty]) => ({ dish, qty }))
}

function meal(g, covers, s, withDessert) {
  const all = dishesOf(s)
  const order = all.map(d => d.name)
  const mains = all.filter(d => d.main).map(d => d.name)
  const starters = all.filter(d => d.starter).map(d => d.name)
  const desserts = all.filter(d => d.dessert).map(d => d.name)
  const first = []
  for (let c = 0; c < covers; c++) {
    if (starters.length && g.chance(s.starter ?? 0.5)) first.push(g.pick(starters))
    first.push(g.pick(mains))
  }
  const rounds = [countDishes(first, order)]
  if (withDessert && g.chance(s.dessert)) {
    const sweet = []
    for (let c = 0; c < Math.ceil(covers / 2); c++) sweet.push(g.pick(desserts))
    rounds.push(countDishes(sweet, order))
  }
  return rounds
}

function payment(g, s) {
  const tender = g.chance(s.pay.cash) ? 'cash' : 'card_external'
  const tip_pct = tender === 'card_external' && g.chance(s.pay.tip_card) ? g.pick(s.pay.tip_pct) : 0
  return { tender, tip_pct }
}

const span = (g, r) => g.int(r[0], r[1])

export function buildPlan(s, seed) {
  const r = makeRandom(seed)
  const opens = toMins(s.service.opens)
  const closes = toMins(s.service.closes)
  const last = toMins(s.service.last_seating)
  const step = s.service.slot_mins
  const slots = []
  for (let m = opens; m <= last; m += step) slots.push(m)
  const [peakFrom, peakTo] = (s.guests.peak || [s.service.opens, s.service.last_seating]).map(toMins)
  const servers = s.staff.servers.length

  // Which widget guests leave their hold and which do not show.
  const order = r.fork('roles').shuffle([...Array(s.guests.widget).keys()])
  const leaves = new Set(order.slice(0, s.guests.leave))
  const noShows = new Set(order.slice(s.guests.leave, s.guests.leave + s.guests.no_show))

  const guests = []
  for (let i = 0; i < s.guests.widget; i++) {
    const g = r.fork('guest:' + i)
    const covers = g.weighted(s.guests.party)
    const wish = g.weighted(slots.map(m => [m, m >= peakFrom && m <= peakTo ? 3 : 1]))
    const rounds = meal(g, covers, s, true)
    guests.push({
      n: i + 1,
      name: 'Sim guest ' + (i + 1),
      covers,
      wish,
      kind: leaves.has(i) ? 'leave' : noShows.has(i) ? 'no_show' : 'dine',
      rounds,
      cook: rounds.map(() => span(g, s.dwell.cook)),
      kitchen: rounds.map(() => (g.chance(0.5) ? 'items' : 'bump')),
      dwell: { order: span(g, s.dwell.order), eat: span(g, s.dwell.eat), dessert_eat: span(g, s.dwell.dessert_eat), pay: span(g, s.dwell.pay) },
      server: g.int(0, servers - 1),
      ...payment(g, s),
    })
  }

  const walkIns = []
  for (let i = 0; i < s.guests.walk_ins; i++) {
    const g = r.fork('walk_in:' + i)
    const covers = g.weighted(s.guests.walk_in_party || s.guests.party)
    const rounds = meal(g, covers, s, false)
    walkIns.push({
      n: i + 1,
      name: 'Walk-in ' + (i + 1),
      at: g.int(opens, last),
      covers,
      rounds,
      cook: rounds.map(() => span(g, s.dwell.cook)),
      kitchen: rounds.map(() => (g.chance(0.5) ? 'items' : 'bump')),
      dwell: { order: span(g, s.dwell.order), eat: span(g, s.dwell.eat), dessert_eat: 0, pay: span(g, s.dwell.pay) },
      server: g.int(0, servers - 1),
      ...payment(g, s),
    })
  }

  const counter = []
  const names = dishesOf(s).map(d => d.name)
  for (let i = 0; i < s.guests.counter; i++) {
    const g = r.fork('counter:' + i)
    const picks = []
    const k = g.int(1, 3)
    for (let j = 0; j < k; j++) picks.push(g.pick(names))
    counter.push({
      n: i + 1,
      at: g.int(opens, closes - 30),
      rounds: [countDishes(picks, names)],
      cook: [span(g, s.dwell.cook)],
      kitchen: [g.chance(0.5) ? 'items' : 'bump'],
      server: g.int(0, servers - 1),
      tender: g.chance(s.pay.cash) ? 'cash' : 'card_external',
      tip_pct: 0,
    })
  }
  walkIns.sort((a, b) => a.at - b.at || a.n - b.n)
  counter.sort((a, b) => a.at - b.at || a.n - b.n)

  const plan = { version: 1, scenario: s.name, seed: r.seed, guests, walkIns, counter }
  // S3a's online orders, on forks of their own; the key is left off a plan
  // that has none, so a scenario without them keeps its hash (9.3, the plan).
  if ((s.guests.online || 0) > 0) plan.online = onlineOrders(r, s, names, opens, closes)
  // S3a's kiosk orders, the same way (9.4 story 5).
  if ((s.guests.kiosk || 0) > 0) plan.kiosk = kioskOrders(r, s, names, opens, closes)
  return plan
}

/**
 * Kiosk orders (9.4 story 5): each guest's moment, kiosk, basket (the
 * scenario's kiosk.basket dishes, any section), how they pay (card, else at
 * the counter), for a card whether the first tap is declined and whether the
 * guest then tries again (approved), for the counter how many minutes the
 * guest takes to walk there and who takes the cash, and how the kitchen
 * finishes it.
 */
function kioskOrders(r, s, names, opens, closes) {
  const k = s.kiosk || {}
  const basket = k.basket || [1, 3]
  const kiosks = s.devices?.kiosks || 1
  const servers = s.staff.servers.length
  const out = []
  for (let i = 0; i < s.guests.kiosk; i++) {
    const g = r.fork('kiosk:' + i)
    const picks = []
    const n = g.int(basket[0], basket[1])
    for (let j = 0; j < n; j++) picks.push(g.pick(names))
    const method = g.chance(k.card ?? 0.85) ? 'card' : 'counter'
    const order = {
      n: i + 1,
      at: g.int(opens, closes - 30),
      kiosk: g.int(0, kiosks - 1),
      lines: countDishes(picks, names),
      method,
      cook: [span(g, s.dwell.cook)],
      kitchen: [g.chance(0.5) ? 'items' : 'bump'],
    }
    if (method === 'card') {
      order.decline = g.chance(k.decline ?? 0)
      if (order.decline) order.retry = g.chance(k.retry ?? 0)
    } else {
      order.walk = g.int(1, 3)
      order.server = g.int(0, servers - 1)
    }
    out.push(order)
  }
  return out.sort((a, b) => a.at - b.at || a.n - b.n)
}

/**
 * Online collection orders (9.4 story 2): each guest's moment, basket (the
 * scenario's online.basket dishes, any section), how they pay (pay at the
 * venue, else the demo gateway, failing for the planned share), how a
 * pay-at-venue order is paid at collection, and how the kitchen finishes it.
 */
function onlineOrders(r, s, names, opens, closes) {
  const o = s.online || {}
  const basket = o.basket || [1, 4]
  const out = []
  for (let i = 0; i < s.guests.online; i++) {
    const g = r.fork('online:' + i)
    const picks = []
    const k = g.int(basket[0], basket[1])
    for (let j = 0; j < k; j++) picks.push(g.pick(names))
    const method = g.chance(o.pay_at_venue ?? 0.5) ? 'pay_at_venue' : 'demo'
    const order = {
      n: i + 1,
      at: g.int(opens, closes - 30),
      lines: countDishes(picks, names),
      method,
      cook: [span(g, s.dwell.cook)],
      kitchen: [g.chance(0.5) ? 'items' : 'bump'],
    }
    if (method === 'demo') order.demo_fail = g.chance(o.demo_fail ?? 0)
    else order.collect = g.chance(s.pay.cash) ? 'cash' : 'card_terminal'
    out.push(order)
  }
  return out.sort((a, b) => a.at - b.at || a.n - b.n)
}

/** A short hash of the plan, for the report: same plan, same hash. */
export function planHash(plan) {
  return createHash('sha256').update(JSON.stringify(plan)).digest('hex').slice(0, 16)
}

// ── The arrival multiplier and the waves (S4, 9.5 stories 2 and 3) ──

/** The guest counts the multiplier scales: every arrival the plan draws. */
export const ARRIVALS = ['widget', 'leave', 'no_show', 'walk_ins', 'counter', 'online', 'kiosk']

/**
 * A venue scenario with its arrivals times x (S4 story 2): widget guests
 * (with their leavers and no-shows), walk-ins, counter, online and kiosk
 * orders, each rounded. The widget booking floor (min_widget_bookings)
 * stays: the room caps it. The walk-in floor is waived (min_walk_ins 0, set
 * even when the scenario leaves it out, whose default is 1): above x1 the
 * widget guests fill the room before the walk-ins come, so a floor of 1
 * fails on the plan, not the server (S4 part 3, outstanding 278); the
 * walk-ins seated are still checked. The order floors (min_online_orders,
 * min_kiosk_orders) scale with x, rounded down. The two limits on guests
 * turned away grow by the guests added (a full room, or full collection
 * slots, may turn every one of them away). x of 1 gives the scenario back
 * unchanged. The floors are not in the plan, so no plan hash moves with them.
 */
export function scaleArrivals(s, x) {
  if (x === 1) return s
  const was = s.guests || {}
  const g = { ...was }
  for (const k of ARRIVALS) if (Number.isInteger(g[k])) g[k] = Math.round(g[k] * x)
  // Leavers and no-shows are widget guests: rounding never makes them more.
  if (Number.isInteger(g.widget)) {
    g.leave = Math.min(g.leave || 0, g.widget)
    g.no_show = Math.min(g.no_show || 0, g.widget - g.leave)
  }
  const e = { ...(s.expect || {}), min_walk_ins: 0 }
  const added = k => Math.max(0, (g[k] || 0) - (was[k] || 0))
  if (Number.isInteger(e.max_turned_away)) e.max_turned_away += added('widget') + added('walk_ins')
  if (Number.isInteger(e.max_online_turned_away)) e.max_online_turned_away += added('online')
  if (Number.isInteger(e.min_online_orders)) e.min_online_orders = Math.floor(e.min_online_orders * x)
  if (Number.isInteger(e.min_kiosk_orders)) e.min_kiosk_orders = Math.floor(e.min_kiosk_orders * x)
  return { ...s, guests: g, expect: e }
}

/**
 * A loaded scenario at x: a single venue scaled, or a chain with each of its
 * templates scaled, each checked again as a whole (a venue's address block
 * and the read-back caps still hold). Throws a sentence when x is refused or
 * a scaled venue no longer fits.
 */
export function applyArrivals(scenario, x) {
  const why = arrivalsXProblem(x)
  if (why) throw new Error('--arrivals-x: ' + why)
  if (x === 1) return scenario
  const check = (vs, what) => {
    const problems = scenarioProblems(vs)
    if (problems.length) throw new Error('At ' + x + ' times the arrivals, ' + what + ' no longer fits: ' + problems.join('; '))
    return vs
  }
  if (!scenario.chain) return check(scaleArrivals(scenario, x), scenario.name)
  const templates = Object.fromEntries(Object.entries(scenario.templates).map(([key, t]) => [key, check(scaleArrivals(t, x), 'the template ' + key)]))
  return { ...scenario, templates }
}

/**
 * Each venue's wave (1, 2, ...) for count venues (S4 story 3): in venue
 * order, each wave takes its `venues`; venues past the last wave's share
 * join the last wave, and a wave past the venue count is left empty.
 */
export function assignWaves(waves, count) {
  const out = []
  waves.forEach((w, i) => { for (let k = 0; k < w.venues && out.length < count; k++) out.push(i + 1) })
  while (out.length < count) out.push(waves.length)
  return out
}

/**
 * A chain's plan (docs/SIMULATOR.md 9.3, the plan): a fork per venue picks
 * its template from the mix by weight, then buildPlan(template, seed + ':v' +
 * n). Adding a venue moves no other venue's plan. scenario is a loaded chain
 * scenario (its `templates`); venues overrides chain.venues. The hash is over
 * { version: 2, venues }. With load.waves (S4) each venue also carries its
 * wave, and at an arrival multiplier other than 1 the plan says it
 * (arrivals_x); without them the plan, and its hash, are as before.
 */
export function buildChainPlan(scenario, seed, { venues: count, arrivalsX = 1 } = {}) {
  const r = makeRandom(seed)
  const n = count ?? scenario.chain.venues
  const mix = scenario.chain.mix.map(m => [m.template, m.weight])
  const waves = scenario.load?.waves ? assignWaves(scenario.load.waves, n) : null
  const venues = []
  for (let i = 1; i <= n; i++) {
    const template = r.fork('venue:' + i).weighted(mix)
    venues.push({ n: i, template, ...(waves ? { wave: waves[i - 1] } : {}), plan: buildPlan(scenario.templates[template], String(seed) + ':v' + i) })
  }
  return { version: 2, scenario: scenario.name, seed: r.seed, ...(arrivalsX !== 1 ? { arrivals_x: arrivalsX } : {}), venues }
}

/**
 * The run's plan for either kind of scenario, and its hash. A scenario
 * without `chain` keeps S1's path exactly: buildPlan(s, seed) and planHash()
 * over the bare plan, wrapped as a chain of one only after hashing (so S1's
 * hash never moves). A chain: buildChainPlan() and the hash of the whole.
 * arrivalsX (S4): the scenario's arrivals times x first (applyArrivals(),
 * which throws when a venue no longer fits); at x other than 1 the hash is
 * over { arrivals_x, plan } for a single venue, so it changes and says why.
 * Each venue: { n, template, wave (with waves), scenario, plan, plan_hash }.
 */
export function planRun(scenario, seed, { venues, arrivalsX = 1 } = {}) {
  const s = applyArrivals(scenario, arrivalsX)
  if (!s.chain) {
    const plan = buildPlan(s, seed)
    const hash = arrivalsX === 1 ? planHash(plan) : planHash({ arrivals_x: arrivalsX, plan })
    return { kind: 'venue', hash, venues: [{ n: 1, template: null, scenario: s, plan, plan_hash: hash }] }
  }
  const chain = buildChainPlan(s, seed, { venues, arrivalsX })
  return {
    kind: 'chain',
    hash: planHash(chain),
    venues: chain.venues.map(v => ({ ...v, scenario: s.templates[v.template], plan_hash: planHash(v.plan) })),
  }
}

/** A tip on an amount at a percentage, in whole pence. */
export function tipOn(amount, pct) {
  return pct > 0 ? Math.round((amount * pct) / 100) : 0
}

/** Cash handed over: the amount rounded up to the next 5, 10, 20 or 50 pound note. */
export function cashTendered(amount) {
  for (const note of [500, 1000, 2000, 5000]) if (amount <= note) return note
  return Math.ceil(amount / 5000) * 5000
}
