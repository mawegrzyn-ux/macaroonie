// Gift vouchers at the online checkout (step O1, migration 358;
// docs/VOUCHERS.md 6.7, 7, 13): the checkout's Gift voucher box answers what
// each code takes off this order (the basket priced on the server), never a
// balance; printed cards, item vouchers, a voucher not for online and
// Vouchers off are refused in the vouchers' own words; vouchers that cover
// the whole order need no payment method and place it paid; a part paid by
// voucher leaves the card (charged only the rest, the platform fee on the
// rest of the food) or the counter (Pay when you collect, the rest taken
// with Mark paid); the hold is taken before the card and used once however
// often the payment's result arrives; a card that fails and an order that
// expires release the hold, a voucher the office put back is not used and
// the order is still placed with a note; reject, cancel and refunds give
// the card back first, then the voucher (credited once, and lapsed again
// when the voucher has expired since); wrong codes at the box and at
// placement count together and lock the address out; the vouchers job
// settles what the order paths missed.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { seal } from '../src/services/vault.js'
import { codeHash } from '../src/services/voucherSvc.js'
import { expireStaleOrders, applyPaymentResult } from '../src/services/orderSvc.js'
import { sweepOrderVouchers, GIFT_VOUCHER } from '../src/services/orderVouchers.js'
import { codeFrom, codeHint, formatCode, LOOKUP_LOCKED_WORDS } from '../../shared/vouchers.js'

let ids, owner, V, dish, when, money, item
const guest = as(null, null)

const choicesOf = d => Object.fromEntries((d.choices || []).filter(c => c.min > 0).map(c => [c.key, c.options.slice(0, c.min).map(o => o.id)]))
const lines = (qty = 1) => [{ item_id: dish.id, qty, choices: choicesOf(dish) }]
/** What the basket of `qty` dishes costs, as the checkout's quote prices it. */
const totalOf = async (qty = 1) => (await ok(guest.post(`/order-api/venues/${V}/quote`, { lines: lines(qty) }), 'quote')).total_pence
const box = (codes, qty = 1) => guest.post(`/order-api/venues/${V}/voucher`, { lines: lines(qty), codes })
const place = (extra = {}, qty = 1) => guest.post(`/order-api/venues/${V}/orders`, {
  lines: lines(qty), when, data_consent: true,
  customer: { name: 'Zqv Guest', email: 'zqv.guest@example.test', phone: '07700900456' },
  ...extra,
})
const orderOf = token => sql`SELECT * FROM orders WHERE public_token = ${token}`.then(r => r[0])
const paysOf = orderId => sql`SELECT * FROM order_payments WHERE order_id = ${orderId} ORDER BY created_at, id`
const holdsOf = orderId => sql`SELECT * FROM voucher_holds WHERE order_id = ${orderId} ORDER BY reserved_at, id`
const voucherRow = id => sql`SELECT * FROM vouchers WHERE id = ${id}`.then(r => r[0])
const historyOf = id => sql`SELECT kind, amount_pence, source_kind, source_id, channel FROM voucher_history WHERE voucher_id = ${id} ORDER BY created_at, id`
// Every request comes from one address here: the box's and placement's tries start afresh.
const clearTries = () => sql`DELETE FROM voucher_tries WHERE tenant_id = ${ids.a} AND key LIKE 'order-ip:%'`

/**
 * A money voucher of tenant A from the office (paid in cash) with `amount`
 * left on it: { id, code }. The office sells from £10, so a smaller balance
 * is set on the row (as spending the rest would leave it).
 */
