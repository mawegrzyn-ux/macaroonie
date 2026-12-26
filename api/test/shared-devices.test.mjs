// Shared devices and the person switch (Pepper-first step 6a, migration 280):
// a change on a shared device needs a person's PIN first; a till PIN is
// enough for logging checks only; an office PIN person is held to the lower
// of their own role and the signed-in account's; wrong PINs lock that person
// on that device; the switch ends on Lock and when it goes idle; another
// group's device token is not found. The server is the judge throughout.
// A supervisor (Purchasing Use) switched in on an account that may place
// orders: what the order offers is theirs, and the request they send is
// recorded under them, for them to take back (29 Nov 2026). Whoever is
// switched in on a tablet a platform admin signed in gets no platform-admin
// powers, a platform admin by their own PIN included (15 Dec 2026). A tablet
// sent with another group's address is refused, never forgotten, and only an
// owner switched in makes an owner (18 Dec 2026).
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp, sql } from './support/app.mjs'
import { resetAndSeed, A, B, PLATFORM } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { PIN_TRIES, ACT_IDLE_SECONDS, DEVICE_HEADER, ACT_HEADER } from '../src/middleware/sharedDevice.js'
import { CHECK_TOOLS } from '../src/ai/chat.js'

let ids, owner, operator, other, V, device, otherDevice, staff, fridge, ownerKey, operatorKey, staffKey

const on = (token, act) => ({ [DEVICE_HEADER]: token, ...(act ? { [ACT_HEADER]: act } : {}) })
const act = (who, person, pin, token = device.token) => who.post('/api/shared-devices/act', { person, pin }, on(token))
const reading = (who, headers, temp = 3) => who.post('/api/food-safety/temp-logs', { venue_id: V, equipment_id: fridge.id, temperature_c: temp }, headers)
const issue = (who, headers) => who.post('/api/issues', { title: 'Zqx printer', description: 'jammed', category: 'incident', impact: 'low', urgency: 'low' }, headers)

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  operator = as(A.operator, ids.a)
  other = as(B.owner, ids.b)
  V = filled.ids.venue
  ;[fridge] = await ok(owner.get(`/api/food-safety/equipment?venue_id=${V}`))
  // A member of staff with a till PIN (the till's own route).
  staff = await ok(owner.post(`/api/rota/venues/${V}/staff`, { name: 'Sam Till', pay_type: 'hourly', default_rate: 11 }))
  await ok(owner.put(`/api/pos/venues/${V}/staff/${staff.id}/pos`, { pin: '4826' }), 'till PIN')
  // The operator sets their own office PIN on their own device.
  await ok(operator.put('/api/shared-devices/my-pin', { pin: '7391' }), 'operator office PIN')
  device = await ok(owner.post('/api/shared-devices', { venue_id: V, name: 'Kitchen tablet' }), 'mark shared')
  const venueB = (await sql`SELECT id FROM venues WHERE tenant_id = ${ids.b} LIMIT 1`)[0]
    ?? (await ok(other.post('/api/venues', { name: 'B Bar', slug: 'b-bar', timezone: 'Europe/London' })))
  otherDevice = await ok(other.post('/api/shared-devices', { venue_id: venueB.id, name: 'B tablet' }))
  const people = await ok(owner.get('/api/shared-devices/people', undefined, on(device.token)))
  const [ownerRow] = await sql`SELECT id FROM users WHERE tenant_id = ${ids.a} AND auth0_user_id = ${A.owner}`
  const [operatorRow] = await sql`SELECT id FROM users WHERE tenant_id = ${ids.a} AND auth0_user_id = ${A.operator}`
  ownerKey = 'user:' + ownerRow.id
  operatorKey = 'user:' + operatorRow.id
  staffKey = 'staff:' + staff.id
  assert.ok(people.people.some(p => p.key === staffKey && p.pin === 'till'), 'the venue\'s staff with a till PIN')
  assert.ok(people.people.some(p => p.key === operatorKey && p.pin === 'office'), 'people with an office PIN')
  assert.ok(!JSON.stringify(people).includes('pin_hash'), 'no hashes')
})
after(closeApp)

test('only Settings Manage marks a device shared; the token is given once and kept hashed', async () => {
  assert.equal((await operator.post('/api/shared-devices', { venue_id: V, name: 'Bar' })).status, 403)
  assert.match(device.token, /^sd_[0-9a-f]{64}$/)
  const [row] = await sql`SELECT token_hash FROM shared_devices WHERE id = ${device.device.id}`
  assert.notEqual(row.token_hash, device.token)
  const list = await ok(owner.get('/api/shared-devices'))
  assert.ok(list.some(d => d.id === device.device.id && d.venue_name))
  assert.ok(!JSON.stringify(list).includes('token'), 'no token in the list')
  const me = await ok(owner.get('/api/shared-devices/this', undefined, on(device.token)))
  assert.equal(me.device.id, device.device.id)
  assert.equal(me.person, null)
})

test('another group\'s device token is not found', async () => {
  assert.equal((await owner.get('/api/shared-devices/this', undefined, on(otherDevice.token))).status, 404)
  assert.equal((await owner.get('/api/shared-devices/people', undefined, on(otherDevice.token))).status, 404)
  assert.equal((await act(owner, staffKey, '4826', otherDevice.token)).status, 404)
  const res = await issue(owner, on(otherDevice.token))
  assert.equal(res.status, 404)
  assert.equal(res.json.code, 'shared_device_unknown')
  assert.equal((await other.delete('/api/shared-devices/' + device.device.id)).status, 404, 'nor deleted by them')
})

test('a change on a shared device needs a person; a read does not', async () => {
  const res = await issue(owner, on(device.token))
  assert.equal(res.status, 403)
  assert.equal(res.json.code, 'person_needed')
  assert.equal((await owner.get('/api/issues', undefined, on(device.token))).status, 200)
  // The chat's own routes change nothing: no person asked for (refused here for other reasons, never person_needed).
  const chat = await owner.post('/api/ai/chat', { message: 'hi' }, on(device.token))
  assert.notEqual(chat.json?.code, 'person_needed')
})

