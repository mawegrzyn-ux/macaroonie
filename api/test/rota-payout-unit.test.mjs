// What stays in the cash or bank after paying tips out (RR2, no migration):
// computeRotaWeek()'s tips_cash_left / tips_bank_left and their reasons, and
// tipsLeftText()'s words (shared/tipPots.js) and TipsLeftNote's amber (the
// cash or the bank below 0, in pence), on made-up weeks with no database. Every case checks the identity in
// rotaCalc.js's header, in pence, both ways: with this week's taps and spare
// points, and with carry out less carried in. Case 16 holds every tip total to TIP_TOTAL_FIELDS, so a new
// one can't leak past redactWeek().
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { computeRotaWeek } from '../src/services/rotaCalc.js'
import { redactWeek, TIP_TOTAL_FIELDS } from '../src/routes/rota.js'
import { tipsLeftText } from '../../shared/tipPots.js'

const pn = n => Math.round(Number(n || 0) * 100)
/** TipsLeftNote's amber (admin/src/components/staff/rota.jsx): the cash or
 *  the bank pots don't hold what is paid out that way, in pence. */
const amber = w => pn(w.totals.tips_cash_left) < 0 || pn(w.totals.tips_bank_left) < 0
const NAMES = ['Mod', 'Nok', 'Llorhie', 'Aya', 'Ben', 'Cat']

/** Six people (p0..p5), one shift each on the same day, with these points. */
function week(points, { pots, ...extra } = {}) {
  const shifts = points.map((p, i) => ({ id: 's' + i, start_time: '09:00', end_time: '17:00', points: p }))
  const staff = NAMES.map((name, i) => ({ id: 'p' + i, name }))
  const entries = NAMES.map((_, i) => ({ staff_id: 'p' + i, work_date: '2026-11-30', shift_id: 's' + i, status: 'on' }))
  return computeRotaWeek({ shifts, staff, entries, pots, ...extra })
}

/** Both forms of the identity, in pence. */
function identity(t) {
  const lhs = pn(t.tips_cash_left) + pn(t.tips_bank_left)
  const common = pn(t.tips_left_over) - pn(t.tips_paid_over) + pn(t.tips_not_shared) - pn(t.tips_typed_over)
    + pn(t.tips_taken_out) - pn(t.tips_added) - pn(t.tips_floored)
  assert.equal(lhs, common + pn(t.tips_set_aside) + pn(t.tips_unallocated_points), 'identity with set aside and spare points')
  assert.equal(lhs, common + pn(t.tips_carry_out) - pn(t.tips_carried_in), 'identity with carry out less carried in')
}

/** Each channel's left is what its pots hold less everyone's signed tip_cash / tip_bank. */
function rowSums(w) {
  const shared = w.pots.filter(p => p.distribution !== 'house')
  for (const m of ['cash', 'bank']) {
    const held = shared.filter(p => p.payout_method === m).reduce((s, p) => s + pn(p.total), 0)
    assert.equal(pn(w.totals[`tips_${m}_in`]), held, m + ' in')
    assert.equal(pn(w.totals[`tips_${m}_left`]), held - w.rows.reduce((s, r) => s + pn(r[`tip_${m}`]), 0), m + ' left')
  }
}

function check(w, words) {
  identity(w.totals)
  rowSums(w)
  if (words !== undefined) assert.equal(tipsLeftText(w), words)
  return w.totals
}

