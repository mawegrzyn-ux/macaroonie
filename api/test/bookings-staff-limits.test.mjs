// Staff past the limits (BK2 PR A and B, outstanding 163 to 174; migrations 345, 346):
//   1-5   the staff grid (GET /bookings/slots) and GET /bookings/limits: every
//         time of an open day with the guest limits it goes past, in a fixed
//         order, an edit's own booking left out, a walk-in's lines
//   6, 8  staff holds pass the guest limits (the widget and the manage page
//         keep them); a table in use still refuses
//   7     Pepper: refuses first, books past the limits with override_limits
//   9-10  171 venue checks, /notes on the socket; 164 joined tables
//   11    165 staff emails: the tick, the reminder that follows a move, the
//         confirmation to a new email, the venue's clock in the merge fields
//   12    166 customer links; 13 167 no manage link in a staff answer;
//   14    170 venue zones (345); 16 168 admin-override takes the venue's
//         date and time; 17 the drawer's guest edit; 15 View is read-only
//   18-21 the review fixes: the office guest step leaves its own hold out
//         of the covers count (hold_id); the drawer's date and time save is
//         one /move with the new start and end; a date or time that is not
//         real is 400; comboForTables() filters the tenant itself
//   22-24 PR B: 169 walk_in (source walk_in, the name Walk In only when
//         none is given); 174 who moves (moves.bookings from and to, the
//         hold's moved list); 172 guest_notes on /guest and /relocate's
//         dry_run (nothing written, queued or broadcast)
//   25    PR B's review: admin-override links a nameless walk-in's customer;
//         notes alone send no email; the dry run names a grown combination;
//         GET /:id answers the day's list row
//
// Clock rule: every venue is made here, open every day with one sitting
// 12:00 to 14:00 at 15 minutes (8 covers a slot), rules 1 to 6 people,
// cutoff 2880 minutes, booking window 0 to 3 days, 60-minute bookings, and
// tables T1 (2 to 4), T2 (2 to 4), T3 (2 to 8). Today is the venue's. At any
// hour day+1 12:00 is inside the cutoff and still ahead, day+3 12:00 is
// outside the cutoff and inside the window, day+5 is past the window and
// day-1 has passed; day+2 is never used. Email goes to a stand-in SendGrid.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import WebSocket from 'ws'
import { startFakeClaude } from './support/fake-claude.mjs'

const claude = await startFakeClaude()
const { as, ok, sql, getApp, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')
const { processEmailJob } = await import('../src/jobs/emailWorker.js')
const { notificationQueue } = await import('../src/jobs/queues.js')
const { attachWss } = await import('../src/config/ws.js')
const { withSystem } = await import('../src/config/db.js')
const { reminderJobId } = await import('../src/services/holdBooking.js')
const { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } = await import('../src/middleware/auth.js')
const { zonedInstant, localDateTime } = await import('../../shared/localInfo.js')
const { comboForTables } = await import('../src/services/guestBookingSvc.js')

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const LONDON = 'Europe/London'
const NEW_YORK = 'America/New_York'
const CUTOFF = 'Inside the 2880-minute booking cutoff'

let ids, owner, viewer, bOwner
let G, BL, NY, BV                    // the grid venue, the venue with 12:30 blocked, New York, B's venue
const sent = []
const realFetch = globalThis.fetch
const text = s => [{ type: 'text', text: s }]

const addDays = (day, n) => {
  const d = new Date(day + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
/** A wall time at a venue as an ISO instant, and an instant as the venue's HH:MM. */
const at = (day, hhmm, tz = LONDON) => zonedInstant(day, hhmm, tz).toISOString()
const hm = (iso, tz = LONDON) => localDateTime(new Date(iso), tz).time
const dayOf = (iso, tz = LONDON) => localDateTime(new Date(iso), tz).date
const shortDay = date => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
  .format(new Date(date + 'T12:00:00Z'))
const GRID = ['12:00', '12:15', '12:30', '12:45', '13:00', '13:15', '13:30', '13:45', '14:00']
const row = async id => (await sql`SELECT * FROM bookings WHERE id = ${id}`)[0]
const settle = (ms = 350) => new Promise(r => setTimeout(r, ms))
async function waitFor(fn, what) {
  for (let i = 0; i < 100; i++) {
    const v = await fn()
    if (v) return v
    await settle(25)
  }
  throw new Error('timed out waiting for ' + what)
}
/** Is `key` anywhere in a JSON value? */
function hasKey(v, key) {
  if (Array.isArray(v)) return v.some(x => hasKey(x, key))
  if (v && typeof v === 'object') return Object.keys(v).some(k => k === key || hasKey(v[k], key))
  return false
}

let made = 0
/** A venue of the clock rule's shape: { id, tz, t1, t2, t3, today, day(n) }. */
async function venue(name, { tz = LONDON, c = owner, blocked = null } = {}) {
  made++
  const v = await ok(c.post('/api/venues', { name: 'Zql ' + name, slug: 'zql-' + made + '-' + name.toLowerCase().replace(/[^a-z0-9]+/g, '-'), timezone: tz }), 'venue ' + name)
  const S = `/api/venues/${v.id}/schedule`
  for (let dow = 0; dow < 7; dow++) {
    await ok(c.put(`${S}/template/${dow}`, { is_open: true, slot_interval_mins: 15 }), 'template ' + dow)
    const s = await ok(c.post(`${S}/template/${dow}/sittings`, { opens_at: '12:00', closes_at: '14:00', name: 'Lunch', default_max_covers: 8 }), 'sitting ' + dow)
    if (blocked) await ok(c.put(`${S}/sittings/${s.id}/caps`, [{ slot_time: blocked, max_covers: 0 }]), 'cap ' + dow)
  }
  const rules = {
    slot_duration_mins: 60, buffer_after_mins: 0, min_covers: 1, max_covers: 6, book_from_days: 0, book_until_days: 3,
    cutoff_before_mins: 2880, hold_ttl_secs: 300, allow_widget_bookings_after_doors_close: false,
  }
  const r = await c.patch(`/api/venues/${v.id}/rules`, rules)
  if (r.status === 404) {
    await ok(c.post(`/api/venues/${v.id}/rules`, {
      ...rules, allow_cross_section_combo: true, allow_non_adjacent_combo: false, enable_unconfirmed_flow: false,
      enable_reconfirmed_status: false, enable_arrived_status: true,
    }), 'rules ' + name)
  } else assert.ok(r.status < 300, 'rules ' + r.status + ' ' + r.body.slice(0, 200))
  const table = (label, min, max) => ok(c.post(`/api/venues/${v.id}/tables`, { label, min_covers: min, max_covers: max }), 'table ' + label)
  const t1 = await table('T1', 2, 4)
  const t2 = await table('T2', 2, 4)
  const t3 = await table('T3', 2, 8)
  const [{ today }] = await sql`SELECT (now() AT TIME ZONE ${tz})::date::text AS today`
  return { id: v.id, tz, t1, t2, t3, today, day: n => addDays(today, n) }
}

const book = (v, extra = {}, c = owner) => ok(c.post('/api/bookings/admin-override', {
  venue_id: v.id, covers: 2, table_ids: [], guest_name: 'Zql Guest', ...extra,
}), 'admin-override')
const limitsOf = async (v, q, c = owner) => (await ok(c.get(`/api/bookings/limits?venue_id=${v.id}&` + new URLSearchParams(q)), 'limits')).limits
const codes = list => list.map(l => l.code)
const staffSlots = (v, date, covers = 2, extra = '') => ok(owner.get(`/api/bookings/slots?venue_id=${v.id}&date=${date}&covers=${covers}${extra}`), 'staff slots')
/** A staff hold and its confirm, as the phone and Pepper make them. */
async function holdAndBook(v, { table, date, time, covers = 2, ...guest }) {
  const h = await ok(owner.post('/api/bookings/holds', {
    venue_id: v.id, table_id: table.id, starts_at: at(date, time, v.tz), covers, guest_name: 'TBC',
  }), 'hold')
  return ok(owner.post('/api/bookings', { hold_id: h.id, guest_name: 'Zql Held', ...guest }), 'confirm')
}
/** The run's queue: this booking's waiting and delayed email jobs. */
async function jobsFor(bookingId, type) {
  const jobs = await notificationQueue.getJobs(['waiting', 'delayed'])
  return jobs.filter(j => j.data?.bookingId === bookingId && (!type || j.data.type === type))
}
/** The widget's and the manage page's requests (no sign-in). */
async function pub(method, url, body) {
  const app = await getApp()
  const res = await app.inject({
    method, url,
    headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    payload: body !== undefined ? JSON.stringify(body) : undefined,
  })
  let json = null
  try { json = res.json() } catch { json = null }
  return { status: res.statusCode, json, body: res.body }
}
/** The Timeline's socket for a venue, as A's owner: { got, close }. */
async function socket(venueId) {
  const server = http.createServer()
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const wss = attachWss(server)
  const got = []
  const ws = new WebSocket(`ws://127.0.0.1:${server.address().port}/ws?token=test:${A.owner}&venue=${venueId}`)
  ws.on('message', m => got.push(JSON.parse(String(m))))
  ws.on('error', () => {})
  await waitFor(() => got.some(m => m.type === 'connected'), 'the socket to connect')
  return {
    got,
    close: async () => { ws.close(); wss.close(); await new Promise(r => server.close(r)) },
  }
}
/** One Pepper tool call through the chat: { card, result, error }. */
async function call(tool, input) {
  claude.script.push(
    () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'toolu_l' + Math.random().toString(36).slice(2, 10), name: tool, input }] }),
    () => ({ stop_reason: 'end_turn', content: text('Done.') }),
  )
  const r = await ok(owner.post('/api/ai/chat', { message: 'go' }), 'chat')
  const card = r.items.find(i => i.type === 'action' && i.status === 'pending')
  const sentBlock = claude.requests.at(-1).body.messages
    .flatMap(m => Array.isArray(m.content) ? m.content : [])
    .filter(b => b.type === 'tool_result').at(-1)
  const content = sentBlock?.content
  const result = Array.isArray(content) ? (content[0]?.text ?? '') : String(content ?? '')
  return { card, result, error: !!sentBlock?.is_error }
}
const confirm = (id, body = {}) => ok(owner.post(`/api/ai/actions/${id}/confirm`, body), 'confirm card')

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  viewer = as(A.viewer, ids.a)
  bOwner = as(B.owner, ids.b)
  G = await venue('Grid')
  BL = await venue('Blocked', { blocked: '12:30' })
  NY = await venue('New York', { tz: NEW_YORK })
  BV = await venue('Other', { c: bOwner })
  globalThis.fetch = async (url, opts) => {
    if (String(url).startsWith('https://api.sendgrid.com/')) {
      const body = JSON.parse(opts.body)
      sent.push({ to: body.personalizations[0].to[0].email, subject: body.subject, raw: opts.body })
      return new Response('', { status: 202, headers: { 'x-message-id': 'sg' + sent.length } })
    }
    return realFetch(url, opts)
  }
})
after(async () => { globalThis.fetch = realFetch; await claude.close(); await closeApp() })

