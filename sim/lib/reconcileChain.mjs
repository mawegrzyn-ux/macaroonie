// The run's own checks (docs/SIMULATOR.md 9.7): K1 the clock and P1 the
// processes. Pure, like reconcile.mjs: every input is passed in, so the tests
// can feed readings with faults put in. The chain's checks (C1 to C3) join
// them here when the chain's read-back is built.

import { nextOpenDay, weekdayOf } from './clock.mjs'

export const RUN_CHECKS = [
  ['K1', 'Clock'],
  ['P1', 'Processes'],
]

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

/**
 * K1. Each base's clock within limitMs of the runner's at the start and the
 * end (skews: { start, end }, each a list of { base, skew_ms }). With a
 * scenario `clock` (the same-day service date): per venue, the bookings'
 * service date equals the business date of the day closed, on the weekday
 * asked. Without one (S1's next-open-day date): per venue, the bookings are on
 * the venue's next open day after the business date of the day closed.
 * venues: [{ n, name, service_date, business_date, open_days }].
 */
export function checkK1({ clock = null, skews = {}, venues = [], limitMs = 5000 }) {
  const out = []
  const miss = (what, expected, actual, extra = {}) => out.push({ check: 'K1', what, expected, actual, ids: [], ...extra })
  for (const when of ['start', 'end']) {
    const readings = skews[when]
    if (!readings) { miss('the clocks read at the ' + when, 'read', 'not read'); continue }
    for (const r of readings) {
      if (r.skew_ms == null) miss(`${r.base}'s clock at the ${when}`, 'a Date header', null)
      else if (Math.abs(r.skew_ms) > limitMs) miss(`${r.base}'s clock at the ${when} (ms from the runner's)`, `at most ${limitMs}`, r.skew_ms)
    }
  }
  for (const v of venues) {
    const tag = { venue: v.n }
    if (!v.service_date) { miss('the bookings\' service date', 'a date', null, tag); continue }
    if (!v.business_date) { miss('the business date of the day closed', 'a closed day', 'not read', tag); continue }
    if (clock) {
      if (v.service_date !== v.business_date) miss('bookings and sales on one date (service date against business date)', v.business_date, v.service_date, tag)
      const wd = weekdayOf(v.business_date)
      if (wd !== clock.weekday) miss('the business date is on the weekday asked', DAYS[clock.weekday - 1], DAYS[wd - 1] + ' ' + v.business_date, tag)
    } else {
      const want = nextOpenDay(v.business_date, v.open_days || [1, 2, 3, 4, 5, 6, 7])
      if (v.service_date !== want) miss('the bookings are on the next open day after the business date ' + v.business_date, want, v.service_date, tag)
    }
  }
  return out
}

/**
 * P1. Every base answered the probe and /api/health with 200 at the end and
 * served calls. With two or more bases, each venue's till and kitchen screen
 * were on different bases and its A5 passed (so the kitchen heard the till
 * across the Redis relay); with three or more, its till and counter too (the
 * sequencer's locks tried across processes). bases: [{ base, probe,
 * health_at_end, calls }]; venues: [{ n, till, kitchen, counter, a5_ok }],
 * each device's base index.
 */
export function checkP1({ bases = [], venues = [] }) {
  const out = []
  const miss = (what, expected, actual, extra = {}) => out.push({ check: 'P1', what, expected, actual, ids: [], ...extra })
  if (!bases.length) miss('the bases', 'at least one', 0)
  for (const b of bases) {
    if (b.probe !== 200) miss(b.base + ' answered the probe', 200, b.probe ?? null)
    if (b.health_at_end !== 200) miss(b.base + ' answered /api/health at the end', 200, b.health_at_end ?? null)
    if (!(b.calls > 0)) miss(b.base + ' served calls', 'at least one', b.calls ?? 0)
  }
  const n = bases.length
  for (const v of venues) {
    const tag = { venue: v.n }
    if (n >= 2) {
      if (v.till === v.kitchen) miss('the till and the kitchen screen on different bases', 'different', 'both on base ' + v.till, tag)
      else if (!v.a5_ok) miss('A5 passed with the kitchen screen on another base than the till', 'A5 ok', 'A5 failed', tag)
    }
    if (n >= 3 && v.till === v.counter) miss('the till and the counter on different bases', 'different', 'both on base ' + v.till, tag)
  }
  return out
}

/** The check rows ({ id, name, ok, mismatches }) for a list of mismatches. */
export function runCheckRows(mismatches) {
  return RUN_CHECKS.map(([id, name]) => {
    const count = mismatches.filter(m => m.check === id).length
    return { id, name, ok: count === 0, mismatches: count }
  })
}
