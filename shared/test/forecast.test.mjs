// shared/forecast.js (inventory phase 9a, docs/INVENTORY.md 9): the forecast
// from the same weekdays over four weeks, scaled by covers booked against the
// usual by the same point; the fallback to an average day and to the par;
// the suggested order to the delivery after next with the buffer, on hand
// and on order taken off, rounded to packs, the minimum and the steps. Every
// date is pinned: 1 Dec 2026 is a Tuesday.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  historyDays, deliveryAfter, windowDays, bookedCovers, coversFactor, weekdayUsage, hasHistory, forecastDay, forecastUsage,
  suggestedOrder, bufferPct, bufferProblem, quantityWords, BUFFER_PCT_DEFAULT, FORECAST_WEEKS, SUGGEST_BASES,
  usageAtSales, salesOutlook, otherUse, arrivingBefore, dayWeight, suggestionPacks, waitSuggestions, unwaitSuggestion, putBackQuantities,
} from '../forecast.js'
import { addDays, weekdayOf, fitQty } from '../procurement.js'

const TODAY = '2026-12-01'
const marked = historyDays(TODAY)
// Chicken in grams: Tuesdays 6 kg and 6.4 kg in turn, Wednesdays 4.1 kg, every other day 3 kg.
const usage = Object.fromEntries(marked.map((d, i) => {
  const wd = weekdayOf(d)
  return [d, wd === 2 ? (i % 14 < 7 ? 6000 : 6400) : wd === 3 ? 4100 : 3000]
}))
const chicken = { marked, usage }
const caseOf5 = { id: 'q1', pack_name: 'Case', pack_count: 1, pack_qty: 5, pack_unit: 'kg', pack_base_qty: 5000, min_qty: 0, order_multiple: 0 }

test('the forecast looks back over four weeks of trading days before today', () => {
  assert.equal(FORECAST_WEEKS, 4)
  assert.equal(marked.length, 28)
  assert.equal(marked[0], '2026-11-03')
  assert.equal(marked[27], '2026-11-30')
  assert.ok(!marked.includes(TODAY), 'today is not history: it is still being traded')
  assert.equal(weekdayOf(TODAY), 2, '1 Dec 2026 is a Tuesday')
})

test('an item uses on a weekday the average of the same weekdays worked out', () => {
  const tue = weekdayUsage(chicken, 2)
  assert.deepEqual(tue, { qty: 6200, days: 4, how: 'weekday' })
  assert.equal(weekdayUsage(chicken, 3).qty, 4100)
  // A day worked out with nothing taken off the item counts as none.
  const someTuesdaysNone = { marked, usage: { ...usage, '2026-11-10': 0, '2026-11-17': 0 } }
  assert.equal(weekdayUsage(someTuesdaysNone, 2).qty, 3100, '(6000 + 0 + 0 + 6400) / 4')
  // A weekday never worked out takes the average of the days that were.
  const mondaysOnly = { marked: marked.filter(d => weekdayOf(d) === 1), usage }
  const w = weekdayUsage(mondaysOnly, 2)
  assert.equal(w.how, 'average_day')
  assert.equal(w.qty, 3000)
  assert.equal(weekdayUsage({ marked: [], usage: {} }, 2), null, 'nothing worked out: no figure at all')
})

test('covers booked scale the day: more, fewer, as usual, held between half and twice, none for few bookings', () => {
  const more = coversFactor({ booked: 47.2, usual: 40 })
  assert.equal(more.pct, 18)
  assert.equal(more.factor, 1.18)
  assert.equal(more.words, '18% more covers booked')
  assert.equal(coversFactor({ booked: 34, usual: 40 }).words, '15% fewer covers booked')
  assert.equal(coversFactor({ booked: 40, usual: 40 }).words, 'as many covers booked as usual')
  const low = coversFactor({ booked: 10, usual: 40 })
  assert.equal(low.factor, 0.5)
  assert.ok(low.held)
  assert.match(low.words, /75% fewer covers booked \(counted as half the usual at least\)/)
  assert.equal(coversFactor({ booked: 200, usual: 40 }).factor, 2)
  // A venue that takes few bookings, or none, isn't scaled.
  assert.deepEqual(coversFactor({ booked: 12, usual: 2 }), { factor: 1, pct: null, scaled: false, held: false, words: null })
  assert.equal(coversFactor({ booked: 0, usual: null }).factor, 1)
  assert.equal(coversFactor().factor, 1)
})

