// shared/forecast.js
//
// The forecast and the suggested order (inventory phase 9a, migrations 319
// and 320; docs/INVENTORY.md 9 and 10.4), plain ESM for the API, the admin,
// reports and Pepper. One rule (CLAUDE.md rule 12): the order form's
// Suggest, the stock route Pepper's suggested_order reads and the report on
// how good the suggestions were all go through these functions.
//
// The forecast (second version, 23 Dec 2026, inventory.forecast-better): what
// an item uses on a trading day at a venue is what sales took of it for each
// pound sold on the same weekday over the last FORECAST_WEEKS weeks, channel
// by channel, times what the sales forecast says that day will sell on each
// channel (usageAtSales(); the figures are the sales forecast's own,
// shared/salesForecast.js: the trend, the season, bank holidays, bookings on
// the till's part, the weather and events are in them and never worked out
// again here). Later weeks count for more (WEEK_WEIGHTS). Days are those the
// usage job worked out (stock_usage_marks; a day with no use of the item
// counts as none), less the ones the venue was closed.
// Where the sales forecast has no figure to go on (or only a rough one), it is
// the weekday's average use (weekdayUsage()) scaled by the covers booked
// against the usual by the same point (coversFactor(), bookedCovers()). A
// weekday never worked out in those weeks takes the average day of those that
// were. A day the venue is closed uses nothing. An item sales took nothing of
// in those weeks has no history: its suggestion is up to its par instead
// (suggestedOrder()).
//
// What leaves the shelf without a sale (waste, staff food logged as waste,
// transfers out) is added as so much an open day: the middle week of the
// weeks looked back over (otherUse()), so one bad week doesn't order more.
//
// The suggested order for an item of a supplier:
//
//   forecast use from now until the delivery after next (today's rest: what
//     is left of today's forecast after what sales took off so far)
//   + waste and transfers out over the same days
//   + the buffer (stock_settings.buffer_pct, BUFFER_PCT_DEFAULT when not set)
//   - on hand (none when never counted)
//   - on order (placed orders and transfers in arriving before the delivery
//     after next: arrivingBefore())
//
// in packs of the price it is ordered on, rounded up to the price's minimum
// and steps (packsToPar() and fitQty() in shared/procurement.js: the rule
// Fill to par uses). The day an order arrives is the supplier's next delivery
// (nextDeliveryDate(), with its delivery days, cutoff and days' notice at the
// venue), and the delivery after next is the supplier's delivery day after it.
//
//   FORECAST_WEEKS, BUFFER_PCT_DEFAULT, BUFFER_PCT_MAX, COVERS_MIN_USUAL, COVERS_FACTOR_MIN, COVERS_FACTOR_MAX
//   SUGGEST_BASES, bufferPct(v), bufferProblem(v)
//   historyDays(today, weeks)                    the trading days the forecast looks back over
//   deliveryAfter(settings, date)                the supplier's delivery day after `date`
//   windowDays(today, after)                     the trading days from today up to the delivery after next
//   bookedCovers(bookings, { days, now, weeks, since, compareDays }) booked and usual covers by the same point,
//                                                per day (only the weeks since the venue started taking bookings;
//                                                compareDays: other past days to compare with, the sales forecast's)
//   coversFactor({ booked, usual })              the scaling and its words
//   usageAtSales(history, day, outlook)          an item's use at what the sales forecast says a day will sell
//   salesOutlook(history, day, outlook)          the whole day against its usual sales, in words, no pounds
//   otherUse(moves, history)                     waste and transfers out an open day
//   arrivingBefore(incoming, before)             what is on its way that comes in time, and what comes later
//   weekdayUsage(history, weekday)               an item's usual use on a weekday
//   hasHistory(history)                          whether sales used the item in those weeks
//   forecastDay({ history, day, covers, used })  one day's forecast
//   forecastUsage({ history, days, unit })       the forecast over a window, with its words
//   suggestedOrder({ forecast, par_base, stock, quote, buffer_pct, unit, after })
//   quantityWords(qty, unit)                     "6.2 kg", "350 g", "12 each"
//   suggestionPacks(s, quote, quotes)            a suggestion in packs of the price its line is on now
//   waitSuggestions(waiting, made), unwaitSuggestion(waiting, itemId), putBackQuantities(waiting)
//                                                the order form's suggestions waiting for OK, and Put back
//
// Quantities are in the item's base unit (g, ml or each); days are trading
// days 'YYYY-MM-DD' (the till's day start, 04:00 when none is set: a day's
// weekday is its trading day's).

