// Purchasing rules in shared/procurement.js that stop orders changing by
// surprise (1 Nov 2026): minimums and steps (qtyProblem, splitProblem),
// keeping the amount when the pack changes (convertQty), and which
// delivery days a supplier can still make (orderDeadline, deadlineText,
// deliveryDayProblem), checked against nextDeliveryDate() so the two
// never disagree. Step 2 (migration 233): a venue's own days' notice and
// delivery details (supplierForVenue), the slot in words (slotText), Copy
// for checkout (checkoutText), and when an order to send is late
// (deadlinePassed). Step 3: the supplier's quick order (quickOrder,
// quickOrderCsv). Step 4: a supplier's basket read from text or a sheet
// and compared with an order (basketFromText, basketFromSheet,
// mergeBasket, basketDiff), and a supplier price out of stock until a
// date (outOfStock, outOfStockText, migration 234).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import * as rules from '../procurement.js'
import {
  qtyProblem, fitQty, splitProblem, convertQty, nextDeliveryDate, orderDeadline, deadlineText, deliveryDayProblem, bankHolidayNote, orderDay, deliveryDateChoices,
  dayText, nowAt, addDays, supplierForVenue, slotText, checkoutText, deadlinePassed, quickOrder, quickOrderCsv,
  basketFromText, basketFromSheet, mergeBasket, basketDiff, supplierQuickOrder, quickLayoutProblem, nearCodes, nearNames, quotesNamed, outOfStock, outOfStockText, packsToPar, parModeOf, parStock, orderDue, similarOrders, leftProblem,
  arrivedQty, withArrived, asShown,
} from '../procurement.js'

test('qtyProblem keeps its words', () => {
  assert.equal(qtyProblem(10, { min_qty: 20 }), 'Minimum 20')
  assert.equal(qtyProblem(5, { order_multiple: 2 }), 'In steps of 2')
  assert.equal(qtyProblem(20, { min_qty: 20, order_multiple: 5 }), null)
  assert.equal(qtyProblem(0, { min_qty: 20 }), null, 'nothing ordered is never a problem')
  assert.equal(qtyProblem(1.5, { order_multiple: 0.5 }), null)
})

test('splitProblem: both parts of a line must stay orderable', () => {
  const beef = { min_qty: 20 }
  assert.equal(splitProblem(20, 10, beef), '10 left and 10 moved would both be below the minimum of 20')
  assert.equal(splitProblem(40, 20, beef), null)
  assert.equal(splitProblem(30, 20, beef), '10 left would be below the minimum of 20')
  assert.equal(splitProblem(30, 10, beef), '10 moved would be below the minimum of 20')
  assert.equal(splitProblem(20, 20, beef), null, 'moving all of it')
  assert.equal(splitProblem(20, 0, beef), null, 'moving none')
  const pork = { order_multiple: 7 }
  assert.equal(splitProblem(14, 7, pork), null)
  assert.equal(splitProblem(14, 5, pork), "9 left and 5 moved wouldn't be in steps of 7")
  assert.equal(splitProblem(21, 7, { min_qty: 10, order_multiple: 7 }), '7 moved would be below the minimum of 10')
  assert.equal(splitProblem(3, 1, {}), null, 'no minimum or steps')
})

test('splitProblem says which part breaks which rule', () => {
  const q = { min_qty: 10, order_multiple: 2 }
  // 11 left: odd (steps of 2); 3 moved: below 10.
  assert.equal(splitProblem(14, 3, q), "11 left wouldn't be in steps of 2 and 3 moved would be below the minimum of 10")
})

test('convertQty keeps the amount across a pack change', () => {
  const bag5 = { pack_base_qty: 5000 }, bag10 = { pack_base_qty: 10000 }, bag3 = { pack_base_qty: 3000 }
  assert.equal(convertQty(3, bag5, bag10), 2, '15 kg is 2 x 10 kg (at least as much)')
  assert.equal(convertQty(4, bag5, bag10), 2, '20 kg is exactly 2 x 10 kg')
  assert.equal(convertQty(2, bag10, bag5), 4)
  assert.equal(convertQty(3, bag5, bag3), 5, '15 kg is 5 x 3 kg')
  assert.equal(convertQty(3, bag5, { pack_base_qty: 5000, min_qty: 4 }), 4, 'same pack: the count, fitted to the minimum')
  assert.equal(convertQty(3, bag5, { pack_base_qty: 10000, order_multiple: 3 }), 3, 'then the new steps')
  assert.equal(convertQty(1, bag5, { pack_base_qty: 10000, order_multiple: 0.5 }), 0.5, 'half packs where the price allows them')
  assert.equal(convertQty(0, bag5, bag10), 0)
  assert.equal(convertQty(3, {}, bag10), 3, 'an unknown pack keeps the count')
})

const NOW = { date: '2026-11-02', time: '10:00' } // a Monday

test('orderDeadline and deadlineText: lead days before, by the cutoff', () => {
  const jj = { delivery_days: [2, 4], cutoff_time: '18:00:00', lead_days: 1 }
  assert.deepEqual(orderDeadline(jj, '2026-11-03'), { date: '2026-11-02', time: '18:00' })
  assert.equal(deadlineText(jj, '2026-11-03', NOW), 'order by 18:00 today')
  assert.equal(deadlineText(jj, '2026-11-05', NOW), 'order by Wed 4 Nov 18:00')
  assert.equal(deadlineText(jj, '2026-11-04', { date: '2026-11-02' }), 'order by 18:00 tomorrow')
  assert.equal(deadlineText({ lead_days: 2 }, '2026-11-05', NOW), 'order by the end of tomorrow')
  assert.equal(deadlineText({ lead_days: 3 }, '2026-11-07', NOW), 'order by the end of Wed 4 Nov')
  assert.equal(deadlineText({ lead_days: 0 }, '2026-11-02', NOW), 'order by the end of today')
  assert.equal(deadlineText(jj, '2026-11-03'), 'order by Mon 2 Nov 18:00', 'no now: the date')
  assert.equal(dayText('2026-11-04'), 'Wed 4 Nov')
})

test('deliveryDayProblem: past, not a delivery day, too late', () => {
  const jj = { delivery_days: [2, 4], cutoff_time: '18:00', lead_days: 1 }
  assert.deepEqual(deliveryDayProblem(jj, '2026-11-01', NOW, 'JJ'), { code: 'past', message: 'Sun 1 Nov is in the past' })
  assert.deepEqual(deliveryDayProblem(jj, '2026-11-04', NOW, 'JJ'),
    { code: 'not_delivery_day', message: 'JJ doesn\'t deliver on Wednesdays (they deliver Tue, Thu)' })
  assert.equal(deliveryDayProblem(jj, '2026-11-03', NOW, 'JJ'), null, 'before today\'s cutoff')
  assert.deepEqual(deliveryDayProblem(jj, '2026-11-03', { date: '2026-11-02', time: '18:00' }, 'JJ'),
    { code: 'late', message: 'Too late for Tue 3 Nov: JJ\'s cut-off for it was 18:00 today' }, 'at the cutoff it has passed')
  assert.deepEqual(deliveryDayProblem(jj, '2026-11-03', { date: '2026-11-03', time: '07:00' }, 'JJ'),
    { code: 'late', message: 'Too late for Tue 3 Nov: JJ\'s cut-off for it was 18:00 yesterday' })
  assert.deepEqual(deliveryDayProblem({ lead_days: 1 }, '2026-11-02', NOW, 'JJ'),
    { code: 'late', message: 'Too late for Mon 2 Nov: it had to be ordered by the end of yesterday' })
  assert.equal(deliveryDayProblem({ lead_days: 0 }, '2026-11-02', { date: '2026-11-02', time: '23:59' }), null, 'same day, no cutoff')
  assert.equal(deliveryDayProblem({}, '2026-11-09', NOW), null, 'any day when none are listed')
  assert.equal(deliveryDayProblem(jj, null, NOW), null)
})