test('covers are compared by the same point: booked so far against what had been booked as far ahead', () => {
  const now = '2026-12-01T12:00:00Z'
  const b = (day, covers, created) => ({ day, covers, created_at: created })
  const bookings = [
    // Tuesday 8 Dec, a week off: 47 covers booked so far.
    b('2026-12-08', 40, '2026-11-25T10:00:00Z'), b('2026-12-08', 7, '2026-12-01T09:00:00Z'),
    // The four Tuesdays before it: what had been booked a week before each.
    b('2026-12-01', 30, '2026-11-20T10:00:00Z'), b('2026-12-01', 25, '2026-11-30T10:00:00Z'),   // the second came later
    b('2026-11-24', 44, '2026-11-10T10:00:00Z'),
    b('2026-11-17', 42, '2026-11-01T10:00:00Z'), b('2026-11-17', 8, '2026-11-16T10:00:00Z'),    // the 8 came later
    b('2026-11-10', 44, '2026-11-02T10:00:00Z'),
  ]
  const c = bookedCovers(bookings, { days: ['2026-12-08', '2026-12-09'], now })
  assert.deepEqual(c.get('2026-12-08'), { booked: 47, usual: 40 }, '(30 + 44 + 42 + 44) / 4')
  assert.equal(coversFactor(c.get('2026-12-08')).words, '18% more covers booked')
  assert.deepEqual(c.get('2026-12-09'), { booked: 0, usual: null }, 'no Wednesdays were booked: nothing to compare')
})

test('covers: only the weeks the venue was already taking bookings count towards the usual', () => {
  const now = '2026-12-01T12:00:00Z'
  const b = (day, covers, created) => ({ day, covers, created_at: created })
  // A venue that started taking bookings on 16 Nov: 40 covers booked a week ahead on each of the two Tuesdays since.
  const two = [
    b('2026-12-08', 40, '2026-11-30T10:00:00Z'),
    b('2026-12-01', 40, '2026-11-20T10:00:00Z'),
    b('2026-11-24', 40, '2026-11-16T09:00:00Z'),
  ]
  const c = bookedCovers(two, { days: ['2026-12-08'], now })
  assert.deepEqual(c.get('2026-12-08'), { booked: 40, usual: 40 }, '(40 + 40) / 2: the two weeks before it started say nothing')
  assert.equal(coversFactor(c.get('2026-12-08')).factor, 1, 'on pace: not scaled up')
  assert.equal(coversFactor(c.get('2026-12-08')).words, 'as many covers booked as usual')
  // Told it started earlier (its first booking was for some other day): those weeks booked nothing that far ahead, and count.
  assert.equal(bookedCovers(two, { days: ['2026-12-08'], now, since: '2026-11-01T00:00:00Z' }).get('2026-12-08').usual, 20, '(40 + 40 + 0 + 0) / 4')
  // One week in: that week alone.
  const one = [b('2026-12-08', 50, '2026-11-30T10:00:00Z'), b('2026-12-01', 40, '2026-11-23T10:00:00Z')]
  assert.deepEqual(bookedCovers(one, { days: ['2026-12-08'], now }).get('2026-12-08'), { booked: 50, usual: 40 })
  // Taking bookings for less than a week: nothing to compare with yet, so no scaling.
  const fresh = [b('2026-12-08', 40, '2026-11-30T10:00:00Z')]
  assert.deepEqual(bookedCovers(fresh, { days: ['2026-12-08'], now }).get('2026-12-08'), { booked: 40, usual: null })
  assert.equal(coversFactor({ booked: 40, usual: null }).factor, 1)
})

