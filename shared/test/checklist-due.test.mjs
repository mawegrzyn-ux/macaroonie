// The day a weekly or monthly checklist is to be done by, and where it stands on a day (shared/checklistDue.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { periodStartFor, doByOf, dueOn, countsOn, doByWords } from '../checklistDue.js'

const weekly = due_day_of_week => ({ frequency: 'weekly', due_day_of_week })
const monthly = due_day_of_month => ({ frequency: 'monthly', due_day_of_month })
const daily = { frequency: 'daily' }
const days = (from, n) => Array.from({ length: n }, (_, i) => new Date(Date.parse(from + 'T00:00:00Z') + i * 864e5).toISOString().slice(0, 10))

test('a week runs Monday to Sunday and a month from its 1st', () => {
  assert.equal(periodStartFor('weekly', '2027-01-01'), '2026-12-28')   // a Friday
  assert.equal(periodStartFor('weekly', '2027-01-03'), '2026-12-28')   // its Sunday
  assert.equal(periodStartFor('weekly', '2027-01-04'), '2027-01-04')   // the next Monday
  assert.equal(periodStartFor('monthly', '2027-01-31'), '2027-01-01')
  assert.equal(periodStartFor('daily', '2027-01-31'), '2027-01-31')
})

test('no day of its own: the end of the week or month', () => {
  assert.equal(doByOf(monthly(null), '2027-01-01'), '2027-01-31')
  assert.equal(doByOf(monthly(null), '2027-02-10'), '2027-02-28')
  assert.equal(doByOf(monthly(null), '2028-02-10'), '2028-02-29')
  assert.equal(doByOf(weekly(null), '2027-01-01'), '2027-01-03')
  assert.equal(doByOf(daily, '2027-01-01'), null)
})

test('a day of its own, and a month too short for it', () => {
  assert.equal(doByOf(monthly(15), '2027-01-01'), '2027-01-15')
  assert.equal(doByOf(monthly(30), '2027-02-01'), '2027-02-28')
  assert.equal(doByOf(monthly(31), '2027-04-30'), '2027-04-30')
  assert.equal(doByOf(weekly(0), '2026-12-28'), '2027-01-03')
  assert.equal(doByOf(weekly(1), '2027-01-03'), '2026-12-28')
  assert.equal(doByOf(weekly(5), '2026-12-28'), '2027-01-01')
})

test("a monthly audit to be done by the month's end asks for nothing on the 1st", () => {
  const on = d => dueOn(monthly(null), d).due
  assert.deepEqual(['2027-01-01', '2027-01-23', '2027-01-24', '2027-01-30', '2027-01-31'].map(on), ['early', 'early', 'soon', 'soon', 'today'])
  assert.deepEqual(days('2027-01-01', 31).filter(d => countsOn(monthly(null), d)), ['2027-01-31'])
})

test('by the middle of the month: due that day, late after it, done whenever it was done', () => {
  const on = (d, done) => dueOn(monthly(15), d, done).due
  assert.deepEqual(['2027-01-07', '2027-01-08', '2027-01-15', '2027-01-16', '2027-01-31', '2027-02-01'].map(d => on(d)), ['early', 'soon', 'today', 'late', 'late', 'early'])
  assert.equal(on('2027-01-02', true), 'done')
  assert.equal(on('2027-01-20', true), 'done')
  assert.equal(countsOn(monthly(15), '2027-01-14'), false)
  assert.equal(countsOn(monthly(15), '2027-01-31'), true)
})

test('whatever its day, a checklist counts on at least one day of every week and month, its last one included', () => {
  for (const t of [weekly(null), ...[0, 1, 2, 3, 4, 5, 6].map(weekly), monthly(null), ...Array.from({ length: 31 }, (_, i) => monthly(i + 1))]) {
    for (const d of days('2027-01-01', 800)) {
      const by = doByOf(t, d)
      assert.equal(periodStartFor(t.frequency, by), periodStartFor(t.frequency, d), JSON.stringify(t) + ' ' + d)
      const next = days(d, 2)[1]
      if (periodStartFor(t.frequency, next) !== periodStartFor(t.frequency, d)) assert.ok(countsOn(t, d), JSON.stringify(t) + ' ' + d)
    }
  }
  assert.ok(days('2027-01-01', 40).every(d => countsOn(daily, d)))
})

test('its day in words', () => {
  const says = (t, d, done) => doByWords(dueOn(t, d, done))
  assert.equal(says(monthly(null), '2027-01-01'), 'by Sun 31 Jan')
  assert.equal(says(monthly(15), '2027-01-15'), 'by the end of today')
  assert.equal(says(monthly(15), '2027-01-16'), 'it was for Fri 15 Jan')
  assert.equal(says(monthly(15), '2027-01-16', true), '')
  assert.equal(says(daily, '2027-01-16'), '')
  assert.equal(doByWords(), '')
})