// The days deliveryDayProblem() accepts are exactly those nextDeliveryDate()
// can reach: its answer is the first one from today without a problem.
test('deliveryDayProblem agrees with nextDeliveryDate', () => {
  const settings = [
    { delivery_days: [2, 4], cutoff_time: '18:00', lead_days: 1 },
    { delivery_days: [], cutoff_time: '11:30', lead_days: 2 },
    { delivery_days: [1, 3, 5], cutoff_time: null, lead_days: 0 },
    { delivery_days: [6], cutoff_time: '09:00', lead_days: 3 },
    { delivery_days: [0, 1, 2, 3, 4, 5, 6], cutoff_time: '23:00', lead_days: 1 },
    { delivery_days: [2, 4], cutoff_time: '18:00', lead_days: 1, closures: [{ date_from: '2026-11-04', date_to: '2026-11-20', note: 'Stocktake' }] },
  ]
  const times = ['00:00', '08:59', '09:00', '11:29', '11:30', '17:59', '18:00', '22:59', '23:00', '23:59']
  for (const s of settings) {
    for (let d = 0; d < 7; d++) {
      for (const time of times) {
        const now = { date: addDays('2026-11-02', d), time }
        const next = nextDeliveryDate(s, now)
        assert.equal(deliveryDayProblem(s, next, now), null, `next delivery ${next} is fine at ${now.date} ${time}`)
        for (let x = now.date; x < next; x = addDays(x, 1)) {
          assert.notEqual(deliveryDayProblem(s, x, now), null, `${x} is before the next delivery ${next}`)
        }
      }
    }
  }
})

test('a supplier\'s closed days and bank holidays: skipped by the next delivery, refused as a day, one warned about', () => {
  const now = { date: '2026-12-21', time: '10:00' } // a Monday
  const s = { delivery_days: [], cutoff_time: null, lead_days: 1, closures: [{ date_from: '2026-12-22', date_to: '2026-12-23', note: 'Stocktake' }] }
  assert.equal(nextDeliveryDate(s, now), '2026-12-24')
  const p = deliveryDayProblem(s, '2026-12-22', now, 'Brakes')
  assert.deepEqual([p.code, p.message], ['closed', 'Brakes is closed on Tue 22 Dec (Stocktake), until Wed 23 Dec'])
  // Bank holidays: only pointed out until the supplier is said to stop for them.
  assert.equal(deliveryDayProblem(s, '2026-12-25', now, 'Brakes'), null)
  assert.equal(bankHolidayNote(s, '2026-12-25', 'Brakes'), 'Fri 25 Dec is a bank holiday (Christmas Day): check that Brakes delivers')
  assert.equal(bankHolidayNote(s, '2026-12-24', 'Brakes'), null, 'Christmas Eve is no bank holiday')
  const stops = { ...s, no_bank_holidays: true }
  assert.equal(deliveryDayProblem(stops, '2026-12-25', now, 'Brakes').message, "Brakes doesn't deliver on bank holidays: Fri 25 Dec is Christmas Day")
  assert.equal(bankHolidayNote(stops, '2026-12-25'), null, 'already a problem, not a note')
  // 26 Dec 2026 is a Saturday: Monday 28 is its substitute day.
  assert.deepEqual(deliveryDateChoices({ ...stops, next_delivery: '2026-12-24' }, 4), ['2026-12-24', '2026-12-27', '2026-12-29', '2026-12-30'])
  assert.equal(deliveryDayProblem(stops, '2026-12-20', now).code, 'past', 'past comes first')
  // Closed for longer than anyone looks ahead: a day is still answered.
  assert.equal(nextDeliveryDate({ ...s, closures: [{ date_from: '2026-01-01', date_to: '2027-12-31' }] }, now), '2026-12-22')
})

test('words that are kept name every day by its date', () => {
  const s = { delivery_days: [], cutoff_time: '18:00', lead_days: 1 }
  const now = { date: '2026-11-02', time: '19:00' }
  assert.equal(deliveryDayProblem(s, '2026-11-03', now, 'Fresh').message, "Too late for Tue 3 Nov: Fresh's cut-off for it was 18:00 today")
  assert.equal(deliveryDayProblem(s, '2026-11-03', now, 'Fresh', { dated: true }).message, "Too late for Tue 3 Nov: Fresh's cut-off for it was Mon 2 Nov 18:00")
})

test('the day an order is for: last suggested for, else asked for, while they can come, else the next delivery', () => {
  const d = { suggested: '2026-11-06', asked: '2026-11-05', next: '2026-11-04' }
  assert.equal(orderDay(d, '2026-11-02'), '2026-11-06')
  assert.equal(orderDay({ ...d, suggested: '2026-11-01' }, '2026-11-02'), '2026-11-05')
  assert.equal(orderDay({ next: '2026-11-04' }, '2026-11-02'), '2026-11-04')
  assert.equal(orderDay(), null)
})

test('nowAt reads the venue\'s clock', () => {
  const at = new Date('2026-11-02T23:30:00Z')
  assert.deepEqual(nowAt('Europe/London', at), { date: '2026-11-02', time: '23:30' })
  assert.deepEqual(nowAt('Europe/Warsaw', at), { date: '2026-11-03', time: '00:30' })
  assert.equal(fitQty(10, { min_qty: 20 }), 20)
})

test('supplierForVenue: the venue\'s own notice and delivery details', () => {
  const supplier = { delivery_days: [1, 3], cutoff_time: '18:00', lead_days: 2, account_ref: 'MAIN' }
  const plain = supplierForVenue(supplier, null)
  assert.equal(plain.lead_days, 2)
  assert.equal(plain.delivery_phone, null)
  assert.equal(plain.driver_instructions, null)
  assert.equal(plain.slot_from, null)
  const own = supplierForVenue(supplier, {
    lead_days: 0, delivery_phone: '07700 900123', driver_instructions: 'Back door',
    slot_from: '07:00:00', slot_to: '10:30:00', account_ref: 'WARE',
  })
  assert.equal(own.lead_days, 0, 'a venue\'s 0 days is kept, not the supplier\'s 2')
  assert.equal(own.account_ref, 'WARE')
  assert.equal(own.delivery_phone, '07700 900123')
  assert.equal(own.driver_instructions, 'Back door')
  assert.equal(own.slot_from, '07:00', 'times read as HH:MM')
  assert.equal(own.slot_to, '10:30')
  assert.equal(supplierForVenue(supplier, { lead_days: null }).lead_days, 2, 'no notice of its own: the supplier\'s')
  // The venue's notice moves the first day it can have.
  const now = { date: '2026-11-02', time: '09:00' } // a Monday
  assert.equal(nextDeliveryDate(supplierForVenue({ lead_days: 1 }, null), now), '2026-11-03')
  assert.equal(nextDeliveryDate(supplierForVenue({ lead_days: 1 }, { lead_days: 3 }), now), '2026-11-05')
})

test('slotText says the slot in words', () => {
  assert.equal(slotText({ slot_from: '07:00:00', slot_to: '10:00:00' }), '07:00-10:00')
  assert.equal(slotText({ slot_from: '07:00' }), 'from 07:00')
  assert.equal(slotText({ slot_to: '10:00' }), 'by 10:00')
  assert.equal(slotText({}), null)
  assert.equal(slotText(), null)
})

