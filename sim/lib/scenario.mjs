// Reads a scenario file and checks its shape (docs/SIMULATOR.md section 5,
// 9.3). One of the two files allowed node:fs (the boundary test holds this).
// A scenario is one venue (S1's body) or a chain: one tenant, N venues, each
// from a venue template in sim/scenarios/venues/ (S1's body without name,
// menu and real_minutes, which are the chain's own).

import fs from 'node:fs'
import path from 'node:path'
import { clockShapeProblem } from './clock.mjs'

/** The most venues a chain may have: 100 blocks of 600 addresses fit 10.77.x.y (9.3 step 4). */
export const MAX_VENUES = 100
/** A venue's guests that fit its address block (k 100 to 349 widget, 350 to 599 online). */
export const BLOCK_GUESTS = { widget: 250, online: 250 }
/** The read-back caps: the checks route's limit and one kitchen sync call (9.3, scenarios). */
export const READ_CAPS = { checks: 500, kitchen_orders: 800 }
/** Keys a template may not hold: the chain's own. */
const CHAIN_KEYS = ['menu', 'real_minutes', 'chain', 'clock', 'expect_chain']

/** What is wrong with a scenario, as a list of sentences (empty when fine). */
export function scenarioProblems(s) {
  const out = []
  const need = (cond, what) => { if (!cond) out.push(what) }
  need(s && typeof s === 'object', 'The scenario is not an object')
  if (!s || typeof s !== 'object') return out
  need(typeof s.name === 'string' && s.name, 'name')
  need(s.venue?.timezone, 'venue.timezone')
  need(/^\d{2}:\d{2}$/.test(s.service?.opens || ''), 'service.opens as HH:MM')
  need(/^\d{2}:\d{2}$/.test(s.service?.closes || ''), 'service.closes as HH:MM')
  need(/^\d{2}:\d{2}$/.test(s.service?.last_seating || ''), 'service.last_seating as HH:MM')
  need(Number.isInteger(s.service?.slot_mins) && s.service.slot_mins > 0, 'service.slot_mins')
  need(Number.isInteger(s.service?.table_mins) && s.service.table_mins > 0, 'service.table_mins')
  need(Array.isArray(s.tables) && s.tables.length > 0, 'tables')
  for (const t of s.tables || []) need(t.label && t.min >= 1 && t.max >= t.min, 'table ' + (t.label || '?'))
  if (s.combination) {
    need((s.combination.tables || []).every(l => (s.tables || []).some(t => t.label === l)), 'combination tables are tables')
  }
  const sections = s.menu?.sections || []
  need(sections.length > 0, 'menu.sections')
  const dishes = sections.flatMap(x => x.items || [])
  need(dishes.length > 0, 'menu dishes')
  need(new Set(dishes.map(d => d.name)).size === dishes.length, 'dish names are different')
  for (const d of dishes) need(Number.isInteger(d.price_pence) && d.price_pence > 0, 'price of ' + d.name)
  need(sections.some(x => x.dessert), 'a dessert section')
  need(sections.some(x => !x.dessert && x.main), 'a main section')
  need(Array.isArray(s.staff?.servers) && s.staff.servers.length > 0 && s.staff?.manager, 'staff.servers and staff.manager')
  const g = s.guests || {}
  for (const k of ['widget', 'leave', 'no_show', 'walk_ins', 'counter']) need(Number.isInteger(g[k]) && g[k] >= 0, 'guests.' + k)
  need((g.leave || 0) + (g.no_show || 0) <= (g.widget || 0), 'leavers and no-shows are widget guests')
  need(Array.isArray(g.party) && g.party.length > 0, 'guests.party')
  for (const k of ['order', 'cook', 'eat', 'dessert_eat', 'pay']) {
    const r = s.dwell?.[k]
    need(Array.isArray(r) && r.length === 2 && r[0] >= 0 && r[1] >= r[0], 'dwell.' + k)
  }
  if (s.dwell && s.service) {
    const most = s.dwell.order?.[1] + s.dwell.eat?.[1] + s.dwell.dessert_eat?.[1] + s.dwell.pay?.[1]
    need(most + 10 <= s.service.table_mins, 'the longest stay fits inside a booking, with 10 minutes to spare')
    const walkMost = s.dwell.order?.[1] + s.dwell.eat?.[1] + s.dwell.pay?.[1]
    need(walkMost + s.service.slot_mins + 10 <= s.service.table_mins, 'a walk-in\'s stay fits inside its booking')
  }
  need(typeof s.pay?.cash === 'number' && s.pay.cash >= 0 && s.pay.cash <= 1, 'pay.cash')
  need(typeof s.pay?.tip_card === 'number', 'pay.tip_card')
  need(Array.isArray(s.pay?.tip_pct), 'pay.tip_pct')
  need(typeof s.dessert === 'number', 'dessert')
  // A scenario with a clock runs on a stack whose clock is that day (9.3).
  const clockWhy = clockShapeProblem(s.clock)
  if (clockWhy) out.push(clockWhy)
  // Devices (9.3, pass 2): tills and counters, one kitchen screen (S2).
  if (s.devices !== undefined) {
    const d = s.devices
    need(d && typeof d === 'object' && !Array.isArray(d), 'devices is an object')
    for (const k of ['tills', 'counters']) {
      if (d?.[k] !== undefined) need(Number.isInteger(d[k]) && d[k] >= 1 && d[k] <= 4, 'devices.' + k + ' is 1 to 4')
    }
    if (d?.kitchens !== undefined) need(d.kitchens === 1, 'devices.kitchens is 1 (one kitchen screen a venue in S2)')
  }
  if (s.kitchen_poll_ms !== undefined) need(Number.isInteger(s.kitchen_poll_ms) && s.kitchen_poll_ms >= 500 && s.kitchen_poll_ms <= 30000, 'kitchen_poll_ms is 500 to 30000')
  // A venue's guests fit its address block, and its plan the read-back caps (9.3).
  need((g.widget || 0) <= BLOCK_GUESTS.widget, 'at most ' + BLOCK_GUESTS.widget + ' widget guests (the venue\'s address block)')
  if (g.online !== undefined) need(Number.isInteger(g.online) && g.online >= 0 && g.online <= BLOCK_GUESTS.online, 'guests.online is 0 to ' + BLOCK_GUESTS.online + ' (the venue\'s address block)')
  const checks = (g.widget || 0) + (g.walk_ins || 0) + (g.counter || 0) + (g.kiosk || 0)
  need(checks <= READ_CAPS.checks, 'at most ' + READ_CAPS.checks + ' checks a venue (the checks route reads ' + READ_CAPS.checks + '): ' + checks + ' planned')
  need(checks + (g.online || 0) <= READ_CAPS.kitchen_orders, 'at most ' + READ_CAPS.kitchen_orders + ' kitchen orders a venue (one kitchen sync call)')
  if (s.expect !== undefined) {
    const e = s.expect
    need(e && typeof e === 'object' && !Array.isArray(e), 'expect is an object')
    for (const k of ['min_widget_bookings', 'min_walk_ins', 'max_turned_away']) {
      if (e?.[k] !== undefined) need(Number.isInteger(e[k]) && e[k] >= 0, 'expect.' + k + ' is a whole number')
    }
    if (Number.isInteger(e?.min_widget_bookings)) need(e.min_widget_bookings <= (g.widget || 0) - (g.leave || 0), 'expect.min_widget_bookings is at most the widget guests who book')
    if (Number.isInteger(e?.min_walk_ins)) need(e.min_walk_ins <= (g.walk_ins || 0), 'expect.min_walk_ins is at most the walk-ins')
  }
  return out
}

