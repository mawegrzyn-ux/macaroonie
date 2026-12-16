// shared/emails/vouchers.js (vouchers): the gift voucher emails as kinds of
// the guest email designer (the email designer's spec 2.6 and 6, PR 3;
// docs/VOUCHERS.md 8, D15).
//
// Three kinds, each one design for the whole group (venue: false), with the
// details block they can't do without and a subject that may hold only
// {brand} (no names or code in a subject):
//   voucher.gift     the voucher sent as a gift to its recipient ("You've
//                    been sent a {brand} gift voucher")
//   voucher.own      the voucher to its holder: bought for themselves, or
//                    Send again ("Your {brand} gift voucher")
//   voucher.receipt  the buyer's copy of a gift emailed to someone else: the
//                    number, the value, the recipient's first name and the
//                    send date, never the code, the QR or the page (D15)
// kindFor() picks one for a voucher_emails row by the old rule
// (emailShowsCode(), shared/vouchers.js); their built-in designs carry the
// words of the old HTML (voucherEmail() in api/src/services/voucherEmails.js).
// The sender, sendDueEmails() there, calls kindFor(), fieldsFor() and
// detailsFor() and renders through buildGuestEmail().
//
// D15 holds by construction: the receipt has no code, QR or page link field,
// and its fieldsFor() and detailsFor() never read the code, the page link or
// the QR picture they may be handed.
//
// Imports shared/emailDesign.js and the vouchers' own pure rules
// (shared/vouchers.js, shared/voucherLayout.js), never shared/emails/index.js
// or files.js (rule 31).

import { kindFields, richText, makeDesign } from '../emailDesign.js'
import { emailShowsCode, balanceWords, dayWords, spendWords, formatCode, DEFAULT_VOUCHER_TERMS } from '../vouchers.js'
import { contextFor, SAMPLE_CODE, SAMPLE_NUMBER } from '../voucherLayout.js'

export const group = 'Gift vouchers'

export const GIFT_KIND = 'voucher.gift'
export const OWN_KIND = 'voucher.own'
export const RECEIPT_KIND = 'voucher.receipt'

/** Above the code, as the old email had it. */
export const CODE_LABEL = 'Your code'
/** Under the code: the code is a bearer credential. */
export const KEEP_SAFE = 'Keep this email safe: whoever has the code can spend the voucher, like cash.'
/** The receipt's note: the code went to the person it is for only (D15). */
export const RECEIPT_NOTE = 'The code is in their email only: whoever has it can spend the voucher. Keep this email as your receipt.'

// Every field of the three kinds; each kind lists the ones its email can fill.
const F = {
  holder_first_name: { key: 'holder_first_name', label: 'Holder\'s first name', type: 'text', example: 'Sam', group: 'People', maybe_empty: true },
  from_name: { key: 'from_name', label: 'Who it is from (to the recipient)', type: 'text', example: 'Alex', group: 'People', maybe_empty: true },
  message: { key: 'message', label: 'Gift message', type: 'multiline', example: 'Happy birthday! Have a lovely meal on us.', group: 'People', maybe_empty: true },
  buyer_first_name: { key: 'buyer_first_name', label: 'Buyer\'s first name', type: 'text', example: 'Alex', group: 'People', maybe_empty: true },
  recipient_first_name: { key: 'recipient_first_name', label: 'Recipient\'s first name', type: 'text', example: 'Sam', group: 'People', maybe_empty: true },
  voucher_number: { key: 'voucher_number', label: 'Voucher number', type: 'text', example: SAMPLE_NUMBER, group: 'Voucher' },
  value_words: { key: 'value_words', label: 'Value (or what it buys)', type: 'text', example: '£50', group: 'Voucher' },
  value_left: { key: 'value_left', label: 'Under the value: left of £60 (once some is spent or added)', type: 'text', example: 'left of £60', group: 'Voucher', maybe_empty: true },
  expiry_words: { key: 'expiry_words', label: 'Last day it can be spent', type: 'text', example: '31 Dec 2027', group: 'Voucher' },
  valid_at: { key: 'valid_at', label: 'Where it can be spent', type: 'text', example: 'all our venues', group: 'Voucher', maybe_empty: true },
  how_to_spend: { key: 'how_to_spend', label: 'How to spend it', type: 'text', example: 'Show the code or the QR code at the till or type the code at checkout when you order online.', group: 'Voucher', maybe_empty: true },
  terms: { key: 'terms', label: 'Terms', type: 'multiline', example: DEFAULT_VOUCHER_TERMS, group: 'Voucher' },
  voucher_link: { key: 'voucher_link', label: 'Voucher page link', type: 'link', example: 'https://thaigarden.macaroonie.com/v/your-voucher', group: 'Voucher', maybe_empty: true },
  send_date_words: { key: 'send_date_words', label: 'Send date', type: 'text', example: '15 May 2027', group: 'Gift', maybe_empty: true },
  send_line: { key: 'send_line', label: 'When the gift is sent', type: 'text', example: 'We\'ll email it to Sam on 15 May 2027.', group: 'Gift' },
}
const own = (...keys) => keys.map(k => F[k])
const VOUCHER = ['holder_first_name', 'from_name', 'message', 'voucher_number', 'value_words', 'value_left', 'expiry_words', 'valid_at', 'how_to_spend', 'terms', 'voucher_link']
// The receipt's: no code, QR or page link field exists here (D15).
const RECEIPT = ['buyer_first_name', 'recipient_first_name', 'voucher_number', 'value_words', 'send_date_words', 'send_line', 'expiry_words', 'terms']
const FIELDS = {
  [GIFT_KIND]: kindFields(own(...VOUCHER), { venue: false }),
  [OWN_KIND]: kindFields(own(...VOUCHER), { venue: false }),
  [RECEIPT_KIND]: kindFields(own(...RECEIPT), { venue: false }),
}

