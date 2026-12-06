// src/services/voucherSales.js
//
// Selling gift vouchers on the website (gift vouchers step W1, no migration:
// voucher_sales and vouchers came with 327; docs/VOUCHERS.md 6.8, D8, D9,
// D13 to D16, D21, D25 to D27). Public (areas.json): routes/voucherApi.js
// calls the shop's part, routes/vouchers.js the office's refund,
// jobs/vouchers.js the expiry, and the payments webhook in routes/orderApi.js
// (ordering) voucherWebhook() and voucherDispute().
//
// One voucher per purchase, paid by card on the tenant's own Stripe account
// (stripeConnect.js stripeFor(): Stripe Connect, direct charges, the
// platform's fee as an application fee, D16; or, from migration 332, the
// group's own Stripe account with its own key and no fee). The sale keeps the
// account it was paid on (stripe_account) and whether it was a live or a
// test payment (stripe_livemode), and is read, cancelled and refunded with
// that account's credentials while the group can still reach it (any
// account it connected; its own account with keys of the same mode:
// stripeForAccount(); else refused: its Stripe dashboard). Everything the
// sale needs is stored before payment, so a sale settled only by a webhook (a
// closed tab) still reaches its recipient:
//   1. startPurchase(): purchase tries (5 attempts an hour per address in
//      voucher_tries, 3 purchases a day per buyer email; D27), the purchase
//      checked (shared/vouchers.js purchaseProblem()), a voucher_sales row
//      (pending, the buyer sealed, consent recorded, a status key whose hash
//      is kept) and the voucher made pending (voucherSvc makeVoucher(): code,
//      number, rules, deliver_at, the buyer's and recipient's details sealed),
//      then a PaymentIntent on the tenant's account (metadata kind voucher,
//      3D Secure requested, redirects off, an idempotency key per sale).
//   2. settleVoucherSale(): once per PaymentIntent (an advisory lock on it,
//      then the sale's row lock), from the buyer's confirm (which reads the
//      PaymentIntent from Stripe, never the browser's word) or the Connect
//      webhook: the voucher activated (voucherSvc activateVoucher(), the only
//      activation), the buyer made a customer with their own newsletter tick
//      (upsertCustomer(), D26; the recipient never is), the buyer's account
//      (signed in to a guest account while buying) set as the buyer and, for
//      themselves, the holder, the emails queued (the recipient's at its send
//      time, the buyer's: the voucher itself, or a receipt with no code for a
//      gift, D15), the sale paid. A payment that can't be activated (the sale
//      ran out of time, the office cancelled its voucher) is refunded at once
//      with a fixed idempotency key, the platform's fee given back.
//   3. expireSales() (the minute job): a sale not paid in PENDING_SALE_MINUTES
//      is given up; its PaymentIntent is read first (paid: settled instead)
//      and cancelled; its voucher cancelled with no value and their people
//      cleared at once (D21). The buyer's email hash stays a day, for the
//      purchase limit, then goes too.
//   4. Card disputes (charge.dispute.created / closed, D27): the voucher put on
//      hold (its holds released, its emails held back); won, it comes off
//      hold; lost, what is left is cancelled.
//   5. refundSale() (the office, Manage plus owner or admin, D9): only while
//      its voucher was never spent, to the Stripe account it was paid to, with
//      refund_application_fee; the voucher cancelled in the same transaction,
//      under its row lock, so nothing spends it in between.
// The shop on the website (step W2) reads siteVouchers() (live, on every page:
// the shop block and /vouchers show nothing while Vouchers are off),
// shopView() (the shop's own script, assets/voucherApp.js) and builderShop()
// (the page builder's preview, GET /api/vouchers/shop); from its review fixes,
// givePurchaseUp() (the shop's Change something: given up at once, its
// payment cancelled, not counted against the email unless a card was tried).
//
// Every query filters tenant_id itself; the tenant is found by the site's
// slug, the PaymentIntent's metadata or the sale's payment (system mode).

import crypto from 'node:crypto'
import { z } from 'zod'
import { systemSql, withTenant } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import {
  stripeCall, stripeMust, stripeFor, stripeForAccount, mustStripeForAccount, stripeRefusal, eventAccepted,
} from './stripeConnect.js'
import { sessionMember } from './loyaltySvc.js'
import { upsertCustomer } from '../routes/customers.js'
import { unseal } from './vault.js'
import {
  ensureSettings, loadDesigns, loadDesign, brand, homeVenue, accountsState, itemVat, makeVoucher, activateVoucher,
  addHistory, queueEmail, emailParts, loadSale, loadVoucher, cancelVoucher, freezeVoucher, unfreezeVoucher,
  triesLocked, countFailure, refundFacts, addressKey, clearNeverSold,
} from './voucherSvc.js'
import {
  purchaseProblem, webRefundProblem, disputeOutcome, actionProblem, localDay, addMonths, SEND_AHEAD_MONTHS, MESSAGE_MAX,
  NAME_MAX, PURCHASE_TRIES, PENDING_SALE_MINUTES, SALE_STATUS_WORDS, NOT_PAID_WORDS, CHANGED_WORDS, DISPUTE_WORDS, normaliseVoucherSettings,
  PAID_SALES,
} from '../../../shared/vouchers.js'
import { vatIncluded } from '../../../shared/orderPricing.js'
import { accountsOpen } from '../../../shared/loyalty.js'
import { fillNames, DEFAULT_VOUCHER_CONSENT, DEFAULT_NEWSLETTER } from '../../../shared/businessNames.js'
import { loadBusinessNames, wordsFingerprint, privacyPagePath } from './businessNamesSvc.js'

/** Who the history and the sale name for what the website did. */
export const WEB_BY = 'Website'
/** Who the history names for a card dispute's freeze, release or cancel. */
export const DISPUTE_BY = 'Card dispute'
/** The one answer for too many purchase attempts from one address. */
export const TOO_MANY_WORDS = 'Too many tries from here: please try again in an hour'
/**
 * The one answer for too many purchases with one email: every website sale
 * started for it in 24 hours counts, paid or not (a card declined, a page
 * left on 3D Secure), so the words never say it bought them (review fixes).
 */
export const EMAIL_LIMIT_WORDS = 'This email has started ' + PURCHASE_TRIES.email
  + ' gift voucher purchases in the last 24 hours, paid or not: please try again tomorrow'
const NOT_ONLINE = 'Gift vouchers can\'t be bought online here just now: please ask the restaurant'
/** A purchase whose card payment couldn't be started because Stripe couldn't be reached or failed: the guest may try again. */
export const START_AGAIN_WORDS = 'The card payment couldn\'t be started just now: please try again'
/** The answer of every public voucher route while Vouchers are off (404; W3's look-up and account routes too). */
export const NOT_SOLD = 'Gift vouchers aren\'t sold here'
// A sale that has been paid (whatever happened since): shared/vouchers.js PAID_SALES.
const PAID_ONCE = PAID_SALES
/**
 * Why a payment that couldn't become a voucher was refunded at once, by what
 * settleVoucherSale() found (website steps' merge fixes: every refund said the
 * sale was given up, an office cancel of its waiting voucher too). The Sales
 * tab's Refunds and disputes shows it.
 */
