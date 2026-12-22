// Gift voucher rules (shared/vouchers.js, gift vouchers step V1, migration
// 327): codes and their check character, the QR text and what a scan or a
// typed code is, voucher numbers, the settings and a design's product
// cleaned and checked, the rules a voucher keeps from its design, expiry
// from the later of activation and delivery, the one validity rule
// (voucherState, available leaving out a named hold, spendProblem in its
// order: frozen, printed cards at the till only, item order types), the
// item voucher's cover and the words. From step V2, the office's record: the
// amount a design sells for, which action each status allows, an adjust past
// the balance taking what is left and recording the rest as lost, an
// extend's date, the last second of a local day and a local month. From
// the V2 review fixes: a voucher runs to the end of its last day, a spend
// found on an expired voucher comes out of what expired, nothing is added to
// a voucher past its expiry, and a mistyped code is never searched for.
// From step V6, the sequencer's check: what a till event needs (a hold for a
// gift voucher payment or an item voucher discount, an issue for a voucher
// sold, the vouchers of a sale refund) and the reservation judged by its
// ids, amounts and status, never the clock, an event sent again finding its
// own; and which designs the till sells.
// Run: node --test shared/test/

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CODE_ALPHABET, CODE_PREFIX, checkChar, codeFrom, normaliseCode, formatCode, codeHint, qrText, parseVoucherCode,
  voucherNo, validVoucherNo, normaliseVoucherNo, normaliseVoucherSettings, voucherSettingsProblems, DEFAULT_VOUCHER_TERMS, SETTINGS_MAX,
  normaliseProduct, productProblems, itemVatText, rulesAtIssue, expiryFor, addMonths, voucherState, available, heldOn,
  spendProblem, itemCoverProblem, voucherText, STATUS_WORDS, MIN_PENCE, MAX_PENCE, MAX_AMOUNTS,
  saleAmountProblem, actionProblem, adjustSplit, adjustProblem, extendProblem, dayEnd, localDay, monthWindow, dayWords,
  HISTORY_WORDS, VALUE_KINDS, NOTE_KINDS, ACTIONS, lapsedValue, looksLikeCode, codeInText, searchText,
  BATCH_MAX, BATCH_PART, batchParts, partCards, batchProblem,
  holderRole, emailShowsCode, deliverAt, sendDateProblem, resendProblem, EMAIL_KINDS, EMAIL_KIND_WORDS,
  emailProblem, EMAIL_HELD, GIFT_SENT_WORDS,
  voucherNeed, voucherProblem, saleProblem, saleDesignProblem, itemCovers, voucherLineProblem, GIFT_TENDER,
  purchaseProblem, webRefundProblem, disputeOutcome, PURCHASE_TRIES, PENDING_SALE_MINUTES, SALE_STATUSES, SALE_STATUS_WORDS, NAME_MAX, MESSAGE_MAX,
  GIVEN_UP_SALES, SALE_FILTERS,
  lookupShows, giftWaiting, LOOKUP_TRIES, LOOKUP_WRONG,
} from '../vouchers.js'
import { parseCardCode, cardCode } from '../loyalty.js'
import { DEFAULT_VOUCHER_CONSENT, VOUCHER_CONSENT_MAX } from '../businessNames.js'

const uuid = () => globalThis.crypto.randomUUID()
const values = seed => Array.from({ length: 15 }, (_, i) => (seed * 7 + i * 13) % 32)

// ── Codes ───────────────────────────────────────────────────────────────────

test('a code is 15 characters of Crockford base32 and a Luhn mod 32 check character', () => {
  assert.equal(CODE_ALPHABET.length, 32)
  for (const c of 'ILOU') assert.ok(!CODE_ALPHABET.includes(c), c + ' is left out')
  const code = codeFrom(values(3))
  assert.equal(code.length, 16)
  assert.ok([...code].every(c => CODE_ALPHABET.includes(c)))
  assert.equal(code[15], checkChar(code.slice(0, 15)))
  assert.equal(normaliseCode(code), code)
  // codeFrom takes exactly 15 values of 0 to 31.
  assert.throws(() => codeFrom(values(1).slice(0, 14)))
  assert.throws(() => codeFrom([...values(1).slice(0, 14), 32]))
})

test('the check character catches every single wrong character and a swap of two neighbours', () => {
  for (let seed = 0; seed < 20; seed++) {
    const code = codeFrom(values(seed))
    for (let i = 0; i < 16; i++) {
      for (const c of CODE_ALPHABET) {
        if (c === code[i]) continue
        const typo = code.slice(0, i) + c + code.slice(i + 1)
        assert.equal(normaliseCode(typo), null, 'caught ' + typo)
      }
    }
    for (let i = 0; i < 15; i++) {
      if (code[i] === code[i + 1]) continue
      const swapped = code.slice(0, i) + code[i + 1] + code[i] + code.slice(i + 2)
      // Luhn mod N can miss only a swap of two characters whose values add up to N - 1.
      if (normaliseCode(swapped) !== null) assert.equal(CODE_ALPHABET.indexOf(code[i]) + CODE_ALPHABET.indexOf(code[i + 1]), 31, 'only a 0 / Z kind of pair slips through')
    }
  }
})

test('typing a code: case, spaces and dashes, O read as 0, I and L as 1; U, wrong lengths and digits only refused', () => {
  const code = codeFrom([0, 1, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13])
  assert.equal(code.slice(0, 3), '011')
  const typed = ' ' + formatCode(code).toLowerCase().replace(/^0/, 'o').replace(/^(.)1/, '$1l').replace(/^(..)1/, '$1i') + ' '
  assert.equal(normaliseCode(typed), code)
  assert.equal(formatCode(code), code.slice(0, 4) + '-' + code.slice(4, 8) + '-' + code.slice(8, 12) + '-' + code.slice(12))
  assert.equal(codeHint(code), code.slice(12))
  assert.equal(codeHint('k7qd-2m9x'), '2M9X')
  assert.equal(normaliseCode(code.slice(0, 15)), null)
  assert.equal(normaliseCode(code + 'A'), null)
  assert.equal(normaliseCode(code.slice(0, 15) + 'U'), null)
  assert.equal(normaliseCode(''), null)
  assert.equal(normaliseCode(null), null)
  // A code of digits only is never made (newCode() makes another), so a
  // product barcode of 16 digits can't pass for one.
  for (let n = 0; n < 32; n++) {
    const digits = '123456789012345' + n
    if (digits.length === 16) assert.equal(normaliseCode(digits), null)
  }
  assert.equal(normaliseCode('1234567890123456'), null)
})

test('a scan or a typed code: the MV1. QR, never a loyalty card, a member number or a barcode', () => {
  const code = codeFrom(values(5))
  assert.equal(CODE_PREFIX, 'MV1.')
  assert.equal(qrText(code), 'MV1.' + code)
  assert.equal(parseVoucherCode(qrText(code)), code)
  assert.equal(parseVoucherCode(formatCode(code)), code)
  assert.equal(parseVoucherCode('  ' + code.toLowerCase() + ' '), code)
  assert.equal(parseVoucherCode('MV1.' + code.slice(0, 15) + (code[15] === 'A' ? 'B' : 'A')), null, 'a wrong check character after the prefix')
  // Loyalty's codes are loyalty's, and ours aren't loyalty's.
  const token = 'abcdefghijklmnopqrstuv'
  assert.equal(parseVoucherCode(cardCode(token)), null)
  assert.equal(parseVoucherCode('ML1.' + code), null)
  assert.equal(parseVoucherCode('000000018'), null, 'a 9-digit member number')
  assert.equal(parseCardCode(qrText(code)), null, 'loyalty doesn\'t read a voucher QR')
  for (const barcode of ['5000112637922', '96385074', '012345678905', '00012345600012']) assert.equal(parseVoucherCode(barcode), null, barcode)
  assert.equal(parseVoucherCode(''), null)
  assert.equal(parseVoucherCode('MV1.'), null)
})

test('voucher numbers: V, 7 sequence digits and a Luhn digit, for staff and receipts', () => {
  assert.match(voucherNo(1), /^V\d{8}$/)
  assert.equal(voucherNo(1).slice(0, 8), 'V0000001')
  assert.ok(validVoucherNo(voucherNo(1)))
  assert.ok(validVoucherNo(voucherNo(1234567)))
  assert.ok(validVoucherNo(' v' + voucherNo(42).slice(1) + ' '), 'any case, spaces round it')
  assert.notEqual(voucherNo(12), voucherNo(21))
  const no = voucherNo(1234567)
  const wrong = no.slice(0, 8) + String((Number(no[8]) + 1) % 10)
  assert.equal(validVoucherNo(wrong), false)
  assert.equal(validVoucherNo('V123'), false)
  assert.equal(validVoucherNo(codeFrom(values(2))), false, 'a code is not a number')
  assert.equal(normaliseVoucherNo(' v' + no.slice(1)), no)
  assert.equal(normaliseVoucherNo('nope'), null)
})

// ── Settings and products ───────────────────────────────────────────────────

test('settings: defaults, bounds and unknown keys dropped', () => {
  const d = normaliseVoucherSettings({})
  assert.equal(d.accounts, true, 'guest accounts offered by default')
  assert.equal(d.validity_months, 12)
  assert.equal(d.send_hour, 9)
  assert.equal(d.terms_text, DEFAULT_VOUCHER_TERMS)
  assert.equal(d.tender_label, 'Gift voucher')
  assert.equal(d.site.title, 'Gift vouchers')
  assert.deepEqual(d.email, { from_name: '', reply_to: '' })
  assert.equal(d.consent_text, '', 'What buyers agree to: empty uses DEFAULT_VOUCHER_CONSENT')
  const s = normaliseVoucherSettings({ accounts: false, validity_months: 99, send_hour: 30, email: { reply_to: 'not an email', from_name: 'x'.repeat(200) }, junk: 1 })
  assert.equal(s.accounts, false)
  assert.equal(s.validity_months, 60)
  assert.equal(s.send_hour, 23)
  assert.equal(s.email.reply_to, '')
  assert.equal(s.email.from_name.length, 200, 'never cut: voucherSettingsProblems() refuses it in words first')
  assert.equal(s.junk, undefined)
  assert.equal(normaliseVoucherSettings({ consent_text: '  I agree, {legal_name}.  ' }).consent_text, 'I agree, {legal_name}.', 'trimmed, placeholders kept for the fill')
  assert.equal(normaliseVoucherSettings({ validity_months: 0 }).validity_months, 1)
  assert.equal(normaliseVoucherSettings({ email: { reply_to: ' Hi@Example.com ' } }).email.reply_to, 'hi@example.com')
})

test('settings: a reply address that isn\'t one is a problem in words, never dropped quietly', () => {
  assert.deepEqual(voucherSettingsProblems({}), [])
  assert.deepEqual(voucherSettingsProblems({ email: { reply_to: '' } }), [])
  assert.deepEqual(voucherSettingsProblems({ email: { reply_to: ' Hi@Example.com ' } }), [])
  for (const bad of ['bookings@thaihouse', 'not an email', 'a@b', '@example.com']) {
    assert.deepEqual(voucherSettingsProblems({ email: { reply_to: bad } }),
      [{ field: 'reply_to', words: 'Replies go to isn\'t an email address: check it, or leave it empty' }], bad)
  }
})

test('settings: a box over its limit is refused in words under that box, never cut short (business names)', () => {
  const over = max => 'x'.repeat(max + 3)
  const raw = {
    terms_text: over(SETTINGS_MAX.terms_text), tender_label: over(SETTINGS_MAX.tender_label),
    site: { title: over(SETTINGS_MAX.site_title), intro: over(SETTINGS_MAX.site_intro) },
    email: { from_name: over(SETTINGS_MAX.from_name), reply_to: '' },
  }
  const got = voucherSettingsProblems(raw)
  assert.deepEqual(got.map(p => p.field), ['terms_text', 'tender_label', 'site_title', 'site_intro', 'from_name'])
  assert.equal(got[1].words, 'The till\'s name for vouchers is 33 characters long: the most is 30. Take 3 out.')
  assert.equal(got[4].words, 'The From name is 83 characters long: the most is 80. Take 3 out.')
  // At the limit, once trimmed, it is fine.
  assert.deepEqual(voucherSettingsProblems({ tender_label: '  ' + 'x'.repeat(30) + '  ' }), [])
  // The normaliser keeps the whole text: nothing is lost between the check and the save.
  assert.equal(normaliseVoucherSettings(raw).terms_text.length, SETTINGS_MAX.terms_text + 3)
})

test('settings: What buyers agree to takes {brand} and {legal_name}; a misspelt one or text over 600 is refused in words', () => {
  assert.equal(SETTINGS_MAX.consent_text, VOUCHER_CONSENT_MAX)
  assert.equal(VOUCHER_CONSENT_MAX, 600)
  assert.deepEqual(voucherSettingsProblems({ consent_text: '' }), [], 'empty: the default')
  assert.deepEqual(voucherSettingsProblems({ consent_text: DEFAULT_VOUCHER_CONSENT }), [], 'the default passes its own check')
  assert.deepEqual(voucherSettingsProblems({ consent_text: 'I agree that {brand} ({legal_name}) keeps my details.' }), [])
  assert.deepEqual(voucherSettingsProblems({ consent_text: 'I agree that {brnad} keeps my details.' }),
    [{ field: 'consent_text', words: '{brnad} isn\'t a name we can fill in: use {brand} or {legal_name}' }])
  // {year} is the footer's only: here it is a name this box doesn't take.
  assert.equal(voucherSettingsProblems({ consent_text: 'Agreed in {year}.' })[0].field, 'consent_text')
  // Other fillers' words in braces are left alone.
  assert.deepEqual(voucherSettingsProblems({ consent_text: 'I agree, {venue} and {value}.' }), [])
  const long = voucherSettingsProblems({ consent_text: 'y'.repeat(601) })
  assert.deepEqual(long, [{ field: 'consent_text', words: 'The wording buyers agree to is 601 characters long: the most is 600. Take 1 out.' }])
  // Both at once: the placeholder first, then the length.
  assert.deepEqual(voucherSettingsProblems({ consent_text: '{legal} ' + 'y'.repeat(600) }).map(p => p.field), ['consent_text', 'consent_text'])
})

