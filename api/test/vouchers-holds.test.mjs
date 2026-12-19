// Holds, issues and the sequencer's store: the device side of gift vouchers
// (gift vouchers step V6, migration 330; docs/VOUCHERS.md 5, 6.1 to 6.4,
// 6.6, 10, 13, 14): a till and a kiosk look a code up (the kiosk sees
// spendable facts only, the till also the recipient's first name); holds
// racing on one voucher never take more than it has; an item voucher's hold
// takes covered lines; keep (a kiosk's to 24 hours), release twice; another
// device's or another tenant's hold refused; a till's voucher sale, digital
// (made pending) and a printed card (taken from inactive), and taking it off;
// the office's cancel, hold and new code release the voucher's holds, and an
// adjust does when what is left would no longer cover them (V6 review fixes);
// wrong codes counted in Postgres lock a device out across processes, also
// when sent at once (V6 review fixes), and are answered alike; another
// tenant's code is unknown; the store's
// loadForEvent() and useForEvent() (a hold used once, an issue on the check,
// a sale refund cancelling, each replayed); the minute job releasing late
// holds and sales whose check never reached the cloud and expiring vouchers,
// never one with a live hold.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { linkDevice } from './support/devices.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { withTenant } from '../src/config/db.js'
import { seal, unseal } from '../src/services/vault.js'
import {
  codeHash, loadForEvent, useForEvent, sweepVouchers, WRONG_CODE, DEVICE_TRIES, KEEP_HOURS, HOLD_MINUTES,
  addHistory, pageToken, tokenHash,
} from '../src/services/voucherSvc.js'
import { voucherPageData, voucherQrPng } from '../src/services/voucherPage.js'
import { voucherNeed, voucherProblem, codeFrom, codeHint, formatCode, GIFT_TENDER } from '../../shared/vouchers.js'
import { ulid } from '../../shared/pos/ids.js'

let ids, mine, owner, bOwner, money, item, eatIn, dish
let till, till2, kiosk, bTill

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
const holdRow = id => sql`SELECT * FROM voucher_holds WHERE id = ${id}`.then(r => r[0])
const issueRow = id => sql`SELECT * FROM voucher_issues WHERE id = ${id}`.then(r => r[0])
const voucherRow = id => sql`SELECT * FROM vouchers WHERE id = ${id}`.then(r => r[0])
const historyOf = id => sql`SELECT kind, amount_pence, uses, source_kind, source_id, note FROM voucher_history WHERE voucher_id = ${id} ORDER BY created_at, id`
/** A voucher of tenant A whose code the office is shown: { id, code }. */
async function newVoucher(amount = 5000, design = money) {
  const out = await ok(owner.post('/api/vouchers/issue', { design_id: design.id, amount_pence: design.kind === 'item' ? undefined : amount, count: 1, paid_by: 'cash' }))
  return { id: out.vouchers[0].id, code: out.vouchers[0].code }
}
const hold = (d, code, amount, over = {}) => call(d, 'POST', '/pos-api/vouchers/holds', { code, check_id: ulid(), payment_id: ulid(), amount, ...over })
/** A printed card of tenant A, made inactive as a batch makes it (V4's makeCards()), with face 0 or a fixed value: { id, code }. */
async function newCard(face = 0) {
  const code = codeFrom([...globalThis.crypto.getRandomValues(new Uint8Array(15))].map(b => b & 31))
  const [{ voucher_seq: n }] = await sql`UPDATE voucher_settings SET voucher_seq = voucher_seq + 1 WHERE tenant_id = ${ids.a} RETURNING voucher_seq`
  const [row] = await sql`
    INSERT INTO vouchers (tenant_id, voucher_no, design_id, kind, form, status, code_hash, code_hint, code_secret, face_value_pence, balance_pence, currency)
    VALUES (${ids.a}, ${'V' + String(n).padStart(8, '0')}, ${money.id}, 'money', 'card', 'inactive', ${codeHash(code)}, ${codeHint(code)}, ${seal(code)}, ${face}, 0, 'GBP')
    RETURNING id`
  return { id: row.id, code: formatCode(code) }
}
/** A check the cloud has: opened on A's till through POST /pos-api/events. */
async function cloudCheck() {
  const id = ulid()
  const res = await call(till, 'POST', '/pos-api/events', { events: [{ id: ulid(), type: 'check.opened', payload: { mode: 'counter' }, check_id: id, staff_id: mine.ids.staff, client_at: new Date().toISOString() }] })
  assert.equal(res.status, 200, JSON.stringify(res.json))
  assert.ok(res.json.results[0].ok, JSON.stringify(res.json.results))
  return id
}
/** Clear a device's tries (as their window passing would). */
const clearTries = d => sql`DELETE FROM voucher_tries WHERE key = ${'device:' + d.device_id}`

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
  till = await linkDevice(owner, mine.ids.venue, { kind: 'terminal', name: 'Gift till 1' })
  till2 = await linkDevice(owner, mine.ids.venue, { kind: 'terminal', name: 'Gift till 2' })
  kiosk = await linkDevice(owner, mine.ids.venue, { kind: 'kiosk', name: 'Gift kiosk' })
  // Tenant B: a venue and a till of its own.
  const bVenue = await ok(bOwner.post('/api/venues', { name: 'Harbour', slug: 'harbour-v6', timezone: 'Europe/London', currency: 'GBP' }))
  bTill = await linkDevice(bOwner, bVenue.id, { kind: 'terminal', name: 'Their till' })
})
after(async () => { await closeApp() })

test('look-up: a till sees the balance, expiry and the recipient\'s first name; a kiosk only what it can take', async () => {
  const out = await ok(owner.post('/api/vouchers/issue', {
    design_id: money.id, amount_pence: 5000, count: 1, paid_by: 'cash', recipient: { name: 'Sam Smith' },
  }))
  const code = out.vouchers[0].code
  await ok(hold(till2, code, 1000))
  const t = await call(till, 'POST', '/pos-api/vouchers/lookup', { code })
  assert.equal(t.status, 200, JSON.stringify(t.json))
  const v = t.json.voucher
  assert.equal(v.can_spend, true)
  assert.equal(v.problem, null)
  assert.deepEqual([v.balance_pence, v.available_pence, v.held_pence, v.face_value_pence], [5000, 4000, 1000, 5000], 'another till\'s hold is held')
  assert.equal(v.recipient_first_name, 'Sam')
  assert.equal(v.code_hint, code.slice(-4))
  assert.ok(v.expires_on && v.voucher_no && v.design_name, 'expiry, number and design')
  assert.equal(v.valid_at, null, 'every venue')
  assert.equal(JSON.stringify(t.json).includes(code.replace(/-/g, '')), false, 'never the code')
  const k = await call(kiosk, 'POST', '/pos-api/vouchers/lookup', { code: code.replace(/-/g, ' ').toLowerCase(), total: 1500 })
  assert.equal(k.status, 200, JSON.stringify(k.json))
  assert.deepEqual(k.json.voucher, {
    code_hint: code.slice(-4), kind: 'money', form: 'digital', state: 'active', can_spend: true, problem: null,
    available_pence: 4000, uses_available: null, take_pence: 1500, left_after_pence: 2500,
  }, 'a kiosk: spendable facts only, no balance, no name, no number')
  // The code in the QR (MV1.) works too, and an item voucher can't be spent on the kiosk.
  const it = await newVoucher(0, item)
  const ki = await call(kiosk, 'POST', '/pos-api/vouchers/lookup', { code: 'MV1.' + it.code.replace(/-/g, '') })
  assert.equal(ki.json.voucher.can_spend, false)
  assert.equal(ki.json.voucher.problem, 'Item vouchers can be used at the till only')
  const ti = await call(till, 'POST', '/pos-api/vouchers/lookup', { code: it.code, order_type_id: eatIn.id })
  assert.equal(ti.json.voucher.can_spend, true)
  assert.equal(ti.json.voucher.uses_available, 1)
  assert.deepEqual(ti.json.voucher.item.item_ids, item.product.item.item_ids, 'what it covers, for the till to pick lines')
  assert.equal((await call(till, 'POST', '/pos-api/vouchers/lookup', { code: it.code, order_type_id: '00000000-0000-0000-0000-000000000002' })).json.voucher.problem,
    'This voucher can\'t be used for this order type')
})

