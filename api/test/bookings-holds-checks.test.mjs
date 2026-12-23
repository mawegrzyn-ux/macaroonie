// The place a hold names (wave 1, outstanding 171 and 176,
// bookings.holds-check-venue): assertPlaceAtVenue() in occupancySvc.js,
// called by the staff POST /api/bookings/holds and the widget's
// POST /widget-api/venues/:id/holds before anything is taken or moved.
//   1 the widget refuses a table of another venue, another tenant, a
//     switched-off table, the Unallocated row and a table the party doesn't
//     fit, in its guest words (422), and holds a fitting table of its own;
//   2 both routes refuse a combination that is free but another venue's,
//     switched off, or too small or too big for the party: staff in words
//     that name the fault, the guest in the widget's words; a fitting
//     switched-on combination of the venue is held.
// Each test has its own day ahead of the venue's today at 19:00 London.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { zonedInstant, localDateTime } from '../../shared/localInfo.js'

const LONDON = 'Europe/London'
const GUEST_REFUSED = 'No tables available for this time — please choose another slot'

let ids, owner, ownerB, guest
let L, V2, VB
let t1, t2, t3, off, unalloc, c12, c34, u1, u2, cu, b1

const at = (day, hhmm) => zonedInstant(day, hhmm, LONDON).toISOString()
function addDays(day, n) {
  const d = new Date(day + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const ahead = n => addDays(localDateTime(new Date(), LONDON).date, n)

async function venue(c, name, slug) {
  const v = await ok(c.post('/api/venues', { name, slug, timezone: LONDON }), 'venue ' + name)
  const S = `/api/venues/${v.id}/schedule`
  for (let dow = 0; dow < 7; dow++) {
    await ok(c.put(`${S}/template/${dow}`, { is_open: true, slot_interval_mins: 15 }), 'template ' + dow)
    await ok(c.post(`${S}/template/${dow}/sittings`, { opens_at: '12:00', closes_at: '21:30', name: 'All day', default_max_covers: 40 }), 'sitting ' + dow)
  }
  const r = await c.patch(`/api/venues/${v.id}/rules`, { hold_ttl_secs: 300, slot_duration_mins: 90, buffer_after_mins: 0, cutoff_before_mins: 0 })
  if (r.status === 404) {
    await ok(c.post(`/api/venues/${v.id}/rules`, {
      slot_duration_mins: 90, buffer_after_mins: 0, min_covers: 1, max_covers: 8, book_from_days: 0, book_until_days: 60,
      cutoff_before_mins: 0, hold_ttl_secs: 300, allow_cross_section_combo: true, allow_non_adjacent_combo: false,
      allow_widget_bookings_after_doors_close: true, enable_unconfirmed_flow: false, enable_reconfirmed_status: false, enable_arrived_status: true,
    }), 'rules ' + name)
  } else assert.ok(r.status < 300, 'rules ' + r.status)
  return v.id
}

const staffHold = (day, place, covers) => owner.post('/api/bookings/holds', {
  venue_id: L, starts_at: at(day, '19:00'), covers, guest_name: 'TBC', ...place,
})
const widgetHold = (day, place, covers) => guest.post(`/widget-api/venues/${L}/holds`, {
  starts_at: at(day, '19:00'), covers, guest_name: 'Hqc Web', guest_email: 'web@hqc.test', ...place,
})
const holdsOn = async day => (await sql`
  SELECT count(*)::int AS n FROM booking_holds WHERE venue_id = ${L} AND starts_at = ${at(day, '19:00')}
`)[0].n

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  ownerB = as(B.owner, ids.b)
  guest = as(null, null)
  L = await venue(owner, 'Hqc London', 'hqc-london')
  V2 = await venue(owner, 'Hqc Second', 'hqc-second')
  VB = await venue(ownerB, 'Hqc Other Group', 'hqc-other-group')
  const table = (c, v, label, extra = {}) => ok(c.post(`/api/venues/${v}/tables`, { label, min_covers: 1, max_covers: 2, ...extra }), 'table ' + label)
  t1 = await table(owner, L, 'T1')
  t2 = await table(owner, L, 'T2')
  t3 = await table(owner, L, 'T3', { min_covers: 3, max_covers: 6 })
  off = await table(owner, L, 'Off')
  await ok(owner.patch(`/api/venues/${L}/tables/${off.id}`, { is_active: false }), 'switch Off off')
  const combination = (c, v, name, tables, extra = {}) => ok(c.post(`/api/venues/${v}/combinations`, {
    name, table_ids: tables.map(t => t.id), min_covers: 3, max_covers: 4, ...extra,
  }), 'combination ' + name)
  c12 = await combination(owner, L, 'Hqc T1+T2', [t1, t2])
  c34 = await combination(owner, L, 'Hqc T2+Off', [t2, off], { is_active: false })
  u1 = await table(owner, V2, 'U1')
  u2 = await table(owner, V2, 'U2')
  cu = await combination(owner, V2, 'Hqc U1+U2', [u1, u2])
  b1 = await table(ownerB, VB, 'B1')
  ;[unalloc] = await sql`SELECT id FROM tables WHERE venue_id = ${L} AND is_unallocated`
  if (!unalloc) {
    ;[unalloc] = await sql`
      INSERT INTO tables (venue_id, tenant_id, label, min_covers, max_covers, is_active, is_unallocated, sort_order)
      VALUES (${L}, ${ids.a}, 'Unallocated', 1, 9999, true, true, -999)
      RETURNING id
    `
  }
})
after(async () => { await closeApp() })

