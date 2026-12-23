// Bookings from anywhere (BK1, outstanding item 65; migration 344):
//   S1 no email: a staff booking with the email box empty or left out stores
//      NULL (holds, the confirm, admin-override, PATCH /guest), makes no
//      customer, and the email worker sends it nothing and logs nothing; the
//      worker writes only to the booking's own email; 344 clears the old
//      stand-in addresses; no stand-in is left in the code.
//   S2 venue time: GET /bookings?date= is the venue's calendar day.
//   S3 phone edit: the drawer's endpoints as the phone calls them (/move with
//      a venue-time instant, /guest, /relocate, /tables, /notes); View is 403.
//   S4 phone more booking: GET /bookings/slots (the public list plus moves),
//      POST /holds with move_others (the widget's moves, at hold time), a
//      walk-in on a busy table.
// The fixed dates are past days the routes take as they are (admin-override
// and the list check no clock); the times that must be ahead (holds, free
// times) are worked out from the venue's today, days ahead, so they hold at
// any hour. Email goes through SendGrid, a stand-in (fetch).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { processEmailJob } from '../src/jobs/emailWorker.js'
import { zonedInstant, localDateTime } from '../../shared/localInfo.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const LONDON = 'Europe/London'
const NEW_YORK = 'America/New_York'
const STAND_INS = ['tbc@placeholder.com', 'walkin@walkin.com', 'tbc@example.com']

let ids, owner, viewer, bOwner
let L, NY, BV                        // London and New York venues (A), B's venue
let t1, t2, t3, combo                // London tables; T1+T2 for 3 or 4
const sent = []
const realFetch = globalThis.fetch

