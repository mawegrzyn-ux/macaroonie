// The Order tab of Supplier orders in words (admin/src/components/purchasing/orderWords.js):
// what waits, what a list says about its next deliveries, an order being filled in and one just
// ordered, and how a typed number is read. No database.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  barWaits, barWords, begun, deliveriesWaiting, detailChanges, filledWords, formSays, homeSays, itemFacts, listDeliveries, nextToOrder,
  numberFrom, orderLabel, partDetails, placedSays, reviewWaits, savesSay, sendHint, shortOf, suggestWords, toFinish, unsentWords, usualLabel, usualWords,
} from '../../admin/src/components/purchasing/orderWords.js'

const at = new Date('2026-12-23T10:00:00Z')   // a Wednesday, 10:00 in London
const s = (name, next_delivery, cutoff_time, lead_days = 1) => ({ id: name, name, next_delivery, cutoff_time, lead_days })
const kitchen = { id: 'k', name: 'Kitchen', timezone: 'Europe/London', suppliers: [s('Harbour Fish', '2026-12-26', '11:00:00'), s('Market Greens', '2026-12-24', '14:00:00')] }
const dry = { id: 'd', name: 'Dry store', timezone: 'Europe/London', suppliers: [s('Thames', '2026-12-28', null, 2)] }

test('a typed number is read as every amount is, but one comma is the decimal point', () => {
  assert.deepEqual(numberFrom('12,50'), { text: '12,50', value: 12.5 })
  assert.deepEqual(numberFrom('£1,240.50'), { text: '1,240.50', value: 1240.5 })
  // A weight off a scale: never a thousand times too much.
  assert.equal(numberFrom('2,345').value, 2.345)
  assert.equal(numberFrom('1,').value, 1)
  assert.equal(numberFrom('1,000,000').value, 1000000)
  assert.equal(numberFrom('0,125').value, 0.125)
  assert.equal(numberFrom(',5').value, 0.5)
  assert.equal(numberFrom('0.125').value, 0.125)
  assert.equal(numberFrom('5.').value, 5)
  assert.deepEqual(numberFrom(''), { text: '', value: null })
  assert.deepEqual(numberFrom('.'), { text: '.', value: null })
  // A key the box doesn't take leaves what is in it.
  assert.equal(numberFrom('abc'), null)
  assert.equal(numberFrom('1.2.3'), null)
  // Below zero only where it can be: a freezer.
  assert.equal(numberFrom('-18,5', { minus: true }).value, -18.5)
  assert.deepEqual(numberFrom('-', { minus: true }), { text: '-', value: null })
  assert.equal(numberFrom('-5').value, 5)
})

test('what waits: orders to send, due and late; a draft nobody began is no work', () => {
  const orders = [
    { status: 'to_send', delivery_date: '2026-12-30' }, { status: 'sent', delivery_date: '2026-12-23' },
    { status: 'sent', delivery_date: '2026-12-22' }, { status: 'sent', delivery_date: '2026-12-24' },
  ]
  assert.equal(deliveriesWaiting(orders, '2026-12-23'), 3)
  assert.equal(deliveriesWaiting(undefined, '2026-12-23'), 0)
  assert.deepEqual(begun([{ line_count: 0 }, { line_count: 2 }, { line_count: 0, return_note: 'Too much' }]).length, 2)
  // The one to order for first is the one to finish first.
  assert.deepEqual(toFinish([{ list_id: 'd', line_count: 1 }, { list_id: null, line_count: 1 }, { list_id: 'k', line_count: 1 }], [dry, kitchen], at).map(d => d.list_id), ['k', 'd', null])
})

test('the sentence on the Order tab', () => {
  const lists = [dry, kitchen]
  assert.equal(homeSays({ lists, requests: [1, 2], unsent: [1, 2, 3, 4, 5], drafts: [{ line_count: 1 }], canApprove: true }, at), '2 orders to approve, 5 not sent yet and 1 to finish.')
  assert.equal(homeSays({ lists, requests: [1] }, at), '1 order waiting for approval.')
  assert.equal(homeSays({ lists, drafts: [{ line_count: 3 }] }, at), '1 order to finish.')
  assert.equal(homeSays({ lists }, at), 'Nothing is waiting. Next is Market Greens: order by 14:00 today for Thu 24 Dec.')
  assert.equal(homeSays({ lists: [{ id: 'x', timezone: 'Europe/London', suppliers: [] }], canOrder: true }, at), 'Nothing is waiting. Pick a list to order from.')
  assert.equal(homeSays({ lists: [] }, at), 'Order from your suppliers, and book in what arrives.')
  assert.equal(homeSays({}, at), '')
})

