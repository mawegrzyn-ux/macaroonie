// Booking times sent without a time zone (outstanding 226): a time with no
// zone is the venue's clock, read as the slot grid reads it; a time with Z
// or an offset is that instant, kept as sent.
//   1 bookingInstant() itself: at a London venue a summer 19:00 is 18:00
//     UTC and a winter one 19:00 UTC; another venue's zone is its own; Z
//     and offsets are kept; the hour a clock change repeats or skips is
//     read as Postgres reads it (the slot grid); a date or time that doesn't
//     exist, or anything else, is null; the process's own zone plays no part
//   2 the widget's hold at a London venue on a summer Friday: the naive time
//     the reservations page sends is held at the venue's 19:00 (18:00 UTC),
//     the instant the staff grid lists for it; with Z or an offset it is that
//     instant; with the API process in New York it is still the venue's 19:00
//   3 the hold refuses 30 February, 25:00, text that is no time and a date
//     alone (400), and holds nothing (it held 30 February on 2 March and a
//     date alone at midnight UTC, and answered 500 for the rest)
//   4 the widget's one-step booking, the office's booking for a date and
//     time, and the manage page's change read the venue's clock through the
//     same reader, and refuse a date that doesn't exist in words (400, 422)
//   5 and with the API process in New York they still do: a naive string
//     cast ::timestamp went through postgres.js's `new Date(x)`, in the
//     process's zone, so they were right only while it ran in UTC
//   6 Pepper's venue-clock times (zonedInstant() in ai/tools/util.js) read
//     through bookingInstant(): with the API process in New York or London,
//     the guest's hold_table holds the venue's 19:00 and says 19:00 (the
//     same cast held 23:00 London from New York, 18:00 from London)
// The API runs in this process (app.inject), so its zone is pinned to UTC,
// the server's, for the test to show the fault on any computer.
process.env.TZ = 'UTC'

import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, sql, getApp, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import * as guestBooking from '../src/services/guestBookingSvc.js'
import { makeContext } from '../src/ai/context.js'
import { audienceTools, parseInput } from '../src/ai/tools/index.js'
import { zonedInstant } from '../src/ai/tools/util.js'

const LONDON = 'Europe/London'
const YEAR = new Date().getUTCFullYear() + 1

/** The nth weekday (0 Sunday) of a month of next year, as YYYY-MM-DD. */
function nth(month, weekday, n) {
  const d = new Date(Date.UTC(YEAR, month - 1, 1))
  d.setUTCDate(1 + ((weekday - d.getUTCDay() + 7) % 7) + (n - 1) * 7)
  return d.toISOString().slice(0, 10)
}
/** The nth Friday of a month of next year: July is always British Summer Time, January never. */
const friday = (month, n = 1) => nth(month, 5, n)
const iso = v => new Date(v).toISOString()

let ids, owner, guest, L, t1

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  guest = as(null, null)
  const v = await ok(owner.post('/api/venues', { name: 'Zqtz London', slug: 'zqtz-london', timezone: LONDON }), 'venue')
  L = v.id
  const S = `/api/venues/${L}/schedule`
  for (let dow = 0; dow < 7; dow++) {
    await ok(owner.put(`${S}/template/${dow}`, { is_open: true, slot_interval_mins: 15 }), 'template ' + dow)
    await ok(owner.post(`${S}/template/${dow}/sittings`, { opens_at: '12:00', closes_at: '21:30', name: 'All day', default_max_covers: 40 }), 'sitting ' + dow)
  }
  // Next year's July is up to 19 months ahead: the guest's window reaches it.
  const rules = { hold_ttl_secs: 300, slot_duration_mins: 90, buffer_after_mins: 0, cutoff_before_mins: 0, book_until_days: 700 }
  const r = await owner.patch(`/api/venues/${L}/rules`, rules)
  if (r.status === 404) {
    await ok(owner.post(`/api/venues/${L}/rules`, {
      ...rules, min_covers: 1, max_covers: 8, book_from_days: 0,
      allow_cross_section_combo: true, allow_non_adjacent_combo: false, allow_widget_bookings_after_doors_close: true,
      enable_unconfirmed_flow: false, enable_reconfirmed_status: false, enable_arrived_status: true,
    }), 'rules')
  } else assert.ok(r.status < 300, 'rules ' + r.status + ' ' + r.body.slice(0, 200))
  t1 = await ok(owner.post(`/api/venues/${L}/tables`, { label: 'T1', min_covers: 1, max_covers: 4 }), 'table T1')
  await ok(owner.post(`/api/venues/${L}/tables`, { label: 'T2', min_covers: 1, max_covers: 4 }), 'table T2')
})
after(async () => { await closeApp() })