/** A London wall time as the ISO instant the phone sends (venueInstantIso). */
const at = (day, hhmm, tz = LONDON) => zonedInstant(day, hhmm, tz).toISOString()
function addDays(day, n) {
  const d = new Date(day + 'T12:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
/** The venue's today plus n days: a day still ahead at any hour. */
const ahead = n => addDays(localDateTime(new Date(), LONDON).date, n)
const row = async id => (await sql`SELECT * FROM bookings WHERE id = ${id}`)[0]
const logRows = id => sql`SELECT * FROM email_log WHERE booking_id = ${id}`
// startsAt: the start a reminder was scheduled for (scheduleReminder() sets it;
// a reminder without it, or for another start, is skipped as moved).
const job = (b, type) => ({ data: { bookingId: b.id, tenantId: ids.a, venueId: b.venue_id, type, startsAt: b.starts_at }, log: () => {} })
const book = (extra = {}) => ok(owner.post('/api/bookings/admin-override', {
  venue_id: L, covers: 2, table_ids: [], guest_name: 'Zqs Guest', ...extra,
}), 'booking')
async function waitFor(fn, what) {
  for (let i = 0; i < 100; i++) {
    const v = await fn()
    if (v) return v
    await new Promise(r => setTimeout(r, 20))
  }
  throw new Error('timed out waiting for ' + what)
}

async function venue(c, name, slug, timezone) {
  const v = await ok(c.post('/api/venues', { name, slug, timezone }), 'venue ' + name)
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
  viewer = as(A.viewer, ids.a)
  bOwner = as(B.owner, ids.b)
  L = await venue(owner, 'Zqs London', 'zqs-london', LONDON)
  NY = await venue(owner, 'Zqs New York', 'zqs-new-york', NEW_YORK)
  BV = await venue(bOwner, 'Zqs Other', 'zqs-other', LONDON)
  const table = (label, max) => ok(owner.post(`/api/venues/${L}/tables`, { label, min_covers: 1, max_covers: max }), 'table ' + label)
  t1 = await table('T1', 2)
  t2 = await table('T2', 2)
  t3 = await table('T3', 2)
  combo = await ok(owner.post(`/api/venues/${L}/combinations`, { name: 'Zqs pair', table_ids: [t1.id, t2.id], min_covers: 3, max_covers: 4 }), 'combination')
  // A's London emails go through SendGrid, a stand-in: nothing leaves this process.
  await ok(owner.post(`/api/email-templates/settings/${L}`, { email_provider: 'sendgrid', provider_api_key: 'SG.bk1-test', from_name: 'Zqs London', from_email: 'hello@zqs.example' }))
  globalThis.fetch = async (url, opts) => {
    if (String(url).startsWith('https://api.sendgrid.com/')) {
      const body = JSON.parse(opts.body)
      sent.push({ to: body.personalizations[0].to[0].email, subject: body.subject })
      return new Response('', { status: 202, headers: { 'x-message-id': 'sg' + sent.length } })
    }
    return realFetch(url, opts)
  }
})
after(async () => { globalThis.fetch = realFetch; await closeApp() })

// ── S1 no email ─────────────────────────────────────────────

test('S1 1: a hold with the email left out, then a confirm with none: both made, the booking has no email and no customer', async () => {
  const day = ahead(5)
  const h = await owner.post('/api/bookings/holds', { venue_id: L, table_id: t3.id, starts_at: at(day, '19:00'), covers: 2, guest_name: 'TBC' })
  assert.equal(h.status, 201, 'the hold (no UNDEFINED_VALUE 500): ' + h.body.slice(0, 200))
  assert.equal(h.json.guest_email, null)
  const b = await owner.post('/api/bookings', { hold_id: h.json.id, guest_name: 'Zqs No Mail' })
  assert.equal(b.status, 201, 'the confirm: ' + b.body.slice(0, 200))
  assert.equal(b.json.guest_email, null)
  // The customer upsert runs after the reply: give it time, then look.
  await new Promise(r => setTimeout(r, 300))
  const saved = await row(b.json.id)
  assert.equal(saved.guest_email, null)
  assert.equal(saved.customer_id, null, 'a booking with no email makes no customer')
})

test('S1 2: a hold with an email confirmed with a blank box has no email', async () => {
  const day = ahead(5)
  const h = await ok(owner.post('/api/bookings/holds', { venue_id: L, table_id: t3.id, starts_at: at(day, '21:00'), covers: 2, guest_name: 'TBC', guest_email: 'hold@zqs.test' }))
  assert.equal(h.guest_email, 'hold@zqs.test')
  const b = await ok(owner.post('/api/bookings', { hold_id: h.id, guest_name: 'Zqs Blank', guest_email: '' }))
  assert.equal(b.guest_email, null, 'the blank box clears the hold\'s email, it doesn\'t fall back to it')
  assert.equal((await row(b.id)).guest_email, null)
})

test('S1 3: admin-override with the email left out, null or spaces stores NULL; a bad email is 400', async () => {
  for (const [what, extra] of [['left out', {}], ['null', { guest_email: null }], ['spaces', { guest_email: '   ' }]]) {
    const b = await book({ date: '2026-09-01', time: '19:00', ...extra })
    assert.equal(b.guest_email, null, what)
    assert.equal((await row(b.id)).guest_email, null, what + ' (stored)')
  }
  const trimmed = await book({ date: '2026-09-01', time: '20:00', guest_email: '  spaced@zqs.test ' })
  assert.equal(trimmed.guest_email, 'spaced@zqs.test', 'an email with spaces round it is trimmed')
  const bad = await owner.post('/api/bookings/admin-override', { venue_id: L, covers: 2, table_ids: [], guest_name: 'Zqs Bad', date: '2026-09-01', time: '19:00', guest_email: 'not-an-email' })
  assert.equal(bad.status, 400, bad.body.slice(0, 200))
})

let cleared   // test 4's booking: its email cleared, its customer kept

test('S1 4: clearing the email of a booking with a customer stores NULL and keeps the customer link', async () => {
  const b = await book({ date: '2026-09-02', time: '19:00', guest_name: 'Zqs Keep', guest_email: 'keep@zqs.test' })
  const linked = await waitFor(async () => (await row(b.id)).customer_id, 'the customer link')
  const res = await ok(owner.patch(`/api/bookings/${b.id}/guest`, { guest_email: '' }))
  assert.equal(res.guest_email, null)
  const saved = await row(b.id)
  assert.equal(saved.guest_email, null)
  assert.equal(saved.customer_id, linked, 'no relink: the customer stays')
  const [customer] = await sql`SELECT email FROM customers WHERE id = ${linked}`
  assert.equal(customer.email, 'keep@zqs.test', 'the customer keeps their email')
  cleared = saved
})

test('S1 5: the email worker sends a no-email booking nothing and logs nothing; only the booking\'s own email is used', async () => {
  // The stand-in works: a booking with an email gets its confirmation. A day
  // still ahead: a booking that has started gets no confirmation (bookings
  // wave 5, item 182).
  const withMail = await book({ date: ahead(5), time: '19:00', guest_email: 'mail@zqs.test' })
  const from = sent.length
  const res = await processEmailJob(job(withMail, 'confirmation'))
  assert.equal(res.status, 'sent')
  assert.deepEqual(sent.slice(from).map(m => m.to), ['mail@zqs.test'])
  assert.equal((await logRows(withMail.id)).length, 1, 'its send is logged')

  const none = await book({ date: '2026-09-03', time: '20:00' })
  for (const b of [none, cleared]) {
    for (const type of ['confirmation', 'reminder', 'cancellation']) {
      const before = sent.length
      const r = await processEmailJob(job(b, type))
      assert.deepEqual(r, { status: 'skipped', reason: 'no_email' }, b.guest_name + ' ' + type)
      assert.equal(sent.length, before, b.guest_name + ' ' + type + ': nothing sent')
    }
    assert.equal((await logRows(b.id)).length, 0, b.guest_name + ': no email_log row')
  }
})

test('S1 5b: a closed booking gets no reminder or other email but its cancellation; one set back is reminded', async () => {
  const send = async (b, type) => {
    const before = sent.length
    const r = await processEmailJob(job(b, type))
    return { r, to: sent.slice(before).map(m => m.to) }
  }
  const status = (b, s) => ok(owner.patch(`/api/bookings/${b.id}/status`, { status: s }), 'status ' + s)

  const cancelled = await book({ date: '2026-09-04', time: '19:00', guest_email: 'gone@zqs.test' })
  await status(cancelled, 'cancelled')
  for (const type of ['reminder', 'confirmation', 'modification']) {
    const { r, to } = await send(cancelled, type)
    assert.deepEqual(r, { status: 'skipped', reason: 'booking_closed' }, 'cancelled ' + type)
    assert.deepEqual(to, [], 'cancelled ' + type + ': nothing sent')
  }
  assert.equal((await row(cancelled.id)).reminder_sent_at, null, 'a skipped reminder is not marked sent')
  const notice = await send(cancelled, 'cancellation')
  assert.equal(notice.r.status, 'sent', 'the cancellation notice still goes')
  assert.deepEqual(notice.to, ['gone@zqs.test'])

  for (const s of ['no_show', 'checked_out']) {
    const b = await book({ date: '2026-09-04', time: s === 'no_show' ? '20:00' : '21:00', guest_email: s.replace('_', '') + '@zqs.test' })
    await status(b, s)
    const { r, to } = await send(b, 'reminder')
    assert.deepEqual(r, { status: 'skipped', reason: 'booking_closed' }, s)
    assert.deepEqual(to, [], s + ': nothing sent')
  }

  const back = await book({ date: '2026-09-04', time: '22:00', guest_email: 'back@zqs.test' })
  await status(back, 'cancelled')
  await status(back, 'confirmed')
  const again = await send(back, 'reminder')
  assert.equal(again.r.status, 'sent', 'set back to confirmed: the reminder goes')
  assert.deepEqual(again.to, ['back@zqs.test'])
})

test('S1 6: migration 344 clears the stand-ins in any case and with spaces, and leaves real emails', async () => {
  const day = '2026-08-03'
  const emails = ['tbc@placeholder.com', 'WALKIN@Walkin.com', ' tbc@example.com ', 'TBC@PLACEHOLDER.COM', '   ', '', 'real@zqs.test']
  const made = []
  for (const [i, email] of emails.entries()) {
    const [b] = await sql`
      INSERT INTO bookings (tenant_id, venue_id, table_id, starts_at, ends_at, covers, guest_name, guest_email)
      VALUES (${ids.a}, ${L}, ${t1.id}, ${at(day, '12:00')}::timestamptz + ${i + ' hours'}::interval,
              ${at(day, '12:30')}::timestamptz + ${i + ' hours'}::interval, 2, 'Zqs Old', ${email})
      RETURNING id`
    made.push(b.id)
  }
  const holds = []
  for (const [i, email] of ['Walkin@walkin.com', ' TBC@example.com', 'hold-real@zqs.test'].entries()) {
    const [h] = await sql`
      INSERT INTO booking_holds (tenant_id, venue_id, table_id, starts_at, ends_at, covers, guest_name, guest_email, expires_at)
      VALUES (${ids.a}, ${L}, ${t2.id}, ${at(ahead(30), '12:00')}::timestamptz + ${i + ' hours'}::interval,
              ${at(ahead(30), '12:30')}::timestamptz + ${i + ' hours'}::interval, 2, 'Zqs Old', ${email}, now() + interval '1 hour')
      RETURNING id`
    holds.push(h.id)
  }
  const file = fs.readFileSync(path.join(ROOT, 'migrations/344_bookings_no_email.sql'), 'utf8')
  const updates = file.split('\n').filter(l => !l.trim().startsWith('--')).join('\n')
    .split(';').map(s => s.trim()).filter(s => /^UPDATE\b/i.test(s))
  assert.equal(updates.length, 2, 'the two clean-up statements')
  for (const s of updates) await sql.unsafe(s)

  const after = await sql`SELECT id, guest_email FROM bookings WHERE id = ANY(${made}::uuid[])`
  const byId = new Map(after.map(r => [r.id, r.guest_email]))
  assert.deepEqual(made.map(id => byId.get(id)), [null, null, null, null, null, null, 'real@zqs.test'])
  const hs = await sql`SELECT id, guest_email FROM booking_holds WHERE id = ANY(${holds}::uuid[])`
  const hById = new Map(hs.map(r => [r.id, r.guest_email]))
  assert.deepEqual(holds.map(id => hById.get(id)), [null, null, 'hold-real@zqs.test'])
  await sql`DELETE FROM booking_holds WHERE id = ANY(${holds}::uuid[])`
})

test('S1 7: no stand-in address is left in the API or the admin code', () => {
  const found = []
  const walk = dir => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== 'dist') walk(p) }
      else if (/\.(m?js|jsx|ts|tsx|eta|html|json|css|sql)$/.test(e.name)) {
        const text = fs.readFileSync(p, 'utf8').toLowerCase()
        for (const s of STAND_INS) if (text.includes(s)) found.push(path.relative(ROOT, p) + ': ' + s)
      }
    }
  }
  walk(path.join(ROOT, 'api/src'))
  walk(path.join(ROOT, 'admin/src'))
  assert.deepEqual(found, [])
})

