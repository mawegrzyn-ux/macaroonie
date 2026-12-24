// src/services/poEmailSvc.js
//
// Emailing a purchase order to its supplier in the background (inventory.
// email-po-background, migration 408). Nothing here decides to send: a person
// placing, splitting or sending an order asks for its email (queuePoEmail(), in
// the transaction of what they did), which keeps one row in
// purchase_order_emails; after the commit the job is put on the notification
// queue (kickPoEmails(), never awaited: Redis may be down, CLAUDE.md rule 17).
//
// One order is never emailed twice for one ask. runPoEmail() claims the row
// first (waiting -> sending, in its own transaction, the order locked), and only
// the run that claimed it sends. A job BullMQ runs again, a stalled job another
// process picks up, or the sweep finding the same row all see it claimed and do
// nothing. A row left at sending (the process died in the middle) is never sent
// again by itself: it may have gone, so it becomes `unsure` and a person decides.
// So does a send cut off after the provider was reached (outcomeOf()).
//
// The sweep (jobs/supplier-emails.js, every minute) runs what the queue missed
// and settles the stuck ones. An email nobody could send for STALE_MINUTES is
// failed rather than sent late: the order may have been phoned in since.
//
//   queuePoEmail(tx, tenantId, poId, by)      asks for the email -> its row (409 while one is on its way)
//   dropPoEmails(tx, tenantId, poId, why)     no longer wanted: cancelled, or marked sent by hand
//   assertNotSending(tx, tenantId, poId)      409 while the order is being emailed (its lines must not change)
//   kickPoEmails(tenantId, ids, log)          puts them on the queue, never awaited
//   runPoEmail({ tenantId, emailId }, log)    the job: claim, build, send, record
//   sweepPoEmails(log, { olderThan, tenantId })
//   outcomeOf(err)                            'failed' (it didn't go) or 'unsure' (it may have)
//   worthRetrying(err), reasonOf(err)         used by returns too (purchaseReturnsSvc.js)

import { withTenant, withSystem } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import { notificationQueue } from '../jobs/queues.js'
import { poNumberLabel } from '../../../shared/procurement.js'
import { sendPoEmail, markPoEmailed } from './purchasingSvc.js'

/** Minutes an email may wait before it is given up rather than sent late. */
export const STALE_MINUTES = 120
/** Minutes a claimed email may take before nobody can say whether it went. */
export const STUCK_MINUTES = 10
export const UNSURE = 'We can\'t tell whether this email went. Check with the supplier before you send it again.'

export async function queuePoEmail(tx, tenantId, poId, by) {
  const [row] = await tx`
    INSERT INTO purchase_order_emails (tenant_id, po_id, asked_by) VALUES (${tenantId}, ${poId}, ${by ?? null})
    ON CONFLICT (po_id) WHERE status IN ('waiting', 'sending') DO NOTHING
    RETURNING id, status`
  if (!row) throw httpError(409, 'This order is already on its way to the supplier by email', { code: 'email_on_its_way' })
  await tx`UPDATE purchase_orders SET send_error = NULL WHERE id = ${poId} AND tenant_id = ${tenantId}`
  return row
}

export async function assertNotSending(tx, tenantId, poId) {
  const [row] = await tx`SELECT id FROM purchase_order_emails WHERE po_id = ${poId} AND tenant_id = ${tenantId} AND status = 'sending'`
  if (row) throw httpError(409, 'This order is being emailed to the supplier right now. Try again in a moment.', { code: 'email_sending' })
}

export async function dropPoEmails(tx, tenantId, poId, why) {
  await assertNotSending(tx, tenantId, poId)
  await tx`
    UPDATE purchase_order_emails SET status = 'dropped', error = ${why}, finished_at = now()
     WHERE po_id = ${poId} AND tenant_id = ${tenantId} AND status = 'waiting'`
}

