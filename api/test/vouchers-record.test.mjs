// The voucher record in the office (gift vouchers step V2, no migration;
// docs/VOUCHERS.md 6.9, 6.10, 10 to 13): office issue (Manage plus owner or
// admin, a paid voucher_sales row on channel office, 1 to 50 vouchers, the
// codes shown once, active at once); no list or detail ever carries a code;
// search by number, last 4, name and whole email; the history sum equals the
// balance; an adjust past the balance takes what is left and records the
// rest as lost, and naming an Other voucher payment settles it once;
// extend (an expired voucher gets its lapsed value back), freeze and
// unfreeze, cancel with the typed word, a new code (the old one stops);
// liabilityAt() equals the summary; adjust, cancel, freeze and forget need
// owner or admin; forgetting the buyer leaves the recipient's details and
// the gift working; Customers > Anonymise forgets by the customer's emails;
// another tenant's voucher, sale and payment ids are refused.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { linkDevice } from './support/devices.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { withTenant } from '../src/config/db.js'
import { ulid } from '../../shared/pos/ids.js'
import { normaliseCode, validVoucherNo, codeHint, formatCode, spendProblem, monthWindow } from '../../shared/vouchers.js'
import { vatIncluded } from '../../shared/orderPricing.js'
import { findByCode, liabilityAt, addHistory } from '../src/services/voucherSvc.js'

const MANAGER = 'a-voucher-manager'
let ids, mine, owner, admin, operator, viewer, manager, bOwner
let money, item, bIssued, till, staffId

async function call(method, url, { body, headers = {} } = {}) {
  const app = await getApp()
  const res = await app.inject({
    method, url,
    headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    payload: body !== undefined ? JSON.stringify(body) : undefined,
  })
  let json = null
  try { json = res.json() } catch { json = null }
  return { status: res.statusCode, json, body: res.body }
}
const device = (d, method, url, body) => call(method, url, { body, headers: { authorization: `Device ${d.device_id}.${d.secret}` } })

/** A closed till check paid with the untracked Other voucher tender: the payment's id. */
async function otherVoucherPayment(pence) {
  const checkId = ulid()
  const paymentId = ulid()
  const line = { id: ulid(), item_id: mine.made?.dish?.id || null, name: 'Pad Thai', qty: 1, unit_price: pence, modifiers: [], vat_rate: 20 }
  const events = [
    ['check.opened', { mode: 'counter' }],
    ['line.added', { line }],
    ['payment.added', { payment: { id: paymentId, tender: 'voucher', amount: pence } }],
    ['check.closed', {}],
  ]
  const res = await device(till, 'POST', '/pos-api/events', { events: events.map(([type, payload]) => ({
    id: ulid(), type, payload, check_id: checkId, staff_id: staffId, client_at: new Date().toISOString(),
  })) })
  assert.equal(res.status, 200, JSON.stringify(res.json))
  assert.ok(res.json.results.every(r => r.ok), JSON.stringify(res.json.results))
  return paymentId
}

const issueBody = (extra = {}) => ({ design_id: money.id, amount_pence: 5000, count: 1, paid_by: 'bank_transfer', reference: 'INV-1', ...extra })
const detail = id => ok(owner.get('/api/vouchers/' + id), 'voucher ' + id)
const history = id => ok(owner.get(`/api/vouchers/${id}/history`), 'history ' + id)
async function issueOne(extra = {}, who = owner) {
  const res = await ok(who.post('/api/vouchers/issue', issueBody(extra)), 'issue')
  return res.vouchers[0]
}
const historySum = rows => rows.reduce((s, r) => s + r.amount_pence, 0)

