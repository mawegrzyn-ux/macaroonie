// The moves engine (occupancySvc.js, MV1, outstanding 162): moving other
// bookings frees one whole joined-table combination for a new party.
//   1 what is planned is carried out (the dry run, the widget's list and the
//     phone's hold agree, and only the planned booking moves);
//   2 to 4 a combination with a party that is in, a locked booking or a live
//     hold on one of its tables is never planned, offered or freed;
//   5 another venue's combination is never planned, and another venue's
//     booking on one of its tables blocks it;
//   6 a switched-off combination is never planned;
//   7 a booking changed between the plan and its move (seated, resized,
//     locked, moved, put on joined tables, out of the time, to another
//     venue) is not moved: 409 moves_changed, nothing written;
//   8 a landing table held under its lock meanwhile: 409 moves_changed at
//     once, in the phone's, the widget hold's or the widget booking's words;
//   9 and 10 the freed combination and the landing table taken meanwhile
//     without a lock: checked again after the moves, 409;
//   11 a landing table locked for a moment: the hold waits briefly;
//   12 to 14 requests at the same moment never deadlock (a 500): a writer
//     on crossing joined tables, the widget's booking against the phone's
//     hold, and a staff move of the booking in the way.
// Each test has its own day ahead of the venue's today at 19:00 London, so
// the holds and the widget's cutoff hold at any hour. Cases 7 to 14 hold a
// reserved connection's transaction open while the request waits on it.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { withTenant } from '../src/config/db.js'
import { planDisplaceCombo } from '../src/services/occupancySvc.js'
import { zonedInstant, localDateTime } from '../../shared/localInfo.js'

const LONDON = 'Europe/London'
const STAFF_REFUSED = 'No longer free, pick another time'
const WIDGET_REFUSED = 'No tables available for this time — please choose another slot'
const MOVES_CHANGED = 'The other bookings can no longer be moved: pick the time again'
const BOOK_REFUSED = 'No tables available for this time — please suggest an alternative slot to the guest'

let ids, owner, guest
let L, V2                       // London (A) and a second venue of A
let t1, t2, t3, t4, c12, c34    // L's tables; T1+T2 active, T3+T4 switched off
let u1, u2, cu                  // V2's tables and their combination

const at = (day, hhmm) => zonedInstant(day, hhmm, LONDON).toISOString()
function addDays(day, n) {
  const d = new Date(day + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
/** The venue's today plus n days: a day still ahead at any hour. */
const ahead = n => addDays(localDateTime(new Date(), LONDON).date, n)
const row = async id => (await sql`SELECT * FROM bookings WHERE id = ${id}`)[0]
const book = (venueId, day, tableId, extra = {}) => ok(owner.post('/api/bookings/admin-override', {
  venue_id: venueId, date: day, time: '19:00', covers: 2, table_ids: [tableId], guest_name: 'Zqm Guest', ...extra,
}), 'booking')
const phoneHold = (day, comboId) => owner.post('/api/bookings/holds', {
  venue_id: L, combination_id: comboId, starts_at: at(day, '19:00'), covers: 4, guest_name: 'TBC', move_others: true,
})
const widgetHold = (day, comboId) => guest.post(`/widget-api/venues/${L}/holds`, {
  starts_at: at(day, '19:00'), covers: 4, combination_id: comboId, guest_name: 'Zqm Web', guest_email: 'web@zqm.test',
})
const widgetAutoHold = day => guest.post(`/widget-api/venues/${L}/holds`, {
  starts_at: at(day, '19:00'), covers: 4, guest_name: 'Zqm Web', guest_email: 'web@zqm.test',
})
const widgetBook = day => guest.post(`/widget-api/venues/${L}/book`, {
  date: day, time: '19:00', covers: 4, guest_name: 'Zqm Web', guest_email: 'web@zqm.test',
})
async function staffSeven(day) {
  const res = await ok(owner.get(`/api/bookings/slots?venue_id=${L}&date=${day}&covers=4`))
  const seven = res.slots.find(s => new Date(s.slot_time).toISOString() === at(day, '19:00'))
  assert.ok(seven, '19:00 is in the staff list')
  return seven
}
async function widgetSeven(day) {
  const res = await ok(guest.get(`/widget-api/venues/${L}/slots?date=${day}&covers=4`))
  const seven = res.find(s => s.slot_time === '19:00')
  assert.ok(seven, '19:00 is in the widget list')
  return seven
}
/** planDisplaceCombo() for 19:00 to 20:30 (90 minutes, no buffer), as the routes call it. */
const plan = (venueId, comboId, day) => withTenant(ids.a, tx => planDisplaceCombo(
  tx, venueId, comboId, new Date(at(day, '19:00')), new Date(Date.parse(at(day, '19:00')) + 90 * 60_000),
  { covers: 4 },
))
const holdsAt = async (day, comboId) => (await sql`
  SELECT count(*)::int AS n FROM booking_holds
   WHERE starts_at = ${at(day, '19:00')} AND combination_id = ${comboId}
`)[0].n
/** Holds and bookings on T1+T2 at 19:00. */
const onC12 = async day => (await sql`
  SELECT ((SELECT count(*) FROM booking_holds WHERE starts_at = ${at(day, '19:00')} AND combination_id = ${c12.id})
       + (SELECT count(*) FROM bookings WHERE starts_at = ${at(day, '19:00')} AND combination_id = ${c12.id}
           AND booking_is_occupying(status)))::int AS n
`)[0].n
const sleep = ms => new Promise(r => setTimeout(r, ms))
async function waitFor(fn, what, ms = 5000) {
  const until = Date.now() + ms
  while (Date.now() < until) {
    const v = await fn()
    if (v) return v
    await new Promise(r => setTimeout(r, 25))
  }
  throw new Error('timed out waiting for ' + what)
}
/** The backends of this database, other than `pid`, waiting as `where` says. */
const waitingCount = (pid, where) => sql`
  SELECT count(*)::int AS n FROM pg_stat_activity
   WHERE datname = current_database() AND pid <> ${pid} AND ${where}
`.then(([x]) => x.n)
const waiting = (pid, where) => waitingCount(pid, where).then(n => n > 0)
/** Another backend than `pid` holds the table's lock (table_is_free()'s key). */
const holdsTableLock = (pid, tableId) => sql`
  SELECT 1 FROM pg_locks l
   WHERE l.locktype = 'advisory' AND l.granted AND l.pid <> ${pid}
     AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())
     AND ((l.classid::bigint << 32) | l.objid::bigint) = hashtextextended(${tableId}::text, 0)
`.then(rows => rows.length > 0)
/**
 * fn({ r, pid, commit, start }) inside a transaction on a reserved
 * connection. Rolled back unless fn commits; the requests passed to start()
 * are settled before it returns.
 */
async function reserved(fn) {
  const r = await sql.reserve()
  const started = []
  let open = false
  try {
    const [{ pid }] = await r`SELECT pg_backend_pid() AS pid`
    await r`BEGIN`
    open = true
    await fn({
      r, pid,
      commit: async () => { await r`COMMIT`; open = false },
      start: p => { started.push(p); return p },
    })
  } finally {
    if (open) await r`ROLLBACK`.catch(() => {})
    r.release()
    await Promise.allSettled(started)
  }
}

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

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  guest = as(null, null)
  L = await venue(owner, 'Zqm London', 'zqm-london')
  V2 = await venue(owner, 'Zqm Second', 'zqm-second')
  const table = (v, label) => ok(owner.post(`/api/venues/${v}/tables`, { label, min_covers: 1, max_covers: 2 }), 'table ' + label)
  t1 = await table(L, 'T1')
  t2 = await table(L, 'T2')
  t3 = await table(L, 'T3')
  t4 = await table(L, 'T4')
  const combination = (v, name, tables, extra = {}) => ok(owner.post(`/api/venues/${v}/combinations`, {
    name, table_ids: tables.map(t => t.id), min_covers: 3, max_covers: 4, ...extra,
  }), 'combination ' + name)
  c12 = await combination(L, 'Zqm T1+T2', [t1, t2])
  c34 = await combination(L, 'Zqm T3+T4', [t3, t4], { is_active: false })
  u1 = await table(V2, 'U1')
  u2 = await table(V2, 'U2')
  cu = await combination(V2, 'Zqm U1+U2', [u1, u2])
})
after(async () => { await closeApp() })