const hold = starts_at => guest.post(`/widget-api/venues/${L}/holds`, {
  starts_at, covers: 2, guest_name: 'Zqtz Web', guest_email: 'web@zqtz.test',
})
const release = id => ok(guest.delete(`/widget-api/venues/${L}/holds/${id}`), 'release the hold')
const holdsOn = async day => (await sql`
  SELECT count(*)::int AS n FROM booking_holds
   WHERE venue_id = ${L} AND (starts_at AT TIME ZONE 'UTC')::date BETWEEN ${day}::date - 1 AND ${day}::date + 3
`)[0].n

test('1: bookingInstant() reads a time with no zone on the venue\'s clock and keeps one with a zone', async () => {
  const { bookingInstant } = guestBooking
  assert.equal(typeof bookingInstant, 'function', 'guestBookingSvc.js exports bookingInstant()')
  const read = async (text, tz = LONDON) => {
    const at = await bookingInstant(sql, text, tz)
    return at ? at.toISOString() : at
  }
  const summer = friday(7)
  const winter = friday(1)

  // A time with no zone: the venue's clock.
  assert.equal(await read(summer + 'T19:00:00'), summer + 'T18:00:00.000Z', 'British Summer Time: an hour before in UTC')
  assert.equal(await read(summer + 'T19:00'), summer + 'T18:00:00.000Z', 'no seconds')
  assert.equal(await read(summer + ' 19:00:00'), summer + 'T18:00:00.000Z', 'a space for the T')
  assert.equal(await read(summer + 'T19:00:00.250'), summer + 'T18:00:00.250Z', 'a fraction of a second')
  assert.equal(await read(winter + 'T19:00:00'), winter + 'T19:00:00.000Z', 'Greenwich Mean Time: the same in UTC')
  assert.equal(await read(summer + 'T19:00:00', 'Asia/Kolkata'), summer + 'T13:30:00.000Z', 'another venue: its own zone')
  assert.equal(await read(summer + 'T19:00:00', null), summer + 'T19:00:00.000Z', 'no zone on the venue: UTC')

  // With Z or an offset: that instant, whatever the venue's zone.
  assert.equal(await read(summer + 'T18:00:00Z'), summer + 'T18:00:00.000Z', 'Z kept')
  assert.equal(await read(summer + 'T18:00:00.000Z'), summer + 'T18:00:00.000Z', 'toISOString() kept')
  assert.equal(await read(summer + 'T18:00:00z', 'Asia/Kolkata'), summer + 'T18:00:00.000Z', 'a small z, another venue')
  assert.equal(await read(summer + 'T19:00:00+01:00'), summer + 'T18:00:00.000Z', '+01:00')
  assert.equal(await read(summer + 'T14:00:00-04:00'), summer + 'T18:00:00.000Z', '-04:00')
  assert.equal(await read(summer + 'T23:30+0530'), summer + 'T18:00:00.000Z', '+0530')
  assert.equal(await read(summer + 'T20:00:00+02'), summer + 'T18:00:00.000Z', '+02')

  // The hours a clock change repeats or skips: as Postgres reads them, as the slot grid does.
  // New York's clocks go back on the first Sunday of November and forward on the second of March.
  const back = nth(11, 0, 1)
  const forward = nth(3, 0, 2)
  assert.equal(await read(back + 'T01:30', 'America/New_York'), back + 'T06:30:00.000Z', 'New York\'s repeated 01:30 is the second one')
  assert.equal(await read(forward + 'T02:30', 'America/New_York'), forward + 'T07:30:00.000Z', 'New York\'s skipped 02:30')

  // Not a date and time: null, for the caller to refuse in its own words.
  for (const bad of [
    YEAR + '-02-30T19:00:00', YEAR + '-13-01T19:00', summer + 'T24:00', summer + 'T19:60', summer + 'T19:00:60',
    summer + 'T19:00+24:00', summer + 'T19:00+01:60', summer, '19:00', 'garbage', '', '0050-07-01T19:00', summer + 'T19:00:00 Z',
    null, undefined, 1789000000000,
  ]) assert.equal(await read(bad), null, 'not a time: ' + bad)

  // The process's own zone plays no part.
  process.env.TZ = 'America/New_York'
  try {
    assert.equal(await read(summer + 'T19:00:00'), summer + 'T18:00:00.000Z', 'naive, API in New York')
    assert.equal(await read(summer + 'T18:00:00Z'), summer + 'T18:00:00.000Z', 'Z, API in New York')
  } finally { process.env.TZ = 'UTC' }
})

