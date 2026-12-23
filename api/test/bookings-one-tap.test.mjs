// The office's one-tap faults in bookings (outstanding 742, 743 and 746):
// three controls did damage at one tap, and each now asks first. The rules
// (when to ask, in what words) are pure modules beside the screens; the
// server cases show that what the questions say is what the server does.
//   1  742: Walk In asks unless the time picked is now (walkInAsk.js)
//   2  742: the server seats a walk-in at any time, so only the screen can ask
//   3  743: only Cancelled asks, in words that follow the booking (statuses.js)
//   4  743: cancelling emails the guest (or nobody, with no email), frees the
//      table, stops an open deposit link and refunds nothing; No show and
//      Checked out email nobody
//   5  746: a day switched off asks, a day switched on doesn't (scheduleAsk.js)
//   6  746: a day switched off has no times for guests on that day of the week
//      but in an exception with its own; bookings made stay; an exception's
//      day switched off does not go back to the weekly times
//
// Clock rule: days are worked out from the venue's today when the file starts,
// and the pure rules take their "now" as an argument. Email goes to a stand-in
// SendGrid.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { walkInAsk, WALK_IN_NOW_MINS } from '../../admin/src/components/bookings/walkInAsk.js'
import { statusAsk, statusChoices, SELECTABLE_STATUSES } from '../../admin/src/components/bookings/statuses.js'
import { dayOffAsk, exceptionDayAsk, keepsDayOpen } from '../../admin/src/components/bookings/scheduleAsk.js'

const { processEmailJob } = await import('../src/jobs/emailWorker.js')
const { notificationQueue } = await import('../src/jobs/queues.js')
const { zonedInstant, localDateTime } = await import('../../shared/localInfo.js')

const TZ = 'Europe/London'
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
let ids, owner, guest, V, T1, T2, T3, D1, D2, dow
const sent = []
const realFetch = globalThis.fetch

