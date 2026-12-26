// Quick order layouts, mistyped codes, and baskets by name or from a saved
// email or page (inventory.quick-order-layouts, inventory.basket-more,
// 26 Dec 2026). Checked here:
//   - a supplier's layout is checked, saved whole, put back to the usual one,
//     and used by the order's file; everyone else keeps the usual file; the
//     sample to see it on is the latest order of theirs, else their products;
//   - the catalogue offers what a mistyped code may have been only when asked
//     (near=1), and never as a match;
//   - a basket line by its product's name is filled in only when one price has
//     exactly that name; the rest are asked about, picked and then applied,
//     and an apply whose stamp is out of date changes nothing;
//   - a saved email and page, and what isn't one;
//   - Pepper's card says what was matched by name and what it left out.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp, getApp, sql } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { addDays, nowAt } from '../../shared/procurement.js'
import { basketFromFile, htmlTables } from '../src/services/basketFile.js'
import { makeContext } from '../src/ai/context.js'
import { audienceTools, parseInput } from '../src/ai/tools/index.js'

let ids, owner, operator, viewer, otherOwner, V, brakes, other, thigh, belly, rice, thighQ, bellyQ, rice5, rice10, list
const day = n => addDays(nowAt('Europe/London').date, n)
const b64 = t => Buffer.from(t, 'utf8').toString('base64')
const failed = async (p, status) => { const r = await p; assert.equal(r.status, status, r.body); return r.json }
const item = name => ok(owner.post('/api/inventory/items', { name, base_unit: 'g' }), name)
const priceOf = async (it, supplier_code, more = {}) => {
  const body = { supplier_id: brakes.id, supplier_code, pack_name: 'Case', pack_count: 1, pack_qty: 5, pack_unit: 'kg', price: 10, ...more }
  return (await ok(owner.post(`/api/inventory/items/${it.id}/quotes`, body), it.name)).quotes.find(q => (q.supplier_code ?? null) === (supplier_code ?? null) && Number(q.pack_qty) === body.pack_qty)
}
const reconcile = (o, body, who = owner) => who.post(`/api/purchasing/orders/${o.id}/reconcile`, { supplier_id: brakes.id, ...body })
const LAYOUT = { as: 'file', separator: 'semicolon', heading: true, columns: [{ key: 'qty', title: 'Quantity' }, { key: 'code' }] }

async function draft(lines = []) {
  for (const d of await ok(owner.get(`/api/purchasing/orders?venue_id=${V}&status=draft`))) if (d.list_id === list.id) await ok(owner.delete('/api/purchasing/orders/' + d.id))
  const o = await ok(owner.post('/api/purchasing/orders', { venue_id: V, list_id: list.id }))
  if (lines.length) await ok(owner.put(`/api/purchasing/orders/${o.id}/lines`, { lines: lines.map(([it, qty, q]) => ({ item_id: it.id, qty, quote_id: q.id })) }))
  return o
}

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  V = filled.ids.venue
  owner = as(A.owner, ids.a); operator = as(A.operator, ids.a); viewer = as(A.viewer, ids.a); otherOwner = as(B.owner, ids.b)
  brakes = await ok(owner.post('/api/suppliers', { name: 'Layout Foods', send_method: 'print', lead_days: 1, delivery_days: [] }))
  other = await ok(owner.post('/api/suppliers', { name: 'Plain Foods', send_method: 'print', lead_days: 1, delivery_days: [] }))
  thigh = await item('Zed thigh'); belly = await item('Zed belly'); rice = await item('Zed rice')
  thighQ = await priceOf(thigh, 'ZMEA161'); bellyQ = await priceOf(belly, null, { product_name: 'Belly rind on' })
  rice5 = await priceOf(rice, 'ZR5'); rice10 = await priceOf(rice, 'ZR10', { pack_qty: 10 })
  list = await ok(owner.post('/api/purchasing/lists', { name: 'Layouts', venue_ids: [V], item_ids: [thigh.id, belly.id, rice.id] }))
})
after(closeApp)

