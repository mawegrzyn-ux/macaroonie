import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  CHANNELS, CHANNEL_MODULES, SALES_MODULES, visibleChannels, channelLabel, isFinal,
  slotOf, slotTime, partOfSlot, REST_PART, groupSales, moneyWords,
  FORECAST_LEVELS, STARTING_PARTS, partsProblem, partKey, placeKey, cellKey, forecastSum,
} from '../channelSales.js'

// The API ranks levels with permissionAtLeast(); this stands in for it.
const RANK = { none: 0, view: 1, use: 2, manage: 3 }
const atLeastView = lv => (RANK[lv] ?? 0) >= 1

test('every channel follows modules visibleChannels() is given', () => {
  for (const ch of CHANNELS) for (const m of CHANNEL_MODULES[ch]) assert.ok(SALES_MODULES.includes(m), ch + ' ' + m)
})

test('visibleChannels: each channel with the modules that already show it', () => {
  const all = { pos_reports: 'view', web_orders: 'manage', cash_recon: 'manage' }
  assert.deepEqual(visibleChannels(all, atLeastView), CHANNELS)
  // The default Viewer: Online orders only.
  assert.deepEqual(visibleChannels({ pos_reports: 'none', web_orders: 'view', cash_recon: 'none' }, atLeastView), ['online'])
  // The Till group switched off (pos_reports none, the owner's too): the
  // imported sales and GloriaFood still show under Cash Recon, and the
  // Delivery apps typed into Cash Recon (F2) only there.
  assert.deepEqual(visibleChannels({ pos_reports: 'none', web_orders: 'manage', cash_recon: 'manage' }, atLeastView),
    ['online', 'gloriafood', 'imported', 'delivery'])
  // Till reports alone: our till, kiosks, GloriaFood and the other till.
  assert.deepEqual(visibleChannels({ pos_reports: 'view' }, atLeastView), ['till', 'kiosk', 'gloriafood', 'imported'])
  assert.deepEqual(visibleChannels({}, atLeastView), [])
  // The default rule (no ranking given): anything but none.
  assert.deepEqual(visibleChannels({ web_orders: 'use' }), ['online'])
})

test('channelLabel: the other till by its systems\' names', () => {
  assert.equal(channelLabel('till'), 'Till')
  assert.equal(channelLabel('online'), 'Online orders')
  assert.equal(channelLabel('imported'), 'Other till')
  assert.equal(channelLabel('delivery'), 'Delivery apps')
  assert.equal(channelLabel('imported', ['loyverse']), 'Loyverse')
  assert.equal(channelLabel('imported', ['loyverse', 'square']), 'Loyverse and Square')
  assert.equal(channelLabel('imported', ['loyverse', 'square', 'simphony', 'square']), 'Loyverse, Square and Oracle Simphony')
})

test('isFinal: only true is final', () => {
  assert.equal(isFinal(true), true)
  for (const v of ['so far', 'not yet', 'Waiting for the till to send its day', false, null, undefined, 1]) assert.equal(isFinal(v), false)
})

test('slotOf: the half hour of the local clock, across the clock change', () => {
  assert.equal(slotOf('2026-06-13T23:10:00Z', 'Europe/London'), 0)    // 00:10 BST
  assert.equal(slotOf('2026-12-12T23:10:00Z', 'Europe/London'), 46)   // 23:10 GMT
  assert.equal(slotOf('2026-12-12T12:30:00Z', 'Europe/London'), 25)
  assert.equal(slotOf(new Date('2026-12-12T12:29:59Z'), 'Europe/London'), 24)
  assert.equal(slotOf('2026-12-12T12:00:00Z', 'America/New_York'), 14)
  assert.equal(slotOf(null), null)
  assert.equal(slotOf('not a time'), null)
  assert.equal(slotTime(0), '00:00')
  assert.equal(slotTime(25), '12:30')
  assert.equal(slotTime(47), '23:30')
})

const PARTS = [
  { key: 'lunch', label: 'Lunch', from: '11:00', to: '15:00' },
  { key: 'dinner', label: 'Dinner', from: '17:00', to: '22:00' },
  { key: 'late', label: 'Late', from: '22:00', to: '02:00' },   // past midnight
]

test('partOfSlot: clock ranges, a part past midnight, the Rest of the day', () => {
  assert.equal(partOfSlot(22, PARTS).key, 'lunch')     // 11:00
  assert.equal(partOfSlot(29, PARTS).key, 'lunch')     // 14:30
  assert.equal(partOfSlot(30, PARTS).key, 'rest')      // 15:00: the end is not in it
  assert.equal(partOfSlot(44, PARTS).key, 'late')      // 22:00
  assert.equal(partOfSlot(0, PARTS).key, 'late')       // 00:00
  assert.equal(partOfSlot(3, PARTS).key, 'late')       // 01:30
  assert.equal(partOfSlot(4, PARTS).key, 'rest')       // 02:00
  assert.equal(partOfSlot(null, PARTS), REST_PART)
  assert.equal(partOfSlot(20, []), REST_PART)
  assert.equal(REST_PART.label, 'Rest of the day')
})