import { addDays, weekdayOf, dayText, deliveryDateChoices, packsToPar, parPacks, packLabel, fmtNum, convertQty } from './procurement.js'

export const FORECAST_WEEKS = 4
export const BUFFER_PCT_DEFAULT = 10
export const BUFFER_PCT_MAX = 200
// Below this many covers booked on average by the same point, there is too little to compare with.
export const COVERS_MIN_USUAL = 4
// The covers scaling is held between half and twice the usual.
export const COVERS_FACTOR_MIN = 0.5
export const COVERS_FACTOR_MAX = 2
// How much each of the weeks looked back over counts, the latest first.
export const WEEK_WEIGHTS = [4, 3, 2, 1]
// An item's use at the sales forecast is held between a quarter and three times its usual.
export const SALES_FACTOR_MIN = 0.25
export const SALES_FACTOR_MAX = 3
// Moves that take stock off without a sale and happen again: shared/stock.js MOVE_KINDS.
export const OTHER_USE_KINDS = ['waste', 'transfer_out']
export const OTHER_USE_MIN_DAYS = 3

export const SUGGEST_BASES = {
  forecast: { label: 'From sales', hint: 'What sales used on the same weekdays over the last four weeks (later weeks count for more), at what the sales forecast says each day will sell, plus waste and transfers out.' },
  par: { label: 'Up to the usual amount', hint: 'Sales used none of it in the last four weeks, so its usual amount is the target.' },
  none: { label: 'Not suggested', hint: 'No sales use in the last four weeks and no usual amount on the venue\'s order lists.' },
}

const PLURALS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays']
const DAY = 86400000
/** Whole days from one 'YYYY-MM-DD' to another (7 from a day to the same weekday a week on). */
const daysApart = (from, to) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / DAY)
const num = v => (v == null || v === '' ? 0 : Number(v))
const round4 = n => Math.round(Number(n) * 10000) / 10000

/** The group's buffer: a number from 0 to BUFFER_PCT_MAX, else the default. */
export function bufferPct(v) {
  const n = Number(v)
  return v != null && v !== '' && Number.isFinite(n) && n >= 0 && n <= BUFFER_PCT_MAX ? n : BUFFER_PCT_DEFAULT
}

/** Why a buffer can't be saved, or null. */
export function bufferProblem(v) {
  const n = Number(v)
  if (v == null || v === '' || !Number.isFinite(n)) return 'Give the buffer as a percentage'
  if (n < 0 || n > BUFFER_PCT_MAX) return `The buffer is from 0 to ${BUFFER_PCT_MAX}%`
  return null
}

/** A quantity in the item's unit, readable: 6234 g -> "6.2 kg", 350 g -> "350 g", 2.25 each -> "2.3 each". */
export function quantityWords(qty, unit) {
  const v = num(qty)
  const one = n => fmtNum(n, 1)
  if (unit === 'g') return Math.abs(v) >= 1000 ? `${one(v / 1000)} kg` : `${fmtNum(v, 0)} g`
  if (unit === 'ml') return Math.abs(v) >= 1000 ? `${one(v / 1000)} l` : `${fmtNum(v, 0)} ml`
  return `${one(v)} each`
}

/** The trading days before `today` the forecast looks back over: weeks x 7 of them, oldest first. */
export function historyDays(today, weeks = FORECAST_WEEKS) {
  const out = []
  for (let i = weeks * 7; i >= 1; i--) out.push(addDays(today, -i))
  return out
}

