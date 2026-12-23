// src/services/depositRequestSvc.js
//
// Bookings wave 4, part 2 (migration 391):
//
// [bookings.deposit-link] Staff ask for a deposit after a booking is made,
// staff bookings too: a deposit_requests row with an unguessable link (its
// sha256 kept, never the token: Send again makes a new link), emailed to the
// guest (the booking.deposit_request kind, shared/emails/bookings.js). The
// link opens the guest's pay page (routes/depositLink.js, /manage/pay/:token),
// which pays through the group's Stripe account as the widget's deposit does
// (stripeFor(): Connect or the group's own account). The page's confirm and
// the webhook (depositWebhook() in depositSvc.js, metadata request_id) both
// settle it, once (an advisory lock per PaymentIntent and the payments row).
// An optional pay-by time: the minute sweep (jobs/hold-sweep.js) marks a
// request past it expired, flagged on the booking, never cancelling it.
//
// [bookings.card-hold-no-show] A venue that holds cards (deposit_rules.collect
// 'card_hold') saves the guest's card with a SetupIntent on a Stripe customer
// of the group's account, at booking in the widget (startCardHold(),
// settleCardHold()) or from the link; nothing is charged. The guest agrees
// to the policy words (shared/deposits.js cardPolicyText()) before giving the
// card, and the words and the time are kept. Staff charge the fee from the
// booking once it is No-show (or cancelled inside cancel_charge_hours), with
// an off-session PaymentIntent recorded as a payments row (kind no_show or
// late_cancel), refunded as any deposit is. A charge the bank wants the
// cardholder to approve (requires_action) can't be done off-session: it is
// marked failed in words.

import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { withTenant, systemSql } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import { providerMessage } from './cardMachines/http.js'
import { stripeCall, stripeFor, stripeForAccount, mustStripeForAccount } from './stripeConnect.js'
import { bookFromHold, afterNewBooking, widgetBooking } from './holdBooking.js'
import { broadcastBooking } from './broadcastSvc.js'
import { CLOSED } from './guestBookingSvc.js'
import { sendEmail } from './emailSvc.js'
import { guestManageOrigin, buildGuestEmail, renderGuestEmail, mailFrom } from './guestEmails.js'
import { loadDepositRule, depositAt, readIntent, DEPOSIT_HOLD_SECS } from './depositSvc.js'
import { depositPlan, timeOfDay, cardPolicyText, lateCancel, money } from '../../../shared/deposits.js'
import { requestFieldsFor, requestDetailsFor } from '../../../shared/emails/bookings.js'

export const PAY_PATH = '/manage/pay/'
const TOKEN = /^[A-Za-z0-9_-]{32}$/
const sha256 = t => createHash('sha256').update(String(t)).digest('hex')
const newToken = () => randomBytes(24).toString('base64url')

// A PaymentIntent or SetupIntent the guest can still complete.
const PAYABLE = new Set(['requires_payment_method', 'requires_confirmation', 'requires_action'])

/** The request as the office sees it (no token, no Stripe ids but where it is). */
export function requestView(r) {
  if (!r) return null
  return {
    id: r.id, booking_id: r.booking_id, kind: r.kind, source: r.source, status: r.status,
    amount_pence: r.amount_pence, currency: r.currency, pay_by: r.pay_by, expired_at: r.expired_at,
    policy: r.policy, agreed_at: r.agreed_at, refund_hours_before: r.refund_hours_before,
    cancel_charge_hours: r.cancel_charge_hours, charge_error: r.charge_error, payment_id: r.payment_id,
    email_asked: r.email_asked, emailed_at: r.emailed_at, email_error: r.email_error, created_at: r.created_at,
    card_saved: !!r.stripe_payment_method,
  }
}

const bookingOf = async (tx, tenantId, bookingId) => {
  const [b] = await tx`
    SELECT b.*, v.name AS venue_name, v.timezone AS venue_timezone
      FROM bookings b JOIN venues v ON v.id = b.venue_id AND v.tenant_id = b.tenant_id
     WHERE b.id = ${bookingId} AND b.tenant_id = ${tenantId}
  `
  return b || null
}

/**
 * What the venue's rule asks of this booking: { kind, amount_pence, currency,
 * refund_hours_before, cancel_charge_hours, policy }. amount 0 = the rule
 * asks nothing (staff type an amount).
 */
export function quoteFor(rule, booking) {
  const plan = depositPlan(rule, booking.covers, timeOfDay(booking.starts_at, booking.venue_timezone))
  const kind = rule?.collect === 'card_hold' ? 'card_hold' : 'deposit'
  return {
    kind,
    amount_pence: plan.pence,
    currency: rule?.currency || 'GBP',
    refund_hours_before: kind === 'deposit' ? (rule?.refund_hours_before ?? null) : null,
    cancel_charge_hours: kind === 'card_hold' ? (rule?.cancel_charge_hours ?? null) : null,
  }
}

/** Why this booking can't be asked for a deposit now, in words, or null. */
function cannotAsk(booking, paid) {
  if (CLOSED.includes(booking.status)) return 'This booking is ' + booking.status.replace('_', '-') + ': a deposit can\'t be asked for'
  if (new Date(booking.starts_at).getTime() <= Date.now()) return 'This booking has already started'
  if (paid) return 'This booking already has a payment'
  return null
}

/**
 * The booking's deposit side for the drawer and the phone sheet:
 * { request (latest, requestView()), quote (quoteFor()), online (the group's
 * Stripe account takes payments), why (can't ask, words, or null) }.
 */