export const UNSOLD_REFUND_WORDS = {
  given_up: 'Paid after the sale was given up: refunded at once',
  voucher_cancelled: 'Paid after its voucher was cancelled in the office: refunded at once',
  activate: 'Paid, but its voucher couldn\'t be activated: refunded at once',
  other: 'Paid, but its voucher couldn\'t be sold: refunded at once',
}
const unsoldWords = why => (why === 'expired' || why === 'failed' ? UNSOLD_REFUND_WORDS.given_up
  : UNSOLD_REFUND_WORDS[why] || UNSOLD_REFUND_WORDS.other)

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const KEY = /^[A-Za-z0-9_-]{32}$/
const sha256 = s => crypto.createHash('sha256').update(String(s)).digest('hex')
const toDate = v => (v instanceof Date ? v : new Date(v))
const firstName = name => String(name || '').trim().split(/\s+/)[0] || null

// ── The shop ────────────────────────────────────────────────────────────────

/** The tenant a site slug belongs to (an active tenant), found in system mode, or 404. */
export async function tenantOfSlug(slug) {
  const s = String(slug || '').toLowerCase()
  if (!/^[a-z0-9-]{1,63}$/.test(s)) throw httpError(404, 'Not found')
  const [row] = await systemSql`
    SELECT ts.tenant_id FROM tenant_site ts JOIN tenants t ON t.id = ts.tenant_id AND t.is_active
     WHERE ts.subdomain_slug = ${s} LIMIT 1`
  if (!row) throw httpError(404, 'Not found')
  return row.tenant_id
}

/**
 * The words the buyer agrees to and may tick, as the shop shows them and the
 * sale records them (business names): What buyers agree to (Gift vouchers >
 * Settings, else DEFAULT_VOUCHER_CONSENT) and the group's newsletter sentence
 * (Settings > Your business), with {brand} and {legal_name} filled in by the
 * names rule (shared/businessNames.js, loadBusinessNames()); the privacy
 * page's address as the live site serves it (privacyPagePath(), null while
 * there is none); the fingerprint of the two sentences (wordsFingerprint():
 * both from businessNamesSvc.js, the ones online orders use; the shop sends
 * it back, and a purchase whose words changed since the page loaded asks the
 * buyer to tick again, 409 words_changed). `settings`: the
 * tenant's voucher settings, normalised (ensureSettings()).
 */
export async function shopWords(tx, tenantId, settings) {
  const [n, policyUrl] = await Promise.all([loadBusinessNames(tx, tenantId), privacyPagePath(tx, tenantId)])
  const values = n?.values || {}
  const words = {
    terms_text: fillNames(settings.consent_text || DEFAULT_VOUCHER_CONSENT, values).text,
    marketing_text: n?.newsletter.filled || fillNames(DEFAULT_NEWSLETTER, values).text,
  }
  return { business: n?.brand.name || '', ...words, policy_url: policyUrl, fingerprint: wordsFingerprint(words.terms_text, words.marketing_text) }
}

/** A design as the shop shows it: what it sells for, where it is valid, its card. */
function shopDesign(d, { terms, venueNames }) {
  const p = d.product
  const item = d.kind === 'item' ? { label: p.item?.label || d.name, qty: p.item?.qty || 1 } : null
  const venueIds = Array.isArray(p.venue_ids) ? p.venue_ids.filter(id => venueNames[id]) : null
  return {
    id: d.id, name: d.name, kind: d.kind, status: d.status,
    amounts: p.amounts, open: p.open, item,
    description: p.description || '', terms: p.terms || terms,
    validity_months: p.validity_months,
    // null: every venue.
    venues: venueIds ? venueIds.map(id => venueNames[id]) : null,
    layout: d.layout,
    // What the shared rules read in the browser (W2: purchaseProblem() before
    // a purchase is started, shopContext() for the live face): the parts of
    // the product the shop may show, never the dishes or the VAT.
    product: {
      amounts: p.amounts, open: p.open, item, validity_months: p.validity_months, venue_ids: venueIds,
      terms: p.terms || terms, sell: { web: true },
    },
  }
}

/**
 * Whether the website shows gift vouchers now (gift vouchers step W2): read
 * on every page render (siteRenderer.js bundle.site_vouchers, live, never the
 * publish snapshot), so the shop block and /vouchers show nothing the moment
 * Vouchers are switched off. null while off or with no website address, else
 * { slug, title, intro } (the settings' website words) and, from step W3,
 * accounts { open, loyalty }: whether guests can sign in to their account
 * here (shared/loyalty.js accountsOpen(): the points programme on, or
 * accounts opened for vouchers) and whether the programme is on (the balance
 * block's My account then leaves the account's own page to the loyalty card).
 * Read only: a page view never writes the settings row (ensureSettings()
 * would) nor the programme's (a tenant with none has accounts closed).
 */
export async function siteVouchers(tx, tenantId) {
  const [row] = await tx`
    SELECT vs.enabled, vs.settings, ts.subdomain_slug, lp.enabled AS programme_on, lp.accounts_open
      FROM voucher_settings vs JOIN tenant_site ts ON ts.tenant_id = vs.tenant_id
      LEFT JOIN loyalty_programmes lp ON lp.tenant_id = vs.tenant_id AND lp.scope = 'tenant'
     WHERE vs.tenant_id = ${tenantId}`
  if (!row?.enabled || !row.subdomain_slug) return null
  const site = normaliseVoucherSettings(row.settings).site
  const programme = { enabled: !!row.programme_on, accounts_open: !!row.accounts_open }
  return {
    slug: row.subdomain_slug, title: site.title, intro: site.intro,
    accounts: { open: accountsOpen(programme), loyalty: programme.enabled },
  }
}

/** What the shop shows, read in the tenant's transaction; null while Vouchers are off. */
async function shopFacts(tx, tenantId, at) {
  const settings = await ensureSettings(tx, tenantId)
  if (!settings.enabled) return null
  const [designs, b, home, accounts, venues, words] = await Promise.all([
    loadDesigns(tx, tenantId), brand(tx, tenantId), homeVenue(tx, tenantId), accountsState(tx, tenantId),
    tx`SELECT id, name FROM venues WHERE tenant_id = ${tenantId} AND is_active ORDER BY name, id`,
    shopWords(tx, tenantId, settings.settings),
  ])
  const venueNames = Object.fromEntries(venues.map(v => [v.id, v.name]))
  const tz = home?.timezone || 'Europe/London'
  const s = settings.settings
  const selling = designs.filter(d => d.status === 'on_sale' && d.product.sell.web && !d.problems.length)
  return {
    site: s.site,
    brand: {
      name: b.name, logo_url: b.logo_url, colours: b.colours, fonts: b.fonts,
      // For the live face (shared/voucherLayout.js shopContext()): where each design is valid, and the terms.
      venues: venues.map(v => ({ id: v.id, name: v.name })), terms: s.terms_text,
    },
    designs: selling.map(d => shopDesign(d, { terms: s.terms_text, venueNames })),
    send: { today: localDay(at, tz), last_day: localDay(addMonths(at, SEND_AHEAD_MONTHS, tz), tz), hour: s.send_hour, time_zone: tz },
    words,
    limits: { message: MESSAGE_MAX, name: NAME_MAX },
    accounts: { open: !!(accounts.programme_on || accounts.accounts_open) },
  }
}

