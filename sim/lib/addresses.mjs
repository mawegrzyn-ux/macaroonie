// Addresses for a chain (docs/SIMULATOR.md 9.3, set-up step 4; D10, D-e):
// venue n has the block 600 * n to 600 * n + 599 of 10.77.x.y, its actors at
// fixed places in it, and block 0 is the chain's own. Before the run the plan
// gives each actor's busiest real minute at the run's speed; an actor planned
// past 150 calls a minute (the API allows 200 per address, per process) gets
// more addresses from its venue's spare places, used in turn. With
// --venue-address (S4, 9.5 story 9) every device of a venue sends the venue's
// one address instead (place 9), with no pool. Pure: no requests.

import { toMins } from './clock.mjs'

export const BLOCK = 600
/**
 * Places in a venue's block: office, host, six auditors, the online orders'
 * office side, the venue's one address for its devices (--venue-address, S4),
 * devices (kiosks 35 to 38), spare (pools), guests.
 */
export const K = { office: 0, host: 1, auditor: 2, auditors: 6, orders: 8, venue: 9, till: 10, counter: 20, kitchen: 30, kiosk: 35, spare: 40, spareEnd: 99, guest: 100, online: 350 }
/** The API's limit a minute per address, per process (app.js); routes with a limit of their own (pairing, card payments) count apart. */
export const API_LIMIT = 200
/** The most calls a minute one simulated address is planned to make. */
export const PER_ADDRESS = 150

/** The address number (for actor()) of place k in venue n's block; venue 0 is the chain's. */
export function placeOf(n, k) {
  if (!(Number.isInteger(n) && n >= 0) || !(Number.isInteger(k) && k >= 0 && k < BLOCK)) throw new Error(`No place ${k} in block ${n}`)
  return BLOCK * n + k
}

/** How many addresses an actor planned at `peak` calls a minute needs (at least one). */
export function poolSize(peak, limit = PER_ADDRESS) {
  return Math.max(1, Math.ceil((Number(peak) || 0) / limit))
}

/**
 * Each actor's planned busiest real minute (calls), from a venue's plan.
 * minutes: the run's real minutes; devices: { tills, counters }; pollMs: the
 * kitchen screen's timer. Calls per step, as the actors make them:
 * - host: per seated party 1 read and 2 statuses at its slot, 1 at checkout;
 *   a no-show 1; a walk-in 3 to book, 1 read and 1 status, 1 at checkout;
 * - till (each): per party 1 post to open, 1 a round, 1 to pay;
 * - counter (each): 1 post an order;
 * - kitchen: its timer, one pull per post it hears, and per round finished a
 *   pull, a post and a pull;
 * - orders (S3a, the online orders' office side): per order placed, a list
 *   and up to 3 reads when it is cooked, a payment and a status (6), and the
 *   kitchen hears each order arrive (a pull) and finishes it (3);
 * - kiosk (each, S3a): per card order a payment started and tapped for each
 *   attempt (2 each) and the order posted (1); per counter order the order
 *   posted (1), and the counter's post (1) when the guest reaches it.
 * Returns { host, 'till', 'till-2', ..., 'counter', ..., kitchen, orders, 'kiosk', ... }.
 */
export function plannedPeaks({ plan, scenario: s, minutes, devices = {}, pollMs = 3000 }) {
  const opens = toMins(s.service.opens)
  const span = toMins(s.service.closes) - opens
  const tills = devices.tills || 1
  const counters = devices.counters || 1
  const kiosks = devices.kiosks || 1
  const minuteOf = t => Math.max(0, Math.floor(((t - opens) * minutes) / span))
  const buckets = {}
  const add = (who, t, calls = 1) => {
    const b = buckets[who] || (buckets[who] = {})
    const m = minuteOf(t)
    b[m] = (b[m] || 0) + calls
  }
  const tillName = i => (i === 0 ? 'till' : 'till-' + (i + 1))
  const counterName = i => (i === 0 ? 'counter' : 'counter-' + (i + 1))
  const kioskName = i => (i === 0 ? 'kiosk' : 'kiosk-' + (i + 1))
  const posts = []
  const party = (p, at) => {
    const till = tillName(p.server % tills)
    const order = at + p.dwell.order
    const eat = order + p.dwell.eat
    const dessert = p.rounds[1] ? eat : null
    const pay = eat + (p.rounds[1] ? p.dwell.dessert_eat : 0) + p.dwell.pay
    for (const t of [at, order, dessert, pay].filter(x => x != null)) { add(till, t); posts.push(t) }
    p.rounds.forEach((_, i) => {
      const sent = i === 0 ? order : dessert
      const done = sent + (p.cook[i] || 0)
      add('kitchen', done, 3)
      posts.push(done)
    })
    add('host', pay)
  }
  for (const g of plan.guests) {
    if (g.kind === 'leave') continue
    if (g.kind === 'no_show') { add('host', g.wish + 15); continue }
    add('host', g.wish, 3)
    party(g, g.wish)
  }
  for (const w of plan.walkIns) {
    add('host', w.at, 5)
    party(w, w.at)
  }
  for (const o of plan.counter) {
    add(counterName((o.n - 1) % counters), o.at)
    posts.push(o.at)
    add('kitchen', o.at + (o.cook[0] || 0), 3)
    posts.push(o.at + (o.cook[0] || 0))
  }
  for (const o of plan.online || []) {
    if (o.demo_fail) continue
    const done = o.at + (o.cook[0] || 0)
    posts.push(o.at)
    add('kitchen', done, 3)
    posts.push(done)
    add('orders', done, 6)
  }
  for (const o of plan.kiosk || []) {
    const kiosk = kioskName(o.kiosk % kiosks)
    if (o.method === 'card') {
      const attempts = o.decline ? (o.retry ? 2 : 1) : 1
      add(kiosk, o.at, 2 * attempts + (o.decline && !o.retry ? 0 : 1))
      if (o.decline && !o.retry) continue
      posts.push(o.at)
      add('kitchen', o.at + (o.cook[0] || 0), 3)
      posts.push(o.at + (o.cook[0] || 0))
    } else {
      add(kiosk, o.at)
      posts.push(o.at)
      const paid = o.at + (o.walk || 0)
      add(counterName((o.n - 1) % counters), paid)
      posts.push(paid)
      add('kitchen', paid + (o.cook[0] || 0), 3)
      posts.push(paid + (o.cook[0] || 0))
    }
  }
  // The kitchen screen pulls on each post it hears, and on its timer.
  for (const t of posts) add('kitchen', t)
  const timer = Math.ceil(60000 / pollMs)
  const out = {}
  for (const [who, b] of Object.entries(buckets)) out[who] = Math.max(0, ...Object.values(b)) + (who === 'kitchen' ? timer : 0)
  if (!out.kitchen) out.kitchen = timer
  return out
}

