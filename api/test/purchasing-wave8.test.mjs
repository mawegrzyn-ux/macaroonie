// Inventory wave 8, second part (migration 408, 23 Dec 2026). Checked here:
//   - an order's email goes in the background, once for each time someone asked:
//     the job run twice, two workers and the sweep at once, a crash in the middle
//     and a cut-off send never email it again; it says waiting, sent, failed or
//     that nobody can tell; marked sent by hand or cancelled, it doesn't go;
//   - part of an order goes to another supplier in its packs; the first supplier,
//     when it already had the order, hears only when the person says so, and the
//     amended copy lists what changed;
//   - someone with Purchasing Manage and no approval places up to the group's
//     value, and asks over it; off, nothing changes; the people told by notice;
//   - the files have no prices for someone who doesn't see them, the supplier's do;
//   - the phone, slot and account stay as sent; a supplier reference used twice and
//     an order like another are pointed out;
//   - Today's order tasks for whoever fills in orders;
//   - Take it back on a shared device only where the request was sent;
//   - another group sees and changes none of it.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import * as XLSX from 'xlsx'
import { as, ok, sql, closeApp, getApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { sendPoEmails } from './support/poEmails.mjs'
import { addDays, nowAt, weekdayOf } from '../../shared/procurement.js'
import { runPoEmail, sweepPoEmails, outcomeOf } from '../src/services/poEmailSvc.js'
import { processNotification } from '../src/jobs/notifications.js'
import { pushSenders } from '../src/services/notices.js'

const realFetch = globalThis.fetch
const quiet = { info() {}, warn() {}, error() {} }
const today = () => nowAt('Europe/London').date
const day = n => addDays(today(), n)
let ids, owner, bOwner, buyer, supervisor, V, brakes, fresh, chicken, rice, list
let mails = [], how = 'ok', slow = null

async function item(name, prices) {
  const i = await ok(owner.post('/api/inventory/items', { name, base_unit: 'g' }))
  let quotes
  for (const p of prices) quotes = (await ok(owner.post(`/api/inventory/items/${i.id}/quotes`, { pack_name: 'Case', pack_count: 1, pack_unit: 'kg', ...p }))).quotes
  return { ...i, quote: sid => quotes.find(q => q.supplier_id === sid) }
}
/** An order placed for a day: [[item, supplier, packs], ...]. */
async function order(who, lines, date = day(3), extra = {}) {
  const o = await ok(who.post('/api/purchasing/orders', { venue_id: V }))
  await ok(who.put(`/api/purchasing/orders/${o.id}/lines`, { lines: lines.map(([it, s, qty]) => ({ item_id: it.id, qty, quote_id: it.quote(s.id).id })) }))
  const sups = Object.fromEntries([...new Set(lines.map(l => l[1].id))].map(id => [id, { delivery_date: date, existing: 'separate', ...extra }]))
  return { id: o.id, submit: () => who.post(`/api/purchasing/orders/${o.id}/submit`, { suppliers: sups }) }
}
const placed = async (lines, date) => (await ok((await order(owner, lines, date)).submit())).purchase_orders[0]
const po = id => ok(owner.get('/api/purchasing/pos/' + id))
const emails = id => sql`SELECT id, status, error, asked_by FROM purchase_order_emails WHERE po_id = ${id} ORDER BY asked_at, id`

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  bOwner = as(B.owner, ids.b)
  V = (await ok(owner.post('/api/venues', { name: 'Emails', slug: 'po-emails', timezone: 'Europe/London', currency: 'GBP' }))).id
  brakes = await ok(owner.post('/api/suppliers', { name: 'Brakes', send_method: 'email', email: 'orders@brakes.example', email_attachment: 'excel', lead_days: 1, delivery_days: [], account_ref: 'ACC-1' }))
  fresh = await ok(owner.post('/api/suppliers', { name: 'Fresh Co', send_method: 'email', email: 'orders@fresh.example', email_attachment: 'none', lead_days: 1, delivery_days: [] }))
  chicken = await item('Chicken', [{ supplier_id: brakes.id, pack_qty: 5, price: 20 }, { supplier_id: fresh.id, pack_qty: 10, price: 38 }])
  rice = await item('Rice', [{ supplier_id: brakes.id, pack_qty: 10, price: 12 }])
  list = await ok(owner.post('/api/purchasing/lists', { name: 'Kitchen', venue_ids: [V], item_ids: [chicken.id, rice.id] }))
  await ok(owner.post(`/api/email-templates/settings/${V}`, { email_provider: 'sendgrid', provider_api_key: 'SG.w8', from_name: 'Ware', from_email: 'orders@ware.example' }))
  globalThis.fetch = async (url, opts) => {
    if (!String(url).startsWith('https://api.sendgrid.com/')) return realFetch(url, opts)
    if (slow) await slow
    if (how === 'refused') throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })
    if (how === 'bad') return new Response('{"errors":[{"message":"No such address"}]}', { status: 400 })
    mails.push(JSON.parse(opts.body))
    if (how === 'cut') throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } })
    return new Response('', { status: 202, headers: { 'x-message-id': 'm' + mails.length } })
  }
  const person = async (key, permissions) => {
    const role = await ok(owner.post('/api/access/roles', { key, label: key, permissions }))
    await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id) VALUES (${ids.a}, ${key + '@test.local'}, 'viewer', ${'a-' + key}, ${role.id})`
    return as('a-' + key, ids.a)
  }
  buyer = await person('w8buyer', { purchasing: 'manage', purchasing_approve: 'none', purchasing_setup: 'none' })
  supervisor = await person('w8super', { purchasing: 'use', purchasing_approve: 'none', purchasing_setup: 'none' })
})
after(async () => { globalThis.fetch = realFetch; await closeApp() })

test('placing answers before the email goes; the email goes once, and the order says so', async () => {
  mails = []
  const r = await ok((await order(owner, [[chicken, brakes, 2]])).submit())
  assert.deepEqual([r.results[0].queued, r.results[0].error, mails.length], [true, null, 0], 'nothing sent in the request')
  const p = r.purchase_orders[0]
  let d = await po(p.id)
  assert.deepEqual([d.status, d.email.status, d.email.asked_by], ['to_send', 'waiting', A.owner + '@test.local'])
  const again = await owner.post(`/api/purchasing/pos/${p.id}/send`)
  assert.deepEqual([again.status, again.json.code], [409, 'email_on_its_way'], 'a second tap finds the first')
  // The queue's job, run by two workers at once, then again by a retry, then the sweep.
  const [row] = await emails(p.id)
  const job = { id: '1', name: 'po_email', data: { tenantId: ids.a, emailId: row.id } }
  const both = await Promise.all([processNotification(job, quiet), processNotification(job, quiet)])
  assert.deepEqual(both.map(x => x.status).filter(s => s === 'sent').length, 1)
  assert.equal((await processNotification(job, quiet)).status, 'already_sent')
  await sendPoEmails(ids.a)
  assert.equal(mails.length, 1, 'one email')
  d = await po(p.id)
  assert.deepEqual([d.status, d.email.status, d.sent_via, d.sent_to, d.sent_by], ['sent', 'sent', 'email', 'orders@brakes.example', A.owner + '@test.local'])
  // Sent again only because someone asked again.
  await ok(owner.post(`/api/purchasing/pos/${p.id}/send`))
  await sendPoEmails(ids.a)
  assert.equal(mails.length, 2)
  assert.equal((await emails(p.id)).length, 2)
})

test('it didn\'t go: failed, said why, sent again by a person only; it may have gone: nobody sends it again by itself', async () => {
  mails = []
  how = 'refused'
  const p = await placed([[chicken, brakes, 1]])
  await sendPoEmails(ids.a)
  let d = await po(p.id)
  assert.deepEqual([d.status, d.email.status], ['to_send', 'failed'])
  assert.match(d.send_error, /couldn't reach your email provider/, 'in plain words')
  how = 'ok'
  await sendPoEmails(ids.a)
  assert.equal(mails.length, 0, 'a failed email is not tried again by itself')
  // Cut off after the provider had it.
  how = 'cut'
  await ok(owner.post(`/api/purchasing/pos/${p.id}/send`))
  await sendPoEmails(ids.a)
  how = 'ok'
  d = await po(p.id)
  assert.deepEqual([d.status, d.email.status, mails.length], ['to_send', 'unsure', 1])
  assert.match(d.send_error, /can't tell whether this email went/)
  await sendPoEmails(ids.a)
  assert.equal(mails.length, 1, 'never a second copy by itself')
  // The process died in the middle: claimed eleven minutes ago.
  const q = await placed([[chicken, brakes, 1]])
  const [row] = await emails(q.id)
  await sql`UPDATE purchase_order_emails SET status = 'sending', claimed_at = now() - interval '11 minutes' WHERE id = ${row.id}`
  assert.equal((await runPoEmail({ tenantId: ids.a, emailId: row.id }, quiet)).status, 'already_sending', 'a retry of the job')
  await sweepPoEmails(quiet, { tenantId: ids.a })
  assert.equal((await po(q.id)).email.status, 'unsure')
  assert.equal(mails.length, 1)
  // Two hours in a queue nobody ran: given up, not sent late.
  await ok(owner.post(`/api/purchasing/pos/${q.id}/send`))
  await sql`UPDATE purchase_order_emails SET asked_at = asked_at - interval '121 minutes' WHERE po_id = ${q.id}`
  await sendPoEmails(ids.a)
  assert.equal((await po(q.id)).email.status, 'failed')
  assert.equal(mails.length, 1)
  // Only what can only happen before the message is handed over is a plain failure. nodemailer's CONN is any stage.
  const never = [{ code: 'ESOCKET', command: 'CONN', syscall: 'connect' }, { code: 'ETIMEDOUT', command: 'CONN', timeoutType: 'CONNECTION_TIMEOUT' },
    { code: 'ETIMEDOUT', command: 'CONN', timeoutType: 'GREETING_TIMEOUT' }, { code: 'EDNS', command: 'CONN' }, { code: 'EAUTH', command: 'AUTH PLAIN' },
    { message: 'fetch failed', cause: { code: 'ECONNREFUSED', syscall: 'connect' } }, new Error('SendGrid 400: x')]
  const maybe = [{ code: 'ECONNECTION', command: 'CONN' }, { code: 'ESOCKET', command: 'CONN', syscall: 'read' }, { code: 'ETIMEDOUT', command: 'CONN', timeoutType: 'SOCKET_TIMEOUT' },
    { code: 'ETIMEDOUT', command: 'DATA' }, new Error('SendGrid 504: x'), { name: 'TimeoutError' }]
  assert.deepEqual(never.map(outcomeOf), never.map(() => 'failed'))
  assert.deepEqual(maybe.map(outcomeOf), maybe.map(() => 'unsure'))
})

test('a mail server that takes the message and hangs up: nobody can tell, over a real connection', async () => {
  const { createServer } = await import('node:net')
  const { sendEmail } = await import('../src/services/emailSvc.js')
  let took = 0
  const server = createServer(s => {
    let data = false
    s.on('error', () => {})
    s.write('220 test\r\n')
    s.on('data', d => {
      const text = d.toString()
      if (data) { if (text.includes('\r\n.\r\n')) { took++; s.destroy() } return }
      for (const line of text.split('\r\n').filter(Boolean)) {
        if (/^DATA/i.test(line)) { data = true; s.write('354 go\r\n') } else s.write('250 ok\r\n')
      }
    })
  })
  await new Promise(r => server.listen(0, '127.0.0.1', r))
  const send = port => sendEmail({
    tenantId: null,
    provider: 'smtp', credentials: { host: '127.0.0.1', port, secure: false }, from: { name: 'W', email: 'w@ware.example' },
    to: 'orders@brakes.example', subject: 'x', html: '<p>x</p>', attachments: [],
  }).then(() => null, e => e)
  const { port } = server.address()
  const cut = await send(port)
  assert.equal(took, 1, 'it had the whole message: ' + cut?.message)
  assert.equal(outcomeOf(cut), 'unsure')
  await new Promise(r => server.close(r))
  assert.equal(outcomeOf(await send(port)), 'failed', 'nobody listening')
})

test('one that hasn\'t gone after a few minutes says so, on the order, the list and Today', async () => {
  const p = await placed([[chicken, brakes, 1]], day(60))
  const listed = async () => (await ok(owner.get(`/api/purchasing/pos?venue_id=${V}&status=to_send`))).find(x => x.id === p.id).email_status
  const today = async () => (await ok(owner.get(`/api/ops/today?venue_id=${V}`))).tasks.find(t => t.key === 'po_send:' + p.id)
  assert.deepEqual([(await po(p.id)).email.status, await listed()], ['waiting', 'waiting'])
  await sql`UPDATE purchase_order_emails SET asked_at = now() - interval '4 minutes' WHERE po_id = ${p.id}`
  assert.deepEqual([(await po(p.id)).email.status, await listed()], ['late', 'late'])
  // Today lists the ten soonest: this one is made the soonest.
  await sql`UPDATE purchase_orders SET delivery_date = ${day(0)}::date WHERE id = ${p.id}`
  assert.match((await today())?.detail || '', /Its email hasn't gone yet/)
  await ok(owner.post(`/api/purchasing/pos/${p.id}/mark-sent`, { via: 'phone' }))
  mails = []
  await sendPoEmails(ids.a)
  assert.equal(mails.length, 0)
})

test('marked sent by hand or cancelled before it went: no email; its lines hold still while it is being sent', async () => {
  mails = []
  const byHand = await placed([[chicken, brakes, 1]])
  await ok(owner.post(`/api/purchasing/pos/${byHand.id}/mark-sent`, { via: 'phone' }))
  const off = await placed([[chicken, brakes, 1]])
  await ok(owner.post(`/api/purchasing/pos/${off.id}/cancel`))
  await sendPoEmails(ids.a)
  assert.equal(mails.length, 0)
  assert.deepEqual([(await emails(byHand.id))[0].status, (await emails(off.id))[0].status], ['dropped', 'dropped'])
  const p = await placed([[chicken, brakes, 1], [rice, brakes, 1]])
  let go
  slow = new Promise(r => { go = r })
  const run = sendPoEmails(ids.a)
  for (let i = 0; i < 100 && (await emails(p.id))[0].status !== 'sending'; i++) await new Promise(r => setTimeout(r, 20))
  const d = await po(p.id)
  assert.equal(d.email.status, 'sending')
  for (const r of [
    await owner.put(`/api/purchasing/pos/${p.id}/lines`, { lines: [{ id: d.lines[0].id, qty: 5 }] }),
    await owner.post(`/api/purchasing/pos/${p.id}/cancel`),
    await owner.post(`/api/purchasing/pos/${p.id}/mark-sent`, { via: 'phone' }),
    await owner.patch(`/api/purchasing/pos/${p.id}`, { delivery_date: day(9) }),
  ]) assert.deepEqual([r.status, r.json.code], [409, 'email_sending'])
  slow = null
  go()
  await run
  assert.equal((await po(p.id)).status, 'sent')
  assert.equal(mails.length, 1)
})

test('part of an order to another supplier: its packs and prices; the first supplier told only when asked, with what changed', async () => {
  mails = []
  const p = await placed([[chicken, brakes, 8], [rice, brakes, 2]])
  await sendPoEmails(ids.a)
  let d = await po(p.id)
  const line = n => d.lines.find(l => l.item_name === n)
  const other = await ok(owner.get(`/api/purchasing/pos/${p.id}/other-suppliers`))
  assert.deepEqual(other.suppliers.map(s => [s.name, Object.keys(s.lines)]), [['Fresh Co', [line('Chicken').id]]], 'nobody else sells the rice')
  const move = body => owner.post(`/api/purchasing/pos/${p.id}/move`, { supplier_id: fresh.id, delivery_date: day(3), ...body })
  assert.equal((await move({ lines: [{ id: line('Rice').id, qty: 1 }] })).status, 422)
  assert.equal((await move({ lines: [{ id: line('Chicken').id, qty: 9 }] })).status, 422, 'more than there is')
  assert.equal((await move({ supplier_id: brakes.id, lines: [{ id: line('Chicken').id, qty: 1 }] })).status, 422, 'the same supplier')
  const r = await ok(move({ lines: [{ id: line('Chicken').id, qty: 4 }] }))
  assert.deepEqual([r.new_po.supplier_name, r.new_po.lines[0].qty, r.new_po.lines[0].price, r.new_po.lines[0].pack_base_qty], ['Fresh Co', 2, 38, 10000], '4 x 5 kg is 2 x 10 kg at their price')
  assert.deepEqual([r.po.status, r.po.lines.find(l => l.item_name === 'Chicken').qty, r.was_sent], ['to_send', 4, true])
  assert.equal(r.results.length, 1, 'only the new order is emailed')
  mails = []
  await sendPoEmails(ids.a)
  assert.deepEqual(mails.map(m => m.personalizations[0].to[0].email), ['orders@fresh.example'])
  assert.ok(!mails[0].content[0].value.includes('Split off'), 'their order isn\'t part of another supplier\'s')
  // The person sends the amended one: it says what changed.
  await ok(owner.post(`/api/purchasing/pos/${p.id}/send`))
  await sendPoEmails(ids.a)
  assert.match(mails[1].subject, /^Amended order/)
  assert.match(mails[1].content[0].value, /Changed since the copy you have: Chicken 4, was 8\./)
  // A second move, telling the first supplier at once; the other has an order for that day already.
  // Asked to go again, then more moved with the box off: the first supplier isn't told by that email either.
  await ok(owner.post(`/api/purchasing/pos/${p.id}/send`))
  await ok(move({ lines: [{ id: (await po(p.id)).lines.find(l => l.item_name === 'Chicken').id, qty: 2 }], delivery_date: day(4) }))
  mails = []
  await sendPoEmails(ids.a)
  assert.deepEqual(mails.map(m => m.personalizations[0].to[0].email), ['orders@fresh.example'])
  // It has the changed copy now; the next change is told at once.
  await ok(owner.post(`/api/purchasing/pos/${p.id}/send`))
  await sendPoEmails(ids.a)
  d = await po(p.id)
  const clash = await move({ lines: [{ id: line('Chicken').id, qty: 2 }], tell_first: true })
  assert.deepEqual([clash.status, clash.json.code], [409, 'po_exists'])
  const r2 = await ok(move({ lines: [{ id: line('Chicken').id, qty: 2 }], tell_first: true, separate: true }))
  assert.equal(r2.results.length, 2)
  mails = []
  await sendPoEmails(ids.a)
  assert.match(mails.find(m => /^Amended/.test(m.subject)).content[0].value, /Chicken taken off \(was 2\)/)
  const whole = await owner.post(`/api/purchasing/pos/${r.new_po.id}/move`, { supplier_id: brakes.id, delivery_date: day(3), lines: [{ id: r.new_po.lines[0].id, qty: 2 }] })
  assert.equal(whole.status, 422)
  assert.match(whole.json.error, /whole order/)
  d = await po(p.id)
  assert.equal((await buyer.post(`/api/purchasing/pos/${p.id}/move`, { supplier_id: fresh.id, delivery_date: day(3), lines: [{ id: d.lines[0].id, qty: 1 }] })).status, 403, 'approval')
})

test('what leaves is judged by the new supplier, what stays by the first', async () => {
  const beef = await item('Beef', [{ supplier_id: brakes.id, pack_qty: 5, price: 20, min_qty: 10 }, { supplier_id: fresh.id, pack_qty: 5, price: 21, min_qty: 3 }])
  const p = await placed([[beef, brakes, 12]], day(50))
  const [line] = (await po(p.id)).lines
  const move = qty => owner.post(`/api/purchasing/pos/${p.id}/move`, { supplier_id: fresh.id, delivery_date: day(50), lines: [{ id: line.id, qty }] })
  const no = await move(3)
  assert.deepEqual([no.status, no.json.code], [422, 'split_qty'])
  assert.match(no.json.error, /9 left would be below the minimum of 10/)
  const r = await ok(move(2))
  assert.deepEqual([r.po.lines[0].qty, r.new_po.lines[0].qty], [10, 3], 'their own minimum')
})

test('what a second order added goes along with the part moved, so each order keeps its own', async () => {
  const p = await placed([[chicken, brakes, 2], [rice, brakes, 1]], day(40))
  const second = await order(owner, [[chicken, brakes, 6]], day(40), { existing: 'add' })
  assert.deepEqual((await ok(second.submit())).added_to, [p.id])
  const line = (await po(p.id)).lines.find(l => l.item_name === 'Chicken')
  const r = await ok(owner.post(`/api/purchasing/pos/${p.id}/move`, { supplier_id: fresh.id, delivery_date: day(40), lines: [{ id: line.id, qty: 8 }] }))
  const [moved] = await sql`SELECT qty::float8 AS qty, added_qty::float8 AS added FROM purchase_order_lines WHERE po_id = ${r.new_po.id}`
  assert.deepEqual(moved, { qty: 4, added: 3 }, '6 of the 8 x 5 kg were the second order\'s')
  const [o] = await sql`SELECT added_to_po_ids FROM supply_orders WHERE id = ${second.id}`
  assert.deepEqual(o.added_to_po_ids, [p.id, r.new_po.id])
})

test('the amended copy says a new delivery day', async () => {
  const p = await placed([[chicken, brakes, 3], [rice, brakes, 1]], day(45))
  await sendPoEmails(ids.a)
  await ok(owner.patch('/api/purchasing/pos/' + p.id, { delivery_date: day(46), notes: 'Back door' }))
  const line = (await po(p.id)).lines.find(l => l.item_name === 'Rice')
  await ok(owner.post(`/api/purchasing/pos/${p.id}/split`, { lines: [{ id: line.id, qty: 1 }], delivery_date: day(47) }))
  mails = []
  await sendPoEmails(ids.a)
  assert.match(mails.find(m => /^Amended/.test(m.subject)).content[0].value, /Changed since the copy you have: delivery [^;]+, was [^;]+; Rice taken off \(was 1\); the notes/)
})

test('an order value without approval: off nobody places, on up to it, and never by two halves on one order', async () => {
  const mine = await order(buyer, [[chicken, brakes, 5]], day(12))
  assert.equal((await mine.submit()).status, 403, 'off: they ask, as before')
  let o = await ok(buyer.get('/api/purchasing/orders/' + mine.id))
  assert.deepEqual([o.can_place, o.can_request, o.place_up_to], [false, true, null])
  const set = v => ok(owner.put('/api/purchasing/settings', { receive_without_order: 'off', place_up_to: v }))
  await set(100)
  assert.equal((await buyer.put('/api/purchasing/settings', { receive_without_order: 'off', place_up_to: 9999 })).status, 403)
  assert.equal((await ok(owner.put('/api/purchasing/settings', { receive_without_order: 'off' }))).place_up_to, 100, 'left out, it stays')
  // Someone who sets purchasing up but doesn't approve can't lift the amount they ask over.
  const role = await ok(owner.post('/api/access/roles', { key: 'w8setup', label: 'w8setup', permissions: { purchasing: 'manage', purchasing_approve: 'none', purchasing_setup: 'manage' } }))
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id) VALUES (${ids.a}, 'w8setup@test.local', 'viewer', 'a-w8setup', ${role.id})`
  const setup = as('a-w8setup', ids.a)
  const put = b => setup.put('/api/purchasing/settings', { receive_without_order: 'off', ...b })
  assert.deepEqual([(await put({ place_up_to: 9999 })).status, (await put({ place_up_to: null })).status], [403, 403])
  assert.deepEqual([(await put({ place_up_to: 100 })).status, (await ok(put({}))).place_up_to], [200, 100], 'the rest of the settings are theirs')
  o = await ok(buyer.get('/api/purchasing/orders/' + mine.id))
  assert.deepEqual([o.can_place, o.place_up_to, o.show_prices], [true, 100, false], '5 x £20 is exactly £100')
  await ok(buyer.put(`/api/purchasing/orders/${mine.id}/lines`, { lines: [{ item_id: chicken.id, qty: 6 }] }))
  assert.equal((await ok(buyer.get('/api/purchasing/orders/' + mine.id))).can_place, false)
  const over = await mine.submit()
  assert.deepEqual([over.status, over.json.code], [403, 'needs_approval'])
  assert.doesNotMatch(over.json.error, /120|£/, 'no prices for someone who doesn\'t see them')
  await ok(buyer.put(`/api/purchasing/orders/${mine.id}/lines`, { lines: [{ item_id: chicken.id, qty: 3 }] }))
  const p = (await ok(mine.submit())).purchase_orders[0]
  const more = await order(buyer, [[chicken, brakes, 3]], day(12), { existing: 'add' })
  assert.equal((await more.submit()).json.code, 'needs_approval', '£60 on top of £60')
  assert.equal((await po(p.id)).lines[0].qty, 3, 'nothing added')
  const apart = await order(buyer, [[chicken, brakes, 3]], day(12))
  assert.equal((await apart.submit()).json.code, 'needs_approval', 'nor as a second order for that day')
  // Purchasing Use always asks.
  assert.equal((await (await order(supervisor, [[chicken, brakes, 1]], day(13))).submit()).status, 403)
  await sql`DELETE FROM supply_orders WHERE venue_id = ${V} AND status = 'draft'`
  await set(null)
})