test('a money design: amounts kept in their order, an open range, channels', () => {
  const p = normaliseProduct({ amounts: [5000, 2500, 2500, 10000, 'x', 1.5], open: { min: 1000, max: 20000 }, sell: { web: false }, venue_ids: [] }, 'money')
  assert.deepEqual(p.amounts, [5000, 2500, 10000], 'the order given, repeats and non-pence dropped')
  assert.deepEqual(p.open, { min: 1000, max: 20000 })
  assert.equal(p.item, null)
  assert.deepEqual(p.sell, { web: false, till: true, office: true })
  assert.deepEqual(p.spend, { till: true, kiosk: true, online: true })
  assert.deepEqual(p.venue_ids, [])
  assert.equal(p.validity_months, 12)
  assert.equal(normaliseProduct({}, 'money', { validity: 6 }).validity_months, 6, 'a new design takes the settings\' validity')
  assert.equal(normaliseProduct({ amounts: Array.from({ length: 12 }, (_, i) => (i + 1) * 1000) }, 'money').amounts.length, MAX_AMOUNTS)
  assert.equal(normaliseProduct({ venue_ids: null }, 'money').venue_ids, null, 'null = every venue')

  assert.deepEqual(productProblems(p, 'money'), ['Pick at least one venue, or Every venue'])
  assert.deepEqual(productProblems({ ...p, venue_ids: null }, 'money'), [])
  const bad = normaliseProduct({ amounts: [50, MAX_PENCE + 1], open: { min: 5000, max: 2000 } }, 'money')
  const problems = productProblems(bad, 'money')
  assert.ok(problems.some(x => /from £1 to £100,000/.test(x)), problems.join('; '))
  assert.ok(problems.some(x => /lowest amount must be below the highest/.test(x)), problems.join('; '))
  // On sale needs an amount and somewhere to sell it; a draft doesn't.
  const empty = normaliseProduct({ sell: { web: false, till: false, office: false } }, 'money')
  assert.deepEqual(productProblems(empty, 'money', { status: 'draft' }), [])
  assert.deepEqual(productProblems(empty, 'money', { status: 'on_sale' }), ['Add an amount, or let buyers type one', 'Pick where it is sold'])
  assert.deepEqual(productProblems(normaliseProduct({ spend: { till: false, kiosk: false, online: false } }, 'money'), 'money'), ['Pick where it can be spent'])
  assert.equal(MIN_PENCE, 100)
})

test('an item design: one price, a cover, spent at the till only, the VAT never typed', () => {
  const dish = uuid(), section = uuid(), eatIn = uuid()
  const p = normaliseProduct({
    amounts: [4500], open: { min: 1000, max: 5000 },
    item: { label: ' Afternoon tea for two ', item_ids: [dish, dish, 'x'], section_ids: [section], qty: 2, order_type_ids: [eatIn], vat_rate: 20 },
    spend: { till: true, kiosk: true, online: true },
  }, 'item')
  assert.equal(p.open, null, 'an item voucher has no open amount')
  assert.deepEqual(p.item, { label: 'Afternoon tea for two', item_ids: [dish], section_ids: [section], qty: 2, order_type_ids: [eatIn], vat_rate: 20 })
  assert.deepEqual(p.spend, { till: true, kiosk: false, online: false }, 'item vouchers are spent at the till only')
  assert.deepEqual(productProblems({ ...p, venue_ids: null }, 'item', { status: 'on_sale' }), [])
  assert.equal(normaliseProduct({ item: { qty: 99 } }, 'item').item.qty, 20)
  assert.equal(normaliseProduct({ item: { qty: 0 } }, 'item').item.qty, 1)
  assert.equal(normaliseProduct({}, 'item').item.vat_rate, null)

  const bare = normaliseProduct({ amounts: [1000, 2000], spend: { till: false } }, 'item')
  assert.deepEqual(productProblems(bare, 'item', { status: 'on_sale' }), [
    'An item voucher has one price',
    'Say what it buys, for example Afternoon tea for two',
    'Pick the dishes it covers',
    'An item voucher is spent at the till: switch the till on',
    'The VAT of its dishes isn\'t known yet: none of them is on a live till menu where it can be spent',
  ])
  // Two rates: refused even as a draft, naming the dishes and where.
  const vat = { rates: [
    { rate: 20, examples: ['Pad Thai, Eat in at Ware'] },
    { rate: 0, examples: ['Pad Thai, Take out at Ware', 'Pad Thai, Delivery at Ware'] },
  ] }
  const two = productProblems({ ...p, venue_ids: null }, 'item', { status: 'draft', vat })
  assert.equal(two.length, 1)
  assert.match(two[0], /20% \(Pad Thai, Eat in at Ware\)/)
  assert.match(two[0], /0% \(Pad Thai, Take out at Ware; Pad Thai, Delivery at Ware\)/)
  assert.match(two[0], /order types/)
  assert.equal(itemVatText(vat), two[0])
  assert.equal(itemVatText({ rates: [{ rate: 20, examples: [] }] }), null, 'one rate is no problem')
})

test('the rules a voucher keeps: a snapshot of its design, money MPV and item SPV', () => {
  const design = { id: uuid(), name: 'Tea', kind: 'item', product: { amounts: [4500], item: { label: 'Tea for two', item_ids: [uuid()], qty: 2, vat_rate: 20 }, validity_months: 6, terms: '' } }
  const r = rulesAtIssue(design, { terms_text: 'Our terms' }, { currency: 'gbp ' })
  assert.equal(r.kind, 'item')
  assert.deepEqual(r.vat, { kind: 'spv', rate: 20 })
  assert.equal(r.item.label, 'Tea for two')
  assert.deepEqual(r.spend, { till: true, kiosk: false, online: false })
  assert.equal(r.validity_months, 6)
  assert.equal(r.terms, 'Our terms', 'the settings\' terms when the design has none')
  assert.equal(r.currency, 'GBP')
  const m = rulesAtIssue({ name: 'Money', kind: 'money', product: { amounts: [2500], terms: 'Mine' } }, {}, null)
  assert.deepEqual(m.vat, { kind: 'mpv', rate: null })
  assert.equal(m.item, null)
  assert.equal(m.terms, 'Mine')
  assert.equal(m.currency, 'GBP')
  // Later edits to the design never change it.
  design.product.validity_months = 24
  assert.equal(r.validity_months, 6)
})

test('expiry runs from the later of activation and delivery, in calendar months, to the end of that day', () => {
  const rules = { validity_months: 12 }
  assert.equal(expiryFor(rules, '2026-11-30T10:00:00Z').toISOString(), '2027-11-30T23:59:59.000Z')
  assert.equal(expiryFor(rules, '2026-11-30T10:00:00Z', '2026-12-12T09:00:00Z').toISOString(), '2027-12-12T23:59:59.000Z', 'a gift sent later')
  assert.equal(expiryFor(rules, '2026-12-20T10:00:00Z', '2026-12-12T09:00:00Z').toISOString(), '2027-12-20T23:59:59.000Z', 'activated after the send date')
  assert.equal(addMonths('2027-01-31T12:00:00Z', 1).toISOString(), '2027-02-28T12:00:00.000Z', 'the month\'s last day, not March')
  assert.equal(addMonths('2028-01-31T12:00:00Z', 1).toISOString(), '2028-02-29T12:00:00.000Z')
  assert.equal(addMonths('2026-03-15T00:00:00Z', 60).toISOString(), '2031-03-15T00:00:00.000Z')
})

test('expiry months are counted on the selling venue\'s calendar, not UTC\'s', () => {
  const london = { tz: 'Europe/London' }
  // Bought at 00:30 on 1 May (BST), which is still 30 Apr in UTC: 3 months is the end of 1 Aug there, not 31 Jul.
  assert.equal(expiryFor({ validity_months: 3 }, '2026-04-30T23:30:00Z', null, london).toISOString(), '2026-08-01T22:59:59.000Z')
  assert.equal(expiryFor({ validity_months: 2 }, '2026-06-30T23:30:00Z', null, london).toISOString(), '2026-09-01T22:59:59.000Z', '1 Sep, BST')
  // Across the clocks going back: 1 Jun 00:30 BST + 6 is the end of 1 Dec, GMT.
  assert.equal(expiryFor({ validity_months: 6 }, '2026-05-31T23:30:00Z', null, london).toISOString(), '2026-12-01T23:59:59.000Z')
  // East of UTC: 1 Mar 00:30 in Berlin + 3 is the end of 1 Jun there.
  assert.equal(expiryFor({ validity_months: 3 }, '2027-02-28T23:30:00Z', null, { tz: 'Europe/Berlin' }).toISOString(), '2027-06-01T21:59:59.000Z')
  // A gift sent later counts from its local send time too.
  assert.equal(expiryFor({ validity_months: 1 }, '2026-01-10T12:00:00Z', '2026-03-31T23:30:00Z', london).toISOString(), '2026-05-01T22:59:59.000Z', '1 Apr 00:30 BST + 1 is 1 May')
  // The local month's last day: 31 Jan + 1 in London is 28 Feb; seconds are kept.
  assert.equal(addMonths('2027-01-31T23:59:30.250Z', 1, 'Europe/London').toISOString(), '2027-02-28T23:59:30.250Z')
  // London is the default, as for spendProblem(); UTC when asked.
  assert.equal(expiryFor({ validity_months: 3 }, '2026-04-30T23:30:00Z').toISOString(), '2026-08-01T22:59:59.000Z')
  assert.equal(addMonths('2026-04-30T23:30:00Z', 3, 'UTC').toISOString(), '2026-07-30T23:30:00.000Z')
  // An unknown zone counts in UTC rather than failing.
  assert.equal(addMonths('2026-04-30T23:30:00Z', 3, 'Nowhere/Atall').toISOString(), '2026-07-30T23:30:00.000Z')
})

// ── The one validity rule ───────────────────────────────────────────────────

const VENUE = uuid(), OTHER = uuid(), EAT_IN = uuid(), TAKE_OUT = uuid()
const AT = '2027-01-10T12:00:00Z'
function moneyVoucher(over = {}) {
  return {
    id: uuid(), kind: 'money', form: 'digital', status: 'active', currency: 'GBP',
    face_value_pence: 5000, balance_pence: 3000, uses_left: null, code_hint: '8RWC',
    expires_at: '2027-11-30T10:00:00Z',
    rules: { kind: 'money', venue_ids: null, spend: { till: true, kiosk: true, online: true }, item: null, validity_months: 12 },
    ...over,
  }
}
function itemVoucher(over = {}) {
  return moneyVoucher({
    kind: 'item', face_value_pence: 4500, balance_pence: 4500, uses_left: 1,
    rules: { kind: 'item', venue_ids: [VENUE], spend: { till: true, kiosk: false, online: false },
      item: { label: 'Tea for two', item_ids: ['d1'], section_ids: ['s1'], qty: 2, order_type_ids: [EAT_IN], vat_rate: 20 } },
    ...over,
  })
}

test('the state: expired worked out from expires_at before the sweep writes it', () => {
  assert.equal(voucherState(moneyVoucher(), AT), 'active')
  assert.equal(voucherState(moneyVoucher({ expires_at: '2027-01-10T11:59:59Z' }), AT), 'expired')
  assert.equal(voucherState(moneyVoucher({ expires_at: '2027-01-10T12:00:00Z' }), AT), 'expired', 'at the instant it ends')
  assert.equal(voucherState(moneyVoucher({ status: 'frozen', expires_at: '2026-01-01T00:00:00Z' }), AT), 'frozen', 'a frozen voucher stays frozen')
  assert.equal(voucherState(moneyVoucher({ status: 'inactive', expires_at: null }), AT), 'inactive')
})

test('available: the balance less live holds, leaving out the event\'s own; 0 when not spendable', () => {
  const v = moneyVoucher()
  const holds = [
    { id: 'h1', voucher_id: v.id, status: 'reserved', amount_pence: 1000 },
    { id: 'h2', voucher_id: v.id, status: 'reserved', amount_pence: 500, expires_at: '2027-01-10T10:00:00Z' },
    { id: 'h3', voucher_id: v.id, status: 'used', amount_pence: 700 },
    { id: 'h4', voucher_id: v.id, status: 'released', amount_pence: 900 },
    { id: 'h5', voucher_id: uuid(), status: 'reserved', amount_pence: 2000 },
  ]
  assert.equal(available(v, [], AT), 3000)
  assert.equal(available(v, holds, AT), 1500, 'a reserved hold past its time still counts until the sweep releases it')
  assert.equal(available(v, holds, AT, { except: 'h1' }), 2500, 'the event\'s own hold left out')
  assert.equal(available(v, [{ id: 'big', voucher_id: v.id, status: 'reserved', amount_pence: 9000 }], AT), 0)
  assert.equal(available(moneyVoucher({ status: 'frozen' }), [], AT), 0)
  assert.equal(available(moneyVoucher({ expires_at: '2027-01-01T00:00:00Z' }), [], AT), 0)
  const item = itemVoucher()
  assert.equal(available(item, [], AT), 1)
  assert.equal(available(item, [{ id: 'i1', voucher_id: item.id, status: 'reserved', uses: 1 }], AT), 0)
  assert.equal(available(item, [{ id: 'i1', voucher_id: item.id, status: 'reserved', uses: 1 }], AT, { except: 'i1' }), 1)
})

test('heldOn: what the reserved holds hold, pence or uses, whatever the voucher\'s status (the office\'s adjust keeps it covered)', () => {
  const v = moneyVoucher()
  const holds = [
    { id: 'h1', voucher_id: v.id, status: 'reserved', amount_pence: 1000 },
    { id: 'h2', voucher_id: v.id, status: 'reserved', amount_pence: 500 },
    { id: 'h3', voucher_id: v.id, status: 'used', amount_pence: 700 },
    { id: 'h4', voucher_id: v.id, status: 'released', amount_pence: 900 },
    { id: 'h5', voucher_id: uuid(), status: 'reserved', amount_pence: 2000 },
  ]
  assert.equal(heldOn(v, holds), 1500)
  assert.equal(heldOn(v, holds, { except: 'h1' }), 500)
  assert.equal(heldOn(v, []), 0)
  assert.equal(heldOn(moneyVoucher({ expires_at: '2027-01-01T00:00:00Z' }), holds.map(h => ({ ...h, voucher_id: null }))), 3500,
    'a voucher past its date still has what its holds hold (available() is 0)')
  const item = itemVoucher()
  assert.equal(heldOn(item, [{ id: 'i1', voucher_id: item.id, status: 'reserved', uses: 1, amount_pence: 1250 }]), 1, 'uses, not pence')
  assert.equal(available(v, holds, AT) + heldOn(v, holds), v.balance_pence, 'available and held make up the balance')
})