const PTS = [4, 1, 1, 2, 3, 3]
const HAND = [1, 1, 1, 1, 4, 5]
const card = (o = {}) => ({
  id: 'card', name: 'Card tips and Service Charge', distribution: 'points', sources_total: 116.50,
  surcharges: [{ name: 'Card fees', pct: 5 }, { name: 'Tax', pct: 20 }],
  payout_method: 'bank', payout_to: 'people', payees: ['p0'], ...o,
})
const cash = (o = {}) => ({ id: 'cash', name: 'Cash Tips', distribution: 'points', sources_total: 328.75, payout_method: 'cash', payout_to: 'shares', ...o })
const takeOut = { kind: 'money', action: 'remove', lines: [{ to_staff_id: 'p5', amount: 0.5 }] }
const ownerMoves = [
  { kind: 'money', action: 'move', from_staff_id: 'p1', lines: [{ to_staff_id: 'p3', amount: 2 }, { to_staff_id: 'p4', amount: 2 }, { to_staff_id: 'p5', amount: 2 }] },
  { kind: 'money', action: 'move', from_staff_id: 'p2', lines: [{ to_staff_id: 'p3', amount: 5 }] },
  takeOut,
]
const ownerTaps = [{ staff_id: 'p3', tip_unallocated: -0.5 }, { staff_id: 'p4', tip_unallocated: 0.5 }]
const shareCard = () => card({ payout_to: 'shares', payees: [] })

const W1 = '£0.51 stays in the cash: £0.50 taken out, £0.01 left over from sharing.'
const W4 = '£0.51 stays in the bank: £0.50 taken out, £0.01 left over from sharing.'
const W6 = '£0.49 more paid in cash than the cash pots hold: £0.50 more given out with + than taken off with −, £0.01 left over from sharing.'
const W7 = '£11.74 stays in the cash and £3.17 in the bank: £14.91 held by spare points.'
const W13 = '£0.51 stays in the cash: £0.50 more taken off with − than given out with +, £0.01 left over from sharing.'

test('1. the owner\'s week: £0.51 stays in the cash', () => {
  const w = week(PTS, { pots: [card(), cash()], moves: ownerMoves, weekStaff: ownerTaps })
  const t = check(w, W1)
  const [c, k] = w.pots
  assert.equal(c.total, 88.54)
  assert.equal(c.difference, -0.01)
  assert.equal(k.difference, 0)
  assert.equal(t.tips_shared, 416.78)
  assert.equal(t.tips_bank, 88.54)
  assert.equal(t.tips_cash, 328.24)
  assert.equal(t.tips_handed_on, 0)
  assert.equal(t.tips_cash_in, 328.75)
  assert.equal(t.tips_bank_in, 88.54)
  assert.equal(t.tips_cash_left, 0.51)
  assert.equal(t.tips_bank_left, 0)
  assert.equal(t.tips_left_over, 0.01)
  assert.equal(t.tips_taken_out, 0.5)
  assert.equal(amber(w), false)
})

test('2. the same week rounded to the nearest 50p: more paid in cash than the pots hold', () => {
  const w = week(PTS, { pots: [card(), cash()], moves: ownerMoves, weekStaff: ownerTaps, tipRounding: { to: 0.5, mode: 'nearest' } })
  const t = check(w, '£0.21 more paid in cash than the cash pots hold: rounding paid out £0.71 more than the pots, £0.50 taken out.')
  assert.equal(t.tips_shared, 417.5)
  assert.equal(t.tips_cash, 328.96)
  assert.equal(w.pots[0].difference, 0.46)
  assert.equal(w.pots[1].difference, 0.25)
  assert.equal(t.tips_paid_over, 0.71)
  assert.equal(t.tips_cash_left, -0.21)
  assert.equal(t.tips_bank_left, 0)
  assert.equal(amber(w), true, 'the cash pots don\'t hold what is paid in cash: amber')
})

test('3. a bank pot paid as shares: its penny stays in the bank', () => {
  const t = check(week(PTS, { pots: [shareCard(), cash()], moves: [takeOut] }),
    '£0.50 stays in the cash and £0.01 in the bank: £0.50 taken out, £0.01 left over from sharing.')
  assert.equal(t.tips_cash_left, 0.5)
  assert.equal(t.tips_bank_left, 0.01)
})