// ── S2 venue time ───────────────────────────────────────────

test('S2 8: London: a 00:30 BST booking is on the next London day, 23:30 BST on its own', async () => {
  const late = await book({ date: '2026-09-25', time: '00:30' })    // 23:30Z on the 24th
  const evening = await book({ date: '2026-09-24', time: '23:30' }) // 22:30Z on the 24th
  const listed = async day => (await ok(owner.get(`/api/bookings?venue_id=${L}&date=${day}`))).map(b => b.id)
  const d24 = await listed('2026-09-24')
  const d25 = await listed('2026-09-25')
  assert.ok(d24.includes(evening.id) && !d24.includes(late.id), 'the 24th: the 23:30 only')
  assert.ok(d25.includes(late.id) && !d25.includes(evening.id), 'the 25th: the 00:30')
})

test('S2 9: New York: 20:00 local (00:00 UTC the next day) is on the local day', async () => {
  const b = await ok(owner.post('/api/bookings/admin-override', {
    venue_id: NY, date: '2026-09-24', time: '20:00', covers: 2, table_ids: [], guest_name: 'Zqs Manhattan',
  }))
  assert.equal(new Date(b.starts_at).toISOString(), '2026-09-25T00:00:00.000Z', '20:00 on New York\'s clock')
  const listed = async day => (await ok(owner.get(`/api/bookings?venue_id=${NY}&date=${day}`))).map(x => x.id)
  assert.ok((await listed('2026-09-24')).includes(b.id), 'on the 24th, New York\'s day')
  assert.ok(!(await listed('2026-09-25')).includes(b.id), 'not on the 25th, the UTC day')
})