const ROWS = [
  { venue_id: 'v1', day: '2026-12-07', slot: 24, channel: 'till', orders: 3, covers: 6, seated_pence: 4000, sales_pence: 5000, ex_vat_pence: 4167, test_pence: 0 },
  { venue_id: 'v1', day: '2026-12-07', slot: 36, channel: 'online', orders: 2, sales_pence: 2000, ex_vat_pence: 1667 },
  { venue_id: 'v1', day: '2026-12-07', slot: 1, channel: 'till', orders: 1, covers: 2, seated_pence: 900, sales_pence: 900, ex_vat_pence: 750, test_pence: 900 },
  { venue_id: 'v2', day: '2026-12-07', slot: 25, channel: 'gloriafood', orders: 1, sales_pence: 1500, ex_vat_pence: null },
  { venue_id: 'v1', day: '2026-12-13', slot: 40, channel: 'kiosk', orders: 1, sales_pence: 700, ex_vat_pence: 583 },
  { venue_id: 'v1', day: '2026-12-14', slot: 40, channel: 'imported', system: 'loyverse', orders: 1, sales_pence: 1200, ex_vat_pence: 1000 },
]

test('groupSales by day: totals, channels, ex VAT only where every row knows it', () => {
  const days = groupSales(ROWS)
  assert.deepEqual(days.map(d => d.day), ['2026-12-07', '2026-12-13', '2026-12-14'])
  const d = days[0]
  assert.equal(d.sales_pence, 5000 + 2000 + 900 + 1500)
  assert.equal(d.orders, 7)
  assert.equal(d.covers, 8)
  assert.equal(d.seated_pence, 4900)
  assert.equal(d.test_pence, 900)
  assert.equal(d.ex_vat_pence, null)    // GloriaFood doesn't know it
  assert.deepEqual(d.channels, { till: 5900, online: 2000, gloriafood: 1500 })
  assert.equal(days[1].ex_vat_pence, 583)
  const byVenue = groupSales(ROWS, { byVenue: true })
  assert.deepEqual(byVenue.map(g => g.key), ['v1|2026-12-07', 'v1|2026-12-13', 'v1|2026-12-14', 'v2|2026-12-07'])
  assert.equal(byVenue[0].ex_vat_pence, 4167 + 1667 + 750)
})

test('groupSales by week: Monday to Sunday', () => {
  const weeks = groupSales(ROWS, { by: 'week' })
  // Mon 7 Dec and Sun 13 Dec are one week; Mon 14 Dec starts the next.
  assert.deepEqual(weeks.map(w => [w.week, w.sales_pence]), [['2026-12-07', 9400 + 700], ['2026-12-14', 1200]])
})

test('groupSales by part: slots in their parts, past midnight, the rest; the parts add up to the day', () => {
  const rows = [...ROWS, { venue_id: 'v1', day: '2026-12-07', channel: 'delivery', orders: 1, sales_pence: 300, ex_vat_pence: 250 }]
  const parts = groupSales(rows, { by: 'part', parts: PARTS }).filter(g => g.day === '2026-12-07')
  const of = k => parts.find(p => p.part === k)?.sales_pence || 0
  assert.equal(of('lunch'), 5000 + 1500)        // 12:00 and 12:30
  assert.equal(of('dinner'), 2000)              // 18:00
  assert.equal(of('late'), 900)                 // 00:30 on the day's trading day
  assert.equal(of('rest'), 300)                 // no slot
  const day = groupSales(rows).find(d => d.day === '2026-12-07')
  assert.equal(parts.reduce((s, p) => s + p.sales_pence, 0), day.sales_pence)
})

test('moneyWords: whole units, compact for small cells', () => {
  assert.equal(moneyWords(124000), '£1,240')
  assert.equal(moneyWords(124049), '£1,240')
  assert.equal(moneyWords(0), '£0')
  assert.equal(moneyWords(null), null)
  assert.equal(moneyWords('x'), null)
  assert.equal(moneyWords(84000, 'GBP', { compact: true }), '£840')
  assert.equal(moneyWords(124000, 'GBP', { compact: true }), '£1.2k')
  assert.equal(moneyWords(100000, 'GBP', { compact: true }), '£1k')
  assert.equal(moneyWords(99960, 'GBP', { compact: true }), '£1k')
  assert.equal(moneyWords(1240000, 'GBP', { compact: true }), '£12k')
  assert.equal(moneyWords(99_940_000, 'GBP', { compact: true }), '£999k')
  assert.equal(moneyWords(140_000_000, 'GBP', { compact: true }), '£1.4m')
  assert.equal(moneyWords(-124000, 'GBP', { compact: true }), '-£1.2k')
  assert.equal(moneyWords(124000, 'EUR'), '€1,240')
  assert.equal(moneyWords(124000, 'EUR', { compact: true }), '€1.2k')
  assert.equal(moneyWords(124000, 'nope'), '£1,240')
})

