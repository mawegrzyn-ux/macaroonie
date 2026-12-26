// One receipt split into several expenses, and a card statement read into
// expenses (inventory.receipt-split), against a stand-in Claude: the parts a
// receipt gives (checked in code), a statement's rows (money out only, what is
// in the cash-up already, days sent in), saving several at once (all or
// nothing, a second go adds nothing twice) and the photo parts share.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { startFakeClaude } from './support/fake-claude.mjs'

const claude = await startFakeClaude()
const { as, ok, closeApp, getApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')
const { env } = await import('../src/config/env.js')
const { toStatement } = await import('../src/services/statementReadAi.js')
const { MAX_AT_ONCE } = await import('../../shared/cashExpenses.js')
const { systemSql } = await import('../src/config/db.js')

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const file = { name: 'r.png', data: PNG }
const reply = obj => () => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(obj) }], usage: { input_tokens: 900, output_tokens: 200 } })

let ids, owner, operator, viewer, otherOwner, V, V2, VB, food, cleaning, elsewhere
const C = v => `/api/venues/${v}/cash-recon`
const DAY = '2026-11-03', LATER = '2026-11-05', SENT = '2026-11-06'
const exp = (o = {}) => ({ id: randomUUID(), date: DAY, description: 'Milk', amount: 4, vat_amount: 0, category_id: null, paid_by_card: false, notes: null, ...o })
const dayOf = async (date, v = V) => (await ok(owner.get(`${C(v)}/daily/${date}`)))?.expenses ?? []
const count = async () => (await systemSql`SELECT count(*)::int AS n FROM cash_expenses WHERE tenant_id = ${ids.a}`)[0].n
const several = (expenses, who = owner, v = V) => who.post(`${C(v)}/expenses/several`, { expenses })