// ── S3 phone edit (the drawer's endpoints, as the phone sends them) ──

test('S3 10: /move with a venue-time instant moves start and end and keeps the length; onto a busy table 409', async () => {
  const day = '2026-09-10'
  const m = await book({ date: day, time: '19:00', table_ids: [t1.id], guest_name: 'Zqs Mover', guest_email: 'mover@zqs.test' })
  await book({ date: day, time: '19:00', table_ids: [t2.id], guest_name: 'Zqs Sitter' })
  await ok(owner.patch(`/api/bookings/${m.id}/duration`, { ends_at: at(day, '21:00') }), 'two hours long')
  const moved = await ok(owner.patch(`/api/bookings/${m.id}/move`, { table_id: t1.id, starts_at: at(day, '20:30') }))
  assert.equal(new Date(moved.starts_at).toISOString(), at(day, '20:30'), '20:30 London')
  assert.equal(new Date(moved.ends_at).toISOString(), at(day, '22:30'), 'still two hours')
  const busy = await owner.patch(`/api/bookings/${m.id}/move`, { table_id: t2.id, starts_at: at(day, '19:30') })
  assert.equal(busy.status, 409, busy.body.slice(0, 200))
  assert.equal(new Date((await row(m.id)).starts_at).toISOString(), at(day, '20:30'), 'nothing moved')
})