export async function bookingRequests(tenantId, bookingId) {
  const out = await withTenant(tenantId, async tx => {
    const booking = await bookingOf(tx, tenantId, bookingId)
    if (!booking) return null
    const [r] = await tx`
      SELECT * FROM deposit_requests WHERE booking_id = ${bookingId} AND tenant_id = ${tenantId}
       ORDER BY created_at DESC, id DESC LIMIT 1
    `
    const [paid] = await tx`SELECT id FROM payments WHERE booking_id = ${bookingId} AND tenant_id = ${tenantId}`
    const rule = await loadDepositRule(tx, tenantId, booking.venue_id)
    return { booking, r, paid, rule }
  })
  if (!out) throw httpError(404, 'Booking not found')
  const live = out.r && !['cancelled', 'expired'].includes(out.r.status)
  return {
    request: requestView(out.r),
    quote: quoteFor(out.rule, out.booking),
    online: (await stripeFor(tenantId)).ready,
    why: live ? null : cannotAsk(out.booking, out.paid),
    email: out.booking.guest_email || null,
  }
}

/** The guest's pay page for a token, on the group's site. */
async function payLink(tx, tenantId, token) {
  const [site] = await tx`
    SELECT subdomain_slug, custom_domain, custom_domain_verified FROM tenant_site WHERE tenant_id = ${tenantId} LIMIT 1
  `
  return guestManageOrigin(site) + PAY_PATH + token
}

/**
 * Staff ask for a deposit (or a card hold, by the venue's rule) on a
 * booking. amountPence: the rule's when left out (422 when the rule asks
 * nothing); payBy: an ISO time ahead of now and before the booking, or null.
 * Returns { request, link, emailing } (link: the guest's page, shown once).
 */
export async function createRequest(tenantId, { bookingId, amountPence, payBy, sendEmail: mail = true }, log = null) {
  const made = await withTenant(tenantId, async tx => {
    const booking = await bookingOf(tx, tenantId, bookingId)
    if (!booking) throw httpError(404, 'Booking not found')
    const [paid] = await tx`SELECT id FROM payments WHERE booking_id = ${bookingId} AND tenant_id = ${tenantId}`
    const why = cannotAsk(booking, paid)
    if (why) throw httpError(422, why)
    const [live] = await tx`
      SELECT id FROM deposit_requests
       WHERE booking_id = ${bookingId} AND tenant_id = ${tenantId} AND status NOT IN ('cancelled', 'expired')
    `
    if (live) throw httpError(409, 'This booking already has a deposit request: cancel it first to ask again', { code: 'request_exists' })
    const quote = quoteFor(await loadDepositRule(tx, tenantId, booking.venue_id), booking)
    const amount = amountPence ?? quote.amount_pence
    if (!(amount > 0)) throw httpError(422, 'Enter the amount: the venue\'s deposit rule asks nothing of this booking')
    if (amount < 30) throw httpError(422, 'The least Stripe takes is ' + money(30, quote.currency))
    if (payBy) {
      const t = new Date(payBy).getTime()
      if (!(t > Date.now())) throw httpError(422, 'Pay by must be later than now')
      if (t > new Date(booking.starts_at).getTime()) throw httpError(422, 'Pay by must be before the booking')
    }
    const token = newToken()
    const policy = quote.kind === 'card_hold'
      ? cardPolicyText({ fee: amount, currency: quote.currency, cancel_charge_hours: quote.cancel_charge_hours })
      : null
    const [row] = await tx`
      INSERT INTO deposit_requests
        (tenant_id, venue_id, booking_id, kind, source, amount_pence, currency, token_hash, pay_by,
         refund_hours_before, cancel_charge_hours, policy, email_asked)
      VALUES
        (${tenantId}, ${booking.venue_id}, ${booking.id}, ${quote.kind}, 'link', ${amount}, ${quote.currency},
         ${sha256(token)}, ${payBy ?? null}, ${quote.refund_hours_before}, ${quote.cancel_charge_hours}, ${policy},
         ${!!(mail && booking.guest_email)})
      RETURNING *
    `
    return { row, booking, link: await payLink(tx, tenantId, token) }
  })
  broadcastBooking('booking.updated', made.booking)
  const emailing = mail && !!made.booking.guest_email
  if (emailing) sendRequestEmail(tenantId, made.row.id, made.link).catch(err => log?.warn({ err: err?.message }, 'Deposit request email failed'))
  return { request: requestView(made.row), link: made.link, emailing }
}

/** Send again: a new link (the old one stops working), emailed again. */
export async function resendRequest(tenantId, requestId, { sendEmail: mail = true } = {}, log = null) {
  const made = await withTenant(tenantId, async tx => {
    const [r] = await tx`SELECT * FROM deposit_requests WHERE id = ${requestId} AND tenant_id = ${tenantId} FOR UPDATE`
    if (!r) throw httpError(404, 'Deposit request not found')
    if (r.status !== 'open') throw httpError(422, 'Only a request still waiting can be sent again')
    if (!r.token_hash) throw httpError(422, 'This card was given in the booking widget: there is no link')
    const booking = await bookingOf(tx, tenantId, r.booking_id)
    const token = newToken()
    const [row] = await tx`
      UPDATE deposit_requests
         SET token_hash = ${sha256(token)}, email_error = NULL, emailed_at = NULL,
             email_asked = ${!!(mail && booking.guest_email)}
       WHERE id = ${r.id} AND tenant_id = ${tenantId} RETURNING *
    `
    return { row, booking, link: await payLink(tx, tenantId, token) }
  })
  const emailing = mail && !!made.booking.guest_email
  if (emailing) sendRequestEmail(tenantId, made.row.id, made.link).catch(err => log?.warn({ err: err?.message }, 'Deposit request email failed'))
  return { request: requestView(made.row), link: made.link, emailing }
}