async function photo(url, sub = A.owner) {
  const b = 'xxBOUNDARYxx'
  const payload = Buffer.concat([
    Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="file"; filename="r.png"\r\nContent-Type: image/png\r\n\r\n`),
    Buffer.from(PNG, 'base64'), Buffer.from(`\r\n--${b}--\r\n`),
  ])
  const res = await (await getApp()).inject({
    method: 'POST', url, payload,
    headers: { authorization: 'Bearer test:' + sub, 'x-tenant-id': ids.a, 'content-type': 'multipart/form-data; boundary=' + b },
  })
  return { status: res.statusCode, body: res.body, json: res.json() }
}
const stored = url => existsSync(path.join(env.UPLOAD_DIR, url.replace(/^\/uploads\//, '')))

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a); operator = as(A.operator, ids.a); viewer = as(A.viewer, ids.a); otherOwner = as(B.owner, ids.b)
  V = (await ok(owner.post('/api/venues', { name: 'Ware', slug: 'split-ware', timezone: 'Europe/London', currency: 'GBP' }))).id
  V2 = (await ok(owner.post('/api/venues', { name: 'Hove', slug: 'split-hove', timezone: 'Europe/London', currency: 'GBP' }))).id
  VB = (await ok(otherOwner.post('/api/venues', { name: 'Else', slug: 'split-else', timezone: 'Europe/London' }))).id
  const cat = async (v, name) => (await ok(owner.post(`${C(v)}/config/expense-categories`, { name }))).id
  food = await cat(V, 'Food'); cleaning = await cat(V, 'Cleaning'); elsewhere = await cat(V2, 'Food')
  await ok(owner.put(`${C(V)}/daily/${SENT}`, {}))
  await ok(owner.post(`${C(V)}/daily/${SENT}/submit`, {}))
})
test.after(async () => { await claude.close(); await closeApp() })

const RECEIPT = {
  merchant: 'Tesco', description: 'Milk and bleach', date: DAY, total: '32.40', vat: '2.07', paid_by: 'cash', category: 'Food', notes: '',
  parts: [
    { description: 'Milk and eggs', amount: '20.00', vat: '0.00', category: 'food' },
    { description: 'Bleach', amount: '12.39', vat: '2.07', category: 'Cleaning' },
  ],
}

test('a receipt with two kinds of thing gives its parts, made to add up; one that doesn\'t gives none', async () => {
  const read = async over => {
    claude.script.push(reply({ ...RECEIPT, ...over }))
    return ok(operator.post('/api/ai/receipts/read', { venue_id: V, file }))
  }
  const r = await read({})
  assert.equal(r.amount, 32.4)
  assert.deepEqual(r.parts, [
    { description: 'Tesco: Milk and eggs', amount: 20.01, vat_amount: 0, category_id: food, items: [] },
    { description: 'Tesco: Bleach', amount: 12.39, vat_amount: 2.07, category_id: cleaning, items: [] },
  ])
  assert.deepEqual((await read({ total: '33.00' })).parts, [], 'the parts don\'t make up the total')
  assert.deepEqual((await read({ parts: RECEIPT.parts.map(p => ({ ...p, category: 'Food' })) })).parts, [], 'one category')
  assert.deepEqual((await read({ parts: [] })).parts, [])
})

test('several expenses saved in one go; a second go after a lost answer adds nothing', async () => {
  const before = await count()
  const list = [exp({ description: 'Milk', amount: 20.01, category_id: food }), exp({ description: 'Bleach', amount: 12.39, vat_amount: 2.07, category_id: cleaning })]
  const first = await several(list, operator)
  assert.equal(first.status, 201, first.body)
  assert.equal(first.json.already, false)
  assert.deepEqual(first.json.expenses.map(e => [e.id, e.date, Number(e.amount)]), list.map(e => [e.id, DAY, e.amount]))
  const again = await several(list, operator)
  assert.equal(again.status, 201, again.body)
  assert.equal(again.json.already, true)
  assert.deepEqual(again.json.expenses.map(e => e.id), list.map(e => e.id))
  assert.equal(await count(), before + 2)

  // What was typed since the lost answer is never passed off as saved.
  const changed = await several([list[0], { ...list[1], amount: 13 }])
  assert.equal(changed.status, 409)
  assert.equal(changed.json.code, 'changed_meanwhile')
  assert.equal((await several([...list, exp()])).status, 409, 'one more than the first try had')
  assert.equal(await count(), before + 2)

  // The two at once: one saves, the other finds them there.
  const both = [exp({ amount: 1 }), exp({ amount: 2, date: LATER })]
  const got = await Promise.all([several(both), several([...both].reverse())])
  assert.deepEqual(got.map(r => r.status), [201, 201])
  assert.deepEqual(got.map(r => r.json.already).sort(), [false, true])
  assert.equal(await count(), before + 4)
})

test('a lost answer is found again on a day sent in since', async () => {
  const day = '2026-11-02'
  const list = [exp({ date: day, amount: 1 }), exp({ date: day, amount: 2 })]
  await ok(several(list))
  await ok(owner.post(`${C(V)}/daily/${day}/submit`, {}))
  const again = await several(list)
  assert.equal(again.status, 201, again.body)
  assert.equal(again.json.already, true)
})

test('all or nothing: a day sent in, a category or a venue that isn\'t ours, an amount of nothing', async () => {
  const before = await count()
  const days = (await systemSql`SELECT count(*)::int AS n FROM cash_daily_reports WHERE tenant_id = ${ids.a}`)[0].n
  const sent = await several([exp({ date: '2026-11-04' }), exp({ date: SENT })])
  assert.equal(sent.status, 422)
  assert.equal(sent.json.code, 'day_sent_in')
  assert.match(sent.json.error, /^Fri 6 Nov is sent in .*nothing was saved/)
  assert.equal((await several([exp(), exp({ category_id: elsewhere })])).status, 404, 'another venue\'s category')
  assert.equal((await several([exp(), exp({ amount: 0 })])).status, 400)
  const one = exp()
  assert.equal((await several([one, one])).status, 400, 'the same one twice')
  assert.equal((await several([])).status, 400)
  assert.equal((await several(Array.from({ length: MAX_AT_ONCE + 1 }, () => exp()))).status, 400)
  assert.equal((await several([exp()], viewer)).status, 403)
  assert.equal((await several([exp()], owner, VB)).status, 404, 'another group\'s venue')
  assert.equal(await count(), before)
  assert.equal((await systemSql`SELECT count(*)::int AS n FROM cash_daily_reports WHERE tenant_id = ${ids.a}`)[0].n, days, 'no empty days left behind')

  // The one-at-a-time ways ask the same.
  const single = { date: DAY, description: 'Ice', amount: 2 }
  assert.equal((await owner.post(`${C(V)}/expenses`, { ...single, category_id: elsewhere })).status, 404)
  assert.match((await owner.post(`${C(V)}/expenses`, { ...single, date: SENT })).json.error, /^This day is sent in/)
  const made = await ok(owner.post(`${C(V)}/expenses`, { ...single, category_id: food }))
  assert.equal(made.date, undefined, 'the answer is the row, as before')
  assert.equal((await owner.put(`${C(V)}/expenses/${made.id}`, { description: 'Ice', amount: 2, category_id: elsewhere })).status, 404)
  assert.equal((await owner.put(`${C(V)}/daily/${DAY}`, { expenses: [{ description: 'Ice', amount: 2, category_id: elsewhere }] })).status, 404)
})

test('the parts of a receipt share its photo, and it stays until the last lets go', async () => {
  const day = '2026-11-10'
  const list = [exp({ date: day, amount: 5 }), exp({ date: day, amount: 6 }), exp({ date: day, amount: 7 })]
  await ok(several(list))
  const [a, b, c] = list.map(e => e.id)
  assert.deepEqual((await dayOf(day)).map(e => e.id), [a, b, c], 'the day lists them in the order they were given')
  const put = await photo(`${C(V)}/expenses/${a}/receipt?also=${b},${c}`)
  assert.equal(put.status, 200, put.body)
  const url = put.json.receipt_url
  assert.deepEqual((await dayOf(day)).map(e => e.receipt_url), [url, url, url])
  assert.ok(stored(url))

  // One part's receipt off, and that part deleted: the others keep theirs.
  await ok(owner.delete(`${C(V)}/expenses/${a}/receipt`))
  assert.equal((await owner.delete(`${C(V)}/expenses/${a}`)).status, 204)
  assert.ok(stored(url), 'the others still show it')
  // Another photo on one part leaves the last one's.
  const other = await photo(`${C(V)}/expenses/${b}/receipt`)
  assert.equal(other.status, 200)
  assert.ok(stored(url) && stored(other.json.receipt_url))
  await ok(owner.delete(`${C(V)}/expenses/${c}/receipt`))
  assert.equal(stored(url), false, 'nobody shows it any more')

  // Only this venue's expenses.
  const [far] = (await ok(several([exp({ date: day })], owner, V2))).expenses
  assert.equal((await photo(`${C(V)}/expenses/${b}/receipt?also=${far.id}`)).status, 404)
  assert.equal((await photo(`${C(V)}/expenses/${b}/receipt?also=nonsense`)).status, 400)
  assert.ok(stored(other.json.receipt_url), 'a refusal changes nothing')
})

const S = (date, merchant, amount, more = {}) => ({ date, merchant, description: '', amount, direction: 'out', category: '', ...more })

test('a card statement: money out as rows, what is in the cash-up already, days sent in; nothing saved', async () => {
  const day = '2026-10-12'
  await ok(several([exp({ date: day, description: 'Taxi', amount: 9 }), exp({ date: day, description: 'Bags', amount: 20, category_id: cleaning }), exp({ date: day, description: 'Eggs', amount: 12.4, category_id: food })]))
  const rows = await dayOf(day)
  await photo(`${C(V)}/expenses/${rows[1].id}/receipt?also=${rows[2].id}`)
  const before = await count()

  claude.script.push(reply({
    rows: [
      S('2026-10-13', 'Uber', '9.00', { description: 'Ride' }), S('2026-10-14', 'Uber', '£9.00'),
      S('2026-10-15', 'Tesco', '32.40', { category: 'food' }), S('2026-10-15', 'Tesco', '5.00', { direction: 'in' }),
      S(SENT, 'Shell', '40.00', { category: 'Petrol' }), S('', 'Timpson', '7.50'), S('2026-10-16', 'Smudge', '?'),
    ],
    notes: 'The last line is cut off.',
  }))
  const res = await ok(operator.post('/api/ai/statements/read', { venue_id: V, file }))
  assert.deepEqual([res.left_out, res.unread, res.cut, res.notes], [1, 1, 0, 'The last line is cut off.'])
  assert.deepEqual(res.rows.map(r => [r.date, r.description, r.amount, r.category_id, r.already, r.sent_in]), [
    ['2026-10-13', 'Uber: Ride', 9, null, { date: day, description: 'Taxi' }, false],
    ['2026-10-14', 'Uber', 9, null, null, false],
    ['2026-10-15', 'Tesco', 32.4, food, { date: day, description: 'Bags, Eggs' }, false],
    [SENT, 'Shell', 40, null, null, true],
    [null, 'Timpson', 7.5, null, null, false],
  ], 'one taxi is one row\'s; a split receipt is one payment')
  const body = claude.requests.at(-1).body
  const text = body.messages[0].content[1].text
  assert.deepEqual(JSON.parse(text.slice(text.indexOf('{'))).categories, ['Food', 'Cleaning'])
  assert.equal(await count(), before)
  const [used] = await systemSql`SELECT use FROM ai_requests WHERE tenant_id = ${ids.a} ORDER BY created_at DESC, id LIMIT 1`
  assert.equal(used.use, 'statement_reader')
})

test('a statement: another venue\'s expenses don\'t count, nothing to read, and who may', async () => {
  claude.script.push(reply({ rows: [S('2026-10-13', 'Uber', '9.00')], notes: '' }))
  assert.equal((await ok(owner.post('/api/ai/statements/read', { venue_id: V2, file }))).rows[0].already, null)
  claude.script.push(reply({ rows: [], notes: 'A menu.' }))
  assert.equal((await owner.post('/api/ai/statements/read', { venue_id: V, file })).status, 422)
  const asked = claude.requests.length
  assert.equal((await viewer.post('/api/ai/statements/read', { venue_id: V, file })).status, 403)
  assert.equal((await owner.post('/api/ai/statements/read', { venue_id: VB, file })).status, 404)
  assert.equal((await owner.post('/api/ai/statements/read', { venue_id: V, file: { data: Buffer.from('hello there').toString('base64') } })).status, 422)
  await ok(owner.patch('/api/ai/settings', { staff_enabled: false }))
  try { assert.equal((await owner.post('/api/ai/statements/read', { venue_id: V, file })).status, 403) } finally { await ok(owner.patch('/api/ai/settings', { staff_enabled: true })) }
  assert.equal(claude.requests.length, asked, 'none of them asked Claude')
})

test('a statement\'s limits: at most a hundred rows, and no day in the future', () => {
  const read = toStatement({ rows: Array.from({ length: MAX_AT_ONCE + 3 }, () => S('2026-10-13', 'Uber', '9.00')) }, [], '2026-11-01')
  assert.deepEqual([read.rows.length, read.cut], [MAX_AT_ONCE, 3])
  assert.equal(toStatement({ rows: [S('2027-10-13', 'Uber', '-9.00')] }, [], '2026-11-01').rows[0].date, null)
  assert.equal(toStatement({ rows: [S('2026-10-13', 'Uber', '-9.00')] }, [], '2026-11-01').rows[0].amount, 9)
})
