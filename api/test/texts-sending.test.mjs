// Text messages (docs/TEXT_MESSAGES.md, migration 444), against a stand-in
// Twilio: the account kept sealed; a text sent once, whatever happens on the
// way; the limits; the report; the texts about a booking, its short link and
// the guest's Confirm; and a guest's erasure.
import { test, before, after, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import IORedis from 'ioredis'
import { startFakeTwilio, SID, TOKEN, sign } from './support/fake-twilio.mjs'

const fake = await startFakeTwilio()
const { as, ok, sql, closeApp, getApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')
const { fillTenant } = await import('./support/fixtures.mjs')
const { openDay } = await import('./support/fixtures/bookings.mjs')
const { sendText, sweepTexts } = await import('../src/services/textSvc.js')
const { textNewBooking, askToConfirm } = await import('../src/services/bookingTexts.js')
const { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } = await import('../src/middleware/auth.js')

const quiet = { info() {}, warn() {}, error() {} }
const redis = new IORedis(process.env.REDIS_URL || 'redis://localhost:6379')
let ids, owner, V, table, oldZone
const account = { account_id: SID, auth_token: TOKEN, sender: 'Thai Cafe' }
const VENUE = { made_on: true, made_to: 'everyone', made_words: null, day_on: true, day_at: '10:00', day_words: null }
const set = over => ok(owner.put(`/api/texts/venues/${V}`, { ...VENUE, ...over }))

/** A form sent from the guest's page. */
async function form(url, fields = {}, headers = {}) {
  const r = await (await getApp()).inject({ method: 'POST', url, payload: new URLSearchParams(fields).toString(),
    headers: { 'content-type': 'application/x-www-form-urlencoded', [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, ...headers } })
  return { status: r.statusCode, body: r.body, to: r.headers.location }
}
const page = async url => { const r = await as(null, null).get(url); return { status: r.status, body: r.body } }

// Rows are made here, not through the routes, so that each text is written once by the test itself.
let n = 0
async function booking(over = {}) {
  n++
  const b = { starts_at: new Date(Date.now() + (3 + n) * 86400_000), guest_name: 'Zqa Guest', guest_email: null, guest_phone: '07700 900' + (100 + n), status: 'confirmed', source: null, ...over }
  const [row] = await sql`INSERT INTO bookings (venue_id, table_id, tenant_id, starts_at, ends_at, covers, guest_name, guest_email, guest_phone, status, source)
    VALUES (${V}, ${table}, ${ids.a}, ${b.starts_at}, ${new Date(b.starts_at.getTime() + 3600_000)}, 4, ${b.guest_name}, ${b.guest_email}, ${b.guest_phone}, ${b.status}::booking_status, ${b.source}) RETURNING *`
  return row
}
const textOf = async id => (await sql`SELECT * FROM text_messages WHERE id = ${id}`)[0]
const made = async over => { const b = await booking(over); return { b, row: await textNewBooking(ids.a, b) } }
const linkIn = m => m.Body.match(/\/manage\/([A-Za-z0-9]{12})$/)[1]

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  V = filled.ids.venue
  ;[{ id: table }] = await sql`SELECT id FROM tables WHERE venue_id = ${V} AND NOT is_unallocated ORDER BY id LIMIT 1`
  ;[{ timezone: oldZone }] = await sql`SELECT timezone FROM venues WHERE id = ${V}`
  await ok(owner.delete('/api/texts/account'))
})
// A text an earlier test left waiting would go with this one's.
beforeEach(async () => { fake.answer = null; fake.sent.length = 0; fake.asked = 0; await sql`UPDATE text_messages SET status = 'skipped' WHERE status = 'queued'` })
after(async () => { redis.disconnect(); await fake.close(); await closeApp() })

test('with no account nothing is written', async () => {
  await set({})
  assert.equal((await made()).row, null)
  assert.equal((await owner.post('/api/texts/test', { venue_id: V, to: '07700 900111' })).status, 409)
})

test('the account: checked, sealed, never sent back, only for Manage', async () => {
  const no = async (over, re) => { const r = await owner.put('/api/texts/account', { ...account, ...over }); assert.ok(r.status >= 400 && r.status < 500, r.body); assert.match(r.body, re) }
  await no({ auth_token: 'SG.abc' }, /SendGrid key/)
  await no({ account_id: 'AC1' }, /starts with AC/)
  await no({ auth_token: 'a'.repeat(32) }, /doesn't know that account/)
  await no({ sender: 'One Thai Cafe' }, /3 to 11 letters/)
  assert.equal((await as(A.viewer, ids.a).put('/api/texts/account', account)).status, 403)
  const r = await owner.put('/api/texts/account', account)
  assert.equal(r.status, 200, r.body)
  assert.ok(!r.body.includes(TOKEN) && !r.body.includes(SID))
  assert.deepEqual([r.json.checked, r.json.account_hint, r.json.is_on, r.json.daily_limit], [true, SID.slice(-4), true, 100])
  assert.match((await sql`SELECT auth_token FROM text_settings WHERE tenant_id = ${ids.a}`)[0].auth_token, /^v1:/)
  assert.ok(!(await as(B.owner, ids.b).get('/api/texts/account')).body.includes(SID.slice(-4)))
})

test('a test text goes at once', async () => {
  const r = await ok(owner.post('/api/texts/test', { venue_id: V, to: '07700 900111' }))
  assert.equal(r.status, 'sent')
  assert.equal(fake.sent[0].To, '+447700900111')
  assert.equal(fake.sent[0].From, 'Thai Cafe')
  assert.equal((await ok(owner.get('/api/texts/account'))).used.today, 1)
  assert.equal((await owner.post('/api/texts/test', { venue_id: V, to: '01920 123456' })).status, 422)
})

test('a new booking: one text, its link sealed until it goes and in no log', async () => {
  const { b, row } = await made()
  assert.equal(row.status, 'queued')
  assert.match(row.link_secret, /^v1:/)
  assert.ok(row.body.endsWith('[link]'))
  assert.equal(await textNewBooking(ids.a, b), null, 'written once')
  await Promise.all([sendText(ids.a, row.id), sendText(ids.a, row.id), sweepTexts(quiet)])
  assert.equal(fake.sent.length, 1, 'sent once by three at the same moment')
  const after = await textOf(row.id)
  assert.deepEqual([after.status, after.link_secret, after.parts], ['sent', null, 1])
  assert.ok(!(await owner.get('/api/texts/log')).body.includes(linkIn(fake.sent[0])))
})

test('who gets none: no mobile, a walk-in, one that has begun, an email where the venue says so', async () => {
  assert.equal((await made({ guest_phone: '01920 123456' })).row, null)
  assert.equal((await made({ source: 'walk_in' })).row, null)
  assert.equal((await made({ starts_at: new Date(Date.now() - 60_000) })).row, null)
  await set({ made_to: 'no_email' })
  assert.equal((await made({ guest_email: 'zq@example.test' })).row, null)
  assert.ok((await made()).row)
  await set({ made_on: false })
  assert.equal((await made()).row, null)
  await set({})
})

test('a name typed by a stranger carries no advert', async () => {
  await set({ made_words: 'Hi {name}, see {link}' })
  const { row } = await made({ guest_name: 'www.win-cash.example now' })
  assert.equal(row.body, 'Hi guest, see [link]')
  await set({})
})

test('asked again as it leaves: cancelled, moved, another number, no texts, too old', async () => {
  const gone = async (change, reason) => {
    const { b, row } = await made()
    await change(b, row)
    const r = await sendText(ids.a, row.id)
    assert.deepEqual([r.status, r.reason, r.link_secret], ['skipped', reason, null])
  }
  await gone(b => sql`UPDATE bookings SET status = 'cancelled' WHERE id = ${b.id}`, 'booking_closed')
  await gone(b => sql`UPDATE bookings SET starts_at = starts_at + interval '1 hour', ends_at = ends_at + interval '1 hour' WHERE id = ${b.id}`, 'moved')
  await gone(b => sql`UPDATE bookings SET guest_phone = '07700 900999' WHERE id = ${b.id}`, 'number_changed')
  await gone(b => ok(owner.post('/api/texts/stops', { phone: b.guest_phone })), 'stopped')
  await gone((b, row) => sql`UPDATE text_messages SET created_at = now() - interval '3 hours' WHERE id = ${row.id}`, 'late')
  assert.equal(fake.asked, 0)
})

test('the provider: refused for good, not taken, and nobody knows', async () => {
  fake.answer = { status: 400, code: 21212 }
  let { row } = await made()
  let r = await sendText(ids.a, row.id)
  assert.deepEqual([r.status, r.reason, r.sent_day], ['failed', 'sender', null])
  assert.equal((await ok(owner.get('/api/texts/account'))).problem, 'sender')

  fake.answer = { status: 429, code: 20429 }
  ;({ row } = await made())
  r = await sendText(ids.a, row.id)
  assert.equal(r.status, 'queued')
  assert.ok(r.next_try_at && r.link_secret)
  fake.answer = null
  assert.equal(await sendText(ids.a, row.id), null, 'not before its time')
  await sql`UPDATE text_messages SET next_try_at = now() WHERE id = ${row.id}`
  assert.equal((await sendText(ids.a, row.id)).status, 'sent')
  assert.equal((await ok(owner.get('/api/texts/account'))).problem, null, 'it works again')

  fake.answer = 'hang'
  ;({ row } = await made())
  assert.equal((await sendText(ids.a, row.id)).status, 'unsure')
  fake.answer = null; fake.asked = 0
  await sweepTexts(quiet)
  assert.equal(fake.asked, 0, 'never sent again')

  ;({ row } = await made())
  await sql`UPDATE text_messages SET status = 'sending', claimed_at = now() - interval '11 minutes' WHERE id = ${row.id}`
  await sweepTexts(quiet)
  assert.equal((await textOf(row.id)).status, 'unsure', 'a process that stopped half way')
  assert.equal(fake.asked, 0)
})

test('limits: the group\'s day, also for many at once, and one number', async () => {
  const { used } = await ok(owner.get('/api/texts/account'))
  await ok(owner.patch('/api/texts/account', { daily_limit: used.today + 2 }))
  const rows = []
  for (let i = 0; i < 5; i++) rows.push((await made()).row)
  const done = await Promise.all(rows.map(r => sendText(ids.a, r.id)))
  assert.deepEqual(done.map(r => r.status).sort(), ['sent', 'sent', 'skipped', 'skipped', 'skipped'])
  assert.ok(done.filter(r => r.status === 'skipped').every(r => r.reason === 'day_limit'))
  await ok(owner.patch('/api/texts/account', { daily_limit: 500 }))
  const same = []
  for (let i = 0; i < 7; i++) same.push(await sendText(ids.a, (await made({ guest_phone: '+44 7700 900888' })).row.id))
  assert.deepEqual(same.map(r => r.status), [...Array(6).fill('sent'), 'skipped'])
  assert.equal(same[6].reason, 'number_limit')
})

test('one visitor can\'t make the widget text the whole country', async () => {
  const k = await redis.keys('mac:asks:booking-text:*'); if (k.length) await redis.del(k)
  const rows = []
  for (let i = 0; i < 6; i++) rows.push(await textNewBooking(ids.a, await booking(), { ip: '203.0.113.9' }))
  assert.deepEqual(rows.map(r => !!r), [true, true, true, true, true, false])
  await sql`UPDATE text_messages SET status = 'skipped' WHERE status = 'queued'`
})

test('the report: only signed by the account, and Arrived is the last word', async () => {
  const { row } = await made()
  await sendText(ids.a, row.id)
  const url = fake.sent[0].StatusCallback
  const report = (body, sig = sign(url, body), at = url) => form(new URL(at).pathname, body, { 'x-twilio-signature': sig })
  assert.equal((await report({ MessageStatus: 'delivered' }, sign(url, { MessageStatus: 'failed' }))).status, 403)
  assert.equal((await textOf(row.id)).status, 'sent')
  assert.equal((await report({ MessageStatus: 'delivered', MessageSid: 'SM1' })).status, 200)
  assert.equal((await textOf(row.id)).status, 'delivered')
  await report({ MessageStatus: 'undelivered', ErrorCode: '30003' })
  assert.equal((await textOf(row.id)).status, 'delivered')
  assert.equal((await form('/webhooks/texts/nobody/' + row.id, {})).status, 404)
})

test('on the day: asked once, at the venue\'s time, and only those booked before', async () => {
  // It is noon at the venue, whatever the time here.
  const off = new Date().getUTCHours() - 12
  await sql`UPDATE venues SET timezone = ${off === 0 ? 'Etc/GMT' : 'Etc/GMT' + (off > 0 ? '+' : '') + off} WHERE id = ${V}`
  const at = async h => (await sql`SELECT ((now() AT TIME ZONE timezone)::date + make_interval(hours => ${h})) AT TIME ZONE timezone AS t FROM venues WHERE id = ${V}`)[0].t
  await sql`UPDATE bookings SET status = 'cancelled' WHERE venue_id = ${V}`
  const old = async over => { const b = await booking(over); await sql`UPDATE bookings SET time_set_at = now() - interval '2 days' WHERE id = ${b.id}`; return b }
  const b = await old({ starts_at: await at(19), status: 'unconfirmed' })
  await old({ starts_at: await at(12) })                          // begun, or about to
  await old({ starts_at: await at(19), status: 'reconfirmed' })   // staff have rung them
  await old({ starts_at: await at(43) })                          // tomorrow
  await booking({ starts_at: await at(20) })                      // made today
  const late = await old({ starts_at: await at(24) })             // tonight, past midnight

  await set({ day_at: '15:00' }); assert.equal(await askToConfirm(quiet), 0, 'not yet')
  await set({ day_at: '09:00' }); assert.equal(await askToConfirm(quiet), 0, 'too late to ask')
  await set({ day_at: '11:30' }); assert.equal(await askToConfirm(quiet), 2)
  assert.equal(await askToConfirm(quiet), 0, 'once')
  await sweepTexts(quiet)
  assert.equal(fake.sent.length, 2)
  const text = fake.sent.find(m => m.Body.includes('19:00'))
  assert.match(text.Body, /are you still coming\? Your table for 4, \w{3} \d+ \w+ at 19:00\. Please answer here/)
  const row = async id => (await ok(owner.get('/api/bookings/' + id)))
  assert.ok((await row(b.id)).confirm_asked_at)

  // Opening it (a phone's preview does too) changes nothing.
  const url = '/manage/' + linkIn(text)
  const p = await page(url)
  assert.equal(p.status, 200)
  assert.match(p.body, /Are you still coming/)
  assert.match(p.body, /19:00/)
  assert.equal((await row(b.id)).guest_confirmed_at, null)
  assert.equal((await page('/manage/' + 'A'.repeat(12))).status, 404)

  // A page that shows a time the booking no longer has confirms nothing.
  assert.equal((await form(url + '/confirm', { starts_at: new Date(await at(18)).toISOString() })).status, 409)
  assert.equal((await form(url + '/confirm', { starts_at: 'x' })).status, 409)
  const yes = await form(url + '/confirm', { starts_at: new Date(b.starts_at).toISOString() })
  assert.deepEqual([yes.status, yes.to], [302, url + '?flash=confirmed'])
  let now = await row(b.id)
  assert.ok(now.guest_confirmed_at)
  assert.equal(now.status, 'confirmed')
  assert.doesNotMatch((await page(url)).body, /Are you still coming/)

  // Moved: the answer was for the old time.
  await sql`UPDATE bookings SET starts_at = starts_at + interval '1 hour', ends_at = ends_at + interval '1 hour' WHERE id = ${b.id}`
  now = await row(b.id)
  assert.deepEqual([now.guest_confirmed_at, now.confirm_asked_at], [null, null])
  assert.equal(await askToConfirm(quiet), 0, 'moved today: they have just heard')

  // Don't text me again.
  assert.equal((await form(url + '/no-texts')).status, 302)
  assert.equal((await sendText(ids.a, (await textNewBooking(ids.a, await booking({ guest_phone: b.guest_phone }))).id)).reason, 'stopped')
  assert.ok((await ok(owner.get('/api/texts/stops'))).some(s => s.by_guest && s.ends === b.guest_phone.slice(-3)))

  // Two days after the booking the link is over.
  await sql`UPDATE bookings SET starts_at = now() - interval '3 days', ends_at = now() - interval '2 days' WHERE id = ${late.id}`
  assert.equal((await page('/manage/' + linkIn(fake.sent.find(m => m !== text)))).status, 404)
  await sql`UPDATE venues SET timezone = ${oldZone} WHERE id = ${V}`
})

test('through the doors: staff\'s booking and the guest\'s', async () => {
  const wait = async id => { for (let i = 0; i < 60; i++) { const [m] = await sql`SELECT * FROM text_messages WHERE booking_id = ${id}`; if (m) return m; await new Promise(r => setTimeout(r, 50)) } }
  const s = await ok(owner.post('/api/bookings/admin-override', { venue_id: V, date: openDay(9), time: '13:00', covers: 2, table_ids: [], guest_name: 'Zqs', guest_phone: '07700 900701' }))
  assert.equal((await wait(s.id))?.kind, 'booking_made')
  await sql`UPDATE text_messages SET status = 'skipped' WHERE status = 'queued'`
})

test('chat guests are counted apart, not as this server', async () => {
  const { visitorOf, VISITOR_HEADER } = await import('../src/middleware/auth.js')
  const { callApi, makeContext } = await import('../src/ai/context.js')
  const inside = { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET }
  assert.equal(visitorOf({ ip: '127.0.0.1', headers: { ...inside, [VISITOR_HEADER]: 'someone' } }), 'someone')
  assert.equal(visitorOf({ ip: '127.0.0.1', headers: inside }), null)
  assert.equal(visitorOf({ ip: '203.0.113.7', headers: { [VISITOR_HEADER]: 'forged' } }), '203.0.113.7')
  let got
  const app = { inject: async r => { got = r.headers; return { statusCode: 200, json: () => ({}) } } }
  await callApi(makeContext({ app, channel: 'guest_whatsapp', visitor: '+447700900111' }), 'GET', '/x')
  assert.equal(got[VISITOR_HEADER], '%2B447700900111')
})

test('a text that didn\'t arrive takes the mark off; one cut off half way puts it on', async () => {
  const row = over => sql`INSERT INTO text_messages (tenant_id, venue_id, kind, once_key, booking_id, for_start, to_phone, to_key, body, status, claimed_at)
    VALUES (${ids.a}, ${V}, 'booking_day', ${'zq' + ++n}, ${over.b.id}, ${over.b.starts_at}, '+447700900601', '7700900601', 'x', ${over.status}, now() - interval '20 minutes') RETURNING *`
  const mark = async b => !!(await sql`SELECT confirm_asked_at FROM bookings WHERE id = ${b.id}`)[0].confirm_asked_at
  const b = await booking()
  const [m] = await row({ b, status: 'sending' })
  await sweepTexts(quiet)
  assert.equal(await mark(b), true)
  const [{ hook_token }] = await sql`SELECT hook_token FROM text_settings WHERE tenant_id = ${ids.a}`
  const { officeOrigin } = await import('../src/services/platformHost.js')
  const path = '/webhooks/texts/' + hook_token + '/' + m.id
  const body = { MessageStatus: 'undelivered', ErrorCode: '30006' }
  assert.equal((await form(path, body, { 'x-twilio-signature': sign(officeOrigin() + path, body) })).status, 200)
  assert.equal(await mark(b), false, 'staff ring them')
})

test('moved a little after the text: its page still asks; no more texts goes to the number that got it', async () => {
  const b = await booking({ guest_phone: '07700 900611' })
  const [m] = await sql`INSERT INTO text_messages (tenant_id, venue_id, kind, once_key, booking_id, for_start, to_phone, to_key, body, link_secret)
    SELECT ${ids.a}, ${V}, 'booking_day', ${'zq' + ++n}, ${b.id}, ${b.starts_at}, '+447700900611', '7700900611', 'x', NULL RETURNING *`
  assert.equal((await sendText(ids.a, m.id)).status, 'sent')
  const { newBookingLink } = await import('../src/services/textLinks.js')
  const { withTenant } = await import('../src/config/db.js')
  const url = '/manage/' + await withTenant(ids.a, tx => newBookingLink(tx, b))
  await sql`UPDATE bookings SET starts_at = starts_at + interval '15 minutes', ends_at = ends_at + interval '15 minutes', guest_phone = '07700 900622' WHERE id = ${b.id}`
  assert.match((await page(url)).body, /Are you still coming/)
  await form(url + '/no-texts')
  const stops = (await ok(owner.get('/api/texts/stops'))).filter(s => s.by_guest).map(s => s.ends)
  assert.ok(stops.includes('611') && !stops.includes('622'), stops.join())
})

test('the area switched off on Roles and access: nothing is written or sent', async () => {
  const waiting = (await made()).row
  await sql`INSERT INTO tenant_modules (tenant_id, module_key, is_enabled) VALUES (${ids.a}, 'texts', false) ON CONFLICT (tenant_id, module_key) DO UPDATE SET is_enabled = false`
  assert.equal((await made()).row, null)
  assert.equal((await sendText(ids.a, waiting.id)).reason, 'off')
  await sql`UPDATE tenant_modules SET is_enabled = true WHERE tenant_id = ${ids.a} AND module_key = 'texts'`
})

test('a trial that ended is no trial after a test', async () => {
  fake.account.type = 'Trial'
  assert.equal((await ok(owner.put('/api/texts/account', account))).is_trial, true)
  fake.account.type = 'Full'
  await ok(owner.post('/api/texts/test', { venue_id: V, to: '07700 900112' }))
  assert.equal((await ok(owner.get('/api/texts/account'))).is_trial, false)
})

test('a practice group sends nothing, and says so', async () => {
  await sql`UPDATE tenants SET is_practice = true WHERE id = ${ids.a}`
  const { row } = await made()
  await sql`UPDATE tenants SET is_practice = false WHERE id = ${ids.a}`
  assert.deepEqual([row.status, row.provider, row.link_secret, row.sent_day], ['sent', 'practice', null, null])
  await sweepTexts(quiet)
  assert.equal(fake.asked, 0)
})

test('a guest\'s export has their texts, and an erasure takes them', async () => {
  const [c] = await sql`INSERT INTO customers (tenant_id, name, phone) VALUES (${ids.a}, 'Zqe Erase', '07700 900777') RETURNING id`
  const sent = (await made({ guest_phone: '+447700900777' })).row
  await sendText(ids.a, sent.id)
  const waiting = (await made({ guest_phone: '07700900777' })).row
  assert.match((await owner.get(`/api/customers/${c.id}/export`)).body, /your table for 4 is booked/)
  await ok(owner.post(`/api/customers/${c.id}/anonymise`, {}))
  const [a, b] = [await textOf(sent.id), await textOf(waiting.id)]
  assert.deepEqual([a.to_phone, a.to_key, a.body, a.status], [null, null, null, 'sent'])
  assert.deepEqual([b.to_phone, b.status, b.link_secret], [null, 'skipped', null])
})

test('words a venue can\'t save', async () => {
  const bad = async (words, re) => { const r = await owner.put(`/api/texts/venues/${V}`, { ...VENUE, day_words: words }); assert.equal(r.status, 422, r.body); assert.match(r.json.error, re) }
  await bad('Please confirm', /Put \{link\} in once/)
  await bad('{link} {price}', /isn't one of the fields/)
  await bad('{link} ' + 'x'.repeat(460), /too long/)
})
