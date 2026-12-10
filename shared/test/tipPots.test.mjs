import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanSurcharges, potSwitchSteps, tipsLeftShort, tipsLeftText } from '../tipPots.js'

test('cleanSurcharges: percentages to 2 decimal places', () => {
  assert.deepEqual(cleanSurcharges([{ name: 'Card fees', pct: 2.501 }]), [{ name: 'Card fees', pct: 2.5 }])
  assert.deepEqual(cleanSurcharges([{ name: 'Card fees', pct: '2.50' }]), [{ name: 'Card fees', pct: 2.5 }])
  assert.deepEqual(cleanSurcharges([{ name: 'Tax', pct: '12.345' }]), [{ name: 'Tax', pct: 12.35 }])
})

test('cleanSurcharges: 0%, blank and rounded-away rows are left out', () => {
  assert.deepEqual(cleanSurcharges([
    { name: 'Nothing', pct: 0 },
    { name: 'Blank', pct: '' },
    { name: 'Tiny', pct: 0.004 },
    { name: 'Not a number', pct: 'abc' },
    { name: 'Kept', pct: 1 },
  ]), [{ name: 'Kept', pct: 1 }])
})

test('cleanSurcharges: blank names become null, names are trimmed', () => {
  assert.deepEqual(cleanSurcharges([{ name: '  ', pct: 3 }, { pct: 4 }, { name: ' Fees ', pct: 5 }]),
    [{ name: null, pct: 3 }, { name: null, pct: 4 }, { name: 'Fees', pct: 5 }])
})

test('cleanSurcharges: the order is kept, and no list is an empty one', () => {
  assert.deepEqual(cleanSurcharges([{ name: 'B', pct: 20 }, { name: 'A', pct: 2 }]).map(s => s.name), ['B', 'A'])
  assert.deepEqual(cleanSurcharges(null), [])
  assert.deepEqual(cleanSurcharges(undefined), [])
})

test('potSwitchSteps: the steps that switch a pot back from a week, with each later On or Off made again', () => {
  const wc = w => 'w/c ' + w
  const tl = (...rows) => rows.map(([from, value]) => ({ from, value }))
  const bin = w => `open Bar in Tip pots, tap Delete tip pot and switch it off from w/c ${w}`
  const unused = 'Bar has never held money or been fed by a source before this week'
  const deleted = `. If ${unused}, Delete tip pot deletes it instead`
  const stop = `. If the panel offers Yes, delete instead, tap Cancel and stop there: ${unused}, so switching it back changes no week's tips, and deleting it would lose the pot`
  // Back to off from a week: the bin; a pot never used is deleted, which is
  // the undo (said as what happens, not as a choice).
  assert.deepEqual(potSwitchSteps('Bar', tl(['', false], ['B', true]), 'B', false, wc), [bin('B') + deleted])
  // Back to off with a later Off: the bin gives the pot that Off anyway, and
  // the "no pot" changes that Off left on the sources the bin sends back go;
  // a pot deleted instead needs nothing more.
  assert.deepEqual(potSwitchSteps('Bar', tl(['', false], ['B', true], ['C', false]), 'B', false, wc), [
    bin('B') + deleted + ', and nothing more needs doing',
    'Then, in Rule changes, remove the "no pot" change from w/c C of each source Delete tip pot sends back to another pot, where it has one',
  ])
  // Back to off with a later Off and On, so on this week after the steps: a
  // pot never used would be deleted, losing it and the later steps, so the
  // operator stops there.
  assert.deepEqual(potSwitchSteps('Bar', tl(['', false], ['B', true], ['C', false], ['D', true]), 'B', false, wc), [
    bin('B') + stop,
    'Then, in Rule changes, remove the "no pot" change from w/c C of each source Delete tip pot sends back to another pot, where it has one',
    'Then switch it on again from w/c D: tick On and its sources, and save from that week',
  ])
  // Back to on, off this week: one save with its sources.
  assert.deepEqual(potSwitchSteps('Bar', tl(['', true], ['B', false]), 'B', true, wc),
    ['open Bar in Tip pots, tick On and its sources, and save from w/c B'])
  // Back to on, on this week: the bin from the week first; a pot never used
  // would be deleted by it, and "open it again" could not be done, so the
  // operator stops there.
  assert.deepEqual(potSwitchSteps('Bar', tl(['', true], ['B', false], ['D', true]), 'B', true, wc),
    [bin('B') + ', as it is on this week' + stop, 'Then open it again, tick On and its sources, and save from w/c B'])
  // Later rows after the first are made again, each from its own week.
  assert.deepEqual(potSwitchSteps('Bar', tl(['', true], ['A', false], ['B', true], ['C', false], ['D', true]), 'A', true, wc), [
    bin('A') + ', as it is on this week' + stop, 'Then open it again, tick On and its sources, and save from w/c A',
    'Then switch it off again from w/c C with Delete tip pot', 'Then switch it on again from w/c D: tick On and its sources, and save from that week',
  ])
  // The rows in any order.
  assert.deepEqual(potSwitchSteps('Bar', tl(['D', true], ['B', false], ['', true]), 'B', true, wc),
    potSwitchSteps('Bar', tl(['', true], ['B', false], ['D', true]), 'B', true, wc))
})

