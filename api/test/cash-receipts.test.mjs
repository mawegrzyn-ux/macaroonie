// Petty cash receipts told in full (migration 426), against a stand-in Claude:
// the lines under an expense (read, saved, changed, kept by a save that leaves
// them out), a split receipt's lines on the right part, reading a saved
// receipt's lines, a period's receipts and totals, the small picture for lists
// and the viewer's sums (components/cashRecon/receiptView.js).
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import sharp from 'sharp'
import { startFakeClaude } from './support/fake-claude.mjs'

const claude = await startFakeClaude()
const { as, ok, closeApp, getApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')
const { env } = await import('../src/config/env.js')
const { systemSql } = await import('../src/config/db.js')
const { sweepReceiptPictures } = await import('../src/services/receiptPictures.js')
const view = await import('../../admin/src/components/cashRecon/receiptView.js')

const reply = obj => () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(obj) }], usage: { input_tokens: 900, output_tokens: 200 } })
const DAY = '2026-11-03', NEXT = '2026-11-04', SENT = '2026-11-06'
const MILK = { what: 'Milk 2L', qty: 2, amount: 2.5 }, BLEACH = { what: 'Bleach', qty: null, amount: 3 }
let ids, owner, operator, viewer, V, V2, VB, other, food, cleaning, photo
const C = (v = V) => `/api/venues/${v}/cash-recon`
const add = (o = {}) => ok(operator.post(C() + '/expenses', { date: DAY, description: 'Milk', amount: 5.5, ...o }))
const row = async id => (await systemSql`SELECT * FROM cash_expenses WHERE id = ${id}`)[0]
const period = (from, to, who = operator, v = V) => who.get(`${C(v)}/receipts?from=${from}&to=${to}`)
const stored = url => existsSync(path.join(env.UPLOAD_DIR, url.replace(/^\/uploads\//, '')))

async function attach(id, buffer = photo, type = 'image/jpeg', name = 'r.jpg', also = '') {
  const b = 'xxBOUNDARYxx'
  const payload = Buffer.concat([
    Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`), buffer, Buffer.from(`\r\n--${b}--\r\n`)])
  const res = await (await getApp()).inject({ method: 'POST', url: `${C()}/expenses/${id}/receipt${also ? '?also=' + also : ''}`, payload,
    headers: { authorization: 'Bearer test:' + A.operator, 'x-tenant-id': ids.a, 'content-type': 'multipart/form-data; boundary=' + b } })
  assert.equal(res.statusCode, 200, res.body)
  return res.json()
}

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a); operator = as(A.operator, ids.a); viewer = as(A.viewer, ids.a); other = as(B.owner, ids.b)
  const venue = async (who, name) => (await ok(who.post('/api/venues', { name, slug: 'rc-' + name.toLowerCase(), timezone: 'Europe/London', currency: 'GBP' }))).id
  V = await venue(owner, 'Ware'); V2 = await venue(owner, 'Hove'); VB = await venue(other, 'Else')
  const cat = async name => (await ok(owner.post(`${C()}/config/expense-categories`, { name }))).id
  food = await cat('Food'); cleaning = await cat('Cleaning')
  photo = await sharp({ create: { width: 900, height: 3000, channels: 3, background: '#eee' } }).jpeg().toBuffer()
})
test.after(async () => { await claude.close(); await closeApp() })

test('items are kept as lines, and a save that leaves them out keeps them', async () => {
  const e = await add({ items: [{ what: ' Milk  2L ', qty: 2, amount: 2.5 }, { what: '', amount: 3 }, { what: '', qty: 4 }, { what: 'Voucher', amount: -1.005 }, { what: 'Eggs', amount: null }] })
  assert.deepEqual((await row(e.id)).items, [MILK, { what: 'Item', qty: null, amount: 3 }, { what: 'Voucher', qty: null, amount: -1 }, { what: 'Eggs', qty: null, amount: null }])

  const body = { description: 'Milk and eggs', amount: 5.5 }
  await ok(operator.put(`${C()}/expenses/${e.id}`, body))
  assert.equal((await row(e.id)).items.length, 4, 'the expense saved without them')
  const day = await ok(owner.get(`${C()}/daily/${DAY}`))
  const back = ({ items, ...x }) => ({ id: x.id, description: x.description, amount: x.amount })
  await ok(operator.put(`${C()}/daily/${DAY}`, { expenses: day.expenses.map(back) }))
  assert.equal((await row(e.id)).items.length, 4, 'the week grid\'s save of the day')
  await ok(operator.put(`${C()}/daily/${DAY}`, { expenses: day.expenses.map(x => ({ ...back(x), items: [BLEACH] })) }))
  assert.deepEqual((await row(e.id)).items, [BLEACH])
  await ok(operator.put(`${C()}/expenses/${e.id}`, { ...body, items: [] }))
  assert.deepEqual((await row(e.id)).items, [])
  assert.equal((await operator.put(`${C()}/expenses/${e.id}`, { ...body, items: Array(201).fill(MILK) })).status, 400)
})

test('sent again after a lost answer, the items count as part of the expense', async () => {
  const list = [{ id: randomUUID(), date: DAY, description: 'Milk', amount: 5, items: [MILK] }]
  const several = expenses => operator.post(`${C()}/expenses/several`, { expenses })
  assert.equal((await several(list)).json.already, false)
  assert.equal((await several(list)).json.already, true)
  assert.equal((await several([{ ...list[0], items: [BLEACH] }])).status, 409)
})

test('the lines read off a receipt: unread amounts stay empty, a split receipt\'s go to their part', async () => {
  const png = (await sharp({ create: { width: 2, height: 2, channels: 3, background: '#fff' } }).png().toBuffer()).toString('base64')
  const read = async over => {
    claude.script.push(reply({ merchant: 'Tesco', description: 'Milk and bleach', date: DAY, total: '8.00', vat: '', paid_by: 'cash', category: 'Food', notes: '', parts: [],
      items: [{ what: 'Milk 2L', qty: '2', amount: '5.00', category: '' }, { what: 'Bleach', qty: '', amount: 'smudged', category: 'Cleaning' }, { what: 'Clubcard', qty: '', amount: '-1.00', category: 'nothing here' }], ...over }))
    return ok(operator.post('/api/ai/receipts/read', { venue_id: V, file: { name: 'r.png', data: png } }))
  }
  const milk = { what: 'Milk 2L', qty: 2, amount: 5 }, bleach = { what: 'Bleach', qty: null, amount: null }, off = { what: 'Clubcard', qty: null, amount: -1 }
  const one = await read({})
  assert.equal(one.description, 'Tesco: Milk and bleach')
  assert.deepEqual(one.items, [milk, bleach, off])
  assert.deepEqual(one.parts, [])
  const two = await read({
    items: [{ what: 'Milk 2L', qty: '2', amount: '5.00', category: 'food' }, { what: 'Bleach', qty: '', amount: '', category: 'Cleaning' }, { what: 'Clubcard', qty: '', amount: '-1.00', category: '' }],
    parts: [{ description: 'Milk', amount: '5.00', vat: '', category: 'Food' }, { description: 'Bleach', amount: '3.00', vat: '', category: 'Cleaning' }],
  })
  assert.deepEqual(two.parts.map(p => [p.category_id, p.items]), [[food, [milk, off]], [cleaning, [bleach]]], 'a line of no part is on the biggest')
})

test('a saved receipt\'s lines are read when asked, for each part, and saved by the person', async () => {
  const a = await add({ description: 'Milk', amount: 5, category_id: food }), b = await add({ description: 'Bleach', amount: 3, category_id: cleaning })
  const ask = (who, id, v = V) => who.post('/api/ai/receipts/items', { venue_id: v, expense_id: id })
  assert.equal((await ask(operator, a.id)).status, 404, 'no receipt yet')
  await attach(a.id, photo, 'image/jpeg', 'r.jpg', b.id)
  claude.script.push(reply({ items: [{ what: 'Milk 2L', qty: '2', amount: '5.00', expense: 'E1' }, { what: 'Bleach', qty: '', amount: '3.00', expense: 'E2' }] }))
  const asked = claude.requests?.length
  const got = await ok(ask(operator, b.id))
  if (asked !== undefined) assert.equal(claude.requests.length, asked + 1)
  const milk = { what: 'Milk 2L', qty: 2, amount: 5 }
  assert.deepEqual(got.expenses, [{ id: a.id, items: [milk] }, { id: b.id, items: [BLEACH] }])
  assert.deepEqual((await row(a.id)).items, [], 'nothing is saved by reading')
  claude.script.push(reply({ items: [] }))
  assert.equal((await ask(operator, a.id)).status, 422)
  assert.equal((await ask(viewer, a.id)).status, 403)
  assert.equal((await ask(operator, a.id, V2)).status, 404, 'another venue\'s')
  assert.equal((await ask(other, a.id, VB)).status, 404, 'another group\'s')

  const save = (who, expenses, v = V) => who.put(`${C(v)}/expenses/items`, { expenses })
  await ok(save(operator, got.expenses))
  assert.deepEqual([(await row(a.id)).items, (await row(b.id)).items], [[milk], [BLEACH]])
  assert.equal((await save(viewer, got.expenses)).status, 403)
  assert.equal((await save(owner, got.expenses, V2)).status, 404)
  assert.equal((await save(other, got.expenses, VB)).status, 404)
  assert.equal((await save(operator, [{ id: a.id, items: [] }, { id: randomUUID(), items: [] }])).status, 404)
  assert.equal((await row(a.id)).items.length, 1, 'all of them or none')
})

test('a day that is sent in takes the lines of a receipt, and no figure', async () => {
  const e = await add({ date: SENT })
  await ok(owner.post(`${C()}/daily/${SENT}/submit`, {}))
  await ok(operator.put(`${C()}/expenses/items`, { expenses: [{ id: e.id, items: [MILK] }] }))
  assert.equal((await row(e.id)).items.length, 1)
  assert.equal((await operator.put(`${C()}/expenses/${e.id}`, { description: 'x', amount: 1, items: [] })).status, 422)
})

test('a receipt gets a small picture, shared by its parts and gone with the last of them', async () => {
  const a = await add({ description: 'One' }), b = await add({ description: 'Two' })
  const { receipt_url, receipt_small_url } = await attach(a.id, photo, 'image/jpeg', 'r.jpg', b.id)
  assert.ok(stored(receipt_url) && stored(receipt_small_url))
  const meta = await sharp(path.join(env.UPLOAD_DIR, receipt_small_url.replace(/^\/uploads\//, ''))).metadata()
  assert.deepEqual([meta.format, meta.width, meta.height], ['webp', 360, 480], 'the top of a long one')
  await ok(operator.delete(`${C()}/expenses/${a.id}/receipt`))
  assert.ok(stored(receipt_small_url), 'the other part shows it')
  assert.deepEqual([(await row(a.id)).receipt_small_url, (await row(b.id)).receipt_small_url], [null, receipt_small_url])
  await ok(operator.delete(`${C()}/expenses/${b.id}/receipt`))
  assert.ok(!stored(receipt_url) && !stored(receipt_small_url))

  const pdf = await attach(a.id, Buffer.from('%PDF-1.4\n'), 'application/pdf', 'r.pdf')
  assert.equal(pdf.receipt_small_url, '')
})

test('the small pictures of receipts from before are made once', async () => {
  const a = await add({ description: 'Old' }), b = await add({ description: 'Gone' })
  const { receipt_url, receipt_small_url } = await attach(a.id)
  await systemSql`UPDATE cash_expenses SET receipt_small_url = NULL WHERE id = ${a.id}`
  await systemSql`UPDATE cash_expenses SET receipt_url = '/uploads/x/receipts/none.jpg' WHERE id = ${b.id}`
  const got = await sweepReceiptPictures()
  assert.deepEqual(got, { made: 1, none: 1, later: 0 })
  const now = await row(a.id)
  assert.equal(now.receipt_url, receipt_url)
  assert.ok(now.receipt_small_url && now.receipt_small_url !== receipt_small_url && stored(now.receipt_small_url))
  assert.equal((await row(b.id)).receipt_small_url, '')
  // An address storage can't answer for is tried again, never given up on.
  await systemSql`UPDATE cash_expenses SET receipt_url = 'https://files.invalid/r.jpg', receipt_small_url = NULL WHERE id = ${b.id}`
  assert.equal((await sweepReceiptPictures()).later, 1)
  assert.equal((await row(b.id)).receipt_small_url, null)
  await systemSql`UPDATE cash_expenses SET receipt_url = NULL WHERE id = ${b.id}`
  assert.deepEqual(await sweepReceiptPictures(), { made: 0, none: 0, later: 0 })
})

test('a period\'s receipts: every expense of the days, cash and card apart', async () => {
  const v = V2, exp = o => ok(operator.post(C(v) + '/expenses', { description: 'x', amount: 1, ...o }))
  await exp({ date: '2026-10-31', amount: 100 })
  await exp({ date: '2026-11-01', description: 'Taxi', amount: 10.1, vat_amount: 1 })
  await exp({ date: '2026-11-02', description: 'Bread', amount: 0.2, items: [MILK] })
  await exp({ date: '2026-11-02', description: 'Card', amount: 7, paid_by_card: true })
  const r = await ok(period('2026-11-01', '2026-11-02', operator, v))
  assert.deepEqual(r.expenses.map(e => [e.date, e.description, e.items.length, e.category_name]), [['2026-11-01', 'Taxi', 0, null], ['2026-11-02', 'Bread', 1, null], ['2026-11-02', 'Card', 0, null]])
  const none = { category_id: null, name: null, colour: null, cash: 10.3, card: 7, count: 3 }
  assert.deepEqual(r.totals, { cash: 10.3, card: 7, count: 3, vat: 1, without_receipt: 3, by_category: [none] })
  assert.deepEqual((await ok(period('2026-09-01', '2026-09-07', operator, v))).expenses, [])
  for (const [from, to] of [['2026-11-02', '2026-11-01'], ['2025-01-01', '2026-11-01']]) assert.equal((await period(from, to)).status, 422)
  for (const [from, to] of [['x', NEXT], [DAY, '2026-02-30T']]) assert.equal((await period(from, to)).status, 400)
  assert.equal((await period(DAY, NEXT, other, V)).status, 404)
  assert.equal((await period(DAY, NEXT, viewer)).status, 403, 'a role without Cash-up')
})

test('the viewer: a long receipt opens to be read, from its top; any other whole', () => {
  const long = { w: 900, h: 6000 }, phone = { w: 390, h: 500 }, wide = { w: 900, h: 700 }
  const open = view.opening(long, phone)
  assert.ok(view.isLong(long, phone) && view.isLong(long, wide))
  assert.equal(Math.round(long.w * open.scale), 390, 'as wide as the phone')
  assert.equal(Math.round(open.y), Math.round((long.h * open.scale - phone.h) / 2), 'at its top')
  assert.equal(Math.round(long.w * view.opening(long, wide).scale), view.READ_WIDE)
  const photo = { w: 3000, h: 4000 }
  assert.deepEqual(view.opening(photo, phone), { scale: 0.125, x: 0, y: 0, turn: 0 })
  assert.equal(view.opening(photo, phone, 1).scale, 390 / 4000, 'turned, its long side is across')
  // Zoomed about a point, the point stays; back out, nothing is left off the stage.
  const near = view.zoomed(view.whole(photo, phone), 4, { x: 100, y: -50 }, photo, phone)
  assert.deepEqual([near.scale, near.x, near.y], [0.5, -300, 150])
  const out = view.zoomed(near, 0.01, { x: 0, y: 0 }, photo, phone)
  assert.deepEqual([out.scale, out.x, out.y].map(n => n + 0), [0.125, 0, 0])
  assert.ok(view.zoomed(near, 1e6, { x: 0, y: 0 }, photo, phone).scale <= view.mostScale(photo, phone))
})
