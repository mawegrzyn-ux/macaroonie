import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  addBooking, addCheck, checkPaid, checkTips, checkTotal, expectedDay, findOverlaps, lastStatus, makeLedger,
  physicalTables, recordResults, setBookingStatus,
} from '../lib/ledger.mjs'

const at = (hhmm) => `2026-12-17T${hhmm}:00.000Z`

function closedCheck(ledger, id, lines, payments, covers = 2) {
  const c = addCheck(ledger, { id, mode: 'table', device: 'till', covers, server_id: 's', order_type_id: 'o', revenue_stream_id: 'r' })
  c.opened = true
  c.closed = true
  c.lines.push(...lines)
  c.payments.push(...payments)
  return c
}

test('the expected day: VAT inside the price per rate, tenders with tips, cash expected', () => {
  const l = makeLedger()
  closedCheck(l, 'c1', [{ id: 'a', item_id: 'i', qty: 2, unit_price: 1650, vat_rate: 20 }], [{ tender: 'card_external', amount: 3300, tip: 330 }])
  closedCheck(l, 'c2', [
    { id: 'b', item_id: 'j', qty: 1, unit_price: 650, vat_rate: 20 },
    { id: 'c', item_id: 'k', qty: 1, unit_price: 600, vat_rate: 0 },
  ], [{ tender: 'cash', amount: 1250, tip: 50 }], 1)
  // An open check counts for nothing on the Z.
  const open = addCheck(l, { id: 'c3', covers: 4 })
  open.opened = true
  open.lines.push({ id: 'd', item_id: 'i', qty: 1, unit_price: 1650, vat_rate: 20 })

  const want = expectedDay(l)
  assert.equal(want.closed, 2)
  assert.equal(want.covers, 3)
  assert.equal(want.total, 4550)
  assert.equal(want.tips, 380)
  assert.deepEqual(want.tenders, { card_external: { count: 1, amount: 3300, tips: 330 }, cash: { count: 1, amount: 1250, tips: 50 } })
  assert.equal(want.cash_expected, 1300)
  // 3300 at 20% holds 550; 650 holds 108.33, rounded to 108.
  assert.deepEqual(want.vat, { 20: 658, 0: 0 })
  assert.equal(want.vat_total, 658)
  assert.equal(checkTotal(l.checks.c1), 3300)
  assert.equal(checkPaid(l.checks.c2), 1250)
  assert.equal(checkTips(l.checks.c1), 330)
})

test('a booking is freed once, at the first freeing status', () => {
  const l = makeLedger()
  addBooking(l, { id: 'b', covers: 2, table_id: 't1', starts_at: at('18:00'), ends_at: at('19:30') }, 100)
  setBookingStatus(l, 'b', 'seated', 200)
  assert.equal(l.bookings.b.freed_at, null)
  setBookingStatus(l, 'b', 'checked_out', 300)
  setBookingStatus(l, 'b', 'cancelled', 400)
  assert.equal(l.bookings.b.freed_at, 300)
  assert.equal(lastStatus(l.bookings.b), 'cancelled')
  assert.throws(() => setBookingStatus(l, 'nope', 'seated'))
})

test('event answers: refused ones are kept, the highest seq is remembered', () => {
  const l = makeLedger()
  const events = [{ id: 'e1', type: 'check.opened', check_id: 'c1' }, { id: 'e2', type: 'line.added', check_id: 'c1' }, { id: 'e3', type: 'x', check_id: 'c1' }]
  const out = recordResults(l, 'till', events, { results: [{ id: 'e1', ok: true, seq: 7, assigned: { day_id: 'd' } }, { id: 'e2', ok: false, code: 'bad', error: 'No' }] })
  assert.equal(out[0].ok, true)
  assert.equal(out[0].day_id, 'd')
  assert.equal(out[1].ok, false)
  assert.equal(out[2].code, 'no_answer')
  assert.equal(l.refused.length, 2)
  assert.equal(l.maxSeq, 7)
  assert.equal(l.events.length, 3)
})

test('overlaps: the same table at once, but not end to end', () => {
  const a = { id: 'a', table_id: 't1', starts_at: at('18:00'), ends_at: at('19:30') }
  const b = { id: 'b', table_id: 't1', starts_at: at('19:00'), ends_at: at('20:30') }
  const c = { id: 'c', table_id: 't1', starts_at: at('19:30'), ends_at: at('21:00') }
  const d = { id: 'd', table_id: 't2', starts_at: at('18:00'), ends_at: at('19:30') }
  assert.deepEqual(findOverlaps([a, b]), [{ a: 'a', b: 'b', tables: ['t1'] }])
  assert.deepEqual(findOverlaps([a, c]), [], 'one ends as the next starts')
  assert.deepEqual(findOverlaps([a, d]), [], 'different tables')
})

test('overlaps: a combination takes its members; the Unallocated table never clashes', () => {
  const combos = { k: ['t5', 't6'] }
  const big = { id: 'big', combination_id: 'k', table_id: 't5', starts_at: at('18:00'), ends_at: at('19:30') }
  const small = { id: 'small', table_id: 't6', starts_at: at('18:30'), ends_at: at('20:00') }
  assert.deepEqual(physicalTables(big, combos), ['t5', 't6'])
  assert.deepEqual(findOverlaps([big, small], { combos }), [{ a: 'big', b: 'small', tables: ['t6'] }])
  const u = new Set(['un'])
  const x = { id: 'x', table_id: 'un', starts_at: at('18:00'), ends_at: at('19:30') }
  const y = { id: 'y', table_id: 'un', starts_at: at('18:00'), ends_at: at('19:30') }
  assert.deepEqual(findOverlaps([x, y], { unallocated: u }), [])
  assert.equal(findOverlaps([x, y]).length, 1, 'without the Unallocated list it would clash')
})

test('overlaps by the ledger\'s times: a table freed early may take the next party', () => {
  const a = { id: 'a', table_id: 't1', starts_at: at('18:00'), ends_at: at('19:30'), made_at: 100, freed_at: 500 }
  const walkIn = { id: 'w', table_id: 't1', starts_at: at('19:00'), ends_at: at('20:30'), made_at: 600, freed_at: null }
  assert.deepEqual(findOverlaps([a, walkIn], { byTimes: true }), [], 'a was checked out before the walk-in sat')
  assert.equal(findOverlaps([a, walkIn]).length, 1, 'by the booked times alone they clash')
  const early = { ...walkIn, made_at: 400 }
  assert.equal(findOverlaps([a, early], { byTimes: true }).length, 1, 'both held the table at once')
})
