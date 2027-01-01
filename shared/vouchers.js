// shared/vouchers.js
//
// Gift vouchers (gift vouchers step V1, migration 327; docs/VOUCHERS.md 5):
// the one set of rules for codes, voucher numbers, a design's product, the
// rules a voucher keeps from its design, expiry and whether a voucher can be
// spent. Used by the API (services/voucherSvc.js), the office (pages/
// Vouchers.jsx) and, from later steps, the till, the kiosk, the hub's
// refusal, the ordering page and the website blocks. No I/O.
//
// Codes. 16 characters of Crockford base32 (0-9 A-Z without I L O U): 15
// random (75 bits, made with crypto by voucherSvc.newCode()) and a Luhn mod
// 32 check character, so a mistyped code is caught before any look-up. Shown
// in groups of four (K7QD-2M9X-HV4T-8RWC); typed in any case, with spaces or
// dashes, O read as 0 and I or L as 1. A code is a bearer credential: the
// database keeps its sha256 (look-up), a sealed copy (display) and its last
// 4 characters (lists); never the code in a list, a URL or a log. A QR
// carries CODE_PREFIX + the code. A code of digits only is never made, so a
// product barcode can't pass for one, and loyalty's ML1. cards and 9-digit
// member numbers never read as a voucher.
//
// Voucher numbers. 'V' + 7 sequence digits + a Luhn digit (V00000018): for
// staff, receipts and Pepper. Never accepted to spend or to look a voucher up.
//
//   checkChar(body)  codeFrom(values)  normaliseCode(raw)  formatCode(code)
//   codeHint(code)   qrText(code)      parseVoucherCode(raw)
//   voucherNo(seq)   validVoucherNo(v) normaliseVoucherNo(v)
//   normaliseVoucherSettings(raw)  voucherSettingsProblems(raw)  SETTINGS_MAX   (business names: What buyers
//                                  agree to, consent_text; every box refused in words over its limit, never cut)
//   normaliseProduct(raw, kind, { validity })  productProblems(product, kind, { status, vat })
//   itemVatText(vat)               the words for an item design whose dishes pay more than one VAT rate
//   rulesAtIssue(design, settings, venue)   the design's rules a voucher keeps for life
//   expiryFor(rules, activatedAt, deliverAt, { tz })  addMonths(at, n, tz)  (the venue's calendar)
//   voucherState(v, at)  available(v, holds, at, { except })  heldOn(v, holds, { except })
//   spendProblem(v, { channel, venue_id, currency, order_type_id, at, amount, holds, except })
//   itemCoverProblem(rules, check, lineIds, value)
//   voucherText(v)  STATUS_WORDS  DESIGN_STATUS_WORDS  money(pence)  moneyShort(pence)
//   dayText(at, tz)  a day in words on the venue's calendar (the card designer's expiry too)
// The voucher record in the office (step V2):
//   VALUE_KINDS  NOTE_KINDS  HISTORY_WORDS  PAID_BY  PAID_BY_WORDS  CANCEL_WORD  FORGET_WORD  FORGET_ROLES
//   saleAmountProblem(product, kind, amount)   an amount a design sells for
//   actionProblem(v, action, at)               extend, recipient, reissue, adjust, cancel, freeze, unfreeze, forget
//   adjustSplit(v, amount, { lapsed })  adjustProblem(v, amount, { at })   a minus past the balance: the rest is lost
//   lapsedValue(history)                       what expiry took and isn't put back yet (every expire row)
//   extendProblem(v, expiresOn, { at, tz })    dayEnd(date, tz)  localDay(at, tz)  monthWindow(at, tz)  dayWords(v, tz)
//   looksLikeCode(raw)  searchText(raw)        the office's search never sends a code, whole or mistyped
//   codeInText(raw)                            a code, whole or near, anywhere in free text (a reason): Pepper's tools
// Print files and printed card batches (step V4, migration 328):
//   actionProblem(v, 'print')                  one voucher printed: sold and not cancelled
//   BATCH_MAX  BATCH_PART  batchParts(count)  partCards(count, part)   1 to 1000 cards, files of 100
//   batchProblem(design, { value_pence })      which designs can have printed cards, and their fixed value
//   PRINT_PAPERS  BATCH_FORMATS  BATCH_FORMAT_WORDS  BATCH_STATUS_WORDS  PAPER_WORDS
// Emails and the guest's page (step V5):
//   EMAIL_KINDS  EMAIL_KIND_WORDS  RESENDS_A_DAY  SEND_AHEAD_MONTHS
//   holderRole(v)                              whose address the voucher goes to now
//   emailShowsCode(v, role)                    a gift's buyer gets a receipt with no code (D15)
//   deliverAt(date, hour, tz)  sendDateProblem(date, { at, tz })   a gift's send date and time (D8, D25)
//   resendProblem(v, at)                       actionProblem(v, 'resend') and an address on file
//   emailProblem(v, at)  EMAIL_HELD            whether a queued email goes now, waits (on hold) or is given up
//   emailStateWords(e, now, when)              where one of a voucher's emails is up to, in words
//   spendWords(v)  GUEST_HISTORY_WORDS         how the holder spends it, and its history, in the guest's words
// Holds, issues and the sequencer's check (step V6, migration 330):
//   GIFT_TENDER  HOLD_STATUSES  ISSUE_STATUSES
//   voucherNeed(event, checks)                 what a till event needs: a hold, an issue or a sale refund
//   voucherProblem(event, need, row)           the reservation judged by ids, amounts and status, never the clock
//   saleProblem(design, { channel, venue_id, currency, form, amount, card })   a design sold at the till (and, from W1,
//                                              the website); a printed card at its own value and currency
// Selling on the website (step W1, no migration):
//   PURCHASE_TRIES  PENDING_SALE_MINUTES  SALE_STATUSES  SALE_STATUS_WORDS  NAME_MAX
//   GIVEN_UP_SALES  SALE_FILTERS            the Sales tab's list: given-up sales only when asked for (review fixes)
//   PAID_SALES                              a sale paid, whatever happened since (merge fixes: never "Paid" otherwise)
//   purchaseProblem(design, purchase, { at, tz })   what stops a website purchase: { field, words } or null
//   webRefundProblem(sale, vouchers)        the office's refund: a website sale, paid, its voucher never spent (D9)
//   disputeOutcome(status)                  a card dispute closed: won (the voucher back on) or lost (what is left cancelled)
//   DISPUTE_WORDS  NOT_PAID_WORDS  CHANGED_WORDS
// The balance look-up and the guest's account (step W3, no migration):
//   lookupShows(v, role, at)                what a guest sees of a voucher for the email they gave (D15):
//                                           holder | gift_waiting | gift_sent | null; Add a voucher: holder only
//   giftWaiting(v, at)                      a gift whose email is still to go
//   LOOKUP_WRONG  LOOKUP_LOCKED_WORDS  LOOKUP_TRIES   the one answer, and the tries per address, code and tenant
// From the W3 review fixes:
//   giftSent(v)  giftGone(v, at)            a gift's email went; it went or is going (the lazy attach's test)
//   giftDelivery(v, at)  giftDeliveryWords(v, at, tz)   where a gift is, for its buyer: waiting | sending | held | sent | not_sent
//   attachesTo(v, emailHash, at)            whether a voucher attaches by itself to the account with that email
//   holderAccountIsOwn(v)                   the account holding a voucher is its holder's own (its email, or bought for itself)
//   expiryWords(v, at, tz)                  a voucher's date in a guest's words, by its state
// From the website steps' merge fixes:
//   wasSold(v)  neverSold(v)  NEVER_SOLD_WORDS  LIST_STATUSES   a voucher ever activated; one cancelled before it
//                                           was (off the Vouchers list unless asked for, "Never sold", nobody's)

import { zonedInstant, localDateTime } from './localInfo.js'
import { lengthProblem, wordingProblems, WORDING_KEYS, VOUCHER_CONSENT_MAX } from './businessNames.js'

// ── Constants ───────────────────────────────────────────────────────────────

export const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
export const CODE_BODY = 15
export const CODE_LENGTH = 16
export const CODE_PREFIX = 'MV1.'

export const KINDS = ['money', 'item']
export const FORMS = ['digital', 'card']
export const STATUSES = ['inactive', 'pending', 'active', 'frozen', 'used', 'expired', 'cancelled']
export const DESIGN_STATUSES = ['draft', 'on_sale', 'retired']
export const SELL_CHANNELS = ['web', 'till', 'office']
export const SPEND_CHANNELS = ['till', 'kiosk', 'online']

export const MIN_PENCE = 100            // £1
export const MAX_PENCE = 10_000_000     // £100,000
export const MAX_AMOUNTS = 8
export const VALIDITY_MIN = 1
export const VALIDITY_MAX = 60
export const VALIDITY_DEFAULT = 12
export const MAX_ITEM_QTY = 20
export const MESSAGE_MAX = 300
export const MAX_VENUES = 200
export const MAX_COVER = 200

export const STATUS_WORDS = {
  inactive: 'Not sold yet', pending: 'Waiting', active: 'Active', frozen: 'On hold',
  used: 'Used', expired: 'Expired', cancelled: 'Cancelled',
}
export const DESIGN_STATUS_WORDS = { draft: 'Draft', on_sale: 'On sale', retired: 'Retired' }
export const KIND_WORDS = { money: 'Money', item: 'Item' }
export const SELL_WORDS = { web: 'Website', till: 'Till', office: 'Office' }
export const SPEND_WORDS = { till: 'Till', kiosk: 'Kiosk', online: 'Online ordering' }
const CHANNEL_PLACE = { till: 'at the till', kiosk: 'on the kiosk', online: 'online', web: 'on the website', office: 'from the office' }

export const DEFAULT_VOUCHER_TERMS = 'Gift vouchers can be spent at the venues shown on the voucher until the date it expires. '
  + 'They can\'t be exchanged for cash and no change is given; what is left on a money voucher stays on it for next time. '
  + 'Keep the code safe: whoever has it can spend the voucher.'