test('checkoutText: one line each, the note before the instructions, the venue\'s phone as a fallback', () => {
  const venue = { name: 'Ware', address_line1: '12 Mill Lane', city: 'Ware', postcode: 'SG12 9AA', phone: '01920 000111' }
  const po = {
    number: 12, delivery_date: '2026-11-03', account_ref: 'JJ-555', delivery_phone: '07700 900123',
    driver_instructions: 'Back door', notes: null, slot_from: '07:00', slot_to: '10:00',
  }
  assert.equal(checkoutText(po, venue), [
    'Account: JJ-555',
    'Deliver to: Ware, 12 Mill Lane, Ware, SG12 9AA',
    'Delivery: Tue 3 Nov, 07:00-10:00',
    'Phone: 07700 900123',
    'Instructions: Back door',
    'Our order: PO-00012',
  ].join('\n'))
  const plain = checkoutText({ ...po, notes: 'Ring first', delivery_phone: null, slot_from: null, slot_to: null, account_ref: null }, venue)
  assert.match(plain, /^Deliver to: /, 'no account: the line is left out')
  assert.match(plain, /Delivery: Tue 3 Nov\n/, 'no slot: just the day')
  assert.match(plain, /Phone: 01920 000111/, 'no delivery phone: the venue\'s own')
  assert.match(plain, /Instructions: Ring first/, 'the order\'s note wins')
  assert.equal(checkoutText({ number: 1 }, {}), 'Our order: PO-00001', 'nothing else known: just our number')
})

test('deadlinePassed: from the cutoff minute on the deadline day; the whole day without a cutoff', () => {
  const s = { cutoff_time: '18:00', lead_days: 1 }
  assert.equal(deadlinePassed(s, '2026-11-03', { date: '2026-11-02', time: '17:59' }), false)
  assert.equal(deadlinePassed(s, '2026-11-03', { date: '2026-11-02', time: '18:00' }), true, 'the cutoff minute itself has passed')
  assert.equal(deadlinePassed(s, '2026-11-03', { date: '2026-11-03', time: '06:00' }), true, 'the day after the deadline')
  assert.equal(deadlinePassed(s, '2026-11-05', { date: '2026-11-02', time: '23:00' }), false, 'a later day is fine')
  const noCutoff = { cutoff_time: null, lead_days: 1 }
  assert.equal(deadlinePassed(noCutoff, '2026-11-03', { date: '2026-11-02', time: '23:59' }), false, 'all of the deadline day')
  assert.equal(deadlinePassed(noCutoff, '2026-11-03', { date: '2026-11-03', time: '00:00' }), true)
  assert.equal(deadlinePassed(s, null, { date: '2026-11-02', time: '12:00' }), false, 'no day: nothing to be late for')
  // The same rule as the late problem.
  for (const time of ['00:00', '17:59', '18:00', '23:59']) {
    const now = { date: '2026-11-02', time }
    assert.equal(deliveryDayProblem(s, '2026-11-03', now)?.code === 'late', deadlinePassed(s, '2026-11-03', now), time)
  }
})

test('quickOrder: CODE:QTY per code, the same code once, lines without a code apart', () => {
  const q = quickOrder([
    { code: 'MEA161', name: 'Chicken thigh', qty: 20 },
    { code: ' POR106 ', name: 'Pork belly', qty: 7 },
    { code: 'mea161', name: 'Chicken thigh (2nd line)', qty: 2.5 },
    { code: '', name: 'Napkins', qty: 3 },
    { code: null, name: 'Gloves', qty: 1 },
    { code: 'ZERO1', name: 'Taken off', qty: 0 },
    { code: 'NEG1', name: 'Odd', qty: -2 },
    { code: 'NAN1', name: 'Odd too', qty: 'x' },
  ])
  assert.equal(q.text, 'MEA161:22.5,POR106:7', 'merged without regard to case, first spelling kept, trimmed')
  assert.deepEqual(q.coded.map(l => [l.code, l.name, l.qty]), [['MEA161', 'Chicken thigh', 22.5], ['POR106', 'Pork belly', 7]])
  assert.deepEqual(q.noCode, [{ name: 'Napkins', qty: 3 }, { name: 'Gloves', qty: 1 }])
  assert.equal(quickOrder([{ code: 'A1', qty: 1 }, { code: 'B2', qty: 2 }], { sep: '\n' }).text, 'A1:1\nB2:2')
  assert.equal(quickOrder([]).text, '')
  assert.equal(quickOrder(null).text, '')
  // Several small additions stay exact.
  assert.equal(quickOrder([{ code: 'R', qty: 0.1 }, { code: 'R', qty: 0.2 }]).text, 'R:0.3')
})

test('quickOrderCsv: a heading, one row per code, safe for spreadsheets', () => {
  const csv = quickOrderCsv([
    { code: 'MEA161', name: 'Chicken thigh, boneless', qty: 20 },
    { code: 'POR106', name: 'The "best" belly', qty: 7 },
    { code: '=HYPERLINK(1)', name: '@SUM(A1)', qty: 1 },
    { code: '', name: 'Napkins', qty: 3 },
    { code: 'mea161', name: 'again', qty: 1 },
  ])
  assert.equal(csv, 'code,name,qty\r\n' +
    'MEA161,"Chicken thigh, boneless",21\r\n' +
    'POR106,"The ""best"" belly",7\r\n' +
    "'=HYPERLINK(1),'@SUM(A1),1\r\n")
  assert.equal(quickOrderCsv([]), 'code,name,qty\r\n', 'just the heading when no line has a code')
})

test('basketFromText reads the quick order and the usual ways of writing a code and a quantity', () => {
  const read = t => basketFromText(t).rows.map(r => (r.error ? ['!', r.code ?? null] : [r.code, r.qty]))
  assert.deepEqual(read('MEA161:20,POR106:7'), [['MEA161', 20], ['POR106', 7]], 'our own quick order')
  assert.deepEqual(read('MEA161:20;POR106:7'), [['MEA161', 20], ['POR106', 7]])
  assert.deepEqual(read('MEA161:20\nPOR106:7.5\n\n'), [['MEA161', 20], ['POR106', 7.5]], 'one a line, blank lines skipped')
  assert.deepEqual(read('BF-RICE, 3'), [['BF-RICE', 3]], 'a CSV line without headings')
  assert.deepEqual(read('MEA161\t4'), [['MEA161', 4]], 'pasted from a spreadsheet')
  assert.deepEqual(read('MEA161 x 20'), [['MEA161', 20]])
  assert.deepEqual(read('MEA161 x20'), [['MEA161', 20]])
  assert.deepEqual(read('MEA161 = 2.5'), [['MEA161', 2.5]])
  assert.deepEqual(read('20 x MEA161'), [['MEA161', 20]], 'the quantity first, with an x')
  assert.deepEqual(read('20x MEA161'), [['MEA161', 20]])
  assert.deepEqual(read('BOX 20'), [['BOX', 20]], 'an X inside a code is not a times sign')
  assert.deepEqual(read('BF 1234 20'), [['BF 1234', 20]], 'a code with a space, the quantity last')
  assert.deepEqual(read('4 x XYZ 9'), [['XYZ 9', 4]], 'N x before a code with a number in it')
  assert.deepEqual(read('12345 6'), [['12345', 6]], 'a number code then a quantity')
  assert.deepEqual(read('"Q1";5'), [['Q1', 5]], 'quotes round a code')
  // Two numbers either side of an x, and lines with no quantity, are refused, never guessed.
  assert.deepEqual(read('12345 x 6\n6 x 12345\n2X4'), [['!', null], ['!', null], ['!', null]])
  const bad = basketFromText('MEA161\nPOR106:7')
  assert.deepEqual(bad.rows[0], { row: 1, code: 'MEA161', error: "Couldn't read a code and a quantity", text: 'MEA161' })
  assert.deepEqual(bad.rows[1], { row: 2, code: 'POR106', qty: 7 }, 'row is the line number')
  assert.equal(basketFromText('12345 x 6').rows[0].text, '12345 x 6', 'what was written comes back with the reason')
  assert.deepEqual(basketFromText('').rows, [])
  assert.deepEqual(basketFromText(null).rows, [])
})

