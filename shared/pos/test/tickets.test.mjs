// Print designs (shared/pos/ticketLayout.js) and the tickets drawn from them
// (shared/pos/tickets.js): the built-in layouts, each block's options, a
// location's words and hidden parts, kiosks printing their own receipt
// design, the designer's column-exact preview, and a kitchen design's
// print_as (one ticket per order, or slips: kitchenSlips()), and the X and Z
// report's gift voucher lines (dayReportTicket()).
// Run: node --test shared/pos/test/

import test from 'node:test'
import assert from 'node:assert/strict'
import { kitchenTicket, kitchenSlips, receipt, toText, dayReportTicket, voucherDayLines } from '../tickets.js'
import { jobsForEvent } from '../printing.js'
import { previewHtml } from '../ticketHtml.js'
import {
  defaultLayout, normaliseLayout, normaliseVariation, applyVariation, sampleTicket, canRemove, blockSummary,
  PRINT_AS, printAsOf, printsSlips,
} from '../ticketLayout.js'

const AT = new Date('2026-10-19T12:30:00')
const counter = sampleTicket('kitchen', 'counter', {}, AT)
const table = sampleTicket('kitchen', 'table', {}, AT)
const lines = ops => toText(ops).split('\n').map(l => l.trim()).filter(Boolean)

test('no design prints the built-in layout', () => {
  assert.deepEqual(kitchenTicket(table), kitchenTicket(table, defaultLayout('kitchen')))
  assert.deepEqual(normaliseLayout('kitchen', null), defaultLayout('kitchen'))
  assert.deepEqual(normaliseLayout('receipt', { nothing: true }), defaultLayout('receipt'))
  const t = lines(kitchenTicket(counter))
  assert.equal(t[0], 'GRILL')
  assert.equal(t[1], 'O R D E R   5 7', 'the counter order number, double width')
  assert.equal(t[2], 'Sam')
  assert.equal(t[3], 'TAKE OUT  TENT 12')
  const r = lines(receipt(sampleTicket('receipt', 'receipt', { name: 'Thai House' }, AT)))
  assert.equal(r[0], 'T h a i   H o u s e')
  assert.ok(r.includes('Thank you'))
  assert.ok(!r.some(l => l.includes('BILL - NOT A RECEIPT')))
  assert.ok(lines(receipt(sampleTicket('receipt', 'bill', {}, AT))).includes('BILL - NOT A RECEIPT'))
})

test('a layout is tidied: unknown parts out, ids unique, the dishes always there', () => {
  const l = normaliseLayout('kitchen', { blocks: [
    { id: 'a', type: 'title', opts: { main: 'tent', size: 'giant', invert: 'yes' } },
    { id: 'a', type: 'text', opts: { text: 'x'.repeat(400), align: 'middle' } },
    { id: 'z', type: 'totals' },
    { type: 'space', opts: { lines: 9 } },
  ] })
  assert.deepEqual(l.blocks.map(b => b.id + ':' + b.type), ['a:title', 'b2:text', 'b3:space', 'b4:items'])
  assert.deepEqual(l.blocks[0].opts, { main: 'tent', size: 'big', invert: false })
  assert.equal(l.blocks[1].opts.text.length, 300)
  assert.equal(l.blocks[1].opts.align, 'center')
  assert.equal(l.blocks[2].opts.lines, 5)
  const r = normaliseLayout('receipt', { blocks: [{ id: 'f', type: 'footer', opts: { receipt_text: 'Bye' } }] })
  assert.deepEqual(r.blocks.map(b => b.type), ['footer', 'items', 'totals'], 'a receipt keeps its dishes and total')
  assert.equal(canRemove('receipt', r.blocks[1]), false)
  assert.equal(canRemove('receipt', r.blocks[0]), true)
  assert.throws(() => normaliseLayout('menu', {}))
})

