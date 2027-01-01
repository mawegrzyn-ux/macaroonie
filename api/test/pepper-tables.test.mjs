// Pepper at the table (1 Jan 2027, no migration; docs/claude/outstanding/pepper.md
// 860): which tables are free, a table of your choice, a walk-in, a longer stay, a
// booking moved to another table, and a booking at a venue that takes deposits. Run
// through the tools as a chat runs them, with no model.
//
// Clock rule: the venue is made here, open every day, 60 minute bookings, tables T1
// and T2 (2 to 4) and T3 (4 to 8), T1 + T2 joined (5 to 8). Bookings are on day+3;
// the walk-ins are now, at whatever hour this runs.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, getApp, closeApp, sql } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { makeContext } from '../src/ai/context.js'
import { audienceTools, parseInput } from '../src/ai/tools/index.js'
import { notificationQueue } from '../src/jobs/queues.js'
import { addDays, localDateTime, zonedInstant } from '../../shared/localInfo.js'
import { walkInNow } from '../../shared/bookingTables.js'

const quiet = { info() {}, warn() {}, error() {}, debug() {}, child() { return this } }
const TZ = 'Europe/London'
let ids, owner, app, V, T1, T2, T3, T12, day
const tool = name => audienceTools('staff').find(t => t.name === name)
const ctxOf = (sub = A.owner) => makeContext({
  app, channel: 'staff_chat', tenantId: ids.a, log: quiet, auth: { authorization: 'Bearer test:' + sub },
  principal: { sub, email: sub + '@test.local' }, actor: sub + '@test.local',
})
const run = (name, input = {}, sub) => tool(name).run(ctxOf(sub), parseInput(tool(name), input))
const card = (name, input = {}, sub) => tool(name).describe(ctxOf(sub), parseInput(tool(name), input))
/** Confirm: what the card pinned goes in with the input, as chat.js stores it. */
const confirm = async (name, input = {}) => {
  const c = await card(name, input)
  return run(name, JSON.parse(JSON.stringify({ ...input, ...c.pin })))
}
const at = (time, d = day) => zonedInstant(d, time, TZ).toISOString()
const hm = i => localDateTime(new Date(i), TZ).time
const row = async id => (await sql`SELECT b.*, t.label, t.is_unallocated FROM bookings b JOIN tables t ON t.id = b.table_id WHERE b.id = ${id}`)[0]
const book = (guest_name, time, table_ids, extra = {}) => ok(owner.post('/api/bookings/admin-override', {
  venue_id: V, date: day, time, covers: 2, table_ids, guest_name, ...extra,
}), guest_name)
const clear = () => sql`DELETE FROM bookings WHERE venue_id = ${V}`
const emails = async id => (await notificationQueue.getJobs(['waiting', 'delayed'])).filter(j => j.data?.bookingId === id && j.data.type === 'modification').length

before(async () => {
  ids = await resetAndSeed()
  app = await getApp()
  owner = as(A.owner, ids.a)
  V = (await ok(owner.post('/api/venues', { name: 'Zql Floor', slug: 'zql-floor', timezone: TZ }), 'venue')).id
  const S = `/api/venues/${V}/schedule`
  for (let dow = 0; dow < 7; dow++) {
    await ok(owner.put(`${S}/template/${dow}`, { is_open: true, slot_interval_mins: 15 }))
    await ok(owner.post(`${S}/template/${dow}/sittings`, { opens_at: '12:00', closes_at: '22:00', name: 'All day', default_max_covers: 40 }))
  }
  const rules = { slot_duration_mins: 60, buffer_after_mins: 0, min_covers: 1, max_covers: 8, book_from_days: 0, book_until_days: 30, cutoff_before_mins: 0, hold_ttl_secs: 300, allow_widget_bookings_after_doors_close: false }
  const r = await owner.patch(`/api/venues/${V}/rules`, rules)
  if (r.status === 404) {
    await ok(owner.post(`/api/venues/${V}/rules`, { ...rules, allow_cross_section_combo: true, allow_non_adjacent_combo: false,
      enable_unconfirmed_flow: false, enable_reconfirmed_status: false, enable_arrived_status: true }))
  } else assert.ok(r.status < 300, r.body)
  const table = (label, min_covers, max_covers, sort_order) => ok(owner.post(`/api/venues/${V}/tables`, { label, min_covers, max_covers, sort_order }))
  T1 = await table('T1', 2, 4, 1); T2 = await table('T2', 2, 4, 2); T3 = await table('T3', 4, 8, 3)
  T12 = await ok(owner.post(`/api/venues/${V}/combinations`, { name: 'Window', min_covers: 5, max_covers: 8, table_ids: [T1.id, T2.id] }), 'joined')
  day = addDays(localDateTime(new Date(), TZ).date, 3)
})
after(closeApp)