test('people told: an approver when asked, the person who asked when it is placed or sent back', async () => {
  const sent = []
  const was = { ...pushSenders }
  pushSenders.app = async (token, payload) => { sent.push({ token, ...payload }); return { ok: true } }
  const device = (who, name) => ok(who.post('/api/notices/devices', { kind: 'app', token: `ExponentPushToken[${name.padEnd(16, 'x')}]` }))
  const until = async n => { for (let i = 0; i < 100 && sent.length < n; i++) await new Promise(r => setTimeout(r, 20)); await new Promise(r => setTimeout(r, 60)) }
  try {
    await device(owner, 'owner'); await device(supervisor, 'super'); await device(buyer, 'buyer')
    const ask = async () => {
      const o = await ok(supervisor.post('/api/purchasing/orders', { venue_id: V, list_id: list.id }))
      await ok(supervisor.put(`/api/purchasing/orders/${o.id}/lines`, { lines: [{ item_id: chicken.id, qty: 1 }] }))
      await ok(supervisor.post(`/api/purchasing/orders/${o.id}/request`, { suppliers: {} }))
      return o
    }
    const o = await ask()
    await until(1)
    assert.deepEqual(sent.map(s => [s.token.slice(18, 23), s.title]), [['owner', 'An order to approve']], 'approvers only')
    assert.match(sent[0].body, /Emails: Kitchen, asked for by w8super@test\.local/)
    sent.length = 0
    await ok(owner.post(`/api/purchasing/orders/${o.id}/return`, { note: 'Too much chicken' }))
    await until(1)
    assert.deepEqual(sent.map(s => [s.token.slice(18, 23), s.title]), [['super', 'Your order was sent back']])
    // On Today for whoever fills in orders.
    const feed = await ok(supervisor.get(`/api/ops/today?venue_id=${V}`))
    const back = feed.tasks.find(t => t.kind === 'order_sent_back')
    assert.ok(back, JSON.stringify(feed.tasks.map(t => t.kind)))
    assert.equal(back.detail, 'Too much chicken')
    assert.equal(back.can_act, true)
    sent.length = 0
    await ok(supervisor.post(`/api/purchasing/orders/${o.id}/request`, { suppliers: {} }))
    await until(1)
    sent.length = 0
    // Quiet hours and other settings are theirs.
    await ok(owner.post(`/api/purchasing/orders/${o.id}/submit`, { suppliers: { [brakes.id]: { delivery_date: day(15) } } }))
    await until(1)
    assert.deepEqual(sent.map(s => [s.token.slice(18, 23), s.title]), [['super', 'Your order was placed']])
  } finally { Object.assign(pushSenders, was) }
})

