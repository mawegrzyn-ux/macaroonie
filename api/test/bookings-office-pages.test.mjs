// The office's Service pages, redrawn (Counter steps 4 and 5; outstanding 741
// to 747). The rules behind the pages are plain modules beside them; the server
// cases are what the pages read.
//   1  the Booking hours page's words (scheduleWords.js)
//   2  a day's list: choices, who is late, finding someone, the sentence, the sittings (dayList.js)
//   3  what a booking says about itself (bookingText.js) and the status that comes next (statuses.js)
//   4  New booking: a time once when sittings overlap (staffGrid.js), a walk-in is now (venueTime.js)
//   5  a list of customers pasted as CSV (customerCsv.js)
//   6  745: why a day is closed, the bookings still on a closure, and the push to open pages
//   7  747: a guest who books by phone is a customer, once, and is found however the number is typed
//   8  a customer's visits, in the list
//   9  740: a big party moved to a small table finds the join, also when its tables have no section
//   10 a phone guest stays one customer: an email added later, a mistyped number put right, a made-up number
//   11 a day comes whole, a copied day keeps its names, and a booking can be left with no table
//
// Clock rule: the pure rules take their "now"; server days are counted from the
// venue's today when the file starts.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import WebSocket from 'ws'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import * as words from '../../admin/src/components/bookings/scheduleWords.js'
import * as day from '../../admin/src/components/bookings/dayList.js'
import { allergyIn, guestsText, movedLine, movedPlace, placeText } from '../../admin/src/components/bookings/bookingText.js'
import { nextStatus, STATUS_ACTIONS } from '../../admin/src/components/bookings/statuses.js'
import { staffTimes } from '../../admin/src/components/bookings/staffGrid.js'
import { nextQuarter } from '../../admin/src/components/bookings/venueTime.js'
import { walkInNow } from '../../shared/bookingTables.js'
import { parseCustomers } from '../../admin/src/components/bookings/customerCsv.js'

const { attachWss } = await import('../src/config/ws.js')
const { zonedInstant, localDateTime } = await import('../../shared/localInfo.js')

const TZ = 'Europe/London'
const at = (d, t) => zonedInstant(d, t, TZ).toISOString()
const plus = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }
const dowOf = d => new Date(d + 'T12:00:00Z').getUTCDay()
const waitFor = async (fn, what) => {
  for (let i = 0; i < 80; i++) { const v = await fn(); if (v) return v; await new Promise(r => setTimeout(r, 50)) }
  assert.fail('waited for ' + what)
}

let ids, owner, viewer, V, S, T1, T2, today

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  viewer = as(A.viewer, ids.a)
  V = await ok(owner.post('/api/venues', { name: 'Zop Office pages', slug: 'zop-office-pages', timezone: TZ }), 'venue')
  S = `/api/venues/${V.id}/schedule`
  T1 = await ok(owner.post(`/api/venues/${V.id}/tables`, { label: 'Zop1', min_covers: 1, max_covers: 4 }), 'table')
  T2 = await ok(owner.post(`/api/venues/${V.id}/tables`, { label: 'Zop2', min_covers: 1, max_covers: 4 }), 'table')
  today = localDateTime(new Date(), TZ).date
})
after(closeApp)

const book = (date, time, name, extra = {}) => ok(owner.post('/api/bookings/admin-override', {
  venue_id: V.id, date, time, covers: 2, table_ids: [T1.id], guest_name: name, guest_email: null, ...extra,
}), 'booking ' + name)

