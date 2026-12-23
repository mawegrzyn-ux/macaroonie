// What a table booking asks the guest for (shared/deposits.js, bookings
// wave 4: bookings.deposit-bands and bookings.card-hold-no-show): the rule's
// own amount, bands by party size and by sitting (times), first fit wins,
// card holds' policy words and the late cancel.
// Run: node --test shared/test/ shared/pos/test/

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  depositPlan, depositFor, bandFor, bandFits, bandProblems, bandText, cleanBand, asksAnything,
  timeOfDay, cardPolicyText, lateCancel, MAX_BANDS,
} from '../deposits.js'

// The story's own example: 1 to 5 none, 6 to 9 £10 a head, 10+ £20 a head.
const BANDS = [
  { min_covers: 1, max_covers: 5, type: 'none', amount: null },
  { min_covers: 6, max_covers: 9, type: 'per_cover', amount: 10 },
  { min_covers: 10, max_covers: null, type: 'per_cover', amount: '20.00' },
]
const rule = (over = {}) => ({ requires_deposit: true, deposit_type: 'fixed', deposit_amount: '15.00', currency: 'GBP', bands: [], ...over })

test('no bands: the rule\'s own amount, fixed or per guest, as before', () => {
  assert.equal(depositFor(rule(), 6, '19:00'), 1500)
  assert.equal(depositFor(rule({ deposit_type: 'per_cover', deposit_amount: '5.00' }), 4, '19:00'), 2000)
  assert.equal(depositFor(rule({ requires_deposit: false }), 4, '19:00'), 0)
  assert.equal(depositFor(null, 4, '19:00'), 0)
  assert.equal(depositFor(rule({ bands: undefined }), 2), 1500, 'no bands and no time')
})

test('bands by party size: the first that fits wins, else the rule\'s own amount', () => {
  const r = rule({ bands: BANDS })
  assert.equal(depositFor(r, 2, '19:00'), 0, '1 to 5: none')
  assert.equal(depositFor(r, 5, '19:00'), 0)
  assert.equal(depositFor(r, 6, '19:00'), 6000, '6 x £10')
  assert.equal(depositFor(r, 9, '19:00'), 9000)
  assert.equal(depositFor(r, 10, '19:00'), 20000, '10 x £20')
  assert.equal(depositFor(r, 40, '12:00'), 80000)
  const plan = depositPlan(r, 7, '19:00')
  assert.deepEqual(plan, { pence: 7000, each_pence: 1000, type: 'per_cover', band: 1, collect: 'charge', currency: 'GBP' })
  assert.equal(depositPlan(r, 3, '19:00').type, 'none')
  // A gap in the bands falls to the rule's own amount.
  const gap = rule({ bands: [{ min_covers: 8, max_covers: null, type: 'fixed', amount: 50 }] })
  assert.equal(depositFor(gap, 4, '19:00'), 1500)
  assert.equal(depositPlan(gap, 4, '19:00').band, null)
  // Order matters: a wide band first hides the narrower one after it.
  const wide = rule({ bands: [{ min_covers: 1, max_covers: null, type: 'fixed', amount: 5 }, ...BANDS] })
  assert.equal(depositFor(wide, 12, '19:00'), 500)
})

test('bands by sitting: times from (included) until (not), past midnight too', () => {
  const dinner = { min_covers: 1, max_covers: null, from_time: '17:00', until_time: '23:00', type: 'per_cover', amount: 10 }
  const r = rule({ deposit_type: 'fixed', deposit_amount: 0.5, bands: [dinner] })
  assert.equal(depositFor(r, 2, '17:00'), 2000)
  assert.equal(depositFor(r, 2, '22:59'), 2000)
  assert.equal(depositFor(r, 2, '23:00'), 50, 'until is not included')
  assert.equal(depositFor(r, 2, '12:30'), 50, 'lunch: the rule\'s own')
  assert.equal(bandFits(dinner, 2, null), false, 'no time: a band with times never fits')
  const late = { min_covers: 1, max_covers: null, from_time: '22:00', until_time: '02:00', type: 'fixed', amount: 30 }
  assert.equal(bandFits(late, 2, '23:30'), true)
  assert.equal(bandFits(late, 2, '01:00'), true)
  assert.equal(bandFits(late, 2, '03:00'), false)
  assert.equal(bandFits({ min_covers: 1, from_time: '18:00' }, 2, '18:00:00'), true, 'from only, seconds ignored')
  assert.equal(bandFits({ min_covers: 1, until_time: '15:00' }, 2, '15:00'), false, 'until only')
  // Size and sitting together: large dinner parties only.
  const both = rule({ bands: [{ ...dinner, min_covers: 8 }] })
  assert.equal(bandFor(both, 8, '19:00'), 0)
  assert.equal(bandFor(both, 7, '19:00'), null)
  assert.equal(bandFor(both, 8, '12:00'), null)
})

test('card holds: the same amount is the no-show fee; asked for at all', () => {
  const r = rule({ collect: 'card_hold', bands: BANDS })
  assert.equal(depositPlan(r, 6, '19:00').collect, 'card_hold')
  assert.equal(depositFor(r, 6, '19:00'), 6000)
  assert.equal(asksAnything(r), true)
  assert.equal(asksAnything(rule({ deposit_amount: null, bands: [BANDS[0]] })), false, 'only none')
  assert.equal(asksAnything(rule({ requires_deposit: false })), false)
  assert.equal(depositPlan(rule({ collect: 'nonsense' }), 2, '19:00').collect, 'charge')
})