const firstName = n => String(n || '').trim().split(/\s+/)[0] || ''
const capital = s => (s ? s[0].toUpperCase() + s.slice(1) : '')
// The gift's send date as the voucher keeps it (YYYY-MM-DD), and whether it is still to go.
const sendDayOf = v => v.deliver_on_text || (typeof v.deliver_on === 'string' ? v.deliver_on : '')
const sendsLater = (v, at) => !!(v.deliver_at && !v.delivered_at && new Date(v.deliver_at) > new Date(at))

/**
 * The kind a voucher_emails row sends: the buyer's copy of a gift emailed to
 * someone else is the receipt (emailShowsCode(), D15); a recipient's own
 * email with someone to say it is from is the gift; anything else the
 * voucher to its holder. kind: the row's kind (buyer | recipient | resend),
 * role: whose address (buyer | recipient), voucher: the vouchers row.
 */
export function kindFor({ kind, role, voucher }) {
  const v = voucher || {}
  if (!emailShowsCode(v, role)) return RECEIPT_KIND
  return role === 'recipient' && kind === 'recipient' && (v.from_name || v.buyer_name) ? GIFT_KIND : OWN_KIND
}

/**
 * A voucher email's field values. voucher: the vouchers row (loadVoucher(),
 * its deliver_on_text too); role: whose address; venues [{ id, name }] for
 * where it can be spent; terms: the group's terms (Gift vouchers, Settings),
 * for a voucher whose design has none; tz: the selling venue's zone, for the
 * expiry; voucherLink: the voucher's page (gift and own only); at: now. What
 * a guest typed (names, the message) goes in as values only: the renderer
 * escapes it. The receipt never reads voucherLink (D15). The common fields
 * come from the brand.
 */
export function fieldsFor({ kindId, voucher, role, venues = [], terms = '', tz = 'Europe/London', voucherLink = '', at = new Date() }) {
  const v = voucher || {}
  // The card's words (shared/voucherLayout.js), never with the code.
  const ctx = contextFor({ ...v, code: '' }, null, { venues, terms }, { tz })
  const isItem = v.kind === 'item'
  if (kindId === RECEIPT_KIND) {
    const giftTo = firstName(v.recipient_name)
    const day = sendDayOf(v)
    return {
      buyer_first_name: firstName(v.buyer_name),
      recipient_first_name: giftTo,
      voucher_number: String(v.voucher_no || ''),
      // What was bought, as the receipt always said.
      value_words: isItem ? ctx.item : ctx.value,
      send_date_words: day ? dayWords(day) : '',
      send_line: sendsLater(v, at) && day
        ? 'We\'ll email it to ' + (giftTo || 'them') + ' on ' + dayWords(day) + '.'
        : 'We\'ve emailed it to ' + (giftTo || 'them') + '.',
      expiry_words: ctx.expiry,
      terms: ctx.terms,
    }
  }
  // What is on it now, as its page shows it (balanceWords()).
  const now = isItem ? null : balanceWords(v)
  const toRecipient = role === 'recipient'
  return {
    holder_first_name: firstName(toRecipient ? v.recipient_name : v.buyer_name),
    from_name: toRecipient ? ctx.from : '',
    message: ctx.message,
    voucher_number: String(v.voucher_no || ''),
    value_words: isItem ? ctx.item : now.value,
    value_left: now ? now.sub : '',
    expiry_words: ctx.expiry,
    valid_at: ctx.valid_at,
    how_to_spend: spendWords(v),
    terms: ctx.terms,
    voucher_link: voucherLink || '',
  }
}

/**
 * The details block's parts, from the fields fieldsFor() gave. Gift and own:
 * the value on a coloured card (what is left under it once part is spent),
 * the code under its Your code label with its hosted QR picture (qrUrl) and
 * the keep-it-safe line, then the voucher's rows. The receipt: rows only (the number, the value, who it
 * is for, the send date, the expiry), and it never reads code or qrUrl (D15).
 */
