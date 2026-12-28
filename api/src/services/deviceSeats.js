// src/services/deviceSeats.js
//
// A device switched on in the live restaurant's picture (docs/RESTAURANT_SCENE.md
// 8): the till app opened in a frame with ?seat=<token>, standing at one place
// on a venue's floor plan. It is a real device in every way, so it is offered in
// a practice group or at a practice location only (services/practice.js), asked again each time the token
// is used. The token lets the office frame the app (routes/posSite.js) and says
// where the code the app shows belongs (POST /pos-api/pairings). At a place that
// has a device already the token names it, and the app starts as that device with
// no code to type (startSeat()). The app keeps each place's storage apart (pos/src/lib/seat.js).

import { withTenant } from '../config/db.js'
import { makeLink, readLink } from './previewLinks.js'
import { inVenue, isPracticeGroup, isPracticeVenue } from './practice.js'
import { giveKey } from './linkCodes.js'

const SEAT_HOURS = 12
// A place's name can take 100 letters of any alphabet.
const MAX = 1200

/** app: 'terminal' | 'kds' | 'kiosk', what the place takes. deviceId: the device that stands there, if there is one. */
export async function makeSeat({ tenantId, venueId, place, app, deviceId = null }) {
  const token = await makeLink('device_seat', { t: tenantId, v: venueId, p: place, a: app, ...(deviceId ? { d: deviceId, i: Date.now() } : {}) }, SEAT_HOURS)
  return { token, expires_at: (await readLink('device_seat', token, { max: MAX })).expires_at }
}

/** { tenantId, venueId, place, app, deviceId, madeAt }, or null: run out, not ours, or no longer for practice. */
export async function readSeat(token) {
  const s = await readLink('device_seat', token, { max: MAX })
  if (!s || !(await isPracticeGroup(s.t) || await isPracticeVenue(s.t, s.v))) return null
  return { tenantId: s.t, venueId: s.v, place: s.p, app: s.a, deviceId: s.d || null, madeAt: s.i || 0 }
}

/**
 * Starts the device a seat names with the key its app was just given: true, or
 * false and the app shows its code. Once for each seat: a key given since, as
 * someone took the device over or linked a tablet as it, stands.
 */
export async function startSeat(seat, { pairingId, secretHash, info = {} }) {
  if (!seat?.deviceId) return false
  return inVenue(seat.tenantId, seat.venueId, () => withTenant(seat.tenantId, async tx => {
    const [d] = await tx`
      SELECT id, settings FROM pos_devices
       WHERE id = ${seat.deviceId} AND tenant_id = ${seat.tenantId} AND venue_id = ${seat.venueId} AND kind = ${seat.app} AND revoked_at IS NULL
         AND (paired_at IS NULL OR paired_at < ${new Date(seat.madeAt)})
         FOR UPDATE`
    if (!d) return false
    await giveKey(tx, { tenantId: seat.tenantId, deviceId: d.id, secretHash, info, settings: d.settings, on: true })
    await tx`UPDATE pos_pairings SET claimed_at = now(), device_id = ${d.id}, tenant_id = ${seat.tenantId} WHERE id = ${pairingId}`
    return true
  }))
}
