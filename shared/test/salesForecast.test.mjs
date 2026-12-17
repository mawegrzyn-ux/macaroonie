// Pepper's proposal, the numbers (forecast steps F3, F4 and F5; docs/FORECAST.md
// 5.3 to 5.9, 6.1 and 7, shared/salesForecast.js). Each statistic is checked on synthetic
// daily rows with an effect planted in them, recovered within a stated
// tolerance, and on noise alone finding nothing. No clock: every test gives
// its own today and now.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  holidaysFor, holidaysOn, easterSunday, lastYearMatch, lastYearDay, weatherClass, usualOf, splitLargest,
  makeHistory, screenDays, ordinaryBase, bookingsEffect, bookedShare, weatherEffects, proposeDay, proposeWeek,
  proposeWeeks, weekTotals, QUALITY_WORDS, WEATHER_MIN_DAYS,
  biasCorrection, accuracy, headToHead, accuracyWords, BIAS_MIN_DAYS, BIAS_MAX,
  judgementRules, judgementCauses, compareForecasts, JUDGEMENT_MAX_PCT, pepperDayFigure,
} from '../salesForecast.js'

const DAY = 86_400_000
const add = (d, k) => new Date(Date.parse(d + 'T00:00:00Z') + k * DAY).toISOString().slice(0, 10)
const dow = d => new Date(d + 'T00:00:00Z').getUTCDay()
function rng(seed) {
  let s = (seed * 7919) % 2147483647 || 1
  return () => (s = (s * 16807) % 2147483647) / 2147483647
}
// Sunday to Saturday against the level.
const WEEK = [1.3, 0.7, 0.8, 0.9, 1.0, 1.4, 1.6]

/**
 * Daily rows from..to: level(d) x the weekday x (1 + noise, uniform), 80% on
 * the till (75% of it on checks with guests, a guest a £20), the rest online.
 * bump(d, total) plants an effect; skip(d) leaves a day closed.
 */
function salesOf({ from, to, level = () => 100000, noise = 0, seed = 1, bump = (d, t) => t, skip = () => false, guests = true }) {
  const r = rng(seed)
  const out = {}
  for (let d = from; d <= to; d = add(d, 1)) {
    const u = r()
    if (skip(d)) continue
    const total = Math.round(bump(d, level(d) * WEEK[dow(d)] * (1 + noise * (2 * u - 1))))
    const till = Math.round(total * 0.8)
    out[d] = {
      total, final: true, channels: { till, online: total - till },
      covers: guests ? Math.round(till / 2000) : 0, seated_pence: guests ? Math.round(till * 0.75) : 0,
    }
  }
  return out
}
const within = (got, want, tol, what) =>
  assert.ok(Math.abs(got / want - 1) <= tol, `${what}: ${got} against ${want} (${((got / want - 1) * 100).toFixed(2)}%, at most ${tol * 100}%)`)
const weekOf = (today, sales, more = {}) => ({ today, now: today + 'T12:00:00Z', sales, marks: {}, events: [], weather: {}, open: null, bookings: [], since: null, parts: null, partSales: {}, ...more })

// ── 5.3: holidays ───────────────────────────────────────────

test('bank holidays 2025 to 2028 match the published dates, with substitute days', () => {
  // gov.uk's England and Wales lists (the days off).
  const published = {
    2025: ['2025-01-01', '2025-04-18', '2025-04-21', '2025-05-05', '2025-05-26', '2025-08-25', '2025-12-25', '2025-12-26'],
    2026: ['2026-01-01', '2026-04-03', '2026-04-06', '2026-05-04', '2026-05-25', '2026-08-31', '2026-12-25', '2026-12-28'],
    2027: ['2027-01-01', '2027-03-26', '2027-03-29', '2027-05-03', '2027-05-31', '2027-08-30', '2027-12-27', '2027-12-28'],
    2028: ['2028-01-03', '2028-04-14', '2028-04-17', '2028-05-01', '2028-05-29', '2028-08-28', '2028-12-25', '2028-12-26'],
  }
  for (const [year, days] of Object.entries(published)) {
    const off = holidaysFor(Number(year)).filter(h => h.kind === 'bank' && dow(h.date) !== 0 && dow(h.date) !== 6).map(h => h.date)
    assert.deepEqual(off.sort(), days, year)
  }
  // A holiday on a weekend keeps its own day as a trading day, and its substitute is named.
  assert.equal(holidaysOn('2026-12-26')[0].name, 'Boxing Day')
  assert.equal(holidaysOn('2026-12-28')[0].name, 'Boxing Day (substitute day)')
  assert.equal(holidaysOn('2027-12-27')[0].name, 'Christmas Day (substitute day)')
  assert.equal(holidaysOn('2027-12-28')[0].name, 'Boxing Day (substitute day)')
  assert.equal(holidaysOn('2028-01-03')[0].name, "New Year's Day (substitute day)")
  // Special trading days.
  assert.deepEqual(holidaysOn('2026-03-15').map(h => h.key), ['mothering_sunday'])
  assert.deepEqual(holidaysOn('2025-03-30').map(h => h.key), ['mothering_sunday'])
  assert.deepEqual(holidaysOn('2026-06-21').map(h => h.key), ['fathers_day'])
  assert.deepEqual(holidaysOn('2026-05-03').map(h => h.key), ['sunday_before_early_may'])
  assert.deepEqual(holidaysOn('2026-08-30').map(h => h.key), ['sunday_before_summer'])
  assert.deepEqual(holidaysOn('2026-02-14').map(h => h.key), ['valentines'])
  assert.deepEqual(holidaysOn('2026-12-24').map(h => h.key), ['christmas_eve'])
  assert.deepEqual(holidaysOn('2026-12-31').map(h => h.key), ['dec_31'])
  assert.deepEqual(holidaysOn('2026-12-17'), [])
})

test("Easter moves, and a holiday is matched with the same holiday last year", () => {
  assert.deepEqual([2025, 2026, 2027, 2028].map(easterSunday), ['2025-04-20', '2026-04-05', '2027-03-28', '2028-04-16'])
  assert.deepEqual(lastYearMatch('2026-04-05'), { day: '2025-04-20', holiday: { key: 'easter_sunday', name: 'Easter Sunday' } })
  assert.deepEqual(lastYearMatch('2026-04-03'), { day: '2025-04-18', holiday: { key: 'good_friday', name: 'Good Friday' } })
  // Christmas Eve on a Thursday matched with last year's on a Wednesday.
  assert.equal(lastYearMatch('2026-12-24').day, '2025-12-24')
  // A substitute day with none last year: the same date's special day.
  assert.deepEqual(lastYearMatch('2026-12-28'), { day: '2025-12-28', holiday: { key: 'dec_28', name: '28 December' } })
  // Any other day: the same weekday 52 weeks back.
  assert.deepEqual(lastYearMatch('2026-12-17'), { day: '2025-12-18', holiday: null })
  assert.equal(lastYearDay('2026-12-17'), '2025-12-18')
})

// ── Small rules ─────────────────────────────────────────────

test('usualOf: trimmed average from 4, median of 2 or 3, none under 2', () => {
  assert.equal(usualOf([10, 20, 30, 1000]), 25)
  assert.equal(usualOf([10, 20, 30, 40, 50, 1000]), 35)
  assert.equal(usualOf([10, 30, 20]), 20)
  assert.equal(usualOf([10, 30]), 20)
  assert.equal(usualOf([10]), null)
})