test('a wrong PIN says nothing about which part was wrong, and locks the person after five', async () => {
  const wrong = await act(owner, staffKey, '1111')
  assert.equal(wrong.status, 403)
  assert.equal(wrong.json.code, 'pin_wrong')
  const nobody = await act(owner, 'staff:00000000-0000-4000-8000-000000000000', '4826')
  assert.equal(nobody.status, 403)
  assert.equal(nobody.json.error, wrong.json.error, 'an unknown name gets the same answer')
  assert.equal((await act(owner, staffKey, '12')).json.error, wrong.json.error, 'nor a malformed PIN')
  // Three wrong so far for the staff member: two more lock them.
  let last
  for (let i = 0; i < PIN_TRIES - 2; i++) last = await act(owner, staffKey, '2222')
  assert.equal(last.json.code, 'pin_locked')
  const right = await act(owner, staffKey, '4826')
  assert.equal(right.status, 429, 'locked even with the right PIN')
  assert.match(right.json.error, /Try again in \d+ minute/)
  // Another person on the device is not locked.
  const opOk = await act(owner, operatorKey, '7391')
  assert.equal(opOk.status, 200)
  await owner.post('/api/shared-devices/lock', {}, on(device.token, opOk.json.token))
  // The lock lasts PIN_LOCK_MINUTES: let it pass.
  await sql`UPDATE shared_device_pin_tries SET locked_until = now() - interval '1 second' WHERE device_id = ${device.device.id}`
  assert.equal((await act(owner, staffKey, '4826')).status, 200)
})

test('a till PIN logs a check, recorded against that person, and nothing else', async () => {
  const sw = await ok(act(owner, staffKey, '4826'))
  assert.match(sw.token, /^sp_/)
  assert.equal(sw.person.kind, 'till')
  const h = on(device.token, sw.token)
  const row = await ok(reading(owner, h))
  assert.equal(row.recorded_by, 'Sam Till', 'logged by the person, not the account')
  const named = await ok(owner.post('/api/food-safety/temp-logs', { venue_id: V, equipment_id: fridge.id, temperature_c: 4, recorded_by: 'Someone Else' }, h))
  assert.equal(named.recorded_by, 'Sam Till', 'the body can\'t name someone else')
  const fix = await ok(owner.patch('/api/food-safety/temp-logs/' + row.id, { corrective_action: 'Moved stock', recorded_by: 'X' }, h))
  assert.equal(fix.recorded_by, 'Sam Till')
  const refused = await issue(owner, h)
  assert.equal(refused.status, 403)
  assert.equal(refused.json.code, 'office_pin_needed')
  const entry = await owner.post('/api/hs-action-log/entries', { venue_id: V, task: 'Fix the door', priority: 'medium' }, h)
  assert.equal(entry.json?.code, 'office_pin_needed', 'an H&S action is not a check')
  // Each change on the device is kept with its person.
  const log = await sql`SELECT person_name, person_kind, route, status FROM shared_device_changes WHERE device_id = ${device.device.id} AND person_kind = 'till' ORDER BY at`
  assert.ok(log.some(l => l.route === '/api/food-safety/temp-logs' && l.status === 200 && l.person_name === 'Sam Till'))
  assert.ok(log.some(l => l.route === '/api/issues' && l.status === 403))
  // Pepper's Confirm: a till PIN answers a check card only.
  const [conv] = await sql`
    INSERT INTO ai_conversations (tenant_id, channel, user_sub, user_email, system_prompt, title, model_tier)
    VALUES (${ids.a}, 'staff_chat', ${A.owner}, 'o@test.local', 'test', 'Device chat', 'fast') RETURNING id`
  const card = async tool => (await sql`
    INSERT INTO ai_pending_actions (tenant_id, conversation_id, tool_use_id, tool, input, card, expires_at)
    VALUES (${ids.a}, ${conv.id}, ${'toolu_' + tool}, ${tool}, ${sql.json({})}, ${sql.json({ title: tool, lines: [] })}, now() + interval '30 minutes')
    RETURNING id`)[0].id
  const rota = await owner.post(`/api/ai/actions/${await card('set_rota')}/confirm`, {}, h)
  assert.equal(rota.json?.code, 'office_pin_needed')
  assert.ok(CHECK_TOOLS.has('log_temperature'))
  const check = await owner.post(`/api/ai/actions/${await card('log_temperature')}/confirm`, {}, h)
  assert.notEqual(check.json?.code, 'office_pin_needed', 'a check card passes the device check')
  await owner.post('/api/shared-devices/lock', {}, h)
})

test('an office PIN person can\'t do more than their own role, nor more than the account', async () => {
  const sw = await ok(act(owner, operatorKey, '7391'))
  assert.equal(sw.person.kind, 'office')
  const h = on(device.token, sw.token)
  // The operator may view Pepper's settings but not change them; the owner account may.
  const res = await owner.patch('/api/ai/settings', { chat_retention_days: 90 }, h)
  assert.equal(res.status, 403, 'not beyond the person\'s role')
  // Their own everyday work goes through, recorded under their name, not the account's.
  const row = await ok(reading(owner, h, 2))
  assert.equal(row.recorded_by, A.operator + '@test.local')
  const entry = await ok(owner.post('/api/hs-action-log/entries', { venue_id: V, task: 'Zqx shelf', priority: 'low' }, h))
  assert.equal(entry.created_by, A.operator + '@test.local', 'the H&S action\'s "created by" is the person')
  await ok(owner.post('/api/shared-devices/lock', {}, h))
  // The owner as the person, on a device signed in as the operator: never more than the account.
  await ok(owner.put('/api/shared-devices/my-pin', { pin: '6274' }))
  const sw2 = await ok(act(operator, ownerKey, '6274'))
  const h2 = on(device.token, sw2.token)
  assert.equal((await operator.patch('/api/ai/settings', { chat_retention_days: 90 }, h2)).status, 403, 'not beyond the account')
  assert.equal((await owner.patch('/api/ai/settings', { chat_retention_days: 90 }, h2)).status, 200, 'the owner as the owner')
  // The task log names the person: a Today task snoozed as the owner on the operator's login.
  const feed = await ok(operator.get(`/api/ops/today?venue_id=${V}&time=10:00`))
  const task = feed.tasks.find(t => t.can_change)
  assert.ok(task, 'a task the operator can change')
  {
    await ok(operator.post('/api/ops/tasks', { venue_id: V, key: task.key, action: 'snooze', minutes: 30 }, h2))
    const [log] = await sql`SELECT by_name, by_sub FROM ops_task_log WHERE tenant_id = ${ids.a} AND task_key = ${task.key} ORDER BY at DESC LIMIT 1`
    assert.equal(log.by_sub, A.owner, 'the person, not the account')
  }
  await ok(owner.post('/api/shared-devices/lock', {}, h2))
})