test('files: no prices without Supplier orders setup view, on every kind; the supplier\'s emailed copy keeps them', async () => {
  mails = []
  const p = await placed([[chicken, brakes, 2]], day(20))
  const file = async (who, format) => {
    const app = await getApp()
    const res = await app.inject({ method: 'GET', url: `/api/purchasing/pos/${p.id}/file?format=${format}`, headers: { authorization: 'Bearer test:' + who, 'x-tenant-id': ids.a } })
    assert.equal(res.statusCode, 200, format)
    return res.rawPayload
  }
  const sheet = buf => XLSX.utils.sheet_to_json(Object.values(XLSX.read(buf).Sheets)[0], { header: 1 })
  assert.match((await file(A.owner, 'html')).toString(), /£20\.00[\s\S]*£40\.00/)
  const html = (await file('a-w8buyer', 'html')).toString()
  assert.doesNotMatch(html, /£|Subtotal|VAT/)
  assert.match(html, /Chicken/)
  const mine = sheet(await file('a-w8buyer', 'xlsx'))
  assert.deepEqual(mine.find(r => r[0] === 'Code'), ['Code', 'Product', 'Pack', 'Qty'])
  assert.ok(!JSON.stringify(mine).match(/Subtotal|Price|40/), JSON.stringify(mine))
  assert.ok(JSON.stringify(sheet(await file(A.owner, 'xlsx'))).includes('Total ex VAT'))
  const pdf = (await file('a-w8buyer', 'pdf')).toString('latin1'), full = (await file(A.owner, 'pdf')).toString('latin1')
  assert.ok(!/Subtotal|Price/.test(pdf) && /Subtotal/.test(full))
  await sendPoEmails(ids.a)
  const mail = mails.at(-1)
  assert.match(mail.content[0].value, /£40\.00/)
  assert.ok(JSON.stringify(sheet(Buffer.from(mail.attachments[0].content, 'base64'))).includes('Total ex VAT'), 'the supplier\'s Excel')
})