test('1: what is planned is carried out: the dry run, the widget and the phone free T1+T2 by moving B to T3, and nothing else moves', async () => {
  const day = ahead(3)
  const b = await book(L, day, t1.id, { guest_name: 'Zqm B' })
  const o = await book(L, day, t4.id, { guest_name: 'Zqm O' })   // T3 is the only landing place

  const p = await plan(L, c12.id, day)
  assert.ok(p, 'planned')
  assert.equal(p.combinationId, c12.id)
  assert.equal(p.displacements.length, 1, 'one booking moves')
  assert.equal(p.displacements[0].bookingId, b.id)
  assert.equal(p.displacements[0].newTableId, t3.id, 'B to T3')
  assert.equal(p.displacements[0].newComboId, null)

  const listed = (await staffSeven(day)).moves
  assert.equal(listed.combination_id, c12.id, 'staff: free if others move')
  assert.deepEqual(listed.bookings, [{ guest_name: 'Zqm B', covers: 2, from: 'T1', to: 'T3' }], 'who moves where (BK2 B)')
  const web = await widgetSeven(day)
  assert.equal(web.available, true, 'the widget offers 19:00')
  assert.equal(web.combination_id, c12.id)

  const others = async () => sql`
    SELECT id, table_id, combination_id, updated_at FROM bookings
     WHERE venue_id = ${L} AND id <> ${b.id} ORDER BY id`
  const before = await others()
  const h = await phoneHold(day, c12.id)
  assert.equal(h.status, 201, h.body.slice(0, 200))
  assert.deepEqual(h.json.moved.map(m => m.booking_id), [b.id], 'B was moved')
  const moved = await row(b.id)
  assert.deepEqual([moved.table_id, moved.combination_id], [t3.id, null], 'B is on T3')
  assert.deepEqual(await others(), before, 'every other booking is as it was')
  assert.equal((await row(o.id)).table_id, t4.id)
})

test('2: a seated party on T2: never planned or offered; the widget and phone holds are refused and B stays', async () => {
  const day = ahead(4)
  const b = await book(L, day, t1.id, { guest_name: 'Zqm B' })
  await book(L, day, t2.id, { guest_name: 'Zqm Seated', status: 'seated' })

  assert.equal(await plan(L, c12.id, day), null, 'not planned')
  assert.equal((await staffSeven(day)).moves, null, 'staff: no moves')
  assert.equal((await widgetSeven(day)).available, false, 'the widget does not offer 19:00')

  const web = await widgetHold(day, c12.id)
  assert.equal(web.status, 409, 'the widget hold: ' + web.body.slice(0, 200))
  assert.equal(web.json.error, WIDGET_REFUSED)
  const phone = await phoneHold(day, c12.id)
  assert.equal(phone.status, 409, phone.body.slice(0, 200))
  assert.equal(phone.json.error, STAFF_REFUSED)
  assert.equal((await row(b.id)).table_id, t1.id, 'B stays on T1')
  assert.equal(await holdsAt(day, c12.id), 0, 'no hold')
})