/**
 * GET /voucher-api/t/:slug: what the shop needs. 404 while Vouchers are off.
 *   designs   on sale on the website, in the office's order (each with its card's layout)
 *   site      the settings' website words { title, intro }
 *   brand     name, logo, colours, fonts, venues [{ id, name }] and the terms (the live face's words)
 *   send      { today, last_day, hour, time_zone }: a gift's send date runs from today
 *             to SEND_AHEAD_MONTHS ahead on Head office's calendar (D8, D25)
 *   words     { terms_text, marketing_text, policy_url, fingerprint, business }: the
 *             two sentences the buyer is shown with the names filled in (shopWords()),
 *             the live privacy page's address (null: none the live site serves) and their
 *             fingerprint, which the purchase sends back
 *   limits    message and name lengths
 *   accounts  { open }: a buyer may sign in to (or make) a guest account while buying
 *   payment   { ready, publishable_key, account }: the tenant's Stripe account, for Stripe.js
 */
export async function shopView(tenantId, { at = new Date() } = {}) {
  const shop = await withTenant(tenantId, tx => shopFacts(tx, tenantId, at))
  if (!shop) throw httpError(404, NOT_SOLD)
  const s = await stripeFor(tenantId)
  return {
    ...shop,
    payment: {
      ready: s.ready,
      publishable_key: s.ready ? s.publishable_key : null,
      // Stripe.js's stripeAccount: the connected account, none on the group's own.
      account: s.ready ? s.account : null,
    },
  }
}

/**
 * GET /api/vouchers/shop: the shop as the page builder previews it (the shop
 * block's canvas and which blocks the builder offers, step W2). Never 404:
 * { on: false } while Vouchers are off or the site has no address (the block
 * shows nothing on the website then); else the shop's facts, the website
 * words (siteVouchers()) and whether card payments are ready, without
 * Stripe's keys.
 */
export async function builderShop(tenantId, { at = new Date() } = {}) {
  const { shop, site } = await withTenant(tenantId, async tx => ({
    site: await siteVouchers(tx, tenantId),
    shop: await shopFacts(tx, tenantId, at),
  }))
  if (!site || !shop) return { on: false }
  return { on: true, ...shop, site: { ...shop.site, slug: site.slug }, payment: { ready: (await stripeFor(tenantId)).ready } }
}

// ── A purchase ──────────────────────────────────────────────────────────────

/**
 * A PaymentIntent as Stripe has it on `account` (the sale's stripe_account,
 * in its mode, stripe_livemode), read with that account's credentials
 * (stripeForAccount()); null when Stripe doesn't know it there, or the
 * group can't reach that account any more.
 */
async function readIntent(tenantId, id, account, livemode = null) {
  const via = await stripeForAccount(tenantId, account, livemode)
  if (!via) return null
  const r = await stripeCall('/v1/payment_intents/' + encodeURIComponent(id), via)
  if (r.status === 404 || r.status === 403) return null
  if (!r.ok) throw httpError(502, 'Stripe couldn\'t say how the payment went: try again')
  return r.json
}

/** Cancels a PaymentIntent that won't be paid (a sale given up), on the account it was made on. Best effort. */
async function cancelIntent(tenantId, id, account, livemode = null) {
  const via = await stripeForAccount(tenantId, account, livemode)
  if (!via) return
  await stripeCall('/v1/payment_intents/' + encodeURIComponent(id) + '/cancel', { method: 'POST', ...via })
}

/**
 * Count one purchase attempt from `ip` (every attempt, whatever happens to
 * it: card testers retry) in a transaction of its own, so a refusal later
 * never rolls it back. Throws 429 once PURCHASE_TRIES.ip were made within
 * the hour (voucher_tries, so every API process counts together, D27).
 * `ip` is req.ip: the address nginx saw (app.js trusts X-Forwarded-For from
 * loopback only), never one the client wrote into the header, kept as
 * addressKey('buy-ip', ip), a keyed hash (W3 review fixes).
 *
 * One attempt per address at a time (an advisory lock on the key, held to
 * the commit): the lock check and the count are one decision. Without it a
 * burst read "not locked" before any attempt's lock was written, and every
 * one went on to a PaymentIntent (review fixes). An attempt refused while
 * locked isn't counted, so the lock runs an hour from the attempt that
 * reached the limit.
 */
