// Reads a scenario file and checks its shape (docs/SIMULATOR.md section 5,
// 9.3). One of the two files allowed node:fs (the boundary test holds this).
// A scenario is one venue (S1's body) or a chain: one tenant, N venues, each
// from a venue template in sim/scenarios/venues/ (S1's body without name,
// menu and real_minutes, which are the chain's own). From S4 (9.5) a scenario
// may hold `load` (the arrival multiplier, the waves, the thresholds) and may
// start from one other scenario file (`extends`).

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { clockShapeProblem } from './clock.mjs'
import { thresholdsProblems } from './load.mjs'

/** The scenarios' folder: a scenario extends only a file inside it (S4 story 8). */
export const SCENARIOS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'scenarios')
/** The arrival multiplier's range (S4 story 2): 1 leaves the plan as it was. */
export const MAX_ARRIVALS_X = 10
/** The waves' latest start, in real minutes after the first (S4 story 3). */
export const MAX_WAVE_MINS = 60
/** The keys of `load` (the thresholds' own keys are load.mjs's THRESHOLD_KEYS). */
const LOAD_KEYS = ['arrivals_x', 'waves', 'thresholds']

/** The most venues a chain may have: 100 blocks of 600 addresses fit 10.77.x.y (9.3 step 4). */
export const MAX_VENUES = 100
/** A venue's guests that fit its address block (k 100 to 349 widget, 350 to 599 online). */
export const BLOCK_GUESTS = { widget: 250, online: 250 }
/** The read-back caps: the checks route's limit and one kitchen sync call (9.3, scenarios). */
export const READ_CAPS = { checks: 500, kitchen_orders: 800 }
/** Keys a template may not hold: the chain's own. */
const CHAIN_KEYS = ['menu', 'real_minutes', 'chain', 'clock', 'ordering', 'load']
/** Collection slot lengths the ordering settings take (orders.js SettingsBody). */
const SLOT_INTERVALS = [5, 10, 15, 20, 30, 60]
const HM = /^([01]\d|2[0-3]):[0-5]\d$/

/** What is wrong with a scenario's online keys (9.4): online, ordering and the online floor. */
export function onlineProblems(s) {
  const out = []
  const need = (cond, what) => { if (!cond) out.push(what) }
  const g = s.guests || {}
  const share = v => typeof v === 'number' && v >= 0 && v <= 1
  if ((g.online || 0) > 0 || s.online !== undefined) {
    const o = s.online
    need(o && typeof o === 'object' && !Array.isArray(o), 'online is an object (pay_at_venue, demo_fail, basket) when guests.online is more than 0')
    if (o && typeof o === 'object') {
      need(share(o.pay_at_venue), 'online.pay_at_venue is 0 to 1')
      need(share(o.demo_fail), 'online.demo_fail is 0 to 1')
      const b = o.basket
      need(Array.isArray(b) && b.length === 2 && Number.isInteger(b[0]) && Number.isInteger(b[1]) && b[0] >= 1 && b[1] >= b[0] && b[1] <= 20, 'online.basket is [fewest, most] dishes, 1 to 20')
    }
  }
  if (s.ordering !== undefined) {
    const o = s.ordering
    need(o && typeof o === 'object' && !Array.isArray(o), 'ordering is an object')
    if (o && typeof o === 'object') {
      if (o.hours !== undefined) {
        const ok = Array.isArray(o.hours) && o.hours.length >= 1 && o.hours.length <= 6 &&
          o.hours.every(w => Array.isArray(w) && w.length === 2 && HM.test(w[0]) && HM.test(w[1]) && w[1] >= w[0])
        need(ok, 'ordering.hours is a list of one to six [open, close] windows as HH:MM, each closing after it opens')
      }
      if (o.lead_time_mins !== undefined) need(Number.isInteger(o.lead_time_mins) && o.lead_time_mins >= 0 && o.lead_time_mins <= 240, 'ordering.lead_time_mins is 0 to 240')
      if (o.slot_interval_mins !== undefined) need(SLOT_INTERVALS.includes(o.slot_interval_mins), 'ordering.slot_interval_mins is one of ' + SLOT_INTERVALS.join(', '))
    }
  }
  const e = s.expect || {}
  for (const k of ['min_online_orders', 'max_online_turned_away']) {
    if (e[k] !== undefined) need(Number.isInteger(e[k]) && e[k] >= 0, 'expect.' + k + ' is a whole number')
  }
  if (Number.isInteger(e.min_online_orders)) need(e.min_online_orders <= (g.online || 0), 'expect.min_online_orders is at most the online guests')
  return out
}

