// Days that are not the usual week, as guests are told them, and the phone
// number a booking without one leaves alone (29 Dec 2026).
//   1 get_restaurant (the website chat, ai/tools/guest.js) gives the usual week
//     and other_days: a closed exception (days in a row together, its name kept
//     to staff), a closed date, a date and an exception's weekday with their
//     own hours, today included, each day once by the schedule's own order; a
//     closure over the weekly closing day in one piece; a day with the usual
//     hours, one past and one beyond the days looked at left out, also when the
//     website has hours typed by hand; another group's venue refused
//   2 specialDayHours() and resolveOpenDaysForWeek() (services/openDays.js)
//     agree with /schedule/sittings-for-date on every day
//   3 a booking, a loyalty join or an order email with no phone keeps the
//     number on the guest's record (upsertCustomer(), routes/customers.js); a
//     new number replaces it
// Every day counts from the venue's own today, so it holds at any hour.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, sql, getApp, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { withTenant } from '../src/config/db.js'
import { makeContext } from '../src/ai/context.js'
import { audienceTools, parseInput } from '../src/ai/tools/index.js'
import { longDate } from '../src/ai/tools/util.js'
import { specialDayHours, resolveOpenDaysForWeek } from '../src/services/openDays.js'
import { upsertCustomer } from '../src/routes/customers.js'
import { zonedInstant, localDateTime } from '../../shared/localInfo.js'

const LONDON = 'Europe/London'
const quiet = { info() {}, warn() {}, error() {}, debug() {}, child() { return this } }
let ids, owner, guest, V, VB, S, today

const addDays = (day, n) => new Date(Date.parse(day + 'T12:00:00Z') + n * 86400_000).toISOString().slice(0, 10)
const day = n => addDays(today, n)
const dow = d => new Date(d + 'T12:00:00Z').getUTCDay()

async function details(tenantId, venueId) {
  const ctx = makeContext({ app: await getApp(), channel: 'guest_chat', tenantId, log: quiet })
  const tool = audienceTools('guest').find(t => t.name === 'get_restaurant')
  return tool.run(ctx, parseInput(tool, { venue_id: venueId }))
}
const close = (from, to, name) => ok(owner.post(`${S}/exceptions`, { name, date_from: from, date_to: to, is_closed: true }), name)
const override = async (date, times) => {
  const o = await ok(owner.post(`${S}/overrides`, { override_date: date, is_open: !!times }), 'override ' + date)
  for (const [opens_at, closes_at] of times || []) await ok(owner.post(`${S}/overrides/${o.id}/sittings`, { opens_at, closes_at, default_max_covers: 20 }), 'sitting ' + date)
}

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  guest = as(null, null)
  today = localDateTime(new Date(), LONDON).date
  V = (await ok(owner.post('/api/venues', { name: 'Zcd Ware', slug: 'zcd-ware', timezone: LONDON }))).id
  VB = (await ok(as(B.owner, ids.b).post('/api/venues', { name: 'Zcd Elsewhere', slug: 'zcd-elsewhere', timezone: LONDON }))).id
  S = `/api/venues/${V}/schedule`
  // Open every day but the one three days from now, a weekly closing day.
  for (let d = 0; d < 7; d++) {
    const open = d !== dow(day(3))
    await ok(owner.put(`${S}/template/${d}`, { is_open: open, slot_interval_mins: 15 }), 'template ' + d)
    if (open) await ok(owner.post(`${S}/template/${d}/sittings`, { opens_at: '12:00', closes_at: '21:30', name: 'All day', default_max_covers: 40 }), 'sitting ' + d)
  }
  await ok(owner.post(`/api/venues/${V}/rules`, {
    slot_duration_mins: 90, buffer_after_mins: 0, min_covers: 1, max_covers: 8, book_from_days: 0, book_until_days: 60,
    cutoff_before_mins: 0, hold_ttl_secs: 300, allow_cross_section_combo: false, allow_non_adjacent_combo: false,
    allow_widget_bookings_after_doors_close: true, enable_unconfirmed_flow: false, enable_reconfirmed_status: false, enable_arrived_status: false,
  }), 'rules')

  await close(day(-2), day(-1), 'Gone by')
  await override(today, [['17:00', '20:00']])
  await close(day(1), day(2), 'Staff party, not for guests')
  await override(day(4), null)
  await override(day(5), [['16:00', '18:00'], ['19:00', '22:00']])
  await override(day(6), [['12:00', '21:30']])             // the usual hours
  await override(day(1), [['10:00', '11:00']])             // the exception wins
  // An alternative schedule for a week, with a day of its own for one weekday only.
  const alt = await ok(owner.post(`${S}/exceptions`, { name: 'Winter', date_from: day(8), date_to: day(9), is_closed: false }), 'winter')
  await ok(owner.put(`${S}/exceptions/${alt.id}/template/${dow(day(8))}`, { is_open: true, slot_interval_mins: 15 }), 'winter day')
  await ok(owner.post(`${S}/exceptions/${alt.id}/template/${dow(day(8))}/sittings`, { opens_at: '13:00', closes_at: '17:00', default_max_covers: 20 }), 'winter sitting')
  await close(day(16), day(18), 'Holiday')                  // day 17 is the weekly closing day
  await close(day(90), day(95), 'Refit')
  await close(day(200), day(200), 'Far off')
})
after(closeApp)

