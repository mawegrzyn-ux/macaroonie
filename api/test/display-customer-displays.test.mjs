// Customer displays (migration 440, docs/CUSTOMER_DISPLAY.md): a display is linked, set
// and taken off as the other devices are; it shows the order of the till or kiosk it is
// linked to and of no other; what its guest enters goes on that order as an event that
// never holds the address or the signature; each kind is asked for, checked and forgotten
// as the design says; the designs are the group's; nothing crosses venues or groups.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { linkDevice } from './support/devices.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { cleanUpEntries } from '../src/services/displaySvc.js'
import { templateDisplay, displayView } from '../../shared/customerDisplay.js'
import { ulid } from '../../shared/pos/ids.js'
import { env } from '../src/config/env.js'

let ids, owner, V, V2, staffId, till, till2, kiosk, display, design
const sent = []
const realFetch = globalThis.fetch

async function call(d, method, url, body, headers = {}) {
  const app = await getApp()
  const res = await app.inject({
    method, url,
    headers: { ...(d ? { authorization: `Device ${d.device_id}.${d.secret}` } : {}), [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    payload: body !== undefined ? JSON.stringify(body) : undefined,
  })
  let json = null
  try { json = res.json() } catch { json = null }
  return { status: res.statusCode, json, body: res.body, headers: res.headers }
}
const good = async p => { const r = await p; assert.ok(r.status < 300, r.status + ' ' + r.body); return r.json }

let n = 0
const ev = (d, type, check_id, payload = {}) => ({ id: ulid(), type, check_id, payload, staff_id: staffId, client_at: new Date().toISOString() })
/** An order on a till with two dishes, sent to the cloud and shown to the guest. */
async function order(d, { show = true, stage = 'order' } = {}) {
  const id = ulid()
  const line = (name, unit_price, qty) => ({ id: ulid(), name, unit_price, qty, vat_rate: 20, modifiers: [], combo: [] })
  const r = await good(call(d, 'POST', '/pos-api/events', { events: [
    ev(d, 'check.opened', id, { mode: 'counter', number: ++n, order_no: n, tab_name: 'Sam Secret' }),
    ev(d, 'line.added', id, { line: line('Pad Thai', 1250, 2) }), ev(d, 'line.added', id, { line: line('Lemonade', 350, 1) }),
  ] }))
  assert.ok(r.results.every(x => x.ok), JSON.stringify(r.results))
  if (show) await showCheck(d, r.checks[0], stage)
  return r.checks[0]
}
const showCheck = (d, check, stage = 'order') => good(call(d, 'POST', '/pos-api/display/show', { n: Date.now() * 100 + ++n, view: displayView(check, stage) }))
const stored = async id => (await sql`SELECT state, status FROM pos_checks WHERE id = ${id}`)[0]
const entries = id => sql`SELECT * FROM display_entries WHERE check_id = ${id} ORDER BY created_at, id`

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  V = (await ok(owner.post('/api/venues', { name: 'Ware', slug: 'ware', timezone: 'Europe/London' }), 'venue')).id
  V2 = (await ok(owner.post('/api/venues', { name: 'Hertford', slug: 'hertford', timezone: 'Europe/London' }), 'second venue')).id
  ;[{ id: staffId }] = await sql`INSERT INTO cash_staff (tenant_id, venue_id, name) VALUES (${ids.a}, ${V}, 'Anna') RETURNING id`
  till = await linkDevice(owner, V, { name: 'Till 1', settings: { mode: 'counter' } })
  till2 = await linkDevice(owner, V, { name: 'Till 2', settings: { mode: 'counter' } })
  kiosk = await linkDevice(owner, V, { kind: 'kiosk', name: 'Kiosk 1' })
  const made = await ok(owner.post('/api/customer-displays/designs', { name: 'Counter', template: 'tablet' }), 'design')
  design = made.design
  design.questions = [{ id: 'bag', text: 'Would you like a bag?', answers: ['Yes', 'No'] }]
  design = (await ok(owner.put('/api/customer-displays/designs/' + made.id, { name: 'Counter', design }), 'save')).design
  display = await linkDevice(owner, V, { kind: 'display', name: 'Counter display', settings: { source_id: till.id, display_design_id: made.id } })
  await ok(owner.post(`/api/email-templates/settings/${V}`, { email_provider: 'sendgrid', provider_api_key: 'SG.display-test', from_name: 'Ware', from_email: 'hello@ware.example' }), 'email')
  globalThis.fetch = async (url, opts) => {
    sent.push({ url: String(url), body: opts?.body })
    return new Response(JSON.stringify({ id: 'x' }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
})
after(async () => { globalThis.fetch = realFetch; await closeApp() })

test('a display is a device of its own: added now and linked later, with its own code, and a till follows no display', async () => {
  assert.equal(display.device.kind, 'display')
  assert.equal(display.device.short_code, 'D1')
  const waiting = await ok(owner.post(`/api/pos/venues/${V}/devices`, { kind: 'display', name: 'Bar display' }), 'added')
  assert.equal(waiting.device.paired, false)
  const linked = await linkDevice(owner, V, { kind: 'display', deviceId: waiting.device.id })
  assert.equal(linked.id, waiting.device.id)
  for (const source_id of [display.id, linked.id]) {
    const r = await owner.patch('/api/pos/devices/' + linked.id, { settings: { source_id } })
    assert.equal(r.status, 422, 'a display follows a till or a kiosk')
  }
  const elsewhere = await ok(owner.post(`/api/pos/venues/${V2}/devices`, { kind: 'terminal', name: 'Hertford till' }), 'till at the other venue')
  assert.equal((await owner.patch('/api/pos/devices/' + linked.id, { settings: { source_id: elsewhere.device.id } })).status, 422)
  assert.equal((await owner.delete('/api/pos/devices/' + linked.id)).status, 200)
  assert.equal((await call(linked, 'GET', '/pos-api/config')).status, 401)
})

test('its address serves the same app, and display. forwards there', async () => {
  const app = await getApp()
  const root = env.PUBLIC_ROOT_DOMAIN
  const at = host => app.inject({ method: 'GET', url: '/x?y=1', headers: { host: host + '.' + root, 'x-forwarded-proto': 'https' } })
  const moved = await at('display')
  assert.equal(moved.statusCode, 301)
  assert.equal(moved.headers.location, 'https://customerdisplay.' + root + '/x?y=1')
  assert.ok([200, 503].includes((await at('customerdisplay')).statusCode), 'the app, or the note while it isn\'t built')
  assert.equal((await ok(owner.get(`/api/pos/venues/${V}/setup`), 'setup')).device_urls.display, `${env.PUBLIC_SITE_SCHEME}://customerdisplay.${root}`)
  const code = await good(call(display, 'POST', '/pos-api/move', {}))
  assert.equal(code.kind, 'display')
  assert.equal((await call(null, 'POST', '/pos-api/pair', { code: code.code, app: 'terminal' })).json.code, 'wrong_address')
})

test('a display is given its design and nothing of the till\'s, and may ask for nothing else', async () => {
  const c = await good(call(display, 'GET', '/pos-api/config'))
  assert.equal(c.device.kind, 'display')
  assert.equal(c.source.name, 'Till 1')
  assert.deepEqual(c.design, design)
  assert.ok(c.newsletter_text.length > 10)
  assert.equal((await good(call(display, 'GET', '/pos-api/config?version=' + c.version))).unchanged, true)
  assert.doesNotMatch(JSON.stringify(c), /pin|Anna|items/)
  for (const [m, u, b] of [['GET', '/pos-api/sync?since=0'], ['GET', '/pos-api/checks'], ['POST', '/pos-api/events', { events: [] }], ['GET', '/pos-api/live'], ['POST', '/pos-api/display/show', {}], ['POST', '/pos-api/display/ask', {}]]) {
    const r = await call(display, m, u, b)
    assert.equal(r.status, 403, m + ' ' + u)
    assert.equal(r.json.code, 'display')
  }
  const own = await good(call(till, 'GET', '/pos-api/config'))
  assert.deepEqual(own.displays, { count: 1, questions: [{ id: 'bag', text: 'Would you like a bag?' }] })
  assert.equal((await good(call(till2, 'GET', '/pos-api/config'))).displays, null)
})

test('it shows its till\'s order as it changes, never another till\'s, and an older word never goes over a newer', async () => {
  const check = await order(till)
  let now = await good(call(display, 'GET', '/pos-api/display/now?w=1280&h=800'))
  assert.deepEqual([now.view.stage, now.view.total, now.view.lines.map(l => l.name)], ['order', 2850, ['Pad Thai', 'Lemonade']])
  assert.doesNotMatch(JSON.stringify(now), /Sam/)
  await order(till2)
  assert.equal((await good(call(display, 'GET', '/pos-api/display/now'))).view.check_id, check.id)
  // Late, and out of turn.
  await good(call(till, 'POST', '/pos-api/display/show', { n: 5, view: { stage: 'idle' } }))
  assert.equal((await good(call(display, 'GET', '/pos-api/display/now'))).view.check_id, check.id)
  await good(call(till, 'POST', '/pos-api/display/show', { n: Date.now() * 100 + ++n, view: { stage: 'idle' } }))
  now = await good(call(display, 'GET', '/pos-api/display/now'))
  assert.deepEqual(now.view, { stage: 'idle' })
  // A till quiet for a quarter of an hour shows nothing.
  await showCheck(till, check)
  await sql`UPDATE display_now SET shown_at = now() - interval '16 minutes' WHERE source_id = ${till.id}`
  assert.deepEqual((await good(call(display, 'GET', '/pos-api/display/now'))).view, { stage: 'idle' })
  const [d] = await sql`SELECT info FROM pos_devices WHERE id = ${display.id}`
  assert.deepEqual(d.info, { width: 1280, height: 800 })
  // Nothing but what a guest may see gets through.
  const more = await call(till, 'POST', '/pos-api/display/show', { n: Date.now() * 100, view: { ...displayView(check), guest: 'Sam' } })
  assert.equal(more.status, 400)
  assert.equal((await call(kiosk, 'POST', '/pos-api/display/show', { n: 1, view: { stage: 'idle' } })).json.displays, 0)
})

test('staff ask for a signature: the guest signs, it is kept beside the check and the event says only that', async () => {
  const check = await order(till)
  assert.equal((await call(display, 'POST', '/pos-api/display/entries', { kind: 'signature', check_id: check.id, signature: { strokes: [[10, 10, 300, 200, 500, 20, 600, 90, 700, 10]] } })).status, 409, 'not asked for')
  const { ask } = await good(call(till, 'POST', '/pos-api/display/ask', { kind: 'signature', check_id: check.id }))
  assert.equal(ask.state, 'waiting')
  const now = await good(call(display, 'GET', '/pos-api/display/now'))
  assert.deepEqual([now.ask.id, now.ask.kind], [ask.id, 'signature'])
  const body = { kind: 'signature', check_id: check.id, ask_id: ask.id }
  assert.equal((await call(display, 'POST', '/pos-api/display/entries', { ...body, signature: { strokes: [[1, 1]] } })).status, 400, 'a dot')
  await good(call(display, 'POST', '/pos-api/display/entries', { ...body, signature: { strokes: [[10, 10, 300, 200, 500, 20, 600, 90, 700, 10]] } }))
  assert.equal((await good(call(till, 'GET', '/pos-api/display/ask'))).ask.state, 'done')
  assert.equal((await good(call(display, 'GET', '/pos-api/display/now'))).ask, null)
  assert.equal((await call(display, 'POST', '/pos-api/display/entries', { ...body, signature: { strokes: [[10, 10, 300, 200, 500, 20, 600, 90, 700, 10]] } })).status, 409, 'once')
  const { state } = await stored(check.id)
  const [row] = await entries(check.id)
  assert.deepEqual(state.guest_entries.map(e => [e.id, e.kind, e.display_id]), [[row.id, 'signature', display.id]])
  assert.equal(row.value.strokes[0].length, 10)
  const [e] = await sql`SELECT payload, staff_id, device_id FROM pos_events WHERE check_id = ${check.id} AND type = 'check.guest_entry'`
  assert.deepEqual(e.payload, { entry_id: row.id, kind: 'signature' })
  assert.equal(e.device_id, display.id)
  // The till hears of it as of any change.
  const pull = await good(call(till, 'GET', '/pos-api/sync?since=0'))
  assert.equal(pull.checks.find(c => c.id === check.id).guest_entries.length, 1)
})

test('No thanks and Stop asking end it, and the next order starts with nothing asked', async () => {
  const check = await order(till)
  const ask = async () => (await good(call(till, 'POST', '/pos-api/display/ask', { kind: 'receipt', check_id: check.id }))).ask
  const a = await ask()
  await good(call(display, 'POST', '/pos-api/display/entries', { kind: 'none', check_id: check.id, ask_id: a.id }))
  assert.equal((await good(call(till, 'GET', '/pos-api/display/ask'))).ask.state, 'declined')
  await ask()
  await good(call(till, 'POST', '/pos-api/display/ask/end', {}))
  assert.equal((await good(call(display, 'GET', '/pos-api/display/now'))).ask, null)
  const b = await ask()
  const next = await order(till)
  assert.equal((await good(call(display, 'GET', '/pos-api/display/now'))).ask, null)
  assert.equal((await call(display, 'POST', '/pos-api/display/entries', { kind: 'none', check_id: next.id, ask_id: b.id })).json.code, 'over')
  assert.equal((await call(till, 'POST', '/pos-api/display/ask', { kind: 'receipt', check_id: check.id })).json.code, 'not_shown')
  assert.equal((await call(till2, 'POST', '/pos-api/display/ask', { kind: 'receipt', check_id: check.id })).json.code, 'no_display')
  assert.equal((await entries(check.id)).length, 0)
})

test('an email for the receipt is used and forgotten: nowhere but sealed while the order waits to be paid', async () => {
  const check = await order(till)
  const email = 'guest.receipt@example.com'
  assert.equal((await call(display, 'POST', '/pos-api/display/entries', { kind: 'receipt', check_id: check.id, email: 'nope' })).status, 400)
  const open = await good(call(display, 'POST', '/pos-api/display/entries', { kind: 'receipt', check_id: check.id, email }))
  assert.match(open.will_send_to, /^g.*example\.com$/)
  const [r] = await sql`SELECT * FROM pos_receipts WHERE check_id = ${check.id}`
  assert.ok(r.email_to && !r.email_to.includes('guest.receipt'))
  sent.length = 0
  await good(call(till, 'POST', '/pos-api/events', { events: [
    ev(till, 'payment.added', check.id, { payment: { id: ulid(), tender: 'cash', amount: 2850, tip: 0, tendered: 3000 } }), ev(till, 'check.closed', check.id),
  ] }))
  const closed = await stored(check.id)
  assert.equal(closed.status, 'closed')
  await showCheck(till, closed.state, 'thanks')
  const now = await good(call(display, 'GET', '/pos-api/display/now'))
  assert.deepEqual([now.view.stage, now.view.paid, now.view.change], ['thanks', 2850, 150])
  // After paying too: that is what the Thank you page is for.
  const again = await good(call(display, 'POST', '/pos-api/display/entries', { kind: 'receipt', check_id: check.id, email }))
  assert.match(again.sent_to, /example\.com$/)
  const all = JSON.stringify([await entries(check.id), await stored(check.id), await sql`SELECT payload FROM pos_events WHERE check_id = ${check.id}`, await sql`SELECT * FROM display_now`, await sql`SELECT email FROM customers`])
  assert.ok(!all.includes('guest.receipt'), 'the address is nowhere')
})

test('the newsletter only with a tick, on the Customers list with the words they agreed to', async () => {
  const alone = await linkDevice(owner, V, { kind: 'display', name: 'Door display' })
  const email = 'news.guest@example.com'
  assert.equal((await call(alone, 'POST', '/pos-api/display/entries', { kind: 'newsletter', email })).status, 400)
  assert.equal((await sql`SELECT 1 FROM customers WHERE email = ${email}`).length, 0)
  await good(call(alone, 'POST', '/pos-api/display/entries', { kind: 'newsletter', email, agreed: true }))
  const [c] = await sql`SELECT * FROM customers WHERE email = ${email}`
  assert.deepEqual([c.marketing_opt_in, c.marketing_opt_in_source], [true, 'customer_display'])
  const [row] = await sql`SELECT * FROM display_entries WHERE customer_id = ${c.id}`
  assert.equal(row.value.agreed, (await good(call(alone, 'GET', '/pos-api/config'))).newsletter_text)
  // A receipt without the tick joins nobody.
  const check = await order(till)
  await good(call(display, 'POST', '/pos-api/display/entries', { kind: 'receipt', check_id: check.id, email: 'only.receipt@example.com' }))
  assert.equal((await sql`SELECT 1 FROM customers WHERE email = 'only.receipt@example.com'`).length, 0)
  // Someone known keeps their name.
  await sql`UPDATE customers SET name = 'Sam Guest', marketing_opt_in = false WHERE id = ${c.id}`
  await good(call(display, 'POST', '/pos-api/display/entries', { kind: 'receipt', check_id: check.id, email, agreed: true }))
  const [again] = await sql`SELECT name, marketing_opt_in FROM customers WHERE id = ${c.id}`
  assert.deepEqual([again.name, again.marketing_opt_in], ['Sam Guest', true])
  // Erased with the guest.
  await owner.post(`/api/customers/${c.id}/anonymise`, {})
  assert.equal((await sql`SELECT 1 FROM display_entries WHERE customer_id = ${c.id}`).length, 0)
})

test('erasing a guest takes the signature on the check they gave an email for, and on a membership only their email names', async () => {
  const sign = async check => {
    const { ask } = await good(call(till, 'POST', '/pos-api/display/ask', { kind: 'signature', check_id: check.id }))
    await good(call(display, 'POST', '/pos-api/display/entries', { kind: 'signature', check_id: check.id, ask_id: ask.id, signature: { strokes: [[10, 10, 200, 90, 400, 30, 600, 300, 700, 20]] } }))
  }
  const email = 'erase.me@guest.example'
  const first = await order(till)
  await sign(first)
  await good(call(display, 'POST', '/pos-api/display/entries', { kind: 'receipt', check_id: first.id, email, agreed: true }))
  const second = await order(till)
  await sign(second)
  // A membership with their address, never tied to the customer.
  const { emailHash, newToken } = await import('../src/services/loyaltySvc.js')
  const [programme] = await sql`SELECT id FROM loyalty_programmes WHERE tenant_id = ${ids.a} AND scope = 'tenant'`
  const [m] = await sql`INSERT INTO loyalty_members (tenant_id, programme_id, member_no, name, email, email_hash, card_token) VALUES (${ids.a}, ${programme.id}, '900000001', 'E', ${email}, ${emailHash(email)}, ${newToken(24)}) RETURNING id`
  await sql`UPDATE pos_checks SET state = state || ${sql.json({ loyalty: { member_id: m.id } })} WHERE id = ${second.id}`
  const other = await order(till)
  await sign(other)
  const [c] = await sql`SELECT id FROM customers WHERE email = ${email}`
  await ok(owner.post(`/api/customers/${c.id}/anonymise`, {}), 'erased')
  assert.equal((await entries(first.id)).length, 0)
  assert.equal((await entries(second.id)).length, 0)
  assert.equal((await entries(other.id)).length, 1, 'somebody else\'s stays')
})

test('a paid order is gone after four minutes, a till whose clock went back is told, and an entry after the Z opens no day', async () => {
  const check = await order(till, { stage: 'thanks' })
  const now = () => good(call(display, 'GET', '/pos-api/display/now'))
  assert.equal((await now()).view.stage, 'thanks')
  await sql`UPDATE pos_days SET closed_at = now() WHERE venue_id = ${V} AND closed_at IS NULL`
  const days = async () => (await sql`SELECT count(*)::int AS n FROM pos_days WHERE venue_id = ${V}`)[0].n
  const before = await days()
  await good(call(display, 'POST', '/pos-api/display/entries', { kind: 'answer', check_id: check.id, question_id: 'bag', answer: 'Yes' }))
  assert.equal(await days(), before)
  await sql`UPDATE display_now SET shown_at = now() - interval '5 minutes' WHERE source_id = ${till.id}`
  assert.equal((await now()).view.stage, 'idle')
  const late = await call(display, 'POST', '/pos-api/display/entries', { kind: 'receipt', check_id: check.id, email: 'next@guest.example' })
  assert.deepEqual([late.status, late.json.code], [409, 'over'])
  const said = await good(call(till, 'POST', '/pos-api/display/show', { n: 7, view: { stage: 'idle' } }))
  assert.ok(said.behind > 7)
})

test('a new design starts in the group\'s brand, and a display is given the brand\'s own font files', async () => {
  const theme = { colors: { background: '#fff8ee', surface: '#f6ead8', text: '#2a1c1a', muted: '#6b5a50', border: '#e0d0c0', primary: '#7a0c1c', accent: '#e8a87c' }, typography: { heading_font: 'Acme Sans', body_font: 'Lora' } }
  const [was] = await sql`SELECT theme FROM tenant_site WHERE tenant_id = ${ids.a}`
  if (was) await sql`UPDATE tenant_site SET theme = ${sql.json(theme)} WHERE tenant_id = ${ids.a}`
  else await sql`INSERT INTO tenant_site (tenant_id, theme) VALUES (${ids.a}, ${sql.json(theme)})`
  await sql`INSERT INTO brand_fonts (tenant_id, family, weight, style, format, url, storage_key, bytes, licence_by) VALUES (${ids.a}, 'Acme Sans', 400, 'normal', 'woff2', '/uploads/acme.woff2', 'acme', 10, 'Anna'), (${ids.a}, 'Not Used', 400, 'normal', 'woff2', '/uploads/no.woff2', 'no', 10, 'Anna')`
  const made = await ok(owner.post('/api/customer-displays/designs', { name: 'Branded', template: 'tablet' }), 'made')
  assert.deepEqual([made.design.background, made.design.accent, made.design.font, made.design.font_heading], ['#fff8ee', '#7a0c1c', 'Lora', 'Acme Sans'])
  assert.equal(made.design.pages.order.zones.find(z => z.type === 'amount').background, '#7a0c1c')
  const mine = await linkDevice(owner, V, { kind: 'display', name: 'Branded display', settings: { display_design_id: made.id } })
  const c = await good(call(mine, 'GET', '/pos-api/config'))
  assert.deepEqual(c.fonts.map(f => f.family), ['Acme Sans'])
  await ok(owner.delete('/api/pos/devices/' + mine.id), 'off')
  await ok(owner.delete('/api/customer-displays/designs/' + made.id), 'gone')
  await sql`DELETE FROM brand_fonts WHERE tenant_id = ${ids.a}`
  if (was) await sql`UPDATE tenant_site SET theme = ${was.theme ? sql.json(was.theme) : null} WHERE tenant_id = ${ids.a}`
  else await sql`DELETE FROM tenant_site WHERE tenant_id = ${ids.a}`
})

test('a question of the design, on the page or asked by staff: only its own answers, and they reach the till', async () => {
  const check = await order(till)
  const say = b => call(display, 'POST', '/pos-api/display/entries', { kind: 'answer', check_id: check.id, ...b })
  assert.equal((await say({ question_id: 'bag', answer: 'Maybe' })).status, 422)
  assert.equal((await say({ question_id: 'gone', answer: 'Yes' })).status, 422)
  await good(say({ question_id: 'bag', answer: 'Yes' }))
  const { ask } = await good(call(till, 'POST', '/pos-api/display/ask', { kind: 'question', question_id: 'bag', check_id: check.id }))
  await good(say({ ask_id: ask.id, answer: 'No' }))
  assert.equal((await good(call(till, 'GET', '/pos-api/display/ask'))).ask.answer, 'No')
  assert.deepEqual((await stored(check.id)).state.guest_entries.map(e => [e.question, e.answer]), [['Would you like a bag?', 'Yes'], ['Would you like a bag?', 'No']])
  const list = await ok(owner.get(`/api/customer-displays/checks/${check.id}/entries`), 'entries')
  assert.deepEqual(list.entries.map(e => [e.kind, e.value.answer, e.display_name]), [['answer', 'Yes', 'Counter display'], ['answer', 'No', 'Counter display']])
})

test('nobody else puts a guest\'s entry on a check, and a display does nothing else', async () => {
  const check = await order(till)
  for (const payload of [{ entry_id: ids.a, kind: 'signature' }]) {
    const r = await good(call(till, 'POST', '/pos-api/events', { events: [ev(till, 'check.guest_entry', check.id, payload), { ...ev(till, 'check.note_set', check.id, { note: 'x' }), staff_id: display.id }] }))
    assert.deepEqual(r.results.map(x => [x.ok, x.code]), [[false, 'display'], [false, 'display']])
  }
  // Another order than the one on the till, or another till's.
  const other = await order(till2)
  assert.equal((await call(display, 'POST', '/pos-api/display/entries', { kind: 'answer', check_id: other.id, question_id: 'bag', answer: 'Yes' })).json.code, 'over')
})

test('signatures go after 90 days, the rest after 400, and Till reports can delete one sooner', async () => {
  const check = await order(till)
  const put = (kind, days) => sql`INSERT INTO display_entries (tenant_id, venue_id, check_id, kind, created_at) VALUES (${ids.a}, ${V}, ${check.id}, ${kind}, now() - make_interval(days => ${days}))`
  for (const [k, d] of [['signature', 89], ['signature', 91], ['answer', 91], ['answer', 401]]) await put(k, d)
  assert.equal((await cleanUpEntries()).removed, 2)
  const left = await entries(check.id)
  assert.deepEqual(left.map(e => e.kind).sort(), ['answer', 'signature'])
  const sig = left.find(e => e.kind === 'signature')
  assert.equal((await as(B.owner, ids.b).delete('/api/customer-displays/entries/' + sig.id)).status, 404)
  assert.equal((await owner.delete('/api/customer-displays/entries/' + sig.id)).status, 200)
})

test('designs are the group\'s: listed with who shows them, copied, refused with a problem, and taken off their displays', async () => {
  const list = await ok(owner.get('/api/customer-displays/designs'), 'designs')
  assert.deepEqual(list.designs[0].shown_on.map(s => s.name), ['Counter display', 'Door display'], 'its own pick, and one with none picked')
  const copy = await ok(owner.post('/api/customer-displays/designs', { name: 'Copy', copy_from: list.designs[0].id }), 'copy')
  assert.deepEqual(copy.design, list.designs[0].design)
  const bad = structuredClone(copy.design)
  bad.pages.order.zones[1].x = 0
  const r = await owner.put('/api/customer-displays/designs/' + copy.id, { name: 'Copy', design: bad })
  assert.equal(r.status, 422)
  assert.equal(r.json.code ?? r.body?.code, 'design')
  await ok(owner.patch('/api/pos/devices/' + display.id, { settings: { source_id: till.id, display_design_id: copy.id } }), 'picked')
  await ok(owner.delete('/api/customer-displays/designs/' + copy.id), 'deleted')
  const c = await good(call(display, 'GET', '/pos-api/config'))
  assert.equal(c.design_id, list.designs[0].id)
  const theirs = as(B.owner, ids.b)
  for (const [m, body] of [['get'], ['put', { name: 'x', design: templateDisplay('tablet') }], ['delete']]) assert.equal((await theirs[m]('/api/customer-displays/designs/' + list.designs[0].id, body)).status, 404)
})
