// How long food keeps and a container's dates (shared/foodKeeps.js): a made
// batch by its recipe, any other state by its own row and never a guess; ready
// after a wait; to the end of the venue's day, past midnight too; never later
// than the pack or what it was made from; a person's own use-by sooner only;
// how a container stands; and the label that says it (shared/foodLabels.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { datesOf, goodUntil, keepFor, keepProblem, keepWords, packEnd, readyState, soonerProblem, spanParts, spanWords, KEEP_STATES } from '../foodKeeps.js'
import { labelOps, readyLabel } from '../foodLabels.js'
import { toText } from '../pos/tickets.js'

const H = 60, D = 1440
const thaw = { state: 'thawed', item_id: 'thighs', recipe_id: null, ready_after_mins: 24 * H, keeps_mins: 48 * H, counted_from: 'ready', end_of_day: false, top_up: 'never' }
const iso = d => d?.toISOString().slice(0, 16)
const says = d => d.missing.map(m => m.text).join('; ')
const OUT = '2026-12-31T15:02:00Z'
const dates = (keep, more = {}) => datesOf({ keep, started_at: OUT, now: '2026-12-31T15:05:00Z', name: 'Chicken thighs', state: keep?.state || 'thawed', ...more })

test('a made batch keeps for what its recipe says, anything else for its own figure, and nobody guesses', () => {
  const sauce = { kind: 'recipe', id: 'sauce', shelf_life_hours: 72 }
  assert.equal(keepFor(sauce, 'made', []).keeps_mins, 72 * H)
  assert.equal(keepFor(sauce, 'opened', [thaw]), null)
  assert.equal(keepFor({ kind: 'recipe', id: 'sauce', shelf_life_hours: null }, 'made', []), null)
  assert.equal(keepFor({ kind: 'item', id: 'thighs' }, 'thawed', [thaw]), thaw)
  assert.equal(keepFor({ kind: 'item', id: 'thighs' }, 'made', [thaw]), null)
  assert.equal(keepFor({ kind: 'recipe', id: 'thighs' }, 'thawed', [thaw]), null, 'an item\'s figure is never a recipe\'s')
  const d = dates(null)
  assert.equal(d.use_by, null); assert.equal(d.bad, false)
  assert.equal(says(d), 'How long Chicken thighs keeps once thawed isn\'t known')
})

test('taken out on Thursday at 15:02: ready Friday 15:02, use by Sunday 15:02', () => {
  const d = dates(thaw)
  assert.equal(iso(d.ready_at), '2027-01-01T15:02'); assert.equal(iso(d.use_by), '2027-01-03T15:02')
  assert.equal(d.from, 'keeps'); assert.deepEqual(d.missing, [])
  assert.equal(iso(dates({ ...thaw, counted_from: 'start' }).use_by), '2027-01-02T15:02')
})

test('to the end of a day is the venue\'s day: after midnight still the evening before', () => {
  const day = { state: 'out', ready_after_mins: 0, keeps_mins: 0, counted_from: 'start', end_of_day: true }
  const at = (started_at, keep = day) => iso(datesOf({ keep, started_at, now: started_at, state: 'out', day_starts_at: '04:00:00' }).use_by)
  assert.equal(at('2027-01-01T11:00:00Z'), '2027-01-01T23:59')
  assert.equal(at('2027-01-02T00:30:00Z'), '2027-01-02T04:00', 'put out after midnight on Friday night: it goes when Friday\'s day ends')
  assert.equal(at('2027-01-02T00:30:00Z', { ...day, keeps_mins: D }), '2027-01-02T23:59')
  assert.equal(at('2027-06-01T11:00:00Z', { ...day, keeps_mins: 2 * D }), '2027-06-03T22:59', 'summer time')
  assert.equal(iso(packEnd('2027-06-03', 'Europe/London')), '2027-06-03T22:59')
})