test('the title shows the tent, table, number or name picked, else the usual one', () => {
  const tent = normaliseLayout('kitchen', { blocks: [{ id: 't', type: 'title', opts: { main: 'tent', size: 'tall', invert: true } }] })
  const ops = kitchenTicket(counter, tent)
  assert.deepEqual(ops[0], { t: 'text', text: 'TENT 12', align: 'center', bold: true, tall: true, invert: true })
  // A table order has no tent: the usual title (the table).
  assert.equal(lines(kitchenTicket(table, tent))[0], 'TABLE 4')
  const name = normaliseLayout('kitchen', { blocks: [{ id: 't', type: 'title', opts: { main: 'name', size: 'normal' } }] })
  assert.equal(kitchenTicket(counter, name)[0].text, 'Sam')
  const num = normaliseLayout('kitchen', { blocks: [{ id: 't', type: 'title', opts: { main: 'number' } }] })
  assert.equal(kitchenTicket(counter, num)[0].text, 'ORDER 57')
  // Receipts: the order number big for counter orders, the table for table orders.
  const rt = normaliseLayout('receipt', { blocks: [{ id: 't', type: 'title', opts: {} }] })
  assert.equal(receipt(sampleTicket('receipt', 'counter', {}, AT), rt)[0].text, 'ORDER 57')
  assert.equal(receipt(sampleTicket('receipt', 'receipt', {}, AT), rt)[0].text, 'TABLE 4')
})

test('details, dishes, words, lines and space follow their options', () => {
  const l = normaliseLayout('kitchen', { blocks: [
    { id: 'd', type: 'details', opts: { fields: ['server', 'name', 'tent', 'covers'], style: 'plain', size: 'normal' } },
    { id: 'w', type: 'text', opts: { text: 'Line one\nLine two', align: 'left', size: 'big', bold: true } },
    { id: 'r', type: 'rule', opts: { char: '=' } },
    { id: 's', type: 'space', opts: { lines: 2 } },
    { id: 'i', type: 'items', opts: { size: 'normal', seats: false } },
  ] })
  const ops = kitchenTicket(table, l)
  assert.equal(ops[0].text, '2 covers  Jo', 'only what the order has, in field order')
  assert.deepEqual(ops.slice(1, 3).map(o => [o.text, o.align, o.wide, o.bold]), [['Line one', 'left', true, true], ['Line two', 'left', true, true]])
  assert.deepEqual(ops[3], { t: 'rule', char: '=' })
  assert.deepEqual(ops[4], { t: 'feed', lines: 2 })
  const dish = ops.find(o => o.text?.startsWith('1 x Chicken wings'))
  assert.equal(dish.text, '1 x Chicken wings', 'no seat number')
  assert.equal(dish.tall, false)
  const r = normaliseLayout('receipt', { blocks: [
    { id: 'i', type: 'items', opts: { extras: false } },
    { id: 't', type: 'totals', opts: { subtotal: false, size: 'normal' } },
    { id: 'h', type: 'heading', opts: { receipt_text: 'VAT RECEIPT', bill_text: 'YOUR BILL' } },
    { id: 'f', type: 'footer', opts: { receipt_text: 'Thanks', bill_text: 'Service not included' } },
  ] })
  const paid = lines(receipt(sampleTicket('receipt', 'receipt', {}, AT), r))
  assert.ok(paid.some(x => /^1 Chicken wings\s+£8\.00$/.test(x)), 'the extra folded into the dish price')
  assert.ok(!paid.some(x => x.startsWith('Hot sauce')))
  assert.ok(!paid.some(x => x.startsWith('Subtotal')))
  assert.ok(paid.includes('VAT RECEIPT') && paid.includes('Thanks'))
  const bill = lines(receipt(sampleTicket('receipt', 'bill', {}, AT), r))
  assert.ok(bill.includes('YOUR BILL') && bill.includes('Service not included') && !bill.includes('Thanks'))
})

test('a location changes words and hides parts, never the dishes or total', () => {
  const l = normaliseLayout('receipt', { blocks: [
    { id: 'v', type: 'venue' }, { id: 'h', type: 'heading', opts: { receipt_text: 'RECEIPT' } }, { id: 'w', type: 'text', opts: { text: 'Company words' } },
    { id: 'i', type: 'items' }, { id: 't', type: 'totals' }, { id: 'f', type: 'footer', opts: { receipt_text: 'Thanks' } },
  ] })
  const v = normaliseVariation(l, {
    texts: { w: { text: 'Ware words', align: 'left' }, f: { bill_text: 'Ware bill' }, i: { text: 'x' }, gone: { text: 'y' } },
    hidden: ['v', 'i', 't', 'gone', 'v'],
  })
  assert.deepEqual(v, { texts: { w: { text: 'Ware words' }, f: { bill_text: 'Ware bill' } }, hidden: ['v'] })
  const here = applyVariation(l, v)
  assert.deepEqual(here.blocks.map(b => b.id), ['h', 'w', 'i', 't', 'f'])
  assert.equal(here.blocks[1].opts.text, 'Ware words')
  assert.equal(here.blocks[4].opts.receipt_text, 'Thanks', 'words not changed stay')
  assert.equal(here.blocks[4].opts.bill_text, 'Ware bill')
  assert.equal(blockSummary('receipt', here.blocks[4]), 'Receipt: Thanks · Bill: Ware bill')
  assert.deepEqual(applyVariation(l, null), l)
})