async function countAttempt(tenantId, ip) {
  const key = addressKey('buy-ip', ip)
  const locked = await withTenant(tenantId, async tx => {
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${'voucher-tries:' + tenantId + ':' + key}, 0))`
    const until = await triesLocked(tx, tenantId, key)
    if (until) return until
    const t = await countFailure(tx, tenantId, key, { max: PURCHASE_TRIES.ip, minutes: PURCHASE_TRIES.ip_minutes })
    // Under the lock this attempt is at most the limit's; anything past it is refused all the same.
    return t.failures > PURCHASE_TRIES.ip ? t.locked_until : null
  })
  if (locked) throw httpError(429, TOO_MANY_WORDS, { code: 'tries', retry_at: locked })
}

const Person = z.object({
  name: z.string().max(200).nullable().optional(),
  email: z.string().max(200).nullable().optional(),
}).strict()
/** A purchase as the shop sends it; the words for what is wrong come from purchaseProblem(). */
export const PurchaseBody = z.object({
  design_id: z.string().max(64),
  amount_pence: z.number().int().positive().max(10_000_000).optional(),
  for_me: z.boolean(),
  recipient: Person.nullable().optional(),
  from_name: z.string().max(200).nullable().optional(),
  message: z.string().max(2000).nullable().optional(),
  deliver_on: z.string().max(10).nullable().optional(),
  copy_to_buyer: z.boolean().optional(),
  buyer: Person,
  // words: the fingerprint of the words the shop showed (shopWords()),
  // optional so a shop page loaded before it was added still buys.
  consent: z.object({ terms: z.boolean(), marketing: z.boolean().optional(), words: z.string().max(64).optional() }).strict(),
}).strict()

/** The answer to a purchase whose words changed while the buyer was on the page (409 words_changed). */
export const WORDS_CHANGED_WORDS = 'The words you agree to have changed since this page opened: please read them and tick again'

/**
 * POST /voucher-api/t/:slug/purchases. raw: the request body, parsed here
 * (PurchaseBody) after the attempt is counted, so a malformed attempt counts
 * too: { design_id, amount_pence, for_me, recipient { name, email },
 * from_name, message, deliver_on, copy_to_buyer, buyer { name, email },
 * consent { terms, marketing, words } }: words is the fingerprint of the
 * words the shop showed; when today's differ, 409 words_changed with them
 * ({ words }) and nothing is stored, so the buyer reads and ticks again
 * (business names, decision 8). A purchase without it (a shop page loaded
 * before it) records the words worked out now. session: a guest account's sign-in
 * (Authorization: Loyalty <session>), whose account is the buyer (its email
 * is the buyer's). Returns { sale_id, k, status, amount_pence, currency,
 * payment { payment_intent, client_secret, publishable_key, account } }: k
 * is the purchase's own key (only its hash is kept), for its confirm and its
 * status; nothing else finds the purchase from outside.
 */
export async function startPurchase({ tenantId, body: raw, ip = '', session = null, at = new Date() }) {
  await countAttempt(tenantId, ip)
  const body = PurchaseBody.parse(raw || {})
  const member = session ? await sessionMember(tenantId, session) : null
  if (session && !member) throw httpError(401, 'Please sign in again', { code: 'signed_out' })
  const buyer = member
    ? { name: String(body.buyer?.name || '').trim() || member.name, email: member.email }
    : { name: String(body.buyer?.name || '').trim(), email: String(body.buyer?.email || '').trim().toLowerCase() }
  // The group's Stripe credentials (Connect, or its own account): the sale is stored with their account.
  const s = await stripeFor(tenantId)
  const made = await withTenant(tenantId, async tx => {
    const settings = await ensureSettings(tx, tenantId)
    if (!settings.enabled) throw httpError(404, NOT_SOLD)
    if (!s.ready) throw httpError(409, NOT_ONLINE, { code: 'payments' })
    const home = await homeVenue(tx, tenantId)
    if (!home) throw httpError(409, NOT_ONLINE, { code: 'venue' })
    const design = UUID.test(body.design_id || '') ? await loadDesign(tx, tenantId, body.design_id) : null
    const why = purchaseProblem(design, { ...body, buyer }, { at, tz: home.timezone })
    if (why) throw httpError(422, why.words, { code: why.field })
    const isItem = design.kind === 'item'
    const amount = isItem ? design.product.amounts[0] : body.amount_pence
    if (isItem) {
      // The VAT it is sold with must still be its dishes' (outstanding 104), as at office issue.
      const vat = await itemVat(tx, tenantId, design.product)
      if (vat.rate == null || vat.rate !== design.product.item.vat_rate) throw httpError(409, NOT_ONLINE, { code: 'vat_changed' })
    }
    // 3 purchases a day per buyer email (D27): one look at a time per email.
    const b = emailParts(buyer.email)
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${'voucher-buy:' + tenantId + ':' + b.hash}, 0))`
    const [{ n }] = await tx`
      SELECT count(*)::int AS n FROM voucher_sales
       WHERE tenant_id = ${tenantId} AND channel = 'web' AND buyer_email_hash = ${b.hash}
         AND created_at > ${toDate(at)}::timestamptz - make_interval(hours => ${PURCHASE_TRIES.email_hours})`
    if (n >= PURCHASE_TRIES.email) throw httpError(429, EMAIL_LIMIT_WORDS, { code: 'email_tries' })
    const [{ ordering_fee_percent: pct }] = await tx`SELECT ordering_fee_percent FROM tenants WHERE id = ${tenantId}`
    // The platform's fee, as on online orders (D16), never the whole amount;
    // none on the group's own Stripe account (Stripe takes one only through Connect).
    const fee = s.fee_allowed ? Math.max(0, Math.min(Math.round(amount * (Number(pct) || 0) / 100), amount - 1)) : 0
    const words = await shopWords(tx, tenantId, settings.settings)
    if (body.consent.words && body.consent.words !== words.fingerprint) {
      throw httpError(409, WORDS_CHANGED_WORDS, { code: 'words_changed', words })
    }
    const now = toDate(at).toISOString()
    const consent = {
      terms: { text: words.terms_text, at: now },
      marketing: body.consent?.marketing ? { text: words.marketing_text, at: now } : null,
      policy_url: words.policy_url,
    }
    const forMe = !!body.for_me
    const deliverOn = !forMe && body.deliver_on ? body.deliver_on : null
    const k = crypto.randomBytes(24).toString('base64url')
    const [sale] = await tx`
      INSERT INTO voucher_sales (tenant_id, channel, status, venue_id, items, total_pence, vat_pence, platform_fee_pence,
                                 stripe_account, stripe_livemode, status_token_hash, buyer_name, buyer_email_hash, buyer_email_hint, buyer_email_secret,
                                 account_id, consent, created_by)
      VALUES (${tenantId}, 'web', 'pending', ${home.id},
              ${tx.json([{ design_id: design.id, amount_pence: amount, for_me: forMe, deliver_on: deliverOn, copy_to_buyer: !forMe && !!body.copy_to_buyer }])},
              ${amount}, ${isItem ? vatIncluded(amount, design.product.item.vat_rate) : 0}, ${fee},
              ${s.account_id}, ${s.livemode}, ${sha256(k)}, ${buyer.name}, ${b.hash}, ${b.hint}, ${b.secret},
              ${member?.id || null}, ${tx.json(consent)}, ${WEB_BY})
      RETURNING *`
    const { voucher } = await makeVoucher(tx, tenantId, {
      design, amount_pence: amount, channel: 'web', home, sale_id: sale.id,
      buyer, recipient: forMe ? null : { name: String(body.recipient.name).trim(), email: String(body.recipient.email).trim().toLowerCase() },
      // A gift is from its buyer unless they name someone else; a voucher for themselves is from nobody.
      from_name: String(body.from_name || '').trim() || (forMe ? null : buyer.name), message: String(body.message || '').trim() || null,
      settings: settings.settings, deliver_on: deliverOn,
    })
    return { sale, voucher, k, design, buyer }
  })

  // The PaymentIntent, after the transaction (a call to Stripe), on the
  // account the sale was stored with (the credentials it was stored from).
  const { sale, voucher, k, design, buyer: who } = made
  let pi
  try {
    const r = await stripeCall('/v1/payment_intents', {
      method: 'POST',
      ...s.via,
      // One PaymentIntent per sale, however often the request is sent again.
      idempotency: 'mcrn-voucher-sale-' + sale.id,
      form: {
        amount: sale.total_pence,
        currency: String(voucher.currency || 'GBP').toLowerCase(),
        automatic_payment_methods: { enabled: true, allow_redirects: 'never' },
        payment_method_options: { card: { request_three_d_secure: 'any' } },
        application_fee_amount: sale.platform_fee_pence > 0 ? sale.platform_fee_pence : undefined,
        description: 'Gift voucher: ' + design.name,
        receipt_email: who.email,
        metadata: { kind: 'voucher', voucher_sale_id: sale.id, tenant_id: tenantId },
      },
    })
    pi = stripeMust(r, 'the payment')
  } catch (err) {
    // No payment to take: the sale is given up now, its voucher cancelled and
    // its people cleared. Stripe's words (or the office's: a refused key,
    // the group's own or the platform's, stripeMust()) stay with the office,
    // in the voucher's cancel reason and the log; the
    // guest gets the shop's words (review fixes).
    const why = String(err?.message || '').slice(0, 300)
    await withTenant(tenantId, tx => closeSale(tx, tenantId, sale.id, {
      status: 'failed', reason: 'The card payment couldn\'t be started' + (why ? ': ' + why : ''),
    }))
    if (!err?.statusCode) throw err
    console.warn('[vouchers] a website purchase\'s payment couldn\'t be started', tenantId, sale.id, err.statusCode, why)
    // Stripe can't be reached or had a fault (502): the guest may try again.
    // A refusal (the key, the account, the request): not online here just now.
    if (err.statusCode === 502) throw httpError(502, START_AGAIN_WORDS, { code: 'payment_start' })
    throw httpError(409, NOT_ONLINE, { code: 'payments' })
  }
  await withTenant(tenantId, tx => tx`
    UPDATE voucher_sales SET gateway_ref = ${pi.id}, updated_at = now()
     WHERE id = ${sale.id} AND tenant_id = ${tenantId} AND gateway_ref IS NULL`)
  return {
    sale_id: sale.id, k, status: 'pending', amount_pence: sale.total_pence, currency: voucher.currency,
    payment: {
      payment_intent: pi.id, client_secret: pi.client_secret,
      // Stripe.js's stripeAccount: the connected account, none on the group's own.
      publishable_key: s.publishable_key, account: s.account,
    },
  }
}