test('4. every pot by bank: the people pot\'s penny lands in the bank', () => {
  const w = week(PTS, { pots: [card(), cash({ payout_method: 'bank' })], moves: [takeOut] })
  const t = check(w, W4)
  assert.equal(w.tip_settled_in, 'bank')
  assert.equal(t.tips_cash_in, 0)
  assert.equal(t.tips_cash_left, 0)
  assert.equal(t.tips_bank_in, 417.29)
  assert.equal(t.tips_bank_left, 0.51)
})

test('5. money handed on counts as paid back into the cash', () => {
  const t = check(week(HAND, { pots: [card(), cash()], moves: [takeOut] }),
    '£0.51 stays in the cash (once £56.44 is handed on): £0.50 taken out, £0.01 left over from sharing.')
  assert.equal(t.tips_handed_on, 56.44)
  assert.equal(t.tips_cash, 384.68)
  assert.equal(t.tips_cash_left, 0.51)
})

test('6. carried in and handed out with +', () => {
  const w = week(PTS, { pots: [card(), cash()], carriedIn: 5, weekStaff: [{ staff_id: 'p3', tip_unallocated: 0.5 }] })
  const t = check(w, W6)
  assert.equal(t.tips_set_aside, -0.5)
  assert.equal(t.tips_carry_out, 4.5)
  assert.equal(t.tips_cash_left, -0.49)
  assert.equal(amber(w), true, 'a + handing out tips carried in is amber too: which earlier weeks\' money stayed isn\'t recorded')
})

test('7. spare points: the card pot\'s spare part stays in the bank', () => {
  const t = check(week(PTS, { pots: [card(), cash()], weekStaff: [{ staff_id: 'p3', points_nudge: -0.5 }] }), W7)
  assert.equal(t.tips_unallocated_points, 14.91)
  assert.equal(t.tips_cash_left, 11.74)
  assert.equal(t.tips_bank_left, 3.17)
})

test('8. an Add is paid on top of the pots', () => {
  const t = check(week(PTS, { pots: [card(), cash()], moves: [{ kind: 'money', action: 'add', lines: [{ to_staff_id: 'p3', amount: 5 }] }] }),
    '£4.99 more paid in cash than the cash pots hold: £5.00 added, £0.01 left over from sharing.')
  assert.equal(t.tips_added, 5)
  assert.equal(t.tips_cash_left, -4.99)
})

test('9. a house pot is not counted', () => {
  const house = { id: 'h', name: 'House', distribution: 'house', sources_total: 40, payout_method: 'bank' }
  const t = check(week(PTS, { pots: [card(), cash(), house], moves: [takeOut] }), W1)
  assert.equal(t.tips_in, 457.29)
  assert.equal(t.tips_bank_in, 88.54)
  assert.equal(t.tips_cash_left, 0.51)
  assert.equal(t.tips_bank_left, 0)
})

test('10. a manual pot not fully handed out', () => {
  const kitchen = { id: 'm', name: 'Kitchen tips', distribution: 'manual', sources_total: 50, payout_method: 'cash', manual: { p0: 20, p1: 20 } }
  const t = check(week(PTS, { pots: [card(), cash(), kitchen] }),
    '£10.01 stays in the cash: £10.00 still to share in Kitchen tips, £0.01 left over from sharing.')
  assert.equal(t.tips_not_shared, 10)
  assert.equal(t.tips_cash_left, 10.01)
})

test('11. the £0 floor on a person\'s tips', () => {
  const t = check(week(PTS, { pots: [card(), cash()], moves: [{ kind: 'money', action: 'remove', lines: [{ to_staff_id: 'p1', amount: 50 }] }] }),
    '£29.81 stays in the cash: £50.00 taken out, £0.01 left over from sharing, £20.20 not taken off because nobody\'s tips go below £0.00.')
  assert.equal(t.tips_floored, 20.2)
  assert.equal(t.tips_taken_out, 50)
  assert.equal(t.tips_cash_left, 29.81)
})

