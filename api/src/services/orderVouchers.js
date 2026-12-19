// src/services/orderVouchers.js
//
// Gift vouchers at the online checkout (docs/VOUCHERS.md 6.7, 7, 13; step
// O1, migration 358). Money vouchers only: printed cards and item vouchers
// are spent at the till (spendProblem() in shared/vouchers.js says so in its
// own words). A guest types up to two codes in the checkout's Gift voucher
// box; each pays what it has, up to what is still due, and the card (or the
// counter, with Pay when you collect) pays the rest. Vouchers that cover the
// whole order need no payment method at all.
//
//   quoteVouchers()      the box (POST /order-api/venues/:id/voucher): what
//                        each code would take off this order, never the
//                        balance (D15), behind the tries
//   checkOrderCodes()    placement's tries: wrong codes counted in a
//                        transaction that commits, before createOrder()'s own
//   planOrderVouchers()  in createOrder()'s transaction: each voucher's row
//                        locked, then its holds; what it takes
//   holdOrderVouchers()  in the same transaction, once the order row exists:
//                        a hold (reserveHold(), channel online, order_id) and
//                        an order_payments row (gateway gift_voucher, pending)
//                        for each
//   useOrderVouchers()   when the order is placed (the card paid, Pay when
//                        you collect, or the vouchers cover it all), in the
//                        placing transaction: each hold used (history redeem,
//                        source hold, once), its payment succeeded
//   settleOrderVouchers()  an order that ended without being placed, or was
//                        rejected or cancelled: its reserved holds released,
//                        its pending voucher payments cancelled. Used vouchers
//                        come back only through refunds (the gift_voucher
//                        gateway's refund() credits them), so nothing is
//                        credited twice. Sets orders.voucher_settled_key.
//   sweepOrderVouchers() the vouchers minute job: orders whose key differs.
//
// Locks go order, then voucher, then its holds, everywhere here (the
// vouchers area's rule is voucher first, then its holds or issues).

import { withTenant, systemSql } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import { findByCode, reserveHold, behindTries, addressKey, addHistory, releaseHoldRow, WRONG_CODE } from './voucherSvc.js'
import { spendProblem, available, money, LOOKUP_LOCKED_WORDS } from '../../../shared/vouchers.js'
import { GIFT_VOUCHER } from './paymentGateways/giftVoucher.js'

export { GIFT_VOUCHER }

// At most this many codes on one order (6.7).
export const MAX_ORDER_VOUCHERS = 2
// Wrong codes from one address, the box and placement together (section 13: 10 an hour per IP).
export const ORDER_TRIES = { max: 10, minutes: 60 }
// An online hold lasts the order's own expiry plus this (section 4).
export const HOLD_AFTER_EXPIRY_MINUTES = 15

export const orderTries = ip => ({ key: addressKey('order-ip', ip), ...ORDER_TRIES })

const ENDED = ['expired', 'cancelled', 'rejected']
const settledKey = o => o.status + ':' + o.payment_status + ':' + (Number(o.refunded_pence) || 0)

/** Whether the group takes gift vouchers (Vouchers on, migration 327). */
export async function vouchersOn(tx, tenantId) {
  const [s] = await tx`SELECT enabled FROM voucher_settings WHERE tenant_id = ${tenantId}`
  return !!s?.enabled
}

const liveHolds = (tx, tenantId, voucherId, { lock = false } = {}) => lock
  ? tx`SELECT * FROM voucher_holds WHERE tenant_id = ${tenantId} AND voucher_id = ${voucherId} AND status = 'reserved' ORDER BY id FOR UPDATE`
  : tx`SELECT * FROM voucher_holds WHERE tenant_id = ${tenantId} AND voucher_id = ${voucherId} AND status = 'reserved' ORDER BY id`

/**
 * The card's part kept at or over its gateway's least charge (`minimum`,
 * Stripe's 30p in pounds; 0 for Pay when you collect): when the vouchers'
 * takes would leave the card 1p up to the minimum, the last ones take less
 * so the card charges the minimum. Nothing changes when the vouchers pay it
 * all, or when the whole order is under the minimum (no split could work).
 * Takes in, takes out (the same order).
 */
