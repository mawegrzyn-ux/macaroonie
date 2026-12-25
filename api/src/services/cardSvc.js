// src/services/cardSvc.js
//
// Card machine payments (migration 193): the one place an attempt is
// started, checked, cancelled or refunded. Providers are in
// services/cardMachines/; routes (posApi.js for devices, cardSetup.js for
// Store tech) only call in here. Provider calls never run inside a database
// transaction: a row is written first (pending), the provider is asked, and
// the answer is written back, so a slow card machine holds no locks and a
// crash leaves a pending row that the next check picks up.
//
// Whether a payment reaches a check is decided by the sequencer
// (shared/pos/cards.js) from these rows; this file only keeps them true.

import { withTenant, systemSql } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import { unseal } from './vault.js'
import { isPractice } from './practice.js'
import { stripeFor, platformKeys, keyMode, ownNotReadyError } from './stripeConnect.js'
import { provider, FINAL, CardMachineError, TIMEOUT_MS } from './cardMachines/index.js'
import { checkTotals } from '../../../shared/pos/pricing.js'
import { kioskHeldPence, keepKioskHolds } from './voucherSvc.js'

// How often a waiting device may make us ask the provider again.
const CHECK_EVERY_MS = 1200
// A sale waiting this long is given up (the card machine timed out long ago).
const GIVE_UP_MS = 15 * 60_000
// A start still running. startSale() writes the row (no provider_ref, never
// checked) before it asks the provider, and its answer can take two calls
// of up to TIMEOUT_MS each (Stripe and Dojo: the intent, then the machine).
// Until then a row with no reference may be one whose start is still under
// way on another process, not one whose answer was lost: asked about then
// (the till's pickup of a busy machine, the minute sweep), it would be
// resumed, and SumUp without the affiliate key fails it while the checkout
// goes on to the machine (review of outstanding 283, 19 Dec 2026).
export const STARTING_MS = 2 * TIMEOUT_MS + 10_000

const ROW = `id, tenant_id, venue_id, reader_id, account_id, provider, kind, sale_id, device_id, staff_id, check_id, payment_id,
  reference, amount, tip, status, message, provider_ref, provider_ref2, card_brand, card_last4, refunded, used_event_id,
  used_at, checked_at, finished_at, created_at, updated_at`

/** What a device or Store tech sees of an attempt. */
export function paymentView(r) {
  if (!r) return null
  return {
    id: r.id, kind: r.kind, sale_id: r.sale_id, reader_id: r.reader_id, provider: r.provider,
    check_id: r.check_id, payment_id: r.payment_id, reference: r.reference,
    amount: r.amount, tip: r.tip, status: r.status, message: r.message,
    card_brand: r.card_brand, card_last4: r.card_last4, card_text: cardText(r),
    refunded: r.refunded, on_check: !!r.used_event_id, used_at: r.used_at,
    created_at: r.created_at, finished_at: r.finished_at,
    device_id: r.device_id, staff_id: r.staff_id,
  }
}

/** "Visa 1234", for the payment's ref on the check and the receipt. */
export function cardText(r) {
  if (r.provider === 'test') return 'Test card'
  return [r.card_brand, r.card_last4 ? '•••• ' + r.card_last4 : null].filter(Boolean).join(' ') || null
}

async function loadRow(tenantId, id) {
  const rows = await withTenant(tenantId, tx => tx`
    SELECT ${tx.unsafe(ROW)} FROM pos_card_payments WHERE id = ${id} AND tenant_id = ${tenantId}`)
  return rows[0] || null
}

/**
 * What a provider adapter is handed for a pos_card_accounts row: its own key,
 * or, for a Stripe account in connect mode (settings.connect, migration 215:
 * through the group's Stripe account), the group's credentials from
 * stripeFor() (services/stripeConnect.js): through Stripe Connect, the
 * platform's key on the group's connected account (`connect`, the
 * Stripe-Account header); on the group's own Stripe account (migration 332),
 * the group's own key and no header, while it is ready. Not ready, a 422 in
 * words that say why (ownNotReadyError(): no keys, the key refused, or
 * Stripe not taking charges on the account yet), which a sale, a refund or
 * Store tech's check shows as it is.
 */