test('two holds racing on one voucher never take more than it has (the voucher\'s row lock)', async () => {
  const v = await newVoucher(5000)
  // Eight reserves of £20 at once from two tills: only two fit in £50.
  const tries = await Promise.all(Array.from({ length: 8 }, (_, i) => hold(i % 2 ? till : till2, v.code, 2000)))
  const made = tries.filter(r => r.status === 201)
  assert.equal(made.length, 2, JSON.stringify(tries.map(r => [r.status, r.json?.error])))
  for (const r of tries.filter(r => r.status !== 201)) {
    assert.equal(r.status, 409)
    assert.equal(r.json.error, 'Only £10.00 is left on this voucher')
  }
  const [{ held }] = await sql`SELECT COALESCE(sum(amount_pence), 0)::int AS held FROM voucher_holds WHERE voucher_id = ${v.id} AND status = 'reserved'`
  assert.equal(held, 4000)
  assert.equal(made[0].json.hold.label, 'Gift voucher ...' + v.code.slice(-4) + ' (£30.00 left)')
  // What is left can still be held, and no more.
  assert.equal((await hold(till, v.code, 1001)).status, 409)
  assert.equal((await hold(till, v.code, 1000)).status, 201)
  const none = await hold(till, v.code, 100)
  assert.deepEqual([none.status, none.json.error], [409, 'This voucher is being used on another order'])
  // Nothing on the balance moved: holds only reserve.
  assert.equal((await voucherRow(v.id)).balance_pence, 5000)
})

test('a reserve sent again finds its hold; another payment on the same check can\'t take it', async () => {
  const v = await newVoucher(5000)
  const body = { code: v.code, check_id: ulid(), payment_id: ulid(), amount: 1500 }
  const first = await call(till, 'POST', '/pos-api/vouchers/holds', body)
  assert.equal(first.status, 201)
  const again = await call(till, 'POST', '/pos-api/vouchers/holds', body)
  assert.equal(again.status, 200, 'the same hold, not a second one')
  assert.equal(again.json.hold.id, first.json.hold.id)
  const other = await call(till, 'POST', '/pos-api/vouchers/holds', { ...body, amount: 1000 })
  assert.deepEqual([other.status, other.json.code], [409, 'payment_taken'])
  assert.equal(Number((await sql`SELECT count(*) FROM voucher_holds WHERE voucher_id = ${v.id}`)[0].count), 1)
})

test('an item voucher\'s hold takes covered lines of the check as the till sends them, once, at the till only', async () => {
  const v = await newVoucher(0, item)
  const l1 = ulid()
  const l2 = ulid()
  const check = { order_type_id: eatIn.id, lines: [
    { id: l1, item_id: dish.id, section_id: dish.section_id, qty: 1, unit_price: 1250 },
    { id: l2, item_id: dish.id, section_id: dish.section_id, qty: 1, unit_price: 1250 },
  ] }
  const checkId = ulid()
  const r = await call(till, 'POST', '/pos-api/vouchers/holds', { code: v.code, check_id: checkId, line_ids: [l1, l2], amount: 2500, check })
  assert.equal(r.status, 201, JSON.stringify(r.json))
  assert.deepEqual([r.json.hold.kind, r.json.hold.uses, r.json.hold.amount, r.json.hold.payment_id], ['item', 1, 2500, null])
  assert.deepEqual(r.json.hold.line_ids, [l1, l2])
  assert.equal(r.json.hold.label, 'Gift voucher: ' + item.product.item.label)
  // Used once: a second hold has no use left; more than the dishes' price is refused.
  const v2 = await newVoucher(0, item)
  const over = await call(till, 'POST', '/pos-api/vouchers/holds', { code: v2.code, check_id: ulid(), line_ids: [l1], amount: 1300, check })
  assert.deepEqual([over.status, over.json.error], [422, 'The voucher takes off at most £12.50 here'])
  const taken = await call(till, 'POST', '/pos-api/vouchers/holds', { code: v2.code, check_id: checkId, line_ids: [l1], amount: 1250, check })
  assert.deepEqual([taken.status, taken.json.error], [409, 'That dish has a gift voucher on it already'])
  const twice = await call(till, 'POST', '/pos-api/vouchers/holds', { code: v.code, check_id: ulid(), line_ids: [l1], amount: 1250, check })
  assert.deepEqual([twice.status, twice.json.error], [409, 'This voucher is being used on another order'])
  const wrongType = await call(till, 'POST', '/pos-api/vouchers/holds', { code: v2.code, check_id: ulid(), line_ids: [l1], amount: 1250, check: { ...check, order_type_id: null } })
  assert.deepEqual([wrongType.status, wrongType.json.error], [409, 'This voucher can\'t be used for this order type'])
  const onKiosk = await call(kiosk, 'POST', '/pos-api/vouchers/holds', { code: v2.code, check_id: ulid(), line_ids: [l1], amount: 1250, check })
  assert.equal(onKiosk.status, 403)
  // An item voucher isn't a payment, and a money voucher takes no dishes off.
  const asPayment = await hold(till, v2.code, 1250)
  assert.deepEqual([asPayment.status, asPayment.json.code], [422, 'kind'])
  const m = await newVoucher(1000)
  const asDish = await call(till, 'POST', '/pos-api/vouchers/holds', { code: m.code, check_id: ulid(), line_ids: [l1], amount: 500, check })
  assert.deepEqual([asDish.status, asDish.json.code], [422, 'kind'])
})

