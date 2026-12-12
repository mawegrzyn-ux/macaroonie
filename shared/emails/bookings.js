// shared/emails/bookings.js (bookings): the table booking emails as kinds of
// the guest email designer (the email designer's spec 2.6, 3.8 and 5.3).
//
// Four kinds, one per booking_email job type: booking.confirmation,
// .reminder, .modification and .cancellation, each per venue. Their fields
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