test('a supervisor switched in on an approver\'s device sends the order for approval, as themselves', async () => {
  const SUP = 'a-sd-supervisor'
  const role = await ok(owner.post('/api/access/roles', { key: 'sd_supervisor', label: 'Supervisor', permissions: { purchasing: 'use', purchasing_approve: 'none' } }))
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id) VALUES (${ids.a}, ${SUP + '@test.local'}, 'viewer', ${SUP}, ${role.id})`
  const sup = as(SUP, ids.a)
  await ok(sup.put('/api/shared-devices/my-pin', { pin: '5824' }), 'the supervisor\'s office PIN')
  const [supRow] = await sql`SELECT id FROM users WHERE tenant_id = ${ids.a} AND auth0_user_id = ${SUP}`
  const supplier = await ok(owner.post('/api/suppliers', { name: 'Device Farm', send_method: 'print', lead_days: 1 }))
  const flour = await ok(owner.post('/api/inventory/items', { name: 'Zqx flour', base_unit: 'g' }))
  await ok(owner.post(`/api/inventory/items/${flour.id}/quotes`, { supplier_id: supplier.id, pack_name: 'Bag', pack_qty: 16, pack_unit: 'kg', price: 14 }))
  const list = await ok(owner.post('/api/purchasing/lists', { name: 'Device list', venue_ids: [V], item_ids: [flour.id] }))

  const sw = await ok(act(owner, 'user:' + supRow.id, '5824'))
  assert.equal(sw.person.kind, 'office')
  const h = on(device.token, sw.token)
  // Read as the account (nobody switched in) and as the person: the page reads again after the switch.
  assert.equal((await ok(owner.get('/api/purchasing/meta', undefined, on(device.token)))).can_approve, true, 'the account approves')
  const meta = await ok(owner.get('/api/purchasing/meta', undefined, h))
  assert.deepEqual([meta.can_draft, meta.can_order, meta.can_approve], [true, false, false], 'the supervisor\'s own levels')

  const draft = await ok(owner.post('/api/purchasing/orders', { venue_id: V, list_id: list.id }, h), 'started as the supervisor')
  assert.equal(draft.created_by, SUP + '@test.local', 'the draft is the person\'s')
  assert.deepEqual([draft.can_place, draft.can_request], [false, true])
  const asAccount = await ok(owner.get(`/api/purchasing/orders/${draft.id}`, undefined, on(device.token)))
  assert.deepEqual([asAccount.can_place, asAccount.can_request], [true, false], 'the account\'s view offers Place order')
  await ok(owner.put(`/api/purchasing/orders/${draft.id}/lines`, { lines: [{ item_id: flour.id, qty: 2 }] }, h))

  const place = await owner.post(`/api/purchasing/orders/${draft.id}/submit`, {}, h)
  assert.equal(place.status, 403, 'placing with the supervisor\'s PIN is refused')
  assert.equal(place.json.error, 'Only someone with Order approval can do that. Send the order for approval instead.')

  const asked = await ok(owner.post(`/api/purchasing/orders/${draft.id}/request`, {}, h), 'sent for approval')
  assert.equal(asked.requested_by, SUP + '@test.local', 'the person who gave the PIN, not the device account')
  assert.equal(asked.can_withdraw, true)
  assert.equal((await ok(sup.get(`/api/purchasing/orders/${draft.id}`))).can_withdraw, true, 'theirs on their own login too')
  const back = await ok(owner.post(`/api/purchasing/orders/${draft.id}/withdraw`, {}, h), 'taken back on the device')
  assert.equal(back.status, 'draft')
  await ok(owner.post('/api/shared-devices/lock', {}, h))
  await ok(owner.delete(`/api/purchasing/orders/${draft.id}`), 'cleared')
})

test('what the PIN person marks, books in and corrects is recorded as theirs, not the device account\'s', async () => {
  const MGR = 'a-sd-manager'
  const role = await ok(owner.post('/api/access/roles', { key: 'sd_manager', label: 'Shift manager', permissions: { purchasing: 'manage', food_safety: 'view' } }))
  await sql`INSERT INTO users (tenant_id, email, full_name, role, auth0_user_id, custom_role_id) VALUES (${ids.a}, ${MGR + '@test.local'}, 'Mo Manager', 'viewer', ${MGR}, ${role.id})`
  await ok(as(MGR, ids.a).put('/api/shared-devices/my-pin', { pin: '6172' }), 'the manager\'s office PIN')
  const [row] = await sql`SELECT id FROM users WHERE tenant_id = ${ids.a} AND auth0_user_id = ${MGR}`
  const supplier = await ok(owner.post('/api/suppliers', { name: 'Named Farm', send_method: 'print', lead_days: 1 }))
  const salt = await ok(owner.post('/api/inventory/items', { name: 'Zqx salt', base_unit: 'g' }))
  const quote = (await ok(owner.post(`/api/inventory/items/${salt.id}/quotes`, { supplier_id: supplier.id, pack_name: 'Bag', pack_qty: 1, pack_unit: 'kg', price: 2 }))).quotes[0]
  await ok(owner.put('/api/purchasing/settings', { receive_without_order: 'anyone' }))
  const sw = await ok(act(owner, 'user:' + row.id, '6172'))
  const h = on(device.token, sw.token), me = MGR + '@test.local'

  const inDays = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)
  const marked = await ok(owner.put(`/api/purchasing/quotes/${quote.id}/stock`, { until: inDays(5) }, h), 'marked')
  assert.equal(marked.out_of_stock_by, me)

  const check = { packaging_ok: true, damage_ok: true, quality_ok: true, accepted: true }
  const po = await ok(owner.post(`/api/purchasing/venues/${V}/deliveries`, { supplier_id: supplier.id, lines: [{ item_id: salt.id, quote_id: quote.id, received_qty: 2 }], check }, h), 'booked in')
  assert.equal(po.received_by, me)
  // The delivery check names the person, as the Food safety page's own checks do on a shared device.
  const checkOf = async () => (await sql`SELECT recorded_by, notes FROM fs_delivery_checks WHERE purchase_order_id = ${po.id}`)[0]
  assert.equal((await checkOf()).recorded_by, sw.person.name)
  const fixed = await ok(owner.post(`/api/purchasing/pos/${po.id}/receive`, { lines: [{ id: po.lines[0].id, received_qty: 1 }], check }, h), 'corrected')
  assert.equal(fixed.received_by, me)
  assert.ok((await checkOf()).notes.includes(sw.person.name), 'who corrected it')
  assert.ok(!(await checkOf()).notes.includes(A.owner), 'not the account')
  await ok(owner.post('/api/shared-devices/lock', {}, h))
  // Signed in as yourself, it is you, as before.
  assert.equal((await ok(owner.put(`/api/purchasing/quotes/${quote.id}/stock`, { until: inDays(6) }))).out_of_stock_by, A.owner + '@test.local')
})

test('the person who asked can find Take it back on the device after it locked; the PIN decides', async () => {
  // The device's account fills in orders but doesn't approve; two colleagues with the same role.
  const role = await ok(owner.post('/api/access/roles', { key: 'sd_orderer', label: 'Orderer', permissions: { purchasing: 'manage', purchasing_approve: 'none' } }))
  const person = async (sub, pin) => {
    await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id) VALUES (${ids.a}, ${sub + '@test.local'}, 'viewer', ${sub}, ${role.id})`
    if (pin) await ok(as(sub, ids.a).put('/api/shared-devices/my-pin', { pin }), sub + '\'s office PIN')
    const [row] = await sql`SELECT id FROM users WHERE tenant_id = ${ids.a} AND auth0_user_id = ${sub}`
    return 'user:' + row.id
  }
  await person('a-sd-device')
  const colKey = await person('a-sd-col', '6173')
  const otherKey = await person('a-sd-other', '8264')
  const dev = as('a-sd-device', ids.a)
  const supplier = await ok(owner.post('/api/suppliers', { name: 'Device Dairy', send_method: 'print', lead_days: 1 }))
  const butter = await ok(owner.post('/api/inventory/items', { name: 'Zqx butter', base_unit: 'g' }))
  await ok(owner.post(`/api/inventory/items/${butter.id}/quotes`, { supplier_id: supplier.id, pack_name: 'Block', pack_qty: 250, pack_unit: 'g', price: 2 }))
  const list = await ok(owner.post('/api/purchasing/lists', { name: 'Dairy list', venue_ids: [V], item_ids: [butter.id] }))

  const col = on(device.token, (await ok(act(dev, colKey, '6173'))).token)
  const draft = await ok(dev.post('/api/purchasing/orders', { venue_id: V, list_id: list.id }, col))
  await ok(dev.put(`/api/purchasing/orders/${draft.id}/lines`, { lines: [{ item_id: butter.id, qty: 3 }] }, col))
  const asked = await ok(dev.post(`/api/purchasing/orders/${draft.id}/request`, {}, col), 'sent for approval by the colleague')
  assert.equal(asked.requested_by, 'a-sd-col@test.local')
  await ok(dev.post('/api/shared-devices/lock', {}, col))

  // Nobody switched in: whoever gives their PIN next may be the person who asked, so it is offered.
  const onDevice = await ok(dev.get(`/api/purchasing/orders/${draft.id}`, undefined, on(device.token)))
  assert.equal(onDevice.can_withdraw, true, 'Take it back to change shows on the device')
  assert.equal((await ok(dev.get(`/api/purchasing/orders/${draft.id}`))).can_withdraw, false, 'not on the account\'s own login: someone else asked')
  const nobody = await dev.post(`/api/purchasing/orders/${draft.id}/withdraw`, {}, on(device.token))
  assert.equal(nobody.json.code, 'person_needed', 'the tap asks for a PIN')

  // The PIN decides: a colleague who didn't ask is refused, and isn't offered it once switched in.
  const other = on(device.token, (await ok(act(dev, otherKey, '8264'))).token)
  assert.equal((await ok(dev.get(`/api/purchasing/orders/${draft.id}`, undefined, other))).can_withdraw, false)
  const refused = await dev.post(`/api/purchasing/orders/${draft.id}/withdraw`, {}, other)
  assert.equal(refused.status, 403, 'only the person who asked or an approver')
  assert.equal((await ok(owner.get(`/api/purchasing/orders/${draft.id}`))).status, 'requested', 'still waiting')
  const again = on(device.token, (await ok(act(dev, colKey, '6173'))).token)
  const back = await ok(dev.post(`/api/purchasing/orders/${draft.id}/withdraw`, {}, again), 'the person who asked takes it back')
  assert.equal(back.status, 'draft')
  await ok(dev.post('/api/shared-devices/lock', {}, again))
  await ok(owner.delete(`/api/purchasing/orders/${draft.id}`), 'cleared')
})

