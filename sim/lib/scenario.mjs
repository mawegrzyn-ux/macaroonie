// Reads a scenario file and checks its shape (docs/SIMULATOR.md section 5).
// One of the two files allowed node:fs (the boundary test holds this).

import fs from 'node:fs'
import { clockShapeProblem } from './clock.mjs'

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

export function loadScenario(file) {
  const s = JSON.parse(fs.readFileSync(file, 'utf8'))
  const problems = scenarioProblems(s)
  if (problems.length) throw new Error('Scenario ' + file + ': ' + problems.join('; '))
  return s
}

/** The scenario's dishes, flat, with their section's place. */
export function dishesOf(s) {
  return (s.menu?.sections || []).flatMap((sec, si) => (sec.items || []).map(d => ({
    name: d.name, price_pence: d.price_pence, section: sec.title, section_index: si,
    dessert: !!sec.dessert, main: !!sec.main, starter: !!sec.starter,
  })))
}