test('S3 11: /guest covers or name alone keeps the rest; /relocate lists the cascade; /tables joins or 409s; /notes saves', async () => {
  const day = '2026-09-11'
  const g = await book({ date: day, time: '19:00', table_ids: [t1.id], guest_name: 'Zqs Edit', guest_email: 'edit@zqs.test', guest_phone: '07700900333' })
  const c = await ok(owner.patch(`/api/bookings/${g.id}/guest`, { covers: 3 }))
  assert.deepEqual([c.covers, c.guest_name, c.guest_email, c.guest_phone], [3, 'Zqs Edit', 'edit@zqs.test', '07700900333'])
  const n = await ok(owner.patch(`/api/bookings/${g.id}/guest`, { guest_name: 'Zqs Edited' }))
  assert.deepEqual([n.guest_name, n.guest_email, n.covers], ['Zqs Edited', 'edit@zqs.test', 3], 'the email is left as it was')

  // /relocate: Q onto T3, where P sits: P is moved and listed.
  const p = await book({ date: day, time: '13:00', table_ids: [t3.id], guest_name: 'Zqs Bob' })
  const q = await book({ date: day, time: '13:00', table_ids: [t1.id], guest_name: 'Zqs Ann' })
  const rel = await ok(owner.patch(`/api/bookings/${q.id}/relocate`, { target_table_id: t3.id, starts_at: q.starts_at }))
  assert.equal(rel.moved.table_id, t3.id)
  assert.deepEqual(rel.displaced.map(d => d.id), [p.id], 'the cascade is returned')
  assert.notEqual(rel.displaced[0].table_id, t3.id, 'Bob is on another table now')

  // /tables: two ids find the T1+T2 combination; 409 when one is busy.
  const j = await book({ date: day, time: '16:00', table_ids: [t1.id], covers: 4, guest_name: 'Zqs Join' })
  const joined = await ok(owner.patch(`/api/bookings/${j.id}/tables`, { table_ids: [t1.id, t2.id] }))
  assert.equal(joined.combination_id, combo.id, 'the combination with exactly those tables')
  await book({ date: day, time: '17:00', table_ids: [t3.id], guest_name: 'Zqs Busy' })
  const taken = await owner.patch(`/api/bookings/${j.id}/tables`, { table_ids: [t2.id, t3.id] })
  assert.equal(taken.status, 409, taken.body.slice(0, 200))
  const still = await row(j.id)
  assert.equal(still.combination_id, combo.id, 'nothing changed')
  const [{ n: made }] = await sql`
    SELECT count(*)::int AS n FROM table_combinations c
     WHERE c.venue_id = ${L}
       AND (SELECT array_agg(m.table_id ORDER BY m.table_id) FROM table_combination_members m WHERE m.combination_id = c.id)
           = ${[t2.id, t3.id].sort()}::uuid[]`
  assert.equal(made, 0, 'the combination made on the way was rolled back')

  const notes = await ok(owner.patch(`/api/bookings/${g.id}/notes`, { operator_notes: 'Zqs window, birthday' }))
  assert.equal(notes.operator_notes, 'Zqs window, birthday')
  assert.equal((await row(g.id)).operator_notes, 'Zqs window, birthday')
})