test('keep: a kiosk\'s hold runs 30 minutes, kept to 24 hours from when it was taken; keeping again changes nothing', async () => {
  const v = await newVoucher(5000)
  const r = await hold(kiosk, v.code, 2000)
  assert.equal(r.status, 201, JSON.stringify(r.json))
  const h0 = await holdRow(r.json.hold.id)
  assert.equal(h0.channel, 'kiosk')
  assert.equal(h0.staff_id, null)
  assert.equal(Math.round((h0.expires_at - h0.reserved_at) / 60_000), HOLD_MINUTES.kiosk)
  const k = await call(kiosk, 'POST', `/pos-api/vouchers/holds/${h0.id}/keep`, {})
  assert.equal(k.status, 200, JSON.stringify(k.json))
  const h1 = await holdRow(h0.id)
  assert.equal(Math.round((h1.expires_at - h1.reserved_at) / 3_600_000), KEEP_HOURS)
  assert.ok(h1.kept_at)
  await ok(call(kiosk, 'POST', `/pos-api/vouchers/holds/${h0.id}/keep`, {}))
  const h2 = await holdRow(h0.id)
  assert.equal(h2.expires_at.getTime(), h1.expires_at.getTime(), 'never past 24 hours from the reserve')
  assert.equal(h2.kept_at.getTime(), h1.kept_at.getTime())
  // A till's hold runs 2 hours.
  const t = await hold(till, v.code, 1000)
  const th = await holdRow(t.json.hold.id)
  assert.equal(Math.round((th.expires_at - th.reserved_at) / 60_000), HOLD_MINUTES.till)
  // A hold put back can't be kept.
  await ok(call(kiosk, 'POST', `/pos-api/vouchers/holds/${h0.id}/release`, {}))
  const late = await call(kiosk, 'POST', `/pos-api/vouchers/holds/${h0.id}/keep`, {})
  assert.deepEqual([late.status, late.json.error], [409, 'This gift voucher was put back: scan it again'])
})

test('release: put back once, and a release sent again is fine; the value is free again', async () => {
  const v = await newVoucher(2000)
  const r = await hold(till, v.code, 2000)
  assert.equal((await hold(till2, v.code, 500)).status, 409, 'all of it held')
  const first = await call(till, 'POST', `/pos-api/vouchers/holds/${r.json.hold.id}/release`, {})
  assert.equal(first.status, 200)
  assert.equal(first.json.hold.status, 'released')
  assert.equal(first.json.hold.release_reason, 'Put back at the till')
  const again = await call(till, 'POST', `/pos-api/vouchers/holds/${r.json.hold.id}/release`, {})
  assert.equal(again.status, 200)
  assert.equal(again.json.hold.released_at, first.json.hold.released_at, 'nothing changed the second time')
  assert.equal((await hold(till2, v.code, 2000)).status, 201, 'free again')
})

test('another device\'s or another tenant\'s hold is refused; another tenant\'s code is unknown', async () => {
  const v = await newVoucher(3000)
  const r = await hold(till, v.code, 1000)
  const id = r.json.hold.id
  for (const [d, what] of [[till2, 'another till'], [kiosk, 'a kiosk'], [bTill, 'another tenant\'s till']]) {
    const rel = await call(d, 'POST', `/pos-api/vouchers/holds/${id}/release`, {})
    assert.equal(rel.status, 404, what)
    assert.equal((await call(d, 'POST', `/pos-api/vouchers/holds/${id}/keep`, {})).status, 404, what)
  }
  assert.equal((await holdRow(id)).status, 'reserved', 'still held')
  for (const bad of ['not-a-uuid', '00000000-0000-0000-0000-000000000000']) {
    assert.equal((await call(till, 'POST', `/pos-api/vouchers/holds/${bad}/release`, {})).status, 404)
  }
  // Tenant B's till never finds tenant A's voucher by its code.
  const theirs = await call(bTill, 'POST', '/pos-api/vouchers/lookup', { code: v.code })
  assert.deepEqual([theirs.status, theirs.json.error, theirs.json.code], [404, WRONG_CODE, 'unknown'])
  assert.equal((await hold(bTill, v.code, 500)).status, 404)
  await clearTries(bTill)
})

test('a till sells a digital voucher: made pending with its code and number, taken off with no value and its people cleared', async () => {
  const checkId = ulid()
  const r = await call(till, 'POST', '/pos-api/vouchers/issues', {
    form: 'digital', design_id: money.id, amount: 5000, check_id: checkId, staff_id: mine.ids.staff,
    recipient: { name: 'Robin Hart', email: 'Robin@Example.test' }, buyer: { name: 'Pat Hart', email: 'pat@example.test' },
    from_name: 'Pat', message: 'Happy birthday', copy_to_buyer: true,
  })
  assert.equal(r.status, 201, JSON.stringify(r.json))
  const s = r.json
  assert.deepEqual([s.kind, s.form, s.amount, s.vat_rate, s.design_id, s.name, s.for, s.status], ['money', 'digital', 5000, null, money.id, money.name, 'Robin', 'reserved'])
  assert.match(s.voucher_no, /^V\d{8}$/)
  assert.equal(s.hint.length, 4)
  const issue = await issueRow(s.issue_id)
  assert.deepEqual([issue.check_id, issue.venue_id, issue.device_id, issue.staff_id, issue.copy_to_buyer], [checkId, mine.ids.venue, till.device_id, mine.ids.staff, true])
  assert.equal(Math.round((issue.expires_at - issue.reserved_at) / 60_000), 120)
  const v = await voucherRow(issue.voucher_id)
  assert.deepEqual([v.status, v.face_value_pence, v.balance_pence, v.sold_channel, v.sold_check_id, v.sold_venue_id], ['pending', 5000, 0, 'till', checkId, mine.ids.venue])
  const [jo] = await sql`SELECT name FROM cash_staff WHERE id = ${mine.ids.staff}`
  assert.equal(v.sold_by, jo.name, 'who sold it, as the office reads it')
  assert.equal(v.recipient_email_hint, 'r***@example.test')
  assert.ok(v.code_secret.startsWith('v1:') && v.page_token_hash, 'its code sealed and its page token, as any voucher')
  assert.equal(v.activated_at, null, 'nothing activates it here')
  assert.equal(v.expires_at, null)
  assert.equal(v.rules.kind, 'money', 'the design\'s rules at the sale')
  assert.equal((await historyOf(v.id)).length, 0, 'no history yet: nothing sold until the check closes')
  // Not spendable while pending.
  const look = await call(till, 'POST', '/pos-api/vouchers/lookup', { code: unseal(v.code_secret) })
  assert.deepEqual([look.status, look.json.voucher.can_spend, look.json.voucher.problem], [200, false, 'This voucher isn\'t ready to use yet'])
  assert.equal((await hold(till, unseal(v.code_secret), 100)).status, 409)
  // Taken off: cancelled with no value, the people cleared; a second release is fine.
  const off = await call(till, 'POST', `/pos-api/vouchers/issues/${s.issue_id}/release`, {})
  assert.equal(off.status, 200, JSON.stringify(off.json))
  assert.equal(off.json.status, 'released')
  const after = await voucherRow(v.id)
  assert.deepEqual([after.status, after.balance_pence], ['cancelled', 0])
  assert.deepEqual([after.recipient_name, after.recipient_email_hash, after.buyer_name, after.buyer_email_secret, after.message, after.from_name], [null, null, null, null, null, null])
  assert.deepEqual((await historyOf(v.id)).map(h => [h.kind, h.amount_pence, h.source_kind]), [['cancel', 0, 'check']])
  assert.equal((await call(till, 'POST', `/pos-api/vouchers/issues/${s.issue_id}/release`, {})).status, 200)
  assert.equal((await historyOf(v.id)).length, 1, 'taken off once')
})