/**
 * The fewest outcomes a run must give (A2), so a server that turns every
 * guest away cannot pass. From the scenario's expect; a key left out means at
 * least one widget booking when any guest books, at least one walk-in given a
 * table when any is planned, and no limit on guests turned away.
 */
export function outcomeFloor(s) {
  const g = s.guests || {}
  const e = s.expect || {}
  return {
    min_widget_bookings: e.min_widget_bookings ?? ((g.widget || 0) - (g.leave || 0) > 0 ? 1 : 0),
    min_walk_ins: e.min_walk_ins ?? ((g.walk_ins || 0) > 0 ? 1 : 0),
    max_turned_away: e.max_turned_away ?? null,
  }
}

/** What is wrong with a chain scenario's own keys (not its templates), as sentences. */
export function chainProblems(s) {
  const out = []
  const need = (cond, what) => { if (!cond) out.push(what) }
  need(typeof s?.name === 'string' && s.name, 'name')
  const c = s?.chain
  need(c && typeof c === 'object' && !Array.isArray(c), 'chain is an object')
  if (!c || typeof c !== 'object') return out
  need(Number.isInteger(c.venues) && c.venues >= 1 && c.venues <= MAX_VENUES, 'chain.venues is 1 to ' + MAX_VENUES)
  need(typeof c.venue_name === 'string' && c.venue_name.trim(), 'chain.venue_name')
  if (c.at_once !== undefined) need(Number.isInteger(c.at_once) && c.at_once >= 1 && c.at_once <= 32, 'chain.at_once is 1 to 32')
  need(Array.isArray(c.mix) && c.mix.length > 0, 'chain.mix')
  for (const m of Array.isArray(c.mix) ? c.mix : []) {
    need(typeof m?.template === 'string' && /^[a-z0-9_-]+(\/[a-z0-9_-]+)*\.json$/.test(m.template), 'a mix template is a path inside sim/scenarios, such as venues/small.json: ' + (m?.template ?? '?'))
    need(typeof m?.weight === 'number' && m.weight > 0, 'a mix weight more than 0 (' + (m?.template ?? '?') + ')')
  }
  const sections = s.menu?.sections || []
  need(sections.length > 0, 'menu.sections (the chain\'s one menu)')
  need(Number.isFinite(s.real_minutes) && s.real_minutes > 0, 'real_minutes')
  const clockWhy = clockShapeProblem(s.clock)
  if (clockWhy) out.push(clockWhy)
  if (s.expect_chain !== undefined) {
    const v = s.expect_chain?.venues_ok
    need(v === undefined || (Number.isInteger(v) && v >= 0 && v <= c.venues), 'expect_chain.venues_ok is 0 to chain.venues')
  }
  return out
}

