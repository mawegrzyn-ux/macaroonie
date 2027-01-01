// shared/prepList.js
//
// Today's prep and thaw list (docs/PROCESS_FLOWS.md step 8, migration 451):
// how much to have ready, what is there, and what is left to do. Plain ESM, no
// database: api/src/services/prepListSvc.js loads the rows, the Stock page's
// Prep tab and Today show the same answers.
//
// A level says how many containers of a thing in a state to have ready by a
// time, for each weekday: the group's, or a venue's own in its place. What is
// there comes from the containers on the kitchen's list (shared/foodKeeps.js),
// or is typed. Food that has to wait first (a day in the fridge to thaw) is on
// the list ahead: today's line for it is for the first day it can be ready.
//
//   DO                        state -> the word on the button ("Take out")
//   levelProblem(level)       why a level can't be saved, or null
//   atVenue(level)            the level with the venue's own amounts and time over the group's
//   prepLines({ level, keep, rows, recipe, now, zone, day_starts_at, isOpen })   today's lines: one, none, or more before a closed day
//   listSays(lines)           { todo, late, done, check, by }
//   containerBase(level, base_unit), suggestAmounts(days, size)   what sales say to have ready (step 9)
//   startWords(need_at, wait_mins, days_before)   "by 11:00 the day before"
//   weekText(amounts)         "3 every day" / "Mon to Thu 3, Fri and Sat 5"

import { zonedInstant } from './localInfo.js'
import { datesOf, goodUntil, tradingDay, tradingDayEnd } from './foodKeeps.js'
import { UNITS } from './procurement.js'
import { inRecipeUnit, recipeMakes, recipeUnit } from './costing.js'

export const DO = { made: 'Make', thawed: 'Take out', opened: 'Open', cut: 'Cut', portioned: 'Portion', out: 'Put out' }
export const LEVEL_STATES = Object.keys(DO)
export const AMOUNT_MAX = 99
export const DAYS_BEFORE_MAX = 3
// A tub a little short of full is a tub: what is missing below this much of one isn't a reason to make another.
const SHORT = 0.1
const AHEAD_MAX = 31

const addDays = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400_000).toISOString().slice(0, 10)
/** 0 is Sunday, as in shared/stock.js WEEKDAYS. */
export const weekdayOf = day => new Date(day + 'T12:00:00Z').getUTCDay()
const r2 = n => Math.round(n * 100) / 100
const ceilish = n => Math.ceil(n - 1e-6)
const sum = list => list.reduce((s, r) => s + r.worth, 0)

/** Why a level can't be saved, or null. */
export function levelProblem({ state, amounts, need_at, days_before = 0, each_qty = null, each_unit = null }) {
  if (!LEVEL_STATES.includes(state)) return 'Pick what is done to it'
  if (!Array.isArray(amounts) || amounts.length !== 7 || amounts.some(n => !Number.isInteger(n) || n < 0 || n > AMOUNT_MAX)) return 'Say how many for each day, from 0 to ' + AMOUNT_MAX
  if (!/^([01]\d|2[0-3]):[0-5]\d/.test(need_at || '')) return 'Say when it has to be ready'
  if (!Number.isInteger(days_before) || days_before < 0 || days_before > DAYS_BEFORE_MAX) return 'It can be done up to ' + DAYS_BEFORE_MAX + ' days before'
  if (!!(each_qty > 0) !== !!each_unit) return 'Say how much one holds with its unit, or leave it out'
  return null
}

/** The level as it counts at a venue: its own amounts and time where it has them. */
export const atVenue = l => ({ ...l, amounts: l.own_amounts || l.amounts, need_at: l.own_need_at || l.need_at, own: !!l.own_amounts })

/** The moment something has to be ready on a trading day: 01:00 on Friday's is Saturday's 01:00. */
export function needAt(day, time, { zone = 'Europe/London', day_starts_at = null } = {}) {
  const at = String(time).slice(0, 5)
  return zonedInstant(at < String(day_starts_at || '00:00').slice(0, 5) ? addDays(day, 1) : day, at, zone)
}