test('3: a locked booking on T2: never planned; the widget hold is refused and B stays', async () => {
  const day = ahead(5)
  const b = await book(L, day, t1.id, { guest_name: 'Zqm B' })
  const k = await book(L, day, t2.id, { guest_name: 'Zqm Locked' })
  await ok(owner.patch(`/api/bookings/${k.id}/lock`, { locked: true }))

  assert.equal(await plan(L, c12.id, day), null, 'not planned')
  const web = await widgetHold(day, c12.id)
  assert.equal(web.status, 409, 'the widget hold: ' + web.body.slice(0, 200))
  assert.equal(web.json.error, WIDGET_REFUSED)
  assert.equal((await row(b.id)).table_id, t1.id, 'B stays on T1')
  assert.equal((await row(k.id)).table_id, t2.id)
  assert.equal(await holdsAt(day, c12.id), 0, 'no hold')
})

test('4: a live hold on T2: not offered; the widget\'s booking and hold are refused and B stays', async () => {
  const day = ahead(6)
  const b = await book(L, day, t1.id, { guest_name: 'Zqm B' })
  const held = await ok(owner.post('/api/bookings/holds', {
    venue_id: L, table_id: t2.id, starts_at: at(day, '19:00'), covers: 2, guest_name: 'TBC',
  }), 'the hold on T2')

  assert.equal((await staffSeven(day)).moves, null, 'staff: no moves')
  assert.equal((await widgetSeven(day)).available, false, 'the widget does not offer 19:00')
  const booked = await guest.post(`/widget-api/venues/${L}/book`, {
    date: day, time: '19:00', covers: 4, guest_name: 'Zqm Web', guest_email: 'web@zqm.test',
  })
  assert.equal(booked.status, 409, 'the widget booking: ' + booked.body.slice(0, 200))
  assert.match(booked.json.error, /^No tables available for this time/)
  assert.equal((await row(b.id)).table_id, t1.id, 'B stays on T1')

  const web = await widgetHold(day, c12.id)
  assert.equal(web.status, 409, 'the widget hold: ' + web.body.slice(0, 200))
  assert.equal(web.json.error, WIDGET_REFUSED)
  assert.equal((await row(b.id)).table_id, t1.id, 'B stays on T1')
  assert.equal(await holdsAt(day, c12.id), 0, 'no hold on T1+T2')
  const [h] = await sql`SELECT table_id FROM booking_holds WHERE id = ${held.id}`
  assert.equal(h.table_id, t2.id, 'the hold on T2 is as it was')
})

test('5: another venue: its combination is never planned at L, and its booking on an L table blocks the combination', async () => {
  const day = ahead(7)
  const w = await book(V2, day, u1.id, { guest_name: 'Zqm W' })
  assert.equal(await plan(L, cu.id, day), null, 'V2\'s combination is not planned at L')
  // Refused before the engine runs: not this venue's (wave 1).
  const phone = await phoneHold(day, cu.id)
  assert.equal(phone.status, 422, phone.body.slice(0, 200))
  assert.equal(phone.json.error, 'That table combination is not at this venue')
  assert.equal((await row(w.id)).table_id, u1.id, 'W stays on U1')

  // A V2 booking left on L's T2 (as fault (a) or an unchecked table id could).
  const day2 = ahead(8)
  const b = await book(L, day2, t1.id, { guest_name: 'Zqm B' })
  const [w2] = await withTenant(ids.a, tx => tx`
    INSERT INTO bookings (tenant_id, venue_id, table_id, starts_at, ends_at, covers, guest_name, status)
    VALUES (${ids.a}, ${V2}, ${t2.id}, ${at(day2, '19:00')}, ${at(day2, '20:30')}, 2, 'Zqm W2', 'confirmed')
    RETURNING id
  `)
  assert.equal((await staffSeven(day2)).moves, null, 'staff: no moves')
  const phone2 = await phoneHold(day2, c12.id)
  assert.equal(phone2.status, 409, phone2.body.slice(0, 200))
  assert.equal(phone2.json.error, STAFF_REFUSED)
  assert.equal((await row(b.id)).table_id, t1.id, 'B stays on T1')
  assert.equal((await row(w2.id)).table_id, t2.id, 'W2 stays on T2')
})

test('6: a switched-off combination is never planned or freed', async () => {
  const day = ahead(9)
  const b = await book(L, day, t3.id, { guest_name: 'Zqm On T3' })
  assert.equal(await plan(L, c34.id, day), null, 'not planned')
  const phone = await phoneHold(day, c34.id)
  assert.equal(phone.status, 422, phone.body.slice(0, 200))
  assert.equal(phone.json.error, 'That table combination is switched off', 'refused before the engine (wave 1)')
  assert.equal((await row(b.id)).table_id, t3.id, 'nothing moved')
  assert.equal(await holdsAt(day, c34.id), 0, 'no hold')
})