/** What is wrong with a venue template, as sentences: the chain's own keys. */
export function templateProblems(t, key) {
  const out = []
  if (!t || typeof t !== 'object' || Array.isArray(t)) return [key + ' is not an object']
  for (const k of CHAIN_KEYS) if (t[k] !== undefined) out.push(key + ' holds ' + k + ', which is the chain\'s own')
  return out
}

/** A venue's scenario: its template with the chain's menu and real minutes, named by the template. */
export function venueScenario(template, chain, key) {
  return { ...template, name: key, menu: chain.menu, real_minutes: chain.real_minutes }
}

/**
 * Reads a scenario. One venue (S1's body): checked as S1. A chain: its own
 * keys checked, each template read from the scenario's folder (never outside
 * it), checked as a template and, with the chain's menu, as S1's body; the
 * result carries `templates`, each a venue scenario by its mix key.
 */
export function loadScenario(file) {
  const s = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (s && s.chain !== undefined) {
    const problems = chainProblems(s)
    if (problems.length) throw new Error('Scenario ' + file + ': ' + problems.join('; '))
    const dir = path.dirname(path.resolve(file))
    const templates = {}
    for (const m of s.chain.mix) {
      if (templates[m.template]) continue
      const where = path.resolve(dir, m.template)
      if (!where.startsWith(dir + path.sep)) throw new Error('Scenario ' + file + ': ' + m.template + ' is outside the scenario\'s folder')
      let t
      try { t = JSON.parse(fs.readFileSync(where, 'utf8')) } catch (err) {
        throw new Error('Scenario ' + file + ': the template ' + m.template + ' cannot be read (' + (err.code || err.message) + ')')
      }
      const own = templateProblems(t, m.template)
      const vs = venueScenario(t, s, m.template)
      const body = own.length ? [] : scenarioProblems(vs)
      if (own.length || body.length) throw new Error('Scenario ' + file + ', template ' + m.template + ': ' + [...own, ...body].join('; '))
      templates[m.template] = vs
    }
    return { ...s, templates }
  }
  const problems = scenarioProblems(s)
  if (problems.length) throw new Error('Scenario ' + file + ': ' + problems.join('; '))
  return s
}

/** Whether a loaded scenario is a chain. */
export const isChain = s => !!(s && s.chain)

/** The chain's outcome floor (C3): venues that passed every check; all of them by default. */
export function venuesOkFloor(s, venues) {
  const want = s?.expect_chain?.venues_ok
  return Number.isInteger(want) ? Math.min(want, venues) : venues
}

/** The scenario's dishes, flat, with their section's place. */
export function dishesOf(s) {
  return (s.menu?.sections || []).flatMap((sec, si) => (sec.items || []).map(d => ({
    name: d.name, price_pence: d.price_pence, section: sec.title, section_index: si,
    dessert: !!sec.dessert, main: !!sec.main, starter: !!sec.starter,
  })))
}