test('a kiosk\'s receipts print in the kiosk receipt design; tills in theirs', () => {
  const check = {
    id: 'c1', status: 'closed', mode: 'counter', number: 3, order_no: 41, tab_name: 'Kim', tent: '9', order_type_id: null,
    lines: [], payments: [], discounts: [], promotions: [],
  }
  const till = normaliseLayout('receipt', { blocks: [{ id: 'f', type: 'footer', opts: { receipt_text: 'Till thanks' } }] })
  const kiosk = normaliseLayout('receipt', { blocks: [{ id: 'f', type: 'footer', opts: { receipt_text: 'Kiosk thanks' } }, { id: 't', type: 'title', opts: { main: 'tent' } }] })
  const cfg = {
    printers: { p1: { name: 'Receipts' } }, routes: [], tables: {}, staff: {}, courses: {}, order_types: {}, settings: {},
    devices: { kd: { receipt_printer_id: 'p1', kiosk: true }, td: { receipt_printer_id: 'p1' } },
    layouts: { receipt: till, kiosk_receipt: kiosk },
  }
  const e = d => ({ id: 'e', type: 'check.closed', device_id: d, check_id: 'c1', client_at: AT.toISOString(), payload: { print_receipt: true } })
  const fromKiosk = jobsForEvent(e('kd'), {}, { c1: check }, cfg)
  assert.equal(fromKiosk.length, 1)
  assert.ok(lines(fromKiosk[0].ops).includes('Kiosk thanks'))
  assert.ok(fromKiosk[0].ops.some(o => o.text === 'TENT 9'), 'the kiosk design\'s tent title')
  assert.ok(lines(jobsForEvent(e('td'), {}, { c1: check }, cfg)[0].ops).includes('Till thanks'))
})

test('the preview lays a ticket out in the printer\'s columns', () => {
  const html = previewHtml(kitchenTicket(counter), 32)
  assert.match(html, /tk-wide/)
  assert.match(html, /transform:scale\(2,2\)/)
  assert.match(html, /margin-left:\d+ch/)
  assert.match(html, /class="tk-cut"/)
  assert.doesNotMatch(previewHtml([{ t: 'text', text: '<b>x</b>' }]), /<b>/, 'text is escaped')
  // 32 columns: a double-width 'ORDER 57' (16 columns) is centred with 8 spaces.
  assert.match(previewHtml([{ t: 'text', text: 'ORDER 57', align: 'center', wide: true, tall: true }], 32), /margin-left:8ch/)
})

// A kitchen design's print_as (28 Nov 2026): one ticket per order, a slip for
// each dish, or a slip for each portion (kitchenSlips()).
test('print_as is tidied on kitchen layouts only, and a location\'s changes keep it', () => {
  assert.equal(defaultLayout('kitchen').print_as, 'order')
  assert.equal(printAsOf(null), 'order', 'no design: one ticket per order')
  assert.equal(normaliseLayout('kitchen', { print_as: 'dish', blocks: [] }).print_as, 'dish')
  assert.equal(normaliseLayout('kitchen', { print_as: 'each' }).print_as, 'each', 'no blocks: the built-in layout, printing slips')
  assert.equal(normaliseLayout('kitchen', { print_as: 'every', blocks: [] }).print_as, 'order', 'an unknown choice is one ticket')
  assert.equal(normaliseLayout('kitchen', { blocks: [] }).print_as, 'order')
  assert.equal('print_as' in normaliseLayout('receipt', { print_as: 'dish', blocks: [] }), false, 'receipts never print slips')
  assert.equal(printsSlips(normaliseLayout('kitchen', { print_as: 'each', blocks: [] })), true)
  assert.equal(printsSlips(defaultLayout('kitchen')), false)
  assert.deepEqual(PRINT_AS.map(p => p.key), ['order', 'dish', 'each'])
  const l = normaliseLayout('kitchen', { print_as: 'dish', blocks: [{ id: 'tx', type: 'text', opts: { text: 'Hi' } }, { id: 'it', type: 'items', opts: {} }] })
  const at = applyVariation(l, normaliseVariation(l, { texts: { tx: { text: 'Ware' } }, hidden: [] }))
  assert.equal(at.print_as, 'dish', 'a location\'s words leave print_as as the design has it')
  assert.equal(at.blocks[0].opts.text, 'Ware')
})