async function newVoucher(amount, design = money) {
  const issue = design.kind === 'item' ? undefined : Math.min(20000, Math.max(1000, amount))
  const out = await ok(owner.post('/api/vouchers/issue', { design_id: design.id, amount_pence: issue, count: 1, paid_by: 'cash' }), 'issue')
  const v = { id: out.vouchers[0].id, code: out.vouchers[0].code }
  if (issue !== undefined && issue !== amount) await sql`UPDATE vouchers SET balance_pence = ${amount} WHERE id = ${v.id}`
  return v
}
/** A printed card of tenant A with a value on it, as a batch makes it then activated. */
async function newCard(face) {
  const code = codeFrom([...globalThis.crypto.getRandomValues(new Uint8Array(15))].map(b => b & 31))
  const [{ voucher_seq: n }] = await sql`UPDATE voucher_settings SET voucher_seq = voucher_seq + 1 WHERE tenant_id = ${ids.a} RETURNING voucher_seq`
  const [row] = await sql`
    INSERT INTO vouchers (tenant_id, voucher_no, design_id, kind, form, status, code_hash, code_hint, code_secret, face_value_pence, balance_pence, currency, rules)
    VALUES (${ids.a}, ${'V' + String(n).padStart(8, '0')}, ${money.id}, 'money', 'card', 'active', ${codeHash(code)}, ${codeHint(code)}, ${seal(code)}, ${face}, ${face}, 'GBP',
            (SELECT rules FROM vouchers WHERE tenant_id = ${ids.a} AND kind = 'money' AND form = 'digital' LIMIT 1))
    RETURNING id`
  return { id: row.id, code: formatCode(code) }
}
/**
 * The box's words for a voucher held by an order waiting for payment: free
 * again a minute after that order is given up (its hold's expiry less the
 * 15 minutes past the order's own), on the venue's clock.
 */
async function waitingWords(orderId, part = null) {
  const [h] = await holdsOf(orderId)
  const [{ timezone }] = await sql`SELECT timezone FROM venues WHERE id = ${V}`
  const at = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: timezone }).format(new Date(new Date(h.expires_at).getTime() - 14 * 60_000))
  return (part == null ? 'This gift voucher is held' : '\u00a3' + (part / 100).toFixed(2) + ' of this gift voucher is held') +
    ' for an order waiting for payment: it is free again at about ' + at
}
/** The demo card's result, as the page's Pay or Simulate a failed payment sends it. */
const confirm = (token, paymentId, outcome = 'succeed') => guest.post(`/order-api/orders/${token}/payments/${paymentId}/confirm`, { outcome })

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  V = filled.ids.venue
  // The test card next to Pay when you collect (the fixture offers the counter only).
  await sql`UPDATE ordering_settings SET payment_methods = '{pay_at_venue,demo}' WHERE venue_id = ${V}`
  const menu = await ok(guest.get(`/order-api/venues/${V}`))
  assert.equal(menu.ordering.gift_vouchers, true, 'Vouchers on: the box shows')
  dish = menu.menus.flatMap(m => m.sections.flatMap(s => s.items)).find(i => i.price_pence > 0 && !i.sold_out && i.kind !== 'combo')
  assert.ok(dish, 'a dish to order')
  const tomorrow = new Date(Date.now() + 86400_000).toISOString().slice(0, 10)
  when = (await ok(guest.get(`/order-api/venues/${V}/slots?date=${tomorrow}`))).slots.find(x => x.available)?.at
  assert.ok(when, 'a collection time tomorrow')
  const designs = await ok(owner.get('/api/vouchers/designs'))
  money = designs.find(d => d.kind === 'money' && d.status === 'on_sale')
  item = designs.find(d => d.kind === 'item' && d.status === 'on_sale')
  assert.ok(money && item, 'a money and an item design on sale')
})
after(() => closeApp())