test('the switch ends on Lock and when it goes idle', async () => {
  const sw = await ok(act(owner, staffKey, '4826'))
  const h = on(device.token, sw.token)
  assert.equal((await reading(owner, h)).status, 200)
  assert.equal((await ok(owner.get('/api/shared-devices/this', undefined, h))).person.name, 'Sam Till')
  await sql`UPDATE shared_device_people SET last_used_at = now() - make_interval(secs => ${ACT_IDLE_SECONDS + 5}) WHERE device_id = ${device.device.id} AND ended_at IS NULL`
  const idle = await reading(owner, h)
  assert.equal(idle.status, 403)
  assert.equal(idle.json.code, 'person_needed', 'idle too long')
  assert.equal((await ok(owner.get('/api/shared-devices/this', undefined, h))).person, null)
  const sw2 = await ok(act(owner, staffKey, '4826'))
  const h2 = on(device.token, sw2.token)
  assert.equal((await ok(owner.post('/api/shared-devices/still-here', {}, h2))).person.name, 'Sam Till')
  await ok(owner.post('/api/shared-devices/lock', {}, h2))
  assert.equal((await reading(owner, h2)).json.code, 'person_needed', 'locked')
  // A new switch ends the one before.
  const a1 = await ok(act(owner, staffKey, '4826'))
  const a2 = await ok(act(owner, operatorKey, '7391'))
  assert.equal((await reading(owner, on(device.token, a1.token))).json.code, 'person_needed')
  assert.equal((await reading(owner, on(device.token, a2.token))).status, 200)
  await ok(owner.post('/api/shared-devices/lock', {}, on(device.token, a2.token)))
})