test('1: the chat is given the days closed or with other hours, and a usual week', async () => {
  const r = await details(ids.a, V)
  assert.deepEqual(r.opening_hours.map(d => d.hours), [0, 1, 2, 3, 4, 5, 6].map(d => (d === dow(day(3)) ? 'closed' : '12:00-21:30')))
  assert.deepEqual(r.other_days, [
    { date: longDate(today), hours: '17:00-20:00' },
    { date: longDate(day(1)) + ' to ' + longDate(day(2)), hours: 'closed' },
    { date: longDate(day(4)), hours: 'closed' },
    { date: longDate(day(5)), hours: '16:00-18:00, 19:00-22:00' },
    { date: longDate(day(8)), hours: '13:00-17:00' },
    { date: longDate(day(16)) + ' to ' + longDate(day(18)), hours: 'closed' },
    { date: longDate(day(90)), hours: 'closed' },
  ])
  assert.equal(r.other_days_checked_to, day(90))
  assert.ok(!/Staff party|Winter|Refit/.test(JSON.stringify(r)), "an exception's name is staff's own")
  await assert.rejects(details(ids.a, VB), "another group's venue")
  // Hours typed by hand for the website change the usual week, never which days are special.
  await ok(owner.post('/api/website/config', { venue_id: V }), 'website settings')
  await ok(owner.patch(`/api/website/config?venue_id=${V}`, { opening_hours_source: 'manual' }), 'typed hours')
  const typed = await details(ids.a, V)
  assert.match(typed.opening_hours, /^not known: the guest should ask/, 'none typed yet: never "closed every day"')
  assert.deepEqual(typed.other_days, r.other_days)
  const plain = await details(ids.b, VB)
  assert.deepEqual(plain.other_days, [], 'none set: an empty list')
})

test('2: the days agree with the schedule itself', async () => {
  const dates = Array.from({ length: 14 }, (_, i) => day(i - 2))
  const [special, open] = await withTenant(ids.a, async tx => [
    new Map((await specialDayHours(tx, ids.a, V, dates)).map(d => [d.date, d])),
    await resolveOpenDaysForWeek(tx, ids.a, V, dates),
  ])
  for (const d of dates) {
    const { sittings } = await ok(owner.get(`${S}/sittings-for-date?date=${d}`), d)
    assert.equal(open.includes(d), sittings.length > 0, d + ' open')
    if (special.has(d)) assert.deepEqual(special.get(d).hours, sittings.map(s => ({ opens_at: s.opens_at.slice(0, 5), closes_at: s.closes_at.slice(0, 5) })), d + ' hours')
  }
  assert.deepEqual([...special.keys()], [-2, -1, 0, 1, 2, 4, 5, 6, 8].map(day))
  assert.deepEqual([...special.values()].filter(d => d.usual).map(d => d.date), [day(6)])
})

test('3: a booking with no phone keeps the number on file', async () => {
  const phoneOf = async () => (await sql`SELECT name, phone FROM customers WHERE tenant_id = ${ids.a} AND lower(email) = 'pat@zcd.test'`)[0]
  const table = await ok(owner.post(`/api/venues/${V}/tables`, { label: 'T1', min_covers: 1, max_covers: 4 }))
  let nth = 20                                              // past every closure above
  const book = async phone => {
    while (nth % 7 === 3) nth++                             // never the weekly closing day
    const hold = await ok(guest.post(`/widget-api/venues/${V}/holds`, {
      table_id: table.id, starts_at: zonedInstant(day(nth++), '19:00', LONDON).toISOString(), covers: 2, guest_name: 'Pat Zcd', guest_email: 'pat@zcd.test', ...(phone ? { guest_phone: phone } : {}),
    }), 'hold')
    const b = await ok(guest.post(`/widget-api/venues/${V}/holds/${hold.hold_id || hold.id}/confirm`, {
      guest_name: 'Pat Zcd', guest_email: 'pat@zcd.test', ...(phone ? { guest_phone: phone } : {}),
    }), 'confirm')
    // The customer is made after the reply: wait until the booking has it.
    for (let i = 0; i < 50; i++) {
      const [row] = await sql`SELECT customer_id FROM bookings WHERE tenant_id = ${ids.a} AND guest_email = 'pat@zcd.test' ORDER BY created_at DESC LIMIT 1`
      if (row?.customer_id) return b
      await new Promise(r => setTimeout(r, 100))
    }
    assert.fail('the booking got no customer')
  }
  await book('07700900555')
  assert.equal((await phoneOf()).phone, '07700900555')
  await book(null)
  assert.equal((await phoneOf()).phone, '07700900555', 'kept')
  await book('07700900666')
  assert.equal((await phoneOf()).phone, '07700900666', 'a new number replaces it')
  for (const none of [null, undefined, '']) {
    await withTenant(ids.a, tx => upsertCustomer(tx, ids.a, { name: 'Pat Q Zcd', email: 'PAT@zcd.test', phone: none }))
    assert.deepEqual({ ...(await phoneOf()) }, { name: 'Pat Q Zcd', phone: '07700900666' })
  }
  await withTenant(ids.a, tx => upsertCustomer(tx, ids.a, { name: 'New', email: 'new@zcd.test', phone: '' }))
  const [made] = await sql`SELECT phone FROM customers WHERE tenant_id = ${ids.a} AND email = 'new@zcd.test'`
  assert.equal(made.phone, null, 'a new guest with none has none')
})
