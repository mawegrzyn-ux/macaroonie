// Slots on an alternative schedule's open day (outstanding 437, migration
// 368). A schedule exception that isn't closed and has its own day template
// for the date's weekday (Christmas week hours) gives that day its own
// sittings. get_available_slots() read v_override.id in its sittings query,
// but the record is set only when no exception applies, so every staff and
// widget slots request for such a day was a 500 ('record "v_override" is not
// assigned yet'). 368 reads a uuid that stays NULL unless an override is
// found.
//
// One venue of the test's own, open every day 12:00 to 14:00 at 15 minutes
// (the weekly template). Days from the venue's today, so they hold at any
// hour (cutoff 0, booking window 0 to 14 days):
//   day+4  an open exception with a day template for its weekday, 17:00 to
//          19:00 at 30 minutes; a date override on the same day (20:00 to
//          21:00) loses to it
//   day+5  the same exception's next day: no day template of its own, so
//          the weekly template
//   day+6  a date override, 18:00 to 19:00 at 30 minutes
//   day+7  the weekly template
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, sql, getApp, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'

const LONDON = 'Europe/London'
const WEEKLY = ['12:00', '12:15', '12:30', '12:45', '13:00', '13:15', '13:30', '13:45', '14:00']
const EXCEPTION = ['17:00', '17:30', '18:00', '18:30', '19:00']
const OVERRIDE = ['18:00', '18:30', '19:00']

let owner, V
const days = {}

const addDays = (day, n) => {
  const d = new Date(day + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const dow = day => new Date(day + 'T12:00:00Z').getUTCDay()
const hhmm = iso => new Intl.DateTimeFormat('en-GB', { timeZone: LONDON, hour: '2-digit', minute: '2-digit', hour12: false })
  .format(new Date(iso))

/** The widget's request (no sign-in). */
async function pub(url) {
  const app = await getApp()
  const res = await app.inject({ method: 'GET', url, headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET } })
  let json = null
  try { json = res.json() } catch { json = null }
  return { status: res.statusCode, json, body: res.body }
}
/** The staff grid's times for a day (HH:MM at the venue), checking it answers 200. */
async function staffTimes(date) {
  const r = await owner.get(`/api/bookings/slots?venue_id=${V}&date=${date}&covers=2&moves=false`)
  assert.equal(r.status, 200, 'staff slots ' + date + ': ' + r.body.slice(0, 300))
  return r.json.slots.map(s => hhmm(s.slot_time))
}
/** The widget's times for a day, checking it answers 200 and every time is free. */
async function widgetTimes(date) {
  const r = await pub(`/widget-api/venues/${V}/slots?date=${date}&covers=2`)
  assert.equal(r.status, 200, 'widget slots ' + date + ': ' + r.body.slice(0, 300))
  assert.ok(r.json.every(s => s.available), 'every widget time is free on ' + date)
  return r.json.map(s => s.slot_time)
}

before(async () => {
  const ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  const v = await ok(owner.post('/api/venues', { name: 'Zxd Exception days', slug: 'zxd-exception-days', timezone: LONDON }), 'venue')
  V = v.id
  const S = `/api/venues/${V}/schedule`
  for (let d = 0; d < 7; d++) {
    await ok(owner.put(`${S}/template/${d}`, { is_open: true, slot_interval_mins: 15 }), 'template ' + d)
    await ok(owner.post(`${S}/template/${d}/sittings`, { opens_at: '12:00', closes_at: '14:00', name: 'Lunch', default_max_covers: 8 }), 'sitting ' + d)
  }
  const rules = {
    slot_duration_mins: 60, buffer_after_mins: 0, min_covers: 1, max_covers: 6, book_from_days: 0, book_until_days: 14,
    cutoff_before_mins: 0, hold_ttl_secs: 300, allow_widget_bookings_after_doors_close: false,
  }
  const r = await owner.patch(`/api/venues/${V}/rules`, rules)
  if (r.status === 404) {
    await ok(owner.post(`/api/venues/${V}/rules`, {
      ...rules, allow_cross_section_combo: true, allow_non_adjacent_combo: false, enable_unconfirmed_flow: false,
      enable_reconfirmed_status: false, enable_arrived_status: true,
    }), 'rules')
  } else assert.ok(r.status < 300, 'rules ' + r.status + ' ' + r.body.slice(0, 200))
  await ok(owner.post(`/api/venues/${V}/tables`, { label: 'T1', min_covers: 1, max_covers: 4 }), 'table')

  const [{ today }] = await sql`SELECT (now() AT TIME ZONE ${LONDON})::date::text AS today`
  days.exception = addDays(today, 4)
  days.exceptionNoTemplate = addDays(today, 5)
  days.override = addDays(today, 6)
  days.weekly = addDays(today, 7)

  // Christmas week hours: an alternative schedule over two days, open with
  // its own sitting on the first day's weekday only.
  const ex = await ok(owner.post(`${S}/exceptions`, {
    name: 'Zxd Christmas week', date_from: days.exception, date_to: days.exceptionNoTemplate, is_closed: false,
  }), 'exception')
  const exDow = dow(days.exception)
  await ok(owner.put(`${S}/exceptions/${ex.id}/template/${exDow}`, { is_open: true, slot_interval_mins: 30 }), 'exception day')
  await ok(owner.post(`${S}/exceptions/${ex.id}/template/${exDow}/sittings`, { opens_at: '17:00', closes_at: '19:00', name: 'Evening', default_max_covers: 8 }), 'exception sitting')

  // A date override on the exception's day, which the exception beats, and
  // one on a day of its own.
  const lost = await ok(owner.post(`${S}/overrides`, { override_date: days.exception, is_open: true, slot_interval_mins: 30 }), 'override under the exception')
  await ok(owner.post(`${S}/overrides/${lost.id}/sittings`, { opens_at: '20:00', closes_at: '21:00', name: 'Late', default_max_covers: 8 }), 'override sitting under the exception')
  const ov = await ok(owner.post(`${S}/overrides`, { override_date: days.override, is_open: true, slot_interval_mins: 30 }), 'override')
  await ok(owner.post(`${S}/overrides/${ov.id}/sittings`, { opens_at: '18:00', closes_at: '19:00', name: 'Dinner', default_max_covers: 8 }), 'override sitting')
})
after(closeApp)

test("an alternative schedule's open day: staff and widget slots are the exception's sittings", async () => {
  assert.deepEqual(await staffTimes(days.exception), EXCEPTION)
  assert.deepEqual(await widgetTimes(days.exception), EXCEPTION)
})

test("the exception's day with no day template of its own keeps the weekly template", async () => {
  assert.deepEqual(await staffTimes(days.exceptionNoTemplate), WEEKLY)
  assert.deepEqual(await widgetTimes(days.exceptionNoTemplate), WEEKLY)
})

test("a date override's sittings, and the weekly template on a plain day", async () => {
  assert.deepEqual(await staffTimes(days.override), OVERRIDE)
  assert.deepEqual(await widgetTimes(days.override), OVERRIDE)
  assert.deepEqual(await staffTimes(days.weekly), WEEKLY)
  assert.deepEqual(await widgetTimes(days.weekly), WEEKLY)
})