before(async () => {
  ids = await resetAndSeed()
  mine = await fillTenant(A.owner, ids.a)
  assert.deepEqual(mine.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  admin = as(A.admin, ids.a)
  operator = as(A.operator, ids.a)
  viewer = as(A.viewer, ids.a)
  bOwner = as(B.owner, ids.b)
  // A custom role with Gift vouchers Manage that isn't an owner or admin.
  const role = await ok(owner.post('/api/access/roles', { key: 'vmgr', label: 'Voucher manager', permissions: { vouchers: 'manage' } }), 'role')
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id)
            VALUES (${ids.a}, ${MANAGER + '@test.local'}, 'operator', ${MANAGER}, ${role.id})`
  manager = as(MANAGER, ids.a)
  const designs = await ok(owner.get('/api/vouchers/designs'))
  money = designs.find(d => d.kind === 'money' && d.status === 'on_sale')
  item = designs.find(d => d.kind === 'item' && d.status === 'on_sale')
  assert.ok(money && item, 'the fixtures\' designs')
  // Tenant B: a venue, its own site address, vouchers on and a voucher of its own.
  await ok(bOwner.post('/api/venues', { name: 'Their place', slug: 'their-place-v2', timezone: 'Europe/London', currency: 'GBP' }))
  await ok(bOwner.patch('/api/website/tenant-site', { subdomain_slug: 'bqx-vouchers' }))
  const bs = await ok(bOwner.get('/api/vouchers/settings'))
  await ok(bOwner.put('/api/vouchers/settings', { enabled: true, settings: { ...bs.settings, accounts: false } }))
  const bDesign = await ok(bOwner.post('/api/vouchers/designs', { name: 'Theirs', kind: 'money', status: 'on_sale', product: { amounts: [1000] }, layout: {} }))
  bIssued = await ok(bOwner.post('/api/vouchers/issue', { design_id: bDesign.id, amount_pence: 1000, count: 1, paid_by: 'cash' }))
  till = await linkDevice(owner, mine.ids.venue, { kind: 'terminal', name: 'Voucher till' })
  staffId = mine.ids.staff
})
after(closeApp)

let first
test('office issue: Manage plus owner or admin; a paid office sale; 1 to 50; the codes shown once and active at once', async () => {
  for (const who of [operator, viewer, manager]) {
    assert.equal((await who.post('/api/vouchers/issue', issueBody())).status, 403, 'Manage alone, Use and View can\'t issue')
  }
  assert.equal((await owner.post('/api/vouchers/issue', issueBody({ count: 0 }))).status, 400)
  assert.equal((await owner.post('/api/vouchers/issue', issueBody({ count: 51 }))).status, 400)
  const wrong = await owner.post('/api/vouchers/issue', issueBody({ amount_pence: 999 }))
  assert.equal(wrong.status, 422, wrong.body)
  assert.equal(wrong.json.code, 'amount')
  assert.match(wrong.json.error, /^Pick £25.00, £50.00, an amount from £10.00 to £200.00/)

  const res = await ok(admin.post('/api/vouchers/issue', issueBody({
    count: 3, buyer: { name: 'Acme Ltd', email: 'Accounts@Acme.test ' }, from_name: 'Everyone at Acme', message: 'Thank you',
  })))
  assert.equal(res.vouchers.length, 3)
  assert.equal(res.sale.channel, 'office')
  assert.equal(res.sale.status, 'paid')
  assert.equal(res.sale.paid_by, 'bank_transfer')
  assert.equal(res.sale.reference, 'INV-1')
  assert.equal(res.sale.total_pence, 15000)
  assert.equal(res.sale.vat_pence, 0, 'a money voucher carries no VAT at sale (MPV)')
  assert.equal(res.sale.buyer_email_hint, 'a***@acme.test')
  for (const v of res.vouchers) {
    assert.ok(normaliseCode(v.code), 'a real code: ' + v.code)
    assert.equal(v.code, formatCode(normaliseCode(v.code)), 'shown in groups of four')
    assert.ok(validVoucherNo(v.voucher_no))
    assert.equal(v.code_hint, codeHint(v.code))
  }
  assert.equal(new Set(res.vouchers.map(v => v.code)).size, 3)
  first = res.vouchers[0]
  const d = await detail(first.id)
  assert.equal(d.status, 'active')
  assert.equal(d.balance_pence, 5000)
  assert.equal(d.face_value_pence, 5000)
  assert.equal(d.sold_channel, 'office')
  assert.equal(d.sold_venue_id, null, 'an office sale counts as Head office')
  assert.equal(d.sale.id, res.sale.id)
  assert.equal(d.sale.paid_by, 'bank_transfer')
  assert.equal(d.buyer_name, 'Acme Ltd')
  assert.equal(d.buyer_email_hint, 'a***@acme.test')
  assert.equal(d.from_name, 'Everyone at Acme')
  assert.equal(d.rules.vat.kind, 'mpv')
  const months = (Date.parse(d.expires_at) - Date.parse(d.activated_at)) / (30.44 * 86400_000)
  assert.ok(months > 11.5 && months < 12.5, 'the design\'s 12 months: ' + months)
  // The code finds it (by hash); its history starts with the sale.
  const found = await withTenant(ids.a, tx => findByCode(tx, ids.a, first.code.toLowerCase()))
  assert.equal(found.id, first.id)
  const h = await history(first.id)
  assert.deepEqual(h.map(r => [r.kind, r.amount_pence, r.source_kind, r.channel]), [['issue', 5000, 'sale', 'office']])
  // A recipient is for one voucher at a time.
  assert.equal((await owner.post('/api/vouchers/issue', issueBody({ count: 2, recipient: { name: 'Sam' } }))).status, 422)
})

test('office issue: an item voucher at its price, with its VAT at sale; refused while Vouchers are off or the design isn\'t sold from the office', async () => {
  const res = await ok(owner.post('/api/vouchers/issue', { design_id: item.id, count: 1, paid_by: 'invoice' }))
  const v = await detail(res.vouchers[0].id)
  assert.equal(v.kind, 'item')
  assert.equal(v.uses_left, 1)
  assert.equal(v.face_value_pence, item.product.amounts[0])
  assert.equal(v.vat_kind, 'spv')
  assert.equal(Number(v.vat_rate), item.product.item.vat_rate)
  assert.equal(res.sale.vat_pence, vatIncluded(item.product.amounts[0], item.product.item.vat_rate), 'SPV: VAT at sale')
  assert.equal((await owner.post('/api/vouchers/issue', { design_id: item.id, amount_pence: 1, count: 1, paid_by: 'invoice' })).status, 422)

  const s = await ok(owner.get('/api/vouchers/settings'))
  await ok(owner.put('/api/vouchers/settings', { enabled: false, settings: s.settings }))
  const off = await owner.post('/api/vouchers/issue', issueBody())
  assert.equal(off.status, 409, off.body)
  assert.equal(off.json.code, 'off')
  await ok(owner.put('/api/vouchers/settings', { enabled: true, settings: s.settings }))

  const notOffice = await ok(owner.post('/api/vouchers/designs', {
    name: 'Web only', kind: 'money', status: 'on_sale', layout: {}, product: { amounts: [2000], sell: { web: true, till: true, office: false } },
  }))
  const refused = await owner.post('/api/vouchers/issue', { design_id: notOffice.id, amount_pence: 2000, count: 1, paid_by: 'cash' })
  assert.equal(refused.status, 409, refused.body)
  assert.equal(refused.json.code, 'not_office')
  const draft = await ok(owner.post('/api/vouchers/designs', { name: 'Draft', kind: 'money', product: { amounts: [2000] } }))
  assert.equal((await owner.post('/api/vouchers/issue', { design_id: draft.id, amount_pence: 2000, count: 1, paid_by: 'cash' })).json.code, 'not_on_sale')
})

test('no list, summary, detail, history or sale ever carries a code, its hash or an email', async () => {
  const res = await ok(owner.post('/api/vouchers/issue', issueBody({ count: 2, buyer: { name: 'Pat', email: 'pat.secret@zqx.test' } })))
  await ok(owner.patch(`/api/vouchers/${res.vouchers[0].id}/recipient`, { name: 'Robin', email: 'robin.secret@zqx.test' }))
  const replies = [
    await ok(owner.get('/api/vouchers')),
    await ok(owner.get('/api/vouchers?q=' + encodeURIComponent('pat.secret@zqx.test'))),
    await ok(owner.get('/api/vouchers/summary')),
    await ok(owner.get('/api/vouchers/sales')),
    await ok(owner.get('/api/vouchers/sales/' + res.sale.id)),
  ]
  for (const v of res.vouchers) replies.push(await detail(v.id), await history(v.id))
  const text = JSON.stringify(replies)
  for (const v of res.vouchers) {
    const raw = normaliseCode(v.code)
    assert.ok(!text.includes(raw) && !text.includes(v.code), 'the code is never in a list or detail')
  }
  assert.ok(!/code_hash|code_secret|page_token|email_hash|email_secret/.test(text), 'no hashes or sealed columns')
  assert.ok(!text.includes('pat.secret@zqx.test') && !text.includes('robin.secret@zqx.test'), 'emails only as hints')
  assert.ok(text.includes('p***@zqx.test') && text.includes('r***@zqx.test'))
})

test('search: the voucher number, the last 4, a name, a whole email (by hash); a whole code is searched by its last 4 only', async () => {
  const v = await issueOne({ buyer: { name: 'Quentin Quill', email: 'quentin@zqx.test' } })
  const find = async q => (await ok(owner.get('/api/vouchers?q=' + encodeURIComponent(q)))).rows.map(r => r.id)
  assert.deepEqual(await find(v.voucher_no), [v.id])
  assert.deepEqual(await find(v.voucher_no.toLowerCase()), [v.id])
  assert.ok((await find(v.code_hint)).includes(v.id))
  assert.ok((await find(v.code_hint.toLowerCase())).includes(v.id))
  assert.deepEqual(await find('quill'), [v.id])
  assert.deepEqual(await find(' QUENTIN@zqx.test '), [v.id], 'the whole email, any case')
  assert.deepEqual(await find('quentin@zqx'), [], 'part of an email finds nothing')
  assert.deepEqual(await find('%'), [], 'a wildcard is just a character')
  assert.ok((await find(v.code)).includes(v.id), 'a whole code finds it by its last 4')
  // Filters.
  const list = async qs => (await ok(owner.get('/api/vouchers?' + qs))).rows
  assert.ok((await list('status=active')).every(r => r.state === 'active'))
  assert.ok((await list('kind=item')).every(r => r.kind === 'item'))
  assert.ok((await list('design=' + money.id)).every(r => r.design_id === money.id))
  assert.ok((await list('channel=office')).length >= 1)
  assert.deepEqual(await list('channel=till'), [])
  assert.deepEqual(await list('expiring=30'), [], 'nothing expires within 30 days')
  assert.equal((await owner.get('/api/vouchers?status=unicorn')).status, 400)
  assert.equal((await viewer.get('/api/vouchers')).status, 403)
  assert.equal((await operator.get('/api/vouchers')).status, 200, 'Use reads')
})

test('an adjust past the balance takes what is left and records the rest as lost; the history sum is the balance', async () => {
  const v = await issueOne()
  await ok(owner.post(`/api/vouchers/${v.id}/adjust`, { amount_pence: -2000, reason: 'Spent offline at Ware' }))
  assert.equal((await detail(v.id)).balance_pence, 3000)
  const past = await ok(owner.post(`/api/vouchers/${v.id}/adjust`, { amount_pence: -4500, reason: 'Spent offline at Hertford' }))
  assert.equal(past.balance_pence, 0)
  assert.equal(past.status, 'used')
  const h = await history(v.id)
  assert.deepEqual(h.slice(-2).map(r => [r.kind, r.amount_pence, r.lost_pence]), [['adjust', -3000, 0], ['shortfall', 0, 1500]])
  assert.equal(h.at(-1).balance_after, 0)
  assert.equal(historySum(h), 0)
  // A correction puts value back on a used voucher, which is active again.
  const back = await ok(owner.post(`/api/vouchers/${v.id}/adjust`, { amount_pence: 1000, reason: 'Wrong amount' }))
  assert.equal(back.status, 'active')
  assert.equal(back.balance_pence, 1000)
  assert.equal(historySum(await history(v.id)), 1000)
  // Refused: nothing, no reason, an item voucher not used whole.
  assert.equal((await owner.post(`/api/vouchers/${v.id}/adjust`, { amount_pence: 0, reason: 'x' })).status, 422)
  assert.equal((await owner.post(`/api/vouchers/${v.id}/adjust`, { amount_pence: -100 })).status, 400)
  const it = (await ok(owner.post('/api/vouchers/issue', { design_id: item.id, count: 1, paid_by: 'invoice' }))).vouchers[0]
  assert.equal((await owner.post(`/api/vouchers/${it.id}/adjust`, { amount_pence: -100, reason: 'x' })).status, 422)
  const usedUp = await ok(owner.post(`/api/vouchers/${it.id}/adjust`, { amount_pence: -item.product.amounts[0], reason: 'Used at a till offline' }))
  assert.deepEqual([usedUp.status, usedUp.balance_pence, usedUp.uses_left], ['used', 0, 0])
  // Every voucher of the tenant: the stored balance and uses are their history's sum.
  const off = await sql`
    SELECT v.voucher_no FROM vouchers v
     WHERE v.tenant_id = ${ids.a}
       AND (v.balance_pence <> (SELECT COALESCE(sum(h.amount_pence), 0) FROM voucher_history h WHERE h.voucher_id = v.id)
         OR COALESCE(v.uses_left, 0) <> (SELECT COALESCE(sum(h.uses), 0) FROM voucher_history h WHERE h.voucher_id = v.id))`
  assert.deepEqual([...off], [])
})

test('naming an Other voucher payment settles it once, for its amount, and takes it off the list', async () => {
  const paymentId = await otherVoucherPayment(2000)
  const waiting = await ok(owner.get('/api/vouchers/other-payments'))
  const row = waiting.find(p => p.id === paymentId)
  assert.ok(row, 'the till\'s Other voucher payment is listed')
  assert.equal(row.amount, 2000)
  const v = await issueOne()
  const wrongAmount = await owner.post(`/api/vouchers/${v.id}/adjust`, { amount_pence: -1500, reason: 'Offline', payment_id: paymentId })
  assert.equal(wrongAmount.status, 422, wrongAmount.body)
  assert.equal(wrongAmount.json.code, 'payment_amount')
  const done = await ok(owner.post(`/api/vouchers/${v.id}/adjust`, { reason: 'Taken offline at the till', payment_id: paymentId }))
  assert.equal(done.balance_pence, 3000, 'the payment\'s amount by default')
  const h = await history(v.id)
  assert.deepEqual([h.at(-1).kind, h.at(-1).source_kind, h.at(-1).source_id], ['adjust', 'payment', paymentId])
  const again = await owner.post(`/api/vouchers/${v.id}/adjust`, { reason: 'Again', payment_id: paymentId })
  assert.equal(again.status, 409, again.body)
  assert.equal(again.json.code, 'payment_used')
  const other = await issueOne()
  assert.equal((await owner.post(`/api/vouchers/${other.id}/adjust`, { reason: 'On another', payment_id: paymentId })).json.code, 'payment_used', 'once, whichever voucher')
  assert.ok(!(await ok(owner.get('/api/vouchers/other-payments'))).some(p => p.id === paymentId))
  assert.equal((await owner.post(`/api/vouchers/${other.id}/adjust`, { reason: 'x', payment_id: 'not-a-payment' })).status, 422)
})

test('adjust, cancel, freeze, unfreeze and forget need owner or admin; extend, recipient and a new code need Manage', async () => {
  const v = await issueOne()
  const tomorrowish = new Date(Date.parse((await detail(v.id)).expires_at) + 40 * 86400_000).toISOString().slice(0, 10)
  const ownerOnly = [
    ['adjust', { amount_pence: -100, reason: 'x' }], ['cancel', { reason: 'x', confirm: 'CANCEL' }],
    ['freeze', { reason: 'x' }], ['unfreeze', { reason: 'x' }], ['forget', { role: 'buyer', confirm: 'FORGET' }],
  ]
  for (const [what, body] of ownerOnly) {
    for (const who of [manager, operator, viewer]) {
      assert.equal((await who.post(`/api/vouchers/${v.id}/${what}`, body)).status, 403, what)
    }
  }
  for (const who of [operator, viewer]) {
    assert.equal((await who.post(`/api/vouchers/${v.id}/extend`, { expires_on: tomorrowish, reason: 'x' })).status, 403)
    assert.equal((await who.patch(`/api/vouchers/${v.id}/recipient`, { name: 'x' })).status, 403)
    assert.equal((await who.post(`/api/vouchers/${v.id}/reissue`, {})).status, 403)
  }
  await ok(manager.post(`/api/vouchers/${v.id}/extend`, { expires_on: tomorrowish, reason: 'Asked nicely' }))
  await ok(manager.patch(`/api/vouchers/${v.id}/recipient`, { name: 'Sky' }))
  await ok(manager.post(`/api/vouchers/${v.id}/reissue`, {}))
  assert.equal((await operator.get(`/api/vouchers/${v.id}`)).status, 200, 'Use reads the record')
  assert.equal((await viewer.get(`/api/vouchers/${v.id}`)).status, 403)
  const h = await history(v.id)
  assert.deepEqual(h.map(r => r.kind), ['issue', 'extend', 'recipient', 'reissue'])
  assert.equal(h[1].created_by, MANAGER + '@test.local')
})

test('freeze stops spending until it is unfrozen; cancel needs the typed word and takes what is left', async () => {
  const v = await issueOne()
  const frozen = await ok(owner.post(`/api/vouchers/${v.id}/freeze`, { reason: 'Card dispute' }))
  assert.equal(frozen.status, 'frozen')
  assert.equal(spendProblem(frozen, { channel: 'till', venue_id: mine.ids.venue }), 'This voucher is on hold: ask the venue')
  assert.equal((await owner.post(`/api/vouchers/${v.id}/freeze`, { reason: 'Again' })).status, 409)
  const thawed = await ok(owner.post(`/api/vouchers/${v.id}/unfreeze`, { reason: 'Dispute won' }))
  assert.equal(thawed.status, 'active')
  assert.equal(spendProblem(thawed, { channel: 'till', venue_id: mine.ids.venue }), null)

  for (const confirm of [undefined, 'cancel', 'YES']) {
    assert.equal((await owner.post(`/api/vouchers/${v.id}/cancel`, { reason: 'Sold by mistake', confirm })).status, 400, String(confirm))
  }
  const cancelled = await ok(owner.post(`/api/vouchers/${v.id}/cancel`, { reason: 'Sold by mistake', confirm: 'CANCEL' }))
  assert.deepEqual([cancelled.status, cancelled.balance_pence, cancelled.cancel_reason], ['cancelled', 0, 'Sold by mistake'])
  const h = await history(v.id)
  assert.deepEqual(h.map(r => [r.kind, r.amount_pence]), [['issue', 5000], ['frozen', 0], ['unfrozen', 0], ['cancel', -5000]])
  for (const [what, body] of [['extend', { expires_on: '2030-01-01', reason: 'x' }], ['adjust', { amount_pence: 100, reason: 'x' }], ['freeze', { reason: 'x' }], ['reissue', {}], ['cancel', { reason: 'x', confirm: 'CANCEL' }]]) {
    const res = await owner.post(`/api/vouchers/${v.id}/${what}`, body)
    assert.equal(res.status, 409, what + ' ' + res.body)
    assert.equal(res.json.error, 'This voucher was cancelled')
  }
})

test('a voucher emptied while on hold comes off hold as used; a recipient change keeps what it leaves out', async () => {
  const v = await issueOne({ recipient: { name: 'Uma', email: 'uma@zqx.test' } })
  await ok(owner.post(`/api/vouchers/${v.id}/freeze`, { reason: 'Dispute' }))
  const emptied = await ok(owner.post(`/api/vouchers/${v.id}/adjust`, { amount_pence: -5000, reason: 'Dispute lost: spent offline' }))
  assert.deepEqual([emptied.status, emptied.balance_pence], ['frozen', 0], 'still on hold, nothing left')
  const off = await ok(owner.post(`/api/vouchers/${v.id}/unfreeze`, { reason: 'Dispute over' }))
  assert.equal(off.status, 'used', 'nothing left: used, not active')
  assert.ok(off.ended_at, 'ended')
  // The email left out stays; the name left out stays; null takes the email off.
  const renamed = await ok(owner.patch(`/api/vouchers/${v.id}/recipient`, { name: 'Uma Brown' }))
  assert.deepEqual([renamed.recipient_name, renamed.recipient_email_hint], ['Uma Brown', 'u***@zqx.test'])
  const sameName = await ok(owner.patch(`/api/vouchers/${v.id}/recipient`, { email: 'uma.b@zqx.test' }))
  assert.deepEqual([sameName.recipient_name, sameName.recipient_email_hint], ['Uma Brown', 'u***@zqx.test'])
  const [row] = await sql`SELECT recipient_email_hash FROM vouchers WHERE id = ${v.id}`
  const { emailHash } = await import('../src/services/voucherSvc.js')
  assert.equal(row.recipient_email_hash, emailHash('uma.b@zqx.test'), 'the new email')
  const noEmail = await ok(owner.patch(`/api/vouchers/${v.id}/recipient`, { email: null }))
  assert.deepEqual([noEmail.recipient_name, noEmail.recipient_email_hint], ['Uma Brown', null])
})

test('extend: to a later day, recorded; an expired voucher gets its lapsed value back', async () => {
  const v = await issueOne()
  const d = await detail(v.id)
  const later = new Date(Date.parse(d.expires_at) + 60 * 86400_000).toISOString().slice(0, 10)
  const earlier = new Date(Date.parse(d.expires_at) - 60 * 86400_000).toISOString().slice(0, 10)
  const refused = await owner.post(`/api/vouchers/${v.id}/extend`, { expires_on: earlier, reason: 'x' })
  assert.equal(refused.status, 422, refused.body)
  assert.match(refused.json.error, /pick a later date/)
  const ext = await ok(owner.post(`/api/vouchers/${v.id}/extend`, { expires_on: later, reason: 'Birthday trip' }))
  assert.equal(ext.expires_on, later, 'the last day it can be spent, on the London calendar')
  // The sweep (a later step) expires it: what was left goes, as breakage.
  await withTenant(ids.a, async tx => {
    await tx`UPDATE vouchers SET expires_at = now() - interval '1 day' WHERE id = ${v.id} AND tenant_id = ${ids.a}`
    await addHistory(tx, { id: v.id, tenant_id: ids.a }, { kind: 'expire', amount_pence: -5000, source_kind: 'expiry', status: 'expired' })
  })
  const lapsed = await detail(v.id)
  assert.deepEqual([lapsed.status, lapsed.balance_pence], ['expired', 0])
  const today = new Date()
  const next = new Date(today.getTime() + 90 * 86400_000).toISOString().slice(0, 10)
  const back = await ok(owner.post(`/api/vouchers/${v.id}/extend`, { expires_on: next, reason: 'Goodwill' }))
  assert.deepEqual([back.status, back.balance_pence, back.expires_on], ['active', 5000, next])
  const h = await history(v.id)
  assert.deepEqual(h.map(r => [r.kind, r.amount_pence]), [['issue', 5000], ['extend', 0], ['expire', -5000], ['reinstate', 5000], ['extend', 0]])
  assert.equal(historySum(h), back.balance_pence)
})

test('a new code: shown once; the old code stops working and the page link goes', async () => {
  const v = await issueOne()
  const res = await ok(owner.post(`/api/vouchers/${v.id}/reissue`, {}))
  assert.ok(normaliseCode(res.code))
  assert.notEqual(normaliseCode(res.code), normaliseCode(v.code))
  const [oldFound, newFound] = await withTenant(ids.a, tx => Promise.all([findByCode(tx, ids.a, v.code), findByCode(tx, ids.a, res.code)]))
  assert.equal(oldFound, null, 'the old code finds nothing')
  assert.equal(newFound.id, v.id)
  const d = await detail(v.id)
  assert.equal(d.code_hint, codeHint(res.code))
  const [row] = await sql`SELECT page_token_hash FROM vouchers WHERE id = ${v.id}`
  assert.equal(row.page_token_hash, null)
  assert.ok(!JSON.stringify(d).includes(normaliseCode(res.code)), 'shown once: the detail has the hint only')
})

test('liabilityAt() is the summary\'s outstanding, by design it adds up, and sold this month is the month\'s issues', async () => {
  const summary = await ok(owner.get('/api/vouchers/summary'))
  const [now, byDesign, before] = await withTenant(ids.a, tx => Promise.all([
    liabilityAt(tx, ids.a, new Date(), null),
    liabilityAt(tx, ids.a, new Date(), 'design'),
    liabilityAt(tx, ids.a, new Date('2020-01-01T00:00:00Z'), null),
  ]))
  assert.ok(summary.outstanding.gross > 0)
  assert.deepEqual(
    { count: now.count, gross: now.gross, spv_vat: now.spv_vat, net: now.net },
    { count: summary.outstanding.count, gross: summary.outstanding.gross, spv_vat: summary.outstanding.spv_vat, net: summary.outstanding.net },
  )
  assert.ok(now.spv_vat > 0, 'the item voucher\'s VAT was paid at sale')
  assert.equal(now.net, now.gross - now.spv_vat)
  assert.equal(byDesign.rows.reduce((s, r) => s + r.gross, 0), now.gross)
  assert.equal(byDesign.rows.reduce((s, r) => s + r.spv_vat, 0), now.spv_vat)
  assert.ok(byDesign.rows.every(r => r.label), 'each row named')
  assert.deepEqual([before.count, before.gross], [0, 0], 'nothing was owed before any sale')
  const { from, to } = monthWindow(new Date(), 'Europe/London')
  const [sold] = await sql`
    SELECT count(*)::int AS n, COALESCE(sum(amount_pence), 0)::int AS pence FROM voucher_history
     WHERE tenant_id = ${ids.a} AND kind = 'issue' AND created_at >= ${from} AND created_at < ${to}`
  assert.deepEqual([summary.sold.count, summary.sold.pence], [sold.n, sold.pence])
  assert.equal(summary.redeemed.pence, 0, 'nothing is spent at a till yet')
  assert.equal((await viewer.get('/api/vouchers/summary')).status, 403)
})

test('forgetting the buyer leaves the recipient\'s details and the gift working; then the recipient', async () => {
  const v = await issueOne({
    buyer: { name: 'Bea Buyer', email: 'bea@zqx.test' }, recipient: { name: 'Ray Recipient', email: 'ray@zqx.test' },
    from_name: 'Bea', message: 'Happy birthday Ray',
  })
  const saleId = (await detail(v.id)).sale.id
  for (const confirm of [undefined, 'forget', 'CANCEL']) {
    assert.equal((await owner.post(`/api/vouchers/${v.id}/forget`, { role: 'buyer', confirm })).status, 400, String(confirm))
  }
  assert.equal((await owner.post(`/api/vouchers/${v.id}/forget`, { role: 'unicorn', confirm: 'FORGET' })).status, 400)
  await ok(owner.post(`/api/vouchers/${v.id}/forget`, { role: 'buyer', confirm: 'FORGET' }))
  const d = await detail(v.id)
  assert.deepEqual([d.buyer_name, d.buyer_email_hint, d.from_name, d.message], [null, null, null, null])
  assert.deepEqual([d.recipient_name, d.recipient_email_hint], ['Ray Recipient', 'r***@zqx.test'])
  assert.equal(d.status, 'active')
  const [row] = await sql`SELECT buyer_email_hash, buyer_email_secret, buyer_account_id, recipient_email_hash, recipient_email_secret FROM vouchers WHERE id = ${v.id}`
  assert.deepEqual([row.buyer_email_hash, row.buyer_email_secret, row.buyer_account_id], [null, null, null])
  assert.ok(row.recipient_email_hash && row.recipient_email_secret)
  const [sale] = await sql`SELECT buyer_name, buyer_email_hash, buyer_email_hint, buyer_email_secret FROM voucher_sales WHERE id = ${saleId}`
  assert.deepEqual({ ...sale }, { buyer_name: null, buyer_email_hash: null, buyer_email_hint: null, buyer_email_secret: null })
  // The gift still works: its code is found and it can be spent.
  const found = await withTenant(ids.a, tx => findByCode(tx, ids.a, v.code))
  assert.equal(spendProblem(found, { channel: 'till', venue_id: mine.ids.venue }), null)
  assert.equal((await history(v.id)).at(-1).kind, 'forgotten')

  await ok(owner.post(`/api/vouchers/${v.id}/forget`, { role: 'recipient', confirm: 'FORGET' }))
  const after = await detail(v.id)
  assert.deepEqual([after.recipient_name, after.recipient_email_hint, after.status], [null, null, 'active'])
})

test('Customers > Anonymise forgets the customer on vouchers by their emails, and only them', async () => {
  const cara = await ok(owner.post('/api/customers', { name: 'Cara Customer', email: 'cara@zqx.test' }))
  const bought = await issueOne({ buyer: { name: 'Cara Customer', email: 'CARA@zqx.test' }, recipient: { name: 'Dan', email: 'dan@zqx.test' }, message: 'For Dan' })
  const given = await issueOne({ buyer: { name: 'Eve', email: 'eve@zqx.test' }, recipient: { name: 'Cara', email: 'cara@zqx.test' }, from_name: 'Eve' })
  assert.equal((await owner.post(`/api/customers/${cara.id}/anonymise`, {})).status, 204)
  const b = await detail(bought.id)
  assert.deepEqual([b.buyer_name, b.buyer_email_hint, b.message], [null, null, null], 'her purchase')
  assert.deepEqual([b.recipient_name, b.recipient_email_hint], ['Dan', 'd***@zqx.test'], 'Dan\'s details stay')
  const g = await detail(given.id)
  assert.deepEqual([g.recipient_name, g.recipient_email_hint], [null, null], 'her gift')
  assert.deepEqual([g.buyer_name, g.buyer_email_hint, g.from_name], ['Eve', 'e***@zqx.test', 'Eve'], 'Eve\'s details stay')
  assert.equal(g.status, 'active', 'the gift still works')
})

test('another tenant\'s voucher, sale and payment ids are refused; nothing of A\'s reaches B', async () => {
  const v = await issueOne()
  const saleId = (await detail(v.id)).sale.id
  const reads = ['/api/vouchers/' + v.id, `/api/vouchers/${v.id}/history`, '/api/vouchers/sales/' + saleId]
  for (const url of reads) assert.equal((await bOwner.get(url)).status, 404, url)
  const writes = [
    ['post', 'extend', { expires_on: '2031-01-01', reason: 'x' }], ['post', 'adjust', { amount_pence: -100, reason: 'x' }],
    ['post', 'cancel', { reason: 'x', confirm: 'CANCEL' }], ['post', 'freeze', { reason: 'x' }], ['post', 'unfreeze', { reason: 'x' }],
    ['post', 'reissue', {}], ['post', 'forget', { role: 'buyer', confirm: 'FORGET' }], ['patch', 'recipient', { name: 'x' }],
  ]
  for (const [m, what, body] of writes) assert.equal((await bOwner[m](`/api/vouchers/${v.id}/${what}`, body)).status, 404, what)
  assert.equal((await detail(v.id)).balance_pence, 5000, 'untouched')
  const bList = JSON.stringify(await ok(bOwner.get('/api/vouchers')))
  assert.ok(!bList.includes(v.id) && bList.includes(bIssued.vouchers[0].id))
  assert.equal((await ok(bOwner.get('/api/vouchers/summary'))).outstanding.gross, 1000)
  // B's voucher can't be read or changed by A; B can't issue from A's design or settle A's payment.
  assert.equal((await owner.get('/api/vouchers/' + bIssued.vouchers[0].id)).status, 404)
  assert.equal((await bOwner.post('/api/vouchers/issue', issueBody())).status, 404)
  const paymentId = await otherVoucherPayment(500)
  const theirs = await bOwner.post(`/api/vouchers/${bIssued.vouchers[0].id}/adjust`, { reason: 'x', payment_id: paymentId })
  assert.equal(theirs.status, 422, theirs.body)
  assert.ok(!(await ok(bOwner.get('/api/vouchers/other-payments'))).some(p => p.id === paymentId))
  assert.equal((await bOwner.get('/api/vouchers/not-a-uuid')).status, 404)
})