/** Cancels what Stripe holds for a request (best effort; its own mode). */
async function giveUpIntents(tenantId, r) {
  const via = await stripeForAccount(tenantId, r.stripe_account, typeof r.stripe_livemode === 'boolean' ? r.stripe_livemode : null)
  if (!via) return
  if (r.stripe_pi_id) await stripeCall('/v1/payment_intents/' + encodeURIComponent(r.stripe_pi_id) + '/cancel', { method: 'POST', ...via })
  if (r.stripe_si_id && r.status === 'open') await stripeCall('/v1/setup_intents/' + encodeURIComponent(r.stripe_si_id) + '/cancel', { method: 'POST', ...via })
}

/** Staff cancel a request still waiting (its link stops; a card held is let go: nothing can be charged). */
export async function cancelRequest(tenantId, requestId) {
  const out = await withTenant(tenantId, async tx => {
    const [r] = await tx`SELECT * FROM deposit_requests WHERE id = ${requestId} AND tenant_id = ${tenantId} FOR UPDATE`
    if (!r) throw httpError(404, 'Deposit request not found')
    if (!['open', 'card_held'].includes(r.status)) throw httpError(422, r.status === 'paid' ? 'This deposit is paid: refund it instead' : 'This request is ' + r.status + ' already')
    const [row] = await tx`
      UPDATE deposit_requests SET status = 'cancelled'
       WHERE id = ${r.id} AND tenant_id = ${tenantId} RETURNING *
    `
    return { before: r, row, booking: await bookingOf(tx, tenantId, r.booking_id) }
  })
  if (out.before.status === 'open') giveUpIntents(tenantId, out.before).catch(() => {})
  broadcastBooking('booking.updated', out.booking)
  return requestView(out.row)
}

/**
 * The request email (booking.deposit_request): built in the tenant's
 * transaction, drawn and sent after it, logged in email_log (template_type
 * deposit_request). The link is passed in (never stored). Throws the
 * provider's error after recording it on the request.
 */
export async function sendRequestEmail(tenantId, requestId, link) {
  const data = await withTenant(tenantId, async tx => {
    const [r] = await tx`SELECT * FROM deposit_requests WHERE id = ${requestId} AND tenant_id = ${tenantId}`
    if (!r) return null
    const [booking] = await tx`
      SELECT b.*, t.label AS table_label FROM bookings b LEFT JOIN tables t ON t.id = b.table_id
       WHERE b.id = ${r.booking_id} AND b.tenant_id = ${tenantId}
    `
    if (!booking?.guest_email) return null
    const [venue] = await tx`
      SELECT v.id, v.name, v.timezone, wc.phone AS site_phone, wc.email AS site_email, wc.address_line1, wc.city, wc.postcode
        FROM venues v LEFT JOIN website_config wc ON wc.venue_id = v.id
       WHERE v.id = ${booking.venue_id} AND v.tenant_id = ${tenantId}
    `
    const [settings] = await tx`SELECT * FROM venue_email_settings WHERE venue_id = ${booking.venue_id} AND tenant_id = ${tenantId}`
    const [site] = await tx`SELECT subdomain_slug, custom_domain, custom_domain_verified FROM tenant_site WHERE tenant_id = ${tenantId} LIMIT 1`
    const fields = requestFieldsFor({
      booking,
      venue: {
        name: venue?.name, address_line1: venue?.address_line1, city: venue?.city, postcode: venue?.postcode,
        phone: venue?.site_phone, email: venue?.site_email, timezone: venue?.timezone,
      },
      customer: null,
      manageBaseUrl: guestManageOrigin(site),
      request: r,
      link,
    })
    const email = await buildGuestEmail(tx, {
      tenantId, venueId: booking.venue_id, kindId: 'booking.deposit_request', fields, details: requestDetailsFor(fields, r.kind),
    })
    return { booking, venue, settings: settings || null, email }
  })
  if (!data) return
  const { subject, html, text } = await renderGuestEmail(data.email)
  const { provider, credentials, from, replyTo } = mailFrom(data.settings, data.venue?.name)
  let result = null
  let error = null
  try {
    result = await sendEmail({ provider, credentials, from, to: data.booking.guest_email, replyTo, subject, html, text })
  } catch (err) {
    error = err
  }
  await withTenant(tenantId, async tx => {
    await tx`
      INSERT INTO email_log (tenant_id, booking_id, template_type, recipient, subject, provider, provider_id, status, error, sent_at)
      VALUES (${tenantId}, ${data.booking.id}, 'deposit_request', ${data.booking.guest_email}, ${subject},
              ${result?.provider ?? provider}, ${result?.providerId ?? null}, ${error ? 'failed' : 'sent'},
              ${error?.message ?? null}, ${error ? null : new Date()})
    `
    await tx`
      UPDATE deposit_requests
         SET emailed_at = ${error ? null : new Date()}, email_error = ${error ? String(error.message || 'The email couldn\'t be sent') : null}
       WHERE id = ${requestId} AND tenant_id = ${tenantId}
    `
  }).catch(() => {})
  if (error) throw error
}

/**
 * The minute sweep: open requests past their pay-by time are marked expired
 * (flagged on the booking; the booking stays), and open ones whose booking
 * closed or started are cancelled. Their Stripe payments are let go (best
 * effort). Returns how many changed.
 */
export async function sweepRequests(log = null) {
  const gone = await systemSql`
    UPDATE deposit_requests dr
       SET status     = CASE WHEN dr.pay_by IS NOT NULL AND dr.pay_by <= now() THEN 'expired' ELSE 'cancelled' END,
           expired_at = CASE WHEN dr.pay_by IS NOT NULL AND dr.pay_by <= now() THEN now() ELSE dr.expired_at END
      FROM bookings b
     WHERE b.id = dr.booking_id AND b.tenant_id = dr.tenant_id
       AND dr.status = 'open'
       AND ((dr.pay_by IS NOT NULL AND dr.pay_by <= now())
            OR b.status::text = ANY (${CLOSED}) OR b.starts_at <= now())
    RETURNING dr.*, b.id AS b_id
  `
  for (const r of gone) {
    giveUpIntents(r.tenant_id, { ...r, status: 'open' }).catch(() => {})
    const [b] = await systemSql`SELECT * FROM bookings WHERE id = ${r.booking_id} AND tenant_id = ${r.tenant_id}`
    if (b) broadcastBooking('booking.updated', b)
  }
  if (gone.length) log?.info({ count: gone.length }, 'Deposit requests expired or closed')
  return gone.length
}