test('kitchenSlips: one ticket, a slip per dish line, a slip per portion; each with the header and SLIP n OF m', () => {
  const order = defaultLayout('kitchen')
  assert.deepEqual(kitchenSlips(counter, order), [counter], 'one ticket per order: the send as it is')
  assert.deepEqual(kitchenSlips(counter, null), [counter])
  // The counter sample: 2 x Smash burger and 1 x Burger meal (with its parts).
  const dish = { ...order, print_as: 'dish' }
  const bySlip = kitchenSlips(counter, dish)
  assert.equal(bySlip.length, 2)
  assert.deepEqual(bySlip.map(s => s.slip), [{ n: 1, of: 2 }, { n: 2, of: 2 }])
  assert.equal(bySlip[0].courses[0].lines[0].qty, 2, 'a dish line keeps its quantity')
  const first = lines(kitchenTicket(bySlip[0], dish))
  assert.equal(first[0], 'GRILL')
  assert.equal(first[1], 'O R D E R   5 7', 'every slip has the order title')
  assert.ok(first.includes('TAKE OUT  TENT 12'), 'and the details')
  assert.ok(first.includes('SLIP 1 OF 2'))
  assert.ok(first.includes('2 x Smash burger'))
  assert.ok(!first.some(l => l.includes('Burger meal')))
  const second = lines(kitchenTicket(bySlip[1], dish))
  assert.ok(second.includes('SLIP 2 OF 2'))
  assert.ok(second.includes('1 x Burger meal'))
  assert.ok(second.includes('> Cheeseburger'), 'a meal deal keeps its parts on its slip')
  assert.ok(second.includes('> Fries'))

  const each = { ...order, print_as: 'each' }
  const byOne = kitchenSlips(counter, each)
  assert.equal(byOne.length, 3, 'two burgers and a meal: three slips')
  assert.deepEqual(byOne.map(s => s.courses[0].lines[0].name + ' x' + s.courses[0].lines[0].qty), ['Smash burger x1', 'Smash burger x1', 'Burger meal x1'])
  assert.ok(lines(kitchenTicket(byOne[1], each)).includes('SLIP 2 OF 3'))
  assert.ok(lines(kitchenTicket(byOne[0], each)).includes('- No onion'), 'each portion keeps the dish\'s options')

  // The table sample: Starters, and Mains held. Each slip keeps its dish's course heading.
  const t = kitchenSlips(table, dish)
  assert.equal(t.length, 4)
  assert.ok(lines(kitchenTicket(t[0], dish)).includes('STARTERS'))
  assert.ok(lines(kitchenTicket(t[2], dish)).includes('MAINS  - HOLD'))
  assert.ok(lines(kitchenTicket(t[3], dish)).includes('ALLERGY: PEANUTS'))
  // An ALLERGY UPDATE stays one ticket; an order's allergy flag prints on every slip.
  const update = { ...table, allergyUpdate: true, courses: [] }
  assert.deepEqual(kitchenSlips(update, dish), [update])
  const flagged = kitchenSlips({ ...table, allergy: 'Milk' }, dish)
  assert.ok(flagged.every(s => lines(kitchenTicket(s, dish)).includes('ALLERGY: MILK')))
  // A VOID slip keeps its banner.
  const v = kitchenSlips(sampleTicket('kitchen', 'void', {}, AT), each)
  assert.equal(v.length, 1)
  assert.ok(lines(kitchenTicket(v[0], each)).includes('V O I D'))
  assert.ok(lines(kitchenTicket(v[0], each)).includes('SLIP 1 OF 1'))
  // One ticket per order never has a slip line.
  assert.ok(!lines(kitchenTicket(table, order)).some(l => /^SLIP /.test(l)))
})