test('a till sale: an email to reach it, a send date only with the recipient\'s, sold at the till only, and refused by the design\'s rules', async () => {
  const base = { form: 'digital', design_id: money.id, amount: 5000, check_id: ulid() }
  const noEmail = await call(till, 'POST', '/pos-api/vouchers/issues', { ...base, recipient: { name: 'Sam' } })
  assert.deepEqual([noEmail.status, noEmail.json.code], [422, 'email'])
  const forMe = await call(till, 'POST', '/pos-api/vouchers/issues', { ...base, buyer: { name: 'Pat', email: 'pat@example.test' } })
  assert.equal(forMe.status, 201, 'the buyer\'s own email for a voucher for themselves')
  const dated = await call(till, 'POST', '/pos-api/vouchers/issues', { ...base, buyer: { email: 'pat@example.test' }, deliver_on: '2099-01-01' })
  assert.deepEqual([dated.status, dated.json.code], [422, 'deliver_on'])
  const copy = await call(till, 'POST', '/pos-api/vouchers/issues', { ...base, recipient: { email: 'sam@example.test' }, copy_to_buyer: true })
  assert.deepEqual([copy.status, copy.json.code], [422, 'copy_to_buyer'])
  const odd = await call(till, 'POST', '/pos-api/vouchers/issues', { ...base, amount: 1234567, recipient: { email: 'sam@example.test' } })
  assert.deepEqual([odd.status, odd.json.code], [422, 'sale'])
  const kiosky = await call(kiosk, 'POST', '/pos-api/vouchers/issues', { ...base, recipient: { email: 'sam@example.test' } })
  assert.equal(kiosky.status, 403, 'a kiosk sells no vouchers')
  // A design limited to another venue isn't sold here; one not sold at the till isn't either.
  const venue2 = await ok(owner.post('/api/venues', { name: 'Riverside', slug: 'riverside-v6', timezone: 'Europe/London', currency: 'GBP' }))
  const other = await ok(owner.post('/api/vouchers/designs', { name: 'Elsewhere', kind: 'money', status: 'on_sale', layout: {}, product: { amounts: [1000], venue_ids: [venue2.id] } }))
  const r1 = await call(till, 'POST', '/pos-api/vouchers/issues', { ...base, design_id: other.id, amount: 1000, recipient: { email: 'sam@example.test' } })
  assert.deepEqual([r1.status, r1.json.error], [422, 'This design can\'t be used at this venue, so it isn\'t sold here'])
  const officeOnly = await ok(owner.post('/api/vouchers/designs', { name: 'Office only', kind: 'money', status: 'on_sale', layout: {}, product: { amounts: [1000], sell: { web: false, till: false, office: true } } }))
  const r2 = await call(till, 'POST', '/pos-api/vouchers/issues', { ...base, design_id: officeOnly.id, amount: 1000, recipient: { email: 'sam@example.test' } })
  assert.deepEqual([r2.status, r2.json.error], [422, 'This design isn\'t sold at the till'])
  // Another tenant's design and another tenant's staff member are refused.
  const bDesign = await ok(bOwner.post('/api/vouchers/designs', { name: 'Theirs', kind: 'money', status: 'on_sale', product: { amounts: [1000] }, layout: {} }))
  assert.equal((await call(till, 'POST', '/pos-api/vouchers/issues', { ...base, design_id: bDesign.id, amount: 1000, recipient: { email: 's@x.test' } })).status, 404)
  const [bStaff] = await sql`INSERT INTO cash_staff (tenant_id, venue_id, name) SELECT ${ids.b}, id, 'Their Jo' FROM venues WHERE tenant_id = ${ids.b} LIMIT 1 RETURNING id`
  const r3 = await call(till, 'POST', '/pos-api/vouchers/issues', { ...base, staff_id: bStaff.id, recipient: { email: 's@x.test' } })
  assert.deepEqual([r3.status, r3.json.code], [422, 'staff'])
})

test('a till sells a printed card: taken from inactive by its code, at its fixed value, back to inactive when taken off', async () => {
  const card = await newCard(0)
  const checkId = ulid()
  const look = await call(till, 'POST', '/pos-api/vouchers/lookup', { code: card.code })
  assert.equal(look.status, 200)
  assert.deepEqual([look.json.voucher.status, look.json.voucher.can_spend, look.json.voucher.problem], ['inactive', false, 'This card hasn\'t been sold yet'])
  assert.deepEqual([look.json.voucher.sale.design_id, look.json.voucher.sale.value_pence, look.json.voucher.sale.problem], [money.id, null, null])
  assert.deepEqual(look.json.voucher.sale.amounts, money.product.amounts, 'the amounts the till offers')
  const r = await call(till, 'POST', '/pos-api/vouchers/issues', { form: 'card', code: card.code, amount: 2500, check_id: checkId, email: 'card.holder@example.test' })
  assert.equal(r.status, 201, JSON.stringify(r.json))
  assert.deepEqual([r.json.form, r.json.amount, r.json.kind, r.json.design_id, r.json.hint], ['card', 2500, 'money', money.id, card.code.slice(-4)])
  const v = await voucherRow(card.id)
  assert.deepEqual([v.status, v.sold_channel, v.sold_check_id, v.recipient_email_hint, v.rules.kind], ['pending', 'till', checkId, 'c***@example.test', 'money'])
  const again = await call(till2, 'POST', '/pos-api/vouchers/issues', { form: 'card', code: card.code, amount: 2500, check_id: ulid() })
  assert.deepEqual([again.status, again.json.error], [409, 'This card is on a check already'])
  const off = await call(till, 'POST', `/pos-api/vouchers/issues/${r.json.issue_id}/release`, {})
  assert.equal(off.status, 200)
  const back = await voucherRow(card.id)
  assert.deepEqual([back.status, back.rules, back.sold_check_id, back.recipient_email_hash, back.vat_kind], ['inactive', {}, null, null, null], 'as its batch made it')
  assert.equal((await historyOf(card.id)).length, 0)
  // A card with a fixed value sells at it; another amount is refused.
  const fixed = await newCard(5000)
  const wrong = await call(till, 'POST', '/pos-api/vouchers/issues', { form: 'card', code: fixed.code, amount: 2500, check_id: ulid() })
  assert.deepEqual([wrong.status, wrong.json.error], [422, 'This card is for £50: sell it for that'])
  const right = await call(till, 'POST', '/pos-api/vouchers/issues', { form: 'card', code: fixed.code, check_id: ulid() })
  assert.deepEqual([right.status, right.json.amount], [201, 5000])
  // A voucher's code isn't a card to sell.
  const v2 = await newVoucher(1000)
  const notCard = await call(till, 'POST', '/pos-api/vouchers/issues', { form: 'card', code: v2.code, check_id: ulid() })
  assert.deepEqual([notCard.status, notCard.json.code], [409, 'not_card'])
})

test('the office\'s cancel, hold and new code release the voucher\'s reserved holds first; cancel takes a till sale off', async () => {
  for (const [path, body] of [
    ['cancel', { reason: 'Lost', confirm: 'CANCEL' }],
    ['freeze', { reason: 'Disputed' }],
    ['reissue', {}],
  ]) {
    const v = await newVoucher(3000)
    const r = await hold(till, v.code, 1000)
    assert.equal(r.status, 201)
    await ok(owner.post(`/api/vouchers/${v.id}/${path}`, body), path)
    const h = await holdRow(r.json.hold.id)
    assert.equal(h.status, 'released', path)
    assert.match(h.release_reason, /in the office$/, path)
  }
  // A till sale reserved on a check, cancelled in the office: its issue is taken off, so the till's event is refused (T1).
  const sale = await ok(call(till, 'POST', '/pos-api/vouchers/issues', { form: 'digital', design_id: money.id, amount: 2500, check_id: ulid(), buyer: { email: 'b@example.test' } }))
  const issue = await issueRow(sale.issue_id)
  await ok(owner.post(`/api/vouchers/${issue.voucher_id}/cancel`, { reason: 'Wrong amount', confirm: 'CANCEL' }))
  assert.equal((await issueRow(sale.issue_id)).status, 'released')
  assert.equal((await voucherRow(issue.voucher_id)).status, 'cancelled')
})

