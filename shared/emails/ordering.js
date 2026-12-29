// shared/emails/ordering.js (ordering): the online order emails as kinds of
// the guest email designer (the email designer's spec 2.6 and 6, PR 2).
//
// Five kinds: order.confirmation (the order is placed), order.ready (ready to
// collect), order.cancelled (rejected or cancelled), and for a delivery
// (migration 433) order.delivery in the confirmation's place and order.sent
// (on its way) in the ready one's, each per venue. kindOfJob() picks the kind
// for an order_email job type and its order. Their built-in designs carry the
// words of the old HTML (render() and layout() in jobs/orderEmailWorker.js);
// the details are the order's lines and totals, itemsTable()'s rule moved
// here as detailsFor(). The sender, processOrderEmailJob() in
// api/src/jobs/orderEmailWorker.js, calls fieldsFor() and detailsFor() and
// renders the kind kindOfJob() gives.
//
// Imports shared/emailDesign.js and pure shared rules (orderPricing.js for
// money, combos.js for a meal deal's parts), never shared/emails/index.js or
// files.js (rule 31).

import { kindFields, venueValues, richText, makeDesign } from '../emailDesign.js'
import { formatPence } from '../orderPricing.js'
import { countParts } from '../combos.js'
import { addressLine } from '../delivery.js'

export const group = 'Online orders'

/** The kind each order_email job type sends (email_log.template_type keeps the job type). */
export const KIND_OF_JOB = Object.freeze({
  order_confirmation: 'order.confirmation',
  order_ready: 'order.ready',
  order_sent: 'order.sent',
  order_cancelled: 'order.cancelled',
})

/** The kind a job type sends for an order (null: not one): a delivery has a confirmation of its own. */
export function kindOfJob(type, order) {
  if (!Object.hasOwn(KIND_OF_JOB, type)) return null
  return type === 'order_confirmation' && order?.fulfilment === 'delivery' ? 'order.delivery' : KIND_OF_JOB[type]
}

// Every field of the kinds; each kind lists the ones its email can fill.
const F = {
  guest_name: { key: 'guest_name', label: 'Guest name', type: 'text', example: 'John Smith', group: 'Guest' },
  allergy_note: { key: 'allergy_note', label: 'Allergy note', type: 'multiline', example: 'No peanuts, please', group: 'Guest', maybe_empty: true },
  order_number: { key: 'order_number', label: 'Order number', type: 'text', example: '42', group: 'Order' },
  collect_day: { key: 'collect_day', label: 'Collection day', type: 'text', example: 'Friday 15 May', group: 'Order' },
  collect_time: { key: 'collect_time', label: 'Collection time', type: 'text', example: '18:30', group: 'Order' },
  collect_words: { key: 'collect_words', label: 'From or at (from: as soon as possible)', type: 'text', example: 'at', group: 'Order' },
  payment_line: { key: 'payment_line', label: 'How it is paid', type: 'text', example: 'Please pay when you collect.', group: 'Order', maybe_empty: true },
  cancel_reason: { key: 'cancel_reason', label: 'Reason for cancelling', type: 'multiline', example: 'Sorry, we have run out of rice tonight.', group: 'Order', maybe_empty: true },
  refund_line: { key: 'refund_line', label: 'Refund line', type: 'text', example: 'We have refunded £24.50. It can take a few days to reach your account.', group: 'Order', maybe_empty: true },
  order_link: { key: 'order_link', label: 'Order page link', type: 'link', example: 'https://thaigarden.macaroonie.com/order/status/abc-123', group: 'Order' },
  collection_instructions: { key: 'collection_instructions', label: 'Collection instructions', type: 'multiline', example: 'Come to the takeaway window on Church Street.', group: 'Online ordering setup', maybe_empty: true },
  deliver_day: { key: 'deliver_day', label: 'Delivery day', type: 'text', example: 'Thursday 31 December', group: 'Order' },
  deliver_time: { key: 'deliver_time', label: 'Delivery time', type: 'text', example: '18:30', group: 'Order' },
  delivery_address: { key: 'delivery_address', label: 'Delivery address', type: 'text', example: '1 High Street, Ware, SG12 9DP', group: 'Order' },
  delivery_note: { key: 'delivery_note', label: 'Words about delivery', type: 'multiline', example: 'Our driver calls when they are outside.', group: 'Online ordering setup', maybe_empty: true },
  confirmation_note: { key: 'confirmation_note', label: 'Confirmation email note', type: 'multiline', example: 'Thanks for ordering with us!', group: 'Online ordering setup', maybe_empty: true },
}
const own = (...keys) => keys.map(k => F[k])
const BASE = ['guest_name', 'order_number', 'collect_day', 'collect_time', 'collect_words', 'order_link']
const DELIVERED = ['guest_name', 'order_number', 'deliver_day', 'deliver_time', 'delivery_address', 'order_link', 'payment_line', 'allergy_note', 'delivery_note']
const FIELDS = {
  'order.delivery': kindFields(own(...DELIVERED, 'confirmation_note'), { venue: true }),
  'order.sent': kindFields(own(...DELIVERED), { venue: true }),
  'order.confirmation': kindFields(own(...BASE, 'payment_line', 'allergy_note', 'collection_instructions', 'confirmation_note'), { venue: true }),
  'order.ready': kindFields(own(...BASE, 'payment_line', 'allergy_note', 'collection_instructions'), { venue: true }),
  'order.cancelled': kindFields(own(...BASE, 'cancel_reason', 'refund_line'), { venue: true }),
}

