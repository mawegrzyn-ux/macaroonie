// Table bookings wave 3, the tidy-ups (bookings outstanding 178, 183, 189,
// 444; emails 6), at a London venue on a summer Friday of next year with the
// API process pinned to UTC, the server's zone:
//   1 the Test data page's generator makes its starts on the venue's clock
//     (a sitting at 12:00 is 11:00 UTC in British Summer Time; it was built
//     with new Date() in the process's zone, 12:00 UTC)
//   2 Clear test bookings compares its range on the venue's day: a test
//     booking at 00:30 London on the day (23:30 UTC the day before) is in
//     that day's range (it was compared in the database session's zone)
//   3 GET /bookings?date= takes only a real day: 30 February is 400 (it was
//     passed on to Postgres's cast, a 500)
//   4 PATCH /move takes the covers with the new start (the phone's Time and
//     covers editor), so both are saved together; a refused move changes
//     neither (the phone saved /move, then /guest, and a refused /guest
//     left the move half applied)
//   5 venueSlots() and slotWindowMins() filter the tenant themselves: read
//     in system mode (no RLS) for the venue under another tenant's id, the
//     combination subquery finds none and the rules are not read
//   6 the pickers' seats line names no combination's minimum (joins the
//     server made store one below their seats): only a party over its seats
//   7 the email queue's worker drops a job it can never send (an old job
//     name from before 'booking_email', an unknown type) with a log line,
//     instead of failing it on every try
process.env.TZ = 'UTC'

import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { venueSlots, slotWindowMins } from '../src/routes/slots.js'
import { pickerLines } from '../../admin/src/components/bookings/pickerLines.js'

const LONDON = 'Europe/London'
const YEAR = new Date().getUTCFullYear() + 1

/** The first Friday of a month of next year, as YYYY-MM-DD (July is always British Summer Time). */
function friday(month) {
  const d = new Date(Date.UTC(YEAR, month - 1, 1))
  d.setUTCDate(1 + ((5 - d.getUTCDay() + 7) % 7))
  return d.toISOString().slice(0, 10)
}
const addDays = (day, n) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10)

let ids, owner, L, t1, t2
const DAY = friday(7)

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  const v = await ok(owner.post('/api/venues', { name: 'Zqtw London', slug: 'zqtw-london', timezone: LONDON }), 'venue')
  L = v.id
  const S = `/api/venues/${L}/schedule`
  // Two short sittings a day: 00:30 (the day's first half hour, the day before
  // in UTC in summer) and 12:00, each 15 minutes, so the generator's start is
  // the sitting's opening and nothing is left to chance.
  for (let dow = 0; dow < 7; dow++) {
    await ok(owner.put(`${S}/template/${dow}`, { is_open: true, slot_interval_mins: 15 }), 'template ' + dow)
    await ok(owner.post(`${S}/template/${dow}/sittings`, { opens_at: '00:30', closes_at: '00:45', name: 'Late', default_max_covers: 40 }), 'late sitting ' + dow)
    await ok(owner.post(`${S}/template/${dow}/sittings`, { opens_at: '12:00', closes_at: '12:15', name: 'Lunch', default_max_covers: 40 }), 'lunch sitting ' + dow)
  }
  const rules = { hold_ttl_secs: 300, slot_duration_mins: 60, buffer_after_mins: 15, cutoff_before_mins: 0, book_until_days: 700 }
  const r = await owner.patch(`/api/venues/${L}/rules`, rules)
  if (r.status === 404) {
    await ok(owner.post(`/api/venues/${L}/rules`, {
      ...rules, min_covers: 1, max_covers: 8, book_from_days: 0,
      allow_cross_section_combo: true, allow_non_adjacent_combo: false, allow_widget_bookings_after_doors_close: true,
      enable_unconfirmed_flow: false, enable_reconfirmed_status: false, enable_arrived_status: true,
    }), 'rules')
  } else assert.ok(r.status < 300, 'rules ' + r.status + ' ' + r.body.slice(0, 200))
  t1 = await ok(owner.post(`/api/venues/${L}/tables`, { label: 'T1', min_covers: 1, max_covers: 4 }), 'table T1')
  t2 = await ok(owner.post(`/api/venues/${L}/tables`, { label: 'T2', min_covers: 1, max_covers: 4 }), 'table T2')
})
after(async () => { await closeApp() })

const generated = async () => (await sql`
  SELECT starts_at FROM bookings WHERE venue_id = ${L} AND is_generated ORDER BY starts_at
`).map(r => r.starts_at.toISOString())