// ── 1-5 the staff grid and the limits ──────────────────────

test('1: the staff grid lists every time of the day with its limits; the public list keeps the guest rules', async () => {
  const d1 = G.day(1), d5 = G.day(5), dm1 = G.day(-1)
  const one = await staffSlots(G, d1)
  assert.deepEqual(one.slots.map(s => hm(s.slot_time)), GRID, 'day+1: 12:00 to 14:00')
  for (const s of one.slots) {
    assert.ok(s.table_id, 'a free table at ' + hm(s.slot_time))
    assert.deepEqual(s.limits, [{ code: 'cutoff', text: CUTOFF }], 'day+1 ' + hm(s.slot_time))
  }
  const pubList = await ok(as(null, null).get(`/api/venues/${G.id}/slots?date=${d1}&covers=2`))
  assert.deepEqual(pubList.slots, [], 'guests: nothing inside the cutoff')

  const five = await staffSlots(G, d5)
  assert.deepEqual(five.slots.map(s => hm(s.slot_time)), GRID, 'day+5 is listed for staff')
  const window = shortDay(d5) + ' is outside the booking window (guests book 0 to 3 days ahead)'
  assert.ok(five.slots.every(s => s.limits.some(l => l.code === 'book_ahead' && l.text === window)), 'day+5: ' + window)

  const past = await staffSlots(G, dm1)
  assert.deepEqual(past.slots.map(s => hm(s.slot_time)), GRID, 'day-1 is listed for staff')
  for (const s of past.slots) {
    assert.deepEqual(s.limits, [{ code: 'cutoff', text: hm(s.slot_time) + ' has already passed' }], 'day-1 ' + hm(s.slot_time))
  }
})

test('2: a time blocked (cap 0) at a venue that hides them: the public list leaves it out, staff see it blocked with a free table', async () => {
  const [v] = await sql`SELECT zero_cap_display FROM venues WHERE id = ${BL.id}`
  assert.equal(v.zero_cap_display, 'hidden', 'the default')
  const d3 = BL.day(3)
  const pubList = await ok(as(null, null).get(`/api/venues/${BL.id}/slots?date=${d3}&covers=2`))
  const pubTimes = pubList.slots.map(s => hm(s.slot_time))
  assert.ok(!pubTimes.includes('12:30') && pubTimes.includes('12:15') && pubTimes.includes('12:45'), pubTimes.join(' '))
  const staff = await staffSlots(BL, d3)
  const blocked = staff.slots.find(s => hm(s.slot_time) === '12:30')
  assert.ok(blocked, 'listed for staff')
  assert.equal(blocked.reason, 'unavailable')
  assert.equal(blocked.available, false)
  assert.ok(blocked.table_id, 'with a free table')
  assert.deepEqual(blocked.limits, [{ code: 'blocked', text: '12:30 is blocked in the schedule' }])
  assert.ok(staff.slots.filter(s => s !== blocked).every(s => s.limits.length === 0), 'nothing else on day+3')
})

test('3: /limits names each limit in its words and a fixed order; walk_in=false is no walk-in; moves=false is no moves', async () => {
  const LM = await venue('Limits')
  const d3 = LM.day(3)
  assert.deepEqual(await limitsOf(LM, { date: d3, time: '12:00', covers: 2 }), [], 'inside every limit')
  assert.deepEqual(await limitsOf(LM, { date: d3, time: '12:10', covers: 2 }), [{ code: 'off_grid', text: "12:10 isn't one of the booking times" }])
  assert.deepEqual(await limitsOf(LM, { date: d3, time: '12:10', covers: 2, walk_in: 'false' }), [{ code: 'off_grid', text: "12:10 isn't one of the booking times" }], 'walk_in=false is no walk-in')
  assert.deepEqual(await limitsOf(LM, { date: d3, time: '15:00', covers: 2 }), [{ code: 'off_grid', text: '15:00 is outside the booking times (12:00 to 14:00)' }])
  assert.deepEqual(await limitsOf(LM, { date: d3, time: '12:00', covers: 8 }), [{ code: 'party_size', text: '8 people is over the usual 1 to 6 per booking' }])

  // A closed day: the one line.
  const exc = await ok(owner.post(`/api/venues/${LM.id}/schedule/exceptions`, { name: 'Zql shut', date_from: d3, date_to: d3, is_closed: true }))
  assert.deepEqual(await limitsOf(LM, { date: d3, time: '12:00', covers: 2 }), [{ code: 'closed', text: 'Closed on ' + shortDay(d3) + ' in the schedule' }])
  await ok(owner.delete(`/api/venues/${LM.id}/schedule/exceptions/${exc.id}`))

  // Doors close at 13:00 with the rule off: 13:00 and 13:30 go past it, 12:45 doesn't.
  const ov = await ok(owner.post(`/api/venues/${LM.id}/schedule/overrides`, { override_date: d3, is_open: true, slot_interval_mins: 15 }))
  await ok(owner.post(`/api/venues/${LM.id}/schedule/overrides/${ov.id}/sittings`, { opens_at: '12:00', closes_at: '14:00', default_max_covers: 8, doors_close_time: '13:00' }))
  const doors = { code: 'doors_close', text: 'After the 13:00 doors close for online bookings' }
  assert.deepEqual(await limitsOf(LM, { date: d3, time: '13:00', covers: 2 }), [doors])
  assert.deepEqual(await limitsOf(LM, { date: d3, time: '13:30', covers: 2 }), [doors])
  assert.deepEqual(await limitsOf(LM, { date: d3, time: '12:45', covers: 2 }), [])
  await ok(owner.delete(`/api/venues/${LM.id}/schedule/overrides/${ov.id}`))

  // The 12:00 cap filled by other bookings.
  await book(LM, { date: d3, time: '12:00', covers: 4, table_ids: [LM.t1.id] })
  await book(LM, { date: d3, time: '12:00', covers: 4, table_ids: [LM.t2.id] })
  assert.deepEqual(await limitsOf(LM, { date: d3, time: '12:00', covers: 2 }), [{ code: 'covers', text: 'Over the 12:00 covers limit (full)' }])

  // Several at once, in the fixed order.
  assert.deepEqual(codes(await limitsOf(LM, { date: LM.day(5), time: '15:00', covers: 8 })), ['book_ahead', 'off_grid', 'party_size'])
  assert.deepEqual(codes(await limitsOf(LM, { date: LM.day(1), time: '12:10', covers: 7 })), ['off_grid', 'cutoff', 'party_size'])

  // moves=false: the string is not read as true.
  const noMoves = await staffSlots(LM, d3, 2, '&moves=false')
  assert.ok(noMoves.slots.length > 0 && noMoves.slots.every(s => s.moves === null), 'every moves is null')
  assert.equal((await owner.get(`/api/bookings/slots?venue_id=${LM.id}&date=${d3}&moves=maybe`)).status, 400)
})

