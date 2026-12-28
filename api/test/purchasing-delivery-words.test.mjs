// The Deliveries side of Supplier orders in words (admin/src/components/purchasing/deliveryWords.js),
// and what is kept of a delivery being booked in (receiveKeep.js). No database.

import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import {
  bookingLeft, creditsBySupplier, invoiceSays, readOver, bookingSays, cardWords, checkSays, deliveriesSays, deliveryGroups, emailSays, itsNo, lineCame, nearDay, nearTime,
  nextStep, orderNo, orderSays, packSplit, packWords, poLateness, returnSays, returnsSays, tempProblem,
} from '../../admin/src/components/purchasing/deliveryWords.js'
import {
  beforeAgain, dropKept, formFromKept, formToKeep, keep, keepKey, keptFor, keptNew, readKept, takenSays,
} from '../../admin/src/components/purchasing/receiveKeep.js'
import { gotIn, sameDelivery } from '../../admin/src/components/purchasing/receiveAgain.js'

const now = { date: '2026-12-23', time: '10:00' }
const tz = 'Europe/London'
const po = (x = {}) => ({
  id: 'p1', number: 10, supplier_name: 'Market Greens', supplier_email: 'orders@greens.test', status: 'sent', delivery_date: '2026-12-23',
  cutoff_time: '14:00', lead_days: 1, delivery_days: [], timezone: tz, line_count: 2, total: 19.9, lines: [], ...x,
})

test('an order and a pack are said as people say them', () => {
  assert.equal(orderNo(10), 'Order 10')
  assert.equal(itsNo(po()), 'order 10')
  assert.equal(itsNo(po({ no_order: true, number: 21 })), 'delivery 21')
  assert.equal(packWords('Bag · 1 kg'), 'Bag, 1 kg')
  assert.equal(packWords(null), '')
  // In a column of its own: the name, and the size under it.
  assert.deepEqual(packSplit('Box · 10 kg'), ['Box', '10 kg'])
  assert.deepEqual(packSplit('Case · 6 × 2.95 kg'), ['Case', '6 × 2.95 kg'])
  assert.deepEqual(packSplit('Loose'), ['Loose', ''])
  assert.deepEqual(packSplit(null), ['', ''])
})

test('days near today have their names, a time is the venue\'s', () => {
  assert.equal(nearDay('2026-12-23', now), 'today')
  assert.equal(nearDay('2026-12-24', now), 'tomorrow')
  assert.equal(nearDay('2026-12-22', now), 'yesterday')
  assert.equal(nearDay('2026-12-28', now), 'Mon 28 Dec')
  assert.equal(nearTime('2026-12-23T00:30:00Z', now, tz), 'today at 00:30')
  assert.equal(nearTime('2026-12-23T00:30:00Z', now, 'America/New_York'), 'yesterday at 19:30')
})

test('late is the day gone for one sent, the cut-off gone for one to send', () => {
  assert.equal(poLateness(po({ delivery_date: '2026-12-22' }), now), 'book_in')
  assert.equal(poLateness(po(), now), null)
  assert.equal(poLateness(po({ status: 'to_send', delivery_date: '2026-12-24' }), now), null)
  assert.equal(poLateness(po({ status: 'to_send', delivery_date: '2026-12-24' }), { ...now, time: '14:00' }), 'send')
  assert.equal(poLateness(po({ status: 'received', delivery_date: '2026-12-01' }), now), null)
})

test('the list is due today, late, to send, on its way, and its sentence says so', () => {
  const all = [
    po({ number: 1, delivery_date: '2026-12-28' }), po({ number: 2 }), po({ number: 3, delivery_date: '2026-12-20' }),
    po({ number: 4, status: 'to_send', delivery_date: '2026-12-30' }), po({ number: 5, status: 'to_send', delivery_date: '2026-12-24' }),
  ]
  const g = deliveryGroups(all, now)
  assert.deepEqual([g.today, g.late, g.toSend, g.coming].map(l => l.map(p => p.number)), [[2], [3], [5, 4], [1]])
  assert.equal(deliveriesSays(g, now), '1 delivery due today. 1 is late and not booked in. 2 orders still to send.')
  assert.equal(deliveriesSays(deliveryGroups([all[0]], now), now), 'Nothing due today. 1 on its way, the next Mon 28 Dec.')
  assert.equal(deliveriesSays(deliveryGroups([all[2]], now), now), '1 delivery is late and not booked in.')
  assert.equal(deliveriesSays(deliveryGroups([all[3]], now), now), 'Nothing due today. 1 order still to send.')
  assert.equal(deliveriesSays(deliveryGroups([], now), now), 'Nothing is on its way.')
  assert.equal(deliveriesSays(null, now), '')
})