export async function cardAccount(tenantId, a) {
  if (a.provider === 'stripe' && a.settings?.connect) {
    const s = await stripeFor(tenantId)
    if (s.mode === 'own') {
      if (!s.ready) throw ownNotReadyError(s, 'Card machines')
      return { provider: 'stripe', secret: s.key, connect: null, settings: a.settings, mode: keyMode(s.key) || 'live' }
    }
    if (!s.account) throw httpError(422, 'Your Stripe account isn\'t connected any more: connect it again in Store tech, Card machines')
    const { keys } = await platformKeys()
    if (!keys.secret) throw httpError(503, 'Stripe isn\'t set up on this platform yet (Platform page, Payments)')
    return {
      provider: 'stripe', secret: keys.secret, connect: s.account,
      settings: a.settings, mode: /_test_/.test(keys.secret) ? 'test' : 'live',
    }
  }
  if (!a.secret) throw httpError(422, 'This card machine\'s account was removed: add it again in Store tech')
  return { provider: a.provider, secret: unseal(a.secret), settings: a.settings || {}, mode: a.mode }
}

async function machineFor(tenantId, readerId) {
  const reader = await withTenant(tenantId, async tx => {
    const [r] = await tx`
      SELECT r.*, a.provider AS account_provider, a.secret, a.settings AS account_settings, a.mode, a.removed_at AS account_removed_at
        FROM pos_card_readers r
        LEFT JOIN pos_card_accounts a ON a.id = r.account_id AND a.tenant_id = r.tenant_id
       WHERE r.id = ${readerId} AND r.tenant_id = ${tenantId}`
    return r
  })
  if (!reader) throw httpError(404, 'Card machine not found')
  if (reader.provider === 'test') return { reader, account: { provider: 'test', mode: 'test', settings: {} }, adapter: provider('test') }
  if (reader.account_removed_at) throw httpError(422, 'This card machine\'s account was removed: add it again in Store tech')
  const account = await cardAccount(tenantId, {
    provider: reader.provider, secret: reader.secret, settings: reader.account_settings || {}, mode: reader.mode,
  })
  return { reader, account, adapter: provider(reader.provider) }
}

async function writeResult(tenantId, id, res, { final = false } = {}) {
  const status = res.status || 'pending'
  const done = final || FINAL.includes(status)
  const rows = await withTenant(tenantId, tx => tx`
    UPDATE pos_card_payments
       SET status = CASE WHEN status IN ('approved', 'declined', 'cancelled', 'failed') THEN status ELSE ${status} END,
           -- A final row keeps its words with its status: a late answer can't clear them.
           message = CASE WHEN status IN ('approved', 'declined', 'cancelled', 'failed') THEN message
                          ELSE COALESCE(${res.message ?? null}, CASE WHEN ${status} IN ('pending', 'signature') THEN NULL ELSE message END) END,
           provider_ref = COALESCE(${res.provider_ref ?? null}, provider_ref),
           provider_ref2 = COALESCE(${res.provider_ref2 ?? null}, provider_ref2),
           card_brand = COALESCE(${res.card_brand ?? null}, card_brand),
           card_last4 = COALESCE(${res.card_last4 ?? null}, card_last4),
           checked_at = now(),
           finished_at = CASE WHEN finished_at IS NULL AND ${done} THEN now() ELSE finished_at END,
           updated_at = now()
     WHERE id = ${id} AND tenant_id = ${tenantId}
     RETURNING ${tx.unsafe(ROW)}`)
  const row = rows[0]
  // A kiosk's order is paid once its card is approved and may then wait in
  // the kiosk's outbox: the gift vouchers it holds for the order are kept to
  // 24 hours, so the order isn't refused when it is sent (gift vouchers K1,
  // docs/VOUCHERS.md 6.6). A till's check has no kiosk holds. After the
  // update has committed, and never failing the card's answer.
  if (row?.status === 'approved' && row.kind === 'sale' && row.check_id && row.device_id) {
    try {
      await withTenant(tenantId, tx => keepKioskHolds(tx, tenantId, { check_id: row.check_id, device_id: row.device_id }))
    } catch (e) {
      console.error('[card] keeping the kiosk\'s gift vouchers failed:', e.message)
    }
  }
  return row
}

/** The device's card machine, or a refusal. */
async function deviceReader(tx, device) {
  const id = device.settings?.card_reader
  if (!id || !/^[0-9a-f-]{36}$/i.test(id)) {
    throw httpError(422, 'This ' + (device.kind === 'kiosk' ? 'kiosk' : 'till') + ' has no card machine: pick one in Store tech', { code: 'no_card_machine' })
  }
  const [reader] = await tx`
    SELECT id, name, provider FROM pos_card_readers
     WHERE id = ${id} AND tenant_id = ${device.tenant_id} AND venue_id = ${device.venue_id} AND removed_at IS NULL`
  if (!reader) throw httpError(422, 'This device\'s card machine was removed: pick another in Store tech', { code: 'no_card_machine' })
  return reader
}