test('the box: what each code takes off this order, never the balance; refused vouchers in their own words', async () => {
  await clearTries()
  const total = await totalOf(2)
  const small = await newVoucher(300)
  const big = await newVoucher(total + 5000)
  const one = await ok(box([small.code], 2), 'box')
  assert.deepEqual(one, { vouchers: [{ code_hint: small.code.slice(-4), take_pence: 300 }], voucher_pence: 300, due_pence: total - 300 })
  const two = await ok(box([small.code, big.code], 2), 'box with two')
  assert.deepEqual(two.vouchers.map(v => v.take_pence), [300, total - 300], 'the second pays the rest, not all it has')
  assert.equal(two.due_pence, 0)
  assert.equal(JSON.stringify(two).includes(String(total + 5000)), false, 'never the balance')
  // The big one first: it pays it all, the small one takes nothing.
  assert.deepEqual((await ok(box([big.code, small.code], 2))).vouchers.map(v => v.take_pence), [total, 0])
  // Typed in another form (spaces, lower case) it is the same voucher.
  const again = await box([small.code, small.code.replace(/-/g, ' ').toLowerCase()], 2)
  assert.equal(again.status, 409)
  assert.equal(again.json.error, 'This gift voucher is on your order already')

  // Spent at the till only, not online, another venue: the vouchers' own words, not counted.
  const card = await newCard(2000)
  const c = await box([card.code])
  assert.equal(c.status, 409)
  assert.equal(c.json.error, 'Printed cards can be used at the till only')
  const it = await newVoucher(0, item)
  assert.equal((await box([it.code])).json.error, 'Item vouchers can be used at the till only')
  const offline = await newVoucher(1000)
  await sql`UPDATE vouchers SET rules = jsonb_set(rules, '{spend,online}', 'false') WHERE id = ${offline.id}`
  assert.equal((await box([offline.code])).json.error, 'This voucher can\'t be used online')
  const [{ failures } = { failures: 0 }] = await sql`SELECT failures FROM voucher_tries WHERE tenant_id = ${ids.a} AND key LIKE 'order-ip:%'`
  assert.equal(failures, 0, 'a right code that can\'t be spent here is not a wrong try')

  // A code no voucher has: the one answer, counted.
  const wrong = await box(['ZZZZ-ZZZZ-ZZZZ-ZZZZ'])
  assert.equal(wrong.status, 404)
  assert.match(wrong.json.error, /No gift voucher has this code/)
  const [t] = await sql`SELECT failures FROM voucher_tries WHERE tenant_id = ${ids.a} AND key LIKE 'order-ip:%'`
  assert.equal(t.failures, 1)

  // Vouchers off: no box on the page, and the box and placement say so.
  await sql`UPDATE voucher_settings SET enabled = false WHERE tenant_id = ${ids.a}`
  try {
    assert.equal((await ok(guest.get(`/order-api/venues/${V}`))).ordering.gift_vouchers, false)
    const off = await box([small.code])
    assert.equal(off.status, 422)
    assert.equal(off.json.code, 'vouchers_off')
    const p = await place({ voucher_codes: [small.code], payment_method: 'pay_at_venue' })
    assert.equal(p.status, 422)
    assert.equal(p.json.code, 'vouchers_off')
  } finally {
    await sql`UPDATE voucher_settings SET enabled = true WHERE tenant_id = ${ids.a}`
  }
  await clearTries()
})

test('vouchers that cover the whole order: no payment method, placed and paid, the voucher spent once; a refund gives it back', async () => {
  await clearTries()
  const total = await totalOf(1)
  const v = await newVoucher(total + 700)
  const res = await place({ voucher_codes: [v.code] })
  assert.equal(res.status, 201, JSON.stringify(res.json))
  assert.equal(res.json.status, 'placed')
  assert.equal(res.json.payment, null, 'nothing to pay')
  const o = await orderOf(res.json.token)
  assert.deepEqual([o.payment_method, o.payment_status, o.paid_pence, o.voucher_pence], [GIFT_VOUCHER, 'paid', total, total])
  const [h] = await holdsOf(o.id)
  assert.deepEqual([h.status, h.channel, h.amount_pence, h.venue_id], ['used', 'online', total, V])
  const [pay] = await paysOf(o.id)
  assert.deepEqual([pay.gateway, pay.status, pay.amount_pence, pay.gateway_ref], [GIFT_VOUCHER, 'succeeded', total, h.id])
  assert.equal((await voucherRow(v.id)).balance_pence, 700)
  const redeems = (await historyOf(v.id)).filter(x => x.kind === 'redeem')
  assert.deepEqual(redeems, [{ kind: 'redeem', amount_pence: -total, source_kind: 'hold', source_id: h.id, channel: 'online' }])
  // The guest's status page: paid by gift voucher, nothing due.
  const page = await ok(guest.get(`/order-api/orders/${res.json.token}`))
  assert.deepEqual([page.voucher_pence, page.paid_pence, page.payment_status], [total, total, 'paid'])

  // A part refund, then the rest: credited to the voucher each time, once.
  const part = await ok(owner.post(`/api/orders/${o.id}/refund`, { amount_pence: 100, reason: 'Cold' }), 'part refund')
  assert.equal(part.refunded_pence, 100)
  assert.equal((await voucherRow(v.id)).balance_pence, 800)
  await ok(owner.post(`/api/orders/${o.id}/refund`, {}), 'the rest')
  const after = await voucherRow(v.id)
  assert.equal(after.balance_pence, total + 700, 'all of it back')
  assert.equal(after.status, 'active')
  assert.equal((await owner.post(`/api/orders/${o.id}/refund`, {})).status, 409, 'nothing left to refund')
  const credits = (await historyOf(v.id)).filter(x => x.kind === 'credit')
  assert.deepEqual(credits.map(x => [x.amount_pence, x.source_kind]), [[100, 'refund'], [total - 100, 'refund']])
})