/** How much a past day counts at `today`: its week's weight, the last 7 days most. No today: every day the same. */
export function dayWeight(day, today) {
  if (!today) return 1
  const w = Math.floor((daysApart(day, today) - 1) / 7)
  return WEEK_WEIGHTS[Math.max(0, w)] ?? WEEK_WEIGHTS[WEEK_WEIGHTS.length - 1]
}

/**
 * The supplier's delivery day after `date` (the delivery after next when
 * `date` is its next delivery): its next delivery day, any day when it lists
 * none, past its closed days. settings: supplierForVenue()'s ({ delivery_days,
 * closures, no_bank_holidays }).
 */
export function deliveryAfter(settings, date) {
  if (!date) return null
  const days = deliveryDateChoices({ ...settings, next_delivery: addDays(date, 1) }, 1)
  return days[0] || addDays(date, 1)
}

/** The trading days from `today` up to the day before `after` (at least today). */
export function windowDays(today, after) {
  const out = [today]
  for (let d = addDays(today, 1); after && d < after && out.length < 62; d = addDays(d, 1)) out.push(d)
  return out
}

/**
 * Covers booked per day, and the usual for that weekday by the same point:
 * bookings = [{ day (its trading day), covers, created_at }] (the suggested
 * order passes those not cancelled; whichever are given count);
 * for each day of `days`, booked = every booking for it now, usual = the
 * average over the same weekday each of the last `weeks` weeks before it of
 * what had been booked for that day by the same point before it (created at
 * or before `now` less those weeks), so a day a week off is compared with
 * what was booked a week off before, not with how those days ended.
 *
 * Only the weeks the venue was already taking bookings by that point count
 * (since: when it started, its first booking's created_at; the earliest
 * booking given when left out): a venue two weeks into bookings averages
 * those two weeks, not four with two empty ones, as weekdayUsage() averages
 * only the days the usage job worked out.
 *
 * compareDays(day) -> ['YYYY-MM-DD', ...] gives the past days a day is
 * compared with instead (the sales forecast: last year's same day for a
 * holiday, the ordinary same weekdays otherwise); each is read at `now` less
 * the gap between the two days, and counts as above. Left out, it is the
 * last `weeks` same weekdays, each read at `now` less those weeks: the
 * suggested order's covers. `bookings` must hold those days' bookings too.
 * -> Map day -> { booked, usual } (usual null when none of the days that
 * count had any bookings, or no day counts yet).
 */
export function bookedCovers(bookings, { days, now, weeks = FORECAST_WEEKS, since = null, compareDays = null }) {
  const at = new Date(now).getTime()
  const byDay = new Map()
  let first = null
  for (const b of bookings || []) {
    if (!byDay.has(b.day)) byDay.set(b.day, [])
    const made = new Date(b.created_at).getTime()
    byDay.get(b.day).push({ covers: num(b.covers), at: made })
    if (Number.isFinite(made) && (first == null || made < first)) first = made
  }
  const started = since != null && Number.isFinite(new Date(since).getTime()) ? new Date(since).getTime() : first
  const pastDays = typeof compareDays === 'function'
    ? day => compareDays(day) || []
    : day => Array.from({ length: weeks }, (_, i) => addDays(day, -7 * (i + 1)))
  const out = new Map()
  for (const day of days || []) {
    const booked = (byDay.get(day) || []).reduce((n, b) => n + b.covers, 0)
    let total = 0, counted = 0, any = false
    for (const was of pastDays(day)) {
      const by = at - daysApart(was, day) * DAY
      // Not taking bookings yet by then: an empty day that says nothing about the pace.
      if (started == null || by < started) continue
      const past = byDay.get(was) || []
      counted++
      if (past.length) any = true
      total += past.filter(b => b.at <= by).reduce((n, b) => n + b.covers, 0)
    }
    out.set(day, { booked, usual: any && counted ? round4(total / counted) : null })
  }
  return out
}

/**
 * How a day's forecast is scaled by covers: booked against the usual by the
 * same point, held between COVERS_FACTOR_MIN and COVERS_FACTOR_MAX. No
 * scaling (factor 1) when the usual is under COVERS_MIN_USUAL (a venue that
 * takes few or no bookings). -> { factor, pct, scaled, held, words }
 */