test('covers: compareDays gives other past days, each read at now less its own gap (a year back for a holiday)', () => {
  const now = '2026-12-01T12:00:00Z'
  const b = (day, covers, created) => ({ day, covers, created_at: created })
  // Friday 25 Dec 2026, 24 days off: 33 covers booked so far. Last year's Friday 26 Dec 2025 (364 days back) had 30
  // booked by 2 Dec 2025 (now less 364 days); the 20 booked later never count, cancelled or not is the caller's choice.
  const xmas = [
    b('2026-12-25', 33, '2026-11-15T10:00:00Z'),
    b('2025-12-26', 30, '2025-11-20T10:00:00Z'), b('2025-12-26', 20, '2025-12-10T10:00:00Z'),
  ]
  const yearBack = day => [addDays(day, -364)]
  assert.deepEqual(bookedCovers(xmas, { days: ['2026-12-25'], now, compareDays: yearBack }).get('2026-12-25'), { booked: 33, usual: 30 })
  // The default compares with the four Fridays before, which had no bookings: nothing to compare with.
  assert.deepEqual(bookedCovers(xmas, { days: ['2026-12-25'], now }).get('2026-12-25'), { booked: 33, usual: null })
  // A venue that started taking bookings after that point last year: the year-back day says nothing.
  assert.equal(bookedCovers(xmas, { days: ['2026-12-25'], now, compareDays: yearBack, since: '2026-01-01T00:00:00Z' }).get('2026-12-25').usual, null)
  // Two compare days with different gaps average as the weeks do: 30 by 2 Dec 2025, and 10 by 25 Nov 2025 (371 days back).
  const two = [...xmas, b('2025-12-19', 10, '2025-11-01T10:00:00Z'), b('2025-12-19', 5, '2025-11-28T10:00:00Z')]
  const twoBack = day => [addDays(day, -364), addDays(day, -371)]
  assert.deepEqual(bookedCovers(two, { days: ['2026-12-25'], now, compareDays: twoBack }).get('2026-12-25'), { booked: 33, usual: 20 })
  // Given the last four same weekdays, it reads exactly as the default.
  const weeks = day => [1, 2, 3, 4].map(k => addDays(day, -7 * k))
  const tuesdays = [
    b('2026-12-08', 40, '2026-11-25T10:00:00Z'), b('2026-12-01', 30, '2026-11-20T10:00:00Z'), b('2026-12-01', 25, '2026-11-30T10:00:00Z'),
    b('2026-11-24', 44, '2026-11-10T10:00:00Z'), b('2026-11-17', 42, '2026-11-01T10:00:00Z'), b('2026-11-10', 44, '2026-11-02T10:00:00Z'),
  ]
  const days = ['2026-12-08', '2026-12-09']
  assert.deepEqual([...bookedCovers(tuesdays, { days, now, compareDays: weeks })], [...bookedCovers(tuesdays, { days, now })])
})

test("one day's forecast: the weekday's use, scaled, and today's rest after what sales took off so far", () => {
  const d = forecastDay({ history: chicken, day: '2026-12-08', covers: { booked: 47.2, usual: 40 }, unit: 'g' })
  assert.equal(d.qty, 7316, '6.2 kg x 1.18')
  assert.equal(d.rest, 7316)
  assert.equal(d.summary, 'Tuesdays use 6.2 kg; 18% more covers booked')
  assert.equal(d.words, 'Tue 8 Dec: Tuesdays use 6.2 kg; 18% more covers booked: 7.3 kg')
  const today = forecastDay({ history: chicken, day: TODAY, used: 4000, unit: 'g', today: true })
  assert.equal(today.qty, 6200)
  assert.equal(today.rest, 2200)
  assert.equal(today.words, 'Today (Tue 1 Dec): Tuesdays use 6.2 kg: 6.2 kg, 4 kg used so far, 2.2 kg left')
  assert.equal(forecastDay({ history: chicken, day: TODAY, used: 9000, unit: 'g' }).rest, 0, 'more used than forecast: none left, never below')
})

test('the forecast over a window adds the days up; an item sales never used has no history', () => {
  const days = windowDays(TODAY, '2026-12-04')
  assert.deepEqual(days, ['2026-12-01', '2026-12-02', '2026-12-03'])
  const f = forecastUsage({ history: chicken, unit: 'g', todayDay: TODAY, days: days.map(d => ({ day: d, used: d === TODAY ? 1200 : null })) })
  assert.ok(f.has_history)
  assert.equal(f.total, 5000 + 4100 + 3000, "today's 6.2 kg less 1.2 kg used, then Wednesday's and Thursday's")
  assert.equal(f.days.length, 3)
  assert.equal(f.summary, 'Wednesdays use 4.1 kg', 'the summary names the first whole day')
  const none = forecastUsage({ history: { marked, usage: {} }, days: [{ day: TODAY }], unit: 'g' })
  assert.equal(none.has_history, false)
  assert.equal(none.total, null)
  assert.ok(!hasHistory({ marked: [], usage: { [TODAY]: 5 } }), 'a day the job never worked out is no history')
})