test('orders not sent say whose, and which emails need a look', () => {
  assert.equal(unsentWords([{ supplier_name: 'A' }, { supplier_name: 'A' }, { supplier_name: 'B', email_status: 'failed', send_error: 'No' }]), "A and B. 1 email didn't go.")
  assert.equal(unsentWords([{ supplier_name: 'A', email_status: 'unsure', send_error: 'Cut off' }]), 'A. 1 email may not have gone: check.')
})

test('a list says each next delivery and the time to order by, the first to order for on top', () => {
  const { rows, more } = listDeliveries(kitchen, at, 1)
  assert.deepEqual(rows, [{ id: 'Market Greens', name: 'Market Greens', day: 'Thu 24 Dec', by: 'order by 14:00 today', today: true }])
  assert.equal(more, 1)
  assert.equal(nextToOrder([dry, kitchen], at).list.id, 'k')
  assert.equal(nextToOrder([{ id: 'x', suppliers: [] }], at), null)
})

test('an order being filled in, sent back or waiting', () => {
  const when = () => '23 Dec, 10:00'
  assert.match(formSays({ status: 'draft', can_edit: true }, when), /saved as you type/)
  assert.equal(formSays({ status: 'requested', requested_by: 'Sam', requested_at: 'x', can_place: true }, when), 'Asked for by Sam on 23 Dec, 10:00. Check it, change what you need, then order it.')
  assert.equal(formSays({ status: 'draft', return_note: 'No', returned_by: 'Jo', can_edit: true }, when), 'Sent back by Jo. Change it, then send it for approval again.')
  assert.deepEqual(savesSay({ failed: 2, busy: 1 }), { tone: 'late', text: '2 items not saved' })
  assert.equal(savesSay({ busy: 1 }).text, 'Saving')
  assert.equal(savesSay({}).text, 'Saved')
})

test('what is known about an item, in one line', () => {
  const it = { base_unit: 'g', par_base: 1000, stock: { on_hand: 300, on_order: 500, used_7d: 0 }, last: { qty: 8, pack_label: 'Box · 1 kg', delivery_date: '2026-12-22' } }
  assert.equal(itemFacts(it), 'On hand 300 g, usual 1 kg, 500 g on its way')
  assert.equal(itemFacts(it, { quote: { supplier_name: 'Market Greens', pack_label: 'Bunch · 100 g' }, view: { supplier: true, last: true }, suggested: 5 }),
    'From Market Greens, on hand 300 g, usual 1 kg, 500 g on its way, last time 8 (Box, 1 kg) for Tue 22 Dec, suggested 5')
  assert.equal(itemFacts({ base_unit: 'each', par_base: 96, stock: { on_hand: null } }, { counted: false }), 'Usual 96 each')
  assert.equal(itemFacts({ base_unit: 'each', par_base: 24, stock: { on_hand: 5 } }, { said: true }), 'On hand 5 each', 'its button says it, in packs')
  assert.equal(itemFacts({ base_unit: 'each', par_base: null, stock: { on_hand: null } }), 'Not counted yet')
})

