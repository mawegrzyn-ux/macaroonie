// Suppliers' invoices, credits and deliveries without an order, inventory wave 9 (migration 411).
// Checked here, against a stand-in Claude and a stand-in SendGrid (nothing leaves the process):
//   inventory.invoice-matching: what an invoice charged that never came or cost more than ordered,
//     the credit asked for once, on what the page showed; it moves no stock, takes nothing off what
//     can go back, and an overcharge credited comes off the average paid;
//   inventory.invoice-files: an invoice's photo has no public address and is served only to people
//     who see prices, in their own group; unused readings and loose files go, old public ones move in;
//   inventory.no-order-more: a venue's and a supplier's own answer to who may book in without an
//     order; no price is no price paid until somebody adds it; Pepper books one in;
//   inventory.credit-notes-more: a credit note read and recorded, a return's email that couldn't
//     leave tried again and never sent twice, one email chasing a supplier's credits, each
//     supplier's own days.
import test from 'node:test'
import assert from 'node:assert/strict'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { startFakeClaude } from './support/fake-claude.mjs'

const claude = await startFakeClaude()
const { as, ok, sql, closeApp, getApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')
const { env } = await import('../src/config/env.js')
const { sweepInvoiceFiles, KEEP_DAYS } = await import('../src/services/invoiceFiles.js')
const { sweepReturnEmails } = await import('../src/services/purchaseReturnsSvc.js')
const { sizeOf } = await import('../src/services/privateStore.js')
const { makeContext } = await import('../src/ai/context.js')
const { audienceTools, parseInput } = await import('../src/ai/tools/index.js')

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const CHECK = { packaging_ok: true, damage_ok: true, quality_ok: true, accepted: true }
const realFetch = globalThis.fetch
const quiet = { info() {}, warn() {}, error() {}, debug() {} }
let ids, owner, operator, viewer, buyer, other, V, V2, sup, dear, rice, beans, quoteRice, quoteBeans
let mail = 'ok'
const mails = []

const reply = o => () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(o) }], usage: { input_tokens: 10, output_tokens: 10 } })
const L = (o = {}) => ({ description: '', product_code: '', pack: '', pack_count: '', pack_size: '', pack_unit: '', qty: '', unit_price: '', vat_rate: '0', line_total: '', is_charge: false, order_line: '', catalogue: '', substitute: false, qty_in_packs: '', price_per_pack: '', ...o })
const failed = async (p, status, code) => { const r = await p; assert.equal(r.status, status, r.body); if (code) assert.equal(r.json.code, code, r.body); return r.json }
const hand = async (venue, item) => (await ok(owner.get(`/api/stock/venues/${venue}/items/${item.id}/moves`))).on_hand.on_hand
const paid = async (venue, item) => { const m = (await ok(owner.get(`/api/stock/venues/${venue}/items/${item.id}/moves`))).moves; return m }
const poOf = id => ok(owner.get('/api/purchasing/pos/' + id))
async function pepper(sub, name, input) {
  const ctx = makeContext({ app: await getApp(), channel: 'staff_mcp', tenantId: ids.a, log: quiet, auth: { authorization: 'Bearer test:' + sub }, principal: { sub, email: sub + '@test.local' }, actor: sub + '@test.local' })
  const tool = audienceTools('staff').find(t => t.name === name)
  const parsed = parseInput(tool, input)
  return { card: await tool.describe(ctx, parsed), out: await tool.run(ctx, parsed) }
}

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a); operator = as(A.operator, ids.a); viewer = as(A.viewer, ids.a); other = as(B.owner, ids.b)
  // A buyer: orders and books in, can't approve, sees no prices.
  const role = await ok(owner.post('/api/access/roles', { key: 'buyer', label: 'Buyer', permissions: { purchasing: 'manage' } }))
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id) VALUES (${ids.a}, 'a-buyer@test.local', 'viewer', 'a-buyer', ${role.id})`
  buyer = as('a-buyer', ids.a)
  const venue = async name => (await ok(owner.post('/api/venues', { name, slug: name.toLowerCase() + '-inv9', timezone: 'Europe/London', currency: 'GBP' }))).id
  V = await venue('Ware'); V2 = await venue('Hull')
  sup = await ok(owner.post('/api/suppliers', { name: 'Fresh Fields', send_method: 'print', email: 'accounts@fields.example', lead_days: 1, delivery_charge: 5 }))
  dear = await ok(owner.post('/api/suppliers', { name: 'Cash and Carry', send_method: 'print' }))
  const item = async (name, price, code) => {
    const i = await ok(owner.post('/api/inventory/items', { name, base_unit: 'g' }))
    const q = (await ok(owner.post(`/api/inventory/items/${i.id}/quotes`, { supplier_id: sup.id, supplier_code: code, pack_name: 'Sack', pack_qty: 10, pack_unit: 'kg', price }))).quotes[0]
    return [i, q]
  }
  ;[rice, quoteRice] = await item('Rice', 20, 'RC-10'); [beans, quoteBeans] = await item('Beans', 10, 'BN-10')
  await ok(owner.post(`/api/email-templates/settings/${V}`, { email_provider: 'sendgrid', provider_api_key: 'SG.invoices-test', from_name: 'Ware', from_email: 'orders@ware.example' }))
  globalThis.fetch = async (url, opts) => {
    if (!String(url).startsWith('https://api.sendgrid.com/')) return realFetch(url, opts)
    if (mail === 'unreachable') throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } })
    if (mail === 'cut') throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } })
    if (mail === 'refused') return new Response('{}', { status: 400 })
    mails.push(JSON.parse(opts.body))
    return new Response('', { status: 202, headers: { 'x-message-id': 'm' + mails.length } })
  }
  for (const v of [V, V2]) await ok(owner.post(`/api/stock/venues/${v}/counts`, { lines: [{ item_id: rice.id, qty: 0, unit: 'kg' }, { item_id: beans.id, qty: 0, unit: 'kg' }] }))
})
test.after(async () => { globalThis.fetch = realFetch; await claude.close(); await closeApp() })

/** Ordered 10 rice at £20 and 4 beans at £10; the invoice charges 10 rice at £22, 4 beans, one thing nobody has and £8 delivery. 8 rice came. */
let po, invoice, claim
test('an invoice is held to what came and what was ordered, and its photo is private', async () => {
  const o = await ok(owner.post('/api/purchasing/orders', { venue_id: V }))
  await ok(owner.put(`/api/purchasing/orders/${o.id}/lines`, { lines: [{ item_id: rice.id, qty: 10, quote_id: quoteRice.id }, { item_id: beans.id, qty: 4, quote_id: quoteBeans.id }] }))
  po = await poOf((await ok(owner.post(`/api/purchasing/orders/${o.id}/submit`, {}))).purchase_orders[0].id)
  const ref = n => 'L' + (po.lines.findIndex(l => l.item_name === n) + 1)
  claude.script.push(reply({
    supplier_name: 'Fresh Fields', invoice_number: 'INV-7', invoice_date: '', prices_include_vat: false, notes: '',
    lines: [
      L({ description: 'Long grain rice 10kg', qty: '10', unit_price: '22', line_total: '220', order_line: ref('Rice'), qty_in_packs: '10', price_per_pack: '22' }),
      L({ description: 'Beans 10kg', qty: '4', unit_price: '10', line_total: '40', order_line: ref('Beans'), qty_in_packs: '4', price_per_pack: '10' }),
      L({ description: 'Paper towels', qty: '1', unit_price: '6', line_total: '6', vat_rate: '20' }),
      L({ description: 'Delivery', line_total: '8', is_charge: true }),
    ], subtotal: '274', vat: '1.2', delivery_charge: '', total: '275.20',
  }))
  const read = await ok(owner.post('/api/ai/invoices/read', { po_id: po.id, files: [{ name: 'inv.png', data: PNG }] }))
  invoice = read.invoice
  assert.deepEqual(invoice.files, [{ n: 0, name: 'inv.png', media_type: 'image/png', bytes: Buffer.from(PNG, 'base64').length }], 'no address, no key')
  const lineId = n => po.lines.find(l => l.item_name === n).id
  const d = await ok(owner.post(`/api/purchasing/pos/${po.id}/receive`, {
    invoice_id: invoice.id, check: CHECK,
    lines: [{ id: lineId('Rice'), received_qty: 8, invoice_idx: 0 }, { id: lineId('Beans'), received_qty: 4, invoice_idx: 1 }],
  }))
  const [c] = d.invoice_checks
  assert.deepEqual(c.credits.map(x => [x.reason, x.name, x.qty, x.net]), [
    ['short', 'Rice', 2, 44], ['overcharged', 'Rice', 8, 16], ['not_ordered', 'Paper towels', 1, 6], ['charge', 'Delivery charge', 1, 3]])
  assert.deepEqual([c.credit_net, c.sums, c.agrees], [63, { lines: true, total: true }, false])

  const file = `/api/purchasing/invoices/${invoice.id}/files/0`
  const got = await owner.get(file)
  assert.deepEqual([got.status, got.headers['content-type'], got.headers['cache-control']], [200, 'image/png', 'private, no-store'])
  await failed(operator.get(file), 403)
  await failed(viewer.get(file), 403)
  await failed(other.get(file), 404)
  await failed(owner.get(`/api/purchasing/invoices/${invoice.id}/files/1`), 404)
  const [row] = await sql`SELECT files FROM purchase_invoices WHERE id = ${invoice.id}`
  assert.ok(row.files[0].key && !row.files[0].url)
  assert.equal((await owner.get('/uploads/' + row.files[0].key)).status, 404, 'not under the public folder')
  const seen = (await ok(operator.get('/api/purchasing/pos/' + po.id))).invoice_checks[0]
  assert.deepEqual([seen.credits.map(x => x.words), JSON.stringify(seen).includes('"net"')], [['Charged for 10, 8 came', 'On the invoice, and nothing was booked in for it. Did it come?'], false], 'without prices: only what didn\'t come')
})

test('the credit is asked for once, as shown; no stock moves; an overcharge credited comes off the average', async () => {
  const items = po2 => po2.invoice_checks[0].credits.filter(c => c.reason !== 'charge').map(c => ({ key: c.key, net: c.net }))
  const d = await poOf(po.id)
  const ask = body => owner.post(`/api/purchasing/pos/${po.id}/claims`, { invoice_id: invoice.id, ...body })
  await failed(ask({ items: [{ ...items(d)[0], net: 40 }] }), 409, 'changed_meanwhile')
  await failed(operator.post(`/api/purchasing/pos/${po.id}/claims`, { invoice_id: invoice.id, items: items(d) }), 403)
  await failed(other.post(`/api/purchasing/pos/${po.id}/claims`, { invoice_id: invoice.id, items: items(d) }), 404)
  const before = await hand(V, rice)
  claim = await ok(ask({ items: items(d) }))
  assert.deepEqual([claim.kind, claim.status, claim.credit_expected, claim.credit_vat, claim.invoice_number, claim.lines.length], ['claim', 'open', 66, 1.2, 'INV-7', 3])
  await failed(ask({ items: items(d) }), 409, 'changed_meanwhile')
  assert.equal((await poOf(po.id)).invoice_checks[0].credits.filter(c => c.asked).length, 3)
  assert.equal(await hand(V, rice), before, 'nothing left the shelf')
  const back = await ok(owner.get(`/api/purchasing/pos/${po.id}/returns`))
  assert.equal(back.lines.find(l => l.item_name === 'Rice').left, 8, 'all eight can still go back')
  await ok(owner.post(`/api/purchasing/pos/${po.id}/receive`, { lines: (await poOf(po.id)).lines.map(l => ({ id: l.id, received_qty: Number(l.received_qty), status: l.receive_status })), check: CHECK }), 'corrected with a request open')

  const perPack = async () => (await paid(V, rice)).find(m => m.kind === 'delivery').cost_per_base * 10000
  assert.ok(Math.abs(await perPack() - 22) < 1e-6, 'paid as invoiced')
  const html = (await owner.get(`/api/purchasing/returns/${claim.id}/file?format=html`)).body
  assert.match(html, /Credit request RT-/); assert.match(html, /For your invoice INV-7/); assert.doesNotMatch(html, /Returned/)
  assert.equal((await owner.get(`/api/purchasing/returns/${claim.id}/file`)).status, 200)
  await failed(operator.get(`/api/purchasing/returns/${claim.id}/file`), 403, 'prices')
  await ok(owner.post(`/api/purchasing/returns/${claim.id}/credit`, { credit_note_number: 'CN-1', credit_amount: 66 }))
  assert.ok(Math.abs(await perPack() - 20) < 1e-6, '£16 of it back on eight sacks')
  assert.equal(await hand(V, rice), before)
})

/** A delivery of rice (and more) with a reading put in as toInvoice() would write it, booked in as asked. lines: [{ item, quote, qty }]. */
async function booked({ order = [[rice, quoteRice, 10]], read, head = {}, receive, supplier = sup }) {
  const o = await ok(owner.post('/api/purchasing/orders', { venue_id: V }))
  await ok(owner.put(`/api/purchasing/orders/${o.id}/lines`, { lines: order.map(([i, q, qty]) => ({ item_id: i.id, qty, quote_id: q.id })) }))
  const p = await poOf((await ok(owner.post(`/api/purchasing/orders/${o.id}/submit`, { separate: true }))).purchase_orders[0].id)
  const id = i => p.lines.find(l => l.item_id === i.id).id
  const invoiceId = await reading(p.id, read(id), head, supplier)
  await ok(owner.post(`/api/purchasing/pos/${p.id}/receive`, { invoice_id: invoiceId, check: CHECK, ...receive(id) }), 'booked in')
  return { p, id, invoiceId, now: () => poOf(p.id), check: async () => (await poOf(p.id)).invoice_checks[0] }
}
const reading = async (poId, lines, head = {}, supplier = sup) => (await sql`INSERT INTO purchase_invoices ${sql({ tenant_id: ids.a, po_id: poId, venue_id: V, supplier_id: supplier.id, files: sql.json([]), prices_include_vat: false, invoice_number: null,
  ...head, lines: sql.json(lines.map((l, idx) => ({ idx, description: 'Line ' + idx, qty: null, unit_price: null, line_total: null, vat_rate: 0, is_charge: false, match: null, pack: null, qty_packs: null, qty_known: false, price_pack: null, ...l }))) })} RETURNING id`)[0].id
const onLine = (lineId, qty, price, more = {}) => ({ qty, unit_price: price, qty_packs: qty, qty_known: true, price_pack: price, match: { kind: 'line', line_id: lineId }, ...more })
const owes = c => c.credits.map(x => [x.reason, x.qty, x.net])
const claimAll = (p, c, keys = null) => ok(owner.post(`/api/purchasing/pos/${p.id}/claims`, { invoice_id: c.invoice_id, items: c.credits.filter(x => !x.asked && (!keys || keys.includes(x.reason))).map(x => ({ key: x.key, net: x.net })) }))

test('nothing is asked for that isn\'t known: packs not converted, VAT not taken off, no delivery charge agreed', async () => {
  const kilos = await booked({ order: [[rice, quoteRice, 2]], read: id => [onLine(id(rice), 20, 2, { qty_known: false, pack: { count: 1, qty: 1, unit: 'kg' } })], receive: id => ({ lines: [{ id: id(rice), received_qty: 2, invoice_idx: 0 }] }) })
  assert.deepEqual(owes(await kilos.check()), [], '20 bags of a kilo are two sacks of ten')
  const packed = await booked({ order: [[rice, quoteRice, 5]], read: id => [onLine(id(rice), 5, 20, { qty_known: false, pack: { count: 1, qty: 10, unit: 'kg' } })], receive: id => ({ lines: [{ id: id(rice), received_qty: 3, invoice_idx: 0 }] }) })
  assert.deepEqual(owes(await packed.check()), [['short', 2, 40]], 'the pack printed is the pack ordered')
  const vat = await booked({ read: id => [onLine(id(rice), 10, 24, { vat_rate: null }), { is_charge: true, description: 'Delivery', line_total: 5, vat_rate: 20 }], head: { prices_include_vat: true, delivery_charge: 6 }, receive: id => ({ lines: [{ id: id(rice), received_qty: 8, invoice_idx: 0 }] }) })
  const c = await vat.check()
  assert.deepEqual([owes(c), c.charges], [[], 5])
  const free = await ok(owner.post('/api/suppliers', { name: 'No charge set', send_method: 'print' }))
  const q = (await ok(owner.post(`/api/inventory/items/${rice.id}/quotes`, { supplier_id: free.id, pack_name: 'Sack', pack_qty: 10, pack_unit: 'kg', price: 20 }))).quotes.find(x => x.supplier_id === free.id)
  const d = await booked({ supplier: free, order: [[rice, q, 1]], read: id => [onLine(id(rice), 1, 20)], head: { delivery_charge: 8 }, receive: id => ({ lines: [{ id: id(rice), received_qty: 1, invoice_idx: 0 }] }) })
  assert.deepEqual(owes(await d.check()), [])
  await ok(owner.patch('/api/inventory/quotes/' + q.id, { is_active: false }))
})

test('one product over several lines of the invoice; one the person moved to another item counts there', async () => {
  const two = id => [onLine(id(rice), 5, 20), onLine(id(rice), 5, 25)]
  for (const first of [0, 1]) {
    const b = await booked({ read: two, receive: id => ({ lines: [{ id: id(rice), received_qty: 10, invoice_idx: first, invoice_idxs: [0, 1] }] }) })
    assert.deepEqual(owes(await b.check()), [['overcharged', 10, 25]], 'whichever is first')
    assert.equal((await b.now()).lines[0].invoice_price, 22.5)
  }
  const moved = await booked({ order: [[rice, quoteRice, 10], [beans, quoteBeans, 5]], read: id => [onLine(id(rice), 10, 20), onLine(id(rice), 5, 10)],
    receive: id => ({ lines: [{ id: id(rice), received_qty: 10, invoice_idx: 0 }, { id: id(beans), received_qty: 5, invoice_idx: 1, status: 'substituted' }] }) })
  assert.deepEqual(owes(await moved.check()), [])
})

test('goods sent back and charged too much are credited once, whichever was asked for first', async () => {
  const make = () => booked({ read: id => [onLine(id(rice), 10, 22)], receive: id => ({ lines: [{ id: id(rice), received_qty: 10, invoice_idx: 0 }] }) })
  const back = (b, qty) => ok(owner.post(`/api/purchasing/pos/${b.p.id}/returns`, { lines: [{ po_line_id: b.id(rice), qty, reason: 'damaged' }] }))
  const a = await make()
  assert.equal((await back(a, 4)).credit_expected, 88)
  assert.deepEqual(owes(await a.check()), [['overcharged', 6, 12]])
  const b = await make()
  await claimAll(b.p, await b.check())
  assert.equal((await back(b, 4)).credit_expected, 80, 'the £2 a sack is asked for already')
})

test('a delivery corrected after asking says the request is wrong, and can\'t empty it', async () => {
  const b = await booked({ read: id => [onLine(id(rice), 10, 20)], receive: id => ({ lines: [{ id: id(rice), received_qty: 8, invoice_idx: 0 }] }) })
  const made = await claimAll(b.p, await b.check())
  const again = async n => { await ok(owner.post(`/api/purchasing/pos/${b.p.id}/receive`, { lines: [{ id: b.id(rice), received_qty: n }], check: CHECK })); return b.check() }
  let c = await again(10)
  assert.deepEqual([c.wrong.map(w => [w.label, w.asked, w.now]), c.agrees], [[[made.label, 40, 0]], false])
  c = await again(7)
  assert.deepEqual([c.wrong.map(w => [w.asked, w.now]), c.credits[0].asked.net], [[[40, 60]], 40])
  await ok(owner.post(`/api/purchasing/returns/${made.id}/cancel`, {}))
  assert.deepEqual(owes(await b.check()), [['short', 3, 60]])
  assert.equal((await b.check()).credits[0].asked, null)
  // A line that wasn't ordered, asked about, can't be taken off under the request.
  const extra = await booked({ order: [[rice, quoteRice, 1]], read: id => [onLine(id(rice), 1, 20), { qty: 6, unit_price: 10, qty_packs: 6, qty_known: true, price_pack: 10, match: { kind: 'quote', quote_id: quoteBeans.id } }],
    receive: id => ({ lines: [{ id: id(rice), received_qty: 1, invoice_idx: 0 }], add: [{ item_id: beans.id, quote_id: quoteBeans.id, received_qty: 4, invoice_idx: 1 }] }) })
  await claimAll(extra.p, await extra.check())
  const line = (await extra.now()).lines.find(l => l.item_id === beans.id).id
  await failed(owner.post(`/api/purchasing/pos/${extra.p.id}/receive`, { lines: [{ id: line, received_qty: 0 }], check: CHECK }), 422, 'returned')
})

test('an invoice read again asks for nothing twice, and a line asked about is known by what it is', async () => {
  const lines = (id, names) => [onLine(id(rice), 1, 20), ...names.map(([description, net]) => ({ description, qty: 1, line_total: net }))]
  const b = await booked({ order: [[rice, quoteRice, 1]], read: id => lines(id, [['Towels', 6], ['Soap', 9]]), receive: id => ({ lines: [{ id: id(rice), received_qty: 1, invoice_idx: 0 }] }) })
  const c = await b.check()
  assert.ok(c.credits.every(x => x.maybe) && c.credit_net === 0, 'only asked about')
  await ok(owner.post(`/api/purchasing/pos/${b.p.id}/claims`, { invoice_id: c.invoice_id, items: [{ key: c.credits[0].key, net: 6 }] }))
  const second = await reading(b.p.id, lines(b.id, [['Soap', 9], ['Towels', 6]]))
  await ok(owner.post(`/api/purchasing/pos/${b.p.id}/receive`, { invoice_id: second, lines: [{ id: b.id(rice), received_qty: 1, invoice_idx: 0 }], check: CHECK }))
  assert.deepEqual((await b.check()).credits.map(x => [x.name, !!x.asked]), [['Soap', false], ['Towels', true]])
})

test('readings nobody used go with their files; a file from before is moved in; the rest stay', async () => {
  const put = async (row, file) => (await sql`INSERT INTO purchase_invoices ${sql({ tenant_id: ids.a, po_id: po.id, venue_id: V, supplier_id: sup.id, lines: sql.json([]), files: sql.json([file]), ...row })} RETURNING id`)[0].id
  const old = await ok((claude.script.push(reply({ supplier_name: '', invoice_number: 'OLD', invoice_date: '', prices_include_vat: false, notes: '', lines: [L({ description: 'Rice', qty: '1', unit_price: '1' })], subtotal: '', vat: '', delivery_charge: '', total: '' })),
    owner.post('/api/ai/invoices/read', { po_id: po.id, files: [{ name: 'old.png', data: PNG }] })))
  const [{ files: [{ key }] }] = await sql`UPDATE purchase_invoices SET read_at = now() - make_interval(days => ${KEEP_DAYS + 1}) WHERE id = ${old.invoice.id} RETURNING files`
  assert.ok(await sizeOf(key) > 0)
  const dir = path.join(env.UPLOAD_DIR, ids.a, 'invoices'); await fsp.mkdir(dir, { recursive: true })
  const name = 'before-411.png'; await fsp.writeFile(path.join(dir, name), Buffer.from(PNG, 'base64'))
  const was = await put({ applied_at: new Date() }, { name, url: `/uploads/${ids.a}/invoices/${name}`, media_type: 'image/png', bytes: 70 })
  const r = await sweepInvoiceFiles(null, { tenantId: ids.a })
  assert.deepEqual([r.removed, r.moved], [1, 1])
  assert.equal(await sizeOf(key), null)
  assert.equal((await sql`SELECT 1 FROM purchase_invoices WHERE id = ${old.invoice.id}`).length, 0)
  const [moved] = await sql`SELECT files FROM purchase_invoices WHERE id = ${was}`
  assert.ok(moved.files[0].key && !moved.files[0].url)
  await assert.rejects(fsp.access(path.join(dir, name)), 'the public copy is gone')
  assert.equal((await owner.get(`/api/purchasing/invoices/${was}/files/0`)).status, 200)
  assert.equal((await owner.get(`/api/purchasing/invoices/${invoice.id}/files/0`)).status, 200, 'one that was used stays')
  assert.deepEqual(Object.values(await sweepInvoiceFiles(null, { tenantId: ids.a })), [0, 0, 0])
})

test('who may book in without an order, by venue and by supplier; a price added later is what was paid', async () => {
  const deliver = (who, venue, supplier, line = { item_id: rice.id, quote_id: quoteRice.id, received_qty: 1 }) => who.post(`/api/purchasing/venues/${venue}/deliveries`, { supplier_id: supplier.id, lines: [line], check: CHECK })
  const bare = { item_id: beans.id, received_qty: 2, pack: { count: 1, qty: 5, unit: 'kg' } }
  await failed(deliver(owner, V2, sup), 403)
  const s = await ok(owner.put('/api/purchasing/settings', { receive_without_order: 'off', no_order_rules: [{ venue_id: V2, who: 'anyone' }, { supplier_id: dear.id, who: 'approvers' }] }))
  assert.deepEqual(s.no_order_rules.map(r => [r.name, r.who]), [['Hull', 'anyone'], ['Cash and Carry', 'approvers']])
  await failed(owner.put('/api/purchasing/settings', { receive_without_order: 'off', no_order_rules: [{ venue_id: ids.b, who: 'anyone' }] }), 404)
  await failed(deliver(owner, V, sup), 403)
  await failed(deliver(buyer, V, dear, bare), 403)
  assert.equal((await ok(buyer.get(`/api/purchasing/venues/${V2}/suppliers?all=1`))).find(x => x.id === dear.id).no_order, false)
  await ok(deliver(buyer, V2, sup))
  // Nobody knows what it cost: no price, never £0 in the average.
  const d = await ok(deliver(owner, V2, dear, bare))
  assert.equal(d.lines[0].price_missing, true)
  assert.equal((await paid(V2, beans)).find(m => m.kind === 'delivery').cost_per_base, null)
  assert.deepEqual((await ok(owner.get(`/api/purchasing/venues/${V2}/to-price`))).map(x => [x.supplier_name, x.items]), [['Cash and Carry', 1]])
  assert.deepEqual(await ok(operator.get(`/api/purchasing/venues/${V2}/to-price`)), [])
  const price = { lines: [{ id: d.lines[0].id, price: 6 }] }
  await failed(operator.put(`/api/purchasing/pos/${d.id}/prices`, price), 403)
  await failed(other.put(`/api/purchasing/pos/${d.id}/prices`, price), 404)
  await ok(owner.put(`/api/purchasing/pos/${d.id}/prices`, price))
  await failed(owner.put(`/api/purchasing/pos/${d.id}/prices`, price), 409, 'changed_meanwhile')
  assert.equal((await paid(V2, beans)).find(m => m.kind === 'delivery').cost_per_base, 6 / 5000)
  assert.equal((await poOf(d.id)).subtotal, 12)
  // A delivery note without prices read afterwards leaves the price that was added.
  const [{ id: note }] = await sql`INSERT INTO purchase_invoices ${sql({ tenant_id: ids.a, po_id: d.id, venue_id: V2, supplier_id: dear.id, files: sql.json([]), lines: sql.json([{ idx: 0, description: 'Beans', qty: 2, qty_packs: 2, qty_known: true, price_pack: null, is_charge: false, match: { kind: 'line', line_id: d.lines[0].id } }]) })} RETURNING id`
  const after = await ok(owner.post(`/api/purchasing/pos/${d.id}/receive`, { invoice_id: note, lines: [{ id: d.lines[0].id, received_qty: 2, invoice_idx: 0, invoice_price: null }], check: CHECK }))
  assert.deepEqual([after.lines[0].invoice_price, after.lines[0].price_missing, after.subtotal], [6, false, 12])
  // Sent back before anybody knew its price: it isn't emailed asking for nothing, and is worth its price once there is one.
  const e = await ok(deliver(owner, V2, dear, bare))
  const gone = await ok(owner.post(`/api/purchasing/pos/${e.id}/returns`, { lines: [{ po_line_id: e.lines[0].id, qty: 1, reason: 'damaged' }] }))
  await ok(owner.patch('/api/suppliers/' + dear.id, { email: 'cc@carry.example' }))
  await failed(owner.post(`/api/purchasing/returns/${gone.id}/send`), 422, 'price_missing')
  await ok(owner.put(`/api/purchasing/pos/${e.id}/prices`, { lines: [{ id: e.lines[0].id, price: 6, vat_rate: 20 }] }))
  const worth = await ok(owner.get('/api/purchasing/returns/' + gone.id))
  assert.deepEqual([worth.credit_expected, worth.credit_vat], [6, 1.2])
  // Settings saved without the rules leave them alone.
  assert.equal((await ok(owner.put('/api/purchasing/settings', { receive_without_order: 'off' }))).no_order_rules.length, 2)
})

test('Pepper books in a delivery without an order, where the person may', async () => {
  await assert.rejects(pepper(A.owner, 'book_in_without_order', { supplier: 'Fresh Fields', venue: 'Ware', lines: [{ item: 'Rice', received: 1 }] }), /without an order/)
  await assert.rejects(pepper(A.owner, 'book_in_without_order', { supplier: 'Cash and Carry', venue: 'Hull', lines: [{ item: 'Rice', received: 1 }] }), /how did it come packed/)
  const { card, out } = await pepper(A.owner, 'book_in_without_order', { supplier: 'Fresh Fields', venue: 'Hull', supplier_ref: 'DN-4', lines: [{ item: 'RC-10', received: 3, price: 19 }, { item: 'Beans', received: 1 }] })
  assert.ok(card.lines.some(l => /^Rice: 3 x Sack.*£19\.00 each before VAT$/.test(l)), card.lines.join('\n'))
  const [p] = await ok(owner.get(`/api/purchasing/pos?venue_id=${V2}&q=DN-4`))
  const d = await poOf(p.id)
  assert.deepEqual([d.no_order, d.lines.map(l => [l.item_name, Number(l.received_qty), l.invoice_price]).sort()], [true, [['Beans', 1, null], ['Rice', 3, 19]]])
  assert.match(out.message, /Booked in/)
})

let ret
test('a return\'s email that couldn\'t leave is tried again, once; one that may have gone never is', async () => {
  const d = await poOf(po.id)
  ret = await ok(owner.post(`/api/purchasing/pos/${po.id}/returns`, { lines: [{ po_line_id: d.lines.find(l => l.item_name === 'Beans').id, qty: 1, reason: 'damaged' }] }))
  const now = async () => ok(owner.get('/api/purchasing/returns/' + ret.id))
  const due = () => sql`UPDATE purchase_returns SET send_next_at = now() - interval '1 second' WHERE id = ${ret.id}`
  mail = 'unreachable'
  const e = await failed(owner.post(`/api/purchasing/returns/${ret.id}/send`), 422, 'email_failed')
  assert.match(e.error, /tried again by itself in 5 minutes/)
  assert.ok((await now()).send_next_at)
  assert.deepEqual(await sweepReturnEmails(null, { tenantId: ids.a }), { sent: 0, failed: 0, unsure: 0 }, 'not yet')
  await due(); assert.equal((await sweepReturnEmails(null, { tenantId: ids.a })).failed, 1)
  assert.equal((await sql`SELECT send_tries FROM purchase_returns WHERE id = ${ret.id}`)[0].send_tries, 2)
  mail = 'ok'; mails.length = 0
  await due()
  const both = await Promise.all([sweepReturnEmails(null, { tenantId: ids.a }), sweepReturnEmails(null, { tenantId: ids.a })])
  assert.deepEqual([both[0].sent + both[1].sent, mails.length], [1, 1], 'two sweeps at once send it once')
  const sent = await now()
  assert.deepEqual([sent.status, sent.sent_via, sent.send_error, sent.send_next_at], ['sent', 'email', null, null])
  // Refused by the provider: waits for a person. Cut off half way: nobody can tell, so never again by itself.
  mail = 'refused'; await failed(owner.post(`/api/purchasing/returns/${ret.id}/send`), 422); assert.equal((await now()).send_next_at, null)
  mail = 'cut'; assert.match((await failed(owner.post(`/api/purchasing/returns/${ret.id}/send`), 422)).error, /can't tell whether this email went/); assert.equal((await now()).send_next_at, null)
  // Left at sending when the process died.
  await sql`UPDATE purchase_returns SET send_started_at = now() - interval '1 minute' WHERE id = ${ret.id}`
  mail = 'ok'; await failed(owner.post(`/api/purchasing/returns/${ret.id}/send`), 409, 'email_sending')
  await failed(owner.post(`/api/purchasing/returns/${ret.id}/cancel`, {}), 409, 'email_sending')
  await failed(owner.post(`/api/purchasing/returns/${ret.id}/refuse`, { note: 'no' }), 409, 'email_sending')
  await sql`UPDATE purchase_returns SET send_started_at = now() - interval '20 minutes' WHERE id = ${ret.id}`
  mails.length = 0; assert.equal((await sweepReturnEmails(null, { tenantId: ids.a })).unsure, 1); assert.equal(mails.length, 0)
})

test('a supplier\'s credits are chased in one email, after its own days', async () => {
  await sql`UPDATE purchase_returns SET returned_at = now() - interval '5 days' WHERE id = ${ret.id}`
  const overdue = async () => (await ok(owner.get(`/api/purchasing/returns?venue_id=${V}&overdue=1`))).returns.map(r => r.id)
  assert.deepEqual(await overdue(), [])
  await ok(owner.patch('/api/suppliers/' + sup.id, { credit_days: 4 }))
  assert.deepEqual(await overdue(), [ret.id])
  assert.equal((await ok(owner.get('/api/purchasing/returns/' + ret.id))).overdue, true)
  const chase = (who, list = [ret.id]) => who.post(`/api/purchasing/suppliers/${sup.id}/chase-credits`, { venue_id: V, return_ids: list })
  await failed(chase(buyer), 403); await failed(chase(other), 404)
  await failed(chase(owner, [ret.id, claim.id]), 409, 'changed_meanwhile')
  mails.length = 0; mail = 'refused'
  await failed(chase(owner), 422); assert.equal((await ok(owner.get('/api/purchasing/returns/' + ret.id))).chased_at, null, 'not asked, so not said to be')
  mail = 'ok'
  assert.deepEqual(await ok(chase(owner)), { count: 1, to: 'accounts@fields.example' })
  assert.match(mails[0].content.at(-1).value, new RegExp(ret.label))
  await failed(chase(owner), 409, 'changed_meanwhile')
  assert.equal(mails.length, 1)
})

test('their credit note is read, checked against the return, and kept with it', async () => {
  const note = { supplier_name: 'Fresh Fields', credit_note_number: 'CN-88', credit_note_date: '01/12/2026', is_credit_note: true, references: [ret.label], lines: [], subtotal: '', vat: '0.00', total: '-9.50', notes: '' }
  const read = who => who.post('/api/ai/credit-notes/read', { return_id: ret.id, files: [{ name: 'cn.png', data: PNG }] })
  await failed(buyer.post('/api/ai/credit-notes/read', { return_id: ret.id, files: [{ data: PNG }] }), 403)
  await failed(read(other), 404)
  claude.script.push(reply(note))
  const r = await ok(read(owner))
  assert.deepEqual([r.credit_note_number, r.credit_note_date, r.credit_amount, r.matches, r.warnings], ['CN-88', '2026-12-01', 9.5, true, []])
  claude.script.push(reply({ ...note, supplier_name: 'Bread Co', references: ['RT-00999'], vat: '' }))
  const w = await ok(read(owner))
  assert.match(w.warnings.join(' '), /from Bread Co, not Fresh Fields.*RT-00999.*Take the VAT off/)
  await failed(owner.post(`/api/purchasing/returns/${claim.id}/credit`, { credit_note_number: 'X', reading_id: r.reading_id }), 404)
  const done = await ok(owner.post(`/api/purchasing/returns/${ret.id}/credit`, { credit_note_number: r.credit_note_number, credit_note_date: r.credit_note_date, credit_amount: r.credit_amount, reading_id: r.reading_id }))
  assert.deepEqual([done.status, done.credit_amount], ['credited', 9.5])
  assert.equal((await poOf(po.id)).invoices.length, 2, 'a credit note is no invoice of the order (one was made by hand above)')
})
