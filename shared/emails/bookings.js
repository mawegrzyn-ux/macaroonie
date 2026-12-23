// shared/emails/bookings.js (bookings): the table booking emails as kinds of
// the guest email designer (the email designer's spec 2.6, 3.8 and 5.3).
//
// Four kinds, one per booking_email job type: booking.confirmation,
// .reminder, .modification and .cancellation, each per venue. A fifth,
// booking.deposit_request (bookings wave 4, 23 Dec 2026), is the
// pay-your-deposit (or hold-your-card) link staff send after booking: sent
// by sendRequestEmail() in api/src/services/depositRequestSvc.js with
// requestFieldsFor() and requestDetailsFor(). Their fields
// were MERGE_FIELDS in api/src/services/emailSvc.js, typed here; their
// built-in designs carry the words of the old HTML templates
// (emailTemplateDefaults.js). The sender, processEmailJob() in
// api/src/jobs/emailWorker.js, calls fieldsFor() and detailsFor() and
// renders the kind 'booking.' + its job type.
//
// Imports shared/emailDesign.js only, never shared/emails/index.js or
// files.js (rule 31).

import { kindFields, richText, makeDesign } from '../emailDesign.js'

export const group = 'Table bookings'

const OWN_FIELDS = [
  { key: 'guest_name', label: 'Guest name', type: 'text', example: 'John Smith', group: 'Guest' },
  { key: 'guest_email', label: 'Guest email', type: 'text', example: 'john@example.com', group: 'Guest' },
  { key: 'guest_phone', label: 'Guest phone', type: 'text', example: '+44 7700 900000', group: 'Guest', maybe_empty: true },
  { key: 'booking_date', label: 'Booking date', type: 'text', example: 'Friday 15 May 2026', group: 'Booking' },
  { key: 'booking_time', label: 'Start time', type: 'text', example: '19:30', group: 'Booking' },
  { key: 'booking_end_time', label: 'End time', type: 'text', example: '21:00', group: 'Booking', maybe_empty: true },
  { key: 'covers', label: 'Number of guests', type: 'text', example: '4', group: 'Booking' },
  { key: 'table_label', label: 'Table name', type: 'text', example: 'T5', group: 'Booking', maybe_empty: true },
  { key: 'status', label: 'Booking status', type: 'text', example: 'confirmed', group: 'Booking' },
  { key: 'guest_notes', label: 'Guest notes', type: 'multiline', example: 'Window seat please', group: 'Booking', maybe_empty: true },
  { key: 'booking_reference', label: 'Booking reference', type: 'text', example: 'CO-A3F2', group: 'Booking' },
  { key: 'manage_link', label: 'Manage booking link', type: 'link', example: 'https://thaigarden.macaroonie.com/manage/abc-123', group: 'Booking' },
]

const FIELDS = kindFields(OWN_FIELDS, { venue: true })

/**
 * A booking's field values (the venue's clock: venue.timezone, UTC when
 * missing or unknown). The booking's own details come first (what the guest
 * typed, as staff left them), then the customer's. venue: { name,
 * address_line1, city, postcode, phone, email, timezone }. The common fields
 * (brand, legal name, year, links) come from the brand when it is drawn.
 */
export function fieldsFor({ booking, venue, customer, manageBaseUrl }) {
  const startDate = new Date(booking.starts_at)
  const endDate = booking.ends_at ? new Date(booking.ends_at) : null

  let timeZone = 'UTC'
  try { if (venue?.timezone) { new Intl.DateTimeFormat('en-GB', { timeZone: venue.timezone }); timeZone = venue.timezone } } catch { timeZone = 'UTC' }
  const dateOpts = { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone }
  const timeOpts = { hour: '2-digit', minute: '2-digit', hour12: false, timeZone }

  const ref = `${(venue?.name || 'BK').slice(0, 2).toUpperCase()}-${String(booking.id).slice(0, 4).toUpperCase()}`

  return {
    guest_name: booking.guest_name || customer?.name || 'Guest',
    guest_email: booking.guest_email || customer?.email || '',
    guest_phone: booking.guest_phone || customer?.phone || '',
    booking_date: startDate.toLocaleDateString('en-GB', dateOpts),
    booking_time: startDate.toLocaleTimeString('en-GB', timeOpts),
    booking_end_time: endDate ? endDate.toLocaleTimeString('en-GB', timeOpts) : '',
    covers: String(booking.covers || ''),
    table_label: booking.table_label || '',
    status: booking.status || '',
    guest_notes: booking.guest_notes || '',
    booking_reference: ref,
    manage_link: `${manageBaseUrl}/manage/${booking.manage_token}`,
    venue_name: venue?.name || '',
    venue_address: [venue?.address_line1, venue?.city, venue?.postcode].filter(Boolean).join(', '),
    venue_phone: venue?.phone || '',
    venue_email: venue?.email || '',
  }
}

