// The online order emails as guest email kinds (shared/emails/ordering.js;
// the email designer's PR 2): the job types' kinds, the fields, the lines and
// totals. The registry's own checks (every kind's fields and built-in) are the
// emails area's, in shared/test/emails-registry.test.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as mod from '../emails/ordering.js'
import { KINDS } from '../emails/index.js'
import { designToMjml } from '../emailMjml.js'

const BRAND = { name: 'Thai Garden', legal_name: 'Thai Garden Ltd', origin: 'https://thaigarden.test', privacy_link: '/privacy', year: 2026, legal: ['Thai Garden Ltd'], colours: {} }

test('ordering: the job types\' kinds, fields on the venue\'s clock, the payment and refund lines per kind, the lines and totals', () => {
  assert.deepEqual(Object.entries(mod.KIND_OF_JOB), [['order_confirmation', 'order.confirmation'], ['order_ready', 'order.ready'], ['order_sent', 'order.sent'], ['order_cancelled', 'order.cancelled']])
  for (const id of Object.values(mod.KIND_OF_JOB)) assert.equal(KINDS[id]?.venue, true, id)
  const order = {
    order_number: 7, promised_at: '2026-07-03T17:30:00Z', is_asap: false, guest_name: 'Ann', allergy_note: '', currency: 'GBP',
    payment_method: 'pay_at_venue', payment_status: 'unpaid', refunded_pence: 0, cancel_reason: null,
    subtotal_pence: 1500, tip_pence: 0, total_pence: 1450, charges: [{ name: 'bag', amount_pence: 50, vat_rate: 20, vat_pence: 8 }],
  }
  const venue = { name: 'Soho', address_line1: '1 Road', city: 'London', postcode: 'W1', timezone: 'Europe/London' }
  const ordering = { collection_instructions: 'Side door', confirmation_note: null }
  const f = (kindId, over = {}) => mod.fieldsFor({ kindId, order: { ...order, ...over }, venue, ordering, orderLink: 'https://thai.test/order/status/tok' })
  const placed = f('order.confirmation')
  assert.equal(placed.collect_time, '18:30')
  assert.equal(placed.collect_day, 'Friday 3 July')
  assert.equal(placed.collect_words, 'at')
  assert.equal(placed.order_number, '7')
  assert.equal(placed.order_link, 'https://thai.test/order/status/tok')
  assert.equal(placed.payment_line, 'Please pay when you collect.')
  assert.equal(placed.collection_instructions, 'Side door')
  assert.equal(placed.confirmation_note, '')
  assert.equal(placed.venue_address, '1 Road, London, W1')
  assert.equal(f('order.confirmation', { is_asap: true }).collect_words, 'from')
  assert.equal(f('order.confirmation', { payment_status: 'paid' }).payment_line, 'Paid online.')
  assert.equal(f('order.ready', { payment_status: 'paid' }).payment_line, '', 'the ready email does not say paid')
  assert.equal(f('order.ready').payment_line, 'Please pay when you collect.')
  assert.equal(f('order.cancelled').payment_line, '')
  assert.equal(f('order.cancelled').refund_line, '')
  assert.equal(f('order.cancelled', { refunded_pence: 1450 }).refund_line, 'We have refunded £14.50. It can take a few days to reach your account.')
  assert.equal(mod.fieldsFor({ kindId: 'order.ready', order, venue: { timezone: 'Not/AZone' } }).collect_time, '17:30', 'UTC when the zone is not one')
  // Every field a kind fills is one of its own.
  for (const id of Object.values(mod.KIND_OF_JOB)) {
    const keys = new Set(KINDS[id].fields.map(x => x.key))
    const day = id === 'order.sent' ? ['deliver_day', 'deliver_time', 'delivery_address'] : ['collect_day', 'collect_time', 'collect_words']
    for (const k of ['guest_name', 'order_number', ...day, 'order_link']) assert.ok(keys.has(k), id + ' has ' + k)
  }

  const items = [
    { qty: 2, name: 'Pad thai', options: [{ label: 'Chicken' }], line_total_pence: 1000, vat_rate: '20.00', vat_pence: 167, note: 'No egg' },
    { qty: 1, name: 'Deal', options: [], line_total_pence: 500, vat_rate: '0.00', vat_pence: 0, parts: [{ name: 'Rice' }, { name: 'Rice' }, { name: 'Curry', options: [{ label: 'Tofu' }] }] },
  ]
  const [part] = mod.detailsFor({ order, items, promotions: [{ name: 'Offer', code: null, discount_pence: 100 }] })
  assert.equal(part.type, 'lines')
  assert.deepEqual(part.lines.map(l => [l.qty, l.name, l.amount, l.sub]), [
    [2, 'Pad thai', '£10.00', ['Chicken', 'Note: No egg']],
    [1, 'Deal', '£5.00', ['2 x Rice', 'Curry (Tofu)']],
  ])
  assert.deepEqual(part.totals.map(t => [t.label, t.amount, t.kind ?? null, t.option ?? null]), [
    ['Subtotal', '£15.00', null, null],
    ['Offer', '-£1.00', 'discount', null],
    ['bag', '£0.50', null, null],
    ['Total', '£14.50', 'total', null],
    ['Includes VAT at 20%', '£1.75', 'small', 'show_vat'],
  ])
  const k = KINDS['order.confirmation']
  const draw = options => designToMjml({ kind: k, design: { v: 1, blocks: [{ id: 'd', type: 'details', data: { options } }] }, subject: 'S', brand: BRAND, fields: placed, details: [part] }).text
  assert.ok(draw({}).includes('Includes VAT at 20%'), 'VAT shown by default')
  assert.ok(!draw({ show_vat: false }).includes('Includes VAT'), 'and hidden by the option')
})