test('an office adjust that leaves less than is held frees the holds first, so the till\'s event is refused, never failed; one that fits leaves them', async () => {
  const payment = (checkId, paymentId, holdId, amount) => ({
    id: ulid(), type: 'payment.added', venue_id: mine.ids.venue, check_id: checkId, staff_id: mine.ids.staff, device_id: till.device_id,
    payload: { payment: { id: paymentId, tender: GIFT_TENDER, amount, voucher_hold_id: holdId } },
  })
  /** The event through the store as the sequencer will run it (T1): refused in words, or used. */
  const judge = event => withTenant(ids.a, async tx => {
    const need = voucherNeed(event, {})
    const why = voucherProblem(event, need, await loadForEvent(tx, ids.a, need))
    if (!why) await useForEvent(tx, ids.a, need, event)
    return why
  })
  // £50, a till holds £40, the office takes £30 off (an Other voucher spend settled, or a correction): £20 can't cover it.
  const v = await newVoucher(5000)
  const c1 = ulid()
  const p1 = ulid()
  const r = await call(till, 'POST', '/pos-api/vouchers/holds', { code: v.code, check_id: c1, payment_id: p1, amount: 4000 })
  assert.equal(r.status, 201, JSON.stringify(r.json))
  await ok(owner.post(`/api/vouchers/${v.id}/adjust`, { amount_pence: -3000, reason: 'Spent offline' }))
  const h = await holdRow(r.json.hold.id)
  assert.equal(h.status, 'released', 'a hold what is left no longer covers is freed')
  assert.match(h.release_reason, /in the office$/)
  assert.equal(await judge(payment(c1, p1, h.id, 4000)), 'This gift voucher was put back: scan it again', 'refused, not thrown in the event\'s transaction')
  const look = (await call(till, 'POST', '/pos-api/vouchers/lookup', { code: v.code })).json.voucher
  assert.deepEqual([look.balance_pence, look.held_pence, look.available_pence], [2000, 0, 2000], 'what is left, and nothing held over it')
  // One that fits leaves the hold: £50, £30 held, £20 taken off leaves the £30, and the till's payment is used.
  const w = await newVoucher(5000)
  const c2 = ulid()
  const p2 = ulid()
  const r2 = await call(till, 'POST', '/pos-api/vouchers/holds', { code: w.code, check_id: c2, payment_id: p2, amount: 3000 })
  assert.equal(r2.status, 201, JSON.stringify(r2.json))
  await ok(owner.post(`/api/vouchers/${w.id}/adjust`, { amount_pence: -2000, reason: 'Correction' }))
  assert.equal((await holdRow(r2.json.hold.id)).status, 'reserved', 'still covered')
  assert.equal(await judge(payment(c2, p2, r2.json.hold.id, 3000)), null)
  assert.deepEqual([(await voucherRow(w.id)).balance_pence, (await voucherRow(w.id)).status], [0, 'used'])
  // An item voucher's adjust takes it whole, so its dish's hold is freed and the discount refused.
  const iv = await newVoucher(0, item)
  const c3 = ulid()
  const l1 = ulid()
  const ih = await call(till, 'POST', '/pos-api/vouchers/holds', {
    code: iv.code, check_id: c3, line_ids: [l1], amount: 1250, check: { order_type_id: eatIn.id, lines: [{ id: l1, item_id: dish.id, qty: 1, unit_price: 1250 }] },
  })
  assert.equal(ih.status, 201, JSON.stringify(ih.json))
  await ok(owner.post(`/api/vouchers/${iv.id}/adjust`, { amount_pence: -(await voucherRow(iv.id)).face_value_pence, reason: 'Used offline' }))
  assert.equal((await holdRow(ih.json.hold.id)).status, 'released')
  const disc = { id: ulid(), type: 'discount.applied', venue_id: mine.ids.venue, check_id: c3, payload: { discount: { id: ulid(), scope: 'line', line_ids: [l1], type: 'amount', value: 1250, voucher_hold_id: ih.json.hold.id } } }
  assert.equal(await judge(disc), 'This gift voucher was put back: scan it again')
  assert.deepEqual([(await voucherRow(iv.id)).status, (await voucherRow(iv.id)).uses_left], ['used', 0])
  // Nowhere do a voucher's reserved holds come to more than it has.
  const over = await sql`
    SELECT v.id FROM vouchers v JOIN voucher_holds h ON h.tenant_id = v.tenant_id AND h.voucher_id = v.id AND h.status = 'reserved'
     WHERE v.tenant_id = ${ids.a}
     GROUP BY v.id
    HAVING (v.kind = 'money' AND sum(h.amount_pence) > v.balance_pence) OR (v.kind = 'item' AND sum(h.uses) > coalesce(v.uses_left, 0))`
  assert.deepEqual([...over], [])
})