test('phone, slot and account stay as sent; a reference used twice and an order like another are pointed out', async () => {
  const venues = v => ok(owner.put(`/api/suppliers/${brakes.id}/venues`, { venues: [{ venue_id: V, ...v }] }))
  await venues({ account_ref: 'V-1', delivery_phone: '020 1', slot_from: '07:00', slot_to: '10:00' })
  const p = await placed([[chicken, brakes, 4]], day(25))
  await sendPoEmails(ids.a)
  await venues({ account_ref: 'V-2', delivery_phone: '020 2', slot_from: '12:00', slot_to: '13:00' })
  let d = await po(p.id)
  assert.deepEqual([d.account_ref, d.delivery_phone, d.slot_from, d.slot_to], ['V-1', '020 1', '07:00', '10:00'], 'what they were given')
  // Sent again: with what is right now, and kept as such.
  mails = []
  await ok(owner.post(`/api/purchasing/pos/${p.id}/send`))
  await sendPoEmails(ids.a)
  assert.match(mails[0].content[0].value, /Account V-2/)
  assert.equal((await po(p.id)).account_ref, 'V-2')
  const later = await placed([[chicken, brakes, 4]], day(26))
  assert.equal((await po(later.id)).account_ref, 'V-2')
  await sendPoEmails(ids.a)
  await ok(owner.patch('/api/purchasing/pos/' + p.id, { supplier_ref: 'S0431' }))
  d = await ok(owner.patch('/api/purchasing/pos/' + later.id, { supplier_ref: ' s0431 ' }))
  assert.deepEqual(d.ref_also_on.map(x => x.id), [p.id])
  const o = await ok(owner.post('/api/purchasing/orders', { venue_id: V }))
  const coming = o.coming_pos.find(x => x.id === p.id)
  assert.deepEqual([coming.supplier_name, coming.delivery_date, coming.items], ['Brakes', day(25), [{ item_id: chicken.id, base: 20000 }]])
  await sql`DELETE FROM supply_orders WHERE id = ${o.id}`
})

