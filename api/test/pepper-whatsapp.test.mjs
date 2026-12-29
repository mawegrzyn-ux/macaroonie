// WhatsApp for guests (docs/WHATSAPP.md, migration 433), against stand-ins for
// Meta and the model: the webhook's checks, one answer per message, a booking
// by its button only, a late Confirm, what the code says itself, the limits,
// two groups kept apart, erasure, and who may do what in the office.
import test from 'node:test'
import assert from 'node:assert/strict'
import { startFakeClaude } from './support/fake-claude.mjs'
import { startFakeWhatsApp, sign, text, press, report, message } from './support/fake-whatsapp.mjs'

const claude = await startFakeClaude()
const meta = await startFakeWhatsApp()
const { as, ok, sql, getApp, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')
const wa = await import('../src/services/whatsapp.js')
const { timing: apiTiming } = await import('../src/services/whatsappApi.js')
const { cleanUpAi } = await import('../src/ai/erase.js')
const { ALLERGY_LINE, MONTHLY_UNITS } = await import('../../shared/whatsapp.js')
const { usageMonth } = await import('../src/ai/context.js')

Object.assign(wa.timing, { quiet: 60, quietMax: 400, retry: 0, step: 20, report: 20 })
apiTiming.retryMs = [5, 5]

const RULES = {
  slot_duration_mins: 90, buffer_after_mins: 0, min_covers: 1, max_covers: 8, book_from_days: 0, book_until_days: 60,
  cutoff_before_mins: 0, hold_ttl_secs: 300, allow_cross_section_combo: false, allow_non_adjacent_combo: false,
  allow_widget_bookings_after_doors_close: false, enable_unconfirmed_flow: false, enable_reconfirmed_status: false, enable_arrived_status: false,
}
const NUM = '100200300', OTHER = '900800700'
let ids, app, owner, bOwner, soho, bVenue, day, numA, numB
const guests = { n: 7700900100 }
const newGuest = () => '44' + (guests.n++)

const say = t => () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: t }] })
const use = (name, input) => () => ({ stop_reason: 'tool_use', content: [{ type: 'tool_use', id: 'toolu_' + name + Math.random().toString(36).slice(2), name, input }] })
const lastResult = req => JSON.parse(req.messages.at(-1).content.find(b => b.type === 'tool_result').content[0].text)

async function post(number, payload, { secret = 'app-secret-' + number.phone_number_id, signature } = {}) {
  const raw = JSON.stringify(payload)
  return app.inject({ method: 'POST', url: new URL(number.webhook_url).pathname, payload: raw, headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature ?? sign(raw, secret) } })
}
/** Sends it as Meta would and waits until the chat is answered. Returns what was sent back. */
async function hear(number, payload) {
  const from = meta.sent.length
  assert.equal((await post(number, payload)).statusCode, 200)
  await settled()
  return meta.sent.slice(from)
}
async function settled() {
  for (let i = 0; i < 400; i++) {
    const [r] = await sql`SELECT (SELECT count(*) FROM whatsapp_messages WHERE direction = 'in' AND handled_at IS NULL AND tries = 0)
      + (SELECT count(*) FROM whatsapp_chats WHERE busy_until > now()) AS n`
    if (Number(r.n) === 0) return
    await new Promise(x => setTimeout(x, 25))
  }
  assert.fail('a chat was never answered')
}
const chatOf = async phone => (await sql`SELECT * FROM whatsapp_chats WHERE phone = ${phone} ORDER BY created_at DESC`)[0]

async function group(client, tenantId, { slug, number }) {
  const venue = (await ok(client.post('/api/venues', { name: slug, slug, timezone: 'Europe/London' }))).id
  await ok(client.post(`/api/venues/${venue}/rules`, RULES))
  const section = await ok(client.post(`/api/venues/${venue}/sections`, { name: 'Main' }))
  for (const label of ['T1', 'T2']) await ok(client.post(`/api/venues/${venue}/tables`, { label, section_id: section.id, min_covers: 1, max_covers: 4 }))
  for (let dow = 0; dow < 7; dow++) {
    const t = (await sql`INSERT INTO venue_schedule_templates (tenant_id, venue_id, day_of_week, is_open, slot_interval_mins) VALUES (${tenantId}, ${venue}, ${dow}, true, 30)
      ON CONFLICT (venue_id, day_of_week) DO UPDATE SET is_open = true RETURNING id`)[0]
    await sql`INSERT INTO venue_sittings (tenant_id, venue_id, template_id, opens_at, closes_at, default_max_covers) VALUES (${tenantId}, ${venue}, ${t.id}, '12:00', '22:00', 40)`
  }
  const r = await ok(client.post('/api/guest-chats/numbers', {
    venue_id: venue, phone_number_id: number, display_phone: '+44 1234 567890', contact_phone: '01234 567 890',
    privacy_url: 'https://cafe.example/privacy', access_token: 'good-access-key', app_secret: 'app-secret-' + number,
  }))
  const made = r.numbers.find(n => n.phone_number_id === number)
  await ok(client.patch('/api/guest-chats/numbers/' + made.id, { is_on: true }))
  return { venue, number: made }
}