test('weatherClass: wet, hot, cold, mild; a past day by what was forecast for it', () => {
  assert.equal(weatherClass({ precip_mm: 1, temp_max: 30 }), 'wet')
  assert.equal(weatherClass({ precip_mm: 0.4, temp_max: 24 }), 'hot')
  assert.equal(weatherClass({ precip_mm: 0, temp_max: 5 }), 'cold')
  assert.equal(weatherClass({ precip_mm: 0, temp_max: 15 }), 'mild')
  assert.equal(weatherClass({}), null)
  const past = { precip_mm: 0, temp_max: 15, forecast: { precip_mm: 6, temp_max: 14 } }
  assert.equal(weatherClass(past, { past: true }), 'wet')
  assert.equal(weatherClass(past), 'mild')
})

// ── 5.4: ordinary days ──────────────────────────────────────

test('isOrdinary: a 6-week roadworks entry still gives R; a weather warning never excludes; short warnings do, put back under 4', () => {
  const today = '2026-12-17'
  const sales = salesOf({ from: add(today, -120), to: add(today, -1) })
  const d = '2026-12-23' // a Wednesday
  const weds = [1, 2, 3, 4, 5, 6].map(k => add(d, -7 * k))
  const roadworks = { kind: 'traffic', severity: 'warning', starts_on: add(today, -60), ends_on: add(today, 30) }
  const gale = { kind: 'weather', severity: 'warning', starts_on: weds[0], ends_on: weds[0] }
  let H = makeHistory({ today, sales, events: [roadworks, gale] })
  assert.equal(H.isOrdinary(weds[0]), true, 'a weather warning never makes a day unusual')
  const R = H.recentUsual(d)
  assert.deepEqual(R.days, weds, 'six weeks of roadworks are the new normal')
  assert.ok(R.value > 0)

  // A two-day market (events, warning) on one Wednesday leaves it out.
  const market = { kind: 'events', severity: 'warning', starts_on: weds[1], ends_on: add(weds[1], 1) }
  H = makeHistory({ today, sales, events: [market] })
  assert.equal(H.isOrdinary(weds[1]), false)
  assert.deepEqual(H.recentUsual(d).days, weds.filter(x => x !== weds[1]))
  // A notice is not a warning.
  H = makeHistory({ today, sales, events: [{ ...market, severity: 'notice' }] })
  assert.equal(H.isOrdinary(weds[1]), true)

  // Warnings on three of the six: leaving them out leaves 3, so they're kept.
  const three = [weds[0], weds[2], weds[4]].map(x => ({ kind: 'incidents', severity: 'warning', starts_on: x, ends_on: x }))
  H = makeHistory({ today, sales, events: three })
  assert.deepEqual(H.recentUsual(d).days, weds)
  // A day confirmed ordinary is ordinary whatever an entry says; one marked unusual never is.
  H = makeHistory({ today, sales, events: [market], marks: { [weds[1]]: 'ordinary', [weds[2]]: 'unusual' } })
  assert.equal(H.isOrdinary(weds[1]), true)
  assert.equal(H.isOrdinary(weds[2]), false)
  // Holidays, closed days, days not final and today on are never ordinary.
  H = makeHistory({ today, sales: { ...sales, [weds[3]]: { ...sales[weds[3]], final: false } } })
  assert.equal(H.isOrdinary(weds[3]), false)
  assert.equal(H.isOrdinary('2026-12-25'), false)
  assert.equal(H.isOrdinary(today), false)
  assert.equal(makeHistory({ today, sales: salesOf({ from: '2025-12-01', to: '2025-12-31' }) }).isOrdinary('2025-12-24'), false)
})

// ── 5.4 steps 2 to 5 ────────────────────────────────────────

test('season: last year had the same shape, so the first week of January is within 3% (12.5% off without the step)', () => {
  // A busy run-up to Christmas, a quarter over the rest of the year, every year.
  const level = d => (d.slice(5) >= '11-15' ? 125000 : 100000)
  const today = '2027-01-04'
  const sales = salesOf({ from: add(today, -830), to: add(today, -1), level, noise: 0.02, seed: 3 })
  const out = proposeWeek(weekOf(today, sales), today)
  assert.equal(out.quality, 'full')
  let worst = 0, worstWithout = 0
  for (const d of Object.keys(out.days)) {
    const truth = level(d) * WEEK[dow(d)]
    const x = out.days[d]
    within(x.figure, truth, 0.03, d)
    worst = Math.max(worst, Math.abs(x.figure / truth - 1))
    // Without the season step: 0.5 R + 0.5 L.
    const H = makeHistory({ today, sales })
    const b = ordinaryBase(H, d, today)
    const without = 0.5 * b.R.value + 0.5 * b.L
    worstWithout = Math.max(worstWithout, Math.abs(without / truth - 1))
    assert.ok(Math.abs(without / truth - 1) > 0.09, `${d} without the season step is off by ${(without / truth - 1) * 100}%`)
  }
  assert.ok(worstWithout > 0.11 && worstWithout < 0.15, `about 12.5% without the season step: ${worstWithout}`)
  assert.ok(worst < 0.03)
})

test('a holiday on a different weekday from last year is forecast by its uplift', () => {
  // Christmas Eve takes 1.8 times its weekday: a Wednesday in 2025, a Thursday in 2026.
  const today = '2026-12-21'
  const sales = salesOf({ from: add(today, -830), to: add(today, -1), noise: 0.02, seed: 5, bump: (d, t) => (d.slice(5) === '12-24' ? t * 1.8 : t) })
  const out = proposeWeek(weekOf(today, sales), today)
  const eve = out.days['2026-12-24']
  assert.equal(eve.holiday.name, 'Christmas Eve')
  assert.equal(eve.last_year.day, '2025-12-24')
  assert.equal(eve.quality, 'full')
  within(eve.figure, 1.8 * 100000 * WEEK[4], 0.03, 'Christmas Eve on a Thursday')
  assert.match(eve.steps[0].words, /Christmas Eve: last year \(Wed 24 Dec 2025\) took/)
  assert.match(eve.steps[0].words, /recent Thursdays/)
  // The same weekday last year would have said a Thursday's usual, not 1.8 times it.
  assert.ok(eve.figure > 1.6 * 100000 * WEEK[4])

  // Last Christmas Eve took £200 (a power cut), marked unusual: it is left
  // out as the holiday's reference, and the day is forecast as an ordinary
  // Thursday, said in a flag. Unmarked, the £200 would be the reference.
  const cut = { ...sales, '2025-12-24': { ...sales['2025-12-24'], total: 20000 } }
  const unmarked = proposeWeek(weekOf(today, cut), today).days['2026-12-24']
  assert.match(unmarked.steps[0].words, /last year \(Wed 24 Dec 2025\) took £200/)
  const marked = proposeWeek(weekOf(today, cut, { marks: { '2025-12-24': 'unusual' } }), today).days['2026-12-24']
  assert.doesNotMatch(JSON.stringify(marked.steps), /£200/)
  assert.ok(marked.flags.some(f => /Christmas Eve last year \(Wed 24 Dec 2025\) is marked unusual: forecast as an ordinary Thursday/.test(f)), marked.flags.join('; '))
  within(marked.figure, 100000 * WEEK[4], 0.05, 'an ordinary Thursday')
})

test('a holiday with no last year is forecast as an ordinary day, said in words; closed on it last year is 0 to confirm', () => {
  const today = '2026-12-21'
  // Trading only since mid-2026: Christmas 2025 has no sales around it.
  const sales = salesOf({ from: '2026-06-01', to: add(today, -1) })
  const out = proposeWeek(weekOf(today, sales), today)
  const xmas = out.days['2026-12-25']
  assert.ok(xmas.figure > 0)
  assert.ok(xmas.flags.some(f => /no last year for Christmas Day: forecast as an ordinary Friday/.test(f)))
  // Closed on Christmas Day last year while trading the days around it.
  const sales2 = salesOf({ from: add(today, -830), to: add(today, -1), skip: d => d.slice(5) === '12-25' })
  const out2 = proposeWeek(weekOf(today, sales2), today)
  assert.equal(out2.days['2026-12-25'].figure, 0)
  assert.ok(out2.days['2026-12-25'].flags.some(f => /closed on Christmas Day last year: confirm/.test(f)))
})