test('the suggested order: forecast and buffer, less on hand and on order, in whole packs to the minimum and steps', () => {
  const forecast = forecastUsage({ history: chicken, unit: 'g', days: [{ day: '2026-12-08' }, { day: '2026-12-09' }, { day: '2026-12-10' }] })
  assert.equal(forecast.total, 6200 + 4100 + 3000)
  const s = suggestedOrder({ forecast, stock: { on_hand: 5000, on_order: 2000 }, quote: caseOf5, buffer_pct: 10, unit: 'g', after: '2026-12-11' })
  assert.equal(s.basis, 'forecast')
  assert.equal(s.buffer_base, 1330)
  assert.equal(s.target_base, 14630)
  assert.equal(s.need_base, 7630)
  assert.equal(s.qty, 2, '7.63 kg is 1.53 cases: 2')
  assert.equal(s.suggested_base, 10000)
  assert.equal(s.raised, null)
  assert.match(s.summary, /^Sales should use 13.3 kg by Fri 11 Dec: 7.6 kg needed, 2 x Case · 5 kg$/)
  assert.ok(s.words.some(w => w === 'Plus a 10% buffer: 1.3 kg, 14.6 kg in all.'))
  assert.ok(s.words.some(w => w === 'On its way 2 kg (orders and transfers in), arriving before then.'))
  // Up to the minimum, and in steps: the same rounding as Fill to par (fitQty()).
  const min = suggestedOrder({ forecast, stock: { on_hand: 5000, on_order: 2000 }, quote: { ...caseOf5, min_qty: 3 }, unit: 'g' })
  assert.equal(min.qty, 3)
  assert.deepEqual(min.raised, { kind: 'min', value: 3 })
  assert.ok(min.words.at(-1).endsWith(', the minimum of 3.'))
  const steps = suggestedOrder({ forecast, stock: { on_hand: 5000, on_order: 2000 }, quote: { ...caseOf5, order_multiple: 4 }, unit: 'g' })
  assert.equal(steps.qty, 4)
  assert.deepEqual(steps.raised, { kind: 'step', value: 4 })
  assert.equal(steps.qty, fitQty(2, { ...caseOf5, order_multiple: 4 }))
  // Enough on hand and on order: nothing.
  const enough = suggestedOrder({ forecast, stock: { on_hand: 20000, on_order: 0 }, quote: caseOf5, unit: 'g' })
  assert.equal(enough.qty, 0)
  assert.match(enough.summary, /what is here and on its way covers it$/)
  // Never counted: nothing on hand is taken off, and it says so.
  const uncounted = suggestedOrder({ forecast, stock: { on_hand: null, on_order: 0 }, quote: caseOf5, buffer_pct: 0, unit: 'g' })
  assert.equal(uncounted.qty, 3, '13.3 kg with no buffer: 3 cases')
  assert.ok(uncounted.words.includes('Never counted here: nothing on hand is taken off.'))
  // Below zero on hand (a missed delivery) counts as none, as up to par does.
  assert.equal(suggestedOrder({ forecast, stock: { on_hand: -3000 }, quote: caseOf5, buffer_pct: 0, unit: 'g' }).qty, 3)
})

test('no sales history falls back to the par; no par either: nothing is suggested', () => {
  const forecast = forecastUsage({ history: { marked, usage: {} }, days: [{ day: TODAY }], unit: 'g' })
  const par = suggestedOrder({ forecast, par_base: 12000, stock: { on_hand: 3000, on_order: 0 }, quote: caseOf5, unit: 'g' })
  assert.equal(par.basis, 'par')
  assert.equal(par.target_base, 12000)
  assert.equal(par.buffer_base, 0, 'the par is the target: no buffer on top')
  assert.equal(par.qty, 2, '9 kg short of par: 2 cases')
  assert.match(par.summary, /^Up to the usual 12 kg \(no sales use in 4 weeks\): 9 kg needed, 2 x Case · 5 kg$/)
  const none = suggestedOrder({ forecast, par_base: null, stock: { on_hand: 3000 }, quote: caseOf5, unit: 'g' })
  assert.equal(none.basis, 'none')
  assert.equal(none.qty, null)
  assert.ok(SUGGEST_BASES[none.basis])
})