/** How many of the level's containers a container is: one, or by what both hold. */
function worth(r, level) {
  if (!(r.holds_qty > 0) || !(level.each_qty > 0)) return 1
  const [a, b] = [UNITS[r.holds_unit] || UNITS.each, UNITS[level.each_unit] || UNITS.each]
  return a.kind === b.kind ? (r.holds_qty * a.factor) / (level.each_qty * b.factor) : 1
}

/**
 * What a level asks of today: a line for each day whose food is started now.
 * That is the first day it can be ready for, were it started when the day
 * begins; and the days after it that nobody would be in to start in time.
 * Closed on Saturday, Sunday's trays are taken out on Friday, where they would
 * still be good by then.
 */
export function prepLines({ level, keep = null, rows = [], recipe = null, now = null, isOpen = () => true, ...clock }) {
  const at = new Date(now ?? Date.now())
  const dayOf = t => tradingDay(new Date(t), clock.zone, clock.day_starts_at)
  const endOf = day => tradingDayEnd(day, clock.zone, clock.day_starts_at)
  const need = day => needAt(day, level.need_at, clock)
  const today = dayOf(at)
  const wait = level.state === 'made' ? 0 : (keep?.ready_after_mins || 0) * 60_000
  const begins = endOf(addDays(today, -1)).getTime()
  let first = level.days_before || 0
  while (first < AHEAD_MAX && begins + wait > need(addDays(today, first)).getTime()) first++
  const aheads = [first]
  const by = datesOf({ keep, started_at: at, now: at, state: level.state, ...clock }).use_by
  for (let n = 1; first + n <= AHEAD_MAX && !isOpen(addDays(today, n)); n++) if (!by || by > need(addDays(today, first + n))) aheads.push(first + n)
  const mine = rows.filter(r => r.state === level.state && r.ended_how !== 'undone' && (level.item_id ? r.item_id === level.item_id : r.recipe_id === level.recipe_id))
    .map(r => ({ ...r, worth: worth(r, level), until: goodUntil(r) ? new Date(goodUntil(r)) : null }))
  const ctx = { level, recipe, isOpen, at, dayOf, endOf, need, today, wait, first, mine }
  return aheads.map(ahead => lineFor(ahead, ctx)).filter(Boolean)
}

/**
 * The line for a day, or null when nothing is wanted on it.
 *   day, need_at    the trading day it is for and the moment it has to be ready; ahead: days from today
 *   start_by        when to start so that it is ready in time (null: any time today)
 *   wanted, there, make       in the level's containers; make_batches with a prep recipe, rounded up to whole ones
 *   used            how many of there were used since it had to be ready: they did what the level asks, and are gone
 *   from            'count' (typed, with counted_at and by) | 'labels'; here_now: on the list now, good, whatever day it is for
 *   ready_late      too little of it is ready by need_at; wait_unknown: nobody has said how long it takes to thaw
 *   too_late        some is missing, and what is started now won't be ready before the day ends (make is 0)
 *   key             'done' | 'late' | 'todo' | 'check': nothing left to do, but it is ready_late, wait_unknown or too_late
 */