export const money = p => '£' + ((Number(p) || 0) / 100).toFixed(2)
/** A value as a card and the office show it: £50 when whole pounds (£1,000), else £12.50 (£1,612.50). */
export function moneyShort(p) {
  const n = Math.round(Number(p) || 0)
  return '£' + (n / 100).toLocaleString('en-GB', n % 100 === 0 ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
const poundsWhole = p => '£' + Math.round((Number(p) || 0) / 100).toLocaleString('en-GB')

/**
 * What is left on a money voucher against what it sold for, the words after
 * its balance: "left of £50", or "left (sold for £25)" once an adjust has
 * added more than it sold for, so it never reads "£30 left of £25". The
 * office's list ("£30 left (sold for £25)") and the voucher's drawer (the
 * balance, then this) both word it here.
 */
export function leftWords(balancePence, facePence) {
  const face = Math.round(Number(facePence) || 0)
  return Math.round(Number(balancePence) || 0) > face ? 'left (sold for ' + moneyShort(face) + ')' : 'left of ' + moneyShort(face)
}

/**
 * What is on a money voucher as its holder is shown it (the guest's page
 * and the emails, wave 3 merge fixes): its balance, never its face value,
 * with leftWords() under it once the two differ ("£60", "left (sold for
 * £50)"; a used or cancelled one "£0", "left of £50"); nothing under it
 * while it is untouched. { value, sub }.
 */
export function balanceWords(v) {
  const balance = Math.round(Number(v?.balance_pence) || 0)
  const face = Math.round(Number(v?.face_value_pence) || 0)
  return { value: moneyShort(balance), sub: balance === face ? '' : leftWords(balance, face) }
}

/** An amount with its sign, as a voucher's history shows it everywhere: +£50, −£25 (a true minus), £0. */
export const signedMoney = p => (p > 0 ? '+' : p < 0 ? '−' : '') + moneyShort(Math.abs(Number(p) || 0))

// ── Codes ───────────────────────────────────────────────────────────────────

const VALUE = Object.fromEntries([...CODE_ALPHABET].map((c, i) => [c, i]))
const N = CODE_ALPHABET.length

/** The Luhn mod 32 check character for a 15-character body. */
export function checkChar(body) {
  let factor = 2
  let sum = 0
  for (let i = body.length - 1; i >= 0; i--) {
    let addend = factor * VALUE[body[i]]
    factor = factor === 2 ? 1 : 2
    addend = Math.floor(addend / N) + (addend % N)
    sum += addend
  }
  return CODE_ALPHABET[(N - (sum % N)) % N]
}

/** A code from 15 values of 0 to 31 (voucherSvc.newCode() takes them from crypto). */
export function codeFrom(values) {
  if (!Array.isArray(values) || values.length !== CODE_BODY || !values.every(v => Number.isInteger(v) && v >= 0 && v < N)) {
    throw new Error('A code needs ' + CODE_BODY + ' values of 0 to ' + (N - 1))
  }
  const body = values.map(v => CODE_ALPHABET[v]).join('')
  return body + checkChar(body)
}

/** A typed code as stored (16 characters, upper case), or null when it isn't one. */
export function normaliseCode(raw) {
  if (raw == null) return null
  const s = String(raw).toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')
  if (s.length !== CODE_LENGTH || ![...s].every(c => c in VALUE)) return null
  if (/^\d+$/.test(s)) return null
  return checkChar(s.slice(0, CODE_BODY)) === s[CODE_BODY] ? s : null
}

/** K7QD-2M9X-HV4T-8RWC. */
export function formatCode(code) {
  const s = String(code || '').toUpperCase().replace(/[\s-]/g, '')
  return (s.match(/.{1,4}/g) || []).join('-')
}

/** The last 4 characters: all a list or a receipt ever shows of a code. */
export const codeHint = code => String(code || '').toUpperCase().replace(/[\s-]/g, '').slice(-4)

/** What a voucher's QR code carries. */
export const qrText = code => CODE_PREFIX + code

/**
 * What a scan or a typed code is: the voucher's code (normalised), or null.
 * Takes the QR's MV1. text or a code with a valid check character; never a
 * loyalty card (ML1.), a member number or a product barcode.
 */
export function parseVoucherCode(raw) {
  const s = String(raw ?? '').trim()
  if (!s) return null
  if (s.toUpperCase().startsWith(CODE_PREFIX)) return normaliseCode(s.slice(CODE_PREFIX.length))
  if (/^ML1\./i.test(s)) return null
  return normaliseCode(s)
}

/**
 * Whether typed or scanned text is (or was meant to be) a voucher code, also
 * when it isn't a whole one: a character wrong, missing or extra leaves the
 * real code a handful of guesses away, so such text is never sent anywhere
 * either (V2 review fixes). A scanned MV1. text; or 8 or more letters and
 * digits mixed, with spaces or dashes or none (a name has no digits, a
 * voucher number and an email are told apart first); or one word of 14 to 18
 * letters (a code with no digit). Never a loyalty ML1. card.
 */
export function looksLikeCode(raw) {
  const s = String(raw ?? '').trim()
  if (!s || /^ML1\./i.test(s)) return false
  if (s.toUpperCase().startsWith(CODE_PREFIX)) return true
  if (s.includes('@') || normaliseVoucherNo(s) || /^v?\d{3,8}$/i.test(s)) return false
  const compact = s.replace(/[\s-]+/g, '')
  if (compact.length < 8 || !/^[A-Za-z0-9]+$/.test(compact)) return false
  if (/\d/.test(compact) && /[A-Za-z]/.test(compact)) return true
  return /^[A-Za-z]+$/.test(compact) && compact.length >= 14 && compact.length <= 18 && !/\s/.test(s)
}

// A run of letters and digits joined by spaces, or by one dash, dot, slash or
// underscore ("K7QD-2M9X", "K7QD.2M9X", "Lost in post 2026"); anything else
// (a comma, @, two dots) ends it.
const SEP = /[ \t]*[-./_][ \t]*|[ \t]+/
const RUN = /[A-Za-z0-9]+(?:(?:[ \t]*[-./_][ \t]*|[ \t]+)[A-Za-z0-9]+)*/g
const IN_ALPHABET = new RegExp('^[' + CODE_ALPHABET + ']+$')
const confusedIn = t => IN_ALPHABET.test(t.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1'))
// A group as a code could have it: the alphabet's own characters, or, once it
// holds a digit, O, I and L too (a 0 or 1 typed as a letter). Most words have
// an I, L, O or U, which a code never shows.
const codeGroup = t => IN_ALPHABET.test(t.toUpperCase()) || (/\d/.test(t) && confusedIn(t))
const sameCase = s => { const letters = s.replace(/[^A-Za-z]/g, ''); return letters === letters.toUpperCase() || letters === letters.toLowerCase() }

/**
 * Whether free text (a reason, a note, anything Pepper or a form passes as
 * words) holds a voucher code, whole or near (a character wrong, missing or
 * extra), anywhere in it. looksLikeCode() is for a field that holds one value;
 * this finds code-shaped runs inside a sentence, so "Extended by 30 days" or
 * "Lost in post 2026" pass and "It says PENC-GFRP-GMTN-VZNQ" doesn't. A
 * code-shaped run is:
 *   - the QR's MV1. text, anywhere;
 *   - one word of 14 or more letters and digits mixed, of the alphabet (O, I
 *     and L read as 0 and 1): a code, near, or run into other characters; or
 *     one word of 14 to 18 of the alphabet's letters alone (no I, L, O or U,
 *     which most words have);
 *   - 2 to 6 groups joined by spaces, dashes, dots, slashes or underscores,
 *     14 to 18 characters in all, every group but one a multiple of 4 long (a
 *     code of 16 in fours, a dash left out, one character missing or extra),
 *     all in one case, that is a valid code (normaliseCode(): O typed for 0, I
 *     or L for 1; in lower case with no digit, of the alphabet's letters
 *     only), or whose groups are each of the alphabet (codeGroup()) and are
 *     in capitals (as a code is shown), or in lower case 3 or more
 *     groups of 3 to 5 with one mixing letters and digits (as one is typed;
 *     "changes preserve" and "that went past 512" are words).
 * What it lets through, each well under 1 in 100 of the codes typed that way
 * (outstanding/vouchers.md): a near code typed in lower case in groups with no
 * group mixing letters and digits (about 1 in 300), or with a dash left out;
 * a code in mixed case.
 * Never a loyalty ML1. card or a phone number (digits only).
 */
export function codeInText(raw) {
  const s = String(raw ?? '')
  if (!s.trim()) return false
  if (/(?:^|[^A-Za-z0-9])MV1\./i.test(s)) return true
  for (const run of s.match(RUN) || []) {
    const groups = run.split(SEP)
    for (let i = 0; i < groups.length; i++) {
      let joined = ''
      for (let j = i; j < groups.length && j - i < 6; j++) {
        joined += groups[j]
        if (joined.length > 18 && j > i) break
        if (joined.length < 14 || !/[A-Za-z]/.test(joined)) continue
        const digit = /\d/.test(joined)
        if (j === i) {
          if (digit ? confusedIn(joined) : joined.length <= 18 && IN_ALPHABET.test(joined.toUpperCase())) return true
          continue
        }
        const span = groups.slice(i, j + 1)
        if (span.filter(g => g.length % 4).length > 1 || !sameCase(joined)) continue
        const capitals = joined === joined.toUpperCase()
        const ofAlphabet = span.every(codeGroup)
        // A whole code in fours, O typed for 0 or I for 1 in a group with no
        // other digit (four lower-case words with an I, L or O pass the check 1
        // time in 32, so in lower case with no digit only the alphabet's letters).
        if ((capitals || digit || ofAlphabet) && normaliseCode(joined)) return true
        if (!ofAlphabet) continue
        // Capitals, as a code is shown; in lower case, as one is typed in fours,
        // a group mixing letters and digits ("changes preserve" and "that went
        // past 512" are words).
        if (capitals) return true
        if (span.length >= 3 && span.every(g => g.length >= 3 && g.length <= 5) && span.some(g => /\d/.test(g) && /[a-z]/i.test(g))) return true
      }
    }
  }
  return false
}

/**
 * What the office's voucher search sends for what was typed or scanned (q
 * goes into an address, and addresses end up in logs): a code, whole or not
 * (looksLikeCode()), as its last 4 only; anything else as it was typed.
 *   { q, code: 'whole' | 'partial' | null }
 */
export function searchText(raw) {
  const s = String(raw ?? '').trim()
  const code = parseVoucherCode(s)
  if (code) return { q: codeHint(code), code: 'whole' }
  if (!looksLikeCode(s)) return { q: s, code: null }
  const tail = s.slice(s.toUpperCase().startsWith(CODE_PREFIX) ? CODE_PREFIX.length : 0).replace(/[\s-]+/g, '')
  return { q: tail.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').slice(-4), code: 'partial' }
}

// ── Voucher numbers ─────────────────────────────────────────────────────────

function luhnDigit(digits) {
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i])
    if (i % 2 === 0) { d *= 2; if (d > 9) d -= 9 }
    sum += d
  }
  return String((10 - (sum % 10)) % 10)
}

/** V + 7 digits of the tenant's sequence + a Luhn digit. */
export function voucherNo(seq) {
  const body = String(Math.max(1, Math.floor(Number(seq) || 1)) % 10_000_000).padStart(7, '0')
  return 'V' + body + luhnDigit(body)
}

/** The number as stored (V and 8 digits), or null. */
export function normaliseVoucherNo(v) {
  const s = String(v ?? '').toUpperCase().replace(/[\s-]/g, '')
  if (!/^V\d{8}$/.test(s)) return null
  return luhnDigit(s.slice(1, 8)) === s[8] ? s : null
}

export const validVoucherNo = v => normaliseVoucherNo(v) !== null

// ── Settings ────────────────────────────────────────────────────────────────

const text = (v, max, dflt = '') => (typeof v === 'string' ? v.trim().slice(0, max) : dflt)
const bool = (v, dflt) => (typeof v === 'boolean' ? v : dflt)
const int = (v, min, max, dflt) => {
  const n = Number(v)
  if (v === null || v === '' || !Number.isFinite(n)) return dflt
  return Math.min(max, Math.max(min, Math.round(n)))
}
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** A settings box's text as typed, trimmed: never cut (a box over its limit is refused in words, SETTINGS_MAX). */
const kept = (v, dflt = '') => (typeof v === 'string' ? v.trim() : dflt)

/**
 * The most each settings box takes, once trimmed. Over it, the save is
 * refused in words under the box (voucherSettingsProblems()), never cut
 * short (business names: the cleaner used to slice silently).
 */
export const SETTINGS_MAX = {
  terms_text: 2000, tender_label: 30, site_title: 80, site_intro: 500, from_name: 80, reply_to: 200,
  consent_text: VOUCHER_CONSENT_MAX,
}
const SETTINGS_WHAT = {
  terms_text: 'The terms', tender_label: 'The till\'s name for vouchers', site_title: 'The page title',
  site_intro: 'The line under it', from_name: 'The From name', reply_to: 'Replies go to',
  consent_text: 'The wording buyers agree to',
}

/**
 * voucher_settings.settings in its full shape:
 *   accounts         offer guest accounts (loyalty_programmes.accounts_open while vouchers are on)
 *   validity_months  a new design's validity (1 to 60, default 12)
 *   terms_text       the terms a design without its own shows
 *   tender_label     the till's name for the tracked tender (from T2)
 *   site             { title, intro }: the website's words (from W2)
 *   email            { from_name, reply_to } for voucher emails (from V5)
 *   send_hour        the hour a gift is sent on its send date, in the selling venue's time (D25)
 *   consent_text     What buyers agree to in the shop ('' = DEFAULT_VOUCHER_CONSENT in
 *                    shared/businessNames.js), with {brand} and {legal_name} filled in
 *                    by the names rule wherever buyers read it (business names)
 * Text is trimmed, never cut: voucherSettingsProblems() refuses a box over
 * its SETTINGS_MAX first.
 */
export function normaliseVoucherSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {}
  const site = s.site && typeof s.site === 'object' ? s.site : {}
  const email = s.email && typeof s.email === 'object' ? s.email : {}
  const replyTo = kept(email.reply_to).toLowerCase()
  return {
    accounts: bool(s.accounts, true),
    validity_months: int(s.validity_months, VALIDITY_MIN, VALIDITY_MAX, VALIDITY_DEFAULT),
    terms_text: kept(s.terms_text) || DEFAULT_VOUCHER_TERMS,
    tender_label: kept(s.tender_label) || 'Gift voucher',
    site: {
      title: kept(site.title) || 'Gift vouchers',
      intro: kept(site.intro),
    },
    email: {
      from_name: kept(email.from_name),
      reply_to: EMAIL.test(replyTo) ? replyTo : '',
    },
    send_hour: int(s.send_hour, 0, 23, 9),
    consent_text: kept(s.consent_text),
  }
}