const at = (day, hhmm) => zonedInstant(day, hhmm, TZ).toISOString()
const addDays = (day, n) => {
  const d = new Date(day + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const waitFor = async (fn, what) => {
  for (let i = 0; i < 60; i++) { const v = await fn(); if (v) return v; await new Promise(r => setTimeout(r, 50)) }
  assert.fail('waited for ' + what)
}
const jobsFor = async (bookingId, type) => (await notificationQueue.getJobs(['waiting', 'delayed', 'active', 'completed', 'failed']))
  .filter(j => j.data?.bookingId === bookingId && j.data.type === type)
const logOf = (id, type) => sql`SELECT status, recipient, subject FROM email_log WHERE booking_id = ${id} AND template_type = ${type} ORDER BY created_at`
const job = (id, type) => processEmailJob({ data: { bookingId: id, tenantId: ids.a, venueId: V.id, type }, log: () => {} })
const book = (time, table, name, extra = {}) => ok(owner.post('/api/bookings/admin-override', {
  venue_id: V.id, date: D1, time, covers: 2, table_ids: [table.id], guest_name: name, guest_email: null, ...extra,
}), 'admin-override ' + name)
const row = id => ok(owner.get('/api/bookings/' + id), 'booking row')
const hold = (table, time, day = D1) => owner.post('/api/bookings/holds', { venue_id: V.id, table_id: table.id, starts_at: at(day, time), covers: 2, guest_name: 'TBC' })
const setStatus = (id, status) => ok(owner.patch(`/api/bookings/${id}/status`, { status }), 'status ' + status)
// The times a guest is offered on a day (the widget's grid, no sign-in).
const guestTimes = async day => (await ok(guest.get(`/widget-api/venues/${V.id}/slots?date=${day}&covers=2`), 'widget slots')).length
const staffTimes = async day => (await ok(owner.get(`/api/bookings/slots?venue_id=${V.id}&date=${day}&covers=2`), 'staff slots')).slots.length

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  guest = as(null, null)
  V = await ok(owner.post('/api/venues', { name: 'Zqo Tap', slug: 'zqo-tap', timezone: TZ }), 'venue')
  T1 = await ok(owner.post(`/api/venues/${V.id}/tables`, { label: 'T1', min_covers: 1, max_covers: 4 }), 'table 1')
  T2 = await ok(owner.post(`/api/venues/${V.id}/tables`, { label: 'T2', min_covers: 1, max_covers: 4 }), 'table 2')
  T3 = await ok(owner.post(`/api/venues/${V.id}/tables`, { label: 'T3', min_covers: 1, max_covers: 4 }), 'table 3')
  await ok(owner.post(`/api/venues/${V.id}/rules`, {
    slot_duration_mins: 90, buffer_after_mins: 0, min_covers: 1, max_covers: 8, book_from_days: 0, book_until_days: 30,
    cutoff_before_mins: 0, hold_ttl_secs: 300, allow_widget_bookings_after_doors_close: false,
    allow_cross_section_combo: false, allow_non_adjacent_combo: false, enable_unconfirmed_flow: false,
    enable_reconfirmed_status: false, enable_arrived_status: true,
  }), 'rules')
  const S = `/api/venues/${V.id}/schedule`
  for (let d = 0; d < 7; d++) {
    await ok(owner.put(`${S}/template/${d}`, { is_open: true, slot_interval_mins: 15 }), 'template ' + d)
    await ok(owner.post(`${S}/template/${d}/sittings`, { opens_at: '12:00', closes_at: '21:30', name: 'All day', default_max_covers: 40 }), 'sitting ' + d)
  }
  await ok(owner.post(`/api/venues/${V.id}/deposit-rules`, { requires_deposit: false, currency: 'GBP' }), 'deposit rules')
  await ok(owner.post(`/api/email-templates/settings/${V.id}`, { email_provider: 'sendgrid', provider_api_key: 'SG.one-tap-test', from_name: 'Zqo', from_email: 'hello@zqo.example' }), 'email settings')
  globalThis.fetch = async (url, opts) => {
    if (String(url).startsWith('https://api.sendgrid.com/')) {
      const body = JSON.parse(opts.body)
      sent.push({ to: body.personalizations[0].to[0].email, subject: body.subject })
      return new Response('', { status: 202, headers: { 'x-message-id': 'sg' + sent.length } })
    }
    return realFetch(url, opts)
  }
  // Two days ahead on the venue's clock, and the same day of the week a week later.
  D1 = addDays(localDateTime(new Date(), TZ).date, 2)
  D2 = addDays(D1, 7)
  dow = new Date(D1 + 'T12:00:00Z').getUTCDay()
})
after(async () => { globalThis.fetch = realFetch; await closeApp() })