export function coversFactor(c = {}) {
  const usual = c?.usual == null ? null : Number(c.usual)
  if (usual == null || !(usual >= COVERS_MIN_USUAL)) return { factor: 1, pct: null, scaled: false, held: false, words: null }
  const ratio = num(c.booked) / usual
  const factor = Math.min(COVERS_FACTOR_MAX, Math.max(COVERS_FACTOR_MIN, ratio))
  const pct = Math.round((ratio - 1) * 100)
  const held = factor !== ratio
  let words = pct > 0 ? `${pct}% more covers booked` : pct < 0 ? `${-pct}% fewer covers booked` : 'as many covers booked as usual'
  if (held) words += factor === COVERS_FACTOR_MAX ? ' (counted as twice the usual at most)' : ' (counted as half the usual at least)'
  return { factor: round4(factor), pct, scaled: true, held, words }
}

/**
 * history = { marked: ['YYYY-MM-DD', ...] the days the usage job worked out
 * in the weeks looked back over, closed days left out, usage: { [day]: qty }
 * what sales took off the item on them, channels: { [day]: { [channel]: qty } }
 * the same by where it was sold, sales: { [day]: { [channel]: pence } } what
 * the venue sold on them (the sales forecast's reader), today }.
 */
const markedDays = history => [...new Set(history?.marked || [])]
const usedOn = (history, day) => num(history?.usage?.[day])
const totalOf = byChannel => Object.values(byChannel || {}).reduce((n, v) => n + num(v), 0)

/** Whether sales used the item on any day worked out in the weeks looked back over. */
export function hasHistory(history) {
  return markedDays(history).some(d => usedOn(history, d) !== 0)
}

/** The days a weekday is forecast from: the same weekday's, else every day (how: 'weekday' | 'average_day'). */
function basisDays(days, weekday) {
  const same = days.filter(d => weekdayOf(d) === weekday)
  return { days: same.length ? same : days, how: same.length ? 'weekday' : 'average_day' }
}

/** The weighted average of a figure over some past days (dayWeight()). */
function weighted(days, today, of) {
  let total = 0, weight = 0
  for (const d of days) { const w = dayWeight(d, today); total += w * of(d); weight += w }
  return weight ? total / weight : 0
}

/**
 * An item's usual use on a weekday (0 Sunday to 6 Saturday): the average,
 * later weeks counting for more, over the days of that weekday the usage job
 * worked out (none taken off on one is 0), else the average of every day it
 * worked out ('average_day').
 * -> { qty, days, how: 'weekday' | 'average_day' }, or null when it worked out none.
 */
export function weekdayUsage(history, weekday) {
  const marked = markedDays(history)
  if (!marked.length) return null
  const { days, how } = basisDays(marked, weekday)
  return { qty: round4(weighted(days, history.today, d => usedOn(history, d))), days: days.length, how }
}

/** Whether the sales forecast has a figure for the day good enough to work from. */
export const usableOutlook = o => !!o && !o.closed && o.figure != null && o.quality !== 'none' && o.quality !== 'rough'

/**
 * An item's use on a day at what the sales forecast says the day will sell
 * (outlook = { figure, channels: { [channel]: pence }, quality, closed,
 * holiday, steps }): for each channel, what was used for each pound sold on
 * it over the weekday's days, times the channel's forecast; a channel that
 * used the item with no sales figure of its own keeps its average. Held
 * between SALES_FACTOR_MIN and SALES_FACTOR_MAX of the usual.
 * -> { qty, usual, factor, pct, held, how, days } or null when there is nothing to work from.
 */