test('basketFromText and basketFromSheet: CSV with headings, in any order, quoted, with a name', () => {
  const text = 'Description,Qty,Product code,Price\n"Chicken thigh, boneless",20,MEA161,45.00\nPork belly,7,POR106,30\n,,,\nRice,x,RICE1,9\nNapkins,3,,1'
  const { rows } = basketFromText(text)
  assert.deepEqual(rows[0], { row: 2, code: 'MEA161', qty: 20, name: 'Chicken thigh, boneless' })
  assert.deepEqual(rows[1], { row: 3, code: 'POR106', qty: 7, name: 'Pork belly' })
  assert.equal(rows.length, 4, 'the empty row is skipped')
  assert.equal(rows[2].row, 5)
  assert.equal(rows[2].error, 'Quantity missing or not a number')
  assert.equal(rows[2].code, 'RICE1')
  assert.deepEqual(rows[3], { row: 6, qty: 3, name: 'Napkins' }, 'a product with no code is known by its name')
  // Semicolons and tabs as the separator.
  assert.deepEqual(basketFromText('Code;Quantity\nA1;2').rows, [{ row: 2, code: 'A1', qty: 2 }])
  assert.deepEqual(basketFromText('SKU\tUnits\nA1\t2').rows, [{ row: 2, code: 'A1', qty: 2 }])
  // Three columns or more without headings: a code then a quantity, else said once.
  assert.deepEqual(basketFromText('A1\t2\tRice\nB2\t3\tOil').rows, [{ row: 1, code: 'A1', qty: 2 }, { row: 2, code: 'B2', qty: 3 }])
  assert.match(basketFromText('A1,Rice,2\nB2,Oil,3').error, /No code and quantity columns/)
  assert.match(basketFromText('Supplier,Total\nBrakes,2').error, /No code and quantity columns/, 'headings for something else')
  assert.deepEqual(basketFromText('A1,2\nB2,3').rows.map(r => r.code), ['A1', 'B2'], 'a code and a quantity a line is not headings')
  assert.equal(basketFromText('A1:2,B2:3,C3:4').rows.length, 3, 'code:qty pairs are never read as columns')
  // A sheet without headings: a code then a quantity.
  assert.deepEqual(basketFromSheet([['A1', 2], ['B2', '3.5'], ['', '']]).rows,
    [{ row: 1, code: 'A1', qty: 2 }, { row: 2, code: 'B2', qty: 3.5 }])
  // Headings that name neither column: another layout, said once.
  assert.match(basketFromSheet([['Supplier', 'Total'], ['X', 2]]).error, /No code and quantity columns/)
  assert.match(basketFromSheet([['Code', 'Price'], ['X', 2]]).error, /No code and quantity columns/)
  assert.match(basketFromSheet([['Description', 2], ['MEA161', 3]]).error, /No code and quantity columns/,
    'a first row naming a column is headings, even with a number beside it')
  // Leading empty rows are skipped before the headings.
  assert.deepEqual(basketFromSheet([[], ['', ''], ['Code', 'Qty'], ['A1', 1]]).rows, [{ row: 4, code: 'A1', qty: 1 }])
  assert.deepEqual(basketFromSheet([]).rows, [])
})

test('mergeBasket adds up a code that comes twice and keeps the errors apart', () => {
  const m = mergeBasket([
    { row: 1, code: 'MEA161', qty: 20 },
    { row: 2, code: 'mea161 ', qty: 2.5 },
    { row: 3, code: 'POR106', qty: 0 },
    { row: 4, code: 'X', error: 'nope' },
  ].map(r => (r.code && !r.error ? { ...r, code: r.code.trim() } : r)))
  assert.deepEqual(m.lines, [
    { code: 'MEA161', qty: 22.5, rows: [1, 2], name: null },
    { code: 'POR106', qty: 0, rows: [3], name: null },
  ])
  assert.deepEqual(m.errors, [{ row: 4, code: 'X', error: 'nope' }])
  assert.deepEqual(mergeBasket([{ row: 1, code: 'R', qty: 0.1 }, { row: 2, code: 'R', qty: 0.2 }]).lines[0].qty, 0.3)
})