test('wrong codes: answered alike, counted in Postgres per device, a kiosk locked after 10 and a till after 30, across processes', async () => {
  await clearTries(kiosk)
  const v = await newVoucher(1000)
  const unknown = formatCode(codeFrom(Array.from({ length: 15 }, (_, i) => (i * 7 + 3) & 31)))
  const a = await call(kiosk, 'POST', '/pos-api/vouchers/lookup', { code: unknown })
  const b = await call(kiosk, 'POST', '/pos-api/vouchers/lookup', { code: 'not a code' })
  assert.deepEqual([a.status, a.json.error, a.json.code], [404, WRONG_CODE, 'unknown'])
  assert.deepEqual([b.status, b.json.error, b.json.code], [a.status, a.json.error, a.json.code], 'unknown and wrong get the same answer')
  // Four times the kiosk's 10 at once, looks-ups and holds mixed: only the rest of its 10 are looked up, the others
  // wait for the count before them and are refused (the check and the count are one step, under the key's lock).
  const burst = await Promise.all(Array.from({ length: DEVICE_TRIES.kiosk * 4 }, (_, i) => (i % 3
    ? call(kiosk, 'POST', '/pos-api/vouchers/lookup', { code: unknown })
    : hold(kiosk, unknown, 100))))
  const wrong = burst.filter(r => r.status === 404)
  assert.equal(wrong.length, DEVICE_TRIES.kiosk - 2, JSON.stringify(burst.map(r => r.status)))
  assert.ok(wrong.every(r => r.json.error === WRONG_CODE))
  assert.ok(burst.filter(r => r.status !== 404).every(r => r.status === 429 && r.json.code === 'tries'), 'the rest locked out')
  const [row] = await sql`SELECT * FROM voucher_tries WHERE key = ${'device:' + kiosk.device_id}`
  assert.equal(row.failures, DEVICE_TRIES.kiosk, 'every failure counted, and none past the limit, at once too')
  assert.ok(row.locked_until > new Date())
  const locked = await call(kiosk, 'POST', '/pos-api/vouchers/lookup', { code: v.code })
  assert.deepEqual([locked.status, locked.json.code], [429, 'tries'], 'locked out, even with a right code')
  assert.equal((await hold(kiosk, v.code, 100)).status, 429)
  assert.equal((await call(till, 'POST', '/pos-api/vouchers/lookup', { code: v.code })).status, 200, 'per device: the till isn\'t locked')
  // Another API process counts in the same row: 29 counted elsewhere, one more here locks the till.
  await clearTries(till)
  await sql`INSERT INTO voucher_tries (tenant_id, key, failures, window_from) VALUES (${ids.a}, ${'device:' + till.device_id}, ${DEVICE_TRIES.terminal - 1}, now())`
  assert.equal((await call(till, 'POST', '/pos-api/vouchers/lookup', { code: v.code })).status, 200, 'a right code doesn\'t count')
  assert.equal((await call(till, 'POST', '/pos-api/vouchers/lookup', { code: unknown })).status, 404)
  assert.equal((await call(till, 'POST', '/pos-api/vouchers/lookup', { code: v.code })).status, 429)
  // The window over (as another process would find it): it works again.
  await sql`UPDATE voucher_tries SET locked_until = now() - interval '1 second', window_from = now() - interval '11 minutes' WHERE tenant_id = ${ids.a}`
  assert.equal((await call(till, 'POST', '/pos-api/vouchers/lookup', { code: v.code })).status, 200)
  assert.equal((await call(kiosk, 'POST', '/pos-api/vouchers/lookup', { code: v.code })).status, 200)
  // A failure after the window starts a new one.
  await call(till, 'POST', '/pos-api/vouchers/lookup', { code: unknown })
  assert.equal((await sql`SELECT failures FROM voucher_tries WHERE key = ${'device:' + till.device_id}`)[0].failures, 1)
  // Tries are the tenant's: B's till counts in B's rows.
  await call(bTill, 'POST', '/pos-api/vouchers/lookup', { code: unknown })
  assert.equal((await sql`SELECT tenant_id FROM voucher_tries WHERE key = ${'device:' + bTill.device_id}`)[0].tenant_id, ids.b)
  await clearTries(till); await clearTries(kiosk); await clearTries(bTill)
})

test('the sequencer\'s store: a hold used once by its event (history redeem), replayed; a sale goes on the check; a sale refund cancels', async () => {
  const v = await newVoucher(5000)
  const checkId = ulid()
  const paymentId = ulid()
  const r = await call(till, 'POST', '/pos-api/vouchers/holds', { code: v.code, check_id: checkId, payment_id: paymentId, amount: 1500 })
  const event = {
    id: ulid(), type: 'payment.added', venue_id: mine.ids.venue, check_id: checkId, staff_id: mine.ids.staff, device_id: till.device_id,
    payload: { payment: { id: paymentId, tender: GIFT_TENDER, amount: 1500, voucher_hold_id: r.json.hold.id } },
  }
  const need = voucherNeed(event, {})
  await withTenant(ids.a, async tx => {
    const row = await loadForEvent(tx, ids.a, need)
    assert.equal(voucherProblem(event, need, row), null)
    await useForEvent(tx, ids.a, need, event)
    await useForEvent(tx, ids.a, need, event)
  })
  const h = await holdRow(r.json.hold.id)
  assert.deepEqual([h.status, h.used_event_id], ['used', event.id])
  assert.equal((await voucherRow(v.id)).balance_pence, 3500)
  const redeems = (await historyOf(v.id)).filter(x => x.kind === 'redeem')
  assert.deepEqual(redeems.map(x => [x.amount_pence, x.source_kind, x.source_id]), [[-1500, 'hold', h.id]], 'once, even used twice')
  await withTenant(ids.a, async tx => {
    const row = await loadForEvent(tx, ids.a, need)
    assert.equal(voucherProblem(event, need, row), null, 'the same event sent again')
    assert.equal(voucherProblem({ ...event, id: ulid() }, need, row), 'This gift voucher has already been used')
    // Another tenant's store never finds it.
    assert.equal(await loadForEvent(tx, ids.b, need), null)
  })
  assert.equal((await call(till, 'POST', `/pos-api/vouchers/holds/${h.id}/release`, {})).status, 409, 'a used hold comes off through its own event')
  // An item voucher's use takes its whole face and its use.
  const iv = await newVoucher(0, item)
  const l1 = ulid()
  const ih = await call(till, 'POST', '/pos-api/vouchers/holds', { code: iv.code, check_id: checkId, line_ids: [l1], amount: 1250, check: { order_type_id: eatIn.id, lines: [{ id: l1, item_id: dish.id, qty: 1, unit_price: 1250 }] } })
  const disc = { id: ulid(), type: 'discount.applied', venue_id: mine.ids.venue, check_id: checkId, payload: { discount: { id: ulid(), scope: 'line', line_ids: [l1], type: 'amount', value: 1250, voucher_hold_id: ih.json.hold.id } } }
  await withTenant(ids.a, async tx => {
    const dn = voucherNeed(disc, {})
    assert.equal(voucherProblem(disc, dn, await loadForEvent(tx, ids.a, dn)), null)
    await useForEvent(tx, ids.a, dn, disc)
  })
  const ivr = await voucherRow(iv.id)
  assert.deepEqual([ivr.status, ivr.balance_pence, ivr.uses_left], ['used', 0, 0])
  // A sale: on the check by its event.
  const sale = await ok(call(till, 'POST', '/pos-api/vouchers/issues', { form: 'digital', design_id: money.id, amount: 2500, check_id: checkId, buyer: { email: 'b@example.test' } }))
  const added = { id: ulid(), type: 'voucher.added', venue_id: mine.ids.venue, check_id: checkId, payload: { voucher: { id: sale.issue_id, design_id: money.id, kind: 'money', form: 'digital', amount: 2500, vat_rate: null } } }
  await withTenant(ids.a, async tx => {
    const n = voucherNeed(added, {})
    const row = await loadForEvent(tx, ids.a, n)
    assert.equal(row.design_id, money.id)
    assert.equal(voucherProblem(added, n, row), null)
    assert.equal(voucherProblem({ ...added, payload: { voucher: { ...added.payload.voucher, amount: 5000 } } }, voucherNeed({ ...added, payload: { voucher: { ...added.payload.voucher, amount: 5000 } } }, {}), row),
      'The voucher sale is £25.00, not £50.00')
    await useForEvent(tx, ids.a, n, added)
  })
  assert.deepEqual([(await issueRow(sale.issue_id)).status, (await issueRow(sale.issue_id)).event_id], ['on_check', added.id])
  assert.equal((await call(till, 'POST', `/pos-api/vouchers/issues/${sale.issue_id}/release`, {})).status, 409, 'on the check: voucher.removed takes it off (T1)')
  // A sale refund cancels a voucher sold on this check while it is whole (sold here by T1's close; set by hand now).
  const whole = await newVoucher(2000)
  await sql`UPDATE vouchers SET sold_check_id = ${checkId}, sold_channel = 'till' WHERE id = ${whole.id}`
  const refund = { id: ulid(), type: 'refund.added', venue_id: mine.ids.venue, check_id: checkId, payload: { refund: { id: ulid(), tender: 'cash', amount: 2000, voucher_ids: [whole.id] } } }
  await withTenant(ids.a, async tx => {
    const n = voucherNeed(refund, {})
    assert.equal(voucherProblem(refund, n, await loadForEvent(tx, ids.a, n)), null)
    await useForEvent(tx, ids.a, n, refund)
  })
  const gone = await voucherRow(whole.id)
  assert.deepEqual([gone.status, gone.balance_pence], ['cancelled', 0])
  await withTenant(ids.a, async tx => {
    const n = voucherNeed(refund, {})
    assert.equal(voucherProblem(refund, n, await loadForEvent(tx, ids.a, n)), null, 'the same refund sent again')
    assert.equal(voucherProblem({ ...refund, id: ulid() }, n, await loadForEvent(tx, ids.a, n)), 'Voucher ...' + whole.code.slice(-4) + ' was cancelled already')
  })
})