test('12. mixed signs: some stays in the cash, the bank is short', () => {
  const t = check(week(PTS, { pots: [shareCard(), cash()], moves: [takeOut], tipRounding: { to: 0.5, mode: 'nearest' } }),
    '£0.25 stays in the cash and £0.46 more paid by bank than the bank pots hold: rounding paid out £0.71 more than the pots, £0.50 taken out.')
  assert.equal(t.tips_cash_left, 0.25)
  assert.equal(t.tips_bank_left, -0.46)
})

test('13. a − tap', () => {
  const t = check(week(PTS, { pots: [card(), cash()], weekStaff: [{ staff_id: 'p3', tip_unallocated: -0.5 }] }), W13)
  assert.equal(t.tips_set_aside, 0.5)
  assert.equal(t.tips_carry_out, 0.5)
  assert.equal(t.tips_cash_left, 0.51)
})

test('14. shares typed over a pot paid to people by bank', () => {
  const t = check(week(PTS, { pots: [card({ distribution: 'manual', manual: { p0: 50, p1: 40 } }), cash()] }),
    '£1.46 more paid by bank than the bank pots hold: shares typed for Card tips and Service Charge come to £1.46 more than the pot.')
  assert.equal(t.tips_typed_over, 1.46)
  assert.equal(t.tips_bank_left, -1.46)
  assert.equal(t.tips_cash_left, 0)
})

test('15. nothing stays: no sentence, and no -0', () => {
  const t = check(week(PTS, { pots: [cash()] }), null)
  for (const k of ['tips_cash_in', 'tips_bank_in', 'tips_cash_left', 'tips_bank_left', 'tips_left_over', 'tips_paid_over',
    'tips_not_shared', 'tips_typed_over', 'tips_set_aside', 'tips_floored']) {
    assert.ok(!Object.is(t[k], -0), k + ' is -0')
  }
  assert.ok(Object.is(t.tips_set_aside, 0))
  assert.ok(Object.is(t.tips_cash_left, 0))
  assert.ok(Object.is(t.tips_bank_left, 0))
})

test('16. every tip total is redacted without tips', () => {
  const w = week(PTS, { pots: [card(), cash()], moves: ownerMoves, weekStaff: ownerTaps })
  const pay = ['hours', 'paid_hours', 'pay', 'pay_bank', 'pay_cash']
  for (const k of Object.keys(w.totals)) {
    if (!pay.includes(k)) assert.ok(TIP_TOTAL_FIELDS.includes(k), k + ' is not in TIP_TOTAL_FIELDS')
  }
  const out = redactWeek(w, { pay: 'view', tips: 'none' })
  assert.deepEqual(Object.keys(out.totals).sort(), [...pay].sort())
  assert.equal(tipsLeftText(out), null)
})

test('17. + with nothing carried in claims no carry', () => {
  const w = week(PTS, { pots: [card(), cash()], carriedIn: 0, weekStaff: [{ staff_id: 'p3', tip_unallocated: 0.5 }] })
  const t = check(w, W6)
  assert.equal(amber(w), true, 'nothing was carried in to give out: amber')
  assert.equal(t.tips_carried_in, 0)
  assert.equal(t.tips_unallocated, -0.5)
  assert.equal(t.tips_carry_out, -0.5)
  assert.equal(t.tips_set_aside, -0.5)
  assert.equal(t.tips_cash_left, -0.49)
})

test('18. − with £0.50 carried in below £0.00 claims no carry', () => {
  const t = check(week(PTS, { pots: [card(), cash()], carriedIn: -0.5, weekStaff: [{ staff_id: 'p3', tip_unallocated: -0.5 }] }), W13)
  assert.equal(t.tips_set_aside, 0.5)
  assert.equal(t.tips_carry_out, 0)
  assert.equal(t.tips_cash_left, 0.51)
})

