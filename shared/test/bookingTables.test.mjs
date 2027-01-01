// shared/bookingTables.js: who has which table, for the table pickers, the
// Timeline, the phone and Pepper. pickerLines() is tested with the screens in
// api/test/bookings-tidy-ups.test.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { INACTIVE_STATUSES, busyTables, freeUntil, seatsText, tableClashes, tableIdsOf, walkInNow } from '../bookingTables.js'

const at = t => '2026-07-01T' + t + ':00Z'
const b = (id, from, to, table, extra = {}) => ({ id, starts_at: at(from), ends_at: at(to), status: 'confirmed', table_id: table, ...extra })

test('a booking sits at its joined tables, else its one table', () => {
  assert.deepEqual(tableIdsOf({ table_id: 'a', member_table_ids: ['a', 'b'] }), ['a', 'b'])
  assert.deepEqual(tableIdsOf({ table_id: 'a', member_table_ids: null }), ['a'])
  assert.deepEqual(tableIdsOf({ table_id: null }), [])
})

test('busyTables: who is there in the time asked; one that ends as it starts is not; gone and left out are not', () => {
  const list = [b('1', '18:00', '19:00', 'a'), b('2', '19:30', '20:30', 'b', { member_table_ids: ['b', 'c'] }),
    ...[...INACTIVE_STATUSES].map(status => b(status, '19:00', '20:00', 'd', { status }))]
  const busy = busyTables(list, at('19:00'), at('20:00'))
  assert.deepEqual([...busy.keys()], ['b', 'c'])
  assert.equal(busy.get('c').id, '2')
  assert.equal(busyTables(list, at('19:00'), at('20:00'), '2').size, 0)
  assert.equal(busyTables(list, null, at('20:00')).size, 0)
})

test('freeUntil: the next booking at each table, whatever order the list is in', () => {
  const next = freeUntil([b('3', '21:00', '22:00', 'a'), b('2', '20:00', '21:00', 'a'), b('1', '18:00', '19:00', 'a'), b('x', '19:30', '20:00', 'a', { status: 'cancelled' })], at('19:00'))
  assert.equal(next.get('a').id, '2')
  assert.equal(next.get('b'), undefined)
})

test('tableClashes: two on one table at once, a joined table too; one after the other is no clash', () => {
  const list = [b('1', '18:00', '19:00', 'a'), b('2', '18:30', '19:30', 'b', { member_table_ids: ['b', 'a'] }), b('3', '19:30', '20:00', 'a'),
    b('4', '18:00', '19:00', 'a', { status: 'no_show' })]
  const peers = tableClashes(list)
  assert.deepEqual([...peers.keys()].sort(), ['1', '2'])
  assert.equal(peers.get('1').id, '2')
  assert.equal(tableClashes(null).size, 0)
})

test('a walk-in is now on the venue\'s clock, rounded down to 5 minutes; an unknown zone is UTC', () => {
  assert.deepEqual(walkInNow('Europe/London', new Date('2026-07-01T17:43:59Z')), { day: '2026-07-01', time: '18:40' })
  assert.deepEqual(walkInNow('Europe/London', new Date('2026-06-30T23:02:00Z')), { day: '2026-07-01', time: '00:00' })
  assert.deepEqual(walkInNow('Mars/Base', new Date('2026-07-01T17:04:00Z')), { day: '2026-07-01', time: '17:00' })
})

test('seats in words', () => {
  assert.equal(seatsText(2, 4), '2 to 4')
  assert.equal(seatsText(4, 4), '4')
  assert.equal(seatsText(null, 6), '6')
})