test('part by voucher, the rest by card: the card is charged the rest, the hold first, used once however often the result arrives; cancel gives the card back, then the voucher', async () => {
  await clearTries()
  const total = await totalOf(2)
  const v = await newVoucher(250)
  const res = await place({ voucher_codes: [v.code], payment_method: 'demo' }, 2)
  assert.equal(res.status, 201, JSON.stringify(res.json))
  assert.equal(res.json.status, 'pending_payment')
  assert.equal(res.json.payment.amount_pence, total - 250, 'the card pays what the voucher does not')
  const o = await orderOf(res.json.token)
  assert.deepEqual([o.payment_method, o.voucher_pence, o.paid_pence], ['demo', 250, 0])
  const [h] = await holdsOf(o.id)
  assert.equal(h.status, 'reserved', 'held before the card')
  assert.ok(new Date(h.expires_at) > new Date(Date.now() + 40 * 60_000), 'past the order\'s own 30 minutes')
  assert.equal((await voucherRow(v.id)).balance_pence, 250, 'held, not spent')
  // While it is held, the box says so, and when the order waiting for payment lets it go (P5).
  const held = await box([v.code])
  assert.equal(held.status, 409)
  assert.equal(held.json.error, await waitingWords(o.id))
  const card = (await paysOf(o.id)).find(p => p.gateway === 'demo')
  assert.equal(card.amount_pence, total - 250)
  // The voucher payment is not one the guest's page can pay or confirm.
  const vp = (await paysOf(o.id)).find(p => p.gateway === GIFT_VOUCHER)
  assert.equal((await confirm(res.json.token, vp.id)).status, 409)

  const paid = await ok(confirm(res.json.token, card.id), 'card paid')
  assert.deepEqual([paid.status, paid.payment_status, paid.paid_pence, paid.voucher_pence], ['placed', 'paid', total, 250])
  // The provider's result again (a webhook twice, the page's confirm again).
  await applyPaymentResult(ids.a, card.id, { status: 'succeeded', raw: {} })
  await ok(confirm(res.json.token, card.id), 'confirm again')
  const o2 = await orderOf(res.json.token)
  assert.equal(o2.paid_pence, total, 'counted once')
  assert.equal((await holdsOf(o.id))[0].status, 'used')
  assert.equal((await historyOf(v.id)).filter(x => x.kind === 'redeem').length, 1, 'spent once')
  const after = await voucherRow(v.id)
  assert.deepEqual([after.balance_pence, after.status], [0, 'used'])

  // Cancelled by the venue: the card first (newest), then the voucher.
  await ok(owner.post(`/api/orders/${o.id}/status`, { to: 'cancelled', reason: 'Closing early' }), 'cancel')
  assert.equal((await orderOf(res.json.token)).refunded_pence, total, 'all of it given back')
  const pays = await paysOf(o.id)
  assert.deepEqual(pays.map(p => [p.gateway, p.status, p.refunded_pence]).sort(), [['demo', 'refunded', total - 250], [GIFT_VOUCHER, 'refunded', 250]].sort())
  const back = await voucherRow(v.id)
  assert.deepEqual([back.balance_pence, back.status], [250, 'active'], 'the voucher can be spent again')
  const [ev] = await sql`SELECT detail FROM order_events WHERE order_id = ${o.id} AND type = 'refund'`
  assert.deepEqual(ev.detail.payments.map(p => p.gateway), ['demo', GIFT_VOUCHER], 'the card first')
  // The settle after it releases nothing more; the job finds nothing to do.
  const o3 = await orderOf(res.json.token)
  assert.equal(o3.voucher_settled_key, 'cancelled:refunded:' + total)
  assert.equal((await sweepOrderVouchers({ tenantId: ids.a })).released, 0)
  assert.deepEqual(await sweepOrderVouchers({ tenantId: ids.a }), { settled: 0, released: 0 }, 'every order settled as it stands')
})

