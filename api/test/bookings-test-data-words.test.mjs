// The Test data page, redrawn (Counter step 8):
// admin/src/components/bookings/testDataWords.js.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as w from '../../admin/src/components/bookings/testDataWords.js'

test('the statuses are in the Bookings page\'s words', () => {
  assert.deepEqual(w.BOOKING_STATUSES.map(s => s.label), ['Confirmed', 'Not confirmed', 'Re-confirmed', 'Arrived', 'Seated', 'Left'])
})

test("the day is the venue's own", () => {
  const halfPastMidnight = new Date('2026-07-14T23:30:00Z')
  assert.equal(w.dayAt('Europe/London', halfPastMidnight), '2026-07-15')
  assert.equal(w.dayAt('America/New_York', halfPastMidnight), '2026-07-14')
  assert.equal(w.addDays('2026-02-27', 2), '2026-03-01')
  assert.equal(w.daysIn('2026-12-01', '2026-12-31'), 31)
  assert.equal(w.rangeWords('2026-12-01', '2027-01-02'), 'from 1 Dec 2026 to 2 Jan 2027')
  assert.equal(w.rangeWords('2026-12-01', '2026-12-01'), 'on 1 Dec 2026')
})

test('what is wrong is said before anything is asked of the server', () => {
  assert.equal(w.seedProblem({ from: '2026-12-01', to: '2026-12-30', pct: 60 }), null)
  assert.match(w.seedProblem({ from: '2026-12-02', to: '2026-12-01', pct: 60 }), /before the first/)
  assert.match(w.seedProblem({ from: '2026-01-01', to: '2026-12-01', pct: 60 }), /92 days/)
  assert.match(w.seedProblem({ from: '2026-12-01', to: '2026-12-30', pct: null }), /how full/)
  assert.equal(w.clearProblem({ all: true, from: '', to: '' }), null)
  const till = { from: '2026-11-01', to: '2026-12-22', perDay: 120, today: '2026-12-23' }
  assert.equal(w.tillProblem(till), null)
  assert.match(w.tillProblem({ ...till, to: '2026-12-23' }), /before today/)
  assert.match(w.tillProblem({ ...till, from: '2020-01-01' }), /Three years/)
  assert.match(w.tillProblem({ ...till, perDay: 0 }), /orders a day/)
  const hs = { from: '2026-11-01', to: '2026-12-23', kinds: ['temps'], today: '2026-12-23' }
  assert.equal(w.hsProblem(hs), null)
  assert.match(w.hsProblem({ ...hs, to: '2026-12-24' }), /up to today/)
  assert.match(w.hsProblem({ ...hs, kinds: [] }), /Tick/)
})

test('what was made, and what is left out, in words', () => {
  assert.equal(w.seededWords({ created: 1, daysOpen: 3, daysTotal: 3 }), 'Added 1 test booking on 3 of 3 days.')
  assert.equal(w.seededWords({ created: 1200, daysOpen: 26, daysTotal: 30 }), 'Added 1,200 test bookings on 26 of 30 days. The venue is closed on the others.')
  assert.equal(w.countWords({ temps: 0 }), 'nothing')
  assert.equal(w.countWords({ temps: 12, checklists: 1, days_filled: 9 }), '12 fridge and freezer readings and 1 checklist')
  assert.equal(w.countTotal({ temps: 12, checklists: 1, days_filled: 9 }), 13)
})

test('a long range of till sales goes a few weeks at a time and adds up', () => {
  const chunks = w.tillChunks('2026-01-01', '2026-12-22', 120)
  assert.equal(chunks[0][0], '2026-01-01')
  assert.equal(chunks.at(-1)[1], '2026-12-22')
  for (const [a, b] of chunks) assert.ok(w.daysIn(a, b) <= 31)
  for (let i = 1; i < chunks.length; i++) assert.equal(chunks[i][0], w.addDays(chunks[i - 1][1], 1))
  assert.ok(w.tillChunks('2026-01-01', '2026-01-31', 1000).length > 1)
  const one = { days: 2, orders: 10, closed_days: 1, real_days: ['2026-12-03'], replaced: { days: 1, checks: 5 } }
  const sums = w.addSums(w.addSums(w.NO_SUMS, one), { ...one, refused_count: 1, refused: [{ error: 'x' }] })
  assert.deepEqual([sums.days, sums.orders, sums.closed_days, sums.replaced_checks, sums.refused_count], [4, 20, 2, 10, 1])
  assert.deepEqual(w.tillLines({ sums, dry: true }), [
    '2 days the venue is closed are left out.', '2 days with real till sales are left alone: 3 Dec 2026, 3 Dec 2026.', '2 test days made before would be made again (10 checks).',
  ])
})