export function leaveMinimum(takes, due, minimum) {
  const out = takes.slice()
  const left = due - out.reduce((n, t) => n + t, 0)
  if (!(minimum > 0) || left <= 0 || left >= minimum || due < minimum) return out
  let short = minimum - left
  for (let i = out.length - 1; i >= 0 && short > 0; i--) {
    const less = Math.min(out[i], short)
    out[i] -= less
    short -= less
  }
  return out
}

/**
 * A voucher's holds for online orders still waiting for payment (reserved,
 * with an order), and about when they let go: the minute job gives such an
 * order up when it has waited PENDING_TTL_MINS and releases its holds then,
 * HOLD_AFTER_EXPIRY_MINUTES before the holds' own expiry (a backstop), and a
 * minute for the job. { pence, uses, free_at } or null.
 */
export function waitingHolds(holds, now = new Date()) {
  const live = (holds || []).filter(h => h && h.status === 'reserved' && h.order_id && h.expires_at)
  if (!live.length) return null
  const last = Math.max(...live.map(h => new Date(h.expires_at).getTime()))
  return {
    pence: live.reduce((n, h) => n + (Number(h.amount_pence) || 0), 0),
    uses: live.reduce((n, h) => n + (Number(h.uses) || 0), 0),
    free_at: new Date(Math.max(last - (HOLD_AFTER_EXPIRY_MINUTES - 1) * 60_000, now.getTime() + 60_000)),
  }
}

const clock = (at, tz) => {
  try { return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: tz || 'Europe/London' }).format(at) } catch { return new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' }).format(at) }
}

/** The box's words for a voucher held by an order waiting for payment: all of it, or `pence` of it. */
export function waitingWords(wait, tz, { part = false } = {}) {
  const when = 'it is free again at about ' + clock(wait.free_at, tz)
  return part
    ? money(wait.pence) + ' of this gift voucher is held for an order waiting for payment: ' + when
    : 'This gift voucher is held for an order waiting for payment: ' + when
}

/**
 * Why a voucher can't be spent online (spendProblem()), in the box's words:
 * when only holds of orders waiting for payment stop it (a guest's own
 * order they left at the card step, say), it says so and when it is free.
 */
function onlineProblem(v, venue, holds) {
  const opts = { channel: 'online', venue_id: venue.id, currency: venue.currency, tz: venue.timezone }
  const why = spendProblem(v, { ...opts, holds })
  if (!why) return null
  const wait = waitingHolds(holds)
  if (wait && !spendProblem(v, { ...opts, holds: holds.filter(h => !(h.order_id && h.expires_at)) })) return waitingWords(wait, venue.timezone)
  return why
}

const triesError = () => httpError(429, LOOKUP_LOCKED_WORDS, { code: 'tries' })
const wrongError = () => httpError(404, WRONG_CODE, { code: 'voucher_unknown' })

/**
 * What each code would take off an order still owing `due` pence, in the
 * order given (the code just typed last). { vouchers: [{ code_hint,
 * take_pence, note? }], voucher_pence, due_pence, card_minimum_pence? }. A
 * note: part of the voucher is held for an order waiting for payment
 * (waitingWords()); a voucher held in full gets those words as its 409. A take of
 * 0: the order is paid in full by the ones before it, or the card's least
 * charge (`minimum`, leaveMinimum()) took it back; card_minimum_pence is
 * there only when that minimum lowered a take. Unknown codes count against the address
 * (404, the one answer for unknown and wrong); a voucher that can't be spent
 * here gets spendProblem()'s words (409, not counted: the code is right).
 */