test('part by voucher, the rest when the guest collects: placed unpaid with the voucher spent, Mark paid takes the rest; the platform fee is on what the voucher does not pay', async () => {
  await clearTries()
  await sql`UPDATE tenants SET ordering_fee_percent = 10 WHERE id = ${ids.a}`
  try {
    const total = await totalOf(1)
    const v = await newVoucher(200)
    const res = await place({ voucher_codes: [v.code], payment_method: 'pay_at_venue' })
    assert.equal(res.status, 201, JSON.stringify(res.json))
    assert.equal(res.json.status, 'placed')
    const o = await orderOf(res.json.token)
    assert.deepEqual([o.payment_status, o.paid_pence, o.voucher_pence], ['unpaid', 200, 200])
    assert.equal(o.platform_fee_pence, Math.round((o.subtotal_pence - o.discount_pence - 200) * 10 / 100))
    assert.equal((await voucherRow(v.id)).balance_pence, 0)
    const page = await ok(guest.get(`/order-api/orders/${res.json.token}`))
    assert.deepEqual([page.voucher_pence, page.paid_pence, page.total_pence], [200, 200, total])
    await ok(owner.post(`/api/orders/${o.id}/mark-paid`, { method: 'cash' }), 'mark paid')
    const done = await orderOf(res.json.token)
    assert.deepEqual([done.payment_status, done.paid_pence], ['paid', total])
    const cash = (await paysOf(o.id)).find(p => p.gateway === 'cash')
    assert.equal(cash.amount_pence, total - 200, 'the counter takes the rest')
  } finally {
    await sql`UPDATE tenants SET ordering_fee_percent = 0 WHERE id = ${ids.a}`
  }
})

test('a card that fails, then the order expires: the hold is released and the voucher can be spent again; rejecting a placed order gives a spent voucher back', async () => {
  await clearTries()
  const v = await newVoucher(150)
  const res = await place({ voucher_codes: [v.code], payment_method: 'demo' })
  assert.equal(res.status, 201, JSON.stringify(res.json))
  const o = await orderOf(res.json.token)
  const card = (await paysOf(o.id)).find(p => p.gateway === 'demo')
  const failed = await ok(confirm(res.json.token, card.id, 'fail'), 'card failed')
  assert.equal(failed.status, 'pending_payment', 'the guest can try again')
  assert.equal((await holdsOf(o.id))[0].status, 'reserved', 'still held while the guest can pay')
  // Half an hour passes.
  await sql`UPDATE orders SET created_at = now() - interval '31 minutes' WHERE id = ${o.id}`
  await expireStaleOrders()
  const gone = await orderOf(res.json.token)
  assert.equal(gone.status, 'expired')
  const [h] = await holdsOf(o.id)
  assert.equal(h.status, 'released')
  assert.equal(h.release_reason, 'The online order was not paid in time')
  const vp = (await paysOf(o.id)).find(p => p.gateway === GIFT_VOUCHER)
  assert.equal(vp.status, 'cancelled')
  assert.equal(gone.voucher_settled_key, 'expired:' + gone.payment_status + ':0')
  assert.equal((await ok(box([v.code]))).voucher_pence, 150, 'spendable again')
  assert.equal((await historyOf(v.id)).filter(x => x.kind === 'redeem').length, 0, 'never spent')

  // Placed with the counter, then turned down: the spent part comes back.
  const res2 = await place({ voucher_codes: [v.code], payment_method: 'pay_at_venue' })
  assert.equal(res2.status, 201, JSON.stringify(res2.json))
  const o2 = await orderOf(res2.json.token)
  assert.equal((await voucherRow(v.id)).balance_pence, 0)
  await ok(owner.post(`/api/orders/${o2.id}/status`, { to: 'rejected', reason: 'Too busy' }), 'reject')
  assert.equal((await voucherRow(v.id)).balance_pence, 150)
  const r = await orderOf(res2.json.token)
  assert.deepEqual([r.status, r.payment_status, r.refunded_pence], ['rejected', 'refunded', 150])
})