test('1: Booking hours says when guests can book, what is closed and who is still booked', () => {
  const week = open => [0, 1, 2, 3, 4, 5, 6].map(d => ({ day_of_week: d, is_open: open.includes(d), sittings: open.includes(d) ? [{ opens_at: '12:00:00', closes_at: '21:00:00' }] : [] }))
  assert.equal(words.hoursSentence(week([0, 1, 2, 3, 4, 5, 6]), [], '2026-12-23'), 'Takes bookings every day.')
  assert.match(words.hoursSentence(week([0, 2, 3, 4, 5, 6]), [], '2026-12-23'), /^No bookings on Mondays\./)
  assert.match(words.hoursSentence(week([3, 4, 5, 6]), [], '2026-12-23'), /^No bookings on Mondays, Tuesdays and Sundays\./)
  assert.match(words.hoursSentence(week([]), [], '2026-12-23'), /^Guests can't book yet/)
  // A day switched on with no sitting takes nothing.
  assert.equal(words.takesBookings({ is_open: true, sittings: [] }), false)
  const list = [{ id: 1, date_from: '2026-12-25', date_to: '2026-12-26' }, { id: 2, date_from: '2026-08-01', date_to: '2026-08-31' }, { id: 3, date_from: '2026-12-20', date_to: '2026-12-23' }]
  assert.deepEqual([words.byDate(list, '2026-12-23').ahead.map(e => e.id), words.byDate(list, '2026-12-23').over.map(e => e.id)], [[3, 1], [2]], 'its last day is not over')
  assert.equal(words.datesText('2026-12-25', '2026-12-26', '2026-12-23'), 'Fri 25 Dec to Sat 26 Dec')
  assert.equal(words.datesText('2027-01-01', '2027-01-01', '2026-12-23'), 'Fri 1 Jan 2027')
  assert.equal(words.takenText(null), null)
  assert.match(words.takenText({ bookings: 1, guests: 2 }), /^1 booking is still on these dates \(2 guests\)\. Closing a day/)
  assert.match(words.takenText({ bookings: 3, guests: 1 }), /^3 bookings are still on these dates \(1 guest\)\. /)
  assert.equal(words.closedDayText(null, '2026-12-25'), null)
  assert.equal(words.closedDayText({ by: 'exception', name: 'Christmas' }, '2026-12-25'), "Closed: Christmas. Guests can't book this day.")
  assert.match(words.closedDayText({ by: 'week' }, '2026-12-28'), /on Mondays/)
  assert.equal(words.sittingProblem({ opens_at: '18:00', closes_at: '18:00' }), 'The last time must be after the first.')
  assert.deepEqual(words.sittingBody(words.sittingForm({ name: 'Dinner', opens_at: '17:30:00', closes_at: '21:30:00', default_max_covers: 0, doors_close_time: null })),
    { name: 'Dinner', opens_at: '17:30', closes_at: '21:30', default_max_covers: 0, doors_close_time: null }, 'a limit of none is kept as none')
})

test('2: a day\'s list: what each choice shows, who is late, and finding someone', () => {
  const b = (id, time, status, covers = 2, extra = {}) => ({ id, status, covers, guest_name: 'Guest ' + id, starts_at: at('2026-12-23', time), ends_at: at('2026-12-23', String(Number(time.slice(0, 2)) + 2).padStart(2, '0') + time.slice(2)), ...extra })
  const list = [b('a', '18:00', 'confirmed', 4), b('b', '12:30', 'seated', 3), b('c', '19:00', 'cancelled', 9), b('d', '12:00', 'checked_out'), b('e', '20:00', 'unconfirmed')]
  assert.deepEqual(day.choices(list).map(c => c.label), ['Expected and here 3', 'Not confirmed 1', 'Left 1', 'Cancelled or no show 1', 'All 5'])
  assert.deepEqual(day.choices([list[0]]).map(c => c.label), ['Expected and here 1'], 'nothing else to choose')
  assert.deepEqual(day.choices([list[0]], 'not').map(c => c.value), ['coming', 'not'], 'the one picked stays while it empties')
  const now = t => Date.parse(at('2026-12-23', t))
  assert.equal(day.minutesLate(list[0], now('18:09')), null)
  assert.equal(day.minutesLate(list[0], now('18:10')), 10)
  assert.equal(day.minutesLate(list[0], now('20:00')), null, 'its time is over')
  assert.equal(day.minutesLate(list[1], now('13:30')), null, 'already here')
  assert.equal(day.daySentence(list, { today: true, now: now('18:20') }), '4 bookings, 11 guests. 1 is here now. 1 is late. 1 not confirmed.')
  assert.equal(day.daySentence([], {}), 'No bookings yet.')
  assert.equal(day.daySentence([list[2]], { past: true }), 'No bookings that day.')
  const g = { guest_name: 'Ana Pérez', guest_phone: '+44 7700 900111', guest_email: 'ana@x.co', reference: 'CA7C18FA' }
  for (const q of ['', 'ana', 'PÉREZ', '07700 900 111', '900111', 'x.co', '#ca7c', 'CA7C18FA']) assert.ok(day.matches(g, q), q)
  for (const q of ['bob', '07700 900112', '#c', 'zz7c18']) assert.ok(!day.matches(g, q), q)
})

test('2: the rows go under the shortest sitting that holds them, and one heading alone has no name', () => {
  const b = (id, time, status = 'confirmed') => ({ id, status, covers: 2, guest_name: id, starts_at: at('2026-07-01', time), ends_at: at('2026-07-01', '23:00') })
  const sittings = [{ name: 'All day', opens_at: '11:00:00', closes_at: '22:00:00' }, { name: 'Dinner', opens_at: '17:30:00', closes_at: '21:30:00' }]
  const out = day.bySitting([b('x', '19:00'), b('y', '12:00'), b('z', '23:30'), b('w', '19:00', 'cancelled')], sittings, TZ)
  assert.deepEqual(out.map(g => [g.name, g.rows.map(r => r.id), g.guests]), [['All day', ['y'], 2], ['Dinner', ['w', 'x'], 2], ['Other times', ['z'], 2]])
  assert.deepEqual(day.bySitting([b('x', '19:00')], sittings, TZ).map(g => g.name), [null])
  assert.deepEqual(day.bySitting([], sittings, TZ), [])
})

test('3: a booking in words, and the status that comes next', () => {
  const tables = [{ id: '1', label: '4' }, { id: '2', label: '5' }, { id: 'u', label: 'Unallocated', is_unallocated: true }]
  assert.equal(guestsText(1) + ' ' + guestsText(2), '1 guest 2 guests')
  assert.equal(placeText({ table_id: '1', table_label: '4' }, tables), 'Table 4')
  assert.equal(placeText({ table_id: '1', member_table_ids: ['1', '2'], combination_name: 'Window' }, tables), 'Tables 4 + 5')
  assert.equal(placeText({ table_id: '1', table_label: 'Table 9' }), 'Table 9', 'not Table Table 9')
  assert.equal(placeText({ table_id: 'u', table_is_unallocated: true }, tables), 'No table yet')
  assert.equal(movedPlace({ id: 'b', table_id: '2' }, tables), '5')
  assert.equal(movedLine({ id: 'b', guest_name: 'Ann', table_id: '2' }, tables), 'Moved: Ann to 5')
  assert.equal(movedLine({ id: 'b', guest_name: 'Ann', table_id: 'u' }, tables), 'Ann has no table now: give them one')
  assert.ok(allergyIn({ guest_notes: 'Nut allergy' }))
  assert.ok(!allergyIn({ guest_notes: 'Birthday' }))
  const rules = { enable_arrived_status: true }
  assert.deepEqual(['unconfirmed', 'confirmed', 'reconfirmed', 'arrived', 'seated', 'checked_out', 'cancelled', 'no_show', 'pending_payment'].map(s => nextStatus(rules, s)),
    ['confirmed', 'arrived', 'arrived', 'seated', 'checked_out', null, null, null, null])
  assert.equal(nextStatus({ enable_arrived_status: false }, 'confirmed'), 'seated', 'a venue that skips Arrived')
  assert.equal(nextStatus(rules, 'confirmed', false), null, 'nobody arrives before the day')
  assert.equal(nextStatus(rules, 'unconfirmed', false), 'confirmed')
  for (const s of ['confirmed', 'arrived', 'seated', 'checked_out']) assert.ok(STATUS_ACTIONS[s], s)
})

test('4: a time two sittings share is offered once, as the easiest of them; a walk-in is now', () => {
  const row = (t, x) => ({ slot_time: at('2026-12-24', t), ...x })
  const g = staffTimes([row('19:00', { limits: [{ text: 'over' }], table_id: 'a' }), row('18:00', { moves: {} }), row('19:00', { limits: [], table_id: 'b' }), row('18:00', { combination_id: 'c' }), row('20:00', { reason: 'full' })],
    { date: '2026-12-24', today: '2026-12-23' })
  assert.deepEqual(g.shown.map(s => s.slot_time), [at('2026-12-24', '18:00'), at('2026-12-24', '19:00'), at('2026-12-24', '20:00')])
  assert.deepEqual([g.free.map(s => s.table_id ?? s.combination_id), g.past.length, g.movable.length], [['c', 'b'], 0, 0])
  const now = zonedInstant('2026-07-01', '18:43', TZ)
  assert.deepEqual(walkInNow(TZ, now), { day: '2026-07-01', time: '18:40' })
  assert.deepEqual(walkInNow(TZ, zonedInstant('2026-07-02', '00:02', TZ)), { day: '2026-07-02', time: '00:00' }, 'the day and the time from one moment')
  assert.equal(nextQuarter(TZ, now), '18:45')
  assert.equal(nextQuarter(TZ, zonedInstant('2026-07-01', '23:50', TZ)), '')
})

test('5: a pasted list of customers', () => {
  assert.deepEqual(parseCustomers('name,email,phone,notes,visits\nJane Doe,jane@x.co,07700900123,"Window, please",3\n\n,nobody@x.co,,,'), [
    { name: 'Jane Doe', email: 'jane@x.co', phone: '07700900123', notes: 'Window, please', visit_count: 3 },
  ], 'a line with no name is left out')
  assert.deepEqual(parseCustomers('Name,Phone,Email\nJo,0770,jo@x.co').map(r => [r.email, r.phone]), [['jo@x.co', '0770']], 'phone before email')
  assert.deepEqual(parseCustomers('Ann,ann@x.co,0770').map(r => [r.name, r.visit_count]), [['Ann', 0]], 'no heading')
  assert.deepEqual(parseCustomers('name,email,phone,notes,visits,Birthday\nAnn,ann@x.co,0770,vip,2,1 May')[0].custom, { Birthday: '1 May' })
  assert.deepEqual(parseCustomers('Name,Mobile,E-mail address\nJo,07700 900123,jo@x.co\nBo,,bo@x.co').map(r => [r.email, r.phone]), [['jo@x.co', '07700 900123'], ['bo@x.co', null]], 'whatever the headings say')
  assert.deepEqual(parseCustomers('Cy,cy at x.co,0770\nDi,di@,0771,vip').map(r => [r.email, r.phone, r.notes]), [[null, '0770', 'cy at x.co'], [null, '0771', 'vip. di@']], 'an address that is none is kept in the note')
  assert.deepEqual(parseCustomers(''), [])
})

test('6: 745: a closed day says why, a closure says who is still booked, and open pages hear of it', async () => {
  const server = http.createServer()
  const wss = attachWss(server)
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const got = []
  const ws = new WebSocket(`ws://127.0.0.1:${server.address().port}/ws?token=test:${A.owner}&venue=${V.id}`)
  ws.on('message', m => got.push(JSON.parse(String(m))))
  try {
    await waitFor(() => got.some(m => m.type === 'connected'), 'the socket')
    const D = plus(today, 10)
    const hours = async d => ok(owner.get(`${S}/sittings-for-date?date=${d}`), 'hours ' + d)
    assert.deepEqual(await hours(D), { sittings: [], closed: { by: 'week' } }, 'a venue with no hours yet')
    const t = await ok(owner.put(`${S}/template/${dowOf(D)}`, { is_open: true, slot_interval_mins: 15 }), 'open the day')
    assert.deepEqual((await hours(D)).closed, { by: 'week' }, 'open with no sitting takes nothing')
    await ok(owner.post(`${S}/template/${dowOf(D)}/sittings`, { opens_at: '12:00', closes_at: '21:00' }), 'sitting')
    assert.ok(t)
    const open = await hours(D)
    assert.deepEqual([open.sittings.length, open.closed], [1, null])
    await waitFor(() => got.some(m => m.type === 'booking.hours' && m.data.venue_id === V.id), 'the push')

    await book(D, '19:00', 'Zop Still booked', { covers: 3 })
    const gone = await book(D, '13:00', 'Zop Cancelled')
    await ok(owner.patch(`/api/bookings/${gone.id}/status`, { status: 'cancelled' }), 'cancel')
    const before = got.filter(m => m.type === 'booking.hours').length
    await ok(owner.post(`${S}/exceptions`, { name: 'Zop Party', date_from: D, date_to: plus(D, 1), is_closed: true }), 'closure')
    await waitFor(() => got.filter(m => m.type === 'booking.hours').length > before, 'the push for the closure')
    assert.deepEqual(await hours(D), { sittings: [], closed: { by: 'exception', name: 'Zop Party' } })
    const [x] = await ok(owner.get(`${S}/exceptions`), 'exceptions')
    assert.deepEqual(x.taken, { bookings: 1, guests: 3, first_day: D, days: [{ day: D, bookings: 1 }] }, 'the cancelled one is not counted')
    // Reading tells nobody, and a refusal neither.
    const n = got.filter(m => m.type === 'booking.hours').length
    await hours(D)
    assert.equal((await viewer.post(`${S}/exceptions`, { name: 'No', date_from: D, date_to: D, is_closed: true })).status, 403)
    await new Promise(r => setTimeout(r, 300))
    assert.equal(got.filter(m => m.type === 'booking.hours').length, n)
    // Someone whose role can't see bookings isn't told how many there are.
    const [role] = await sql`INSERT INTO tenant_roles (tenant_id, key, label, permissions, is_builtin)
      VALUES (${ids.a}, 'zop_hours', 'Zop hours only', ${sql.json({ schedule: 'view' })}, false) RETURNING id`
    await sql`UPDATE users SET custom_role_id = ${role.id} WHERE auth0_user_id = ${A.viewer} AND tenant_id = ${ids.a}`
    try {
      assert.equal((await ok(viewer.get(`${S}/exceptions`), 'exceptions for a role with no bookings'))[0].taken, null)
    } finally {
      await sql`UPDATE users SET custom_role_id = NULL WHERE auth0_user_id = ${A.viewer} AND tenant_id = ${ids.a}`
    }
  } finally {
    ws.close(); wss.close(); await new Promise(r => server.close(r))
  }
})

test('7: 747: a guest who books by phone is a customer, once, and is found however the number is typed', async () => {
  const D = plus(today, 20)
  const customerOf = async b => (await sql`SELECT customer_id FROM bookings WHERE id = ${b.id}`)[0].customer_id
  // Two bookings taken at the same moment make one customer.
  const [one, two] = await Promise.all([
    book(D, '12:00', 'Zop Vera', { guest_phone: '0770 090 0541' }), book(D, '15:00', 'Zop Vera', { guest_phone: '+44 7700 900541', table_ids: [T2.id] }),
  ])
  const id = await waitFor(() => customerOf(one), 'the customer')
  assert.equal(await waitFor(() => customerOf(two), 'the same customer'), id)
  const [c] = await sql`SELECT name, email FROM customers WHERE id = ${id}`
  assert.deepEqual([c.name, c.email], ['Zop Vera', null])
  // Her name is what the first booking said; another caller on the same phone doesn't change it.
  const son = await book(D, '18:00', 'Zop Vera junior', { guest_phone: '07700900541' })
  assert.equal(await waitFor(() => customerOf(son), 'linked'), id)
  assert.equal((await sql`SELECT name FROM customers WHERE id = ${id}`)[0].name, 'Zop Vera')
  // Found by any spacing, in the list and in the booking window's search.
  for (const q of ['07700 900541', '0770 090 0541', '+44 7700 900 541', '900541']) {
    const list = await ok(owner.get(`/api/customers?q=${encodeURIComponent(q)}&offset=0`), q)
    assert.deepEqual(list.rows.map(r => r.id), [id], q)
    assert.equal((await ok(owner.get(`/api/customers?q=${encodeURIComponent(q)}&limit=4`), q))[0].id, id, q)
  }
  assert.deepEqual((await ok(owner.get('/api/customers?q=07700%20900549&offset=0'), 'another number')).rows, [])
  // No customer for a walk-in with no name, a number too short to be one, or no number.
  const count = async () => (await sql`SELECT count(*)::int AS n FROM customers WHERE tenant_id = ${ids.a}`)[0].n
  const n = await count()
  await book(D, '20:00', undefined, { walk_in: true, guest_phone: '07700 900542', status: 'seated' })
  await book(D, '12:00', 'Zop Short', { guest_phone: '900', table_ids: [T2.id] })
  await book(D, '18:00', 'Zop None', { table_ids: [T2.id] })
  await new Promise(r => setTimeout(r, 500))
  assert.equal(await count(), n)
  // And erasing them reaches the bookings a phone guest made.
  await ok(owner.post(`/api/customers/${id}/anonymise`, {}), 'forget')
  const left = await sql`SELECT guest_name, guest_phone FROM bookings WHERE customer_id = ${id}`
  assert.deepEqual([left.length, new Set(left.map(b => b.guest_name + '|' + b.guest_phone))], [3, new Set(['Anonymised|null'])])
})

test('8: a customer\'s visits are the bookings they came to, and the ones before Macaroonie', async () => {
  const c = await ok(owner.post('/api/customers', { name: 'Zop Regular', email: 'zop.regular@x.co', visit_count: 5 }), 'customer')
  const past = plus(today, -3)
  const mk = async (date, status) => {
    const b = await book(date, '12:00', 'Zop Regular', { guest_email: 'zop.regular@x.co', status, table_ids: [T2.id] })
    await waitFor(async () => (await sql`SELECT customer_id FROM bookings WHERE id = ${b.id}`)[0].customer_id === c.id, 'linked')
  }
  await mk(past, 'checked_out'); await mk(plus(past, -1), 'no_show'); await mk(plus(past, -2), 'cancelled'); await mk(plus(today, 30), 'confirmed')
  const row = (await ok(owner.get('/api/customers?q=Zop%20Regular&offset=0&sort=visits&dir=desc'), 'list')).rows[0]
  assert.deepEqual([row.visits, row.visit_count], [6, 5])
  const one = await ok(owner.get('/api/customers/' + c.id), 'detail')
  assert.deepEqual([one.bookings.length, one.bookings[0].venue_timezone], [4, TZ])
})

test('9: 740: a big party moved to a small table takes its join, with or without sections', async () => {
  const D = plus(today, 25)
  const mk = (label, extra = {}) => ok(owner.post(`/api/venues/${V.id}/tables`, { label, min_covers: 1, max_covers: 4, ...extra }), label)
  const big = await mk('Zop Big', { max_covers: 8 })
  const move = async (from, to) => owner.patch(`/api/bookings/${from.id}/relocate`, { target_table_id: to.id, starts_at: from.starts_at })
  // No section on either table.
  const [a, b] = [await mk('ZopA'), await mk('ZopB')]
  const join = await ok(owner.post(`/api/venues/${V.id}/combinations`, { name: 'ZopA + ZopB', min_covers: 5, max_covers: 8, table_ids: [a.id, b.id] }), 'join')
  const one = await book(D, '12:00', 'Zop Six', { covers: 6, table_ids: [big.id] })
  const r = await move(one, a)
  assert.equal(r.status, 200, r.body)
  assert.equal(r.json.moved.combination_id, join.id)
  // Two sections, and the rule that keeps them apart: refused, in words that say what to do.
  const [s1, s2] = [await ok(owner.post(`/api/venues/${V.id}/sections`, { name: 'Zop In' })), await ok(owner.post(`/api/venues/${V.id}/sections`, { name: 'Zop Out' }))]
  const [c, d] = [await mk('ZopC', { section_id: s1.id, sort_order: 90 }), await mk('ZopD', { section_id: s2.id, sort_order: 91 })]
  await ok(owner.post(`/api/venues/${V.id}/combinations`, { name: 'ZopC + ZopD', min_covers: 5, max_covers: 8, table_ids: [c.id, d.id] }), 'join across')
  const two = await book(D, '18:00', 'Zop Seven', { covers: 7, table_ids: [big.id] })
  const no = await move(two, c)
  assert.equal(no.status, 422, no.body)
  assert.match(no.json.error, /too small for them.*Tables that join/)
})

test('10: a phone guest stays one customer: an email added, a number put right, a made-up number', async () => {
  const D = plus(today, 28)
  const of = async b => (await sql`SELECT c.id, c.name, c.phone, c.email FROM bookings b JOIN customers c ON c.id = b.customer_id WHERE b.id = ${b.id}`)[0]
  const linked = b => waitFor(() => of(b), 'the customer of ' + b.guest_name)
  const guest = (b, patch) => ok(owner.patch(`/api/bookings/${b.id}/guest`, patch), 'guest details')
  const having = async key => (await sql`SELECT id FROM customers WHERE tenant_id = ${ids.a} AND right(regexp_replace(coalesce(phone, ''), '\\D', '', 'g'), 10) = ${key}`).map(c => c.id)
  let hour = 11
  const take = (name, extra) => { hour += 2; return book(D, hour + ':00', name, extra) }

  // An email given later goes to the customer they already are, on this booking and on the next one.
  const one = await take('Zop Mail', { guest_phone: '07700 900551' })
  const id = (await linked(one)).id
  await guest(one, { guest_email: 'zop.mail@x.co' })
  assert.deepEqual([(await of(one)).id, (await of(one)).email], [id, 'zop.mail@x.co'])
  assert.deepEqual(await having('7700900551'), [id])
  const ann = await take('Zop Ann', { guest_phone: '07700 900552' })
  const annId = (await linked(ann)).id
  const again = await take('Zop Ann', { guest_phone: '07700900552', guest_email: 'zop.ann@x.co' })
  assert.equal((await linked(again)).id, annId, 'the same name and number')
  // Someone else on the same phone is not her: two customers, and each is found by name.
  const son = await take('Zop Ben', { guest_phone: '07700900552', guest_email: 'zop.ben@x.co', table_ids: [T2.id] })
  assert.notEqual((await linked(son)).id, annId)
  hour = 12
  const next = await take('zop ann', { guest_phone: '07700900552', table_ids: [T2.id] })
  assert.equal((await linked(next)).id, annId)

  // A number typed wrong and put right: the customer it made is given the right one.
  const typo = await take('Zop Typo', { guest_phone: '07700 900561', table_ids: [T2.id] })
  const typoId = (await linked(typo)).id
  await guest(typo, { guest_phone: '07700 900562' })
  assert.deepEqual([(await of(typo)).id, (await of(typo)).phone], [typoId, '07700 900562'])
  assert.deepEqual([await having('7700900561'), await having('7700900562')], [[], [typoId]])
  // It was someone else's number: the booking leaves them, and they keep theirs.
  const real = await ok(owner.post('/api/customers', { name: 'Zop Real', phone: '07700 900563' }), 'someone else')
  hour = 13
  const mixed = await take('Zop Mixed', { guest_phone: '07700900563', table_ids: [T2.id] })
  assert.equal((await linked(mixed)).id, real.id)
  await guest(mixed, { guest_phone: '07700 900564' })
  assert.notEqual((await of(mixed)).id, real.id)
  assert.deepEqual(await having('7700900563'), [real.id])
  // Its number taken off, the booking stays with them.
  const was = (await of(mixed)).id
  await guest(mixed, { guest_phone: null })
  assert.equal((await of(mixed)).id, was)

  // Noughts typed to get past the box are nobody's number.
  const E = plus(today, 29)
  const nought = [await book(E, '12:00', 'Zop Nought', { guest_phone: '00000000000' }), await book(E, '15:00', 'Zop Nil', { guest_phone: '0000000000' })]
  await new Promise(r => setTimeout(r, 400))
  for (const b of nought) assert.equal(await of(b), undefined)
})

test('11: a day comes whole, a copied day keeps its names, and a booking can be left with no table', async () => {
  const D = plus(today, 40)
  const rows = Array.from({ length: 120 }, (_, i) => ({
    venue_id: V.id, tenant_id: ids.a, table_id: T1.id, starts_at: new Date(Date.parse(D + 'T09:00:00Z') + i * 60_000), ends_at: new Date(Date.parse(D + 'T09:00:30Z') + i * 60_000),
    covers: 2, guest_name: 'Zop ' + i, status: 'confirmed',
  }))
  await sql`INSERT INTO bookings ${sql(rows)}`
  const list = q => ok(owner.get('/api/bookings?' + q), 'the list')
  assert.equal((await list(`venue_id=${V.id}&date=${D}`)).length, 120)
  assert.equal((await list(`venue_id=${V.id}&date=${D}&limit=50`)).length, 50, 'as many as asked for')
  assert.equal((await list(`venue_id=${V.id}`)).length, 100, 'wider than a day, by the hundred')

  // Two weekdays test 6 didn't open (it opens the one of today + 10).
  const [from, to] = [dowOf(plus(today, 11)), dowOf(plus(today, 12))]
  await ok(owner.put(`${S}/template/${from}`, { is_open: true, slot_interval_mins: 15 }), 'open')
  await ok(owner.post(`${S}/template/${from}/sittings`, { opens_at: '12:00', closes_at: '14:00', name: 'Zop Lunch' }), 'sitting')
  await ok(owner.post(`${S}/copy-day`, { source_dow: from, target_dow: to }), 'copy')
  const week = await ok(owner.get(S), 'the week')
  assert.deepEqual(week.find(t => t.day_of_week === to).sittings.map(x => x.name), ['Zop Lunch'])

  // The venue has never had a booking without a table: its row is made.
  const b = await book(plus(today, 41), '12:00', 'Zop Later')
  await ok(owner.patch(`/api/bookings/${b.id}/tables`, { table_ids: [] }), 'no table yet')
  const now = await ok(owner.get('/api/bookings/' + b.id), 'the booking')
  assert.equal(now.table_is_unallocated, true)
  assert.equal((await owner.patch(`/api/bookings/${b.id}/tables`, {})).status, 400, 'nothing said is still refused')
})
