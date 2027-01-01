// src/services/paymentGateways/stripe.js
//
// Card payments for web ordering on the group's Stripe account
// (services/stripeConnect.js): through Stripe Connect (migration 215, direct
// charges, the platform's online ordering fee, orders.platform_fee_pence,
// taken as an application fee), or on the group's own Stripe account with
// its own key and no fee (own mode, migration 332). The guest pays on the
// ordering page with Stripe's Payment Element (cards, Apple Pay, Google Pay,
// whatever the account offers).
//
// start() makes a PaymentIntent with the credentials stripeFor() gives
// (ctx.tenant.stripe); the page gets its client secret, the publishable key
// and, through Connect, the account. The account the payment went to is kept
// on the payment (raw.account), and confirm, refund and cancel use that
// account's credentials while the group can still reach it (stripeForAccount(),
// with raw.livemode: test and live payments apart).
// The browser saying "done" (confirmFromClient) is never trusted: the
// PaymentIntent is read back from Stripe. Webhooks settle what the page
// never reported (a closed tab, a payment that was still processing): the
// Connect endpoint (POST /webhooks/payments/stripe, parseWebhook()) and each
// own account's endpoint (POST /webhooks/payments/stripe-own/:token in
// routes/orderApi.js) both read the event with stripeEvent(), which hands
// booking deposits to services/depositSvc.js and gift voucher sales and card
// disputes to services/voucherSales.js (metadata kind voucher; W1); the
// Connect endpoint also keeps the group's account details fresh
// (account.updated).

import { randomUUID } from 'node:crypto'
import { httpError } from '../../middleware/error.js'
import { providerMessage } from '../cardMachines/http.js'
import {
  platformKeys, stripeCall, verifySignature, applyAccountEvent, stripeForAccount, mustStripeForAccount,
} from '../stripeConnect.js'

const STATUS = {
  succeeded: 'succeeded',
  canceled: 'cancelled',
  processing: 'pending',
  requires_capture: 'pending',
  requires_action: 'pending',
  requires_confirmation: 'pending',
}

/** A PaymentIntent's state, in the order flow's words. */
export function piStatus(pi) {
  if (!pi) return 'pending'
  if (pi.status === 'requires_payment_method') return pi.last_payment_error ? 'failed' : 'pending'
  return STATUS[pi.status] || 'pending'
}

const accountOf = payment => payment?.raw?.account || null
// Whether it was a live or a test payment (raw.livemode, from migration 332; null before: not checked).
const livemodeOf = payment => typeof payment?.raw?.livemode === 'boolean' ? payment.raw.livemode : null

/**
 * A verified Stripe event in the words the webhook routes act on (the
 * Connect endpoint and an own account's alike): { deposit }, { voucher },
 * { dispute }, an online order's { ref, status, raw }, or null to leave it.
 * `account`: the account the event is about (Connect: the event's own
 * account; own: the group's own account id, which Stripe doesn't send).
 */
export function stripeEvent(event, account = null) {
  const obj = event?.data?.object
  // Booking deposits (services/depositSvc.js): the route settles them.
  // A card hold's SetupIntent (bookings wave 4) is a deposit's too.
  if ((obj?.object === 'payment_intent' || obj?.object === 'setup_intent') && obj.metadata?.kind === 'deposit') {
    return { deposit: { type: event.type, pi: obj, account } }
  }
  // Gift voucher sales on the website (services/voucherSales.js, gift
  // vouchers step W1): the route settles them, or gives them up.
  if (obj?.object === 'payment_intent' && obj.metadata?.kind === 'voucher') {
    return { voucher: { type: event.type, pi: obj, account } }
  }
  // Card disputes: the route hands them to gift vouchers, which acts on a
  // voucher sale's payment only (a dispute names no order or tenant).
  if (obj?.object === 'dispute' && (event.type === 'charge.dispute.created' || event.type === 'charge.dispute.closed')) {
    return { dispute: { type: event.type, dispute: obj, account } }
  }
  // Only online orders' payments (card machine ones come here too).
  if (!obj || obj.object !== 'payment_intent' || !obj.metadata?.order_id) return null
  const status = event.type === 'payment_intent.succeeded' ? 'succeeded'
    : event.type === 'payment_intent.payment_failed' ? 'failed'
    : event.type === 'payment_intent.canceled' ? 'cancelled' : null
  if (!status) return null
  return { ref: obj.id, status, tenant_id: obj.metadata.tenant_id || null, raw: { event: event.id, event_type: event.type, account } }
}

/**
 * Stripe's least charge, in the currency's minor units: 30p in pounds, 50
 * cents in euros, dollars and most others. A card part under it is refused
 * (amount_too_small), so gift vouchers leave at least this much for the card
 * (leaveMinimum() in orderVouchers.js).
 */
export function cardMinimum(currency) {
  return String(currency || 'GBP').toUpperCase() === 'GBP' ? 30 : 50
}