test('a voucher the office puts back before the card is paid: the order is still placed, the voucher not spent, the rest due at collection with a note', async () => {
  await clearTries()
  const total = await totalOf(1)
  const v = await newVoucher(120)
  const res = await place({ voucher_codes: [v.code], payment_method: 'demo' })
  assert.equal(res.status, 201, JSON.stringify(res.json))
  const o = await orderOf(res.json.token)
  // As the office's cancel, freeze or new code does (releaseVoucherHolds()).
  await sql`UPDATE voucher_holds SET status = 'released', released_at = now(), release_reason = 'Frozen in the office' WHERE order_id = ${o.id}`
  const card = (await paysOf(o.id)).find(p => p.gateway === 'demo')
  const paid = await ok(confirm(res.json.token, card.id), 'card paid')
  assert.equal(paid.status, 'placed', 'the guest\'s card is never refused')
  const after = await orderOf(res.json.token)
  assert.deepEqual([after.payment_status, after.paid_pence, after.voucher_pence], ['unpaid', total - 120, 0])
  const vp = (await paysOf(o.id)).find(p => p.gateway === GIFT_VOUCHER)
  assert.equal(vp.status, 'failed')
  assert.equal((await voucherRow(v.id)).balance_pence, 120, 'not spent')
  const [note] = await sql`SELECT detail FROM order_events WHERE order_id = ${o.id} AND type = 'note'`
  assert.match(note.detail.message, /was put back before the order was placed: take \u00a31\.20 when the guest collects/)
  // Mark paid takes what is still due.
  await ok(owner.post(`/api/orders/${o.id}/mark-paid`, { method: 'card_terminal' }), 'mark paid')
  assert.equal((await orderOf(res.json.token)).paid_pence, total)
})

test('vouchers that no longer cover the order ask for a payment method; one held in full by another order is refused', async () => {
  await clearTries()
  const one = await totalOf(1)
  const two = await totalOf(2)
  const v = await newVoucher(two)
  // Another order (the guest's other tab) spends part of it.
  const first = await place({ voucher_codes: [v.code] })
  assert.equal(first.status, 201, JSON.stringify(first.json))
  assert.equal((await voucherRow(v.id)).balance_pence, two - one)
  // The box quoted the whole order before; now it is short.
  const short = await place({ voucher_codes: [v.code] }, 2)
  assert.equal(short.status, 422)
  assert.equal(short.json.code, 'voucher_short')
  // With a card it goes through: the voucher pays what it has left, the card the rest.
  const res = await place({ voucher_codes: [v.code], payment_method: 'demo' }, 2)
  assert.equal(res.status, 201, JSON.stringify(res.json))
  assert.equal(res.json.payment.amount_pence, two - (two - one))
  assert.equal((await orderOf(res.json.token)).voucher_pence, two - one)
  // Held in full by that order, still waiting for payment: refused, saying when it is free again.
  const busy = await place({ voucher_codes: [v.code], payment_method: 'demo' })
  assert.equal(busy.status, 409)
  assert.equal(busy.json.error, await waitingWords((await orderOf(res.json.token)).id))
  // Neither a method nor a voucher.
  const none = await place({})
  assert.equal(none.status, 422)
  assert.equal(none.json.error, 'Choose how to pay')
})