test('spendProblem checks in order: card not sold, pending, frozen, ended, currency, channel, venue, item, amount', () => {
  const ctx = { channel: 'till', venue_id: VENUE, currency: 'GBP', at: AT, amount: 1000, holds: [] }
  assert.equal(spendProblem(moneyVoucher(), ctx), null)
  assert.equal(spendProblem(moneyVoucher({ status: 'inactive', form: 'card' }), ctx), 'This card hasn\'t been sold yet')
  assert.match(spendProblem(moneyVoucher({ status: 'pending' }), ctx), /isn't ready/)
  assert.equal(spendProblem(moneyVoucher({ status: 'frozen' }), ctx), 'This voucher is on hold: ask the venue')
  assert.equal(spendProblem(moneyVoucher({ status: 'used', balance_pence: 0 }), ctx), 'This voucher has been used')
  assert.match(spendProblem(moneyVoucher({ expires_at: '2027-01-01T09:00:00Z' }), ctx), /^This voucher expired on 1 Jan 2027/)
  assert.equal(spendProblem(moneyVoucher({ status: 'cancelled' }), ctx), 'This voucher was cancelled')
  assert.match(spendProblem(moneyVoucher({ currency: 'EUR' }), ctx), /EUR/)
  // Frozen is checked before the channel and the amount.
  assert.equal(spendProblem(moneyVoucher({ status: 'frozen', form: 'card' }), { ...ctx, channel: 'kiosk', amount: 999999 }), 'This voucher is on hold: ask the venue')
  // Printed cards: the till only.
  const card = moneyVoucher({ form: 'card' })
  assert.equal(spendProblem(card, ctx), null)
  assert.equal(spendProblem(card, { ...ctx, channel: 'kiosk' }), 'Use this card at the counter')
  assert.equal(spendProblem(card, { ...ctx, channel: 'online' }), 'Printed cards can be used at the till only')
  // The design's channels and venues.
  const noKiosk = moneyVoucher({ rules: { ...moneyVoucher().rules, spend: { till: true, kiosk: false, online: true } } })
  assert.equal(spendProblem(noKiosk, { ...ctx, channel: 'kiosk' }), 'This voucher can\'t be used on the kiosk')
  const oneVenue = moneyVoucher({ rules: { ...moneyVoucher().rules, venue_ids: [VENUE] } })
  assert.equal(spendProblem(oneVenue, ctx), null)
  assert.equal(spendProblem(oneVenue, { ...ctx, venue_id: OTHER }), 'This voucher can\'t be used at this venue')
  // The amount against what is available.
  assert.equal(spendProblem(moneyVoucher(), { ...ctx, amount: 3000 }), null)
  assert.equal(spendProblem(moneyVoucher(), { ...ctx, amount: 3001 }), 'Only £30.00 is left on this voucher')
  const held = [{ id: 'h', status: 'reserved', amount_pence: 3000 }]
  assert.equal(spendProblem(moneyVoucher(), { ...ctx, holds: held }), 'This voucher is being used on another order')
  assert.equal(spendProblem(moneyVoucher(), { ...ctx, holds: held, except: 'h' }), null)
  assert.equal(spendProblem(moneyVoucher(), { ...ctx, amount: 0 }), 'Take off more than £0.00')
})

test('an item voucher: the till only, at its venues, for its order types, once', () => {
  const ctx = { channel: 'till', venue_id: VENUE, currency: 'GBP', at: AT, order_type_id: EAT_IN, holds: [] }
  assert.equal(spendProblem(itemVoucher(), ctx), null)
  assert.equal(spendProblem(itemVoucher(), { ...ctx, order_type_id: TAKE_OUT }), 'This voucher can\'t be used for this order type')
  assert.equal(spendProblem(itemVoucher(), { ...ctx, order_type_id: null }), 'This voucher can\'t be used for this order type')
  // Its rules say till only; even a snapshot that said more is held to it.
  const leaky = itemVoucher({ rules: { ...itemVoucher().rules, spend: { till: true, kiosk: true, online: true } } })
  assert.equal(spendProblem(leaky, { ...ctx, channel: 'kiosk' }), 'Item vouchers can be used at the till only')
  assert.equal(spendProblem(itemVoucher(), { ...ctx, venue_id: OTHER }), 'This voucher can\'t be used at this venue')
  const anyType = itemVoucher({ rules: { ...itemVoucher().rules, item: { ...itemVoucher().rules.item, order_type_ids: [] } } })
  assert.equal(spendProblem(anyType, { ...ctx, order_type_id: TAKE_OUT }), null, 'no order types named = any')
  assert.equal(spendProblem(itemVoucher(), { ...ctx, holds: [{ id: 'i', status: 'reserved', uses: 1 }] }), 'This voucher is being used on another order')
  assert.equal(spendProblem(itemVoucher({ uses_left: 0, status: 'used' }), ctx), 'This voucher has been used')
})

test('an item voucher\'s cover: covered dishes, at most its units, not comped, at most their own price', () => {
  const rules = itemVoucher().rules
  const check = {
    lines: [
      { id: 'a', item_id: 'd1', section_id: 'sx', qty: 1, unit_price: 2250, modifiers: [{ price: 300 }], status: 'sent' },
      { id: 'b', item_id: 'other', section_id: 's1', qty: 2, unit_price: 2000, modifiers: [], status: 'sent' },
      { id: 'c', item_id: 'nope', section_id: 'sx', qty: 1, unit_price: 900, modifiers: [], status: 'sent' },
      { id: 'd', item_id: 'd1', section_id: 'sx', qty: 1, unit_price: 2250, modifiers: [], status: 'voided' },
      { id: 'e', item_id: 'd1', section_id: 'sx', qty: 1, unit_price: 2250, modifiers: [], status: 'sent' },
      { id: 'f', item_id: 'd1', section_id: 'sx', qty: 1, unit_price: 9900, modifiers: [], status: 'sent', price_override: true },
    ],
    discounts: [{ id: 'comp', scope: 'line', line_ids: ['e'], comp: true }],
  }
  assert.equal(itemCoverProblem(rules, check, ['a'], 2250), null, 'one dish, its own price (options are paid extra)')
  assert.equal(itemCoverProblem(rules, check, ['a'], 2550), 'The voucher takes off at most £22.50 here')
  assert.equal(itemCoverProblem(rules, check, ['b'], 4000), null, 'a covered section, two units')
  assert.equal(itemCoverProblem(rules, check, ['a', 'b'], 4250), null, 'two units: the dearest two')
  assert.equal(itemCoverProblem(rules, check, ['a', 'b'], 4251), 'The voucher takes off at most £42.50 here')
  assert.equal(itemCoverProblem({ ...rules, item: { ...rules.item, qty: 1 } }, check, ['a', 'b'], 2250), 'This voucher covers 1 dish at most')
  assert.equal(itemCoverProblem(rules, check, ['c'], 900), 'This voucher doesn\'t cover the dish you picked')
  assert.equal(itemCoverProblem(rules, check, ['d'], 2250), 'That dish was voided')
  assert.equal(itemCoverProblem(rules, check, ['e'], 2250), 'That dish is comped: take the comp off first')
  assert.equal(itemCoverProblem(rules, check, ['f'], 2250), 'That dish has a typed price: ring it up at the menu price')
  assert.equal(itemCoverProblem(rules, check, ['zz'], 100), 'That dish isn\'t on the check')
  assert.equal(itemCoverProblem(rules, check, [], 100), 'Pick the dishes the voucher is for')
  assert.equal(itemCoverProblem(rules, check, ['a'], 0), 'Take off more than £0.00')
  const compAll = { ...check, discounts: [{ id: 'all', scope: 'check', line_ids: [], comp: true }] }
  assert.equal(itemCoverProblem(rules, compAll, ['a'], 2250), 'That dish is comped: take the comp off first')
  // Another discount on the dish: the hold refuses it as the check rule does (review fix F10).
  const staff = { ...check, discounts: [{ id: 'st', scope: 'line', line_ids: ['a'], type: 'percent', value: 10 }] }
  assert.equal(itemCoverProblem(rules, staff, ['a'], 2250), 'That dish has a discount on it: take it off before the gift voucher')
  // A check discount that isn't a comp leaves the dish free.
  assert.equal(itemCoverProblem(rules, { ...check, discounts: [{ id: 'ten', scope: 'check', type: 'percent', value: 10 }] }, ['a'], 2250), null)
})

test('one rule for the dishes an item voucher may go on: the picker, the hold and the check (review fix F10)', () => {
  const rules = itemVoucher().rules
  const l = over => ({ id: 'a', item_id: 'd1', section_id: 'sx', qty: 1, unit_price: 2250, status: 'sent', ...over })
  assert.equal(itemCovers(rules, l()), true)
  assert.equal(itemCovers(rules, l({ item_id: 'other', section_id: 's1' })), true, 'a covered section')
  assert.equal(itemCovers(rules, l({ item_id: 'other', section_id: 'sx' })), false)
  assert.equal(itemCovers(null, l()), false)
  assert.equal(voucherLineProblem({ discounts: [] }, l()), null)
  assert.equal(voucherLineProblem({ discounts: [] }, null), 'That dish isn\'t on the check')
  assert.equal(voucherLineProblem({ discounts: [] }, l({ status: 'voided' })), 'That dish was voided')
  assert.equal(voucherLineProblem({ discounts: [{ scope: 'check', comp: true }] }, l()), 'That dish is comped: take the comp off first')
  assert.equal(voucherLineProblem({ discounts: [{ scope: 'line', line_ids: ['a'], comp: true }] }, l()), 'That dish is comped: take the comp off first')
  assert.equal(voucherLineProblem({ discounts: [{ scope: 'line', line_ids: ['b'], comp: true }] }, l()), null, 'a comp on another dish')
  assert.equal(voucherLineProblem({ discounts: [{ scope: 'line', line_ids: ['a'], type: 'amount', value: 100 }] }, l()),
    'That dish has a discount on it: take it off before the gift voucher')
  assert.equal(voucherLineProblem({ discounts: [{ scope: 'line', line_ids: ['a'], voucher_hold_id: 'h' }] }, l()),
    'That dish has a discount on it: take it off before the gift voucher', 'another gift voucher on it')
  assert.equal(voucherLineProblem({ discounts: [] }, l({ price_override: true })), 'That dish has a typed price: ring it up at the menu price')
})

test('an item voucher counts each line once: a line id sent twice is refused, never counted again', () => {
  // Coffee for two, and one coffee on the check: the voucher can't pay for it twice.
  const rules = { item: { item_ids: ['d1'], section_ids: [], qty: 2, order_type_ids: [] } }
  const check = { lines: [{ id: 'a', item_id: 'd1', section_id: 's1', qty: 1, unit_price: 300, modifiers: [], status: 'sent' }], discounts: [] }
  assert.equal(itemCoverProblem(rules, check, ['a'], 600), 'The voucher takes off at most £3.00 here')
  assert.equal(itemCoverProblem(rules, check, ['a', 'a'], 600), 'Pick each dish once')
  assert.equal(itemCoverProblem(rules, check, ['a', 'a'], 300), 'Pick each dish once')
  assert.equal(itemCoverProblem(rules, check, ['a'], 300), null)
})

test('the words: a voucher in a line, and every status', () => {
  assert.equal(voucherText(moneyVoucher()), 'Gift voucher ...8RWC, £30.00 left')
  assert.equal(voucherText(itemVoucher()), 'Gift voucher ...8RWC: Tea for two')
  assert.equal(voucherText(itemVoucher({ uses_left: 0 })), 'Gift voucher ...8RWC: Tea for two (used)')
  assert.equal(voucherText(moneyVoucher({ code_hint: null, voucher_no: 'V00000018' })), 'Gift voucher V00000018, £30.00 left')
  for (const s of ['inactive', 'pending', 'active', 'frozen', 'used', 'expired', 'cancelled']) assert.ok(STATUS_WORDS[s], s)
})

// ── The voucher record in the office (V2) ───────────────────────────────────

test('the amount a design sells for: one of its amounts or in its open range; an item voucher at its price', () => {
  const money = normaliseProduct({ amounts: [2500, 5000], open: { min: 1000, max: 20000 } }, 'money')
  assert.equal(saleAmountProblem(money, 'money', 2500), null)
  assert.equal(saleAmountProblem(money, 'money', 1234), null, 'in the open range')
  assert.equal(saleAmountProblem(money, 'money', 20001), 'Pick £25, £50 or an amount from £10 to £200')
  assert.equal(saleAmountProblem(money, 'money', 0), 'Pick an amount')
  assert.equal(saleAmountProblem(money, 'money', 12.5), 'Pick an amount')
  const fixed = normaliseProduct({ amounts: [2500] }, 'money')
  assert.equal(saleAmountProblem(fixed, 'money', 3000), 'Pick £25')
  assert.equal(saleAmountProblem(normaliseProduct({}, 'money'), 'money', 3000), 'This design has no amounts yet')
  const item = normaliseProduct({ amounts: [4500], item: { label: 'Tea', item_ids: [uuid()] } }, 'item')
  assert.equal(saleAmountProblem(item, 'item', 4500), null)
  assert.equal(saleAmountProblem(item, 'item', 5000), 'An item voucher sells at its price, £45')
})

test('which office actions each status allows: cancelled allows only forget; pending and a card not sold only cancel, recipient and forget; print once sold', () => {
  const allowed = v => ACTIONS.filter(a => !actionProblem(v, a, AT))
  assert.deepEqual(allowed(moneyVoucher()), ['extend', 'recipient', 'reissue', 'adjust', 'cancel', 'freeze', 'forget', 'print', 'resend'])
  assert.deepEqual(allowed(moneyVoucher({ status: 'frozen' })), ['extend', 'recipient', 'reissue', 'adjust', 'cancel', 'unfreeze', 'forget', 'print'])
  assert.deepEqual(allowed(moneyVoucher({ status: 'used', balance_pence: 0 })), ['recipient', 'adjust', 'cancel', 'forget', 'print'])
  assert.deepEqual(allowed(moneyVoucher({ status: 'expired', balance_pence: 0 })), ['extend', 'recipient', 'reissue', 'adjust', 'cancel', 'forget', 'print'])
  // Past its expiry before the sweep wrote it: no hold, but extend puts it right.
  assert.deepEqual(allowed(moneyVoucher({ expires_at: '2027-01-01T00:00:00Z' })), ['extend', 'recipient', 'reissue', 'adjust', 'cancel', 'forget', 'print'])
  assert.deepEqual(allowed(moneyVoucher({ status: 'cancelled' })), ['forget'])
  assert.deepEqual(allowed(moneyVoucher({ status: 'pending' })), ['recipient', 'cancel', 'forget'])
  // A printed card not sold yet (V4): its batch's files print it, never one card from the office.
  assert.deepEqual(allowed(moneyVoucher({ status: 'inactive', form: 'card', balance_pence: 0 })), ['recipient', 'cancel', 'forget'])
  assert.equal(actionProblem(moneyVoucher({ status: 'cancelled' }), 'extend', AT), 'This voucher was cancelled')
  assert.equal(actionProblem(moneyVoucher({ status: 'frozen' }), 'freeze', AT), 'This voucher is on hold already')
  assert.equal(actionProblem(moneyVoucher(), 'unfreeze', AT), 'This voucher isn\'t on hold')
  assert.equal(actionProblem(moneyVoucher(), 'unicorn', AT), 'Unknown action')
  assert.equal(actionProblem(moneyVoucher({ status: 'inactive', form: 'card' }), 'print', AT), 'This card hasn\'t been sold yet: its batch\'s print files print it')
  assert.equal(actionProblem(moneyVoucher({ status: 'pending' }), 'print', AT), 'This voucher isn\'t active yet')
  assert.equal(actionProblem(moneyVoucher({ status: 'cancelled' }), 'print', AT), 'This voucher was cancelled')
})

test('an adjust past the balance takes what is left and records the rest as lost; an item voucher is used whole', () => {
  const v = moneyVoucher()                    // £30.00 left of £50
  assert.deepEqual(adjustSplit(v, -1000), { amount: -1000, lost: 0, after: 2000, uses: 0, back: 0, back_uses: 0 })
  assert.deepEqual(adjustSplit(v, -3000), { amount: -3000, lost: 0, after: 0, uses: 0, back: 0, back_uses: 0 })
  assert.deepEqual(adjustSplit(v, -4500), { amount: -3000, lost: 1500, after: 0, uses: 0, back: 0, back_uses: 0 }, 'an offline spend of £45 found later')
  assert.deepEqual(adjustSplit(moneyVoucher({ balance_pence: 0 }), -2000), { amount: 0, lost: 2000, after: 0, uses: 0, back: 0, back_uses: 0 })
  assert.deepEqual(adjustSplit(v, 500), { amount: 500, lost: 0, after: 3500, uses: 0, back: 0, back_uses: 0 })
  const item = itemVoucher()
  assert.deepEqual(adjustSplit(item, -4500), { amount: -4500, lost: 0, after: 0, uses: -1, back: 0, back_uses: 0 })
  assert.deepEqual(adjustSplit(itemVoucher({ balance_pence: 0, uses_left: 0 }), -4500), { amount: 0, lost: 4500, after: 0, uses: 0, back: 0, back_uses: 0 })

  assert.equal(adjustProblem(v, -4500, { at: AT }), null, 'past the balance is allowed: the rest is recorded as lost')
  assert.equal(adjustProblem(v, 0, { at: AT }), 'Say how much to add or take off')
  assert.equal(adjustProblem(v, 1.5, { at: AT }), 'Say how much to add or take off')
  assert.equal(adjustProblem(v, MAX_PENCE, { at: AT }), 'A voucher holds £100,000 at most')
  assert.equal(adjustProblem(moneyVoucher({ expires_at: '2027-01-01T00:00:00Z' }), 500, { at: AT }), 'This voucher has expired: extend it first')
  assert.equal(adjustProblem(moneyVoucher({ status: 'expired', balance_pence: 0 }), -500, { at: AT }), null, 'a late offline spend on an expired voucher is recorded')
  assert.equal(adjustProblem(moneyVoucher({ status: 'used', balance_pence: 0 }), 500, { at: AT }), null, 'a correction on a used voucher')
  assert.equal(adjustProblem(moneyVoucher({ status: 'cancelled' }), -500, { at: AT }), 'This voucher was cancelled')
  assert.equal(adjustProblem(item, 500, { at: AT }), 'An item voucher is used whole: nothing can be added to it')
  assert.equal(adjustProblem(item, -2000, { at: AT }), 'An item voucher is used whole: take off its whole value, £45.00')
  assert.equal(adjustProblem(item, -4500, { at: AT }), null)
})

test('extend: a real date after today and after the expiry it has, within 5 years, on the venue\'s calendar', () => {
  const v = moneyVoucher({ expires_at: '2027-11-30T10:00:00Z' })
  const at = '2027-01-10T12:00:00Z'
  assert.equal(extendProblem(v, '2028-02-29', { at }), null)
  assert.equal(extendProblem(v, '2027-02-30', { at }), 'Pick the new expiry date')
  assert.equal(extendProblem(v, '30/11/2028', { at }), 'Pick the new expiry date')
  assert.equal(extendProblem(v, '2027-11-30', { at }), 'It lasts until 30 Nov 2027 now: pick a later date')
  assert.equal(extendProblem(v, '2032-01-11', { at }), 'Pick a date within 5 years of today')
  assert.equal(extendProblem(v, '2032-01-10', { at }), null)
  // Expired: any date after today puts it back.
  const lapsed = moneyVoucher({ status: 'expired', balance_pence: 0, expires_at: '2026-12-01T10:00:00Z' })
  assert.equal(extendProblem(lapsed, '2027-01-10', { at }), 'Pick a date after today')
  assert.equal(extendProblem(lapsed, '2027-01-11', { at }), null)
  assert.equal(extendProblem(moneyVoucher({ status: 'used', balance_pence: 0 }), '2028-01-01', { at }), 'This voucher has been used: nothing is left to extend')
  // Today on the venue's calendar: 23:30 UTC on 10 Jan is 11 Jan in Tokyo.
  assert.equal(extendProblem(lapsed, '2027-01-11', { at: '2027-01-10T23:30:00Z', tz: 'Asia/Tokyo' }), 'Pick a date after today')
})

test('the last second of a local day, a local month and the day an instant falls on', () => {
  assert.equal(dayEnd('2027-06-30', 'Europe/London').toISOString(), '2027-06-30T22:59:59.000Z', 'BST')
  assert.equal(dayEnd('2027-12-31', 'Europe/London').toISOString(), '2027-12-31T23:59:59.000Z')
  assert.equal(localDay(dayEnd('2027-06-30', 'Europe/London'), 'Europe/London'), '2027-06-30')
  assert.equal(localDay('2026-04-30T23:30:00Z', 'Europe/London'), '2026-05-01')
  assert.equal(localDay('2026-04-30T23:30:00Z', 'Nowhere/Atall'), '2026-04-30', 'an unknown zone counts in UTC')
  const may = monthWindow('2026-05-01T00:30:00+01:00', 'Europe/London')
  assert.equal(may.from.toISOString(), '2026-04-30T23:00:00.000Z')
  assert.equal(may.to.toISOString(), '2026-05-31T23:00:00.000Z')
  const dec = monthWindow('2026-12-15T12:00:00Z', 'Europe/London')
  assert.equal(dec.to.toISOString(), '2027-01-01T00:00:00.000Z', 'December runs to the new year')
  assert.equal(dayWords('2027-11-30'), '30 Nov 2027')
  assert.equal(dayWords('2027-06-30T23:30:00Z', 'Europe/London'), '1 Jul 2027')
})

test('every history kind has its words, and value kinds and notes are apart', () => {
  for (const k of [...VALUE_KINDS, ...NOTE_KINDS]) assert.ok(HISTORY_WORDS[k], k)
  assert.equal(VALUE_KINDS.filter(k => NOTE_KINDS.includes(k)).length, 0)
})

// ── V2 review fixes ─────────────────────────────────────────────────────────

test('a voucher can be spent all through the last day it shows, as an extended one is', () => {
  // Sold at 14:05 in London: the office prints 30 Nov 2027 as the last day it can be spent.
  const expires = expiryFor({ validity_months: 12 }, '2026-11-30T14:05:00Z', null, { tz: 'Europe/London' })
  assert.equal(localDay(expires, 'Europe/London'), '2027-11-30')
  assert.equal(expires.toISOString(), dayEnd('2027-11-30', 'Europe/London').toISOString(), 'the same instant as an extend to that day')
  const v = moneyVoucher({ expires_at: expires.toISOString() })
  const dinner = '2027-11-30T19:00:00Z'
  assert.equal(voucherState(v, dinner), 'active', 'dinner on the last day')
  assert.equal(spendProblem(v, { channel: 'till', at: dinner }), null)
  assert.equal(voucherState(v, '2027-12-01T00:00:00Z'), 'expired', 'the next day')
  assert.equal(spendProblem(v, { channel: 'till', at: '2027-12-01T00:00:00Z' }), 'This voucher expired on 30 Nov 2027')
  // Moving it to the end of the day it shows is no extension at all.
  assert.equal(extendProblem(v, '2027-11-30', { at: '2027-01-10T12:00:00Z' }), 'It lasts until 30 Nov 2027 now: pick a later date')
})

test('a spend found on an expired voucher comes out of what expired, so an extend never gives it back', () => {
  const issue = { kind: 'issue', amount_pence: 5000, uses: 0 }
  const expire = { kind: 'expire', amount_pence: -5000, uses: 0 }
  assert.deepEqual(lapsedValue([issue]), { amount: 0, uses: 0 }, 'never expired')
  assert.deepEqual(lapsedValue([issue, expire]), { amount: 5000, uses: 0 })
  assert.deepEqual(lapsedValue([issue, expire, { kind: 'reinstate', amount_pence: 2000, uses: 0 }]), { amount: 3000, uses: 0 })
  assert.deepEqual(lapsedValue([issue, expire, { kind: 'reinstate', amount_pence: 5000, uses: 0 }, { kind: 'adjust', amount_pence: -1000, uses: 0 }]),
    { amount: 0, uses: 0 }, 'put back whole')
  // Expired again after an extend: the extend put the first back, so only the second is left.
  assert.deepEqual(lapsedValue([issue, expire, { kind: 'reinstate', amount_pence: 5000 }, { kind: 'expire', amount_pence: -1500 }]), { amount: 1500, uses: 0 })
  // £30 lapsed, then a £5 refund given back and expired again at once (creditVoucher()): Extend puts all £35 back.
  const redeem = { kind: 'redeem', amount_pence: -2000, uses: 0 }
  assert.deepEqual(lapsedValue([issue, redeem, { kind: 'expire', amount_pence: -3000 }, { kind: 'credit', amount_pence: 500 }, { kind: 'expire', amount_pence: -500 }]),
    { amount: 3500, uses: 0 })
  // An item voucher used, its dish taken off after the date (its use back, active), then swept: its one use lapsed.
  assert.deepEqual(lapsedValue([{ kind: 'issue', amount_pence: 4500, uses: 1 }, { kind: 'redeem', amount_pence: -4500, uses: -1 },
    { kind: 'credit', amount_pence: 4500, uses: 1 }, { kind: 'expire', amount_pence: -4500, uses: -1 }]), { amount: 4500, uses: 1 })
  // A spend found later came out of it first: the rest of both expiries stays.
  assert.deepEqual(lapsedValue([issue, { kind: 'expire', amount_pence: -3000 }, { kind: 'reinstate', amount_pence: 1000 }, { kind: 'expire', amount_pence: -500 }]),
    { amount: 2500, uses: 0 })

  const lapsed = moneyVoucher({ status: 'expired', balance_pence: 0, expires_at: '2027-01-01T00:00:00Z' })
  // £20 taken on an offline till the day before it expired with £50 on it.
  assert.deepEqual(adjustSplit(lapsed, -2000, { lapsed: { amount: 5000, uses: 0 } }),
    { amount: -2000, lost: 0, after: 0, uses: 0, back: 2000, back_uses: 0 })
  // More than expired: what expired covers part, the rest is lost.
  assert.deepEqual(adjustSplit(lapsed, -7000, { lapsed: { amount: 5000, uses: 0 } }),
    { amount: -5000, lost: 2000, after: 0, uses: 0, back: 5000, back_uses: 0 })
  // Nothing of it left to cover: all lost, as before.
  assert.deepEqual(adjustSplit(lapsed, -2000, { lapsed: { amount: 0, uses: 0 } }),
    { amount: 0, lost: 2000, after: 0, uses: 0, back: 0, back_uses: 0 })
  // An active voucher never takes from an expiry; a plus never does.
  assert.deepEqual(adjustSplit(moneyVoucher(), -4500, { lapsed: { amount: 5000, uses: 0 } }),
    { amount: -3000, lost: 1500, after: 0, uses: 0, back: 0, back_uses: 0 })
  assert.equal(adjustSplit(lapsed, 500, { lapsed: { amount: 5000, uses: 0 } }).back, 0)
  // An item voucher used offline before it expired: its use comes back for it, then goes.
  const item = itemVoucher({ status: 'expired', balance_pence: 0, uses_left: 0, expires_at: '2027-01-01T00:00:00Z' })
  assert.deepEqual(adjustSplit(item, -4500, { lapsed: { amount: 4500, uses: 1 } }),
    { amount: -4500, lost: 0, after: 0, uses: -1, back: 4500, back_uses: 1 })
})

test('nothing is added to a voucher past its expiry, whatever its status; a used one can then be extended first', () => {
  const past = { expires_at: '2027-01-01T00:00:00Z' }      // AT is 10 Jan 2027
  const words = 'This voucher has expired: extend it first'
  assert.equal(adjustProblem(moneyVoucher({ ...past, status: 'used', balance_pence: 0 }), 1000, { at: AT }), words)
  assert.equal(adjustProblem(moneyVoucher({ ...past, status: 'frozen', balance_pence: 2000 }), 1000, { at: AT }), words)
  assert.equal(adjustProblem(moneyVoucher({ ...past, status: 'expired', balance_pence: 0 }), 1000, { at: AT }), words)
  assert.equal(adjustProblem(moneyVoucher({ ...past, status: 'used', balance_pence: 0 }), -1000, { at: AT }), null, 'a spend found later still is')
  // The advice can be followed: a used voucher past its expiry can be extended, one still in date can't.
  assert.equal(actionProblem(moneyVoucher({ ...past, status: 'used', balance_pence: 0 }), 'extend', AT), null)
  assert.equal(extendProblem(moneyVoucher({ ...past, status: 'used', balance_pence: 0 }), '2027-03-01', { at: AT }), null)
  assert.equal(actionProblem(moneyVoucher({ status: 'used', balance_pence: 0 }), 'extend', AT), 'This voucher has been used: nothing is left to extend')
  assert.equal(actionProblem(moneyVoucher({ ...past, status: 'used', balance_pence: 0 }), 'reissue', AT), 'This voucher has been used')
  // Once extended, the correction goes on.
  assert.equal(adjustProblem(moneyVoucher({ status: 'used', balance_pence: 0, expires_at: '2027-03-01T23:59:59Z' }), 1000, { at: AT }), null)
})

test('a code is never searched for, whole or mistyped: only its last 4 are', () => {
  const code = codeFrom(values(5))
  const shown = formatCode(code)
  assert.deepEqual(searchText(shown), { q: codeHint(code), code: 'whole' })
  assert.deepEqual(searchText(qrText(code)), { q: codeHint(code), code: 'whole' })
  // One character wrong: the check character fails, and the text is still never sent.
  const wrong = (code[0] === 'X' ? 'Y' : 'X') + code.slice(1)
  assert.equal(parseVoucherCode(wrong), null)
  assert.deepEqual(searchText(formatCode(wrong)), { q: codeHint(code), code: 'partial' })
  assert.deepEqual(searchText(wrong.toLowerCase()), { q: codeHint(code), code: 'partial' })
  // The check character left off, or one character more: still a code.
  assert.equal(searchText(code.slice(0, 15)).code, 'partial')
  assert.equal(searchText(code.slice(0, 15)).q, code.slice(11, 15))
  assert.equal(searchText(code + '7').code, 'partial')
  assert.equal(searchText(formatCode(code.slice(0, 12))).code, 'partial')
  assert.equal(searchText(qrText(wrong)).code, 'partial', 'a QR read wrong')
  // Every mistyped code of a batch, with or without dashes or spaces, goes as its last 4 only.
  for (let seed = 0; seed < 300; seed++) {
    const c = codeFrom(values(seed))
    const at = seed % 16
    const typo = c.slice(0, at) + CODE_ALPHABET[(CODE_ALPHABET.indexOf(c[at]) + 1 + (seed % 31)) % 32] + c.slice(at + 1)
    for (const typed of [typo, formatCode(typo), typo.replace(/(.{4})/g, '$1 ').trim()]) {
      const s = searchText(typed)
      assert.ok(s.code, typed)
      assert.equal(s.q.length, 4, typed)
    }
  }
  // Not codes: sent as typed.
  for (const text of ['Bea Buyer', 'Bartholomew Smith', 'O\'Neill', 'V00000133', 'v0000013', '133', 'bea@zqx.test', '8RWC', 'Anne-Marie Smith-Jones', 'ML1.123456789']) {
    assert.deepEqual(searchText(text), { q: text, code: null }, text)
    assert.equal(looksLikeCode(text), false, text)
  }
  assert.deepEqual(searchText('  Bea  '), { q: 'Bea', code: null })
})

test('a code inside free text: ordinary reasons with numbers pass, codes whole or near are found', () => {
  // Reasons as people give them: numbers, dates, years, references and phone numbers are not codes.
  for (const text of [
    'Extended by 30 days', 'Guest asked on 12 Dec', 'Lost in post 2026', 'Guest asked for 3 more months',
    'Card was lost, guest has receipt 12/12/2026', 'Booked 14 Dec 2026 for a party of 12', 'Refund agreed by manager on 2026-12-22',
    'Duplicate sale V00000018 cancelled', 'Order 12345 was charged twice', 'Called 020 7946 0958 and confirmed',
    'Sent back 2026 Mrs Day', 'Guest asked, ref ORD-2026-12-22', 'Goodwill: 6 weeks, staff error', 'Christmas closure 24-26 Dec',
    'Extended to 31 March 2027 as agreed with the area manager', 'bea@zqx.test asked', 'ML1.123456789 is a loyalty card',
    'Responsibilities handed over', 'Paid 25.50 cash at till 3', 'Promo XMAS25 not applied', '8RWC', '', null,
  ]) assert.equal(codeInText(text), false, String(text))
  // The digit-free code pinned (about 1 in 400 have no digit): the case the whole-value rule missed.
  const plain = codeFrom([10, 15, 20, 25, 30, 13, 18, 23, 28, 11, 16, 21, 26, 31, 14])
  assert.equal(plain, 'AFMSYDJQWBGNTZEB')
  assert.equal(looksLikeCode('It says ' + formatCode(plain)), false, 'the one-value rule, given a sentence')
  for (const text of ['It says ' + formatCode(plain), 'It says ' + plain + '.', 'code ' + plain.toLowerCase(), '"' + formatCode(plain).replace(/-/g, ' ') + '"']) {
    assert.equal(codeInText(text), true, text)
  }
  for (const sep of ['.', '/', '_', ' - ', '  ']) assert.equal(codeInText('It says ' + formatCode(plain).replace(/-/g, sep)), true, sep)
  assert.equal(codeInText('Paid in 2026. Sent back'), false)
  assert.equal(codeInText('Scanned ' + qrText('anything')), true, 'the QR text')
  assert.equal(codeInText('scan: mv1.K7QD'), true)
  // Every code of a batch, whole and near (a character wrong, missing or extra), in every way it is written.
  const near = (c, seed) => {
    const at = seed % 16
    const ch = CODE_ALPHABET[(CODE_ALPHABET.indexOf(c[at]) + 1 + (seed % 31)) % 32]
    return [c.slice(0, at) + ch + c.slice(at + 1), c.slice(0, at) + c.slice(at + 1), c.slice(0, at) + ch + c.slice(at)]
  }
  for (let seed = 0; seed < 400; seed++) {
    const c = codeFrom(values(seed))
    for (const x of [c, ...near(c, seed)]) {
      for (const written of [x, x.toLowerCase(), formatCode(x), formatCode(x).toLowerCase(), formatCode(x).replace(/-/g, ' ')]) {
        assert.equal(codeInText('It says ' + written + ', thanks'), true, written)
      }
    }
  }
  // A whole code typed with O for 0 and I or L for 1.
  const code = codeFrom(values(3))
  assert.equal(codeInText('code ' + code.replace(/0/g, 'O').replace(/1/g, 'I')), true)
})

test('a value as a card shows it, and a day on the venue\'s calendar', async () => {
  const { moneyShort, dayText } = await import('../vouchers.js')
  assert.equal(moneyShort(5000), '£50')
  assert.equal(moneyShort(100000), '£1,000')
  assert.equal(moneyShort(1250), '£12.50')
  assert.equal(moneyShort(161250), '£1,612.50', 'pence and thousands together (wave 2 merge fixes)')
  assert.equal(moneyShort(-550), '£-5.50')
  assert.equal(moneyShort(null), '£0')
  assert.equal(dayText('2027-06-30T23:30:00Z'), '1 Jul 2027', 'London by default')
  assert.equal(dayText('2027-06-30T23:30:00Z', 'UTC'), '30 Jun 2027')
  assert.equal(dayText('2027-06-30T23:30:00Z', 'Not/AZone'), '30 Jun 2027', 'an unknown zone counts in UTC')
})

test('what is left against what it sold for never contradicts itself (wave 2 merge fixes)', async () => {
  const { leftWords } = await import('../vouchers.js')
  assert.equal(typeof leftWords, 'function', 'one wording rule for the list and the drawer')
  assert.equal(leftWords(3750, 5000), 'left of £50')
  assert.equal(leftWords(5000, 5000), 'left of £50', 'all of it left')
  assert.equal(leftWords(0, 2500), 'left of £25', 'used up')
  // An adjust added past what it sold for: no "£30 left of £25".
  assert.equal(leftWords(3000, 2500), 'left (sold for £25)')
  assert.equal(leftWords(8500, 7500), 'left (sold for £75)')
  assert.equal(leftWords(100500, 100000), 'left (sold for £1,000)')
  assert.equal(leftWords(1300, 1250), 'left (sold for £12.50)')
})

// ── Printed card batches (step V4) ──────────────────────────────────────────

test('a batch is 1 to 1000 cards, in files of 100: which cards each part holds', () => {
  assert.equal(BATCH_MAX, 1000)
  assert.equal(BATCH_PART, 100)
  assert.equal(batchParts(1), 1)
  assert.equal(batchParts(100), 1)
  assert.equal(batchParts(101), 2)
  assert.equal(batchParts(1000), 10)
  assert.deepEqual(partCards(250, 1), { from: 1, to: 100 })
  assert.deepEqual(partCards(250, 3), { from: 201, to: 250 })
  assert.equal(partCards(250, 4), null, 'a part it hasn\'t got')
  assert.equal(partCards(250, 0), null)
  assert.equal(partCards(250, 1.5), null)
  assert.deepEqual(partCards(7, 1), { from: 1, to: 7 })
})

test('which designs can have printed cards: sold and spent at the till, not retired; a fixed value is one it sells for', () => {
  const design = (product = {}, extra = {}) => ({ kind: 'money', status: 'on_sale', product: { amounts: [2500, 5000], open: { min: 1000, max: 20000 }, ...product }, ...extra })
  assert.equal(batchProblem(design()), null, 'the value set at the sale')
  assert.equal(batchProblem(design(), { value_pence: 5000 }), null)
  assert.equal(batchProblem(design(), { value_pence: 1500 }), null, 'inside its open range')
  assert.equal(batchProblem(design(), { value_pence: 25000 }), 'Pick £25, £50 or an amount from £10 to £200')
  assert.equal(batchProblem(design({}, { status: 'draft' })), null, 'cards can be made before a design goes on sale')
  assert.equal(batchProblem(design({}, { status: 'retired' })), 'This design is retired: put it back on sale, or pick another')
  assert.equal(batchProblem(design({ sell: { web: true, till: false, office: true } })), 'Printed cards are sold at the till: tick Till under where this design is sold')
  assert.equal(batchProblem(design({ spend: { till: false, kiosk: true, online: true } })), 'Printed cards are spent at the till: tick Till under where this design can be spent')
  assert.equal(batchProblem(design({ amounts: [], open: null })), 'Add an amount to the design first, or let buyers type one')
  assert.equal(batchProblem(null), 'Pick a design')
  const item = { kind: 'item', status: 'on_sale', product: { amounts: [4500], item: { label: 'Tea', item_ids: [uuid()] } } }
  assert.equal(batchProblem(item), null)
  assert.equal(batchProblem(item, { value_pence: 4500 }), 'An item voucher\'s cards show what they buy: they have no value of their own')
})

test('emails (V5): whose address a voucher goes to, and a gift\'s buyer gets no code', () => {
  assert.deepEqual(EMAIL_KINDS, ['buyer', 'recipient', 'resend'])
  for (const k of EMAIL_KINDS) assert.ok(EMAIL_KIND_WORDS[k], k)
  const gift = moneyVoucher({ buyer_email_hash: 'b', recipient_email_hash: 'r' })
  const forMe = moneyVoucher({ buyer_email_hash: 'b' })
  const handed = moneyVoucher({ buyer_email_hint: 'b***@x.test', recipient_name: 'Sam' })
  assert.equal(holderRole(gift), 'recipient')
  assert.equal(holderRole(forMe), 'buyer')
  assert.equal(holderRole(handed), 'buyer', 'the office\'s view (hints) too: a gift with no recipient email is handed over by the buyer')
  assert.equal(holderRole(moneyVoucher()), null)
  assert.equal(emailShowsCode(gift, 'recipient'), true)
  assert.equal(emailShowsCode(gift, 'buyer'), false, 'D15: the buyer of a gift emailed to someone else gets a receipt')
  assert.equal(emailShowsCode(forMe, 'buyer'), true, 'bought for themselves: the voucher itself')
  assert.equal(emailShowsCode(handed, 'buyer'), true)
})

test('a gift that went to its recipient never goes to the buyer, even once the recipient is forgotten (D15; V5 review fixes)', () => {
  // The recipient's email cleared (forgotten, or taken off) after the gift went to them.
  const went = moneyVoucher({ buyer_email_hash: 'b', buyer_email_hint: 'a***@x.test', sent_to_recipient: true })
  assert.equal(holderRole(went), null, 'nobody: the buyer is never the holder of a gift that reached its recipient')
  assert.equal(emailShowsCode(went, 'buyer'), false, 'the buyer\'s email carries no code')
  assert.equal(resendProblem(went, AT), GIFT_SENT_WORDS)
  // A new email for the recipient on file again: theirs.
  assert.equal(holderRole({ ...went, recipient_email_hash: 'r2' }), 'recipient')
  // Not sent yet (a gift waiting for its send date) with the recipient's email taken off: the buyer hands it over.
  assert.equal(holderRole(moneyVoucher({ buyer_email_hash: 'b' })), 'buyer')
})

test('a queued email goes, waits while the voucher is on hold, or is given up (V5 review fixes)', () => {
  assert.equal(emailProblem(moneyVoucher(), AT), null)
  assert.deepEqual(emailProblem(moneyVoucher({ status: 'frozen' }), AT), { wait: EMAIL_HELD }, 'on hold: held back, not given up')
  assert.deepEqual(emailProblem(moneyVoucher({ status: 'frozen', expires_at: '2027-01-01T00:00:00Z' }), AT), { wait: EMAIL_HELD },
    'on hold past its date: it waits for the office (unfreeze, extend)')
  assert.deepEqual(emailProblem(moneyVoucher({ status: 'cancelled' }), AT), { give_up: 'The voucher was cancelled' })
  assert.deepEqual(emailProblem(moneyVoucher({ status: 'pending' }), AT), { give_up: 'The voucher isn\'t active' })
  assert.deepEqual(emailProblem(moneyVoucher({ status: 'used', balance_pence: 0 }), AT), { give_up: 'The voucher was used before the email went' })
  assert.deepEqual(emailProblem(moneyVoucher({ expires_at: '2027-01-01T00:00:00Z' }), AT), { give_up: 'The voucher expired before the email went' })
  assert.deepEqual(emailProblem(null, AT), { give_up: 'The voucher is gone' })
  // The job and Send again agree: whatever an email waits for or gives up on, Send again refuses too.
  for (const over of [{ status: 'frozen' }, { status: 'cancelled' }, { status: 'pending' }, { status: 'used', balance_pence: 0 }]) {
    assert.ok(resendProblem(moneyVoucher({ recipient_email_hash: 'r', ...over }), AT), JSON.stringify(over))
  }
})

test('a gift goes at the send hour on its send date in the selling venue\'s time, across the clock change', () => {
  assert.equal(deliverAt('2027-03-27', 9, 'Europe/London').toISOString(), '2027-03-27T09:00:00.000Z', 'GMT')
  assert.equal(deliverAt('2027-03-28', 9, 'Europe/London').toISOString(), '2027-03-28T08:00:00.000Z', 'the clocks went forward that night: 09:00 BST')
  assert.equal(deliverAt('2026-10-25', 9, 'Europe/London').toISOString(), '2026-10-25T09:00:00.000Z', 'back to GMT that night')
  assert.equal(deliverAt('2026-12-24', 7, 'Australia/Sydney').toISOString(), '2026-12-23T20:00:00.000Z', 'another zone, another hour')
  assert.equal(deliverAt('2026-12-24', 9, 'Not/AZone').toISOString(), '2026-12-24T09:00:00.000Z', 'an unknown zone counts in UTC')
})

test('a send date: a real day from today to 12 months ahead, on the venue\'s calendar', () => {
  const at = '2026-11-30T23:30:00Z'          // already 1 Dec in Sydney
  assert.equal(sendDateProblem('2026-11-30', { at }), null, 'today in London')
  assert.equal(sendDateProblem('2026-11-29', { at }), 'Pick today or a later day')
  assert.equal(sendDateProblem('2026-11-30', { at, tz: 'Australia/Sydney' }), 'Pick today or a later day', 'yesterday in Sydney')
  assert.equal(sendDateProblem('2027-11-30', { at }), null)
  assert.equal(sendDateProblem('2027-12-01', { at }), 'Pick a day within 12 months')
  for (const bad of ['2027-02-30', '30/11/2026', '', null]) assert.equal(sendDateProblem(bad, { at }), 'Pick the day to send it', String(bad))
})

test('send again (Use): an active voucher with an address on file, not before a gift\'s send date', () => {
  const v = (over = {}) => moneyVoucher({ recipient_email_hash: 'r', ...over })
  assert.equal(resendProblem(v(), AT), null)
  assert.equal(resendProblem(moneyVoucher(), AT), 'There is no email address on file for this voucher')
  assert.equal(resendProblem(v({ status: 'frozen' }), AT), 'This voucher is on hold')
  assert.equal(resendProblem(v({ status: 'used', balance_pence: 0 }), AT), 'This voucher has been used')
  assert.equal(resendProblem(v({ expires_at: '2027-01-01T00:00:00Z' }), AT), 'This voucher has expired', 'past its expiry before the sweep wrote it')
  assert.equal(resendProblem(v({ status: 'cancelled' }), AT), 'This voucher was cancelled')
  assert.equal(resendProblem(v({ status: 'pending' }), AT), 'This voucher isn\'t active yet')
  const later = v({ deliver_on: '2027-02-14', deliver_at: '2027-02-14T09:00:00Z' })
  assert.equal(resendProblem(later, AT), 'It is emailed on 14 Feb 2027: it can be sent again after that')
  assert.equal(resendProblem({ ...later, delivered_at: '2027-01-09T09:00:00Z' }, AT), null, 'delivered early: it can go again')
  assert.equal(resendProblem(later, '2027-02-14T09:00:01Z'), null, 'once its time has come')
})

// ── Step V6: the sequencer's check ──────────────────────────────────────────

// VENUE is the venue of the spendProblem tests above.
const CHECK = '01JCHECKAAAAAAAAAAAAAAAAAA'
const ev = (type, payload, over = {}) => ({ id: 'e-' + type + '-1', type, payload, venue_id: VENUE, check_id: CHECK, ...over })
const holdRow = (over = {}) => ({
  id: uuid(), voucher_id: uuid(), kind: 'money', amount_pence: 1500, uses: 0, channel: 'till', venue_id: VENUE, check_id: CHECK,
  payment_id: 'pay-1', line_ids: [], status: 'reserved', used_event_id: null,
  // Long past its time: the sequencer never looks (releasing late holds is the job's).
  reserved_at: '2020-01-01T10:00:00Z', expires_at: '2020-01-01T12:00:00Z', ...over,
})
const giftPayment = (over = {}) => ({ id: 'pay-1', tender: GIFT_TENDER, amount: 1500, voucher_hold_id: 'h-1', ...over })

test('voucherNeed: a gift voucher payment and an item voucher discount need a hold, a voucher sold its issue, a sale refund its vouchers', () => {
  const checks = { [CHECK]: { id: CHECK, lines: [] } }
  const pay = voucherNeed(ev('payment.added', { payment: giftPayment() }), checks)
  assert.deepEqual([pay.kind, pay.id, pay.payment.amount, pay.check.id], ['hold', 'h-1', 1500, CHECK])
  assert.equal(voucherNeed(ev('payment.added', { payment: { id: 'p', tender: 'cash', amount: 100 } }), checks), null, 'cash needs nothing')
  assert.equal(voucherNeed(ev('payment.added', { payment: giftPayment({ voucher_hold_id: undefined }) }), checks).id, null,
    'a gift voucher payment without a hold still needs one (and finds none)')
  const disc = voucherNeed(ev('discount.applied', { discount: { id: 'd', scope: 'line', line_ids: ['l1'], type: 'amount', value: 900, voucher_hold_id: 'h-2' } }), checks)
  assert.deepEqual([disc.kind, disc.id, disc.discount.value], ['hold', 'h-2', 900])
  assert.equal(voucherNeed(ev('discount.applied', { discount: { id: 'd', scope: 'check', type: 'percent', value: 10, loyalty_redemption_id: 'r' } }), checks), null,
    'a loyalty reward is loyalty\'s')
  const sold = voucherNeed(ev('voucher.added', { voucher: { id: 'i-1', kind: 'money', form: 'digital', amount: 5000, vat_rate: null } }), checks)
  assert.deepEqual([sold.kind, sold.id, sold.voucher.amount], ['issue', 'i-1', 5000])
  const refund = voucherNeed(ev('refund.added', { refund: { id: 'r', tender: 'cash', amount: 5000, voucher_ids: ['v1'] } }), checks)
  assert.deepEqual([refund.kind, refund.voucher_ids, refund.refund.amount], ['sale_refund', ['v1'], 5000])
  assert.equal(voucherNeed(ev('refund.added', { refund: { id: 'r', tender: 'cash', amount: 500 } }), checks), null, 'a plain refund')
  assert.equal(voucherNeed(ev('refund.added', { refund: { id: 'r', tender: 'cash', amount: 500, voucher_ids: [] } }), checks), null)
  for (const type of ['check.opened', 'line.added', 'check.closed', 'payment.voided']) assert.equal(voucherNeed(ev(type, {}), checks), null, type)
  assert.equal(voucherNeed(null, checks), null)
})

test('voucherProblem: a gift voucher payment\'s hold judged by its ids, amount and status, never the clock', () => {
  const e = ev('payment.added', { payment: giftPayment() })
  const need = voucherNeed(e, {})
  assert.equal(voucherProblem(e, need, holdRow()), null, 'reserved, past its expires_at: still good (the job hasn\'t released it)')
  assert.equal(voucherProblem(e, need, null), 'This gift voucher wasn\'t found: scan it again')
  assert.equal(voucherProblem(e, need, holdRow({ venue_id: uuid() })), 'This gift voucher was taken out at another venue')
  assert.equal(voucherProblem(e, need, holdRow({ check_id: '01JOTHERAAAAAAAAAAAAAAAAAA' })), 'This gift voucher was taken out for another check')
  assert.equal(voucherProblem(e, need, holdRow({ payment_id: 'pay-2' })), 'This gift voucher was taken out for another payment')
  assert.equal(voucherProblem(e, need, holdRow({ amount_pence: 1499 })), 'The gift voucher holds £14.99, not £15.00')
  assert.equal(voucherProblem(e, voucherNeed(ev('payment.added', { payment: giftPayment({ tip: 100 }) }), {}), holdRow()), 'A gift voucher takes no tip')
  assert.equal(voucherProblem(e, need, holdRow({ kind: 'item', uses: 1 })), 'This gift voucher is for a dish: take it off the dish, not as a payment')
  assert.equal(voucherProblem(e, need, holdRow({ status: 'released' })), 'This gift voucher was put back: scan it again')
  assert.equal(voucherProblem(e, need, holdRow({ status: 'used', used_event_id: 'another' })), 'This gift voucher has already been used')
  assert.equal(voucherProblem(e, need, holdRow({ status: 'used', used_event_id: e.id })), null, 'the same event sent again finds its own hold used')
  assert.equal(voucherProblem(e, need, holdRow({ status: 'used', used_event_id: null })), 'This gift voucher can\'t be used now')
  assert.equal(voucherProblem(e, null, null), null, 'nothing needed')
})

test('voucherProblem: an item voucher\'s discount matches its hold\'s lines and value', () => {
  const discount = (over = {}) => ({ id: 'd', scope: 'line', line_ids: ['l2', 'l1'], type: 'amount', value: 2400, name: 'Gift voucher: Pad Thai for two', voucher_hold_id: 'h', ...over })
  const row = (over = {}) => holdRow({ kind: 'item', uses: 1, amount_pence: 2400, payment_id: null, line_ids: ['l1', 'l2'], ...over })
  const judge = (d, r) => { const e = ev('discount.applied', { discount: d }); return voucherProblem(e, voucherNeed(e, {}), r) }
  assert.equal(judge(discount(), row()), null, 'the same lines in another order')
  assert.equal(judge(discount({ line_ids: ['l1'] }), row()), 'The gift voucher was taken out for other dishes')
  assert.equal(judge(discount({ line_ids: ['l1', 'l1'] }), row()), 'The gift voucher was taken out for other dishes', 'a line twice is never the same lines')
  assert.equal(judge(discount({ line_ids: ['l1', 'l3'] }), row()), 'The gift voucher was taken out for other dishes')
  assert.equal(judge(discount({ value: 2500 }), row()), 'The gift voucher takes off £24.00, not £25.00')
  assert.equal(judge(discount({ comp: true }), row()), 'The discount doesn\'t match the gift voucher')
  assert.equal(judge(discount({ scope: 'check' }), row()), 'The discount doesn\'t match the gift voucher')
  assert.equal(judge(discount({ type: 'percent' }), row()), 'The discount doesn\'t match the gift voucher')
  assert.equal(judge(discount(), holdRow()), 'This gift voucher is money: take it as a payment')
})

test('voucherProblem: a voucher sold matches its issue (kind, form, amount, VAT), replayed by the same event', () => {
  const sold = (over = {}) => ({ id: 'i-1', design_id: 'd-1', kind: 'item', form: 'digital', amount: 2500, vat_rate: 20, name: 'Pad Thai for two', ...over })
  const issue = (over = {}) => ({
    id: 'i-1', voucher_id: uuid(), design_id: 'd-1', kind: 'item', form: 'digital', amount_pence: 2500, vat_rate: '20.00',
    venue_id: VENUE, check_id: CHECK, status: 'reserved', event_id: null, expires_at: '2020-01-01T12:00:00Z', ...over,
  })
  const judge = (v, row, over = {}) => { const e = ev('voucher.added', { voucher: v }, over); return voucherProblem(e, voucherNeed(e, {}), row) }
  assert.equal(judge(sold(), issue()), null, 'numeric(5,2) comes back as text: 20 is 20.00')
  assert.equal(judge(sold(), null), 'This voucher sale wasn\'t found: sell it again')
  assert.equal(judge(sold({ amount: 2000 }), issue()), 'The voucher sale is £25.00, not £20.00')
  assert.equal(judge(sold({ vat_rate: 0 }), issue()), 'The voucher\'s VAT doesn\'t match its sale', 'a wrong rate never reaches the Z')
  assert.equal(judge(sold({ vat_rate: null }), issue()), 'The voucher\'s VAT doesn\'t match its sale')
  assert.equal(judge(sold({ kind: 'money', vat_rate: null }), issue()), 'The voucher doesn\'t match the sale that was taken out')
  assert.equal(judge(sold({ form: 'card' }), issue()), 'The voucher doesn\'t match the sale that was taken out')
  assert.equal(judge(sold({ design_id: 'd-2' }), issue()), 'The voucher sale is for another design')
  assert.equal(judge(sold({ kind: 'money', vat_rate: null, amount: 5000 }), issue({ kind: 'money', vat_rate: null, amount_pence: 5000 })), null, 'money: no VAT either side')
  assert.equal(judge(sold(), issue({ check_id: '01JOTHERAAAAAAAAAAAAAAAAAA' })), 'This voucher sale was taken out for another check')
  assert.equal(judge(sold(), issue({ venue_id: uuid() })), 'This voucher sale was taken out at another venue')
  assert.equal(judge(sold(), issue({ status: 'released' })), 'This voucher sale was taken off: sell it again')
  assert.equal(judge(sold(), issue({ status: 'on_check', event_id: 'e-voucher.added-1' })), null, 'the same event sent again')
  assert.equal(judge(sold(), issue({ status: 'on_check', event_id: 'another' })), 'This voucher is on the check already')
  assert.equal(judge(sold(), issue({ status: 'done', event_id: null })), 'This voucher sale can\'t be put on the check now')
})

test('voucherProblem: a sale refund names vouchers sold on this check, whole and with nothing reserved, for their value', () => {
  const v = (over = {}) => ({
    id: uuid(), status: 'active', kind: 'money', face_value_pence: 5000, balance_pence: 5000, uses_left: null, sold_check_id: CHECK,
    code_hint: '8RWC', live_holds: 0, refund_event_id: null, ...over,
  })
  const a = v()
  const b = v({ kind: 'item', face_value_pence: 2500, balance_pence: 2500, uses_left: 1, code_hint: 'Q7KD' })
  const judge = (ids, amount, list, over = {}) => {
    const e = ev('refund.added', { refund: { id: 'r', tender: 'card', amount, voucher_ids: ids } }, over)
    return voucherProblem(e, voucherNeed(e, {}), { vouchers: list })
  }
  assert.equal(judge([a.id, b.id], 7500, [a, b]), null)
  assert.equal(judge([a.id, b.id], 5000, [a, b]), 'The refund must be £75.00, what the vouchers were sold for')
  assert.equal(judge([a.id, a.id], 10000, [a]), 'Name each voucher once')
  assert.equal(judge([a.id], 5000, []), 'A voucher on this refund wasn\'t found')
  assert.equal(judge([a.id], 5000, [{ ...a, sold_check_id: '01JOTHERAAAAAAAAAAAAAAAAAA' }]), 'Voucher ...8RWC wasn\'t sold on this check')
  assert.equal(judge([a.id], 5000, [{ ...a, balance_pence: 4999 }]), 'Voucher ...8RWC has been spent from: it can\'t be refunded')
  assert.equal(judge([b.id], 2500, [{ ...b, uses_left: 0, status: 'used', balance_pence: 0 }]), 'Voucher ...Q7KD isn\'t active, so it can\'t be refunded')
  assert.equal(judge([a.id], 5000, [{ ...a, live_holds: 1 }]), 'Voucher ...8RWC is being used on a check: take it off first')
  assert.equal(judge([a.id], 5000, [{ ...a, status: 'frozen' }]), 'Voucher ...8RWC isn\'t active, so it can\'t be refunded')
  assert.equal(judge([a.id], 5000, [{ ...a, status: 'cancelled', balance_pence: 0 }]), 'Voucher ...8RWC was cancelled already')
  assert.equal(judge([a.id], 5000, [{ ...a, status: 'cancelled', balance_pence: 0, refund_event_id: 'e-refund.added-1' }]), null,
    'the same event sent again finds the voucher it cancelled')
})

test('saleProblem: the till sells a design on sale there, valid at its venue, for an amount it sells for', () => {
  const design = (over = {}, product = {}) => ({
    id: uuid(), kind: 'money', status: 'on_sale',
    product: { amounts: [2500, 5000], open: { min: 1000, max: 20000 }, venue_ids: null, sell: { web: true, till: true, office: true }, spend: { till: true, kiosk: true, online: true }, ...product },
    ...over,
  })
  assert.equal(saleProblem(design(), { venue_id: VENUE, amount: 5000 }), null)
  assert.equal(saleProblem(design(), { venue_id: VENUE, amount: 1234 }), null, 'in the open range')
  assert.equal(saleProblem(design(), { venue_id: VENUE, amount: 500 }), saleAmountProblem(design().product, 'money', 500))
  assert.equal(saleProblem(null, { amount: 5000 }), 'Pick a design')
  assert.equal(saleProblem(design({ status: 'draft' }), { amount: 5000 }), 'This design isn\'t on sale')
  assert.equal(saleProblem(design({}, { sell: { web: true, till: false, office: true } }), { amount: 5000 }), 'This design isn\'t sold at the till')
  assert.equal(saleProblem(design({}, { venue_ids: [uuid()] }), { venue_id: VENUE, amount: 5000 }), 'This design can\'t be used at this venue, so it isn\'t sold here')
  assert.equal(saleProblem(design({}, { venue_ids: [VENUE] }), { venue_id: VENUE, amount: 5000 }), null)
  assert.equal(saleProblem(design({}, { spend: { till: false, kiosk: true, online: true } }), { form: 'card', amount: 5000 }),
    'Printed cards are spent at the till: tick Till under where this design can be spent')
  assert.equal(saleProblem(design({}, { spend: { till: false, kiosk: true, online: true } }), { form: 'digital', amount: 5000 }), null)
  const item = design({ kind: 'item' }, { amounts: [2500], open: null, item: { label: 'Pad Thai for two', item_ids: [uuid()], qty: 2 }, spend: { till: true } })
  assert.equal(saleProblem(item, { amount: 2500 }), null)
  assert.equal(saleProblem(item, { amount: 2000 }), 'An item voucher sells at its price, £25')
  // W1: the website and the office are named places too (they were "here").
  assert.equal(saleProblem(design({}, { sell: { web: false, till: true, office: true } }), { channel: 'web', amount: 5000 }), 'This design isn\'t sold on the website')
  assert.equal(saleProblem(design({}, { sell: { web: true, till: true, office: false } }), { channel: 'office', amount: 5000 }), 'This design isn\'t sold from the office')
  // The design part alone (the till's Sell sheet lists what passes it, review fix F11): the sale's own first words.
  for (const [d, ctx] of [
    [null, {}], [design({ status: 'draft' }), {}], [design({}, { sell: { web: true, till: false, office: true } }), {}],
    [design({}, { venue_ids: [uuid()] }), { venue_id: VENUE }], [design(), { venue_id: VENUE }],
  ]) {
    const no = saleDesignProblem(d, { channel: 'till', ...ctx })
    if (no) assert.equal(saleProblem(d, { channel: 'till', amount: 5000, ...ctx }), no)
    else assert.equal(saleProblem(d, { channel: 'till', amount: 5000, ...ctx }), null)
  }
  assert.equal(saleDesignProblem(design({}, { venue_ids: [VENUE] }), { channel: 'till', venue_id: VENUE }), null)
  assert.equal(saleDesignProblem(design({}, { amounts: [], open: null }), { channel: 'till' }), null, 'amounts are the sale\'s part')
})

// ── Selling on the website (step W1) ────────────────────────────────────────

const webDesign = (over = {}, product = {}) => ({
  id: uuid(), kind: 'money', status: 'on_sale',
  product: { amounts: [2500, 5000], open: { min: 1000, max: 20000 }, venue_ids: null, sell: { web: true, till: true, office: true }, spend: { till: true, kiosk: true, online: true }, ...product },
  ...over,
})
const gift = (over = {}) => ({
  amount_pence: 5000, for_me: false, recipient: { name: 'Sam Lee', email: 'sam@example.com' }, from_name: 'Alex', message: 'Happy birthday',
  deliver_on: null, buyer: { name: 'Alex Kay', email: 'alex@example.com' }, consent: { terms: true, marketing: false }, ...over,
})

test('purchaseProblem: a website purchase in the order the shop asks, each with the field it is about', () => {
  const d = webDesign()
  const at = new Date('2026-11-30T12:00:00Z')
  const tz = 'Europe/London'
  const why = (design, p) => purchaseProblem(design, p, { at, tz })
  assert.equal(why(d, gift()), null)
  assert.equal(why(d, gift({ for_me: true, recipient: null })), null, 'for themselves: no recipient')
  assert.equal(why(d, gift({ amount_pence: 1234 })), null, 'an amount in the open range')
  assert.deepEqual(why(null, gift()), { field: 'design', words: 'Pick a gift voucher' })
  assert.equal(why(webDesign({ status: 'draft' }), gift()).field, 'design')
  assert.equal(why(webDesign({}, { sell: { web: false, till: true, office: true } }), gift()).words, 'This gift voucher isn\'t on sale on the website just now')
  assert.deepEqual(why(d, gift({ amount_pence: 500 })), { field: 'amount', words: saleAmountProblem(d.product, 'money', 500) })
  assert.equal(why(d, gift({ amount_pence: undefined })).field, 'amount')
  assert.equal(why(d, gift({ recipient: { name: ' ', email: 'sam@example.com' } })).field, 'recipient_name')
  assert.equal(why(d, gift({ recipient: { name: 'Sam', email: 'not an email' } })).field, 'recipient_email')
  assert.equal(why(d, gift({ recipient: null })).field, 'recipient_name', 'a gift needs its recipient')
  // A send date from today to 12 months ahead, on the selling venue's calendar (D8, D25).
  assert.equal(why(d, gift({ deliver_on: '2026-11-30' })), null, 'today')
  assert.equal(why(d, gift({ deliver_on: '2027-11-30' })), null, '12 months ahead')
  assert.deepEqual(why(d, gift({ deliver_on: '2027-12-01' })), { field: 'deliver_on', words: 'Pick a day within 12 months' })
  assert.deepEqual(why(d, gift({ deliver_on: '2026-11-29' })), { field: 'deliver_on', words: 'Pick today or a later day' })
  assert.equal(why(d, gift({ deliver_on: '30/11/2026' })).field, 'deliver_on')
  // On a day chosen and its date cleared: never sent at once (W2 review fixes). Null or left out is now.
  assert.deepEqual(why(d, gift({ deliver_on: '' })), { field: 'deliver_on', words: 'Pick the day to send it' })
  assert.equal(why(d, gift({ deliver_on: null })), null, 'now')
  assert.equal(why(d, gift({ for_me: true, recipient: null, deliver_on: '' })), null, 'for themselves: no send date asked for')
  assert.deepEqual(why(d, gift({ for_me: true, recipient: null, deliver_on: '2026-12-25' })),
    { field: 'deliver_on', words: 'A send date is for a gift: a voucher for you is emailed to you straight away' })
  assert.equal(why(d, gift({ from_name: 'x'.repeat(NAME_MAX + 1) })).field, 'from_name')
  assert.equal(why(d, gift({ message: 'x'.repeat(MESSAGE_MAX) })), null)
  assert.equal(why(d, gift({ message: 'x'.repeat(MESSAGE_MAX + 1) })).field, 'message')
  assert.equal(why(d, gift({ buyer: { name: '', email: 'alex@example.com' } })).field, 'buyer_name')
  assert.equal(why(d, gift({ buyer: { name: 'Alex', email: 'alex@' } })).field, 'buyer_email')
  assert.equal(why(d, gift({ buyer: null })).field, 'buyer_name')
  assert.deepEqual(why(d, gift({ consent: { terms: false, marketing: true } })), { field: 'terms', words: 'Tick the box to agree to the terms' })
  assert.equal(why(d, gift({ consent: undefined })).field, 'terms')
  // An item voucher sells at its price, whatever amount is sent.
  const item = webDesign({ kind: 'item' }, { amounts: [2500], open: null, item: { label: 'Pad Thai for two', item_ids: [uuid()], qty: 2 }, spend: { till: true } })
  assert.equal(why(item, gift({ amount_pence: undefined })), null)
  assert.equal(why(item, gift({ amount_pence: 2000 })).field, 'amount')
})

test('webRefundProblem: a paid website sale whose voucher was never spent, nothing being spent from it now', () => {
  const sale = (over = {}) => ({ channel: 'web', status: 'paid', gateway_ref: 'pi_1', stripe_account: 'acct_1', ...over })
  const v = (over = {}) => ({ code_hint: '8RWC', status: 'active', spent: false, live_holds: 0, ...over })
  assert.equal(webRefundProblem(sale(), [v()]), null)
  assert.equal(webRefundProblem(sale(), [v({ status: 'frozen' })]), null, 'on hold')
  assert.equal(webRefundProblem(sale(), [v({ status: 'expired' })]), null, 'expired unspent: the office may give it back')
  assert.equal(webRefundProblem(sale(), [v({ status: 'cancelled' })]), null, 'cancelled unspent')
  assert.equal(webRefundProblem(null, []), 'Sale not found')
  assert.match(webRefundProblem(sale({ channel: 'office' }), [v()]), /paid outside Macaroonie/)
  assert.equal(webRefundProblem(sale({ status: 'refunded' }), [v()]), 'This sale has been refunded already')
  assert.match(webRefundProblem(sale({ status: 'disputed' }), [v()]), /dispute/)
  assert.equal(webRefundProblem(sale({ status: 'pending' }), [v({ status: 'pending' })]), 'Only a paid sale can be refunded')
  assert.equal(webRefundProblem(sale({ status: 'expired' }), [v({ status: 'cancelled' })]), 'Only a paid sale can be refunded')
  assert.equal(webRefundProblem(sale({ stripe_account: null }), [v()]), 'This sale has no card payment to refund')
  assert.equal(webRefundProblem(sale(), []), 'This sale has no voucher')
  assert.equal(webRefundProblem(sale(), [v({ spent: true })]), 'Voucher ...8RWC has been spent from: only an unused voucher is refunded')
  assert.equal(webRefundProblem(sale(), [v({ status: 'used', spent: true })]), 'Voucher ...8RWC has been spent from: only an unused voucher is refunded')
  assert.match(webRefundProblem(sale(), [v({ live_holds: 1 })]), /being spent at a till or kiosk right now/)
})

test('the Sales tab\'s filter: given-up sales are the never-paid statuses, and every status can be asked for (review fixes)', () => {
  assert.deepEqual(GIVEN_UP_SALES, ['failed', 'expired'])
  for (const st of GIVEN_UP_SALES) assert.ok(SALE_STATUSES.includes(st))
  for (const st of SALE_STATUSES) assert.ok(SALE_FILTERS.includes(st), st)
  assert.ok(SALE_FILTERS.includes('given_up') && SALE_FILTERS.includes('all'))
  // A sale that was ever paid is never given up: the default list keeps it.
  for (const st of ['paid', 'refunded', 'partially_refunded', 'disputed', 'pending']) assert.ok(!GIVEN_UP_SALES.includes(st), st)
})

test('disputeOutcome: lost cancels, won or an inquiry closed puts the voucher back, open waits', () => {
  assert.equal(disputeOutcome('lost'), 'lost')
  assert.equal(disputeOutcome('won'), 'won')
  assert.equal(disputeOutcome('warning_closed'), 'won')
  for (const open of ['needs_response', 'under_review', 'warning_needs_response', 'warning_under_review', undefined]) assert.equal(disputeOutcome(open), null)
})

test('website sale limits and words', () => {
  assert.deepEqual(PURCHASE_TRIES, { ip: 5, ip_minutes: 60, email: 3, email_hours: 24 }, 'D27')
  assert.equal(PENDING_SALE_MINUTES, 30)
  for (const s of SALE_STATUSES) assert.ok(SALE_STATUS_WORDS[s], s + ' has words')
})

// ── The balance look-up and the guest's account (step W3) ───────────────────

test('the look-up rule (D15): the holder sees it all, a gift\'s buyer the value before it goes and the status after, nobody else anything', () => {
  const at = new Date('2026-12-01T12:00:00Z')
  const base = { status: 'active', activated_at: '2026-11-30T10:00:00Z', buyer_email_hash: 'b', recipient_email_hash: 'r', deliver_at: null, delivered_at: null, sent_to_recipient: false }
  // A gift: the recipient is the holder; the buyer sees the status and expiry once it has gone, and
  // until then the value and where it is (review fixes: "gone" is sent, never only its time come).
  assert.equal(lookupShows(base, 'recipient', at), 'holder')
  assert.equal(lookupShows(base, 'buyer', at), 'gift_waiting', 'no send date, its email not gone yet')
  assert.equal(lookupShows({ ...base, delivered_at: '2026-12-01T10:00:00Z' }, 'buyer', at), 'gift_sent')
  assert.equal(lookupShows(base, null, at), null, 'no email matched: the one answer')
  // A gift for a day still to come: the buyer sees the value and the day; sent (or delivered) it is status only.
  const later = { ...base, deliver_at: '2026-12-12T09:00:00Z' }
  assert.equal(lookupShows(later, 'buyer', at), 'gift_waiting')
  assert.equal(lookupShows({ ...later, delivered_at: '2026-12-01T10:00:00Z' }, 'buyer', at), 'gift_sent')
  assert.equal(lookupShows({ ...later, sent_to_recipient: true }, 'buyer', at), 'gift_sent')
  assert.equal(lookupShows(later, 'buyer', new Date('2026-12-12T09:00:00Z')), 'gift_waiting', 'the send time passed, the email not gone yet')
  assert.equal(lookupShows({ ...later, status: 'cancelled' }, 'buyer', at), 'gift_waiting', 'cancelled before it went: never "it went"')
  assert.equal(lookupShows(later, 'recipient', at), 'holder')
  // Bought for themselves (no recipient email): the buyer is the holder.
  const mine = { ...base, recipient_email_hash: null }
  assert.equal(lookupShows(mine, 'buyer', at), 'holder')
  // A gift that went to its recipient, whose email was cleared since: never the buyer's again (holderRole() null).
  assert.equal(lookupShows({ ...mine, sent_to_recipient: true }, 'buyer', at), 'gift_sent')
  // Not sold (never activated, as the table makes them): nothing, whoever asks.
  for (const status of ['pending', 'inactive']) {
    assert.equal(lookupShows({ ...base, status, activated_at: null }, 'recipient', at), null, status)
    assert.equal(lookupShows({ ...mine, status, activated_at: null }, 'buyer', at), null, status)
  }
  // Ended vouchers still answer their holder (used, expired, cancelled, on hold).
  for (const status of ['used', 'expired', 'cancelled', 'frozen']) assert.equal(lookupShows({ ...base, status }, 'recipient', at), 'holder', status)
  assert.equal(lookupShows(null, 'buyer', at), null)
})

test('a gift waits for its send time only while it is live and not sent', () => {
  const at = new Date('2026-12-01T12:00:00Z')
  const v = { status: 'active', deliver_at: '2026-12-02T09:00:00Z' }
  assert.equal(giftWaiting(v, at), true)
  assert.equal(giftWaiting({ ...v, status: 'frozen' }, at), true, 'its email waits while it is on hold')
  assert.equal(giftWaiting({ ...v, deliver_at: null }, at), false, 'no send date: sent when sold')
  assert.equal(giftWaiting({ ...v, status: 'used' }, at), false)
  assert.equal(giftWaiting({ ...v, delivered_at: at.toISOString() }, at), false)
})

test('look-up tries and words (docs/VOUCHERS.md 13)', () => {
  assert.deepEqual(LOOKUP_TRIES.ip, { max: 10, minutes: 60 })
  assert.deepEqual(LOOKUP_TRIES.code, { max: 5, minutes: 1440 })
  assert.deepEqual(LOOKUP_TRIES.tenant, { max: 200, minutes: 60, lock_minutes: 15 })
  assert.match(LOOKUP_WRONG, /code and email/)
})

// ── W3 review fixes (30 Nov 2026) ───────────────────────────────────────────
// Read through the module object, so the rules above still run on a tree without these.
import * as V from '../vouchers.js'

test('a gift has gone only once its email went; where it is, for its buyer', () => {
  const at = new Date('2026-12-01T12:00:00Z')
  const gift = { status: 'active', activated_at: '2026-11-30T10:00:00Z', recipient_email_hash: 'r', buyer_email_hash: 'b', deliver_at: null, delivered_at: null, sent_to_recipient: false, expires_at: '2027-12-01T23:59:59Z' }
  assert.equal(V.giftSent(gift), false)
  assert.equal(V.giftSent({ ...gift, delivered_at: at.toISOString() }), true)
  assert.equal(V.giftSent({ ...gift, sent_to_recipient: true }), true)
  const later = { ...gift, deliver_at: '2026-12-12T09:00:00Z' }
  assert.equal(V.giftDelivery(later, at), 'waiting')
  assert.equal(V.giftDelivery(gift, at), 'sending', 'its time came, its email is going')
  assert.equal(V.giftDelivery({ ...gift, status: 'frozen' }, at), 'held', 'its email waits while it is on hold')
  assert.equal(V.giftDelivery({ ...gift, sent_to_recipient: true }, at), 'sent')
  for (const status of ['cancelled', 'used']) assert.equal(V.giftDelivery({ ...later, status }, at), 'not_sent', status)
  assert.equal(V.giftDelivery({ ...gift, expires_at: '2026-11-30T23:59:59Z' }, at), 'not_sent', 'past its date before it went')
  assert.equal(V.giftDelivery({ ...gift, recipient_email_failed: true }, at), 'not_sent', 'its email gave up')
  assert.equal(V.giftDelivery({ ...gift, recipient_email_failed: true, sent_to_recipient: true }, at), 'sent')
  // The words.
  const tz = 'Europe/London'
  assert.equal(V.giftDeliveryWords(later, at, tz), 'Sending on 12 Dec 2026')
  assert.equal(V.giftDeliveryWords(gift, at, tz), 'On its way')
  assert.equal(V.giftDeliveryWords({ ...gift, delivered_at: '2026-11-29T09:00:00Z' }, at, tz), 'Sent on 29 Nov 2026')
  assert.equal(V.giftDeliveryWords({ ...later, status: 'cancelled' }, at, tz), 'Not sent: it was cancelled')
  assert.match(V.giftDeliveryWords({ ...gift, recipient_email_failed: true }, at, tz), /didn't go through/)
  assert.match(V.giftDeliveryWords({ ...gift, status: 'frozen' }, at, tz), /on hold/)
})

test('a gift attaches to its recipient once it has gone, or is going; never one cancelled, used or expired before it went', () => {
  const at = new Date('2026-12-01T12:00:00Z')
  const gift = { status: 'active', activated_at: '2026-11-30T10:00:00Z', recipient_email_hash: 'r', buyer_email_hash: 'b', deliver_at: null, delivered_at: null, sent_to_recipient: false, expires_at: '2027-12-01T23:59:59Z' }
  assert.equal(V.giftGone(gift, at), true, 'no send date: going now')
  assert.equal(V.giftGone({ ...gift, deliver_at: '2026-12-12T09:00:00Z' }, at), false, 'a birthday one never early')
  assert.equal(V.giftGone({ ...gift, deliver_at: '2026-11-30T09:00:00Z' }, at), true)
  assert.equal(V.giftGone({ ...gift, status: 'frozen' }, at), false, 'on hold: its email waits, and so does the attach')
  for (const status of ['cancelled', 'used', 'expired']) {
    assert.equal(V.giftGone({ ...gift, status }, at), false, status + ' before it went')
    assert.equal(V.giftGone({ ...gift, status, sent_to_recipient: true }, at), true, status + ' after it went')
  }
  assert.equal(V.giftGone({ ...gift, expires_at: '2026-11-30T23:59:59Z' }, at), false, 'past its date before it went')
  // The account the voucher attaches to: the recipient's email once it has gone, the buyer's with no recipient.
  assert.equal(V.attachesTo(gift, 'r', at), true)
  assert.equal(V.attachesTo({ ...gift, status: 'cancelled' }, 'r', at), false)
  assert.equal(V.attachesTo(gift, 'b', at), false, 'never a gift to its buyer')
  const mine = { ...gift, recipient_email_hash: null }
  assert.equal(V.attachesTo(mine, 'b', at), true)
  assert.equal(V.attachesTo({ ...mine, sent_to_recipient: true }, 'b', at), false, 'it went to a recipient forgotten since')
  assert.equal(V.attachesTo({ ...gift, holder_account_id: 'm1' }, 'r', at), false, 'held already')
  for (const status of ['pending', 'inactive']) assert.equal(V.attachesTo({ ...gift, status, activated_at: null }, 'r', at), false, status)
})

test('the account holding a voucher is its holder\'s own only by the holder\'s email, or by buying it for itself', () => {
  const gift = { recipient_email_hash: 'r', buyer_email_hash: 'b', holder_account_id: 'm1', buyer_account_id: null, holder_email_hash: 'r' }
  assert.equal(V.holderAccountIsOwn(gift), true, 'its email is the recipient\'s')
  assert.equal(V.holderAccountIsOwn({ ...gift, holder_email_hash: 'e' }), false, 'added with another email')
  assert.equal(V.holderAccountIsOwn({ ...gift, holder_email_hash: 'e', buyer_account_id: 'm1' }), false, 'its buyer\'s account, added with the recipient\'s email')
  const mine = { ...gift, recipient_email_hash: null, holder_email_hash: 'b' }
  assert.equal(V.holderAccountIsOwn(mine), true, 'bought for themselves, the buyer\'s email')
  assert.equal(V.holderAccountIsOwn({ ...mine, holder_email_hash: 'other', buyer_account_id: 'm1' }), true, 'bought for itself while signed in')
  assert.equal(V.holderAccountIsOwn({ ...mine, holder_email_hash: 'other' }), false)
  assert.equal(V.holderAccountIsOwn({ ...gift, holder_account_id: null }), false, 'nobody holds it')
  assert.equal(V.holderAccountIsOwn({ ...gift, recipient_email_hash: null, buyer_email_hash: null, sent_to_recipient: true }), false, 'its holder was forgotten')
})

test('what a guest is told about a voucher\'s date follows its state', () => {
  const at = new Date('2026-12-01T12:00:00Z')
  const v = { status: 'active', expires_at: '2027-11-30T23:59:59Z' }
  const tz = 'Europe/London'
  assert.equal(V.expiryWords(v, at, tz), 'Can be spent until 30 Nov 2027')
  assert.equal(V.expiryWords({ ...v, expires_at: '2026-11-30T23:59:59Z' }, at, tz), 'Expired on 30 Nov 2026')
  assert.equal(V.expiryWords({ ...v, status: 'expired', expires_at: '2026-11-30T23:59:59Z' }, at, tz), 'Expired on 30 Nov 2026')
  assert.equal(V.expiryWords({ ...v, status: 'frozen' }, at, tz), 'On hold: ask us about it. It runs until 30 Nov 2027')
  for (const status of ['used', 'cancelled']) assert.equal(V.expiryWords({ ...v, status }, at, tz), '', status)
  assert.equal(V.expiryWords({ status: 'active', expires_at: null }, at, tz), '')
})

// ── The wave 3 merge review fixes ───────────────────────────────────────────

test('a printed card sells at what its batch made it: its fixed value whatever the design offers now, in its own currency (wave 3 merge fixes)', () => {
  const design = (product = {}) => ({
    id: uuid(), kind: 'money', status: 'on_sale',
    product: { amounts: [2500, 5000], open: { min: 1000, max: 20000 }, venue_ids: null, sell: { web: true, till: true, office: true }, spend: { till: true, kiosk: true, online: true }, ...product },
  })
  const card = (over = {}) => moneyVoucher({ form: 'card', status: 'inactive', face_value_pence: 2500, balance_pence: 0, rules: {}, expires_at: null, ...over })
  const was = design()
  assert.equal(saleProblem(was, { venue_id: VENUE, currency: 'GBP', form: 'card', amount: 2500, card: card() }), null)
  // The office drops £25 and the open range after the cards were printed with £25.
  const now = design({ amounts: [5000], open: null })
  assert.equal(saleProblem(now, { venue_id: VENUE, form: 'card', amount: 2500 }), 'Pick £50', 'a £25 sale of the design is gone')
  assert.equal(saleProblem(now, { venue_id: VENUE, currency: 'GBP', form: 'card', amount: 2500, card: card() }), null, 'the printed £25 card still sells at £25')
  assert.equal(saleProblem(now, { venue_id: VENUE, currency: 'GBP', form: 'card', amount: 5000, card: card() }), 'This card is for £25: sell it for that')
  // A card with no value printed sells at an amount the design offers now.
  assert.equal(saleProblem(now, { venue_id: VENUE, currency: 'GBP', form: 'card', amount: 2500, card: card({ face_value_pence: 0 }) }), 'Pick £50')
  assert.equal(saleProblem(now, { venue_id: VENUE, currency: 'GBP', form: 'card', amount: 5000, card: card({ face_value_pence: 0 }) }), null)
  // The design's own rules still apply to every card.
  assert.equal(saleProblem({ ...now, status: 'retired' }, { form: 'card', amount: 2500, card: card() }), 'This design isn\'t on sale')
  // The card's currency is its batch's (D23): never sold at a venue that takes another.
  assert.equal(saleProblem(was, { venue_id: VENUE, currency: 'EUR', form: 'card', amount: 2500, card: card() }), 'This card is in GBP and can\'t be sold here')
  assert.equal(saleProblem(was, { venue_id: VENUE, currency: ' eur ', form: 'card', amount: 2500, card: card({ currency: 'EUR' }) }), null)
})

test('what is on a money voucher, as its holder sees it, and an amount with its sign written one way (wave 3 merge fixes)', async () => {
  const { balanceWords, signedMoney } = await import('../vouchers.js')
  assert.deepEqual(balanceWords(moneyVoucher({ balance_pence: 5000 })), { value: '£50', sub: '' }, 'untouched')
  assert.deepEqual(balanceWords(moneyVoucher({ balance_pence: 3000 })), { value: '£30', sub: 'left of £50' })
  assert.deepEqual(balanceWords(moneyVoucher({ balance_pence: 6000 })), { value: '£60', sub: 'left (sold for £50)' }, 'value added in the office')
  assert.deepEqual(balanceWords(moneyVoucher({ status: 'used', balance_pence: 0 })), { value: '£0', sub: 'left of £50' }, 'used up: never its face value')
  assert.equal(signedMoney(5000), '+£50')
  assert.equal(signedMoney(-2500), '−£25')
  assert.equal(signedMoney(-161250), '−£1,612.50')
  assert.equal(signedMoney(0), '£0')
})

test('a new code goes to the holder\'s email only while an email can still go: an expired voucher\'s is shown once (wave 3 merge fixes)', async () => {
  const { reissueRole } = await import('../vouchers.js')
  assert.equal(reissueRole(moneyVoucher({ recipient_email_hash: 'r' }), AT), 'recipient')
  assert.equal(reissueRole(moneyVoucher({ buyer_email_hint: 'b***@x.test' }), AT), 'buyer')
  assert.equal(reissueRole(moneyVoucher({ status: 'frozen', recipient_email_hash: 'r' }), AT), 'recipient', 'on hold: it waits, then goes')
  assert.equal(reissueRole(moneyVoucher({ status: 'expired', balance_pence: 0, recipient_email_hash: 'r' }), AT), null)
  assert.equal(reissueRole(moneyVoucher({ expires_at: '2027-01-01T00:00:00Z', recipient_email_hash: 'r' }), AT), null, 'past its date before the sweep')
  assert.equal(reissueRole(moneyVoucher(), AT), null, 'no address on file')
  // On hold past its date: the email would wait, then be given up as expired once the hold came off.
  assert.equal(reissueRole(moneyVoucher({ status: 'frozen', expires_at: '2027-01-01T00:00:00Z', recipient_email_hash: 'r' }), AT), null, 'on hold past its date')
})

// ── The website steps' merge fixes (30 Nov 2026) ────────────────────────────

test('a voucher never sold (never activated) is nobody\'s and reads as never sold: the look-up and the attach know nothing of it (web merge fixes)', () => {
  const at = new Date('2026-12-01T12:00:00Z')
  const sold = { status: 'active', activated_at: '2026-11-30T10:00:00Z', buyer_email_hash: 'b', recipient_email_hash: null, deliver_at: null, delivered_at: null, sent_to_recipient: false, expires_at: '2027-12-01T23:59:59Z' }
  assert.equal(V.wasSold(sold), true)
  assert.equal(V.neverSold(sold), false)
  // A website purchase given up, a till's sale taken off, a waiting voucher the office cancelled: cancelled, never activated.
  const given = { ...sold, status: 'cancelled', activated_at: null }
  assert.equal(V.wasSold(given), false)
  assert.equal(V.neverSold(given), true)
  assert.equal(V.neverSold({ ...sold, status: 'cancelled' }), false, 'cancelled after it was sold: a cancelled voucher')
  assert.equal(V.neverSold({ ...given, status: 'pending' }), false, 'pending is being sold, not never sold')
  for (const v of [given, { ...given, status: 'pending' }, { ...given, status: 'inactive' }]) {
    assert.equal(lookupShows(v, 'buyer', at), null, v.status + ': the one answer')
    assert.equal(V.attachesTo(v, 'b', at), false, v.status + ': never attaches')
  }
  assert.equal(lookupShows(sold, 'buyer', at), 'holder')
  assert.equal(V.attachesTo(sold, 'b', at), true)
  assert.equal(lookupShows({ ...sold, status: 'cancelled' }, 'buyer', at), 'holder', 'sold, then cancelled: still its holder\'s to see')
})

test('a wrong amount is worded as the shop and the office show money: £25, never £25.00, and the last choice after "or" (web merge fixes)', () => {
  const money = normaliseProduct({ amounts: [2500, 5000], open: { min: 1000, max: 20000 } }, 'money')
  assert.equal(saleAmountProblem(money, 'money', 500), 'Pick £25, £50 or an amount from £10 to £200')
  assert.equal(saleAmountProblem(normaliseProduct({ amounts: [2500] }, 'money'), 'money', 3000), 'Pick £25')
  assert.equal(saleAmountProblem(normaliseProduct({ amounts: [2500, 5000, 1250] }, 'money'), 'money', 3000), 'Pick £25, £50 or £12.50')
  const item = normaliseProduct({ amounts: [4500], item: { label: 'Tea', item_ids: [uuid()] } }, 'item')
  assert.equal(saleAmountProblem(item, 'item', 5000), 'An item voucher sells at its price, £45')
  const design = { id: uuid(), kind: 'money', status: 'on_sale', product: { amounts: [2500, 5000], open: { min: 1000, max: 20000 }, sell: { web: true, till: true, office: true } } }
  assert.deepEqual(purchaseProblem(design, { amount_pence: 500, for_me: true }), { field: 'amount', words: 'Pick £25, £50 or an amount from £10 to £200' })
})