test('a supplier\'s own quick order layout: checked, saved, used by the order\'s file, put back', async () => {
  assert.equal(brakes.quick_order, null, 'the usual one until someone changes it')
  const sample = await ok(owner.get(`/api/suppliers/${brakes.id}/quick-order-sample`))
  assert.equal(sample.order, null)
  assert.deepEqual(sample.lines.map(l => l.code + ':' + l.qty).sort(), ['ZMEA161:1', 'ZR10:1', 'ZR5:1'])
  for (const bad of [{ columns: [{ key: 'code' }, { key: 'name' }] }, { separator: 'pipe' }, { more: 1 }]) {
    const r = await owner.patch('/api/suppliers/' + brakes.id, { quick_order: { ...LAYOUT, ...bad } })
    assert.ok([400, 422].includes(r.status), r.body)
  }
  await failed(viewer.patch('/api/suppliers/' + brakes.id, { quick_order: LAYOUT }), 403)
  await failed(otherOwner.get(`/api/suppliers/${brakes.id}/quick-order-sample`), 404)
  assert.deepEqual((await ok(owner.patch('/api/suppliers/' + brakes.id, { quick_order: LAYOUT }))).quick_order, LAYOUT)
  assert.deepEqual((await ok(owner.patch('/api/suppliers/' + brakes.id, { notes: 'x' }))).quick_order, LAYOUT, 'another change leaves it')

  const o = await draft([[thigh, 3, thighQ], [belly, 1, bellyQ]])
  const full = await ok(owner.get('/api/purchasing/orders/' + o.id))
  assert.deepEqual(full.suppliers[brakes.id].quick_order, LAYOUT, 'the order form has it')
  const placed = await ok(owner.post(`/api/purchasing/orders/${o.id}/submit`, { suppliers: { [brakes.id]: { delivery_date: day(9) } } }))
  const po = placed.pos?.[0] ?? (await ok(owner.get('/api/purchasing/pos?venue_id=' + V))).find(p => p.supplier_id === brakes.id)
  assert.deepEqual((await ok(owner.get('/api/purchasing/pos/' + po.id))).quick_order, LAYOUT)
  const file = async () => (await owner.get(`/api/purchasing/pos/${po.id}/file?format=csv`)).body
  assert.equal(await file(), 'Quantity;code\r\n3;ZMEA161\r\n')
  const on = await ok(owner.get(`/api/suppliers/${brakes.id}/quick-order-sample`))
  assert.equal(on.order.number, po.number)
  assert.ok(!JSON.stringify(on).includes('price'), 'no prices')
  assert.equal((await ok(owner.patch('/api/suppliers/' + brakes.id, { quick_order: null }))).quick_order, null)
  assert.match(await file(), /^code,name,qty\r\nZMEA161,/)
})

test('a code a slip away is offered only when asked for', async () => {
  const find = (q, who = owner) => ok(who.get(`/api/purchasing/venues/${V}/catalog?${new URLSearchParams(q)}`))
  assert.deepEqual(await find({ search: 'ZMEA116' }), [])
  const near = await find({ search: 'ZMEA116', near: '1' })
  assert.deepEqual(near.map(i => [i.id, i.near_quote_id, i.matched_quote_id ?? null]), [[thigh.id, thighQ.id, null]])
  assert.deepEqual(await find({ search: 'ZMEA116', near: '1', supplier_id: other.id }), [], 'another supplier\'s')
  assert.deepEqual(await find({ search: '', near: '1' }), [])
  assert.equal(near[0].quotes.some(q => 'price' in q), true)
  await sql`UPDATE inv_quotes SET is_active = false WHERE id = ${thighQ.id}`
  assert.deepEqual(await find({ search: 'ZMEA116', near: '1' }), [])
  await sql`UPDATE inv_quotes SET is_active = true WHERE id = ${thighQ.id}`
})