test('1: 742: Walk In asks unless the time picked is now', () => {
  const day = '2026-12-23'
  const ms = (d, t) => zonedInstant(d, t, TZ).getTime()
  const ask = (nowTime, time, date = day) => walkInAsk({ date, time, startMs: ms(date, time), today: day, nowMs: ms(day, nowTime) })

  // The walk's own case: 21:30 picked at 09:16 was seated at one tap.
  const late = ask('09:16', '21:30')
  assert.deepEqual(late, {
    title: 'Seat a walk-in at 21:30?',
    text: 'That is about 12 hours from now. A walk-in is marked as seated straight away.',
    yes: 'Yes, seat them at 21:30',
    no: 'Back',
  })

  // Now: the quarter just begun and the next one, as the slot step offers them. One tap.
  assert.equal(ask('18:07', '18:00'), null, '7 minutes ago is now')
  assert.equal(ask('18:07', '18:15'), null, '8 minutes ahead is now')
  assert.equal(WALK_IN_NOW_MINS, 30)
  assert.equal(ask('18:00', '18:30'), null, '30 minutes ahead is still now')
  assert.equal(ask('18:30', '18:00'), null, '30 minutes ago is still now')

  // A minute past that asks, either way, and says how far.
  assert.match(ask('18:00', '18:31').text, /^That is 31 minutes from now\. /)
  assert.equal(ask('18:31', '18:00').text, 'That was 31 minutes ago. A walk-in is marked as seated straight away.')
  assert.match(ask('12:00', '13:00').text, /^That is 1 hour from now\. /)
  assert.match(ask('12:00', '14:00').text, /^That is 2 hours from now\. /)
  assert.match(ask('12:00', '13:20').text, /^That is about 1 hour from now\. /)

  // Another day is named; "now" is a moment, so midnight alone doesn't ask.
  const tomorrow = ask('09:16', '19:00', '2026-12-24')
  assert.equal(tomorrow.title, 'Seat a walk-in at 19:00 on Thu 24 Dec?')
  assert.match(tomorrow.text, /^That is about 1 day from now\. /)
  assert.equal(tomorrow.yes, 'Yes, seat them at 19:00')
  assert.equal(ask('23:50', '00:10', '2026-12-24'), null, '20 minutes ahead across midnight is now')
  const yesterday = ask('09:16', '19:00', '2026-12-22')
  assert.equal(yesterday.title, 'Seat a walk-in at 19:00 on Tue 22 Dec?')
  assert.match(yesterday.text, /^That was about 14 hours ago\. /)

  // A time that can't be read is never now.
  const unknown = walkInAsk({ date: day, time: '21:30', startMs: NaN, today: day, nowMs: Date.now() })
  assert.equal(unknown.title, 'Seat a walk-in at 21:30?')
  assert.equal(unknown.text, 'A walk-in is marked as seated straight away.')
})

test('2: 742: the server seats a walk-in at any time, so only the screen can ask', async () => {
  // Manual allocation's Walk In: two days ahead, seated at once.
  const w = await owner.post('/api/bookings/admin-override', {
    venue_id: V.id, date: D1, time: '13:00', covers: 2, table_ids: [T2.id], walk_in: true, guest_email: null, guest_phone: null, guest_notes: '', status: 'seated',
  })
  assert.equal(w.status, 201, w.body)
  assert.deepEqual([w.json.status, w.json.source, w.json.guest_name, w.json.starts_at], ['seated', 'walk_in', 'Walk In', at(D1, '13:00')])
  // The slot step's Walk In: a hold on the time picked, confirmed as a walk-in.
  const h = await hold(T3, '13:00')
  assert.equal(h.status, 201, h.body)
  const c = await owner.post('/api/bookings', { hold_id: h.json.id, walk_in: true, guest_email: null, guest_phone: null, covers: 2, guest_notes: '', status: 'seated' })
  assert.equal(c.status, 201, c.body)
  assert.deepEqual([c.json.status, c.json.source, c.json.guest_name, c.json.starts_at], ['seated', 'walk_in', 'Walk In', at(D1, '13:00')])
  // And the rule asks about exactly that time.
  const q = walkInAsk({ date: D1, time: '13:00', startMs: Date.parse(c.json.starts_at), today: localDateTime(new Date(), TZ).date, nowMs: Date.now() })
  assert.match(q.title, /^Seat a walk-in at 13:00 on /)
})