// Each change to B, made and committed while the hold's move waits on B's
// row, fails one line of the move's WHERE: the move is not carried out.
for (const [n, what, change, check] of [
  [10, 'seated', (r, id) => r`UPDATE bookings SET status = 'seated' WHERE id = ${id}`,
    b => { assert.equal(b.status, 'seated'); assert.equal(b.table_id, t1.id, 'B stays on T1') }],
  [11, 'resized', (r, id) => r`UPDATE bookings SET covers = 1 WHERE id = ${id}`,
    b => { assert.equal(b.covers, 1); assert.equal(b.table_id, t1.id, 'B stays on T1') }],
  [13, 'locked', (r, id) => r`UPDATE bookings SET table_locked = true WHERE id = ${id}`,
    b => { assert.equal(b.table_locked, true); assert.equal(b.table_id, t1.id, 'B stays on T1') }],
  [14, 'moved to T4', (r, id) => r`UPDATE bookings SET table_id = ${t4.id} WHERE id = ${id}`,
    b => assert.equal(b.table_id, t4.id, 'B stays on T4')],
  [15, 'put on T1+T2', (r, id) => r`UPDATE bookings SET combination_id = ${c12.id} WHERE id = ${id}`,
    b => { assert.equal(b.combination_id, c12.id); assert.equal(b.table_id, t1.id, 'B stays on T1') }],
  [16, 'moved out of the time', (r, id, day) => r`UPDATE bookings SET starts_at = ${at(day, '21:00')}, ends_at = ${at(day, '22:30')} WHERE id = ${id}`,
    (b, day) => { assert.equal(b.starts_at.toISOString(), at(day, '21:00')); assert.equal(b.table_id, t1.id, 'B stays on T1') }],
  [17, 'moved to another venue', (r, id) => r`UPDATE bookings SET venue_id = ${V2} WHERE id = ${id}`,
    b => { assert.equal(b.venue_id, V2); assert.equal(b.table_id, t1.id, 'B stays on T1') }],
]) {
  test(`7: a booking ${what} between the plan and its move is not moved: 409 moves_changed, no hold`, async () => {
    const day = ahead(n)
    const b = await book(L, day, t1.id, { guest_name: 'Zqm B' })
    let pending
    await reserved(async ({ r, pid, commit, start }) => {
      await change(r, b.id, day)
      pending = start(phoneHold(day, c12.id))
      await waitFor(() => waiting(pid, sql`wait_event_type = 'Lock' AND query LIKE '%UPDATE bookings%'`),
        'the hold\'s move to wait on the change')
      await commit()
    })
    const h = await pending
    assert.equal(h.status, 409, h.body.slice(0, 200))
    assert.equal(h.json.code, 'moves_changed')
    assert.equal(h.json.error, MOVES_CHANGED)
    check(await row(b.id), day)
    assert.equal(await holdsAt(day, c12.id), 0, 'no hold')
  })
}

// The landing table T3 is held by another writer under its lock: the hold
// does not wait for it (no lock cycle with a writer on joined tables that
// cross T1+T2 and T3) and says moves_changed in its own words.
for (const [n, who, send, words] of [
  [12, 'the phone\'s hold', day => phoneHold(day, c12.id), MOVES_CHANGED],
  [21, 'the widget\'s hold', day => widgetHold(day, c12.id), WIDGET_REFUSED],
  [22, 'the widget\'s booking', day => widgetBook(day), BOOK_REFUSED],
]) {
  test(`8: the landing table held under its lock meanwhile, ${who}: 409 moves_changed and B stays`, async () => {
    const day = ahead(n)
    const b = await book(L, day, t1.id, { guest_name: 'Zqm B' })
    await book(L, day, t4.id, { guest_name: 'Zqm O' })   // T3 is the only landing place
    let pending
    let answered = false
    await reserved(async ({ r, commit, start }) => {
      await r`SELECT pg_advisory_xact_lock(hashtextextended(${t3.id}::text, 0))`
      await r`
        INSERT INTO booking_holds (tenant_id, venue_id, table_id, starts_at, ends_at, covers, guest_name, expires_at)
        VALUES (${ids.a}, ${L}, ${t3.id}, ${at(day, '19:00')}, ${at(day, '20:30')}, 2, 'Zqm Lock', now() + interval '5 minutes')
      `
      pending = start(send(day))
      answered = await Promise.race([pending.then(() => true), sleep(4000).then(() => false)])
      await commit()
    })
    assert.equal(answered, true, 'answered while T3 was still held, without waiting for it')
    const h = await pending
    assert.equal(h.status, 409, h.body.slice(0, 200))
    assert.equal(h.json.code, 'moves_changed')
    assert.equal(h.json.error, words)
    assert.equal((await row(b.id)).table_id, t1.id, 'B stays on T1')
    assert.equal(await onC12(day), 0, 'nothing on T1+T2')
  })
}

test('9: a booking put on T2 meanwhile without a lock: the freed combination is checked again, 409 in the widget\'s words', async () => {
  const day = ahead(18)
  const b = await book(L, day, t1.id, { guest_name: 'Zqm B' })
  let pending
  await reserved(async ({ r, pid, commit, start }) => {
    await r`SELECT id FROM bookings WHERE id = ${b.id} FOR UPDATE`
    await r`
      INSERT INTO bookings (tenant_id, venue_id, table_id, starts_at, ends_at, covers, guest_name, status)
      VALUES (${ids.a}, ${L}, ${t2.id}, ${at(day, '19:00')}, ${at(day, '20:30')}, 2, 'Zqm Late', 'confirmed')
    `
    pending = start(widgetHold(day, c12.id))
    await waitFor(() => waiting(pid, sql`wait_event_type = 'Lock' AND query LIKE '%UPDATE bookings%'`),
      'the hold\'s move to wait on B')
    await commit()
  })
  const h = await pending
  assert.equal(h.status, 409, h.body.slice(0, 200))
  assert.equal(h.json.code, 'moves_changed')
  assert.equal(h.json.error, WIDGET_REFUSED)
  assert.equal((await row(b.id)).table_id, t1.id, 'B stays on T1')
  assert.equal(await onC12(day), 0, 'no hold')
})