test('the minute job: late holds and sales no cloud check names are released; vouchers past their date expire, never with a live hold', async () => {
  const v = await newVoucher(4000)
  // A hold on a check the cloud never had, one on a cloud check that names it and one on a cloud check that
  // doesn't (its till lost the reply or left it after a refusal: T2 review F1): all past their time.
  const lost = await hold(till, v.code, 1000)
  const namedCheck = await cloudCheck()
  const onCloud = await hold(till, v.code, 500, { check_id: namedCheck })
  const unnamed = await hold(till, v.code, 700, { check_id: await cloudCheck() })
  await sql`UPDATE pos_checks SET state = jsonb_set(state, '{payments}', COALESCE(state->'payments', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('id', ${ulid()}::text, 'tender', 'gift_voucher', 'amount', 500, 'voucher_hold_id', ${onCloud.json.hold.id}::text)))
             WHERE tenant_id = ${ids.a} AND id = ${namedCheck}`
  const sale = await ok(call(till, 'POST', '/pos-api/vouchers/issues', { form: 'digital', design_id: money.id, amount: 2500, check_id: ulid(), buyer: { email: 'b@example.test' } }))
  await sql`UPDATE voucher_holds SET expires_at = now() - interval '1 minute' WHERE id IN ${sql([lost.json.hold.id, onCloud.json.hold.id, unnamed.json.hold.id])}`
  await sql`UPDATE voucher_issues SET expires_at = now() - interval '1 minute' WHERE id = ${sale.issue_id}`
  // The voucher is past its date too, but a hold is still live on it.
  await sql`UPDATE vouchers SET expires_at = now() - interval '1 minute' WHERE id = ${v.id}`
  const first = await sweepVouchers({ tenantId: ids.a })
  assert.ok(first.holds >= 1 && first.issues >= 1, JSON.stringify(first))
  assert.deepEqual([(await holdRow(lost.json.hold.id)).status, (await holdRow(lost.json.hold.id)).release_reason], ['released', 'Not used in time'])
  assert.equal((await holdRow(onCloud.json.hold.id)).status, 'reserved', 'its cloud check names it: the close decides (judged by status)')
  assert.deepEqual([(await holdRow(unnamed.json.hold.id)).status, (await holdRow(unnamed.json.hold.id)).release_reason], ['released', 'Not used in time'], 'a cloud check that names no payment or discount with it')
  const issue = await issueRow(sale.issue_id)
  assert.deepEqual([issue.status, issue.release_reason], ['released', 'Not on a check in time'])
  assert.equal((await voucherRow(issue.voucher_id)).status, 'cancelled')
  assert.equal((await voucherRow(v.id)).status, 'active', 'not expired while a hold is live')
  // Once the hold is put back, the next run expires it: history expire of what is left.
  await ok(call(till, 'POST', `/pos-api/vouchers/holds/${onCloud.json.hold.id}/release`, {}))
  const second = await sweepVouchers({ tenantId: ids.a })
  assert.ok(second.expired >= 1)
  const ended = await voucherRow(v.id)
  assert.deepEqual([ended.status, ended.balance_pence], ['expired', 0])
  assert.deepEqual((await historyOf(v.id)).filter(h => h.kind === 'expire').map(h => [h.amount_pence, h.source_kind]), [[-4000, 'expiry']])
  // A third run does nothing again; another tenant's run never touches A.
  const third = await sweepVouchers({ tenantId: ids.a })
  assert.deepEqual(third, { holds: 0, issues: 0, expired: 0 })
  const other = await newVoucher(1000)
  await sql`UPDATE vouchers SET expires_at = now() - interval '1 minute' WHERE id = ${other.id}`
  await sweepVouchers({ tenantId: ids.b })
  assert.equal((await voucherRow(other.id)).status, 'active')
  // Extended, it isn't expired again until its new date (V2's extend reinstates what expired).
  await sweepVouchers({ tenantId: ids.a })
  const day = new Date(Date.now() + 40 * 86_400_000).toISOString().slice(0, 10)
  await ok(owner.post(`/api/vouchers/${other.id}/extend`, { expires_on: day, reason: 'Goodwill' }))
  assert.equal((await voucherRow(other.id)).status, 'active')
  assert.deepEqual(await sweepVouchers({ tenantId: ids.a }), { holds: 0, issues: 0, expired: 0 })
})

// ── The wave 3 merge review: printed cards from a batch (V4) sold at a till (V6) ──

/** A batch's cards in number order, with their codes as the print files carry them: [{ id, code }]. */
const cardsOf = async batchId => (await sql`SELECT id, code_secret FROM vouchers WHERE tenant_id = ${ids.a} AND batch_id = ${batchId} ORDER BY voucher_no`)
  .map(r => ({ id: r.id, code: formatCode(unseal(r.code_secret)) }))

test('a batch cancelled while a till sells one of its cards: that card is cancelled too, its sale taken off, and it never goes back on sale', async () => {
  const run = await ok(owner.post('/api/vouchers/batches', { design_id: money.id, name: 'Leaked run', count: 2, value_pence: 2500 }))
  const [one, two] = await cardsOf(run.id)
  const sale = await call(till, 'POST', '/pos-api/vouchers/issues', { form: 'card', code: one.code, check_id: ulid() })
  assert.equal(sale.status, 201, JSON.stringify(sale.json))
  // On the till's sale it isn't sold yet (nothing is paid): counted as not sold, so the counts add up to the batch.
  assert.deepEqual((await ok(owner.get('/api/vouchers/batches/' + run.id))).cards, { unsold: 2, sold: 0, cancelled: 0 })
  const done = await ok(owner.post(`/api/vouchers/batches/${run.id}/cancel`, { reason: 'File leaked', confirm: 'CANCEL' }))
  assert.equal(done.cancelled_cards, 2, 'the card on the till\'s sale too')
  assert.deepEqual(done.cards, { unsold: 0, sold: 0, cancelled: 2 })
  assert.deepEqual([(await voucherRow(one.id)).status, (await voucherRow(two.id)).status], ['cancelled', 'cancelled'])
  const issue = await issueRow(sale.json.issue_id)
  assert.deepEqual([issue.status, issue.release_reason], ['released', 'The card\'s batch was cancelled in the office'])
  const card = await voucherRow(one.id)
  assert.deepEqual([card.sold_channel, card.sold_check_id, card.recipient_email_hash, card.rules], [null, null, null, {}], 'no sale happened')
  assert.deepEqual((await historyOf(one.id)).map(h => [h.kind, h.amount_pence, h.source_kind, h.note]), [['cancel', 0, 'batch', 'Batch Leaked run cancelled: File leaked']])
  // The till taking its sale off afterwards changes nothing: the card stays cancelled and can't be sold again.
  const off = await call(till, 'POST', `/pos-api/vouchers/issues/${sale.json.issue_id}/release`, {})
  assert.equal(off.status, 200, JSON.stringify(off.json))
  assert.equal((await voucherRow(one.id)).status, 'cancelled')
  const look = await call(till, 'POST', '/pos-api/vouchers/lookup', { code: one.code })
  assert.deepEqual([look.json.voucher.status, look.json.voucher.sale], ['cancelled', null])
  const again = await call(till2, 'POST', '/pos-api/vouchers/issues', { form: 'card', code: one.code, check_id: ulid() })
  assert.deepEqual([again.status, again.json.error], [409, 'This card was cancelled'])
  assert.deepEqual((await ok(owner.get('/api/vouchers/batches/' + run.id))).cards, { unsold: 0, sold: 0, cancelled: 2 })
  // The minute job, later, finds no sale of it to take off.
  const swept = await sweepVouchers({ tenantId: ids.a, at: new Date(Date.now() + 3 * 3_600_000) })
  assert.equal((await voucherRow(one.id)).status, 'cancelled', JSON.stringify(swept))
})

