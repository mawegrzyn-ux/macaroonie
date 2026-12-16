// The gift voucher emails as guest email kinds (shared/emails/vouchers.js; the
// email designer's PR 3, docs/VOUCHERS.md 8, D15): which kind a row sends, the
// receipt never handed the code, the QR or the page, the card, the code and the
// rows. The registry's own checks are the emails area's
// (shared/test/emails-registry.test.mjs).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as mod from '../emails/vouchers.js'
import { KINDS } from '../emails/index.js'
import { designToMjml } from '../emailMjml.js'

const BRAND = { name: 'Thai Garden', legal_name: 'Thai Garden Ltd', origin: 'https://thaigarden.test', privacy_link: '/privacy', year: 2026, legal: ['Thai Garden Ltd'], colours: {} }

test('vouchers: which kind a row sends, the receipt never carries the code, the QR or the page (D15), the card and the rows', () => {
  const { GIFT_KIND, OWN_KIND, RECEIPT_KIND } = mod
  for (const id of [GIFT_KIND, OWN_KIND, RECEIPT_KIND]) {
    const k = KINDS[id]
    assert.deepEqual([k.venue, k.details, k.subject_fields], [false, 'required', ['brand']], id)
  }
  const at = new Date('2027-03-01T10:00:00Z')
  const v = {
    kind: 'money', voucher_no: 'V12345678', face_value_pence: 5000, balance_pence: 6000, expires_at: '2028-03-01T23:59:00Z',
    buyer_name: 'Bea Buyer', recipient_name: 'Ray Recipient', from_name: 'Bea', message: 'Happy <b>birthday</b>',
    recipient_email_hint: 'r***@x.test', buyer_email_hint: 'b***@x.test', rules: { spend: { till: true, online: true } },
    deliver_on_text: '2027-03-05', deliver_at: '2027-03-05T09:00:00Z', delivered_at: null,
  }
  // The rule: the buyer's copy of a gift emailed to someone else is the receipt; a gift with someone it is from, the gift.
  assert.equal(mod.kindFor({ kind: 'buyer', role: 'buyer', voucher: v }), RECEIPT_KIND)
  assert.equal(mod.kindFor({ kind: 'recipient', role: 'recipient', voucher: v }), GIFT_KIND)
  assert.equal(mod.kindFor({ kind: 'resend', role: 'recipient', voucher: v }), OWN_KIND)
  assert.equal(mod.kindFor({ kind: 'recipient', role: 'recipient', voucher: { ...v, from_name: null, buyer_name: null } }), OWN_KIND)
  const self = { ...v, recipient_email_hint: null, recipient_name: null }
  assert.equal(mod.kindFor({ kind: 'buyer', role: 'buyer', voucher: self }), OWN_KIND, 'bought for themselves: the voucher itself')
  // The receipt, handed a code, a page and a QR: none of them reaches it.
  const code = 'ABCDEFGHJKMNPQRS'
  const link = 'https://thai.test/v/' + 't'.repeat(32)
  const qr = 'https://thai.test/voucher-api/qr/' + 't'.repeat(32) + '.png'
  const rf = mod.fieldsFor({ kindId: RECEIPT_KIND, voucher: v, role: 'buyer', voucherLink: link, at })
  const rd = mod.detailsFor({ kindId: RECEIPT_KIND, voucher: v, fields: rf, code, qrUrl: qr, at })
  const k = KINDS[RECEIPT_KIND]
  const drawn = designToMjml({ kind: k, design: k.builtIn.design, subject: k.builtIn.subject, preheader: k.builtIn.preheader, brand: BRAND, fields: rf, details: rd })
  for (const s of [JSON.stringify(rf), JSON.stringify(rd), drawn.mjml, drawn.text]) {
    for (const secret of [code, 'ABCD-EFGH', 't'.repeat(32), '/v/', '/voucher-api/']) assert.ok(!s.includes(secret), 'no ' + secret + ' in the receipt')
  }
  assert.ok(!k.fields.some(f => /code|link|qr/.test(f.key) && !['site_link', 'privacy_link'].includes(f.key)), 'the receipt has no code, QR or page field')
  assert.deepEqual(rd.map(p => p.type), ['rows'])
  assert.deepEqual(rd[0].rows.map(r => [r.label, r.value]), [
    ['Voucher', 'V12345678'], ['Value', '£50'], ['For', 'Ray'], ['Sending on', '5 Mar 2027'], ['Can be spent until', '1 Mar 2028'],
  ], 'what was bought, the first name only, the send date still to come')
  assert.equal(rf.send_line, 'We\'ll email it to Ray on 5 Mar 2027.')
  const went = { ...v, delivered_at: '2027-03-05T09:00:10Z' }
  const wf = mod.fieldsFor({ kindId: RECEIPT_KIND, voucher: went, role: 'buyer', at })
  assert.equal(wf.send_line, 'We\'ve emailed it to Ray.')
  assert.equal(mod.detailsFor({ kindId: RECEIPT_KIND, voucher: went, fields: wf, at })[0].rows[3].label, 'Sent on')
  // The gift: what is on it now (the balance), the code formatted with the QR and the keep-it-safe line, the rows.
  const gf = mod.fieldsFor({ kindId: GIFT_KIND, voucher: v, role: 'recipient', voucherLink: link, at, venues: [{ id: 'a', name: 'Soho' }] })
  assert.deepEqual([gf.holder_first_name, gf.from_name, gf.value_words, gf.value_left, gf.voucher_link], ['Ray', 'Bea', '£60', 'left (sold for £50)', link])
  assert.equal(gf.message, 'Happy <b>birthday</b>', 'as typed: the renderer escapes it')
  assert.equal(gf.how_to_spend, 'Show the code or the QR code at the till or type the code at checkout when you order online.')
  const gd = mod.detailsFor({ kindId: GIFT_KIND, voucher: v, fields: gf, code, qrUrl: qr, at })
  assert.deepEqual(gd.map(p => p.type), ['card', 'code', 'rows'])
  assert.deepEqual([gd[0].value, gd[0].caption], ['£60', 'left (sold for £50)'])
  assert.deepEqual([gd[1].label, gd[1].code, gd[1].qr_url, gd[1].caption], ['Your code', 'ABCD-EFGH-JKMN-PQRS', qr, mod.KEEP_SAFE], 'the code under its label, as the old email had it')
  assert.deepEqual(gd[2].rows.map(r => r.label), ['Voucher', 'Can be spent until', 'Valid at'])
  const g = KINDS[GIFT_KIND]
  const gift = designToMjml({ kind: g, design: g.builtIn.design, subject: g.builtIn.subject, preheader: g.builtIn.preheader, brand: BRAND, fields: gf, details: gd })
  assert.equal(gift.subject, 'You\'ve been sent a Thai Garden gift voucher')
  assert.ok(gift.mjml.includes('Happy &lt;b&gt;birthday&lt;/b&gt;') && !gift.mjml.includes('<b>birthday'), 'the message escaped')
  assert.ok(gift.mjml.includes(qr), 'the hosted QR picture')
  assert.match(gift.text, /^Bea sent you a gift voucher$/m)
  assert.match(gift.text, /^Your code: ABCD-EFGH-JKMN-PQRS$/m, 'the label before the code')
  // The message on the email's own background: a section with a background of
  // its own keeps its light colours in dark mode, a bright band in a dark email.
  for (const id of [GIFT_KIND, OWN_KIND]) assert.ok(!KINDS[id].builtIn.design.blocks.some(x => x.type === 'columns'), id + ' has no section of its own')
  assert.ok(!gift.mjml.includes('e-keep'), 'nothing keeps its light colours in dark mode')
  assert.match(gift.text, /^Happy <b>birthday<\/b>$/m, 'the message as a line of its own')
  // To the buyer (own): no From line; an item voucher says what it buys.
  const of = mod.fieldsFor({ kindId: OWN_KIND, voucher: self, role: 'buyer', at })
  assert.deepEqual([of.holder_first_name, of.from_name], ['Bea', ''])
  const o = KINDS[OWN_KIND]
  const own = designToMjml({ kind: o, design: o.builtIn.design, subject: o.builtIn.subject, preheader: o.builtIn.preheader, brand: BRAND, fields: of, details: mod.detailsFor({ kindId: OWN_KIND, voucher: self, fields: of, code, at }) })
  assert.equal(own.subject, 'Your Thai Garden gift voucher')
  assert.doesNotMatch(own.text, /^From /m, 'a line holding an empty field goes')
  const item = mod.fieldsFor({ kindId: OWN_KIND, voucher: { ...self, kind: 'item', rules: { item: { label: 'Afternoon tea for two' } } }, role: 'buyer', at })
  assert.deepEqual([item.value_words, item.value_left], ['Afternoon tea for two', ''])
  assert.equal(mod.fieldsFor({ kindId: RECEIPT_KIND, voucher: { ...v, kind: 'item', rules: { item: { label: 'Tea' } } }, role: 'buyer', at }).value_words, 'Tea')
})