for (const [n, who, send, words] of [
  [19, 'the phone\'s hold', day => phoneHold(day, c12.id), MOVES_CHANGED],
  [20, 'the widget\'s hold with no table (Pepper\'s guest hold)', day => widgetAutoHold(day), WIDGET_REFUSED],
]) {
  test(`10: a hold put on the landing table T3 meanwhile without a lock, ${who}: the landing place is checked again, 409`, async () => {
    const day = ahead(n)
    const b = await book(L, day, t1.id, { guest_name: 'Zqm B' })
    await book(L, day, t4.id, { guest_name: 'Zqm O' })   // T3 is the only landing place
    let pending
    await reserved(async ({ r, pid, commit, start }) => {
      await r`SELECT id FROM bookings WHERE id = ${b.id} FOR UPDATE`
      await r`
        INSERT INTO booking_holds (tenant_id, venue_id, table_id, starts_at, ends_at, covers, guest_name, expires_at)
        VALUES (${ids.a}, ${L}, ${t3.id}, ${at(day, '19:00')}, ${at(day, '20:30')}, 2, 'Zqm Late', now() + interval '5 minutes')
      `
      pending = start(send(day))
      await waitFor(() => waiting(pid, sql`wait_event_type = 'Lock' AND query LIKE '%UPDATE bookings%'`),
        'the hold\'s move to wait on B')
      await commit()
    })
    const h = await pending
    assert.equal(h.status, 409, h.body.slice(0, 200))
    assert.equal(h.json.code, 'moves_changed')
    assert.equal(h.json.error, words)
    assert.equal((await row(b.id)).table_id, t1.id, 'B stays on T1')
    assert.equal(await onC12(day), 0, 'nothing on T1+T2')
  })
}

test('11: another writer on the landing table for a moment: the hold waits briefly and is made', async () => {
  const day = ahead(23)
  const b = await book(L, day, t1.id, { guest_name: 'Zqm B' })
  await book(L, day, t4.id, { guest_name: 'Zqm O' })   // T3 is the only landing place
  let pending
  await reserved(async ({ r, pid, commit, start }) => {
    await r`SELECT pg_advisory_xact_lock(hashtextextended(${t3.id}::text, 0))`
    pending = start(phoneHold(day, c12.id))
    await waitFor(() => holdsTableLock(pid, t1.id), 'the hold to lock T1')
    await sleep(150)
    await commit()
  })
  const h = await pending
  assert.equal(h.status, 201, h.body.slice(0, 200))
  assert.deepEqual(h.json.moved.map(m => m.booking_id), [b.id], 'B was moved')
  assert.equal((await row(b.id)).table_id, t3.id, 'B is on T3')
})

test('12: a writer on joined tables crossing T1+T2 and T3 at once: no deadlock, the hold says moves_changed and the writer goes on', async () => {
  const day = ahead(24)
  const b = await book(L, day, t1.id, { guest_name: 'Zqm B' })
  await book(L, day, t4.id, { guest_name: 'Zqm O' })   // T3 is the only landing place
  let pending
  let crossing = null
  await reserved(async ({ r, pid, commit, start }) => {
    // As a hold on T2+T3 would: T3's lock, then T2's (waiting for the hold).
    await r`SELECT pg_advisory_xact_lock(hashtextextended(${t3.id}::text, 0))`
    pending = start(phoneHold(day, c12.id))
    await waitFor(() => holdsTableLock(pid, t2.id), 'the hold to lock T2')
    crossing = await r`SELECT pg_advisory_xact_lock(hashtextextended(${t2.id}::text, 0))`.then(() => null, e => e)
    if (!crossing) await commit()
  })
  assert.equal(crossing?.code ?? null, null, 'the crossing writer gets T2: ' + crossing?.message)
  const h = await pending
  assert.equal(h.status, 409, h.body.slice(0, 200))
  assert.equal(h.json.code, 'moves_changed')
  assert.equal((await row(b.id)).table_id, t1.id, 'B stays on T1')
  assert.equal(await onC12(day), 0, 'no hold')
})

for (const [n, first] of [[25, 'widget'], [26, 'phone']]) {
  test(`13: the widget's booking and the phone's hold freeing T1+T2 at once (the ${first} first): one is made, the other refused, never a 500`, async () => {
    const day = ahead(n)
    const b = await book(L, day, t1.id, { guest_name: 'Zqm B' })
    await book(L, day, t4.id, { guest_name: 'Zqm O' })   // T3 is the only landing place
    const sends = [() => widgetBook(day), () => phoneHold(day, c12.id)]
    if (first === 'phone') sends.reverse()
    let one, two
    await reserved(async ({ r, pid, commit, start }) => {
      await r`SELECT id FROM bookings WHERE id = ${b.id} FOR UPDATE`
      one = start(sends[0]())
      await waitFor(() => waiting(pid, sql`wait_event_type = 'Lock' AND query LIKE '%UPDATE bookings%'`),
        'the first to wait on B')
      two = start(sends[1]())
      await waitFor(() => waitingCount(pid, sql`wait_event_type = 'Lock'`).then(c => c >= 2), 'the second to wait')
      await commit()
    })
    const answers = [await one, await two]
    const said = answers.map(a => a.status + ' ' + a.body.slice(0, 120)).join(' | ')
    assert.deepEqual(answers.map(a => a.status).sort(), [201, 409], said)
    assert.equal((await row(b.id)).table_id, t3.id, 'B moved once, to T3')
    assert.equal(await onC12(day), 1, 'one hold or booking on T1+T2')
  })
}