test('3: 743: only Cancelled asks, in words that follow the booking', () => {
  const b = {
    id: 'b1', status: 'confirmed', guest_name: 'Zqx Alice', guest_email: 'alice@thai.test', table_is_unallocated: false,
    payment_id: null, deposit_request: null, source: null,
  }
  assert.deepEqual(statusAsk(b, 'cancelled'), {
    title: "Cancel Zqx Alice's booking?",
    text: 'We email alice@thai.test to say it is cancelled. The table is free for other bookings.',
    yes: 'Yes, cancel the booking',
    no: 'Keep it',
  })
  // Every other status a venue can offer goes at one tap, whatever the booking is.
  const all = { enable_unconfirmed_flow: true, enable_reconfirmed_status: true, enable_arrived_status: true }
  assert.deepEqual(statusChoices(all, 'confirmed'), SELECTABLE_STATUSES)
  for (const s of SELECTABLE_STATUSES.filter(x => x !== 'cancelled')) assert.equal(statusAsk(b, s), null, s + ' is one tap')
  assert.equal(statusAsk({ ...b, status: 'cancelled' }, 'cancelled'), null, 'already cancelled')
  assert.equal(statusAsk(null, 'cancelled'), null)
  for (const from of ['unconfirmed', 'reconfirmed', 'arrived', 'seated', 'checked_out', 'no_show', 'pending_payment']) {
    assert.ok(statusAsk({ ...b, status: from }, 'cancelled'), 'cancelling asks from ' + from)
  }

  // No email: the guest is not told. Unallocated: no table to free.
  assert.equal(statusAsk({ ...b, guest_email: null }, 'cancelled').text, 'The guest is not told: the booking has no email address. The table is free for other bookings.')
  assert.equal(statusAsk({ ...b, table_is_unallocated: true }, 'cancelled').text, 'We email alice@thai.test to say it is cancelled.')
  // Two sentences at most: the money goes before the table.
  assert.equal(statusAsk({ ...b, deposit_request: { status: 'open' } }, 'cancelled').text, 'We email alice@thai.test to say it is cancelled. Their deposit link stops working.')
  for (const status of ['paid', 'card_held', 'expired', 'cancelled', 'charged']) {
    assert.doesNotMatch(statusAsk({ ...b, deposit_request: { status } }, 'cancelled').text, /deposit link/, status)
  }
  const paid = { ...b, payment_id: 'p1', payment_amount: '20.00', payment_refunded: '0.00', payment_currency: 'GBP', payment_kind: 'deposit', deposit_request: { status: 'paid' } }
  assert.equal(statusAsk(paid, 'cancelled').text, 'We email alice@thai.test to say it is cancelled. The £20.00 deposit is not refunded by this.')
  assert.match(statusAsk({ ...paid, payment_refunded: '5.50' }, 'cancelled').text, /The £14\.50 deposit is not refunded by this/, 'what is left of it')
  assert.doesNotMatch(statusAsk({ ...paid, payment_refunded: '20.00' }, 'cancelled').text, /refunded/, 'nothing left to refund')
  assert.doesNotMatch(statusAsk({ ...paid, payment_kind: 'no_show' }, 'cancelled').text, /refunded/, 'a fee is not a deposit')
  // A walk-in and a booking with no name.
  assert.equal(statusAsk({ ...b, source: 'walk_in', guest_name: 'Walk In', guest_email: null }, 'cancelled').title, 'Cancel this walk-in?')
  assert.equal(statusAsk({ ...b, guest_name: ' ' }, 'cancelled').title, 'Cancel this booking?')
})

