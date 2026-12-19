// Gift vouchers on till checks (gift vouchers step T1, migration 357;
// docs/VOUCHERS.md 6.1 to 6.4, 7): through POST /pos-api/events as a till
// sends them. A voucher sold on a check is pending until the check closes,
// then active at the venue with its emails queued, once; a sale taken off
// the check or never put on it is released; a gift voucher payment redeems
// and a void or a refund to it gives the value back, once; money for
// vouchers sold (D6) and the refund caps (D9); a sale refund only while the
// voucher is whole; an item voucher on its dish, its covered line kept and
// its use given back when it comes off; a hold taken out at one venue is
// refused at another; a hold past its time but not swept is still taken
// (D28); the Other voucher reference (D3) in the payments projection; the
// minute job's sweep; another tenant's till never finds A's holds.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { linkDevice } from './support/devices.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { codeHash, sweepVouchers } from '../src/services/voucherSvc.js'
import { settleVoucherCheck, sweepVoucherChecks } from '../src/services/tillVouchers.js'
import { codeFrom, codeHint, formatCode } from '../../shared/vouchers.js'
import { seal } from '../src/services/vault.js'
import { ulid } from '../../shared/pos/ids.js'

let ids, mine, owner, bOwner, money, item, eatIn, dish, staffId
let till, till2, venue2, staff2, bTill, bStaff