export function detailsFor({ kindId, voucher, fields, code = '', qrUrl = '', at = new Date() }) {
  const v = voucher || {}
  const f = fields || {}
  if (kindId === RECEIPT_KIND) {
    return [{
      type: 'rows',
      rows: [
        { label: 'Voucher', value: f.voucher_number },
        { label: v.kind === 'item' ? 'It buys' : 'Value', value: f.value_words },
        { label: 'For', value: f.recipient_first_name },
        { label: sendsLater(v, at) ? 'Sending on' : 'Sent on', value: f.send_date_words },
        { label: 'Can be spent until', value: f.expiry_words },
      ],
    }]
  }
  return [
    { type: 'card', label: 'Gift voucher', value: f.value_words, caption: f.value_left },
    { type: 'code', label: CODE_LABEL, code: code ? formatCode(code) : '', qr_url: qrUrl || '', caption: KEEP_SAFE },
    {
      type: 'rows',
      rows: [
        { label: 'Voucher', value: f.voucher_number },
        { label: 'Can be spent until', value: f.expiry_words },
        { label: 'Valid at', value: capital(f.valid_at) },
      ],
    },
  ]
}

const VOUCHER_LINK = { key: 'voucher_link', why: 'Guests open their voucher on its page: add a button or a link to {voucher_link}.' }
const TERMS = { key: 'terms', why: 'Your terms say how and until when the voucher can be spent: add {terms}.' }

// The samples the designer previews with: a sample code that is never a
// voucher (voucherLayout.js), and no QR picture (the sent email's is hosted
// by the guest's voucher page, for a real voucher only).
const SAMPLE_VOUCHER_FIELDS = {
  ...Object.fromEntries(own(...VOUCHER).map(f => [f.key, f.example])),
  value_left: '',
}
const SAMPLE_RECEIPT_FIELDS = Object.fromEntries(own(...RECEIPT).map(f => [f.key, f.example]))
const SAMPLE = {
  fields: SAMPLE_VOUCHER_FIELDS,
  details: detailsFor({ kindId: OWN_KIND, voucher: {}, fields: SAMPLE_VOUCHER_FIELDS, code: SAMPLE_CODE }),
}
const SAMPLE_RECEIPT = {
  fields: SAMPLE_RECEIPT_FIELDS,
  details: detailsFor({
    kindId: RECEIPT_KIND, voucher: { deliver_at: '2027-05-15T08:00:00Z' }, fields: SAMPLE_RECEIPT_FIELDS, at: new Date('2027-01-01T00:00:00Z'),
  }),
}

// The built-ins: the old emails' words, the details block in the middle, a
// line holding an empty field left out.
const heading = text => ({ type: 'heading', data: { text, size: 26, align: 'left', colour: 'text' } })
const line = (words, extra = {}) => ({ type: 'text', data: { doc: richText(words), size: 15, align: 'left', colour: 'text', ...extra } })
const small = words => line(words, { size: 13, colour: 'muted' })
const details = { type: 'details', data: { heading: '', options: {} } }
const viewVoucher = { type: 'button', data: { label: 'View your voucher', link: '{voucher_link}', style: 'filled', colour: 'primary', align: 'center', full_width: false } }
// A field in a line set in bold or italics.
const marked = (doc, key, mark) => ({
  ...doc,
  content: doc.content.map(p => ({ ...p, content: (p.content || []).map(n => (n.type === 'field' && n.attrs.key === key ? { ...n, marks: [{ type: mark }] } : n)) })),
})
const fromLine = { type: 'text', data: { doc: marked(richText('From {from_name}'), 'from_name', 'bold'), size: 15, align: 'left', colour: 'text' } }
// The gift's message in italics, on the email's own background: a section
// background keeps its light colours in dark mode, so a band would stay
// cream in a dark email. The line goes when there is no message.
const message = { type: 'text', data: { doc: marked(richText('{message}'), 'message', 'italic'), size: 15, align: 'left', colour: 'text' } }
const voucherBlocks = title => [
  heading(title),
  line('Hello {holder_first_name},'),
  fromLine,
  message,
  details,
  viewVoucher,
  line('{how_to_spend}'),
  small('{terms}'),
]

const kind = (id, label, builtIn, extra = {}) => ({
  id,
  area: 'vouchers',
  label,
  venue: false,
  fields: FIELDS[id],
  subject_fields: ['brand'],
  recommends: [VOUCHER_LINK, TERMS],
  details: 'required',
  detail_options: [],
  builtIn,
  sample: SAMPLE,
  ...extra,
})

export const kinds = [
  kind(GIFT_KIND, 'Voucher sent as a gift', {
    subject: 'You\'ve been sent a {brand} gift voucher',
    preheader: 'A gift voucher for you, with its code and how to spend it.',
    design: makeDesign('vg', voucherBlocks('{from_name} sent you a gift voucher')),
  }),
  kind(OWN_KIND, 'Voucher to its holder', {
    subject: 'Your {brand} gift voucher',
    preheader: 'Your gift voucher, with its code and how to spend it.',
    design: makeDesign('vo', voucherBlocks('Your gift voucher')),
  }),
  kind(RECEIPT_KIND, 'Buyer\'s receipt for a gift', {
    subject: 'Your {brand} gift voucher receipt',
    preheader: 'Your receipt: the voucher number, its value and when it is sent.',
    design: makeDesign('vr', [
      heading('Thank you for your gift voucher'),
      line('{send_line}'),
      details,
      small(RECEIPT_NOTE),
      small('{terms}'),
    ]),
  }, { recommends: [TERMS], sample: SAMPLE_RECEIPT }),
]