/** What is wrong with a scenario's kiosk keys (9.4 story 5): kiosk, devices.kiosks and the kiosk floor. */
export function kioskProblems(s) {
  const out = []
  const need = (cond, what) => { if (!cond) out.push(what) }
  const g = s.guests || {}
  const share = v => typeof v === 'number' && v >= 0 && v <= 1
  if (g.kiosk !== undefined) need(Number.isInteger(g.kiosk) && g.kiosk >= 0, 'guests.kiosk is a whole number')
  if ((g.kiosk || 0) > 0 || s.kiosk !== undefined) {
    const k = s.kiosk
    need(k && typeof k === 'object' && !Array.isArray(k), 'kiosk is an object (card, decline, retry, basket) when guests.kiosk is more than 0')
    if (k && typeof k === 'object') {
      need(share(k.card), 'kiosk.card is 0 to 1')
      need(share(k.decline), 'kiosk.decline is 0 to 1')
      need(share(k.retry), 'kiosk.retry is 0 to 1')
      const b = k.basket
      need(Array.isArray(b) && b.length === 2 && Number.isInteger(b[0]) && Number.isInteger(b[1]) && b[0] >= 1 && b[1] >= b[0] && b[1] <= 20, 'kiosk.basket is [fewest, most] dishes, 1 to 20')
    }
  }
  const d = s.devices || {}
  if (d.kiosks !== undefined) {
    need(Number.isInteger(d.kiosks) && d.kiosks >= 0 && d.kiosks <= 4, 'devices.kiosks is 0 to 4')
    if ((g.kiosk || 0) > 0) need(d.kiosks >= 1, 'devices.kiosks is at least 1 when guests.kiosk is more than 0')
  }
  const e = s.expect || {}
  if (e.min_kiosk_orders !== undefined) {
    need(Number.isInteger(e.min_kiosk_orders) && e.min_kiosk_orders >= 0, 'expect.min_kiosk_orders is a whole number')
    need(!(e.min_kiosk_orders > (g.kiosk || 0)), 'expect.min_kiosk_orders is at most the kiosk guests')
  }
  return out
}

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
  // Devices (9.3, pass 2): tills and counters, one kitchen screen (S2); kiosks (S3a) in kioskProblems().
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
  out.push(...onlineProblems(s))
  out.push(...kioskProblems(s))
  out.push(...loadProblems(s, { chain: false }))
  return out
}

/** Why an arrival multiplier is refused, or null: a number from 1 to 10. */
export function arrivalsXProblem(x) {
  return typeof x === 'number' && Number.isFinite(x) && x >= 1 && x <= MAX_ARRIVALS_X
    ? null
    : 'the arrival multiplier is a number from 1 to ' + MAX_ARRIVALS_X
}

/**
 * What is wrong with load.waves (S4 story 3), as sentences: one to twenty
 * waves, each { venues: 1 or more, after_mins: 0 to 60 real minutes after
 * the first }, the first at 0, none before the one ahead of it.
 */
