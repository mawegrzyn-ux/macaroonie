// When a staff change can email the guest (shared/bookingEmail.js, BK2 R6):
// the one rule the API's /bookings/:id/guest, Pepper's card and the staff
// screens' ticks read.
// Run: node --test shared/test/ shared/pos/test/

import test from 'node:test'
import assert from 'node:assert/strict'
import { CLOSED_STATUSES, isNewEmail, canEmailGuest } from '../bookingEmail.js'

const NOW = Date.parse('2026-12-12T12:00:00Z')
const AHEAD = '2026-12-13T19:00:00Z'
const BEGUN = '2026-12-12T11:59:00Z'
const b = (over = {}) => ({ status: 'confirmed', guest_email: 'ada@example.test', starts_at: AHEAD, ...over })

test('isNewEmail: set and not the booking\'s own, spaces and capitals ignored', () => {
  assert.equal(isNewEmail(b(), 'ben@example.test'), true)
  assert.equal(isNewEmail(b(), ' ADA@example.test '), false, 'the same address')
  assert.equal(isNewEmail(b(), ''), false, 'blank')
  assert.equal(isNewEmail(b(), '   '), false, 'spaces')
  assert.equal(isNewEmail(b(), null), false)
  assert.equal(isNewEmail(b({ guest_email: null }), 'ada@example.test'), true, 'a booking with no email')
})

test('canEmailGuest: an address, open, not arrived or seated, and still ahead', () => {
  assert.equal(canEmailGuest(b(), { now: NOW }), true)
  for (const status of [...CLOSED_STATUSES, 'arrived', 'seated']) {
    assert.equal(canEmailGuest(b({ status }), { now: NOW }), false, status)
  }
  for (const status of ['unconfirmed', 'confirmed', 'reconfirmed']) {
    assert.equal(canEmailGuest(b({ status }), { now: NOW }), true, status)
  }
  assert.equal(canEmailGuest(b({ starts_at: BEGUN }), { now: NOW }), false, 'already begun')
  assert.equal(canEmailGuest(b({ starts_at: new Date(NOW).toISOString() }), { now: NOW }), false, 'starting now is not ahead')
  assert.equal(canEmailGuest(b({ guest_email: null }), { now: NOW }), false, 'no address')
  assert.equal(canEmailGuest(null, { now: NOW }), false)
})

test('canEmailGuest: the address and the start after the change', () => {
  assert.equal(canEmailGuest(b({ guest_email: null }), { email: 'new@example.test', now: NOW }), true, 'a new address')
  assert.equal(canEmailGuest(b(), { email: null, now: NOW }), false, 'the address taken off')
  assert.equal(canEmailGuest(b(), { email: '  ', now: NOW }), false, 'a blank box')
  assert.equal(canEmailGuest(b(), { startsAt: BEGUN, now: NOW }), false, 'moved to a time that has begun')
  assert.equal(canEmailGuest(b({ starts_at: BEGUN }), { startsAt: AHEAD, now: NOW }), true, 'moved ahead')
  assert.equal(canEmailGuest(b(), { startsAt: 'not a date', now: NOW }), false)
})

test('CLOSED_STATUSES: cancelled, no-show, checked out', () => {
  assert.deepEqual(CLOSED_STATUSES, ['cancelled', 'no_show', 'checked_out'])
})
