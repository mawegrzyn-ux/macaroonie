// shared/bookingEmail.js
//
// When a staff change can email the guest (BK2, outstanding 165): one rule
// for the API's /bookings/:id/guest, Pepper's update_guest_details card and
// the staff screens' email ticks (the booking drawer, the phone's editors).
//   CLOSED_STATUSES  a booking that is over: cancelled, no-show, checked out
//   isNewEmail       an address that is set and is not the booking's own
//                    (spaces and capitals ignored)
//   canEmailGuest    the guest can be emailed about a change: an address,
//                    a booking not closed, arrived or seated, and a start
//                    still ahead
// Plain ESM, no imports: the API, Pepper and the admin read the same file.

export const CLOSED_STATUSES = ['cancelled', 'no_show', 'checked_out']
const NO_EMAIL = new Set([...CLOSED_STATUSES, 'arrived', 'seated'])

const norm = v => String(v ?? '').trim().toLowerCase()

/** Whether `email` is set and is not the booking's own address. */
export function isNewEmail(booking, email) {
  return !!norm(email) && norm(email) !== norm(booking?.guest_email)
}

/**
 * Whether the guest can be emailed about a change to `booking`: an address
 * (after the change: `email`, else the booking's), a status not closed,
 * arrived or seated, and a start (after the change: `startsAt`, else the
 * booking's) after `now`.
 */
export function canEmailGuest(booking, { email, startsAt, now = Date.now() } = {}) {
  const to = email === undefined ? booking?.guest_email : email
  if (!booking || !norm(to) || NO_EMAIL.has(booking.status)) return false
  const at = new Date(startsAt ?? booking.starts_at).getTime()
  return Number.isFinite(at) && at > now
}