test('basketDiff: added, changed, taken off, unknown, switched off, on two products', () => {
  const S = 'sup-1', OTHER = 'sup-2'
  const pack = { pack_name: 'Case', pack_count: 1, pack_qty: 5, pack_unit: 'kg' }
  const quotes = [
    { id: 'q1', item_id: 'i1', item_name: 'Chicken thigh', supplier_code: 'MEA161', live: true, ...pack },
    { id: 'q2', item_id: 'i2', item_name: 'Pork belly', supplier_code: 'POR106', live: true, ...pack, min_qty: 2 },
    { id: 'q3', item_id: 'i3', item_name: 'Rice', supplier_code: 'RICE1', live: true, ...pack, order_multiple: 2 },
    { id: 'q4', item_id: 'i4', item_name: 'Old oil', supplier_code: 'OIL9', live: false, ...pack },
    { id: 'q5', item_id: 'i5', item_name: 'Salt', supplier_code: 'DUP1', live: true, ...pack },
    { id: 'q6', item_id: 'i6', item_name: 'Sea salt', supplier_code: 'dup1', live: true, ...pack },
    { id: 'q7', item_id: 'i7', item_name: 'Flour', supplier_code: 'FLR1', live: true, ...pack },
    { id: 'q8', item_id: 'i8', item_name: 'Sugar', supplier_code: 'SUG1', live: true, ...pack },
    { id: 'q9', item_id: 'i1', item_name: 'Chicken thigh', supplier_code: 'MEA162', live: true, ...pack, pack_qty: 10 },
    { id: 'q10', item_id: 'i10', item_name: 'Eggs', supplier_code: 'EGG1', live: true, ...pack },
  ]
  const ours = id => ({ ...quotes.find(q => q.id === id), supplier_id: S, supplier_name: 'Bidfood' })
  const lines = [
    { item_id: 'i2', item_name: 'Pork belly', qty: 1, quote: ours('q2') },             // qty changes
    { item_id: 'i7', item_name: 'Flour', qty: 4, quote: ours('q7') },                  // the same
    { item_id: 'i8', item_name: 'Sugar', qty: 3, quote: ours('q8') },                  // not in the basket: taken off
    { item_id: 'i3', item_name: 'Rice', qty: 2, quote: { id: 'qx', supplier_id: OTHER, supplier_name: 'Brakes', supplier_code: 'BR-R', ...pack } },
    { item_id: 'i9', item_name: 'Butter', qty: 1, quote: { id: 'qy', supplier_id: OTHER, supplier_name: 'Brakes', supplier_code: 'BUT', ...pack } },
    { item_id: 'i10', item_name: 'Eggs', qty: 6, quote: ours('q10') },                 // 0 in the basket: taken off
    { item_id: 'i11', item_name: 'Cups', qty: 0, quote: ours('q8') },                  // no quantity: ignored
  ]
  const basket = mergeBasket([
    { row: 1, code: 'MEA161', qty: 20 }, { row: 2, code: 'por106', qty: 1.5 }, { row: 3, code: 'RICE1', qty: 3 },
    { row: 4, code: 'OIL9', qty: 1 }, { row: 5, code: 'DUP1', qty: 1 }, { row: 6, code: 'NEW1', qty: 4, name: 'Mystery' },
    { row: 7, code: 'FLR1', qty: 4 }, { row: 8, code: 'MEA162', qty: 1 }, { row: 9, code: 'EGG1', qty: 0 },
  ]).lines
  const d = basketDiff({ basket, quotes, lines, supplierId: S })
  assert.deepEqual(d.added.map(a => [a.code, a.item_id, a.quote_id, a.qty, a.qty_problem ?? null]), [['MEA161', 'i1', 'q1', 20, null]])
  assert.equal(d.added[0].pack, 'Case \u00b7 5 kg')
  assert.deepEqual(d.changed.map(c => [c.code, c.item_id, c.from_qty, c.qty, c.basket_qty ?? null, c.qty_problem ?? null, c.from?.supplier_name ?? null]), [
    ['POR106', 'i2', 1, 2, 1.5, 'Minimum 2', null],     // the supplier's spelling; up to the minimum, as placing does
    ['RICE1', 'i3', 2, 4, 3, 'In steps of 2', 'Brakes'], // moves from another supplier's price, in steps of 2
  ])
  assert.deepEqual(d.changed[1].from, { supplier_name: 'Brakes', code: 'BR-R', pack: 'Case \u00b7 5 kg' })
  assert.deepEqual(d.removed.map(r => [r.item_id, r.qty]), [['i10', 6], ['i8', 3]], 'taken off by a 0, then missing from the basket')
  assert.equal(d.unchanged, 1)
  assert.ok(!('basket_qty' in d.added[0]), 'a quantity that fits says nothing more')
  // A basket quantity that rounds up to what the line has already is no change.
  const same = basketDiff({ basket: mergeBasket([{ row: 1, code: 'POR106', qty: 1.2 }]).lines, quotes, supplierId: S,
    lines: [{ item_id: 'i2', item_name: 'Pork belly', qty: 2, quote: ours('q2') }] })
  assert.equal(same.unchanged, 1)
  assert.equal(same.changed.length, 0)
  assert.deepEqual(d.unknown, [{ rows: [6], code: 'NEW1', qty: 4, name: 'Mystery', key: 'code:new1|mystery', near: [] }])
  assert.deepEqual(d.switched_off, [{ rows: [4], code: 'OIL9', item_name: 'Old oil' }])
  assert.deepEqual(d.ambiguous, [{ rows: [5], code: 'DUP1', items: ['Salt', 'Sea salt'] }])
  assert.equal(d.errors.length, 1, 'a second code for the same item')
  assert.match(d.errors[0].error, /MEA161 is Chicken thigh too/)
  assert.deepEqual(d.errors[0].rows, [8])
  // Butter is another supplier's: never taken off by this basket.
  assert.ok(!d.removed.some(r => r.item_id === 'i9'))
  // Keeping lines the basket doesn't have.
  const keep = basketDiff({ basket, quotes, lines, supplierId: S, removeMissing: false })
  assert.deepEqual(keep.removed.map(r => r.item_id), ['i10'], 'only what the basket sets to 0')
  // A line on a switched-off price of this supplier: the basket's code moves it to the live price.
  const gone = basketDiff({
    basket: mergeBasket([{ row: 1, code: 'MEA161', qty: 2 }]).lines, quotes, supplierId: S,
    lines: [{ item_id: 'i1', item_name: 'Chicken thigh', qty: 5, quote: { ...ours('q1'), id: 'q-old', supplier_code: 'MEA161' } }],
  })
  assert.deepEqual(gone.changed.map(c => [c.quote_id, c.from_qty, c.qty]), [['q1', 5, 2]])
  // An empty basket takes every line of this supplier off, and only those.
  const empty = basketDiff({ basket: [], quotes, lines, supplierId: S })
  assert.deepEqual(empty.removed.map(r => r.item_id).sort(), ['i10', 'i2', 'i7', 'i8'])
})

test('outOfStock: the date is the first day it can be delivered again', () => {
  const q = { out_of_stock_until: '2026-11-10', out_of_stock_note: 'Depot fire' }
  assert.deepEqual(outOfStock(q, '2026-11-09'), { until: '2026-11-10', note: 'Depot fire' })
  assert.equal(outOfStock(q, '2026-11-10'), null, 'back on the day itself')
  assert.equal(outOfStock(q, '2026-11-20'), null)
  assert.equal(outOfStock(q, null), null, 'no day to judge')
  assert.equal(outOfStock({}, '2026-11-01'), null, 'nothing set')
  assert.equal(outOfStock(null, '2026-11-01'), null)
  assert.deepEqual(outOfStock({ out_of_stock_until: '2026-11-10' }, '2026-11-01'), { until: '2026-11-10', note: null })
  // A timestamp-shaped value (a date column read without ::text) still compares by its day.
  assert.deepEqual(outOfStock({ out_of_stock_until: '2026-11-10T00:00:00.000Z' }, '2026-11-09T12:00'), { until: '2026-11-10', note: null })
  assert.equal(outOfStockText(q, '2026-11-03', 'Brakes'), 'Out of stock at Brakes until Tue 10 Nov')
  assert.equal(outOfStockText(q, '2026-11-03'), 'Out of stock until Tue 10 Nov')
  assert.equal(outOfStockText(q, '2026-11-10', 'Brakes'), null)
})

// Stock on hand (migration 287; since inventory phase 4a the moves of
// shared/stock.js, re-exported here): the last count plus what came after it.
test('stockOnHand: count plus received after it; no count, no figure (re-exported from shared/stock.js)', async () => {
  const { stockOnHand, countToBase } = await import('../procurement.js')
  const moves = [
    { kind: 'count', qty_base: 1000, at: '2026-11-20T20:00:00Z' },
    { kind: 'delivery', qty_base: 500, at: '2026-11-20T19:59:00Z' },
    { kind: 'delivery', qty_base: 12000, at: '2026-11-21T08:00:00Z' },
  ]
  const r = stockOnHand({ moves })
  assert.equal(r.on_hand, 13000)
  assert.equal(r.received_since, 12000, 'what came before the count is in the count')
  assert.equal(r.sales_counted, true)
  assert.equal(stockOnHand({ moves: moves.filter(m => m.kind !== 'count') }).on_hand, null)
  assert.equal(countToBase(1.5, 'l', 'ml'), 1500)
  assert.equal(countToBase(3, 'each', 'g'), null)
})

test('order up to par (inventory phase 5): on hand and on order come off the par, in whole packs', () => {
  // A case of 6 x 2 kg (12 kg), ordered in whole cases, at least 1.
  const q = { pack_base_qty: 12000, min_qty: 1, order_multiple: 1 }
  assert.equal(packsToPar(30000, q), 3, 'the par as it is: 30 kg is 2.5 cases, so 3')
  assert.equal(packsToPar(30000, q, { on_hand: 9000, on_order: 0 }), 2, '21 kg short: 2 cases')
  assert.equal(packsToPar(30000, q, { on_hand: 9000, on_order: 12000 }), 1, 'a case already on order: 1 more')
  assert.equal(packsToPar(30000, q, { on_hand: 31000, on_order: 0 }), 0, 'over par: nothing')
  assert.equal(packsToPar(30000, q, { on_hand: -2000, on_order: 0 }), 3, 'below zero on hand counts as none')
  assert.equal(packsToPar(30000, q, { on_hand: null, on_order: 12000 }), 2, 'never counted: only what is on order comes off')
  assert.equal(packsToPar(null, q, { on_hand: 0 }), 0)
  assert.equal(parModeOf(null, true), 'up_to', 'counted: up to par by default')
  assert.equal(parModeOf(null, false), 'order', 'never counted: the par as it is')
  assert.equal(parModeOf('order', true), 'order', 'the venue\'s own setting wins')
  assert.equal(parModeOf('up_to', false), 'up_to')
  assert.deepEqual(parStock('up_to', { on_hand: 5, on_order: 2, used_7d: 9 }), { on_hand: 5, on_order: 2 })
  assert.equal(parStock('order', { on_hand: 5 }), null)
  assert.equal(parStock('up_to', undefined), null, 'no stock figures (no Stock view): the par as it is')
})