// ── Stripe: customers and SetupIntents (card holds) ───────────────

async function makeCustomer(via, { email, name, tenantId, idem }) {
  const r = await stripeCall('/v1/customers', {
    method: 'POST', ...via, idempotency: idem,
    form: { email: email || undefined, name: name || undefined, metadata: { tenant_id: tenantId } },
  })
  if (!r.ok) throw httpError(502, providerMessage(r.json, 'Stripe couldn\'t keep the card'))
  return r.json
}

async function makeSetupIntent(via, { customer, description, metadata, idem }) {
  const r = await stripeCall('/v1/setup_intents', {
    method: 'POST', ...via, idempotency: idem,
    form: {
      customer, usage: 'off_session', description,
      automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
      metadata,
    },
  })
  if (!r.ok) throw httpError(502, providerMessage(r.json, 'Stripe couldn\'t keep the card'))
  return r.json
}

/** A SetupIntent as Stripe has it, or null when Stripe doesn't know it there. */
async function readSetup(id, via) {
  const r = await stripeCall('/v1/setup_intents/' + encodeURIComponent(id), via)
  if (r.status === 404 || r.status === 403) return null
  if (!r.ok) throw httpError(502, providerMessage(r.json, 'Stripe couldn\'t say how saving the card went'))
  return r.json
}

const setupFailed = si => {
  if (si.status === 'canceled') return 'This was cancelled. Please start again.'
  if (si.status === 'requires_payment_method' && si.last_setup_error) return si.last_setup_error.message || 'The card wasn\'t accepted. Please try another.'
  return null
}

// ── The widget's card hold ────────────────────────────────────────

/**
 * The card hold's form for a widget hold (a card hold venue): first the
 * policy words (needs_agreement, nothing made), then, once the guest agreed
 * (`agreed`), a SetupIntent on a customer of the group's account. The hold
 * keeps the words and when they were agreed, and waits DEPOSIT_HOLD_SECS.
 */
export async function startCardHold({ tenantId, venue, h, rule, agreed, notes }) {
  const fee = depositAt(rule, h.covers, h.starts_at, venue.timezone)
  const currency = rule.currency || 'GBP'
  const policy = cardPolicyText({ fee, currency, cancel_charge_hours: rule.cancel_charge_hours ?? null })
  const base = { mode: 'setup', amount_pence: fee, currency, policy, cancel_charge_hours: rule.cancel_charge_hours ?? null }
  if (!agreed) return { ...base, needs_agreement: true, expires_at: h.expires_at }

  const s = await stripeFor(tenantId)
  if (!s.ready) throw httpError(422, 'This restaurant can\'t take cards online just now. Please call them to book.')
  const account = s.account_id

  let si = null
  if (h.stripe_si_id) {
    const sameMode = h.stripe_livemode == null || s.livemode == null || h.stripe_livemode === s.livemode
    const old = h.stripe_account === account && sameMode ? await readSetup(h.stripe_si_id, s.via) : null
    if (old?.status === 'succeeded') return { ...base, saved: true, setup_intent: old.id }
    if (old && PAYABLE.has(old.status)) si = old
  }
  if (!si) {
    const customer = await makeCustomer(s.via, { email: h.guest_email, name: h.guest_name, tenantId, idem: 'mcrn-cardhold-cus-' + h.id + '-' + randomUUID() })
    si = await makeSetupIntent(s.via, {
      customer: customer.id,
      description: 'Card held: ' + venue.name + ', ' + h.covers + (h.covers === 1 ? ' guest' : ' guests'),
      metadata: { kind: 'deposit', card_hold: '1', hold_id: h.id, tenant_id: tenantId, venue_id: venue.id },
      idem: 'mcrn-cardhold-' + h.id + '-' + randomUUID(),
    })
  }
  const [kept] = await withTenant(tenantId, tx => tx`
    UPDATE booking_holds
       SET stripe_si_id    = ${si.id},
           stripe_account  = ${account},
           stripe_livemode = ${typeof si.livemode === 'boolean' ? si.livemode : (s.livemode ?? null)},
           deposit_pence   = ${fee},
           card_policy     = ${policy},
           card_agreed_at  = COALESCE(card_agreed_at, now()),
           guest_notes     = COALESCE(${notes ?? null}, guest_notes),
           expires_at      = GREATEST(expires_at, now() + ${DEPOSIT_HOLD_SECS + ' seconds'}::interval)
     WHERE id = ${h.id} AND tenant_id = ${tenantId}
    RETURNING expires_at
  `)
  if (!kept) throw httpError(410, 'Your table was held for too long: please choose your time again')
  return {
    ...base,
    setup_intent: si.id,
    client_secret: si.client_secret,
    publishable_key: s.publishable_key,
    account: s.account,
    expires_at: kept.expires_at,
  }
}

/**
 * A widget hold's SetupIntent, as Stripe has it, becomes its booking with a
 * card_hold request (status card_held). Once per SetupIntent. Returns
 * { status: 'booked', booking, created } | { status: 'pending' | 'failed',
 * message } | { status: 'mismatch' }.
 */