function lineFor(ahead, { level, recipe, isOpen, at, dayOf, endOf, need, today, wait, first, mine }) {
  const day = addDays(today, ahead)
  const wantedOn = d => (isOpen(d) ? level.amounts[weekdayOf(d)] : 0)
  const wanted = wantedOn(day)
  if (!wanted) return null

  const need_at = need(day)
  const gone = r => !!r.until && r.until <= at
  const open = mine.filter(r => !r.ended_at && !gone(r))
  // Good on a day: ready at some time in it, and good past the time it is needed (or past now, once that has gone).
  const goodOn = (r, d) => (!r.ready_at || new Date(r.ready_at) < endOf(d)) && (!r.until || r.until > need(d))
  const usedSince = d => sum(mine.filter(r => r.ended_how === 'used' && new Date(r.ended_at) >= need(d)))

  // What is there for the day: { r, n } for each container.
  const count = level.count_day === day && level.count_left != null ? { left: Number(level.count_left), at: new Date(level.counted_at), by: level.counted_by } : null
  const since = r => new Date(r.created_at) > count.at
  let has = open.map(r => ({ r, n: r.worth }))
  let counted = 0
  if (count) {
    has = has.filter(h => since(h.r))
    // What the person had in front of them, as the labels have it, and what became of it. Tapped used or thrown away
    // comes off the count; what is past its use-by since does where the rest can't make up the number.
    const seen = mine.filter(r => !since(r) && (!r.ended_at || new Date(r.ended_at) > count.at) && (!r.until || r.until > count.at) && (!ahead || (dayOf(r.started_at) === today && goodOn(r, day))))
    const left = sum(seen.filter(r => !r.ended_at && !gone(r)))
    counted = Math.max(0, Math.min(count.left - sum(seen.filter(r => r.ended_at)), left + Math.max(0, count.left - sum(seen))))
  } else if (ahead) {
    // The days before it use some of what is here, the soonest use-by first: what was started in time for them. What is
    // started on their own last day to start, or after it, is this day's.
    has.sort((a, b) => (a.r.until || Infinity) - (b.r.until || Infinity))
    for (let n = 0; n < ahead; n++) {
      const d = addDays(today, n)
      let uses = Math.max(0, wantedOn(d) - usedSince(d))
      for (const h of has) if (uses > 0 && goodOn(h.r, d) && dayOf(h.r.started_at) <= addDays(d, -first)) { const takes = Math.min(h.n, uses); h.n -= takes; uses -= takes }
    }
  }
  has = has.filter(h => goodOn(h.r, day))
  const used = ahead ? 0 : usedSince(day)
  const there = counted + used + has.reduce((s, h) => s + h.n, 0)
  const slow = has.filter(h => h.r.ready_at && new Date(h.r.ready_at) > need_at && new Date(h.r.ready_at) > at).reduce((s, h) => s + h.n, 0)
  const ready_late = slow > 0 && there - slow < wanted - SHORT
  // With no wait said, a tray that was just taken out looks as ready as any. A count is somebody who looked.
  const wait_unknown = level.state === 'thawed' && !wait && !count

  let make = there >= wanted - SHORT ? 0 : ceilish(wanted - there - SHORT)
  // Started now it would only be ready when the day is over: no use asking for it.
  const too_late = make > 0 && at.getTime() + wait >= endOf(day).getTime()
  if (too_late) make = 0
  // A prep recipe is made in whole batches, where its batch and the level's container can be compared.
  let make_batches = null
  if (make && level.state === 'made' && recipe && level.each_qty > 0) {
    const each = inRecipeUnit(level.each_qty, level.each_unit, recipe)
    const makes = recipeMakes(recipe)
    if (!each.problem && each.qty > 0 && makes > 0) {
      make_batches = ceilish((make * each.qty) / makes)
      make = Math.max(make, ceilish((make_batches * makes) / each.qty))
    }
  }
  const from = need_at.getTime() - wait
  // Past the end of today there is no hurry yet: it is today's to do, at any time.
  const start_by = !wait && ahead ? null : from >= endOf(today).getTime() ? null : new Date(from)
  return {
    day, ahead, need_at, start_by, wanted, there: r2(there), used: r2(used), make, make_batches, ready_late, wait_unknown, too_late,
    from: count ? 'count' : 'labels', counted_at: count?.at || null, counted_by: count?.by || null, here_now: r2(sum(open)),
    key: make ? (start_by && at > start_by ? 'late' : 'todo') : too_late || ready_late || wait_unknown ? 'check' : 'done',
  }
}

