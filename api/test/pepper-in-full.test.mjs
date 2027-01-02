// Pepper, one thing in full (1 Jan 2027, no migration; docs/claude/outstanding/pepper.md
// 860): one online order, one gift voucher, one loyalty member, and whether a venue's
// devices are working, each as its page shows it. Run through the tools as a chat runs
// them, with no model; reads only.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, getApp, closeApp, sql } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { sellOnline, D1, D2, at } from './support/onlineDays.mjs'
import { makeContext } from '../src/ai/context.js'
import { audienceTools, parseInput } from '../src/ai/tools/index.js'
import { EMAIL_HELD } from '../../shared/vouchers.js'

const quiet = { info() {}, warn() {}, error() {}, debug() {}, child() { return this } }
let ids, owner, V, V2, filled, app, own, viewer
const tool = name => audienceTools('staff').find(t => t.name === name)
const ctxOf = (sub = A.owner) => makeContext({
  app, channel: 'staff_chat', tenantId: ids.a, log: quiet, auth: { authorization: 'Bearer test:' + sub },
  principal: { sub, email: sub + '@test.local' }, actor: sub + '@test.local',
})
const run = (name, input = {}, sub) => tool(name).run(ctxOf(sub), parseInput(tool(name), input))

before(async () => {
  ids = await resetAndSeed()
  app = await getApp()
  filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a); viewer = A.viewer
  V = filled.ids.venue; V2 = filled.ids.venue2
  ;({ own } = await sellOnline({ owner, tenantId: ids.a, venueId: V }))
})
after(closeApp)

test('the tools read, and each is listed for whoever its page is for', () => {
  for (const [name, section] of [['online_order', 'orders'], ['voucher_details', 'vouchers'], ['loyalty_member', 'loyalty'], ['devices_status', 'devices']]) {
    const t = tool(name)
    assert.equal(t.readOnly, true, name); assert.equal(t.section, section, name); assert.ok(t.activity, name)
  }
})

test('online_order: options, a meal deal\'s dishes, notes, the guest, the money and what happened', async () => {
  const out = await run('online_order', { venue: V, order: '#102', date: D2 })
  assert.equal(out.order, '#102'); assert.equal(out.phone, null); assert.equal(out.email, 'zed@example.test')
  assert.deepEqual(out.items.map(i => [i.dish, i.price]), [['2 x Pad Thai', '£18.00'], ['Green Curry', '£6.00']])
  assert.equal(out.total, '£24.00'); assert.equal(out.refunded, '£4.00')
  assert.equal(out.payment, 'Partly refunded, Pay at the counter')
  assert.ok(out.history.some(h => /Paid by card £24\.00, by /.test(h)) && out.history.some(h => /Refunded £4\.00 \(Missing drink\)/.test(h)), out.history.join(' | '))
  // What the list leaves out: options, parts, a dish's note, a discount, a charge.
  await sql`UPDATE order_items SET options = ${sql.json([{ label: 'Prawn' }, { label: 'Extra hot' }])}, note = 'No peanuts'
             WHERE order_id = ${own.cash} AND name = 'Pad Thai'`
  await sql`UPDATE order_items SET parts = ${sql.json([{ name: 'Rice' }, { name: 'Rice' }, { name: 'Curry', options: [{ label: 'Mild' }] }])}
             WHERE order_id = ${own.cash} AND name = 'Spring Rolls'`
  await sql`UPDATE orders SET guest_phone = '07700900123', allergy_note = 'Peanuts', charges = ${sql.json([{ name: 'bag', label: 'Bag', amount_pence: 10 }])} WHERE id = ${own.cash}`
  await sql`INSERT INTO order_promotions (order_id, tenant_id, name, code, discount_pence) VALUES (${own.cash}, ${ids.a}, 'Ten off', 'TEN', 150)`
  const full = await run('online_order', { venue: V, order: '101', date: D1 })
  assert.deepEqual(full.items[0], { dish: 'Pad Thai', options: 'Prawn, Extra hot', note: 'No peanuts', price: '£9.00' })
  assert.deepEqual(full.items[1].with, ['2 x Rice', 'Curry (Mild)'])
  assert.equal(full.phone, '07700900123'); assert.equal(full.allergies, 'Peanuts')
  assert.deepEqual(full.charges, ['Bag: £0.10']); assert.deepEqual(full.discounts, ['Ten off (TEN): -£1.50']); assert.equal(full.tip, '£1.00')
  // By the guest's name, when there is only one; still to pay at the counter.
  await sql`UPDATE orders SET guest_name = 'Solo Guest', status = 'placed', paid_pence = 0, payment_status = 'unpaid' WHERE id = ${own.cash}`
  const owed = await run('online_order', { venue: V, order: 'solo', date: D1 })
  assert.equal(owed.status, 'New'); assert.equal(owed.still_to_take, '£15.00 at the counter')
  await assert.rejects(run('online_order', { venue: V, order: '999', date: D1 }), /No order 999/)
})