test('stop sharing: Settings Manage or the person who shared it, also on the device itself', async () => {
  const admin = as(A.admin, ids.a)
  const mark = (who, name) => ok(who.post('/api/shared-devices', { venue_id: V, name }), 'mark ' + name)
  const stop = (who, d, headers) => who.delete('/api/shared-devices/' + d.device.id, undefined, headers)
  const gone = async d => (await sql`SELECT 1 FROM shared_devices WHERE id = ${d.device.id}`).length === 0

  // The owner's own phone, marked shared, stopped from that phone: the owner
  // has no office PIN (none can be set on a shared device), and the account
  // signed in on it may stop it.
  await ok(owner.delete('/api/shared-devices/my-pin'), 'the owner without an office PIN')
  const phone = await mark(owner, 'Owner phone')
  assert.equal((await ok(owner.get('/api/shared-devices/this', undefined, on(phone.token)))).can_stop, true)
  const fromItself = await stop(owner, phone, on(phone.token))
  assert.equal(fromItself.status, 200, JSON.stringify(fromItself.json))
  assert.equal(fromItself.json.sign_out, true, 'nobody proved who they are: the page signs out')
  assert.ok(await gone(phone))
  // As far as the API can tell, the device is no longer one: its token is unknown.
  assert.equal((await owner.get('/api/shared-devices/this', undefined, on(phone.token))).status, 404)
  assert.equal((await issue(owner, on(phone.token))).json?.code, 'shared_device_unknown')

  // ...also with a till PIN person switched in on it.
  const pass = await mark(owner, 'Pass phone')
  const till = await ok(act(owner, staffKey, '4826', pass.token))
  const passStop = await stop(owner, pass, on(pass.token, till.token))
  assert.equal(passStop.status, 200)
  assert.equal(passStop.json.sign_out, true, 'a till PIN proves nothing about the account')
  assert.ok(await gone(pass))
  assert.equal((await sql`SELECT count(*)::int AS n FROM shared_device_people WHERE device_id = ${pass.device.id}`)[0].n, 0, 'its switch ended')

  // The person who shared it, whatever their role is now.
  const bar = await mark(admin, 'Bar tablet')
  await sql`UPDATE users SET role = 'operator' WHERE tenant_id = ${ids.a} AND auth0_user_id = ${A.admin}`
  try {
    const list = await ok(operator.get('/api/shared-devices'))
    assert.equal(list.find(d => d.id === bar.device.id).can_stop, false, 'not the operator\'s to stop')
    assert.equal((await stop(operator, bar)).status, 403, 'Settings View, not theirs')
    // The operator's office PIN on the device: their own role still can't.
    const sw = await ok(act(operator, operatorKey, '7391', bar.token))
    assert.equal((await stop(operator, bar, on(bar.token, sw.token))).status, 403)
    await ok(operator.post('/api/shared-devices/lock', {}, on(bar.token, sw.token)))
    const off = await stop(admin, bar)
    assert.equal(off.status, 200, 'the person who shared it')
    assert.equal(off.json.sign_out, false, 'from another device: no sign out')
    assert.ok(await gone(bar))
  } finally {
    await sql`UPDATE users SET role = 'admin' WHERE tenant_id = ${ids.a} AND auth0_user_id = ${A.admin}`
  }

  // From a shared device, another device needs an office PIN person who may stop it.
  const here = await mark(owner, 'Here tablet')
  const there = await mark(owner, 'There tablet')
  assert.equal((await stop(owner, there, on(here.token))).json?.code, 'person_needed', 'nobody switched in')
  const tillHere = await ok(act(owner, staffKey, '4826', here.token))
  assert.equal((await stop(owner, there, on(here.token, tillHere.token))).json?.code, 'office_pin_needed', 'a till PIN')
  const opHere = await ok(act(operator, operatorKey, '7391', here.token))
  const opStop = await stop(owner, there, on(here.token, opHere.token))
  assert.equal(opStop.status, 403, 'an office PIN person who may not')
  assert.equal(opStop.json?.code, undefined)
  assert.ok(!(await gone(there)))
  await ok(owner.put('/api/shared-devices/my-pin', { pin: '6274' }), 'owner office PIN')
  const [ownerRow] = await sql`SELECT id FROM users WHERE tenant_id = ${ids.a} AND auth0_user_id = ${A.owner}`
  const ownerHere = await ok(act(owner, 'user:' + ownerRow.id, '6274', here.token))
  const fromHere = await stop(owner, there, on(here.token, ownerHere.token))
  assert.equal(fromHere.status, 200, 'the owner with their office PIN')
  assert.equal(fromHere.json.sign_out, false)
  assert.ok(await gone(there))
  await ok(owner.delete('/api/shared-devices/' + here.device.id))

  // Another group's device is not found.
  assert.equal((await stop(other, device)).status, 404)
})