test('orderDue: only on the deadline day, for a supplier this venue orders from that weekday, until something is ordered', () => {
  // 2026-12-23 is a Wednesday; Thursday deliveries, a day's notice, order by 14:00.
  const s = { delivery_days: [4], lead_days: 1, cutoff_time: '14:00', next_delivery: '2026-12-24' }
  const days = ['2026-12-17', '2026-12-10']
  const wed = { date: '2026-12-23', time: '09:00' }
  assert.deepEqual(orderDue(s, { days }, wed), { delivery_date: '2026-12-24', by: '14:00' })
  assert.equal(orderDue(s, { days, taken: true }, wed), null, 'ordered already')
  assert.equal(orderDue(s, { days: ['2026-12-17'] }, wed), null, 'one delivery is not a habit')
  assert.equal(orderDue(s, { days: ['2026-12-16', '2026-12-09'] }, wed), null, 'other weekdays')
  assert.equal(orderDue(s, { days }, { date: '2026-12-22', time: '09:00' }), null, 'the day before')
  assert.equal(orderDue({ ...s, delivery_days: [] }, { days }, wed), null, 'any day: no day is the day')
  assert.equal(orderDue({ ...s, next_delivery: null }, { days }, wed), null)
})

test('similarOrders: much the same things for the day beside it or from another supplier, never the order that would be added to', () => {
  const lines = [{ item_id: 'a', base: 10000 }, { item_id: 'b', base: 5000 }, { item_id: 'c', base: 0 }]
  const same = [{ item_id: 'a', base: 10000 }, { item_id: 'b', base: 5000 }]
  const mine = { supplier_id: 's1', date: '2026-12-24' }
  const at = (supplier_id, delivery_date, items = same) => ({ id: supplier_id + delivery_date, supplier_id, delivery_date, items })
  assert.deepEqual(similarOrders(lines, [at('s1', '2026-12-25')], mine).map(p => [p.same, p.of]), [[2, 2]])
  assert.equal(similarOrders(lines, [at('s2', '2026-12-24')], mine).length, 1, 'another supplier, the same day')
  assert.equal(similarOrders(lines, [at('s1', '2026-12-24')], mine).length, 0, 'the order it would go on: asked about apart')
  assert.equal(similarOrders(lines, [at('s1', '2026-12-26')], mine).length, 0, 'two days on')
  assert.equal(similarOrders(lines, [at('s1', '2026-12-25', [same[0], { item_id: 'b', base: 20000 }])], mine).length, 0, 'half of it')
  assert.equal(similarOrders([], [at('s1', '2026-12-25')], mine).length, 0)
})

test('leftProblem: only what stays with the first supplier is judged by its minimum and steps', () => {
  assert.equal(leftProblem(12, 2, { min_qty: 10 }), null, '10 stay')
  assert.equal(leftProblem(12, 3, { min_qty: 10 }), '9 left would be below the minimum of 10')
  assert.equal(leftProblem(12, 3, { order_multiple: 2 }), "9 left wouldn't be in steps of 2")
  assert.equal(leftProblem(12, 12, { min_qty: 10 }), null, 'the whole line')
  assert.equal(leftProblem(12, 0, { min_qty: 20 }), null)
})

test('a delivery line: Not delivered is none of it, and a quantity typed on it means some came', () => {
  assert.equal(arrivedQty(4, 'missing'), 0)
  assert.equal(arrivedQty(4, 'damaged'), 4)
  assert.equal(arrivedQty(null, null), null)
  const gone = { received_qty: 0, status: 'missing', note: 'Rang them' }
  assert.deepEqual(withArrived(gone, 4), { received_qty: 4, status: null, note: 'Rang them' })
  assert.deepEqual(withArrived(gone, 0), gone, 'still none')
  assert.equal(withArrived({ received_qty: 4, status: 'damaged' }, 3).status, 'damaged', 'another word stays')
})

test('asShown: an order is what its review showed only with the same items, quantities and prices', () => {
  const now = [{ item_id: 'milk', qty: 3, quote_id: 'farm' }, { item_id: 'oil', qty: 0.3, quote_id: 'mill' }]
  assert.equal(asShown(undefined, now), true, 'nothing shown: any order will do')
  assert.equal(asShown([{ item_id: 'oil', qty: 0.1 + 0.2, quote_id: 'mill' }, { item_id: 'milk', qty: 3 }], now), true, 'in any order; the price only when it is given')
  assert.equal(asShown([{ ...now[0], qty: 9 }, now[1]], now), false)
  assert.equal(asShown([{ ...now[0], quote_id: 'dairy' }, now[1]], now), false)
  assert.equal(asShown([now[0]], now), false)
  assert.equal(asShown([...now, { item_id: 'rice', qty: 1 }], now), false)
  assert.equal(asShown([], now), false)
})

// ── Quick order layouts, mistyped codes, baskets by name (26 Dec 2026) ──

const pack5 = { pack_name: 'Case', pack_count: 1, pack_qty: 5, pack_unit: 'kg' }
const price = (id, item, code, more = {}) => ({ id, item_id: 'i-' + item, item_name: item, supplier_code: code, live: true, ...pack5, ...more })
const byText = (text, quotes, more = {}) => basketDiff({ basket: mergeBasket(basketFromText(text).rows).lines, quotes, lines: [], supplierId: 'S', ...more })

test('supplierQuickOrder: the usual layout until a supplier has its own', () => {
  const lines = [{ code: 'MEA161', name: 'Thigh; boneless', pack: 'Case \u00b7 5 kg', qty: 20 }, { code: 'mea161', name: 'x', qty: 1 }, { name: 'Napkins', qty: 2 }, { code: 'POR106', name: 'Belly', qty: 0.5 }]
  const usual = supplierQuickOrder(lines, null)
  assert.equal(usual.text, 'MEA161:21,POR106:0.5')
  assert.equal(usual.text, quickOrder(lines).text)
  assert.equal(usual.file.content, quickOrderCsv(lines))
  assert.equal(usual.own, false)
  const own = supplierQuickOrder(lines, { as: 'file', separator: 'semicolon', heading: true, columns: [{ key: 'qty', title: 'Menge' }, { key: 'code' }, { key: 'name' }, { key: 'pack' }] })
  assert.equal(own.text, 'Menge;code;name;pack\n21;MEA161;"Thigh; boneless";Case 5 kg\n0.5;POR106;Belly;')
  assert.equal(own.file.content, own.text.replace(/\n/g, '\r\n') + '\r\n')
  assert.equal(own.file.ext, 'csv')
  assert.deepEqual(own.noCode, [{ name: 'Napkins', qty: 2 }], 'what has no code is still said')
  const tab = supplierQuickOrder(lines, { as: 'text', separator: 'tab', heading: false, columns: [{ key: 'code' }, { key: 'qty' }] })
  assert.equal(tab.text, 'MEA161\t21\nPOR106\t0.5')
  assert.equal(tab.file.ext, 'txt')
  assert.equal(supplierQuickOrder([], { as: 'text', separator: 'tab', heading: true, columns: [{ key: 'code' }, { key: 'qty' }] }).text, '', 'no headings over nothing')
})