test('the usual amounts: the button, how they are read, and what filling them in did', () => {
  assert.equal(usualLabel(7, 'up_to'), 'Needs 7 packs')
  assert.equal(usualLabel(10, 'order'), 'Usual 10 packs')
  assert.equal(usualLabel(1, 'order'), 'Usual 1 pack')
  assert.match(usualWords({ par_mode: 'up_to', sees_stock: true }), /taken off it\. Change that on the Stock page/)
  assert.match(usualWords({ par_mode: 'order', par_mode_venue: 'up_to' }), /your role can't see Stock/)
  assert.equal(usualWords({}), '')
  assert.equal(filledWords(1, 'order'), 'Filled in 1 item with the usual amount. Change what you need.')
  assert.match(filledWords(0, 'up_to'), /^Nothing to fill in/)
})

test('Suggest says once what it filled in and why', () => {
  const note = { supplier: 'Market Greens', arrives: '2026-12-24', after: '2026-12-26', same: 2, none: ['Red chillies'] }
  assert.equal(suggestWords(note, 3), 'Suggested 3 amounts from Market Greens, to arrive Thu 24 Dec and last until Sat 26 Dec: what sales should use until then, less what is here and on its way. Check them, then OK them. Nothing is saved until you do. 2 items were already right. Nothing suggested for Red chillies: no sales use in four weeks and no usual amount.')
  assert.match(suggestWords({ ...note, same: 1, enough: 5 }, 3), / 1 item was already right\. 5 items need none\. /)
  assert.equal(suggestWords({ ...note, same: 0, none: [] }, 0), 'Suggested from Market Greens, to arrive Thu 24 Dec and last until Sat 26 Dec.')
})

test('the bar: suppliers, the total, what is under a minimum, and why it waits', () => {
  const g = (name, total, subtotal, min_order, lines = 1) => ({ supplier: { id: name, name, min_order }, lines: Array(lines).fill({}), totals: total == null ? null : { total, subtotal } })
  assert.deepEqual(barWords([]), { main: 'Nothing picked yet', parts: [] })
  const b = barWords([g('A', 12, 10, 40, 2), g('B', 90, 90, 60)])
  assert.equal(b.main, '3 items from 2 suppliers, £102.00 with VAT')
  assert.deepEqual(b.parts.map(p => [p.text, p.short]), [['A £12.00, £30.00 under their minimum', true], ['B £90.00', false]])
  // Without prices in the role: how many, never how much.
  assert.deepEqual(barWords([g('A', null, null, 40)]), { main: '1 item from 1 supplier', parts: [{ id: 'A', short: false, text: 'A 1 item' }] })
  assert.equal(shortOf(g('A', 48, 40, 40)), 0)
  assert.equal(barWaits({ gone: ['Limes'], waiting: 2 }), "Limes can't be ordered: pick another price or take it off.")
  assert.equal(barWaits({ waiting: 1 }), '1 amount filled in for you: OK it or change it first.')
  assert.equal(barWaits({}), '')
})

test('the review: who it orders from, how it goes, and why it waits', () => {
  assert.equal(orderLabel([{ supplier: { name: 'Market Greens' } }]), 'Order from Market Greens')
  assert.equal(orderLabel([{}, {}]), 'Order from 2 suppliers')
  assert.equal(sendHint({ send_method: 'email', email: 'a@b.test' }), 'It is emailed to a@b.test.')
  assert.match(sendHint({ send_method: 'email' }), /send it yourself/)
  assert.match(sendHint({ send_method: 'pdf' }), /You send them the PDF/)
  assert.equal(reviewWaits({ blocked: ['A'], unanswered: ['B'] }), 'Look at the delivery day of A first.')
  assert.equal(reviewWaits({ unanswered: ['B'] }), 'Say what to do about the order already open with B first.')
  assert.equal(reviewWaits({}), '')
})

test('ordered: what is new, and what each email did since', () => {
  const r = { added_to: ['c'], purchase_orders: [{ id: 'a', status: 'to_send' }, { id: 'b', status: 'to_send' }, { id: 'c', status: 'to_send' }], results: [{ id: 'a', queued: true }, { id: 'b' }, { id: 'c', queued: true }] }
  assert.equal(placedSays(r), '2 new orders and added to 1 order already open. 2 are being emailed. 1 is yours to send.')
  assert.equal(placedSays(r, { a: { status: 'sent', email: { status: 'sent' } }, c: { status: 'to_send', email: { status: 'failed' } } }),
    "2 new orders and added to 1 order already open. 1 didn't get emailed: see what to do below. 1 is emailed. 1 is yours to send.")
  assert.equal(placedSays({ purchase_orders: [{ id: 'a', status: 'to_send' }], results: [{ id: 'a', queued: true }] }), '1 new order. It is being emailed.')
})

test('a supplier\'s part of a request: the day it is for, the day asked for, the note, and what was changed', () => {
  const farm = { id: 'f', name: 'Farm', next_delivery: '2026-12-26', driver_instructions: 'Ring the bell' }
  const o = (options, suggested) => ({ today: '2026-12-23', supplier_options: options ? { f: options } : {}, suggested_for: suggested ? { f: suggested } : {} })
  // Nothing said: their next delivery and the driver instructions.
  assert.deepEqual(partDetails(o(), farm), { day: '2026-12-26', asked: null, by: null, agreed: null, notes: 'Ring the bell' })
  // A note the request cleared stays empty; an approver's day keeps the one asked for beside it.
  const was = partDetails(o({ delivery_date: '2026-12-29', asked_date: '2026-12-28', day_set_by: 'Ann', notes: null }), farm)
  assert.deepEqual(was, { day: '2026-12-29', asked: '2026-12-28', by: 'Ann', agreed: null, notes: '' })
  // An agreement is for its own day: not for the one suggested for since.
  const agreed = { delivery_date: '2026-12-27', agreed: { day_agreed_with: 'Sam' } }
  assert.deepEqual(partDetails(o(agreed), farm).agreed, { with: 'Sam' })
  assert.equal(partDetails(o(agreed, '2026-12-30'), farm).agreed, null)
  // Only what changed is sent.
  assert.equal(detailChanges(was, was), null)
  assert.deepEqual(detailChanges(was, { ...was, day: '2026-12-30' }), { delivery_date: '2026-12-30' })
  assert.deepEqual(detailChanges(was, { ...was, notes: ' Side door ' }), { notes: 'Side door' })
  assert.deepEqual(detailChanges(was, { ...was, agreed: { with: '' } }), { delivery_date: '2026-12-29' })
})