export function kickPoEmails(tenantId, ids, log) {
  for (const emailId of ids) {
    notificationQueue.add('po_email', { tenantId, emailId }, {
      jobId: 'po-email-' + emailId, attempts: 5, backoff: { type: 'exponential', delay: 2000 }, removeOnComplete: true, removeOnFail: 50,
    }).catch(err => log?.warn?.({ err: err?.message, emailId }, 'Supplier order email not queued: the sweep sends it'))
  }
}

// Raised only before a message can be handed over: nothing can have gone.
const NEVER_LEFT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'EHOSTUNREACH', 'ENETUNREACH', 'UND_ERR_CONNECT_TIMEOUT', 'EDNS', 'EAUTH', 'ETLS'])
/**
 * Whether it failed while still connecting. nodemailer gives the command CONN
 * to a close, a reset and an idle timeout at any stage, also after the whole
 * message went, so its code and command prove nothing: only the failed connect
 * itself, or its own connection and greeting timeouts, do.
 */
const neverLeft = err => {
  const code = err?.code || err?.cause?.code
  return NEVER_LEFT.has(code) || (err?.syscall || err?.cause?.syscall) === 'connect'
    || ['CONNECTION_TIMEOUT', 'GREETING_TIMEOUT'].includes(err?.timeoutType)
}
/** Whether trying the same email again by itself could work: it certainly didn't go, and only because the provider couldn't be reached. */
export const worthRetrying = err => neverLeft(err) && (err?.code || err?.cause?.code) !== 'EAUTH'
export function outcomeOf(err) {
  if (neverLeft(err)) return 'failed'
  if (err?.command === 'CONN') return 'unsure'
  const code = err?.code || err?.cause?.code
  // The provider answered that something broke on its side: it may have taken the message first.
  if (/^(SendGrid|Postmark|Mailgun) 5\d\d/.test(err?.message || '') || err?.$metadata?.httpStatusCode >= 500) return 'unsure'
  const cut = ['ECONNRESET', 'ETIMEDOUT', 'ESOCKET', 'EPIPE', 'UND_ERR_SOCKET', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT'].includes(code)
  return cut || err?.name === 'TimeoutError' || err?.name === 'AbortError' || /fetch failed|socket hang up/i.test(err?.message || '') ? 'unsure' : 'failed'
}

/** Why it didn't go, for the person who sent it: the provider's own words go to the log and the email's row. */
export function reasonOf(err) {
  const code = err?.code || err?.cause?.code
  const m = String(err?.message || err || '')
  if (code === 'EAUTH' || /\b(401|403)\b/.test(m)) return 'Your email provider refused the sign-in. Check the venue\'s email settings.'
  if (neverLeft(err)) return 'We couldn\'t reach your email provider. Try again in a few minutes.'
  return 'Your email provider refused it. Check the supplier\'s email address and the venue\'s email settings.'
}

/** Record how an email that didn't simply go ended, on it and on the order. */
async function settle(tx, tenantId, row, status, error, raw = error) {
  const [mine] = await tx`
    UPDATE purchase_order_emails SET status = ${status}, error = ${String(raw).slice(0, 500)}, finished_at = now()
     WHERE id = ${row.id} AND tenant_id = ${tenantId} AND status IN ('waiting', 'sending') RETURNING id`
  if (mine) await tx`UPDATE purchase_orders SET send_error = ${String(error).slice(0, 500)}, updated_at = now() WHERE id = ${row.po_id} AND tenant_id = ${tenantId}`
}

export async function runPoEmail({ tenantId, emailId }, log = null) {
  const claimed = await withTenant(tenantId, async tx => {
    const [asked] = await tx`SELECT po_id FROM purchase_order_emails WHERE id = ${emailId} AND tenant_id = ${tenantId}`
    if (!asked) return { status: 'gone' }
    // The order first, then its email: the order every route takes them in.
    const [po] = await tx`
      SELECT po.id, po.number, po.status, s.name AS supplier_name, s.email FROM purchase_orders po
        JOIN suppliers s ON s.id = po.supplier_id AND s.tenant_id = po.tenant_id
       WHERE po.id = ${asked.po_id} AND po.tenant_id = ${tenantId} FOR UPDATE OF po`
    const [row] = await tx`
      SELECT id, po_id, status, asked_by, asked_at < now() - make_interval(mins => ${STALE_MINUTES}) AS stale
        FROM purchase_order_emails WHERE id = ${emailId} AND tenant_id = ${tenantId} FOR UPDATE`
    if (row.status !== 'waiting') return { status: 'already_' + row.status }
    if (!['to_send', 'sent'].includes(po.status)) {
      await tx`UPDATE purchase_order_emails SET status = 'dropped', error = 'The order can no longer be sent', finished_at = now() WHERE id = ${row.id} AND tenant_id = ${tenantId}`
      return { status: 'dropped' }
    }
    if (row.stale) {
      await settle(tx, tenantId, row, 'failed', 'It could not be sent for two hours, so it was stopped.')
      return { status: 'failed' }
    }
    if (!po.email) {
      await settle(tx, tenantId, row, 'failed', `${po.supplier_name} has no order email address`)
      return { status: 'failed' }
    }
    await tx`UPDATE purchase_order_emails SET status = 'sending', claimed_at = now(), sent_to = ${po.email} WHERE id = ${row.id} AND tenant_id = ${tenantId}`
    return { status: 'claimed', row, number: po.number }
  })
  if (claimed.status !== 'claimed') return claimed
  const { row } = claimed
  let sent
  try {
    sent = await sendPoEmail(tenantId, row.po_id)
  } catch (err) {
    const status = outcomeOf(err)
    log?.warn?.({ po: poNumberLabel(claimed.number), err: err?.message, status }, 'Supplier order email not sent')
    await withTenant(tenantId, tx => settle(tx, tenantId, row, status, status === 'unsure' ? UNSURE : reasonOf(err), err?.message || err))
    return { status }
  }
  // From here it has gone. If this can't be written the row stays claimed, and the sweep says it can't tell.
  await withTenant(tenantId, async tx => {
    await markPoEmailed(tx, tenantId, row.po_id, { by: row.asked_by, to: sent.to, details: sent.details })
    await tx`UPDATE purchase_order_emails SET status = 'sent', finished_at = now(), sent_to = ${sent.to}, error = NULL WHERE id = ${row.id} AND tenant_id = ${tenantId}`
  })
  return { status: 'sent' }
}

/** Every group's emails the queue missed (waiting longer than olderThan seconds), and the stuck ones settled. */
export async function sweepPoEmails(log = null, { olderThan = 60, tenantId = null } = {}) {
  const { due, stuck } = await withSystem(async tx => ({
    due: await tx`
      SELECT id, tenant_id FROM purchase_order_emails
       WHERE status = 'waiting' AND asked_at <= now() - make_interval(secs => ${olderThan}) AND (${tenantId}::uuid IS NULL OR tenant_id = ${tenantId}::uuid)
       ORDER BY asked_at, id LIMIT 100`,
    stuck: await tx`
      SELECT id, po_id, tenant_id FROM purchase_order_emails
       WHERE status = 'sending' AND claimed_at < now() - make_interval(mins => ${STUCK_MINUTES}) AND (${tenantId}::uuid IS NULL OR tenant_id = ${tenantId}::uuid)
       ORDER BY claimed_at, id LIMIT 100`,
  }))
  for (const r of stuck) await withTenant(r.tenant_id, tx => settle(tx, r.tenant_id, r, 'unsure', UNSURE))
  const out = { sent: 0, failed: 0, unsure: stuck.length }
  for (const r of due) {
    try {
      const { status } = await runPoEmail({ tenantId: r.tenant_id, emailId: r.id }, log)
      if (status in out) out[status]++
    } catch (err) { log?.error?.({ err, emailId: r.id }, 'Supplier order email failed') }
  }
  return out
}