/** The details block's parts: the booking's rows (the table and the notes as the block's options say). */
export function detailsFor(f) {
  return [{
    type: 'rows',
    rows: [
      { label: 'Date', value: f.booking_date },
      { label: 'Time', value: f.booking_end_time ? f.booking_time + ' – ' + f.booking_end_time : f.booking_time },
      { label: 'Guests', value: f.covers },
      { label: 'Table', value: f.table_label, option: 'show_table' },
      { label: 'Reference', value: f.booking_reference },
      { label: 'Notes', value: f.guest_notes, option: 'show_notes' },
    ],
  }]
}

const DETAIL_OPTIONS = [
  { key: 'show_table', label: 'Show the table', default: false },
  { key: 'show_notes', label: 'Show the guest\'s notes', default: false },
]

// ── The deposit link (booking.deposit_request) ─────────────────
const REQUEST_FIELDS_OWN = [
  ...OWN_FIELDS,
  { key: 'pay_link', label: 'Pay your deposit link', type: 'link', example: 'https://thaigarden.macaroonie.com/manage/pay/abc-123', group: 'Deposit' },
  { key: 'deposit_amount', label: 'Deposit (or no-show fee)', type: 'text', example: '£40.00', group: 'Deposit' },
  { key: 'deposit_ask', label: 'What is asked', type: 'text', example: 'a deposit of £40.00', group: 'Deposit' },
  { key: 'pay_by', label: 'Pay by', type: 'text', example: 'Friday 15 May at 18:00', group: 'Deposit', maybe_empty: true },
]
const REQUEST_FIELDS = kindFields(REQUEST_FIELDS_OWN, { venue: true })

/**
 * A deposit link's field values: the booking's (fieldsFor()) and the
 * request's. request: { kind: 'deposit' | 'card_hold', amount_pence,
 * currency, pay_by }; link: the guest's pay page (its token is in it).
 */
export function requestFieldsFor({ booking, venue, customer, manageBaseUrl, request, link }) {
  const f = fieldsFor({ booking, venue, customer, manageBaseUrl })
  let timeZone = 'UTC'
  try { if (venue?.timezone) { new Intl.DateTimeFormat('en-GB', { timeZone: venue.timezone }); timeZone = venue.timezone } } catch { timeZone = 'UTC' }
  let amount
  try {
    amount = new Intl.NumberFormat('en-GB', { style: 'currency', currency: request.currency || 'GBP' }).format(request.amount_pence / 100)
  } catch {
    amount = (request.amount_pence / 100).toFixed(2)
  }
  const payBy = request.pay_by
    ? new Date(request.pay_by).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone }) + ' at ' +
      new Date(request.pay_by).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone })
    : ''
  return {
    ...f,
    pay_link: link,
    deposit_amount: amount,
    deposit_ask: request.kind === 'card_hold' ? 'a card to hold your table (nothing is charged now)' : 'a deposit of ' + amount,
    pay_by: payBy,
  }
}

/** The details block's parts for a deposit link: the booking's rows, then what is asked and by when. */
export function requestDetailsFor(f, kind = 'deposit') {
  const [rows] = detailsFor(f)
  return [{
    type: 'rows',
    rows: [
      ...rows.rows,
      { label: kind === 'card_hold' ? 'No-show fee' : 'Deposit', value: f.deposit_amount },
      { label: 'Pay by', value: f.pay_by },
    ],
  }]
}

const MANAGE = { key: 'manage_link', why: 'Guests can\'t change or cancel without the manage link: add a button or a link to {manage_link}.' }

const sampleFields = Object.fromEntries(OWN_FIELDS.map(f => [f.key, f.example]))
const SAMPLE = {
  fields: { ...sampleFields, venue_name: 'Covent Garden', venue_address: '42 Long Acre, London WC2E 9LG', venue_phone: '+44 20 7946 0958', venue_email: 'hello@example.com' },
  details: detailsFor(sampleFields),
}

