// The till's words and checks for phone orders (pos/src/lib/phoneOrders.js),
// read without its store: only the pure parts.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'

const src = fs.readFileSync(new URL('../../pos/src/lib/phoneOrders.js', import.meta.url), 'utf8')
  .replace(/^import \{ useEffect.*$/m, 'const useEffect = () => {}, useSyncExternalStore = () => {}').replace(/^import \{ phoneCall.*$/m, 'const phoneCall = null, toast = null')
const { EMPTY, changeText, changedSince, formOf, missing, paidSince, stateWords, textWords, toBody, whenText } = await import('data:text/javascript;base64,' + Buffer.from(src).toString('base64'))

const TZ = 'Europe/London'
const full = { ...EMPTY, lines: [{ key: 1, item_id: 'a', qty: 1, choices: {} }], how: 'delivery', when: 'asap', name: 'Sam', phone: '07700 900123', postcode: 'SG12 9DP', line1: '1 High Street', no_allergies: true }

test('what is still missing, in the order staff ask', () => {
  assert.equal(missing(EMPTY), 'Add a dish')
  assert.equal(missing({ ...full, how: null }), 'Collection or delivery?')
  assert.equal(missing({ ...full, line1: '' }), 'Type the address')
  assert.equal(missing(full, null, { delivery: { error: "Sorry, we don't deliver to E1 6AN" } }), "Sorry, we don't deliver to E1 6AN")
  assert.equal(missing({ ...full, no_allergies: false }), 'Ask about allergies')
  assert.equal(missing(full, null, { short_pence: 250 }), '\u00a32.50 more to reach the smallest order')
  assert.equal(missing(full, null, { errors: [{ error: 'Pad Thai is sold out' }] }), 'Pad Thai is sold out')
  assert.equal(missing(full, null, { errors: [], short_pence: 0 }), null)
  assert.equal(missing({ ...full, how: 'collection', postcode: '', line1: '' }), null)
})

test('an order back in the form keeps everything but its time', () => {
  const o = { id: 'x', basket: [{ item_id: 'a', qty: 2, choices: {} }], fulfilment: 'delivery', guest_name: 'Sam', guest_phone: '1', delivery: { postcode: 'SG12 9DP', line1: '1' }, allergy_note: 'nuts' }
  const f = formOf(o)
  assert.deepEqual([f.replaces, f.when, f.allergy, f.no_allergies, f.lines[0].key], ['x', null, 'nuts', false, 1])
  const b = toBody({ ...f, when: 'asap' }, { staff_id: 's', key: 'k' })
  assert.deepEqual([b.lines[0], b.allergy_note, b.replaces], [{ item_id: 'a', qty: 2, choices: {} }, 'nuts', 'x'])
  assert.equal(toBody({ ...full, allergy: 'typed first', no_allergies: true }, {}).allergy_note, null)
})

test('the words for each', () => {
  const now = Date.parse('2026-12-31T18:00:00Z')
  assert.deepEqual(stateWords({ state: 'waiting', pay_by: '2026-12-31T18:23:10Z' }, TZ, now), { tone: 'warn', label: 'Waiting, 24 min left' })
  assert.equal(stateWords({ state: 'paid', placed_at: '2026-12-31T18:09:00Z' }, TZ).label, 'Paid 18:09')
  assert.equal(stateWords({ state: 'over', refunded_pence: 100 }, TZ).label, 'Paid too late: money given back')
  assert.equal(stateWords({ state: 'over' }, TZ).label, 'Not paid in time')
  assert.equal(whenText({ fulfilment: 'delivery', delivery: { postcode: 'SG12 9DP' }, is_asap: true, promised_at: '2026-12-31T19:15:00Z' }, TZ, new Date(now)), 'Delivery to SG12 9DP, about 19:15')
  assert.equal(whenText({ fulfilment: 'collection', promised_at: '2027-01-01T19:15:00Z' }, TZ, new Date(now)), 'Collection, Fri 1 Jan, 19:15')
  assert.ok(textWords({ text_status: 'failed' }).bad && !textWords({ text_status: 'delivered' }).bad)
})

test('paid is said once, and never for what was paid before the till looked', () => {
  const w = { id: 1, state: 'waiting' }, p = { id: 1, state: 'paid' }
  assert.deepEqual(paidSince([w], [p]), [p])
  assert.deepEqual(paidSince([p], [p]), [])
  assert.deepEqual(paidSince(null, [p]), [])
  assert.deepEqual(paidSince([w], [{ id: 2, replaces_id: 1, state: 'paid' }]).length, 1, 'changed by the guest and paid between two looks')
})

test('a guest\'s own change is said, with what it was', () => {
  const o = { id: 2, state: 'waiting', guest_change: { n: 1, what: ['dishes', 'time'], from_pence: 2350 } }
  assert.equal(changeText(o), 'Changed by the guest: the dishes and the time. It was \u00a323.50.')
  assert.equal(changeText({}), null)
  assert.deepEqual([changedSince([{ id: 1 }], [o]), changedSince([o], [o]), changedSince(null, [o])], [[o], [], []])
})