/**
 * Start a sale on the device's card machine. Till: check_id (open, at this
 * venue, the amount no more than is left to pay on the server's copy, so
 * send the check's events first). Kiosk: its order is sent once paid, so
 * the server has no check yet: the amount is the order's total, or, with
 * the order's check id and total (gift vouchers K1), no more than the total
 * less the gift vouchers this kiosk holds for that check.
 */
export async function startSale(device, { check_id = null, payment_id, amount, tip = 0, staff_id = null, reference = null, total = null }) {
  const tenantId = device.tenant_id
  const reader = await withTenant(tenantId, async tx => {
    const reader = await deviceReader(tx, device)
    if (reader.provider !== 'test' && await isPractice(tenantId)) throw httpError(422, 'This is a practice group: only the test card machine takes payments here', { code: 'practice' })
    if (device.kind !== 'kiosk') {
      if (!check_id) throw httpError(422, 'Which check is this for?')
      const [c] = await tx`SELECT status, state FROM pos_checks WHERE id = ${check_id} AND tenant_id = ${tenantId} AND venue_id = ${device.venue_id}`
      if (!c) throw httpError(409, 'The check isn\'t on the server yet: wait for the till to send it and try again', { code: 'not_synced' })
      if (c.status !== 'open') throw httpError(409, 'This check is closed')
      const left = checkTotals(c.state).balance
      if (amount > left) throw httpError(409, 'That is more than is left to pay on the check (£' + (left / 100).toFixed(2) + '): wait for the till to send its changes', { code: 'not_synced' })
    } else if (check_id) {
      if (total == null) throw httpError(422, 'Send the order\'s total with its check id')
      const left = total - await kioskHeldPence(tx, tenantId, { check_id, device_id: device.id })
      if (amount > left) {
        throw httpError(409, 'That is more than is left to pay once the gift voucher is taken off (£' + (Math.max(0, left) / 100).toFixed(2) + ')', { code: 'amount' })
      }
    }
    // One payment at a time per card machine.
    const busy = await tx`
      SELECT id, created_at FROM pos_card_payments
       WHERE reader_id = ${reader.id} AND tenant_id = ${tenantId} AND status IN ('pending', 'signature')
         AND created_at > now() - make_interval(secs => ${GIVE_UP_MS / 1000})`
    if (busy.length) throw httpError(409, 'The card machine is busy with another payment: finish or cancel it first', { code: 'busy', payment_id: busy[0].id })
    const [dup] = await tx`SELECT id FROM pos_card_payments WHERE venue_id = ${device.venue_id} AND payment_id = ${payment_id}`
    if (dup) throw httpError(409, 'This payment was already started', { code: 'duplicate', card_payment_id: dup.id })
    return reader
  })
  const [row] = await withTenant(tenantId, tx => tx`
    INSERT INTO pos_card_payments (tenant_id, venue_id, reader_id, account_id, provider, kind, device_id, staff_id, check_id,
                                   payment_id, reference, amount, tip)
    SELECT ${tenantId}, ${device.venue_id}, r.id, r.account_id, r.provider, 'sale', ${device.id}, ${staff_id}, ${check_id},
           ${payment_id}, ${reference}, ${amount}, ${tip}
      FROM pos_card_readers r WHERE r.id = ${reader.id} AND r.tenant_id = ${tenantId}
    RETURNING ${tx.unsafe(ROW)}`)
  let res
  try {
    const m = await machineFor(tenantId, reader.id)
    res = await m.adapter.startSale(m.account, m.reader, row)
  } catch (e) {
    // Unreachable: it may or may not have reached the machine; the next
    // check asks again (a payment intent without a reader action can't take money).
    if (e instanceof CardMachineError && e.retry) return paymentView(await writeResult(tenantId, row.id, { status: 'pending', message: e.message }))
    return paymentView(await writeResult(tenantId, row.id, { status: 'failed', message: e.message || 'The card machine couldn\'t be reached' }))
  }
  return paymentView(await writeResult(tenantId, row.id, res))
}