test('an office PIN is set on the person\'s own device only, never too easy, never shown', async () => {
  assert.equal((await operator.put('/api/shared-devices/my-pin', { pin: '1234' })).status, 422, 'digits in a row')
  assert.equal((await operator.put('/api/shared-devices/my-pin', { pin: '12' })).status, 400)
  const sw = await ok(act(owner, operatorKey, '7391'))
  const onDevice = await owner.put('/api/shared-devices/my-pin', { pin: '8402' }, on(device.token, sw.token))
  assert.equal(onDevice.status, 409, 'not on a shared device')
  const mine = await ok(operator.get('/api/shared-devices/my-pin'))
  assert.equal(mine.set, true)
  assert.ok(!('pin_hash' in mine))
  await ok(owner.post('/api/shared-devices/lock', {}, on(device.token, sw.token)))
  // An account with an office PIN of its own proves it is them on the device
  // before stopping it: nobody switched in is asked who they are.
  await ok(owner.put('/api/shared-devices/my-pin', { pin: '5928' }), 'owner office PIN')
  const del = await owner.delete('/api/shared-devices/' + device.device.id, undefined, on(device.token))
  assert.equal(del.json?.code, 'person_needed')
  const till = await ok(act(owner, staffKey, '4826'))
  assert.equal((await owner.delete('/api/shared-devices/' + device.device.id, undefined, on(device.token, till.token))).json?.code, 'office_pin_needed')
  const [ownerRow] = await sql`SELECT id FROM users WHERE tenant_id = ${ids.a} AND auth0_user_id = ${A.owner}`
  const me = await ok(act(owner, 'user:' + ownerRow.id, '5928'))
  const withPin = await ok(owner.delete('/api/shared-devices/' + device.device.id, undefined, on(device.token, me.token)), 'the owner with their PIN')
  assert.equal(withPin.sign_out, false, 'the owner proved who they are: no sign out')
})

// Someone switched in on a shared tablet a platform admin signed in gets no
// platform-admin powers (15 Dec 2026): requirePlatformAdmin() refuses while a
// person is switched in (req.acting), and the cross-tenant branches ask
// platformAdminInPerson() (middleware/auth.js): every group's issues
// (?scope=all), status changes on another group's issue or feature request,
// unpublished changelog entries, /me's is_platform_admin and its list of
// groups. With nobody switched in the tablet reads as the signed-in account,
// by design; after Lock it does again. A platform admin switched in by their
// own office PIN is refused too: a PIN on a venue's tablet is not their
// sign-in (Pepper's isPlatformAdminPerson() says the same).
test('on a tablet a platform admin signed in, whoever is switched in gets no platform-admin powers', async () => {
  const pa = as(PLATFORM, ids.a)
  const titles = list => list.map(i => i.title)
  const made = {}
  try {
    // The platform admin is a member of group A and marks a tablet shared.
    ;[made.member] = await sql`
      INSERT INTO users (tenant_id, email, role, auth0_user_id)
      VALUES (${ids.a}, 'platform@test.local', 'operator', ${PLATFORM}) RETURNING id`
    await ok(pa.put('/api/shared-devices/my-pin', { pin: '5862' }), 'platform admin office PIN')
    made.tablet = await ok(pa.post('/api/shared-devices', { venue_id: V, name: 'Platform tablet' }), 'mark shared')
    // Rows only group B, or only the platform, may see or change.
    made.issueA = (await ok(owner.post('/api/issues', { title: 'Zqs issue A' }), 'issue A')).id
    made.issueB = (await ok(other.post('/api/issues', { title: 'Zqs issue B' }), 'issue B')).id
    made.request = (await ok(other.post('/api/feature-requests', { title: 'Zqs request B' }), 'request B')).id
    made.entry = (await ok(pa.post('/api/changelog', { title: 'Zqs unpublished' }), 'changelog draft')).id
    const token = made.tablet.token

    // Nobody switched in: the signed-in platform admin, by design.
    const nobody = on(token)
    assert.equal((await pa.get('/api/backlog', undefined, nobody)).status, 200)
    assert.ok(titles(await ok(pa.get('/api/issues?scope=all', undefined, nobody))).includes('Zqs issue B'), 'every group\'s issues')
    assert.ok(titles(await ok(pa.get('/api/changelog', undefined, nobody))).includes('Zqs unpublished'))
    const meNobody = await ok(pa.get('/api/me', undefined, nobody))
    assert.equal(meNobody.is_platform_admin, true)
    assert.ok(meNobody.available_tenants.some(t => t.id === ids.b), 'the platform\'s list of groups')

    // An operator switched in by office PIN.
    const sw = await ok(act(pa, operatorKey, '7391', token), 'operator switched in')
    const h = on(token, sw.token)
    const backlog = await pa.get('/api/backlog', undefined, h)
    assert.equal(backlog.status, 403)
    assert.match(backlog.json.error, /switched in on a shared device/)
    assert.equal((await pa.post('/api/backlog', { title: 'Zqs backlog' }, h)).status, 403)
    assert.equal((await sql`SELECT count(*)::int AS n FROM backlog_items WHERE title = 'Zqs backlog'`)[0].n, 0)
    assert.equal((await pa.get('/api/platform/tenants', undefined, h)).status, 403)
    const issues = titles(await ok(pa.get('/api/issues?scope=all', undefined, h), 'issues'))
    assert.ok(issues.includes('Zqs issue A'))
    assert.ok(!issues.includes('Zqs issue B'), 'not another group\'s issues')
    assert.notEqual((await pa.patch('/api/issues/' + made.issueB, { status: 'resolved' }, h)).status, 200)
    assert.equal((await sql`SELECT status FROM issue_log WHERE id = ${made.issueB}`)[0].status, 'new', 'another group\'s issue unchanged')
    assert.notEqual((await pa.patch('/api/feature-requests/' + made.request, { status: 'planned', admin_notes: 'Zqs' }, h)).status, 200)
    const [request] = await sql`SELECT status, admin_notes FROM feature_requests WHERE id = ${made.request}`
    assert.deepEqual([request.status, request.admin_notes], ['submitted', null], 'another group\'s request unchanged')
    assert.ok(!titles(await ok(pa.get('/api/changelog', undefined, h))).includes('Zqs unpublished'), 'published entries only')
    const me = await ok(pa.get('/api/me', undefined, h))
    assert.equal(me.is_platform_admin, false, 'no Platform links in the menu')
    assert.deepEqual(me.available_tenants.map(t => t.id), [ids.a], 'the device\'s own group only')

    // Lock: the tablet reads as the signed-in account again, for reads only:
    // a platform change still asks for a person first.
    await ok(pa.post('/api/shared-devices/lock', {}, h), 'lock')
    assert.equal((await pa.get('/api/backlog', undefined, h)).status, 200, 'the ended switch is nobody')
    assert.ok(titles(await ok(pa.get('/api/issues?scope=all', undefined, h))).includes('Zqs issue B'))
    assert.equal((await ok(pa.get('/api/me', undefined, h))).is_platform_admin, true)
    const lockedAdd = await pa.post('/api/backlog', { title: 'Zqs backlog' }, h)
    assert.equal(lockedAdd.status, 403)
    assert.equal(lockedAdd.json.code, 'person_needed', 'a change on the tablet needs someone switched in')

    // The platform admin switched in by their own office PIN: refused too, so
    // no platform change is made on a shared device at all.
    const self = await ok(act(pa, 'user:' + made.member.id, '5862', token), 'platform admin switched in')
    const hs = on(token, self.token)
    assert.equal((await pa.get('/api/backlog', undefined, hs)).status, 403, 'a PIN on a venue\'s tablet is not their sign-in')
    assert.equal((await pa.post('/api/backlog', { title: 'Zqs backlog' }, hs)).status, 403, 'nor a change by their own PIN')
    assert.equal((await sql`SELECT count(*)::int AS n FROM backlog_items WHERE title = 'Zqs backlog'`)[0].n, 0)
    assert.ok(!titles(await ok(pa.get('/api/issues?scope=all', undefined, hs))).includes('Zqs issue B'))
    assert.equal((await ok(pa.get('/api/me', undefined, hs))).is_platform_admin, false)
    await ok(pa.post('/api/shared-devices/lock', {}, hs), 'lock')
    assert.equal((await pa.get('/api/backlog')).status, 200, 'their own sign-in on their own device')
  } finally {
    if (made.tablet) await sql`DELETE FROM shared_devices WHERE id = ${made.tablet.device.id} AND tenant_id = ${ids.a}`
    await sql`DELETE FROM issue_log WHERE title LIKE 'Zqs %'`
    await sql`DELETE FROM feature_requests WHERE title LIKE 'Zqs %'`
    await sql`DELETE FROM changelog_entries WHERE title LIKE 'Zqs %'`
    await sql`DELETE FROM backlog_items WHERE title LIKE 'Zqs %'`
    if (made.member) await sql`DELETE FROM users WHERE id = ${made.member.id} AND tenant_id = ${ids.a}`
  }
})