export function usageAtSales(history, day, outlook) {
  if (!usableOutlook(outlook)) return null
  const sold = markedDays(history).filter(d => totalOf(history?.sales?.[d]) > 0)
  if (!sold.length) return null
  const { days, how } = basisDays(sold, weekdayOf(day))
  const at = history.today
  const usual = weighted(days, at, d => usedOn(history, d))
  if (!(usual > 0)) return null
  const channels = new Set(days.flatMap(d => Object.keys(history?.channels?.[d] || {})))
  let qty = 0, split = 0
  for (const ch of channels) {
    const used = weighted(days, at, d => num(history.channels[d]?.[ch]))
    const sales = weighted(days, at, d => num(history.sales[d]?.[ch]))
    split += used
    qty += sales > 0 ? used / sales * num(outlook.channels?.[ch]) : used
  }
  // Use no channel is named for follows the whole day.
  const rest = usual - split
  if (Math.abs(rest) > 1e-6) qty += rest * num(outlook.figure) / weighted(days, at, d => totalOf(history.sales[d]))
  const ratio = qty / usual
  const factor = Math.min(SALES_FACTOR_MAX, Math.max(SALES_FACTOR_MIN, ratio))
  return { qty: round4(usual * factor), usual: round4(usual), factor: round4(factor), pct: Math.round((ratio - 1) * 100), held: factor !== ratio, how, days: days.length }
}

/** What moved a day's sales forecast off the usual, by name (never a pound, never the judgement's reason). */
function outlookReasons(outlook) {
  const moved = key => (outlook?.steps || []).some(s => s.key === key && num(s.pence) !== 0)
  return [
    outlook?.holiday?.name,
    moved('bookings') && 'bookings',
    moved('weather') && 'the weather',
    moved('judgement') && 'what is on nearby',
  ].filter(Boolean)
}

/** "sales forecast 12% above recent Tuesdays (Boxing Day, bookings)": a share, never pounds. */
function salesWords(pct, held, how, weekday, outlook) {
  const usual = how === 'weekday' ? `recent ${PLURALS[weekday]}` : 'an average day'
  const why = outlookReasons(outlook)
  const size = pct > 0 ? `${pct}% above ${usual}` : pct < 0 ? `${-pct}% below ${usual}` : `the same as ${usual}`
  return `sales forecast ${size}${why.length ? ` (${why.join(', ')})` : ''}`
    + (held ? (pct > 0 ? '; three times the usual is the most we count' : '; a quarter of the usual is the least we count') : '')
}

/**
 * The whole day against its usual sales, for the list of days beside a
 * suggestion: { pct, words, closed } (pct null where the sales forecast has
 * nothing to go on: the covers' words stand).
 */
export function salesOutlook(history, day, outlook) {
  if (outlook?.closed) return { pct: null, words: 'closed', closed: true }
  if (!usableOutlook(outlook)) return { pct: null, words: null, closed: false }
  const sold = markedDays(history).filter(d => totalOf(history?.sales?.[d]) > 0)
  if (!sold.length) return { pct: null, words: null, closed: false }
  const { days, how } = basisDays(sold, weekdayOf(day))
  const pct = Math.round((num(outlook.figure) / weighted(days, history.today, d => totalOf(history.sales[d])) - 1) * 100)
  return { pct, words: salesWords(pct, false, how, weekdayOf(day), outlook), closed: false }
}

/**
 * What leaves the shelf without a sale, an open day (OTHER_USE_KINDS: waste,
 * staff food logged as waste, transfers out): each week's total over its open
 * days, then the middle of the weeks, so a freezer that died once doesn't
 * order more for a month. Only what left on those open days counts, and a week with
 * fewer than OTHER_USE_MIN_DAYS of them says too little. moves = [{ day, kind, qty_base (below zero) }] of
 * one item; history gives the open days and today. Two weeks at least.
 * -> { per_day, weeks } (per_day 0 when there is none, or too little to say).
 */
export function otherUse(moves, history) {
  const today = history?.today
  if (!today) return { per_day: 0, weeks: 0 }
  const weekOf = d => Math.floor((daysApart(d, today) - 1) / 7)
  const open = new Map(), used = new Map()
  const days = new Set(markedDays(history))
  for (const d of days) open.set(weekOf(d), (open.get(weekOf(d)) || 0) + 1)
  for (const m of moves || []) {
    if (!OTHER_USE_KINDS.includes(m.kind) || !days.has(m.day)) continue
    const w = weekOf(m.day)
    if (w >= 0) used.set(w, (used.get(w) || 0) - num(m.qty_base))
  }
  const rates = [...open].filter(([, n]) => n >= OTHER_USE_MIN_DAYS).map(([w, n]) => Math.max(0, used.get(w) || 0) / n).sort((a, b) => a - b)
  if (rates.length < 2) return { per_day: 0, weeks: rates.length }
  const mid = rates.length / 2
  return { per_day: round4(Number.isInteger(mid) ? (rates[mid - 1] + rates[mid]) / 2 : rates[Math.floor(mid)]), weeks: rates.length }
}