test('1: the widget holds only an active, fitting table of this venue', async () => {
  const day = ahead(3)
  for (const [what, id, covers] of [
    ['another venue\'s table', u1.id, 2],
    ['another group\'s table', b1.id, 2],
    ['a switched-off table', off.id, 2],
    ['the Unallocated row', unalloc.id, 2],
    ['a table too small for the party', t1.id, 4],
    ['a table too big for the party', t3.id, 2],
  ]) {
    const res = await widgetHold(day, { table_id: id }, covers)
    assert.equal(res.status, 422, what + ': ' + res.body.slice(0, 200))
    assert.equal(res.json.error, GUEST_REFUSED, what + ': the guest\'s words')
  }
  assert.equal(await holdsOn(day), 0, 'nothing held')

  const held = await widgetHold(day, { table_id: t1.id }, 2)
  assert.equal(held.status, 201, held.body.slice(0, 200))
  assert.equal(held.json.table_id, t1.id)

  // The staff hold: another group's table is refused as not at this venue.
  const staff = await staffHold(day, { table_id: b1.id }, 2)
  assert.equal(staff.status, 422, staff.body.slice(0, 200))
  assert.equal(staff.json.error, 'That table is not at this venue')
})

test('2: a free combination that is another venue\'s, switched off or the wrong size is refused on both routes', async () => {
  const day = ahead(4)
  for (const [what, id, covers, staffWords] of [
    ['another venue\'s', cu.id, 4, 'That table combination is not at this venue'],
    ['switched off', c34.id, 4, 'That table combination is switched off'],
    ['too small for the party', c12.id, 5, 'That table combination seats 3 to 4, not a party of 5'],
    ['too big for the party', c12.id, 2, 'That table combination seats 3 to 4, not a party of 2'],
  ]) {
    const staff = await staffHold(day, { combination_id: id }, covers)
    assert.equal(staff.status, 422, 'staff, ' + what + ': ' + staff.body.slice(0, 200))
    assert.equal(staff.json.error, staffWords, 'staff, ' + what)
    const moving = await staffHold(day, { combination_id: id, move_others: true }, covers)
    assert.equal(moving.status, 422, 'staff moving others, ' + what + ': ' + moving.body.slice(0, 200))
    const web = await widgetHold(day, { combination_id: id }, covers)
    assert.equal(web.status, 422, 'widget, ' + what + ': ' + web.body.slice(0, 200))
    assert.equal(web.json.error, GUEST_REFUSED, 'widget, ' + what)
  }
  assert.equal(await holdsOn(day), 0, 'nothing held')

  const staff = await staffHold(day, { combination_id: c12.id }, 4)
  assert.equal(staff.status, 201, staff.body.slice(0, 200))
  assert.equal(staff.json.combination_id, c12.id)
  assert.equal(staff.json.table_id, t1.id, 'the combination\'s first table')

  const day2 = ahead(5)
  const web = await widgetHold(day2, { combination_id: c12.id }, 3)
  assert.equal(web.status, 201, web.body.slice(0, 200))
  assert.equal(web.json.combination_id, c12.id)
})