// ── Step 6: bookings ────────────────────────────────────────

const at = (d, hhmm = '12:00') => `${d}T${hhmm}:00Z`
const booking = (day, made, covers, status = 'confirmed', source = 'online') => ({ day, covers, created_at: at(made), status, source })

test("Mothering Sunday with twice an ordinary Sunday's pace, as last year, leaves B unmoved", () => {
  const today = '2026-03-09'
  const sales = salesOf({ from: add(today, -830), to: add(today, -1), bump: (d, t) => (holidaysOn(d).some(h => h.key === 'mothering_sunday') ? t * 2 : t) })
  const bookings = []
  // Every other Sunday: 20 covers booked a week ahead, honoured.
  for (let d = '2025-01-05'; d <= '2026-03-15'; d = add(d, 7)) {
    if (!holidaysOn(d).length) bookings.push(booking(d, add(d, -7), 20))
  }
  // Mothering Sunday, both years: 40 covers booked by the same point (10 days ahead).
  bookings.push(booking('2025-03-30', '2025-03-20', 40))
  bookings.push(booking('2026-03-15', '2026-03-05', 40))
  const out = proposeWeek(weekOf(today, sales, { bookings, since: '2024-01-01T00:00:00Z' }), today)
  const day = out.days['2026-03-15']
  assert.equal(day.holiday.key, 'mothering_sunday')
  assert.equal(day.bookings.pct, 0, 'compared with last year by the same point, never with ordinary Sundays (+100%)')
  assert.match(day.bookings.words, /as many covers booked as last year's Mothering Sunday by the same point/)
  const step = day.steps.find(s => s.key === 'bookings')
  assert.equal(step.pence, 0)
  assert.equal(day.figure, day.steps[0].pence)
  within(day.figure, 2 * 100000 * WEEK[0], 0.01, 'twice a Sunday')
})

test('the same booking and cancellation pattern every week gives a factor of 1', () => {
  const today = '2026-12-16' // a Wednesday; the Saturday ahead is 3 days off
  const d = '2026-12-19'
  const sales = salesOf({ from: add(today, -120), to: add(today, -1) })
  const H = makeHistory({ today, sales })
  const bookings = []
  for (let k = 0; k <= 8; k++) {
    const x = add(d, -7 * k)
    // 20 covers 10 days ahead (5 of them later cancelled), 10 more 2 days ahead.
    for (let i = 0; i < 4; i++) bookings.push(booking(x, add(x, -10), 5, k > 0 && i === 0 ? 'cancelled' : 'confirmed'))
    if (k > 0) bookings.push(booking(x, add(x, -2), 10))
  }
  const got = bookingsEffect(H, { day: d, cut: today, B: 160000, bookings, now: at(today), since: '2026-01-01T00:00:00Z', shareDays: H.recentUsual(d).days })
  assert.equal(got.booked, 20)
  assert.equal(got.usual, 20, 'cancelled ones count on both sides')
  assert.equal(got.pct, 0)
  assert.equal(got.pence, 0)
  // Walk-ins are left out: made on the day.
  const walkIns = [...bookings, booking(d, today, 30, 'confirmed', 'walk_in')]
  assert.equal(bookingsEffect(H, { day: d, cut: today, B: 160000, bookings: walkIns, now: at(today), since: '2026-01-01T00:00:00Z', shareDays: [] }).booked, 20)
})

test('s is weighted by sales on checks with guests; with no guests the step is words only', () => {
  const today = '2026-12-16'
  const d = '2026-12-19'
  const days = [1, 2, 3, 4].map(k => add(d, -7 * k))
  // 100 guests on the till a day, half of them from bookings; 60% of the venue's sales on checks with guests.
  const sales = Object.fromEntries(days.map(x => [x, { total: 200000, final: true, channels: { till: 160000, online: 40000 }, covers: 100, seated_pence: 120000 }]))
  const H = makeHistory({ today, sales })
  const honoured = days.flatMap(x => [booking(x, add(x, -5), 50), booking(x, add(x, -5), 30, 'cancelled'), booking(x, add(x, -5), 20, 'no_show'), booking(x, x, 40, 'confirmed', 'walk_in')])
  assert.equal(bookedShare(H, days, honoured), 0.5 * 0.6)
  // A fifth more covers booked than usual by now: B x s x 0.2.
  const bookings = [...honoured, booking(d, add(today, -1), 120)]
  const got = bookingsEffect(H, { day: d, cut: today, B: 200000, bookings, now: at(today), since: '2026-01-01T00:00:00Z', shareDays: days })
  assert.equal(got.usual, 100)
  assert.equal(got.pct, 20)
  assert.ok(Math.abs(got.pence - 200000 * 0.3 * 0.2) < 1e-6)
  assert.equal(got.words, "Bookings: 20% more covers booked than usual by now; booked guests bring about 30% of a Saturday's sales")
  // No guests on the till (an imported till, counter service): words, no pounds.
  const none = makeHistory({ today, sales: Object.fromEntries(days.map(x => [x, { ...sales[x], covers: 0, seated_pence: 0 }])) })
  const words = bookingsEffect(none, { day: d, cut: today, B: 200000, bookings, now: at(today), since: '2026-01-01T00:00:00Z', shareDays: days })
  assert.equal(words.pence, null)
  assert.match(words.words, /can't tell what share of sales booked guests bring here \(no guests on the till\)/)
  // A venue that takes no bookings: no bookings step at all.
  assert.equal(bookingsEffect(H, { day: d, cut: today, B: 200000, bookings: [], now: at(today), shareDays: days }), null)
})

// ── Step 7: weather ─────────────────────────────────────────

function weatherHistory({ today, wetDays, effect = 1, noise = 0.05, seed = 1 }) {
  const r = rng(seed + 1000)
  const back = []
  for (let k = 1; k <= 365; k++) back.push(add(today, -k))
  const wet = new Set()
  while (wet.size < wetDays) wet.add(back[Math.floor(r() * back.length)])
  const weather = {}
  for (const d of back) weather[d] = { precip_mm: wet.has(d) ? 6 : 0, temp_max: 15 }
  const sales = salesOf({ from: add(today, -830), to: add(today, -1), noise, seed, bump: (d, t) => (wet.has(d) ? t * effect : t) })
  const H = makeHistory({ today, sales })
  screenDays(H, add(today, -830))
  return { H, weather, classOf: d => weatherClass(weather[d], { past: true }) }
}

test('a planted 10% wet effect with 120 wet days is recovered within 3 points', () => {
  const today = '2026-12-16'
  const { H, classOf } = weatherHistory({ today, wetDays: 120, effect: 0.9, seed: 11 })
  const eff = weatherEffects(H, classOf)
  assert.equal(eff.seasonal, true)
  assert.ok(eff.n.wet >= 110 && eff.n.wet <= 120, 'the wet days that are ordinary: ' + eff.n.wet)
  assert.ok(eff.effects.wet < 1 && eff.effects.mild > 1)
  // A wet day against a dry one on the same base: 10% under, within 3 points.
  const wetAgainstDry = eff.effects.wet / eff.effects.mild
  assert.ok(Math.abs(wetAgainstDry - 0.9) <= 0.03, `wet days run ${((1 - wetAgainstDry) * 100).toFixed(1)}% under dry ones`)
  // The step applies it to B.
  const day = proposeDay('2026-12-17', { H, today, now: at(today), weather: { class: 'wet', data: { precip_mm: 6, temp_max: 15 } }, effects: eff, bookings: [] })
  const w = day.steps.find(s => s.key === 'weather')
  assert.ok(w.pence < 0)
  assert.match(w.words, /^Weather: wet forecast; wet days here run about \d+% under the usual$/)
})

test('weather noise alone finds nothing: never at 8 to 19 days, rarely at 20', () => {
  const today = '2026-12-16'
  for (const n of [8, 12, 16]) {
    const { H, classOf } = weatherHistory({ today, wetDays: n, seed: n })
    const eff = weatherEffects(H, classOf)
    assert.deepEqual(eff.effects, {}, `${n} wet days of noise`)
    assert.ok(n < WEATHER_MIN_DAYS)
  }
  let found = 0
  const runs = 20
  for (let seed = 1; seed <= runs; seed++) {
    const { H, classOf } = weatherHistory({ today, wetDays: 20, seed: 100 + seed })
    const eff = weatherEffects(H, classOf)
    if (eff.effects.wet) found++
    assert.equal(eff.effects.mild, undefined)
  }
  assert.ok(found <= 2, `noise passed as a wet effect in ${found} of ${runs} histories`)
  // A day forecast with no clear effect says so and adds nothing.
  const { H, classOf } = weatherHistory({ today, wetDays: 12, seed: 3 })
  const day = proposeDay('2026-12-17', { H, today, now: at(today), weather: { class: 'wet', data: { precip_mm: 6 } }, effects: weatherEffects(H, classOf), bookings: [] })
  assert.equal(day.steps.find(s => s.key === 'weather').pence, 0)
  assert.match(day.weather.words, /the weather has made no clear difference here yet/)
})

// ── 5.5: the screen ─────────────────────────────────────────

test('one planted £6,000 private hire is screened as possibly unusual and left out of L, growth and R', () => {
  const today = '2026-12-16'
  const d = '2026-12-19' // a Saturday; £1,600 usual
  const m = lastYearDay(d)
  const recent = add(d, -14)
  const sales = salesOf({ from: add(today, -830), to: add(today, -1), bump: (x, t) => (x === m || x === recent ? t + 600000 : t) })
  const H = makeHistory({ today, sales })
  screenDays(H, add(today, -830))
  assert.ok(H.screened.has(m) && H.screened.has(recent))
  assert.equal(H.screened.size, 2, 'nothing else on clean days')
  const b = ordinaryBase(H, d, today)
  assert.ok(!b.R.days.includes(recent), 'left out of R')
  assert.ok(!b.near.days.includes(m), 'left out of L')
  assert.ok(Math.abs(b.g.g - 1) < 1e-9, 'left out of growth (it would read 1.08)')
  assert.equal(b.B, 160000)
  // Confirmed ordinary puts it back.
  const H2 = makeHistory({ today, sales, marks: { [recent]: 'ordinary' } })
  screenDays(H2, add(today, -830))
  assert.ok(!H2.screened.has(recent))
  assert.ok(ordinaryBase(H2, d, today).R.days.includes(recent))
  // The run lists what the screen left out.
  assert.deepEqual(proposeWeek(weekOf(today, sales), '2026-12-14').inputs.screened, [m, recent].sort())
})

// ── 5.7: every combination of history ───────────────────────

test('5.7 every row: full, partial (growth unknown, no season), R only, L only, rough, none', () => {
  const today = '2026-06-01' // a Monday
  const week = today
  const quality = s => proposeWeek(weekOf(today, s), week)

  // R and L, growth measured, season step made: full, 0.5 R' + 0.5 L.
  const full = quality(salesOf({ from: add(today, -830), to: add(today, -1) }))
  assert.equal(full.quality, 'full')
  assert.equal(full.days['2026-06-03'].figure, 90000)
  assert.equal(full.days['2026-06-03'].flags.length, 0)

  // R and L, but last year only around the week: growth unknown and no season step: partial, flagged.
  const partial = quality({ ...salesOf({ from: add(today, -70), to: add(today, -1) }), ...salesOf({ from: '2025-05-26', to: '2025-06-15' }) })
  assert.equal(partial.quality, 'partial')
  const p = partial.days['2026-06-03']
  assert.equal(p.figure, 90000)
  assert.ok(p.flags.includes('growth unknown: last year as it was'))
  assert.ok(p.flags.includes("no last year: Pepper can't see the season turning"))

  // R, no last year: R, partial, flagged.
  const rOnly = quality(salesOf({ from: add(today, -70), to: add(today, -1) }))
  assert.equal(rOnly.quality, 'partial')
  assert.equal(rOnly.days['2026-06-03'].figure, 90000)
  assert.ok(rOnly.days['2026-06-03'].flags.includes("no last year: Pepper can't see the season turning"))
  assert.doesNotMatch(rOnly.days['2026-06-03'].steps[0].words, /last year/)

  // No R (closed for a refit since March), last year: L with g = 1, flagged.
  const lOnly = quality(salesOf({ from: add(today, -830), to: '2026-03-01' }))
  assert.equal(lOnly.quality, 'partial')
  assert.equal(lOnly.days['2026-06-03'].figure, 90000)
  assert.ok(lOnly.days['2026-06-03'].flags.includes('growth unknown: last year as it was'))
  assert.ok(lOnly.days['2026-06-03'].flags.some(f => /too few ordinary Wednesdays lately: last year only/.test(f)))

  // Neither, 7 open days in the last 6 weeks: rough, the average day x the weekday.
  const rough = quality(salesOf({ from: add(today, -7), to: add(today, -1) }))
  assert.equal(rough.quality, 'rough')
  assert.equal(rough.days['2026-06-03'].figure, 90000)
  assert.match(rough.days['2026-06-03'].steps[0].words, /^rough: little history/)
  assert.equal(rough.days['2026-06-03'].quality, 'rough')

  // Fewer: no proposal.
  const none = quality(salesOf({ from: add(today, -6), to: add(today, -1) }))
  assert.equal(none.quality, 'none')
  assert.equal(none.reason, QUALITY_WORDS.none)
  assert.equal(none.reason, 'Pepper needs a week of sales here to propose figures')
  assert.ok(Object.values(none.days).every(x => x.figure == null))
  assert.equal(none.week.figure, null)
})

test('step 1: a closed day is 0 and says so; it never lowers the week to none', () => {
  const today = '2026-06-01'
  const sales = salesOf({ from: add(today, -830), to: add(today, -1) })
  const open = Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map(i => [add(today, i), i !== 1]))
  const out = proposeWeek(weekOf(today, sales, { open }), today)
  const shut = out.days['2026-06-02']
  assert.equal(shut.closed, true)
  assert.equal(shut.figure, 0)
  assert.deepEqual(shut.steps, [{ key: 'closed', label: 'Closed', pence: 0, words: 'The venue is closed this day' }])
  assert.equal(out.quality, 'full')
  assert.equal(out.inputs.days['2026-06-02'].open, false)
})

// ── Step 11: rounding, three rules together ─────────────────

test('rounding: steps add up to the figure, channels from the day, parts from each channel, the week from its days', () => {
  const today = '2026-12-16'
  const d = '2026-12-19'
  const sales = salesOf({ from: add(today, -830), to: add(today, -1), noise: 0.07, seed: 9 })
  // Uneven channel shares on the share days, and three parts plus the Rest of the day.
  for (const x of Object.keys(sales)) {
    const t = sales[x].total
    sales[x].channels = { till: Math.round(t * 0.613), online: Math.round(t * 0.271), gloriafood: t - Math.round(t * 0.613) - Math.round(t * 0.271) }
  }
  const partSales = {}
  for (const x of Object.keys(sales)) {
    const c = sales[x].channels
    partSales[x] = {
      lunch: { till: c.till * 0.37, online: c.online * 0.11 },
      dinner: { till: c.till * 0.51, online: c.online * 0.77, gloriafood: c.gloriafood },
      late: { till: c.till * 0.07 },
      rest: { till: c.till * 0.05, online: c.online * 0.12 },
    }
  }
  const H = makeHistory({ today, sales })
  screenDays(H, add(today, -830))
  const bookings = []
  for (let k = 0; k <= 6; k++) bookings.push(booking(add(d, -7 * k), add(d, -7 * k - 9), k ? 37 : 46))
  const day = proposeDay(d, {
    H, today, now: at(today), weather: { class: 'wet', data: { precip_mm: 4 } }, effects: { effects: { wet: 0.9631 } },
    bookings, since: '2024-01-01T00:00:00Z', partSales, parts: ['lunch', 'dinner', 'late', 'rest'],
  })
  assert.deepEqual(day.steps.map(s => s.key), ['base', 'bookings', 'weather'])
  for (const s of day.steps) assert.ok(s.pence % 100 === 0, s.key + ' in whole pounds')
  assert.equal(day.steps.reduce((a, s) => a + s.pence, 0), day.figure, 'the steps add up to the figure')
  assert.equal(day.before_bias, day.figure)
  assert.equal(Object.values(day.channels).reduce((a, b) => a + b, 0), day.figure, 'the channels add up to the day')
  for (const v of Object.values(day.channels)) assert.ok(v % 100 === 0)
  assert.ok(day.channels.till > day.channels.online && day.channels.gloriafood > 0)
  for (const [ch, pence] of Object.entries(day.channels)) {
    assert.equal(Object.values(day.parts[ch]).reduce((a, b) => a + b, 0), pence, ch + "'s parts add up to it")
    for (const v of Object.values(day.parts[ch])) assert.ok(v % 100 === 0)
  }
  assert.equal(day.parts.gloriafood.dinner, day.channels.gloriafood)
  // The week: its figure and each step are the sums of its days'.
  const out = proposeWeek(weekOf(today, sales, { bookings, since: '2024-01-01T00:00:00Z' }), '2026-12-14')
  const days = Object.values(out.days)
  assert.equal(out.week.figure, days.reduce((a, x) => a + x.figure, 0))
  for (const s of out.week.steps) {
    assert.equal(s.pence, days.reduce((a, x) => a + x.steps.filter(y => (y.key === 'closed' ? 'base' : y.key) === s.key).reduce((b, y) => b + y.pence, 0), 0), s.key)
  }
  assert.deepEqual(weekTotals(out.days), out.week)
  // splitLargest: largest remainder, ties by key order, nothing negative.
  assert.deepEqual(splitLargest(1000, { a: 1, b: 1, c: 1 }), { a: 400, b: 300, c: 300 })
  assert.deepEqual(splitLargest(500, { a: 0, b: -3 }), { a: 500, b: 0 })
})

test('proposeWeeks: one reading of the history for this week and next, each week its own parts', () => {
  const today = '2026-12-16'
  const sales = salesOf({ from: add(today, -830), to: add(today, -1) })
  const [a, b] = proposeWeeks(weekOf(today, sales), ['2026-12-14', { weekStart: '2026-12-21', parts: ['rest'] }])
  assert.equal(Object.keys(a.days)[0], '2026-12-14')
  assert.equal(a.days['2026-12-17'].parts, null)
  assert.equal(Object.keys(b.days)[0], '2026-12-21')
  assert.deepEqual(Object.keys(b.days['2026-12-22'].parts.till), ['rest'])
  // A day of this week that has started is forecast from the days before it.
  const started = a.days['2026-12-14']
  assert.ok(started.figure > 0)
})

// ── Step 8: Pepper's recent error (F4) ──────────────────────

/**
 * Eight weeks and more simulated day by day: Pepper's figure before the bias
 * step is `share` of the truth (a steady error), each day corrected by the
 * bias measured on the days before it from the figures Pepper had then.
 * -> [{ day, c, n, figure, actual }]
 */
function simulateBias({ share, noise = 0, seed = 3, from = '2026-09-07', days = 70 }) {
  const end = add(from, days)
  const sales = salesOf({ from: add(from, -60), to: end, noise, seed })
  const H = makeHistory({ today: end, sales })
  const past = {}
  const out = []
  for (let k = 0; k < days; k++) {
    const d = add(from, k)
    // What the method says before the bias step: the weekday's level, missed by a steady share.
    const before = Math.round(100000 * WEEK[dow(d)] * share)
    const b = biasCorrection(H, past, d)
    out.push({ day: d, c: b.c, n: b.n, measured: b.measured, figure: before * b.c, actual: sales[d].total })
    past[d] = before
  }
  return out
}

test('the bias step: a steady 10% under-forecast is corrected to within 2% over 8 weeks', () => {
  const run = simulateBias({ share: 0.9 })
  // Nothing until BIAS_MIN_DAYS of Pepper's own figures.
  assert.ok(run.slice(0, BIAS_MIN_DAYS).every(x => !x.measured && x.c === 1))
  assert.ok(run[BIAS_MIN_DAYS].measured)
  const errOf = (days, truth = x => x.actual) => days.reduce((a, x) => a + x.figure, 0) / days.reduce((a, x) => a + truth(x), 0) - 1
  // The first week 10% out; the eighth (days 50 to 56) within 2%.
  assert.ok(errOf(run.slice(0, 7)) < -0.099)
  const err8 = errOf(run.slice(49, 56))
  assert.ok(Math.abs(err8) <= 0.02, `the eighth week is ${(err8 * 100).toFixed(2)}% out`)
  // Only the last 8 weeks count: n never passes 56.
  assert.ok(run.every(x => x.n <= 56))
  // With 15% daily noise in the actuals, the eighth week's figures against
  // the true level, over 20 venues: about 2% low on average (the shrinkage
  // leaves 1.6% and the noise a little more), never worse than 2.5%.
  const level = x => 100000 * WEEK[dow(x.day)]
  const errs = Array.from({ length: 20 }, (_, i) => errOf(simulateBias({ share: 0.9, noise: 0.15, seed: 100 + i }).slice(49, 56), level))
  const mean = errs.reduce((a, b) => a + b, 0) / errs.length
  assert.ok(Math.abs(mean) <= 0.025, `with noise, ${(mean * 100).toFixed(2)}% out on average`)
})

test('the bias step: a steady 2% error gives a steady correction that never cycles', () => {
  const run = simulateBias({ share: 0.98 }).filter(x => x.measured)
  assert.ok(run.length > 30)
  for (let i = 1; i < run.length; i++) {
    assert.ok(run[i].c >= run[i - 1].c - 1e-12, `${run[i].day}: the correction never falls back (${run[i - 1].c} then ${run[i].c})`)
  }
  for (const x of run) {
    assert.ok(x.c > 1 && x.c < 1.021, x.day + ': a small correction upward, never past the error')
    const err = x.figure / (100000 * WEEK[dow(x.day)]) - 1
    assert.ok(err < 0 && err > -0.02, `${x.day}: still a little low, never over (${(err * 100).toFixed(2)}%)`)
  }
  // The ratio is against the figure before the correction, so it holds still once the 8 weeks are full.
  const full = run.filter(x => x.n === 56)
  assert.ok(full.length >= 2 && full.every(x => Math.abs(x.c - full[0].c) < 1e-12))
})

test('the bias step in a run: a step after the weather, before_bias the figure before it, held at the cap with a flag', () => {
  const today = '2026-11-18'
  const sales = salesOf({ from: add(today, -400), to: add(today, -1), noise: 0.03, seed: 11 })
  const pastAt = share => Object.fromEntries(Object.keys(sales).filter(d => d >= add(today, -56)).map(d => [d, Math.round(sales[d].total * share)]))
  const plain = proposeWeek(weekOf(today, sales), '2026-11-23')
  const low = proposeWeek(weekOf(today, sales, { pepperPast: pastAt(0.9) }), '2026-11-23')
  const d = '2026-11-25'
  const x = low.days[d], y = plain.days[d]
  assert.deepEqual(y.steps.map(s => s.key).includes('bias'), false, 'no figures of its own yet: no step')
  assert.equal(y.before_bias, y.figure)
  const step = x.steps.find(s => s.key === 'bias')
  assert.ok(step, 'the step is listed')
  assert.equal(step.label, "Pepper's recent error")
  // The Accuracy tab's high or low on the same figures: (0.9 - 1) / 1 is 10% low, never 1 / 0.9 - 1 (11%).
  assert.match(step.words, /^Pepper has been about 10% low here over 8 weeks \(\d+ days\)$/)
  assert.doesNotMatch(step.words, /£/, 'the words carry no pounds (D5)')
  assert.equal(x.steps[x.steps.length - 1].key, 'bias')
  assert.equal(x.before_bias, y.figure, 'before_bias is the figure the other steps make')
  assert.equal(x.figure, x.before_bias + step.pence)
  assert.equal(x.steps.reduce((a, s) => a + s.pence, 0), x.figure)
  assert.equal(Object.values(x.channels).reduce((a, b) => a + b, 0), x.figure)
  // c = 1 + (1/0.9 - 1) x n / (n + 10), about 9 to 10% up.
  const n = low.inputs.bias.n
  assert.ok(n >= BIAS_MIN_DAYS && low.inputs.bias.measured)
  within(x.figure / x.before_bias, 1 + (1 / 0.9 - 1) * n / (n + 10), 0.003, 'the correction')
  assert.equal(x.bias.held, false)
  // 30% low: held at the cap and flagged.
  const far = proposeWeek(weekOf(today, sales, { pepperPast: pastAt(0.7) }), '2026-11-23').days[d]
  within(far.figure / far.before_bias, BIAS_MAX, 0.003, 'held at the cap')
  assert.ok(far.flags.includes('Pepper has been more than 10% off here: look at the steps'))
  assert.match(far.steps.find(s => s.key === 'bias').words, /held at 10%/)
  // Fewer than BIAS_MIN_DAYS of Pepper's figures: no step.
  const few = Object.fromEntries(Object.entries(pastAt(0.9)).slice(-10))
  assert.ok(!proposeWeek(weekOf(today, sales, { pepperPast: few }), '2026-11-23').days[d].steps.some(s => s.key === 'bias'))
  // A rough proposal (a new venue) has none.
  const fresh = salesOf({ from: add(today, -10), to: add(today, -1) })
  const rough = proposeWeek(weekOf(today, fresh, { pepperPast: Object.fromEntries(Object.keys(fresh).map(k => [k, 1])) }), '2026-11-23').days[d]
  assert.equal(rough.quality, 'rough')
  assert.ok(!rough.steps.some(s => s.key === 'bias'))
})

// ── 7.2: accuracy ───────────────────────────────────────────

test('accuracy: off by, high or low, close within 10% or £20, misses by pounds, closed days and days not entered', () => {
  const rows = [
    { day: '2026-11-02', forecast: 100000, actual: 110000 },  // £100 low on £1,100: 9%, close
    { day: '2026-11-03', forecast: 6000, actual: 4000 },      // £20 high on £40: 50%, close (£20 floor)
    { day: '2026-11-04', forecast: 50000, actual: 40000 },    // £100 high on £400: 25%, not close
    { day: '2026-11-05', forecast: 230000, actual: 200000 },  // £300 high: 15%, not close, the worst day
    { day: '2026-11-06', forecast: 0, actual: 0 },            // closed: left out
    { day: '2026-11-07', forecast: null, actual: 90000 },     // not entered: never a miss
    { day: '2026-11-08', forecast: 3000, actual: 0 },         // shut unexpectedly: a £30 miss
  ]
  const a = accuracy(rows)
  assert.equal(a.compared, 5)
  assert.equal(a.closed, 1)
  assert.equal(a.not_entered, 1)
  assert.equal(a.forecast, 389000)
  assert.equal(a.actual, 354000)
  // Off by: the misses without their sign over the actual: (100 + 20 + 100 + 300 + 30) / 3,540.
  within(a.off_by, 55000 / 354000, 1e-9, 'off by')
  assert.equal(a.off_by_pence, 11000)
  within(a.high_low, 35000 / 354000, 1e-9, 'high or low')
  assert.deepEqual(a.close, { within: 2, of: 5 })
  // Misses in pounds: the £300 day first, though the £40 day was 50% out.
  assert.deepEqual(a.misses.map(m => m.day), ['2026-11-05', '2026-11-02', '2026-11-04', '2026-11-08', '2026-11-03'])
  assert.equal(a.misses[0].miss, 30000)
  assert.equal(a.misses[1].miss, -10000)
  assert.equal(accuracy(rows, { top: 2 }).misses.length, 2)
  assert.deepEqual(accuracyWords(a), { off_by: 'Off by 16% (about £110 a day)', high_low: '10% high', close: 'Close on 2 days in 5' })
  assert.deepEqual(accuracyWords(accuracy([{ day: '2026-11-02', forecast: 100000, actual: 100000 }])),
    { off_by: 'Off by 0% (about £0 a day)', high_low: 'Neither high nor low', close: 'Close on 1 day in 1' })
  assert.deepEqual(accuracyWords(accuracy([])), { off_by: null, high_low: null, close: null })
})

test('accuracy: a total judged on the total, channel figures by channel and in total; close never by channel', () => {
  const rows = [
    // Typed as a total: judged in total only.
    { day: '2026-11-02', forecast: 100000, actual: 100000 },
    // By channel: the till £100 high, online £100 low, so the day is right in total.
    { day: '2026-11-03', forecast: 100000, actual: 100000, channels: { till: { forecast: 80000, actual: 70000 }, online: { forecast: 20000, actual: 30000 } } },
    // A channel with no figure is not entered for it; one at 0 and 0 left out.
    { day: '2026-11-04', forecast: 50000, actual: 60000, channels: { till: { forecast: 50000, actual: 45000 }, online: { forecast: null, actual: 15000 }, kiosk: { forecast: 0, actual: 0 } } },
  ]
  const a = accuracy(rows)
  assert.equal(a.compared, 3)
  within(a.off_by, 10000 / 260000, 1e-9, 'in total, only day 3 is out')
  assert.deepEqual(a.close, { within: 2, of: 3 }, 'close on the day totals: day 2 is close though each channel missed by 14% and 33%')
  assert.deepEqual(Object.keys(a.channels).sort(), ['online', 'till'])
  assert.equal(a.channels.till.compared, 2)
  within(a.channels.till.off_by, 15000 / 115000, 1e-9, 'the till by channel')
  within(a.channels.till.high_low, 15000 / 115000, 1e-9, 'the till high')
  assert.equal(a.channels.online.compared, 1, 'online had no figure on day 3')
  within(a.channels.online.off_by, 1 / 3, 1e-9, 'online by channel')
  assert.ok(a.channels.online.high_low < 0)
})

test('accuracy: days marked unusual left out, and a week holding one left out of weekly measures', () => {
  const unusual = ['2026-11-04']
  const days = [
    { day: '2026-11-02', forecast: 100000, actual: 100000 },
    { day: '2026-11-04', forecast: 100000, actual: 300000 },   // a private hire
    { day: '2026-11-10', forecast: 100000, actual: 90000 },
  ]
  const a = accuracy(days, { unusual })
  assert.equal(a.compared, 2)
  assert.equal(a.unusual, 1)
  assert.ok(!a.misses.some(m => m.day === '2026-11-04'))
  // Weekly figures: the week of 2 Nov holds the unusual day, so it is out on both sides.
  const weeks = [
    { day: '2026-11-02', forecast: 700000, actual: 900000 },
    { day: '2026-11-09', forecast: 700000, actual: 690000 },
  ]
  const w = accuracy(weeks, { level: 'week', unusual: new Set(unusual) })
  assert.equal(w.compared, 1)
  assert.equal(w.unusual, 1)
  assert.equal(w.span, 'week')
  assert.deepEqual(accuracyWords(w).close, 'Close on 1 week in 1')
  assert.match(accuracyWords(w).off_by, /a week\)$/)
  const h = headToHead(weeks.map(r => ({ day: r.day, span: 'week', actual: r.actual, pepper: 800000, yours: r.forecast })), { level: 'week', unusual })
  assert.equal(h.pepper.compared, 1)
  assert.equal(h.yours.compared, 1)
  // Days and weeks together say "figures".
  const mixed = accuracy([...days.slice(2), { day: '2026-11-16', span: 'week', forecast: 700000, actual: 700000 }])
  assert.equal(mixed.span, 'mixed')
  assert.equal(accuracyWords(mixed).close, 'Close on 1 figure in 2')
})