test('the delivery after next is the supplier\'s next delivery day after it; any day when it lists none', () => {
  // Delivers Tuesdays and Fridays: after Friday 4 Dec comes Tuesday 8 Dec.
  assert.equal(deliveryAfter({ delivery_days: [2, 5] }, '2026-12-04'), '2026-12-08')
  assert.equal(deliveryAfter({ delivery_days: [2, 5] }, '2026-12-08'), '2026-12-11')
  assert.equal(deliveryAfter({ delivery_days: [] }, '2026-12-04'), '2026-12-05')
  assert.equal(deliveryAfter({}, null), null)
  assert.deepEqual(windowDays(TODAY, TODAY), [TODAY], 'at least today')
  assert.equal(windowDays(TODAY, addDays(TODAY, 300)).length, 62, 'held to two months')
})

test('the buffer, and quantities in words', () => {
  assert.equal(BUFFER_PCT_DEFAULT, 10)
  assert.equal(bufferPct(null), 10)
  assert.equal(bufferPct(0), 0)
  assert.equal(bufferPct(25), 25)
  assert.equal(bufferPct(500), 10)
  assert.equal(bufferProblem(15), null)
  assert.match(bufferProblem(-1), /0 to 200/)
  assert.match(bufferProblem('x'), /percentage/)
  assert.equal(quantityWords(6234, 'g'), '6.2 kg')
  assert.equal(quantityWords(350, 'g'), '350 g')
  assert.equal(quantityWords(1500, 'ml'), '1.5 l')
  assert.equal(quantityWords(2.25, 'each'), '2.3 each')
})

test('a suggestion keeps its amount on another pack or supplier: Use and OK never order its count of the old pack', () => {
  const bag5 = { id: 'bag5', pack_base_qty: 5000, min_qty: 0, order_multiple: 0 }
  const sack10 = { id: 'sack10', pack_base_qty: 10000, min_qty: 0, order_multiple: 0 }
  const s = { qty: 4, quote_id: 'bag5', base: 20000 }
  assert.equal(suggestionPacks(s, bag5, [bag5, sack10]), 4, 'on the price it was worked out on: as it is')
  assert.equal(suggestionPacks(s, sack10, [bag5, sack10]), 2, '4 x 5 kg is 2 x 10 kg, never 4 x 10 kg')
  assert.equal(suggestionPacks(s, sack10, [sack10]), 2, 'its price gone from the line: from the amount suggested')
  assert.equal(suggestionPacks({ qty: 3, quote_id: 'bag5', base: 15000 }, sack10, [bag5, sack10]), 2, '15 kg in 10 kg sacks: 2, whole packs')
  assert.equal(suggestionPacks({ ...s, qty: 4 }, { ...sack10, min_qty: 3 }, [bag5]), 3, 'up to the new price\'s minimum')
  assert.equal(suggestionPacks({ qty: 0, quote_id: 'bag5', base: 0 }, sack10, [bag5]), 0)
  assert.equal(suggestionPacks({ qty: 4, quote_id: 'bag5' }, sack10, []), null, 'nothing to go by: not said')
  assert.equal(suggestionPacks({ qty: null }, sack10), null)
  assert.equal(suggestionPacks({ qty: 4 }, sack10), 4, 'no price kept with it (an older suggestion): as it is')
})

