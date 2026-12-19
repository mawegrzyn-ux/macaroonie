// Gift vouchers on the kiosk (gift vouchers K1, docs/VOUCHERS.md 6.6): the
// kiosk's config says whether its venue spends money vouchers (null while
// Vouchers is off; a design with the kiosk off, or for other venues, leaves
// it off); a voucher pays a whole order (held, kept to 24 hours on Pay, used
// once when the order arrives) or part of it with a card for the rest (the
// card machine refuses more than the order less the kiosk's holds, and its
// approval keeps the holds); a voucher that was put back before a paid order
// arrives is refused and saved for the manager to sort out (Till reports),
// and sending again changes nothing; a gift voucher with a tip is refused.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, getApp, sql, ok, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { linkDevice } from './support/devices.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { withTenant } from '../src/config/db.js'
import { deviceVouchers, KEEP_HOURS, HOLD_MINUTES } from '../src/services/voucherSvc.js'
import { kioskOrder, normaliseDesign, payMethods } from '../../shared/kiosk.js'
import { posChoices } from '../../shared/pos/pricing.js'
import { GIFT_VOUCHER } from '../../shared/pos/checks.js'
import { ulid } from '../../shared/pos/ids.js'

let ids, mine, owner, kiosk, reader, config, money, dish

async function device(d, method, url, body) {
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
  return { status: res.statusCode, json, body: res.body }
}

/** A voucher of tenant A bought at the office: { id, code }. */
async function newVoucher(amount) {
  const out = await ok(owner.post('/api/vouchers/issue', { design_id: money.id, amount_pence: amount, count: 1, paid_by: 'cash' }))
  return { id: out.vouchers[0].id, code: out.vouchers[0].code }
}

/** The kiosk's basket of `qty` of the first dish that orders as it is. */
const basket = qty => [{ key: 'a', item_id: dish.item.id, selection: { choices: dish.choices }, qty }]

/** The order as the kiosk places it (shared kioskOrder()), with a gift voucher and a card as given. */
function order(checkId, qty, { voucher = null, payment = null } = {}) {
  return kioskOrder(config, basket(qty), {
    device: { id: kiosk.device_id, venue_id: mine.ids.venue }, checkId, newId: ulid,
    order_type_id: config.order_types[0]?.id || null, tent: null, number: 1, order_no: 1,
    voucher, payment, send: false,
  })
}

/** What an order of `qty` comes to. */
const totalOf = qty => {
  const r = order(ulid(), qty)
  assert.ok(r.ok, r.error)
  return r.totals.total
}

async function send(events) {
  const res = await device(kiosk, 'POST', '/pos-api/events', { events })
  assert.equal(res.status, 200, res.body)
  return res.json.results
}

/** A hold for a kiosk order, as Voucher.jsx reserves it. */
const hold = (code, checkId, amount) => device(kiosk, 'POST', '/pos-api/vouchers/holds', { code, check_id: checkId, payment_id: ulid(), amount })
const holdRow = id => sql`SELECT * FROM voucher_holds WHERE id = ${id}`.then(r => r[0])
const voucherRow = id => sql`SELECT * FROM vouchers WHERE id = ${id}`.then(r => r[0])
const checkRow = id => sql`SELECT status FROM pos_checks WHERE id = ${id}`.then(r => r[0])
/** Minutes from a hold's reserving to its expiry. */
const keptMinutes = h => Math.round((new Date(h.expires_at) - new Date(h.reserved_at)) / 60_000)

