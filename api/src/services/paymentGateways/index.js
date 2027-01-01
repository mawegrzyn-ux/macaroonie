// src/services/paymentGateways/index.js
//
// Pluggable payment gateways for web ordering. The order flow
// (services/orderSvc.js) only ever talks to this interface, so adding a
// real provider (Stripe, Dojo, Adyen...) means adding one file here and
// one line to GATEWAYS. Nothing else changes.
//
// A gateway is a plain object:
//
//   key          'stripe'          stored in orders.payment_method and
//                                  order_payments.gateway
//   label        'Card'            what the guest sees at checkout
//   adminLabel   'Card (Stripe)'   what staff see
//   online       true              false = paid at the counter later
//   description  one line for the ordering settings page
//
//   isAvailable({ tenant, venue })            -> boolean   (tenant from paymentContext())
//       Can this venue use it right now? (e.g. Stripe needs a connected
//       account). Unavailable gateways are hidden at checkout.
//
//   async start({ order, venue, tenant })     -> result
//       Called once the order row exists. Returns one of:
//         { status: 'none' }       nothing to pay now (pay at venue)
//         { status: 'succeeded', ref, amount_pence }
//         { status: 'pending', ref, amount_pence, client }
//       `client` is handed to the guest's browser as is, so it may only
//       hold public values (a client secret, a publishable key, a redirect
//       URL). The ordering page switches on client.type.
//
//   async confirmFromClient({ payment, body }) -> { status, raw? }   optional
//       The guest's browser says "done". A real gateway must NOT trust the
//       body: it asks the provider for the payment's state and returns
//       that ('succeeded' | 'failed' | 'pending').
//
//   async parseWebhook({ rawBody, headers })   -> { ref, status, raw } | null   optional
//       POST /webhooks/payments/:key. Verify the signature, map the event
//       to the payment's ref and a status. Return null to ignore an event.
//
//   async refund({ payment, amount_pence })    -> { ref }            optional
//       Throw to refuse. Gateways without refund() can't be refunded
//       online; staff refund at the counter.
//
//   async read({ payment })                    -> { status, raw? }   optional: how it stands at the provider,
//                                                 without the browser (before an unpaid order is changed)
//   async cancel({ payment })                  -> void               optional
//       Called when an unpaid online order expires.

import payAtVenue from './payAtVenue.js'
import demo from './demo.js'
import stripe from './stripe.js'
import giftVoucher from './giftVoucher.js'
import { paymentContext as stripeContext } from '../stripeConnect.js'

const GATEWAYS = {
  [payAtVenue.key]: payAtVenue,
  [stripe.key]:     stripe,
  [demo.key]:       demo,
}

// Parts of an order paid some other way than a payment method the venue
// offers: found by key (refunds, labels) but never listed in Ordering setup
// or offered at checkout. The gift voucher part of an online order
// (giftVoucher.js, docs/VOUCHERS.md 6.7, migration 358).
const PARTS = {
  [giftVoucher.key]: giftVoucher,
}

/**
 * What isAvailable() and start() get beside the venue: { tenant: { id,
 * stripe_account_id, stripe_ready, stripe } }: the group's Stripe account
 * (migration 215), stripe being stripeFor()'s credentials, through Connect
 * or the group's own account (migration 332). Loaded once per request by
 * the ordering routes.
 */
export async function paymentContext(venue) {
  return stripeContext(venue.tenant_id)
}

// Counter payments staff record by hand ("Mark paid"). Not gateways: they
// never appear at checkout.
export const COUNTER_METHODS = {
  cash:          'Cash',
  card_terminal: 'Card (terminal)',
}

export function getGateway(key) {
  return GATEWAYS[key] ?? PARTS[key] ?? null
}

// What staff call every key an order's payment_method or a payment's gateway
// can hold: the methods, the parts (Gift voucher) and the counter methods.
export function gatewayLabels() {
  return Object.fromEntries([
    ...[...Object.values(GATEWAYS), ...Object.values(PARTS)].map(g => [g.key, g.adminLabel ?? g.label]),
    ...Object.entries(COUNTER_METHODS),
  ])
}

// What a gateway charges online: the order's total less the part gift
// vouchers pay (orders.voucher_pence, migration 358).
export function onlinePart(order) {
  return Math.max(0, (Number(order.total_pence) || 0) - (Number(order.voucher_pence) || 0))
}

// The least a gateway can charge online (Stripe's 30p in pounds), or 0: gift
// vouchers leave at least this for it (orderVouchers.js leaveMinimum()).
export function leastCharge(key, currency) {
  const g = key ? GATEWAYS[key] : null
  return g?.minimumPence ? g.minimumPence(currency) : 0
}

export function listGateways() {
  return Object.values(GATEWAYS).map(g => ({
    key: g.key, label: g.label, adminLabel: g.adminLabel ?? g.label,
    online: !!g.online, description: g.description ?? '',
    refundable: typeof g.refund === 'function',
  }))
}

// The gateways a venue offers at checkout, in the order set in its
// ordering settings, skipping unknown or unavailable ones.
export function checkoutGateways(settings, ctx) {
  return (settings.payment_methods || [])
    .map(key => GATEWAYS[key] ?? null)
    .filter(g => g && (!g.isAvailable || g.isAvailable(ctx)))
}