/**
 * What stops settings being saved, in words, each with the box it belongs
 * to: [{ field, words }] ([] = fine). field: terms_text, tender_label,
 * site_title, site_intro, from_name, reply_to or consent_text. A reply
 * address that isn't an email (normaliseVoucherSettings() would store it
 * empty), a box over its SETTINGS_MAX, and in What buyers agree to a
 * misspelt name placeholder ("{brnad} isn't a name we can fill in: use
 * {brand} or {legal_name}", wordingProblems() of the names rule). The save
 * refuses them (422, code the first one's field) rather than blank or cut
 * them quietly, and the Settings tab shows each under its box.
 */
export function voucherSettingsProblems(raw) {
  const s = raw && typeof raw === 'object' ? raw : {}
  const site = s.site && typeof s.site === 'object' ? s.site : {}
  const email = s.email && typeof s.email === 'object' ? s.email : {}
  const boxes = {
    terms_text: s.terms_text, tender_label: s.tender_label, site_title: site.title, site_intro: site.intro,
    from_name: email.from_name, reply_to: email.reply_to,
  }
  const problems = []
  for (const [field, v] of Object.entries(boxes)) {
    const long = lengthProblem(typeof v === 'string' ? v : '', SETTINGS_MAX[field], SETTINGS_WHAT[field])
    if (long) problems.push({ field, words: long })
  }
  const replyTo = kept(email.reply_to).toLowerCase()
  if (replyTo && !EMAIL.test(replyTo)) problems.push({ field: 'reply_to', words: 'Replies go to isn\'t an email address: check it, or leave it empty' })
  for (const words of wordingProblems(typeof s.consent_text === 'string' ? s.consent_text : '', {
    keys: WORDING_KEYS, max: VOUCHER_CONSENT_MAX, what: SETTINGS_WHAT.consent_text,
  })) problems.push({ field: 'consent_text', words })
  return problems
}

// ── A design's product ──────────────────────────────────────────────────────

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const idList = (list, max) => [...new Set((Array.isArray(list) ? list : []).filter(v => typeof v === 'string' && UUID.test(v)))].slice(0, max)
const pence = v => (Number.isInteger(v) ? v : null)

/**
 * voucher_designs.product in its full shape (kind 'money' | 'item'):
 *   amounts          prices in pence, in the order buyers see them (up to 8).
 *                    An item voucher has one: its price.
 *   open             { min, max } (money only): the buyer types an amount, or null
 *   item             { label, item_ids, section_ids, qty, order_type_ids, vat_rate } (item only):
 *                    what it buys, the dishes it covers (a section covers dishes
 *                    added to it later), how many units, the order types it is
 *                    spent on ([] = any), and the VAT rate voucherSvc.itemVat()
 *                    worked out when the design was saved (never typed)
 *   validity_months  1 to 60
 *   venue_ids        where it is spent: null = every venue
 *   sell             { web, till, office }
 *   spend            { till, kiosk, online }; an item voucher: the till only
 *   description, terms ('' = the settings' terms_text)
 */
export function normaliseProduct(raw, kind, { validity = VALIDITY_DEFAULT } = {}) {
  const p = raw && typeof raw === 'object' ? raw : {}
  const isItem = kind === 'item'
  const amounts = []
  for (const a of Array.isArray(p.amounts) ? p.amounts : []) {
    const v = pence(a)
    if (v != null && !amounts.includes(v)) amounts.push(v)
  }
  const open = !isItem && p.open && typeof p.open === 'object' && pence(p.open.min) != null && pence(p.open.max) != null
    ? { min: p.open.min, max: p.open.max } : null
  const it = p.item && typeof p.item === 'object' ? p.item : {}
  const rate = Number(it.vat_rate)
  const item = isItem ? {
    label: text(it.label, 80),
    item_ids: idList(it.item_ids, MAX_COVER),
    section_ids: idList(it.section_ids, MAX_COVER),
    qty: int(it.qty, 1, MAX_ITEM_QTY, 1),
    order_type_ids: idList(it.order_type_ids, 50),
    vat_rate: it.vat_rate != null && Number.isFinite(rate) && rate >= 0 && rate <= 100 ? rate : null,
  } : null
  const sell = p.sell && typeof p.sell === 'object' ? p.sell : {}
  const spend = p.spend && typeof p.spend === 'object' ? p.spend : {}
  return {
    amounts: amounts.slice(0, MAX_AMOUNTS),
    open,
    item,
    validity_months: int(p.validity_months, VALIDITY_MIN, VALIDITY_MAX, int(validity, VALIDITY_MIN, VALIDITY_MAX, VALIDITY_DEFAULT)),
    venue_ids: Array.isArray(p.venue_ids) ? idList(p.venue_ids, MAX_VENUES) : null,
    sell: { web: bool(sell.web, true), till: bool(sell.till, true), office: bool(sell.office, true) },
    spend: isItem
      ? { till: bool(spend.till, true), kiosk: false, online: false }
      : { till: bool(spend.till, true), kiosk: bool(spend.kiosk, true), online: bool(spend.online, true) },
    description: text(p.description, 500),
    terms: text(p.terms, 2000),
  }
}

/**
 * The words for an item design whose dishes don't pay one VAT rate wherever
 * it can be spent, or null. vat: what voucherSvc.itemVat() found,
 * { rates: [{ rate, examples: ['Pad Thai, Take out at Ware', ...] }] }.
 */
export function itemVatText(vat) {
  const rates = vat?.rates || []
  if (rates.length < 2) return null
  const parts = rates.map(r => r.rate + '% (' + (r.examples || []).slice(0, 3).join('; ') + ')')
  return 'Its dishes don\'t pay one VAT rate everywhere it can be spent: ' + parts.join(' and ')
    + '. Limit its order types (for example to Eat in), its venues or its dishes until they pay one rate.'
}

/**
 * What stops a product being saved, in words ([] = fine). Values that are
 * wrong are refused always; what a design needs before it goes on sale
 * (an amount, the dishes, where it is sold, a known VAT rate) only when
 * status is 'on_sale'. vat: voucherSvc.itemVat()'s finding for an item
 * design; more than one rate is refused even for a draft.
 */
export function productProblems(product, kind, { status = 'draft', vat = null } = {}) {
  const p = product
  const out = []
  const onSale = status === 'on_sale'
  const inRange = v => v >= MIN_PENCE && v <= MAX_PENCE
  if (p.amounts.some(a => !inRange(a)) || (p.open && (!inRange(p.open.min) || !inRange(p.open.max)))) {
    out.push('Amounts are from ' + poundsWhole(MIN_PENCE) + ' to ' + poundsWhole(MAX_PENCE))
  }
  if (p.open && p.open.min >= p.open.max) out.push('The lowest amount must be below the highest')
  if (kind === 'item') {
    if (p.amounts.length > 1) out.push('An item voucher has one price')
    else if (onSale && !p.amounts.length) out.push('Give the voucher its price')
    if (onSale && !p.item.label) out.push('Say what it buys, for example Afternoon tea for two')
    if (onSale && !p.item.item_ids.length && !p.item.section_ids.length) out.push('Pick the dishes it covers')
    if (!p.spend.till) out.push('An item voucher is spent at the till: switch the till on')
    const many = itemVatText(vat)
    if (many) out.push(many)
    else if (onSale && p.item.vat_rate == null) {
      out.push('The VAT of its dishes isn\'t known yet: none of them is on a live till menu where it can be spent')
    }
  } else {
    if (onSale && !p.amounts.length && !p.open) out.push('Add an amount, or let buyers type one')
    if (!SPEND_CHANNELS.some(c => p.spend[c])) out.push('Pick where it can be spent')
  }
  if (Array.isArray(p.venue_ids) && !p.venue_ids.length) out.push('Pick at least one venue, or Every venue')
  if (onSale && !SELL_CHANNELS.some(c => p.sell[c])) out.push('Pick where it is sold')
  return out
}

// ── The rules a voucher keeps ───────────────────────────────────────────────

/**
 * The design's rules at the moment a voucher is issued (vouchers.rules).
 * Later edits to the design never change a voucher sold before them.
 *   { kind, name, venue_ids, spend, item, vat { kind mpv | spv, rate }, validity_months, terms, currency }
 * Money vouchers are multi-purpose (MPV: no VAT at sale, the dishes they pay
 * for carry theirs); item vouchers single-purpose (SPV: VAT at sale, at the
 * design's worked-out rate). An accountant must confirm (docs/VOUCHERS.md D2).
 */
export function rulesAtIssue(design, settings = {}, venue = null) {
  const p = normaliseProduct(design.product, design.kind)
  const s = normaliseVoucherSettings(settings)
  const isItem = design.kind === 'item'
  return {
    kind: design.kind,
    name: String(design.name || ''),
    venue_ids: p.venue_ids ? [...p.venue_ids] : null,
    spend: { ...p.spend },
    item: isItem ? { ...p.item, item_ids: [...p.item.item_ids], section_ids: [...p.item.section_ids], order_type_ids: [...p.item.order_type_ids] } : null,
    vat: isItem ? { kind: 'spv', rate: p.item.vat_rate } : { kind: 'mpv', rate: null },
    validity_months: p.validity_months,
    terms: p.terms || s.terms_text,
    currency: String(venue?.currency || 'GBP').trim().toUpperCase() || 'GBP',
  }
}

const toDate = v => (v instanceof Date ? new Date(v.getTime()) : new Date(v))
const pad2 = n => String(n).padStart(2, '0')

/**
 * n calendar months on, at the same local time, on the calendar of the time
 * zone tz (the selling venue's): the 31st becomes the month's last day. A
 * voucher sold at 00:30 on 1 May in London (still 30 Apr in UTC) runs to
 * 1 Aug for 3 months, not 31 Jul. A local time the clocks skip is the one
 * just after. An unknown zone counts in UTC.
 */
export function addMonths(at, n, tz = 'Europe/London') {
  const d = toDate(at)
  let local
  try { local = localDateTime(d, tz) } catch { local = null }
  if (!local) return addMonths(d, n, 'UTC')
  const [y, m, day] = local.date.split('-').map(Number)
  const first = new Date(Date.UTC(y, m - 1 + n, 1))
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate()
  const date = first.getUTCFullYear() + '-' + pad2(first.getUTCMonth() + 1) + '-' + pad2(Math.min(day, last))
  // localDateTime() and zonedInstant() work in minutes: keep the seconds.
  const within = ((d.getTime() % 60_000) + 60_000) % 60_000
  return new Date(zonedInstant(date, local.time, tz).getTime() + within)
}

/**
 * When a voucher expires: its validity from the later of when it was
 * activated and when it is delivered (a gift sent later), so a gift never
 * arrives at the end of its life (D1), in calendar months of the selling
 * venue's time zone (tz, as spendProblem() words the date in). It runs to
 * the end of that day there (dayEnd()), the day the office shows and prints
 * as the last it can be spent, as an extended voucher does: never from the
 * time of day it was sold (V2 review fixes).
 */
export function expiryFor(rules, activatedAt, deliverAt = null, { tz = 'Europe/London' } = {}) {
  const a = toDate(activatedAt)
  const d = deliverAt ? toDate(deliverAt) : null
  const last = addMonths(d && d > a ? d : a, rules?.validity_months || VALIDITY_DEFAULT, tz)
  return dayEnd(localDay(last, tz), tz)
}

// ── The one validity rule ───────────────────────────────────────────────────

/** Whether a voucher's expiry has passed at `at`, whatever its status. */
const pastExpiry = (v, at) => !!v?.expires_at && toDate(v.expires_at) <= toDate(at)

/** The status, with 'expired' worked out from expires_at before the sweep writes it. */
export function voucherState(v, at = new Date()) {
  if (v?.status === 'active' && pastExpiry(v, at)) return 'expired'
  return v?.status || null
}

/**
 * Whether voucher `v` was ever sold: activated (activateVoucher(), the only
 * activation, stamps activated_at). One being sold (pending), a printed card
 * not sold yet (inactive) and one cancelled before its sale was paid never
 * were: none had value on it, none is anyone's (the look-up, the attach to a
 * guest account), none reads as spent (website steps' merge fixes).
 */
