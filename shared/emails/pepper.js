// shared/emails/pepper.js (pepper): the booking code a guest gets when an AI
// changes or cancels their booking, as a kind of the guest email designer
// (the email designer's spec 2.6 and 6, PR 6).
//
// One kind, pepper.booking_code, per venue (the booking's location): the
// six-digit code a guest gives the website chat or their own AI app (the
// guest connector) so it can change or cancel the booking
// (request_booking_code, api/src/ai/codes.js). Its details block (the code,
// large) can't be left out. The code is no field: it is in the details only,
// so no subject, inbox line or words can carry it, and the subject stays
// without it, as it always was. Its built-in design carries the words of the
// old HTML (sendCodeEmail() in api/src/ai/codes.js), which now calls
// fieldsFor() and detailsFor() and renders through buildGuestEmail().
//
// The group's heading in the Email picker is the staff assistant's name
// (ASSISTANT_NAME, shared/assistant.js); the guest never sees it.
//
// Imports shared/emailDesign.js and pepper's own shared/assistant.js only,
// never shared/emails/index.js or files.js (rule 31).

import { kindFields, venueValues, richText, makeDesign } from '../emailDesign.js'
import { ASSISTANT_NAME } from '../assistant.js'

export const group = ASSISTANT_NAME

export const CODE_KIND = 'pepper.booking_code'

const OWN_FIELDS = [
  { key: 'guest_name', label: 'Guest name', type: 'text', example: 'John Smith', group: 'Guest', maybe_empty: true },
  { key: 'minutes', label: 'Minutes the code works for', type: 'text', example: '15', group: 'Code' },
]

const FIELDS = kindFields(OWN_FIELDS, { venue: true })

/**
 * The code email's field values. booking: the booking row (guest_name, as
 * the guest or staff typed it: a value the renderer escapes); venue: { name,
 * address_line1, city, postcode, phone, email } (the booking's venue with
 * its website_config contact details); minutes: how long the code works.
 * The common fields (brand, legal name, year, links) come from the brand.
 * The code itself is never a field: detailsFor() takes it.
 */
export function fieldsFor({ booking, venue, minutes }) {
  return {
    guest_name: String(booking?.guest_name ?? ''),
    minutes: String(minutes ?? ''),
    ...venueValues(venue),
  }
}

/** The details block's parts: the code, large, on its own line. */
export function detailsFor({ code } = {}) {
  return [{ type: 'code', code: String(code ?? ''), caption: '' }]
}

const SAMPLE_FIELDS = {
  ...Object.fromEntries(OWN_FIELDS.map(f => [f.key, f.example])),
  venue_name: 'Covent Garden', venue_address: '42 Long Acre, London WC2E 9LG', venue_phone: '+44 20 7946 0958', venue_email: 'hello@example.com',
}
const SAMPLE = { fields: SAMPLE_FIELDS, details: detailsFor({ code: '482913' }) }

// The built-in: the old email's words, the code in the middle.
const line = words => ({ type: 'text', data: { doc: richText(words), size: 15, align: 'left', colour: 'text' } })
const details = { type: 'details', data: { heading: '', options: {} } }

export const kinds = [{
  id: CODE_KIND,
  area: 'pepper',
  label: 'Booking change code',
  venue: true,
  fields: FIELDS,
  recommends: [],
  details: 'required',
  detail_options: [],
  builtIn: {
    subject: 'Your code to change your booking at {venue_name}',
    preheader: 'The code works for {minutes} minutes. Nothing changes without it.',
    design: makeDesign('pb', [
      line('Hi {guest_name},'),
      line('Someone asked an AI assistant to change or cancel your booking at {venue_name}. If that was you, give it this code:'),
      details,
      line('The code works for {minutes} minutes. If it wasn\'t you, ignore this email: nothing changes without the code.'),
    ]),
  },
  sample: SAMPLE,
}]