/** Ask the provider how a sale is going (at most every CHECK_EVERY_MS), and return it. */
export async function refreshPayment(tenantId, id, { force = false } = {}) {
  const row = await loadRow(tenantId, id)
  if (!row) return null
  if (FINAL.includes(row.status) || row.kind !== 'sale') return row
  if (!force && row.checked_at && Date.now() - new Date(row.checked_at).getTime() < CHECK_EVERY_MS) return row
  if (Date.now() - new Date(row.created_at).getTime() > GIVE_UP_MS && row.status !== 'signature') {
    const m = await machineFor(tenantId, row.reader_id).catch(() => null)
    if (m && row.provider_ref) {
      const late = await m.adapter.saleStatus(m.account, m.reader, row).catch(() => null)
      if (late && FINAL.includes(late.status)) return writeResult(tenantId, id, late)
      await m.adapter.cancelSale(m.account, m.reader, row).catch(() => {})
    }
    return writeResult(tenantId, id, { status: 'cancelled', message: 'The card machine timed out' })
  }
  if (!row.provider_ref && row.provider !== 'test') {
    // Its start may still be running (STARTING_MS): left alone till it answers.
    if (!row.checked_at && Date.now() - new Date(row.created_at).getTime() < STARTING_MS) return row
    // Never reached the provider, or its answer was lost: started again with
    // the same idempotency keys (Stripe, Dojo), or looked for by our own
    // reference where the provider takes no key (SumUp's resumeSale).
    const m = await machineFor(tenantId, row.reader_id)
    const again = m.adapter.resumeSale
      ? () => m.adapter.resumeSale(m.account, m.reader, row)
      : () => m.adapter.startSale(m.account, m.reader, row)
    try { return await writeResult(tenantId, id, await again()) } catch (e) {
      return writeResult(tenantId, id, { status: e.retry ? 'pending' : 'failed', message: e.message })
    }
  }
  const m = await machineFor(tenantId, row.reader_id)
  try {
    return await writeResult(tenantId, id, await m.adapter.saleStatus(m.account, m.reader, row))
  } catch (e) {
    if (e instanceof CardMachineError && e.retry) return writeResult(tenantId, id, { status: row.status, message: e.message })
    throw httpError(e.status || 422, e.message)
  }
}

/** A device's own attempt (404 for any other device's). */
export async function devicePayment(device, id) {
  const row = await loadRow(device.tenant_id, id)
  if (!row || row.venue_id !== device.venue_id) throw httpError(404, 'Card payment not found')
  return row
}

export async function cancelSale(device, id) {
  const row = await devicePayment(device, id)
  if (FINAL.includes(row.status)) return paymentView(row)
  const m = await machineFor(device.tenant_id, row.reader_id)
  await m.adapter.cancelSale(m.account, m.reader, row).catch(() => {})
  // The provider has the last word: a card tapped just before the cancel
  // still counts. Give it a moment, then ask.
  if (row.provider === 'test') return paymentView(await writeResult(device.tenant_id, id, { status: 'cancelled', message: 'Cancelled on the till' }))
  const now = await m.adapter.saleStatus(m.account, m.reader, row).catch(() => null)
  if (now && FINAL.includes(now.status)) return paymentView(await writeResult(device.tenant_id, id, now))
  return paymentView(await writeResult(device.tenant_id, id, { status: 'pending', message: 'Cancelling on the card machine…' }))
}

export async function answerSignature(device, id, accepted) {
  const row = await devicePayment(device, id)
  if (row.status !== 'signature') throw httpError(409, 'The card machine isn\'t asking about a signature')
  const m = await machineFor(device.tenant_id, row.reader_id)
  if (!m.adapter.answerSignature) throw httpError(422, 'This card machine doesn\'t ask for signatures')
  try { await m.adapter.answerSignature(m.account, m.reader, row, accepted) } catch (e) { throw httpError(e.status || 422, e.message) }
  return paymentView(await writeResult(device.tenant_id, id, { status: 'pending' }))
}

/** The test card machine's Approve / Decline, or a Stripe test card. */
export async function simulateSale(device, id, result) {
  const row = await devicePayment(device, id)
  if (FINAL.includes(row.status)) return paymentView(row)
  const m = await machineFor(device.tenant_id, row.reader_id)
  if (row.provider === 'test') {
    return paymentView(await writeResult(device.tenant_id, id, result === 'approve'
      ? { status: 'approved', card_brand: 'Test', card_last4: '4242' }
      : { status: 'declined', message: 'Declined (test card)' }))
  }
  if (!m.adapter.simulate) throw httpError(422, 'Test cards only work on a test card machine')
  try { await m.adapter.simulate(m.account, m.reader, row, result) } catch (e) { throw httpError(e.status || 422, e.message) }
  return paymentView(await refreshPayment(device.tenant_id, id, { force: true }))
}

/**
 * Refund to the card: of a sale that is on this check (used), up to what is
 * left of it. The refund row is approved or failed when this returns; the
 * till then records refund.added (or payment.voided) naming it.
 */
