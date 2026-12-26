// src/services/deviceSeats.js
//
// A device switched on in the live restaurant's picture (docs/RESTAURANT_SCENE.md
// 8): the till app opened in a frame with ?seat=<token>, standing at one place
// on a venue's floor plan. It is a real device in every way, so it is offered in
// a practice group or at a practice location only (services/practice.js), asked again each time the token
// is used. The token lets the office frame the app (routes/posSite.js) and says
// where the code the app shows belongs (POST /pos-api/pairings); it signs
// nobody in. The app keeps each place's storage apart (pos/src/lib/seat.js).

import { makeLink, readLink } from './previewLinks.js'
import { isPracticeGroup, isPracticeVenue } from './practice.js'

const SEAT_HOURS = 12
// A place's name can take 100 letters of any alphabet.
const MAX = 1200

/** app: 'terminal' | 'kds' | 'kiosk', what the place takes. */
export async function makeSeat({ tenantId, venueId, place, app }) {
  const token = await makeLink('device_seat', { t: tenantId, v: venueId, p: place, a: app }, SEAT_HOURS)
  return { token, expires_at: (await readLink('device_seat', token, { max: MAX })).expires_at }
}

/** { tenantId, venueId, place, app }, or null: run out, not ours, or no longer for practice. */
export async function readSeat(token) {
  const s = await readLink('device_seat', token, { max: MAX })
  if (!s || !(await isPracticeGroup(s.t) || await isPracticeVenue(s.t, s.v))) return null
  return { tenantId: s.t, venueId: s.v, place: s.p, app: s.a }
}