test('4: 743: what the cancel question says is what cancelling does', async () => {
  // A: an email, a table and an open deposit link.
  const a = await book('18:00', T1, 'Zqo Alice', { guest_email: 'alice@zqo.test' })
  const asked = await ok(owner.post('/api/deposit-requests', { booking_id: a.id, amount_pence: 1000, send_email: false }), 'deposit request')
  const qa = statusAsk(await row(a.id), 'cancelled')
  assert.equal(qa.text, 'We email alice@zqo.test to say it is cancelled. Their deposit link stops working.')
  assert.equal((await hold(T1, '18:00')).status, 409, 'its table is taken while it stands')
  const n = sent.length
  await setStatus(a.id, 'cancelled')
  // They are emailed: one cancellation job, which sends to the booking's address.
  assert.equal((await jobsFor(a.id, 'cancellation')).length, 1, 'a cancellation email is queued')
  await job(a.id, 'cancellation')
  assert.deepEqual(sent.slice(n).map(m => m.to), ['alice@zqo.test'])
  assert.deepEqual((await logOf(a.id, 'cancellation')).map(r => [r.status, r.recipient]), [['sent', 'alice@zqo.test']])
  // Its table is free.
  const free = await hold(T1, '18:00')
  assert.equal(free.status, 201, free.body)
  await ok(owner.delete('/api/bookings/holds/' + free.json.id), 'release')
  // Their deposit link stops (closed after the answer, so wait for it).
  await waitFor(async () => (await sql`SELECT status FROM deposit_requests WHERE id = ${asked.request.id}`)[0]?.status === 'cancelled', 'the deposit link to close')
  assert.equal(statusAsk(await row(a.id), 'cancelled'), null, 'a cancelled booking has nothing to ask')

  // B: a deposit paid. Cancelling refunds nothing.
  const b = await book('18:00', T2, 'Zqo Bea', { guest_email: 'bea@zqo.test' })
  const [pay] = await sql`
    INSERT INTO payments (booking_id, tenant_id, stripe_pi_id, amount, currency, status)
    VALUES (${b.id}, ${ids.a}, ${'pi_one_tap_' + b.id}, 20, 'GBP', 'succeeded') RETURNING id`
  assert.match(statusAsk(await row(b.id), 'cancelled').text, /The £20\.00 deposit is not refunded by this\.$/)
  await setStatus(b.id, 'cancelled')
  const [after] = await sql`SELECT status, refunded_amount::float AS refunded FROM payments WHERE id = ${pay.id}`
  assert.deepEqual(after, { status: 'succeeded', refunded: 0 }, 'the deposit stays paid')

  // C: no email. The guest is not told.
  const c = await book('18:00', T3, 'Zqo Cy')
  assert.match(statusAsk(await row(c.id), 'cancelled').text, /^The guest is not told: the booking has no email address\./)
  await setStatus(c.id, 'cancelled')
  assert.deepEqual(await job(c.id, 'cancellation'), { status: 'skipped', reason: 'no_email' })
  assert.equal((await logOf(c.id, 'cancellation')).length, 0)

  // No show and Checked out free the table too, but email nobody: they stay one tap.
  for (const [status, table] of [['no_show', T1], ['checked_out', T2]]) {
    const x = await book('20:30', table, 'Zqo ' + status, { guest_email: status + '@zqo.test' })
    assert.equal(statusAsk(await row(x.id), status), null)
    await setStatus(x.id, status)
    assert.deepEqual(await jobsFor(x.id, 'cancellation'), [], status + ' queues no cancellation email')
    const again = await hold(table, '20:30')
    assert.equal(again.status, 201, status + ' frees the table: ' + again.body)
    await ok(owner.delete('/api/bookings/holds/' + again.json.id), 'release')
  }
})