test('1: the generator makes its starts on the venue\'s clock, not the process\'s zone', async () => {
  const res = await ok(owner.post(`/api/venues/${L}/test-data/seed`, { date_from: DAY, date_to: DAY, occupancy_pct: 100 }), 'seed')
  assert.equal(res.created, 4, 'two tables in each of two sittings')
  const before = addDays(DAY, -1)
  assert.deepEqual(await generated(), [
    before + 'T23:30:00.000Z', before + 'T23:30:00.000Z',   // 00:30 London in summer
    DAY + 'T11:00:00.000Z', DAY + 'T11:00:00.000Z',         // 12:00 London in summer
  ])
})

test('2: Clear test bookings takes the venue\'s day, as the Timeline shows it', async () => {
  // On its own rows, whatever test 1 made: test bookings at 00:30 London on
  // the day and on the next day (23:30 UTC the day before each), and at noon.
  await sql`DELETE FROM bookings WHERE venue_id = ${L}`
  const next = addDays(DAY, 1)
  const at = [addDays(DAY, -1) + 'T23:30:00Z', DAY + 'T11:00:00Z', DAY + 'T23:30:00Z']
  for (const [i, start] of at.entries()) {
    await sql`
      INSERT INTO bookings (venue_id, table_id, tenant_id, starts_at, ends_at, covers, guest_name, status, is_generated)
      VALUES (${L}, ${t1.id}, ${ids.a}, ${start}, ${new Date(Date.parse(start) + 30 * 60_000).toISOString()}, 2,
              ${'Test Guest ' + i}, 'confirmed', true)
    `
  }
  const dry = (from, to) => ok(owner.post(`/api/venues/${L}/test-data/clear`, { mode: 'range', date_from: from, date_to: to, dry_run: true }), 'dry run ' + from)
  assert.equal((await dry(DAY, DAY)).count, 2, 'the day in London: 00:30 and noon, not the next day\'s 00:30')
  assert.equal((await dry(addDays(DAY, -1), addDays(DAY, -1))).count, 0, 'none on the day before in London')
  assert.equal((await dry(next, next)).count, 1, 'the next day\'s 00:30')
  const listed = await ok(owner.get(`/api/bookings?venue_id=${L}&date=${DAY}`), 'the day\'s list')
  assert.equal(listed.length, 2, 'the list shows the same two on the day')
  const gone = await ok(owner.post(`/api/venues/${L}/test-data/clear`, { mode: 'range', date_from: DAY, date_to: DAY, confirm: true, expected_count: 2 }), 'clear')
  assert.equal(gone.deleted, 2)
  assert.deepEqual(await generated(), [DAY + 'T23:30:00.000Z'])
  await sql`DELETE FROM bookings WHERE venue_id = ${L}`
})

test('3: the bookings list takes only a real day', async () => {
  const bad = await owner.get(`/api/bookings?venue_id=${L}&date=${YEAR}-02-30`)
  assert.equal(bad.status, 400, bad.body.slice(0, 200))
  const good = await owner.get(`/api/bookings?venue_id=${L}&date=${YEAR}-02-28`)
  assert.equal(good.status, 200, good.body.slice(0, 200))
})

test('4: PATCH /move saves new covers with the new start, or neither', async () => {
  const day = addDays(DAY, 7)
  const book = (time, table) => ok(owner.post('/api/bookings/admin-override', {
    venue_id: L, date: day, time, covers: 2, table_ids: [table], guest_name: 'Zqtw ' + time,
  }), 'book ' + time)
  const a = await book('12:00', t1.id)
  const b = await book('12:00', t2.id)

  // To 12:05 on its own table, 3 people: one change.
  const at = new Date(Date.parse(a.starts_at) + 5 * 60_000).toISOString()
  const moved = await ok(owner.patch(`/api/bookings/${a.id}/move`, { table_id: t1.id, starts_at: at, covers: 3 }), 'move with covers')
  assert.equal(moved.covers, 3)
  assert.equal(new Date(moved.starts_at).toISOString(), at)

  // Onto T2, which B has then: refused, and the covers stay as they were.
  const refused = await owner.patch(`/api/bookings/${a.id}/move`, { table_id: t2.id, starts_at: b.starts_at, covers: 4 })
  assert.equal(refused.status, 409, refused.body.slice(0, 200))
  const [row] = await sql`SELECT covers, starts_at, table_id FROM bookings WHERE id = ${a.id}`
  assert.equal(row.covers, 3, 'a refused move changes no covers')
  assert.equal(row.table_id, t1.id)
  assert.equal(row.starts_at.toISOString(), at)

  // Covers out of range are refused before anything is read.
  const zero = await owner.patch(`/api/bookings/${a.id}/move`, { table_id: t1.id, starts_at: at, covers: 0 })
  assert.equal(zero.status, 400, zero.body.slice(0, 200))
  // Without covers the party stays.
  const plain = await ok(owner.patch(`/api/bookings/${a.id}/move`, { table_id: t1.id, starts_at: a.starts_at }), 'move alone')
  assert.equal(plain.covers, 3)
})

