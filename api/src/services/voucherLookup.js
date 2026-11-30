// src/services/voucherLookup.js
//
// The guest's side of a voucher on the website (gift vouchers step W3, no
// migration; docs/VOUCHERS.md section 3 THE GUEST ACCOUNT, 9 the balance
// look-up, 10, 13, D15, D18, D21, D24): the public balance look-up by code
// and email, and the vouchers on the guest's account (the loyalty_members
// row, signed in through /loyalty-api with an emailed code). Called by
// routes/voucherApi.js; the balance block's browser module is
// assets/voucherApp.js mountVoucherBalance().
//
//   lookupBalance({ tenantId, body, ip })   POST /voucher-api/t/<slug>/balance { code, email }:
//                                           what lookupShows() (shared/vouchers.js, D15) lets that email
//                                           see, or the one answer LOOKUP_WRONG (404) for anything else
//   accountOf(tenantId, session)            the signed-in account (Authorization: Loyalty <session>),
//                                           while Vouchers are on and accounts are open
//   accountVouchers({ tenantId, member })   GET .../me/vouchers: the account's vouchers once the
//                                           unclaimed ones sent to its email are attached (lazy attach)
//   addToAccount({ tenantId, member, body, ip })  POST .../me/vouchers { code, email }: the holder's
//                                           email only; the holder moves to this account
//   accountVoucherCode({ tenantId, member, id })  GET .../me/vouchers/<id>/code: the code and QR to
//                                           spend a voucher this account holds, while it can be spent
//
// Tries (D14, docs/VOUCHERS.md 13). Every route here that takes a code counts
// its failures in Postgres (voucher_tries, so every API process counts
// together) under three keys at once: the address (addressKey('look-ip'), a
// keyed hash the W3 review fixes put in place of a plain sha256), the
// code (look-code:<code_hash>) and the whole site (look-tenant), with
// LOOKUP_TRIES' limits. The locks are checked, the code looked up and a
// failure counted in one transaction, under an advisory lock on the address's
// key and the code's (that order: no deadlock), so a burst from one address
// or on one code is decided one attempt at a time (the W1 review fixes'
// lesson). The site's key is never locked (website steps' merge fixes,
// outstanding 109): every look-up of the site shares it, so its lock queued
// them all behind the slowest (Add a voucher waiting on a voucher the office
// was refunding through Stripe held every guest's check up, and their
// waiting connections the API's other tenants). It is checked like the
// others and counted last, by the count's own row update (exact however many
// come at once); look-ups already past its check when the 200th failure
// lands may still be answered, at most those in flight. A look-up that finds
// something isn't counted; a wrong code, a wrong email and a buyer's email on
// a gift they can't add are counted alike and answered alike.
//
// The code is a bearer credential for spending (the till, the kiosk and
// checkout take it alone); on the website it shows nothing without the
// holder's email, and nothing here returns a name, an email or the message.
// Every query filters tenant_id itself; the tenant is the site's slug's.

import { withTenant } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import { sessionMember } from './loyaltySvc.js'
import { unseal } from './vault.js'
import {
  selectVoucher, findByCode, loadVoucher, addHistory, homeVenue, emailHash, codeHash, pageToken, tokenHash,
  triesLocked, countFailure, addressKey,
} from './voucherSvc.js'
import { siteVouchers, NOT_SOLD } from './voucherSales.js'
import { guestHistory } from './voucherPage.js'
import { contextFor } from '../../../shared/voucherLayout.js'
import {
  lookupShows, giftWaiting, giftDelivery, giftDeliveryWords, attachesTo, expiryWords, holderRole, voucherState,
  parseVoucherCode, formatCode, qrText, localDay, balanceWords, moneyShort, spendWords, STATUS_WORDS,
  LOOKUP_WRONG, LOOKUP_LOCKED_WORDS, LOOKUP_TRIES,
} from '../../../shared/vouchers.js'

/** Who the history names for what a guest did on their account. */
export const ACCOUNT_BY = 'Guest account'
/** The history notes for a holder moved to an account (kind recipient: the holder changed, no details in the words). */
export const ATTACHED_NOTE = 'Added to the guest account of its email'
export const ADDED_NOTE = 'Added to a guest account with its code and email'
/** While Vouchers are on but guest accounts aren't open (the programme off and Offer guest accounts off). */
export const NO_ACCOUNTS = 'Guest accounts aren\'t open here'
/** How much history the look-up and the account show for a voucher. */
const LOOKUP_HISTORY = 8
const ACCOUNT_HISTORY = 20

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const firstName = name => String(name || '').trim().split(/\s+/)[0] || null
const LIVE = ['active', 'frozen']