before(async () => {
  ids = await resetAndSeed()
  mine = await fillTenant(A.owner, ids.a)
  assert.deepEqual(mine.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  const designs = await ok(owner.get('/api/vouchers/designs'))
  money = designs.find(d => d.kind === 'money' && d.status === 'on_sale')
  assert.ok(money, 'a money design on sale (fixture)')
  reader = await ok(owner.post(`/api/pos/venues/${mine.ids.venue}/card-readers`, { provider: 'test', name: 'Voucher kiosk machine' }))
  kiosk = await linkDevice(owner, mine.ids.venue, { kind: 'kiosk', name: 'Voucher kiosk', settings: { card_reader: reader.id } })
  const cfg = await device(kiosk, 'GET', '/pos-api/config')
  assert.equal(cfg.status, 200, cfg.body)
  config = { ...cfg.json, design: normaliseDesign(cfg.json.design) }
  // The first dish that orders as it is, with the fewest choices a guest must make.
  for (const it of Object.values(config.items)) {
    if (it.kind === 'combo') continue
    const choices = {}
    for (const c of it.pos_choices || posChoices(it, config.groups || {})) if (c.min > 0) choices[c.key] = c.options.slice(0, c.min).map(o => o.id)
    dish = { item: it, choices }
    const r = order(ulid(), 1)
    if (r.ok && r.totals.total > 0) break
    dish = null
  }
  assert.ok(dish, 'a dish the kiosk can order')
})
after(async () => { await closeApp() })

test('config: a kiosk is told whether its venue spends gift vouchers; payMethods() offers Gift voucher then', async () => {
  assert.deepEqual(config.vouchers, { spend: true }, 'Vouchers on, a money design spent on kiosks')
  assert.deepEqual(payMethods(config.design, { card_reader: reader.id }, config.vouchers), ['card', 'voucher', 'counter'])
  assert.deepEqual(payMethods(normaliseDesign({ ...config.design, checkout: { ...config.design.checkout, pay_voucher: false } }), { card_reader: reader.id }, config.vouchers),
    ['card', 'counter'], 'the designer switches it off')

  // A design with the kiosk off, or for other venues only, leaves it off (rolled back).
  await assert.rejects(withTenant(ids.a, async tx => {
    await tx`UPDATE voucher_designs SET product = product || jsonb_build_object('spend', COALESCE(product->'spend', '{}'::jsonb) || '{"kiosk": false}'::jsonb)
              WHERE tenant_id = ${ids.a} AND kind = 'money'`
    assert.deepEqual(await deviceVouchers(tx, ids.a, mine.ids.venue, 'kiosk'), { spend: false })
    assert.deepEqual(await deviceVouchers(tx, ids.a, mine.ids.venue, 'till'), { spend: true })
    throw new Error('roll back')
  }), /roll back/)
  await assert.rejects(withTenant(ids.a, async tx => {
    await tx`UPDATE voucher_designs SET product = product || jsonb_build_object('venue_ids', jsonb_build_array(${ulid()}::text))
              WHERE tenant_id = ${ids.a} AND kind = 'money'`
    assert.deepEqual(await deviceVouchers(tx, ids.a, mine.ids.venue, 'kiosk'), { spend: false }, 'designs for other venues only')
    throw new Error('roll back')
  }), /roll back/)

  // Vouchers off for the group: null, and the kiosk offers no Gift voucher.
  const settings = await ok(owner.get('/api/vouchers/settings'))
  await ok(owner.put('/api/vouchers/settings', { enabled: false, settings: settings.settings }))
  try {
    const off = await device(kiosk, 'GET', '/pos-api/config')
    assert.equal(off.json.vouchers, null)
    assert.notEqual(off.json.version, config.version, 'a new version: the kiosk takes it on its next load')
    assert.deepEqual(payMethods(config.design, { card_reader: reader.id }, off.json.vouchers), ['card', 'counter'])
  } finally {
    await ok(owner.put('/api/vouchers/settings', { enabled: true, settings: settings.settings }))
  }
})

test('a voucher pays the whole order: held for the order, kept on Pay, used once when it arrives', async () => {
  const total = totalOf(1)
  const v = await newVoucher(Math.max(total + 1000, 2500))
  const checkId = ulid()
  const look = await device(kiosk, 'POST', '/pos-api/vouchers/lookup', { code: v.code, total })
  assert.equal(look.status, 200, look.body)
  assert.equal(look.json.voucher.take_pence, total, 'the lesser of what it has and the total')
  const held = await hold(v.code, checkId, look.json.voucher.take_pence)
  assert.equal(held.status, 201, held.body)
  assert.equal(keptMinutes(await holdRow(held.json.hold.id)), HOLD_MINUTES.kiosk, 'a kiosk hold lasts 30 minutes')
  const kept = await device(kiosk, 'POST', `/pos-api/vouchers/holds/${held.json.hold.id}/keep`, {})
  assert.equal(kept.status, 200, kept.body)
  assert.equal(keptMinutes(await holdRow(held.json.hold.id)), KEEP_HOURS * 60, 'kept to 24 hours once the guest presses Pay')

  const h = held.json.hold
  const r = order(checkId, 1, { voucher: { hold_id: h.id, payment_id: h.payment_id, amount: h.amount, label: h.label } })
  assert.ok(r.ok, r.error)
  assert.deepEqual(r.events.filter(e => e.type === 'payment.added').map(e => e.payload.payment.tender), [GIFT_VOUCHER], 'the voucher alone')
  const res = await send(r.events)
  assert.ok(res.every(x => x.ok), JSON.stringify(res))
  assert.equal((await checkRow(checkId)).status, 'closed')
  const used = await holdRow(h.id)
  assert.equal(used.status, 'used')
  assert.equal((await voucherRow(v.id)).balance_pence, Math.max(total + 1000, 2500) - total)
  const [redeem] = await sql`SELECT amount_pence, channel FROM voucher_history WHERE voucher_id = ${v.id} AND kind = 'redeem'`
  assert.deepEqual([redeem.amount_pence, redeem.channel], [-total, 'kiosk'])

  // Sent again (the outbox after a lost reply): nothing changes.
  const again = await send(r.events)
  assert.ok(again.every(x => x.ok || x.duplicate), JSON.stringify(again))
  assert.equal((await voucherRow(v.id)).balance_pence, Math.max(total + 1000, 2500) - total, 'used once')
})

test('a voucher and a card: the card takes only what is left, and its approval keeps the voucher', async () => {
  // Enough dishes that a £10 voucher leaves something for the card.
  const qty = Math.ceil(2500 / totalOf(1))
  const total = totalOf(qty)
  const v = await newVoucher(1000)
  const checkId = ulid()
  const look = await device(kiosk, 'POST', '/pos-api/vouchers/lookup', { code: v.code, total })
  assert.deepEqual([look.json.voucher.take_pence, look.json.voucher.left_after_pence], [1000, 0], 'it takes all it has')
  const held = await hold(v.code, checkId, 1000)
  assert.equal(held.status, 201, held.body)
  const h = held.json.hold

  const payId = ulid()
  const noTotal = await device(kiosk, 'POST', '/pos-api/card/payments', { payment_id: payId, amount: total - 1000, check_id: checkId })
  assert.equal(noTotal.status, 422, 'a kiosk sends its order\'s total with the check id')
  const tooMuch = await device(kiosk, 'POST', '/pos-api/card/payments', { payment_id: payId, amount: total, check_id: checkId, total })
  assert.equal(tooMuch.status, 409, tooMuch.body)
  assert.equal(tooMuch.json.code, 'amount')
  const start = await device(kiosk, 'POST', '/pos-api/card/payments', { payment_id: payId, amount: total - 1000, check_id: checkId, total })
  assert.equal(start.status, 200, start.body)
  assert.equal(keptMinutes(await holdRow(h.id)), HOLD_MINUTES.kiosk, 'not kept before the card is approved')
  const approved = await device(kiosk, 'POST', `/pos-api/card/payments/${start.json.id}/test`, { result: 'approve' })
  assert.equal(approved.json.status, 'approved', approved.body)
  assert.equal(keptMinutes(await holdRow(h.id)), KEEP_HOURS * 60, 'the card\'s approval keeps the voucher for the order')

  const r = order(checkId, qty, {
    voucher: { hold_id: h.id, payment_id: h.payment_id, amount: h.amount, label: h.label },
    payment: { id: payId, card_payment_id: start.json.id, ref: 'Test card', label: 'Test card' },
  })
  assert.ok(r.ok, r.error)
  const pays = r.events.filter(e => e.type === 'payment.added').map(e => [e.payload.payment.tender, e.payload.payment.amount])
  assert.deepEqual(pays, [[GIFT_VOUCHER, 1000], ['card_integrated', total - 1000]], 'the voucher first, then the card for the rest')
  const res = await send(r.events)
  assert.ok(res.every(x => x.ok), JSON.stringify(res))
  assert.equal((await checkRow(checkId)).status, 'closed')
  assert.equal((await holdRow(h.id)).status, 'used')
  assert.equal((await voucherRow(v.id)).balance_pence, 0)
  const [card] = await sql`SELECT check_id, used_event_id FROM pos_card_payments WHERE id = ${start.json.id}`
  assert.equal(card.check_id, checkId)
  assert.ok(card.used_event_id, 'the card payment is on the order')
})

test('a voucher put back before the paid order arrives: refused, and saved for the manager to sort out', async () => {
  const total = totalOf(1)
  const v = await newVoucher(Math.max(total, 1000))
  const checkId = ulid()
  const held = await hold(v.code, checkId, total)
  assert.equal(held.status, 201, held.body)
  const h = held.json.hold
  // As the minute job does once a kept hold's 24 hours have gone.
  const back = await device(kiosk, 'POST', `/pos-api/vouchers/holds/${h.id}/release`, {})
  assert.equal(back.status, 200, back.body)
  assert.equal((await device(kiosk, 'POST', `/pos-api/vouchers/holds/${h.id}/keep`, {})).json.code, 'released', 'Pay on a voucher put back: scan it again')

  const r = order(checkId, 1, { voucher: { hold_id: h.id, payment_id: h.payment_id, amount: h.amount, label: h.label } })
  assert.ok(r.ok, r.error)
  const res = await send(r.events)
  const pay = r.events.findIndex(e => e.type === 'payment.added')
  assert.equal(res[pay].ok, false)
  assert.match(res[pay].error, /put back/)
  assert.ok(res.slice(0, pay).every(x => x.ok), 'the order itself arrives')
  assert.equal((await checkRow(checkId)).status, 'open', 'not paid: the till takes payment')
  const conflicts = await ok(owner.get(`/api/pos/venues/${mine.ids.venue}/conflicts`))
  const mineOnes = conflicts.filter(c => c.check_id === checkId)
  assert.ok(mineOnes.some(c => c.type === 'payment.added' && /put back/.test(c.error)), 'in Till reports for the manager')
  assert.equal(JSON.stringify(mineOnes).includes(v.code.replace(/-/g, '')), false, 'never the code')
  assert.equal((await voucherRow(v.id)).balance_pence, Math.max(total, 1000), 'nothing taken')

  // Sent again from the outbox: refused once only, nothing more saved.
  const again = await send(r.events)
  assert.equal(again[pay].ok, false)
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM pos_event_rejections WHERE check_id = ${checkId} AND type = 'payment.added'`
  assert.equal(n, 1)
})

test('a kiosk\'s gift voucher takes no tip; another kiosk order\'s hold isn\'t counted for this card', async () => {
  const total = totalOf(1)
  const v = await newVoucher(Math.max(total, 1000))
  const checkId = ulid()
  const held = await hold(v.code, checkId, total)
  assert.equal(held.status, 201, held.body)
  const h = held.json.hold
  const r = order(checkId, 1, { voucher: { hold_id: h.id, payment_id: h.payment_id, amount: h.amount, label: h.label } })
  const tipped = r.events.map(e => e.type === 'payment.added' ? { ...e, payload: { payment: { ...e.payload.payment, tip: 100 } } } : e)
  const res = await send(tipped)
  const pay = tipped.findIndex(e => e.type === 'payment.added')
  assert.equal(res[pay].ok, false, 'no tip on a gift voucher')
  assert.equal((await holdRow(h.id)).status, 'reserved', 'the voucher is not used')
  // The card for another order of this kiosk isn't held back by this order's voucher.
  const other = await device(kiosk, 'POST', '/pos-api/card/payments', { payment_id: ulid(), amount: total, check_id: ulid(), total })
  assert.equal(other.status, 200, other.body)
  await device(kiosk, 'POST', `/pos-api/card/payments/${other.json.id}/test`, { result: 'decline' })
  await device(kiosk, 'POST', `/pos-api/vouchers/holds/${h.id}/release`, {})
})