test('a tablet shared in one group refuses another group\'s address, and stays shared in its own', async () => {
  // The owner belongs to group B as well; the tablet is group A's. Switching
  // group sends B's X-Tenant-Id with the tablet's token (outstanding 57,
  // 18 Dec 2026): refused with its own code, never "unknown", which the
  // admin forgets the device on and sends again as the account.
  const made = {}
  const report = (who, headers) => who.post('/api/issues', { title: 'Zqo other group', description: 'x', category: 'incident', impact: 'low', urgency: 'low' }, headers)
  try {
    // The tablets the earlier tests used are stopped by now: one of its own.
    const tablet = made.ownerTablet = await ok(owner.post('/api/shared-devices', { venue_id: V, name: 'Office tablet' }), 'owner marks a tablet')
    ;[made.ownerInB] = await sql`
      INSERT INTO users (tenant_id, email, role, auth0_user_id)
      VALUES (${ids.b}, 'a-owner-in-b@test.local', 'owner', ${A.owner}) RETURNING id`
    const inB = as(A.owner, ids.b)
    const [{ name: groupA }] = await sql`SELECT name FROM tenants WHERE id = ${ids.a}`
    const [{ name: venueA }] = await sql`SELECT name FROM venues WHERE id = ${V} AND tenant_id = ${ids.a}`
    const refused = (res, what, d = tablet) => {
      assert.equal(res.status, 409, what + ': ' + res.status + ' ' + JSON.stringify(res.json))
      assert.equal(res.json.code, 'shared_device_other_group', what)
      assert.deepEqual(res.json.group, { id: ids.a, name: groupA }, what)
      assert.deepEqual(res.json.device, { id: d.device.id, name: d.device.name, venue_name: venueA }, what)
      assert.ok(res.json.error.includes(groupA) && res.json.error.includes(venueA), what + ': the words name the group and venue')
    }

    // A change with nobody switched in, and a read: /me first, so the admin
    // asks to switch back before any page shows.
    refused(await report(inB, on(tablet.token)), 'a change')
    refused(await inB.get('/api/me', undefined, on(tablet.token)), '/me')
    refused(await inB.get('/api/shared-devices/this', undefined, on(tablet.token)), 'this device')
    refused(await inB.post('/api/shared-devices/act', { person: operatorKey, pin: '7391' }, on(tablet.token)), 'a switch')
    // Someone switched in on it in group A is no key to group B either.
    const sw = await ok(act(owner, operatorKey, '7391', tablet.token), 'operator switched in')
    refused(await report(inB, on(tablet.token, sw.token)), 'a change by the person switched in')
    refused(await inB.get('/api/me', undefined, on(tablet.token, sw.token)), '/me with the person')
    await ok(owner.post('/api/shared-devices/lock', {}, on(tablet.token, sw.token)), 'lock')
    assert.equal((await sql`SELECT count(*)::int AS n FROM issue_log WHERE title = 'Zqo other group'`)[0].n, 0, 'nothing made in either group')

    // Group A still has the tablet, shared as before (a change asks who this
    // is); group B works as ever without its token.
    assert.equal((await ok(owner.get('/api/shared-devices/this', undefined, on(tablet.token)))).device.id, tablet.device.id)
    assert.equal((await report(owner, on(tablet.token))).json.code, 'person_needed')
    assert.equal((await ok(inB.get('/api/me'), 'me in B')).current_tenant.id, ids.b)

    // A platform admin's tablet the same: every group is theirs to switch to.
    made.tablet = await ok(as(PLATFORM, ids.a).post('/api/shared-devices', { venue_id: V, name: 'Platform tablet 2' }), 'platform admin marks a tablet')
    const paInB = as(PLATFORM, ids.b)
    refused(await report(paInB, on(made.tablet.token)), 'a platform admin\'s change', made.tablet)
    refused(await paInB.get('/api/me', undefined, on(made.tablet.token)), 'a platform admin\'s /me', made.tablet)
    assert.equal((await sql`SELECT count(*)::int AS n FROM issue_log WHERE title = 'Zqo other group'`)[0].n, 0)
  } finally {
    for (const t of [made.ownerTablet, made.tablet]) {
      if (t) await sql`DELETE FROM shared_devices WHERE id = ${t.device.id} AND tenant_id = ${ids.a}`
    }
    if (made.ownerInB) await sql`DELETE FROM users WHERE id = ${made.ownerInB.id} AND tenant_id = ${ids.b}`
    await sql`DELETE FROM issue_log WHERE title = 'Zqo other group'`
  }
})