export function wavesProblems(waves) {
  const out = []
  const need = (cond, what) => { if (!cond) out.push(what) }
  if (!Array.isArray(waves) || waves.length < 1 || waves.length > 20) return ['load.waves is a list of one to twenty waves']
  waves.forEach((w, i) => {
    const at = 'load.waves[' + i + ']'
    need(w && typeof w === 'object' && !Array.isArray(w), at + ' is an object (venues, after_mins)')
    if (!w || typeof w !== 'object') return
    for (const k of Object.keys(w)) need(['venues', 'after_mins'].includes(k), at + '.' + k + ' is not a wave key (venues, after_mins)')
    need(Number.isInteger(w.venues) && w.venues >= 1, at + '.venues is a whole number, 1 or more')
    need(typeof w.after_mins === 'number' && Number.isFinite(w.after_mins) && w.after_mins >= 0 && w.after_mins <= MAX_WAVE_MINS, at + '.after_mins is 0 to ' + MAX_WAVE_MINS + ' real minutes')
    if (i === 0) need(w.after_mins === 0, 'load.waves[0].after_mins is 0 (each wave starts after_mins after the first)')
    else if (typeof w.after_mins === 'number' && typeof waves[i - 1]?.after_mins === 'number') need(w.after_mins >= waves[i - 1].after_mins, at + ' starts no earlier than the wave before it')
  })
  return out
}

/**
 * What is wrong with a scenario's `load` (S4, 9.5), as sentences: an object
 * of arrivals_x, waves (a chain's only) and thresholds (thresholdsProblems()
 * in load.mjs: the keys of THRESHOLD_KEYS, a route group's ms above 0, counts
 * whole and 0 or more).
 */
export function loadProblems(s, { chain = false } = {}) {
  if (s?.load === undefined) return []
  const out = []
  const need = (cond, what) => { if (!cond) out.push(what) }
  const l = s.load
  if (!l || typeof l !== 'object' || Array.isArray(l)) return ['load is an object (arrivals_x, waves, thresholds)']
  for (const k of Object.keys(l)) need(LOAD_KEYS.includes(k), 'load.' + k + ' is not a load key (' + LOAD_KEYS.join(', ') + ')')
  if (l.arrivals_x !== undefined) {
    const why = arrivalsXProblem(l.arrivals_x)
    if (why) out.push('load.arrivals_x: ' + why)
  }
  if (l.waves !== undefined) {
    if (!chain) out.push('load.waves is for a chain: a single venue has one service')
    else out.push(...wavesProblems(l.waves))
  }
  if (l.thresholds !== undefined) out.push(...(l.thresholds === null ? ['load.thresholds is an object'] : thresholdsProblems(l.thresholds)))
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
    // Online orders (A10, 9.7): at least one placed when any guest orders online.
    min_online_orders: e.min_online_orders ?? ((g.online || 0) > 0 ? 1 : 0),
    max_online_turned_away: e.max_online_turned_away ?? null,
    // Kiosk orders (A11, 9.7): at least one placed when any guest orders at a kiosk.
    min_kiosk_orders: e.min_kiosk_orders ?? ((g.kiosk || 0) > 0 ? 1 : 0),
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
  // No floor of venues: C3 asks every venue to pass (9.7), so a floor could change nothing.
  need(s.expect_chain === undefined, 'expect_chain: there is no floor of venues; C3 asks every venue to pass')
  out.push(...loadProblems(s, { chain: true }))
  return out
}

/** What is wrong with a venue template, as sentences: the chain's own keys. */
export function templateProblems(t, key) {
  const out = []
  if (!t || typeof t !== 'object' || Array.isArray(t)) return [key + ' is not an object']
  for (const k of CHAIN_KEYS) if (t[k] !== undefined) out.push(key + ' holds ' + k + ', which is the chain\'s own')
  if (t.expect_chain !== undefined) out.push(key + ' holds expect_chain: there is no floor of venues; C3 asks every venue to pass')
  if (t.extends !== undefined) out.push(key + ' holds extends: only a scenario may start from another')
  return out
}