export async function startRefund(device, { sale_id, check_id, amount, refund_id, staff_id = null }) {
  const tenantId = device.tenant_id
  const sale = await devicePayment(device, sale_id)
  if (sale.kind !== 'sale' || sale.status !== 'approved') throw httpError(422, 'Only an approved card payment can be refunded to the card')
  if (!sale.used_event_id || sale.check_id !== check_id) throw httpError(422, 'This card payment isn\'t on this check')
  const left = sale.amount + sale.tip - sale.refunded
  if (amount > left) throw httpError(422, 'That is more than is left of the card payment (£' + (left / 100).toFixed(2) + ')')
  const [row] = await withTenant(tenantId, async tx => {
    const [dup] = await tx`SELECT ${tx.unsafe(ROW)} FROM pos_card_payments WHERE venue_id = ${device.venue_id} AND payment_id = ${refund_id}`
    if (dup) return [dup]
    return tx`
      INSERT INTO pos_card_payments (tenant_id, venue_id, reader_id, account_id, provider, kind, sale_id, device_id, staff_id,
                                     check_id, payment_id, amount, reference)
      VALUES (${tenantId}, ${device.venue_id}, ${sale.reader_id}, ${sale.account_id}, ${sale.provider}, 'refund', ${sale.id},
              ${device.id}, ${staff_id}, ${check_id}, ${refund_id}, ${amount}, ${sale.reference})
      RETURNING ${tx.unsafe(ROW)}`
  })
  if (row.kind !== 'refund' || row.sale_id !== sale.id) throw httpError(409, 'This refund id is already used')
  if (FINAL.includes(row.status)) return paymentView(row)
  let res
  try {
    const m = await machineFor(tenantId, sale.reader_id)
    res = await m.adapter.refund(m.account, sale, { amount, refund_id: row.id })
  } catch (e) {
    res = { status: 'failed', message: e.message || 'The refund couldn\'t be sent' }
  }
  const done = await writeResult(tenantId, row.id, res, { final: true })
  if (done.status === 'approved') {
    await withTenant(tenantId, tx => tx`
      UPDATE pos_card_payments SET refunded = refunded + ${amount}, updated_at = now()
       WHERE id = ${sale.id} AND tenant_id = ${tenantId}`)
  }
  return paymentView(done)
}

/** A device's attempts for a check (resume after a reload), or its own recent ones. */
export async function devicePayments(device, { check_id = null } = {}) {
  return withTenant(device.tenant_id, async tx => {
    const rows = check_id
      ? await tx`SELECT ${tx.unsafe(ROW)} FROM pos_card_payments
                  WHERE tenant_id = ${device.tenant_id} AND venue_id = ${device.venue_id} AND check_id = ${check_id}
                  ORDER BY created_at DESC LIMIT 50`
      : await tx`SELECT ${tx.unsafe(ROW)} FROM pos_card_payments
                  WHERE tenant_id = ${device.tenant_id} AND device_id = ${device.id}
                    AND created_at > now() - interval '1 day'
                  ORDER BY created_at DESC LIMIT 20`
    return rows.map(paymentView)
  })
}

/**
 * Sales left waiting by devices that went away: the minute sweep asks once
 * more. A sale whose start may still be running (no answer yet, younger than
 * STARTING_MS) is left to it.
 */
export async function sweepPending() {
  const rows = await systemSql`
    SELECT id, tenant_id FROM pos_card_payments
     WHERE status IN ('pending', 'signature') AND kind = 'sale'
       AND (checked_at < now() - interval '1 minute'
            OR (checked_at IS NULL AND created_at < now() - make_interval(secs => ${STARTING_MS / 1000})))
     ORDER BY created_at LIMIT 50`
  for (const r of rows) await refreshPayment(r.tenant_id, r.id, { force: true }).catch(() => {})
  return rows.length
}

/** What a till or kiosk knows about its card machine (config), or null. */
export async function cardMachineOf(tx, tenantId, venueId, readerId) {
  if (!readerId || !/^[0-9a-f-]{36}$/i.test(readerId)) return null
  const [r] = await tx`
    SELECT r.id, r.name, r.provider, a.mode
      FROM pos_card_readers r
      LEFT JOIN pos_card_accounts a ON a.id = r.account_id AND a.tenant_id = r.tenant_id
     WHERE r.id = ${readerId} AND r.tenant_id = ${tenantId} AND r.venue_id = ${venueId} AND r.removed_at IS NULL`
  if (!r) return null
  const p = provider(r.provider)
  return {
    id: r.id, name: r.name, provider: r.provider, provider_label: p.label,
    test: r.provider === 'test' || r.mode === 'test',
    // A test card can be presented from the till: the test machine, or a provider's test mode.
    can_simulate: r.provider === 'test' || (r.mode === 'test' && !!p.simulate),
    signature: !!p.signature,
  }
}