test('5: 746: a day switched off asks, a day switched on does not', () => {
  // Switching on is one tap, both switches.
  assert.equal(dayOffAsk({ day: 'Monday', dow: 1, isOpen: false }), null)
  const lunch = [{ opens_at: '12:00:00' }]
  assert.equal(exceptionDayAsk({ day: 'Friday', template: { is_open: false, sittings: lunch }, name: 'Zqx New year' }), null, 'back on with its sittings')
  assert.equal(exceptionDayAsk({ day: 'Friday', template: { is_open: false, sittings: [] }, name: 'Zqx New year' }), null, 'closed before and after')
  assert.equal(exceptionDayAsk({ day: 'Friday', template: { is_open: true, sittings: [] }, name: 'Zqx New year' }), null, 'with no sitting it was closed already')
  // A day that used the weekly times is closed until it has a sitting of its own.
  assert.deepEqual(exceptionDayAsk({ day: 'Friday', template: null, name: 'Zqx New year' }), {
    title: 'Give Fridays their own times in "Zqx New year"?',
    text: "They stop using the usual weekly times, and guests can't book Fridays in these dates until you add a sitting. Bookings already made stay as they are.",
    yes: 'Yes, set their own times',
    no: 'Keep the weekly times',
  })

  assert.deepEqual(dayOffAsk({ day: 'Monday', dow: 1, isOpen: true }), {
    title: 'Close every Monday?',
    text: "Guests can't book Mondays until you switch it back on. Bookings already made stay as they are.",
    yes: 'Yes, close Mondays',
    no: 'Keep it open',
  })

  // An exception with its own open times for that day keeps them, and is named.
  const open = (name, from, to, days) => ({
    name, date_from: from, date_to: to, is_closed: false,
    day_templates: days.map(([d, is_open, sittings = 1]) => ({ day_of_week: d, is_open, sittings: Array(sittings).fill({ opens_at: '17:00:00' }) })),
  })
  const today = '2026-12-23'
  const exceptions = [
    { name: 'Zqx Christmas', date_from: '2026-12-25', date_to: '2026-12-26', is_closed: true, day_templates: [] },
    open('Zqx New year', '2027-01-01', '2027-01-02', [[5, true]]),           // a Friday and a Saturday, Friday's own times
    open('Zqx Last spring', '2026-03-02', '2026-03-08', [[5, true]]),        // over
    open('Zqx Fair week', '2027-02-01', '2027-02-07', [[5, true], [1, false], [2, true, 0]]),
  ]
  assert.deepEqual(keepsDayOpen(exceptions, 5, today).map(e => e.name), ['Zqx New year', 'Zqx Fair week'])
  assert.equal(dayOffAsk({ day: 'Friday', dow: 5, isOpen: true, exceptions: exceptions.slice(0, 3), today }).text,
    "Guests can't book Fridays until you switch it back on, except in \"Zqx New year\". Bookings already made stay as they are.")
  assert.match(dayOffAsk({ day: 'Friday', dow: 5, isOpen: true, exceptions, today }).text, /, except in 2 schedule exceptions\. /)
  // Not kept: a day the exception has closed, a day open with no sitting, a day
  // it has no times of its own for, and a day of the week none of its dates is.
  assert.deepEqual(keepsDayOpen(exceptions, 1, today), [], 'closed in the exception')
  assert.deepEqual(keepsDayOpen(exceptions, 2, today), [], 'open with no sitting')
  assert.deepEqual(keepsDayOpen(exceptions, 6, today), [], 'no times of its own: it follows the weekly day')
  assert.deepEqual(keepsDayOpen([open('Zqx Two days', '2027-01-01', '2027-01-02', [[3, true]])], 3, today), [], 'no Wednesday in its dates')
  assert.deepEqual(keepsDayOpen([open('Zqx Running', '2026-12-21', '2026-12-24', [[1, true]])], 1, today), [], 'its Monday has gone by')
  assert.doesNotMatch(dayOffAsk({ day: 'Monday', dow: 1, isOpen: true, exceptions, today }).text, /except/)

  // An exception's own day switch: it closes, it does not go back to the weekly times.
  assert.deepEqual(exceptionDayAsk({ day: 'Friday', template: { is_open: true, sittings: lunch }, name: 'Zqx New year' }), {
    title: 'Close Fridays in "Zqx New year"?',
    text: "Guests can't book Fridays in these dates, not even at the usual weekly times. Bookings already made stay as they are.",
    yes: 'Yes, close Fridays',
    no: 'Keep it open',
  })
})