test('a card says the number, the day and the size, and money only when it is seen', () => {
  assert.equal(cardWords(po(), now, n => '£' + n.toFixed(2)), 'Order 10, due today, 2 items, £19.90')
  assert.equal(cardWords(po({ delivery_date: '2026-12-22', line_count: 1 }), now), 'Order 10, was due yesterday, 1 item')
  assert.equal(cardWords(po({ status: 'received', no_order: true }), now), 'Delivery 10, came today, 2 items')
})

test('an order says its state in a sentence', () => {
  assert.equal(orderSays(po(), now), 'Due today. Book it in when it arrives.')
  assert.match(orderSays(po({ delivery_date: '2026-12-22' }), now), /^It was due yesterday and isn't booked in\./)
  assert.equal(orderSays(po({ delivery_date: '2026-12-28', sent_at: '2026-12-23T09:05:00Z' }), now), 'Sent today at 09:05, and due Mon 28 Dec.')
  assert.equal(orderSays(po({ status: 'to_send', delivery_date: '2026-12-24' }), now), 'Not sent yet, for tomorrow. Order by 14:00 today.')
  assert.match(orderSays(po({ status: 'to_send', delivery_date: '2026-12-24' }), { ...now, time: '15:00' }), /cut-off for that day has passed/)
  assert.match(orderSays(po({ status: 'to_send', delivery_date: '2026-12-22' }), now), /That day has gone/)
  assert.match(orderSays(po({ status: 'to_send', delivery_date: '2026-12-24', amended_at: 'x' }), now), /^To send again, for tomorrow\./)
  assert.match(orderSays(po({ status: 'to_send', email: { status: 'waiting' } }), now), /^On its way to Market Greens by email/)
  const lines = [{ receive_status: 'ok' }, { receive_status: 'short' }]
  assert.equal(orderSays(po({ status: 'received', received_at: '2026-12-23T09:05:00Z', received_by: 'Ana', lines }), now), 'Booked in today at 09:05 by Ana. 1 of 2 items wasn\'t right.')
  assert.match(orderSays(po({ status: 'received', lines: [{ receive_status: 'ok' }] }), now), /Everything ordered came\.$/)
  assert.equal(orderSays(po({ status: 'cancelled' }), now), 'Cancelled.')
})

test('every state of an order\'s email is said, with what to do about it', () => {
  const at = () => 'on Monday'
  const says = (email, x = {}) => emailSays(po({ status: 'to_send', email: { status: email }, ...x }), at)
  assert.equal(says('waiting').tone, 'busy')
  assert.equal(says('sending').text, 'Emailing it to orders@greens.test. You can leave this page.')
  assert.match(says('late').text, /still trying.*send it another way/)
  assert.doesNotMatch(says('late', { status: 'sent' }).text, /another way/)
  assert.equal(says('failed', { send_error: 'It was refused.' }).text, 'Not emailed. It was refused. Email it again, or send it another way.')
  assert.match(says('failed', { status: 'sent', send_error: 'It was refused.' }).text, /^The new copy didn't go\. Market Greens still has the one sent on Monday\./)
  assert.match(says('unsure', { send_error: 'We can\'t tell.' }).text, /mark it as sent\.$/)
  // Marked sent another way or booked in since: the error is gone, and so is the line.
  assert.equal(says('failed'), null)
  assert.equal(says('sent', { status: 'sent', sent_to: 'a@b.test' }).text, 'Emailed to a@b.test on Monday.')
  assert.equal(emailSays(po(), at), null)
})

test('one next step, and the other way beside it', () => {
  const step = (email, x = {}) => nextStep(po({ status: 'to_send', email: email && { status: email }, ...x }))
  assert.deepEqual(nextStep(po()), { main: 'book' })
  assert.deepEqual(step(null), { main: 'email', other: 'send' })
  assert.deepEqual(step(null, { supplier_email: null }), { main: 'send' })
  assert.deepEqual(step('waiting'), { other: 'send' })
  assert.deepEqual(step('late'), { main: 'send' })
  assert.deepEqual(step('failed', { send_error: 'x' }), { main: 'email', other: 'send' })
  assert.deepEqual(step('unsure', { send_error: 'x' }), { main: 'send', other: 'email', ask: true })
  assert.deepEqual(nextStep(po({ status: 'received' })), {})
})

test('what came of a line, and the delivery check', () => {
  assert.equal(lineCame({ receive_status: 'short', received_qty: 5, qty: 8, receive_note: 'one torn' }), 'Short: 5 came of 8 (one torn)')
  assert.equal(lineCame({ receive_status: 'missing', received_qty: 0, qty: 8 }), 'Not delivered')
  const fine = { packaging_ok: true, damage_ok: true, quality_ok: true, temp_ok: true, accepted: true, product_temp_c: 4 }
  assert.deepEqual(checkSays(fine), { ok: true, text: 'Every check was fine, at 4 °C. The delivery was accepted.' })
  const bad = checkSays({ ...fine, damage_ok: false, temp_ok: false, corrective_action: 'Sent back' })
  assert.equal(bad.ok, false)
  assert.match(bad.text, /^Something was wrong: damage and the temperature, at 4 °C\..*What was done: Sent back\.$/)
})

test('what still stops a delivery from being booked in, in the page\'s order', () => {
  const lines = [{ ticked: false }, { ticked: false }]
  const left = x => bookingLeft({ lines, ...x }).map(l => l.key + ': ' + l.text)
  assert.deepEqual(left({ has: { chilled: true, frozen: true }, temps: { chilled: 3 }, problem: true }), [
    'lines: Tick what came, or say everything did.', 'frozen: Take the temperature of the frozen goods.', 'done: Say what was done about it.'])
  assert.deepEqual(left({ lines: [{ ticked: true }, { ticked: false }], extras: 2 }), ['lines: 1 item to tick or change.', 'extras: 2 lines on the invoice need a decision.'])
  assert.deepEqual(left({ noOrder: true, nothing: true }), ['extras: Add what came.'])
  assert.deepEqual(left({ lines: lines.map(() => ({ ticked: true })), has: { chilled: true }, temps: { chilled: 0 }, problem: true, done: 'Sent back' }), [])
  assert.equal(tempProblem('chilled', 8), null)
  assert.equal(tempProblem('chilled', null), null)
  assert.match(tempProblem('frozen', -12), /^Too warm: frozen goods should be -15 °C or colder/)
  assert.match(bookingSays(po({ lines: [{}, { added_on_receipt: true }] }), now), /^Order 10, due today, 1 item\./)
})

test('returns say what is owed', () => {
  const r = (x = {}) => ({ status: 'sent', credit_expected: 10, line_count: 1, po_number: 9, returned_at: 't', ...x })
  const money = n => '£' + n.toFixed(2)
  assert.equal(returnsSays([r(), r({ overdue: true })], false, money), '2 credit notes are owed to you, £20.00 before VAT. 1 has waited too long.')
  assert.equal(returnsSays([r({ overdue: true })], false), '1 credit note is owed to you. It has waited too long.')
  assert.equal(returnsSays([r({ status: 'credited' })], true, money), 'No credit notes are owed to you.')
  assert.equal(returnSays(r({ credit_note_number: 'CN-1' }), () => 'Mon 21 Dec'), '1 item, went back Mon 21 Dec, from order 9, credit note CN-1')
})

// ── Kept on the device ───────────────────────────────────────

beforeEach(() => {
  const kept = {}
  Object.defineProperties(kept, {
    getItem: { value: k => kept[k] ?? null }, setItem: { value: (k, v) => { kept[k] = String(v) } }, removeItem: { value: k => { delete kept[k] } },
  })
  globalThis.localStorage = kept
})

test('what is typed is kept for a week, each delivery its own', () => {
  const mine = po({ id: null, venue_id: 'v', supplier_id: 's' })
  assert.equal(keepKey(po()), 'p1')
  assert.equal(keepKey(mine), 'new:v:s')
  assert.equal(keep('p1', { form: { a: 1 } }), true)
  assert.deepEqual(readKept('p1').form, { a: 1 })
  keep(keepKey(mine), { form: {}, supplier: { id: 's', name: 'Brakes' } })
  assert.deepEqual(keptNew('v').map(k => k.supplier.name), ['Brakes'])
  assert.deepEqual(keptNew('w'), [])
  dropKept('p1')
  assert.equal(readKept('p1'), null)
  keep('old', { form: {}, at: Date.now() - 8 * 86_400_000 })
  assert.equal(readKept('old'), null)
  globalThis.localStorage = { getItem() { throw new Error('no') }, setItem() { throw new Error('full') } }
  assert.equal(keep('p1', { form: {} }), false)
  assert.equal(readKept('p1'), null)
})

const saved = { id: 'p1', status: 'received', receive_notes: null, lines: [{ id: 'a', item_id: 'i', received_qty: 2, receive_status: 'ok', receive_note: null }, { id: 'x', item_id: 'j', received_qty: 1, receive_status: 'ok', receive_note: null }] }
const body = { notes: ' ', lines: [{ id: 'a', received_qty: 2, status: 'ok', note: '' }], add: [{ item_id: 'j', received_qty: 1 }] }

test('a save with no answer is known by what it said', () => {
  assert.equal(sameDelivery(saved, body), true)
  assert.equal(sameDelivery({ ...saved, status: 'sent' }, body), false)
  assert.equal(sameDelivery(saved, { ...body, lines: [{ ...body.lines[0], received_qty: 1 }] }), false)
  assert.equal(sameDelivery(saved, { ...body, add: [] }), false)
  assert.equal(sameDelivery(saved, { ...body, notes: 'One torn' }), false)
  // A quantity is kept with three decimals.
  assert.equal(sameDelivery({ ...saved, lines: [{ ...saved.lines[0], received_qty: 2.346 }, saved.lines[1]] }, { ...body, lines: [{ ...body.lines[0], received_qty: 2.3456 }] }), true)
  // A line that came with nothing of it is taken off the delivery.
  assert.equal(sameDelivery(saved, { ...body, lines: [...body.lines, { id: 'gone', received_qty: 0, status: 'missing' }] }), true)
})

test('a correction that never arrived is sent again, whatever it was of', () => {
  const lines = [{ id: 'a', item_id: 'i', item_name: 'Prawns', storage: 'frozen', received_qty: 2, receive_status: 'ok', receive_note: null }]
  const check = { packaging_ok: true, damage_ok: true, quality_ok: true, accepted: true, corrective_action: null, items: [{ name: 'Prawns', temp_c: -18 }] }
  const then = { id: 'p1', stamp: 'received:1', status: 'received', delivery_date: '2026-12-22', receive_notes: null, lines, invoices: [], delivery_check: check }
  const was = { packaging_ok: true, damage_ok: true, quality_ok: true, accepted: true, chilled_temp_c: null, frozen_temp_c: -18, corrective_action: '' }
  const body = x => ({ stamp: 'received:1', notes: '', lines: [{ id: 'a', received_qty: 2, status: 'ok', note: '' }], add: [], ...x, check: { ...was, ...x?.check } })
  const temperature = body({ check: { frozen_temp_c: -12 } }), refused = body({ check: { accepted: false, corrective_action: 'Sent back' } })
  const invoice = body({ invoice_id: 'inv', lines: [{ id: 'a', received_qty: 2, status: 'ok', note: '', invoice_idx: 0, invoice_price: 9 }] }), moved = body({ received_date: '2026-12-21' })
  // The order untouched: none of them is there, though every quantity, word and note is the same.
  for (const [what, b] of Object.entries({ temperature, refused, invoice, moved })) assert.equal(gotIn(then, b), false, what)
  // Saved, with an answer that never came: the stamp has moved, and all of it is there.
  const now = x => ({ ...then, stamp: 'received:2', ...x })
  assert.equal(gotIn(now({ delivery_check: { ...check, items: [{ name: 'Prawns', temp_c: -12 }] } }), temperature), true)
  assert.equal(gotIn(now({ delivery_check: { ...check, accepted: false, corrective_action: 'Sent back' } }), refused), true)
  assert.equal(gotIn(now({ invoices: [{ id: 'inv' }] }), invoice), true)
  assert.equal(gotIn(now({ delivery_date: '2026-12-21' }), moved), true)
  // Somebody else's correction moved it: ours isn't in it.
  for (const [what, b] of Object.entries({ temperature, refused, invoice, moved })) assert.equal(gotIn(now({ delivery_check: { ...check, quality_ok: true } }), b), false, what)
  // The check taken off in Food safety: nothing to know it by, so the API says.
  assert.equal(gotIn(now({ delivery_check: null }), temperature), false)
})

test('an invoice read over a line: the count stays, that something else came is taken', () => {
  const said = { received_qty: 8, status: 'substituted', note: 'Came as Tiger prawns' }
  const counted = { received_qty: 5, status: null, note: '', ticked: true, changed: true }
  assert.deepEqual(readOver(counted, said), { ...counted, status: 'substituted', note: 'Came as Tiger prawns', ticked: false })
  assert.deepEqual(readOver({ ...counted, note: 'Bigger ones' }, said).note, 'Bigger ones')
  assert.deepEqual(readOver({ ...counted, status: 'damaged' }, said), { ...counted, status: 'damaged' }, 'a word of its own stays')
  assert.deepEqual(readOver({ ...counted, received_qty: 0 }, said), { ...counted, received_qty: 0 }, 'none of it came')
  assert.deepEqual(readOver(counted, { received_qty: 8, status: null }), counted)
  assert.deepEqual(readOver(counted, said, { noOrder: true }), counted)
  // Nobody touched it: the invoice's.
  const as = { received_qty: 8, status: null, note: '', ticked: true, changed: false }
  assert.deepEqual(readOver(as, { received_qty: 8, status: null }), as)
  assert.deepEqual(readOver(as, said), { ...as, ...said, ticked: false })
})

test('trying again looks first, for an order and for a delivery that had none', async () => {
  const good = { packaging_ok: true, damage_ok: true, quality_ok: true, accepted: true }
  const sent = { at: Date.parse('2026-12-23T10:00:00Z'), body: { ...body, stamp: 'open:1', check: { ...good, corrective_action: null } } }
  assert.equal(await beforeAgain({ get: async () => saved }, { id: 'p1' }, null), null)
  assert.equal((await beforeAgain({ get: async () => ({ ...saved, stamp: 'received:1', delivery_check: { ...good, items: [] } }) }, { id: 'p1' }, sent)).id, 'p1')
  assert.equal(await beforeAgain({ get: async () => ({ ...saved, status: 'sent' }) }, { id: 'p1' }, sent), null)
  const made = { ...saved, id: 'n', lines: [saved.lines[1]] }
  const asked = []
  const api = created_at => ({ get: async url => { asked.push(url); return url.includes('?') ? [{ id: 'n', no_order: true, created_at }] : made } })
  const fresh = { id: null, venue_id: 'v', supplier_id: 's' }
  const one = { at: sent.at, body: { received_date: '2026-12-23', notes: '', lines: body.add } }
  assert.equal((await beforeAgain(api('2026-12-23T10:00:05Z'), fresh, one)).id, 'n')
  assert.match(asked[0], /status=received&from=2026-12-23&to=2026-12-23/)
  // One like it from this morning isn't this one.
  assert.equal(await beforeAgain(api('2026-12-23T08:00:00Z'), fresh, one), null)
  await assert.rejects(beforeAgain({ get: async () => { throw new TypeError('Failed to fetch') } }, { id: 'p1' }, sent))
})

test('only what somebody ticked or changed is kept, and not once somebody else has booked it in', () => {
  const row = (received_qty, x = {}) => ({ received_qty, status: null, note: '', ticked: false, changed: false, ...x })
  const order = (a, b, c, stamp = 'open:1') => ({ id: 'p1', stamp, lines: [{ id: 'a', qty: a }, { id: 'b', qty: b }, { id: 'c', qty: c }] })
  const start = p => ({ rows: Object.fromEntries(p.lines.map(l => [l.id, row(l.qty)])), notes: '' })
  const then = order(8, 4, 2)
  const form = { ...start(then), notes: 'Late', rows: { a: row(8, { ticked: true }), b: row(4), c: row(1, { ticked: true, changed: true }) } }
  const kept = JSON.parse(JSON.stringify(formToKeep(form, start(then), then)))
  assert.deepEqual(Object.keys(kept.rows), ['a', 'c'], 'the untouched one is the order\'s')
  assert.deepEqual(formFromKept(kept, start(then), then), form)
  // Split since: what was only ticked is ticked again, what was counted stays, the rest is what is ordered now.
  const since = order(5, 3, 1, 'open:2')
  assert.deepEqual(formFromKept(kept, start(since), since).rows, { a: row(5), b: row(3), c: row(1, { ticked: true, changed: true }) })

  keep('p1', { form: kept, stamp: 'open:1' })
  assert.ok(keptFor(then))
  assert.ok(keptFor(since), 'changed since, and still to be booked in')
  assert.equal(keptFor(order(8, 4, 2, 'received:1')), null)
  // A correction is only for the delivery as it was then.
  keep('p1', { form: kept, stamp: 'received:1' })
  assert.ok(keptFor(order(8, 4, 2, 'received:1')))
  assert.equal(keptFor(order(8, 4, 2, 'received:2')), null)
  // A delivery with no order has nothing to be compared with.
  keep('new:v:s', { form: {}, supplier: { id: 's', name: 'Brakes' }, sent: { at: 1, body: {} } })
  assert.ok(keptFor({ id: null, venue_id: 'v', supplier_id: 's' }))
  assert.ok(keptNew('v')[0].sent)
  assert.equal(takenSays({ by: 'Ana', at: '2026-12-23T09:05:00Z', corrected: false }, now, tz), 'Ana booked this delivery in today at 09:05, while you had it open. Theirs stays, and what you typed here isn\'t saved.')
  assert.match(takenSays({ by: null, at: '2026-12-22T09:05:00Z', corrected: true }, now, tz), /^Somebody corrected this delivery yesterday at 09:05,/)
  assert.equal(takenSays({ by: 'Ana', at: '2026-12-23T09:05:00Z', own: true }, now, tz), 'You booked this delivery in today at 09:05: your last try may have got there. What you typed since isn\'t saved.')
  assert.match(takenSays({ changed: true }, now, tz), /nothing is booked in yet\. See what it says now, then carry on: what you typed is kept here\.$/)
  assert.match(takenSays({ changed: true }, now, tz, null), /then book it in\.$/)
})

test('an invoice beside what came, and what each supplier still owes', () => {
  const money = n => '£' + n.toFixed(2)
  const credit = (net, asked = null) => ({ net, asked })
  const check = (credits, sums = {}) => ({ credits, sums })
  assert.equal(invoiceSays(check([]), money), 'It charges for what came, at the prices you ordered at.')
  assert.equal(invoiceSays(check([credit(44), credit(16)]), money), 'It charges £60.00 too much, before VAT.')
  assert.equal(invoiceSays(check([credit(44, { id: 'x' })], { lines: true, total: false }), money), 'What it charged too much was asked for. Its VAT and total don\'t add up.')
  assert.equal(invoiceSays(check([credit(undefined)])), 'It charges for things that didn\'t come.')
  assert.equal(invoiceSays(check([{ net: 6, maybe: true, asked: null }]), money), '1 line on it wasn\'t booked in. Did it come?')
  assert.equal(invoiceSays({ ...check([credit(60, { id: 'x' })]), wrong: [{ label: 'RT-00003', name: 'Rice', asked: 40, now: 60 }] }, money), 'What it charged too much was asked for. RT-00003 asks for £40.00 for Rice, and it is £60.00 now. Cancel it and ask again.')
  const r = (x = {}) => ({ id: 'r', supplier_id: 's', supplier_name: 'Brakes', supplier_email: 'a@b.c', status: 'sent', credit_expected: 10, overdue: false, ...x })
  const [first, second] = creditsBySupplier([r({ status: 'open' }), r(), r({ supplier_id: 't', supplier_name: 'Zest', overdue: true, credit_expected: undefined })])
  assert.deepEqual([first.name, first.overdue, first.total, second.name, second.returns.length, second.total], ['Zest', 1, null, 'Brakes', 1, 10], 'one not sent yet isn\'t theirs to answer')
  assert.equal(returnSays({ kind: 'claim', returned_at: 'd', invoice_number: 'INV-7', po_number: 10 }, () => 'Mon 21 Dec'), 'Asked for Mon 21 Dec, invoice INV-7, order 10')
})