test('never good for longer than the pack or what it was made from', () => {
  const pack = { at: '2027-01-02T23:59:00Z', from: 'pack', what: 'the date on the pack' }
  const source = { at: '2027-01-02T10:00:00Z', from: 'source', what: 'the Chicken thighs it was made from' }
  const d = dates(thaw, { caps: [pack, null, source] })
  assert.equal(iso(d.use_by), '2027-01-02T10:00'); assert.equal(d.from, 'source')
  assert.equal(dates(thaw, { caps: [{ ...pack, at: '2027-03-01T23:59:00Z' }] }).from, 'keeps', 'a later one changes nothing')
  const early = dates(thaw, { caps: [{ ...pack, at: '2027-01-01T09:00:00Z' }] })
  assert.equal(early.bad, true); assert.match(says(early), /past its use-by before it is ready/); assert.match(early.missing[0].fix, /longer than the date on the pack/)
  const none = dates(null, { caps: [pack, source] })
  assert.equal(none.use_by, null, 'the pack\'s date is not how long it keeps once thawed')
  assert.equal(iso(none.not_after), '2027-01-02T10:00', 'but it is kept, for what is made from it'); assert.equal(goodUntil(none), none.not_after)
  assert.equal(iso(d.not_after), '2027-01-02T10:00'); assert.equal(dates(thaw).not_after, null)
  const late = dates(null, { caps: [{ ...pack, at: '2026-12-30T23:59:00Z' }] })
  assert.equal(late.bad, true); assert.match(says(late), /use-by has passed/, 'past its pack\'s date is past it, figure or not')
  const undated = dates(thaw, { caps: [{ at: null, from: 'source', what: 'the Chicken thighs it was made from' }] })
  assert.equal(undated.bad, false); assert.equal(iso(undated.use_by), '2027-01-03T15:02'); assert.match(says(undated), /No use-by is known for the Chicken thighs it was made from/)
})

test('a figure that is taken can be logged at any time of day', () => {
  const day = more => ({ state: 'thawed', ready_after_mins: 30, keeps_mins: 0, counted_from: 'start', end_of_day: true, ...more })
  assert.match(keepProblem(day()), /Count how long it keeps from when it is ready/)
  assert.match(keepProblem(day({ ready_after_mins: D, keeps_mins: D })), /before it is ready/)
  for (const keep of [day({ counted_from: 'ready' }), day({ ready_after_mins: 12 * H, keeps_mins: D }), day({ ready_after_mins: D, keeps_mins: D, counted_from: 'ready' }), day({ ready_after_mins: 0 })]) {
    assert.equal(keepProblem(keep), null)
    for (let m = 0; m < D; m += 7) {
      const started_at = new Date(Date.parse('2027-01-01T00:03:00Z') + m * 60_000).toISOString()
      const d = datesOf({ keep, started_at, now: started_at, state: 'thawed', day_starts_at: '04:00' })
      assert.equal(d.bad, false, started_at + ' ' + says(d))
    }
  }
})