test('ordering: a gift voucher part (O1) in the payment line and the totals', () => {
  const order = {
    order_number: 8, promised_at: '2026-07-03T17:30:00Z', is_asap: true, guest_name: 'Ann', currency: 'GBP',
    payment_method: 'pay_at_venue', payment_status: 'unpaid', refunded_pence: 0,
    subtotal_pence: 2000, tip_pence: 0, total_pence: 2000, voucher_pence: 500, paid_pence: 500,
  }
  const venue = { name: 'Soho', timezone: 'Europe/London' }
  const f = (kindId, over = {}) => mod.fieldsFor({ kindId, order: { ...order, ...over }, venue, ordering: {}, orderLink: '' }).payment_line
  // Part by voucher, the rest at the counter: the amount left is named.
  assert.equal(f('order.confirmation'), 'Please pay \u00a315.00 when you collect.')
  assert.equal(f('order.ready'), 'Please pay \u00a315.00 when you collect.')
  // Part by voucher and no method chosen (the order's method is the voucher's): still asked to pay the rest.
  assert.equal(f('order.confirmation', { payment_method: 'gift_voucher' }), 'Please pay \u00a315.00 when you collect.')
  // Paid: by vouchers alone, or by a card with a voucher.
  assert.equal(f('order.confirmation', { payment_method: 'gift_voucher', payment_status: 'paid', voucher_pence: 2000, paid_pence: 2000 }), 'Paid by gift voucher.')
  assert.equal(f('order.confirmation', { payment_method: 'stripe', payment_status: 'paid', paid_pence: 2000 }), 'Paid online and by gift voucher.')
  assert.equal(f('order.ready', { payment_status: 'paid', paid_pence: 2000 }), '', 'the ready email does not say paid')
  // Without a voucher, the words are as before.
  assert.equal(f('order.confirmation', { voucher_pence: 0, paid_pence: 0 }), 'Please pay when you collect.')
  assert.equal(f('order.confirmation', { voucher_pence: 0, paid_pence: 2000, payment_status: 'paid', payment_method: 'stripe' }), 'Paid online.')
  // The card paid its part and the only voucher was put back before the order
  // was placed (voucher_pence 0): what is still due is named all the same.
  assert.equal(f('order.confirmation', { payment_method: 'stripe', voucher_pence: 0, paid_pence: 1500 }), 'Please pay \u00a35.00 when you collect.')
  assert.equal(f('order.ready', { payment_method: 'stripe', voucher_pence: 0, paid_pence: 1500 }), 'Please pay \u00a35.00 when you collect.')

  // A refund says apart what went to the guest's account and what went back on gift vouchers.
  const r = over => mod.fieldsFor({ kindId: 'order.cancelled', order: { ...order, ...over }, venue, ordering: {}, orderLink: '' }).refund_line
  assert.equal(r({ refunded_pence: 2000, voucher_refunded_pence: 500, voucher_refunds: 1 }),
    'We have refunded \u00a315.00. It can take a few days to reach your account. We have put \u00a35.00 back on your gift voucher.')
  assert.equal(r({ refunded_pence: 500, voucher_refunded_pence: 500, voucher_refunds: 1 }), 'We have put \u00a35.00 back on your gift voucher.')
  assert.equal(r({ refunded_pence: 2000, voucher_refunded_pence: 2000, voucher_refunds: 2 }), 'We have put \u00a320.00 back on your gift vouchers.')
  assert.equal(r({ refunded_pence: 1500 }), 'We have refunded \u00a315.00. It can take a few days to reach your account.')

  const [block] = mod.detailsFor({ order, items: [] })
  const labels = block.totals.map(t => t.label)
  assert.deepEqual(labels, ['Subtotal', 'Total', 'Paid by gift voucher'])
  assert.equal(block.totals[2].amount, '-\u00a35.00')
  assert.ok(!mod.detailsFor({ order: { ...order, voucher_pence: 0 } })[0].totals.some(t => t.label === 'Paid by gift voucher'))
})