export async function quoteVouchers(venue, { codes, due, ip, minimum = 0 }) {
  const tenantId = venue.tenant_id
  const out = await withTenant(tenantId, tx => behindTries(tx, tenantId, orderTries(ip), async () => {
    if (!(await vouchersOn(tx, tenantId))) return { off: true }
    let left = Math.max(0, Math.round(Number(due) || 0))
    const seen = new Set()
    const vouchers = []
    for (const raw of codes) {
      const v = await findByCode(tx, tenantId, raw)
      if (!v) return { unknown: true }
      if (seen.has(v.id)) return { problem: 'This gift voucher is on your order already', code_hint: v.code_hint }
      seen.add(v.id)
      const holds = await liveHolds(tx, tenantId, v.id)
      const why = onlineProblem(v, venue, holds)
      if (why) return { problem: why, code_hint: v.code_hint }
      const take = Math.min(available(v, holds), left)
      // Part of it held for an order waiting for payment: say so, and when it is free.
      const wait = waitingHolds(holds)
      const note = wait && take < Math.min(available(v, []), left) ? waitingWords(wait, venue.timezone, { part: true }) : null
      vouchers.push({ code_hint: v.code_hint, take_pence: take, ...(note ? { note } : {}) })
      left -= take
    }
    const total = Math.max(0, Math.round(Number(due) || 0))
    const takes = leaveMinimum(vouchers.map(x => x.take_pence), total, minimum)
    const lowered = takes.some((t, i) => t !== vouchers[i].take_pence)
    vouchers.forEach((x, i) => { x.take_pence = takes[i] })
    const pence = takes.reduce((n, t) => n + t, 0)
    return { vouchers, voucher_pence: pence, due_pence: total - pence, ...(lowered ? { card_minimum_pence: minimum } : {}) }
  }))
  if (out.locked_until) throw triesError()
  if (out.off) throw httpError(422, 'Gift vouchers can\'t be used here', { code: 'vouchers_off' })
  if (out.unknown) throw wrongError()
  if (out.problem) throw httpError(409, out.problem, { code: 'voucher', code_hint: out.code_hint })
  return out
}

/**
 * Placement's tries (D14): every code looked up behind the address's tries
 * in a transaction that commits, so an order with a wrong code counts even
 * though createOrder()'s own transaction is never made. 429 while locked,
 * 404 for a code no voucher of the group has.
 */
export async function checkOrderCodes(venue, codes, ip) {
  const tenantId = venue.tenant_id
  const out = await withTenant(tenantId, tx => behindTries(tx, tenantId, orderTries(ip), async () => {
    if (!(await vouchersOn(tx, tenantId))) return { off: true }
    for (const raw of codes) {
      if (!(await findByCode(tx, tenantId, raw))) return { unknown: true }
    }
    return { ok: true }
  }))
  if (out.locked_until) throw triesError()
  if (out.off) throw httpError(422, 'Gift vouchers can\'t be used here: please remove the voucher', { code: 'vouchers_off' })
  if (out.unknown) throw wrongError()
}

/**
 * In createOrder()'s transaction, before the order row is written: each
 * voucher's row locked (then its holds), spendProblem() with channel online
 * and every live hold, and what it takes: the lesser of what is available
 * and what is still due, less what the card's least charge needs
 * (`minimum`, leaveMinimum()). [{ code, voucher, take }] (takes of 0 left out).
 */
export async function planOrderVouchers(tx, venue, { codes, due, minimum = 0 }) {
  const tenantId = venue.tenant_id
  let left = Math.max(0, Math.round(Number(due) || 0))
  const seen = new Set()
  const plan = []
  for (const raw of codes) {
    const found = await findByCode(tx, tenantId, raw)
    if (!found) throw wrongError()
    if (seen.has(found.id)) continue
    seen.add(found.id)
    const [v] = await tx`SELECT * FROM vouchers WHERE id = ${found.id} AND tenant_id = ${tenantId} FOR UPDATE`
    const holds = await liveHolds(tx, tenantId, v.id, { lock: true })
    const why = onlineProblem(v, venue, holds)
    if (why) throw httpError(409, why, { code: 'voucher', code_hint: v.code_hint })
    const take = Math.min(available(v, holds), left)
    if (take <= 0) continue
    plan.push({ code: raw, voucher: v, take })
    left -= take
  }
  const takes = leaveMinimum(plan.map(p => p.take), Math.max(0, Math.round(Number(due) || 0)), minimum)
  return plan.map((p, i) => ({ ...p, take: takes[i] })).filter(p => p.take > 0)
}

