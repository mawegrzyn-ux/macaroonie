// The booking times of a day whose last one is close to midnight (outstanding
// 838, migration 442). get_available_slots() added minutes to a time of day,
// which starts again at 00:00, so with a last time less than one step from
// midnight it never ended: one guest looking at the day left a query that used
// a whole processor and filled the server's disk (live, 29 and 30 Dec 2026).
//
// Every query here first runs with a time limit of its own, so without the fix
// these tests fail in seconds and leave nothing running. The day is two days
// from now, at a venue open every day of the week alike, so the clock that the
// tests run at doesn't matter.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'

let owner, V, day

/** The guest's times of the day as HH:MM, asked of the database with a time limit. */
const times = () => sql.begin(async tx => {
  await tx`SET LOCAL statement_timeout = '5s'`
  const rows = await tx`
    SELECT to_char(slot_time AT TIME ZONE 'Europe/London', 'YYYY-MM-DD HH24:MI') AS at
      FROM get_available_slots(${V}::uuid, ${day}::date, 2)`
  for (const r of rows) assert.equal(r.at.slice(0, 10), day, 'every time is on the day asked for')
  return rows.map(r => r.at.slice(11))
})

/** The same day of the week, every week: open from `opens` to `closes`, a time every `mins`. */
async function week(opens, closes, mins) {
  for (let dow = 0; dow < 7; dow++) {
    await ok(owner.put(`/api/venues/${V}/schedule/template/${dow}`, { is_open: true, slot_interval_mins: mins }), 'day')
  }
  await sql`UPDATE venue_sittings SET opens_at = ${opens}::text::time, closes_at = ${closes}::text::time WHERE venue_id = ${V}`
}

before(async () => {
  const ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  V = (await ok(owner.post('/api/venues', { name: 'Zsm Late', slug: 'zsm-late', timezone: 'Europe/London' }), 'venue')).id
  for (let dow = 0; dow < 7; dow++) {
    await ok(owner.put(`/api/venues/${V}/schedule/template/${dow}`, { is_open: true, slot_interval_mins: 15 }), 'day')
    await ok(owner.post(`/api/venues/${V}/schedule/template/${dow}/sittings`, { opens_at: '22:00', closes_at: '23:00', default_max_covers: 40 }), 'sitting')
  }
  day = (await sql`SELECT ((now() AT TIME ZONE 'Europe/London')::date + 2)::text AS day`)[0].day
})
after(closeApp)

for (const [closes, mins, want] of [
  ['23:30', 15, ['22:00', '22:15', '22:30', '22:45', '23:00', '23:15', '23:30']],
  ['23:45', 15, ['22:00', '22:15', '22:30', '22:45', '23:00', '23:15', '23:30', '23:45']],
  ['23:59', 15, ['22:00', '22:15', '22:30', '22:45', '23:00', '23:15', '23:30', '23:45']],
  ['23:30', 30, ['22:00', '22:30', '23:00', '23:30']],
  ['23:00', 60, ['22:00', '23:00']],
  ['24:00', 60, ['22:00', '23:00']],
]) {
  test(`a last time of ${closes}, one every ${mins} minutes, ends`, async () => {
    await week('22:00', closes, mins)
    assert.deepEqual(await times(), want)
  })
}

test('the guest page and the staff list answer for such a day, blocked times too', async () => {
  await week('22:00', '23:45', 15)
  assert.equal((await times()).length, 8)
  const guest = await ok(owner.get(`/api/venues/${V}/slots?date=${day}&covers=2`), 'guest times')
  assert.equal((guest.slots ?? guest).length, 8)
  // Every time blocked: the loop's other two ways round.
  await sql`UPDATE venue_sittings SET default_max_covers = 0 WHERE venue_id = ${V}`
  await sql`UPDATE venues SET zero_cap_display = 'hidden' WHERE id = ${V}`
  assert.deepEqual(await times(), [])
  await sql`UPDATE venues SET zero_cap_display = 'unavailable' WHERE id = ${V}`
  assert.equal((await times()).length, 8)
})