test('online_order: a delivery says where and when it leaves; GloriaFood gives what its board row has', async () => {
  await sql`UPDATE orders SET fulfilment = 'delivery', delivery = ${sql.json({ line1: '1 High Street', postcode: 'AB1 2CD', travel_mins: 15, instructions: 'Ring twice' })} WHERE id = ${own.card}`
  const d = await run('online_order', { venue: V, order: '102', date: D2 })
  assert.equal(d.how, 'delivery'); assert.match(d.address, /1 High Street/); assert.equal(d.leaves_about, '18:15'); assert.equal(d.for_the_driver, 'Ring twice')
  const board = await ok(owner.get(`/api/orders?venue_id=${V}&date=${D2}`))
  const gf = board.orders.find(o => o.source === 'gloriafood' && o.status !== 'cancelled' && !o.imported)
  const g = await run('online_order', { venue: V, order: 'GF ' + gf.order_number, date: D2 })
  assert.equal(g.from, 'GloriaFood'); assert.ok(g.items.length); assert.equal(g.history, undefined)
  // Its own amounts, its table and a test order.
  await sql`UPDATE gloriafood_orders SET discount_pence = 500, service_fee_pence = 150, table_number = '7', order_type = 'dine_in', source = 'admin' WHERE id = ${gf.id}`
  const t = await run('online_order', { venue: V, order: 'GF ' + gf.order_number, date: D2 })
  assert.deepEqual([t.discounts, t.service_fee, t.table], ['-£5.00', '£1.50', '7']); assert.match(t.test_order, /not counted in Cash-up/); assert.notEqual(t.how, 'collection')
})

test('online_order: a Deliveroo or Just Eat order is what came after the day, and says so', async () => {
  await sql`INSERT INTO delivery_app_orders (tenant_id, venue_id, source, order_number, placed_on, placed_at, report_date, status, service, delivery_fee_pence, discount_pence, total_pence, items)
            VALUES (${ids.a}, ${V}, 'just_eat', '4411', ${D2}, ${at(D2, '19:05')}, ${D2}, 'Delivered', 'Delivery', 250, 100, 1850, ${sql.json([{ qty: 2, name: 'Pad Thai', total_pence: 1700 }, { qty: 1, name: 'Water' }])})`
  const o = await run('online_order', { venue: V, order: 'just eat #4411', date: D2 })
  assert.match(o.from, /^Just Eat, sent here after the day/); assert.match(o.placed, /at \d\d:\d\d$/); assert.equal(o.for, undefined)
  assert.deepEqual([o.total, o.discounts, o.delivery_fee, o.items.map(i => i.price)], ['£18.50', '-£1.00', '£2.50', ['£17.00', 'not shown']])
  assert.equal(o.still_to_take, undefined); assert.equal(o.payment, 'Paid on Just Eat')
})