test('only an owner makes an owner, and on a shared tablet that is the person switched in', async () => {
  // Pinned with the shared tablet fixes (outstanding 57, 18 Dec 2026): the
  // owner rule in routes/team.js reads hasRole(), which requireRole() is
  // built on, so the person switched in answers too.
  const [adminRow] = await sql`SELECT id FROM users WHERE tenant_id = ${ids.a} AND auth0_user_id = ${A.admin}`
  const [operatorRow] = await sql`SELECT id FROM users WHERE tenant_id = ${ids.a} AND auth0_user_id = ${A.operator}`
  const admin = as(A.admin, ids.a)
  const pa = as(PLATFORM, ids.a)
  const made = {}
  const roleOf = async id => (await sql`SELECT role::text AS role FROM users WHERE id = ${id}`)[0].role
  try {
    await ok(admin.put('/api/shared-devices/my-pin', { pin: '6149' }), 'admin office PIN')
    await ok(owner.put('/api/shared-devices/my-pin', { pin: '5281' }), 'owner office PIN')

    // An admin switched in on the owner's tablet.
    made.ownerTablet = await ok(owner.post('/api/shared-devices', { venue_id: V, name: 'Office tablet 2' }), 'owner marks a tablet')
    let sw = await ok(act(owner, 'user:' + adminRow.id, '6149', made.ownerTablet.token), 'admin switched in')
    let h = on(made.ownerTablet.token, sw.token)
    assert.equal((await owner.post('/api/team/invite', { email: 'zqo-owner@test.local', role: 'owner' }, h)).status, 403, 'invite an owner')
    assert.equal((await owner.patch('/api/team/' + operatorRow.id, { role: 'owner' }, h)).status, 403, 'promote to owner')
    await ok(owner.post('/api/shared-devices/lock', {}, h), 'lock')

    // ... and on a tablet a platform admin signed in.
    made.tablet = await ok(pa.post('/api/shared-devices', { venue_id: V, name: 'Platform tablet 3' }), 'platform admin marks a tablet')
    sw = await ok(act(pa, 'user:' + adminRow.id, '6149', made.tablet.token), 'admin switched in')
    h = on(made.tablet.token, sw.token)
    assert.equal((await pa.post('/api/team/invite', { email: 'zqo-owner@test.local', role: 'owner' }, h)).status, 403, 'invite an owner')
    assert.equal((await pa.patch('/api/team/' + operatorRow.id, { role: 'owner' }, h)).status, 403, 'promote to owner')
    await ok(pa.post('/api/shared-devices/lock', {}, h), 'lock')
    assert.equal(await roleOf(operatorRow.id), 'operator', 'nobody made an owner')
    assert.equal((await sql`SELECT count(*)::int AS n FROM users WHERE email = 'zqo-owner@test.local'`)[0].n, 0, 'nobody invited')

    // An owner switched in on the platform admin's tablet may: the person is an owner.
    sw = await ok(act(pa, ownerKey, '5281', made.tablet.token), 'owner switched in')
    h = on(made.tablet.token, sw.token)
    await ok(pa.patch('/api/team/' + operatorRow.id, { role: 'owner' }, h), 'an owner makes an owner')
    assert.equal(await roleOf(operatorRow.id), 'owner')
    await ok(pa.patch('/api/team/' + operatorRow.id, { role: 'operator' }, h), 'and back')
    await ok(pa.post('/api/shared-devices/lock', {}, h), 'lock')
  } finally {
    await sql`UPDATE users SET role = 'operator', custom_role_id = NULL WHERE id = ${operatorRow.id} AND tenant_id = ${ids.a}`
    for (const t of [made.ownerTablet, made.tablet]) {
      if (t) await sql`DELETE FROM shared_devices WHERE id = ${t.device.id} AND tenant_id = ${ids.a}`
    }
    // Their own PINs off again (the earlier tests run without them).
    await admin.delete('/api/shared-devices/my-pin')
    await owner.delete('/api/shared-devices/my-pin')
    await sql`DELETE FROM users WHERE email = 'zqo-owner@test.local'`
  }
})