// The built-ins: a heading, a line under it, the details, then the manage
// button with its note (the old templates' words).
const heading = text => ({ type: 'heading', data: { text, size: 26, align: 'left', colour: 'text' } })
const line = (words, extra = {}) => ({ type: 'text', data: { doc: richText(words), size: 15, align: 'left', colour: 'muted', ...extra } })
const note = words => line(words, { size: 13, align: 'center' })
const details = { type: 'details', data: { heading: '', options: { show_table: false, show_notes: false } } }
const manage = label => ({ type: 'button', data: { label, link: '{manage_link}', style: 'filled', colour: 'primary', align: 'center', full_width: false } })

const kind = (id, label, builtIn, extra = {}) => ({
  id: 'booking.' + id,
  area: 'bookings',
  label,
  venue: true,
  fields: FIELDS,
  recommends: [MANAGE],
  details: 'optional',
  detail_options: DETAIL_OPTIONS,
  builtIn,
  sample: SAMPLE,
  ...extra,
})

export const kinds = [
  kind('confirmation', 'Booking confirmed', {
    subject: 'Booking confirmed at {venue_name}',
    preheader: 'Your table at {venue_name} on {booking_date} at {booking_time}.',
    design: makeDesign('bc', [
      heading('You\'re booked, {guest_name}!'),
      line('Your table at {venue_name} is confirmed.'),
      details,
      manage('View or manage your booking'),
      note('Need to change the date, time, or number of guests? Use the link above.'),
    ]),
  }),
  kind('reminder', 'Booking reminder', {
    subject: 'Reminder: your booking at {venue_name} is coming up',
    preheader: 'See you on {booking_date} at {booking_time}.',
    design: makeDesign('br', [
      heading('See you soon, {guest_name}'),
      line('Just a reminder that your booking is coming up.'),
      details,
      manage('View your booking'),
      note('Can\'t make it? Please let us know as soon as possible so we can offer the table to another guest.'),
    ]),
  }),
  kind('modification', 'Booking changed', {
    subject: 'Booking updated at {venue_name}',
    preheader: 'Your booking is now {booking_date} at {booking_time}.',
    design: makeDesign('bm', [
      heading('Booking updated, {guest_name}'),
      line('Your booking at {venue_name} has been changed. Here are the new details:'),
      details,
      manage('View or manage your booking'),
      note('Need to change the date, time, or number of guests? Use the link above.'),
    ]),
  }),
  // The deposit link: the button is the pay page (its own link, never stored).
  kind('deposit_request', 'Deposit request', {
    subject: 'Please confirm your booking at {venue_name}',
    preheader: 'We ask for {deposit_ask} to hold your table on {booking_date}.',
    design: makeDesign('bd', [
      heading('One more step, {guest_name}'),
      line('To hold your table at {venue_name}, we ask for {deposit_ask}.'),
      details,
      { type: 'button', data: { label: 'Pay your deposit', link: '{pay_link}', style: 'filled', colour: 'primary', align: 'center', full_width: false } },
      note('Please pay by {pay_by}.'),
      note('The link is yours alone: please don\'t share it.'),
    ]),
  }, {
    fields: REQUEST_FIELDS,
    recommends: [{ key: 'pay_link', why: 'Guests can\'t pay without the link: add a button or a link to {pay_link}.' }],
    sample: (() => {
      const own = Object.fromEntries(REQUEST_FIELDS_OWN.map(x => [x.key, x.example]))
      const fields = { ...own, venue_name: 'Covent Garden', venue_address: '42 Long Acre, London WC2E 9LG', venue_phone: '+44 20 7946 0958', venue_email: 'hello@example.com' }
      return { fields, details: requestDetailsFor(fields) }
    })(),
  }),
  // A cancelled booking can't be changed: no manage link is asked for.
  kind('cancellation', 'Booking cancelled', {
    subject: 'Booking cancelled at {venue_name}',
    preheader: 'Your booking on {booking_date} at {booking_time} is cancelled.',
    design: makeDesign('bx', [
      heading('Booking cancelled'),
      line('Hi {guest_name}, your booking at {venue_name} has been cancelled.'),
      details,
      line('Changed your mind? You can always book a new table at any time.'),
    ]),
  }, { recommends: [] }),
]