test('head to head: only the figures both had; a closed day both put at 0 out of both, one at 0 kept in both', () => {
  const rows = [
    { day: '2026-11-02', actual: 100000, pepper: 90000, yours: 120000 },
    { day: '2026-11-03', actual: 80000, pepper: 80000, yours: null },     // the manager skipped it
    { day: '2026-11-04', actual: 70000, pepper: null, yours: 60000 },     // entered before Pepper's first run
    { day: '2026-11-05', actual: 0, pepper: 0, yours: 0 },                // closed
    { day: '2026-11-06', actual: 0, pepper: 0, yours: 50000 },            // the manager forgot the closure
    {
      day: '2026-11-07', actual: 100000, pepper: 100000, yours: 100000,
      channels: { till: { actual: 70000, pepper: 75000, yours: 80000 }, online: { actual: 30000, pepper: 25000, yours: null } },
    },
  ]
  const { pepper, yours } = headToHead(rows)
  for (const side of [pepper, yours]) {
    assert.equal(side.compared, 3, 'days 2, 6 and 7')
    assert.equal(side.closed, 1)
    assert.deepEqual(side.misses.map(m => m.day).sort(), ['2026-11-02', '2026-11-06', '2026-11-07'])
  }
  // Pepper is not credited for the day the manager skipped, nor the manager for Pepper's gap.
  assert.equal(pepper.actual, 200000)
  within(pepper.off_by, 10000 / 200000, 1e-9, "Pepper's off by")
  within(yours.off_by, 70000 / 200000, 1e-9, "the manager's off by")
  // Channels only where both had a figure.
  assert.deepEqual(Object.keys(pepper.channels), ['till'])
  assert.deepEqual(Object.keys(yours.channels), ['till'])
  // On its own record Pepper is judged on the day the manager skipped too,
  // and its 0 on the closed day it called right is left out.
  const own = accuracy(rows.map(r => ({ day: r.day, actual: r.actual, forecast: r.pepper })))
  assert.deepEqual(own.misses.map(m => m.day).sort(), ['2026-11-02', '2026-11-03', '2026-11-07'])
  assert.equal(own.closed, 2)
})