test('5: venueSlots() and slotWindowMins() filter the tenant themselves', async () => {
  // A join of T1 and T2, made by the server (comboForTables()).
  const day = addDays(DAY, 14)
  await ok(owner.post('/api/bookings/admin-override', {
    venue_id: L, date: day, time: '12:00', covers: 8, table_ids: [t1.id, t2.id], guest_name: 'Zqtw join',
  }), 'join')
  const other = addDays(DAY, 21)
  const own = { id: L, tenant_id: ids.a, timezone: LONDON }
  const wrong = { id: L, tenant_id: ids.b, timezone: LONDON }
  // `sql` is system mode: no RLS, so only the queries' own filters hold.
  const mine = await venueSlots(sql, own, other, 8, { staff: true })
  assert.ok(mine.some(s => s.combination_id), 'the venue\'s own tenant finds the join')
  const theirs = await venueSlots(sql, wrong, other, 8, { staff: true })
  assert.ok(theirs.length > 0, 'slots listed')
  assert.ok(theirs.every(s => !s.combination_id && !s.table_id), 'another tenant\'s id finds no table or combination')
  assert.equal(await slotWindowMins(sql, L, ids.a), 75, 'the venue\'s rules: 60 + 15')
  assert.equal(await slotWindowMins(sql, L, ids.b), 90, 'under another tenant\'s id the rules are not read: the default')
})

test('6: the pickers\' seats line names no combination\'s minimum', () => {
  const tables = [
    { id: 'a', label: 'T4', min_covers: 2, max_covers: 4, sort_order: 1 },
    { id: 'b', label: 'T6', min_covers: 2, max_covers: 4, sort_order: 2 },
  ]
  // As comboForTables() stores a join: one below its seats.
  const combos = [{ id: 'c', is_active: true, min_covers: 7, max_covers: 8, members: [{ table_id: 'a' }, { table_id: 'b' }] }]
  assert.deepEqual(pickerLines(['a', 'b'], 4, tables, combos), [], 'an ordinary party at a join staff made')
  assert.deepEqual(pickerLines(['a', 'b'], 9, tables, combos), ['9 people at T4 + T6, which seats 8'])
  assert.deepEqual(pickerLines(['a'], 1, tables, combos), ['1 person at T4, which seats 2 to 4'], 'a table\'s minimum is still named')
  assert.deepEqual(pickerLines(['a'], 6, tables, combos), ['6 people at T4, which seats 2 to 4'])
})

test('7: the email queue\'s worker drops a job it can never send, with a log line', async () => {
  const jobs = await import('../src/jobs/notifications.js')
  try {
    assert.equal(typeof jobs.processNotification, 'function', 'notifications.js exports processNotification()')
    const said = []
    const log = { info: () => {}, warn: (o, m) => said.push([o, m]), error: () => {} }
    const old = [
      { id: '1', name: 'confirmation', data: { bookingId: 'x', tenantId: ids.a, type: 'confirmation' } },
      { id: '2', name: 'reminder_24h', data: { bookingId: 'x', tenantId: ids.a } },
      { id: '3', name: 'booking_email', data: { bookingId: 'x', tenantId: ids.a, type: 'reminder_2h' } },
      { id: '4', name: 'booking_email', data: { tenantId: ids.a, type: 'confirmation' } },
    ]
    for (const job of old) {
      const res = await jobs.processNotification(job, log)
      assert.ok(res?.dropped, 'dropped: ' + job.id)
    }
    assert.equal(said.length, old.length, 'one log line each')
    assert.ok(said.every(([o, m]) => o.reason && /dropped/.test(m)))
    assert.equal(jobs.unsendableJob({ name: 'booking_email', data: { bookingId: 'x', tenantId: 'y', type: 'reminder' } }), null, 'a current job is sent')
    assert.equal(jobs.unsendableJob({ name: 'order_email', data: { orderId: 'x', tenantId: 'y', type: 'order_ready' } }), null, 'order emails are sent')
  } finally {
    await jobs.queue.close()
  }
})