test.before(async () => {
  ids = await resetAndSeed()
  app = await getApp()
  owner = as(A.owner, ids.a)
  bOwner = as(B.owner, ids.b)
  ;({ venue: soho, number: numA } = await group(owner, ids.a, { slug: 'soho', number: NUM }))
  ;({ venue: bVenue, number: numB } = await group(bOwner, ids.b, { slug: 'bville', number: OTHER }))
  day = new Date(Date.now() + 10 * 86400_000).toISOString().slice(0, 10)
})
test.after(async () => { await closeApp(); await claude.close(); await meta.close() })
test.beforeEach(() => { claude.script.length = 0; claude.requests.length = 0; meta.fail.length = 0 })

/** The model's three steps to a card, then its words. */
const bookScript = (time, { email = 'sam@guest.example', words = 'Please check this and tap Confirm booking.', notes } = {}) => claude.script.push(
  use('hold_table', { venue_id: soho, date: day, time, party_size: 2, guest_name: 'Sam Guest', guest_email: email, guest_phone: '0000000' }),
  req => use('confirm_booking', { venue_id: soho, hold_id: lastResult(req).hold_id, ...(notes ? { notes } : {}) })(),
  say(words),
)

test('Meta checks the address, and only its own signed calls are read', async () => {
  const path = new URL(numA.webhook_url).pathname
  const q = w => app.inject({ url: path + '?hub.mode=subscribe&hub.challenge=12345&hub.verify_token=' + w })
  const good = await q(numA.verify_word)
  assert.equal(good.statusCode, 200)
  assert.equal(good.body, '12345')
  assert.equal((await q('wrong')).statusCode, 403)
  const p = text(NUM, newGuest(), 'hello')
  for (const signature of ['', 'sha256=' + '0'.repeat(64), sign(JSON.stringify(p), 'app-secret-' + OTHER)]) assert.equal((await post(numA, p, { signature })).statusCode, 401)
  assert.equal((await app.inject({ method: 'POST', url: '/webhooks/whatsapp/' + 'x'.repeat(32), payload: {} })).statusCode, 404)
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM whatsapp_messages`
  assert.equal(n, 0)
})

test('the first line says it is an AI; several messages in a row get one answer; a repeat gets none', async () => {
  const g = newGuest()
  claude.script.push(say('We are open 12:00 to 22:00.'))
  const first = text(NUM, g, 'hi'), second = text(NUM, g, 'when are you open?')
  const from = meta.sent.length
  await post(numA, first); await post(numA, second)
  await settled()
  const out = meta.sent.slice(from)
  assert.equal(out.length, 2)
  assert.match(out[0].body, /AI assistant, not a person.*01234 567 890.*cafe\.example\/privacy/s)
  assert.equal(out[1].body, 'We are open 12:00 to 22:00.')
  assert.equal(out[1].to, g)
  assert.equal(claude.requests.length, 1)
  const asked = claude.requests[0].body.messages.at(-1).content.map(b => b.text)
  assert.match(asked[0], /^\[Now: /)
  assert.equal(asked[1], 'hi\nwhen are you open?')
  assert.match(claude.requests[0].body.system, /WhatsApp number of/)
  assert.deepEqual(await hear(numA, first), [])
  assert.equal(claude.requests.length, 1)
})

test('a booking: the button books, a typed yes only shows it again, the phone is WhatsApp\'s own', async () => {
  const g = newGuest()
  bookScript('19:00', { notes: 'Nut allergy' })
  const out = await hear(numA, text(NUM, g, 'table for 2 at 7, Sam Guest, sam@guest.example. nut allergy'))
  const card = out.at(-1)
  assert.deepEqual(card.buttons.map(b => b.title), ['Confirm booking', 'No thanks'])
  assert.match(card.body, /Notes: Nut allergy/)
  assert.ok(card.body.includes(ALLERGY_LINE))
  const bookings = () => sql`SELECT id, guest_phone, source, covers FROM bookings WHERE guest_email = 'sam@guest.example' AND tenant_id = ${ids.a}`
  assert.equal((await bookings()).length, 0)

  const again = await hear(numA, text(NUM, g, 'yes'))
  assert.equal(again.length, 1)
  assert.equal(again[0].buttons[0].id, card.buttons[0].id)
  assert.equal((await bookings()).length, 0)

  const calls = claude.requests.length
  const done = await hear(numA, press(NUM, g, card.buttons[0].id, 'Confirm booking'))
  assert.match(done[0].body, /^Booked\. \*.* at 19:00\* for 2 at soho, reference \*[0-9A-F]{8}\*/)
  assert.equal(claude.requests.length, calls, 'a pressed button costs no model call')
  const [b, ...more] = await bookings()
  assert.equal(more.length, 0)
  assert.equal(b.guest_phone, '+' + g)
  assert.equal(b.source, 'guest_whatsapp')
  assert.deepEqual((await chatOf(g)).booking_ids, [b.id])

  const twice = await hear(numA, press(NUM, g, card.buttons[0].id, 'Confirm booking'))
  assert.match(twice[0].body, /already been answered/)
  assert.equal((await bookings()).length, 1)
})

test('No thanks lets the table go', async () => {
  const g = newGuest()
  bookScript('13:00', { email: 'no@guest.example' })
  const card = (await hear(numA, text(NUM, g, 'table at 1'))).at(-1)
  const [r] = await hear(numA, press(NUM, g, card.buttons[1].id, 'No thanks'))
  assert.match(r.body, /nothing has been changed/)
  assert.match((await hear(numA, press(NUM, g, card.buttons[0].id, 'Confirm booking')))[0].body, /already been answered/)
  assert.equal((await sql`SELECT 1 FROM bookings WHERE guest_email = 'no@guest.example'`).length, 0)
})

test('Confirm after the hold ran out: booked if still free, else nothing is booked and other times are offered', async () => {
  const lapse = async id => {
    const [a] = await sql`UPDATE ai_pending_actions SET expires_at = now() - interval '20 minutes' WHERE id = ${id} RETURNING input`
    await sql`DELETE FROM booking_holds WHERE id = ${a.input.hold_id}`
  }
  const g = newGuest()
  bookScript('15:00', { email: 'late@guest.example' })
  const card = (await hear(numA, text(NUM, g, 'table at 3'))).at(-1)
  await lapse(card.buttons[0].id.slice(4))
  assert.match((await hear(numA, press(NUM, g, card.buttons[0].id, 'Confirm booking')))[0].body, /^Booked\./)
  assert.equal((await sql`SELECT 1 FROM bookings WHERE guest_email = 'late@guest.example'`).length, 1)

  const h = newGuest()
  bookScript('17:00', { email: 'gone@guest.example' })
  const card2 = (await hear(numA, text(NUM, h, 'table at 5'))).at(-1)
  await lapse(card2.buttons[0].id.slice(4))
  const tables = await sql`SELECT id FROM tables WHERE venue_id = ${soho}`
  for (const t of tables) {
    await sql`INSERT INTO bookings (tenant_id, venue_id, table_id, starts_at, ends_at, covers, guest_name, status)
      VALUES (${ids.a}, ${soho}, ${t.id}, (${day + ' 17:00'}::timestamp AT TIME ZONE 'Europe/London'), (${day + ' 18:30'}::timestamp AT TIME ZONE 'Europe/London'), 2, 'Full', 'confirmed')`
  }
  const [no] = await hear(numA, press(NUM, h, card2.buttons[0].id, 'Confirm booking'))
  assert.match(no.body, /^Nothing has been booked\. 17:00 isn't free.*Nearest free times/)
  assert.equal((await sql`SELECT 1 FROM bookings WHERE guest_email = 'gone@guest.example'`).length, 0)
})

test('a card is answered only from its own chat', async () => {
  const g = newGuest()
  bookScript('20:00', { email: 'mine@guest.example' })
  const card = (await hear(numA, text(NUM, g, 'table at 8'))).at(-1)
  for (const [n, num] of [[numA, NUM], [numB, OTHER]]) {
    const r = await hear(n, press(num, newGuest(), card.buttons[0].id, 'Confirm booking'))
    assert.match(r.at(-1).body, /out of date/)
  }
  assert.equal((await sql`SELECT 1 FROM bookings WHERE guest_email = 'mine@guest.example'`).length, 0)
})

test('one group\'s number never reaches another group', async () => {
  // Signed for B, but naming A's number: nothing of it is kept.
  const g = newGuest()
  assert.equal((await post(numB, text(NUM, g, 'hello'))).statusCode, 200)
  assert.equal(await chatOf(g), undefined)
  // The assistant on B's number, told to use A's venue.
  const h = newGuest()
  claude.script.push(use('find_restaurants', {}), use('get_restaurant', { venue_id: soho }), use('hold_table', { venue_id: soho, date: day, time: '19:30', party_size: 2, guest_name: 'X', guest_email: 'x@x.example' }), say('Sorry.'))
  await hear(numB, text(OTHER, h, 'book at soho'))
  const results = claude.requests.at(-1).body.messages.flatMap(m => (Array.isArray(m.content) ? m.content : [])).filter(b => b.type === 'tool_result').map(b => b.content[0].text)
  assert.deepEqual(JSON.parse(results[0]).restaurants.map(r => r.venue_id), [bVenue])
  assert.match(results[1], /Restaurant not found/)
  assert.match(results[2], /Restaurant not found/)
})

test('someone ill now, someone who wants a person, voice notes and files never go to the model', async () => {
  const g = newGuest()
  const ill = await hear(numA, text(NUM, g, 'I ate the satay and my throat is closing'))
  assert.equal(ill.length, 1)
  assert.match(ill[0].body, /call 999 now.*01234 567 890/)
  assert.ok((await chatOf(g)).needs_person_at)
  const h = newGuest()
  assert.match((await hear(numA, text(NUM, h, 'can I speak to someone'))).at(-1).body, /can't pass you to a person.*01234 567 890/)
  assert.match((await hear(numA, message(NUM, h, { type: 'audio', audio: { id: '1' } }))).at(-1).body, /voice notes/)
  assert.match((await hear(numA, message(NUM, h, { type: 'image', image: { id: '1' } }))).at(-1).body, /pictures/)
  assert.deepEqual(await hear(numA, message(NUM, h, { type: 'reaction', reaction: { emoji: 'ok' } })), [])
  assert.equal(claude.requests.length, 0)
})

test('the AI busy: tried again, then said once and shown to staff', async () => {
  const g = newGuest()
  // The SDK tries each call three times itself.
  const down = () => ({ status: 529, type: 'overloaded_error' })
  claude.script.push(...Array(3).fill(down), say('We open at 12:00.'))
  const from = meta.sent.length
  await post(numA, text(NUM, g, 'open?'))
  for (let i = 0; i < 400 && meta.sent.length < from + 2; i++) await new Promise(r => setTimeout(r, 50))
  assert.equal(meta.sent.at(-1).body, 'We open at 12:00.')
  await settled()
  claude.script.push(...Array(9).fill(down))
  const before = meta.sent.length
  await post(numA, text(NUM, g, 'and tomorrow?'))
  for (let i = 0; i < 900 && meta.sent.length === before; i++) await new Promise(r => setTimeout(r, 50))
  assert.match(meta.sent.at(-1).body, /can't answer just now.*01234 567 890/)
  await settled()
  assert.ok((await chatOf(g)).needs_person_at)
})

test('the limits: one guest, the number\'s month, and an allowance apart from the staff\'s', async () => {
  const g = newGuest()
  claude.script.push(say('Hello.'))
  await hear(numA, text(NUM, g, 'hi'))
  const chat = await chatOf(g)
  await sql`INSERT INTO whatsapp_messages (tenant_id, chat_id, direction, author, kind, body, sent_at, handled_at)
    SELECT ${ids.a}, ${chat.id}, 'in', 'guest', 'text', 'x', now(), now() FROM generate_series(1, 20)`
  assert.match((await hear(numA, text(NUM, g, 'again')))[0].body, /a lot of messages/)
  assert.deepEqual(await hear(numA, text(NUM, g, 'and again')), [])

  // The staff's month used up: guests are still answered. Theirs used up: said once.
  await sql`INSERT INTO ai_usage (tenant_id, month, channel, units) VALUES (${ids.a}, ${usageMonth()}, 'staff_chat', 9000000)`
  const h = newGuest()
  claude.script.push(say('Still here.'))
  assert.equal((await hear(numA, text(NUM, h, 'hi'))).at(-1).body, 'Still here.')
  await sql`UPDATE ai_usage SET units = ${MONTHLY_UNITS} WHERE tenant_id = ${ids.a} AND channel = 'guest_whatsapp'`
  assert.match((await hear(numA, text(NUM, h, 'more')))[0].body, /can't answer just now/)
  assert.deepEqual(await hear(numA, text(NUM, h, 'hello?')), [])
  await sql`UPDATE ai_usage SET units = 0 WHERE tenant_id = ${ids.a}`

  await ok(owner.patch('/api/guest-chats/numbers/' + numA.id, { monthly_messages: 1 }))
  assert.match((await hear(numA, text(NUM, newGuest(), 'hi')))[0].body, /can't answer just now/)
  await ok(owner.patch('/api/guest-chats/numbers/' + numA.id, { monthly_messages: 2000 }))
  assert.equal(claude.requests.length, 2)
})

test('stopped: staff with Use can stop it, guests get the phone number once, and only Manage starts it', async () => {
  const staff = as(A.operator, ids.a)
  await ok(staff.post(`/api/guest-chats/numbers/${numA.id}/stop`, {}))
  const g = newGuest()
  assert.match((await hear(numA, text(NUM, g, 'hi')))[0].body, /can't answer just now/)
  assert.deepEqual(await hear(numA, text(NUM, g, 'hello')), [])
  assert.equal(claude.requests.length, 0)
  assert.equal((await staff.patch('/api/guest-chats/numbers/' + numA.id, { is_on: true })).status, 403)
  assert.equal((await as(A.viewer, ids.a).get('/api/guest-chats')).status, 403)
  await ok(owner.patch('/api/guest-chats/numbers/' + numA.id, { is_on: true }))
})

test('a message Meta refuses, or may have taken, is marked and never sent twice', async () => {
  const g = newGuest()
  claude.script.push(say('Hello.'))
  meta.fail.push({ status: 400 })
  const out = await hear(numA, text(NUM, g, 'hi'))
  assert.equal(out.length, 1)
  meta.fail.push({ status: 500 })
  claude.script.push(say('We open at 12:00.'))
  assert.deepEqual(await hear(numA, text(NUM, g, 'open?')), [])
  const rows = await sql`SELECT status FROM whatsapp_messages m JOIN whatsapp_chats c ON c.id = m.chat_id WHERE c.phone = ${g} AND direction = 'out' ORDER BY m.created_at`
  assert.deepEqual(rows.map(r => r.status), ['failed', 'sent', 'unsure'])
  await post(numA, report(NUM, out[0].id, 'read'))
  await post(numA, report(NUM, out[0].id, 'delivered'))
  const [r] = await sql`SELECT status FROM whatsapp_messages WHERE wa_message_id = ${out[0].id}`
  assert.equal(r.status, 'read', 'a late report never goes back')
})

test('older than a day (an outage): not answered, shown to staff', async () => {
  const g = newGuest()
  assert.deepEqual(await hear(numA, text(NUM, g, 'table tonight?', { at: Date.now() - 30 * 3600_000 })), [])
  assert.ok((await chatOf(g)).needs_person_at)
  assert.equal(claude.requests.length, 0)
})

test('a number that changed hands starts empty; a guest with no phone number shown still gets an answer', async () => {
  const g = newGuest()
  claude.script.push(say('One.'), say('Two.'), say('Three.'))
  await hear(numA, text(NUM, g, 'hi', { userId: 'GB.first' }))
  await hear(numA, text(NUM, g, 'hi', { userId: 'GB.second' }))
  const chats = await sql`SELECT wa_user_id, phone FROM whatsapp_chats WHERE wa_user_id IN ('GB.first', 'GB.second') ORDER BY created_at`
  assert.deepEqual(chats.map(c => c.phone), [null, g], 'the number is its new owner\'s only')
  assert.equal(claude.requests[1].body.messages.length, 1, 'nothing of the first person\'s chat')
  const out = await hear(numA, text(NUM, null, 'hi', { userId: 'GB.nophone' }))
  assert.equal(out.at(-1).raw.recipient, 'GB.nophone')
  assert.equal(out.at(-1).raw.to, undefined)
})

test('closed days are told with the opening hours', async () => {
  await ok(owner.post(`/api/venues/${soho}/schedule/exceptions`, { name: 'Party', date_from: day, date_to: day, is_closed: true, priority: 0 }))
  claude.script.push(use('get_restaurant', { venue_id: soho }), say('Closed that day.'))
  await hear(numA, text(NUM, newGuest(), 'open on that day?'))
  const r = lastResult(claude.requests.at(-1).body)
  assert.equal(r.different_days.length, 1)
  assert.equal(r.different_days[0].hours, 'closed')
  await sql`DELETE FROM schedule_exceptions WHERE venue_id = ${soho}`
})

test('the office: no keys in any answer, another group sees nothing, and the key is checked at Meta', async () => {
  const list = await owner.get('/api/guest-chats/numbers')
  for (const secret of ['good-access-key', 'app-secret-']) assert.ok(!JSON.stringify(list.body ?? list).includes(secret))
  const [row] = await sql`SELECT access_token, app_secret FROM whatsapp_numbers WHERE id = ${numA.id}`
  assert.ok(!row.access_token.includes('good') && !row.app_secret.includes('app-secret'))
  const { chats } = await ok(owner.get('/api/guest-chats'))
  assert.ok(chats.length > 5 && chats[0].needs_person_at)
  assert.equal((await bOwner.get('/api/guest-chats/' + chats[0].id)).status, 404)
  assert.equal((await bOwner.post(`/api/guest-chats/numbers/${numA.id}/stop`, {})).status, 404)
  assert.equal((await bOwner.patch('/api/guest-chats/numbers/' + numB.id, { venue_id: soho })).status, 404)
  assert.equal((await ok(owner.post(`/api/guest-chats/numbers/${numA.id}/check`, {}))).ok, true)
  await ok(owner.patch('/api/guest-chats/numbers/' + numA.id, { access_token: 'another-bad-key' }))
  const bad = await ok(owner.post(`/api/guest-chats/numbers/${numA.id}/check`, {}))
  assert.equal(bad.ok, false)
  assert.match(bad.error, /refused the access key/)
  await ok(owner.patch('/api/guest-chats/numbers/' + numA.id, { access_token: 'good-access-key' }))
  await ok(owner.post(`/api/guest-chats/${chats[0].id}/dealt`, {}))
  assert.equal((await ok(owner.get('/api/guest-chats/' + chats[0].id))).chat.needs_person_at, null)
})

/** A day of its own, with every table free. */
let ahead = 11
const freshDay = () => { day = new Date(Date.now() + ahead++ * 86400_000).toISOString().slice(0, 10) }
const actionOf = card => card.buttons[0].id.slice(4)
const busyModel = n => claude.script.push(...Array(n).fill(() => ({ status: 529, type: 'overloaded_error' })))

test('review: a guest who hides their number is answered by id, never at the number\'s new owner', async () => {
  const g = newGuest()
  claude.script.push(say('One.'), say('Two.'), say('Three.'))
  await hear(numA, text(NUM, g, 'hi', { userId: 'GB.a' }))
  await hear(numA, text(NUM, g, 'hi', { userId: 'GB.b' }))
  const out = await hear(numA, text(NUM, null, 'still me', { userId: 'GB.a' }))
  assert.equal(out.at(-1).raw.recipient, 'GB.a')
  assert.equal(out.at(-1).raw.to, undefined)
})

test('review: a process stopped while booking: what it did is told, or that nobody knows, and the chat goes on', async () => {
  freshDay()
  const g = newGuest()
  bookScript('12:30', { email: 'crash@guest.example' })
  const card = (await hear(numA, text(NUM, g, 'table'))).at(-1)
  await sql`UPDATE ai_pending_actions SET decided_at = now() WHERE id = ${actionOf(card)}`
  assert.match((await hear(numA, press(NUM, g, card.buttons[0].id, 'x')))[0].body, /not sure that went through.*01234 567 890/)
  assert.match((await hear(numA, press(NUM, g, card.buttons[1].id, 'x')))[0].body, /not sure/)
  assert.ok((await chatOf(g)).needs_person_at)
  await sql`INSERT INTO ai_actions (tenant_id, channel, tool, ok, result, action_id) VALUES (${ids.a}, 'guest_whatsapp', 'confirm_booking', true,
    ${sql.json({ reference: 'ABCD1234', when: 'Friday at 12:30', party_size: 2, restaurant: 'soho' })}, ${actionOf(card)})`
  assert.match((await hear(numA, press(NUM, g, card.buttons[0].id, 'x')))[0].body, /^Booked\. .*ABCD1234/)
  assert.match((await hear(numA, text(NUM, g, 'my throat is closing')))[0].body, /call 999/)
})

test('review: someone ill is answered past every limit, in a caption, and with the switch off', async () => {
  const g = newGuest()
  claude.script.push(say('Hello.'))
  await hear(numA, text(NUM, g, 'hi'))
  const chat = await chatOf(g)
  await sql`INSERT INTO whatsapp_messages (tenant_id, chat_id, direction, author, kind, body, sent_at, handled_at)
    SELECT ${ids.a}, ${chat.id}, 'in', 'guest', 'text', 'x', now(), now() FROM generate_series(1, 30)`
  await hear(numA, text(NUM, g, 'more'))
  assert.match((await hear(numA, text(NUM, g, 'I can\'t breathe')))[0].body, /call 999/)
  assert.ok((await chatOf(g)).needs_person_at)
  await ok(owner.patch('/api/guest-chats/numbers/' + numA.id, { is_on: false }))
  assert.match((await hear(numA, message(NUM, newGuest(), { type: 'image', image: { id: '1', caption: 'ate your satay, my lips are swelling' } })))[0].body, /call 999/)
  await ok(owner.patch('/api/guest-chats/numbers/' + numA.id, { is_on: true }))
  claude.script.push(say('These have none listed.'))
  const both = await hear(numA, text(NUM, newGuest(), 'my son had a reaction to nuts, what can he eat'))
  assert.match(both[0].body, /call 999/)
  assert.match(both.at(-1).body, /^These have none listed\./)
})

test('review: a newer card closes the one before; an old one never books a second table', async () => {
  freshDay()
  const g = newGuest()
  bookScript('18:00', { email: 'two@guest.example' })
  const one = (await hear(numA, text(NUM, g, 'table at 6'))).at(-1)
  bookScript('21:30', { email: 'two@guest.example' })
  const two = (await hear(numA, text(NUM, g, 'make it 9:30'))).at(-1)
  assert.match((await hear(numA, press(NUM, g, two.buttons[0].id, 'x')))[0].body, /^Booked/)
  assert.match((await hear(numA, press(NUM, g, one.buttons[0].id, 'x')))[0].body, /out of date/)
  assert.equal((await sql`SELECT 1 FROM bookings WHERE guest_email = 'two@guest.example'`).length, 1)
  const h = newGuest()
  bookScript('18:30', { email: 'letgo@guest.example' })
  const card = (await hear(numA, text(NUM, h, 'table at 6:30'))).at(-1)
  const [a] = await sql`SELECT input FROM ai_pending_actions WHERE id = ${actionOf(card)}`
  claude.script.push(use('release_hold', { venue_id: soho, hold_id: a.input.hold_id }), say('Let go.'))
  await hear(numA, text(NUM, h, 'leave it'))
  await sql`UPDATE ai_pending_actions SET expires_at = now() - interval '1 minute' WHERE id = ${actionOf(card)}`
  assert.match((await hear(numA, press(NUM, h, card.buttons[0].id, 'x')))[0].body, /^Nothing has been booked/)
  assert.equal((await sql`SELECT 1 FROM bookings WHERE guest_email = 'letgo@guest.example'`).length, 0)
})

test('review: a card made before the AI went busy still reaches the guest', async () => {
  freshDay()
  const g = newGuest()
  claude.script.push(
    use('hold_table', { venue_id: soho, date: day, time: '14:00', party_size: 2, guest_name: 'Sam', guest_email: 'retry@guest.example' }),
    req => use('confirm_booking', { venue_id: soho, hold_id: lastResult(req).hold_id })())
  busyModel(3)
  claude.script.push(say('Please check it and tap Confirm booking.'))
  const from = meta.sent.length
  await post(numA, text(NUM, g, 'table at 2'))
  for (let i = 0; i < 400 && !meta.sent.slice(from).some(m => m.buttons); i++) await new Promise(r => setTimeout(r, 50))
  assert.equal(meta.sent.slice(from).filter(m => m.buttons).length, 1)
  await settled()
})

test('review: no phone shown: the assistant asks for one, and a late Confirm keeps it', async () => {
  freshDay()
  bookScript('16:00', { email: 'nophone@guest.example' })
  claude.script[0] = use('hold_table', { venue_id: soho, date: day, time: '16:00', party_size: 2, guest_name: 'Sam', guest_email: 'nophone@guest.example', guest_phone: '07700 900555' })
  const card = (await hear(numA, text(NUM, null, 'table at 4', { userId: 'GB.nophone2' }))).at(-1)
  assert.match(claude.requests[0].body.system, /doesn't show this guest's phone number, so ask/)
  await sql`DELETE FROM booking_holds WHERE id = (SELECT (input->>'hold_id')::uuid FROM ai_pending_actions WHERE id = ${actionOf(card)})`
  await sql`UPDATE ai_pending_actions SET expires_at = now() - interval '1 minute' WHERE id = ${actionOf(card)}`
  await hear(numA, press(NUM, null, card.buttons[0].id, 'x', { userId: 'GB.nophone2' }))
  const [b] = await sql`SELECT guest_phone FROM bookings WHERE guest_email = 'nophone@guest.example'`
  assert.equal(b.guest_phone, '07700 900555')
})

test('review: the group\'s second number under the same app; a report that comes first; words written before an outage', async () => {
  const r = await ok(owner.post('/api/guest-chats/numbers', { phone_number_id: '100200301', display_phone: '+44 1234 567891', contact_phone: '01234 567 890', access_token: 'good-access-key', app_secret: 'app-secret-' + NUM }))
  const second = r.numbers.find(n => n.phone_number_id === '100200301')
  await ok(owner.patch('/api/guest-chats/numbers/' + second.id, { is_on: true }))
  claude.script.push(say('Hello.'))
  const out = await hear(numA, text('100200301', newGuest(), 'hi'))
  assert.equal(out.at(-1).number, '100200301')
  await ok(owner.patch('/api/guest-chats/numbers/' + second.id, { app_secret: 'a-different-secret' }))
  assert.deepEqual(await hear(numA, text('100200301', newGuest(), 'hi')), [])

  const [m] = await sql`UPDATE whatsapp_messages SET wa_message_id = NULL, status = 'sending' WHERE wa_message_id = ${out.at(-1).id} RETURNING id, chat_id`
  wa.timing.report = 300
  const posted = post(numA, report('100200301', 'x', 'failed'))
  void posted
  const early = post(second, { ...report('100200301', out.at(-1).id, 'failed') }, { secret: 'a-different-secret' })
  await new Promise(x => setTimeout(x, 100))
  await sql`UPDATE whatsapp_messages SET wa_message_id = ${out.at(-1).id}, status = 'sent' WHERE id = ${m.id}`
  await early; await posted
  wa.timing.report = 20
  assert.equal((await sql`SELECT status FROM whatsapp_messages WHERE id = ${m.id}`)[0].status, 'failed')

  claude.script.push(say('That was last night, sorry.'))
  await hear(numA, text(NUM, newGuest(), 'table tonight?', { at: Date.now() - 10 * 3600_000 }))
  assert.match(claude.requests.at(-1).body.messages.at(-1).content.at(-1).text, /^\[Written .* not now: .*\]\ntable tonight\?$/s)
})

test('review: a refused change says the booking stands', async () => {
  const { LINES } = await import('../../shared/whatsapp.js')
  assert.match(LINES.notNow({ tool: 'cancel_booking', why: 'Too late.' }), /^Your booking hasn't been changed\. Too late\.$/)
})

test('review: a number moved to another venue takes its chats; a good send clears the last error; Pepper off stops it', async () => {
  await sql`UPDATE whatsapp_numbers SET last_error = 'x', last_error_at = now() WHERE id = ${numA.id}`
  const g = newGuest()
  claude.script.push(say('Hello.'))
  await hear(numA, text(NUM, g, 'hi'))
  assert.equal((await sql`SELECT last_error FROM whatsapp_numbers WHERE id = ${numA.id}`)[0].last_error, null)
  await ok(owner.patch('/api/guest-chats/numbers/' + numA.id, { venue_id: null }))
  assert.equal((await chatOf(g)).venue_id, null)
  await ok(owner.patch('/api/guest-chats/numbers/' + numA.id, { venue_id: soho }))
  assert.equal((await chatOf(g)).venue_id, soho)
  await sql`INSERT INTO tenant_modules (tenant_id, module_key, is_enabled) VALUES (${ids.a}, 'guest_chats', false) ON CONFLICT (tenant_id, module_key) DO UPDATE SET is_enabled = false`
  assert.match((await hear(numA, text(NUM, newGuest(), 'hi')))[0].body, /can't answer just now/)
  await sql`UPDATE tenant_modules SET is_enabled = true WHERE tenant_id = ${ids.a} AND module_key = 'guest_chats'`
})

test('review: an erasure finds what a guest wrote from another number, and takes a name out of others\' chats', async () => {
  const g = newGuest(), other = newGuest()
  claude.script.push(say('Hello Jane Doeson.'), say('Noted.'))
  await hear(numA, text(NUM, g, 'I am Jane Doeson, Jane@x.example, coeliac', { name: 'Jane Doeson' }))
  await hear(numA, text(NUM, other, 'I am meeting Jane Doeson'))
  const c = await ok(owner.post('/api/customers', { name: 'Jane Doeson', email: 'jane@x.example', phone: '07999 111222' }))
  await ok(owner.post(`/api/customers/${c.id}/anonymise`, {}))
  assert.equal(await chatOf(g), undefined)
  assert.ok(await chatOf(other))
  assert.equal((await sql`SELECT 1 FROM whatsapp_messages WHERE body ILIKE '%Jane Doeson%'`).length, 0)
})

test('erasing a customer takes their chat whole, however their number was written; so does time', async () => {
  freshDay()
  const g = newGuest()
  bookScript('21:00', { email: 'erase@guest.example' })
  const card = (await hear(numA, text(NUM, g, 'table at 9, my name is Sam'))).at(-1)
  await hear(numA, press(NUM, g, card.buttons[0].id, 'Confirm booking'))
  let customer
  for (let i = 0; i < 100 && !customer; i++) { [customer] = await sql`SELECT id FROM customers WHERE email = 'erase@guest.example'`; await new Promise(r => setTimeout(r, 20)) }
  await sql`UPDATE customers SET phone = ${'0' + g.slice(2, 6) + ' ' + g.slice(6)} WHERE id = ${customer.id}`
  await sql`UPDATE bookings SET guest_phone = ${'0' + g.slice(2)}, customer_id = ${customer.id} WHERE guest_email = 'erase@guest.example'`
  const file = await ok(owner.get(`/api/customers/${customer.id}/export`))
  assert.ok(file.whatsapp.some(m => m.message.includes('my name is Sam')))
  const [{ id }] = await sql`SELECT id FROM whatsapp_chats WHERE phone = ${g}`
  await ok(owner.post(`/api/customers/${customer.id}/anonymise`, {}))
  assert.equal(await chatOf(g), undefined)
  assert.equal((await sql`SELECT 1 FROM ai_conversations WHERE whatsapp_chat_id = ${id}`).length, 0)
  assert.equal((await sql`SELECT 1 FROM ai_messages WHERE content::text LIKE '%my name is Sam%'`).length, 0)

  const h = newGuest()
  claude.script.push(say('Hello.'))
  await hear(numA, text(NUM, h, 'hi'))
  await sql`UPDATE whatsapp_chats SET last_message_at = now() - interval '91 days' WHERE phone = ${h}`
  await cleanUpAi(app.log)
  assert.equal(await chatOf(h), undefined)
})

test('a practice group sends nothing', async () => {
  await sql`UPDATE tenants SET is_practice = true WHERE id = ${ids.b}`
  claude.script.push(say('Hello.'))
  const g = newGuest()
  assert.deepEqual(await hear(numB, text(OTHER, g, 'hi')), [])
  const rows = await sql`SELECT status, error FROM whatsapp_messages m JOIN whatsapp_chats c ON c.id = m.chat_id WHERE c.phone = ${g} AND direction = 'out'`
  assert.ok(rows.length === 2 && rows.every(r => r.status === 'failed' && /Practice/.test(r.error)))
  await sql`UPDATE tenants SET is_practice = false WHERE id = ${ids.b}`
})