/**
 * What a request sent as { code, email }, read leniently: JSON of the wrong
 * shape (a string, a field missing or not text) counts as a wrong try. A body
 * that isn't JSON at all is refused by Fastify's parser (400) before the
 * route runs: no code reaches the look-up, so nothing is counted (W3 review
 * fixes, the words corrected).
 */
function codeAndEmail(body) {
  const b = body && typeof body === 'object' ? body : {}
  return {
    code: typeof b.code === 'string' ? b.code.slice(0, 200) : '',
    email: typeof b.email === 'string' ? b.email.trim().toLowerCase().slice(0, 200) : '',
  }
}

/** Which of the voucher's people the email is: the recipient's first (the holder when both are one), then the buyer's, else null. */
function roleOf(v, email) {
  if (!v || !email) return null
  const h = emailHash(email)
  if (v.recipient_email_hash && v.recipient_email_hash === h) return 'recipient'
  if (v.buyer_email_hash && v.buyer_email_hash === h) return 'buyer'
  return null
}

/**
 * fn(tx) behind the look-up's tries, in one transaction: the address's and
 * the code's keys locked in that order (never the site's: see above),
 * refused (429) while any of the three is locked; fn's null (nothing this
 * email may see: no voucher of the tenant has the code, the email isn't the
 * right one) counted against every key, the site's last, and answered with
 * the one answer (404 LOOKUP_WRONG). fn returns what to answer otherwise.
 */
async function withLookupTries(tenantId, { ip, code }, fn) {
  const parsed = parseVoucherCode(code)
  const keys = [
    { key: addressKey('look-ip', ip), lock: true, ...LOOKUP_TRIES.ip },
    ...(parsed ? [{ key: 'look-code:' + codeHash(parsed), lock: true, ...LOOKUP_TRIES.code }] : []),
    // Last: its count's row lock is held only from the count to the commit.
    { key: 'look-tenant', lock: false, ...LOOKUP_TRIES.tenant },
  ]
  const out = await withTenant(tenantId, async tx => {
    for (const k of keys.filter(x => x.lock)) await tx`SELECT pg_advisory_xact_lock(hashtextextended(${'voucher-tries:' + tenantId + ':' + k.key}, 0))`
    let until = null
    for (const k of keys) {
      const t = await triesLocked(tx, tenantId, k.key)
      if (t && (!until || new Date(t) > new Date(until))) until = t
    }
    if (until) return { locked: until }
    const found = parsed ? await fn(tx, parsed) : null
    if (found != null) return { found }
    for (const k of keys) await countFailure(tx, tenantId, k.key, { max: k.max, minutes: k.minutes, lock_minutes: k.lock_minutes })
    return { wrong: true }
  })
  if (out.locked) throw httpError(429, LOOKUP_LOCKED_WORDS, { code: 'tries', retry_at: out.locked })
  if (out.wrong) throw httpError(404, LOOKUP_WRONG, { code: 'not_found' })
  return out.found
}

/** The tenant's venue names, for where a voucher can be spent. */
const venueList = (tx, tenantId) => tx`SELECT id, name FROM venues WHERE tenant_id = ${tenantId} ORDER BY name, id`

/**
 * A voucher as its holder sees it (the look-up with the holder's email, and
 * the account's held vouchers): what it is, its state in words, what is left
 * (0 once it can't be spent), the expiry, where it can be spent, how, and
 * its history. Never a name, an email, the message or the code.
 */
function holderView(v, { tz, venues, history, at }) {
  const state = voucherState(v, at)
  const ctx = contextFor({ ...v, code: '' }, null, { venues }, { tz })
  const isItem = v.kind === 'item'
  const live = LIVE.includes(state)
  const balance = live ? v.balance_pence : 0
  const words = balanceWords({ balance_pence: balance, face_value_pence: v.face_value_pence })
  return {
    kind: v.kind, form: v.form, design_name: v.design_name ?? null, item_label: isItem ? ctx.item || null : null,
    state, status_words: STATUS_WORDS[state] || state,
    balance_pence: isItem ? null : balance, face_value_pence: v.face_value_pence,
    uses_left: isItem ? (live ? v.uses_left : 0) : null,
    value_words: isItem ? (ctx.item || '') : words.value,
    // Ready to use only while it can be used: on hold, the pill and the date's words say so (review fixes).
    // A money voucher's as its page and its email word it (balanceWords(): nothing under an untouched one; merge fixes).
    left_words: isItem ? (state === 'active' && v.uses_left > 0 ? 'Ready to use' : '') : words.sub,
    expires_on: v.expires_at ? localDay(v.expires_at, tz) : null, expiry_words: expiryWords(v, at, tz),
    valid_at: ctx.valid_at || '',
    how_to: state === 'active' ? spendWords(v) : '',
    history,
  }
}