export async function settleCardHold({ tenantId, si, account, holdId = null }) {
  const meta = si?.metadata || {}
  if (meta.kind !== 'deposit' || meta.tenant_id !== tenantId || !meta.hold_id) return { status: 'mismatch' }
  if (holdId && meta.hold_id !== holdId) return { status: 'mismatch' }
  if (si.status !== 'succeeded') {
    const failed = setupFailed(si)
    return failed ? { status: 'failed', message: failed } : { status: 'pending' }
  }
  const out = await withTenant(tenantId, async tx => {
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${'cardhold:' + si.id}, 0))`
    const [done] = await tx`SELECT booking_id FROM deposit_requests WHERE stripe_si_id = ${si.id} AND tenant_id = ${tenantId}`
    if (done) {
      const [booking] = await tx`SELECT * FROM bookings WHERE id = ${done.booking_id} AND tenant_id = ${tenantId}`
      return { booking, created: false }
    }
    const [locked] = await tx`SELECT id, stripe_account FROM booking_holds WHERE id = ${meta.hold_id} AND tenant_id = ${tenantId} FOR UPDATE`
    if (!locked) return { gone: true }
    if (account && locked.stripe_account && locked.stripe_account !== account) return { mismatch: true }
    const [check] = await tx`SELECT is_valid, reason FROM confirm_hold(${meta.hold_id}::uuid, ${tenantId}::uuid, true)`
    if (!check?.is_valid) return { gone: true }
    const [h] = await tx`SELECT * FROM booking_holds WHERE id = ${meta.hold_id} AND tenant_id = ${tenantId}`
    if (!h.table_id) return { gone: true }
    const rule = await loadDepositRule(tx, tenantId, h.venue_id)
    const booking = await bookFromHold(tx, h)
    await tx`
      INSERT INTO deposit_requests
        (tenant_id, venue_id, booking_id, kind, source, amount_pence, currency, status,
         cancel_charge_hours, policy, agreed_at, stripe_account, stripe_livemode,
         stripe_si_id, stripe_customer, stripe_payment_method)
      VALUES
        (${tenantId}, ${h.venue_id}, ${booking.id}, 'card_hold', 'widget', ${h.deposit_pence}, ${rule?.currency || 'GBP'}, 'card_held',
         ${rule?.cancel_charge_hours ?? null}, ${h.card_policy}, ${h.card_agreed_at || new Date()},
         ${account || h.stripe_account || null}, ${typeof si.livemode === 'boolean' ? si.livemode : (h.stripe_livemode ?? null)},
         ${si.id}, ${si.customer || null}, ${si.payment_method || null})
    `
    return { booking, created: true }
  })
  if (out.mismatch) return { status: 'mismatch' }
  if (out.gone) return { status: 'failed', message: 'Sorry, your table was let go before your card was saved. Nothing was charged: please choose your time again.', gone: true }
  if (out.created) afterNewBooking(tenantId, out.booking)
  return { status: 'booked', booking: out.booking, created: out.created }
}

/** The widget's confirm for a card hold: reads the SetupIntent back from Stripe and settles it. */
export async function confirmCardHold({ tenantId, venueId, holdId, setupIntent }) {
  const where = await withTenant(tenantId, async tx => {
    const [h] = await tx`SELECT stripe_account, stripe_livemode FROM booking_holds WHERE id = ${holdId} AND tenant_id = ${tenantId} AND venue_id = ${venueId}`
    if (h?.stripe_account) return { account: h.stripe_account, livemode: h.stripe_livemode }
    const [r] = await tx`SELECT stripe_account, stripe_livemode FROM deposit_requests WHERE stripe_si_id = ${setupIntent} AND tenant_id = ${tenantId}`
    return r ? { account: r.stripe_account, livemode: r.stripe_livemode } : null
  })
  if (!where?.account) throw httpError(404, 'Card not found')
  const via = await stripeForAccount(tenantId, where.account, where.livemode ?? null)
  if (!via) throw httpError(409, 'This card can\'t be checked here any more: please call the restaurant.', { code: 'stripe_elsewhere' })
  const si = await readSetup(setupIntent, via)
  if (!si || si.metadata?.venue_id !== venueId) throw httpError(404, 'Card not found')
  const res = await settleCardHold({ tenantId, si, account: where.account, holdId })
  if (res.status === 'mismatch') throw httpError(404, 'Card not found')
  if (res.status === 'booked') {
    const [r] = await withTenant(tenantId, tx => tx`SELECT amount_pence, currency FROM deposit_requests WHERE stripe_si_id = ${si.id} AND tenant_id = ${tenantId}`)
    return { status: 'booked', booking: widgetBooking(res.booking, { card_held: true, fee_pence: r?.amount_pence ?? null, deposit_currency: r?.currency ?? null }) }
  }
  return res
}

// ── The guest's pay page (routes/depositLink.js) ──────────────────

/** The request a link's token opens, with its booking and venue, or null. System mode finds the tenant by the token's hash. */
export async function requestByToken(token) {
  if (!TOKEN.test(String(token || ''))) return null
  const [found] = await systemSql`
    SELECT dr.id, dr.tenant_id FROM deposit_requests dr
      JOIN tenants t ON t.id = dr.tenant_id AND t.is_active = true
     WHERE dr.token_hash = ${sha256(token)}
  `
  if (!found) return null
  return withTenant(found.tenant_id, async tx => {
    const [r] = await tx`SELECT * FROM deposit_requests WHERE id = ${found.id} AND tenant_id = ${found.tenant_id}`
    if (!r) return null
    const booking = await bookingOf(tx, found.tenant_id, r.booking_id)
    const [venue] = await tx`SELECT id, name, timezone FROM venues WHERE id = ${r.venue_id} AND tenant_id = ${found.tenant_id}`
    return { tenantId: found.tenant_id, r, booking, venue }
  })
}

/** Why a request's page can't take a payment now, as { status, message }, or null. Marks one past its pay-by expired. */
async function closedFor(found) {
  const { r, booking, tenantId } = found
  if (r.status === 'paid') return { status: 'paid', message: 'Your deposit is paid. Thank you!' }
  if (r.status === 'card_held' || r.status === 'charged') return { status: 'card_held', message: 'Your card is saved with your booking. Thank you!' }
  if (r.status === 'cancelled') return { status: 'cancelled', message: 'The restaurant cancelled this request: nothing needs paying.' }
  if (r.status === 'expired' || (r.pay_by && new Date(r.pay_by).getTime() <= Date.now())) {
    if (r.status !== 'expired') {
      await withTenant(tenantId, tx => tx`
        UPDATE deposit_requests SET status = 'expired', expired_at = now() WHERE id = ${r.id} AND tenant_id = ${tenantId} AND status = 'open'
      `)
    }
    return { status: 'expired', message: 'This link has expired. Please contact the restaurant.' }
  }
  if (CLOSED.includes(booking.status) || new Date(booking.starts_at).getTime() <= Date.now()) {
    return { status: 'closed', message: 'This booking is no longer open, so nothing needs paying.' }
  }
  return null
}

/** What the guest's page shows about the request: { request, booking, venue, closed }. */
export async function payPage(token) {
  const found = await requestByToken(token)
  if (!found) return null
  const closed = await closedFor(found)
  return { ...found, closed }
}

/**
 * The guest presses Pay (or Save my card, having agreed to the words): a
 * PaymentIntent (a deposit) or a SetupIntent on a customer (a card hold) on
 * the group's account, the request's own while it can still be used.
 * Returns what Stripe.js needs: { mode: 'payment' | 'setup', client_secret,
 * publishable_key, account, amount_pence, currency } or { status, message }.
 */
export async function startRequest(token, { agreed = false } = {}) {
  const found = await requestByToken(token)
  if (!found) throw httpError(404, 'This link isn\'t valid')
  const closed = await closedFor(found)
  if (closed) return closed
  const { r, booking, venue, tenantId } = found
  if (r.kind === 'card_hold' && !agreed) throw httpError(422, 'Please tick that you agree, to save your card', { code: 'agree' })
  const s = await stripeFor(tenantId)
  if (!s.ready) throw httpError(422, 'This restaurant can\'t take payments online just now. Please call them.')
  const account = s.account_id
  const currency = String(r.currency || 'GBP').toLowerCase()
  const sameMode = r.stripe_livemode == null || s.livemode == null || r.stripe_livemode === s.livemode
  const reuse = r.stripe_account === account && sameMode
  const shared = { publishable_key: s.publishable_key, account: s.account, amount_pence: r.amount_pence, currency: r.currency }

  if (r.kind === 'deposit') {
    let pi = null
    if (r.stripe_pi_id && reuse) {
      const old = await readIntent(r.stripe_pi_id, s.via)
      if (old?.status === 'succeeded') return { status: 'paying', payment_intent: old.id }
      if (old && PAYABLE.has(old.status) && old.amount === r.amount_pence && old.currency === currency) pi = old
    }
    if (!pi) {
      const made = await stripeCall('/v1/payment_intents', {
        method: 'POST', ...s.via,
        idempotency: 'mcrn-deposit-request-' + r.id + '-' + randomUUID(),
        form: {
          amount: r.amount_pence, currency,
          automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
          description: 'Deposit: ' + venue.name + ', ' + booking.covers + (booking.covers === 1 ? ' guest' : ' guests'),
          receipt_email: booking.guest_email || undefined,
          metadata: { kind: 'deposit', request_id: r.id, booking_id: booking.id, tenant_id: tenantId, venue_id: venue.id },
        },
      })
      if (!made.ok) throw httpError(502, providerMessage(made.json, 'Stripe refused the payment'))
      pi = made.json
    }
    await withTenant(tenantId, tx => tx`
      UPDATE deposit_requests
         SET stripe_pi_id = ${pi.id}, stripe_account = ${account},
             stripe_livemode = ${typeof pi.livemode === 'boolean' ? pi.livemode : (s.livemode ?? null)}
       WHERE id = ${r.id} AND tenant_id = ${tenantId}
    `)
    return { mode: 'payment', intent: pi.id, client_secret: pi.client_secret, ...shared }
  }

  // A card hold: the guest agreed to the words shown, now.
  let si = null
  if (r.stripe_si_id && reuse) {
    const old = await readSetup(r.stripe_si_id, s.via)
    if (old?.status === 'succeeded') return { status: 'saving', setup_intent: old.id }
    if (old && PAYABLE.has(old.status)) si = old
  }
  let customer = reuse ? r.stripe_customer : null
  if (!si) {
    if (!customer) customer = (await makeCustomer(s.via, { email: booking.guest_email, name: booking.guest_name, tenantId, idem: 'mcrn-request-cus-' + r.id + '-' + randomUUID() })).id
    si = await makeSetupIntent(s.via, {
      customer,
      description: 'Card held: ' + venue.name + ', ' + booking.covers + (booking.covers === 1 ? ' guest' : ' guests'),
      metadata: { kind: 'deposit', card_hold: '1', request_id: r.id, booking_id: booking.id, tenant_id: tenantId, venue_id: venue.id },
      idem: 'mcrn-request-seti-' + r.id + '-' + randomUUID(),
    })
  }
  await withTenant(tenantId, tx => tx`
    UPDATE deposit_requests
       SET stripe_si_id = ${si.id}, stripe_customer = ${si.customer || customer}, stripe_account = ${account},
           stripe_livemode = ${typeof si.livemode === 'boolean' ? si.livemode : (s.livemode ?? null)},
           agreed_at = now()
     WHERE id = ${r.id} AND tenant_id = ${tenantId}
  `)
  return { mode: 'setup', intent: si.id, client_secret: si.client_secret, policy: r.policy, ...shared }
}

/**
 * A request's PaymentIntent or SetupIntent, as Stripe has it (read back, or
 * a signed webhook), settles it once: a paid deposit becomes the booking's
 * payments row (refund_hours_before from the request), a saved card the
 * request's card_held. A deposit paid on a request cancelled meanwhile, or a
 * booking that has a payment already, is refunded. Returns { status:
 * 'paid' | 'card_held' | 'pending' | 'failed' | 'refunded' | 'mismatch', message? }.
 */
export async function settleRequestIntent({ tenantId, obj, account }) {
  const meta = obj?.metadata || {}
  if (meta.kind !== 'deposit' || meta.tenant_id !== tenantId || !meta.request_id) return { status: 'mismatch' }
  const setup = obj.object === 'setup_intent'
  if (obj.status !== 'succeeded') {
    if (setup) {
      const failed = setupFailed(obj)
      return failed ? { status: 'failed', message: failed } : { status: 'pending' }
    }
    if (obj.status === 'requires_payment_method' && obj.last_payment_error) return { status: 'failed', message: obj.last_payment_error.message || 'The payment didn\'t go through. Please try again.' }
    if (obj.status === 'canceled') return { status: 'failed', message: 'This payment was cancelled. Please contact the restaurant.' }
    return { status: 'pending' }
  }
  const out = await withTenant(tenantId, async tx => {
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${'deposit:' + obj.id}, 0))`
    const [r] = await tx`SELECT * FROM deposit_requests WHERE id = ${meta.request_id} AND tenant_id = ${tenantId} FOR UPDATE`
    if (!r) return { mismatch: true }
    if (account && r.stripe_account && r.stripe_account !== account) return { mismatch: true }
    if (setup) {
      if (r.stripe_si_id && r.stripe_si_id !== obj.id) return { mismatch: true }
      if (r.status === 'card_held' || r.status === 'charged') return { done: 'card_held' }
      if (r.status === 'cancelled') return { done: 'cancelled' }
      const [row] = await tx`
        UPDATE deposit_requests
           SET status = 'card_held', stripe_si_id = ${obj.id}, stripe_customer = COALESCE(${obj.customer || null}, stripe_customer),
               stripe_payment_method = ${obj.payment_method || null}, agreed_at = COALESCE(agreed_at, now())
         WHERE id = ${r.id} AND tenant_id = ${tenantId} RETURNING *
      `
      return { row, booking: await bookingOf(tx, tenantId, r.booking_id), done: 'card_held', changed: true }
    }
    const [paid] = await tx`SELECT id, stripe_pi_id FROM payments WHERE booking_id = ${r.booking_id} AND tenant_id = ${tenantId}`
    if (paid?.stripe_pi_id === obj.id) return { done: 'paid' }
    if (paid || r.status === 'cancelled') return { refund: account || r.stripe_account || null }
    const [p] = await tx`
      INSERT INTO payments
        (booking_id, tenant_id, stripe_pi_id, amount, currency, status, stripe_account, stripe_livemode, refund_hours_before, kind)
      VALUES
        (${r.booking_id}, ${tenantId}, ${obj.id}, ${obj.amount / 100}, ${String(obj.currency || 'gbp').toUpperCase()},
         'succeeded', ${account || r.stripe_account || null}, ${typeof obj.livemode === 'boolean' ? obj.livemode : null},
         ${r.refund_hours_before ?? null}, 'deposit')
      RETURNING id
    `
    const [row] = await tx`
      UPDATE deposit_requests SET status = 'paid', payment_id = ${p.id}, stripe_pi_id = ${obj.id}
       WHERE id = ${r.id} AND tenant_id = ${tenantId} RETURNING *
    `
    return { row, booking: await bookingOf(tx, tenantId, r.booking_id), done: 'paid', changed: true }
  })
  if (out.mismatch) return { status: 'mismatch' }
  if (out.refund !== undefined) {
    const via = await mustStripeForAccount(tenantId, out.refund, typeof obj.livemode === 'boolean' ? obj.livemode : null)
    const rf = await stripeCall('/v1/refunds', { method: 'POST', ...via, idempotency: 'mcrn-deposit-request-unwanted-' + obj.id, form: { payment_intent: obj.id } })
    if (!rf.ok) throw httpError(502, providerMessage(rf.json, 'Stripe refused the refund'))
    return { status: 'refunded', message: 'This request was cancelled before your payment came through, so it has been refunded.' }
  }
  if (out.done === 'cancelled') return { status: 'failed', message: 'The restaurant cancelled this request: your card wasn\'t kept for it.' }
  if (out.changed) broadcastBooking('booking.updated', out.booking)
  return { status: out.done }
}

