// The guest email kinds (shared/emails/, the email designer's spec 2.6, 3.8
// and 7.1): every area's file in files.js, every kind's fields and built-in
// design sound, the ids as the database's CHECK has them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { FILES } from '../emails/files.js'
import { KIND_LIST, KINDS, GROUPS, KIND_ID, kindOf } from '../emails/index.js'
import { designProblems, lookProblems, defaultLook, fieldsUsed, FIELD_TYPES, COMMON_FIELDS, VENUE_FIELDS } from '../emailDesign.js'
import { FIELD_KEY } from '../emailRichText.js'
import { designToMjml } from '../emailMjml.js'

const DIR = new URL('../emails/', import.meta.url)
const AREAS = fs.readdirSync(new URL('../../docs/claude/areas/', import.meta.url)).filter(f => f.endsWith('.md')).map(f => f.slice(0, -3))
const BRAND = { name: 'Thai Garden', legal_name: 'Thai Garden Ltd', origin: 'https://thaigarden.test', privacy_link: '/privacy', year: 2026, legal: ['Thai Garden Ltd'], colours: {} }

test('every file in shared/emails is an area, and files.js lists each one; nothing waits at its top level', () => {
  const files = fs.readdirSync(DIR).filter(f => f.endsWith('.js') && !['index.js', 'files.js'].includes(f)).map(f => f.slice(0, -3))
  for (const f of files) assert.ok(AREAS.includes(f), f + ' is not an area (docs/claude/areas/<area>.md)')
  assert.deepEqual(FILES.map(([a]) => a).sort(), files.sort(), 'files.js lists every area file in shared/emails, and only those')
  for (const [area, mod] of FILES) {
    assert.equal(typeof mod.group, 'string', area + ' exports its group')
    assert.ok(Array.isArray(mod.kinds) && mod.kinds.length, area + ' exports its kinds')
  }
  for (const f of fs.readdirSync(DIR)) {
    const src = fs.readFileSync(new URL(f, DIR), 'utf8')
    assert.ok(!/^\s*await /m.test(src), f + ' has a top-level await')
    if (!['index.js', 'files.js'].includes(f)) assert.ok(!/from '\.\/(index|files)\.js'/.test(src), f + ' imports the gathered list back')
  }
  assert.deepEqual(GROUPS.map(g => g.label), FILES.map(([, m]) => m.group))
  assert.equal(GROUPS[0].label, 'Table bookings')
})

test('kind ids: as the database CHECK has them, each once, in its own area', () => {
  assert.equal(Object.keys(KINDS).length, KIND_LIST.length, 'each id once')
  for (const k of KIND_LIST) {
    assert.match(k.id, KIND_ID)
    assert.equal(kindOf(k.id), KINDS[k.id])
    assert.ok(AREAS.includes(k.area), k.id)
  }
  assert.equal(kindOf('constructor'), null)
  assert.equal(kindOf('booking.nope'), null)
  assert.deepEqual(KIND_LIST.filter(k => k.area === 'bookings').map(k => k.id), ['booking.confirmation', 'booking.reminder', 'booking.modification', 'booking.cancellation'])
  // The migration that makes the kinds column, once it is written.
  const mig = fs.readdirSync(new URL('../../migrations/', import.meta.url)).find(f => /_emails_designs\.sql$/.test(f))
  if (mig) {
    const sql = fs.readFileSync(new URL('../../migrations/' + mig, import.meta.url), 'utf8')
    assert.ok(sql.includes("'" + KIND_ID.source + "'"), mig + ' checks kind ids with ' + KIND_ID.source)
  }
})

test('every kind\'s fields: typed, named once, the common ones and the location\'s for a venue kind', () => {
  for (const k of KIND_LIST) {
    const keys = k.fields.map(f => f.key)
    assert.equal(new Set(keys).size, keys.length, k.id + ' names a field twice')
    for (const f of k.fields) {
      assert.match(f.key, FIELD_KEY, k.id + ' ' + f.key)
      assert.ok(FIELD_TYPES.includes(f.type), k.id + ' ' + f.key + ' type')
      assert.ok(f.label && f.group && typeof f.example === 'string', k.id + ' ' + f.key + ' label, group and example')
    }
    for (const f of COMMON_FIELDS) assert.ok(keys.includes(f.key), k.id + ' has ' + f.key)
    for (const f of VENUE_FIELDS) assert.equal(keys.includes(f.key), k.venue !== false, k.id + ' ' + f.key)
    for (const r of k.recommends || []) assert.ok(keys.includes(r.key) && r.why, k.id + ' recommends ' + r.key)
    for (const key of k.subject_fields || []) assert.ok(keys.includes(key), k.id + ' subject field ' + key)
    for (const o of k.detail_options || []) assert.ok(FIELD_KEY.test(o.key) && o.label && typeof o.default === 'boolean', k.id + ' option ' + o.key)
    assert.ok(['required', 'optional'].includes(k.details), k.id + ' details')
    assert.ok(k.label && k.group, k.id + ' label and group')
  }
})