test('X and Z: gift voucher lines (sold, taken, items redeemed), money taken and VAT on item vouchers; none on a day without', () => {
  const pairs = ops => Object.fromEntries(ops.filter(o => o.t === 'pair').map(o => [o.left, o.right]))
  const texts = ops => ops.filter(o => o.t === 'text').map(o => o.text)
  const base = {
    counts: { closed: 3 }, covers: 0,
    sales: { gross: 3300, discounts: 0, service_charge: 0, total: 3300, average_check: 1100 },
    vat: [{ rate: 20, net: 2750, vat: 550, gross: 3300 }],
    tenders: [{ tender: 'cash', label: 'Cash', count: 2, amount: 8300, tips: 0, refunds: 0 }],
    takings: 8300, takings_money: 8300, cash_expected: 8300,
    voids: { count: 0, value: 0 }, refunds: { count: 0, amount: 0 }, discounts: [], open_checks: [],
  }
  const none = { sold: { count: 0, amount: 0, by_kind: { money: { count: 0, amount: 0 }, item: { count: 0, gross: 0, net: 0, vat: 0 } } },
    refunded: { count: 0, amount: 0, by_kind: { money: { count: 0, amount: 0 }, item: { count: 0, gross: 0, net: 0, vat: 0 } } },
    redeemed: { count: 0, amount: 0, refunds: 0 }, items_redeemed: { count: 0, cover: 0, face: 0 } }

  // A day without vouchers: none of their lines.
  const plain = dayReportTicket({ ...base, vouchers: none }, { kind: 'Z' })
  assert.ok(!texts(plain).includes('GIFT VOUCHERS'))
  const p = pairs(plain)
  for (const k of Object.keys(p)) assert.doesNotMatch(k, /voucher|Money taken/i, k)

  // Sold 50.00 money and 15.00 item, 20.00 taken by gift voucher (5.00 put back), one dish covered.
  const f = {
    ...base,
    vat: [...base.vat, { rate: 20, net: 1250, vat: 250, gross: 1500, item_vouchers: true }],
    tenders: [...base.tenders, { tender: 'gift_voucher', label: 'Gift voucher', count: 1, amount: 2000, tips: 0, refunds: 500 }],
    takings: 9800, takings_money: 8300,
    vouchers: {
      ...none,
      sold: { count: 2, amount: 6500, by_kind: { money: { count: 1, amount: 5000 }, item: { count: 1, gross: 1500, net: 1250, vat: 250 } } },
      redeemed: { count: 1, amount: 2000, refunds: 500 },
      items_redeemed: { count: 1, cover: 1200, face: 1500 },
    },
  }
  const ops = dayReportTicket(f, { kind: 'Z' })
  const z = pairs(ops)
  assert.ok(texts(ops).includes('GIFT VOUCHERS'))
  assert.equal(z['Vouchers sold (2)'], '£65.00')
  assert.equal(z['  Money (1)'], '£50.00')
  assert.equal(z['  Item (1)'], '£15.00')
  assert.equal(z['Gift vouchers taken (1)'], '£15.00')
  assert.equal(z['  less put back on them'], '-£5.00')
  assert.equal(z['Item vouchers redeemed (1)'], '£12.00')
  assert.equal(z['  sold for'], '£15.00')
  assert.equal(z['TOTAL TAKEN'], '£98.00')
  assert.equal(z['Money taken (without gift vouchers)'], '£83.00')
  assert.equal(z['VAT on item vouchers sold'], '£2.50')
  assert.equal(z['  20% on £12.50'], '£2.50')
  assert.equal(z['20% on £27.50'], '£5.50', 'VAT on sales as before')
  assert.ok(!('Vouchers sold refunded (0)' in z), 'an empty line is left out')
  // The same lines, in pence, for Till reports and the till's Reports screen.
  assert.deepEqual(voucherDayLines(f.vouchers), [
    ['Vouchers sold (2)', 6500], ['  Money (1)', 5000], ['  Item (1)', 1500],
    ['Gift vouchers taken (1)', 1500], ['  less put back on them', -500],
    ['Item vouchers redeemed (1)', 1200], ['  sold for', 1500],
  ])
  assert.deepEqual(voucherDayLines(none), [])
  assert.deepEqual(voucherDayLines(undefined), [], 'a day stored before R1')

  // Only a refund of a voucher sold: that line alone.
  const r = pairs(dayReportTicket({ ...base, vouchers: { ...none, refunded: { count: 1, amount: 2500, by_kind: { money: { count: 1, amount: 2500 }, item: { count: 0, gross: 0, net: 0, vat: 0 } } } } }, { kind: 'X' }))
  assert.equal(r['Vouchers sold refunded (1)'], '-£25.00')
  assert.ok(!Object.keys(r).some(k => /^Vouchers sold \(|Gift vouchers taken|Item vouchers redeemed/.test(k)))
})