test('a basket by name: one exact name is filled in, the rest are asked about, picked and applied', async () => {
  const o = await draft([[rice, 2, rice10]])
  const text = 'Product,Qty\nBelly rind on,4\nZed rice,1\nZed thighs large,2'
  const look = await ok(reconcile(o, { text, dry_run: true }))
  assert.deepEqual(look.added.map(a => [a.quote_id, a.qty, a.by]), [[bellyQ.id, 4, 'name']])
  assert.deepEqual(look.unknown.map(u => u.near.map(n => n.quote_id).sort()), [[rice5.id, rice10.id].sort(), [thighQ.id]])
  assert.deepEqual(look.removed, [])
  assert.deepEqual(look.kept.map(k => k.item_id), [rice.id])
  const picks = [{ key: look.unknown[0].key, quote_id: rice5.id }]
  const again = await ok(reconcile(o, { text, picks, dry_run: true }))
  assert.deepEqual(again.changed.map(c => [c.quote_id, c.from_qty, c.qty, c.by]), [[rice5.id, 2, 1, 'pick']])

  // Somebody else changes the order between the look and the change.
  await ok(owner.put(`/api/purchasing/orders/${o.id}/lines`, { lines: [{ item_id: rice.id, qty: 9, quote_id: rice10.id }] }))
  assert.equal((await failed(reconcile(o, { text, picks, stamp: again.stamp }), 409)).code, 'changed_meanwhile')
  assert.equal((await ok(owner.get('/api/purchasing/orders/' + o.id))).items.find(i => i.item_id === rice.id).qty, 9, 'nothing written')
  const now = await ok(reconcile(o, { text, picks, dry_run: true }))
  const done = await ok(reconcile(o, { text, picks, stamp: now.stamp }, operator))
  const line = it => done.order.items.find(i => i.item_id === it.id)
  assert.deepEqual([line(rice).qty, line(rice).quote.id, line(belly).qty, line(thigh).qty], [1, rice5.id, 4, 0])

  // A price of another supplier's, or of another group, is no pick.
  const cross = await ok(reconcile(o, { text: 'NOPE:1', picks: [{ key: 'code:nope', quote_id: ids.a }], dry_run: true }))
  assert.equal(cross.unknown.length, 1)
  assert.ok([400, 422].includes((await reconcile(o, { rows: [{ qty: 1 }], dry_run: true })).status), 'neither a code nor a name')
})

const TABLE = `<table><tr><td><table><tr><th>Product&nbsp;code</th><th>Description</th><th colspan="2">Amount</th><th>Qty</th></tr>
<tr><td>ZMEA161</td><td>Zed <b>thigh</b><br>5kg</td><td>&pound;</td><td>12</td><td>3</td></tr>
<tr><td></td><td>Belly rind on</td><td>&pound;</td><td>9</td><td>2</td></tr></table></td></tr></table>
<table><tr><td>Order number</td><td>12345</td></tr></table>`
const mail = (body, headers) => `From: Orders <orders@layout.example>\r\nSubject: Your order\r\nMIME-Version: 1.0\r\nContent-Type: multipart/alternative;\r\n boundary="b1"\r\n\r\n--b1\r\nContent-Type: text/plain\r\n\r\nSee below\r\n--b1\r\n${headers}\r\n\r\n${body}\r\n--b1--\r\n`