test('a person\'s own use-by: sooner, never later, and all there is when nobody has said', () => {
  assert.equal(iso(dates(thaw, { use_by: '2027-01-02T12:00:00Z' }).use_by), '2027-01-02T12:00')
  assert.equal(dates(thaw, { use_by: '2027-01-02T12:00:00Z' }).from, 'typed')
  assert.match(says(dates(thaw, { use_by: '2027-01-04T12:00:00Z' })), /later than it keeps for/)
  assert.equal(dates(thaw, { use_by: '2027-01-04T12:00:00Z' }).bad, true)
  assert.match(says(dates(thaw, { use_by: '2026-12-31T12:00:00Z' })), /before it was thawed/)
  const own = dates(null, { use_by: '2027-01-02T12:00:00Z' })
  assert.equal(iso(own.use_by), '2027-01-02T12:00'); assert.equal(own.bad, false); assert.match(says(own), /isn't known/)
  assert.match(says(dates(null, { use_by: '2027-02-02T12:00:00Z', caps: [{ at: '2027-01-02T23:59:00Z', from: 'pack', what: 'the date on the pack' }] })), /later than the date on the pack/)
  const gone = dates({ ...thaw, ready_after_mins: 0 }, { started_at: '2026-12-20T15:00:00Z' })
  assert.equal(gone.bad, true); assert.match(says(gone), /use-by has passed/)
})

test('a figure that can\'t be is refused, and one is said in words', () => {
  assert.equal(keepProblem(thaw), null)
  assert.match(keepProblem({ state: 'made', keeps_mins: 60 }), /in its recipe/)
  assert.match(keepProblem({ state: 'cut', keeps_mins: 0 }), /how long it keeps/)
  assert.match(keepProblem({ state: 'cut', keeps_mins: 90, end_of_day: true }), /whole days/)
  assert.equal(keepProblem({ state: 'out', keeps_mins: 0, end_of_day: true }), null)
  assert.match(keepProblem({ state: 'thawed', ready_after_mins: 24 * H, keeps_mins: 24 * H, counted_from: 'start' }), /before it is ready/)
  assert.equal(keepProblem({ state: 'thawed', ready_after_mins: 24 * H, keeps_mins: 2 * D, counted_from: 'start', end_of_day: true }), null)
  assert.equal(keepWords(thaw), 'ready after 24 hours, then keeps for 48 hours')
  assert.equal(keepWords({ ...thaw, counted_from: 'start', keeps_mins: 3 * D }), 'ready after 24 hours, and keeps for 3 days from when it starts')
  assert.equal(keepWords({ ready_after_mins: 0, keeps_mins: 0, end_of_day: true }), 'keeps until the end of the day')
  assert.equal(keepWords({ ready_after_mins: 0, keeps_mins: D, end_of_day: true }), 'keeps until the end of the next day')
  assert.equal(keepWords({ ready_after_mins: 0, keeps_mins: 3 * D, end_of_day: true }), 'keeps until the end of the 3rd day after')
  assert.equal(spanWords(90), '1.5 hours'); assert.equal(spanWords(60), '1 hour'); assert.equal(spanWords(20), '20 minutes')
  assert.deepEqual(spanParts(5 * D), { n: 5, unit: 'day' })
  assert.ok(!KEEP_STATES.includes('made'))
})

test('how a container stands', () => {
  const now = '2027-01-02T12:00:00Z'
  const s = r => readyState(r, { now }).key
  assert.equal(s({ use_by: '2027-01-02T11:59:00Z' }), 'past')
  assert.equal(s({ use_by: '2027-01-02T23:59:00Z' }), 'today')
  assert.equal(s({ use_by: '2027-01-02T23:59:00Z', ready_at: '2027-01-02T15:00:00Z' }), 'waiting')
  assert.equal(s({ use_by: '2027-01-03T15:02:00Z', ready_at: '2027-01-01T15:02:00Z' }), 'ready')
  assert.equal(s({ use_by: null }), 'undated')
  assert.equal(s({ use_by: null, not_after: '2027-01-02T11:00:00Z' }), 'past', 'with no use-by, its pack\'s date still ends it')
  assert.equal(s({ use_by: null, not_after: '2027-01-02T23:59:00Z' }), 'today'); assert.equal(s({ use_by: null, not_after: '2027-01-09T23:59:00Z' }), 'undated')
})

test('use today is the venue\'s trading day, not the date', () => {
  const s = (now, use_by, day_starts_at = '04:00:00') => readyState({ use_by }, { now, day_starts_at }).key
  assert.equal(s('2027-01-01T20:00:00Z', '2027-01-02T01:00:00Z'), 'today', 'tonight, after midnight')
  assert.equal(s('2027-01-01T20:00:00Z', '2027-01-02T04:00:00Z'), 'today'); assert.equal(s('2027-01-01T20:00:00Z', '2027-01-02T04:01:00Z'), 'ready')
  assert.equal(s('2027-01-02T01:00:00Z', '2027-01-02T23:59:00Z'), 'ready', 'at one in the morning it is still Friday'); assert.equal(s('2027-01-02T04:00:00Z', '2027-01-02T23:59:00Z'), 'today')
  assert.equal(s('2027-01-01T20:00:00Z', '2027-01-02T01:00:00Z', null), 'ready', 'a day from midnight to midnight')
})

test('a container is used sooner, never later', () => {
  const now = '2027-01-01T12:00:00Z'
  const r = { use_by: '2027-01-03T12:00:00Z', ready_at: '2027-01-01T18:00:00Z', not_after: null }
  assert.equal(soonerProblem(r, '2027-01-02T12:00:00Z', now), null)
  assert.match(soonerProblem(r, '2027-01-03T12:01:00Z', now), /never later/); assert.match(soonerProblem(r, '2027-01-01T11:00:00Z', now), /passed already/); assert.match(soonerProblem(r, '2027-01-01T17:00:00Z', now), /before it is ready/)
  assert.match(soonerProblem({ use_by: null, not_after: '2027-01-02T23:59:00Z' }, '2027-01-04T12:00:00Z', now), /never later/); assert.equal(soonerProblem({ use_by: null }, '2027-01-04T12:00:00Z', now), null)
})

test('the label: what was done and when, when it is ready, its use-by, its allergens or that they aren\'t known', () => {
  const quote = { id: 'q', item_id: 'thighs', supplier_name: 'Poultry Co', pack_name: 'Case', pack_count: 1, pack_qty: 10, pack_unit: 'kg', pack_base_qty: 10000, price: 38, venue_prices: {}, is_active: true,
    allergens_contains: ['mustard'], allergens_may_contain: ['celery'], allergens_checked_at: '2026-12-01T00:00:00Z' }
  const ctx = { items: new Map([['thighs', { id: 'thighs', name: 'Chicken thighs', base_unit: 'g', units: [], yield_pct: 100 }]]), quotes: new Map([['thighs', [quote]]]), recipes: new Map(), names: { venues: {} } }
  const body = { thing: { kind: 'item', id: 'thighs', name: 'Chicken thighs' }, state: 'thawed', started_at: OUT, dates: dates(thaw), holds: '2.5 kg', top_up: 'never' }
  const text = l => toText(labelOps(l, { zone: 'Europe/London' }), 42)
  const unknown = readyLabel(body, 'v1', { ...ctx, quotes: new Map() })
  assert.equal(unknown.can_print, true); assert.equal(unknown.allergens_known, false)
  assert.match(text(unknown), /ALLERGENS NOT ALL KNOWN/)
  const known = text(readyLabel(body, 'v1', ctx))
  assert.match(known, /Contains: MUSTARD/); assert.match(known, /May contain: CELERY/); assert.doesNotMatch(known, /NOT ALL KNOWN/)
  const gone = readyLabel({ ...body, thing: { kind: 'recipe', id: 'gone', name: 'Old sauce' } }, 'v1', ctx)
  assert.equal(gone.allergens_known, false); assert.match(gone.missing[0].text, /isn't known any more/)
  const t = text(unknown)
  for (const line of [/KITCHEN USE ONLY/, /Chicken thighs/, /THAWED/, /Taken out Thu 31 Dec 2026 15:02/, /READY Fri 1 Jan 2027 15:02/, /USE BY Sun 3 Jan 2027 15:02/, /Holds 2\.5 kg/, /Never top it up/]) assert.match(t, line)
  assert.match(text(readyLabel({ ...body, dates: dates(null) }, 'v1', ctx)), /USE BY ____/)
  const pack = readyLabel({ ...body, dates: dates(null, { caps: [{ at: packEnd('2027-01-04'), from: 'pack', what: 'the date on the pack' }] }) }, 'v1', ctx)
  assert.match(text(pack), /USE BY ____[\s\S]*Never after Mon 4 Jan 2027 23:59/); assert.doesNotMatch(t, /Never after/)
  const clean = { ...quote, allergens_contains: [], allergens_may_contain: [] }
  assert.match(text(readyLabel(body, 'v1', { ...ctx, quotes: new Map([['thighs', [clean]]]) })).replace(/\s+/g, ' '), /none of the 14 allergens, by what its supplier says/, 'bought, so not by a recipe')
  assert.equal(readyLabel({ ...body, dates: dates(thaw, { use_by: '2027-02-01T00:00:00Z' }) }, 'v1', ctx).can_print, false)
})