/**
 * What is on its way to a venue, split at a day: incoming = [{ day (null:
 * already on the road, a transfer), qty }] in the item's base unit.
 * -> { in_time (before `before`, late ones included; every one when no day is given), later }
 */
export function arrivingBefore(incoming, before) {
  let inTime = 0, later = 0
  for (const x of incoming || []) {
    if (!before || x.day == null || x.day < before) inTime += num(x.qty)
    else later += num(x.qty)
  }
  return { in_time: round4(inTime), later: round4(later) }
}

/**
 * One trading day's forecast for an item: at what the sales forecast says
 * the day will sell (`sales`, the day's outlook: usageAtSales()), else its
 * weekday's usual use scaled by covers; nothing on a day the venue is closed.
 * used: what sales took off so far that day (today), so `rest` is what is
 * left of it to use; later days have used null and rest = qty.
 * -> { day, weekday, usual, how, days_seen, factor, from: 'sales' | 'covers' | 'closed', covers_pct,
 *      covers_words, sales_pct, sales_words, qty, used, rest, summary, words } or null.
 */
export function forecastDay({ history, day, covers = null, sales = null, used = null, unit = 'g', today = false }) {
  const weekday = weekdayOf(day)
  const base = weekdayUsage(history, weekday)
  if (!base) return null
  const closed = !!sales?.closed
  const s = closed ? null : usageAtSales(history, day, sales)
  const f = closed || s ? { factor: closed ? 0 : s.factor, pct: null, words: null } : coversFactor(covers || {})
  const usualQty = s ? s.usual : base.qty
  const qty = closed ? 0 : s ? s.qty : round4(base.qty * f.factor)
  const rest = used == null ? qty : round4(Math.max(0, qty - num(used)))
  const how = s ? s.how : base.how
  const usual = how === 'weekday'
    ? `${PLURALS[weekday]} use ${quantityWords(usualQty, unit)}`
    : `no ${PLURALS[weekday]} worked out yet: an average day uses ${quantityWords(usualQty, unit)}`
  const saleWords = s ? salesWords(s.pct, s.held, s.how, weekday, sales) : null
  const parts = closed ? ['closed'] : [usual, saleWords || f.words].filter(Boolean)
  const head = today ? `Today (${dayText(day)})` : dayText(day)
  const tail = closed && !num(used) ? ''
    : used == null
      ? `: ${quantityWords(qty, unit)}`
      : num(used) === 0 ? `: ${quantityWords(qty, unit)}, none used yet`
        : `: ${quantityWords(qty, unit)}, ${quantityWords(used, unit)} used so far, ${quantityWords(rest, unit)} left`
  return {
    day, weekday, usual: usualQty, how, days_seen: s ? s.days : base.days,
    factor: f.factor, from: closed ? 'closed' : s ? 'sales' : 'covers',
    covers_pct: f.pct, covers_words: f.words, sales_pct: s ? s.pct : null, sales_words: saleWords,
    qty, used: used == null ? null : round4(num(used)), rest,
    summary: parts.join('; '),
    words: `${head}: ${parts.join('; ')}${tail}`,
  }
}

/**
 * The forecast over a window of trading days: days = [{ day, covers, sales?,
 * used? }] (the first is today, with what sales took off so far); other =
 * otherUse()'s, added for each of the days the venue is open. An item with no
 * history (hasHistory()) has none: { has_history: false, total: null }.
 * -> { has_history, total (from sales), other (waste and transfers out), days: [forecastDay()], summary, words: [] }
 */