test('a printed card with a value on it sells at that value after the design stops offering it', async () => {
  const mine2 = await ok(owner.post('/api/vouchers/designs', {
    name: 'Shelf cards', kind: 'money', status: 'on_sale', layout: {}, product: { amounts: [2500, 5000], open: { min: 1000, max: 20000 } },
  }))
  const run = await ok(owner.post('/api/vouchers/batches', { design_id: mine2.id, name: 'Twenty-fives', count: 1, value_pence: 2500 }))
  const [card] = await cardsOf(run.id)
  // The office takes £25 and the open amount off the design once the cards are printed.
  await ok(owner.put('/api/vouchers/designs/' + mine2.id, { name: mine2.name, kind: 'money', status: 'on_sale', layout: mine2.layout, product: { ...mine2.product, amounts: [5000], open: null } }))
  const look = await call(till, 'POST', '/pos-api/vouchers/lookup', { code: card.code })
  assert.deepEqual([look.json.voucher.sale.value_pence, look.json.voucher.sale.problem], [2500, null], 'the till offers it at its printed value')
  const sold = await call(till, 'POST', '/pos-api/vouchers/issues', { form: 'card', code: card.code, check_id: ulid() })
  assert.equal(sold.status, 201, JSON.stringify(sold.json))
  assert.equal(sold.json.amount, 2500)
  const other = await call(till, 'POST', '/pos-api/vouchers/issues', { form: 'card', code: (await cardsOf((await ok(owner.post('/api/vouchers/batches', { design_id: mine2.id, name: 'Fifties', count: 1, value_pence: 5000 }))).id))[0].code, amount: 2500, check_id: ulid() })
  assert.deepEqual([other.status, other.json.error], [422, 'This card is for £50: sell it for that'], 'never another amount')
})

test('a printed card is sold in its own currency only; a digital sale takes the venue\'s', async () => {
  const dublin = await ok(owner.post('/api/venues', { name: 'Dublin', slug: 'dublin-v6fix', timezone: 'Europe/Dublin', currency: 'EUR' }))
  const dTill = await linkDevice(owner, dublin.id, { kind: 'terminal', name: 'Dublin till' })
  const run = await ok(owner.post('/api/vouchers/batches', { design_id: money.id, name: 'London cards', count: 2, value_pence: 2500 }))
  const [one, two] = await cardsOf(run.id)
  assert.equal((await voucherRow(one.id)).currency, 'GBP', 'a batch\'s cards are in Head office\'s currency')
  const look = await call(dTill, 'POST', '/pos-api/vouchers/lookup', { code: one.code })
  assert.equal(look.json.voucher.sale.problem, 'This card is in GBP and can\'t be sold here')
  const there = await call(dTill, 'POST', '/pos-api/vouchers/issues', { form: 'card', code: one.code, check_id: ulid() })
  assert.deepEqual([there.status, there.json.code, there.json.error], [422, 'sale', 'This card is in GBP and can\'t be sold here'])
  assert.equal((await voucherRow(one.id)).status, 'inactive')
  // At a venue in its currency the card's rules and its currency agree.
  assert.equal((await call(till, 'POST', '/pos-api/vouchers/issues', { form: 'card', code: two.code, check_id: ulid() })).status, 201)
  const home = await voucherRow(two.id)
  assert.deepEqual([home.currency, home.rules.currency], ['GBP', 'GBP'])
  // A digital voucher sold in Dublin is in euros, column and rules alike.
  const digital = await ok(call(dTill, 'POST', '/pos-api/vouchers/issues', { form: 'digital', design_id: money.id, amount: 2500, check_id: ulid(), buyer: { email: 'b@example.test' } }))
  const d = await voucherRow((await issueRow(digital.issue_id)).voucher_id)
  assert.deepEqual([d.currency, d.rules.currency], ['EUR', 'EUR'])
  await ok(owner.delete('/api/pos/devices/' + dTill.device_id))
})

test('a printed card sold at a till gets its page link, so its emails\' page and QR work once it is active', async () => {
  const run = await ok(owner.post('/api/vouchers/batches', { design_id: money.id, name: 'Linked cards', count: 1, value_pence: 2500 }))
  const [card] = await cardsOf(run.id)
  assert.equal((await voucherRow(card.id)).page_token_hash, null, 'nothing to open before it is sold')
  const sold = await ok(call(till, 'POST', '/pos-api/vouchers/issues', { form: 'card', code: card.code, check_id: ulid(), email: 'shelf.buyer@example.test' }))
  const row = await voucherRow(card.id)
  const token = pageToken(row)
  assert.equal(row.page_token_hash, tokenHash(token), 'the same token the emails work out')
  assert.equal(await voucherPageData(ids.a, token), null, 'not shown while the sale is waiting')
  // Activated as T1's close will (history issue of the sale's amount), its page and QR are found.
  const checkId = (await issueRow(sold.issue_id)).check_id
  await sql`UPDATE vouchers SET activated_at = now(), expires_at = now() + interval '1 year', face_value_pence = 2500 WHERE id = ${card.id}`
  await withTenant(ids.a, tx => addHistory(tx, { id: card.id, tenant_id: ids.a }, {
    kind: 'issue', amount_pence: 2500, source_kind: 'check', source_id: checkId, channel: 'till', status: 'active',
  }))
  const pageData = await voucherPageData(ids.a, token, { print: true })
  assert.ok(pageData && pageData.live, 'its page')
  assert.ok(await voucherQrPng(token), 'its QR picture')
  // A card's sale taken off clears it, as its batch made it.
  const run2 = await ok(owner.post('/api/vouchers/batches', { design_id: money.id, name: 'Linked cards 2', count: 1, value_pence: 2500 }))
  const [card2] = await cardsOf(run2.id)
  const sale2 = await ok(call(till, 'POST', '/pos-api/vouchers/issues', { form: 'card', code: card2.code, check_id: ulid() }))
  await ok(call(till, 'POST', `/pos-api/vouchers/issues/${sale2.issue_id}/release`, {}))
  assert.equal((await voucherRow(card2.id)).page_token_hash, null)
})