test('free_tables: what is free and until when, who has the rest, what fits, what has no table yet', async () => {
  await book('Ann Lee', '19:00', [T1.id], { covers: 4 })
  await book('Ben Ray', '20:30', [T2.id])
  await book('Cat Fox', '19:15', [], { covers: 6 })
  const out = await run('free_tables', { venue_id: V, date: day, time: '19:30', party_size: 4 })
  assert.deepEqual(out.free.map(t => [t.table, t.fits, t.free_until]), [['T2', true, '20:30'], ['T3', true, undefined]])
  assert.deepEqual(out.taken.map(t => [t.table, t.by]), [['T1', 'Ann Lee, 4 people, 19:00 to 20:00']])
  assert.deepEqual(out.no_table_yet, ['Cat Fox, 6 people, 19:15 to 20:15'])
  assert.equal(out.for, '1 h')
  assert.equal(out.joined, undefined, 'T1 is taken, so T1 + T2 is not offered')
  // Two hours: T2 is free at 19:30 and wanted at 20:30.
  const long = await run('free_tables', { venue_id: V, date: day, time: '19:30', minutes: 120 })
  assert.deepEqual(long.free.map(t => t.table), ['T3'])
  assert.deepEqual(long.taken.map(t => [t.table, t.free_until]), [['T1', undefined], ['T2', '20:30']])
  const six = await run('free_tables', { venue_id: V, date: day, time: '17:00', party_size: 6 })
  assert.deepEqual(six.joined, [{ tables: 'T1 + T2', seats: '5 to 8' }])
  assert.deepEqual(six.free.map(t => [t.table, t.fits]), [['T3', true], ['T1', false], ['T2', false]], 'the one that fits first')
  // A guest at the widget's last step has the table too.
  const hold = await ok(owner.post('/api/bookings/holds', { venue_id: V, table_id: T3.id, starts_at: at('17:00'), covers: 4, guest_name: 'TBC' }))
  const held = await run('free_tables', { venue_id: V, date: day, time: '17:00' })
  assert.equal(held.taken.find(t => t.table === 'T3').by, 'a guest booking it online at this moment')
  await ok(owner.delete(`/api/bookings/holds/${hold.id}`))
  await assert.rejects(run('free_tables', { venue_id: V, date: day }), /Give a time/)
  assert.ok((await run('free_tables', { venue_id: V })).free, 'now, when nothing is said')
  await clear()
})