test('14: staff move the booking in the way while the phone\'s hold moves it: both answer, never a 500', async () => {
  const day = ahead(27)
  const b = await book(L, day, t1.id, { guest_name: 'Zqm B' })
  await book(L, day, t4.id, { guest_name: 'Zqm O' })   // T3 is the only landing place
  let hold, move
  await reserved(async ({ r, pid, commit, start }) => {
    await r`SELECT id FROM bookings WHERE id = ${b.id} FOR UPDATE`
    hold = start(phoneHold(day, c12.id))
    await waitFor(() => waiting(pid, sql`wait_event_type = 'Lock' AND query LIKE '%UPDATE bookings%'`),
      'the hold\'s move to wait on B')
    move = start(owner.patch(`/api/bookings/${b.id}/move`, { table_id: t3.id, starts_at: at(day, '19:00') }))
    await waitFor(() => waitingCount(pid, sql`wait_event_type = 'Lock'`).then(c => c >= 2), 'the staff move to wait')
    await commit()
  })
  const [h, m] = [await hold, await move]
  assert.equal(h.status, 201, 'the hold: ' + h.body.slice(0, 200))
  assert.equal(m.status, 200, 'the staff move: ' + m.body.slice(0, 200))
  assert.equal((await row(b.id)).table_id, t3.id, 'B is on T3')
})

// Wave 1 (outstanding 176, bookings.moves-buffer-fit): a moved booking
// lands only where it is free for its times plus the venue's buffer after,
// as a new booking is checked; a named combination the party doesn't fit
// is never planned.
test('15: a moved booking keeps the buffer after: no landing place closer than the buffer to the next booking', async () => {
  const u3 = await ok(owner.post(`/api/venues/${V2}/tables`, { label: 'U3', min_covers: 1, max_covers: 2 }), 'table U3')
  await ok(owner.patch(`/api/venues/${V2}/rules`, { buffer_after_mins: 30 }), 'a 30 minute buffer at V2')
  try {
    // B on U1 19:00 to 20:30; the next booking on U3, the only landing
    // place, at 20:45: inside B's buffer (to 21:00).
    const day = ahead(28)
    const b = await book(V2, day, u1.id, { guest_name: 'Zqm B' })
    await book(V2, day, u3.id, { guest_name: 'Zqm Next', time: '20:45' })
    const planned = await withTenant(ids.a, tx => planDisplaceCombo(
      tx, V2, cu.id, new Date(at(day, '19:00')), new Date(Date.parse(at(day, '19:00')) + 120 * 60_000), { covers: 4 },
    ))
    assert.equal(planned, null, 'not planned: U3 is inside B\'s buffer')
    const web = await guest.post(`/widget-api/venues/${V2}/holds`, {
      starts_at: at(day, '19:00'), covers: 4, combination_id: cu.id, guest_name: 'Zqm Web', guest_email: 'web@zqm.test',
    })
    assert.equal(web.status, 409, 'the widget hold: ' + web.body.slice(0, 200))
    assert.equal(web.json.error, WIDGET_REFUSED)
    assert.equal((await row(b.id)).table_id, u1.id, 'B stays on U1')

    // The next booking at 21:00, the end of the buffer: B goes to U3.
    const day2 = ahead(29)
    const b2 = await book(V2, day2, u1.id, { guest_name: 'Zqm B' })
    await book(V2, day2, u3.id, { guest_name: 'Zqm Next', time: '21:00' })
    const web2 = await guest.post(`/widget-api/venues/${V2}/holds`, {
      starts_at: at(day2, '19:00'), covers: 4, combination_id: cu.id, guest_name: 'Zqm Web', guest_email: 'web@zqm.test',
    })
    assert.equal(web2.status, 201, 'the widget hold: ' + web2.body.slice(0, 200))
    assert.equal((await row(b2.id)).table_id, u3.id, 'B is on U3')
  } finally {
    await ok(owner.patch(`/api/venues/${V2}/rules`, { buffer_after_mins: 0 }), 'buffer back to 0')
  }
})