// tipsLeftText(): the words only, from hand-made { totals, pots, tip_settled_in }
// (the figures are computeRotaWeek()'s, tested in api/test/rota-payout-unit.test.mjs).
const MINUS = '−'
const say = (totals, more = {}) => tipsLeftText({ totals, pots: [], tip_settled_in: 'cash', ...more })
const headOf = text => text.slice(0, text.indexOf(': '))
const bodyOf = text => text.slice(text.indexOf(': ') + 2, -1)

test('tipsLeftText: nothing when nothing stays either way', () => {
  assert.equal(say({ tips_cash_left: 0, tips_bank_left: 0, tips_taken_out: 0.5 }), null)
  assert.equal(say({}), null)
  assert.equal(tipsLeftText({}), null)
  assert.equal(tipsLeftText(null), null)
  assert.equal(say({ tips_cash_left: -0, tips_bank_left: -0 }), null)
  // A hand-on or a carry alone makes no line.
  assert.equal(say({ tips_cash_left: 0, tips_bank_left: 0, tips_handed_on: 56.44, tips_carry_out: 3.93 }), null)
})

test('tipsLeftText: each headline', () => {
  const head = (c, b, why) => headOf(say({ tips_cash_left: c, tips_bank_left: b, ...why }))
  assert.equal(head(0.51, 0, { tips_taken_out: 0.51 }), '£0.51 stays in the cash')
  assert.equal(head(-0.21, 0, { tips_added: 0.21 }), '£0.21 more paid in cash than the cash pots hold')
  assert.equal(head(0, 0.51, { tips_taken_out: 0.51 }), '£0.51 stays in the bank')
  assert.equal(head(0, -1.46, { tips_added: 1.46 }), '£1.46 more paid by bank than the bank pots hold')
  assert.equal(head(0.5, 0.01, { tips_taken_out: 0.51 }), '£0.50 stays in the cash and £0.01 in the bank')
  assert.equal(head(-0.21, -0.46, { tips_added: 0.67 }), '£0.21 more paid in cash and £0.46 more by bank than their pots hold')
  assert.equal(head(0.25, -0.46, { tips_added: 0.21 }), '£0.25 stays in the cash and £0.46 more paid by bank than the bank pots hold')
  assert.equal(head(-0.25, 0.46, { tips_taken_out: 0.21 }), '£0.25 more paid in cash than the cash pots hold and £0.46 stays in the bank')
})

test('tipsLeftText: money handed on goes with the channel differences are settled in', () => {
  const head = (totals, settle = 'cash') => headOf(say(totals, { tip_settled_in: settle }))
  assert.equal(say({ tips_cash_left: 0.51, tips_handed_on: 56.44, tips_taken_out: 0.5, tips_left_over: 0.01 }),
    '£0.51 stays in the cash (once £56.44 is handed on): £0.50 taken out, £0.01 left over from sharing.')
  assert.equal(head({ tips_cash_left: 0.5, tips_bank_left: 0.01, tips_handed_on: 1, tips_taken_out: 0.51 }),
    '£0.50 stays in the cash (once £1.00 is handed on) and £0.01 in the bank')
  assert.equal(say({ tips_cash_left: 0.51, tips_bank_left: -0.01, tips_handed_on: 56.44, tips_taken_out: 0.5, tips_left_over: 0.01, tips_paid_over: 0.01 }),
    '£0.51 stays in the cash (once £56.44 is handed on) and £0.01 more paid by bank than the bank pots hold: £0.50 taken out, £0.01 left over from sharing, rounding paid out £0.01 more than the pots.')
  assert.equal(head({ tips_cash_left: -0.71, tips_bank_left: -2, tips_handed_on: 56.04, tips_added: 2.71 }),
    '£0.71 more paid in cash (once £56.04 is handed on) and £2.00 more by bank than their pots hold')
  assert.equal(head({ tips_cash_left: -0.21, tips_handed_on: 3, tips_added: 0.21 }),
    '£0.21 more paid in cash than the cash pots hold (once £3.00 is handed on)')
  // The cash comes out even only because of it.
  assert.equal(say({ tips_bank_left: 6.82, tips_handed_on: 64.91, tips_unallocated_points: 6.82 }),
    '£6.82 stays in the bank (the cash comes out even once £64.91 is handed on): £6.82 held by spare points.')
  assert.equal(say({ tips_bank_left: 0.01, tips_handed_on: 1.52, tips_left_over: 0.01 }),
    '£0.01 stays in the bank (the cash comes out even once £1.52 is handed on): £0.01 left over from sharing.')
  assert.equal(head({ tips_bank_left: -12, tips_handed_on: 12, tips_typed_over: 12 }),
    '£12.00 more paid by bank than the bank pots hold (the cash comes out even once £12.00 is handed on)')
  // Settled in bank (computeRotaWeek() never hands on there, but the words key on tip_settled_in).
  assert.equal(head({ tips_bank_left: 0.51, tips_handed_on: 1, tips_taken_out: 0.51 }, 'bank'),
    '£0.51 stays in the bank (once £1.00 is handed on)')
  assert.equal(head({ tips_cash_left: 0.51, tips_handed_on: 1, tips_taken_out: 0.51 }, 'bank'),
    '£0.51 stays in the cash (the bank comes out even once £1.00 is handed on)')
})