test('ordering: a delivery has its own confirmation and an on its way email, with the address and who to pay', () => {
  const order = {
    order_number: 9, promised_at: '2026-12-31T18:30:00Z', is_asap: false, guest_name: 'Ann', currency: 'GBP', fulfilment: 'delivery',
    delivery: { line1: '1 High Street', line2: 'Flat 2', town: 'Ware', postcode: 'SG12 9DP', instructions: 'Blue door' },
    payment_method: 'pay_at_venue', payment_status: 'unpaid', refunded_pence: 0, subtotal_pence: 2000, tip_pence: 0, total_pence: 2300,
    charges: [{ name: 'Delivery', label: 'Delivery', amount_pence: 300, vat_rate: 20, vat_pence: 50 }],
  }
  assert.equal(mod.kindOfJob('order_confirmation', order), 'order.delivery')
  assert.equal(mod.kindOfJob('order_confirmation', { fulfilment: 'collection' }), 'order.confirmation')
  assert.equal(mod.kindOfJob('order_sent', order), 'order.sent')
  assert.equal(mod.kindOfJob('order_cancelled', order), 'order.cancelled')
  assert.equal(mod.kindOfJob('nonsense', order), null)
  const venue = { name: 'Ware', timezone: 'Europe/London' }
  const f = (kindId, over = {}) => mod.fieldsFor({ kindId, order: { ...order, ...over }, venue, ordering: { delivery_instructions: 'We ring the bell.' }, orderLink: 'https://thai.test/o' })
  const placed = f('order.delivery')
  assert.equal(placed.delivery_address, '1 High Street, Flat 2, Ware, SG12 9DP')
  assert.equal(placed.deliver_day, 'Thursday 31 December')
  assert.equal(placed.deliver_time, '18:30')
  assert.equal(placed.delivery_note, 'We ring the bell.')
  assert.equal(placed.payment_line, 'Please pay the driver.')
  assert.equal(f('order.sent', { paid_pence: 300 }).payment_line, 'Please pay the driver \u00a320.00.')
  assert.equal(f('order.delivery', { payment_status: 'paid' }).payment_line, 'Paid online.')
  assert.equal(f('order.sent', { payment_status: 'paid' }).payment_line, '')
  for (const id of ['order.delivery', 'order.sent']) {
    const { text } = designToMjml({ kind: KINDS[id], design: KINDS[id].builtIn.design, subject: 'S', brand: BRAND, fields: f(id), details: mod.detailsFor({ order, items: [] }) })
    assert.match(text, /1 High Street, Flat 2, Ware, SG12 9DP/, id)
    assert.doesNotMatch(text, /[Cc]ollect/, id + ' never says collect')
  }
})