export function forecastUsage({ history, days = [], unit = 'g', todayDay = null, other = null }) {
  if (!hasHistory(history)) {
    return { has_history: false, total: null, other: null, days: [], summary: `Sales used none of it in the last ${FORECAST_WEEKS} weeks`, words: [] }
  }
  const rows = days.map(d => forecastDay({ history, day: d.day, covers: d.covers, sales: d.sales, used: d.used ?? null, unit, today: d.day === todayDay }))
    .filter(Boolean)
  const total = round4(rows.reduce((n, r) => n + r.rest, 0))
  const open = rows.filter(r => r.from !== 'closed').length
  const extra = round4(num(other?.per_day) * open)
  // The day the summary names: the first whole open day, else the first whole day, else today.
  const lead = rows.find(r => r.used == null && r.from !== 'closed') || rows.find(r => r.used == null) || rows[0]
  const words = rows.map(r => r.words)
  if (extra > 0) {
    words.push(`Waste and transfers out: usually ${quantityWords(other.per_day, unit)} a day, ${quantityWords(extra, unit)} over ${open} open day${open === 1 ? '' : 's'}`)
  }
  return { has_history: true, total, other: extra, days: rows, summary: lead?.summary || '', words }
}

/**
 * The suggested order for one item: the forecast to the delivery after next
 * (sales, waste and transfers out) plus the buffer, else (no history) its par, less on hand and on order, in
 * packs of `quote` up to its minimum and steps (packsToPar()).
 * stock = { on_hand (null: never counted), on_order (arriving before `after`), later (on order after it, said only) }.
 * -> { basis: 'forecast' | 'par' | 'none', qty (packs, null when none), suggested_base,
 *      forecast_base (from sales), other_base (waste and transfers out), buffer_pct, buffer_base, target_base, need_base, on_hand, on_order,
 *      pack_base_qty, raised, summary, words }
 */
export function suggestedOrder({ forecast, par_base = null, stock = {}, quote, buffer_pct = BUFFER_PCT_DEFAULT, unit = 'g', after = null }) {
  const pct = bufferPct(buffer_pct)
  const onHand = stock?.on_hand == null ? null : num(stock.on_hand)
  const onOrder = num(stock?.on_order)
  const q = quantity => quantityWords(quantity, unit)
  const until = after ? ` until ${dayText(after)}, the delivery after this one` : ''
  const other = forecast?.has_history ? num(forecast.other) : 0
  const base = {
    buffer_pct: pct, on_hand: onHand, on_order: round4(onOrder),
    forecast_base: forecast?.has_history ? forecast.total : null, other_base: forecast?.has_history ? round4(other) : null,
  }
  let basis, target, buffer = 0
  if (forecast?.has_history) {
    basis = 'forecast'
    buffer = round4((num(forecast.total) + other) * pct / 100)
    target = round4(num(forecast.total) + other + buffer)
  } else if (par_base != null) {
    basis = 'par'
    target = round4(num(par_base))
  } else {
    return {
      ...base, basis: 'none', qty: null, suggested_base: null, buffer_base: null, target_base: null, need_base: null,
      pack_base_qty: quote ? num(quote.pack_base_qty) : null, raised: null,
      summary: `${forecast?.summary || 'No sales history'} and no usual amount: nothing suggested`,
      words: [`${forecast?.summary || 'No sales history'}, and the item has no usual amount on this venue's order lists: nothing is suggested.`],
    }
  }
  const need = round4(target - Math.max(0, onHand ?? 0) - Math.max(0, onOrder))
  const packBase = num(quote?.pack_base_qty)
  const qty = quote && packBase > 0 ? packsToPar(target, quote, { on_hand: onHand, on_order: onOrder }) : null
  const whole = need > 0 && quote ? Math.ceil((parPacks(need, quote) ?? 0) - 1e-9) : 0
  const raised = qty != null && qty > whole
    ? (num(quote.min_qty) > whole ? { kind: 'min', value: num(quote.min_qty) } : { kind: 'step', value: num(quote.order_multiple) })
    : null
  const words = []
  if (basis === 'forecast') {
    words.push(`Forecast ${q(forecast.total)}${until}.`)
    for (const w of forecast.words) words.push(w)
    words.push(`Plus a ${fmtNum(pct, 1)}% buffer: ${q(buffer)}, ${q(target)} in all.`)
  } else {
    words.push(`${forecast?.summary || 'No sales history'}, so its usual amount is the target: ${q(target)}.`)
  }
  words.push(onHand == null ? 'Never counted here: nothing on hand is taken off.' : `On hand ${q(onHand)}.`)
  if (onOrder > 0) words.push(`On its way ${q(onOrder)} (orders and transfers in), arriving before then.`)
  if (num(stock?.later) > 0) words.push(`Another ${q(num(stock.later))} is on order for later: not counted.`)
  const packs = quote ? `${fmtNum(qty)} x ${quote.pack_label || packLabel(quote)}` : null
  if (need <= 0) words.push('Nothing more needed: what is here and on its way covers it.')
  else if (qty != null) {
    words.push(`Needed ${q(need)}: ${packs}${raised ? (raised.kind === 'min' ? `, the minimum of ${fmtNum(raised.value)}` : `, in steps of ${fmtNum(raised.value)}`) : ''}.`)
  }
  const lead = basis === 'forecast' ? `Sales should use ${q(forecast.total)}${after ? ` by ${dayText(after)}` : ''}` : `Up to the usual ${q(target)} (no sales use in ${FORECAST_WEEKS} weeks)`
  const summary = need <= 0 ? `${lead}: what is here and on its way covers it` : `${lead}: ${q(need)} needed${packs ? `, ${packs}` : ''}`
  return {
    ...base, basis, qty, suggested_base: qty == null ? null : round4(qty * packBase),
    buffer_base: buffer, target_base: target, need_base: need, pack_base_qty: packBase || null, raised,
    summary, words,
  }
}