test('voucher_details: its emails and why one didn\'t go, where it can be spent, its history; never a code', async () => {
  const [{ voucher_id: vid }] = await sql`SELECT voucher_id FROM voucher_history WHERE tenant_id = ${ids.a} AND kind = 'extend' ORDER BY created_at LIMIT 1`
  const v = await ok(owner.get('/api/vouchers/' + vid))
  const code = v.code_hint
  const out = await run('voucher_details', { voucher: v.voucher_no })
  assert.equal(out.voucher, v.voucher_no)
  assert.match(out.for, /Recipient, r\*+|Recipient, .*@/); assert.equal(out.paid.startsWith('Bank transfer'), true, out.paid)
  assert.match(out.spend_at, /^(Every venue|.+)/)
  assert.ok(out.history.some(h => /Extended/i.test(h)), out.history.join(' | '))
  assert.ok(out.emails.length >= 1)
  assert.ok(!JSON.stringify(out).includes(code), 'not even the last 4')
  const [e] = await sql`SELECT id FROM voucher_emails WHERE voucher_id = ${v.id} ORDER BY created_at DESC LIMIT 1`
  await sql`UPDATE voucher_emails SET failed_at = now(), sent_at = NULL, last_error = 'The mailbox is full' WHERE id = ${e.id}`
  assert.ok((await run('voucher_details', { voucher: v.voucher_no })).emails.some(x => /: Not sent\. The mailbox is full/.test(x)))
  await sql`UPDATE voucher_emails SET failed_at = NULL, last_error = ${EMAIL_HELD} WHERE id = ${e.id}`
  assert.ok((await run('voucher_details', { voucher: v.voucher_no })).emails.some(x => /Not sent yet\. Waiting: the voucher is on hold/.test(x)))
  // A printed card still in its box: its value comes with the sale.
  const [box] = await sql`SELECT voucher_no, face_value_pence FROM vouchers WHERE tenant_id = ${ids.a} AND status = 'inactive' LIMIT 1`
  assert.ok(box, 'the fixtures print a batch')
  assert.match((await run('voucher_details', { voucher: box.voucher_no })).value, box.face_value_pence ? /^£\d+\.\d\d when it is sold$/ : /^not sold yet$/)
  await assert.rejects(run('voucher_details', { voucher: 'V00000000' }), /No gift voucher has the number/)
  await assert.rejects(run('voucher_details', { voucher: 'ABCD-EFGH-JKLM' }), /code is never typed|isn't a voucher number/)
})

test('loyalty_member: found by name, email or number; points, stamps, rewards, what they agreed to, history', async () => {
  const [m] = await sql`SELECT * FROM loyalty_members WHERE id = ${filled.ids.loyaltyMember}`
  for (const said of [m.name, m.email, m.member_no]) assert.equal((await run('loyalty_member', { member: said })).email, m.email, said)
  const out = await run('loyalty_member', { member: m.email })
  assert.match(out.has, /^300 /); assert.equal(out.state, 'Active')
  assert.match(out.stamp_cards[0], /0 of 5 stamps/)
  assert.match(out.rewards_held[0], /£5 off\. Given by staff, .*sorry/)
  assert.ok(out.can_buy_now.some(r => /Free dish, for 50 /.test(r)))
  assert.ok(out.agreed.to_join); assert.equal(out.agreed.newsletter, 'no')
  assert.ok(out.history.some(h => /Changed by staff \+300/.test(h)), out.history.join(' | '))
  assert.match(out.staff_notes, /regular/)
  await ok(owner.post('/api/loyalty/members', { name: 'Zql Twin One', email: 'twin1@example.test', agreed: true }))
  await ok(owner.post('/api/loyalty/members', { name: 'Zql Twin Two', email: 'twin2@example.test', agreed: true }))
  const two = await run('loyalty_member', { member: 'zql twin' })
  assert.equal(two.members.length, 2); assert.match(two.message, /2 members match\. Which one\?/)
  assert.match((await run('loyalty_member', { member: 'nobody at all' })).message, /No loyalty member/)
})

test('devices_status: what needs a look and what to do about it; every venue in a line each', async () => {
  const board = await ok(owner.get('/api/tech-board/venues/' + V))
  const printer = board.printers.find(p => p.is_active)
  // Only this venue's hub answers, and its printer has run out of paper.
  const hub = board.devices.find(d => d.kind === 'hub')
  await sql`UPDATE pos_devices SET last_seen_at = now(), secret_hash = COALESCE(secret_hash, 'x') WHERE id = ${hub.id}`
  await sql`UPDATE pos_printers SET connection = 'hub', host = '10.0.0.9', status = ${sql.json({ online: true, paper_out: true })}, status_at = now() WHERE id = ${printer.id}`
  const fresh = await ok(owner.get('/api/tech-board/venues/' + V))
  const { techTiles, techModel } = await import('../../shared/techBoard.js')
  const { boardSentence } = await import('../../shared/deviceWords.js')
  const model = techModel(techTiles(fresh))
  const out = await run('devices_status', { venue: V })
  // A busy test machine answers slowly, and the page says so first.
  const said = s => s.replace(/^Macaroonie is running slowly\. /, '')
  assert.equal(said(out.answer), said(boardSentence(model)), 'the page\'s own sentence')
  assert.equal(out.needs_a_look.length, model.attention.length)
  assert.ok(out.needs_a_look.some(n => n.device === printer.name && n.problem === 'is out of paper' && /^Put a new roll in\./.test(n.what_to_do)), JSON.stringify(out.needs_a_look))
  for (const n of out.needs_a_look) assert.ok(n.device && n.problem && n.what_to_do, JSON.stringify(n))
  assert.ok(out.devices.Printers.some(x => x.startsWith(printer.name + ': ')))
  assert.equal(out.note, undefined)
  const one = await run('devices_status', { venue: V, device: printer.name })
  assert.equal(one.kind, 'Printer'); assert.equal(one.state, 'Is out of paper.'); assert.match(one.what_to_do, /Put a new roll in/)
  assert.ok('tickets_waiting' in one && 'failed_today' in one, JSON.stringify(one))
  const all = await run('devices_status', {})
  assert.ok(all.venues.length >= 2 && all.venues.every(v => v.answer))
  assert.ok(all.venues.some(v => v.venue !== out.venue))
  assert.ok(V2)
})

test('someone without the page is told so', async () => {
  const [role] = await sql`SELECT id, permissions FROM tenant_roles WHERE tenant_id = ${ids.a} AND key = 'viewer'`.catch(() => [])
  if (role) await sql`UPDATE tenant_roles SET permissions = ${sql.json({ ...role.permissions, pos_setup: 'none', screens: 'none', vouchers: 'none', loyalty_members: 'none', web_orders: 'none' })} WHERE id = ${role.id}`
  const levels = (await ok(as(viewer, ids.a).get('/api/me'))).permissions || {}
  for (const [name, module, input] of [['devices_status', 'pos_setup', { venue: V }], ['voucher_details', 'vouchers', { voucher: 'V00000000' }], ['loyalty_member', 'loyalty_members', { member: 'zql' }], ['online_order', 'web_orders', { venue: V, order: '1' }]]) {
    if ((levels[module] ?? 'none') === 'none' && (module !== 'pos_setup' || (levels.screens ?? 'none') === 'none')) await assert.rejects(run(name, input, viewer), /permission/, name)
  }
})