export const wasSold = v => !!v?.activated_at
/**
 * Cancelled before it was ever sold: a website purchase given up, a till's
 * sale taken off, a voucher the office cancelled while it waited for its
 * payment, a printed card cancelled with its batch. The office reads it as
 * "Never sold", and the Vouchers list leaves it out unless asked for
 * (searchVouchers()'s never_sold filter; Cancelled lists vouchers that were
 * sold).
 */
export const neverSold = v => !!v && !v.activated_at && v.status === 'cancelled'
/** The words for a voucher that was never sold (neverSold()): the list's filter and the value line. */
export const NEVER_SOLD_WORDS = 'Never sold'
/** The office's Vouchers list status filter: a status (voucherState()), or never_sold (neverSold()). */
export const LIST_STATUSES = [...STATUSES, 'never_sold']

/**
 * What can be spent now: the balance (pence) or, for an item voucher, the
 * uses, less the holds still reserved on it (judged by status, not their
 * clock: releasing late holds is the sweep's job), leaving out the hold
 * named in `except` (the event's own). 0 when the voucher can't be spent.
 */
export function available(v, holds = [], at = new Date(), { except = null } = {}) {
  if (voucherState(v, at) !== 'active') return 0
  const left = v.kind === 'item' ? Number(v.uses_left) || 0 : Number(v.balance_pence) || 0
  return Math.max(0, left - heldOn(v, holds, { except }))
}

/**
 * What the holds still reserved on a voucher hold, judged by status: pence
 * for a money voucher, uses for an item voucher, leaving out the hold named
 * in `except`. available() is what is left over them. Every hold's payment or
 * discount redeems through the service's addHistory(), which never goes
 * below 0, so what is left must always cover this: an office adjust that
 * would leave less frees the holds first (V6 review fixes).
 */
export function heldOn(v, holds = [], { except = null } = {}) {
  const live = (holds || []).filter(h => h && h.status === 'reserved' && h.id !== except && (!h.voucher_id || h.voucher_id === v?.id))
  return v?.kind === 'item'
    ? live.reduce((s, h) => s + (Number(h.uses) || 0), 0)
    : live.reduce((s, h) => s + (Number(h.amount_pence) || 0), 0)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
/** A day in words on the calendar of tz (the selling venue's): 31 Dec 2027. Also the card's expiry (shared/voucherLayout.js). */
export function dayText(at, tz = 'Europe/London') {
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric' })
      .formatToParts(toDate(at)).map(x => [x.type, x.value]))
    return Number(parts.day) + ' ' + MONTHS[Number(parts.month) - 1] + ' ' + parts.year
  } catch {
    const d = toDate(at)
    return d.getUTCDate() + ' ' + MONTHS[d.getUTCMonth()] + ' ' + d.getUTCFullYear()
  }
}

/**
 * Why a voucher can't be spent here, in words, or null. Checked in this
 * order: a card not sold yet, pending, frozen, used, expired, cancelled, the
 * currency, the channel (the design's spend; a printed card: the till only,
 * D24), the venue, an item voucher's till-only rule and order types, then
 * the amount against what is available (amount in pence for money; an item
 * voucher needs one use). holds are the voucher's holds; except the event's own.
 */
export function spendProblem(v, { channel = 'till', venue_id = null, currency = 'GBP', order_type_id = null, at = new Date(), amount = null, holds = [], except = null, tz = 'Europe/London' } = {}) {
  const state = voucherState(v, at)
  if (state === 'inactive') return 'This card hasn\'t been sold yet'
  if (state === 'pending') return 'This voucher isn\'t ready to use yet'
  if (state === 'frozen') return 'This voucher is on hold: ask the venue'
  if (state === 'used') return 'This voucher has been used'
  if (state === 'expired') return 'This voucher expired on ' + dayText(v.expires_at, tz)
  if (state === 'cancelled') return 'This voucher was cancelled'
  if (state !== 'active') return 'This voucher can\'t be used'
  const cur = String(v.currency || 'GBP').trim().toUpperCase()
  if (cur !== String(currency || 'GBP').trim().toUpperCase()) return 'This voucher is in ' + cur + ' and can\'t be spent here'
  const rules = v.rules || {}
  if (v.form === 'card' && channel !== 'till') return channel === 'kiosk' ? 'Use this card at the counter' : 'Printed cards can be used at the till only'
  if (v.kind === 'item' && channel !== 'till') return 'Item vouchers can be used at the till only'
  if (!rules.spend?.[channel]) return 'This voucher can\'t be used ' + (CHANNEL_PLACE[channel] || 'here')
  if (Array.isArray(rules.venue_ids) && !rules.venue_ids.includes(venue_id)) return 'This voucher can\'t be used at this venue'
  if (v.kind === 'item') {
    const types = rules.item?.order_type_ids || []
    if (types.length && !types.includes(order_type_id)) return 'This voucher can\'t be used for this order type'
    if (available(v, holds, at, { except }) < 1) return 'This voucher is being used on another order'
    return null
  }
  const left = available(v, holds, at, { except })
  if (left <= 0) return (Number(v.balance_pence) || 0) > 0 ? 'This voucher is being used on another order' : 'This voucher has been used'
  if (amount != null) {
    if (!(Number(amount) > 0)) return 'Take off more than ' + money(0)
    if (amount > left) return 'Only ' + money(left) + ' is left on this voucher'
  }
  return null
}

/**
 * Whether an item voucher covers this line of a till check: one of its
 * dishes, or a dish of one of its sections (rules.item). With
 * voucherLineProblem(), what the till's picker offers (GiftVoucherPay) and
 * what itemCoverProblem() allows.
 */
export function itemCovers(rules, line) {
  const item = rules?.item
  if (!item || !line) return false
  return !!((line.item_id && (item.item_ids || []).includes(line.item_id))
    || (line.section_id && (item.section_ids || []).includes(line.section_id)))
}

/**
 * Why an item voucher's discount can't go on this line of a till check, in
 * words, or null (D10, D22): the dish is on the check and not voided, no comp
 * is on it or on the whole check, no other line discount is on it, and it
 * wasn't typed in at another price. The one rule for the till's picker
 * (GiftVoucherPay), the hold (itemCoverProblem()) and the check rule
 * (shared/pos/checks.js applyEvent()'s discount.applied), so none of the
 * three lets a dish through that another refuses.
 */
export function voucherLineProblem(check, line) {
  if (!line) return 'That dish isn\'t on the check'
  if (line.status === 'voided' || line.voided) return 'That dish was voided'
  const discounts = check?.discounts || []
  if (discounts.some(d => d.comp && (d.scope !== 'line' || (d.line_ids || []).includes(line.id)))) return 'That dish is comped: take the comp off first'
  if (discounts.some(d => d.scope === 'line' && (d.line_ids || []).includes(line.id))) return 'That dish has a discount on it: take it off before the gift voucher'
  if (line.price_override) return 'That dish has a typed price: ring it up at the menu price'
  return null
}

/**
 * Whether an item voucher may take `value` (pence) off these lines of a till
 * check: each line once, covered dishes (itemCovers()) that may take it
 * (voucherLineProblem(): not voided, comped, under another discount or typed
 * in at another price), at most rules.item.qty units (as many lines as units
 * at most), and at most those units' own dish price (options and upgrades
 * are paid extra, D22): the dearest units when more are picked. Words, or
 * null.
 */
export function itemCoverProblem(rules, check, lineIds, value) {
  const item = rules?.item
  if (!item) return 'This isn\'t an item voucher'
  const ids = Array.isArray(lineIds) ? lineIds : []
  if (!ids.length) return 'Pick the dishes the voucher is for'
  // Each line once: a line counted again would let it pay for more units
  // than the line has (and the discount would be spread over it twice).
  if (new Set(ids).size !== ids.length) return 'Pick each dish once'
  if (!(Number(value) > 0)) return 'Take off more than ' + money(0)
  if (ids.length > item.qty) return 'This voucher covers ' + item.qty + ' dish' + (item.qty === 1 ? '' : 'es') + ' at most'
  const lines = check?.lines || []
  const discounts = check?.discounts || []
  const units = []
  for (const id of ids) {
    const l = lines.find(x => x.id === id)
    if (!l) return 'That dish isn\'t on the check'
    if (l.status === 'voided' || l.voided) return 'That dish was voided'
    if (!itemCovers(rules, l)) return 'This voucher doesn\'t cover the dish you picked'
    const why = voucherLineProblem({ discounts }, l)
    if (why) return why
    for (let i = 0; i < (Number(l.qty) || 1); i++) units.push(Number(l.unit_price) || 0)
  }
  const most = dearestUnits(units, item.qty)
  if (value > most) return 'The voucher takes off at most ' + money(most) + ' here'
  return null
}

const dearestUnits = (units, qty) => [...units].sort((a, b) => b - a).slice(0, qty).reduce((s, x) => s + x, 0)

/**
 * What an item voucher takes off these lines of a till check: the dish price
 * of the dearest rules.item.qty units among them (options and upgrades paid
 * extra, D22), the most itemCoverProblem() allows. 0 when no line is found.
 * The till sends this as the hold's amount and the discount's value (T2).
 */
export function itemCoverValue(rules, check, lineIds) {
  const qty = Number(rules?.item?.qty) || 1
  const lines = check?.lines || []
  const units = []
  for (const id of Array.isArray(lineIds) ? lineIds : []) {
    const l = lines.find(x => x.id === id)
    if (l) for (let i = 0; i < (Number(l.qty) || 1); i++) units.push(Number(l.unit_price) || 0)
  }
  return dearestUnits(units, qty)
}

// ── Words ───────────────────────────────────────────────────────────────────

/** "Gift voucher ...8RWC, £12.50 left" or "Gift voucher ...8RWC: Afternoon tea for two". */
export function voucherText(v) {
  const which = v?.code_hint ? '...' + v.code_hint : (v?.voucher_no || '')
  if (v?.kind === 'item') {
    const what = v.rules?.item?.label || v.rules?.name || 'item voucher'
    return 'Gift voucher ' + which + ': ' + what + (Number(v.uses_left) > 0 ? '' : ' (used)')
  }
  return 'Gift voucher ' + which + ', ' + money(v?.balance_pence) + ' left'
}

// ── The voucher record in the office (gift vouchers step V2) ────────────────

/** History kinds that move value (the balance is the sum of their amounts); the rest are notes. */
export const VALUE_KINDS = ['issue', 'redeem', 'credit', 'expire', 'reinstate', 'adjust', 'cancel']
export const NOTE_KINDS = ['extend', 'resend', 'reissue', 'recipient', 'printed', 'viewed', 'shortfall', 'frozen', 'unfrozen', 'forgotten']
export const HISTORY_WORDS = {
  issue: 'Sold', redeem: 'Spent', credit: 'Given back', expire: 'Expired', reinstate: 'Put back', adjust: 'Adjusted',
  cancel: 'Cancelled', extend: 'Expiry extended', resend: 'Email sent again', reissue: 'New code', recipient: 'Recipient changed',
  printed: 'Printed', viewed: 'Opened', shortfall: 'Couldn\'t be taken', frozen: 'Put on hold', unfrozen: 'Taken off hold',
  forgotten: 'Details cleared',
}

/** An office issue, paid outside Macaroonie (D20): how it was paid. */
export const PAID_BY = ['bank_transfer', 'invoice', 'card_terminal', 'cash', 'other']
export const PAID_BY_WORDS = { bank_transfer: 'Bank transfer', invoice: 'Invoice', card_terminal: 'Card terminal', cash: 'Cash at the office', other: 'Other' }
export const MAX_ISSUE = 50
export const REASON_MAX = 300
/** The typed words for the office's cancel and forget (design rule 6). */
export const CANCEL_WORD = 'CANCEL'
export const FORGET_WORD = 'FORGET'
/** The two people on a voucher: whose details a forget clears (D21). */
export const FORGET_ROLES = ['buyer', 'recipient']
// print (step V4): one voucher on A4 or A6, with its code (Manage, recorded in its history).
export const ACTIONS = ['extend', 'recipient', 'reissue', 'adjust', 'cancel', 'freeze', 'unfreeze', 'forget', 'print', 'resend']

/** A list in words: "a", "a or b", "a, b or c". */
const orList = parts => (parts.length > 1 ? parts.slice(0, -1).join(', ') + ' or ' + parts.at(-1) : parts[0] || '')