// The collection day and time on the venue's clock (venues.timezone, checked
// when saved; UTC when it is missing or not a zone, as bookings do).
function when(order, venue) {
  let tz = 'UTC'
  try { if (venue?.timezone) { new Intl.DateTimeFormat('en-GB', { timeZone: venue.timezone }); tz = venue.timezone } } catch { tz = 'UTC' }
  const d = new Date(order.promised_at)
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'long', day: 'numeric', month: 'long' }).format(d)
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(d)
  return { day, time }
}

// How the order is paid, as each email said it: the confirmation says paid
// online or pay when you collect; the ready email only asks an unpaid order
// to pay; the cancelled email says nothing (refund_line). What is still due
// is the total less what was paid (a placed order: these emails go only to
// one), whatever the method: all of it (Pay when you collect), or what the
// card and gift vouchers didn't pay (O1, migration 358; a voucher put back
// before the order was placed leaves its part to pay), named.
function paymentLine(order, kindId) {
  const voucher = Number(order.voucher_pence) || 0
  const total = Number(order.total_pence) || 0
  const left = Math.max(0, total - (Number(order.paid_pence) || 0))
  const some = left > 0 && left < total ? formatPence(left, order.currency) : null
  const atCounter = order.fulfilment === 'delivery'
    ? (some ? 'Please pay the driver ' + some + '.' : 'Please pay the driver.')
    : (some ? 'Please pay ' + some + ' when you collect.' : 'Please pay when you collect.')
  if (kindId === 'order.confirmation' || kindId === 'order.delivery') {
    if (order.payment_status === 'paid') {
      return voucher > 0 && voucher >= total ? 'Paid by gift voucher.'
        : voucher > 0 ? 'Paid online and by gift voucher.' : 'Paid online.'
    }
    return left > 0 ? atCounter : ''
  }
  if (kindId === 'order.ready' || kindId === 'order.sent') {
    return order.payment_status !== 'paid' && left > 0 ? atCounter : ''
  }
  return ''
}

// What was refunded, by where it went (refund_line): money to the guest's
// account, and what went back on gift vouchers (voucher_refunded_pence, the
// worker's sum of the order's gift_voucher payments' refunds).
function refundLine(order) {
  const all = Number(order.refunded_pence) || 0
  if (!(all > 0)) return ''
  const onVouchers = Math.min(all, Math.max(0, Number(order.voucher_refunded_pence) || 0))
  const toAccount = all - onVouchers
  const fmt = p => formatPence(p, order.currency)
  return [
    toAccount > 0 ? 'We have refunded ' + fmt(toAccount) + '. It can take a few days to reach your account.' : '',
    onVouchers > 0 ? 'We have put ' + fmt(onVouchers) + ' back on your gift voucher' + (Number(order.voucher_refunds) > 1 ? 's' : '') + '.' : '',
  ].filter(Boolean).join(' ')
}

/**
 * An order's field values for a kind. order: the orders row; venue: { name,
 * timezone, address_line1, city, postcode, phone, email } (its website_config
 * contact details); ordering: the venue's ordering_settings
 * (collection_instructions, confirmation_note, delivery_instructions); orderLink: the guest's order
 * page. Guest-typed text (the name, the allergy note) goes in as values only:
 * the renderer escapes it. The common fields come from the brand.
 */