test('S3 12: a View user can\'t change a booking (403 on each write)', async () => {
  const b = await book({ date: '2026-09-12', time: '19:00', table_ids: [t1.id], guest_name: 'Zqs Viewed', guest_email: 'viewed@zqs.test' })
  const writes = [
    ['patch', `/api/bookings/${b.id}/move`, { table_id: t2.id, starts_at: at('2026-09-12', '20:00') }],
    ['patch', `/api/bookings/${b.id}/guest`, { guest_email: '' }],
    ['patch', `/api/bookings/${b.id}/relocate`, { target_table_id: t2.id, starts_at: b.starts_at }],
    ['patch', `/api/bookings/${b.id}/tables`, { table_ids: [t1.id, t2.id] }],
    ['patch', `/api/bookings/${b.id}/notes`, { operator_notes: 'Zqs no' }],
    ['post', '/api/bookings/admin-override', { venue_id: L, date: '2026-09-12', time: '19:00', covers: 2, table_ids: [t3.id], guest_name: 'Zqs No' }],
  ]
  for (const [method, url, body] of writes) {
    const r = await viewer[method](url, body)
    assert.equal(r.status, 403, method + ' ' + url + ': ' + r.body.slice(0, 120))
  }
  const same = await row(b.id)
  assert.deepEqual([same.table_id, same.guest_email, same.operator_notes ?? null], [t1.id, 'viewed@zqs.test', null], 'nothing changed')
})

// ── S4 phone more booking ───────────────────────────────────

let freeDay, inWay   // S4's day and the booking in the way at 19:00