test('2: the widget holds the venue\'s 19:00 on a summer Friday for a naive time, and keeps a time with a zone', async () => {
  const day = friday(7, 1)
  const seven = day + 'T18:00:00.000Z'

  // The time as the reservations page sends it: the date, T, the listed slot time and :00.
  const listed = await ok(guest.get(`/widget-api/venues/${L}/slots?date=${day}&covers=2`), 'the widget\'s times')
  const slot = listed.find(s => s.slot_time === '19:00')
  assert.ok(slot?.available, 'the widget offers 19:00')
  const naive = await hold(day + 'T' + slot.slot_time + ':00')
  assert.equal(naive.status, 201, naive.body.slice(0, 200))
  assert.equal(iso(naive.json.starts_at), seven, 'held at 19:00 London, 18:00 UTC (the server\'s zone made it 19:00 UTC)')
  const grid = await ok(owner.get(`/api/bookings/slots?venue_id=${L}&date=${day}&covers=2`), 'the staff grid')
  const gridSeven = grid.slots.find(s => iso(s.slot_time) === iso(naive.json.starts_at))
  assert.ok(gridSeven, 'the staff grid lists the held instant')
  assert.equal(new Intl.DateTimeFormat('en-GB', { timeZone: LONDON, hour: '2-digit', minute: '2-digit' }).format(new Date(gridSeven.slot_time)), '19:00')
  await release(naive.json.id)

  for (const [sent, why] of [
    [day + 'T18:00:00.000Z', 'Z, as Pepper and the simulator send it'],
    [day + 'T19:00:00+01:00', 'an offset'],
  ]) {
    const h = await hold(sent)
    assert.equal(h.status, 201, why + ': ' + h.body.slice(0, 200))
    assert.equal(iso(h.json.starts_at), seven, why)
    await release(h.json.id)
  }

  process.env.TZ = 'America/New_York'
  try {
    const h = await hold(day + 'T19:00:00')
    assert.equal(h.status, 201, h.body.slice(0, 200))
    assert.equal(iso(h.json.starts_at), seven, 'the API in New York: still 19:00 London')
    await release(h.json.id)
  } finally { process.env.TZ = 'UTC' }
})

test('3: the widget\'s hold refuses a date or time that doesn\'t exist, and text that is no time', async () => {
  const day = friday(7, 2)
  for (const sent of [YEAR + '-02-30T19:00:00', day + 'T25:00:00', 'garbage', day]) {
    const h = await hold(sent)
    assert.equal(h.status, 400, sent + ': ' + h.body.slice(0, 200))
    assert.match(h.json.error, /starts_at/, sent)
  }
  assert.equal(await holdsOn(YEAR + '-03-01'), 0, 'nothing held for 30 February')
  assert.equal(await holdsOn(day), 0, 'nothing held')
})

const startOf = async id => iso((await sql`SELECT starts_at FROM bookings WHERE id = ${id}`)[0].starts_at)