test('a voucher held in part by an order waiting for payment (one left at the card step): the box takes the rest and says when the held part is free (O1 review fix P5)', async () => {
  await clearTries()
  const total = await totalOf(2)
  const v = await newVoucher(300)
  const left = await place({ voucher_codes: [v.code], payment_method: 'demo' }, 2)
  assert.equal(left.status, 201, JSON.stringify(left.json))
  const o = await orderOf(left.json.token)
  assert.equal(o.status, 'pending_payment')
  // £5 more lands on it meanwhile (a refund of another order, say): £3 held, £5 free.
  await sql`UPDATE vouchers SET balance_pence = 800 WHERE id = ${v.id}`
  const part = await ok(box([v.code], 2), 'box')
  assert.equal(part.vouchers[0].take_pence, Math.min(500, total))
  assert.equal(part.vouchers[0].note, await waitingWords(o.id, 300))
  // Once that order is given up, the whole voucher is free again and the note goes.
  await sql`UPDATE orders SET created_at = now() - interval '31 minutes' WHERE id = ${o.id}`
  await expireStaleOrders()
  const free = await ok(box([v.code], 2), 'box after')
  assert.equal(free.vouchers[0].take_pence, Math.min(800, total))
  assert.equal(free.vouchers[0].note, undefined)
})

test('wrong codes at the box and at placement count together: ten an hour from one address, then locked out', async () => {
  await clearTries()
  const v = await newVoucher(500)
  for (let i = 0; i < 5; i++) assert.equal((await box(['ZZZZ-ZZZZ-ZZZZ-ZZZ' + 'ABCDE'[i]])).status, 404)
  for (let i = 0; i < 5; i++) {
    const p = await place({ voucher_codes: ['YYYY-YYYY-YYYY-YYY' + 'ABCDE'[i]], payment_method: 'pay_at_venue' })
    assert.equal(p.status, 404, 'a wrong code at placement: ' + JSON.stringify(p.json))
  }
  const locked = await box([v.code])
  assert.equal(locked.status, 429)
  assert.equal(locked.json.error, LOOKUP_LOCKED_WORDS)
  const p = await place({ voucher_codes: [v.code], payment_method: 'pay_at_venue' })
  assert.equal(p.status, 429, 'placement is locked too, even with a right code')
  assert.equal((await voucherRow(v.id)).balance_pence, 500, 'nothing taken')
  assert.equal((await sql`SELECT count(*)::int AS n FROM voucher_holds WHERE voucher_id = ${v.id}`)[0].n, 0, 'nothing held')
  // An order without a voucher is not held up.
  assert.equal((await place({ payment_method: 'pay_at_venue' })).status, 201)
  await clearTries()
})

test('a refund to a voucher that has expired since: credited and lapsed again, so nothing becomes spendable', async () => {
  await clearTries()
  const total = await totalOf(1)
  const v = await newVoucher(total)
  const res = await place({ voucher_codes: [v.code] })
  assert.equal(res.status, 201, JSON.stringify(res.json))
  const o = await orderOf(res.json.token)
  assert.deepEqual([(await voucherRow(v.id)).status, (await voucherRow(v.id)).balance_pence], ['used', 0])
  await sql`UPDATE vouchers SET status = 'expired', ended_at = now() WHERE id = ${v.id}`
  await ok(owner.post(`/api/orders/${o.id}/refund`, {}), 'refund')
  const after = await voucherRow(v.id)
  assert.deepEqual([after.status, after.balance_pence], ['expired', 0])
  const tail = (await historyOf(v.id)).slice(-2).map(x => [x.kind, x.amount_pence])
  assert.deepEqual(tail, [['credit', total], ['expire', -total]])
  assert.equal((await orderOf(res.json.token)).payment_status, 'refunded')
})

test('the vouchers job settles what the order paths missed: an expired order\'s holds released', async () => {
  await clearTries()
  const v = await newVoucher(90)
  const res = await place({ voucher_codes: [v.code], payment_method: 'demo' })
  assert.equal(res.status, 201, JSON.stringify(res.json))
  const o = await orderOf(res.json.token)
  // Expired by something that did not settle its vouchers (a process that stopped half way).
  await sql`UPDATE orders SET status = 'expired', cancelled_at = now() WHERE id = ${o.id}`
  assert.equal((await holdsOf(o.id))[0].status, 'reserved')
  const out = await sweepOrderVouchers({ tenantId: ids.a })
  assert.equal(out.released, 1)
  assert.ok(out.settled >= 1)
  assert.equal((await holdsOf(o.id))[0].status, 'released')
  assert.deepEqual(await sweepOrderVouchers({ tenantId: ids.a }), { settled: 0, released: 0 }, 'once')
})