export function fieldsFor({ kindId, order, venue, ordering, orderLink }) {
  const { day, time } = when(order, venue)
  return {
    guest_name: order.guest_name || '',
    order_number: String(order.order_number ?? ''),
    collect_day: day,
    collect_time: time,
    collect_words: order.is_asap ? 'from' : 'at',
    deliver_day: day,
    deliver_time: time,
    delivery_address: order.fulfilment === 'delivery' ? addressLine(order.delivery) : '',
    delivery_note: ordering?.delivery_instructions || '',
    order_link: orderLink || '',
    payment_line: paymentLine(order, kindId),
    allergy_note: order.allergy_note || '',
    collection_instructions: ordering?.collection_instructions || '',
    confirmation_note: ordering?.confirmation_note || '',
    cancel_reason: order.cancel_reason || '',
    refund_line: refundLine(order),
    ...venueValues(venue),
  }
}

/**
 * The details block's parts: the order's lines (each dish with its options, a
 * meal deal's parts and the guest's note under it) and totals (subtotal, each
 * promotion, each charge an order flow put on, the tip, the total, then the
 * VAT included at each rate, shown while the block's show_vat is on). Money by
 * formatPence() in the order's currency. items: order_items in their order;
 * promotions: order_promotions (name, code, discount_pence).
 */
export function detailsFor({ order, items = [], promotions = [] }) {
  const money = p => formatPence(p, order.currency)
  const lines = items.map(i => {
    const opts = (i.options || []).map(o => o.label).join(', ')
    // A combo's picks, one per line under it (migration 171).
    const parts = countParts(i.parts).map(({ part: p, count }) => {
      const po = (p.options || []).map(o => o.label).join(', ')
      return (count > 1 ? count + ' x ' : '') + p.name + (po ? ' (' + po + ')' : '')
    })
    return { qty: i.qty, name: i.name, amount: money(i.line_total_pence), sub: [opts, ...parts, i.note ? 'Note: ' + i.note : ''].filter(Boolean) }
  })
  const vatByRate = {}
  // Charges an order flow put on (migration 236) carry VAT of their own.
  const charges = Array.isArray(order.charges) ? order.charges : []
  for (const i of [...items, ...charges]) {
    const r = Number(i.vat_rate)
    if (r > 0) vatByRate[r] = (vatByRate[r] || 0) + (Number(i.vat_pence) || 0)
  }
  const totals = [
    { label: 'Subtotal', amount: money(order.subtotal_pence) },
    ...promotions.map(p => ({ label: p.name + (p.code ? ' (' + p.code + ')' : ''), amount: '-' + money(p.discount_pence), kind: 'discount' })),
    ...charges.map(x => ({ label: x.label || x.name, amount: money(x.amount_pence) })),
    ...(order.tip_pence ? [{ label: 'Tip', amount: money(order.tip_pence) }] : []),
    { label: 'Total', amount: money(order.total_pence), kind: 'total' },
    ...(Number(order.voucher_pence) > 0 ? [{ label: 'Paid by gift voucher', amount: '-' + money(order.voucher_pence) }] : []),
    ...Object.entries(vatByRate).map(([r, v]) => ({ label: 'Includes VAT at ' + Number(r) + '%', amount: money(v), kind: 'small', option: 'show_vat' })),
  ]
  return [{ type: 'lines', lines, totals }]
}

const DETAIL_OPTIONS = [
  { key: 'show_vat', label: 'Show the VAT included', default: true },
]

const ORDER_LINK = { key: 'order_link', why: 'Guests follow their order on its page: add a button or a link to {order_link}.' }

// The sample the designer previews with: a dish with options and a note, a
// meal deal with its parts, a promotion, a charge, a tip and VAT at two rates.
const SAMPLE_ORDER = {
  currency: 'GBP', subtotal_pence: 3050, tip_pence: 200, total_pence: 3100, refunded_pence: 0,
  charges: [{ label: 'Bag', amount_pence: 50, vat_rate: '20.00', vat_pence: 8 }],
}
const SAMPLE_ITEMS = [
  { qty: 2, name: 'Pad thai', options: [{ label: 'Chicken' }, { label: 'Extra spicy' }], line_total_pence: 1900, vat_rate: '20.00', vat_pence: 317, note: 'No peanuts' },
  {
    qty: 1, name: 'Lunch deal', options: [], line_total_pence: 1150, vat_rate: '20.00', vat_pence: 192,
    parts: [{ name: 'Spring rolls' }, { name: 'Green curry', options: [{ label: 'Tofu' }] }, { name: 'Jasmine rice' }, { name: 'Jasmine rice' }],
  },
]
const SAMPLE_PROMOTIONS = [{ name: 'Lunch offer', code: 'LUNCH', discount_pence: 200 }]
const SAMPLE = {
  fields: {
    ...Object.fromEntries(Object.values(F).map(f => [f.key, f.example])),
    venue_name: 'Covent Garden', venue_address: '42 Long Acre, London WC2E 9LG', venue_phone: '+44 20 7946 0958', venue_email: 'hello@example.com',
  },
  details: detailsFor({ order: SAMPLE_ORDER, items: SAMPLE_ITEMS, promotions: SAMPLE_PROMOTIONS }),
}