/** A venue's scenario: its template with the chain's menu, real minutes and ordering (when it has one), named by the template. */
export function venueScenario(template, chain, key) {
  return { ...template, name: key, menu: chain.menu, real_minutes: chain.real_minutes, ...(chain.ordering !== undefined ? { ordering: chain.ordering } : {}) }
}

/**
 * A scenario that names another to start from (S4 story 8): the other file's
 * keys, then this one's in their place, with `load` this one's own (the
 * other's is dropped). One level only, no loop, the other file inside `root`
 * (sim/scenarios/). Returns { scenario, from (the other file's path), dir
 * (the folder of whichever file holds `chain`: its templates are read from
 * there) }. Throws a sentence.
 */
export function extendScenario(abs, own, root = SCENARIOS) {
  const e = own.extends
  const say = what => new Error('Scenario ' + abs + ': extends: ' + what)
  if (typeof e !== 'string' || !/\.json$/.test(e)) throw say('names one scenario file (.json), relative to this one')
  const from = path.resolve(path.dirname(abs), e)
  const top = path.resolve(root)
  if (!from.startsWith(top + path.sep)) throw say(e + ' is outside sim/scenarios/')
  if (from === abs) throw say(e + ' is this file (a loop)')
  let base
  try { base = JSON.parse(fs.readFileSync(from, 'utf8')) } catch (err) {
    throw say(e + ' cannot be read (' + (err.code || err.message) + ')')
  }
  if (!base || typeof base !== 'object' || Array.isArray(base)) throw say(e + ' is not a scenario object')
  if (base.extends !== undefined) {
    const next = typeof base.extends === 'string' ? path.resolve(path.dirname(from), base.extends) : null
    throw say(next === abs || next === from
      ? e + ' extends ' + base.extends + ' back (a loop)'
      : e + ' extends ' + base.extends + ' (a second level: a scenario starts from one other file only)')
  }
  const { load: _theirs, ...theirs } = base
  const { extends: _name, ...mine } = own
  const holder = mine.chain !== undefined ? abs : from
  return { scenario: { ...theirs, ...mine }, from, dir: path.dirname(holder) }
}

/**
 * Reads a scenario. With `extends`, the other file's keys and then its own
 * (extendScenario()), checked as a whole. One venue (S1's body): checked as
 * S1. A chain: its own keys checked, each template read from the folder of
 * the file that holds `chain` (never outside it), checked as a template and,
 * with the chain's menu, as S1's body; the result carries `templates`, each a
 * venue scenario by its mix key. `load` is checked with either.
 */
export function loadScenario(file, { root = SCENARIOS } = {}) {
  const abs = path.resolve(file)
  let s = JSON.parse(fs.readFileSync(abs, 'utf8'))
  let dir = path.dirname(abs)
  let extendedFrom = null
  if (s && typeof s === 'object' && !Array.isArray(s) && s.extends !== undefined) {
    const x = extendScenario(abs, s, root)
    s = x.scenario
    dir = x.dir
    extendedFrom = path.relative(path.resolve(root), x.from).split(path.sep).join('/')
  }
  const mark = out => (extendedFrom ? { ...out, extended_from: extendedFrom } : out)
  if (s && s.chain !== undefined) {
    const problems = chainProblems(s)
    if (problems.length) throw new Error('Scenario ' + file + ': ' + problems.join('; '))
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
    return mark({ ...s, templates })
  }
  const problems = scenarioProblems(s)
  if (problems.length) throw new Error('Scenario ' + file + ': ' + problems.join('; '))
  return mark(s)
}

/** Whether a loaded scenario is a chain. */
export const isChain = s => !!(s && s.chain)

/** The scenario's dishes, flat, with their section's place. */
export function dishesOf(s) {
  return (s.menu?.sections || []).flatMap((sec, si) => (sec.items || []).map(d => ({
    name: d.name, price_pence: d.price_pence, section: sec.title, section_index: si,
    dessert: !!sec.dessert, main: !!sec.main, starter: !!sec.starter,
  })))
}
