// Pepper's proposal, the numbers (forecast step F3; docs/FORECAST.md 5.3 to
// 5.8, shared/salesForecast.js). Each statistic is checked on synthetic
// daily rows with an effect planted in them, recovered within a stated
// tolerance, and on noise alone finding nothing. No clock: every test gives
// its own today and now.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  holidaysFor, holidaysOn, easterSunday, lastYearMatch, lastYearDay, weatherClass, usualOf, splitLargest,
  makeHistory, screenDays, ordinaryBase, bookingsEffect, bookedShare, weatherEffects, proposeDay, proposeWeek,
  proposeWeeks, weekTotals, QUALITY_WORDS, WEATHER_MIN_DAYS,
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