test('19. a hand-on where the cash only comes out even because of it', () => {
  const kitchen = { id: 'k', name: 'Kitchen tips', distribution: 'manual', sources_total: 60, payout_method: 'cash', payout_to: 'shares',
    manual: { p0: 10, p1: 10, p2: 10, p3: 10, p4: 10, p5: 10 } }
  const w = week(HAND, { pots: [card(), kitchen], weekStaff: [{ staff_id: 'p4', points_nudge: -1 }] })
  const t = check(w, '£6.82 stays in the bank (the cash comes out even once £64.91 is handed on): £6.82 held by spare points.')
  const mod = w.rows.find(r => r.staff_id === 'p0')
  assert.equal(mod.tip_cash, -64.91)
  assert.equal(mod.tip_bank, 81.72)
  assert.equal(t.tips_handed_on, 64.91)
  assert.equal(t.tips_cash_in, 60)
  assert.equal(t.tips_cash_left, 0)
  assert.equal(t.tips_bank_left, 6.82)
  assert.equal(t.tips_unallocated_points, 6.82)
})

test('20. a hand-on with money left in both channels', () => {
  const bar = { id: 'b2', name: 'Bar tips', distribution: 'points', sources_total: 10, payout_method: 'bank', payout_to: 'shares' }
  const t = check(week(HAND, { pots: [card(), cash(), bar], moves: [takeOut] }),
    '£0.51 stays in the cash (once £56.44 is handed on) and £0.01 more paid by bank than the bank pots hold: £0.50 taken out, £0.01 left over from sharing, rounding paid out £0.01 more than the pots.')
  assert.equal(t.tips_handed_on, 56.44)
  assert.equal(t.tips_cash_left, 0.51)
  assert.equal(t.tips_bank_left, -0.01)
  assert.equal(t.tips_left_over, 0.01)
  assert.equal(t.tips_paid_over, 0.01)
})

test('21. settled in bank: nobody hands anything on', () => {
  const w = week(HAND, { pots: [card(), cash({ payout_method: 'bank' })], moves: [takeOut] })
  const t = check(w, W4)
  assert.equal(w.tip_settled_in, 'bank')
  assert.equal(t.tips_handed_on, 0)
  for (const r of w.rows) {
    assert.equal(r.tip_cash, 0, r.name)
    assert.equal(r.tip_bank, r.tip_share, r.name)
  }
  assert.equal(t.tips_bank_left, 0.51)
})

test('22. nobody has points: the whole pot is left over', () => {
  const t = check(week([0, 0, 0, 0, 0, 0], { pots: [cash()] }), '£328.75 stays in the cash: £328.75 left over from sharing.')
  assert.equal(t.tips_left_over, 328.75)
  assert.equal(t.tips_cash_left, 328.75)
})

test('23. spare points with carried in below £0.00 claim no carry', () => {
  const t = check(week(PTS, { pots: [card(), cash()], carriedIn: -14.91, weekStaff: [{ staff_id: 'p3', points_nudge: -0.5 }] }), W7)
  assert.equal(t.tips_unallocated_points, 14.91)
  assert.equal(t.tips_carry_out, 0)
})

test('24. a hand-on with no pot paid to people: a bank share moved on', () => {
  const before = week(PTS, { pots: [shareCard(), cash()] })
  assert.equal(before.rows.find(r => r.staff_id === 'p1').tip_share, 29.8)   // the move route allows £25.00
  const w = week(PTS, { pots: [shareCard(), cash()], moves: [{ kind: 'money', action: 'move', from_staff_id: 'p1', lines: [{ to_staff_id: 'p3', amount: 25 }] }] })
  const t = check(w, '£0.01 stays in the bank (the cash comes out even once £1.52 is handed on): £0.01 left over from sharing.')
  assert.ok(w.pots.every(p => !p.payees.length))
  const nok = w.rows.find(r => r.staff_id === 'p1')
  assert.equal(nok.tip_share, 4.8)
  assert.equal(nok.tip_bank, 6.32)
  assert.equal(nok.tip_cash, -1.52)
  assert.equal(t.tips_handed_on, 1.52)
  assert.equal(t.tips_cash_left, 0)
  assert.equal(t.tips_bank_left, 0.01)
})