let ED, E
test('4: an edit leaves out its own booking: unchanged is no line, its covers are counted out; another tenant\'s or venue\'s booking is 404', async () => {
  ED = await venue('Edit')
  const d3 = ED.day(3)
  E = await book(ED, { date: d3, time: '12:00', covers: 2, table_ids: [ED.t1.id], guest_name: 'Zql Edit' })
  assert.deepEqual(await limitsOf(ED, { date: d3, time: '12:00', covers: 2, booking_id: E.id }), [], 'no change')
  assert.deepEqual(codes(await limitsOf(ED, { date: d3, time: '12:00', covers: 7, booking_id: E.id })), ['party_size'])
  // 3 more at 12:00: 3 left counting the booking, 5 with its own 2 counted out.
  await book(ED, { date: d3, time: '12:00', covers: 3, table_ids: [ED.t2.id] })
  assert.deepEqual(await limitsOf(ED, { date: d3, time: '12:00', covers: 5 }), [{ code: 'covers', text: 'Over the 12:00 covers limit (3 covers left)' }], 'a new booking')
  assert.deepEqual(await limitsOf(ED, { date: d3, time: '12:00', covers: 5, booking_id: E.id }), [], 'the edit: its own 2 counted out')
  assert.deepEqual(await limitsOf(ED, { date: d3, time: '12:00', covers: 6, booking_id: E.id }), [{ code: 'covers', text: 'Over the 12:00 covers limit (5 covers left)' }])

  const theirs = await book(BV, { date: BV.day(3), time: '12:00' }, bOwner)
  assert.equal((await owner.get(`/api/bookings/limits?venue_id=${ED.id}&date=${d3}&time=12:00&covers=2&booking_id=${theirs.id}`)).status, 404, 'another tenant\'s booking')
  const elsewhere = await book(G, { date: G.day(3), time: '13:00' })
  assert.equal((await owner.get(`/api/bookings/limits?venue_id=${ED.id}&date=${d3}&time=12:00&covers=2&booking_id=${elsewhere.id}`)).status, 404, 'a booking at another venue')
  assert.equal((await owner.get(`/api/bookings/limits?venue_id=${BV.id}&date=${d3}&time=12:00&covers=2`)).status, 404, 'another tenant\'s venue')
})

test('5: a walk-in passes the time limits: a day that has passed, off the booking times, no lines', async () => {
  const dm1 = ED.day(-1)
  assert.deepEqual(await limitsOf(ED, { date: dm1, time: '12:10', covers: 2, walk_in: 'true' }), [])
  assert.deepEqual(codes(await limitsOf(ED, { date: dm1, time: '12:10', covers: 2 })), ['off_grid', 'cutoff'], 'the same time as a booking')
  assert.deepEqual(codes(await limitsOf(ED, { date: dm1, time: '12:10', covers: 9, walk_in: 'true' })), ['party_size', 'covers'], 'a walk-in still names the party and the covers')
})

// ── 6, 8 holds ─────────────────────────────────────────────

let HD, managed
test('6: a staff hold inside the cutoff for 8 is made and booked; the widget and the manage page keep the guest limits', async () => {
  HD = await venue('Holds')
  const d1 = HD.day(1), d3 = HD.day(3)
  const h = await owner.post('/api/bookings/holds', { venue_id: HD.id, table_id: HD.t3.id, starts_at: at(d1, '12:00'), covers: 8, guest_name: 'TBC' })
  assert.equal(h.status, 201, h.body.slice(0, 200))
  const b = await owner.post('/api/bookings', { hold_id: h.json.id, guest_name: 'Zql Eight' })
  assert.equal(b.status, 201, b.body.slice(0, 200))
  assert.equal(b.json.covers, 8)

  const widget = (time, covers, table) => pub('POST', `/widget-api/venues/${HD.id}/holds`, {
    starts_at: at(d1, time), covers, table_id: table.id, guest_name: 'Zql Widget', guest_email: 'widget@zql.test',
  })
  const big = await widget('13:00', 8, HD.t3)
  assert.equal(big.status, 422)
  assert.match(big.json.error, /Covers must be between 1 and 6/)
  const late = await widget('13:00', 2, HD.t1)
  assert.equal(late.status, 422)
  assert.match(late.json.error, /Booking cutoff has passed/)

  managed = await book(HD, { date: d3, time: '12:00', table_ids: [HD.t1.id], guest_name: 'Zql Managed', guest_email: 'managed@zql.test' })
  const [{ manage_token: token }] = await sql`SELECT manage_token FROM bookings WHERE id = ${managed.id}`
  const into = await pub('POST', `/manage/${token}/modify`, { date: d1, time: '12:00' })
  assert.equal(into.status, 422)
  assert.match(into.body, /Booking cutoff has passed for this slot/)
  const bigger = await pub('POST', `/manage/${token}/modify`, { covers: 8 })
  assert.equal(bigger.status, 422)
  assert.match(bigger.body, /Party size must be between 1 and 6/)
  assert.equal(new Date((await row(managed.id)).starts_at).toISOString(), at(d3, '12:00'), 'unchanged')
})

test('8: a table in use still refuses: the staff hold and /move are 409', async () => {
  const OC = await venue('Occupied')
  const d3 = OC.day(3)
  await book(OC, { date: d3, time: '12:00', table_ids: [OC.t1.id] })
  const h = await owner.post('/api/bookings/holds', { venue_id: OC.id, table_id: OC.t1.id, starts_at: at(d3, '12:00'), covers: 2, guest_name: 'TBC' })
  assert.equal(h.status, 409, h.body.slice(0, 200))
  const q = await book(OC, { date: d3, time: '12:00', table_ids: [OC.t2.id] })
  const mv = await owner.patch(`/api/bookings/${q.id}/move`, { table_id: OC.t1.id, starts_at: at(d3, '12:00') })
  assert.equal(mv.status, 409, mv.body.slice(0, 200))
  assert.equal((await row(q.id)).table_id, OC.t2.id)
})

// ── 7 Pepper ───────────────────────────────────────────────

