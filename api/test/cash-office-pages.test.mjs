// The office's Money pages, redrawn (Counter step 6). The rules behind the
// pages are plain modules beside them.
//   1  the cash-up's words: a balance, a week, a day (cashWords.js)
//   2  Sales imports: the sentence, what is kept, what goes with a disconnect (importWords.js)
//   3  the wages list fits the width it has (wagesColumns.js)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as cash from '../../admin/src/components/cashRecon/cashWords.js'
import * as imports from '../../admin/src/components/cashRecon/importWords.js'
import { wagesShape } from '../../admin/src/components/cashRecon/wagesColumns.js'

const week = (...days) => days.map(([name, date, status, variance]) => ({ name, date, status, variance }))

test('1: a balance says short or over to the penny, and a rounding speck balances', () => {
  assert.deepEqual(cash.balanceWords(0), { state: 'balanced', text: 'Balances' })
  assert.deepEqual(cash.balanceWords(-0.004), { state: 'balanced', text: 'Balances' })
  assert.deepEqual(cash.balanceWords(-12.4), { state: 'short', text: '£12.40 short' })
  assert.deepEqual(cash.balanceWords(1240.5), { state: 'over', text: '£1,240.50 over' })
})

test('1: the week says what is sent in and which day is out, and nothing of days to come', () => {
  assert.equal(cash.weekSentence(week(['Monday', '2026-12-21', 'none', null]), '2026-12-20'), "This week hasn't started.")
  assert.equal(cash.weekSentence(week(['Monday', '2026-12-21', 'none', null], ['Tuesday', '2026-12-22', 'none', null]), '2026-12-22'), 'Nothing is sent in yet.')
  assert.equal(cash.weekSentence(week(['Monday', '2026-12-21', 'submitted', -2.6], ['Tuesday', '2026-12-22', 'draft', 0], ['Wednesday', '2026-12-23', 'draft', 90]), '2026-12-22'),
    '1 of 2 days so far sent in. Monday is £2.60 short.')
  assert.equal(cash.weekSentence(week(['Monday', '2026-12-21', 'submitted', 0], ['Tuesday', '2026-12-22', 'submitted', 0]), '2026-12-23'),
    'All 2 days so far are sent in. Every day with figures balances.')
  assert.equal(cash.weekSentence(week(['Mon', '2026-12-21', 'draft', 1], ['Tue', '2026-12-22', 'draft', 2], ['Wed', '2026-12-23', 'draft', 3]), '2026-12-23'),
    "Nothing is sent in yet. 3 days don't balance.")
})

test('1: a day says what was expected and what is there', () => {
  assert.equal(cash.daySentence({}, { started: false }), 'Nothing is entered yet.')
  assert.equal(cash.daySentence({ expected: 1580.9, counted: 1578.3, variance: -2.6 }, { started: true }), '£2.60 short: £1,580.90 expected, £1,578.30 accounted for.')
  assert.equal(cash.daySentence({ expected: 100, counted: 100, variance: 0 }, { started: true }), 'It balances: £100.00 expected, and all of it is accounted for.')
})

const ago = at => 'at ' + at.slice(11, 16)
const conn = (over = {}) => ({ name: 'Main till', status: 'active', system: 'loyverse', late: false, last_sync_error: null, last_sync_ok_at: '2026-12-23T09:10:00Z', webhook: {}, venues: [{ checks: 6 }], ...over })

test('2: the page says when sales may be missing before anything else', () => {
  assert.equal(imports.importsSentence([], ago), 'No other till is connected.')
  assert.equal(imports.importsSentence([conn()], ago), '1 till connected. Sales last fetched at 09:10.')
  assert.equal(imports.importsSentence([conn(), conn({ name: 'Bar', last_sync_error: "Couldn't reach Square." })], ago), 'Bar needs a look: sales may be missing.')
  assert.equal(imports.importsSentence([conn({ late: true }), conn({ name: 'Bar', status: 'error' })], ago), 'Main till and Bar need a look: sales may be missing.')
  assert.equal(imports.importsSentence([conn({ status: 'paused', last_sync_error: 'old' })], ago), 'Paused: no sales are fetched.')
  assert.equal(imports.importsSentence([conn(), conn({ status: 'paused' })], ago), '1 till connected, 1 paused. Sales last fetched at 09:10.')
  assert.equal(imports.importsSentence([conn({ venues: [] })], ago), '1 till connected. Link a venue to start keeping its sales.')
})