test('S4 13: staff free times on a day inside every limit are the public list plus moves and empty limits: a time freed by moving others has the combination', async () => {
  freeDay = ahead(8)
  inWay = await book({ date: freeDay, time: '19:00', table_ids: [t1.id], guest_name: 'Zqs In The Way', guest_email: 'way@zqs.test' })
  const staff = await ok(owner.get(`/api/bookings/slots?venue_id=${L}&date=${freeDay}&covers=4`))
  assert.equal(staff.timezone, LONDON)
  const slotAt = (list, hhmm) => list.find(s => new Date(s.slot_time).toISOString() === at(freeDay, hhmm))
  const seven = slotAt(staff.slots, '19:00')
  assert.ok(seven, '19:00 is listed')
  assert.equal(seven.reason, 'no_table', 'the sitting has room, no table is free')
  assert.deepEqual(seven.moves, {
    combination_id: combo.id,
    bookings: [{ guest_name: 'Zqs In The Way', covers: 2, from: 'T1', to: 'T3' }],
  }, 'free if others move, and who moves where')
  const one = slotAt(staff.slots, '13:00')
  assert.equal(one.available, true)
  assert.equal(one.combination_id, combo.id)
  assert.equal(one.moves, null, 'a free time has no moves')

  // Inside every limit (BK2: the staff grid also lists times past them, with
  // their limits): the same times as the public route, which has no moves.
  assert.ok(staff.slots.every(s => Array.isArray(s.limits) && s.limits.length === 0), 'no limit on this day')
  const pub = await ok(as(null, null).get(`/api/venues/${L}/slots?date=${freeDay}&covers=4`))
  assert.ok(pub.slots.every(s => !('moves' in s) && !('limits' in s)), 'the public list has no moves or limits')
  const strip = list => list.map(({ moves, limits, ...s }) => JSON.stringify(s))
  assert.deepEqual(strip(staff.slots), strip(pub.slots), 'exactly the public route\'s free times')
})

