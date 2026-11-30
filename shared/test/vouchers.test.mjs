// Gift voucher rules (shared/vouchers.js, gift vouchers step V1, migration
// 327): codes and their check character, the QR text and what a scan or a
// typed code is, voucher numbers, the settings and a design's product
// cleaned and checked, the rules a voucher keeps from its design, expiry
// from the later of activation and delivery, the one validity rule
// (voucherState, available leaving out a named hold, spendProblem in its
// order: frozen, printed cards at the till only, item order types), the
// item voucher's cover and the words.
// Run: node --test shared/test/

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CODE_ALPHABET, CODE_PREFIX, checkChar, codeFrom, normaliseCode, formatCode, codeHint, qrText, parseVoucherCode,
  voucherNo, validVoucherNo, normaliseVoucherNo, normaliseVoucherSettings, voucherSettingsProblems, DEFAULT_VOUCHER_TERMS,
  normaliseProduct, productProblems, itemVatText, rulesAtIssue, expiryFor, addMonths, voucherState, available,
  spendProblem, itemCoverProblem, voucherText, STATUS_WORDS, MIN_PENCE, MAX_PENCE, MAX_AMOUNTS,
} from '../vouchers.js'
import { parseCardCode, cardCode } from '../loyalty.js'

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
  const s = normaliseVoucherSettings({ accounts: false, validity_months: 99, send_hour: 30, email: { reply_to: 'not an email', from_name: 'x'.repeat(200) }, junk: 1 })
  assert.equal(s.accounts, false)
  assert.equal(s.validity_months, 60)
  assert.equal(s.send_hour, 23)
  assert.equal(s.email.reply_to, '')
  assert.equal(s.email.from_name.length, 80)
  assert.equal(s.junk, undefined)
  assert.equal(normaliseVoucherSettings({ validity_months: 0 }).validity_months, 1)
  assert.equal(normaliseVoucherSettings({ email: { reply_to: ' Hi@Example.com ' } }).email.reply_to, 'hi@example.com')
})

test('settings: a reply address that isn\'t one is a problem in words, never dropped quietly', () => {
  assert.deepEqual(voucherSettingsProblems({}), [])
  assert.deepEqual(voucherSettingsProblems({ email: { reply_to: '' } }), [])
  assert.deepEqual(voucherSettingsProblems({ email: { reply_to: ' Hi@Example.com ' } }), [])
  for (const bad of ['bookings@thaihouse', 'not an email', 'a@b', '@example.com']) {
    assert.deepEqual(voucherSettingsProblems({ email: { reply_to: bad } }), ['Replies go to isn\'t an email address: check it, or leave it empty'], bad)
  }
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

test('expiry runs from the later of activation and delivery, in calendar months', () => {
  const rules = { validity_months: 12 }
  assert.equal(expiryFor(rules, '2026-11-30T10:00:00Z').toISOString(), '2027-11-30T10:00:00.000Z')
  assert.equal(expiryFor(rules, '2026-11-30T10:00:00Z', '2026-12-12T09:00:00Z').toISOString(), '2027-12-12T09:00:00.000Z', 'a gift sent later')
  assert.equal(expiryFor(rules, '2026-12-20T10:00:00Z', '2026-12-12T09:00:00Z').toISOString(), '2027-12-20T10:00:00.000Z', 'activated after the send date')
  assert.equal(addMonths('2027-01-31T12:00:00Z', 1).toISOString(), '2027-02-28T12:00:00.000Z', 'the month\'s last day, not March')
  assert.equal(addMonths('2028-01-31T12:00:00Z', 1).toISOString(), '2028-02-29T12:00:00.000Z')
  assert.equal(addMonths('2026-03-15T00:00:00Z', 60).toISOString(), '2031-03-15T00:00:00.000Z')
})

test('expiry months are counted on the selling venue\'s calendar, not UTC\'s', () => {
  const london = { tz: 'Europe/London' }
  // Bought at 00:30 on 1 May (BST), which is still 30 Apr in UTC: 3 months is 1 Aug 00:30, not 31 Jul.
  assert.equal(expiryFor({ validity_months: 3 }, '2026-04-30T23:30:00Z', null, london).toISOString(), '2026-07-31T23:30:00.000Z')
  assert.equal(expiryFor({ validity_months: 2 }, '2026-06-30T23:30:00Z', null, london).toISOString(), '2026-08-31T23:30:00.000Z', '1 Sep 00:30 BST')
  // Across the clocks going back: 1 Jun 00:30 BST + 6 is 1 Dec 00:30 GMT.
  assert.equal(expiryFor({ validity_months: 6 }, '2026-05-31T23:30:00Z', null, london).toISOString(), '2026-12-01T00:30:00.000Z')
  // East of UTC: 1 Mar 00:30 in Berlin + 3 is 1 Jun 00:30 there.
  assert.equal(expiryFor({ validity_months: 3 }, '2027-02-28T23:30:00Z', null, { tz: 'Europe/Berlin' }).toISOString(), '2027-05-31T22:30:00.000Z')
  // A gift sent later counts from its local send time too.
  assert.equal(expiryFor({ validity_months: 1 }, '2026-01-10T12:00:00Z', '2026-03-31T23:30:00Z', london).toISOString(), '2026-04-30T23:30:00.000Z', '1 Apr 00:30 BST + 1 is 1 May')
  // The local month's last day: 31 Jan + 1 in London is 28 Feb; seconds are kept.
  assert.equal(addMonths('2027-01-31T23:59:30.250Z', 1, 'Europe/London').toISOString(), '2027-02-28T23:59:30.250Z')
  // London is the default, as for spendProblem(); UTC when asked.
  assert.equal(expiryFor({ validity_months: 3 }, '2026-04-30T23:30:00Z').toISOString(), '2026-07-31T23:30:00.000Z')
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

test('a value as a card shows it, and a day on the venue\'s calendar', async () => {
  const { moneyShort, dayText } = await import('../vouchers.js')
  assert.equal(moneyShort(5000), '£50')
  assert.equal(moneyShort(100000), '£1,000')
  assert.equal(moneyShort(1250), '£12.50')
  assert.equal(moneyShort(null), '£0')
  assert.equal(dayText('2027-06-30T23:30:00Z'), '1 Jul 2027', 'London by default')
  assert.equal(dayText('2027-06-30T23:30:00Z', 'UTC'), '30 Jun 2027')
  assert.equal(dayText('2027-06-30T23:30:00Z', 'Not/AZone'), '30 Jun 2027', 'an unknown zone counts in UTC')
})
