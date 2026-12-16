// shared/emails/kiosk.js (kiosk): the kiosk receipt email as a kind of the
// guest email designer (the email designer's spec 2.6 and 6, PR 5).
//
// One kind, kiosk.receipt, per venue: the receipt a guest asks for on a
// kiosk's order done screen, sent while the kiosk waits (paid by card) or
// once the till takes payment (an order paid at the counter). Its details
// block is the receipt as the kiosk receipt design prints it (Store tech >
// Receipt & ticket designer), in the printer's columns, so it can't be left
// out. Its built-in design carries the words of the old HTML (receiptEmail()
// in api/src/services/receiptSvc.js). "We don't keep your email address once
// this is sent." is the receipt part's caption (PRIVACY), not a text block, so
// every guest gets it whatever the design's words say (the Pepper assist
// spec's rule for the kinds files, 7.9); the sender, kioskReceipt() and
// sendWaitingReceipts() in receiptSvc.js, calls fieldsFor() and detailsFor()
// and renders through buildGuestEmail().
//
// The receipt's words are the till's: the print operations billOps() makes
// (shared/pos/printing.js) turned into lines by toText() (shared/pos/tickets.js,
// the till's, public), the rule the hub and the receipt previews use, called
// here and never written again.
//
// Imports shared/emailDesign.js and pure shared rules only, never
// shared/emails/index.js or files.js (rule 31).

import { kindFields, venueValues, richText, makeDesign } from '../emailDesign.js'
import { receipt, toText, DEFAULT_COLS } from '../pos/tickets.js'

export const group = 'Kiosk'

export const RECEIPT_KIND = 'kiosk.receipt'

const OWN_FIELDS = [
  { key: 'receipt_link', label: 'Receipt page link', type: 'link', example: 'https://kiosk.macaroonie.com/receipt/abc123', group: 'Receipt' },
]

const FIELDS = kindFields(OWN_FIELDS, { venue: true })

/**
 * The receipt email's field values. venue: { name, address_line1, city,
 * postcode, phone, email } (the venue's row with its website_config contact
 * details); receiptLink: the order's receipt page (the same page as the done
 * screen's QR code). The common fields come from the brand.
 */
export function fieldsFor({ venue, receiptLink }) {
  return {
    receipt_link: String(receiptLink || ''),
    ...venueValues(venue),
  }
}

// Paper only: where the printer cuts and the cash drawer. Not words on the receipt.
const PAPER_ONLY = new Set(['cut', 'drawer'])

// Under the receipt in every email, as its caption: no design's words can drop it.
export const PRIVACY = 'You asked for this receipt on our self-order kiosk. We don\'t keep your email address once this is sent.'


/**
 * The details block's parts: the receipt as its print operations lay it out,
 * in the receipt printer's columns (toText(), DEFAULT_COLS: 80 mm paper). A
 * QR code shows as its words (the email can't show the printed picture); a
 * logo is left out. Guest-typed words on the receipt (the name taken at the
 * kiosk) are values: the renderer escapes them. The caption under it is
 * PRIVACY.
 */
export function detailsFor({ ops = [] } = {}) {
  const paper = (Array.isArray(ops) ? ops : []).filter(op => op && !PAPER_ONLY.has(op.t))
  return [{ type: 'pre', text: toText(paper, DEFAULT_COLS), caption: PRIVACY }]
}

// The sample the designer previews with: a kiosk order on the till's own
// receipt layout (receipt(), the default design), at a fixed moment so the
// preview never reads the clock.
const SAMPLE_BILL = {
  venue: { name: 'Covent Garden', address: ['42 Long Acre', 'London WC2E 9LG'], vatNumber: 'GB 123 4567 89' },
  number: 42, tab: 'ORDER 42', type: 'Eat in', tent: '12', checkNo: '42', at: new Date(2026, 4, 15, 12, 30),
  lines: [
    { qty: 2, name: 'Pad thai (Chicken)', total: 1900, modifiers: [{ text: 'Extra spicy', price: 0 }] },
    { qty: 1, name: 'Lunch deal', total: 950, modifiers: [{ text: 'Spring rolls', price: 0 }, { text: 'Green curry', price: 100 }] },
  ],
  total: 2950,
  vat: [{ rate: 20, net: 2458, vat: 492 }],
  payments: [{ tender: 'Card', amount: 2950 }],
}
const SAMPLE_FIELDS = {
  ...Object.fromEntries(OWN_FIELDS.map(f => [f.key, f.example])),
  venue_name: 'Covent Garden', venue_address: '42 Long Acre, London WC2E 9LG', venue_phone: '+44 20 7946 0958', venue_email: 'hello@example.com',
}
const SAMPLE = { fields: SAMPLE_FIELDS, details: detailsFor({ ops: receipt(SAMPLE_BILL) }) }

const RECEIPT_LINK = { key: 'receipt_link', why: 'Guests keep, see again or print their receipt on its page: add a button or a link to {receipt_link}.' }

// The built-in: the old email's words, the receipt in the middle.
const small = (words, align = 'left') => ({ type: 'text', data: { doc: richText(words), size: 13, align, colour: 'muted' } })
const heading = text => ({ type: 'heading', data: { text, size: 20, align: 'left', colour: 'text' } })
const details = { type: 'details', data: { heading: '', options: {} } }
const viewOnline = { type: 'button', data: { label: 'View it online', link: '{receipt_link}', style: 'filled', colour: 'primary', align: 'left', full_width: false } }

export const kinds = [{
  id: RECEIPT_KIND,
  area: 'kiosk',
  label: 'Kiosk receipt',
  venue: true,
  fields: FIELDS,
  recommends: [RECEIPT_LINK],
  details: 'required',
  detail_options: [],
  builtIn: {
    subject: 'Your receipt from {venue_name}',
    preheader: 'Thanks for your order at {venue_name}.',
    design: makeDesign('kr', [
      small('{venue_name}'),
      heading('Your receipt'),
      details,
      viewOnline,
    ]),
  },
  sample: SAMPLE,
}]