test('tipsLeftText: each reason, and none of them claims a carry', () => {
  const one = (key, v, more) => bodyOf(say({ tips_cash_left: 0.01, [key]: v }, more))
  assert.equal(one('tips_taken_out', 0.5), '£0.50 taken out')
  assert.equal(one('tips_left_over', 0.01), '£0.01 left over from sharing')
  assert.equal(one('tips_set_aside', 0.5), '£0.50 more taken off with ' + MINUS + ' than given out with +')
  assert.equal(one('tips_set_aside', -0.5), '£0.50 more given out with + than taken off with ' + MINUS)
  assert.equal(one('tips_unallocated_points', 14.91), '£14.91 held by spare points')
  assert.equal(one('tips_added', 5), '£5.00 added')
  assert.equal(one('tips_paid_over', 0.71), 'rounding paid out £0.71 more than the pots')
  assert.equal(one('tips_floored', 20.2), '£20.20 not taken off because nobody\'s tips go below £0.00')
  // Manual pots by name: one pot, or more than one.
  const kitchen = { name: 'Kitchen tips', distribution: 'manual', difference: -10 }
  const bar = { name: 'Bar tips', distribution: 'manual', difference: -5 }
  const points = { name: 'Floor', distribution: 'points', difference: -0.01 }
  assert.equal(one('tips_not_shared', 10, { pots: [kitchen, points] }), '£10.00 still to share in Kitchen tips')
  assert.equal(one('tips_not_shared', 15, { pots: [kitchen, bar] }), '£15.00 still to share in pots shared by hand')
  const over = { name: 'Bar tips', distribution: 'manual', difference: 1.46 }
  const over2 = { name: 'Kitchen tips', distribution: 'manual', difference: 1.54 }
  assert.equal(one('tips_typed_over', 1.46, { pots: [over, kitchen] }), 'shares typed for Bar tips come to £1.46 more than the pot')
  assert.equal(one('tips_typed_over', 3, { pots: [over, over2] }), 'shares typed by hand come to £3.00 more than their pots')
  // No phrase says anything carries: the Tips in line says what does.
  const all = say({ tips_cash_left: 9, tips_taken_out: 1, tips_left_over: 1, tips_not_shared: 1, tips_set_aside: 1,
    tips_unallocated_points: 1, tips_added: 1, tips_paid_over: 1, tips_typed_over: 1, tips_floored: 1,
    tips_carried_in: 5, tips_carry_out: 7 }, { pots: [kitchen, over] })
  assert.doesNotMatch(all, /carr/)
  assert.doesNotMatch(say({ tips_cash_left: -0.5, tips_set_aside: -0.5, tips_carried_in: 0.5 }), /carr/)
})

test('tipsLeftText: one piece per reason when the body is split on commas', () => {
  const text = say({ tips_cash_left: 9, tips_taken_out: 1, tips_left_over: 2, tips_not_shared: 3, tips_set_aside: 4,
    tips_unallocated_points: 5, tips_added: 0.5, tips_paid_over: 0.25, tips_typed_over: 0.75, tips_floored: 1.5 },
  { pots: [{ name: 'Kitchen tips', distribution: 'manual', difference: -3 }, { name: 'Bar tips', distribution: 'manual', difference: 0.75 }] })
  assert.equal(bodyOf(text).split(', ').length, 9)
})