// Items 381 and 438 (wave 1): the widget's hold and one-step /book take only
// a time of the guest grid (assertGuestSlot() in guestBookingSvc.js, the
// manage page's check): a closed day, a time off the grid (03:00) and a day
// past the book-ahead window (60 days here) are refused in guest words; an
// ordinary slot is taken, and so is one free only if others move.
const HOLD_GRID = 'That time can\'t be booked — please choose another slot'
const BOOK_GRID = 'That time can\'t be booked — please suggest an alternative slot to the guest'
const holdAt = (day, hhmm, covers = 2) => guest.post(`/widget-api/venues/${L}/holds`, {
  starts_at: at(day, hhmm), covers, guest_name: 'Hqc Web', guest_email: 'web@hqc.test',
})
const bookAt = (day, hhmm, covers = 2) => guest.post(`/widget-api/venues/${L}/book`, {
  date: day, time: hhmm, covers, guest_name: 'Hqc Web', guest_email: 'web@hqc.test',
})

test('3: the widget\'s hold and /book refuse a time that isn\'t a free slot of the grid', async () => {
  const closed = ahead(6)
  await ok(owner.post(`/api/venues/${L}/schedule/exceptions`, {
    name: 'Hqc closed', date_from: closed, date_to: closed, is_closed: true,
  }), 'a closed day')
  const day = ahead(7)
  for (const [what, d, hhmm] of [
    ['a closed day', closed, '19:00'],
    ['a time off the grid', day, '03:00'],
    ['a time between the grid\'s times', day, '19:07'],
    ['past the book-ahead window', ahead(70), '19:00'],
  ]) {
    const h = await holdAt(d, hhmm)
    assert.equal(h.status, 422, 'hold, ' + what + ': ' + h.body.slice(0, 200))
    assert.equal(h.json.error, HOLD_GRID, 'hold, ' + what)
    const b = await bookAt(d, hhmm)
    assert.equal(b.status, 422, '/book, ' + what + ': ' + b.body.slice(0, 200))
    assert.equal(b.json.error, BOOK_GRID, '/book, ' + what)
  }

  const h = await holdAt(day, '19:00')
  assert.equal(h.status, 201, 'an ordinary slot is held: ' + h.body.slice(0, 200))
  const b = await bookAt(day, '13:00')
  assert.equal(b.status, 201, 'an ordinary slot is booked: ' + b.body.slice(0, 200))
})

test('4: a time free only if others move is still held through the grid check', async () => {
  const day = ahead(8)
  // A party of 3: T3 is taken, T1+T2 has B (2) on T1, and B can go to T5.
  const t5 = await ok(owner.post(`/api/venues/${L}/tables`, { label: 'T5', min_covers: 1, max_covers: 2 }), 'table T5')
  await ok(owner.post('/api/bookings/admin-override', {
    venue_id: L, date: day, time: '19:00', covers: 3, table_ids: [t3.id], guest_name: 'Hqc On T3',
  }), 'on T3')
  const b = await ok(owner.post('/api/bookings/admin-override', {
    venue_id: L, date: day, time: '19:00', covers: 2, table_ids: [t1.id], guest_name: 'Hqc B',
  }), 'B on T1')
  const slots = await ok(guest.get(`/widget-api/venues/${L}/slots?date=${day}&covers=3`))
  const seven = slots.find(s => s.slot_time === '19:00')
  assert.equal(seven?.available, true, '19:00 offered: ' + JSON.stringify(seven))
  const h = await guest.post(`/widget-api/venues/${L}/holds`, {
    starts_at: at(day, '19:00'), covers: 3, combination_id: seven.combination_id, guest_name: 'Hqc Web', guest_email: 'web@hqc.test',
  })
  assert.equal(h.status, 201, h.body.slice(0, 200))
  assert.equal(h.json.combination_id, c12.id)
  assert.equal((await sql`SELECT table_id FROM bookings WHERE id = ${b.id}`)[0].table_id, t5.id, 'B moved to T5')
})