test('every built-in: no problems, every field it uses is the kind\'s, drawn from its sample', () => {
  for (const k of KIND_LIST) {
    const { subject, preheader, design } = k.builtIn
    assert.deepEqual(designProblems(design, k, { subject, preheader, brand: BRAND }), [], k.id)
    const keys = k.fields.map(f => f.key)
    for (const key of fieldsUsed(design, { subject, preheader })) assert.ok(keys.includes(key), k.id + ' uses {' + key + '}')
    for (const key of keys.filter(x => !COMMON_FIELDS.some(f => f.key === x))) assert.equal(typeof k.sample.fields[key], 'string', k.id + ' sample ' + key)
    const r = designToMjml({ kind: k, design, subject, preheader, brand: BRAND, fields: k.sample.fields, details: k.sample.details })
    assert.deepEqual(r.problems, [], k.id)
    assert.ok(!/\{[a-z_]+\}/.test(r.subject + r.preheader + r.text), k.id + ' leaves a field unfilled')
    assert.ok(r.subject && r.preheader && r.text.length > 50, k.id)
  }
  assert.ok(KINDS['booking.confirmation'].builtIn.design.blocks.some(b => b.type === 'button' && b.data.link === '{manage_link}'))
})

test('the built-in look has no problems', () => {
  assert.deepEqual(lookProblems(defaultLook({ venue: true }), { brand: BRAND }), [])
  assert.deepEqual(lookProblems(defaultLook({ venue: false }), { brand: BRAND }), [])
})

test('bookings: fields on the venue\'s clock, the reference, the details rows by option', () => {
  const mod = FILES.find(([a]) => a === 'bookings')[1]
  const f = mod.fieldsFor({
    booking: { id: 'abcd1234-0000', starts_at: '2026-07-03T18:30:00Z', ends_at: '2026-07-03T20:00:00Z', covers: 4, guest_name: 'Ann', status: 'confirmed', manage_token: 'tok', table_label: 'T5', guest_notes: '' },
    venue: { name: 'Soho', address_line1: '1 Road', city: 'London', postcode: 'W1', timezone: 'Europe/London' },
    customer: { email: 'ann@example.com', phone: '07700' },
    manageBaseUrl: 'https://thai.test',
  })
  assert.equal(f.booking_time, '19:30')
  assert.equal(f.booking_end_time, '21:00')
  assert.match(f.booking_date, /^Friday,? 3 July 2026$/, 'the comma is the ICU version\'s')
  assert.equal(f.booking_reference, 'SO-ABCD')
  assert.equal(f.manage_link, 'https://thai.test/manage/tok')
  assert.equal(f.guest_email, 'ann@example.com')
  assert.equal(f.venue_address, '1 Road, London, W1')
  const rows = mod.detailsFor(f)[0].rows
  assert.deepEqual(rows.map(r => r.label), ['Date', 'Time', 'Guests', 'Table', 'Reference', 'Notes'])
  assert.equal(rows.find(r => r.label === 'Table').option, 'show_table')
  const k = KINDS['booking.confirmation']
  const draw = options => designToMjml({ kind: k, design: { v: 1, blocks: [{ id: 'd', type: 'details', data: { options } }] }, subject: 'S', brand: BRAND, fields: f, details: mod.detailsFor(f) }).text
  assert.ok(!draw({}).includes('Table: T5'))
  assert.ok(draw({ show_table: true }).includes('Table: T5'))
  assert.ok(!draw({ show_notes: true }).includes('Notes'), 'an empty row left out')
  const utc = mod.fieldsFor({ booking: { id: 'x', starts_at: '2026-07-03T18:30:00Z' }, venue: { timezone: 'Not/AZone' }, manageBaseUrl: '' })
  assert.equal(utc.booking_time, '18:30')
  assert.equal(utc.booking_reference, 'BK-X')
})