test('waiting suggestions: Put back brings back what the server has, after OK, a change or a second Suggest', () => {
  // The line is saved at 2; Suggest proposes 5; OK saves it.
  let w = waitSuggestions({}, { X: { qty: 5, current: 2 } })
  assert.deepEqual(w, { X: { qty: 5, before: 2 } })
  w = unwaitSuggestion(w, 'X')
  assert.deepEqual(w, {}, 'OK takes the line off, and what it had before with it')
  // The person types 6 (saved); Suggest proposes 5 again: Put back is 6, the server's, never the 2 of before.
  w = waitSuggestions(w, { X: { qty: 5, current: 6 } })
  assert.deepEqual(putBackQuantities(w), { X: 6 })
  // Suggest twice before OK: the line keeps what it had before the first (5 was never saved).
  const twice = waitSuggestions(waitSuggestions({}, { Y: { qty: 5, current: 0 } }), { Y: { qty: 7, current: 5 }, Z: { qty: 1, current: 3 } })
  assert.deepEqual(twice, { Y: { qty: 7, before: 0 }, Z: { qty: 1, before: 3 } })
  assert.deepEqual(putBackQuantities(twice), { Y: 0, Z: 3 })
  assert.equal(unwaitSuggestion(twice, 'nope'), twice, 'a line not waiting: unchanged')
  assert.deepEqual(putBackQuantities({}), {})
})

// ── The sales forecast, closed days, waste and transfers out (23 Dec 2026, inventory.forecast-better) ──

// Tuesdays before 1 Dec 2026: 24, 17, 10, 3 Nov, the latest counting 4, then 3, 2, 1.
const TUES = ['2026-11-24', '2026-11-17', '2026-11-10', '2026-11-03']
const each = v => Object.fromEntries(TUES.map(d => [d, v]))

test('later weeks count for more, and without a today every week the same', () => {
  assert.deepEqual(TUES.map(d => dayWeight(d, TODAY)), [4, 3, 2, 1])
  assert.equal(dayWeight('2026-11-30', TODAY), 4)
  const growing = { marked: TUES, usage: { [TUES[0]]: 400, [TUES[1]]: 300, [TUES[2]]: 200, [TUES[3]]: 100 } }
  assert.equal(weekdayUsage(growing, 2).qty, 250)
  assert.equal(weekdayUsage({ ...growing, today: TODAY }, 2).qty, 300, '(4 x 400 + 3 x 300 + 2 x 200 + 100) / 10')
})

test('use at the sales forecast: bookings move the till\'s part only, each channel at its own rate', () => {
  // 6 kg on the till for £1,000 and 4 kg online for £500 each Tuesday.
  const history = { marked: TUES, today: TODAY, usage: each(10000), channels: each({ till: 6000, online: 4000 }), sales: each({ till: 100000, online: 50000 }) }
  // The till 50% up on bookings, online as usual: 9 kg + 4 kg.
  const o = { figure: 200000, quality: 'full', channels: { till: 150000, online: 50000 }, steps: [{ key: 'base', pence: 150000 }, { key: 'bookings', pence: 50000 }, { key: 'weather', pence: 0 }] }
  const u = usageAtSales(history, '2026-12-08', o)
  assert.deepEqual([u.qty, u.factor, u.pct, u.held], [13000, 1.3, 30, false])
  const d = forecastDay({ history, day: '2026-12-08', sales: o, covers: { booked: 80, usual: 40 }, unit: 'g' })
  assert.equal(d.qty, 13000, 'the covers are in the sales forecast already: never twice')
  assert.deepEqual([d.from, d.covers_pct, d.sales_pct], ['sales', null, 30])
  assert.equal(d.summary, 'Tuesdays use 10 kg; sales forecast 30% above recent Tuesdays (bookings)')
  assert.equal(salesOutlook(history, '2026-12-08', o).words, 'sales forecast 33% above recent Tuesdays (bookings)')
  assert.doesNotMatch(JSON.stringify([d, salesOutlook(history, '2026-12-08', o)]), /£|200000|150000/, 'never the takings')
  // A channel with use and no takings of its own keeps its average; use no channel names follows the day.
  const loose = usageAtSales({ ...history, sales: each({ till: 100000 }) }, '2026-12-08', o)
  assert.equal(loose.qty, 9000 + 4000)
  assert.equal(usageAtSales({ ...history, channels: {} }, '2026-12-08', { ...o, figure: 300000 }).qty, 20000)
  // A holiday names itself; a wild figure is held.
  const wild = forecastDay({ history, day: '2026-12-08', sales: { ...o, holiday: { name: 'Boxing Day' }, channels: { till: 900000, online: 450000 }, figure: 1350000 }, unit: 'g' })
  assert.equal(wild.qty, 30000)
  assert.match(wild.words, /800% above recent Tuesdays \(Boxing Day, bookings\); three times the usual is the most we count/)
})