test('free_tables: a closed day says so, and bookings at View is enough', async () => {
  await ok(owner.post(`/api/venues/${V}/schedule/exceptions`, { name: 'Zql shut', date_from: addDays(day, 1), date_to: addDays(day, 1), is_closed: true }), 'closure')
  const out = await run('free_tables', { venue_id: V, date: addDays(day, 1), time: '19:00' }, A.viewer)
  assert.match(out.note, /Closed on/)
  await assert.rejects(run('seat_walk_in', { venue_id: V, party_size: 2 }, A.viewer), /can't|permission|access/i)
})

test('create_booking: a table they name, several joined, none yet, and never one someone has', async () => {
  await book('Ann Lee', '19:00', [T1.id], { covers: 4 })
  const want = { venue_id: V, date: day, time: '19:30', party_size: 2, guest_name: 'Dee Hall' }
  for (const said of ['T2', 'table 2', '2']) {
    const c = await card('create_booking', { ...want, tables: [said] })
    assert.ok(c.lines.includes('Table: T2'), said + ': ' + c.lines.join(' | '))
    assert.equal(c.warnings, undefined)
  }
  await assert.rejects(card('create_booking', { ...want, tables: ['T1'] }), e => {
    assert.match(e.message, /T1 is taken then: Ann Lee, 4 people, 19:00 to 20:00\. Free then for 2 people: T2 \(seats 2 to 4\)/)
    return true
  })
  await assert.rejects(card('create_booking', { ...want, tables: ['T9'] }), /No table called "T9"/)
  await assert.rejects(card('create_booking', { ...want, tables: ['T2'], no_table: true }), /not both/)
  const made = await confirm('create_booking', { ...want, tables: ['table 2'] })
  const b = await row(made.booking_id)
  assert.equal(b.table_id, T2.id); assert.equal(hm(b.starts_at), '19:30'); assert.equal(hm(b.ends_at), '20:30'); assert.equal(b.source, 'staff_chat')
  // By the join's own name, and as T1 + T2; a party it doesn't seat is a warning, not a refusal.
  const join = await card('create_booking', { ...want, time: '15:00', party_size: 9, tables: ['Window'], override_limits: true })
  assert.ok(join.lines.includes('Table: T1 + T2'))
  assert.ok(join.warnings.includes('9 people at T1 + T2, which seats 8'), join.warnings.join(' | '))
  const fresh = await card('create_booking', { ...want, time: '15:00', party_size: 7, tables: ['T2 + T3'] })
  assert.deepEqual(fresh.warnings, ["T2 + T3 isn't one of the venue's combinations: it is added to them"])
  const none = await confirm('create_booking', { ...want, guest_name: 'Eve Nune', no_table: true })
  assert.equal((await row(none.booking_id)).is_unallocated, true)
  assert.match(none.message, /no table yet/)
  // Left to the app, the card still names the table it gets.
  const auto = await card('create_booking', { ...want, time: '16:00' })
  assert.ok(auto.lines.some(l => /^Table: T\d/.test(l)), auto.lines.join(' | '))
  // Taken between the card and Confirm: the route refuses, nothing is booked.
  const late = await owner.post('/api/bookings/admin-override', { venue_id: V, date: day, time: '19:30', covers: 2, table_ids: [T2.id], guest_name: 'Zql Late', only_if_free: true })
  assert.equal(late.status, 409)
  assert.equal((await sql`SELECT 1 FROM bookings WHERE guest_name = 'Zql Late'`).length, 0)
  await clear()
})

test('a venue that takes deposits is booked like any other: no deposit is taken, and the card says what online asks', async () => {
  await ok(owner.post(`/api/venues/${V}/deposit-rules`, { requires_deposit: true, deposit_type: 'per_cover', deposit_amount: 5, currency: 'GBP' }), 'deposits on')
  const want = { venue_id: V, date: day, time: '18:00', party_size: 4, guest_name: 'Flo Dent' }
  const c = await card('create_booking', want)
  assert.ok(c.lines.some(l => /^No deposit is taken: online they would pay £20\.00/.test(l)), c.lines.join(' | '))
  const made = await run('create_booking', want)
  assert.equal(made.status, 'confirmed')
  assert.match(made.message, /No deposit is taken/)
  assert.equal((await sql`SELECT 1 FROM payments WHERE booking_id = ${made.booking_id}`).length, 0)
  await ok(owner.post(`/api/venues/${V}/deposit-rules`, { requires_deposit: false, deposit_type: 'per_cover', deposit_amount: 5, currency: 'GBP' }), 'deposits off')
  const off = await card('create_booking', { ...want, time: '20:00' })
  assert.ok(!off.lines.some(l => /deposit/i.test(l)))
  await clear()
})

test('seat_walk_in: seated now at a table that fits, or the one they name; a table booked later until then', async () => {
  const now = walkInNow(TZ)
  const c = await card('seat_walk_in', { venue_id: V, party_size: 4 })
  assert.equal(c.lines[1], '4 people, walk-in')
  assert.equal(c.lines[2], 'Table: T1')
  const seated = await confirm('seat_walk_in', { venue_id: V, party_size: 4 })
  const b = await row(seated.booking_id)
  assert.equal(b.status, 'seated'); assert.equal(b.source, 'walk_in'); assert.equal(b.guest_name, 'Walk In'); assert.equal(b.table_id, T1.id)
  assert.ok(Math.abs(new Date(b.starts_at) - zonedInstant(now.day, now.time, TZ)) <= 5 * 60_000, 'now')
  assert.equal(new Date(b.ends_at) - new Date(b.starts_at), 60 * 60_000)
  await assert.rejects(card('seat_walk_in', { venue_id: V, party_size: 2, tables: ['T1'] }), /T1 is taken then: Walk In, 4 people.*seated/)
  // T2 is free and booked in 40 minutes.
  const soon = new Date(Math.ceil(Date.now() / 300_000) * 300_000 + 40 * 60_000)
  const s = localDateTime(soon, TZ)
  await ok(owner.post('/api/bookings/admin-override', { venue_id: V, date: s.date, time: s.time, covers: 2, table_ids: [T2.id], guest_name: 'Gus Hill' }))
  await assert.rejects(card('seat_walk_in', { venue_id: V, party_size: 2, tables: ['T2'] }), e => {
    assert.match(e.message, new RegExp('T2 is free now and booked later: Gus Hill, 2 people, ' + s.time))
    assert.match(e.message, new RegExp('Seat them until ' + s.time))
    return true
  })
  const until = await confirm('seat_walk_in', { venue_id: V, party_size: 2, tables: ['T2'], until: s.time, guest_name: 'Hal Ode' })
  const u = await row(until.booking_id)
  assert.equal(u.guest_name, 'Hal Ode'); assert.equal(u.table_id, T2.id)
  assert.equal(new Date(u.ends_at).getTime(), soon.getTime())
  // Two people and only T3 (4 to 8) left: better than turning them away.
  assert.ok((await card('seat_walk_in', { venue_id: V, party_size: 2 })).lines.includes('Table: T3'))
  await confirm('seat_walk_in', { venue_id: V, party_size: 5 })
  await assert.rejects(card('seat_walk_in', { venue_id: V, party_size: 2 }), /No table for 2 people is free.*Who has the ones that fit: T2, Hal Ode/)
  assert.equal((await sql`SELECT count(*)::int AS n FROM ai_actions WHERE tool = 'seat_walk_in' AND ok`)[0].n, 3)
  await clear()
})

test('change_booking_length: until, by minutes, longer by; refused when the table is wanted; Undo', async () => {
  const ann = await book('Ann Lee', '19:00', [T1.id], { guest_email: 'ann@example.com' })
  await book('Ben Ray', '21:00', [T1.id])
  const c = await card('change_booking_length', { booking: ann.id, add_minutes: 30 })
  assert.deepEqual(c.before, ['19:00 to 20:00 (1 h)']); assert.deepEqual(c.after, ['19:00 to 20:30 (1 h 30 min)'])
  assert.ok(c.lines.includes('The guest is not emailed'))
  const out = await confirm('change_booking_length', { booking: ann.id, add_minutes: 30 })
  assert.equal(hm((await row(ann.id)).ends_at), '20:30')
  assert.equal(await emails(ann.id), 0)
  // The card said 20:30: a second press of the same card doesn't add another half hour.
  await assert.rejects(run('change_booking_length', { booking: ann.id, ...JSON.parse(JSON.stringify(c.pin)) }), /already ends at 20:30/)
  await assert.rejects(card('change_booking_length', { booking: ann.id, until: '21:30' }), /T1 is taken then: Ben Ray, 2 people, 21:00 to 22:00\. It can run until 21:00/)
  assert.match((await tool('change_booking_length').inverse(ctxOf(), out._undo)).message, /ends at 20:00 again/)
  assert.equal(hm((await row(ann.id)).ends_at), '20:00')
  await confirm('change_booking_length', { booking: ann.id, minutes: 45, email_guest: true })
  assert.equal(hm((await row(ann.id)).ends_at), '19:45')
  assert.equal(await emails(ann.id), 1)
  await assert.rejects(tool('change_booking_length').inverse(ctxOf(), out._undo), /changed since/)
  await assert.rejects(card('change_booking_length', { booking: ann.id }), /Give one of/)
  await assert.rejects(card('change_booking_length', { booking: ann.id, until: '19:10' }), /less than 15 minutes/)
  // Past midnight is the next day.
  const late = await book('Ida Late', '23:30', [T2.id])
  await confirm('change_booking_length', { booking: late.id, until: '01:00' })
  assert.equal((new Date((await row(late.id)).ends_at) - new Date(late.starts_at)) / 60_000, 90)
  await ok(owner.patch(`/api/bookings/${late.id}/status`, { status: 'cancelled' }))
  await assert.rejects(card('change_booking_length', { booking: late.id, minutes: 60 }), /cancelled/)
  await clear()
})

test('move_to_table: whoever is in the way is named first and only they move; joined tables; no table', async () => {
  const ann = await book('Ann Lee', '19:00', [T1.id])
  const ben = await book('Ben Ray', '19:30', [T2.id])
  const input = { booking: ann.id, tables: ['T2'] }
  const c = await card('move_to_table', input)
  assert.equal(c.title, 'Move them to T2?')
  assert.deepEqual([c.before, c.after], [['T1'], ['T2']])
  assert.ok(c.lines.includes('Moves too: Ben Ray (2), T2 to T1'), c.lines.join(' | '))
  // Someone else is in the way by the time it is confirmed: nothing moves.
  await sql`UPDATE bookings SET table_id = ${T3.id} WHERE id = ${ben.id}`
  await assert.rejects(run('move_to_table', { ...input, ...c.pin }), /changed since this card was made/)
  assert.equal((await row(ann.id)).table_id, T1.id)
  await sql`UPDATE bookings SET table_id = ${T2.id} WHERE id = ${ben.id}`
  const out = await run('move_to_table', { ...input, ...c.pin })
  assert.deepEqual(out.also_moved, ['Ben Ray: T2 to T1'])
  assert.equal((await row(ann.id)).table_id, T2.id); assert.equal((await row(ben.id)).table_id, T1.id)
  await assert.rejects(card('move_to_table', input), /at T2 already/)
  // A party already seated stays.
  await ok(owner.patch(`/api/bookings/${ben.id}/status`, { status: 'seated' }))
  await assert.rejects(card('move_to_table', { booking: ann.id, tables: ['T1'] }), /"Ben Ray".*is seated.*Free then for 2 people/)
  const alone = await card('move_to_table', { booking: ann.id, tables: ['T3'] })
  assert.ok(alone.lines.includes('No one else moves'))
  assert.deepEqual(alone.warnings, ['2 people at T3 (seats 4 to 8)'])
  // Joined: each has to be free.
  await assert.rejects(card('move_to_table', { booking: ann.id, tables: ['T1', 'T2'] }), /T1 is taken then: Ben Ray/)
  const two = await confirm('move_to_table', { booking: ann.id, tables: ['T2', 'T3'] })
  assert.ok((await row(ann.id)).combination_id, two.message)
  const off = await confirm('move_to_table', { booking: ann.id, no_table: true })
  assert.equal(off.table, 'No table yet')
  assert.equal((await row(ann.id)).is_unallocated, true)
  await assert.rejects(card('move_to_table', { booking: ann.id, no_table: true }), /no table already/)
  // And from no table to one.
  assert.deepEqual((await card('move_to_table', { booking: ann.id, tables: ['T2'] })).before, ['No table yet'])
  await clear()
})

test('change_booking: the card names the table it gets, and the guest need not be emailed', async () => {
  const ann = await book('Ann Lee', '19:00', [T1.id], { guest_email: 'ann@example.com' })
  await book('Ben Ray', '20:00', [T1.id])
  const stays = await card('change_booking', { booking: ann.id, time: '18:30' })
  assert.ok(stays.lines.includes('Table: T1') && stays.lines.includes('The guest is emailed the new details'), stays.lines.join(' | '))
  const moves = await card('change_booking', { booking: ann.id, time: '20:00', email_guest: false })
  assert.ok(moves.lines.includes('Table: T1 to T2') && moves.lines.includes('The guest is not emailed'), moves.lines.join(' | '))
  const before = await emails(ann.id)
  await run('change_booking', { booking: ann.id, time: '20:00', email_guest: false })
  assert.equal((await row(ann.id)).table_id, T2.id)
  assert.equal(await emails(ann.id), before, 'no email')
  await run('change_booking', { booking: ann.id, time: '18:30' })
  assert.equal(await emails(ann.id), before + 1)
  await clear()
})

test('add_booking_note: to the staff notes, or to the guest\'s own, after what is there', async () => {
  const ann = await book('Ann Lee', '19:00', [T1.id], { guest_notes: 'Window please' })
  const c = await card('add_booking_note', { booking: ann.id, note: 'One of them can\'t have nuts', guests_notes: true })
  assert.ok(c.lines.includes('Already there: Window please'), c.lines.join(' | '))
  await run('add_booking_note', { booking: ann.id, note: 'One of them can\'t have nuts', guests_notes: true })
  await run('add_booking_note', { booking: ann.id, note: 'Called twice' })
  const b = await row(ann.id)
  assert.equal(b.guest_notes, 'Window please\nOne of them can\'t have nuts'); assert.equal(b.operator_notes, 'Called twice')
  await assert.rejects(card('add_booking_note', { booking: ann.id, note: 'x'.repeat(500), guests_notes: true }).then(async () => {
    await run('add_booking_note', { booking: ann.id, note: 'x'.repeat(500), guests_notes: true })
    return card('add_booking_note', { booking: ann.id, note: 'x'.repeat(500), guests_notes: true })
  }), /over 1000 characters/)
  await clear()
})

test('day_overview: when each ends, and two parties on one table', async () => {
  await book('Ann Lee', '19:00', [T1.id])
  let out = await run('day_overview', { venue_id: V, date: day })
  assert.equal(out.list[0].ends, '20:00'); assert.equal(out.double_booked, undefined)
  await book('Ben Ray', '19:30', [T1.id, T2.id])
  await book('Cat Fox', '19:30', []); await book('Dee Hall', '19:30', [])
  out = await run('day_overview', { venue_id: V, date: day })
  assert.deepEqual(out.double_booked, ['Ann Lee (19:00 to 20:00, T1) and Ben Ray (19:30 to 20:30, Window)'])
  await clear()
})