/**
 * Why a sale of this design for this amount (pence) can't be made, or null:
 * a money voucher takes one of its amounts or one in its open range; an
 * item voucher sells at its price. Money in the words the shop and the
 * office show it (moneyShort(): "Pick £25, £50 or an amount from £10 to
 * £200"; website steps' merge fixes: it said £25.00 beside the shop's £25
 * chips).
 */
export function saleAmountProblem(product, kind, amount) {
  const p = product || {}
  const amounts = Array.isArray(p.amounts) ? p.amounts : []
  if (kind === 'item') return amounts.length && amount === amounts[0] ? null : 'An item voucher sells at its price, ' + moneyShort(amounts[0])
  if (!Number.isInteger(amount) || amount <= 0) return 'Pick an amount'
  if (amounts.includes(amount)) return null
  if (p.open && amount >= p.open.min && amount <= p.open.max) return null
  const choices = amounts.map(a => moneyShort(a))
  if (p.open) choices.push('an amount from ' + moneyShort(p.open.min) + ' to ' + moneyShort(p.open.max))
  return choices.length ? 'Pick ' + orList(choices) : 'This design has no amounts yet'
}

const NOT_YET = 'This voucher isn\'t active yet'
const CARD_NOT_SOLD = 'This card hasn\'t been sold yet: its batch\'s print files print it'

/**
 * Why an office action can't be done to this voucher now, in words, or
 * null. One rule for the API's refusal (409) and the office's buttons.
 *   extend     active, frozen or expired (extending an expired one puts its lapsed value back);
 *              used only once past its expiry, so a correction can be added after (adjustProblem())
 *   recipient  anything not cancelled
 *   reissue    a new code: active, frozen or expired
 *   adjust     active, frozen, used or expired (adjustProblem() says which amounts)
 *   cancel     anything not cancelled
 *   freeze     active and not past its expiry; unfreeze: frozen
 *   forget     always (clearing a person's details is never refused)
 *   print      (V4) anything sold and not cancelled: never a printed card not
 *              sold yet (its batch's files print it, for an owner or admin),
 *              so Manage alone can't print a batch's codes one card at a time
 *   resend     (Use, step V5) active and not past its expiry, and not a gift still waiting
 *              for its send date (it goes then, with the code as it is then)
 */
export function actionProblem(v, action, at = new Date()) {
  const s = v?.status
  if (!ACTIONS.includes(action)) return 'Unknown action'
  if (action === 'forget') return null
  if (s === 'cancelled') return 'This voucher was cancelled'
  const notYet = s === 'pending' || s === 'inactive'
  if (action === 'print') return s === 'inactive' ? CARD_NOT_SOLD : notYet ? NOT_YET : null
  if (action === 'cancel' || action === 'recipient') return null
  if (action === 'resend') {
    if (notYet) return NOT_YET
    if (s === 'frozen') return 'This voucher is on hold'
    const now = voucherState(v, at)
    if (now === 'used') return 'This voucher has been used'
    if (now === 'expired') return 'This voucher has expired'
    if (v.deliver_at && !v.delivered_at && toDate(v.deliver_at) > toDate(at)) {
      const day = typeof v.deliver_on === 'string' ? v.deliver_on : v.deliver_on_text
      return 'It is emailed on ' + (day ? dayWords(day) : dayWords(v.deliver_at, v.time_zone || v.sold_venue_tz || 'Europe/London'))
        + ': it can be sent again after that'
    }
    return null
  }
  if (action === 'adjust') return notYet ? NOT_YET : null
  if (action === 'extend' || action === 'reissue') {
    if (notYet) return NOT_YET
    if (s === 'used') {
      if (action === 'extend' && pastExpiry(v, at)) return null
      return action === 'extend' ? 'This voucher has been used: nothing is left to extend' : 'This voucher has been used'
    }
    return null
  }
  if (action === 'unfreeze') return s === 'frozen' ? null : 'This voucher isn\'t on hold'
  // freeze
  if (s === 'frozen') return 'This voucher is on hold already'
  const state = voucherState(v, at)
  if (state === 'active') return null
  if (state === 'used') return 'This voucher has been used'
  if (state === 'expired') return 'This voucher has expired'
  return NOT_YET
}

/**
 * What expiry took off a voucher and hasn't been put back since, from its
 * history oldest first (rows { kind, amount_pence, uses }): every expire
 * row's value less the reinstate rows, kept as a running tally (never below
 * 0). { amount (pence), uses }, both 0 when it never expired. Extend puts
 * this back (all of it, so the tally starts again at 0 for a later expiry);
 * an adjust on an expired voucher takes a spend found later out of it first.
 * Every expire row counts, not only the latest (T1/O1 review fixes): value
 * given back to an expired voucher (a till or online refund, creditVoucher())
 * is credited and expired again at once, and that second, small expiry must
 * not hide the balance that lapsed first.
 */
export function lapsedValue(history) {
  let amount = 0
  let uses = 0
  for (const h of history || []) {
    if (h.kind === 'expire') { amount -= Number(h.amount_pence) || 0; uses -= Number(h.uses) || 0 }
    else if (h.kind === 'reinstate') {
      amount = Math.max(0, amount - (Number(h.amount_pence) || 0))
      uses = Math.max(0, uses - (Number(h.uses) || 0))
    }
  }
  return { amount: Math.max(0, amount), uses: Math.max(0, uses) }
}

/**
 * What an adjust of `amount` (signed pence) does to this voucher: a minus
 * larger than what is left takes what is left and records the rest as lost
 * (history shortfall), so an offline spend found later is still recorded.
 * On a voucher the sweep expired (status expired), a minus comes out of what
 * expired first (lapsed: lapsedValue() of its history), put back for it as
 * history reinstate: a spend taken before it lapsed (or by a till that
 * didn't know) was the guest's value, so it is never counted as lost as well
 * as expired, and a later extend never gives it back (V2 review fixes). An
 * item voucher is used whole: its use goes with its value.
 *   { amount (what moves, signed), lost (pence), after (the balance), uses (signed),
 *     back (pence put back from what expired first), back_uses }
 */
export function adjustSplit(v, amount, { lapsed = null } = {}) {
  const bal = Number(v?.balance_pence) || 0
  const a = Math.round(Number(amount) || 0)
  if (a >= 0) return { amount: a, lost: 0, after: bal + a, uses: 0, back: 0, back_uses: 0 }
  let back = 0
  let backUses = 0
  if (v?.status === 'expired' && lapsed) {
    if (v.kind === 'item') {
      if ((Number(lapsed.uses) || 0) > 0) { back = Number(lapsed.amount) || 0; backUses = Number(lapsed.uses) || 0 }
    } else back = Math.max(0, Math.min(-a - bal, Number(lapsed.amount) || 0))
  }
  const have = bal + back
  const take = Math.min(-a, have)
  const uses = v?.kind === 'item' && take > 0 ? -((Number(v.uses_left) || 0) + backUses) : 0
  return { amount: take ? -take : 0, lost: -a - take, after: have - take, uses, back, back_uses: backUses }
}

/**
 * Why this adjust can't be made, or null: the action's own rule, then the
 * amount (whole pence, not 0; an item voucher only as its whole value taken
 * off; nothing added to a voucher past its expiry, whatever its status,
 * which is extended first; at most MAX_PENCE on a voucher).
 */
export function adjustProblem(v, amount, { at = new Date() } = {}) {
  const why = actionProblem(v, 'adjust', at)
  if (why) return why
  if (!Number.isInteger(amount) || amount === 0) return 'Say how much to add or take off'
  if (v.kind === 'item') {
    if (amount > 0) return 'An item voucher is used whole: nothing can be added to it'
    if (amount !== -(Number(v.face_value_pence) || 0)) return 'An item voucher is used whole: take off its whole value, ' + money(v.face_value_pence)
    return null
  }
  if (amount > 0) {
    // Value on a voucher past its expiry can't be spent (a used or frozen one
    // too, which voucherState() leaves as it is): extend it first.
    if (voucherState(v, at) === 'expired' || pastExpiry(v, at)) return 'This voucher has expired: extend it first'
    if ((Number(v.balance_pence) || 0) + amount > MAX_PENCE) return 'A voucher holds ' + poundsWhole(MAX_PENCE) + ' at most'
  }
  return null
}