test('6: 746: what the day switch questions say is what the switches do', async () => {
  const S = `/api/venues/${V.id}/schedule`
  const day = DAYS[dow]
  // An exception a week on, with its own times for this day of the week.
  const ex = await ok(owner.post(`${S}/exceptions`, { name: 'Zqo Fair week', date_from: D2, date_to: addDays(D2, 6), is_closed: false }), 'exception')
  await ok(owner.put(`${S}/exceptions/${ex.id}/template/${dow}`, { is_open: true, slot_interval_mins: 15 }), 'exception day')
  await ok(owner.post(`${S}/exceptions/${ex.id}/template/${dow}/sittings`, { opens_at: '17:00', closes_at: '20:00', name: 'Evening', default_max_covers: 40 }), 'exception sitting')
  const weekly = await guestTimes(D1)
  const own = await guestTimes(D2)
  assert.ok(weekly > 0 && own > 0 && own < weekly, 'both days offer times, the exception fewer: ' + weekly + ', ' + own)
  // A booking already made on that day of the week.
  const k = await book('20:30', T3, 'Zqo Kit', { guest_email: 'kit@zqo.test' })

  const q = dayOffAsk({ day, dow, isOpen: true, exceptions: await ok(owner.get(`${S}/exceptions`)), today: localDateTime(new Date(), TZ).date })
  assert.equal(q.title, 'Close every ' + day + '?')
  assert.match(q.text, /, except in "Zqo Fair week"\./)

  // The weekly switch off: saved by the one request the tap sends.
  await ok(owner.put(`${S}/template/${dow}`, { is_open: false, slot_interval_mins: 15 }), 'day off')
  assert.equal(await guestTimes(D1), 0, 'guests are offered no times on that day of the week')
  assert.equal(await staffTimes(D1), 0, 'the staff grid has none either')
  assert.equal(await guestTimes(D2), own, 'the exception keeps its own times')
  const kept = await row(k.id)
  assert.deepEqual([kept.status, kept.starts_at], ['confirmed', at(D1, '20:30')], 'a booking already made stays as it is')
  for (const type of ['cancellation', 'modification']) assert.deepEqual(await jobsFor(k.id, type), [], 'the guest is not told: no ' + type + ' email')
  const tpl = (await ok(owner.get(S))).find(t => t.day_of_week === dow)
  assert.deepEqual([tpl.is_open, tpl.sittings.length], [false, 1], 'its times are kept for when it is switched back on')

  // The exception's day off: it closes.
  await ok(owner.put(`${S}/exceptions/${ex.id}/template/${dow}`, { is_open: false, slot_interval_mins: 15 }), 'exception day off')
  assert.equal(await guestTimes(D2), 0, 'no times on the exception\'s day')
  // The weekly day back on: its own dates return, the exception's day stays closed.
  await ok(owner.put(`${S}/template/${dow}`, { is_open: true, slot_interval_mins: 15 }), 'day on')
  assert.equal(await guestTimes(D1), weekly, 'switched back on, the times return')
  assert.equal(await guestTimes(D2), 0, 'the exception\'s closed day does not go back to the weekly times')

  // A day of an exception that uses the weekly times, switched on: closed until it has a sitting, as the question says.
  await owner.delete(`${S}/exceptions/${ex.id}`)
  const bare = await ok(owner.post(`${S}/exceptions`, { name: 'Zqo Bare week', date_from: D2, date_to: addDays(D2, 6), is_closed: false }), 'exception')
  assert.equal(await guestTimes(D2), weekly, 'no times of its own: the weekly ones')
  assert.match(exceptionDayAsk({ day, template: null, name: 'Zqo Bare week' }).text, /until you add a sitting/)
  await ok(owner.put(`${S}/exceptions/${bare.id}/template/${dow}`, { is_open: true, slot_interval_mins: 15 }), 'on')
  assert.equal(await guestTimes(D2), 0, 'closed until a sitting is added')
  await ok(owner.post(`${S}/exceptions/${bare.id}/template/${dow}/sittings`, { opens_at: '17:00', closes_at: '20:00', name: 'Evening', default_max_covers: 40 }), 'sitting')
  assert.equal(await guestTimes(D2), own, 'open again with it')
})