test('S4 14: a hold with move_others moves the booking in the way, and books; without it 409; when they can\'t move, 409 and nothing moves', async () => {
  const hold = extra => owner.post('/api/bookings/holds', {
    venue_id: L, combination_id: combo.id, starts_at: at(freeDay, '19:00'), covers: 4, guest_name: 'TBC', ...extra,
  })
  const plain = await hold({})
  assert.equal(plain.status, 409, 'without move_others, as today: ' + plain.body.slice(0, 160))
  assert.equal((await row(inWay.id)).table_id, t1.id, 'nothing moved')

  const h = await hold({ move_others: true })
  assert.equal(h.status, 201, h.body.slice(0, 200))
  assert.deepEqual(h.json.moved, [{ booking_id: inWay.id, guest_name: 'Zqs In The Way', covers: 2, to: 'T3' }], 'the hold says who was moved where')
  const way = await row(inWay.id)
  assert.equal(way.table_id, t3.id, 'moved to the free table')
  assert.equal(way.combination_id, null)
  assert.equal(new Date(way.starts_at).toISOString(), at(freeDay, '19:00'), 'at the same time')

  const b = await ok(owner.post('/api/bookings', { hold_id: h.json.id, guest_name: 'Zqs Four' }))
  assert.equal(b.combination_id, combo.id)
  assert.equal(b.table_id, t1.id, 'the combination\'s first table')
  assert.equal(b.guest_email, null)

  // The next day a locked booking is in the way: it can't move.
  const next = addDays(freeDay, 1)
  const locked = await book({ date: next, time: '19:00', table_ids: [t2.id], guest_name: 'Zqs Locked' })
  await ok(owner.patch(`/api/bookings/${locked.id}/lock`, { locked: true }))
  const stale = await owner.post('/api/bookings/holds', {
    venue_id: L, combination_id: combo.id, starts_at: at(next, '19:00'), covers: 4, guest_name: 'TBC', move_others: true,
  })
  assert.equal(stale.status, 409)
  assert.equal(stale.json.error, 'No longer free, pick another time')
  assert.equal((await row(locked.id)).table_id, t2.id, 'nothing moved')
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM booking_holds WHERE venue_id = ${L} AND starts_at = ${at(next, '19:00')}`
  assert.equal(n, 0, 'no hold')
})

test('S4 14b: a "Free if others move" time that came free before the hold holds with nothing moved, and says so', async () => {
  // Listed amber while Bob is on T1; Bob cancels before staff tap the time.
  const day = ahead(10)
  const bob = await book({ date: day, time: '19:00', table_ids: [t1.id], guest_name: 'Zqs Bob' })
  const listed = await ok(owner.get(`/api/bookings/slots?venue_id=${L}&date=${day}&covers=4`))
  const seven = listed.slots.find(s => new Date(s.slot_time).toISOString() === at(day, '19:00'))
  assert.deepEqual(seven?.moves, {
    combination_id: combo.id,
    bookings: [{ guest_name: 'Zqs Bob', covers: 2, from: 'T1', to: 'T3' }],
  }, 'listed as free if others move')
  await ok(owner.patch(`/api/bookings/${bob.id}/status`, { status: 'cancelled' }))
  const before = await sql`SELECT id, table_id, combination_id, updated_at FROM bookings WHERE venue_id = ${L} ORDER BY id`

  const h = await owner.post('/api/bookings/holds', {
    venue_id: L, combination_id: seven.moves.combination_id, starts_at: seven.slot_time, covers: 4, guest_name: 'TBC', move_others: true,
  })
  assert.equal(h.status, 201, h.body.slice(0, 200))
  assert.deepEqual(h.json.moved, [], 'nothing was moved, and the hold says so')
  const after = await sql`SELECT id, table_id, combination_id, updated_at FROM bookings WHERE venue_id = ${L} ORDER BY id`
  assert.deepEqual(after, before, 'no booking changed')
  await ok(owner.delete(`/api/bookings/holds/${h.json.id}`))

  // A hold without move_others answers as before: no moved key.
  const plain = await owner.post('/api/bookings/holds', {
    venue_id: L, table_id: t3.id, starts_at: at(day, '13:00'), covers: 2, guest_name: 'TBC',
  })
  assert.equal(plain.status, 201, plain.body.slice(0, 200))
  assert.ok(!('moved' in plain.json), 'no moved key on a plain hold')
  await ok(owner.delete(`/api/bookings/holds/${plain.json.id}`))
})

test('S4 15: a walk-in seated on a busy table with no email is made', async () => {
  const day = '2026-09-12'
  await book({ date: day, time: '13:00', table_ids: [t3.id], guest_name: 'Zqs Lunch' })
  const w = await owner.post('/api/bookings/admin-override', {
    venue_id: L, date: day, time: '13:15', covers: 2, table_ids: [t3.id], guest_name: 'Walk In', status: 'seated', guest_email: null,
  })
  assert.equal(w.status, 201, w.body.slice(0, 200))
  assert.deepEqual([w.json.status, w.json.guest_email, w.json.table_id], ['seated', null, t3.id])
})

test('S4 16: another tenant\'s venue is 404 on free times; a View user reads them (200) but can\'t hold (403)', async () => {
  const day = ahead(8)
  const theirs = await owner.get(`/api/bookings/slots?venue_id=${BV}&date=${day}&covers=2`)
  assert.equal(theirs.status, 404, theirs.body.slice(0, 120))
  const mine = await bOwner.get(`/api/bookings/slots?venue_id=${L}&date=${day}&covers=2`)
  assert.equal(mine.status, 404, 'and the other way round')
  const unknown = await owner.get(`/api/bookings/slots?venue_id=00000000-0000-0000-0000-000000000000&date=${day}&covers=2`)
  assert.equal(unknown.status, 404)

  const read = await viewer.get(`/api/bookings/slots?venue_id=${L}&date=${day}&covers=2`)
  assert.equal(read.status, 200, read.body.slice(0, 120))
  assert.ok(read.json.slots.length > 0)
  const h = await viewer.post('/api/bookings/holds', {
    venue_id: L, combination_id: combo.id, starts_at: at(day, '19:00'), covers: 4, guest_name: 'TBC', move_others: true,
  })
  assert.equal(h.status, 403)
  const c = await viewer.post('/api/bookings', { hold_id: '00000000-0000-0000-0000-000000000000' })
  assert.equal(c.status, 403)
})
