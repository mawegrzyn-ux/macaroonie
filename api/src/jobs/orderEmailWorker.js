// src/jobs/orderEmailWorker.js (ordering, public: jobs/notifications.js runs it)
//
// Web ordering emails (migration 122) on the guest email designer (Emails
// PR 2). Job data: { orderId, tenantId, type }, from queueEmail() in
// services/orderSvc.js, where type is:
//   order_confirmation  the order is placed: its lines, totals and VAT
//   order_ready         ready to collect
//   order_sent          a delivery has left (its order was marked Sent out)
//   order_cancelled     rejected or cancelled (says if money is coming back)
//
// Each type sends a kind of shared/emails/ordering.js (kindOfJob():
// order.confirmation, or order.delivery for a delivery, order.ready,
// order.sent, order.cancelled), designed per venue on the Guest emails page.
// The worker:
//   1. Reads the order, its lines and promotions, the venue with its contact
//      details, the venue's email and ordering settings and the site inside
//      one tenant transaction, and builds the email there: the fields from
//      fieldsFor(), the lines from detailsFor(), the design the venue uses
//      (its own, the group's, else the built-in), the look and the brand
//      (buildGuestEmail(), services/guestEmails.js). An order with no guest
//      email is skipped, with no email_log row; so is an email of this type
//      email_log already has for the order (not failed): each type goes once
//      per order, also when the job runs again (a worker killed mid-job, the
//      catch-up sweep in services/orderSvc.js catchUpOnlineOrders()).
//   2. After the transaction: draws and compiles it (renderGuestEmail(), soft:
//      a markup slip is logged, the email still goes), sends the HTML with its
//      plain-text part through the venue's provider (its settings, else the
//      platform's: mailFrom()) and logs to email_log (template_type = the job
//      type, order_id), sent or failed; a failure is thrown again so BullMQ
//      retries.

import { withTenant } from '../config/db.js'
import { sendEmail } from '../services/emailSvc.js'
import { guestManageOrigin, buildGuestEmail, renderGuestEmail, mailFrom } from '../services/guestEmails.js'
import { KIND_OF_JOB, kindOfJob, fieldsFor, detailsFor } from '../../../shared/emails/ordering.js'

export async function processOrderEmailJob({ data, log }) {
  const { orderId, tenantId, type } = data
  if (!Object.hasOwn(KIND_OF_JOB, type)) throw new Error(`Unknown order email type '${type}'`)

  // 1. Read and build inside the tenant's transaction.
  const ctx = await withTenant(tenantId, async tx => {
    const [order] = await tx`SELECT * FROM orders WHERE id = ${orderId} AND tenant_id = ${tenantId}`
    if (!order?.guest_email) return null
    const kindId = kindOfJob(type, order)
    const [sent] = await tx`
      SELECT 1 FROM email_log
       WHERE order_id = ${orderId} AND tenant_id = ${tenantId} AND template_type = ${type} AND status <> 'failed'
       LIMIT 1`
    if (sent) return { sent: true }
    const [items, promotions, [venue], [settings], [ordering], [site], [back]] = await Promise.all([
      tx`SELECT * FROM order_items WHERE order_id = ${orderId} AND tenant_id = ${tenantId} ORDER BY sort_order`,
      tx`SELECT name, code, discount_pence FROM order_promotions WHERE order_id = ${orderId} AND tenant_id = ${tenantId} ORDER BY created_at, name`,
      tx`
        SELECT v.id, v.name, v.timezone, wc.phone, wc.email, wc.address_line1, wc.city, wc.postcode
          FROM venues v
          LEFT JOIN website_config wc ON wc.venue_id = v.id AND wc.tenant_id = v.tenant_id
         WHERE v.id = ${order.venue_id} AND v.tenant_id = ${tenantId}`,
      tx`SELECT * FROM venue_email_settings WHERE venue_id = ${order.venue_id} AND tenant_id = ${tenantId}`,
      tx`SELECT collection_instructions, confirmation_note, delivery_instructions FROM ordering_settings WHERE venue_id = ${order.venue_id} AND tenant_id = ${tenantId}`,
      tx`SELECT subdomain_slug, custom_domain, custom_domain_verified FROM tenant_site WHERE tenant_id = ${tenantId} LIMIT 1`,
      // What a refund put back on gift vouchers (the refund line says it apart from the money).
      tx`
        SELECT COALESCE(SUM(refunded_pence), 0)::int AS pence, COUNT(*) FILTER (WHERE refunded_pence > 0)::int AS n
          FROM order_payments WHERE order_id = ${orderId} AND tenant_id = ${tenantId} AND gateway = 'gift_voucher'`,
    ])
    const fields = fieldsFor({
      kindId, order: { ...order, voucher_refunded_pence: back?.pence || 0, voucher_refunds: back?.n || 0 }, venue, ordering,
      orderLink: `${guestManageOrigin(site)}/order/status/${order.public_token}`,
    })
    const email = await buildGuestEmail(tx, { tenantId, venueId: order.venue_id, kindId, fields, details: detailsFor({ order, items, promotions }) })
    return { order, venue, settings, email }
  })
  if (!ctx) return { status: 'skipped' }
  if (ctx.sent) return { status: 'already_sent' }

  // 2. Draw and compile (MJML loads on the first one in a process), then send and log.
  const { order, venue, settings, email } = ctx
  const { subject, html, text } = await renderGuestEmail(email)
  const { provider, credentials, from, replyTo } = mailFrom(settings, venue?.name)

  let result
  let error = null
  try {
    result = await sendEmail({ tenantId, provider, credentials, from, to: order.guest_email, replyTo, subject, html, text })
  } catch (err) {
    error = err
  }
  await withTenant(tenantId, tx => tx`
    INSERT INTO email_log (tenant_id, order_id, template_type, recipient, subject, provider, provider_id, status, error, sent_at)
    VALUES (${tenantId}, ${orderId}, ${type}, ${order.guest_email}, ${subject}, ${result?.provider ?? provider},
            ${result?.providerId ?? null}, ${error ? 'failed' : 'sent'}, ${error?.message ?? null},
            ${error ? null : new Date()})
  `).catch(e => log?.(`email_log insert failed: ${e.message}`))
  if (error) throw error
  return result
}
