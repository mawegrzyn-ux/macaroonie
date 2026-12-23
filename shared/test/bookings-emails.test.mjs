// shared/test/bookings-emails.test.mjs (bookings): the booking kinds' own
// rules (shared/emails/bookings.js). The checks every kind gets stay in
// emails-registry.test.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fieldsFor } from '../emails/bookings.js'
import { venueValues } from '../emailDesign.js'

const booking = { id: 'abcd1234-0000', starts_at: '2026-07-03T18:30:00Z', covers: 2, manage_token: 'tok' }

test('bookings: the location fields are venueValues(), the one rule (ordering item 300)', () => {
  const venues = [
    { name: 'Soho', address_line1: '1 Road', city: '', postcode: 'W1', phone: '020', email: 'soho@example.com', timezone: 'Europe/London' },
    { name: 'Leeds', address_line1: null, city: 'Leeds', postcode: null, phone: null, email: null },
    {},
    null,
  ]
  for (const venue of venues) {
    const f = fieldsFor({ booking, venue, manageBaseUrl: 'https://thai.test' })
    const want = venueValues(venue)
    for (const key of Object.keys(want)) assert.equal(f[key], want[key], key + ' for ' + JSON.stringify(venue))
  }
  assert.equal(fieldsFor({ booking, venue: venues[0], manageBaseUrl: '' }).venue_address, '1 Road, W1', 'an empty part left out')
})