test('tipsLeftText: the reasons in order: the way the total goes first, then by size, then the table\'s order', () => {
  // Above 0: the positive reasons by size, then the negative ones by size.
  assert.equal(bodyOf(say({ tips_cash_left: 3, tips_taken_out: 1, tips_left_over: 2, tips_added: 0.5, tips_floored: 0.75, tips_unallocated_points: 0.25 })),
    '£2.00 left over from sharing, £1.00 taken out, £0.25 held by spare points, £0.75 not taken off because nobody\'s tips go below £0.00, £0.50 added')
  // Below 0: the negative reasons first.
  assert.equal(bodyOf(say({ tips_cash_left: -1, tips_taken_out: 1, tips_added: 0.5, tips_paid_over: 1.5 })),
    'rounding paid out £1.50 more than the pots, £0.50 added, £1.00 taken out')
  // A tie keeps the table's order.
  assert.equal(bodyOf(say({ tips_cash_left: 2, tips_left_over: 1, tips_taken_out: 1 })), '£1.00 taken out, £1.00 left over from sharing')
  // The two channels cancel: every reason by size.
  assert.equal(bodyOf(say({ tips_cash_left: 1, tips_bank_left: -1, tips_added: 2, tips_taken_out: 0.5, tips_left_over: 1.5 })),
    '£2.00 added, £1.50 left over from sharing, £0.50 taken out')
})

test('tipsLeftText: every amount goes through the formatter, £0.00 in the floor phrase too', () => {
  const eur = n => 'EUR ' + n.toFixed(2)
  assert.equal(tipsLeftText({ totals: { tips_cash_left: 29.81, tips_taken_out: 50, tips_left_over: 0.01, tips_floored: 20.2, tips_handed_on: 1 }, pots: [] }, eur),
    'EUR 29.81 stays in the cash (once EUR 1.00 is handed on): EUR 50.00 taken out, EUR 0.01 left over from sharing, EUR 20.20 not taken off because nobody\'s tips go below EUR 0.00.')
})

test('tipsLeftShort: amber only for what the pots and the tips carried in that + gave out don\'t cover', () => {
  const short = totals => tipsLeftShort({ totals })
  // Nothing paid beyond the pots.
  assert.equal(short({}), false)
  assert.equal(tipsLeftShort(null), false)
  assert.equal(short({ tips_cash_left: 0.51, tips_bank_left: 0.01 }), false)
  // Rounding or an Add paid beyond the pots, in either channel.
  assert.equal(short({ tips_cash_left: -0.21, tips_paid_over: 0.71, tips_taken_out: 0.5 }), true)
  assert.equal(short({ tips_bank_left: -1.46, tips_added: 1.46 }), true)
  // + gives out what earlier weeks carried in: kept back then, so not short.
  assert.equal(short({ tips_cash_left: -0.5, tips_set_aside: -0.5, tips_carried_in: 3.93 }), false)
  assert.equal(short({ tips_bank_left: -1, tips_set_aside: -1, tips_carried_in: 1 }), false)
  // ... but + beyond what was carried in, or with nothing (or less than
  // nothing) carried in, is.
  assert.equal(short({ tips_cash_left: -1, tips_set_aside: -1, tips_carried_in: 0.6 }), true)
  assert.equal(short({ tips_cash_left: -0.5, tips_set_aside: -0.5 }), true)
  assert.equal(short({ tips_cash_left: -0.5, tips_set_aside: -0.5, tips_carried_in: -0.5 }), true)
  // − taps set aside cover nothing.
  assert.equal(short({ tips_cash_left: -0.21, tips_set_aside: 0.5, tips_carried_in: 3, tips_paid_over: 0.71 }), true)
  // The carry covers the + only: rounding on top of it is still short, in
  // either channel.
  assert.equal(short({ tips_cash_left: -0.8, tips_set_aside: -0.5, tips_carried_in: 3, tips_paid_over: 0.3 }), true)
  assert.equal(short({ tips_cash_left: -0.5, tips_bank_left: -0.3, tips_set_aside: -0.5, tips_carried_in: 3, tips_paid_over: 0.3 }), true)
  // Money staying in one channel doesn't cover a shortfall in the other's
  // count: only what is short is weighed against the carry.
  assert.equal(short({ tips_cash_left: -0.5, tips_bank_left: 0.4, tips_set_aside: -0.5, tips_carried_in: 3 }), false)
  // Pence, so float sums don't tip it.
  assert.equal(short({ tips_cash_left: -0.3, tips_set_aside: -(0.1 + 0.2), tips_carried_in: 0.3 }), false)
})