/** The purchase its key opens (a website sale of this tenant), or null. */
async function findPurchase(tx, tenantId, saleId, k) {
  if (!UUID.test(String(saleId || '')) || !KEY.test(String(k || ''))) return null
  const [sale] = await tx`
    SELECT * FROM voucher_sales
     WHERE id = ${saleId} AND tenant_id = ${tenantId} AND channel = 'web' AND status_token_hash = ${sha256(k)}`
  return sale || null
}

/**
 * A purchase as its buyer sees it (the hints only, never a code: the voucher
 * itself goes by email, D13): its state, what it was, who it is for (their
 * first name), the send date, where the voucher and the receipt were
 * emailed, and the voucher's number and expiry once paid. sends_at: when a
 * gift's email goes, while that is still to come at `at` (its deliver_at,
 * the send hour on its send date: a gift for today bought before the hour
 * waits for it too, W2 review fixes); null when it goes now.
 */
function purchaseView(sale, v, tz, at = new Date()) {
  const item = (Array.isArray(sale.items) ? sale.items : [])[0] || {}
  const paid = PAID_ONCE.includes(sale.status)
  const sendsAt = !item.for_me && v?.deliver_at && toDate(v.deliver_at) > toDate(at) ? toDate(v.deliver_at).toISOString() : null
  return {
    id: sale.id, status: sale.status, status_words: SALE_STATUS_WORDS[sale.status] || sale.status,
    amount_pence: sale.total_pence, refunded_pence: sale.refunded_pence, currency: v?.currency || 'GBP',
    design_name: v?.rules?.name || null, kind: v?.kind || null, item_label: v?.rules?.item?.label || null,
    for_me: !!item.for_me, deliver_on: item.deliver_on || null, sends_at: sendsAt,
    recipient_first_name: item.for_me ? null : firstName(v?.recipient_name),
    emailed_to: item.for_me ? (v?.buyer_email_hint || null) : (v?.recipient_email_hint || null),
    receipt_to: sale.buyer_email_hint || null,
    voucher: paid && v ? {
      voucher_no: v.voucher_no, status: v.status,
      expires_on: v.expires_at ? localDay(v.expires_at, tz) : null,
    } : null,
  }
}

/** GET /voucher-api/t/:slug/purchases/:saleId?k=: the purchase, or 404 (a wrong key, another tenant's sale). */
export async function purchaseOf({ tenantId, saleId, k, at = new Date() }) {
  const out = await withTenant(tenantId, async tx => {
    const sale = await findPurchase(tx, tenantId, saleId, k)
    if (!sale) return null
    const [[v], home] = await Promise.all([
      tx`SELECT * FROM vouchers WHERE tenant_id = ${tenantId} AND sale_id = ${sale.id} ORDER BY id LIMIT 1`,
      homeVenue(tx, tenantId),
    ])
    return purchaseView(sale, v, home?.timezone || 'Europe/London', at)
  })
  if (!out) throw httpError(404, 'Purchase not found')
  return out
}

/**
 * POST /voucher-api/t/:slug/purchases/:saleId/confirm { k }: the shop says
 * the card went through; the PaymentIntent is read from Stripe (never the
 * browser's word) and settled. Returns the purchase as purchaseOf(), with
 * `declined` (Stripe's words) when the card was refused.
 */
export async function confirmPurchase({ tenantId, saleId, k }) {
  const sale = await withTenant(tenantId, tx => findPurchase(tx, tenantId, saleId, k))
  if (!sale) throw httpError(404, 'Purchase not found')
  let declined = null
  if (sale.gateway_ref && !PAID_ONCE.includes(sale.status)) {
    const pi = await readIntent(tenantId, sale.gateway_ref, sale.stripe_account, sale.stripe_livemode)
    if (pi) {
      const res = await settleVoucherSale({ tenantId, pi, account: sale.stripe_account })
      if (res.status === 'failed') declined = res.message || null
    }
  }
  return { ...(await purchaseOf({ tenantId, saleId, k })), ...(declined ? { declined } : {}) }
}

/**
 * POST /voucher-api/t/:slug/purchases/:saleId/cancel { k }: the shop's Change
 * something, before the card is paid (W2 review fixes). The purchase is
 * given up at once, so the next Continue starts a new one that doesn't count
 * this one against the buyer's PURCHASE_TRIES.email (D27):
 *   - its PaymentIntent is read from Stripe first: paid already (a confirm
 *     whose answer was lost) is settled instead, and processing is left to
 *     settle (given_up false: the shop shows the confirmation);
 *   - else it is cancelled at Stripe (so nothing can pay it afterwards; a
 *     cancel Stripe refuses because it was paid meanwhile settles it), then
 *     the sale given up as closeSale() does for the minute job (status
 *     expired, its voucher cancelled with no value, their people cleared);
 *   - a purchase no card was tried on (no declined attempt, no 3D Secure
 *     started) loses its buyer email hash at once, so it isn't counted; one a
 *     card was tried on keeps it a day and counts, as a card tester's would.
 * Returns the purchase as purchaseOf() with given_up. A wrong key or another
 * tenant's sale is 404; Stripe not reached is 502 and nothing changes.
 */
export async function givePurchaseUp({ tenantId, saleId, k, at = new Date() }) {
  const sale = await withTenant(tenantId, tx => findPurchase(tx, tenantId, saleId, k))
  if (!sale) throw httpError(404, 'Purchase not found')
  const view = async givenUp => ({ ...(await purchaseOf({ tenantId, saleId, k, at })), given_up: givenUp })
  if (sale.status !== 'pending') return view(false)
  let pi = sale.gateway_ref ? await readIntent(tenantId, sale.gateway_ref, sale.stripe_account, sale.stripe_livemode) : null
  // A card tried on it: a declined attempt, or 3D Secure started and left.
  const tried = !!pi?.last_payment_error || pi?.status === 'requires_action'
  const paidOrPaying = p => ['succeeded', 'processing', 'requires_capture'].includes(p?.status)
  if (pi && !paidOrPaying(pi) && pi.status !== 'canceled') {
    // readIntent() found it, so the group can still reach the account it is on.
    const via = await mustStripeForAccount(tenantId, sale.stripe_account, sale.stripe_livemode)
    const r = await stripeCall('/v1/payment_intents/' + encodeURIComponent(pi.id) + '/cancel', {
      method: 'POST', ...via, form: { cancellation_reason: 'abandoned' },
    })
    // Refused (paid meanwhile) or not answered: Stripe's word on it now.
    const after = r.ok && r.json?.status ? r.json : await readIntent(tenantId, pi.id, sale.stripe_account, sale.stripe_livemode)
    if (after && after.status !== 'canceled' && !paidOrPaying(after)) {
      throw httpError(502, 'Your purchase couldn\'t be changed just now: please try again', { code: 'payment_cancel' })
    }
    if (after) pi = after
  }
  if (paidOrPaying(pi)) {
    if (pi.status === 'succeeded') await settleVoucherSale({ tenantId, pi, account: sale.stripe_account, at })
    return view(false)
  }
  await withTenant(tenantId, async tx => {
    const closed = await closeSale(tx, tenantId, sale.id, { status: 'expired', reason: CHANGED_WORDS, ref: sale.gateway_ref || null })
    // Not counted against the buyer's purchases a day: nothing was tried on it.
    if (closed && !tried) {
      await tx`UPDATE voucher_sales SET buyer_email_hash = NULL WHERE id = ${sale.id} AND tenant_id = ${tenantId}`
    }
  })
  return view(true)
}