// ── The manager's forecast (F2) ─────────────────────────────

test('forecast levels and the starting parts', () => {
  assert.deepEqual(FORECAST_LEVELS.map(l => l.key), ['day', 'part', 'week'])
  assert.equal(partsProblem(STARTING_PARTS), null)
})

test('partsProblem: names, half hours, overlaps, past midnight', () => {
  assert.equal(partsProblem([]), null)
  assert.equal(partsProblem([{ name: 'Late', starts_at: '22:00', ends_at: '02:00' }, { name: 'Lunch', starts_at: '11:30', ends_at: '15:00' }]), null)
  // Seconds as Postgres sends a time are fine.
  assert.equal(partsProblem([{ name: 'Lunch', starts_at: '11:00:00', ends_at: '15:30:00' }]), null)
  assert.match(partsProblem([{ name: ' ', starts_at: '11:00', ends_at: '12:00' }]), /name/)
  assert.match(partsProblem([{ name: 'x'.repeat(41), starts_at: '11:00', ends_at: '12:00' }]), /40/)
  assert.match(partsProblem([{ name: 'Lunch', starts_at: '11:00', ends_at: '12:00' }, { name: 'lunch', starts_at: '13:00', ends_at: '14:00' }]), /twice/)
  assert.match(partsProblem([{ name: 'Rest of the day', starts_at: '11:00', ends_at: '12:00' }]), /twice/)
  assert.match(partsProblem([{ name: 'Lunch', starts_at: '11:15', ends_at: '12:00' }]), /half hour/)
  assert.match(partsProblem([{ name: 'Lunch', starts_at: '24:00', ends_at: '12:00' }]), /half hour/)
  assert.match(partsProblem([{ name: 'Lunch', starts_at: '11:00', ends_at: '11:00' }]), /same time/)
  // Touching is fine; holding the same half hour is not, past midnight too.
  assert.equal(partsProblem([{ name: 'Lunch', starts_at: '11:00', ends_at: '16:00' }, { name: 'Dinner', starts_at: '16:00', ends_at: '23:00' }]), null)
  assert.equal(partsProblem([{ name: 'Lunch', starts_at: '11:00', ends_at: '16:00' }, { name: 'Tea', starts_at: '15:30', ends_at: '17:00' }]), 'Tea overlaps Lunch')
  assert.equal(partsProblem([{ name: 'Late', starts_at: '22:00', ends_at: '02:00' }, { name: 'Night', starts_at: '01:30', ends_at: '03:00' }]), 'Night overlaps Late')
  assert.equal(partsProblem([{ name: 'Late', starts_at: '22:00', ends_at: '02:00' }, { name: 'Breakfast', starts_at: '02:00', ends_at: '11:00' }]), null)
})

test('cellKey and partKey: the Rest of the day is a null part', () => {
  assert.equal(partKey(null), null)
  assert.equal(partKey('rest'), null)
  assert.equal(partKey('p1'), 'p1')
  assert.equal(cellKey({ span: 'part', day: '2026-12-21', part_id: null, channel: 'all' }), 'part|2026-12-21||all')
  assert.equal(cellKey({ span: 'part', day: '2026-12-21', part_id: 'rest', channel: 'all' }), 'part|2026-12-21||all')
  assert.equal(cellKey({ span: 'day', day: '2026-12-21', channel: 'till' }), 'day|2026-12-21||till')
  assert.equal(placeKey({ span: 'part', day: '2026-12-21', part_id: 'p1', channel: 'till' }), 'part|2026-12-21|p1')
})

test('forecastSum: the channels one may see; a typed total only for someone who sees every channel', () => {
  const cells = [{ channel: 'till', amount_pence: 50000 }, { channel: 'online', amount_pence: 20000 }]
  assert.equal(forecastSum(cells), 70000)
  assert.equal(forecastSum(cells, { visible: ['online'], seesEvery: false }), 20000)
  assert.equal(forecastSum(cells, { visible: ['kiosk'], seesEvery: false }), null)
  const total = [{ channel: 'all', amount_pence: 90000 }]
  assert.equal(forecastSum(total, { visible: CHANNELS, seesEvery: true }), 90000)
  assert.equal(forecastSum(total, { visible: ['online'], seesEvery: false }), null)
  assert.equal(forecastSum([]), null)
  assert.equal(forecastSum([{ channel: 'till', amount_pence: 0 }]), 0)
})