test('bandProblems: each band in words, by field', () => {
  assert.deepEqual(bandProblems(BANDS), [])
  assert.deepEqual(bandProblems(null), [])
  assert.equal(bandProblems('x')[0].message, 'The bands are a list')
  const bad = bandProblems([
    { min_covers: 0, type: 'fixed', amount: 5 },
    { min_covers: 6, max_covers: 4, type: 'fixed', amount: 5 },
    { min_covers: 1, type: 'per_cover', amount: 0 },
    { min_covers: 1, type: 'lots', amount: 5 },
    { min_covers: 1, type: 'none', from_time: '25:00', until_time: 'x' },
    { min_covers: 1, type: 'none', from_time: '18:00', until_time: '18:00' },
  ])
  const at = i => bad.filter(p => p.index === i).map(p => p.field)
  assert.deepEqual(at(0), ['min_covers'])
  assert.deepEqual(at(1), ['max_covers'])
  assert.deepEqual(at(2), ['amount'])
  assert.deepEqual(at(3), ['type'])
  assert.deepEqual(at(4), ['from_time', 'until_time'])
  assert.deepEqual(at(5), ['until_time'])
  assert.equal(bandProblems(Array.from({ length: MAX_BANDS + 1 }, () => BANDS[0]))[0].index, null)
})

test('bandText and cleanBand', () => {
  assert.equal(bandText(BANDS[0]), '1 to 5 guests: nothing')
  assert.equal(bandText(BANDS[1]), '6 to 9 guests: £10.00 a guest')
  assert.equal(bandText(BANDS[2]), '10 or more guests: £20.00 a guest')
  assert.equal(bandText({ min_covers: 1, max_covers: 1, from_time: '17:00', until_time: '23:00', type: 'fixed', amount: 5 }), '1 guest, 17:00 to 23:00: £5.00 a booking')
  assert.equal(bandText({ min_covers: 2, max_covers: null, from_time: '17:00:00', type: 'fixed', amount: 5 }), '2 or more guests, from 17:00: £5.00 a booking')
  assert.deepEqual(cleanBand({ min_covers: '6', max_covers: '', from_time: '17:00:00', until_time: '', type: 'per_cover', amount: '10.005' }),
    { min_covers: 6, max_covers: null, from_time: '17:00', until_time: null, type: 'per_cover', amount: 10.01 })
  assert.equal(cleanBand({ min_covers: 1, type: 'none', amount: 4 }).amount, null)
})

test('timeOfDay: the venue\'s clock, summer and winter', () => {
  assert.equal(timeOfDay('2026-07-01T18:00:00Z', 'Europe/London'), '19:00')
  assert.equal(timeOfDay('2026-12-01T18:00:00Z', 'Europe/London'), '18:00')
  assert.equal(timeOfDay('2026-12-01T00:05:00Z', 'Nowhere/Else'), '00:05', 'an unknown zone is UTC')
})

test('card policy words and the late cancel', () => {
  assert.equal(cardPolicyText({ fee: 6000 }), 'Nothing is charged now: your card is kept to hold your table. If you don\'t come, £60.00 is charged to it.')
  assert.match(cardPolicyText({ fee: 2000, cancel_charge_hours: 24 }), /cancel less than 24 hours before/)
  assert.match(cardPolicyText({ fee: 2000, cancel_charge_hours: 1 }), /less than 1 hour before/)
  const start = '2026-12-24T19:00:00Z'
  assert.equal(lateCancel(24, start, '2026-12-24T10:00:00Z'), true)
  assert.equal(lateCancel(24, start, '2026-12-23T18:00:00Z'), false)
  assert.equal(lateCancel(null, start, '2026-12-24T18:59:00Z'), false, 'no window: never')
  assert.equal(lateCancel(24, start, null), false)
})

test('the deposit link email (booking.deposit_request): the ask, the amount, pay by on the venue\'s clock', async () => {
  const { requestFieldsFor, requestDetailsFor, kinds } = await import('../emails/bookings.js')
  const base = { booking: { id: 'abcd1234-0000', starts_at: '2026-12-28T19:00:00Z', covers: 4, manage_token: 'tok' }, venue: { name: 'Soho', timezone: 'Europe/London' }, manageBaseUrl: 'https://zqx.example', link: 'https://zqx.example/manage/pay/abc' }
  const f = requestFieldsFor({ ...base, request: { kind: 'deposit', amount_pence: 4000, currency: 'GBP', pay_by: '2026-12-27T18:00:00Z' } })
  assert.equal(f.pay_link, 'https://zqx.example/manage/pay/abc')
  assert.equal(f.deposit_amount, '£40.00')
  assert.equal(f.deposit_ask, 'a deposit of £40.00')
  assert.equal(f.pay_by, 'Sunday 27 December at 18:00')
  const rows = requestDetailsFor(f)[0].rows
  assert.deepEqual(rows.slice(-2), [{ label: 'Deposit', value: '£40.00' }, { label: 'Pay by', value: 'Sunday 27 December at 18:00' }])
  const card = requestFieldsFor({ ...base, request: { kind: 'card_hold', amount_pence: 2000, currency: 'GBP', pay_by: null } })
  assert.match(card.deposit_ask, /nothing is charged now/)
  assert.equal(card.pay_by, '')
  assert.equal(requestDetailsFor(card, 'card_hold')[0].rows.at(-2).label, 'No-show fee')
  const kind = kinds.find(k => k.id === 'booking.deposit_request')
  assert.ok(kind.builtIn.design.blocks.some(b => b.type === 'button' && b.data.link === '{pay_link}'), 'the pay button')
  assert.ok(kind.fields.some(x => x.key === 'pay_link' && x.type === 'link'))
})
