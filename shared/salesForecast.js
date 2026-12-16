// shared/salesForecast.js
//
// Pepper's proposal: the numbers (forecast step F3; docs/FORECAST.md section
// 5). Plain arithmetic with no I/O: each function takes the rows, `today`
// and `now` as arguments and never reads the clock. proposeWeek() in
// api/src/services/salesForecastSvc.js reads the rows and keeps each run;
// the nightly job and the page's button both go through it.
//
// The order of the work for one day d of a week at a venue (5.4), on the
// trading days' totals, in unrounded pence until the last step:
//    1  Closed: a day the venue is closed is 0, and says so.
//    2  Recent usual R: the ordinary days among the last RECENT_WEEKS same
//       weekdays before today. 4 or more: drop the highest and the lowest
//       and average the rest; 2 or 3: their median; fewer: none (usualOf()).
//    3  Last year L = lastYearNear(m) x g, m = d - 364 (lastYearDay()): the
//       median of last year's ordinary m - 7, m and m + 7; growth g is this
//       year against last over GROWTH_WEEKS on the days ordinary in both
//       years, with at least GROWTH_MIN_PAIRS pairs, held GROWTH_MIN to
//       GROWTH_MAX; fewer pairs: 1, said in words.
//    4  Season: R' = R x lastYearNear(m) / U, U the usual (step 2's rule) of
//       R's days 364 back. Without either, R' = R, said in words.
//    5  Base B = LY_WEIGHT x R' + (1 - LY_WEIGHT) x L, or the one there is
//       (5.7 for neither). A holiday or special day: B = R x uplift, uplift
//       = actual(h') / U(h'), h' the same holiday last year and U(h') step
//       2's rule for h' as it stood before it.
//    6  Bookings: B x s x (pace - 1), to the Till channel. pace is covers
//       booked now against the usual by the same point (bookedCovers() and
//       coversFactor() in shared/forecast.js, stock), every booking made by
//       then counting, cancelled or not, walk-ins left out; s the share of
//       the venue's sales booked guests bring.
//    7  Weather: B x (effect - 1), where the venue's own history shows a
//       clear effect for the day's class (weatherEffects()).
//    8  Pepper's recent error (F4, biasCorrection()): over the last
//       BIAS_WEEKS weeks' ordinary days where Pepper had a figure when the
//       day started, ratio = sum(actual) / sum(before_bias); with
//       BIAS_MIN_DAYS days or more, c = 1 + (ratio - 1) x n / (n +
//       BIAS_SHRINK), held BIAS_MIN to BIAS_MAX; bias = the running total x
//       (c - 1). before_bias is the figure before this step (and before
//       judgement), kept in every run, so the ratio never holds its own
//       correction. Not in a rough proposal.
//    9  Pepper's judgement (F5): the model's adjustments that judgementRules()
//       kept (5.9), each a share of the running total (one naming a channel
//       puts those pounds on that channel), less the bookings step's pounds
//       when both move the day the same way (never below 0); one step for the
//       day.
//       before_judgement is the figure before it, so accuracy can show
//       Pepper without its judgement (7.4).
//   10  Split by channel, then by part of the day (5.6).
//   11  Round to whole pounds, three rules (one test checks them together):
//       a step's pounds are round(running total after it) - round(running
//       total before it), so the steps add up to the figure; the channels
//       are split from the rounded day by largest remainder; the parts from
//       each rounded channel the same way. A week's steps are the sums of its
//       days'.
//
// An ordinary day (isOrdinary(), used by every step): before today; open
// (sales on some channel: a past day with none is closed, not a 0); final on
// every channel; not marked unusual; not possibly unusual (the screen,
// screenDays()) unless confirmed ordinary; not a holiday or special day; and
// with no Local info entry of kind events, traffic or incidents of severity
// warning lasting WARNING_MAX_DAYS or fewer (put back in step 2 when leaving
// them out would leave fewer than 4 of the 6 same weekdays). Weather never
// makes a day unusual. A day confirmed ordinary is ordinary whatever the
// screen or an entry says, unless it is a holiday.
//
//   holidaysFor(year), holidaysOn(day), lastYearMatch(day)
//   weatherClass(data, { past })
//   usualOf(values), splitLargest(total, weights)
//   makeHistory(input) -> the history with isOrdinary(), recentUsual(),
//                         lastYearNear(), growth(), seasonal(), holidayUplift()
//   screenDays(history), weatherEffects(history, ...), bookingsEffect(...)
//   biasCorrection(history, past, cut)
//   judgementRules(adjustments, week), judgementCauses(...), judgementWords()
//                         (F5, 5.9)
//   proposeDay(...), proposeWeek(input)
//   compareForecasts(...) (F5, 6.1): the manager's figures against Pepper's
//
// Accuracy (F4, docs/FORECAST.md 7): accuracy(rows, { level, unusual }) gives
// the three measures for one forecaster's compared figures (off by, high or
// low, close on N days in M), by channel and the misses in pounds;
// headToHead(rows) sets Pepper against the manager on only the figures both
// had; accuracyWords() says them.

import { bookedCovers, coversFactor } from './forecast.js'
import { WET_DAY_MM, weatherSummary } from './localInfo.js'
import { CHANNELS, moneyWords, channelLabel } from './channelSales.js'

// ── Constants ───────────────────────────────────────────────

// Days of sales read back from today: the weather backtest's 365 days, each
// with its own last year and growth (420 more), and the screen's 6 weeks.
export const HISTORY_DAYS = 830
export const LAST_YEAR_DAYS = 364
export const RECENT_WEEKS = 6
export const GROWTH_WEEKS = 8
export const GROWTH_MIN_PAIRS = 20
export const GROWTH_MIN = 0.67
export const GROWTH_MAX = 1.5
export const LY_WEIGHT = 0.5
// Channel and part shares: the last SHARE_WEEKS ordinary same weekdays.
export const SHARE_WEEKS = 4
// Bookings are compared with the last BOOKING_WEEKS ordinary same weekdays.
export const BOOKING_WEEKS = 4
// The screen: possibly unusual under SCREEN_LOW or over SCREEN_HIGH times the usual.
export const SCREEN_LOW = 0.4
export const SCREEN_HIGH = 2.5
// A warning entry this long or shorter makes a day unusual; a longer one is the new normal.
export const WARNING_MAX_DAYS = 3
// Weather: classes, the backtest and when an effect counts.
export const HOT_C = 24
export const COLD_C = 5
export const WEATHER_BACKTEST_DAYS = 365
export const WEATHER_MIN_DAYS = 20
export const WEATHER_SE = 2
export const WEATHER_SHRINK = 20
export const WEATHER_MIN = 0.75
export const WEATHER_MAX = 1.25
// A rough proposal needs this many open days with sales in the last 6 weeks.
export const ROUGH_MIN_DAYS = 7
// Pepper makes figures for weeks up to this far ahead on the page.
export const PROPOSE_WEEKS_AHEAD = 8
// Pepper's recent error (step 8): the weeks looked back on, the days needed,
// how hard it is shrunk to 1 and where it is held.
export const BIAS_WEEKS = 8
export const BIAS_MIN_DAYS = 20
export const BIAS_SHRINK = 10
export const BIAS_MIN = 0.9
export const BIAS_MAX = 1.1
// Accuracy (7.2): a venue's day (or week) is close within this share of the
// actual or CLOSE_MIN_PENCE, whichever is larger; the misses listed.
export const CLOSE_SHARE = 0.1
export const CLOSE_MIN_PENCE = 2000
export const MISSES_SHOWN = 10
// Pepper's judgement (5.9): an adjustment, and a day's adjustments together,
// move the day at most this many per cent either way.
export const JUDGEMENT_MAX_PCT = 20
// The review of the manager's figures (6.1): a day to talk about differs
// from Pepper's by at least REVIEW_PCT and REVIEW_MIN_PENCE, or repeats a
// habit: the manager's figures for that weekday ran HABIT_PCT or more high
// (low) over 8 weeks and this one is over (under) Pepper's by HABIT_GAP or more.
export const REVIEW_PCT = 0.1
export const REVIEW_MIN_PENCE = 5000
export const HABIT_PCT = 0.1
export const HABIT_GAP = 0.05

export const QUALITY_WORDS = {
  full: 'Pepper had recent weeks, last year and growth to go on',
  partial: 'Pepper had part of what it uses: see the steps',
  rough: 'Rough: little history here yet',
  none: 'Pepper needs a week of sales here to propose figures',
}
const QUALITY_RANK = { none: 0, rough: 1, partial: 2, full: 3 }

// ── Days ────────────────────────────────────────────────────