/**
 * A gift as its buyer sees it (D15): before it has gone (gift_waiting), the
 * value and where it is (giftDelivery(): its send day, on its way, held, or
 * not sent and why); once sent (gift_sent), its status and expiry only.
 */
function buyerView(v, level, { tz, at }) {
  const ctx = contextFor({ ...v, code: '' }, null, {}, { tz })
  const base = { kind: v.kind, design_name: v.design_name ?? null, item_label: v.kind === 'item' ? ctx.item || null : null }
  if (level === 'gift_waiting') {
    return {
      ...base, value_words: v.kind === 'item' ? (ctx.item || '') : moneyShort(v.face_value_pence),
      delivery: giftDelivery(v, at), delivery_words: giftDeliveryWords(v, at, tz),
      ...(giftWaiting(v, at) ? { sends_on: localDay(v.deliver_at, tz) } : {}),
    }
  }
  const state = voucherState(v, at)
  return {
    ...base, state, status_words: STATUS_WORDS[state] || state,
    expires_on: v.expires_at ? localDay(v.expires_at, tz) : null, expiry_words: expiryWords(v, at, tz),
  }
}

/**
 * The ids among `ids` whose email to the recipient gave up for good (failed,
 * none waiting and none sent): giftDelivery()'s recipient_email_failed.
 */
async function failedGiftEmails(tx, tenantId, ids) {
  if (!ids.length) return new Set()
  const rows = await tx`
    SELECT voucher_id FROM voucher_emails
     WHERE tenant_id = ${tenantId} AND voucher_id = ANY(${ids}::uuid[]) AND to_role = 'recipient'
     GROUP BY voucher_id
    HAVING bool_or(failed_at IS NOT NULL) AND NOT bool_or(sent_at IS NOT NULL OR failed_at IS NULL)`
  return new Set(rows.map(r => r.voucher_id))
}

const zoneOf = (v, home) => v.sold_venue_tz || home?.timezone || 'Europe/London'

/**
 * POST /voucher-api/t/<slug>/balance { code, email } (D15): with the holder's
 * email, status, balance or uses, expiry, where valid and history (level
 * holder); with the buyer's email on a gift, the value and the send day
 * before it goes (gift_waiting), then status and expiry only (gift_sent);
 * anything else (a wrong or unknown code, a wrong email, a voucher not sold,
 * a printed card sold with no email) the one answer, 404 LOOKUP_WRONG, and a
 * counted try. Vouchers off: 404 NOT_SOLD.
 */
export async function lookupBalance({ tenantId, body, ip = '', at = new Date() }) {
  const { code, email } = codeAndEmail(body)
  const on = await withTenant(tenantId, tx => siteVouchers(tx, tenantId))
  if (!on) throw httpError(404, NOT_SOLD)
  return withLookupTries(tenantId, { ip, code }, async (tx, parsed) => {
    const v = await findByCode(tx, tenantId, parsed)
    const level = lookupShows(v, roleOf(v, email), at)
    if (!level) return null
    const home = await homeVenue(tx, tenantId)
    const tz = zoneOf(v, home)
    if (level !== 'holder') {
      const failed = level === 'gift_waiting' ? await failedGiftEmails(tx, tenantId, [v.id]) : new Set()
      return { level, ...buyerView({ ...v, recipient_email_failed: failed.has(v.id) }, level, { tz, at }) }
    }
    const [venues, histories] = await Promise.all([
      venueList(tx, tenantId),
      guestHistory(tx, tenantId, [{ ...v, tz }], { limit: LOOKUP_HISTORY }),
    ])
    return { level, ...holderView(v, { tz, venues, history: histories.get(v.id) || [], at }) }
  })
}

// ── The guest's account ─────────────────────────────────────────────────────

/**
 * The signed-in guest account for a voucher route: Vouchers on (404
 * NOT_SOLD), guest accounts open (404 NO_ACCOUNTS: shared/loyalty.js
 * accountsOpen(), the programme on or accounts opened for vouchers), and a
 * live session of this tenant (401 signed_out). Returns { member, loyalty }
 * (loyalty: the points programme is on).
 */