// The built-ins: the venue's name, a heading, the old emails' lines (a line
// holding an empty field goes), the details on the confirmation, then the
// order page button.
const small = words => ({ type: 'text', data: { doc: richText(words), size: 13, align: 'left', colour: 'muted' } })
const heading = (text, size = 26) => ({ type: 'heading', data: { text, size, align: 'left', colour: 'text' } })
const line = (words, colour = 'text') => ({ type: 'text', data: { doc: richText(words), size: 15, align: 'left', colour } })
const details = { type: 'details', data: { heading: '', options: { show_vat: true } } }
const viewOrder = { type: 'button', data: { label: 'View your order', link: '{order_link}', style: 'filled', colour: 'primary', align: 'left', full_width: false } }

const kind = (name, label, builtIn, extra = {}) => ({
  id: 'order.' + name,
  area: 'ordering',
  label,
  venue: true,
  fields: FIELDS['order.' + name],
  recommends: [ORDER_LINK],
  details: 'optional',
  detail_options: DETAIL_OPTIONS,
  builtIn,
  sample: SAMPLE,
  ...extra,
})

export const kinds = [
  kind('confirmation', 'Order confirmed', {
    subject: 'Order #{order_number} confirmed – {venue_name}',
    preheader: 'Collect {collect_words} {collect_time}, {collect_day}.',
    design: makeDesign('oc', [
      small('{venue_name}'),
      heading('Order #{order_number} confirmed'),
      line('Thanks {guest_name}, we have your order.'),
      heading('Collect {collect_words} {collect_time}, {collect_day}.', 16),
      line('{collection_instructions}', 'muted'),
      details,
      line('{payment_line}', 'muted'),
      line('Allergy note: {allergy_note}', 'muted'),
      line('{confirmation_note}', 'muted'),
      viewOrder,
    ]),
  }),
  kind('delivery', 'Delivery confirmed', {
    subject: 'Order #{order_number} confirmed – {venue_name}',
    preheader: 'We deliver around {deliver_time}, {deliver_day}.',
    design: makeDesign('od', [
      small('{venue_name}'),
      heading('Order #{order_number} confirmed'),
      line('Thanks {guest_name}, we have your order.'),
      heading('We deliver around {deliver_time}, {deliver_day}.', 16),
      line('To {delivery_address}'),
      line('{delivery_note}', 'muted'),
      details,
      line('{payment_line}', 'muted'),
      line('Allergy note: {allergy_note}', 'muted'),
      line('{confirmation_note}', 'muted'),
      viewOrder,
    ]),
  }),
  kind('sent', 'Order on its way', {
    subject: 'Order #{order_number} is on its way – {venue_name}',
    preheader: '{guest_name}, your order is on its way.',
    design: makeDesign('os', [
      small('{venue_name}'),
      heading('Order #{order_number} is on its way'),
      line('{guest_name}, your order has left us and is on its way to {delivery_address}.'),
      line('{delivery_note}', 'muted'),
      line('{payment_line}'),
      viewOrder,
    ]),
  }),
  kind('ready', 'Order ready', {
    subject: 'Order #{order_number} is ready – {venue_name}',
    preheader: '{guest_name}, your order is ready to collect.',
    design: makeDesign('or', [
      small('{venue_name}'),
      heading('Order #{order_number} is ready'),
      line('{guest_name}, your order is ready to collect.'),
      line('{collection_instructions}', 'muted'),
      line('{payment_line}'),
      viewOrder,
    ]),
  }),
  kind('cancelled', 'Order cancelled', {
    subject: 'Order #{order_number} cancelled – {venue_name}',
    preheader: 'Sorry {guest_name}, we can\'t make your order this time.',
    design: makeDesign('ox', [
      small('{venue_name}'),
      heading('Order #{order_number} cancelled'),
      line('Sorry {guest_name}, we can\'t make your order this time.'),
      line('{cancel_reason}', 'muted'),
      line('{refund_line}'),
      viewOrder,
    ]),
  }),
]
