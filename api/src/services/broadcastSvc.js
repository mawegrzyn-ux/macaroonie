// src/services/broadcastSvc.js
// Thin wrapper around ws.broadcast().
// Call after any booking create / update / delete so the timeline
// auto-refreshes without polling.
//
// Import and call from:
//   - routes/bookings.js  (POST /bookings, PATCH status, PATCH move)
//   - routes/payments.js  (webhook: payment_intent.succeeded)
//
// A guest's manage link (manage_token) never goes to staff (BK2 R9): the
// socket sends withoutToken(booking), and routes/bookings.js runs every
// answer through it. widgetBooking() (holdBooking.js) keeps it for the guest.

import { broadcast } from '../config/ws.js'

function strip(v) {
  if (!v || typeof v !== 'object' || v instanceof Date || Buffer.isBuffer(v)) return v
  if (Array.isArray(v)) return v.map(strip)
  if (!('manage_token' in v)) return v
  const { manage_token, ...rest } = v
  return rest
}

/**
 * The payload with `manage_token` taken off: an object, each element of an
 * array, and each object or array value one level down ({ moved, displaced }).
 */
export function withoutToken(payload) {
  if (!payload || typeof payload !== 'object' || payload instanceof Date || Buffer.isBuffer(payload)) return payload
  if (Array.isArray(payload)) return payload.map(strip)
  const top = strip(payload)
  let out = top
  for (const [k, v] of Object.entries(top)) {
    if (v && typeof v === 'object' && !(v instanceof Date) && !Buffer.isBuffer(v)) {
      const s = strip(v)
      if (s !== v) {
        if (out === payload) out = { ...payload }
        out[k] = s
      }
    }
  }
  return out
}

export function broadcastBooking(type, booking) {
  // type: 'booking.created' | 'booking.updated' | 'booking.deleted'
  if (!booking?.venue_id) return
  broadcast(booking.venue_id, { type, data: withoutToken(booking) })
}