/** The day (YYYY-MM-DD) an instant falls on in a time zone (UTC when the zone is unknown). */
export function localDay(at, tz = 'Europe/London') {
  try { return localDateTime(toDate(at), tz).date } catch { return toDate(at).toISOString().slice(0, 10) }
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/
/** Whether a value is a real calendar day written YYYY-MM-DD. */
const realDay = d => typeof d === 'string' && DAY_RE.test(d)
  && !Number.isNaN(Date.parse(d + 'T12:00:00Z'))
  && new Date(d + 'T12:00:00Z').toISOString().slice(0, 10) === d
const nextDay = d => new Date(Date.parse(d + 'T12:00:00Z') + 86_400_000).toISOString().slice(0, 10)
const zoned = (date, tz) => {
  try { return zonedInstant(date, '00:00', tz) } catch { return new Date(date + 'T00:00:00Z') }
}

/** The last second of a local day: what an extended voucher's expires_at is set to. */
export function dayEnd(date, tz = 'Europe/London') {
  return new Date(zoned(nextDay(date), tz).getTime() - 1000)
}

/** The local calendar month an instant is in, as instants: { from, to } (to is the next month's start). */
export function monthWindow(at = new Date(), tz = 'Europe/London') {
  const [y, m] = localDay(at, tz).split('-').map(Number)
  const first = (yy, mm) => yy + '-' + pad2(mm) + '-01'
  return { from: zoned(first(y, m), tz), to: zoned(m === 12 ? first(y + 1, 1) : first(y, m + 1), tz) }
}

/** "30 Nov 2027": a day (YYYY-MM-DD) or an instant in tz, in words. */
export function dayWords(v, tz = 'Europe/London') {
  if (typeof v === 'string' && DAY_RE.test(v)) return dayText(v + 'T12:00:00Z', 'UTC')
  return dayText(v, tz)
}

/**
 * Why a voucher can't be extended to `expiresOn` (YYYY-MM-DD, the last day
 * it can be spent, in the time zone tz), or null: the action's own rule, a
 * real date, after today, after the day it expires now, and within
 * VALIDITY_MAX months of today.
 */
export function extendProblem(v, expiresOn, { at = new Date(), tz = 'Europe/London' } = {}) {
  const why = actionProblem(v, 'extend', at)
  if (why) return why
  if (!realDay(expiresOn)) return 'Pick the new expiry date'
  if (expiresOn <= localDay(at, tz)) return 'Pick a date after today'
  if (v.expires_at && expiresOn <= localDay(v.expires_at, tz)) {
    return 'It lasts until ' + dayWords(v.expires_at, tz) + ' now: pick a later date'
  }
  if (expiresOn > localDay(addMonths(at, VALIDITY_MAX, tz), tz)) return 'Pick a date within ' + (VALIDITY_MAX / 12) + ' years of today'
  return null
}

// ── Printed card batches and print files (gift vouchers step V4) ────────────

/** How many cards one batch makes, and how many go in one print file (a PDF part, inside pdfBrowser's 30 s and 12 MB). */
export const BATCH_MAX = 1000
export const BATCH_PART = 100
export const BATCH_STATUS_WORDS = { made: 'Made', cancelled: 'Cancelled' }
/** One voucher printed at home or at the venue: the paper. */
export const PRINT_PAPERS = ['a4', 'a6']
export const PAPER_WORDS = { a4: 'A4', a6: 'A6' }
/**
 * A batch's files: the print shop's PDF (one face a page at trim plus 3 mm
 * bleed), A4 sheets of cards with crop marks for a venue's own printer, and
 * a CSV of number, code, QR text and value for a print house's own run.
 */
export const BATCH_FORMATS = ['pdf', 'sheet', 'csv']
export const BATCH_FORMAT_WORDS = { pdf: 'Print-shop PDF', sheet: 'A4 sheets', csv: 'CSV of the codes' }

/** How many files a batch's PDFs come in: BATCH_PART cards each. */
export const batchParts = count => Math.max(1, Math.ceil((Number(count) || 0) / BATCH_PART))

/**
 * The cards part `part` (from 1) of a batch of `count` holds, by their place
 * in the batch's number order (from 1, both ends in): { from, to }, or null
 * for a part it hasn't got.
 */
export function partCards(count, part) {
  const n = Number(count) || 0
  const p = Number(part)
  if (!Number.isInteger(p) || p < 1 || p > batchParts(n) || n < 1) return null
  return { from: (p - 1) * BATCH_PART + 1, to: Math.min(n, p * BATCH_PART) }
}

/**
 * Why printed cards of this design can't be made, with the fixed value
 * value_pence (or null: the value is set at the sale, within the design's
 * amounts), in words, or null. design: { kind, status, product } as the
 * office reads it. A printed card is sold and spent at the till only (D24),
 * so the design isn't retired, is sold at the till and is spent there. A
 * draft design may have cards made ahead of going on sale. An item card
 * shows what it buys and sells at the design's price: it has no value of its
 * own. A money card's fixed value is one the design sells for
 * (saleAmountProblem()); set at the sale, the design needs an amount the
 * till can offer.
 */
export function batchProblem(design, { value_pence = null } = {}) {
  if (!design) return 'Pick a design'
  if (design.status === 'retired') return 'This design is retired: put it back on sale, or pick another'
  const p = normaliseProduct(design.product, design.kind)
  if (!p.sell.till) return 'Printed cards are sold at the till: tick Till under where this design is sold'
  if (!p.spend.till) return 'Printed cards are spent at the till: tick Till under where this design can be spent'
  if (design.kind === 'item') return value_pence == null ? null : 'An item voucher\'s cards show what they buy: they have no value of their own'
  if (value_pence == null) return p.amounts.length || p.open ? null : 'Add an amount to the design first, or let buyers type one'
  return saleAmountProblem(p, 'money', value_pence)
}

// ── Emails and the guest's page (gift vouchers step V5) ─────────────────────

/**
 * The voucher emails (voucher_emails.kind): the buyer's copy, the voucher
 * delivered to its holder, and the voucher sent again (Use, or a new code).
 */
export const EMAIL_KINDS = ['buyer', 'recipient', 'resend']
export const EMAIL_KIND_WORDS = { buyer: 'The buyer\'s copy', recipient: 'The voucher', resend: 'Sent again' }
/** Use sends a voucher again to the address on file at most this many times in 24 hours (docs/VOUCHERS.md 10). */
export const RESENDS_A_DAY = 5
/** How far ahead a gift's send date can be (D8). */
export const SEND_AHEAD_MONTHS = 12

/**
 * Whose email a voucher goes to now, the holder on file: the recipient's,
 * else the buyer's (a voucher for themselves, or a gift they hand over
 * themselves), else null. Works on a row (the hashes) and on the office's
 * view (the hints). A gift that has gone to its recipient (sent_to_recipient:
 * an email carrying the code was sent to a recipient's address, which
 * loadVoucher() and voucherView() read from voucher_emails) is theirs for
 * good: with the recipient's email cleared since (forgotten, or taken off)
 * it goes to nobody, never to the buyer, so the buyer can't take the gift
 * over (D15, D21; V5 review fixes).
 */
export function holderRole(v) {
  if (v?.recipient_email_hash || v?.recipient_email_hint) return 'recipient'
  if (v?.sent_to_recipient) return null
  if (v?.buyer_email_hash || v?.buyer_email_hint) return 'buyer'
  return null
}

/**
 * Whether an email to `role` carries the code. The holder's always does; the
 * buyer's copy of a gift emailed to someone else is a receipt with no code
 * (the number, the value, the recipient's first name and the send date, D15),
 * so a buyer can't take a gift over; a buyer who is the holder (no recipient
 * email) gets the voucher itself.
 */
export function emailShowsCode(v, role) {
  return role === 'recipient' || holderRole(v) === 'buyer'
}

/**
 * When a gift is sent: hour:00 on its send date (YYYY-MM-DD) in the selling
 * venue's time zone tz (D25), so a clock change that day is the zone's own
 * (09:00 BST is 08:00 UTC). An unknown zone counts in UTC.
 */
export function deliverAt(date, hour = 9, tz = 'Europe/London') {
  const h = pad2(Math.min(23, Math.max(0, Math.round(Number(hour) || 0))))
  try { return zonedInstant(date, h + ':00', tz) } catch { return new Date(date + 'T' + h + ':00:00Z') }
}

/**
 * Why a gift can't be sent on `date` (YYYY-MM-DD), or null: a real day from
 * today to SEND_AHEAD_MONTHS ahead, on the selling venue's calendar (tz).
 */
export function sendDateProblem(date, { at = new Date(), tz = 'Europe/London' } = {}) {
  if (!realDay(date)) return 'Pick the day to send it'
  if (date < localDay(at, tz)) return 'Pick today or a later day'
  if (date > localDay(addMonths(at, SEND_AHEAD_MONTHS, tz), tz)) return 'Pick a day within ' + SEND_AHEAD_MONTHS + ' months'
  return null
}

/** Why a gift that went to its recipient isn't sent again once their email is cleared (holderRole()). */
export const GIFT_SENT_WORDS = 'It went to its recipient, whose email isn\'t on file any more: change the recipient to send it again'

/** Why Use can't send this voucher again now, or null: its status (actionProblem()), then an address on file. */
export function resendProblem(v, at = new Date()) {
  return actionProblem(v, 'resend', at)
    || (holderRole(v) ? null : v?.sent_to_recipient ? GIFT_SENT_WORDS : 'There is no email address on file for this voucher')
}

/** What an email waiting for a voucher on hold says (voucher_emails.last_error) until it goes. */
export const EMAIL_HELD = 'Waiting: the voucher is on hold, and it goes once it is taken off hold'

/**
 * Where one of a voucher's emails (GET /api/vouchers/:id/emails) is up to:
 * { words, tone, held }. now: a Date; when(at): a moment in words, on the
 * reader's clock (the drawer's browser, the venue's for Pepper).
 */
export function emailStateWords(e, now, when) {
  // Held back while the voucher is on hold (the job's EMAIL_HELD): it goes once it is taken off hold.
  const held = e.state === 'due' && e.last_error === EMAIL_HELD
  const words = e.state === 'sent' ? 'Sent ' + when(e.sent_at)
    : e.state === 'failed' ? 'Not sent'
    : held ? 'Not sent yet'
    : e.tries > 0 ? 'Not sent yet: tries again ' + when(e.due_at)
    : new Date(e.due_at) > new Date(now.getTime() + 60_000) ? 'Goes ' + when(e.due_at) : 'Going now'
  return { words, tone: e.state === 'failed' ? 'late' : 'plain', held }
}

/**
 * Whether a queued voucher email can go now (the email job): null when it
 * can; { wait: words } while the voucher is on hold (frozen: an email then
 * would carry a code that can't be spent, a QR picture that doesn't load and
 * a page that says on hold, and a disputed sale freezes it, D27), so the job
 * holds it back without counting a try and it goes once the voucher is taken
 * off hold; { give_up: words } when it never will (cancelled, not sold yet,
 * used up or past its date before it went). The same statuses as Send again
 * (actionProblem(v, 'resend')), so the job and the office agree.
 */
export function emailProblem(v, at = new Date()) {
  if (!v) return { give_up: 'The voucher is gone' }
  if (v.status === 'cancelled') return { give_up: 'The voucher was cancelled' }
  if (v.status === 'pending' || v.status === 'inactive') return { give_up: 'The voucher isn\'t active' }
  const state = voucherState(v, at)
  if (state === 'frozen') return { wait: EMAIL_HELD }
  if (state === 'used') return { give_up: 'The voucher was used before the email went' }
  if (state === 'expired') return { give_up: 'The voucher expired before the email went' }
  return null
}

/**
 * Whom a new code is emailed to (reissueCode(), and the drawer's words for
 * it): the holder on file (holderRole()) while an email to them can still
 * go, or waits to (on hold), else null and the office is shown the code
 * once. An expired voucher's email would be given up (emailProblem()), so
 * its new code is shown, never reported as emailed (wave 3 merge fixes). A
 * voucher on hold past its date is the same: its email would wait for the
 * hold to come off and then be given up as expired.
 */
export function reissueRole(v, at = new Date()) {
  if (emailProblem(v, at)?.give_up) return null
  if (v?.status === 'frozen' && voucherState({ ...v, status: 'active' }, at) === 'expired') return null
  return holderRole(v)
}

/**
 * How the holder spends a voucher, in a sentence, from the rules it was sold
 * with: the till (a printed card and an item voucher there only, D7, D24),
 * a self-order kiosk, online ordering. '' when none.
 */
export function spendWords(v) {
  const spend = v?.rules?.spend || {}
  const ways = []
  if (spend.till || v?.form === 'card') ways.push('show the code or the QR code at the till')
  if (v?.form !== 'card' && v?.kind !== 'item') {
    if (spend.kiosk) ways.push('scan it at a self-order kiosk')
    if (spend.online) ways.push('type the code at checkout when you order online')
  }
  if (!ways.length) return ''
  const s = ways.length === 1 ? ways[0] : ways.slice(0, -1).join(', ') + ' or ' + ways[ways.length - 1]
  return s[0].toUpperCase() + s.slice(1) + '.'
}

/** A voucher's history as its holder reads it (the guest's page, from V5): value rows only, never staff notes. */
export const GUEST_HISTORY_WORDS = {
  issue: 'Bought', redeem: 'Spent', credit: 'Given back', expire: 'Expired', reinstate: 'Put back',
  adjust: 'Adjusted', cancel: 'Cancelled',
}

// ── Holds, issues and the sequencer's check (gift vouchers step V6) ─────────
//
// A till or kiosk reserves what it is about to put on a check (a hold on a
// voucher, or a voucher sale: an issue), then sends the event that names it.
// The sequencer (shared/pos/sequencer.js, from step T1) finds the
// reservation with voucherNeed() and judges it with voucherProblem(): by its
// ids, amounts and status only, never by the clock and never by
// spendProblem(). Whether the voucher could be spent was checked when the
// hold was reserved, under the voucher's row lock; releasing late
// reservations is the minute job's, so a till that comes back online after
// its hold's time but before the job ran is still accepted (D28).

/** The till's tender for a gift voucher payment (T1 adds it to the tenders). */
export const GIFT_TENDER = 'gift_voucher'
export const HOLD_STATUSES = ['reserved', 'used', 'released']
export const ISSUE_STATUSES = ['reserved', 'on_check', 'done', 'released']

/**
 * What a check event needs from the voucher side, or null:
 *   { kind: 'hold', id, payment, check }   payment.added with tender gift_voucher (its voucher_hold_id)
 *   { kind: 'hold', id, discount, check }  discount.applied with voucher_hold_id (an item voucher)
 *   { kind: 'issue', id, voucher, check }  voucher.added (its voucher.id is the issue's id)
 *   { kind: 'sale_refund', voucher_ids, refund, check }  refund.added naming voucher_ids
 * checks: the checks before the event ({ [id]: check }), as the sequencer has them.
 * A gift voucher payment without a hold still needs one (id null: not found).
 */
export function voucherNeed(event, checks) {
  const p = event?.payload || {}
  const check = checks?.[event?.check_id] || null
  if (event?.type === 'payment.added' && p.payment?.tender === GIFT_TENDER) {
    return { kind: 'hold', id: p.payment.voucher_hold_id || null, payment: p.payment, check }
  }
  if (event?.type === 'discount.applied' && p.discount?.voucher_hold_id) {
    return { kind: 'hold', id: p.discount.voucher_hold_id, discount: p.discount, check }
  }
  if (event?.type === 'voucher.added' && p.voucher) {
    return { kind: 'issue', id: p.voucher.id || null, voucher: p.voucher, check }
  }
  if (event?.type === 'refund.added' && Array.isArray(p.refund?.voucher_ids) && p.refund.voucher_ids.length) {
    return { kind: 'sale_refund', voucher_ids: [...p.refund.voucher_ids], refund: p.refund, check }
  }
  return null
}

const sameIds = (a, b) => {
  const x = Array.isArray(a) ? a : []
  const y = Array.isArray(b) ? b : []
  if (x.length !== y.length || new Set(x).size !== x.length) return false
  const ys = new Set(y)
  return x.every(id => ys.has(id))
}
const rateOf = r => (r == null || r === '' ? null : Number(r))
const hintOf = v => (v?.code_hint ? '...' + v.code_hint : (v?.voucher_no || ''))

/**
 * What is wrong with the reservation for this event, in words, or null.
 * row is what voucherSvc.loadForEvent() found for the need (the loader
 * filters by the tenant): a voucher_holds row, a voucher_issues row (with
 * its voucher's design_id), or for a sale refund { vouchers: [{ id, status,
 * kind, face_value_pence, balance_pence, uses_left, sold_check_id,
 * code_hint, live_holds, refund_event_id }] }. Judged by ids, amounts and
 * status, never the clock: a hold past its expires_at that the minute job
 * hasn't released is still good, and an event sent again with the same id
 * finds its own reservation used (or on the check) by itself.
 */
export function voucherProblem(event, need, row) {
  if (!need) return null
  if (need.kind === 'sale_refund') return saleRefundProblem(event, need, row)
  const isHold = need.kind === 'hold'
  const what = isHold ? 'gift voucher' : 'voucher sale'
  if (!row) return isHold ? 'This gift voucher wasn\'t found: scan it again' : 'This voucher sale wasn\'t found: sell it again'
  if (row.venue_id && event.venue_id && row.venue_id !== event.venue_id) return 'This ' + what + ' was taken out at another venue'
  if (row.check_id !== event.check_id) return 'This ' + what + ' was taken out for another check'
  const usedBy = isHold ? row.used_event_id : row.event_id
  if (usedBy && usedBy !== event.id) return isHold ? 'This gift voucher has already been used' : 'This voucher is on the check already'
  const doneStatus = isHold ? 'used' : 'on_check'
  if (row.status !== 'reserved' && !(row.status === doneStatus && usedBy === event.id)) {
    if (row.status === 'released') return isHold ? 'This gift voucher was put back: scan it again' : 'This voucher sale was taken off: sell it again'
    return isHold ? 'This gift voucher can\'t be used now' : 'This voucher sale can\'t be put on the check now'
  }
  if (!isHold) {
    const v = need.voucher || {}
    if (v.design_id && row.design_id && v.design_id !== row.design_id) return 'The voucher sale is for another design'
    // The voucher it sells (the till keeps it for a sale refund, T1).
    if (v.voucher_id && row.voucher_id && v.voucher_id !== row.voucher_id) return 'The voucher doesn\'t match the sale that was taken out'
    if (v.kind !== row.kind || v.form !== row.form) return 'The voucher doesn\'t match the sale that was taken out'
    if (v.amount !== row.amount_pence) return 'The voucher sale is ' + money(row.amount_pence) + ', not ' + money(v.amount)
    if (rateOf(v.vat_rate) !== rateOf(row.vat_rate)) return 'The voucher\'s VAT doesn\'t match its sale'
    return null
  }
  if (need.payment) {
    const p = need.payment
    if (row.kind !== 'money') return 'This gift voucher is for a dish: take it off the dish, not as a payment'
    if (row.payment_id !== p.id) return 'This gift voucher was taken out for another payment'
    if (Number(p.tip) || 0) return 'A gift voucher takes no tip'
    if (p.amount !== row.amount_pence) return 'The gift voucher holds ' + money(row.amount_pence) + ', not ' + money(p.amount)
    return null
  }
  const d = need.discount || {}
  if (row.kind !== 'item') return 'This gift voucher is money: take it as a payment'
  if (d.comp || d.scope !== 'line' || d.type !== 'amount') return 'The discount doesn\'t match the gift voucher'
  if (!sameIds(d.line_ids, row.line_ids)) return 'The gift voucher was taken out for other dishes'
  if (d.value !== row.amount_pence) return 'The gift voucher takes off ' + money(row.amount_pence) + ', not ' + money(d.value)
  return null
}

/**
 * A sale refund (D9): each voucher named once, sold on this check, active
 * and unused (its whole value left), with nothing reserved on it, and the
 * refund the vouchers' face value. A voucher this same event cancelled
 * (refund_event_id) is its replay.
 */
function saleRefundProblem(event, need, row) {
  const ids = need.voucher_ids || []
  if (new Set(ids).size !== ids.length) return 'Name each voucher once'
  const list = row?.vouchers || []
  let face = 0
  for (const id of ids) {
    const v = list.find(x => x.id === id)
    if (!v) return 'A voucher on this refund wasn\'t found'
    const which = 'Voucher ' + hintOf(v)
    if (v.sold_check_id !== event.check_id) return which + ' wasn\'t sold on this check'
    face += Number(v.face_value_pence) || 0
    if (v.status === 'cancelled' && v.refund_event_id && v.refund_event_id === event.id) continue
    if (v.status === 'cancelled') return which + ' was cancelled already'
    if (v.status !== 'active') return which + ' isn\'t active, so it can\'t be refunded'
    const full = v.kind === 'item' ? Number(v.uses_left) >= 1 : v.balance_pence === v.face_value_pence
    if (!full) return which + ' has been spent from: it can\'t be refunded'
    if (Number(v.live_holds) > 0) return which + ' is being used on a check: take it off first'
  }
  if ((Number(need.refund?.amount) || 0) !== face) return 'The refund must be ' + money(face) + ', what the vouchers were sold for'
  return null
}

/**
 * Why this design can't be sold on `channel` at this venue at all, whatever
 * the form and amount, in words, or null: on sale, sold there, valid at this
 * venue. The first part of saleProblem(); the till's Sell sheet lists the
 * designs it passes (voucherSvc tillVoucherConfig()), so the sheet never
 * offers a design the sale then refuses.
 */
export function saleDesignProblem(design, { channel = 'till', venue_id = null } = {}) {
  if (!design) return 'Pick a design'
  if (design.status !== 'on_sale') return 'This design isn\'t on sale'
  const p = normaliseProduct(design.product, design.kind)
  if (!p.sell[channel]) return 'This design isn\'t sold ' + (CHANNEL_PLACE[channel] || 'here')
  if (venue_id && Array.isArray(p.venue_ids) && !p.venue_ids.includes(venue_id)) return 'This design can\'t be used at this venue, so it isn\'t sold here'
  return null
}

/**
 * Why this design can't be sold on `channel` (the till from V6; the website
 * from W1) at this venue, as this form, for this amount, in words, or null:
 * on sale, sold there, valid at this venue (the till's sheet lists the
 * designs that can be spent there, docs/VOUCHERS.md 6.1), a printed card
 * spent at the till (D24), and an amount it sells for (saleAmountProblem()).
 * card: the printed card being sold (its row), which keeps what its batch
 * made it (6.1; wave 3 merge fixes): its currency, which must be the venue's
 * (`currency`, D23), and a fixed value (face_value_pence above 0), checked
 * against the design when the batch was made (batchProblem()) and sold at
 * that value whatever amounts the design offers now; a card with no value
 * printed sells at an amount the design offers.
 */
export function saleProblem(design, { channel = 'till', venue_id = null, currency = null, form = 'digital', amount = null, card = null } = {}) {
  const no = saleDesignProblem(design, { channel, venue_id })
  if (no) return no
  const p = normaliseProduct(design.product, design.kind)
  if (form === 'card' && !p.spend.till) return 'Printed cards are spent at the till: tick Till under where this design can be spent'
  if (card) {
    const cur = String(card.currency || 'GBP').trim().toUpperCase()
    if (currency != null && cur !== String(currency).trim().toUpperCase()) return 'This card is in ' + cur + ' and can\'t be sold here'
    const fixed = design.kind !== 'item' && Number(card.face_value_pence) > 0 ? Number(card.face_value_pence) : null
    if (fixed != null) return amount === fixed ? null : 'This card is for ' + moneyShort(fixed) + ': sell it for that'
  }
  return saleAmountProblem(p, design.kind, amount)
}

// ── Selling on the website (gift vouchers step W1) ──────────────────────────
//
// The shop (W2's block and the /vouchers page) sells one voucher per
// purchase, paid by card on the tenant's own Stripe account (D8, D16). The
// purchase is checked here (the shop's form) and again by the API
// (purchaseProblem()), the voucher made pending with everything it needs, and
// activated once Stripe says it is paid (voucherSales.js
// settleVoucherSale()). Card fraud is held back by purchase tries counted in
// Postgres (D27): every purchase attempt counts against the address it came
// from, and each buyer email has a few purchases a day.

/**
 * Purchase tries on the website shop (D27, docs/VOUCHERS.md 13): `ip`
 * attempts in `ip_minutes` from one address (every attempt, whatever happens
 * to it), `email` purchases in `email_hours` for one buyer email (each
 * website sale made for it, paid or not).
 */
export const PURCHASE_TRIES = { ip: 5, ip_minutes: 60, email: 3, email_hours: 24 }
/** A website sale not paid in this many minutes is given up by the minute job (docs/VOUCHERS.md 6.4). */
export const PENDING_SALE_MINUTES = 30
/** A name on a voucher: the buyer, the recipient, the name the gift is from. */
export const NAME_MAX = 80
export const SALE_STATUSES = ['pending', 'paid', 'failed', 'expired', 'refunded', 'partially_refunded', 'disputed']
export const SALE_STATUS_WORDS = {
  pending: 'Waiting for payment', paid: 'Paid', failed: 'Payment failed', expired: 'Not paid',
  refunded: 'Refunded', partially_refunded: 'Part refunded', disputed: 'Disputed',
}
/**
 * Sales given up before they were paid (a card payment that failed or never
 * came): left off the Sales tab's list unless its filter asks for them, as
 * printed cards never sold are left off the Vouchers list (W1 review fixes).
 */
export const GIVEN_UP_SALES = ['failed', 'expired']
/**
 * Sales that were paid, whatever happened since (refunded, disputed): the
 * card was charged and the platform's fee taken. Anything else (waiting,
 * given up) was never paid: the Sales tab and the voucher drawer never call
 * it Paid nor show its fee (website steps' merge fixes).
 */
export const PAID_SALES = ['paid', 'refunded', 'partially_refunded', 'disputed']
/** The Sales tab's status filter: none (every sale but those given up), one status, given_up (failed or expired) or all. */
export const SALE_FILTERS = [...SALE_STATUSES, 'given_up', 'all']
/** What a voucher's history says when its website sale is given up before it is paid. */
export const NOT_PAID_WORDS = 'Not paid in time'
/**
 * What a voucher's history says when its buyer gave the purchase up before
 * paying, to change it (the shop's Change something, W2 review fixes). Its
 * sale is expired (SALE_STATUS_WORDS: Not paid), as one not paid in time.
 */
export const CHANGED_WORDS = 'Given up by the buyer before paying, to change it'
/** What a voucher's history says about a card dispute (D27). */
export const DISPUTE_WORDS = {
  frozen: 'The card payment for this voucher is disputed with the bank',
  won: 'The card payment dispute was closed in your favour',
  lost: 'The card payment was disputed and the bank gave the money back to the card holder',
}

const cleanEmail = e => String(e || '').trim().toLowerCase()
const filled = s => typeof s === 'string' && s.trim().length > 0

/**
 * What stops a website purchase, as { field, words }, or null. One rule for
 * the API (422 with the field as its code) and the shop's form (W2), in
 * this order:
 *   design         on sale and sold on the website
 *   amount         one the design sells for (saleAmountProblem(); an item voucher at its price)
 *   for someone else (for_me false): recipient_name and recipient_email (the
 *                  voucher is emailed to them) and, if given, a send date
 *                  from today to SEND_AHEAD_MONTHS ahead on the selling
 *                  venue's calendar (deliver_on, sendDateProblem(); D8, D25).
 *                  deliver_on null or left out is now; '' is a day asked for
 *                  and not picked (On a day, its date cleared): refused, never
 *                  sent at once (W2 review fixes)
 *   for me: no send date (the voucher is emailed to the buyer at once)
 *   from_name and the names up to NAME_MAX, the message up to MESSAGE_MAX
 *   buyer_name and buyer_email (the receipt; the voucher itself when it is for them)
 *   terms          agreed (consent.terms)
 * purchase: { design_id, amount_pence, for_me, recipient { name, email },
 * from_name, message, deliver_on, buyer { name, email }, consent { terms, marketing } }.
 */
export function purchaseProblem(design, purchase = {}, { at = new Date(), tz = 'Europe/London' } = {}) {
  const p = purchase || {}
  if (!design) return { field: 'design', words: 'Pick a gift voucher' }
  const product = normaliseProduct(design.product, design.kind)
  if (design.status !== 'on_sale' || !product.sell.web) {
    return { field: 'design', words: 'This gift voucher isn\'t on sale on the website just now' }
  }
  const amount = design.kind === 'item' ? (p.amount_pence ?? product.amounts[0]) : p.amount_pence
  const badAmount = saleAmountProblem(product, design.kind, amount)
  if (badAmount) return { field: 'amount', words: badAmount }
  const long = (s, max) => typeof s === 'string' && s.trim().length > max
  if (!p.for_me) {
    const r = p.recipient || {}
    if (!filled(r.name)) return { field: 'recipient_name', words: 'Add the name of the person it is for' }
    if (long(r.name, NAME_MAX)) return { field: 'recipient_name', words: 'Their name is too long' }
    if (!EMAIL.test(cleanEmail(r.email))) return { field: 'recipient_email', words: 'Add their email address: the voucher is emailed to them' }
    if (p.deliver_on != null) {
      const bad = sendDateProblem(p.deliver_on, { at, tz })
      if (bad) return { field: 'deliver_on', words: bad }
    }
  } else if (p.deliver_on) {
    return { field: 'deliver_on', words: 'A send date is for a gift: a voucher for you is emailed to you straight away' }
  }
  if (long(p.from_name, NAME_MAX)) return { field: 'from_name', words: 'The name it is from is too long' }
  if (long(p.message, MESSAGE_MAX)) return { field: 'message', words: 'The message can be up to ' + MESSAGE_MAX + ' characters' }
  const b = p.buyer || {}
  if (!filled(b.name)) return { field: 'buyer_name', words: 'Add your name' }
  if (long(b.name, NAME_MAX)) return { field: 'buyer_name', words: 'Your name is too long' }
  if (!EMAIL.test(cleanEmail(b.email))) return { field: 'buyer_email', words: 'Add your email address for the receipt' }
  if (!p.consent?.terms) return { field: 'terms', words: 'Tick the box to agree to the terms' }
  return null
}

/**
 * Why the office can't refund this sale now, in words, or null (D9: a
 * website purchase is refunded to the card it was paid with, only while its
 * voucher is unused). sale: the voucher_sales row; vouchers: its vouchers,
 * each with `spent` (a redeem or an adjust in its history) and `live_holds`
 * (a till or kiosk holding part of it right now). An unused voucher may be
 * active, on hold, expired or cancelled already: the refund cancels what is
 * left on it.
 */
export function webRefundProblem(sale, vouchers = []) {
  if (!sale) return 'Sale not found'
  if (sale.channel !== 'web') {
    return 'This sale was paid outside Macaroonie: give the money back the way it was paid, then cancel its voucher'
  }
  if (sale.status === 'refunded') return 'This sale has been refunded already'
  if (sale.status === 'disputed') return 'The buyer\'s bank is looking into this payment (a dispute): the bank decides it'
  if (sale.status !== 'paid') return 'Only a paid sale can be refunded'
  if (!sale.gateway_ref || !sale.stripe_account) return 'This sale has no card payment to refund'
  if (!vouchers.length) return 'This sale has no voucher'
  for (const v of vouchers) {
    const name = 'Voucher ...' + (v.code_hint || '')
    if (v.status === 'pending' || v.status === 'inactive') return name + ' isn\'t active yet'
    if (v.spent) return name + ' has been spent from: only an unused voucher is refunded'
    if (v.live_holds) return name + ' is being spent at a till or kiosk right now: try again once that is done'
  }
  return null
}

/**
 * A card dispute's outcome once Stripe closes it (charge.dispute.closed,
 * D27): 'lost' (the bank gave the money back to the card holder: what is
 * left on the voucher is cancelled), 'won' (won, or an inquiry closed with
 * no chargeback: the voucher can be spent again), or null while it is open.
 */
export function disputeOutcome(status) {
  if (status === 'lost') return 'lost'
  if (status === 'won' || status === 'warning_closed') return 'won'
  return null
}

// ── The balance look-up and the guest's account (gift vouchers step W3) ────
//
// One rule for what a guest is shown of a voucher on the website (D15): the
// public look-up (a code and an email, POST /voucher-api/t/<slug>/balance)
// and Add a voucher on the guest's account both go by lookupShows(). The
// code alone shows nothing: it is a bearer credential for spending, never for
// reading a balance on the website.

/** The one answer the look-up and Add a voucher give for a wrong code, a wrong email, or a voucher they won't show (D15). */
export const LOOKUP_WRONG = 'We couldn\'t find a voucher with that code and email'
/** The answer while the look-up is locked for this address, this code or the whole site (docs/VOUCHERS.md 13). */
export const LOOKUP_LOCKED_WORDS = 'Too many tries: please try again later'
/**
 * Failed look-ups counted in Postgres (voucher_tries, so every API process
 * counts together; docs/VOUCHERS.md 13): 10 an hour per address, then locked
 * an hour; 5 in 24 hours per code, then that code's online look-up is locked
 * 24 hours (spending it still works); 200 an hour per tenant, then online
 * look-ups pause 15 minutes, and the count starts again once the pause is
 * over (countFailure(); W3 review fixes). A look-up that finds something is
 * never counted.
 */
export const LOOKUP_TRIES = Object.freeze({
  ip: Object.freeze({ max: 10, minutes: 60 }),
  code: Object.freeze({ max: 5, minutes: 24 * 60 }),
  tenant: Object.freeze({ max: 200, minutes: 60, lock_minutes: 15 }),
})

/**
 * Whether a gift's email is still to go at `at`: a send date still to come,
 * not sent yet, and the voucher live (active, or on hold, when its email
 * waits too: emailProblem()). A gift with no send date goes when it is sold.
 */
export function giftWaiting(v, at = new Date()) {
  if (!v || !['active', 'frozen'].includes(v.status)) return false
  if (v.delivered_at || v.sent_to_recipient || !v.deliver_at) return false
  return toDate(v.deliver_at) > toDate(at)
}

/**
 * Whether a gift has gone to its recipient: the email carrying it was sent
 * (delivered_at), or an email to a recipient went (sent_to_recipient, which
 * outlives a forget). Never only its send time come: the email may still be
 * queued, tried again, held while the voucher is on hold, or given up (W3
 * review fixes).
 */
export function giftSent(v) {
  return !!(v?.delivered_at || v?.sent_to_recipient)
}

/**
 * Whether a gift has reached its recipient or is going to them now (the lazy
 * attach, docs/VOUCHERS.md section 3): sent (giftSent()), or active, inside its
 * date, with its send time come (or none), so its email is on its way. A gift
 * cancelled, used up or past its date before it went never reached anyone,
 * and one on hold waits with its email (emailProblem()) until it is taken off
 * hold (W3 review fixes).
 */
export function giftGone(v, at = new Date()) {
  if (!v) return false
  if (giftSent(v)) return true
  if (voucherState(v, at) !== 'active') return false
  return !v.deliver_at || toDate(v.deliver_at) <= toDate(at)
}

/**
 * Where a gift is on its way to its recipient, for its buyer (the account's
 * Gifts you sent and the look-up's answer to the buyer; W3 review fixes):
 *   'sent'      it went (giftSent())
 *   'waiting'   its send day is still to come (giftWaiting())
 *   'held'      its time came while the voucher is on hold: the email waits (EMAIL_HELD)
 *   'sending'   its time came and its email is going (queued, or being tried again)
 *   'not_sent'  it never will: cancelled, used up or past its date before it
 *               went, or its email to the recipient gave up with none waiting
 *               (recipient_email_failed, read from voucher_emails by the caller)
 */
export function giftDelivery(v, at = new Date()) {
  if (giftSent(v)) return 'sent'
  if (giftWaiting(v, at)) return 'waiting'
  const state = voucherState(v, at)
  if ((state !== 'active' && state !== 'frozen') || v?.recipient_email_failed) return 'not_sent'
  return state === 'frozen' ? 'held' : 'sending'
}

/** giftDelivery() in the buyer's words, with its day on the selling venue's calendar (tz). */
export function giftDeliveryWords(v, at = new Date(), tz = 'Europe/London') {
  const d = giftDelivery(v, at)
  if (d === 'sent') return v.delivered_at ? 'Sent on ' + dayText(v.delivered_at, tz) : 'Sent'
  if (d === 'waiting') return 'Sending on ' + dayText(v.deliver_at, tz)
  if (d === 'held') return 'Not sent yet: the voucher is on hold, and it goes once it is taken off hold'
  if (d === 'sending') return 'On its way'
  const state = voucherState(v, at)
  if (state === 'cancelled') return 'Not sent: it was cancelled'
  if (state === 'used') return 'Not sent: it was used before it went'
  if (state === 'expired') return 'Not sent: it expired before it went'
  return 'Not sent: the email to them didn\'t go through. Ask us to send it again'
}

/**
 * Whether voucher `v` attaches by itself to the guest account whose email
 * hash is `emailHash` (the lazy attach, docs/VOUCHERS.md section 3; the sign-in
 * code proved the email): sold, held by no account, and the account's email
 * is its holder's (holderRole()): the recipient's once the gift has gone
 * (giftGone()), or the buyer's for a voucher with no recipient email that
 * never went to a recipient.
 */
export function attachesTo(v, emailHash, at = new Date()) {
  // Sold: activated (wasSold()), never one pending, a card not sold, or one cancelled before it was paid (merge fixes).
  if (!v || !emailHash || v.holder_account_id || !wasSold(v)) return false
  if (v.recipient_email_hash) return v.recipient_email_hash === emailHash && giftGone(v, at)
  return v.buyer_email_hash === emailHash && holderRole(v) === 'buyer'
}

/**
 * Whether the guest account holding `v` (holder_account_id; its email hash
 * holder_email_hash, which selectVoucher reads) is its holder's own: its
 * email is the holder's (holderRole(): the recipient's, or the buyer's with
 * no recipient email), or it bought the voucher for itself (no recipient
 * email, buyer_account_id). An account that added it with its code and the
 * holder's email from another email (Add a voucher) isn't provably that
 * person: a new code takes the voucher off it (reissueCode()), and
 * forgetting either never clears the other's details (W3 review fixes, D21).
 */
export function holderAccountIsOwn(v) {
  if (!v?.holder_account_id) return false
  const role = holderRole(v)
  if (role === 'recipient') return !!v.holder_email_hash && v.holder_email_hash === v.recipient_email_hash
  if (role === 'buyer') {
    return (!!v.holder_email_hash && v.holder_email_hash === v.buyer_email_hash)
      || (!!v.buyer_account_id && v.holder_account_id === v.buyer_account_id)
  }
  return false
}

/**
 * A voucher's date in a guest's words (the look-up, the account's held
 * vouchers and gifts sent), by its state: "Can be spent until 31 Dec 2027"
 * only while it can be (active), "Expired on ...", on hold the date with a
 * word to ask, and '' once it is used or cancelled (its status says it) or
 * has no expiry (W3 review fixes).
 */
export function expiryWords(v, at = new Date(), tz = 'Europe/London') {
  if (!v?.expires_at) return ''
  const state = voucherState(v, at)
  const day = dayText(v.expires_at, tz)
  if (state === 'active') return 'Can be spent until ' + day
  if (state === 'expired') return 'Expired on ' + day
  if (state === 'frozen') return 'On hold: ask us about it. ' + (pastExpiry(v, at) ? 'Its last day was ' : 'It runs until ') + day
  return ''
}

/**
 * What the public look-up shows of voucher `v` to the person whose email
 * matched the voucher's `role` email ('recipient' | 'buyer' | null: the
 * recipient's first, when both are the same email), D15:
 *   'holder'        the holder's email (the recipient's; the buyer's when it
 *                   was bought for themselves; the email given for a card at
 *                   the till): status, balance or uses, expiry, where valid
 *                   and its history. Add a voucher moves only these.
 *   'gift_waiting'  the buyer of a gift whose email hasn't gone (giftSent()
 *                   false; W3 review fixes: never only its send time come):
 *                   the value and where it is (giftDelivery(): the day it is
 *                   sent, on its way, held, or not sent)
 *   'gift_sent'     the buyer of a gift sent (or one that went to a recipient
 *                   forgotten since, holderRole() null): status and expiry only
 *   null            nothing: the one answer (LOOKUP_WRONG). Also a voucher not
 *                   sold (wasSold(): pending, a printed card not sold yet, or
 *                   cancelled before its sale was paid; website steps' merge fixes).
 * Never names, emails or the message.
 */
export function lookupShows(v, role, at = new Date()) {
  if (!v || !role || !wasSold(v)) return null
  const holder = holderRole(v)
  if (role === holder) return 'holder'
  if (role === 'buyer') return giftSent(v) ? 'gift_sent' : 'gift_waiting'
  return null
}