test('Today: the order that goes in today, for whoever fills in orders, until it is asked for', async () => {
  const dow = weekdayOf(day(1))
  const farm = await ok(owner.post('/api/suppliers', { name: 'Farm', send_method: 'print', lead_days: 1, delivery_days: [dow] }))
  const eggs = await item('Eggs', [{ supplier_id: farm.id, pack_qty: 1, price: 3 }])
  const due = () => ok(supervisor.get(`/api/purchasing/venues/${V}/orders-due`))
  assert.deepEqual(await due(), [], 'never ordered from')
  for (const n of [1, 2]) {
    const p = await placed([[eggs, farm, 1]], day(8))
    await sql`UPDATE purchase_orders SET delivery_date = ${day(1 - 7 * n)}::date, status = 'received' WHERE id = ${p.id}`
  }
  assert.deepEqual((await due()).map(d => [d.supplier_name, d.delivery_date, d.by, d.draft]), [['Farm', day(1), null, false]])
  const feed = await ok(supervisor.get(`/api/ops/today?venue_id=${V}`))
  assert.equal(feed.tasks.find(t => t.kind === 'order_due')?.title, 'Order from Farm')
  const o = await ok(supervisor.post('/api/purchasing/orders', { venue_id: V }))
  await ok(supervisor.put(`/api/purchasing/orders/${o.id}/lines`, { lines: [{ item_id: eggs.id, qty: 1 }] }))
  assert.equal((await due())[0].draft, true)
  await ok(supervisor.post(`/api/purchasing/orders/${o.id}/request`, { suppliers: {} }))
  assert.deepEqual(await due(), [])
  await sql`DELETE FROM supply_orders WHERE id = ${o.id}`
})