/** The pay page's confirm: reads the intent back from Stripe (never the browser's word) and settles it. */
export async function confirmRequest(token, { intent }) {
  const found = await requestByToken(token)
  if (!found) throw httpError(404, 'This link isn\'t valid')
  const { r, tenantId } = found
  const setup = /^seti_/.test(intent)
  if ((setup ? r.stripe_si_id : r.stripe_pi_id) !== intent) throw httpError(404, 'Payment not found')
  const via = await stripeForAccount(tenantId, r.stripe_account, typeof r.stripe_livemode === 'boolean' ? r.stripe_livemode : null)
  if (!via) throw httpError(409, 'This payment can\'t be checked here any more: please call the restaurant.', { code: 'stripe_elsewhere' })
  const obj = setup ? await readSetup(intent, via) : await readIntent(intent, via)
  if (!obj) throw httpError(404, 'Payment not found')
  const res = await settleRequestIntent({ tenantId, obj, account: r.stripe_account })
  if (res.status === 'mismatch') throw httpError(404, 'Payment not found')
  return res
}

// ── Charging a held card (no-show or late cancel) ──────────────────

const ACTION_WORDS = 'The guest\'s bank wants them to approve this charge themselves, which can\'t be done without them: nothing was charged. Ask the guest to pay another way.'