export async function accountOf(tenantId, session) {
  const site = await withTenant(tenantId, tx => siteVouchers(tx, tenantId))
  if (!site) throw httpError(404, NOT_SOLD)
  if (!site.accounts.open) throw httpError(404, NO_ACCOUNTS, { code: 'accounts' })
  const member = session ? await sessionMember(tenantId, session) : null
  if (!member) throw httpError(401, 'Please sign in again', { code: 'signed_out' })
  return { member, loyalty: site.accounts.loyalty }
}

/**
 * Attach the unclaimed vouchers sent to the account's email (docs/VOUCHERS.md
 * section 3, lazy attach) by attachesTo() (shared/vouchers.js): no account
 * holds them yet, they were sold (wasSold(): activated, never one pending, a
 * printed card not sold yet, or one cancelled before its sale was paid;
 * website steps' merge fixes), and the account's email is their holder's: the recipient's once the
 * gift has gone (giftGone(): sent, or active with its send time come, so a
 * gift for a birthday never shows early, and one cancelled, used or expired
 * before it went never shows at all; W3 review fixes), or the buyer's for a
 * voucher with no recipient email that never went to a recipient. The
 * sign-in code proved the email. History recipient for each, ATTACHED_NOTE.
 * The candidates (sold, unheld, the email the recipient's or, with none,
 * the buyer's) are locked in id order and a row locked elsewhere (a till's
 * hold, another list of the same account at the same moment) is skipped, so
 * two lists never deadlock: the next one attaches it. Returns the ids
 * attached.
 */
async function attachVouchers(tx, tenantId, member, at) {
  if (!member.email_hash) return []
  const h = member.email_hash
  const candidates = await tx`
    ${selectVoucher(tx)}
     WHERE v.tenant_id = ${tenantId} AND v.holder_account_id IS NULL AND v.activated_at IS NOT NULL
       AND (v.recipient_email_hash = ${h} OR (v.recipient_email_hash IS NULL AND v.buyer_email_hash = ${h}))
     ORDER BY v.id
     FOR UPDATE OF v SKIP LOCKED`
  const ids = candidates.filter(v => attachesTo(v, h, at)).map(v => v.id)
  if (!ids.length) return []
  const rows = await tx`
    UPDATE vouchers SET holder_account_id = ${member.id}, updated_at = now()
     WHERE tenant_id = ${tenantId} AND id = ANY(${ids}::uuid[]) AND holder_account_id IS NULL
     RETURNING id, tenant_id`
  for (const r of rows) await addHistory(tx, r, { kind: 'recipient', channel: 'web', created_by: ACCOUNT_BY, note: ATTACHED_NOTE })
  return rows.map(r => r.id)
}

/** Live vouchers first (active, then on hold), then by expiry, then by number. */
function heldOrder(a, b, at) {
  const rank = v => ({ active: 0, frozen: 1 })[voucherState(v, at)] ?? 2
  return rank(a) - rank(b)
    || (a.expires_at ? new Date(a.expires_at).getTime() : Infinity) - (b.expires_at ? new Date(b.expires_at).getTime() : Infinity)
    || String(a.voucher_no).localeCompare(String(b.voucher_no))
}

/** What the account shows: its vouchers (held) and the gifts it bought for others (gifts). */
async function accountView(tx, tenantId, member, { at, attached = [] }) {
  const [held, bought, home] = await Promise.all([
    tx`${selectVoucher(tx)} WHERE v.tenant_id = ${tenantId} AND v.holder_account_id = ${member.id} AND v.activated_at IS NOT NULL`,
    tx`${selectVoucher(tx)} WHERE v.tenant_id = ${tenantId} AND v.buyer_account_id = ${member.id}
          AND v.holder_account_id IS DISTINCT FROM ${member.id} AND v.activated_at IS NOT NULL
        ORDER BY v.created_at DESC, v.voucher_no DESC`,
    homeVenue(tx, tenantId),
  ])
  const mine = [...held].sort((a, b) => heldOrder(a, b, at))
  const giftRows = bought.filter(v => holderRole(v) !== 'buyer')
  const [venues, histories, failed] = await Promise.all([
    venueList(tx, tenantId),
    guestHistory(tx, tenantId, mine.map(v => ({ ...v, tz: zoneOf(v, home) })), { limit: ACCOUNT_HISTORY }),
    failedGiftEmails(tx, tenantId, giftRows.filter(v => !v.delivered_at && !v.sent_to_recipient).map(v => v.id)),
  ])
  return {
    held: mine.map(v => {
      const tz = zoneOf(v, home)
      const view = holderView(v, { tz, venues, history: histories.get(v.id) || [], at })
      return { id: v.id, voucher_no: v.voucher_no, code_hint: v.code_hint, ...view, can_show_code: view.state === 'active', attached: attached.includes(v.id) }
    }),
    // A gift is one the buyer doesn't hold (holderRole(): a recipient's email, or one that went to a recipient).
    // Where it is: giftDelivery(), with cancelled gifts and emails that gave up as not sent (review fixes).
    gifts: giftRows.map(v => {
      const tz = zoneOf(v, home)
      const g = { ...v, recipient_email_failed: failed.has(v.id) }
      const state = voucherState(v, at)
      return {
        id: v.id, voucher_no: v.voucher_no, kind: v.kind, design_name: v.design_name ?? null,
        recipient_first_name: firstName(v.recipient_name),
        value_words: v.kind === 'item' ? (contextFor({ ...v, code: '' }, null, {}, { tz }).item || '') : moneyShort(v.face_value_pence),
        delivery: giftDelivery(g, at), delivery_words: giftDeliveryWords(g, at, tz),
        state, status_words: STATUS_WORDS[state] || state,
        expires_on: v.expires_at ? localDay(v.expires_at, tz) : null, expiry_words: expiryWords(v, at, tz),
      }
    }),
  }
}