// ── Settling ────────────────────────────────────────────────────────────────

/**
 * The refund of a payment that couldn't become a voucher: one per
 * PaymentIntent, however often asked, on the account it was paid to (the
 * platform's fee back where there was one: Connect). Returns Stripe's refund
 * with fee_back.
 */
async function refundUnsold(tenantId, pi, account, livemode = null) {
  const via = await mustStripeForAccount(tenantId, account, livemode)
  const r = await stripeCall('/v1/refunds', {
    method: 'POST',
    ...via,
    idempotency: 'mcrn-voucher-unsold-' + pi.id,
    form: { payment_intent: pi.id, refund_application_fee: via.account ? true : undefined },
  })
  return { ...stripeMust(r, 'the refund'), fee_back: !!via.account }
}

/**
 * A website sale's PaymentIntent, as Stripe has it (read back from Stripe, or
 * from a signed webhook), settled once. Returns
 *   { status: 'paid', created }       activated now (created), or settled before: its status now (paid,
 *                                     refunded, disputed...)
 *   { status: 'pending' }             not paid yet
 *   { status: 'failed', message }     the card was refused (the buyer may try again) or the payment cancelled
 *   { status: 'refunded', reason }    paid, but its voucher couldn't be activated: refunded
 *   { status: 'mismatch' }            not this tenant's, or not this sale's
 */