test('a layout never gives a spreadsheet a formula, however it is split', () => {
  const bad = ['=1+1', '+44', '-2', '@SUM(A1)', 'x;=1+1', 'x,=1+1', 'x\t=1+1', 'x\r\n=1+1', ' =1', 'a, +b', 'x,"=1+1,y', 'x;\'=1+1']
  for (const separator of ['comma', 'semicolon', 'tab', 'colon', 'space']) {
    const columns = ['colon', 'space'].includes(separator) ? [{ key: 'code', title: '=T' }, { key: 'qty' }] : [{ key: 'name', title: '=N' }, { key: 'code' }, { key: 'qty' }]
    const { file } = supplierQuickOrder(bad.map((b, i) => ({ code: b + i, name: b, qty: 1 })), { as: 'file', separator, heading: true, columns })
    for (const cell of file.content.split(/[,;\t\r\n]/)) assert.doesNotMatch(cell.replace(/^"+/, ''), /^\s*[=+\-@]/, separator + ': ' + JSON.stringify(cell))
  }
})

test('quickLayoutProblem: a code and a quantity, each once, and only those two in a quick order box', () => {
  const of = (separator, ...keys) => quickLayoutProblem({ as: 'text', separator, heading: false, columns: keys.map(key => ({ key })) })
  assert.equal(of('comma', 'qty', 'code'), null)
  assert.match(of('comma', 'code', 'name'), /needs/)
  assert.match(of('comma', 'code', 'qty', 'code'), /once/)
  assert.match(of('colon', 'code', 'qty', 'name'), /only works/)
  assert.match(of('pipe', 'code', 'qty'), /between/)
  assert.equal(quickLayoutProblem(null), null)
})

test('nearCodes: a slip or two, the marks and look-alikes, likeliest first; never a price switched off', () => {
  const quotes = [price('a', 'Thigh', 'MEA161'), price('b', 'Belly', 'MEA116'), price('c', 'Rice', '00451-20'), price('d', 'Old', 'MEA162', { live: false }), price('e', 'Oil', 'OIL5'), price('f', 'No code', null)]
  const near = c => nearCodes(c, quotes).map(q => q.id)
  assert.deepEqual(near('MEA-161'), ['a', 'b'], 'the same but for a mark, then two figures swapped')
  assert.deepEqual(near('MEA16'), ['b', 'a'], 'a figure left out of either')
  assert.deepEqual(near('MEAI61'), ['a'], 'an I for a 1')
  assert.deepEqual(near('45120'), ['c'], 'the zeros in front left out')
  assert.deepEqual(near('OIL6'), ['e'])
  assert.deepEqual(near('XYZ999'), [])
  assert.deepEqual(near('OI'), [], 'too short to say')
  assert.deepEqual(near(''), [])
})

test('basketFromText and basketFromSheet: a product in place of a code, words above the table, the right number column', () => {
  assert.deepEqual(basketFromText('Product,Pack size,Qty\nChicken thigh,5kg,3').rows, [{ row: 2, qty: 3, name: 'Chicken thigh', pack: '5kg' }])
  const mail = 'Hello,\n\nThank you for your order 12345\n\nItem\tAmount\tQty\nChicken thigh\t12\t3\nTotal\t12\t'
  const { rows } = basketFromText(mail)
  assert.deepEqual(rows[0], { row: 6, qty: 3, name: 'Chicken thigh' }, 'Qty, not the Amount before it')
  assert.match(rows[1].error, /Quantity missing/)
  assert.ok(basketFromSheet([['Order number', 12345]], { headings: true }).error, 'a page needs headings')
  assert.ok(basketFromSheet([['Description', 'Amount'], ['Delivery', 3]], { headings: true }).error, 'a table of sums is not a basket')
})

test('basketDiff: a name is filled in only when it is exactly one product, and says so', () => {
  const quotes = [price('q1', 'Chicken thigh', null), price('q2', 'Pork belly', 'POR1', { product_name: 'Belly rind on' }),
    price('q3', 'Rice', 'R1'), price('q4', 'Rice', 'R2', { item_id: 'i-Rice', pack_qty: 10 }), price('q5', 'Lard', 'L1', { live: false }), price('q6', 'Cola', 'C1')]
  const one = byText('Product,Qty\nchicken  THIGH,3', quotes)
  assert.deepEqual(one.added.map(a => [a.quote_id, a.qty, a.by, a.said]), [['q1', 3, 'name', 'chicken  THIGH']])
  assert.equal(one.unknown.length, 0)
  assert.equal(byText('Product,Qty\nBelly rind on,1', quotes).added[0].by, 'name', 'the supplier\'s own name')
  const asked = (text, more) => { const d = byText(text, quotes, more); assert.equal(d.added.length, 0, text); return d.unknown[0].near.map(n => n.quote_id) }
  assert.deepEqual(asked('Product,Qty\nPork belly,1'), ['q2'], 'our name for something they call otherwise')
  assert.deepEqual(asked('Product,Qty\nRice,1'), ['q3', 'q4'], 'one name in two packs')
  assert.deepEqual(asked('Product,Qty\nChicken thighs boneless,1'), ['q1'], 'like it, but not it')
  assert.deepEqual(asked('Product,Pack,Qty\nChicken thigh,10 kg,1'), ['q1'], 'another pack')
  assert.deepEqual(asked('Code,Product,Qty\nZZ99,Cola,1'), ['q6'], 'another code than the one saved')
  assert.deepEqual(asked('Cola 330'), ['q6'], 'a number that may be part of the name')
  assert.equal(byText('Cola: 330', quotes).added[0].qty, 330)
  assert.equal(byText('Product,Pack,Qty\nChicken thigh,5kg,1', quotes).added.length, 1, 'the same pack in other words')
  assert.equal(byText('Product,Pack,Qty\nRice,Case \u00b7 10 kg,1', quotes).added[0].quote_id, 'q4', 'two packs told apart')
  assert.deepEqual(byText('Product,Qty\nLard,1', quotes).switched_off.map(x => x.item_name), ['Lard'])
  assert.equal(byText('Product,Qty\nR1,2', quotes).added[0].by, undefined, 'codes in a column headed Product')
  assert.deepEqual(asked('Product,Qty\nCI,2'), [], 'too short to say')
  assert.deepEqual(byText('Product,Qty\nMEA116,2', [price('z', 'Thigh', 'MEA161')]).unknown[0].near.map(n => n.code), ['MEA161'], 'a slip in a code there')
  assert.deepEqual(byText('Product,Qty\nMystery,2', quotes).unknown[0].near, [])
})

test('basketDiff: what a person picks, what is kept until they do, and a code before a name', () => {
  const quotes = [price('q1', 'Chicken thigh', 'MEA161'), price('q2', 'Rice', 'R1'), price('q3', 'Oil', 'OIL5', { live: false })]
  const ours = q => ({ ...q, supplier_id: 'S', supplier_name: 'Bidfood' })
  const lines = [{ item_id: 'i-Chicken thigh', item_name: 'Chicken thigh', qty: 2, quote: ours(quotes[0]) }, { item_id: 'i-Rice', item_name: 'Rice', qty: 4, quote: ours(quotes[1]) }]
  const d = byText('MEA116:5', quotes, { lines })
  assert.equal(d.changed.length, 0, 'a slip is never taken by itself')
  assert.deepEqual(d.unknown[0].near.map(n => n.code), ['MEA161'])
  assert.deepEqual(d.kept.map(k => k.item_id), ['i-Chicken thigh'], 'it may well be in the basket: not taken off')
  assert.deepEqual(d.removed.map(k => k.item_id), ['i-Rice'])
  const said = byText('MEA116:5', quotes, { lines, picks: { [d.unknown[0].key]: 'q1' } })
  assert.deepEqual(said.changed.map(c => [c.quote_id, c.from_qty, c.qty, c.by, c.said]), [['q1', 2, 5, 'pick', 'MEA116']])
  assert.equal(said.kept.length, 0)
  for (const pick of ['q3', 'nobody']) assert.equal(byText('MEA116:5', quotes, { picks: { 'code:mea116': pick } }).unknown.length, 1, 'only a live price of theirs')
  assert.equal(byText('MEA161:5', quotes, { picks: { 'code:mea161': 'q2' } }).added[0].quote_id, 'q1', 'a pick never overrides a code')
  const both = byText('Code,Product,Qty\n,Chicken thigh,9\nMEA161,,5', quotes)
  assert.deepEqual(both.added.map(a => a.qty), [5])
  assert.match(both.errors[0].error, /MEA161 is Chicken thigh too/)
})

test('basketDiff: what the review found', () => {
  const quotes = [price('a', 'Chips', null, { pack_qty: 10 }), price('b', 'Peas', null), price('c', 'Sweet Chilli', 'SC1')]
  for (const none of ['N/A', '-', 'n.a', 'none']) {
    assert.deepEqual(byText(`Code,Product,Qty\n${none},Chips,2\n${none},Peas,3`, quotes).added.map(x => [x.quote_id, x.qty]), [['a', 2], ['b', 3]], none)
  }
  const shared = byText('Code,Product,Qty\nX99,Chips,2\nX99,Peas,3', quotes)
  assert.deepEqual(shared.added.map(x => [x.quote_id, x.qty]), [['a', 2], ['b', 3]], 'one unknown code over two products')
  assert.deepEqual(byText('Code,Product,Qty\nSC1,Chilli,2\nSC1,Sauce,3', quotes).added.map(x => x.qty), [5], 'a code of theirs is one product, whatever it is called')
  for (const p of ['10kg x 4', '6x2x5kg', 'pack of 4, 10 kg', '4 packs, 10kg', '4 x 10kg', '10 kg 4']) {
    assert.equal(byText('x', [quotes[0]]).added.length, 0)
    const d = basketDiff({ basket: mergeBasket([{ row: 1, name: 'Chips', pack: p, qty: 2 }]).lines, quotes, lines: [], supplierId: 'S' })
    assert.deepEqual([d.added.length, d.unknown.length], [0, 1], p)
  }
  for (const p of ['10kg', 'Case 10 kg', '1 x 10kg', '10kg bag', 'case', 'Case \u00b7 10 kg']) {
    assert.equal(basketDiff({ basket: mergeBasket([{ row: 1, name: 'Chips', pack: p, qty: 2 }]).lines, quotes, lines: [], supplierId: 'S' }).added.length, 1, p)
  }
  const wings = ['Hot', 'Mild', 'BBQ', 'Plain'].map((w, i) => price('w' + i, 'Chicken Wings ' + w, 'W' + i))
  const plain = { item_id: wings[3].item_id, item_name: 'Plain', qty: 1, quote: { ...wings[3], supplier_id: 'S' } }
  const d = byText('Chicken Wings, 2', wings, { lines: [plain] })
  assert.deepEqual([d.unknown[0].near.length, d.kept.length, d.removed.length], [3, 1, 0], 'kept though it is the fourth')
  const alike = [price('f', 'Fries', 'F', { product_name: 'Chips' }), price('g', 'Chips', 'G')]
  assert.equal(basketDiff({ basket: mergeBasket([{ row: 1, name: 'Chips', pack: 'Case \u00b7 5 kg', qty: 2 }]).lines, quotes: alike, lines: [], supplierId: 'S' }).unknown[0].near.length, 2)
  assert.equal(byText('Sauce, Sweet Chilli: 4', quotes).added.length, 0, 'half a name')
  // Picks that change nothing, or clash, can still be taken back.
  const two = byText('SC1:1,ZZ:1', quotes, { picks: { 'code:zz': 'c' } })
  assert.deepEqual([two.errors[0].by, two.errors[0].key], ['pick', 'code:zz'])
  const same = byText('ZZ:1', quotes, { picks: { 'code:zz': 'c' }, lines: [{ item_id: quotes[2].item_id, item_name: 'x', qty: 1, quote: { ...quotes[2], supplier_id: 'S' } }] })
  assert.deepEqual([same.unchanged, same.picked[0].key], [1, 'code:zz'])
})

test('basketDiff: a big file for something else is looked at quickly, and takes nothing off by itself', () => {
  const quotes = Array.from({ length: 2000 }, (_, i) => price('q' + i, 'Product number ' + i, 'AB' + (10000 + i)))
  const rows = Array.from({ length: 2000 }, (_, i) => ({ row: i, code: 'XY' + i, name: 'Another thing ' + 'word '.repeat(9) + i, qty: 1 }))
  const line = { item_id: quotes[0].item_id, item_name: 'x', qty: 1, quote: { ...quotes[0], supplier_id: 'S' } }
  const t0 = Date.now()
  const d = basketDiff({ basket: mergeBasket(rows).lines, quotes, lines: [line], supplierId: 'S' })
  mergeBasket([{ row: 1, name: 'x '.repeat(500_000), pack: '1'.repeat(500_000), qty: 1 }])
  assert.ok(Date.now() - t0 < 4000, 'took ' + (Date.now() - t0))
  assert.deepEqual([d.unknown.length, d.removed.length, d.kept.length], [2000, 0, 1])
})

test('nearNames and quotesNamed', () => {
  const quotes = [price('a', 'Tomatoes plum tinned', 'T1'), price('b', 'Tomato', 'T2'), price('c', 'Rice', 'R')]
  assert.deepEqual(nearNames('Plum tomatoes', quotes).map(q => q.id), ['a'])
  assert.deepEqual(nearNames('  ', quotes), [])
  const row = (id, item_active) => ({ ...quotes[2], id, live: undefined, is_active: true, item_active })
  assert.deepEqual(quotesNamed([row('off', false), row('on', true)], { item: 'rice' }).map(q => q.id), ['on'], 'the one switched on is meant')
})

// 2 Jan 2027: tempsOf() moved here and receive.jsx went on calling it without importing it, so no delivery could
// be booked in. The build doesn't say so.
test('the order pages import every rule from here that they call', () => {
  const dir = new URL('../../admin/src/components/purchasing/', import.meta.url)
  const missing = []
  for (const file of readdirSync(dir).filter(f => /\.jsx?$/.test(f))) {
    const code = readFileSync(new URL(file, dir), 'utf8').replace(/\/\*[\s\S]*?\*\/|(?<=^|\s)\/\/.*$/gm, ' ')
    const known = new Set([...code.matchAll(/import\s[^{;'"]*\{([^}]*)\}\s*from/g)].flatMap(m => m[1].split(',').map(n => n.trim().split(/\s+as\s+/).pop())))
    for (const name of Object.keys(rules)) {
      const called = new RegExp(`(?<![.\\w$])${name}\\(`).test(code)
      const own = new RegExp(`(function|const|let) \\{?[^=(\\n]*\\b${name}\\b`).test(code)
      if (called && !known.has(name) && !own) missing.push(`${file}: ${name}`)
    }
  }
  assert.deepEqual(missing, [])
})