/** The device roles of a venue: its tills, counters, kitchen screen and kiosks, by their keys. */
export function deviceRoles(devices = {}) {
  const out = []
  for (let i = 0; i < (devices.tills || 1); i++) out.push(i === 0 ? 'till' : 'till-' + (i + 1))
  for (let i = 0; i < (devices.counters || 1); i++) out.push(i === 0 ? 'counter' : 'counter-' + (i + 1))
  out.push('kitchen')
  for (let i = 0; i < (devices.kiosks || 0); i++) out.push(i === 0 ? 'kiosk' : 'kiosk-' + (i + 1))
  return out
}

/**
 * Venue n's actors and their address numbers: office, host and auditors one
 * each; devices from their places; an actor whose planned peak passes the
 * limit takes more from the spare places (40 to 99), in turn. With
 * venueAddress (--venue-address, S4 story 9) every device takes the venue's
 * one address (place 9), as behind the venue's router, and no device gets a
 * pool; the office, host, auditors and orders keep theirs. Returns
 * { names: { [role]: [numbers] }, pooled: { [role]: { peak, addresses } },
 * spareLeft, shared: null | { address, roles } }.
 */
export function venueAddresses(n, { peaks = {}, devices = {}, limit = PER_ADDRESS, venueAddress = false } = {}) {
  const names = { office: [placeOf(n, K.office)], host: [placeOf(n, K.host)], orders: [placeOf(n, K.orders)] }
  for (let i = 0; i < K.auditors; i++) names['auditor-' + (i + 1)] = [placeOf(n, K.auditor + i)]
  for (let i = 0; i < (devices.tills || 1); i++) names[i === 0 ? 'till' : 'till-' + (i + 1)] = [placeOf(n, K.till + i)]
  for (let i = 0; i < (devices.counters || 1); i++) names[i === 0 ? 'counter' : 'counter-' + (i + 1)] = [placeOf(n, K.counter + i)]
  names.kitchen = [placeOf(n, K.kitchen)]
  for (let i = 0; i < (devices.kiosks || 0); i++) names[i === 0 ? 'kiosk' : 'kiosk-' + (i + 1)] = [placeOf(n, K.kiosk + i)]
  const shared = venueAddress ? { address: placeOf(n, K.venue), roles: deviceRoles(devices) } : null
  if (shared) for (const role of shared.roles) names[role] = [shared.address]
  let spare = K.spare
  const pooled = {}
  for (const role of Object.keys(names).sort()) {
    if (shared?.roles.includes(role)) continue
    const want = poolSize(peaks[role], limit)
    if (want <= 1) continue
    while (names[role].length < want) {
      if (spare > K.spareEnd) throw new Error(`Venue ${n} has no spare addresses left for ${role} (planned ${peaks[role]} a minute)`)
      names[role].push(placeOf(n, spare++))
    }
    pooled[role] = { peak: peaks[role], addresses: names[role].length }
  }
  return { names, pooled, spareLeft: K.spareEnd - spare + 1, shared }
}

/** A guest's address number in venue n's block (widget guests 1 to 250). */
export function guestPlace(n, g) {
  if (!(g >= 1 && g <= 250)) throw new Error('A widget guest is 1 to 250: ' + g)
  return placeOf(n, K.guest + g - 1)
}

/** An online guest's address number in venue n's block (online guests 1 to 250, places 350 to 599). */
export function onlinePlace(n, g) {
  if (!(g >= 1 && g <= 250)) throw new Error('An online guest is 1 to 250: ' + g)
  return placeOf(n, K.online + g - 1)
}