test('no figure, or a rough one: the covers as before; a closed day uses nothing', () => {
  const history = { marked: TUES, today: TODAY, usage: each(10000), channels: each({ till: 10000 }), sales: each({ till: 100000 }) }
  for (const sales of [null, { figure: null, quality: 'none' }, { figure: 300000, channels: { till: 300000 }, quality: 'rough' }]) {
    const d = forecastDay({ history, day: '2026-12-08', sales, covers: { booked: 60, usual: 40 }, unit: 'g' })
    assert.deepEqual([d.qty, d.from], [15000, 'covers'])
  }
  const shut = forecastDay({ history, day: '2026-12-08', sales: { closed: true }, covers: { booked: 60, usual: 40 }, unit: 'g' })
  assert.deepEqual([shut.qty, shut.rest, shut.from, shut.words], [0, 0, 'closed', 'Tue 8 Dec: closed'])
  const f = forecastUsage({ history, unit: 'g', todayDay: TODAY, other: { per_day: 500 }, days: [{ day: TODAY, used: 0 }, { day: '2026-12-02', sales: { closed: true } }, { day: '2026-12-08' }] })
  assert.deepEqual([f.total, f.other], [20000, 1000], 'waste over the two open days')
  assert.match(f.words.at(-1), /Waste and transfers out: usually 500 g a day, 1 kg over 2 open days/)
  const s = suggestedOrder({ forecast: f, stock: { on_hand: 1000, on_order: 2000, later: 5000 }, quote: { pack_base_qty: 1000, pack_count: 1, pack_qty: 1, pack_unit: 'kg' }, buffer_pct: 10, unit: 'g' })
  assert.deepEqual([s.forecast_base, s.other_base, s.buffer_base, s.need_base], [20000, 1000, 2100, 20100])
  assert.ok(s.words.includes('Another 5 kg is on order for later: not counted.'))
})

test('waste and transfers out: the middle of the weeks an open day, one bad week left out, closed weeks no weeks', () => {
  const history = { marked, today: TODAY }
  const m = (day, kind, qty_base) => ({ day, kind, qty_base })
  const weekly = [m('2026-11-28', 'waste', -700), m('2026-11-20', 'transfer_out', -700), m('2026-11-12', 'waste', -700), m('2026-11-05', 'waste', -700)]
  assert.deepEqual(otherUse(weekly, history), { per_day: 100, weeks: 4 })
  assert.equal(otherUse([...weekly, m('2026-11-20', 'waste', -50000)], history).per_day, 100, 'the freezer that died doesn\'t order more')
  assert.equal(otherUse([m('2026-11-20', 'waste', -50000)], history).per_day, 0)
  assert.equal(otherUse([...weekly, m('2026-11-28', 'adjustment', -9000)], history).per_day, 100, 'other moves aren\'t use')
  // Open two weeks only, five days each.
  const open = marked.filter(d => d >= '2026-11-17' && ![0, 1].includes(weekdayOf(d)))
  assert.deepEqual(otherUse(weekly.slice(0, 2), { marked: open, today: TODAY }), { per_day: 140, weeks: 2 })
  assert.equal(otherUse(weekly.slice(0, 1), { marked: marked.slice(-7), today: TODAY }).per_day, 0, 'one week is too little to say')
  // Eight days worked out, a kilo a day: the week with one of them says nothing.
  const eight = marked.slice(-8)
  assert.equal(otherUse(marked.map(d => m(d, 'waste', -1000)), { marked: eight, today: TODAY }).per_day, 0)
  assert.equal(otherUse(marked.map(d => m(d, 'waste', -1000)), { marked: marked.slice(-10), today: TODAY }).per_day, 1000)
})

test('what is on its way: in time before the delivery after next, a transfer always, the rest later', () => {
  const incoming = [{ day: '2026-11-30', qty: 1 }, { day: '2026-12-03', qty: 2 }, { day: '2026-12-04', qty: 4 }, { day: null, qty: 8 }]
  assert.deepEqual(arrivingBefore(incoming, '2026-12-04'), { in_time: 11, later: 4 })
  assert.deepEqual(arrivingBefore(incoming, null), { in_time: 15, later: 0 })
  assert.deepEqual(arrivingBefore(undefined, '2026-12-04'), { in_time: 0, later: 0 })
})