async function call(d, method, url, body) {
  const app = await getApp()
  const res = await app.inject({
    method, url,
    headers: {
      authorization: `Device ${d.device_id}.${d.secret}`, [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET,
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    payload: body !== undefined ? JSON.stringify(body) : undefined,
  })
  let json = null
  try { json = res.json() } catch { json = null }
  return { status: res.statusCode, json }
}
/** Events from a till on one check, as it sends them: the results, in order. */
async function tillDoes(checkId, events, { device = till, staff = staffId } = {}) {
  const res = await call(device, 'POST', '/pos-api/events', { events: events.map(([type, payload, extra]) => ({
    id: ulid(), type, payload, check_id: checkId, staff_id: staff, client_at: new Date().toISOString(), ...(extra || {}),
  })) })
  assert.equal(res.status, 200, JSON.stringify(res.json))
  return res.json.results
}
const allOk = r => assert.ok(r.every(x => x.ok), JSON.stringify(r))
const settle = (checkId, venue = mine.ids.venue) => settleVoucherCheck(ids.a, venue, checkId)
const line = (price = 1200, qty = 1) => ({ id: ulid(), item_id: dish.id, section_id: dish.section_id, name: 'Dish', qty, unit_price: price, modifiers: [], vat_rate: 20 })
const holdRow = id => sql`SELECT * FROM voucher_holds WHERE id = ${id}`.then(r => r[0])
const issueRow = id => sql`SELECT * FROM voucher_issues WHERE id = ${id}`.then(r => r[0])
const voucherRow = id => sql`SELECT * FROM vouchers WHERE id = ${id}`.then(r => r[0])
const checkRow = id => sql`SELECT * FROM pos_checks WHERE id = ${id}`.then(r => r[0])
/**
 * Waits for the settle the events route starts after a batch (fire and
 * forget, routes/posApi.js) to have run: the check's voucher_settled_key is
 * its status and last event. Without this a late one races the test's own.
 */
async function routeSettled(checkId) {
  for (let i = 0; i < 200; i++) {
    const r = await checkRow(checkId)
    if (r && r.voucher_settled_key === r.status + ':' + r.last_seq) return r
    await new Promise(res => setTimeout(res, 50))
  }
  assert.fail('the settle after the events never ran for ' + checkId)
}
const historyOf = id => sql`SELECT kind, amount_pence, uses, source_kind, source_id, venue_id FROM voucher_history WHERE voucher_id = ${id} ORDER BY created_at, id`
/** A voucher of tenant A whose code the office is shown: { id, code }. */
async function newVoucher(amount = 5000, design = money) {
  const out = await ok(owner.post('/api/vouchers/issue', { design_id: design.id, amount_pence: design.kind === 'item' ? undefined : amount, count: 1, paid_by: 'cash' }))
  return { id: out.vouchers[0].id, code: out.vouchers[0].code }
}
/** A printed card of tenant A, inactive as a batch makes it: { id, code }. */
async function newCard() {
  const code = codeFrom([...globalThis.crypto.getRandomValues(new Uint8Array(15))].map(b => b & 31))
  const [{ voucher_seq: n }] = await sql`UPDATE voucher_settings SET voucher_seq = voucher_seq + 1 WHERE tenant_id = ${ids.a} RETURNING voucher_seq`
  const [row] = await sql`
    INSERT INTO vouchers (tenant_id, voucher_no, design_id, kind, form, status, code_hash, code_hint, code_secret, face_value_pence, balance_pence, currency)
    VALUES (${ids.a}, ${'V' + String(n).padStart(8, '0')}, ${money.id}, 'money', 'card', 'inactive', ${codeHash(code)}, ${codeHint(code)}, ${seal(code)}, 0, 0, 'GBP')
    RETURNING id`
  return { id: row.id, code: formatCode(code) }
}
/** The voucher.added payload for a sale the server reserved (POST /pos-api/vouchers/issues). */
const addedFor = s => ({ voucher: {
  id: s.issue_id, voucher_id: s.voucher_id, design_id: s.design_id, kind: s.kind, form: s.form, amount: s.amount,
  vat_rate: s.vat_rate, name: s.name, for: s.for, hint: s.hint, voucher_no: s.voucher_no,
} })
const sell = (checkId, over = {}) => ok(call(till, 'POST', '/pos-api/vouchers/issues', {
  form: 'digital', design_id: money.id, amount: 2500, check_id: checkId, staff_id: staffId, buyer: { email: 'pat@example.test' }, ...over,
}))
const holdFor = (d, code, checkId, amount, over = {}) => call(d, 'POST', '/pos-api/vouchers/holds', { code, check_id: checkId, payment_id: ulid(), amount, ...over })

before(async () => {
  ids = await resetAndSeed()
  mine = await fillTenant(A.owner, ids.a)
  assert.deepEqual(mine.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  bOwner = as(B.owner, ids.b)
  const designs = await ok(owner.get('/api/vouchers/designs'))
  money = designs.find(d => d.kind === 'money' && d.status === 'on_sale')
  item = designs.find(d => d.kind === 'item' && d.status === 'on_sale')
  eatIn = (await ok(owner.get('/api/tax-rates'))).order_types.find(t => t.name === 'Eat in')
  ;[dish] = await sql`SELECT id, section_id FROM menu_items WHERE id = ${item.product.item.item_ids[0]}`
  staffId = mine.ids.staff
  const role = await ok(owner.post('/api/pos/roles', { name: 'Voucher server', permissions: { refund: true, void: true, reopen: true } }))
  await ok(owner.put(`/api/pos/venues/${mine.ids.venue}/staff/${staffId}/pos`, { pos_role_id: role.id, pin: '6148' }))
  till = await linkDevice(owner, mine.ids.venue, { kind: 'terminal', name: 'Voucher till 1' })
  till2 = await linkDevice(owner, mine.ids.venue, { kind: 'terminal', name: 'Voucher till 2' })
  // A second venue of A's, with a till and a server of its own.
  venue2 = await ok(owner.post('/api/venues', { name: 'Quayside', slug: 'quayside-t1', timezone: 'Europe/London', currency: 'GBP' }))
  ;[staff2] = await sql`INSERT INTO cash_staff (tenant_id, venue_id, name) VALUES (${ids.a}, ${venue2.id}, 'Kit') RETURNING id`
  // Tenant B: a till of its own.
  const bVenue = await ok(bOwner.post('/api/venues', { name: 'Harbour', slug: 'harbour-t1', timezone: 'Europe/London', currency: 'GBP' }))
  bTill = await linkDevice(bOwner, bVenue.id, { kind: 'terminal', name: 'Their till' })
  ;[bStaff] = await sql`INSERT INTO cash_staff (tenant_id, venue_id, name) VALUES (${ids.b}, ${bVenue.id}, 'Their Jo') RETURNING id`
})
after(async () => { await closeApp() })

test('a digital voucher sold on a check: pending until it closes, then active at the venue with its emails, once', async () => {
  const checkId = ulid()
  const s = await sell(checkId, { recipient: { name: 'Robin Hart', email: 'robin@example.test' }, copy_to_buyer: true })
  assert.ok(s.voucher_id, 'the sale names its voucher (for a sale refund)')
  allOk(await tillDoes(checkId, [
    ['check.opened', { mode: 'counter' }],
    ['line.added', { line: line(1200) }],
    ['voucher.added', addedFor(s)],
  ]))
  assert.deepEqual([(await issueRow(s.issue_id)).status], ['on_check'])
  let row = await checkRow(checkId)
  assert.deepEqual([row.vouchers_pence, row.total], [2500, 1200], 'sold, not sales')
  // D6: an Other voucher pays only the dish.
  const other = await tillDoes(checkId, [['payment.added', { payment: { id: ulid(), tender: 'voucher', amount: 1300 } }]])
  assert.deepEqual([other[0].ok, other[0].code], [false, 'voucher_money'])
  allOk(await tillDoes(checkId, [
    ['payment.added', { payment: { id: ulid(), tender: 'cash', amount: 3700, tendered: 4000 } }],
    ['check.closed', {}],
  ]))
  await routeSettled(checkId)
  assert.equal((await voucherRow(s.voucher_id)).status, 'active', 'activated by the settle the events route starts')
  assert.equal((await settle(checkId)).activated, 0, 'once')
  const v = await voucherRow(s.voucher_id)
  assert.deepEqual([v.status, v.balance_pence, v.face_value_pence], ['active', 2500, 2500])
  assert.ok(v.activated_at && v.expires_at, 'its date from its activation')
  assert.deepEqual((await historyOf(v.id)).map(h => [h.kind, h.amount_pence, h.source_kind, h.source_id, h.venue_id]),
    [['issue', 2500, 'check', checkId, mine.ids.venue]])
  assert.equal((await issueRow(s.issue_id)).status, 'done')
  const emails = await sql`SELECT kind, to_role FROM voucher_emails WHERE voucher_id = ${v.id} ORDER BY kind`
  assert.deepEqual(emails.map(e => [e.kind, e.to_role]), [['buyer', 'buyer'], ['recipient', 'recipient']])
  row = await checkRow(checkId)
  assert.equal(row.voucher_settled_key, 'closed:' + row.last_seq)
  assert.equal(row.state.final.vouchers, 2500)
  // Settled again (the sweep, another batch): nothing more.
  assert.deepEqual(await settle(checkId), { activated: 0, released: 0, credited: 0 })
  assert.equal((await historyOf(v.id)).length, 1)
  assert.equal((await sql`SELECT count(*)::int AS n FROM voucher_emails WHERE voucher_id = ${v.id}`)[0].n, 2)
  // Opened again, it stays sold: voucher.removed is refused.
  allOk(await tillDoes(checkId, [['check.reopened', { reason: 'Add a drink' }]]))
  const off = await tillDoes(checkId, [['voucher.removed', { id: s.issue_id }]])
  assert.deepEqual([off[0].ok, off[0].code], [false, 'locked'])
})

test('a sale taken off the check is released; one never put on a check that closed is too, a card back to inactive', async () => {
  const checkId = ulid()
  const s = await sell(checkId)
  const card = await newCard()
  const c = await ok(call(till, 'POST', '/pos-api/vouchers/issues', { form: 'card', code: card.code, amount: 2000, check_id: checkId }))
  allOk(await tillDoes(checkId, [
    ['check.opened', { mode: 'counter' }],
    ['line.added', { line: line(1000) }],
    ['voucher.added', addedFor(s)],
    ['voucher.removed', { id: s.issue_id }],
  ]))
  await settle(checkId)
  const i = await issueRow(s.issue_id)
  assert.deepEqual([i.status, i.release_reason], ['released', 'Taken off the check'])
  assert.equal((await voucherRow(s.voucher_id)).status, 'cancelled')
  // The card's sale is still reserved while the check is open, released once it closes.
  assert.equal((await issueRow(c.issue_id)).status, 'reserved')
  allOk(await tillDoes(checkId, [
    ['payment.added', { payment: { id: ulid(), tender: 'card_external', amount: 1000 } }],
    ['check.closed', {}],
  ]))
  await settle(checkId)
  const ci = await issueRow(c.issue_id)
  assert.deepEqual([ci.status, ci.release_reason], ['released', 'Not put on the check before it closed'])
  assert.equal((await voucherRow(card.id)).status, 'inactive', 'back on the shelf')
  assert.equal((await checkRow(checkId)).vouchers_pence, 0)
})

test('a gift voucher payment redeems; a refund to it and a void give the value back, once; money refunds are capped', async () => {
  const v = await newVoucher(5000)
  const checkId = ulid()
  const payId = ulid()
  allOk(await tillDoes(checkId, [['check.opened', { mode: 'counter' }], ['line.added', { line: line(3000) }]]))
  const h = await call(till, 'POST', '/pos-api/vouchers/holds', { code: v.code, check_id: checkId, payment_id: payId, amount: 2000 })
  assert.equal(h.status, 201, JSON.stringify(h.json))
  const holdId = h.json.hold.id
  allOk(await tillDoes(checkId, [
    ['payment.added', { payment: { id: payId, tender: 'gift_voucher', amount: 2000, voucher_hold_id: holdId } }],
    ['payment.added', { payment: { id: ulid(), tender: 'cash', amount: 1000 } }],
    ['check.closed', {}],
  ]))
  assert.equal((await holdRow(holdId)).status, 'used')
  assert.equal((await voucherRow(v.id)).balance_pence, 3000)
  const pay = (await sql`SELECT tender, amount, voucher_no FROM pos_payments WHERE id = ${payId}`)[0]
  assert.deepEqual([pay.tender, pay.amount, pay.voucher_no], ['gift_voucher', 2000, null])
  // D9: the cash back is at most what was paid in cash.
  const cash = await tillDoes(checkId, [['refund.added', { refund: { id: ulid(), tender: 'cash', amount: 1100, reason: 'Cold' } }]])
  assert.deepEqual([cash[0].ok, cash[0].code], [false, 'voucher_refund'])
  const refundId = ulid()
  allOk(await tillDoes(checkId, [['refund.added', { refund: { id: refundId, tender: 'gift_voucher', payment_id: payId, amount: 500, reason: 'Cold' } }]]))
  await settle(checkId)
  await settle(checkId)
  assert.equal((await voucherRow(v.id)).balance_pence, 3500)
  assert.deepEqual((await historyOf(v.id)).filter(x => x.kind === 'credit').map(x => [x.amount_pence, x.source_kind, x.source_id]), [[500, 'refund', refundId]])
  const more = await tillDoes(checkId, [['refund.added', { refund: { id: ulid(), tender: 'gift_voucher', payment_id: payId, amount: 1600, reason: 'x' } }]])
  assert.deepEqual([more[0].ok, more[0].code], [false, 'voucher_refund'])

  // Taken off an open check: the value goes back.
  const check2 = ulid()
  const pay2 = ulid()
  allOk(await tillDoes(check2, [['check.opened', { mode: 'counter' }], ['line.added', { line: line(1000) }]]))
  const h2 = await call(till, 'POST', '/pos-api/vouchers/holds', { code: v.code, check_id: check2, payment_id: pay2, amount: 1000 })
  allOk(await tillDoes(check2, [['payment.added', { payment: { id: pay2, tender: 'gift_voucher', amount: 1000, voucher_hold_id: h2.json.hold.id } }]]))
  assert.equal((await voucherRow(v.id)).balance_pence, 2500)
  allOk(await tillDoes(check2, [['payment.voided', { payment_id: pay2, reason: 'Wrong voucher' }]]))
  await settle(check2)
  await settle(check2)
  assert.equal((await voucherRow(v.id)).balance_pence, 3500)
  assert.deepEqual((await historyOf(v.id)).filter(x => x.kind === 'credit').map(x => [x.amount_pence, x.source_kind, x.source_id]),
    [[500, 'refund', refundId], [1000, 'payment', 'void:' + pay2]])
  // The same hold can't pay again on this check.
  const again = await tillDoes(check2, [['payment.added', { payment: { id: pay2, tender: 'gift_voucher', amount: 1000, voucher_hold_id: h2.json.hold.id } }]])
  assert.equal(again[0].ok, false)

  // A hold reserved for a check that then closed without it is put back.
  const check3 = ulid()
  allOk(await tillDoes(check3, [['check.opened', { mode: 'counter' }], ['line.added', { line: line(800) }]]))
  const h3 = await holdFor(till, v.code, check3, 800)
  allOk(await tillDoes(check3, [['payment.added', { payment: { id: ulid(), tender: 'cash', amount: 800 } }], ['check.closed', {}]]))
  await settle(check3)
  const r3 = await holdRow(h3.json.hold.id)
  assert.deepEqual([r3.status, r3.release_reason], ['released', 'Not used on the check'])
})

test('a meal paid by gift voucher is not refunded in cash; a sale refund gives back a whole voucher only', async () => {
  const v = await newVoucher(2000)
  const meal = ulid()
  const payId = ulid()
  allOk(await tillDoes(meal, [['check.opened', { mode: 'counter' }], ['line.added', { line: line(2000) }]]))
  const h = await call(till, 'POST', '/pos-api/vouchers/holds', { code: v.code, check_id: meal, payment_id: payId, amount: 2000 })
  allOk(await tillDoes(meal, [['payment.added', { payment: { id: payId, tender: 'gift_voucher', amount: 2000, voucher_hold_id: h.json.hold.id } }], ['check.closed', {}]]))
  const cash = await tillDoes(meal, [['refund.added', { refund: { id: ulid(), tender: 'cash', amount: 500, reason: 'Cold' } }]])
  assert.deepEqual([cash[0].ok, cash[0].code], [false, 'voucher_refund'])
  assert.match(cash[0].error, /refund it to the voucher/)

  // Two vouchers sold for card; one refunded whole, the other spent from and refused.
  const checkId = ulid()
  const s1 = await sell(checkId, { amount: 2500 })
  const s2 = await sell(checkId, { amount: 1000 })
  allOk(await tillDoes(checkId, [
    ['check.opened', { mode: 'counter' }],
    ['voucher.added', addedFor(s1)],
    ['voucher.added', addedFor(s2)],
    ['payment.added', { payment: { id: ulid(), tender: 'card_external', amount: 3500 } }],
    ['check.closed', {}],
  ]))
  await settle(checkId)
  assert.equal((await voucherRow(s2.voucher_id)).status, 'active')
  // Spend 4.00 of the second on another check.
  const code2 = (await sql`SELECT code_secret FROM vouchers WHERE id = ${s2.voucher_id}`)[0].code_secret
  const { unseal } = await import('../src/services/vault.js')
  const other = ulid()
  const payOther = ulid()
  allOk(await tillDoes(other, [['check.opened', { mode: 'counter' }], ['line.added', { line: line(400) }]]))
  const ho = await call(till, 'POST', '/pos-api/vouchers/holds', { code: unseal(code2), check_id: other, payment_id: payOther, amount: 400 })
  allOk(await tillDoes(other, [['payment.added', { payment: { id: payOther, tender: 'gift_voucher', amount: 400, voucher_hold_id: ho.json.hold.id } }]]))
  const spent = await tillDoes(checkId, [['refund.added', { refund: { id: ulid(), tender: 'card_external', amount: 1000, voucher_ids: [s2.voucher_id], reason: 'Not wanted' } }]])
  assert.deepEqual([spent[0].ok, spent[0].code], [false, 'voucher'])
  assert.match(spent[0].error, /has been spent from/)
  // More than the live vouchers allow in money: refused by the check's own rule.
  const over = await tillDoes(checkId, [['refund.added', { refund: { id: ulid(), tender: 'card_external', amount: 100, reason: 'x' } }]])
  assert.deepEqual([over[0].ok, over[0].code], [false, 'voucher_refund'])
  const refundId = ulid()
  allOk(await tillDoes(checkId, [['refund.added', { refund: { id: refundId, tender: 'card_external', amount: 2500, voucher_ids: [s1.voucher_id], reason: 'Not wanted' } }]]))
  const gone = await voucherRow(s1.voucher_id)
  assert.deepEqual([gone.status, gone.balance_pence], ['cancelled', 0])
  const c = (await checkRow(checkId)).state
  assert.equal(c.vouchers.find(x => x.voucher_id === s1.voucher_id).refunded, refundId)
  const twice = await tillDoes(checkId, [['refund.added', { refund: { id: ulid(), tender: 'cash', amount: 2500, voucher_ids: [s1.voucher_id], reason: 'x' } }]])
  assert.equal(twice[0].ok, false)
})

test('an item voucher on its dish: its use taken, the dish kept, the use given back when it comes off', async () => {
  const v = await newVoucher(0, item)
  const checkId = ulid()
  const l1 = line(1250)
  allOk(await tillDoes(checkId, [['check.opened', { mode: 'counter', order_type_id: eatIn.id }], ['line.added', { line: l1 }]]))
  const h = await call(till, 'POST', '/pos-api/vouchers/holds', {
    code: v.code, check_id: checkId, line_ids: [l1.id], amount: 1250,
    check: { order_type_id: eatIn.id, lines: [{ id: l1.id, item_id: dish.id, section_id: dish.section_id, qty: 1, unit_price: 1250 }] },
  })
  assert.equal(h.status, 201, JSON.stringify(h.json))
  const discountId = ulid()
  const disc = { id: discountId, scope: 'line', type: 'amount', value: 1250, line_ids: [l1.id], name: 'Gift voucher', voucher_hold_id: h.json.hold.id }
  // The wrong value for the hold: refused by the sequencer.
  const wrong = await tillDoes(checkId, [['discount.applied', { discount: { ...disc, id: ulid(), value: 1000 } }]])
  assert.deepEqual([wrong[0].ok, wrong[0].code], [false, 'voucher'])
  allOk(await tillDoes(checkId, [['discount.applied', { discount: disc }]]))
  let row = await voucherRow(v.id)
  assert.deepEqual([row.status, row.uses_left], ['used', 0])
  assert.equal((await checkRow(checkId)).total, 0)
  const [d] = await sql`SELECT kind, amount FROM pos_check_discounts WHERE check_id = ${checkId}`
  assert.equal(d.kind, 'voucher')
  const del = await tillDoes(checkId, [['line.deleted', { line_id: l1.id }]])
  assert.deepEqual([del[0].ok, del[0].code], [false, 'voucher'])
  allOk(await tillDoes(checkId, [['discount.removed', { discount_id: discountId }]]))
  await settle(checkId)
  await settle(checkId)
  row = await voucherRow(v.id)
  assert.deepEqual([row.status, row.uses_left, row.balance_pence], ['active', 1, row.face_value_pence])
  assert.deepEqual((await historyOf(v.id)).filter(x => x.kind === 'credit').map(x => [x.uses, x.source_kind, x.source_id]), [[1, 'hold', h.json.hold.id]])
})

test('a hold taken out at one venue is refused at another; what is held there is not left for the other', async () => {
  const v = await newVoucher(3000)
  const here = ulid()
  allOk(await tillDoes(here, [['check.opened', { mode: 'counter' }], ['line.added', { line: line(2000) }]]))
  const h = await holdFor(till, v.code, here, 2000)
  assert.equal(h.status, 201)
  const till3 = await linkDevice(owner, venue2.id, { kind: 'terminal', name: 'Quay till' })
  const there = ulid()
  allOk(await tillDoes(there, [['check.opened', { mode: 'counter' }], ['line.added', { line: line(2000) }]], { device: till3, staff: staff2.id }))
  const r = await tillDoes(there, [['payment.added', { payment: { id: h.json.hold.payment_id, tender: 'gift_voucher', amount: 2000, voucher_hold_id: h.json.hold.id } }]], { device: till3, staff: staff2.id })
  assert.deepEqual([r[0].ok, r[0].code], [false, 'voucher'])
  assert.match(r[0].error, /another venue/)
  const short = await holdFor(till3, v.code, there, 2000)
  assert.deepEqual([short.status, short.json.error], [409, 'Only £10.00 is left on this voucher'])
  // Tenant B's till never finds A's hold.
  const b = ulid()
  allOk(await tillDoes(b, [['check.opened', { mode: 'counter' }], ['line.added', { line: { ...line(2000), item_id: crypto.randomUUID(), section_id: null } }]], { device: bTill, staff: bStaff.id }))
  const theirs = await tillDoes(b, [['payment.added', { payment: { id: h.json.hold.payment_id, tender: 'gift_voucher', amount: 2000, voucher_hold_id: h.json.hold.id } }]], { device: bTill, staff: bStaff.id })
  assert.deepEqual([theirs[0].ok, theirs[0].code], [false, 'voucher'])
  assert.match(theirs[0].error, /wasn't found/)
  assert.equal((await holdRow(h.json.hold.id)).status, 'reserved', 'still A\'s to use')
})

test('a hold past its time that the minute job hasn\'t released is still taken (D28); Other voucher keeps a number, never a code', async () => {
  const v = await newVoucher(2000)
  const checkId = ulid()
  const payId = ulid()
  allOk(await tillDoes(checkId, [['check.opened', { mode: 'counter' }], ['line.added', { line: line(2500) }]]))
  const h = await call(till2, 'POST', '/pos-api/vouchers/holds', { code: v.code, check_id: checkId, payment_id: payId, amount: 2000 })
  await sql`UPDATE voucher_holds SET expires_at = now() - interval '5 minutes' WHERE id = ${h.json.hold.id}`
  allOk(await tillDoes(checkId, [['payment.added', { payment: { id: payId, tender: 'gift_voucher', amount: 2000, voucher_hold_id: h.json.hold.id } }]]))
  assert.equal((await voucherRow(v.id)).balance_pence, 0)
  const whole = await tillDoes(checkId, [['payment.added', { payment: { id: ulid(), tender: 'voucher', amount: 500, voucher_no: v.code } }]])
  assert.equal(whole[0].ok, false)
  assert.match(whole[0].error, /whole voucher code/)
  const otherId = ulid()
  allOk(await tillDoes(checkId, [['payment.added', { payment: { id: otherId, tender: 'voucher', amount: 500, voucher_no: v.code.slice(-4).toLowerCase() } }], ['check.closed', {}]]))
  const [p] = await sql`SELECT tender, voucher_no FROM pos_payments WHERE id = ${otherId}`
  assert.deepEqual([p.tender, p.voucher_no], ['voucher', v.code.slice(-4)])
  const kept = await sql`SELECT payload::text AS p FROM pos_events WHERE check_id = ${checkId}
                         UNION ALL SELECT payload::text FROM pos_event_rejections WHERE check_id = ${checkId}`
  assert.ok(kept.length >= 4)
  assert.ok(kept.every(e => !e.p.includes(v.code.replace(/-/g, '')) && !e.p.includes(v.code)), 'no code in the events, nor in the refused ones')
})

test('the minute job settles checks whose vouchers changed since; another tenant\'s run leaves A alone', async () => {
  const checkId = ulid()
  const s = await sell(checkId)
  allOk(await tillDoes(checkId, [
    ['check.opened', { mode: 'counter' }],
    ['voucher.added', addedFor(s)],
    ['payment.added', { payment: { id: ulid(), tender: 'cash', amount: 2500 } }],
    ['check.closed', {}],
  ]))
  // As if the settle after the events never ran: once it has, put its key back to before.
  await routeSettled(checkId)
  await sql`UPDATE pos_checks SET voucher_settled_key = NULL WHERE id = ${checkId}`
  assert.deepEqual(await sweepVoucherChecks({ tenantId: ids.b }), { checks: 0, failed: 0 })
  assert.equal((await checkRow(checkId)).voucher_settled_key, null)
  const out = await sweepVoucherChecks({ tenantId: ids.a })
  assert.ok(out.checks >= 1 && out.failed === 0, JSON.stringify(out))
  const row = await checkRow(checkId)
  assert.equal(row.voucher_settled_key, 'closed:' + row.last_seq)
  assert.equal((await voucherRow(s.voucher_id)).status, 'active')
  assert.equal((await historyOf(s.voucher_id)).length, 1, 'activated once')
  // Nothing left to do: the next run finds no check of this one's.
  await sweepVoucherChecks({ tenantId: ids.a })
  assert.equal((await sweepVoucherChecks({ tenantId: ids.a })).checks, 0)
})

test('a payment refunded against, or paying for vouchers sold and kept, is not taken off; the voucher is credited once (T1 review fixes F1, F6)', async () => {
  // F1: a gift voucher payment with a refund to it can't be voided as well.
  const v = await newVoucher(5000)
  const checkId = ulid()
  const payId = ulid()
  allOk(await tillDoes(checkId, [['check.opened', { mode: 'counter' }], ['line.added', { line: line(3000) }]]))
  const h = await holdFor(till, v.code, checkId, 2000, { payment_id: payId })
  assert.equal(h.status, 201, JSON.stringify(h.json))
  allOk(await tillDoes(checkId, [
    ['payment.added', { payment: { id: payId, tender: 'gift_voucher', amount: 2000, voucher_hold_id: h.json.hold.id } }],
    ['payment.added', { payment: { id: ulid(), tender: 'cash', amount: 1000 } }],
    ['check.closed', {}],
  ]))
  const refundId = ulid()
  allOk(await tillDoes(checkId, [['refund.added', { refund: { id: refundId, tender: 'gift_voucher', payment_id: payId, amount: 500, reason: 'Cold' } }]]))
  allOk(await tillDoes(checkId, [['check.reopened', { reason: 'Wrong tender' }]]))
  const voided = await tillDoes(checkId, [['payment.voided', { payment_id: payId, reason: 'Wrong voucher' }]])
  assert.deepEqual([voided[0].ok, voided[0].code], [false, 'refunded'])
  await settle(checkId)
  await settle(checkId)
  assert.equal((await voucherRow(v.id)).balance_pence, 3500, 'the refund only, never the payment as well')
  assert.deepEqual((await historyOf(v.id)).filter(x => x.kind === 'credit').map(x => [x.amount_pence, x.source_kind, x.source_id]), [[500, 'refund', refundId]])

  // F6: the money that paid for a voucher sold and kept can't be taken off; other money can.
  const sale = ulid()
  const s = await sell(sale, { amount: 2500 })
  const cashId = ulid()
  const cardId = ulid()
  allOk(await tillDoes(sale, [
    ['check.opened', { mode: 'counter' }],
    ['line.added', { line: line(500) }],
    ['voucher.added', addedFor(s)],
    ['payment.added', { payment: { id: cashId, tender: 'cash', amount: 2500 } }],
    ['payment.added', { payment: { id: cardId, tender: 'card_external', amount: 500 } }],
    ['check.closed', {}],
  ]))
  await routeSettled(sale)
  assert.equal((await voucherRow(s.voucher_id)).status, 'active')
  allOk(await tillDoes(sale, [['check.reopened', { reason: 'Wrong tender' }]]))
  const off = await tillDoes(sale, [['payment.voided', { payment_id: cashId, reason: 'Wrong tender' }]])
  assert.deepEqual([off[0].ok, off[0].code], [false, 'voucher_money'])
  // A card machine payment the till would take off: refused before any money goes back to the card.
  const cardSale = crypto.randomUUID()
  const row = await checkRow(sale)
  const st = { ...row.state, payments: row.state.payments.map(p => (p.id === cashId ? { ...p, tender: 'card_integrated', card_payment_id: cardSale } : p)) }
  await sql`UPDATE pos_checks SET state = ${sql.json(st)} WHERE id = ${sale}`
  const back = await call(till, 'POST', '/pos-api/card/refunds', { sale_id: cardSale, check_id: sale, refund_id: ulid(), amount: 2500, staff_id: staffId, purpose: 'void' })
  assert.deepEqual([back.status, back.json?.code], [409, 'voucher_money'], JSON.stringify(back.json))
  await sql`UPDATE pos_checks SET state = ${sql.json(row.state)} WHERE id = ${sale}`
  // The card's £5 is not needed for the voucher: it comes off.
  allOk(await tillDoes(sale, [['payment.voided', { payment_id: cardId, reason: 'Wrong tender' }]]))
})

test('the settle decides each sale from the check read again under its voucher\'s lock: a sale going on meanwhile is not released (T1 review fix F2)', async () => {
  // An open check with no gift voucher on it yet (the settle after its batch passes it by).
  const checkId = ulid()
  allOk(await tillDoes(checkId, [['check.opened', { mode: 'counter' }], ['line.added', { line: line(1000) }]]))
  // A sale reserved for it, and the check closed as the settle first reads it.
  const s = await sell(checkId)
  await sql`UPDATE pos_checks SET status = 'closed' WHERE id = ${checkId}`
  const row = await checkRow(checkId)
  // A batch that opens the check again and puts the sale on it, holding the voucher's row as the sequencer does.
  let go
  const gate = new Promise(r => { go = r })
  let locked
  const lockedNow = new Promise(r => { locked = r })
  const batch = sql.begin(async t => {
    await t`SELECT id FROM vouchers WHERE id = ${s.voucher_id} FOR UPDATE`
    await t`UPDATE pos_checks SET status = 'open', state = ${t.json({ ...row.state, vouchers: [{ ...addedFor(s).voucher, locked: false }] })} WHERE id = ${checkId}`
    await t`UPDATE voucher_issues SET status = 'on_check' WHERE id = ${s.issue_id}`
    locked()
    await gate
  })
  await lockedNow
  const settling = settle(checkId)
  // The settle has read the check (closed, no sale) and now waits on the voucher's row.
  await new Promise(r => setTimeout(r, 400))
  go()
  await batch
  const out = await settling
  assert.equal(out.released, 0, 'not released: the check read again shows it on the check')
  assert.equal((await issueRow(s.issue_id)).status, 'on_check')
  assert.equal((await voucherRow(s.voucher_id)).status, 'pending')
})

test('the office can\'t cancel a voucher while its sale is on a check being paid (T1 review fix F3)', async () => {
  const checkId = ulid()
  const s = await sell(checkId)
  allOk(await tillDoes(checkId, [['check.opened', { mode: 'counter' }], ['voucher.added', addedFor(s)]]))
  assert.equal((await issueRow(s.issue_id)).status, 'on_check')
  const no = await owner.post(`/api/vouchers/${s.voucher_id}/cancel`, { reason: 'Sold by mistake', confirm: 'CANCEL' })
  assert.deepEqual([no.status, no.json?.code], [409, 'on_check'], JSON.stringify(no.json))
  assert.equal((await voucherRow(s.voucher_id)).status, 'pending')
  // Paid and closed, it is active: the office can cancel it then, and the till's sale refund is the way to give the money back.
  allOk(await tillDoes(checkId, [['payment.added', { payment: { id: ulid(), tender: 'cash', amount: 2500 } }], ['check.closed', {}]]))
  await routeSettled(checkId)
  assert.equal((await voucherRow(s.voucher_id)).status, 'active')
  await ok(owner.post(`/api/vouchers/${s.voucher_id}/cancel`, { reason: 'Sold by mistake', confirm: 'CANCEL' }))
  assert.equal((await voucherRow(s.voucher_id)).status, 'cancelled')
})

test('a till refund to a gift voucher that expired since: credited and lapsed again; Extend gives both lapses back (T1 review fix F4)', async () => {
  const v = await newVoucher(5000)
  const checkId = ulid()
  const payId = ulid()
  allOk(await tillDoes(checkId, [['check.opened', { mode: 'counter' }], ['line.added', { line: line(2000) }]]))
  const h = await holdFor(till, v.code, checkId, 2000, { payment_id: payId })
  allOk(await tillDoes(checkId, [
    ['payment.added', { payment: { id: payId, tender: 'gift_voucher', amount: 2000, voucher_hold_id: h.json.hold.id } }],
    ['check.closed', {}],
  ]))
  await routeSettled(checkId)
  assert.equal((await voucherRow(v.id)).balance_pence, 3000)
  // It expires with £30 on it.
  await sql`UPDATE vouchers SET expires_at = now() - interval '1 minute' WHERE id = ${v.id}`
  await sweepVouchers({ tenantId: ids.a })
  let row = await voucherRow(v.id)
  assert.deepEqual([row.status, row.balance_pence], ['expired', 0])
  // £5 of the meal refunded to it: credited and lapsed again at once.
  const refundId = ulid()
  allOk(await tillDoes(checkId, [['refund.added', { refund: { id: refundId, tender: 'gift_voucher', payment_id: payId, amount: 500, reason: 'Cold' } }]]))
  await settle(checkId)
  row = await voucherRow(v.id)
  assert.deepEqual([row.status, row.balance_pence], ['expired', 0])
  const tail = (await historyOf(v.id)).slice(-2)
  assert.deepEqual(tail.map(x => [x.kind, x.amount_pence, x.source_kind]), [['credit', 500, 'refund'], ['expire', -500, 'expiry']])
  // Extend: the first lapse and the refund's both come back.
  const until = new Date(Date.now() + 60 * 86400_000).toISOString().slice(0, 10)
  await ok(owner.post(`/api/vouchers/${v.id}/extend`, { expires_on: until, reason: 'Goodwill' }))
  row = await voucherRow(v.id)
  assert.deepEqual([row.status, row.balance_pence], ['active', 3500])
})

test('T2: the till\'s config offers the gift voucher tender and the designs on sale at the till here; off, what was sold can still be taken', async () => {
  const cfgOf = async d => {
    const res = await call(d, 'GET', '/pos-api/config')
    assert.equal(res.status, 200, JSON.stringify(res.json))
    return res.json
  }
  const label = (await ok(owner.get('/api/vouchers/settings'))).settings.tender_label
  let cfg = await cfgOf(till)
  assert.equal(cfg.vouchers.on, true)
  assert.equal(cfg.vouchers.tender_label, label)
  const tender = cfg.settings.tenders.find(t => t.key === 'gift_voucher')
  assert.deepEqual(tender, { key: 'gift_voucher', label, enabled: true }, 'named by the vouchers settings')
  const listed = cfg.vouchers.designs.map(d => d.id)
  assert.ok(listed.includes(money.id) && listed.includes(item.id), JSON.stringify(listed))
  const m = cfg.vouchers.designs.find(d => d.id === money.id)
  assert.deepEqual(Object.keys(m).sort(), ['id', 'kind', 'name', 'product'])
  assert.ok(Array.isArray(m.product.amounts) && m.product.sell.till)

  // A design not sold at the till, or valid at another venue only, isn't listed; the venue's own still are.
  const [was] = await sql`SELECT product FROM voucher_designs WHERE id = ${item.id}`
  const [moneyWas] = await sql`SELECT product FROM voucher_designs WHERE id = ${money.id}`
  try {
    await sql`UPDATE voucher_designs SET product = jsonb_set(product, '{sell,till}', 'false') WHERE id = ${item.id}`
    await sql`UPDATE voucher_designs SET product = jsonb_set(product, '{venue_ids}', jsonb_build_array(${venue2.id}::text)) WHERE id = ${money.id}`
    cfg = await cfgOf(till)
    assert.deepEqual(cfg.vouchers.designs.filter(d => d.id === item.id || d.id === money.id), [])
    const there = await linkDevice(owner, venue2.id, { kind: 'terminal', name: 'Quayside till' })
    assert.ok((await cfgOf(there)).vouchers.designs.some(d => d.id === money.id), 'valid at Quayside: its till lists it')
  } finally {
    await sql`UPDATE voucher_designs SET product = ${sql.json(was.product)} WHERE id = ${item.id}`
    await sql`UPDATE voucher_designs SET product = ${sql.json(moneyWas.product)} WHERE id = ${money.id}`
  }

  // Switched off: nothing to sell, but the vouchers sold can still be taken.
  try {
    await sql`UPDATE voucher_settings SET enabled = false WHERE tenant_id = ${ids.a}`
    cfg = await cfgOf(till)
    assert.equal(cfg.vouchers.on, false)
    assert.deepEqual(cfg.vouchers.designs, [])
    assert.ok(cfg.settings.tenders.some(t => t.key === 'gift_voucher'), 'vouchers sold before stay spendable')
  } finally {
    await sql`UPDATE voucher_settings SET enabled = true WHERE tenant_id = ${ids.a}`
  }

  // Tenant B: vouchers never on and none sold: no block and no tender.
  const theirs = await cfgOf(bTill)
  assert.equal(theirs.vouchers, null)
  assert.ok(!theirs.settings.tenders.some(t => t.key === 'gift_voucher'))
})

test('the minute job releases a late hold or sale on an open cloud check that doesn\'t name it; one the check names waits (T2 review fix F1)', async () => {
  const checkId = ulid()
  allOk(await tillDoes(checkId, [['check.opened', { mode: 'counter' }], ['line.added', { line: line(3000) }]]))
  // A hold whose reply the till lost, or that it left after a refusal: the check is in the cloud, no payment names it.
  const v = await newVoucher(2000)
  const lost = await holdFor(till, v.code, checkId, 2000)
  assert.equal(lost.status, 201, JSON.stringify(lost.json))
  // One the check names (as a payment the sequencer hasn't marked used yet would): left alone.
  const v2 = await newVoucher(2000)
  const named = await holdFor(till, v2.code, checkId, 1000)
  assert.equal(named.status, 201, JSON.stringify(named.json))
  await sql`UPDATE pos_checks SET state = jsonb_set(state, '{payments}', COALESCE(state->'payments', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('id', ${ulid()}::text, 'tender', 'gift_voucher', 'amount', 1000, 'voucher_hold_id', ${named.json.hold.id}::text)))
             WHERE id = ${checkId}`
  // A sale reserved for the check that never went on it.
  const s = await sell(checkId)
  await sql`UPDATE voucher_holds SET expires_at = now() - interval '1 minute' WHERE id IN (${lost.json.hold.id}, ${named.json.hold.id})`
  await sql`UPDATE voucher_issues SET expires_at = now() - interval '1 minute' WHERE id = ${s.issue_id}`
  // Before its time nothing goes; tenant B's run leaves A's alone.
  await sweepVouchers({ tenantId: ids.b })
  assert.equal((await holdRow(lost.json.hold.id)).status, 'reserved')
  const out = await sweepVouchers({ tenantId: ids.a })
  assert.ok(out.holds >= 1 && out.issues >= 1, JSON.stringify(out))
  const h = await holdRow(lost.json.hold.id)
  assert.deepEqual([h.status, h.release_reason], ['released', 'Not used in time'])
  assert.equal((await holdRow(named.json.hold.id)).status, 'reserved', 'the check names it: its close settles it')
  const i = await issueRow(s.issue_id)
  assert.deepEqual([i.status, i.release_reason], ['released', 'Not on a check in time'])
  // The voucher's money is free again: a new hold takes all of it.
  const again = await holdFor(till, v.code, checkId, 2000)
  assert.equal(again.status, 201, JSON.stringify(again.json))
  assert.equal((await call(till, 'POST', `/pos-api/vouchers/holds/${again.json.hold.id}/release`, {})).status, 200)
})

test('the closed checks list carries vouchers sold, so the till shows what was taken (T2 review fix F7)', async () => {
  const checkId = ulid()
  const s = await sell(checkId)
  allOk(await tillDoes(checkId, [
    ['check.opened', { mode: 'counter' }],
    ['line.added', { line: line(1000) }],
    ['voucher.added', addedFor(s)],
    ['payment.added', { payment: { id: ulid(), tender: 'cash', amount: 3500 } }],
    ['check.closed', {}],
  ]))
  await routeSettled(checkId)
  const res = await call(till, 'GET', '/pos-api/checks?status=closed')
  assert.equal(res.status, 200, JSON.stringify(res.json))
  const row = res.json.find(c => c.id === checkId)
  assert.ok(row, 'listed')
  assert.deepEqual([row.total, row.vouchers_pence, row.paid], [1000, 2500, 3500])
})