export async function settleVoucherSale({ tenantId, pi, account = null, at = new Date() }) {
  const meta = pi?.metadata || {}
  if (meta.kind !== 'voucher' || meta.tenant_id !== tenantId || !UUID.test(String(meta.voucher_sale_id || ''))) return { status: 'mismatch' }
  if (pi.status !== 'succeeded') {
    if (pi.status === 'canceled') {
      const closed = await withTenant(tenantId, tx => closeSale(tx, tenantId, meta.voucher_sale_id, {
        status: 'failed', reason: 'The card payment was cancelled', ref: pi.id,
      }))
      return { status: 'failed', closed, message: 'This payment was cancelled' }
    }
    if (pi.status === 'requires_payment_method' && pi.last_payment_error) {
      return { status: 'failed', message: pi.last_payment_error.message || 'The payment didn\'t go through. Please try again.' }
    }
    return { status: 'pending' }
  }

  const out = await withTenant(tenantId, async tx => {
    // One settle per payment at a time (the shop's confirm and the webhook can race).
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${'voucher-sale:' + pi.id}, 0))`
    const [sale] = await tx`
      SELECT * FROM voucher_sales WHERE id = ${meta.voucher_sale_id} AND tenant_id = ${tenantId} AND channel = 'web' FOR UPDATE`
    if (!sale) return { mismatch: true }
    if (sale.gateway_ref && sale.gateway_ref !== pi.id) return { mismatch: true }
    if (account && sale.stripe_account && account !== sale.stripe_account) return { mismatch: true }
    if (Number(pi.amount) !== sale.total_pence) return { mismatch: true }
    if (PAID_ONCE.includes(sale.status)) return { sale, created: false }
    // Given up already (not paid in time, or its payment couldn't start): the money goes back.
    if (sale.status !== 'pending') return { refund: sale.status, sale }
    const [v] = await tx`SELECT * FROM vouchers WHERE tenant_id = ${tenantId} AND sale_id = ${sale.id} ORDER BY id LIMIT 1 FOR UPDATE`
    if (!v || v.status !== 'pending') return { refund: v ? 'voucher_' + v.status : 'no_voucher', sale }
    const home = await homeVenue(tx, tenantId)
    let voucher
    try {
      voucher = await tx.savepoint(sp => activateVoucher(sp, tenantId, v.id, {
        source: { kind: 'sale', id: sale.id }, channel: 'web', home, by: WEB_BY, at,
      }))
    } catch (err) {
      // A voucher that can't be activated is refunded; a fault (the database) is
      // thrown, so the webhook answers 500 and Stripe sends it again.
      if ((err.statusCode || 500) >= 500) throw err
      return { refund: 'activate', sale }
    }
    const item = (Array.isArray(sale.items) ? sale.items : [])[0] || {}
    const forMe = !!item.for_me
    // The buyer becomes a customer with their own tick (D26); the recipient never does.
    const buyerEmail = sale.buyer_email_secret ? unseal(sale.buyer_email_secret) : null
    const customerId = buyerEmail
      ? await upsertCustomer(tx, tenantId, { name: sale.buyer_name || buyerEmail, email: buyerEmail, marketing: !!sale.consent?.marketing, source: 'voucher' })
      : null
    // Signed in while buying: that account bought it, and holds it when it is for them.
    if (sale.account_id) {
      await tx`
        UPDATE vouchers SET buyer_account_id = ${sale.account_id},
               holder_account_id = CASE WHEN ${forMe} THEN ${sale.account_id}::uuid ELSE holder_account_id END, updated_at = now()
         WHERE id = ${voucher.id} AND tenant_id = ${tenantId}`
    }
    const [row] = await tx`SELECT * FROM vouchers WHERE id = ${voucher.id} AND tenant_id = ${tenantId}`
    // The recipient's at the send time (or now); the buyer's: the voucher itself
    // when it is for them, else a receipt with no code when they asked (D15).
    if (row.recipient_email_secret) await queueEmail(tx, row, { kind: 'recipient', due_at: row.deliver_at, by: WEB_BY, at })
    if (forMe || item.copy_to_buyer) await queueEmail(tx, row, { kind: 'buyer', by: WEB_BY, at })
    const [paid] = await tx`
      UPDATE voucher_sales SET status = 'paid', paid_at = ${at}, gateway_ref = ${pi.id}, customer_id = ${customerId}, updated_at = now()
       WHERE id = ${sale.id} AND tenant_id = ${tenantId}
       RETURNING *`
    return { sale: paid, created: true }
  })

  if (out.mismatch) return { status: 'mismatch' }
  if (out.refund) {
    // In the mode Stripe says the payment was (a webhook's own PaymentIntent), else the sale's.
    const re = await refundUnsold(tenantId, pi, account || out.sale.stripe_account,
      typeof pi.livemode === 'boolean' ? pi.livemode : out.sale.stripe_livemode)
    await withTenant(tenantId, async tx => {
      const [s] = await tx`SELECT * FROM voucher_sales WHERE id = ${out.sale.id} AND tenant_id = ${tenantId} FOR UPDATE`
      if (!s || (Array.isArray(s.refunds) ? s.refunds : []).some(r => r.id === re.id)) return
      const entry = {
        id: re.id, amount_pence: Number(re.amount) || pi.amount, at: toDate(at).toISOString(), by: WEB_BY,
        reason: unsoldWords(out.refund), fee_back: re.fee_back,
      }
      await tx`
        UPDATE voucher_sales
           SET status = 'refunded', gateway_ref = COALESCE(gateway_ref, ${pi.id}), refunded_pence = refunded_pence + ${entry.amount_pence},
               refunds = refunds || ${tx.json([entry])}, updated_at = now()
         WHERE id = ${s.id} AND tenant_id = ${tenantId}`
    })
    return { status: 'refunded', reason: out.refund }
  }
  return { status: out.created ? 'paid' : out.sale.status, created: out.created }
}

/**
 * Give up a website sale that is still pending (not paid in time, its
 * payment couldn't start or was cancelled): its pending voucher cancelled
 * with no value (history cancel of 0, source the sale) and their people
 * cleared at once, the sale's buyer cleared but its email hash (kept a day
 * for the purchase limit, D27, then cleared by expireSales()). Under the
 * sale's row lock, then its vouchers'. before: only a sale made by then (the
 * job's 30 minutes, looked at again under the lock); ref: only while the sale
 * has no PaymentIntent or this one. Returns whether it was given up.
 */
async function closeSale(tx, tenantId, saleId, { status, reason, before = null, ref = null }) {
  const [sale] = await tx`
    SELECT * FROM voucher_sales
     WHERE id = ${saleId} AND tenant_id = ${tenantId} AND channel = 'web' AND status = 'pending'
       ${before ? tx`AND created_at <= ${before}` : tx``}
       ${ref ? tx`AND (gateway_ref IS NULL OR gateway_ref = ${ref})` : tx``}
     FOR UPDATE`
  if (!sale) return false
  const vouchers = await tx`SELECT * FROM vouchers WHERE tenant_id = ${tenantId} AND sale_id = ${sale.id} ORDER BY id FOR UPDATE`
  for (const v of vouchers) {
    // One the office cancelled while it waited was cleared then (cancelVoucher(), merge fixes).
    if (v.status !== 'pending') continue
    await addHistory(tx, v, {
      kind: 'cancel', source_kind: 'sale', source_id: sale.id, channel: 'web', created_by: WEB_BY, note: reason, status: 'cancelled',
    })
    await clearNeverSold(tx, tenantId, v.id, reason)
  }
  await tx`
    UPDATE voucher_sales
       SET status = ${status}, buyer_name = NULL, buyer_email_hint = NULL, buyer_email_secret = NULL, account_id = NULL,
           consent = '{}'::jsonb, updated_at = now()
     WHERE id = ${sale.id} AND tenant_id = ${tenantId}`
  return true
}

// ── The webhooks (paymentGateways/stripe.js stripeEvent(), routes/orderApi.js) ──

/**
 * A voucher sale's PaymentIntent event: succeeded settles it (the same as the
 * shop's confirm: a buyer who closed the tab still gets the voucher to its
 * recipient), canceled gives the sale up. The tenant is the metadata's; the
 * sale must be that tenant's and the PaymentIntent its own
 * (settleVoucherSale()). From the Connect endpoint (own null) only for a
 * group on Connect, from a group's own endpoint (own = that group) only for
 * its own sales (eventAccepted()). Anything else is left alone.
 */
export async function voucherWebhook({ type, pi, account = null, own = null }) {
  const tenantId = pi?.metadata?.tenant_id
  if (!UUID.test(String(tenantId || ''))) return null
  if (type !== 'payment_intent.succeeded' && type !== 'payment_intent.canceled') return null
  if (!await eventAccepted(tenantId, own)) return null
  return settleVoucherSale({ tenantId, pi, account })
}

/**
 * A card dispute on a voucher sale's payment (D27). Found by its
 * PaymentIntent (system mode: a dispute names no tenant), on the account it
 * was paid to; a dispute on anything else (an online order, a deposit) is
 * left alone. Under the sale's row lock, then each voucher's:
 *   charge.dispute.created  the sale disputed (what it was is kept on the
 *       dispute), each active voucher put on hold (freezeVoucher(), source the
 *       dispute: its holds released, its emails held back)
 *   charge.dispute.closed   won (or an inquiry closed): what this dispute put
 *       on hold comes off it, the sale back as it was; lost: what is left on
 *       an active or held voucher is cancelled (cancelVoucher(), source the
 *       dispute), the sale stays disputed
 * Each dispute is recorded on the sale (disputes) once; a voucher moves once
 * per dispute (the history's unique index), so an event sent again changes nothing.
 */
export async function voucherDispute({ type, dispute, account = null, own = null, at = new Date() }) {
  if (type !== 'charge.dispute.created' && type !== 'charge.dispute.closed') return null
  const piId = typeof dispute?.payment_intent === 'string' ? dispute.payment_intent : dispute?.payment_intent?.id
  if (!piId || !dispute?.id) return null
  const [found] = await systemSql`
    SELECT id, tenant_id, stripe_account FROM voucher_sales WHERE gateway_ref = ${piId} AND channel = 'web' LIMIT 1`
  if (!found) return null
  if (account && found.stripe_account && account !== found.stripe_account) return null
  // The Connect endpoint for a group on Connect, a group's own endpoint for its own sales.
  if (!await eventAccepted(found.tenant_id, own)) return null
  const tenantId = found.tenant_id
  const source = { source_kind: 'dispute', source_id: String(dispute.id) }
  return withTenant(tenantId, async tx => {
    const [sale] = await tx`SELECT * FROM voucher_sales WHERE id = ${found.id} AND tenant_id = ${tenantId} FOR UPDATE`
    const vouchers = await tx`SELECT id FROM vouchers WHERE tenant_id = ${tenantId} AND sale_id = ${sale.id} ORDER BY id`
    const list = Array.isArray(sale.disputes) ? sale.disputes.map(d => ({ ...d })) : []
    let entry = list.find(d => d.id === dispute.id)
    if (!entry) {
      entry = {
        id: dispute.id, status: dispute.status || null, reason: dispute.reason || null,
        amount_pence: Number(dispute.amount) || 0, opened_at: toDate(at).toISOString(),
        // What the sale was before, to go back to when the dispute is won.
        before: sale.status === 'disputed' ? 'paid' : sale.status,
      }
      list.push(entry)
    }
    let status = sale.status
    if (type === 'charge.dispute.created') {
      if (entry.outcome) return { status: 'closed already' }
      entry.status = dispute.status || entry.status
      for (const { id } of vouchers) {
        const v = await loadVoucher(tx, tenantId, id, { lock: true })
        // Only what can be spent is put on hold (used, expired or on hold already: nothing to stop).
        if (actionProblem(v, 'freeze', at)) continue
        await freezeVoucher(tx, tenantId, id, { reason: DISPUTE_WORDS.frozen, by: DISPUTE_BY, at, source })
      }
      status = 'disputed'
    } else {
      const outcome = disputeOutcome(dispute.status)
      if (!outcome) return { status: 'open' }
      if (entry.outcome) return { status: 'closed already' }
      Object.assign(entry, { status: dispute.status, outcome, closed_at: toDate(at).toISOString() })
      for (const { id } of vouchers) {
        const v = await loadVoucher(tx, tenantId, id, { lock: true })
        if (outcome === 'won') {
          // Only what this dispute put on hold comes off it (the office's own hold stays).
          const [froze] = await tx`
            SELECT 1 FROM voucher_history
             WHERE tenant_id = ${tenantId} AND voucher_id = ${id} AND kind = 'frozen' AND source_kind = 'dispute' AND source_id = ${source.source_id}`
          if (froze && v.status === 'frozen') await unfreezeVoucher(tx, tenantId, id, { reason: DISPUTE_WORDS.won, by: DISPUTE_BY, at, source })
        } else if (v.status === 'active' || v.status === 'frozen') {
          await cancelVoucher(tx, tenantId, id, { reason: DISPUTE_WORDS.lost, by: DISPUTE_BY, at, source })
        }
      }
      status = outcome === 'won' ? (entry.before || 'paid') : 'disputed'
    }
    await tx`
      UPDATE voucher_sales SET status = ${status}, disputes = ${tx.json(list)}, updated_at = now()
       WHERE id = ${sale.id} AND tenant_id = ${tenantId}`
    return { status, outcome: entry.outcome || null }
  })
}

// ── The minute job (jobs/vouchers.js) ───────────────────────────────────────

/**
 * Website sales still pending after PENDING_SALE_MINUTES (docs/VOUCHERS.md
 * 6.4). Found in system mode, then each in its tenant's transaction under
 * the sale's row lock, looked at again there. Its PaymentIntent is read
 * first: paid (the webhook not here yet) settles it instead; processing
 * waits for the next run; else it is cancelled at Stripe (best effort) and
 * the sale given up (closeSale()). A Stripe that can't be reached doesn't
 * keep the sale: a payment that comes later is refunded when it is settled.
 * Then the email hashes kept for the purchase limit go a day after their
 * sale was given up. Returns { expired, settled, hashes }.
 */
export async function expireSales({ tenantId = null, at = null, log = null, limit = 100 } = {}) {
  const now = at ? new Date(at) : new Date()
  const before = new Date(now.getTime() - PENDING_SALE_MINUTES * 60_000)
  const only = tenantId ? systemSql`AND s.tenant_id = ${tenantId}` : systemSql``
  const rows = await systemSql`
    SELECT s.id, s.tenant_id, s.gateway_ref, s.stripe_account, s.stripe_livemode FROM voucher_sales s
     WHERE s.channel = 'web' AND s.status = 'pending' AND s.created_at <= ${before} ${only}
     ORDER BY s.created_at, s.id
     LIMIT ${limit}`
  const out = { expired: 0, settled: 0, hashes: 0 }
  for (const r of rows) {
    try {
      if (r.gateway_ref) {
        let pi = null
        try {
          pi = await readIntent(r.tenant_id, r.gateway_ref, r.stripe_account, r.stripe_livemode)
        } catch (err) {
          log?.warn({ err: err?.message, sale: r.id }, 'Gift voucher sale: Stripe not reached, given up anyway')
        }
        if (pi?.status === 'succeeded') {
          const res = await settleVoucherSale({ tenantId: r.tenant_id, pi, account: r.stripe_account, at: now })
          if (res.status === 'paid') out.settled++
          continue
        }
        if (pi?.status === 'processing') continue
        if (pi && pi.status !== 'canceled') await cancelIntent(r.tenant_id, r.gateway_ref, r.stripe_account, r.stripe_livemode).catch(() => {})
      }
      const done = await withTenant(r.tenant_id, tx => closeSale(tx, r.tenant_id, r.id, { status: 'expired', reason: NOT_PAID_WORDS, before }))
      if (done) out.expired++
    } catch (err) {
      log?.warn({ err: err?.message, sale: r.id }, 'Gift voucher sale not given up')
    }
  }
  const dayAgo = new Date(now.getTime() - PURCHASE_TRIES.email_hours * 3_600_000)
  const onlyHash = tenantId ? systemSql`AND tenant_id = ${tenantId}` : systemSql``
  const cleared = await systemSql`
    UPDATE voucher_sales SET buyer_email_hash = NULL, updated_at = now()
     WHERE channel = 'web' AND status IN ('expired', 'failed') AND buyer_email_hash IS NOT NULL AND updated_at <= ${dayAgo} ${onlyHash}
     RETURNING id`
  out.hashes = cleared.length
  return out
}

// ── The office's refund (routes/vouchers.js) ────────────────────────────────

/**
 * A sale's page (GET /api/vouchers/sales/:saleId) with the refund refusal
 * the voucher rule can't see: a website sale paid on a Stripe account the
 * group can't reach any more (it moved between Connect and its own account,
 * or from test keys to live) can't be refunded here, in refundSale()'s words
 * (stripeRefusal()), so the Sales tab shows them in place of Refund, with
 * refund_elsewhere (the voucher itself is unspent: cancel it once the money
 * is back). Returns the sale as given, or with refund_problem.
 */
export async function withRefundAccount(tenantId, sale) {
  if (!sale || sale.channel !== 'web' || sale.refund_problem !== null) return sale
  const [row] = await withTenant(tenantId, tx => tx`
    SELECT stripe_account, stripe_livemode FROM voucher_sales WHERE id = ${sale.id} AND tenant_id = ${tenantId}`)
  const words = row ? await stripeRefusal(tenantId, row.stripe_account, row.stripe_livemode) : null
  return words ? { ...sale, refund_problem: words, refund_elsewhere: true } : sale
}

/**
 * POST /api/vouchers/sales/:saleId/refund (Manage plus owner or admin, D9): a
 * website sale paid and its voucher never spent (webRefundProblem()), all of
 * it back to the card, on the Stripe account it was paid to, with the
 * platform's fee given back (refund_application_fee) where there was one.
 * The sale and its vouchers stay locked through the call to Stripe, so
 * nothing spends the voucher between the check and its cancel (history
 * cancel, source the refund). The idempotency key names the sale, what was
 * refunded so far and the amount: the same refund sent again is one refund.
 * Returns the sale as loadSale().
 */
export async function refundSale(tenantId, saleId, { reason, by = null, at = new Date() }) {
  return withTenant(tenantId, async tx => {
    const [sale] = await tx`SELECT * FROM voucher_sales WHERE id = ${saleId} AND tenant_id = ${tenantId} FOR UPDATE`
    if (!sale) throw httpError(404, 'Sale not found')
    // The facts the sale's page reads too (voucherSvc refundFacts()), here under the locks.
    const vouchers = await tx`
      SELECT v.*, ${refundFacts(tx)}
        FROM vouchers v
       WHERE v.tenant_id = ${tenantId} AND v.sale_id = ${sale.id}
       ORDER BY v.id
       FOR UPDATE OF v`
    const why = webRefundProblem(sale, vouchers)
    if (why) throw httpError(409, why, { code: 'refund' })
    const amount = sale.total_pence - sale.refunded_pence
    // The account it was paid to, in its mode, while the group can reach it; else refused (that account's Stripe dashboard).
    const via = await mustStripeForAccount(tenantId, sale.stripe_account, sale.stripe_livemode)
    const r = await stripeCall('/v1/refunds', {
      method: 'POST',
      ...via,
      idempotency: 'mcrn-voucher-refund-' + sale.id + '-' + sale.refunded_pence + '-' + amount,
      // The platform's fee back where there was one (Connect).
      form: { payment_intent: sale.gateway_ref, amount, refund_application_fee: via.account ? true : undefined },
    })
    const re = stripeMust(r, 'the refund')
    for (const v of vouchers) {
      if (v.status === 'cancelled') continue
      await cancelVoucher(tx, tenantId, v.id, { reason: 'Refunded: ' + reason, by, at, source: { source_kind: 'refund', source_id: re.id } })
    }
    const entry = { id: re.id, amount_pence: amount, at: toDate(at).toISOString(), by, reason, fee_back: !!via.account }
    await tx`
      UPDATE voucher_sales
         SET status = 'refunded', refunded_pence = refunded_pence + ${amount}, refunds = refunds || ${tx.json([entry])}, updated_at = now()
       WHERE id = ${sale.id} AND tenant_id = ${tenantId}`
    return loadSale(tx, tenantId, sale.id)
  })
}

