// The shape of a schedule exception in the routes' answers (outstanding 499).
// GET, POST and PATCH /api/venues/:venueId/schedule/exceptions returned the
// date columns as JS Dates, which JSON turned into ISO timestamps, so the
// Schedule page's cards drew "01T00:00:00.000Z/03/2027". The routes now
// return date_from and date_to as YYYY-MM-DD text (CLAUDE.md rule 9).
//
// The dates are fixed days: the routes take any date, past or future, and
// nothing here reads the clock.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'

const DAY = /^\d{4}-\d{2}-\d{2}$/
const COLUMNS = ['created_at', 'date_from', 'date_to', 'id', 'is_closed', 'name', 'priority', 'tenant_id', 'updated_at', 'venue_id']

let owner, S

/** Checks one exception's keys and its two dates (GET adds day_templates and taken). */
function assertShape(exc, from, to, label) {
  assert.deepEqual(Object.keys(exc).filter(k => !['day_templates', 'taken'].includes(k)).sort(), COLUMNS, label + ': the columns')
  assert.equal(typeof exc.date_from, 'string', label + ': date_from is text')
  assert.equal(typeof exc.date_to, 'string', label + ': date_to is text')
  assert.match(exc.date_from, DAY, label + ': date_from is YYYY-MM-DD')
  assert.match(exc.date_to, DAY, label + ': date_to is YYYY-MM-DD')
  assert.equal(exc.date_from, from, label + ': date_from')
  assert.equal(exc.date_to, to, label + ': date_to')
}

before(async () => {
  const ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  const v = await ok(owner.post('/api/venues', { name: 'Zse Exception dates', slug: 'zse-exception-dates', timezone: 'Europe/London' }), 'venue')
  S = `/api/venues/${v.id}/schedule/exceptions`
})
after(closeApp)

test('POST, PATCH and GET return the dates as YYYY-MM-DD', async () => {
  const one = await ok(owner.post(S, { name: 'Zse Staff party', date_from: '2027-03-01', date_to: '2027-03-01', is_closed: true }), 'single day')
  assertShape(one, '2027-03-01', '2027-03-01', 'POST, one day')
  assert.deepEqual(one.day_templates, [])

  const range = await ok(owner.post(S, { name: 'Zse Refit', date_from: '2027-03-08', date_to: '2027-03-12', is_closed: true }), 'range')
  assertShape(range, '2027-03-08', '2027-03-12', 'POST, a range')

  const moved = await ok(owner.patch(`${S}/${range.id}`, { date_to: '2027-03-14' }), 'patch')
  assertShape(moved, '2027-03-08', '2027-03-14', 'PATCH')

  const named = await ok(owner.patch(`${S}/${one.id}`, { name: 'Zse Staff party night' }), 'patch the name only')
  assertShape(named, '2027-03-01', '2027-03-01', 'PATCH, name only')

  const list = await ok(owner.get(S), 'list')
  assert.deepEqual(list.map(e => e.name), ['Zse Staff party night', 'Zse Refit'])
  assertShape(list[0], '2027-03-01', '2027-03-01', 'GET, one day')
  assertShape(list[1], '2027-03-08', '2027-03-14', 'GET, a range')
  assert.ok(Array.isArray(list[1].day_templates), 'GET keeps the day templates')
})

test("a day in a British summer time range keeps its day (no shift through a time zone)", async () => {
  const summer = await ok(owner.post(S, { name: 'Zse Summer', date_from: '2027-07-31', date_to: '2027-08-01' }), 'summer')
  assertShape(summer, '2027-07-31', '2027-08-01', 'POST, summer')
  const list = await ok(owner.get(S), 'list')
  assertShape(list.find(e => e.id === summer.id), '2027-07-31', '2027-08-01', 'GET, summer')
})