test('2: what is kept, how much is mapped, how sales arrive', () => {
  const day = d => d.slice(8)
  assert.equal(imports.keptWords({ checks: 0 }, day), 'No receipts kept yet.')
  assert.equal(imports.keptWords({ checks: 1, first_day: '2026-12-22', last_day: '2026-12-22' }, day), '1 receipt kept, 22.')
  assert.equal(imports.keptWords({ checks: 1240, refunds: 1, cancelled: 2, first_day: '2026-12-01', last_day: '2026-12-22' }, day), '1,240 receipts kept, 01 to 22 (1 refund, 2 cancelled).')
  assert.equal(imports.matchWords({ percent: null, days: 30 }), 'No item sales in the last 30 days yet.')
  assert.equal(imports.matchWords({ percent: 65.7, days: 30 }), "65.7% of the last 30 days' item sales are mapped.")
  assert.equal(imports.matchWords({ percent: 100, days: 30 }), 'Every item sold in the last 30 days is mapped.')
  assert.equal(imports.speedWords(conn(), 'Loyverse', ago), 'Every 15 minutes.')
  assert.equal(imports.speedWords(conn({ webhook: { set: true } }), 'Loyverse', ago), 'Every 15 minutes, until Loyverse has the address made here.')
  assert.equal(imports.speedWords(conn({ webhook: { set: true, registered: true } }), 'Loyverse', ago), 'Loyverse sends each sale as it happens.')
  assert.equal(imports.speedWords(conn({ system: 'square', webhook: { set: true, last_at: '2026-12-23T09:12:00Z', signed: false } }), 'Square', ago),
    'Square sends each sale as it happens, last at 09:12. No signature key yet.')
})

test('2: a disconnect says every sale kept from it goes', () => {
  assert.equal(imports.goneWords(conn({ venues: [{ checks: 6 }, { checks: 1 }] })),
    'Every sale kept from it goes too: 7 receipts. Its 2 venues are unlinked, and how it fills the cash-up is forgotten. Cash-up days already filled keep their figures.')
  assert.equal(imports.goneWords(conn({ system: 'square', auth_kind: 'oauth', venues: [] })), 'No sales are kept from it yet. Macaroonie gives back its access to the Square account.')
})

test('1: an amount is read as it was typed: pounds, thousands, and a decimal comma', () => {
  for (const [typed, want] of [['12.40', 12.4], ['£1,240.50', 1240.5], ['1,240', 1240], ['1,2', 1.2], ['12,50', 12.5], ['1.240,50', 1240.5], ['-3,5', -3.5], ['12,345,678', 12345678], [' 9 ', 9], ['', 0], [null, 0], ['.', 0], ['abc', 0], [7.25, 7.25], [NaN, 0]]) {
    assert.equal(cash.readAmount(typed), want, JSON.stringify(typed))
  }
  // The box keeps the comma until the amount is read: "1,2" on the way to "1,234" is not 1.2 yet.
  assert.equal(cash.amountKeys('£1,2'), '1,2')
  assert.equal(cash.amountKeys('12a,5 0'), '12,50')
})

// The least width a row takes as drawn: its columns, the gaps and the sides.
const least = (columns, rem = 16) => {
  const mins = [...columns.matchAll(/minmax\(([\d.]+)rem|(?<![\d.])([\d.]+)rem(?!,)/g)].map(m => Number(m[1] ?? m[2]))
  return (mins.reduce((a, b) => a + b, 0) + (mins.length - 1) * 0.5 + 1) * rem + 2
}

test('3: the wages list is never wider than the space it has, at any width, with or without Bank and the bin', () => {
  for (const bank of [true, false]) for (const bin of [true, false]) for (const rem of [16, 18, 20]) {
    for (let width = 280; width <= 1100; width++) {
      const { shape, columns } = wagesShape(width, { bank, bin, rem })
      if (shape !== 'cards') assert.ok(least(columns, rem) <= width, JSON.stringify({ width, bank, bin, rem, shape, needs: least(columns, rem) }))
    }
  }
})

test('3: a tablet held upright has a line for the amounts and one for the notes; on its side, one line', () => {
  // The widths measured on the office's Wages page for an iPad of 768, 820 and 834 px, then on its side.
  for (const width of [624, 676, 690]) assert.equal(wagesShape(width).shape, 'two-line', String(width))
  for (const width of [880, 1024]) assert.equal(wagesShape(width).shape, 'row', String(width))
  // A phone, and before it is measured.
  for (const width of [358, null]) assert.deepEqual(wagesShape(width), { shape: 'cards', columns: null })
  // Without Bank the same tablet has room for one line from 706 px.
  assert.equal(wagesShape(706, { bank: false }).shape, 'row')
  assert.equal(wagesShape(705, { bank: false }).shape, 'two-line')
})