// ── 5.9: Pepper's judgement (F5) ────────────────────────────

test("judgement rules: only what the steps don't count, within 20% each and a day together, on a day not started", () => {
  const days = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-20']
  const causes = judgementCauses({
    days,
    entries: { '2026-12-19': [{ ref: 'E1', kind: 'events', title: 'Christmas market' }, { ref: 'E2', kind: 'weather', title: 'Storm' }] },
    closed: { '2026-12-17': true },
    noLastYear: { '2026-12-20': true },
    data: false,
  })
  assert.deepEqual(Object.keys(causes['2026-12-19'].refs), ['E1'], 'only events, traffic and incidents can be named')
  assert.equal(causes['2026-12-18'].closure, true, 'the day after a closure')
  assert.equal(causes['2026-12-17'].closure, false, 'not the closed day itself (it is 0)')
  const adj = (day, pct, because, more = {}) => ({ day, channel: 'all', pct, reason: 'Crowds', because, ...more })
  const { kept, left_out } = judgementRules([
    adj('2026-12-19', 15, 'E1'),
    adj('2026-12-19', 8, 'e1'), // up together 23%: over the day's 20%
    adj('2026-12-19', 25, 'E1'),
    adj('2026-12-19', 5, 'weather'),
    adj('2026-12-19', 5, 'bookings are strong'),
    adj('2026-12-19', 5, 'last year'),
    adj('2026-12-19', 5, 'E2'),
    adj('2026-12-19', 5, 'a hunch'),
    adj('2026-12-16', 10, 'E1'), // today: started
    adj('2026-12-18', 0, 'closure'),
    adj('2026-12-18', 6, 'closure', { reason: ' ' }),
    adj('2026-12-18', 6, 'closure', { channel: 'kiosk' }),
    adj('2026-12-18', -6, 'closure'),
    adj('2026-12-20', 12, 'holiday'),
    adj('2026-12-19', 3, 'holiday'),
    adj('2026-12-19', 3, 'data'),
    adj('2026-12-28', 3, 'E1'),
  ], { days, today: '2026-12-16', causes, channels: ['till', 'online'] })
  assert.deepEqual(kept.map(k => [k.day, k.pct, k.cause.kind]), [['2026-12-19', 15, 'entry'], ['2026-12-18', -6, 'closure'], ['2026-12-20', 12, 'holiday']])
  assert.deepEqual(kept[0].cause, { kind: 'entry', ref: 'E1', title: 'Christmas market' })
  assert.deepEqual(left_out.map(l => l.why), [
    `with the day's other adjustments up it would move the day more than ${JUDGEMENT_MAX_PCT}%`,
    'more than 20% either way',
    'the weather is already a step: an adjustment for it would count it twice',
    'the bookings are already a step: an adjustment for them would count them twice',
    'last year, growth and the season are already in the usual',
    'E2 is not a Local info entry on this day',
    "names nothing Pepper's judgement may use: a Local info event, traffic or incident by its ref, a closure, a holiday with no last year, or a data flag",
    'the day has started',
    'no change',
    'no reason given',
    'the venue has no kiosk sales',
    'not a holiday without last year',
    'no data flag this week',
    'not a day of this week',
  ])
  // Each way on its own: the ups together and the downs together each within
  // 20%, so the day's move stays within 20% even when the bookings reduction
  // takes pounds off one way only.
  const both = judgementRules([adj('2026-12-20', 15, 'holiday'), adj('2026-12-20', -15, 'holiday'), adj('2026-12-20', 10, 'holiday'), adj('2026-12-20', -6, 'holiday')],
    { days, today: '2026-12-16', causes, channels: ['till', 'online'] })
  assert.deepEqual(both.kept.map(k => k.pct), [15, -15])
  assert.deepEqual(both.left_out.map(l => l.why), [
    `with the day's other adjustments up it would move the day more than ${JUDGEMENT_MAX_PCT}%`,
    `with the day's other adjustments down it would move the day more than ${JUDGEMENT_MAX_PCT}%`,
  ])
  // A data flag this week lets any day not started name it.
  const flagged = judgementCauses({ days, data: true })
  assert.equal(judgementRules([adj('2026-12-18', -5, 'data')], { days, today: '2026-12-16', causes: flagged }).kept.length, 1)
})

