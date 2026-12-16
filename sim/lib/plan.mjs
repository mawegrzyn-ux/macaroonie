// The plan of a service (docs/SIMULATOR.md D6): from a scenario and a seed,
// who books for when, party sizes, dishes, dwell times, tenders, tips and
// how the kitchen finishes each round. Plain data, no requests, no clock:
// the same scenario and seed always give the same plan (and the same hash).

import { createHash } from 'node:crypto'
import { makeRandom } from './random.mjs'
import { toMins } from './clock.mjs'
import { dishesOf } from './scenario.mjs'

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

/**
 * A chain's plan (docs/SIMULATOR.md 9.3, the plan): a fork per venue picks
 * its template from the mix by weight, then buildPlan(template, seed + ':v' +
 * n). Adding a venue moves no other venue's plan. scenario is a loaded chain
 * scenario (its `templates`); venues overrides chain.venues. The hash is over
 * { version: 2, venues }.
 */
export function buildChainPlan(scenario, seed, { venues: count } = {}) {
  const r = makeRandom(seed)
  const n = count ?? scenario.chain.venues
  const mix = scenario.chain.mix.map(m => [m.template, m.weight])
  const venues = []
  for (let i = 1; i <= n; i++) {
    const template = r.fork('venue:' + i).weighted(mix)
    venues.push({ n: i, template, plan: buildPlan(scenario.templates[template], String(seed) + ':v' + i) })
  }
  return { version: 2, scenario: scenario.name, seed: r.seed, venues }
}

/**
 * The run's plan for either kind of scenario, and its hash. A scenario
 * without `chain` keeps S1's path exactly: buildPlan(s, seed) and planHash()
 * over the bare plan, wrapped as a chain of one only after hashing (so S1's
 * hash never moves). A chain: buildChainPlan() and the hash of the whole.
 * Each venue: { n, template, scenario, plan, plan_hash }.
 */
export function planRun(scenario, seed, { venues } = {}) {
  if (!scenario.chain) {
    const plan = buildPlan(scenario, seed)
    const hash = planHash(plan)
    return { kind: 'venue', hash, venues: [{ n: 1, template: null, scenario, plan, plan_hash: hash }] }
  }
  const chain = buildChainPlan(scenario, seed, { venues })
  return {
    kind: 'chain',
    hash: planHash(chain),
    venues: chain.venues.map(v => ({ ...v, scenario: scenario.templates[v.template], plan_hash: planHash(v.plan) })),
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