test('a saved order email and a saved page are read by their tables', async () => {
  const want = [['ZMEA161', 3], [undefined, 2]]
  const got = r => r.rows.map(x => [x.code, x.qty])
  assert.deepEqual(got(basketFromFile(b64(`<!doctype html><html><style>td{}</style><!-- <table> -->${TABLE}</html>`))), want)
  const qp = TABLE.replace(/=/g, '=3D').replace(/(.{60})/g, '$1=\r\n')
  assert.deepEqual(got(basketFromFile(b64(mail(qp, 'Content-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable')))), want)
  assert.deepEqual(got(basketFromFile(b64(mail(b64(TABLE), 'Content-Type: text/html\r\nContent-Transfer-Encoding: base64')))), want)
  const csv = mail(b64('Code,Qty\nZR5,7'), 'Content-Type: application/octet-stream; name="order.csv"\r\nContent-Transfer-Encoding: base64')
  assert.deepEqual(got(basketFromFile(b64(csv))), [['ZR5', 7]])
  assert.match(basketFromFile(b64('<html><table><tr><td>Order number</td><td>12345</td></tr></table></html>')).error, /copy the rows/)
  assert.match(basketFromFile(b64(mail('Hello', 'Content-Type: text/html'))).error, /copy the rows/)
  assert.deepEqual(got(basketFromFile(b64(`<p>${TABLE}${TABLE}`))), want, 'the same list twice is one')
  assert.equal(basketFromFile(b64(`<p>${TABLE}${TABLE.replace('ZMEA161', 'ZR5')}`)).tables, 2)
  assert.deepEqual(got(basketFromFile(b64('<p>\u0130stanbul</p>' + TABLE))), want, 'a letter that has two when small')

  const o = await draft()
  const look = await ok(reconcile(o, { file: b64(mail(TABLE, 'Content-Type: text/html')), dry_run: true }))
  assert.deepEqual(look.added.map(a => [a.quote_id, a.qty, a.by ?? null]), [[thighQ.id, 3, null], [bellyQ.id, 2, 'name']])
  await failed(reconcile(o, { file: b64('<table><tr><td>hello</td></tr></table>'), dry_run: true }), 422)
})

test('a hostile page or email is read in one pass, or refused', () => {
  const t0 = Date.now()
  for (const [bit, n] of [['<!--', 500_000], ['<table>', 300_000], ['<script', 300_000], ['<td colspan=20>', 5_000], ['&#', 900_000], ['< ', 900_000]]) htmlTables(bit.repeat(n))
  assert.throws(() => htmlTables('<table>' + '<td colspan=20>'.repeat(100_000)), /too big/)
  basketFromFile(b64('From: a\nContent-Type: multipart/mixed; boundary=x\n\n' + '--x\n'.repeat(400_000)))
  basketFromFile(b64('From: a\nContent-Type: text/html\nContent-Transfer-Encoding: quoted-printable\n\n' + '= '.repeat(900_000)))
  assert.ok(Date.now() - t0 < 5000, 'took ' + (Date.now() - t0) + ' ms')
  assert.equal(htmlTables('<table><tr><td>&#xD800;&#99999999;&#65;')[0][0][0].endsWith('A'), true)
})

test('Pepper\'s card says what was matched by name and what may be meant', async () => {
  await draft()
  const app = await getApp()
  const tool = audienceTools('staff').find(t => t.name === 'import_supplier_basket')
  const quiet = { info() {}, warn() {}, error() {}, debug() {} }
  const ctx = makeContext({ app, channel: 'staff_mcp', tenantId: ids.a, log: quiet, auth: { authorization: 'Bearer test:' + A.owner },
    principal: { sub: A.owner, email: 'o@test.local' }, actor: 'o@test.local' })
  const input = parseInput(tool, { venue_id: V, list: 'Layouts', supplier: 'Layout Foods', rows: [{ name: 'Belly rind on', quantity: 2 }, { code: 'ZMEA116', quantity: 1 }] })
  const card = await tool.describe(ctx, input)
  assert.ok(card.lines.some(l => /Belly|belly/.test(l) && /matched by name/.test(l)), card.lines.join('\n'))
  assert.match(card.warnings.join('\n'), /ZMEA116.*may be ZMEA161 Zed thigh/)
  const done = await tool.run(ctx, parseInput(tool, { ...input, ...card.pin }))
  assert.equal(done.added, 1)
  assert.match(JSON.stringify(done.not_found), /ZMEA161/)
})