test("Pepper's judgement in a run: a step after the bias, reduced by the bookings step's pounds the same way, never below 0", () => {
  const today = '2026-12-16'
  const d = '2026-12-19'
  const sales = salesOf({ from: add(today, -400), to: add(today, -1), noise: 0.02, seed: 5 })
  // 50 covers booked 5 days ahead on each past Saturday; 60 by now for the Saturday ahead: a bookings step up.
  const bookings = []
  for (let k = 1; k <= 8; k++) bookings.push(booking(add(d, -7 * k), add(d, -7 * k - 5), 50))
  bookings.push(booking(d, add(today, -1), 60))
  const base = weekOf(today, sales, { bookings, since: '2026-01-01T00:00:00Z' })
  const plain = proposeWeek(base, '2026-12-14').days[d]
  const bk = plain.steps.find(s => s.key === 'bookings')
  assert.ok(bk && bk.pence > 0, 'the bookings step adds')
  const cause = { kind: 'entry', ref: 'E1', title: 'Christmas market' }
  const run = pct => proposeWeek({ ...base, judgement: [{ day: d, channel: 'all', pct, reason: 'Market crowds', cause }] }, '2026-12-14').days[d]

  const up = run(15)
  const step = up.steps.find(s => s.key === 'judgement')
  assert.equal(up.steps[up.steps.length - 1].key, 'judgement')
  assert.equal(step.label, "Pepper's judgement")
  assert.equal(up.before_judgement, plain.figure, 'the figure the other steps make')
  assert.equal(up.before_bias, plain.before_bias, 'judgement stays out of before_bias')
  assert.equal(up.figure, up.before_judgement + step.pence)
  assert.equal(up.steps.reduce((a, s) => a + s.pence, 0), up.figure)
  assert.equal(Object.values(up.channels).reduce((a, b) => a + b, 0), up.figure)
  assert.equal(Object.values(up.channels_before_judgement).reduce((a, b) => a + b, 0), up.before_judgement)
  // 15% of the running total, less the bookings step's pounds.
  const raw = plain.figure * 0.15
  assert.ok(Math.abs(up.judgement[0].pence - (raw - up.judgement[0].less_bookings)) <= 10, 'of the unrounded running total')
  assert.ok(Math.abs(up.judgement[0].less_bookings - bk.pence) <= 100, 'reduced by the bookings step')
  assert.ok(Math.abs(step.pence - (raw - bk.pence)) <= 200)
  assert.match(step.words, /^\+15%: Market crowds \(Christmas market \(Local info\)\), less the £\d+ the bookings already add$/)
  // Smaller than the bookings step: reduced to 0, never below.
  const small = run(1)
  assert.equal(small.judgement[0].pence, 0)
  assert.equal(small.figure, small.before_judgement)
  // The other way from the bookings: not reduced.
  const down = run(-10)
  assert.equal(down.judgement[0].less_bookings, 0)
  assert.ok(Math.abs(down.figure - down.before_judgement - Math.round(-plain.figure * 0.1 / 100) * 100) <= 100)
  // A channel named: only that channel moves, by the pct of the day's figure
  // (the same meaning as on the whole day: 20% of the day, put on online).
  const online = proposeWeek({ ...base, judgement: [{ day: d, channel: 'online', pct: 20, reason: 'App promotion', cause: { kind: 'data' } }] }, '2026-12-14').days[d]
  assert.equal(online.judgement[0].less_bookings, 0, "only the whole day's or the till's adjustments meet the bookings")
  assert.ok(Math.abs(online.judgement[0].pence - plain.figure * 0.2) <= 10, '20% of the day')
  assert.ok(Math.abs(online.channels.online - (plain.channels.online + plain.figure * 0.2)) <= 200)
  assert.ok(Math.abs(online.channels.till - plain.channels.till) <= 100)
  // The week's steps carry the judgement line; another day has none.
  assert.ok(proposeWeek({ ...base, judgement: [{ day: d, channel: 'all', pct: 15, reason: 'x', cause }] }, '2026-12-14').week.steps.some(s => s.key === 'judgement'))
  assert.equal(up.judgement.length, 1)
  assert.equal(proposeWeek({ ...base, judgement: [{ day: d, channel: 'all', pct: 15, reason: 'x', cause }] }, '2026-12-14').days['2026-12-18'].judgement, null)
})