test('4: the one-step booking, the office\'s booking and the manage page read the venue\'s clock and refuse a date that doesn\'t exist', async () => {
  const day = friday(7, 3)

  const booked = await guest.post(`/widget-api/venues/${L}/book`, {
    date: day, time: '19:00', covers: 2, guest_name: 'Zqtz Book', guest_email: 'book@zqtz.test',
  })
  assert.equal(booked.status, 201, booked.body.slice(0, 200))
  assert.equal(await startOf(booked.json.booking_id), day + 'T18:00:00.000Z', 'the one-step booking: 19:00 London')
  const unreal = await guest.post(`/widget-api/venues/${L}/book`, {
    date: YEAR + '-02-30', time: '19:00', covers: 2, guest_name: 'Zqtz Book', guest_email: 'book@zqtz.test',
  })
  assert.equal(unreal.status, 400, 'the one-step booking, 30 February: ' + unreal.body.slice(0, 200))
  assert.match(unreal.json.error, /doesn't exist/)

  const office = await ok(owner.post('/api/bookings/admin-override', {
    venue_id: L, date: day, time: '21:00', covers: 2, table_ids: [t1.id], guest_name: 'Zqtz Office',
  }), 'the office\'s booking')
  assert.equal(await startOf(office.id), day + 'T20:00:00.000Z', 'the office: 21:00 London')

  const [{ manage_token: token }] = await sql`SELECT manage_token FROM bookings WHERE id = ${booked.json.booking_id}`
  const moved = await guest.post(`/manage/${token}/modify`, { time: '18:30' })
  assert.equal(moved.status, 302, 'the manage page moves it: ' + moved.body.slice(0, 300))
  assert.equal(await startOf(booked.json.booking_id), day + 'T17:30:00.000Z', 'the manage page: 18:30 London')
  for (const change of [{ date: YEAR + '-02-30' }, { time: '25:00' }]) {
    const refused = await guest.post(`/manage/${token}/modify`, change)
    assert.equal(refused.status, 422, JSON.stringify(change) + ': ' + refused.body.slice(0, 300))
    assert.match(refused.body, /That date or time doesn(&#39;|&#x27;|')t exist/, JSON.stringify(change))
  }
  assert.equal(await startOf(booked.json.booking_id), day + 'T17:30:00.000Z', 'unchanged')
})

test('5: with the API process in New York, the one-step booking, the office\'s booking and the manage page still read the venue\'s clock', async () => {
  const day = friday(7, 4)
  process.env.TZ = 'America/New_York'
  try {
    const booked = await guest.post(`/widget-api/venues/${L}/book`, {
      date: day, time: '19:00', covers: 2, guest_name: 'Zqtz York', guest_email: 'york@zqtz.test',
    })
    assert.equal(booked.status, 201, booked.body.slice(0, 200))
    assert.equal(await startOf(booked.json.booking_id), day + 'T18:00:00.000Z', 'the one-step booking: 19:00 London')

    const office = await ok(owner.post('/api/bookings/admin-override', {
      venue_id: L, date: day, time: '21:00', covers: 2, table_ids: [t1.id], guest_name: 'Zqtz York Office',
    }), 'the office\'s booking')
    assert.equal(await startOf(office.id), day + 'T20:00:00.000Z', 'the office: 21:00 London')

    const [{ manage_token: token }] = await sql`SELECT manage_token FROM bookings WHERE id = ${booked.json.booking_id}`
    const moved = await guest.post(`/manage/${token}/modify`, { time: '18:30' })
    assert.equal(moved.status, 302, 'the manage page moves it: ' + moved.body.slice(0, 300))
    assert.equal(await startOf(booked.json.booking_id), day + 'T17:30:00.000Z', 'the manage page: 18:30 London')
  } finally { process.env.TZ = 'UTC' }
})

const quiet = { info() {}, warn() {}, error() {}, debug() {}, child() { return this } }

/** A guest tool run as the group's website chat (routes/aiApi.js's context), with no model. */
async function chat(name, input) {
  const ctx = makeContext({ app: await getApp(), channel: 'guest_chat', tenantId: ids.a, log: quiet })
  const tool = audienceTools('guest').find(t => t.name === name)
  assert.ok(tool, name)
  return tool.run(ctx, parseInput(tool, input))
}

test('6: Pepper\'s venue-clock times read through bookingInstant(): the guest\'s hold is the venue\'s 19:00 whatever the process\'s zone', async () => {
  const day = friday(7, 1)
  for (const zone of ['UTC', 'America/New_York', 'Europe/London']) {
    process.env.TZ = zone
    try {
      assert.equal(iso(await zonedInstant(day, '19:00', LONDON)), day + 'T18:00:00.000Z', 'zonedInstant(), API in ' + zone)
      assert.equal(iso(await zonedInstant(friday(1), '19:00', LONDON)), friday(1) + 'T19:00:00.000Z', 'winter, API in ' + zone)
      await assert.rejects(zonedInstant(YEAR + '-02-30', '19:00', LONDON), /doesn't exist/, '30 February, API in ' + zone)

      const held = await chat('hold_table', {
        venue_id: L, date: day, time: '19:00', party_size: 2, guest_name: 'Zqtz Chat', guest_email: 'chat@zqtz.test',
      })
      assert.match(held.when, / at 19:00$/, 'hold_table says 19:00, API in ' + zone)
      const [h] = await sql`SELECT starts_at FROM booking_holds WHERE id = ${held.hold_id}`
      assert.equal(iso(h.starts_at), day + 'T18:00:00.000Z', 'hold_table holds 19:00 London, API in ' + zone)
      await release(held.hold_id)
    } finally { process.env.TZ = 'UTC' }
  }
})