test('ordering: the job types\' kinds, fields on the venue\'s clock, the payment and refund lines per kind, the lines and totals', () => {
  const mod = FILES.find(([a]) => a === 'ordering')[1]
  assert.deepEqual(Object.entries(mod.KIND_OF_JOB), [['order_confirmation', 'order.confirmation'], ['order_ready', 'order.ready'], ['order_cancelled', 'order.cancelled']])
  for (const id of Object.values(mod.KIND_OF_JOB)) assert.equal(KINDS[id]?.venue, true, id)
  const order = {
    order_number: 7, promised_at: '2026-07-03T17:30:00Z', is_asap: false, guest_name: 'Ann', allergy_note: '', currency: 'GBP',
    payment_method: 'pay_at_venue', payment_status: 'unpaid', refunded_pence: 0, cancel_reason: null,
    subtotal_pence: 1500, tip_pence: 0, total_pence: 1450, charges: [{ name: 'bag', amount_pence: 50, vat_rate: 20, vat_pence: 8 }],
  }
  const venue = { name: 'Soho', address_line1: '1 Road', city: 'London', postcode: 'W1', timezone: 'Europe/London' }
  const ordering = { collection_instructions: 'Side door', confirmation_note: null }
  const f = (kindId, over = {}) => mod.fieldsFor({ kindId, order: { ...order, ...over }, venue, ordering, orderLink: 'https://thai.test/order/status/tok' })
  const placed = f('order.confirmation')
  assert.equal(placed.collect_time, '18:30')
  assert.equal(placed.collect_day, 'Friday 3 July')
  assert.equal(placed.collect_words, 'at')
  assert.equal(placed.order_number, '7')
  assert.equal(placed.order_link, 'https://thai.test/order/status/tok')
  assert.equal(placed.payment_line, 'Please pay when you collect.')
  assert.equal(placed.collection_instructions, 'Side door')
  assert.equal(placed.confirmation_note, '')
  assert.equal(placed.venue_address, '1 Road, London, W1')
  assert.equal(f('order.confirmation', { is_asap: true }).collect_words, 'from')
  assert.equal(f('order.confirmation', { payment_status: 'paid' }).payment_line, 'Paid online.')
  assert.equal(f('order.ready', { payment_status: 'paid' }).payment_line, '', 'the ready email does not say paid')
  assert.equal(f('order.ready').payment_line, 'Please pay when you collect.')
  assert.equal(f('order.cancelled').payment_line, '')
  assert.equal(f('order.cancelled').refund_line, '')
  assert.equal(f('order.cancelled', { refunded_pence: 1450 }).refund_line, 'We have refunded £14.50. It can take a few days to reach your account.')
  assert.equal(mod.fieldsFor({ kindId: 'order.ready', order, venue: { timezone: 'Not/AZone' } }).collect_time, '17:30', 'UTC when the zone is not one')
  // Every field a kind fills is one of its own.
  for (const id of Object.values(mod.KIND_OF_JOB)) {
    const keys = new Set(KINDS[id].fields.map(x => x.key))
    for (const k of ['guest_name', 'order_number', 'collect_day', 'collect_time', 'collect_words', 'order_link']) assert.ok(keys.has(k), id + ' has ' + k)
  }

  const items = [
    { qty: 2, name: 'Pad thai', options: [{ label: 'Chicken' }], line_total_pence: 1000, vat_rate: '20.00', vat_pence: 167, note: 'No egg' },
    { qty: 1, name: 'Deal', options: [], line_total_pence: 500, vat_rate: '0.00', vat_pence: 0, parts: [{ name: 'Rice' }, { name: 'Rice' }, { name: 'Curry', options: [{ label: 'Tofu' }] }] },
  ]
  const [part] = mod.detailsFor({ order, items, promotions: [{ name: 'Offer', code: null, discount_pence: 100 }] })
  assert.equal(part.type, 'lines')
  assert.deepEqual(part.lines.map(l => [l.qty, l.name, l.amount, l.sub]), [
    [2, 'Pad thai', '£10.00', ['Chicken', 'Note: No egg']],
    [1, 'Deal', '£5.00', ['2 x Rice', 'Curry (Tofu)']],
  ])
  assert.deepEqual(part.totals.map(t => [t.label, t.amount, t.kind ?? null, t.option ?? null]), [
    ['Subtotal', '£15.00', null, null],
    ['Offer', '-£1.00', 'discount', null],
    ['bag', '£0.50', null, null],
    ['Total', '£14.50', 'total', null],
    ['Includes VAT at 20%', '£1.75', 'small', 'show_vat'],
  ])
  const k = KINDS['order.confirmation']
  const draw = options => designToMjml({ kind: k, design: { v: 1, blocks: [{ id: 'd', type: 'details', data: { options } }] }, subject: 'S', brand: BRAND, fields: placed, details: [part] }).text
  assert.ok(draw({}).includes('Includes VAT at 20%'), 'VAT shown by default')
  assert.ok(!draw({ show_vat: false }).includes('Includes VAT'), 'and hidden by the option')
})