test('7: Pepper refuses past a limit and books it with override_limits; change_booking into the cutoff; check_availability; a new email', async () => {
  const d1 = BL.day(1), d3 = BL.day(3)
  // 12:10, off the booking times.
  const offIn = { venue_id: BL.id, date: d3, time: '12:10', party_size: 2, guest_name: 'Zql Pepper Off' }
  const refused = await call('create_booking', offIn)
  assert.equal(refused.card, undefined, 'no card')
  assert.ok(refused.error, 'a refusal')
  assert.match(refused.result, /12:10 isn't one of the booking times/)
  const { card } = await call('create_booking', { ...offIn, override_limits: true })
  assert.ok(card, 'a card')
  assert.deepEqual(card.warnings, ["12:10 isn't one of the booking times"])
  assert.equal((await confirm(card.id)).items.find(i => i.id === card.id).status, 'done')
  const [off] = await sql`SELECT * FROM bookings WHERE venue_id = ${BL.id} AND guest_name = 'Zql Pepper Off'`
  assert.ok(off, 'booked')
  assert.equal(new Date(off.starts_at).toISOString(), at(d3, '12:10'), 'at 12:10 on the venue\'s clock')

  // 12:30, blocked.
  const blockedIn = { venue_id: BL.id, date: d3, time: '12:30', party_size: 2, guest_name: 'Zql Pepper Blocked' }
  const no = await call('create_booking', blockedIn)
  assert.ok(no.error && !no.card)
  assert.match(no.result, /12:30 is blocked in the schedule/)
  const yes = await call('create_booking', { ...blockedIn, override_limits: true })
  assert.deepEqual(yes.card.warnings, ['12:30 is blocked in the schedule'])
  // A free table at the time: the card names the table the hold takes, never the Unallocated row.
  const placeLine = card => card.lines.find(l => l.startsWith('Table: '))
  const unallocLine = card => card.lines.some(l => /No table yet/.test(l))
  assert.ok(placeLine(yes.card) && !unallocLine(yes.card), yes.card.lines.join(' | '))
  await confirm(yes.card.id)
  const [blocked] = await sql`SELECT b.*, t.label FROM bookings b JOIN tables t ON t.id = b.table_id WHERE b.venue_id = ${BL.id} AND b.guest_name = 'Zql Pepper Blocked'`
  assert.equal(new Date(blocked.starts_at).toISOString(), at(d3, '12:30'))
  assert.equal(placeLine(yes.card), 'Table: ' + blocked.label, 'the card\'s table is the one booked')

  // Inside the cutoff with a free table: the same.
  const cutIn = { venue_id: BL.id, date: d1, time: '12:00', party_size: 2, guest_name: 'Zql Pepper Cutoff', override_limits: true }
  const cut = await call('create_booking', cutIn)
  assert.deepEqual(cut.card.warnings, [CUTOFF])
  assert.ok(placeLine(cut.card) && !unallocLine(cut.card), cut.card.lines.join(' | '))
  await confirm(cut.card.id)
  const [inCut] = await sql`SELECT b.*, t.label, t.is_unallocated FROM bookings b JOIN tables t ON t.id = b.table_id WHERE b.venue_id = ${BL.id} AND b.guest_name = 'Zql Pepper Cutoff'`
  assert.equal(inCut.is_unallocated, false, 'on a real table')
  assert.equal(placeLine(cut.card), 'Table: ' + inCut.label)

  // change_booking into the cutoff.
  const mover = await book(BL, { date: d3, time: '13:00', table_ids: [BL.t3.id], guest_name: 'Zql Move Me' })
  const moveIn = { booking: mover.id, date: d1, time: '13:00' }
  const stop = await call('change_booking', moveIn)
  assert.ok(stop.error && !stop.card)
  assert.match(stop.result, new RegExp(CUTOFF))
  const go = await call('change_booking', { ...moveIn, override_limits: true })
  assert.ok(go.card.warnings.includes(CUTOFF), go.card.warnings.join(' | '))
  await confirm(go.card.id)
  assert.equal(new Date((await row(mover.id)).starts_at).toISOString(), at(d1, '13:00'), 'moved')

  // check_availability: past_limits has no time that has started.
  for (const date of [BL.today, d1]) {
    const r = await call('check_availability', { venue_id: BL.id, date, party_size: 2 })
    assert.ok(!r.error, r.result)
    const json = JSON.parse(r.result)
    for (const p of json.past_limits || []) {
      assert.ok(zonedInstant(date, p.time, LONDON).getTime() > Date.now(), date + ' ' + p.time + ' has started')
      assert.ok(p.limits.length > 0)
    }
    if (date === d1) {
      assert.deepEqual(json.available_times, [], 'nothing inside the limits on day+1')
      assert.ok(json.past_limits.length > 0, 'day+1 times past the cutoff')
      assert.ok(json.past_limits.every(p => p.limits.includes(CUTOFF)))
    }
  }

  // update_guest_details with a new email: the card says the confirmation goes.
  const mail = await book(BL, { date: d3, time: '13:30', table_ids: [BL.t2.id], guest_name: 'Zql Mail Change' })
  await settle()
  const before = (await jobsFor(mail.id, 'confirmation')).length
  const g = await call('update_guest_details', { booking: mail.id, guest_email: 'zql.new@zql.test' })
  assert.ok(g.card, g.result)
  assert.ok(g.card.lines.includes('The booking confirmation is emailed to zql.new@zql.test.'), g.card.lines.join(' | '))
  await confirm(g.card.id, { word: 'Change' })
  await settle()
  const conf = await jobsFor(mail.id, 'confirmation')
  assert.equal(conf.length, before + 1, 'a confirmation job')
  assert.ok(conf.some(j => j.data.guestEmail === 'zql.new@zql.test'))
})

// ── 9-10 venue checks and joined tables ──────────────────────

test('9: 171: a hold or /tables naming another venue\'s place is 422; /notes answers the row on the socket; a joined /move checks every table', async () => {
  const V9 = await venue('Checks')
  const W9 = await venue('Checks Other')
  const d3 = V9.day(3)
  const combo = await ok(owner.post(`/api/venues/${V9.id}/combinations`, { name: 'Zql pair', table_ids: [V9.t1.id, V9.t2.id], min_covers: 3, max_covers: 8 }))
  const theirCombo = await ok(owner.post(`/api/venues/${W9.id}/combinations`, { name: 'Zql other pair', table_ids: [W9.t1.id, W9.t2.id], min_covers: 3, max_covers: 8 }))

  const h = await owner.post('/api/bookings/holds', { venue_id: V9.id, table_id: W9.t1.id, starts_at: at(d3, '12:00'), covers: 2, guest_name: 'TBC' })
  assert.equal(h.status, 422)
  assert.equal(h.json.error, 'That table is not at this venue')

  const k = await book(V9, { date: d3, time: '12:00', table_ids: [V9.t3.id], guest_name: 'Zql Notes' })
  const ws = await socket(V9.id)
  try {
    const n = await ok(owner.patch(`/api/bookings/${k.id}/notes`, { operator_notes: 'Zql window seat' }))
    assert.equal(n.id, k.id)
    assert.equal(n.operator_notes, 'Zql window seat')
    for (const key of ['venue_id', 'starts_at', 'ends_at', 'guest_name', 'table_id', 'status']) assert.ok(key in n, 'the whole row: ' + key)
    const msg = await waitFor(() => ws.got.find(m => m.type === 'booking.updated' && m.data?.id === k.id), 'booking.updated')
    assert.equal(msg.data.operator_notes, 'Zql window seat')
    assert.ok(!hasKey(msg, 'manage_token'))
  } finally { await ws.close() }

  for (const [what, body] of [
    ['several tables', { table_ids: [W9.t1.id, W9.t2.id] }],
    ['one table', { table_id: W9.t1.id }],
    ['one table in table_ids', { table_ids: [W9.t1.id] }],
    ['a combination', { combination_id: theirCombo.id }],
  ]) {
    const r = await owner.patch(`/api/bookings/${k.id}/tables`, body)
    assert.equal(r.status, 422, what + ': ' + r.body.slice(0, 160))
    assert.equal(r.json.error, 'That table is not at this venue', what)
  }
  assert.equal((await row(k.id)).table_id, V9.t3.id, 'nothing changed')

  const joined = await ok(owner.patch(`/api/bookings/${k.id}/tables`, { table_ids: [V9.t2.id, V9.t1.id] }))
  assert.equal(joined.combination_id, combo.id, 'the venue\'s combination reused')
  const [{ n: combos }] = await sql`SELECT count(*)::int AS n FROM table_combinations WHERE venue_id = ${V9.id}`
  assert.equal(combos, 1, 'none added')

  // T2 busy at 13:30: the joined booking can't move there on its first table.
  await book(V9, { date: d3, time: '13:30', table_ids: [V9.t2.id] })
  const mv = await owner.patch(`/api/bookings/${k.id}/move`, { table_id: joined.table_id, starts_at: at(d3, '13:30') })
  assert.equal(mv.status, 409, mv.body.slice(0, 200))
  const still = await row(k.id)
  assert.equal(new Date(still.starts_at).toISOString(), at(d3, '12:00'))
  assert.equal(still.combination_id, combo.id)
})

test('10: 164: /tables with two tables not combined adds the combination; the same two again reuse it', async () => {
  const V10 = await venue('Joins')
  const d3 = V10.day(3)
  const first = await book(V10, { date: d3, time: '12:00', table_ids: [V10.t3.id] })
  const a = await ok(owner.patch(`/api/bookings/${first.id}/tables`, { table_ids: [V10.t3.id, V10.t1.id] }))
  const all = await sql`SELECT * FROM table_combinations WHERE venue_id = ${V10.id}`
  assert.equal(all.length, 1, 'added')
  assert.equal(a.combination_id, all[0].id)
  assert.equal(all[0].name, 'T1 + T3', 'floor order')
  assert.deepEqual([all[0].min_covers, all[0].max_covers, all[0].is_active], [11, 12, true])
  assert.equal(a.table_id, V10.t1.id, 'the first table in floor order')
  const second = await book(V10, { date: d3, time: '13:30', table_ids: [V10.t2.id] })
  const b = await ok(owner.patch(`/api/bookings/${second.id}/tables`, { table_ids: [V10.t1.id, V10.t3.id] }))
  assert.equal(b.combination_id, all[0].id, 'reused')
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM table_combinations WHERE venue_id = ${V10.id}`
  assert.equal(n, 1)
})

// ── 11 staff emails ─────────────────────────────────────────

test('11: 165: the tick sends the change, the reminder follows the move, a new email gets the confirmation, the venue\'s clock', async () => {
  const EM = await venue('Emails')
  const d3 = EM.day(3), dm1 = EM.day(-1)
  for (const v of [EM, NY]) {
    await ok(owner.post(`/api/email-templates/settings/${v.id}`, { email_provider: 'sendgrid', provider_api_key: 'SG.bk2-test', from_name: 'Zql', from_email: 'hello@zql.example' }))
  }

  // /move: notify queues one modification; without it none.
  const r = await book(EM, { date: d3, time: '12:00', table_ids: [EM.t1.id], guest_email: 'r@zql.test' })
  await ok(owner.patch(`/api/bookings/${r.id}/move`, { table_id: EM.t1.id, starts_at: at(d3, '12:15') }))
  await settle()
  assert.equal((await jobsFor(r.id, 'modification')).length, 0, 'no tick, no email')
  await ok(owner.patch(`/api/bookings/${r.id}/move`, { table_id: EM.t1.id, starts_at: at(d3, '12:30'), notify: true }))
  await settle()
  assert.equal((await jobsFor(r.id, 'modification')).length, 1, 'the tick: one modification')

  // The reminder follows a move: a new job id, the old gone, reminder_sent_at cleared.
  const s = await book(EM, { date: d3, time: '12:00', table_ids: [EM.t2.id], guest_email: 's@zql.test' })
  await settle()
  const first = await jobsFor(s.id, 'reminder')
  assert.deepEqual(first.map(j => j.id), [reminderJobId(s.id, s.starts_at)])
  assert.equal(first[0].data.startsAt, at(d3, '12:00'))
  await sql`UPDATE bookings SET reminder_sent_at = now() WHERE id = ${s.id}`
  await ok(owner.patch(`/api/bookings/${s.id}/move`, { table_id: EM.t2.id, starts_at: at(d3, '13:00') }))
  await settle()
  const moved = await jobsFor(s.id, 'reminder')
  assert.deepEqual(moved.map(j => j.id), [reminderJobId(s.id, at(d3, '13:00'))], 'the new start\'s job only')
  assert.equal(moved[0].data.startsAt, at(d3, '13:00'))
  assert.equal(await notificationQueue.getJob(reminderJobId(s.id, at(d3, '12:00'))), undefined, 'the old job removed')
  assert.equal((await row(s.id)).reminder_sent_at, null, 'its reminder is still to send')

  // A reminder for another start, or with none, is skipped as moved.
  const job = data => processEmailJob({ data: { bookingId: s.id, tenantId: ids.a, venueId: EM.id, type: 'reminder', ...data }, log: () => {} })
  assert.deepEqual(await job({ startsAt: at(d3, '12:00') }), { status: 'skipped', reason: 'moved' })
  assert.deepEqual(await job({}), { status: 'skipped', reason: 'moved' })
  assert.equal((await row(s.id)).reminder_sent_at, null)
  const sentBefore = sent.length
  const done = await job({ startsAt: at(d3, '13:00') })
  assert.notEqual(done.status, 'skipped', JSON.stringify(done))
  assert.equal(sent.length, sentBefore + 1)
  assert.ok((await row(s.id)).reminder_sent_at, 'the reminder for its start is sent and marked')

  // A staff booking that has started gets no reminder (hold and confirm, and admin-override).
  const lateHeld = await holdAndBook(EM, { table: EM.t3, date: dm1, time: '12:00', guest_email: 'late@zql.test' })
  const lateBooked = await book(EM, { date: dm1, time: '13:00', table_ids: [EM.t1.id], guest_email: 'late2@zql.test' })
  await settle()
  assert.equal((await jobsFor(lateHeld.id, 'reminder')).length, 0, 'held and confirmed')
  assert.equal((await jobsFor(lateBooked.id, 'reminder')).length, 0, 'admin-override')

  // /guest: a new email with send_confirmation gets the confirmation, not the change.
  const u = await book(EM, { date: d3, time: '13:30', table_ids: [EM.t3.id], guest_email: 'u@zql.test', guest_name: 'Zql Mailer' })
  await settle()
  const [{ manage_token: token }] = await sql`SELECT manage_token FROM bookings WHERE id = ${u.id}`
  const c0 = (await jobsFor(u.id, 'confirmation')).length
  await ok(owner.patch(`/api/bookings/${u.id}/guest`, { guest_email: 'u2@zql.test', send_confirmation: true, notify: true }))
  await settle()
  const conf = await jobsFor(u.id, 'confirmation')
  assert.equal(conf.length, c0 + 1)
  assert.ok(conf.some(j => j.data.guestEmail === 'u2@zql.test'))
  assert.equal((await jobsFor(u.id, 'modification')).length, 0, 'no modification with it')
  assert.equal((await row(u.id)).manage_token, token, 'the manage link is unchanged')

  // /guest writes only its listed columns (notify and send_confirmation aren't columns).
  const was = await row(u.id)
  await ok(owner.patch(`/api/bookings/${u.id}/guest`, { guest_phone: '07700 900999', notify: true, send_confirmation: true }))
  const now = await row(u.id)
  assert.equal(now.guest_phone, '07700 900999')
  for (const key of Object.keys(was)) {
    if (['guest_phone', 'updated_at'].includes(key)) continue
    assert.deepEqual(now[key], was[key], key)
  }

  // New York's 20:00 booking reads 20:00, and the booking's own name after an edit.
  const w = await book(NY, { date: NY.day(3), time: '20:00', table_ids: [NY.t1.id], guest_name: 'Zql First', guest_email: 'ny@zql.test' })
  await waitFor(async () => (await row(w.id)).customer_id, 'the customer link')
  await ok(owner.patch(`/api/bookings/${w.id}/guest`, { guest_name: 'Zql Second' }))
  const [cust] = await sql`SELECT name FROM customers WHERE id = ${(await row(w.id)).customer_id}`
  assert.equal(cust.name, 'Zql First', 'the customer keeps its name')
  const n0 = sent.length
  await processEmailJob({ data: { bookingId: w.id, tenantId: ids.a, venueId: NY.id, type: 'confirmation' }, log: () => {} })
  assert.equal(sent.length, n0 + 1)
  const mailBody = sent.at(-1).raw
  assert.ok(mailBody.includes('20:00'), 'New York\'s 20:00')
  assert.ok(mailBody.includes('Zql Second') && !mailBody.includes('Zql First'), 'the booking\'s own name')
})

// ── 12 customer links ───────────────────────────────────────

test('12: 166, 747: a staff booking links its customer by email, or by phone, made when nobody has it; never a guest booking by phone', async () => {
  const CU = await venue('Customers')
  const d5 = CU.day(5), d3 = CU.day(3)
  const customerOf = async id => (await row(id)).customer_id
  const linked = id => waitFor(() => customerOf(id), 'the customer link')
  const none = async id => { await settle(450); assert.equal(await customerOf(id), null) }

  // A new email links (made if new).
  const n1 = await book(CU, { date: d5, time: '12:00', guest_name: 'TBC' })
  const e1 = await ok(owner.patch(`/api/bookings/${n1.id}/guest`, { guest_email: 'cust.new@zql.test' }))
  assert.ok(e1.customer_id)
  const [c1] = await sql`SELECT email FROM customers WHERE id = ${e1.customer_id}`
  assert.equal(c1.email, 'cust.new@zql.test')

  // An existing customer is linked and left as it is.
  const known = await book(CU, { date: d5, time: '12:15', guest_name: 'Zql Known', guest_email: 'known@zql.test', guest_phone: '07700 900321' })
  const kId = await linked(known.id)
  const n2 = await book(CU, { date: d5, time: '12:30', guest_name: 'TBC' })
  const e2 = await ok(owner.patch(`/api/bookings/${n2.id}/guest`, { guest_email: 'known@zql.test' }))
  assert.equal(e2.customer_id, kId)
  const [k] = await sql`SELECT name, phone FROM customers WHERE id = ${kId}`
  assert.deepEqual([k.name, k.phone], ['Zql Known', '07700 900321'], 'unchanged by the TBC booking')
  // A cleared email keeps the link.
  const e3 = await ok(owner.patch(`/api/bookings/${n2.id}/guest`, { guest_email: '' }))
  assert.equal(e3.guest_email, null)
  assert.equal(e3.customer_id, kId)

  // By phone: the one customer with the same number.
  const ph = await book(CU, { date: d5, time: '12:45', guest_name: 'Zql Phone', guest_email: 'phone@zql.test', guest_phone: '+44 7700 900461' })
  const phId = await linked(ph.id)
  const p1 = await book(CU, { date: d5, time: '13:00', guest_name: 'Zql No Mail', guest_phone: '07700 900461' })
  assert.equal(await linked(p1.id), phId, 'admin-override')
  const p2 = await holdAndBook(CU, { table: CU.t3, date: d5, time: '13:15', guest_name: 'Zql No Mail Held', guest_phone: '07700 900461' })
  assert.equal(await linked(p2.id), phId, 'hold and confirm')
  // An email and no phone keeps the customer's phone.
  const p3 = await holdAndBook(CU, { table: CU.t2, date: d5, time: '13:30', guest_name: 'Zql Phone', guest_email: 'phone@zql.test' })
  assert.equal(await linked(p3.id), phId)
  const [phc] = await sql`SELECT phone FROM customers WHERE id = ${phId}`
  assert.equal(phc.phone, '+44 7700 900461')

  // No link: two customers with the number, 6 digits. Nobody with it (an anonymised one doesn't count): a new customer (747).
  await linked((await book(CU, { date: d5, time: '13:45', guest_name: 'Zql Dup One', guest_email: 'dup1@zql.test', guest_phone: '+44 7700 900462' })).id)
  await linked((await book(CU, { date: d5, time: '14:00', guest_name: 'Zql Dup Two', guest_email: 'dup2@zql.test', guest_phone: '07700 900462' })).id)
  await none((await book(CU, { date: d5, time: '12:00', guest_name: 'Zql Which', guest_phone: '07700 900462' })).id)
  await none((await book(CU, { date: d5, time: '12:00', guest_name: 'Zql Short', guest_phone: '900461' })).id)
  const gone = await linked((await book(CU, { date: d5, time: '12:00', guest_name: 'Zql Gone', guest_email: 'gone@zql.test', guest_phone: '+44 7700 900463' })).id)
  await sql`UPDATE customers SET is_anonymised = true WHERE id = ${gone}`
  const ghost = await linked((await book(CU, { date: d5, time: '12:00', guest_name: 'Zql Ghost', guest_phone: '07700 900463' })).id)
  assert.notEqual(ghost, gone, 'the person who asked to be forgotten is not found again')

  // The widget's booking with no email and the phone: no link (the guest path is unchanged).
  const h = await pub('POST', `/widget-api/venues/${CU.id}/holds`, {
    starts_at: at(d3, '12:00'), covers: 2, table_id: CU.t3.id, guest_name: 'Zql Web', guest_phone: '07700 900461',
  })
  assert.equal(h.status, 201, h.body.slice(0, 200))
  const wb = await pub('POST', `/widget-api/venues/${CU.id}/holds/${h.json.hold_id ?? h.json.id}/confirm`, {})
  assert.ok(wb.status < 300, wb.body.slice(0, 200))
  const [web] = await sql`SELECT id FROM bookings WHERE venue_id = ${CU.id} AND guest_name = 'Zql Web'`
  await none(web.id)
})

// ── 13 no manage link ───────────────────────────────────────

test('13: 167: no staff answer or socket message carries the guest\'s manage link', async () => {
  const TK = await venue('Tokens')
  const d3 = TK.day(3)
  const ws = await socket(TK.id)
  try {
    const answers = {}
    const h = await ok(owner.post('/api/bookings/holds', { venue_id: TK.id, table_id: TK.t1.id, starts_at: at(d3, '12:00'), covers: 2, guest_name: 'TBC' }))
    answers.holds = h
    const b = await ok(owner.post('/api/bookings', { hold_id: h.id, guest_name: 'Zql Token', guest_email: 'token@zql.test' }))
    answers.confirm = b
    assert.ok((await row(b.id)).manage_token, 'the booking has one')
    answers.override = await book(TK, { date: d3, time: '13:30', table_ids: [TK.t3.id], guest_email: 'token2@zql.test' })
    answers.list = await ok(owner.get(`/api/bookings?venue_id=${TK.id}&date=${d3}`))
    assert.ok(answers.list.length >= 2)
    answers.one = await ok(owner.get(`/api/bookings/${b.id}`))
    answers.move = await ok(owner.patch(`/api/bookings/${b.id}/move`, { table_id: TK.t1.id, starts_at: at(d3, '12:15') }))
    answers.guest = await ok(owner.patch(`/api/bookings/${b.id}/guest`, { guest_name: 'Zql Token Two' }))
    answers.duration = await ok(owner.patch(`/api/bookings/${b.id}/duration`, { ends_at: at(d3, '13:30') }))
    answers.tables = await ok(owner.patch(`/api/bookings/${b.id}/tables`, { table_id: TK.t2.id }))
    answers.relocate = await ok(owner.patch(`/api/bookings/${b.id}/relocate`, { target_table_id: TK.t1.id }))
    answers.notes = await ok(owner.patch(`/api/bookings/${b.id}/notes`, { operator_notes: 'Zql' }))
    answers.status = await ok(owner.patch(`/api/bookings/${b.id}/status`, { status: 'confirmed' }))
    answers.lock = await ok(owner.patch(`/api/bookings/${b.id}/lock`, { locked: true }))
    answers.slots = await staffSlots(TK, d3)
    for (const [what, json] of Object.entries(answers)) assert.ok(!hasKey(json, 'manage_token'), what)
    await waitFor(() => ws.got.filter(m => m.type?.startsWith('booking.')).length >= 8, 'the socket messages')
    assert.ok(!ws.got.some(m => hasKey(m, 'manage_token')), 'the socket')
  } finally { await ws.close() }
})

// ── 14 venue zones ──────────────────────────────────────────

test('14: 170: a venue\'s zone is stored as Postgres names it, one neither knows is 422; 345 does the same to the stored ones', async () => {
  const v = await ok(owner.post('/api/venues', { name: 'Zql Zone', slug: 'zql-zone', timezone: 'europe/london' }))
  assert.equal(v.timezone, 'Europe/London')
  for (const tz of ['+01:00', 'Mars/Base']) {
    const r = await owner.post('/api/venues', { name: 'Zql Bad Zone', slug: 'zql-bad-zone', timezone: tz })
    assert.equal(r.status, 422, tz)
    const p = await owner.patch(`/api/venues/${v.id}`, { timezone: tz })
    assert.equal(p.status, 422, 'PATCH ' + tz)
  }
  const p = await ok(owner.patch(`/api/venues/${v.id}`, { timezone: 'america/new_york' }))
  assert.equal(p.timezone, 'America/New_York')

  // 345's UPDATE, in a transaction that is rolled back (RLS is forced: system mode).
  const a = await ok(owner.post('/api/venues', { name: 'Zql Zone A', slug: 'zql-zone-a', timezone: LONDON }))
  const b = await ok(owner.post('/api/venues', { name: 'Zql Zone B', slug: 'zql-zone-b', timezone: LONDON }))
  const file = fs.readFileSync(path.join(ROOT, 'migrations/345_bookings_venue_zones.sql'), 'utf8')
  const ROLLBACK = new Error('roll back')
  let after = null
  await withSystem(async tx => {
    await tx`UPDATE venues SET timezone = 'europe/london' WHERE id = ${v.id}`
    await tx`UPDATE venues SET timezone = '+01:00' WHERE id = ${a.id}`
    await tx`UPDATE venues SET timezone = 'Mars/Base' WHERE id = ${b.id}`
    await tx.unsafe(file)
    after = await tx`SELECT id, timezone FROM venues WHERE id IN (${v.id}, ${a.id}, ${b.id})`
    throw ROLLBACK
  }).catch(e => { if (e !== ROLLBACK) throw e })
  const zone = id => after.find(r => r.id === id).timezone
  assert.deepEqual([zone(v.id), zone(a.id), zone(b.id)], ['Europe/London', 'UTC', 'UTC'])
  const kept = await sql`SELECT id, timezone FROM venues WHERE id IN (${v.id}, ${a.id}, ${b.id})`
  assert.deepEqual(kept.map(r => r.timezone).sort(), ['America/New_York', LONDON, LONDON].sort(), 'rolled back')
})

// ── 16 admin-override on the venue's clock ────────────────────

test('16: 168: admin-override takes the venue\'s date and time; starts_at alone is 400; displace_conflicts is ignored', async () => {
  const d3 = NY.day(3)
  const b = await book(NY, { date: d3, time: '12:10', table_ids: [NY.t2.id] })
  assert.equal(new Date(b.starts_at).toISOString(), at(d3, '12:10', NEW_YORK))
  assert.equal(hm(b.starts_at, NEW_YORK), '12:10')
  assert.equal(dayOf(b.starts_at, NEW_YORK), d3)

  const old = await owner.post('/api/bookings/admin-override', { venue_id: NY.id, starts_at: at(d3, '12:10', NEW_YORK), covers: 2, table_ids: [], guest_name: 'Zql Old' })
  assert.equal(old.status, 400)

  const first = await book(NY, { date: d3, time: '13:00', table_ids: [NY.t3.id], guest_name: 'Zql First In' })
  const second = await book(NY, { date: d3, time: '13:00', table_ids: [NY.t3.id], guest_name: 'Zql Second In', displace_conflicts: true })
  const was = await row(first.id)
  assert.equal(was.table_id, NY.t3.id, 'nothing moved')
  assert.equal(new Date(was.starts_at).toISOString(), at(d3, '13:00', NEW_YORK))
  assert.equal((await row(second.id)).table_id, NY.t3.id)
})

test('17: the drawer\'s guest edit (its own day and time, covers raised) names the party size only', async () => {
  const [{ d, t }] = await sql`SELECT to_char(starts_at AT TIME ZONE ${LONDON}, 'YYYY-MM-DD') AS d, to_char(starts_at AT TIME ZONE ${LONDON}, 'HH24:MI') AS t FROM bookings WHERE id = ${managed.id}`
  assert.deepEqual(await limitsOf(HD, { date: d, time: t, covers: 7, booking_id: managed.id }), [{ code: 'party_size', text: '7 people is over the usual 1 to 6 per booking' }])
})

// ── 15 View ─────────────────────────────────────────────────

test('15: View reads the grid and the limits, and changes nothing', async () => {
  const d3 = ED.day(3)
  assert.equal((await viewer.get(`/api/bookings/limits?venue_id=${ED.id}&date=${d3}&time=12:00&covers=2`)).status, 200)
  assert.equal((await viewer.get(`/api/bookings/slots?venue_id=${ED.id}&date=${d3}&covers=2`)).status, 200)
  const writes = [
    ['POST', '/api/bookings/holds', { venue_id: ED.id, table_id: ED.t3.id, starts_at: at(d3, '13:00'), covers: 2, guest_name: 'TBC' }],
    ['POST', '/api/bookings', { hold_id: E.id }],
    ['POST', '/api/bookings/admin-override', { venue_id: ED.id, date: d3, time: '13:00', covers: 2, table_ids: [], guest_name: 'Zql View' }],
    ['PATCH', `/api/bookings/${E.id}/move`, { table_id: ED.t1.id, starts_at: at(d3, '13:00') }],
    ['PATCH', `/api/bookings/${E.id}/guest`, { guest_name: 'Zql View' }],
    ['PATCH', `/api/bookings/${E.id}/duration`, { ends_at: at(d3, '14:00') }],
    ['PATCH', `/api/bookings/${E.id}/tables`, { table_id: ED.t3.id }],
    ['PATCH', `/api/bookings/${E.id}/relocate`, { target_table_id: ED.t3.id }],
    ['PATCH', `/api/bookings/${E.id}/notes`, { operator_notes: 'Zql' }],
    ['PATCH', `/api/bookings/${E.id}/status`, { status: 'cancelled' }],
    ['PATCH', `/api/bookings/${E.id}/lock`, { locked: true }],
    ['DELETE', `/api/bookings/${E.id}`, undefined],
  ]
  for (const [method, url, body] of writes) {
    const r = await viewer.request(method, url, body)
    assert.equal(r.status, 403, method + ' ' + url + ': ' + r.status)
  }
  const still = await row(E.id)
  assert.equal(still.guest_name, 'Zql Edit')
  assert.equal(still.status, 'confirmed')
})

// ── 18-21 the review fixes ──────────────────────────────────

test('18: the office guest step: /limits leaves out the staff member\'s own hold (hold_id); another tenant\'s or venue\'s hold is 404', async () => {
  const HL = await venue('Held')
  const d3 = HL.day(3)
  assert.deepEqual(await limitsOf(HL, { date: d3, time: '12:00', covers: 5 }), [], 'nothing at 12:00 yet')
  const h = await ok(owner.post('/api/bookings/holds', { venue_id: HL.id, table_id: HL.t3.id, starts_at: at(d3, '12:00'), covers: 5, guest_name: 'TBC' }), 'hold of 5')
  assert.deepEqual(await limitsOf(HL, { date: d3, time: '12:00', covers: 5 }), [{ code: 'covers', text: 'Over the 12:00 covers limit (3 covers left)' }], 'someone else asking: the hold counts')
  assert.deepEqual(await limitsOf(HL, { date: d3, time: '12:00', covers: 5, hold_id: h.id }), [], 'the guest step of the hold: it fits')
  // Another booking of 2, the guest step raised to 7: 6 covers left, not 1.
  await book(HL, { date: d3, time: '12:00', covers: 2, table_ids: [HL.t1.id] })
  assert.deepEqual(await limitsOf(HL, { date: d3, time: '12:00', covers: 6, hold_id: h.id }), [], '6 of 6 left')
  assert.deepEqual(await limitsOf(HL, { date: d3, time: '12:00', covers: 7, hold_id: h.id }), [
    { code: 'party_size', text: '7 people is over the usual 1 to 6 per booking' },
    { code: 'covers', text: 'Over the 12:00 covers limit (6 covers left)' },
  ])
  const q = { date: d3, time: '12:00', covers: 2 }
  const theirs = await ok(bOwner.post('/api/bookings/holds', { venue_id: BV.id, table_id: BV.t1.id, starts_at: at(BV.day(3), '12:00'), covers: 2, guest_name: 'TBC' }), 'B\'s hold')
  assert.equal((await owner.get(`/api/bookings/limits?venue_id=${HL.id}&` + new URLSearchParams({ ...q, hold_id: theirs.id }))).status, 404, 'another tenant\'s hold')
  const elsewhere = await ok(owner.post('/api/bookings/holds', { venue_id: G.id, table_id: G.t2.id, starts_at: at(G.day(3), '12:00'), covers: 2, guest_name: 'TBC' }), 'a hold at G')
  const r = await owner.get(`/api/bookings/limits?venue_id=${HL.id}&` + new URLSearchParams({ ...q, hold_id: elsewhere.id }))
  assert.equal(r.status, 404, 'a hold at another venue')
  assert.match(r.body, /Hold not found/)
  await ok(owner.delete(`/api/bookings/holds/${elsewhere.id}`))
})

test('19: the drawer\'s date and time save: one /move with the new start and end and one email; an end before the start is 422 and changes nothing', async () => {
  const DT = await venue('Date Time')
  await ok(owner.post(`/api/email-templates/settings/${DT.id}`, { email_provider: 'sendgrid', provider_api_key: 'SG.bk2-test', from_name: 'Zql', from_email: 'hello@zql.example' }))
  const d3 = DT.day(3), d4 = DT.day(4)
  const b = await book(DT, { date: d3, time: '12:00', table_ids: [DT.t1.id], guest_email: 'dt@zql.test' })
  await settle()
  // A later day and a longer end, as the drawer sends them: the end on the new day.
  const moved = await ok(owner.patch(`/api/bookings/${b.id}/move`, { table_id: DT.t1.id, starts_at: at(d4, '12:00'), ends_at: at(d4, '13:30'), notify: true }), 'move with an end')
  assert.equal(new Date(moved.starts_at).toISOString(), at(d4, '12:00'))
  assert.equal(new Date(moved.ends_at).toISOString(), at(d4, '13:30'), 'the new end, on the new day')
  await settle()
  assert.equal((await jobsFor(b.id, 'modification')).length, 1, 'one email carries the whole change')
  // An earlier day: never a day-long booking.
  const back = await ok(owner.patch(`/api/bookings/${b.id}/move`, { table_id: DT.t1.id, starts_at: at(d3, '12:00'), ends_at: at(d3, '13:00') }), 'move back')
  assert.equal(new Date(back.ends_at).getTime() - new Date(back.starts_at).getTime(), 60 * 60_000)
  // An end at or before the start: 422, and the booking stays as it was.
  const bad = await owner.patch(`/api/bookings/${b.id}/move`, { table_id: DT.t1.id, starts_at: at(d4, '12:00'), ends_at: at(d3, '13:00'), notify: true })
  assert.equal(bad.status, 422, bad.body.slice(0, 200))
  assert.match(bad.json.error, /ends_at must be after starts_at/)
  const still = await row(b.id)
  assert.equal(new Date(still.starts_at).toISOString(), at(d3, '12:00'), 'not moved')
  assert.equal(new Date(still.ends_at).toISOString(), at(d3, '13:00'))
  // Without ends_at a move keeps the booking's length, as before.
  const kept = await ok(owner.patch(`/api/bookings/${b.id}/move`, { table_id: DT.t1.id, starts_at: at(d3, '13:00') }), 'move alone')
  assert.equal(new Date(kept.ends_at).toISOString(), at(d3, '14:00'))
})

test('20: a date or time that is not real is 400 on /slots, /limits and admin-override, never a 500 or a day rolled on', async () => {
  const d3 = G.day(3)
  const get = q => owner.get('/api/bookings/' + q)
  for (const [what, r] of [
    ['/slots month 13', await get(`slots?venue_id=${G.id}&date=2026-13-01&covers=2`)],
    ['/limits month 13', await get(`limits?venue_id=${G.id}&date=2026-13-01&time=12:00&covers=2`)],
    ['/limits 30 February', await get(`limits?venue_id=${G.id}&date=2026-02-30&time=12:00&covers=2`)],
    ['/limits 25:00', await get(`limits?venue_id=${G.id}&date=${d3}&time=25:00&covers=2`)],
    ['/limits 12:60', await get(`limits?venue_id=${G.id}&date=${d3}&time=12:60&covers=2`)],
  ]) assert.equal(r.status, 400, what + ': ' + r.status + ' ' + r.body.slice(0, 120))
  const n0 = (await sql`SELECT count(*)::int AS n FROM bookings WHERE venue_id = ${G.id}`)[0].n
  for (const [date, time] of [['2026-02-30', '12:00'], ['2026-13-01', '12:00'], [d3, '25:00']]) {
    const r = await owner.post('/api/bookings/admin-override', { venue_id: G.id, date, time, covers: 2, table_ids: [], guest_name: 'Zql Not Real' })
    assert.equal(r.status, 400, date + ' ' + time + ': ' + r.status + ' ' + r.body.slice(0, 120))
  }
  assert.equal((await sql`SELECT count(*)::int AS n FROM bookings WHERE venue_id = ${G.id}`)[0].n, n0, 'nothing booked')
})

test('21: comboForTables() filters the tenant itself: in system mode another tenant\'s tables are not at the venue', async () => {
  const CB = await venue('Combos')
  const n0 = (await sql`SELECT count(*)::int AS n FROM table_combinations WHERE venue_id = ${CB.id}`)[0].n
  await assert.rejects(
    withSystem(tx => comboForTables(tx, ids.b, CB.id, [CB.t1.id, CB.t2.id])),
    e => e.statusCode === 422 && /not at this venue/.test(e.message),
  )
  assert.equal((await sql`SELECT count(*)::int AS n FROM table_combinations WHERE venue_id = ${CB.id}`)[0].n, n0, 'nothing added')
  const made = await withSystem(tx => comboForTables(tx, ids.a, CB.id, [CB.t1.id, CB.t2.id]))
  assert.equal(made.added, true)
  const [c] = await sql`SELECT tenant_id, name FROM table_combinations WHERE id = ${made.combinationId}`
  assert.equal(c.tenant_id, ids.a)
  assert.equal(c.name, 'T1 + T2')
})

// ── 22-24 PR B: the walk-in marker, who moves, the phone's extras ──

test('22: 169: walk_in on admin-override and on the confirm marks the source walk_in, Walk In when no name is given; the name alone marks nothing', async () => {
  const WK = await venue('Walk In')
  const d3 = WK.day(3)
  const seated = await ok(owner.post('/api/bookings/admin-override', {
    venue_id: WK.id, date: d3, time: '12:00', covers: 2, table_ids: [WK.t1.id], status: 'seated', walk_in: true,
  }), 'a walk-in with no name')
  assert.deepEqual([seated.source, seated.guest_name, seated.status], ['walk_in', 'Walk In', 'seated'])
  const named = await book(WK, { date: d3, time: '12:15', table_ids: [WK.t2.id], guest_name: 'Zql Named', walk_in: true })
  assert.deepEqual([named.source, named.guest_name], ['walk_in', 'Zql Named'])
  const byName = await book(WK, { date: d3, time: '12:30', table_ids: [WK.t3.id], guest_name: 'Walk In' })
  assert.equal(byName.source, null, 'a booking named Walk In is not a walk-in')
  const no = await book(WK, { date: d3, time: '13:00', table_ids: [WK.t1.id], walk_in: false })
  assert.equal(no.source, null)
  const noName = await owner.post('/api/bookings/admin-override', { venue_id: WK.id, date: d3, time: '13:15', covers: 2, table_ids: [] })
  assert.equal(noName.status, 400, 'a name, or walk_in')

  // The confirm of a staff hold: the walk-in's name, unless one is given.
  const hold = (table, time) => ok(owner.post('/api/bookings/holds', { venue_id: WK.id, table_id: table.id, starts_at: at(d3, time), covers: 2, guest_name: 'TBC' }), 'hold ' + time)
  const c = await ok(owner.post('/api/bookings', { hold_id: (await hold(WK.t3, '13:30')).id, walk_in: true }), 'confirm a walk-in')
  assert.deepEqual([c.source, c.guest_name], ['walk_in', 'Walk In'])
  const cn = await ok(owner.post('/api/bookings', { hold_id: (await hold(WK.t1, '14:00')).id, walk_in: true, guest_name: 'Zql Came In' }), 'confirm a named walk-in')
  assert.deepEqual([cn.source, cn.guest_name], ['walk_in', 'Zql Came In'])
  const plain = await holdAndBook(WK, { table: WK.t2, date: d3, time: '13:30' })
  assert.deepEqual([plain.source, plain.guest_name], [null, 'Zql Held'], 'a confirm without it as before')

  // The day's list carries the source (the screens' chip reads it).
  const list = await ok(owner.get(`/api/bookings?venue_id=${WK.id}&date=${d3}`))
  const sources = Object.fromEntries(list.map(b => [b.id, b.source ?? null]))
  assert.deepEqual([sources[seated.id], sources[c.id], sources[byName.id]], ['walk_in', 'walk_in', null])
})

test('23: 174: a time free if others move names who moves, from and to; the move_others hold answers who moved; a time that came free answers moved: []', async () => {
  const WM = await venue('Who Moves')
  const t4 = await ok(owner.post(`/api/venues/${WM.id}/tables`, { label: 'T4', min_covers: 2, max_covers: 4 }), 'table T4')
  const c12 = await ok(owner.post(`/api/venues/${WM.id}/combinations`, { name: 'Zql pair', table_ids: [WM.t1.id, WM.t2.id], min_covers: 5, max_covers: 8 }), 'T1 + T2')
  const d3 = WM.day(3)
  // A party of 6: T3 has Lee, T1 + T2 has Smith on T1, who can go to T4.
  await book(WM, { date: d3, time: '12:00', table_ids: [WM.t3.id], guest_name: 'Zql Lee' })
  const smith = await book(WM, { date: d3, time: '12:00', table_ids: [WM.t1.id], guest_name: 'Zql Smith' })
  const slotAt = async time => (await staffSlots(WM, d3, 6)).slots.find(s => hm(s.slot_time) === time)
  const noon = await slotAt('12:00')
  assert.ok(!noon.table_id && !noon.combination_id, 'no free place')
  assert.deepEqual(noon.moves, { combination_id: c12.id, bookings: [{ guest_name: 'Zql Smith', covers: 2, from: 'T1', to: 'T4' }] })
  assert.equal((await staffSlots(WM, d3, 6, '&moves=false')).slots.find(s => hm(s.slot_time) === '12:00').moves, null, 'moves=false')

  const h = await ok(owner.post('/api/bookings/holds', {
    venue_id: WM.id, combination_id: c12.id, starts_at: noon.slot_time, covers: 6, guest_name: 'TBC', move_others: true,
  }), 'the hold, moving Smith')
  assert.deepEqual(h.moved, [{ booking_id: smith.id, guest_name: 'Zql Smith', covers: 2, to: 'T4' }])
  assert.equal((await row(smith.id)).table_id, t4.id, 'Smith is on T4')
  await ok(owner.delete(`/api/bookings/holds/${h.id}`))

  // Listed while Jones is on T1 at 13:30; Jones cancels before the hold.
  await book(WM, { date: d3, time: '13:30', table_ids: [WM.t3.id], guest_name: 'Zql Lee Later' })
  const jones = await book(WM, { date: d3, time: '13:30', table_ids: [WM.t1.id], guest_name: 'Zql Jones', covers: 3 })
  const later = await slotAt('13:30')
  assert.deepEqual(later.moves?.bookings, [{ guest_name: 'Zql Jones', covers: 3, from: 'T1', to: 'T4' }])
  await ok(owner.patch(`/api/bookings/${jones.id}/status`, { status: 'cancelled' }))
  const free = await ok(owner.post('/api/bookings/holds', {
    venue_id: WM.id, combination_id: later.moves.combination_id, starts_at: later.slot_time, covers: 6, guest_name: 'TBC', move_others: true,
  }), 'the hold of a time that came free')
  assert.deepEqual(free.moved, [], 'nobody moved')
  await ok(owner.delete(`/api/bookings/holds/${free.id}`))
})

test('24: 172: /guest saves guest_notes; /relocate with dry_run answers the would-be moves and changes nothing (rows, socket, queue)', async () => {
  const RL = await venue('Dry Run')
  const d3 = RL.day(3)
  const mover = await book(RL, { date: d3, time: '12:00', table_ids: [RL.t1.id], guest_name: 'Zql Mover', guest_email: 'mover@zql.test' })
  const inWay = await book(RL, { date: d3, time: '12:00', table_ids: [RL.t2.id], guest_name: 'Zql In Way', guest_email: 'inway@zql.test' })

  const noted = await ok(owner.patch(`/api/bookings/${mover.id}/guest`, { guest_notes: 'Zql window seat, birthday' }), 'guest notes')
  assert.equal(noted.guest_notes, 'Zql window seat, birthday')
  assert.equal((await row(mover.id)).guest_notes, 'Zql window seat, birthday')
  const long = await owner.patch(`/api/bookings/${mover.id}/guest`, { guest_notes: 'x'.repeat(1001) })
  assert.equal(long.status, 400, 'at most 1000')
  assert.equal((await ok(owner.patch(`/api/bookings/${mover.id}/guest`, { guest_notes: null }))).guest_notes, null, 'cleared')

  await settle()
  const rows = () => sql`SELECT id, table_id, combination_id, starts_at, ends_at, updated_at FROM bookings WHERE venue_id = ${RL.id} ORDER BY id`
  const jobs = async () => (await jobsFor(mover.id)).length + (await jobsFor(inWay.id)).length
  const was = await rows()
  const jobsWere = await jobs()
  const ws = await socket(RL.id)
  try {
    const dry = await ok(owner.patch(`/api/bookings/${mover.id}/relocate`, { target_table_id: RL.t2.id, notify: true, dry_run: true }), 'the dry run')
    assert.deepEqual(dry, { moved: { table: 'T2' }, displaced: [{ id: inWay.id, guest_name: 'Zql In Way', covers: 2, from: 'T2', to: 'T1' }] })
    await settle()
    assert.deepEqual(await rows(), was, 'no booking changed')
    assert.equal(await jobs(), jobsWere, 'nothing queued')
    // Something that does broadcast, to know the socket is listening.
    await ok(owner.patch(`/api/bookings/${inWay.id}/notes`, { operator_notes: 'Zql after the dry run' }))
    await waitFor(() => ws.got.find(m => m.type === 'booking.updated' && m.data?.operator_notes === 'Zql after the dry run'), 'the notes message')
    assert.deepEqual(ws.got.filter(m => m.type?.startsWith('booking.')).map(m => m.data?.operator_notes), ['Zql after the dry run'], 'the dry run sent nothing')
  } finally { await ws.close() }

  // Done for real: what the dry run said.
  const real = await ok(owner.patch(`/api/bookings/${mover.id}/relocate`, { target_table_id: RL.t2.id, notify: true }), 'the move')
  assert.equal(real.moved.table_id, RL.t2.id)
  assert.deepEqual(real.displaced.map(d => [d.id, d.table_id]), [[inWay.id, RL.t1.id]])
  await settle()
  assert.ok(await jobs() > jobsWere, 'the real move queues its email')
})

// ── 25 PR B's review round ──

test('25: review: a walk-in sent with an email and no name links its customer as Walk In; notes alone queue no email; a dry run onto a table too small names the combination it grows into', async () => {
  const RV = await venue('Review B')
  const d3 = RV.day(3)
  // admin-override links the customer from the stored row (as POST / does):
  // a walk-in sent without a name is stored, and linked, as Walk In.
  const w = await ok(owner.post('/api/bookings/admin-override', {
    venue_id: RV.id, date: d3, time: '12:00', covers: 2, table_ids: [RV.t1.id], walk_in: true, guest_email: 'walkin@zql.test',
  }), 'a walk-in with an email and no name')
  assert.deepEqual([w.source, w.guest_name], ['walk_in', 'Walk In'])
  const cid = await waitFor(async () => (await row(w.id)).customer_id, 'the walk-in\'s customer link')
  const [cust] = await sql`SELECT name, email FROM customers WHERE id = ${cid}`
  assert.deepEqual([cust.name, cust.email], ['Walk In', 'walkin@zql.test'])

  // /guest with the notes alone and notify saves them and sends nothing (the
  // phone's Guest editor offers the tick only for a name, phone or email).
  const n = await book(RV, { date: d3, time: '12:00', table_ids: [RV.t2.id], guest_email: 'notes@zql.test' })
  await ok(owner.patch(`/api/bookings/${n.id}/guest`, { guest_notes: 'Zql high chair', notify: true }), 'notes alone')
  await settle()
  assert.equal((await jobsFor(n.id, 'modification')).length, 0, 'notes alone: no email')
  await ok(owner.patch(`/api/bookings/${n.id}/guest`, { guest_name: 'Zql Renamed', notify: true }), 'a new name')
  await settle()
  assert.equal((await jobsFor(n.id, 'modification')).length, 1, 'a name with the tick: one email')

  // 6 people onto T1 (2 to 4): /relocate grows it into T1 + T2 (5 to 8),
  // and the dry run says where it goes (the Table editor shows it).
  await ok(owner.post(`/api/venues/${RV.id}/combinations`, { name: 'Zql pair', table_ids: [RV.t1.id, RV.t2.id], min_covers: 5, max_covers: 8 }), 'T1 + T2')
  const six = await book(RV, { date: d3, time: '13:00', covers: 6, table_ids: [RV.t3.id], guest_name: 'Zql Six' })
  const dry = await ok(owner.patch(`/api/bookings/${six.id}/relocate`, { target_table_id: RV.t1.id, dry_run: true }), 'the dry run')
  assert.deepEqual(dry, { moved: { table: 'T1 + T2' }, displaced: [] })
  assert.equal((await row(six.id)).table_id, RV.t3.id, 'nothing changed')

  // GET /:id answers the day's list row (the phone's sheet reads a booking
  // moved off its day by id): the combination's tables and name too.
  await ok(owner.patch(`/api/bookings/${six.id}/relocate`, { target_table_id: RV.t1.id }), 'the move')
  const one = await ok(owner.get(`/api/bookings/${six.id}`), 'one booking')
  const listed = (await ok(owner.get(`/api/bookings?venue_id=${RV.id}&date=${d3}`))).find(b => b.id === six.id)
  assert.deepEqual(one.member_table_ids, [RV.t1.id, RV.t2.id])
  assert.equal(one.combination_name, 'Zql pair')
  assert.deepEqual(one, listed, 'the same row as the list')
  assert.ok(!hasKey(one, 'manage_token'), 'no manage link')
})