/**
 * Once the order row exists (same transaction): a hold for each planned take
 * (reserveHold(): voucher row, then its holds, spendProblem() again with the
 * amount), lasting to `expires_at`, and its order_payments row, pending, with
 * the hold as its ref. These rows are written before any card payment, so
 * refundOrder() (newest first) gives the card back first (D9).
 */
export async function holdOrderVouchers(tx, venue, order, plan, { expires_at }) {
  const out = []
  for (const p of plan) {
    const res = await reserveHold(tx, venue.tenant_id, {
      code: p.code, channel: 'online', venue, amount: p.take, order_id: order.id, expires_at,
    })
    if (res.unknown) throw wrongError()
    const [pay] = await tx`
      INSERT INTO order_payments (order_id, tenant_id, gateway, gateway_ref, amount_pence, status, raw)
      VALUES (${order.id}, ${order.tenant_id}, ${GIFT_VOUCHER}, ${res.hold.id}, ${p.take}, 'pending',
              ${tx.json({ hold_id: res.hold.id, voucher_id: p.voucher.id, code_hint: p.voucher.code_hint, venue_id: venue.id })})
      RETURNING id`
    out.push({ payment_id: pay.id, hold_id: res.hold.id, amount_pence: p.take })
  }
  return out
}

/** A voucher payment's hold, its voucher's row locked first, then the hold. */
async function lockPaymentHold(tx, tenantId, pay) {
  const holdId = pay.raw?.hold_id || pay.gateway_ref
  const [head] = await tx`SELECT voucher_id FROM voucher_holds WHERE id = ${holdId} AND tenant_id = ${tenantId}`
  if (!head) return null
  await tx`SELECT id FROM vouchers WHERE id = ${head.voucher_id} AND tenant_id = ${tenantId} FOR UPDATE`
  const [h] = await tx`SELECT * FROM voucher_holds WHERE id = ${holdId} AND tenant_id = ${tenantId} FOR UPDATE`
  return h || null
}

/**
 * The order is being placed (the caller's transaction, the order row locked
 * or just written): each pending voucher payment's hold used (history redeem
 * of its amount, source hold, so once) and the payment succeeded. A hold the
 * office released meanwhile (a cancel, a freeze, a new code) can't be used:
 * that payment fails and the rest is taken at collection; the order is still
 * placed, so a card the guest paid is never refused. { used, failed:
 * [{ payment_id, amount_pence, code_hint }] }: the caller adds used to
 * paid_pence and takes failed off voucher_pence.
 */
export async function useOrderVouchers(tx, order, { by = null } = {}) {
  if (!(Number(order.voucher_pence) > 0)) return { used: 0, failed: [] }
  const tenantId = order.tenant_id
  const pays = await tx`
    SELECT * FROM order_payments
     WHERE order_id = ${order.id} AND tenant_id = ${tenantId} AND gateway = ${GIFT_VOUCHER} AND status = 'pending'
     ORDER BY created_at, id`
  let used = 0
  const failed = []
  for (const p of pays) {
    const h = await lockPaymentHold(tx, tenantId, p)
    if (h && h.status === 'reserved') {
      await tx`
        UPDATE voucher_holds SET status = 'used', used_event_id = ${'order:' + order.id}, used_at = now(), updated_at = now()
         WHERE id = ${h.id} AND tenant_id = ${tenantId}`
      const [v] = await tx`SELECT * FROM vouchers WHERE id = ${h.voucher_id} AND tenant_id = ${tenantId}`
      await addHistory(tx, v, {
        kind: 'redeem', amount_pence: -h.amount_pence, source_kind: 'hold', source_id: h.id,
        venue_id: h.venue_id, channel: 'online', created_by: by || ('Online order ' + order.order_number),
      })
    }
    if (h && (h.status === 'reserved' || h.status === 'used')) {
      await tx`UPDATE order_payments SET status = 'succeeded', updated_at = now() WHERE id = ${p.id} AND tenant_id = ${tenantId}`
      used += p.amount_pence
    } else {
      await tx`
        UPDATE order_payments SET status = 'failed', raw = raw || ${tx.json({ failed: 'The voucher was put back before the order was placed' })}, updated_at = now()
         WHERE id = ${p.id} AND tenant_id = ${tenantId}`
      failed.push({ payment_id: p.id, amount_pence: p.amount_pence, code_hint: p.raw?.code_hint || null })
    }
  }
  return { used, failed }
}