/** The list in figures: how many lines are left, how many of them late, how many to check, and the first time something has to be started by. */
export function listSays(lines) {
  const left = lines.filter(l => l.key === 'todo' || l.key === 'late')
  const n = key => lines.filter(l => l.key === key).length
  const times = left.map(l => l.start_by).filter(Boolean).map(t => new Date(t)).sort((a, b) => a - b)
  return { todo: left.length, late: n('late'), done: n('done'), check: n('check'), by: times[0] || null }
}

/** When food that has to wait is started: "by 05:00 the same day", "by 11:00 the day before", or any time the day it is done. */
export function startWords(need_at, wait_mins, days_before = 0) {
  const [h, m] = need_at.split(':').map(Number)
  const at = h * 60 + m - wait_mins
  const days = Math.max(0, -Math.floor(at / 1440))
  if (days_before > days) return 'at any time ' + dayBefore(days_before)
  const t = ((at % 1440) + 1440) % 1440
  return 'by ' + String(Math.floor(t / 60)).padStart(2, '0') + ':' + String(t % 60).padStart(2, '0') + ' ' + dayBefore(days)
}
const dayBefore = n => (n === 0 ? 'the same day' : n === 1 ? 'the day before' : n + ' days before')

/** How much one of the level's containers holds, in the unit the stock counts it in, or null where that isn't said. */
export function containerBase({ each_qty, each_unit }, base_unit, recipe = null) {
  if (!(each_qty > 0) || !base_unit) return null
  if (recipe) {
    // In the recipe's own unit first, as its batches are: one typed before the recipe changed what it makes fits none.
    const own = inRecipeUnit(each_qty, each_unit, recipe)
    return own.problem ? null : containerBase({ each_qty: own.qty, each_unit: recipeUnit(recipe) }, base_unit)
  }
  const [a, b] = [UNITS[each_unit] || UNITS.each, UNITS[base_unit] || UNITS.each]
  return a.kind === b.kind ? (each_qty * a.factor) / b.factor : null
}

/** Containers an amount fills: a tenth of one over doesn't open another, and what is used at all needs one. */
const fills = (qty, size) => (qty > 0 ? Math.max(1, ceilish(qty / size - SHORT)) : 0)

/**
 * What sales say to have ready, in containers of `size`. days: forecastDay()'s
 * (shared/forecast.js) for the days ahead, a week of them at least.
 *   week      for a standing amount: what each weekday usually uses, closed on its next date or not;
 *             null for a weekday with none behind it (never open, or kept as stock since the last one)
 *   days      { day: n }: what that day will use, bookings, holidays and the weather in it; none where it is closed
 */
export function suggestAmounts(days, size) {
  const week = Array(7).fill(null), by = {}
  for (const d of days) {
    if (d.how === 'weekday') week[weekdayOf(d.day)] ??= fills(d.usual, size)
    if (d.from !== 'closed') by[d.day] = fills(d.qty, size)
  }
  return { week, days: by }
}

const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
/** A week's amounts as a person says them, Monday first: "3 every day", "Mon to Thu 3, Fri and Sat 5, Sun none". A day that isn't known (null) is left out. */
export function weekText(amounts) {
  const order = [1, 2, 3, 4, 5, 6, 0]
  if (amounts.every(n => n === amounts[0])) return amounts[0] ? amounts[0] + ' every day' : 'None'
  const runs = []
  for (const d of order) {
    const last = runs[runs.length - 1]
    if (last && last.n === amounts[d]) last.days.push(d)
    else runs.push({ n: amounts[d], days: [d] })
  }
  return runs.filter(r => r.n != null).map(({ n, days }) => SHORT_DAYS[days[0]] + (days.length === 1 ? '' : (days.length === 2 ? ' and ' : ' to ') + SHORT_DAYS[days[days.length - 1]]) + ' ' + (n || 'none')).join(', ')
}