const nums = new Map()
/** A day 'YYYY-MM-DD' as a number of days (cached: the history asks often). */
function dayNum(ymd) {
  let n = nums.get(ymd)
  if (n == null) {
    n = Math.round(Date.parse(ymd + 'T00:00:00Z') / 86400000)
    if (nums.size > 20000) nums.clear()
    nums.set(ymd, n)
  }
  return n
}
const ymdOf = n => new Date(n * 86400000).toISOString().slice(0, 10)
const addDays = (ymd, k) => ymdOf(dayNum(ymd) + k)
const weekday = ymd => new Date(ymd + 'T00:00:00Z').getUTCDay()
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const DAY_PLURALS = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** "Sat 20 Dec 2025". */
export const dayWords = ymd => `${DAY_NAMES[weekday(ymd)].slice(0, 3)} ${Number(ymd.slice(8, 10))} ${MONTHS[Number(ymd.slice(5, 7)) - 1]} ${ymd.slice(0, 4)}`
/** "13 and 20 Dec 2025", "29 Nov, 6 and 13 Dec 2025". */
function datesWords(days) {
  if (!days.length) return ''
  const parts = days.map(d => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`)
  const year = days[days.length - 1].slice(0, 4)
  const list = parts.length < 2 ? parts[0] : parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1]
  return list + ' ' + year
}

/** Last year's day for a day: the same weekday 52 weeks back (decision D10). */
export const lastYearDay = day => addDays(day, -LAST_YEAR_DAYS)

// ── Holidays (5.3; England and Wales for every venue, decision D7) ──

/** Easter Sunday of a year (the Gregorian computus). */
export function easterSunday(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30
  const i = Math.floor(c / 4), k = c % 4
  const l = (32 + 2 * e + 2 * i - h - k) % 7
  const m = Math.floor((a + 11 * h + 22 * l) / 451)
  const month = Math.floor((h + l - 7 * m + 114) / 31)
  const day = ((h + l - 7 * m + 114) % 31) + 1
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}
const ymd = (y, m, d) => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
/** The nth (1-based) given weekday (0 Sunday) of a month; n = -1 the last. */
function nthWeekday(year, month, dow, n) {
  if (n > 0) {
    const first = ymd(year, month, 1)
    return addDays(first, ((dow - weekday(first) + 7) % 7) + 7 * (n - 1))
  }
  const last = ymdOf(dayNum(ymd(month === 12 ? year + 1 : year, month === 12 ? 1 : month + 1, 1)) - 1)
  return addDays(last, -((weekday(last) - dow + 7) % 7))
}

const holidayYears = new Map()
/**
 * The holidays and special trading days of a year, by date:
 * [{ date, key, name, kind: 'bank' | 'special' }]. Bank holidays of England
 * and Wales with their substitute days (a holiday on a weekend moves to the
 * next weekday not already a holiday); special trading days: Valentine's Day,
 * Mothering Sunday, Easter Saturday and Sunday, the Sunday before each
 * bank-holiday Monday, Father's Day, Christmas Eve and 27 to 31 December.
 * One-off bank holidays (a jubilee, a coronation) come from no rule
 * (outstanding 205).
 */
export function holidaysFor(year) {
  if (holidayYears.has(year)) return holidayYears.get(year)
  const easter = easterSunday(year)
  const bank = [
    { date: ymd(year, 1, 1), key: 'new_year', name: "New Year's Day" },
    { date: addDays(easter, -2), key: 'good_friday', name: 'Good Friday' },
    { date: addDays(easter, 1), key: 'easter_monday', name: 'Easter Monday' },
    { date: nthWeekday(year, 5, 1, 1), key: 'early_may', name: 'Early May bank holiday' },
    { date: nthWeekday(year, 5, 1, -1), key: 'spring', name: 'Spring bank holiday' },
    { date: nthWeekday(year, 8, 1, -1), key: 'summer', name: 'Summer bank holiday' },
    { date: ymd(year, 12, 25), key: 'christmas', name: 'Christmas Day' },
    { date: ymd(year, 12, 26), key: 'boxing_day', name: 'Boxing Day' },
  ]
  // Substitute days: a bank holiday on a Saturday or Sunday moves to the next
  // weekday that isn't already a bank holiday (Christmas on a Saturday and
  // Boxing Day on a Sunday: Monday 27 and Tuesday 28).
  const taken = new Set(bank.filter(h => weekday(h.date) !== 0 && weekday(h.date) !== 6).map(h => h.date))
  const subs = []
  for (const h of bank) {
    if (weekday(h.date) !== 0 && weekday(h.date) !== 6) continue
    let d = addDays(h.date, 1)
    while (weekday(d) === 0 || weekday(d) === 6 || taken.has(d)) d = addDays(d, 1)
    taken.add(d)
    subs.push({ date: d, key: h.key + '_sub', name: h.name + ' (substitute day)' })
  }
  const banks = [...bank, ...subs].map(h => ({ ...h, kind: 'bank' }))
  const special = [
    { date: ymd(year, 2, 14), key: 'valentines', name: "Valentine's Day" },
    { date: addDays(easter, -21), key: 'mothering_sunday', name: 'Mothering Sunday' },
    { date: addDays(easter, -1), key: 'easter_saturday', name: 'Easter Saturday' },
    { date: easter, key: 'easter_sunday', name: 'Easter Sunday' },
    { date: nthWeekday(year, 6, 0, 3), key: 'fathers_day', name: "Father's Day" },
    { date: ymd(year, 12, 24), key: 'christmas_eve', name: 'Christmas Eve' },
    ...[27, 28, 29, 30, 31].map(d => ({ date: ymd(year, 12, d), key: 'dec_' + d, name: `${d} December` })),
  ]
  // The Sunday before each bank holiday on a Monday.
  for (const h of banks) {
    if (weekday(h.date) === 1) special.push({ date: addDays(h.date, -1), key: 'sunday_before_' + h.key, name: 'Sunday before ' + h.name })
  }
  const out = [...banks, ...special.map(h => ({ ...h, kind: 'special' }))]
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.kind === b.kind ? 0 : a.kind === 'bank' ? -1 : 1))
  holidayYears.set(year, out)
  return out
}

const holidayIndex = new Map()
/** The holidays and special days on a day, bank holidays first; [] for none. */
export function holidaysOn(day) {
  const year = Number(String(day).slice(0, 4))
  if (!holidayIndex.has(year)) {
    const byDay = new Map()
    for (const h of holidaysFor(year)) {
      if (!byDay.has(h.date)) byDay.set(h.date, [])
      byDay.get(h.date).push(h)
    }
    holidayIndex.set(year, byDay)
  }
  return holidayIndex.get(year).get(day) || []
}

/**
 * Last year's match for a day (5.3, decision D10): a holiday or special day
 * is matched with the same holiday last year, whatever weekday either falls
 * on (the first of the day's holidays that last year had); any other day
 * with the same weekday 52 weeks back. -> { day, holiday: { key, name } | null }
 */
export function lastYearMatch(day) {
  for (const h of holidaysOn(day)) {
    const prev = holidaysFor(Number(day.slice(0, 4)) - 1).find(p => p.key === h.key)
    if (prev) return { day: prev.date, holiday: { key: h.key, name: h.name } }
  }
  return { day: lastYearDay(day), holiday: null }
}

// ── Weather ─────────────────────────────────────────────────

export const WEATHER_CLASSES = ['wet', 'hot', 'cold', 'mild']
export const WEATHER_CLASS_WORDS = { wet: 'wet', hot: 'hot', cold: 'cold', mild: 'mild' }

/**
 * A weather day's class: wet (WET_DAY_MM or more), else hot (HOT_C or
 * more), else cold (COLD_C or less), else mild; null with nothing to go on.
 * A past day is classed by what was forecast for it (data.forecast, kept by
 * mergeWeatherDay()) where there is one, else by what was recorded, so an
 * effect is learned on the same kind of figure it is applied to; a day ahead
 * by its forecast.
 */
export function weatherClass(data, { past = false } = {}) {
  if (!data || typeof data !== 'object') return null
  const v = past && data.forecast && typeof data.forecast === 'object' ? data.forecast : data
  const rain = v.precip_mm == null ? null : Number(v.precip_mm)
  const hot = v.temp_max == null ? null : Number(v.temp_max)
  if (rain == null && hot == null) return null
  if (rain != null && rain >= WET_DAY_MM) return 'wet'
  if (hot != null && hot >= HOT_C) return 'hot'
  if (hot != null && hot <= COLD_C) return 'cold'
  return 'mild'
}

// ── Small rules ─────────────────────────────────────────────

/** Step 2's rule on some figures: 4 or more, the average less the highest and lowest; 2 or 3, the median; else null. */
export function usualOf(values) {
  const v = (values || []).filter(x => x != null && Number.isFinite(x)).slice().sort((a, b) => a - b)
  if (v.length >= 4) return v.slice(1, -1).reduce((a, b) => a + b, 0) / (v.length - 2)
  if (v.length >= 2) return median(v)
  return null
}
function median(values) {
  const v = values.slice().sort((a, b) => a - b)
  if (!v.length) return null
  const mid = Math.floor(v.length / 2)
  return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2
}
const clamp = (x, lo, hi) => Math.min(hi, Math.max(lo, x))
/** Pence to whole pounds, in pence. */
export const roundPounds = p => Math.round(p / 100) * 100
const pct = x => Math.round(x * 100)

/**
 * Split a total (whole pounds, in pence) by weights, by largest remainder:
 * each key gets its share rounded down to the pound, and the pounds left go
 * to the largest remainders (ties by key order). Negative weights count as 0;
 * no positive weight puts it all on the first key. -> { [key]: pence }
 */
export function splitLargest(totalPence, weights) {
  const keys = Object.keys(weights || {})
  const out = Object.fromEntries(keys.map(k => [k, 0]))
  if (!keys.length) return out
  const units = Math.round(totalPence / 100)
  const w = keys.map(k => Math.max(0, Number(weights[k]) || 0))
  const sum = w.reduce((a, b) => a + b, 0)
  if (sum <= 0 || units <= 0) {
    out[keys[0]] = units * 100
    return out
  }
  const raw = w.map(x => (x / sum) * units)
  const base = raw.map(Math.floor)
  let left = units - base.reduce((a, b) => a + b, 0)
  const order = raw.map((x, i) => [x - Math.floor(x), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1])
  for (const [, i] of order) {
    if (left <= 0) break
    base[i] += 1
    left -= 1
  }
  keys.forEach((k, i) => { out[k] = base[i] * 100 })
  return out
}

// ── The history ─────────────────────────────────────────────

const ZERO = Object.freeze({ total: 0, final: true, channels: {}, covers: 0, seated_pence: 0 })

/**
 * The venue's history as the steps read it. input:
 *   today     the venue's trading day now
 *   sales     { [day]: { total, final, channels: { [ch]: pence }, covers,
 *             seated_pence } } (a day missing: no sales, final)
 *   marks     { [day]: 'unusual' | 'ordinary' }
 *   events    Local info entries [{ kind, severity, starts_on, ends_on }]:
 *             only events, traffic and incidents count (weather never)
 *   currency  the venue's, for the steps' words (GBP when not given)
 * Returns { today, day(), open(), isOrdinary(), recentUsual(), lastYearNear(),
 * growth(), seasonal(), screened }; screenDays() fills screened.
 */
export function makeHistory({ today, sales = {}, marks = {}, events = [], currency = 'GBP' }) {
  const warnDays = new Set()
  for (const e of events || []) {
    if (!['events', 'traffic', 'incidents'].includes(e?.kind) || e.severity !== 'warning') continue
    const from = String(e.starts_on || '').slice(0, 10)
    const to = String(e.ends_on || e.starts_on || '').slice(0, 10)
    if (!from) continue
    const len = dayNum(to) - dayNum(from) + 1
    if (len < 1 || len > WARNING_MAX_DAYS) continue
    for (let d = from; d <= to; d = addDays(d, 1)) warnDays.add(d)
  }
  const screened = new Set()
  const memo = { ord: new Map(), loose: new Map(), growth: new Map() }
  const H = {
    today,
    screened,
    money: p => moneyWords(p, currency),
    day: d => sales[d] || ZERO,
    open: d => (sales[d]?.total || 0) > 0,
    holiday: d => holidaysOn(d)[0] || null,
    warning: d => warnDays.has(d),
    mark: d => marks[d] || null,
    /** 5.4's ordinary day; warnings: false keeps warning-entry days (step 2's put-back). */
    isOrdinary(d, { warnings = true } = {}) {
      const cache = warnings ? memo.ord : memo.loose
      if (cache.has(d)) return cache.get(d)
      let ok = d < today && H.open(d) && sales[d].final !== false && !holidaysOn(d).length
      const mark = marks[d]
      if (ok && mark === 'unusual') ok = false
      if (ok && mark !== 'ordinary') {
        if (screened.has(d)) ok = false
        else if (warnings && warnDays.has(d)) ok = false
      }
      // The screen runs in date order: only cache what it has passed.
      if (screenedTo != null && d < screenedTo) cache.set(d, ok)
      return ok
    },
    /**
     * Step 2: the ordinary days among the last RECENT_WEEKS same weekdays of
     * d before `cut` (today, or d itself for a day that has started). ->
     * { value, days (used), window }
     */
    recentUsual(d, cut = today, weeks = RECENT_WEEKS) {
      const window = []
      for (let k = 1; window.length < weeks && k < 400; k++) {
        const x = addDays(d, -7 * k)
        if (x < cut) window.push(x)
      }
      let days = window.filter(x => H.isOrdinary(x))
      if (days.length < 4) {
        const loose = window.filter(x => H.isOrdinary(x, { warnings: false }))
        if (loose.length > days.length) days = loose
      }
      return { value: usualOf(days.map(x => H.day(x).total)), days, window }
    },
    /** Step 3: the median of last year's ordinary m - 7, m and m + 7. -> { value, days } */
    lastYearNear(m) {
      const days = [addDays(m, -7), m, addDays(m, 7)].filter(x => H.isOrdinary(x))
      return { value: days.length ? median(days.map(x => H.day(x).total)) : null, days }
    },
    /**
     * Step 3's growth: this year against last over GROWTH_WEEKS before `cut`,
     * on the days ordinary in both years. -> { g, measured, pairs, ratio, held }
     */
    growth(cut = today) {
      if (memo.growth.has(cut)) return memo.growth.get(cut)
      let now = 0, then = 0, pairs = 0
      for (let k = 1; k <= GROWTH_WEEKS * 7; k++) {
        const x = addDays(cut, -k)
        const y = lastYearDay(x)
        if (!H.isOrdinary(x) || !H.isOrdinary(y)) continue
        now += H.day(x).total
        then += H.day(y).total
        pairs++
      }
      let out
      if (pairs < GROWTH_MIN_PAIRS || then <= 0) out = { g: 1, measured: false, pairs, ratio: null, held: false }
      else {
        const ratio = now / then
        const g = clamp(ratio, GROWTH_MIN, GROWTH_MAX)
        out = { g, measured: true, pairs, ratio, held: g !== ratio }
      }
      memo.growth.set(cut, out)
      return out
    },
    /** Step 4: R moved as last year moved. -> { value, made, U, near } */
    seasonal(R, near) {
      if (R?.value == null) return { value: null, made: false, U: null }
      const back = R.days.map(lastYearDay).filter(x => H.isOrdinary(x))
      const U = usualOf(back.map(x => H.day(x).total))
      if (U == null || U <= 0 || near?.value == null) return { value: R.value, made: false, U }
      return { value: (R.value * near.value) / U, made: true, U }
    },
  }
  // The screen's progress: isOrdinary() keeps an answer only for days the
  // screen has passed (their screened mark never changes after).
  let screenedTo = null
  H._screenedTo = v => {
    if (v == null) { memo.ord.clear(); memo.loose.clear() }
    memo.growth.clear()
    screenedTo = v
  }
  return H
}

/**
 * The screen for unusual days (5.5): every past day of the history in date
 * order, from `from`, set against its recent usual at the time (step 2, from
 * the ordinary days before it, the days already screened left out). Under
 * SCREEN_LOW or over SCREEN_HIGH times it is possibly unusual, and is left
 * out everywhere until someone confirms it ordinary or marks it unusual.
 * Holidays, closed days, days not final and marked days are not screened.
 * Fills history.screened and answers it.
 */
export function screenDays(H, from) {
  H.screened.clear()
  H._screenedTo(null)
  const today = H.today
  for (let d = from; d < today; d = addDays(d, 1)) {
    H._screenedTo(d)
    if (!H.open(d) || H.day(d).final === false || holidaysOn(d).length || H.mark(d)) continue
    const R = H.recentUsual(d, d)
    if (R.value == null || R.value <= 0) continue
    const x = H.day(d).total
    if (x < SCREEN_LOW * R.value || x > SCREEN_HIGH * R.value) H.screened.add(d)
  }
  H._screenedTo(today)
  return H.screened
}

// ── The base (steps 2 to 5) ─────────────────────────────────

/**
 * Steps 2 to 5 for an ordinary day d, from the history before `cut`. ->
 * { B, quality, R, near, L, g, season, words, flags, label } (B null: no base)
 */
export function ordinaryBase(H, d, cut) {
  const R = H.recentUsual(d, cut)
  const m = lastYearDay(d)
  const near = H.lastYearNear(m)
  const g = H.growth(cut)
  const L = near.value != null ? near.value * g.g : null
  const season = H.seasonal(R, near)
  const plural = DAY_PLURALS[weekday(d)]
  const flags = []
  const parts = []
  let B = null, quality = null
  if (R.value != null) {
    parts.push(season.made
      ? `recent ${plural} ${H.money(R.value)}, moved for the season as last year moved: ${H.money(season.value)}`
      : `recent ${plural} ${H.money(R.value)}`)
  }
  if (L != null) {
    const which = near.days.length === 1 ? DAY_NAMES[weekday(d)] : plural
    parts.push(`last year ${H.money(L)} (${which} ${datesWords(near.days)}${near.days.length > 1 ? `, middle ${H.money(near.value)}` : ''}${g.measured ? `, x ${g.g.toFixed(2)} for growth` : ''})`)
  }
  if (R.value != null && L != null) {
    B = LY_WEIGHT * season.value + (1 - LY_WEIGHT) * L
    quality = g.measured && season.made ? 'full' : 'partial'
  } else if (R.value != null) {
    B = season.value
    quality = 'partial'
  } else if (L != null) {
    B = L
    quality = 'partial'
  }
  if (B != null) {
    if (!g.measured && L != null) flags.push('growth unknown: last year as it was')
    if (g.held) flags.push(`growth held at ${g.g.toFixed(2)} (this year runs ${g.ratio.toFixed(2)} times last)`)
    if (R.value != null && !season.made) flags.push("no last year: Pepper can't see the season turning")
    if (R.value == null) flags.push(`too few ordinary ${plural} lately: last year only`)
  }
  return { B, quality, R, near, L, g, season, flags, words: parts.join('; '), label: `Usual for a ${DAY_NAMES[weekday(d)]}` }
}

/**
 * 5.7's last row but one: no recent usual and no last year, but 7 or more
 * open days with sales in the last 6 weeks: the average open day, times the
 * weekday's own average against it where seen. -> { B, words } or null.
 */
export function roughBase(H, d, cut) {
  const days = []
  for (let k = 1; k <= RECENT_WEEKS * 7; k++) {
    const x = addDays(cut, -k)
    if (H.open(x) && H.day(x).final !== false && H.mark(x) !== 'unusual') days.push(x)
  }
  if (days.length < ROUGH_MIN_DAYS) return null
  const avg = days.reduce((s, x) => s + H.day(x).total, 0) / days.length
  const same = days.filter(x => weekday(x) === weekday(d))
  const factor = same.length && avg > 0 ? same.reduce((s, x) => s + H.day(x).total, 0) / same.length / avg : 1
  return {
    B: avg * factor,
    words: `rough: little history. The average open day of the last 6 weeks, ${H.money(avg)}` +
      (same.length ? `, times ${factor.toFixed(2)} for a ${DAY_NAMES[weekday(d)]}` : ''),
  }
}

/**
 * Step 5 for a holiday or special day: its uplift last year on its own
 * weekday. h' is lastYearMatch(d). -> { B, quality, words, flags, matched,
 * actual, closedLastYear } or null when last year has nothing for it, or
 * h' is marked unusual (5.5: a marked day is left out everywhere).
 */
export function holidayUplift(H, d, cut, hol) {
  const match = lastYearMatch(d)
  if (!match.holiday) return null
  const hp = match.day
  const g = H.growth(cut)
  const rec = H.day(hp)
  if (hp >= H.today || rec.final === false || H.mark(hp) === 'unusual') return null
  const R = H.recentUsual(d, cut)
  if (!H.open(hp)) {
    // Closed on it last year while trading around it: 0, to confirm.
    let traded = false
    for (let k = -7; k <= 7 && !traded; k++) if (k && H.open(addDays(hp, k))) traded = true
    if (!traded) return null
    return {
      B: 0, quality: 'partial', matched: hp, actual: 0, closedLastYear: true, R,
      words: `${hol.name}: closed on this day last year (${dayWords(hp)}): confirm`,
      flags: [`closed on ${hol.name} last year: confirm`],
    }
  }
  const actual = rec.total
  const Uh = H.recentUsual(hp, hp)
  const name = hol.name
  if (R.value != null && Uh.value != null && Uh.value > 0) {
    const uplift = actual / Uh.value
    return {
      B: R.value * uplift, quality: 'full', matched: hp, actual, R, uplift,
      words: `${name}: last year (${dayWords(hp)}) took ${H.money(actual)}, ${uplift.toFixed(2)} times a usual ${DAY_NAMES[weekday(hp)]} then; ` +
        `recent ${DAY_PLURALS[weekday(d)]} ${H.money(R.value)} x ${uplift.toFixed(2)}`,
      flags: [],
    }
  }
  return {
    B: actual * g.g, quality: 'partial', matched: hp, actual, R,
    words: `${name}: last year (${dayWords(hp)}) took ${H.money(actual)}${g.measured ? `, x ${g.g.toFixed(2)} for growth` : ''}`,
    flags: g.measured ? [] : ['growth unknown: last year as it was'],
  }
}

// ── Bookings (step 6) ───────────────────────────────────────

const HONOURED = s => !['cancelled', 'no_show', 'pending_payment'].includes(s)

/**
 * The share of the venue's sales booked guests bring (step 6's s), over
 * some days: (covers on bookings that ended neither cancelled nor no-show,
 * walk-ins out / guests on the till) x (till sales on checks with guests /
 * the venue's sales), each held 0 to 1. null when it can't be measured (no
 * guests on the till on those days).
 */
export function bookedShare(H, days, bookings) {
  let honoured = 0, guests = 0, seated = 0, sales = 0
  const on = new Set(days)
  for (const b of bookings || []) {
    if (on.has(b.day) && b.source !== 'walk_in' && HONOURED(b.status)) honoured += Number(b.covers) || 0
  }
  for (const d of days) {
    const r = H.day(d)
    guests += Number(r.covers) || 0
    seated += Number(r.seated_pence) || 0
    sales += Number(r.total) || 0
  }
  if (!guests || !sales) return null
  return clamp(honoured / guests, 0, 1) * clamp(seated / sales, 0, 1)
}

/**
 * Step 6 for a day: the pace of covers booked against the usual by the same
 * point, every booking made by then counting (cancelled too, walk-ins out),
 * compared with the last BOOKING_WEEKS ordinary same weekdays, or for a
 * holiday with h' last year by the same point scaled by B / actual(h').
 * -> { pence (null: words only), words, pct, booked, usual, share,
 *      last_year: { day, booked } | null }
 */
export function bookingsEffect(H, { day, cut, B, holiday = null, bookings = [], since = null, now, shareDays }) {
  if (!(B > 0)) return null
  const gross = (bookings || []).filter(b => b.source !== 'walk_in')
  let compare
  if (holiday) {
    if (!holiday.matched || !holiday.actual) return null
    compare = [holiday.matched]
  } else {
    compare = []
    for (let k = 1; compare.length < BOOKING_WEEKS && k <= 26; k++) {
      const x = addDays(day, -7 * k)
      if (x < cut && H.isOrdinary(x)) compare.push(x)
    }
    if (!compare.length) return null
  }
  const got = bookedCovers(gross, { days: [day], now, since, compareDays: () => compare }).get(day)
  // No bookings at all on the days compared with: no bookings step (a venue
  // that takes none, or no h' bookings for a holiday).
  if (!got || got.usual == null) return null
  let usual = got.usual
  if (holiday) usual = usual * (B / holiday.actual)
  const f = coversFactor({ booked: got.booked, usual })
  let lastYear = null
  if (!holiday) {
    const m = lastYearDay(day)
    const ly = bookedCovers(gross, { days: [day], now, since, compareDays: () => [m] }).get(day)
    if (ly?.usual != null) lastYear = { day: m, booked: ly.usual }
  }
  const base = { booked: got.booked, usual, pct: f.pct, factor: f.factor, scaled: f.scaled, last_year: lastYear }
  if (!f.scaled) {
    return { ...base, pence: 0, share: null, words: 'Bookings: too few covers are usually booked by this point to compare' }
  }
  const s = bookedShare(H, shareDays || [], bookings)
  const pace = paceWords(f, holiday ? `last year's ${holiday.name} by the same point` : 'usual by now')
  if (s == null) {
    return {
      ...base, pence: null, share: null,
      words: `Bookings: ${pace}; Pepper can't tell what share of sales booked guests bring here (no guests on the till), so it adds nothing`,
    }
  }
  return {
    ...base, pence: B * s * (f.factor - 1), share: s,
    words: `Bookings: ${pace}; booked guests bring about ${pct(s)}% of a ${DAY_NAMES[weekday(day)]}'s sales`,
  }
}

/** "18% more covers booked than usual by now", "as many covers booked as usual by now". */
function paceWords(f, against) {
  const head = f.pct > 0 ? `${f.pct}% more covers booked than ${against}`
    : f.pct < 0 ? `${-f.pct}% fewer covers booked than ${against}`
    : `as many covers booked as ${against}`
  if (!f.held) return head
  return head + (f.factor > 1 ? ' (counted as twice at most)' : ' (counted as half at least)')
}

// ── Weather (step 7) ────────────────────────────────────────

/**
 * What each weather class does here (step 7): a backtest over the last
 * WEATHER_BACKTEST_DAYS days. For each ordinary past day with weather,
 * r = log(actual / B), B as steps 2 to 5 would have said that day from the
 * days before it (no bookings). A class's effect is exp(mean r of the class
 * - mean r of every day), used when the class has WEATHER_MIN_DAYS days or
 * more and the difference is at least WEATHER_SE standard errors (sd of r
 * over every day / sqrt(n)), shrunk 1 + (effect - 1) x n / (n + 20), held
 * WEATHER_MIN to WEATHER_MAX. Where the season step was made on fewer than
 * half the days (no last year), only wet against the rest is learned.
 * classOf(day) -> a class for a past day, or null.
 * -> { effects: { [class]: factor }, n: { [class]: days }, days, seasonal }
 */
export function weatherEffects(H, classOf) {
  const samples = []
  const today = H.today
  for (let k = WEATHER_BACKTEST_DAYS; k >= 1; k--) {
    const d = addDays(today, -k)
    if (!H.isOrdinary(d)) continue
    const cls = classOf(d)
    if (!cls) continue
    const base = ordinaryBase(H, d, d)
    if (base.B == null || base.B <= 0) continue
    samples.push({ cls, r: Math.log(H.day(d).total / base.B), season: base.season.made })
  }
  const out = { effects: {}, n: {}, days: samples.length, seasonal: false }
  if (!samples.length) return out
  out.seasonal = samples.filter(s => s.season).length * 2 >= samples.length
  const mean = list => list.reduce((a, b) => a + b, 0) / list.length
  const all = samples.map(s => s.r)
  const m = mean(all)
  const sd = Math.sqrt(all.reduce((a, r) => a + (r - m) ** 2, 0) / Math.max(1, all.length - 1))
  const classes = out.seasonal ? WEATHER_CLASSES : ['wet']
  for (const c of classes) {
    const rc = samples.filter(s => s.cls === c).map(s => s.r)
    out.n[c] = rc.length
    if (rc.length < WEATHER_MIN_DAYS) continue
    const diff = mean(rc) - m
    if (Math.abs(diff) < (WEATHER_SE * sd) / Math.sqrt(rc.length)) continue
    const raw = Math.exp(diff)
    out.effects[c] = clamp(1 + (raw - 1) * (rc.length / (rc.length + WEATHER_SHRINK)), WEATHER_MIN, WEATHER_MAX)
  }
  return out
}

// ── Pepper's recent error (step 8, F4) ──────────────────────

/**
 * Step 8: Pepper's own recent error. Over the last BIAS_WEEKS weeks before
 * `cut`, the ordinary days (isOrdinary(): final, not marked or screened, not
 * a holiday) where Pepper had a figure when the day started: past is
 * { [day]: pence }, each day's before_bias in the run made before it started
 * (pepperAsOf() in the API). ratio = sum(actual) / sum(before_bias), so the
 * correction never measures itself. With n >= BIAS_MIN_DAYS days:
 * c = 1 + (ratio - 1) x n / (n + BIAS_SHRINK), held BIAS_MIN to BIAS_MAX.
 * high_low is accuracy()'s (highLow() of the same sums), for the words.
 * -> { measured, c (1 when not measured), n, ratio, high_low, held }
 */
export function biasCorrection(H, past, cut = H.today) {
  let actual = 0, before = 0, n = 0
  for (let k = 1; k <= BIAS_WEEKS * 7; k++) {
    const d = addDays(cut, -k)
    const f = past?.[d]
    if (f == null || !(f > 0) || !H.isOrdinary(d)) continue
    actual += H.day(d).total
    before += f
    n++
  }
  if (n < BIAS_MIN_DAYS || before <= 0) return { measured: false, c: 1, n, ratio: null, high_low: null, held: false }
  const ratio = actual / before
  const raw = 1 + ((ratio - 1) * n) / (n + BIAS_SHRINK)
  const c = clamp(raw, BIAS_MIN, BIAS_MAX)
  return { measured: true, c, n, ratio, high_low: highLow(before, actual), held: c !== raw }
}

/**
 * The bias step's words: "Pepper has been about 2% low here over 8 weeks",
 * by the Accuracy tab's high or low (highLow()), never a second formula.
 */
function biasWords(b) {
  const off = b.high_low == null ? null : pctOf(b.high_low)
  const how = !off ? 'Pepper has been about right here' : `Pepper has been about ${off}% ${b.high_low > 0 ? 'high' : 'low'} here`
  return `${how} over ${BIAS_WEEKS} weeks (${b.n} days)` +
    (b.held ? `; the correction is held at ${Math.round((BIAS_MAX - 1) * 100)}%` : '')
}

// ── Pepper's judgement (F5, 5.9) ────────────────────────────

// What an adjustment may name in `because`: a Local info entry (events,
// traffic or incidents) by its ref, or one of these words.
export const JUDGEMENT_CAUSES = ['closure', 'holiday', 'data']
const CAUSE_WORDS = { closure: 'a closure next to the day', holiday: 'a holiday with no last year', data: 'a data flag' }
// What the steps already count: an adjustment naming one would count it twice.
const COUNTED = [
  [/\b(weather|rain\w*|wet|snow\w*|sun|sunny|sunshine|hot|heat\w*|cold|temperature|storm\w*|wind\w*)\b/i, 'the weather is already a step: an adjustment for it would count it twice'],
  [/\b(booking\w*|booked|covers|reservations?|pace)\b/i, 'the bookings are already a step: an adjustment for them would count them twice'],
  [/\b(last year|growth|season\w*|trend\w*|usual)\b/i, 'last year, growth and the season are already in the usual'],
  [/\b(accura\w*|bias|error|miss\w*|record)\b/i, "Pepper's own recent error is already a step"],
]

/**
 * What an adjustment may name on each day of a week (5.9): days: the week's
 * days; entries: { [day]: [{ ref, kind, title }] } (the Local info events,
 * traffic and incidents on the day, by the refs the model was given); closed:
 * { [day]: bool } (the venue's schedule); noLastYear: { [day]: bool } (a
 * holiday or special day forecast without last year's); data: bool (a data
 * flag this week: a recent day not in on some channel).
 * -> { [day]: { refs: { [ref]: { kind, title } }, closure, holiday, data } }
 */
export function judgementCauses({ days, entries = {}, closed = {}, noLastYear = {}, data = false }) {
  return Object.fromEntries(days.map(d => [d, {
    refs: Object.fromEntries((entries[d] || [])
      .filter(e => ['events', 'traffic', 'incidents'].includes(e.kind))
      .map(e => [String(e.ref).toUpperCase(), { kind: e.kind, title: e.title || '' }])),
    closure: !closed[d] && (!!closed[addDays(d, -1)] || !!closed[addDays(d, 1)]),
    holiday: !!noLastYear[d],
    data: !!data,
  }]))
}

/**
 * The rules an adjustment must pass to be kept (5.9), in order. adjustments:
 * the model's [{ day, channel ('all' or a channel), pct (per cent: 15 is
 * +15%), reason, because (an entry's ref, 'closure', 'holiday' or 'data') }].
 * week: { days, today (the venue's trading day: a day on or before it has
 * started), causes (judgementCauses()), channels (the venue's) }.
 * Kept: a day of the week not started, a pct not 0 and within
 * JUDGEMENT_MAX_PCT either way, a reason, a channel the venue has, a cause
 * allowed and present on the day, and the day's kept pcts up together within
 * JUDGEMENT_MAX_PCT, and down together the same. A pct is always per cent of
 * the day's figure (one naming a channel puts those pounds on that channel),
 * and the bookings reduction only takes pounds off an adjustment, so the
 * day's judgement together stays within JUDGEMENT_MAX_PCT either way whatever
 * it nets to. -> { kept: [{ day, channel, pct, reason, cause: { kind
 * ('entry' | 'closure' | 'holiday' | 'data'), ref?, title? } }], left_out:
 * [{ day, channel, pct, reason, because, why }] }
 */
export function judgementRules(adjustments, { days, today, causes = {}, channels = CHANNELS }) {
  const kept = [], left_out = []
  const dayUp = {}, dayDown = {}
  for (const raw of adjustments || []) {
    const a = {
      day: String(raw?.day || '').slice(0, 10),
      channel: raw?.channel ? String(raw.channel) : 'all',
      pct: Number(raw?.pct),
      reason: String(raw?.reason || '').trim().slice(0, 300),
      because: String(raw?.because || '').trim().slice(0, 100),
    }
    const refuse = why => left_out.push({ ...a, pct: Number.isFinite(a.pct) ? a.pct : null, why })
    if (!days.includes(a.day)) { refuse('not a day of this week'); continue }
    if (a.day <= today) { refuse('the day has started'); continue }
    if (!Number.isFinite(a.pct) || a.pct === 0) { refuse('no change'); continue }
    if (Math.abs(a.pct) > JUDGEMENT_MAX_PCT) { refuse(`more than ${JUDGEMENT_MAX_PCT}% either way`); continue }
    if (!a.reason) { refuse('no reason given'); continue }
    if (a.channel !== 'all' && !channels.includes(a.channel)) { refuse(`the venue has no ${a.channel} sales`); continue }
    const on = causes[a.day] || { refs: {} }
    const ref = a.because.toUpperCase()
    let cause = null
    if (on.refs?.[ref]) cause = { kind: 'entry', ref, title: on.refs[ref].title }
    else if (JUDGEMENT_CAUSES.includes(a.because.toLowerCase())) {
      const k = a.because.toLowerCase()
      if (!on[k]) {
        refuse(k === 'closure' ? 'no closure next to this day' : k === 'holiday' ? 'not a holiday without last year' : 'no data flag this week')
        continue
      }
      cause = { kind: k }
    } else {
      const counted = COUNTED.find(([re]) => re.test(a.because) || (!a.because && re.test(a.reason)))
      if (counted) { refuse(counted[1]); continue }
      if (/^E\d+$/i.test(a.because)) { refuse(`${ref} is not a Local info entry on this day`); continue }
      refuse("names nothing Pepper's judgement may use: a Local info event, traffic or incident by its ref, a closure, a holiday with no last year, or a data flag")
      continue
    }
    const way = a.pct > 0 ? dayUp : dayDown
    const together = (way[a.day] || 0) + Math.abs(a.pct)
    if (together > JUDGEMENT_MAX_PCT) { refuse(`with the day's other adjustments ${a.pct > 0 ? 'up' : 'down'} it would move the day more than ${JUDGEMENT_MAX_PCT}%`); continue }
    way[a.day] = together
    kept.push({ day: a.day, channel: a.channel, pct: a.pct, reason: a.reason, cause })
  }
  return { kept, left_out }
}

/** A kept adjustment's cause in words: "Christmas market (Local info)". */
export const causeWords = c => (c?.kind === 'entry' ? `${c.title || c.ref} (Local info)` : CAUSE_WORDS[c?.kind] || '')

/**
 * Step 9 on one day: the kept adjustments as pounds of the running total
 * `total`, the day's figure so far, whatever the channel: one naming a
 * channel puts its pounds on that channel (the prompt's "per cent of the
 * day's figure"). An adjustment on the whole day or the Till that moves the day
 * the same way as the bookings step is reduced by the bookings step's pounds
 * (what is left of them after the day's earlier adjustments), never below 0:
 * an event's crowd shows in the bookings once people book.
 * -> { pence, byChannel: { [ch]: pence }, list, words }
 */
function applyJudgement(list, { total, weights, bookingsPence, money }) {
  const wsum = Object.values(weights).reduce((a, b) => a + b, 0)
  const bkSign = Math.sign(bookingsPence || 0)
  let bkLeft = Math.abs(bookingsPence || 0)
  const byChannel = {}
  const out = []
  let pence = 0
  for (const a of list) {
    let raw = (total * a.pct) / 100
    let less = 0
    if ((a.channel === 'all' || a.channel === 'till') && bkSign !== 0 && Math.sign(raw) === bkSign && bkLeft > 0) {
      less = Math.min(Math.abs(raw), bkLeft)
      bkLeft -= less
      raw -= bkSign * less
    }
    pence += raw
    if (a.channel === 'all') {
      for (const [ch, w] of Object.entries(weights)) byChannel[ch] = (byChannel[ch] || 0) + (wsum > 0 ? (raw * w) / wsum : 0)
    } else byChannel[a.channel] = (byChannel[a.channel] || 0) + raw
    out.push({ channel: a.channel, pct: a.pct, reason: a.reason, cause: a.cause, pence: Math.round(raw), less_bookings: Math.round(less) })
  }
  return { pence, byChannel, list: out, words: judgementWords(out, money) }
}

/**
 * The judgement step's words: "+15%: Market crowds (Christmas market (Local
 * info)), less the £154 the bookings already add". money null: no pounds
 * ("less what the bookings already add"), and a reason null is left out,
 * for someone who doesn't see every channel (decision D5).
 */
export function judgementWords(list, money = null) {
  return (list || []).map(j => `${j.pct > 0 ? '+' : ''}${j.pct}%${j.channel === 'all' ? '' : ' on ' + channelLabel(j.channel)}${j.reason ? ': ' + j.reason : ''}` +
    (j.cause ? ` (${causeWords(j.cause)})` : '') +
    (j.less_bookings ? `, less ${money ? 'the ' + money(j.less_bookings) : 'what'} the bookings already ${j.pct > 0 ? 'add' : 'take off'}` : '')).join('; ')
}

// ── Splitting (5.6) ─────────────────────────────────────────

/**
 * Each channel's share of a day: the last SHARE_WEEKS ordinary same weekdays
 * of d before `cut`; failing those the ordinary days of the last 4 weeks;
 * then any day with sales in the last 6 weeks; then all on the Till.
 * -> { shares: { [ch]: 0..1 }, days }
 */
export function channelShares(H, d, cut) {
  const pick = []
  for (let k = 1; pick.length < SHARE_WEEKS && k <= 26; k++) {
    const x = addDays(d, -7 * k)
    if (x < cut && H.isOrdinary(x)) pick.push(x)
  }
  let days = pick
  if (!days.length) {
    days = []
    for (let k = 1; k <= SHARE_WEEKS * 7; k++) if (H.isOrdinary(addDays(cut, -k))) days.push(addDays(cut, -k))
  }
  if (!days.length) {
    days = []
    for (let k = 1; k <= RECENT_WEEKS * 7; k++) if (H.open(addDays(cut, -k))) days.push(addDays(cut, -k))
  }
  const sums = {}
  let total = 0
  for (const x of days) {
    for (const [ch, p] of Object.entries(H.day(x).channels || {})) {
      if (!p) continue
      sums[ch] = (sums[ch] || 0) + p
      total += p
    }
  }
  if (total <= 0) return { shares: { till: 1 }, days: [] }
  const shares = {}
  for (const ch of CHANNELS) if (sums[ch] > 0) shares[ch] = sums[ch] / total
  for (const ch of Object.keys(sums)) if (!(ch in shares) && sums[ch] > 0) shares[ch] = sums[ch] / total
  return { shares, days }
}

/**
 * Each channel's split over the parts of the day on some days: partSales
 * { [day]: { [part]: { [ch]: pence } } } (groupSales() by part, the Rest of
 * the day as 'rest'). -> { [ch]: { [part]: weight } }
 */
export function partWeights(partSales, days) {
  const out = {}
  for (const d of days) {
    for (const [part, chs] of Object.entries(partSales?.[d] || {})) {
      for (const [ch, p] of Object.entries(chs || {})) {
        if (!p) continue
        ;((out[ch] ||= {})[part] = (out[ch][part] || 0) + p)
      }
    }
  }
  return out
}

// ── One day ─────────────────────────────────────────────────

/**
 * Pepper's figure for one day (5.4 to 5.8). ctx: { H, today, now, open
 * (false: closed), weather: { data, class } | null, effects (weatherEffects()),
 * bias (biasCorrection() at the day's cut; not measured: no step), bookings,
 * since, partSales, parts (part keys to split into, with 'rest'; null: no
 * parts), events (Local info entries on the day), judgement (the day's
 * adjustments judgementRules() kept: [{ channel, pct, reason, cause }]) }.
 * -> { figure (pence, whole pounds; null: none), quality, closed, holiday
 *      ({ key, name, kind, last_year: its base was last year's same holiday }),
 *      last_year, usual (step 2's recent usual, pence, or null), steps:
 *      [{ key, label, pence, words }], before_bias (the figure before the
 *      bias step), before_judgement (the figure before the judgement step),
 *      channels: { [ch]: pence }, channels_before_judgement (only on a day
 *      with judgement), parts: { [ch]: { [part]: pence } } | null, flags: [],
 *      bookings, weather, bias: { c, n, ratio, held, words } | null,
 *      judgement: [{ channel, pct, reason, cause, pence, less_bookings }] | null }
 */
export function proposeDay(day, ctx) {
  const { H, today, now } = ctx
  const cut = day < today ? day : today
  const hol = H.holiday(day)
  const match = lastYearMatch(day)
  const out = {
    figure: null, quality: 'none', closed: false,
    holiday: hol ? { key: hol.key, name: hol.name, kind: hol.kind } : null,
    last_year: { day: match.day, holiday: match.holiday },
    usual: null, steps: [], before_bias: null, before_judgement: null, channels: {}, parts: null, flags: [],
    bookings: null, weather: null, bias: null, judgement: null,
  }
  if (ctx.open === false) {
    out.closed = true
    out.quality = 'full'
    out.figure = 0
    out.before_bias = 0
    out.before_judgement = 0
    out.steps = [{ key: 'closed', label: 'Closed', pence: 0, words: 'The venue is closed this day' }]
    return out
  }

  // Step 5's base (with 2 to 4 inside it).
  let base = null
  let holidayBase = null
  if (hol) {
    holidayBase = holidayUplift(H, day, cut, hol)
    if (holidayBase) {
      base = { B: holidayBase.B, quality: holidayBase.quality, words: holidayBase.words, flags: holidayBase.flags, label: hol.name, R: holidayBase.R }
    }
  }
  if (!base) {
    const ob = ordinaryBase(H, day, cut)
    if (ob.B != null) {
      base = { B: ob.B, quality: ob.quality, words: ob.words, flags: ob.flags, label: hol ? hol.name : ob.label, R: ob.R }
      if (hol) {
        const why = match.holiday && H.mark(match.day) === 'unusual'
          ? `${hol.name} last year (${dayWords(match.day)}) is marked unusual` : `no last year for ${hol.name}`
        base.flags = [`${why}: forecast as an ordinary ${DAY_NAMES[weekday(day)]}`, ...base.flags]
      }
    }
  }
  let rough = false
  if (!base) {
    const rb = roughBase(H, day, cut)
    if (rb) {
      rough = true
      base = { B: rb.B, quality: 'rough', words: rb.words, flags: ['rough: little history'], label: hol ? hol.name : `Usual for a ${DAY_NAMES[weekday(day)]}`, R: null }
    }
  }
  if (!base) {
    out.flags.push(QUALITY_WORDS.none)
    return out
  }
  out.quality = base.quality
  out.flags.push(...base.flags)
  if (out.holiday) out.holiday.last_year = !!holidayBase
  if (base.R?.value != null) out.usual = Math.round(base.R.value)
  const B = base.B

  // Step 6: bookings, on the Till.
  let bookingsPence = 0
  const shareDays = base.R?.days?.length ? base.R.days : sameDays(H, day, cut)
  const bk = bookingsEffect(H, {
    day, cut, B, now, bookings: ctx.bookings, since: ctx.since, shareDays,
    holiday: holidayBase && !holidayBase.closedLastYear ? { matched: holidayBase.matched, actual: holidayBase.actual, name: hol.name } : null,
  })
  if (bk) {
    out.bookings = { pct: bk.pct, factor: bk.factor, scaled: bk.scaled, share: bk.share, booked: bk.booked, usual: bk.usual, last_year: bk.last_year, words: bk.words }
    if (bk.pence != null) bookingsPence = bk.pence
  }

  // Step 7: the weather, where the history shows a clear effect (not in a rough proposal).
  let weatherPence = 0
  const w = ctx.weather
  if (w?.class) {
    out.weather = { class: w.class, summary: w.data ? weatherSummary(w.data) : null, effect: null, words: null }
    const eff = ctx.effects?.effects?.[w.class]
    if (rough) out.weather.words = 'Weather: not used in a rough proposal'
    else if (eff) {
      weatherPence = B * (eff - 1)
      out.weather.effect = eff
      const howMuch = Math.round(Math.abs(eff - 1) * 100)
      out.weather.words = `Weather: ${w.class} forecast; ${w.class} days here run about ${howMuch}% ${eff >= 1 ? 'over' : 'under'} the usual`
    } else {
      out.weather.words = `Weather: ${w.class} forecast; the weather has made no clear difference here yet`
    }
  }

  // Step 8: Pepper's recent error, on the running total so far (not in a
  // rough proposal). Listed only where it was measured.
  let biasPence = 0
  const bias = rough ? null : ctx.bias
  if (bias?.measured) {
    biasPence = (B + bookingsPence + weatherPence) * (bias.c - 1)
    out.bias = { c: bias.c, n: bias.n, ratio: bias.ratio, held: bias.held, words: biasWords(bias) }
    if (bias.held) out.flags.push(`Pepper has been more than ${Math.round((BIAS_MAX - 1) * 100)}% off here: look at the steps`)
  }

  // Step 11's first rule: each step is the change in the rounded running total.
  const running = [
    { key: 'base', label: base.label, raw: B, words: base.words },
    ...(out.bookings?.scaled ? [{ key: 'bookings', label: 'Bookings', raw: bookingsPence, words: out.bookings.words }] : []),
    ...(out.weather ? [{ key: 'weather', label: 'Weather', raw: weatherPence, words: out.weather.words }] : []),
  ]
  let total = 0, shown = 0
  const step = s => {
    total += s.raw
    const now2 = roundPounds(Math.max(0, total))
    out.steps.push({ key: s.key, label: s.label, pence: now2 - shown + 0, words: s.words })
    shown = now2
  }
  for (const s of running) step(s)
  // before_bias: the figure before the bias step (and F5's judgement), kept
  // in every run; the bias step's own ratio is measured against it.
  out.before_bias = shown
  if (out.bias) step({ key: 'bias', label: "Pepper's recent error", raw: biasPence, words: out.bias.words })
  out.before_judgement = shown

  // Each channel's part of the running total so far (step 10's weights).
  const { shares, days: shareOn } = channelShares(H, day, cut)
  const weights = {}
  for (const [ch, sh] of Object.entries(shares)) weights[ch] = (B + weatherPence + biasPence) * sh
  weights.till = (weights.till || 0) + bookingsPence

  // Step 9: Pepper's judgement, the adjustments judgementRules() kept.
  const judged = (ctx.judgement || []).length ? applyJudgement(ctx.judgement, { total, weights, bookingsPence, money: H.money }) : null
  if (judged) {
    out.channels_before_judgement = splitLargest(out.before_judgement, weights)
    out.judgement = judged.list
    step({ key: 'judgement', label: "Pepper's judgement", raw: judged.pence, words: judged.words })
    for (const [ch, p] of Object.entries(judged.byChannel)) weights[ch] = (weights[ch] || 0) + p
  }
  out.figure = shown

  // Step 10: channels from the rounded day by largest remainder; parts from each rounded channel.
  out.channels = splitLargest(out.figure, weights)
  if (ctx.parts) {
    const pw = partWeights(ctx.partSales, shareOn)
    out.parts = {}
    for (const [ch, pence] of Object.entries(out.channels)) {
      const per = pw[ch]
      const keyed = Object.fromEntries(ctx.parts.map(k => [k, per?.[k] || 0]))
      const any = Object.values(keyed).some(v => v > 0)
      out.parts[ch] = splitLargest(pence, any ? keyed : { rest: 1, ...Object.fromEntries(ctx.parts.filter(k => k !== 'rest').map(k => [k, 0])) })
    }
  }
  return out
}

/** The same weekdays before `cut` that are ordinary, up to RECENT_WEEKS (s's days when there is no R). */
function sameDays(H, d, cut) {
  const out = []
  for (let k = 1; out.length < RECENT_WEEKS && k <= 26; k++) {
    const x = addDays(d, -7 * k)
    if (x < cut && H.open(x)) out.push(x)
  }
  return out
}

// ── The week ────────────────────────────────────────────────

/**
 * Pepper's figures for a venue's week (the pure part of proposeWeek()).
 * input: { today, now, currency, sales, marks, events, weather: { [day]:
 * data } (Local info weather days), open: { [day]: bool } | null (the
 * weeks' days; null: open every day), bookings: [{ day, covers, created_at,
 * status, source }], since (when the venue started taking bookings), parts:
 * [part keys, with 'rest'] | null, partSales, pepperPast: { [day]: pence }
 * (Pepper's before_bias for each past day in the run made before it started:
 * the bias step's figures), judgement: [{ day, channel, pct, reason, cause }]
 * (the adjustments of the latest notes that judgementRules() kept; F5) },
 * and the week's Monday.
 * -> { quality ('none': no day has a figure), reason, days: { [day]:
 *      proposeDay() }, week: { figure, steps }, inputs: { screened,
 *      weather_effects, growth, bias (biasCorrection() at today), days:
 *      { [day]: { weather, events, open, holiday } } } }
 */
export function proposeWeek(input, weekStart = input.weekStart) {
  return proposeWeeks(input, [weekStart])[0]
}

/**
 * Several weeks from one reading of the history (the nightly job's this
 * week and next): the screen and the weather backtest run once.
 */
export function proposeWeeks(input, weekStarts) {
  const { today } = input
  const H = makeHistory({ today, sales: input.sales || {}, marks: input.marks || {}, events: input.events || [], currency: input.currency })
  screenDays(H, addDays(today, -HISTORY_DAYS))
  const classOf = d => weatherClass(input.weather?.[d], { past: d < today })
  const effects = weatherEffects(H, classOf)
  // The bias step at each cut (a day already past in the week is worked out
  // from the days before it, as the other steps are).
  const biases = new Map()
  const biasAt = cut => {
    if (!biases.has(cut)) biases.set(cut, biasCorrection(H, input.pepperPast || {}, cut))
    return biases.get(cut)
  }
  // A week is its Monday, or { weekStart, parts } for a week split its own way.
  return weekStarts.map(w => (typeof w === 'string'
    ? oneWeek(H, input, w, effects, classOf, biasAt)
    : oneWeek(H, { ...input, parts: w.parts ?? input.parts }, w.weekStart, effects, classOf, biasAt)))
}

function oneWeek(H, input, weekStart, effects, classOf, biasAt) {
  const { today } = input
  const days = {}
  const week = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const isOpen = d => (input.open ? input.open[d] !== false : true)
  for (const d of week) {
    const data = input.weather?.[d] || null
    const cls = classOf(d)
    days[d] = proposeDay(d, {
      H, today, now: input.now,
      open: isOpen(d),
      weather: cls ? { class: cls, data } : null,
      effects,
      bias: biasAt(d < today ? d : today),
      bookings: input.bookings || [],
      since: input.since ?? null,
      partSales: input.partSales || {},
      parts: input.parts || null,
      judgement: (input.judgement || []).filter(a => a.day === d),
    })
  }
  // The week's quality: the weakest open day with a figure; 'none' when no
  // day has one (such a run is not kept).
  const live = week.filter(d => !days[d].closed && days[d].figure != null)
  const quality = live.length
    ? live.map(d => days[d].quality).reduce((a, b) => (QUALITY_RANK[b] < QUALITY_RANK[a] ? b : a))
    : week.some(d => days[d].figure == null) ? 'none' : 'full'
  const eventsOn = d => (input.events || []).filter(e => {
    const from = String(e.starts_on || '').slice(0, 10), to = String(e.ends_on || e.starts_on || '').slice(0, 10)
    return from && from <= d && d <= to
  }).map(e => ({ id: e.id ?? null, kind: e.kind, severity: e.severity, title: e.title ?? '', starts_on: e.starts_on, ends_on: e.ends_on ?? null }))
  return {
    quality,
    reason: quality === 'none' ? QUALITY_WORDS.none : null,
    days,
    week: weekTotals(days),
    inputs: {
      screened: [...H.screened].sort(),
      weather_effects: effects,
      growth: H.growth(today),
      bias: biasAt(today),
      days: Object.fromEntries(week.map(d => [d, {
        weather: input.weather?.[d] ? { ...summaryOf(input.weather[d]), class: classOf(d) } : null,
        events: eventsOn(d),
        open: isOpen(d),
        holiday: days[d].holiday,
      }])),
    },
  }
}

/**
 * A week's figure and steps from its days (step 11's last rule: a week's
 * steps are the sums of its days'; the base steps of every day are one
 * "Usual" line). days: { [day]: { figure, steps } }. -> { figure | null, steps }
 */
export function weekTotals(days) {
  const totals = new Map()
  let figure = null
  for (const d of Object.keys(days || {}).sort()) {
    const x = days[d]
    if (x?.figure != null) figure = (figure || 0) + x.figure
    for (const s of x?.steps || []) {
      const key = s.key === 'closed' ? 'base' : s.key
      const t = totals.get(key) || { key, label: key === 'base' ? 'Usual' : s.label, pence: 0 }
      t.pence += s.pence
      totals.set(key, t)
    }
  }
  return { figure, steps: [...totals.values()] }
}

const summaryOf = data => ({ summary: weatherSummary(data), precip_mm: data.precip_mm ?? null, temp_max: data.temp_max ?? null, temp_min: data.temp_min ?? null })

// ── A run's figure as one person sees it (decision D5) ──────

/**
 * Pepper's figure for one day of a run as one person sees it (decision D5),
 * the one rule wherever a run's figure reaches a person: the Week grid
 * (pepperView()), the Accuracy tab (readAccuracy()) and the Local info
 * calendar (calendarForecasts()).
 * x: a run's day (run.days[d], or what pepperAsOf() answers for it).
 * visible: the channels the person may see. every: they see every channel
 * the venue has now (seesEvery()).
 * The day's own figure only when `every` holds and the run split it into no
 * channel the person can't see (a run made while Delivery apps were on still
 * holds delivery after the setting goes off). Otherwise the visible channels
 * added up.
 * before: the figure before Pepper's judgement (F5). -> pence | null
 */
export function pepperDayFigure(x, visible, { every, before = false } = {}) {
  if (!x || x.figure == null) return null
  const ch = (before ? x.channels_before_judgement : x.channels) || x.channels || {}
  if (every && Object.keys(ch).every(c => visible.includes(c))) return before ? (x.before_judgement ?? x.figure) : x.figure
  return Object.entries(ch).filter(([c]) => visible.includes(c)).reduce((a, [, p]) => a + (Number(p) || 0), 0)
}

// ── Accuracy (F4, docs/FORECAST.md 7) ───────────────────────

const daysOfWeek = monday => Array.from({ length: 7 }, (_, i) => addDays(monday, i))

/**
 * The three measures of 7.2 for one forecaster's compared figures, all
 * against the actual (nothing about accuracy is stored). rows:
 *   [{ day (a week's Monday for a weekly figure), span: 'day' | 'week'
 *      (else from level), forecast: pence | null (null: not entered, never a
 *      miss), actual: pence, channels?: { [ch]: { forecast: pence | null,
 *      actual } } (figures entered by channel), closed?: bool (head to head
 *      decides it on both figures) }]
 * opts: level 'day' | 'part' | 'week' (a part's figures come added up to
 *   their day), unusual: the days left out (marked unusual, or possibly
 *   unusual and not confirmed): a day on one is left out, and so is a week
 *   holding one (a weekly figure can't be split fairly); top: misses kept.
 * Left out of every measure: not entered, a closed day (a forecast of 0 and
 * an actual of 0, or as the row says) and the unusual. A total is judged on
 * the total; figures by channel by channel (channels) and in total. Close
 * is on the venue's totals by day or week only, never by part or channel.
 * -> { span ('day' | 'week' | 'mixed'), compared, not_entered, closed,
 *      unusual (rows left out), forecast, actual (sums of the compared),
 *      off_by (sum |f - a| / sum a; null when sum a is 0), off_by_pence (the
 *      misses' average a day or week), high_low ((sum f - sum a) / sum a: +
 *      high, - low), close: { within, of }, channels: { [ch]: { compared,
 *      forecast, actual, off_by, high_low } }, misses: [{ day, span,
 *      forecast, actual, miss (f - a) }] most pounds first }
 */
/**
 * High or low (7.2): (sum forecast - sum actual) / sum actual, + high and -
 * low; null without an actual. The one formula for "N% high" and "N% low":
 * accuracy(), its words and the bias step's words all use it.
 */
export function highLow(forecast, actual) {
  return actual > 0 ? (forecast - actual) / actual : null
}

/** A share as whole per cent, without its sign. */
function pctOf(x) {
  return Math.round(Math.abs(x) * 100)
}

export function accuracy(rows, { level = 'day', unusual = [], top = MISSES_SHOWN } = {}) {
  const odd = unusual instanceof Set ? unusual : new Set(unusual || [])
  const spanOf = r => r.span || (level === 'week' ? 'week' : 'day')
  const isClosed = r => (r.closed != null ? !!r.closed : r.forecast === 0 && r.actual === 0)
  const out = { span: null, compared: 0, not_entered: 0, closed: 0, unusual: 0, forecast: 0, actual: 0 }
  const used = []
  const spans = new Set()
  for (const r of rows || []) {
    const span = spanOf(r)
    if ((span === 'week' ? daysOfWeek(r.day) : [r.day]).some(d => odd.has(d))) { out.unusual++; continue }
    if (r.forecast == null) { out.not_entered++; continue }
    if (isClosed(r)) { out.closed++; continue }
    used.push({ ...r, span })
    spans.add(span)
  }
  let misses = 0, within = 0
  const channels = {}
  for (const r of used) {
    const f = Number(r.forecast) || 0, a = Number(r.actual) || 0
    out.forecast += f
    out.actual += a
    misses += Math.abs(f - a)
    if (Math.abs(f - a) <= Math.max(CLOSE_SHARE * a, CLOSE_MIN_PENCE)) within++
    for (const [ch, c] of Object.entries(r.channels || {})) {
      if (c?.forecast == null) continue
      const cf = Number(c.forecast) || 0, ca = Number(c.actual) || 0
      if (cf === 0 && ca === 0) continue
      const g = (channels[ch] ||= { compared: 0, forecast: 0, actual: 0, miss: 0 })
      g.compared++
      g.forecast += cf
      g.actual += ca
      g.miss += Math.abs(cf - ca)
    }
  }
  out.span = spans.size > 1 ? 'mixed' : [...spans][0] || (level === 'week' ? 'week' : 'day')
  out.compared = used.length
  out.off_by = out.actual > 0 ? misses / out.actual : null
  out.off_by_pence = used.length ? misses / used.length : null
  out.high_low = highLow(out.forecast, out.actual)
  out.close = { within, of: used.length }
  out.channels = Object.fromEntries(Object.entries(channels).map(([ch, g]) => [ch, {
    compared: g.compared, forecast: g.forecast, actual: g.actual,
    off_by: g.actual > 0 ? g.miss / g.actual : null,
    high_low: highLow(g.forecast, g.actual),
  }]))
  // Misses by pounds, never by per cent: a quiet day's 30% is not the worst day.
  out.misses = used
    .map(r => ({ day: r.day, span: r.span, forecast: Number(r.forecast) || 0, actual: Number(r.actual) || 0, miss: (Number(r.forecast) || 0) - (Number(r.actual) || 0) }))
    .sort((a, b) => Math.abs(b.miss) - Math.abs(a.miss) || (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
    .slice(0, top)
  return out
}

/**
 * Head to head (7.1, 7.2): Pepper's figure against the manager's on only the
 * figures both had, so neither is flattered by what the other skipped. rows:
 * [{ day, span, actual, pepper, yours (pence | null), channels?: { [ch]:
 * { actual, pepper, yours } } }], Pepper's figure being the one it had when
 * the manager last changed theirs (the caller reads it). A row either lacks
 * is left out of both; a row both put at 0 with the actual 0 (closed) is
 * left out of both, and a row only one of them put at 0 is kept in both; a
 * channel only where both have it. opts as accuracy().
 * -> { pepper: accuracy(), yours: accuracy() }
 */
export function headToHead(rows, opts = {}) {
  const both = (rows || []).filter(r => r.pepper != null && r.yours != null)
  const side = key => both.map(r => {
    const channels = {}
    for (const [ch, c] of Object.entries(r.channels || {})) {
      if (c?.pepper == null || c?.yours == null) continue
      channels[ch] = { forecast: c[key], actual: c.actual }
    }
    return {
      day: r.day, span: r.span, actual: r.actual, forecast: r[key],
      closed: r.pepper === 0 && r.yours === 0 && r.actual === 0,
      ...(Object.keys(channels).length ? { channels } : {}),
    }
  })
  return { pepper: accuracy(side('pepper'), opts), yours: accuracy(side('yours'), opts) }
}

/**
 * The measures in the operator's words: { off_by: "Off by 8% (about £95 a
 * day)", high_low: "4% high" | "6% low" | "Neither high nor low", close:
 * "Close on 5 days in 7" } (weeks at Weekly; "figures" when both); null
 * where nothing was compared.
 */
export function accuracyWords(acc, currency = 'GBP') {
  if (!acc || !acc.compared) return { off_by: null, high_low: null, close: null }
  const unit = acc.span === 'week' ? ['week', 'weeks'] : acc.span === 'mixed' ? ['figure', 'figures'] : ['day', 'days']
  const off = acc.off_by == null ? null
    : `Off by ${pctOf(acc.off_by)}% (about ${moneyWords(acc.off_by_pence, currency)} a ${unit[0]})`
  const hl = acc.high_low == null ? null
    : pctOf(acc.high_low) === 0 ? 'Neither high nor low' : `${pctOf(acc.high_low)}% ${acc.high_low > 0 ? 'high' : 'low'}`
  const close = `Close on ${acc.close.within} ${acc.close.within === 1 ? unit[0] : unit[1]} in ${acc.close.of}`
  return { off_by: off, high_low: hl, close }
}

// ── The manager's figures against Pepper's (F5, 6.1) ────────

/**
 * The comparison Pepper's review is given (6.1), per day of the week (or the
 * week's Monday for a weekly figure), on the figures as one person sees them.
 * manager, pepper, lastYear, usual: { [day]: pence | null } (usual: the
 * recent usual, step 2); habits: { [weekday, 0 Monday]: high_low | null },
 * the manager's own record by weekday over 8 weeks (accuracy()'s high_low;
 * none for a weekly figure); days: the days compared, in order.
 * A day to talk about: a figure of the manager's that differs from Pepper's
 * by at least REVIEW_PCT and REVIEW_MIN_PENCE, or that repeats the manager's
 * habit (their figures for the weekday ran HABIT_PCT or more high or low and
 * this one is over or under Pepper's the same way by HABIT_GAP or more).
 * -> { days: [{ day, manager, pepper, last_year, usual, vs_pepper,
 *      vs_last_year, vs_usual ({ pence, pct } | null), habit, talk, why }],
 *      talk: [day] }
 */
export function compareForecasts({ days, manager = {}, pepper = {}, lastYear = {}, usual = {}, habits = {}, currency = 'GBP', span = 'day' }) {
  const vs = (a, b) => (a == null || b == null ? null : { pence: a - b, pct: b > 0 ? (a - b) / b : null })
  const out = days.map(d => {
    const m = manager[d] ?? null, p = pepper[d] ?? null
    const row = {
      day: d, manager: m, pepper: p, last_year: lastYear[d] ?? null, usual: usual[d] ?? null,
      vs_pepper: vs(m, p), vs_last_year: vs(m, lastYear[d] ?? null), vs_usual: vs(m, usual[d] ?? null),
      habit: span === 'week' ? null : habits[(weekday(d) + 6) % 7] ?? null,
      talk: false, why: [],
    }
    const v = row.vs_pepper
    if (v && v.pct != null) {
      const pctOff = Math.round(Math.abs(v.pct) * 100)
      if (Math.abs(v.pct) >= REVIEW_PCT && Math.abs(v.pence) >= REVIEW_MIN_PENCE) {
        row.talk = true
        row.why.push(`${moneyWords(Math.abs(v.pence), currency)} (${pctOff}%) ${v.pence > 0 ? 'over' : 'under'} Pepper's ${moneyWords(p, currency)}`)
      }
      const h = row.habit
      if (h != null && Math.abs(h) >= HABIT_PCT && Math.sign(h) === Math.sign(v.pct) && Math.abs(v.pct) >= HABIT_GAP) {
        row.talk = true
        row.why.push(`your ${DAY_PLURALS[weekday(d)]} have run ${Math.round(Math.abs(h) * 100)}% ${h > 0 ? 'high' : 'low'} over 8 weeks, and this one is ${v.pct > 0 ? 'over' : 'under'} Pepper's again`)
      }
    }
    return row
  })
  return { days: out, talk: out.filter(r => r.talk).map(r => r.day) }
}