/**
 * A suggestion in packs of the price a line is on now (`quote`). A
 * suggestion is a count of packs of the price it was worked out on
 * (s.quote_id); on another pack or supplier the amount is kept, as switching
 * a line's price keeps it (convertQty(): 4 x 5 kg is 2 x 10 kg), from that
 * price when it is among the line's (`quotes`), else from the amount
 * suggested (s.base, in the item's base unit). s = { qty, quote_id, base }.
 * -> packs, or null when it can't be said.
 */
export function suggestionPacks(s, quote, quotes = []) {
  if (s?.qty == null) return null
  const n = num(s.qty)
  if (!quote || !s.quote_id || s.quote_id === quote.id) return n
  const from = (quotes || []).find(q => q.id === s.quote_id)
    || (num(s.base) > 0 && n > 0 ? { pack_base_qty: num(s.base) / n } : null)
  return from ? convertQty(n, from, quote) : null
}

/**
 * The order form's suggestions waiting for OK: { [item_id]: { qty, before } },
 * `before` what the line had before Suggest, which Put back restores (the
 * server has it: a waiting quantity is never saved). waitSuggestions() puts a
 * Suggest's quantities on their lines (made: { [item_id]: { qty, current } },
 * current the line's quantity now): a line still waiting from an earlier
 * Suggest keeps its `before`, any other starts from `current`. OK, a typed
 * change, another price and the server's own lines take a line's entry off
 * with its mark (unwaitSuggestion()), so Put back never brings back a
 * quantity the server no longer has.
 */
export function waitSuggestions(waiting, made) {
  const out = { ...(waiting || {}) }
  for (const [id, m] of Object.entries(made || {})) {
    out[id] = { qty: m.qty, before: waiting?.[id] ? waiting[id].before : num(m.current) }
  }
  return out
}

/** The waiting suggestions without one line's (its OK, a change, another price). */
export function unwaitSuggestion(waiting, itemId) {
  if (!waiting || !(itemId in waiting)) return waiting
  const out = { ...waiting }
  delete out[itemId]
  return out
}

/** Put back: each waiting line's quantity before Suggest. -> { [item_id]: qty } */
export function putBackQuantities(waiting) {
  return Object.fromEntries(Object.entries(waiting || {}).map(([id, w]) => [id, num(w?.before)]))
}