test('16: a combination the party doesn\'t fit is never planned', async () => {
  const day = ahead(30)
  await book(L, day, t1.id, { guest_name: 'Zqm B' })
  const planFor = covers => withTenant(ids.a, tx => planDisplaceCombo(
    tx, L, c12.id, new Date(at(day, '19:00')), new Date(Date.parse(at(day, '19:00')) + 90 * 60_000), { covers },
  ))
  assert.ok(await planFor(4), 'planned for 4 (T1+T2 seats 3 to 4)')
  assert.equal(await planFor(2), null, 'not for 2')
  assert.equal(await planFor(5), null, 'not for 5')
  await assert.rejects(withTenant(ids.a, tx => planDisplaceCombo(
    tx, L, c12.id, new Date(at(day, '19:00')), new Date(Date.parse(at(day, '19:00')) + 90 * 60_000),
  )), /needs the new party's covers/, 'the party size is required')
})

// Wave 1 (bookings.deadlock-answer): Postgres ending a transaction for a
// deadlock or a serialization failure is a 409 to try again, never a 500.
test('17: a deadlock or serialization failure answers 409, try again', async () => {
  const { errorResponse } = await import('../src/middleware/error.js')
  for (const code of ['40P01', '40001']) {
    const { status, body } = errorResponse(Object.assign(new Error('deadlock detected'), { code }))
    assert.equal(status, 409, code)
    assert.equal(body.error, 'Someone else changed this at the same moment. Please try again.', code)
    assert.equal(body.code, 'try_again', code)
  }

  // A real one: two transactions lock two bookings in opposite orders.
  const day = ahead(31)
  const x = await book(L, day, t1.id, { guest_name: 'Zqm X' })
  const y = await book(L, day, t2.id, { guest_name: 'Zqm Y' })
  const one = await sql.reserve()
  const two = await sql.reserve()
  let caught = null
  try {
    await one`BEGIN`
    await two`BEGIN`
    await one`SELECT id FROM bookings WHERE id = ${x.id} FOR UPDATE`
    await two`SELECT id FROM bookings WHERE id = ${y.id} FOR UPDATE`
    const a = one`SELECT id FROM bookings WHERE id = ${y.id} FOR UPDATE`.then(() => null, e => e)
    await waitFor(() => waiting(-1, sql`wait_event_type = 'Lock' AND query LIKE '%FOR UPDATE%'`), 'the first to wait')
    const b = two`SELECT id FROM bookings WHERE id = ${x.id} FOR UPDATE`.then(() => null, e => e)
    const errs = await Promise.all([a, b])
    caught = errs.find(Boolean)
  } finally {
    await one`ROLLBACK`.catch(() => {})
    await two`ROLLBACK`.catch(() => {})
    one.release()
    two.release()
  }
  assert.equal(caught?.code, '40P01', 'Postgres found the deadlock')
  assert.equal(errorResponse(caught).status, 409, 'and it answers 409')
})

// Wave 2 (outstanding 176, bookings.one-moves-engine): PATCH /relocate makes
// room through the same engine. Each case below passed on the old cascade
// in the route, which moved seated, held, other venues' and changed bookings,
// landed them with no buffer or fit, and took no table locks.
const relocate = (id, tableId, extra = {}) => owner.patch(`/api/bookings/${id}/relocate`, { target_table_id: tableId, ...extra })
const placeOf = async id => { const b = await row(id); return [b.table_id, b.combination_id, b.starts_at.toISOString()] }

test('18: relocate onto a table where a party is seated: refused with the reason, dry run too, and nobody moves', async () => {
  const day = ahead(32)
  const a = await book(L, day, t3.id, { guest_name: 'Zqm A' })
  const s = await book(L, day, t1.id, { guest_name: 'Zqm Sat', status: 'seated' })
  for (const extra of [{ dry_run: true }, {}]) {
    const r = await relocate(a.id, t1.id, extra)
    assert.equal(r.status, 422, JSON.stringify(extra) + ' ' + r.body.slice(0, 200))
    assert.equal(r.json.error, '"Zqm Sat" on the target table is seated, so they can\'t be moved: pick another table.')
  }
  assert.deepEqual(await placeOf(a.id), [t3.id, null, at(day, '19:00')], 'A stays on T3')
  assert.equal((await row(s.id)).table_id, t1.id, 'the seated party stays on T1')
})

test('19: relocate onto a table with a live hold: 409 held, the hold counts as busy and nothing moves', async () => {
  const day = ahead(33)
  const a = await book(L, day, t3.id, { guest_name: 'Zqm A' })
  const held = await ok(owner.post('/api/bookings/holds', {
    venue_id: L, table_id: t1.id, starts_at: at(day, '19:00'), covers: 2, guest_name: 'TBC',
  }), 'the hold on T1')
  try {
    const r = await relocate(a.id, t1.id)
    assert.equal(r.status, 409, r.body.slice(0, 200))
    assert.equal(r.json.code, 'held')
    assert.deepEqual(await placeOf(a.id), [t3.id, null, at(day, '19:00')], 'A stays on T3')
  } finally { await ok(owner.delete(`/api/bookings/holds/${held.id}`)) }
})

test('20: relocate onto a table with another venue\'s booking on it: refused, that booking is never moved', async () => {
  const day = ahead(34)
  const a = await book(L, day, t3.id, { guest_name: 'Zqm A' })
  const [w] = await withTenant(ids.a, tx => tx`
    INSERT INTO bookings (tenant_id, venue_id, table_id, starts_at, ends_at, covers, guest_name, status)
    VALUES (${ids.a}, ${V2}, ${t1.id}, ${at(day, '19:00')}, ${at(day, '20:30')}, 2, 'Zqm W', 'confirmed')
    RETURNING id
  `)
  const r = await relocate(a.id, t1.id)
  assert.equal(r.status, 422, r.body.slice(0, 200))
  assert.match(r.json.error, /another venue/)
  assert.equal((await row(w.id)).table_id, t1.id, 'W stays on T1')
  assert.equal((await row(a.id)).table_id, t3.id, 'A stays on T3')
})

test('21: a booking moved by relocate keeps the buffer after and lands only where it fits; with nowhere else it waits on Unallocated', async () => {
  const V3 = await venue(owner, 'Zqm Third', 'zqm-third')
  await ok(owner.patch(`/api/venues/${V3}/rules`, { buffer_after_mins: 30 }), 'a 30 minute buffer')
  const tbl = (label, min, max) => ok(owner.post(`/api/venues/${V3}/tables`, { label, min_covers: min, max_covers: max }), 'table ' + label)
  const w1 = await tbl('W1', 1, 2), w2 = await tbl('W2', 1, 2), w3 = await tbl('W3', 1, 2), w4 = await tbl('W4', 3, 8)
  const unallocated = async () => (await sql`SELECT id FROM tables WHERE venue_id = ${V3} AND is_unallocated`)[0]?.id

  // B on W2 19:00 to 20:30. W1 is taken; W3's next booking starts at 20:45,
  // inside B's buffer; W4 seats 3 to 8, not B's 2.
  const day = ahead(35)
  await book(V3, day, w1.id, { guest_name: 'Zqm C' })
  const b = await book(V3, day, w2.id, { guest_name: 'Zqm B' })
  await book(V3, day, w3.id, { guest_name: 'Zqm Next', time: '20:45' })
  const a = await book(V3, day, null, { guest_name: 'Zqm A', table_ids: [] })   // waiting on Unallocated
  const dry = await ok(relocate(a.id, w2.id, { dry_run: true }), 'dry run')
  assert.deepEqual(dry.displaced, [{ id: b.id, guest_name: 'Zqm B', covers: 2, from: 'W2', to: 'Unallocated' }])
  const res = await ok(relocate(a.id, w2.id, { expect_displaced: dry.displaced.map(d => d.id) }), 'relocate')
  assert.equal(res.moved.table_id, w2.id)
  assert.deepEqual(res.displaced.map(d => [d.id, d.table_id]), [[b.id, await unallocated()]], 'B waits on Unallocated, not W3 or W4')

  // The next booking at 21:00, the end of the buffer: B goes to W3.
  const day2 = ahead(36)
  await book(V3, day2, w1.id, { guest_name: 'Zqm C' })
  const b2 = await book(V3, day2, w2.id, { guest_name: 'Zqm B' })
  await book(V3, day2, w3.id, { guest_name: 'Zqm Next', time: '21:00' })
  const a2 = await book(V3, day2, null, { guest_name: 'Zqm A', table_ids: [] })
  const res2 = await ok(relocate(a2.id, w2.id), 'relocate')
  assert.deepEqual(res2.displaced.map(d => [d.id, d.table_id]), [[b2.id, w3.id]], 'B to W3')
})

test('22: the booking in the way seated between the plan and its move: 409 moves_changed and the whole relocate rolls back', async () => {
  const day = ahead(37)
  const a = await book(L, day, t3.id, { guest_name: 'Zqm A' })
  const b = await book(L, day, t1.id, { guest_name: 'Zqm B' })
  let pending
  await reserved(async ({ r, pid, commit, start }) => {
    await r`UPDATE bookings SET status = 'seated' WHERE id = ${b.id}`
    pending = start(relocate(a.id, t1.id))
    await waitFor(() => waiting(pid, sql`wait_event_type = 'Lock' AND query LIKE '%UPDATE bookings%'`),
      'the move of B to wait on the change')
    await commit()
  })
  const res = await pending
  assert.equal(res.status, 409, res.body.slice(0, 200))
  assert.equal(res.json.code, 'moves_changed')
  assert.deepEqual(await placeOf(a.id), [t3.id, null, at(day, '19:00')], 'A is back on T3')
  const still = await row(b.id)
  assert.deepEqual([still.table_id, still.status], [t1.id, 'seated'], 'B stays, seated, on T1')
})

test('23: the landing table held under its lock meanwhile: relocate does not wait for it, 409 moves_changed, nothing moved', async () => {
  const day = ahead(38)
  const a = await book(L, day, t3.id, { guest_name: 'Zqm A' })
  const b = await book(L, day, t1.id, { guest_name: 'Zqm B' })
  await book(L, day, t2.id, { guest_name: 'Zqm P' })
  await book(L, day, t4.id, { guest_name: 'Zqm O' })   // T3, A's own, is B's only landing place
  let pending
  let answered = false
  await reserved(async ({ r, commit, start }) => {
    await r`SELECT pg_advisory_xact_lock(hashtextextended(${t3.id}::text, 0))`
    pending = start(relocate(a.id, t1.id))
    answered = await Promise.race([pending.then(() => true), sleep(4000).then(() => false)])
    await commit()
  })
  assert.equal(answered, true, 'answered while T3 was still held')
  const res = await pending
  assert.equal(res.status, 409, res.body.slice(0, 200))
  assert.equal(res.json.code, 'moves_changed')
  assert.equal((await row(b.id)).table_id, t1.id, 'B stays on T1')
  assert.equal((await row(a.id)).table_id, t3.id, 'A stays on T3')
})

test('24: the booking being moved is left out: seated A goes onto T1 and B takes A\'s own table; a run that would move others than listed is 409', async () => {
  const day = ahead(39)
  const a = await book(L, day, t3.id, { guest_name: 'Zqm A', status: 'seated' })
  const b = await book(L, day, t1.id, { guest_name: 'Zqm B' })
  await book(L, day, t2.id, { guest_name: 'Zqm P' })
  await book(L, day, t4.id, { guest_name: 'Zqm O' })

  const listedNone = await relocate(a.id, t1.id, { expect_displaced: [] })
  assert.equal(listedNone.status, 409, 'B would move, the list said nobody: ' + listedNone.body.slice(0, 200))
  assert.equal(listedNone.json.code, 'moves_changed')
  assert.deepEqual([(await row(a.id)).table_id, (await row(b.id)).table_id], [t3.id, t1.id], 'nothing moved')

  const dry = await ok(relocate(a.id, t1.id, { dry_run: true }), 'dry run')
  assert.deepEqual(dry, { moved: { table: 'T1' }, displaced: [{ id: b.id, guest_name: 'Zqm B', covers: 2, from: 'T1', to: 'T3' }] })
  const res = await ok(relocate(a.id, t1.id, { expect_displaced: [b.id] }), 'relocate')
  assert.equal(res.moved.table_id, t1.id)
  assert.equal(res.moved.status, 'seated')
  assert.deepEqual(res.displaced.map(d => [d.id, d.table_id]), [[b.id, t3.id]], 'B on T3, A\'s own table')
})

test('25: the dry run takes no table lock: it answers while another writer holds the target table', async () => {
  const day = ahead(40)
  const a = await book(L, day, t3.id, { guest_name: 'Zqm A' })
  await book(L, day, t1.id, { guest_name: 'Zqm B' })
  let pending
  let answered = false
  await reserved(async ({ r, commit, start }) => {
    await r`SELECT pg_advisory_xact_lock(hashtextextended(${t1.id}::text, 0))`
    pending = start(relocate(a.id, t1.id, { dry_run: true }))
    answered = await Promise.race([pending.then(() => true), sleep(3000).then(() => false)])
    await commit()
  })
  assert.equal(answered, true, 'the dry run did not wait on T1')
  const res = await pending
  assert.equal(res.status, 200, res.body.slice(0, 200))
  assert.equal(res.json.displaced.length, 1)
  assert.equal((await row(a.id)).table_id, t3.id, 'nothing written')
})