/**
 * Settle an order's gift vouchers (idempotent): one that ended without
 * being placed (expired, or cancelled while unpaid) or was rejected or
 * cancelled gets its reserved holds released and its pending voucher
 * payments cancelled. A used voucher comes back through refundOrder() (the
 * gift_voucher gateway's credit), which reject and cancel run first.
 * Stamps voucher_settled_key. { released, key } or null.
 */
export async function settleOrderVouchers(tenantId, orderId) {
  return withTenant(tenantId, async tx => {
    const [o] = await tx`
      SELECT id, tenant_id, status, payment_status, refunded_pence, voucher_pence FROM orders
       WHERE id = ${orderId} AND tenant_id = ${tenantId} FOR UPDATE`
    if (!o) return null
    let released = 0
    if (ENDED.includes(o.status)) {
      // Pending ones, and any cancelled with the order whose hold is still reserved.
      const pays = await tx`
        SELECT * FROM order_payments
         WHERE order_id = ${o.id} AND tenant_id = ${tenantId} AND gateway = ${GIFT_VOUCHER} AND status IN ('pending', 'cancelled')
         ORDER BY created_at, id`
      const reason = o.status === 'expired' ? 'The online order was not paid in time'
        : o.status === 'rejected' ? 'The online order was rejected' : 'The online order was cancelled'
      for (const p of pays) {
        const h = await lockPaymentHold(tx, tenantId, p)
        if (h && h.status === 'reserved' && (await releaseHoldRow(tx, tenantId, h, reason)).status === 'released') released++
        if (p.status === 'pending') {
          await tx`UPDATE order_payments SET status = 'cancelled', updated_at = now() WHERE id = ${p.id} AND tenant_id = ${tenantId}`
        }
      }
    }
    const key = settledKey(o)
    await tx`UPDATE orders SET voucher_settled_key = ${key} WHERE id = ${o.id} AND tenant_id = ${tenantId}`
    return { released, key }
  })
}

/**
 * The vouchers minute job's part: orders a voucher paid for, made in the
 * last 60 days, whose settled key differs from their state now, oldest
 * first, settled each in its tenant's transaction (system mode finds them).
 * { settled, released }.
 */
export async function sweepOrderVouchers({ tenantId = null, log = null, limit = 200 } = {}) {
  const only = tenantId ? systemSql`AND o.tenant_id = ${tenantId}` : systemSql``
  const rows = await systemSql`
    SELECT o.id, o.tenant_id FROM orders o
     WHERE o.voucher_pence > 0 AND o.created_at > now() - interval '60 days' ${only}
       AND o.voucher_settled_key IS DISTINCT FROM (o.status || ':' || o.payment_status || ':' || COALESCE(o.refunded_pence, 0))
     ORDER BY o.created_at, o.id
     LIMIT ${limit}`
  const out = { settled: 0, released: 0 }
  for (const r of rows) {
    try {
      const res = await settleOrderVouchers(r.tenant_id, r.id)
      if (res) { out.settled++; out.released += res.released }
    } catch (err) {
      log?.warn?.({ err: err?.message, order: r.id }, 'Online order gift vouchers not settled')
    }
  }
  return out
}