/**
 * Charges a held card the no-show fee (booking No-show) or a late cancel's
 * (cancelled less than cancel_charge_hours before), off-session, up to the
 * fee the guest agreed to. Owner or admin. Returns the request (requestView)
 * with the payment; a refusal by the bank is a 422 in words, kept on the
 * request (charge_error).
 */
export async function chargeHeldCard(tenantId, requestId, { amountPence } = {}) {
  const prep = await withTenant(tenantId, async tx => {
    const [r] = await tx`SELECT * FROM deposit_requests WHERE id = ${requestId} AND tenant_id = ${tenantId} FOR UPDATE`
    if (!r) throw httpError(404, 'Deposit request not found')
    if (r.kind !== 'card_hold') throw httpError(422, 'Only a held card can be charged')
    if (r.status === 'charged') throw httpError(409, 'The fee has been charged already', { code: 'charged' })
    if (r.status !== 'card_held' || !r.stripe_payment_method || !r.stripe_customer) throw httpError(422, 'The guest hasn\'t saved a card for this booking')
    const booking = await bookingOf(tx, tenantId, r.booking_id)
    let kind
    if (booking.status === 'no_show') kind = 'no_show'
    else if (booking.status === 'cancelled') {
      if (!lateCancel(r.cancel_charge_hours, booking.starts_at, booking.cancelled_at)) {
        throw httpError(422, r.cancel_charge_hours == null
          ? 'The policy charges only a no-show: nothing can be charged for a cancel'
          : 'This booking was cancelled at least ' + r.cancel_charge_hours + ' hours before: nothing can be charged')
      }
      kind = 'late_cancel'
    } else throw httpError(422, 'Mark the booking No-show first')
    const [paid] = await tx`SELECT id FROM payments WHERE booking_id = ${r.booking_id} AND tenant_id = ${tenantId}`
    if (paid) throw httpError(409, 'This booking already has a payment', { code: 'charged' })
    const amount = amountPence ?? r.amount_pence
    if (!(amount > 0) || amount > r.amount_pence) throw httpError(422, 'You can charge up to ' + money(r.amount_pence, r.currency) + ', the fee the guest agreed to')
    if (amount < 30) throw httpError(422, 'The least Stripe takes is ' + money(30, r.currency))
    const [{ charge_tries: tries }] = await tx`
      UPDATE deposit_requests SET charge_tries = charge_tries + 1 WHERE id = ${r.id} AND tenant_id = ${tenantId} RETURNING charge_tries
    `
    return { r, booking, kind, amount, tries }
  })
  const { r, booking, kind, amount, tries } = prep
  const via = await mustStripeForAccount(tenantId, r.stripe_account, typeof r.stripe_livemode === 'boolean' ? r.stripe_livemode : null)
  const res = await stripeCall('/v1/payment_intents', {
    method: 'POST', ...via,
    idempotency: 'mcrn-noshow-' + r.id + '-' + tries,
    form: {
      amount, currency: String(r.currency || 'GBP').toLowerCase(),
      customer: r.stripe_customer, payment_method: r.stripe_payment_method,
      off_session: true, confirm: true,
      description: (kind === 'no_show' ? 'No-show fee: ' : 'Late cancel fee: ') + booking.venue_name,
      metadata: { kind, request_id: r.id, booking_id: booking.id, tenant_id: tenantId },
    },
  })
  const pi = res.ok ? res.json : res.json?.error?.payment_intent || null
  const fail = async words => {
    await withTenant(tenantId, tx => tx`UPDATE deposit_requests SET charge_error = ${words} WHERE id = ${r.id} AND tenant_id = ${tenantId}`)
    broadcastBooking('booking.updated', booking)
    throw httpError(422, words, { code: 'charge_failed' })
  }
  if (!res.ok || pi?.status !== 'succeeded') {
    const code = res.json?.error?.code || pi?.last_payment_error?.code
    if (pi?.status === 'requires_action' || code === 'authentication_required') await fail(ACTION_WORDS)
    await fail('The charge didn\'t go through: ' + providerMessage(res.json, pi?.last_payment_error?.message || 'the card was refused') + '. Nothing was charged.')
  }
  const row = await withTenant(tenantId, async tx => {
    const [p] = await tx`
      INSERT INTO payments
        (booking_id, tenant_id, stripe_pi_id, amount, currency, status, stripe_account, stripe_livemode, refund_hours_before, kind)
      VALUES
        (${r.booking_id}, ${tenantId}, ${pi.id}, ${pi.amount / 100}, ${String(pi.currency || r.currency).toUpperCase()},
         'succeeded', ${r.stripe_account}, ${typeof pi.livemode === 'boolean' ? pi.livemode : r.stripe_livemode}, NULL, ${kind})
      ON CONFLICT (stripe_pi_id) DO NOTHING
      RETURNING id
    `
    const [row] = await tx`
      UPDATE deposit_requests SET status = 'charged', charge_error = NULL, payment_id = COALESCE(${p?.id ?? null}, payment_id)
       WHERE id = ${r.id} AND tenant_id = ${tenantId} RETURNING *
    `
    return row
  })
  broadcastBooking('booking.updated', booking)
  return requestView(row)
}

/**
 * The webhooks' deposit link events (depositWebhook() in depositSvc.js):
 * a request's PaymentIntent or SetupIntent succeeded, or a widget card
 * hold's SetupIntent (a guest who closed the tab).
 */
export async function requestEvent({ obj, account }) {
  const tenantId = obj?.metadata?.tenant_id
  if (obj?.object === 'setup_intent' && obj.metadata?.hold_id) return settleCardHold({ tenantId, si: obj, account })
  return settleRequestIntent({ tenantId, obj, account })
}