// ── 6.1: the manager's figures against Pepper's (F5) ────────

test("compareForecasts: a day to talk about at 10% and £50 from Pepper's, or the manager's habit again", () => {
  const days = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-19']
  const got = compareForecasts({
    days,
    manager: { '2026-12-14': 110000, '2026-12-15': 44000, '2026-12-16': 90000, '2026-12-19': 220000 },
    pepper: { '2026-12-14': 100000, '2026-12-15': 40000, '2026-12-16': 100000, '2026-12-19': 205000 },
    lastYear: { '2026-12-14': 95000 },
    usual: { '2026-12-14': 98000 },
    habits: { 5: 0.12 }, // Saturdays 12% high
  })
  const by = Object.fromEntries(got.days.map(r => [r.day, r]))
  assert.deepEqual(got.talk, ['2026-12-14', '2026-12-16', '2026-12-19'])
  assert.deepEqual(by['2026-12-14'].vs_pepper, { pence: 10000, pct: 0.1 })
  assert.equal(by['2026-12-14'].why[0], "£100 (10%) over Pepper's £1,000")
  assert.equal(by['2026-12-14'].vs_last_year.pence, 15000)
  assert.equal(by['2026-12-14'].vs_usual.pence, 12000)
  assert.equal(by['2026-12-15'].talk, false, '10% off but only £40')
  assert.equal(by['2026-12-16'].why[0], "£100 (10%) under Pepper's £1,000")
  assert.deepEqual(by['2026-12-19'].why, ["your Saturdays have run 12% high over 8 weeks, and this one is over Pepper's again"], '7% over, the habit again')
  // A weekly figure has no weekday habit; a day with no figure of the manager's is not talked about.
  const week = compareForecasts({ days: ['2026-12-14'], manager: { '2026-12-14': 700000 }, pepper: { '2026-12-14': 600000 }, habits: { 0: 0.3 }, span: 'week' })
  assert.equal(week.days[0].habit, null)
  assert.deepEqual(week.talk, ['2026-12-14'])
  assert.deepEqual(compareForecasts({ days: ['2026-12-14'], pepper: { '2026-12-14': 1 } }).talk, [])
})