test('vouchers: which kind a row sends, the receipt never carries the code, the QR or the page (D15), the card and the rows', () => {
  const mod = FILES.find(([a]) => a === 'vouchers')[1]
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
  assert.deepEqual([gd[1].code, gd[1].qr_url, gd[1].caption], ['ABCD-EFGH-JKMN-PQRS', qr, mod.KEEP_SAFE])
  assert.deepEqual(gd[2].rows.map(r => r.label), ['Voucher', 'Can be spent until', 'Valid at'])
  const g = KINDS[GIFT_KIND]
  const gift = designToMjml({ kind: g, design: g.builtIn.design, subject: g.builtIn.subject, preheader: g.builtIn.preheader, brand: BRAND, fields: gf, details: gd })
  assert.equal(gift.subject, 'You\'ve been sent a Thai Garden gift voucher')
  assert.ok(gift.mjml.includes('Happy &lt;b&gt;birthday&lt;/b&gt;') && !gift.mjml.includes('<b>birthday'), 'the message escaped')
  assert.ok(gift.mjml.includes(qr), 'the hosted QR picture')
  assert.match(gift.text, /^Bea sent you a gift voucher$/m)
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

test('loyalty: the sign-in code, group-only, the code required and in the subject; the programme\'s words or the account\'s', () => {
  const mod = FILES.find(([a]) => a === 'loyalty')[1]
  const k = KINDS[mod.CODE_KIND]
  assert.equal(mod.CODE_KIND, 'loyalty.code')
  assert.deepEqual([k.area, k.venue, k.details, k.subject_fields], ['loyalty', false, 'required', ['brand', 'account_name', 'code']])
  assert.deepEqual(k.fields.filter(f => f.group === 'Sign-in').map(f => f.key), ['account_name', 'what_words', 'minutes', 'code'])
  // The programme on: its name; off (an account only, for gift vouchers): the account at the brand.
  const on = mod.fieldsFor({ loyalty: true, programmeName: 'Zqx Club', business: 'Thai House', minutes: 15, code: '012345' })
  assert.deepEqual(on, { account_name: 'Zqx Club', what_words: 'Zqx Club at Thai House', minutes: '15', code: '012345' })
  const off = mod.fieldsFor({ loyalty: false, programmeName: 'Zqx Club', business: 'Thai House', minutes: 15, code: '012345' })
  assert.deepEqual([off.account_name, off.what_words], ['Thai House account', 'your account at Thai House'])
  assert.deepEqual(mod.detailsFor(on), [{ type: 'code', code: '012345', caption: '' }])
  // The built-in: today's subject with the code, the words around the code, nothing else in the details.
  const drawn = designToMjml({ kind: k, design: k.builtIn.design, subject: k.builtIn.subject, preheader: k.builtIn.preheader, brand: BRAND, fields: on, details: mod.detailsFor(on) })
  assert.deepEqual(drawn.problems, [])
  assert.equal(drawn.subject, 'Your Zqx Club code: 012345')
  assert.equal(drawn.preheader, 'Type it in to sign in. It works for 15 minutes.')
  assert.match(drawn.text, /Your code for Zqx Club at Thai House:\n\n012345\n\nIt works for 15 minutes\. If you didn't ask for it, ignore this email: nothing happens without the code\./)
  assert.ok(drawn.mjml.includes('>012345</p>'), 'the code drawn large in the details')
  // A programme name holding markup is a value: escaped in the HTML, as typed in the subject.
  const odd = mod.fieldsFor({ loyalty: true, programmeName: 'Zqx & <b>Club</b>', business: 'Thai House', minutes: 15, code: '999999' })
  const oddDrawn = designToMjml({ kind: k, design: k.builtIn.design, subject: k.builtIn.subject, brand: BRAND, fields: odd, details: mod.detailsFor(odd) })
  assert.equal(oddDrawn.subject, 'Your Zqx & <b>Club</b> code: 999999')
  assert.ok(oddDrawn.mjml.includes('Zqx &amp; &lt;b&gt;Club&lt;/b&gt; at Thai House') && !oddDrawn.mjml.includes('<b>Club'))
  // The subject may name the brand, the account and the code only.
  const other = designProblems(k.builtIn.design, k, { subject: 'Code {minutes}', preheader: '' })
  assert.ok(other.some(p => p.code === 'subject_field'), 'another field in the subject is refused')
  const noCode = designProblems({ v: 1, blocks: [] }, k, { subject: 'Your code: {code}', preheader: '' })
  assert.ok(noCode.some(p => p.code === 'details_missing'), 'the code\'s details block can\'t be left out')
})

test('kiosk: the receipt per location, its details required; the receipt as the printer lays it out, the printer\'s cut left out, a QR code as its words', () => {
  const mod = FILES.find(([a]) => a === 'kiosk')[1]
  const k = KINDS[mod.RECEIPT_KIND]
  assert.equal(mod.RECEIPT_KIND, 'kiosk.receipt')
  assert.deepEqual([k.area, k.venue, k.details, k.detail_options], ['kiosk', true, 'required', []])
  assert.deepEqual(k.fields.filter(f => f.group === 'Receipt').map(f => [f.key, f.type]), [['receipt_link', 'link']])
  assert.deepEqual(k.recommends.map(r => r.key), ['receipt_link'])
  const venue = { name: 'Soho', address_line1: '1 Road', city: 'London', postcode: 'W1', phone: '020', email: 'soho@x.test' }
  const link = 'https://kiosk.thai.test/receipt/' + 'r'.repeat(32)
  const f = mod.fieldsFor({ venue, receiptLink: link })
  assert.deepEqual(f, { receipt_link: link, venue_name: 'Soho', venue_address: '1 Road, London, W1', venue_phone: '020', venue_email: 'soho@x.test' })
  // The till's operations, lines in the printer's 42 columns (toText()); the cut and the drawer aren't words.
  const ops = [
    { t: 'text', text: 'SOHO', align: 'center', bold: true },
    { t: 'pair', left: '1 Pad thai', right: '£9.50' },
    { t: 'text', text: 'Eat in - <b>Bob</b> & {receipt_link}' },
    { t: 'rule', char: '-' },
    { t: 'pair', left: 'TOTAL', right: '£9.50', bold: true },
    { t: 'qr', text: link, ecc: 'M', width_mm: 30, align: 'center' },
    { t: 'image', bitmap: { w: 8, h: 1, data: 'AA==' }, align: 'center' },
    { t: 'drawer' },
    { t: 'cut' },
  ]
  const details = mod.detailsFor({ ops })
  assert.deepEqual(details.map(p => p.type), ['pre'])
  const lines = details[0].text.split('\n')
  assert.deepEqual(lines, [
    ' '.repeat(19) + 'SOHO',
    '1 Pad thai' + ' '.repeat(27) + '£9.50',
    'Eat in - <b>Bob</b> & {receipt_link}',
    '-'.repeat(42),
    'TOTAL' + ' '.repeat(32) + '£9.50',
    link,
  ], 'no cut, no drawer, no logo; the QR code\'s link whole on its own line')
  assert.deepEqual(mod.detailsFor({}), [{ type: 'pre', text: '' }])
  // The built-in: the old words, the receipt in the middle; the name on the receipt escaped and never filled.
  const drawn = designToMjml({ kind: k, design: k.builtIn.design, subject: k.builtIn.subject, preheader: k.builtIn.preheader, brand: BRAND, fields: f, details })
  assert.deepEqual(drawn.problems, [])
  assert.equal(drawn.subject, 'Your receipt from Soho')
  assert.equal(drawn.preheader, 'Thanks for your order at Soho.')
  assert.match(drawn.text, /^Your receipt$/m)
  assert.ok(drawn.text.includes('TOTAL' + ' '.repeat(32) + '£9.50'), 'the receipt\'s lines as they print')
  assert.ok(drawn.text.includes('View it online: ' + link))
  assert.match(drawn.text, /You asked for this receipt on our self-order kiosk\. We don't keep your email address once this is sent\./)
  assert.ok(drawn.mjml.includes('Eat&nbsp;in&nbsp;-&nbsp;&lt;b&gt;Bob&lt;/b&gt;&nbsp;&amp;&nbsp;{receipt_link}') && !drawn.mjml.includes('<b>Bob'), 'escaped, the braces left as typed')
  assert.equal(drawn.text.split(link).length, 3, 'the link on the QR code\'s line and the button, not in place of the typed braces')
  // The sample is the till's own default receipt, with no clock read.
  assert.match(k.sample.details[0].text, /^15\/05\/2026 +12:30$/m)
  assert.match(k.sample.details[0].text, /^TOTAL +£29\.50$/m)
  // The receipt can't be taken out of the design.
  const none = designProblems({ v: 1, blocks: [] }, k, { subject: 'Your receipt', preheader: '' })
  assert.ok(none.some(p => p.code === 'details_missing'))
})

test('pepper: the booking change code per location, its details required; the code only in the details, never a field, so no subject carries it', () => {
  const mod = FILES.find(([a]) => a === 'pepper')[1]
  const k = KINDS[mod.CODE_KIND]
  assert.equal(mod.CODE_KIND, 'pepper.booking_code')
  assert.equal(mod.group, 'Pepper', 'the group is the staff assistant\'s name')
  assert.deepEqual([k.area, k.venue, k.details, k.detail_options, k.subject_fields], ['pepper', true, 'required', [], undefined])
  assert.deepEqual(k.fields.filter(f => ['Guest', 'Code'].includes(f.group)).map(f => [f.key, f.type, !!f.maybe_empty]), [['guest_name', 'text', true], ['minutes', 'text', false]])
  assert.ok(!k.fields.some(f => f.key === 'code'), 'the code is no field')
  const venue = { name: 'Soho', address_line1: '1 Road', city: 'London', postcode: 'W1', phone: '020', email: 'soho@x.test' }
  const booking = { id: 'b1', guest_name: '<b>Bob</b> & {code}', guest_email: 'bob@x.test' }
  const f = mod.fieldsFor({ booking, venue, minutes: 15 })
  assert.deepEqual(f, { guest_name: '<b>Bob</b> & {code}', minutes: '15', venue_name: 'Soho', venue_address: '1 Road, London, W1', venue_phone: '020', venue_email: 'soho@x.test' })
  const details = mod.detailsFor({ code: '012345' })
  assert.deepEqual(details, [{ type: 'code', code: '012345', caption: '' }])
  assert.deepEqual(mod.detailsFor(), [{ type: 'code', code: '', caption: '' }])
  // The built-in: today's subject with no code, the old words round the code; the typed name escaped and never filled.
  const drawn = designToMjml({ kind: k, design: k.builtIn.design, subject: k.builtIn.subject, preheader: k.builtIn.preheader, brand: BRAND, fields: f, details })
  assert.deepEqual(drawn.problems, [])
  assert.equal(drawn.subject, 'Your code to change your booking at Soho')
  assert.equal(drawn.preheader, 'The code works for 15 minutes. Nothing changes without it.')
  assert.match(drawn.text, /Hi <b>Bob<\/b> & \{code\},\n\nSomeone asked an AI assistant to change or cancel your booking at Soho\. If that was you, give it this code:\n\n012345\n\nThe code works for 15 minutes\. If it wasn't you, ignore this email: nothing changes without the code\./)
  assert.equal(drawn.text.split('012345').length, 2, 'the code once, in the details')
  assert.ok(drawn.mjml.includes('>012345</p>'), 'the code drawn large in the details')
  assert.ok(drawn.mjml.includes('Hi &lt;b&gt;Bob&lt;/b&gt; &amp; {code},') && !drawn.mjml.includes('<b>Bob'), 'escaped, the braces left as typed')
  // A booking with no name: the greeting goes, the rest stays.
  const nameless = designToMjml({ kind: k, design: k.builtIn.design, subject: k.builtIn.subject, brand: BRAND, fields: mod.fieldsFor({ booking: { guest_name: '' }, venue, minutes: 15 }), details })
  assert.ok(!/^Hi\b/m.test(nameless.text) && nameless.text.includes('Someone asked an AI assistant'), nameless.text)
  // The code can't be put in the subject or the words (it is no field), and the details can't be left out.
  const inSubject = designProblems(k.builtIn.design, k, { subject: 'Your code {code}', preheader: '' })
  assert.ok(inSubject.some(p => p.code === 'field' && /\{code\}/.test(p.message)), 'no {code} field')
  const none = designProblems({ v: 1, blocks: [] }, k, { subject: 'Your code', preheader: '' })
  assert.ok(none.some(p => p.code === 'details_missing'))
})