test('Take it back on a shared device with nobody switched in: only where the request was sent from', async () => {
  const { DEVICE_HEADER, ACT_HEADER } = await import('../src/middleware/sharedDevice.js')
  await ok(as(A.admin, ids.a).put('/api/shared-devices/my-pin', { pin: '7391' }))
  const [admin] = await sql`SELECT id FROM users WHERE tenant_id = ${ids.a} AND auth0_user_id = ${A.admin}`
  const one = await ok(owner.post('/api/shared-devices', { venue_id: V, name: 'Kitchen' }))
  const two = await ok(owner.post('/api/shared-devices', { venue_id: V, name: 'Office' }))
  const on = (d, act) => ({ [DEVICE_HEADER]: d.token, ...(act ? { [ACT_HEADER]: act } : {}) })
  try {
    const act = (await ok(owner.post('/api/shared-devices/act', { person: 'user:' + admin.id, pin: '7391' }, on(one)))).token
    const o = await ok(owner.post('/api/purchasing/orders', { venue_id: V }, on(one, act)))
    await ok(owner.put(`/api/purchasing/orders/${o.id}/lines`, { lines: [{ item_id: rice.id, qty: 1 }] }, on(one, act)))
    await ok(owner.post(`/api/purchasing/orders/${o.id}/request`, { suppliers: {} }, on(one, act)))
    // Read as someone who can't approve, on each device with nobody switched in.
    const seen = async d => (await ok(supervisor.get('/api/purchasing/orders/' + o.id, undefined, on(d)))).can_withdraw
    assert.deepEqual([await seen(one), await seen(two)], [true, false])
    await sql`DELETE FROM supply_orders WHERE id = ${o.id}`
  } finally {
    await ok(owner.delete('/api/shared-devices/' + one.device.id))
    await ok(owner.delete('/api/shared-devices/' + two.device.id))
  }
})

test('another group sees and changes none of it', async () => {
  const p = await placed([[chicken, brakes, 2]], day(30))
  const d = await po(p.id)
  assert.equal((await bOwner.get(`/api/purchasing/pos/${p.id}/other-suppliers`)).status, 404)
  assert.equal((await bOwner.post(`/api/purchasing/pos/${p.id}/move`, { supplier_id: fresh.id, delivery_date: day(30), lines: [{ id: d.lines[0].id, qty: 1 }] })).status, 404)
  assert.equal((await bOwner.get(`/api/purchasing/venues/${V}/orders-due`)).status, 404)
  const [row] = await emails(p.id)
  assert.equal((await runPoEmail({ tenantId: ids.b, emailId: row.id }, quiet)).status, 'gone')
  assert.equal((await emails(p.id))[0].status, 'waiting')
})