test("pepperDayFigure: the day's own figure only for every channel the run split it into, else the visible channels added up", () => {
  const x = {
    figure: 10000, channels: { till: 7000, online: 3000 },
    before_judgement: 9000, channels_before_judgement: { till: 6000, online: 3000 },
  }
  // Every channel, the run's channels a subset of the visible: the figure.
  assert.equal(pepperDayFigure(x, ['till', 'kiosk', 'online'], { every: true }), 10000)
  // Not every channel: the visible channels added up.
  assert.equal(pepperDayFigure(x, ['online'], { every: false }), 3000)
  assert.equal(pepperDayFigure(x, ['kiosk'], { every: false }), 0)
  // A run made while Delivery apps were on holds delivery: someone who sees
  // every channel the venue has now (till and online) gets till plus online.
  const delivery = { ...x, figure: 12000, channels: { till: 7000, online: 3000, delivery: 2000 } }
  assert.equal(pepperDayFigure(delivery, ['till', 'online'], { every: true }), 10000)
  assert.equal(pepperDayFigure(delivery, ['till', 'online', 'delivery'], { every: true }), 12000)
  // Before judgement: before_judgement and channels_before_judgement.
  assert.equal(pepperDayFigure(x, ['till', 'online'], { every: true, before: true }), 9000)
  assert.equal(pepperDayFigure(x, ['till'], { every: false, before: true }), 6000)
  // A day without judgement keeps its figure and channels before it.
  assert.equal(pepperDayFigure({ figure: 500, channels: { till: 500 } }, ['till'], { every: true, before: true }), 500)
  assert.equal(pepperDayFigure({ figure: 500, channels: { till: 500 } }, ['till'], { every: false, before: true }), 500)
  // A closed day: 0 either way.
  assert.equal(pepperDayFigure({ figure: 0, channels: {}, closed: true }, ['online'], { every: false }), 0)
  // None.
  assert.equal(pepperDayFigure(null, ['till'], { every: true }), null)
  assert.equal(pepperDayFigure({ figure: null, channels: {} }, ['till'], { every: true }), null)
})