/** How a payment stands at Stripe: { status, raw: { pi_status } }. */
async function readPayment(payment) {
  const via = await stripeForAccount(payment.tenant_id, accountOf(payment), livemodeOf(payment))
  if (!via) throw httpError(409, 'This payment was started on a Stripe account the restaurant doesn\'t use any more: please contact them.')
  const r = await stripeCall('/v1/payment_intents/' + encodeURIComponent(payment.gateway_ref), via)
  if (!r.ok) throw httpError(502, providerMessage(r.json, 'Stripe couldn\'t say how the payment went'))
  const pi = r.json
  if (pi.metadata?.order_id && pi.metadata.order_id !== payment.order_id) return { status: 'failed', raw: { mismatch: true } }
  return { status: piStatus(pi), raw: { pi_status: pi.status, decline: pi.last_payment_error?.message || null } }
}

export default {
  key: 'stripe',
  label: 'Card',
  adminLabel: 'Card (Stripe)',
  online: true,
  description: 'Card, Apple Pay and Google Pay, paid to your Stripe account. Set up Your Stripe account below first.',

  isAvailable({ tenant } = {}) {
    return !!tenant?.stripe_ready
  },

  // What the card must charge at least (index.js leastCharge()).
  minimumPence: cardMinimum,

  async start({ order, venue, tenant }) {
    const s = tenant?.stripe
    if (!s?.ready || !s.via) throw httpError(422, 'Card payments aren\'t set up here')
    // The card pays what gift vouchers don't (orders.voucher_pence, migration 358; index.js onlinePart()).
    const amount = Math.max(0, (Number(order.total_pence) || 0) - (Number(order.voucher_pence) || 0))
    // The platform's fee only through Connect: Stripe takes no application fee on an account of the group's own.
    const fee = s.fee_allowed ? Math.max(0, Math.min(Number(order.platform_fee_pence) || 0, amount - 1)) : 0
    const r = await stripeCall('/v1/payment_intents', {
      method: 'POST',
      ...s.via,
      idempotency: 'mcrn-order-' + order.id + '-' + randomUUID(),
      form: {
        amount,
        currency: String(order.currency || 'GBP').toLowerCase(),
        automatic_payment_methods: { enabled: true },
        application_fee_amount: fee > 0 ? fee : undefined,
        description: 'Order ' + order.order_number + (venue?.name ? ' at ' + venue.name : ''),
        metadata: {
          order_id: order.id, tenant_id: order.tenant_id, venue_id: order.venue_id,
          order_number: String(order.order_number), service_date: String(order.service_date || ''),
        },
      },
    })
    if (!r.ok) throw httpError(502, providerMessage(r.json, 'Stripe refused the payment'))
    const pi = r.json
    return {
      status: 'pending',
      ref: pi.id,
      amount_pence: pi.amount,
      raw: { account: s.account_id, mode: s.mode, livemode: s.livemode, application_fee_pence: fee },
      client: {
        type: 'stripe',
        publishable_key: s.publishable_key,
        account: s.account,
        client_secret: pi.client_secret,
        amount_pence: pi.amount,
        currency: order.currency,
      },
    }
  },

  // Asks Stripe, never the browser.
  confirmFromClient: ({ payment }) => readPayment(payment),
  read: ({ payment }) => readPayment(payment),

  // The Connect endpoint (the platform's signing secret).
  async parseWebhook({ rawBody, headers }) {
    const event = verifySignature(rawBody, headers['stripe-signature'], (await platformKeys()).keys.webhook)
    const obj = event?.data?.object
    if (event.type === 'account.updated' || event.type === 'account.application.deauthorized') {
      await applyAccountEvent(event.type, event.type === 'account.updated' ? obj : { id: event.account })
      return null
    }
    return stripeEvent(event, event.account || null)
  },

  async refund({ payment, amount_pence }) {
    const via = await mustStripeForAccount(payment.tenant_id, accountOf(payment), livemodeOf(payment))
    const r = await stripeCall('/v1/refunds', {
      method: 'POST',
      ...via,
      // Same refund retried = one refund; a later refund of the same amount is a new one.
      idempotency: 'mcrn-refund-' + payment.id + '-' + (payment.refunded_pence || 0) + '-' + amount_pence,
      // The platform's fee back only where there was one (Connect).
      form: { payment_intent: payment.gateway_ref, amount: amount_pence, refund_application_fee: via.account ? true : undefined },
    })
    if (!r.ok) throw httpError(422, 'Stripe refused the refund: ' + providerMessage(r.json, 'try again, or refund it in your Stripe dashboard'))
    return { ref: r.json.id, amount_pence }
  },

  async cancel({ payment }) {
    const via = await stripeForAccount(payment.tenant_id, accountOf(payment), livemodeOf(payment))
    if (!via) return
    await stripeCall('/v1/payment_intents/' + encodeURIComponent(payment.gateway_ref) + '/cancel', { method: 'POST', ...via })
  },
}