/**
 * GET /voucher-api/t/<slug>/me/vouchers: the unclaimed vouchers sent to the
 * account's email attached first (attachVouchers()), then { held (in full:
 * balance or uses, expiry, where valid, history, whether its code can be
 * shown; never names or the message), gifts (bought by this account for
 * someone else: the recipient's first name, the value, the delivery, the
 * status and the expiry, never the balance), attached (ids just attached),
 * account { loyalty } }.
 */
export async function accountVouchers({ tenantId, member, loyalty = false, at = new Date() }) {
  const view = await withTenant(tenantId, async tx => {
    const attached = await attachVouchers(tx, tenantId, member, at)
    return { ...(await accountView(tx, tenantId, member, { at, attached })), attached }
  })
  return { ...view, account: { loyalty: !!loyalty } }
}

/**
 * POST /voucher-api/t/<slug>/me/vouchers { code, email }: Add a voucher. Only
 * with the holder's email (lookupShows() 'holder': the recipient's, the
 * buyer's for themselves, a card's): the holder moves to this account (from
 * no account or another), history recipient ADDED_NOTE. A buyer's email on a
 * gift, a wrong code or email: the one answer and a counted try, as the
 * look-up. Returns the account's vouchers with `added` (the voucher's id).
 */
export async function addToAccount({ tenantId, member, loyalty = false, body, ip = '', at = new Date() }) {
  const { code, email } = codeAndEmail(body)
  const added = await withLookupTries(tenantId, { ip, code }, async (tx, parsed) => {
    const v = await findByCode(tx, tenantId, parsed, { lock: true })
    if (lookupShows(v, roleOf(v, email), at) !== 'holder') return null
    if (v.holder_account_id !== member.id) {
      await tx`UPDATE vouchers SET holder_account_id = ${member.id}, updated_at = now() WHERE id = ${v.id} AND tenant_id = ${tenantId}`
      await addHistory(tx, v, { kind: 'recipient', channel: 'web', created_by: ACCOUNT_BY, note: ADDED_NOTE })
    }
    return v.id
  })
  return { ...(await accountVouchers({ tenantId, member, loyalty, at })), added }
}

/**
 * GET /voucher-api/t/<slug>/me/vouchers/<id>/code: a voucher this account
 * holds, while it can be spent (active): { id, voucher_no, code (formatted),
 * qr (the QR's text, CODE_PREFIX and the code), page_url (its voucher page,
 * when it has one) }. Anything else (another account's or tenant's, not
 * live): 404.
 */
export async function accountVoucherCode({ tenantId, member, id, at = new Date() }) {
  const out = await withTenant(tenantId, async tx => {
    if (!UUID.test(String(id || ''))) return null
    const v = await loadVoucher(tx, tenantId, id)
    if (!v || v.holder_account_id !== member.id || voucherState(v, at) !== 'active') return null
    const code = unseal(v.code_secret)
    if (!code) return null
    const token = pageToken(v)
    return {
      id: v.id, voucher_no: v.voucher_no, code: formatCode(code), qr: qrText(code),
      page_url: v.page_token_hash && v.page_token_hash === tokenHash(token) ? '/v/' + token : null,
    }
  })
  if (!out) throw httpError(404, 'Voucher not found')
  return out
}
