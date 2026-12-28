// A device switched on in the office's live restaurant (docs/RESTAURANT_SCENE.md
// 8): this app in a frame, opened with ?seat=<token> for one place on the floor
// plan (api/src/services/deviceSeats.js). Several stand in one browser, so what
// a device keeps (its pairing, checks, settings) is kept under its place's name.
// With no seat every name is as it always was.

// Some of what keeps things here is also run by tests, with no page.
const TOKEN = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('seat') || null

/** The token's readable half: { v: venue, p: place, d: the device that stands there, if there is one }. */
function readHalf(token) {
  try { return JSON.parse(atob(token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'))) || {} } catch { return {} /* not one of ours */ }
}

/**
 * The place, so the next token for the same place finds what this one kept,
 * and the device that stands there, so another put there starts as itself.
 * One that can't be read still has a store of its own: never the real
 * device's of this browser.
 */
export function seatName(token) {
  if (!token) return ''
  const s = readHalf(token)
  return s.v && s.p ? s.v + '/' + s.p + (s.d ? '/' + s.d : '') : 'unknown'
}

/** Sent with the code this device shows, which is for that place. */
export const SEAT_TOKEN = TOKEN
/** Its place has a device already: it starts as that one, with no code (POST /pos-api/pairings, `linked`). */
export const SEAT_HAS_DEVICE = !!TOKEN && !!readHalf(TOKEN).d
const SEAT = seatName(TOKEN)
/** A database's or a key's name for this device. */
export const seated = name => (SEAT ? name + '@' + SEAT : name)

/** localStorage, kept apart for each seat. Throws as it does (private mode). */
export const kept = {
  getItem: k => localStorage.getItem(seated(k)),
  setItem: (k, v) => localStorage.setItem(seated(k), v),
  removeItem: k => localStorage.removeItem(seated(k)),
}

/**
 * Tells the page round a seat whether its device is showing a code now, so it
 * asks for one only then. taken: it shows one where it would have started by
 * itself, as someone else has that device since.
 */
export function tellCode(shown) {
  if (SEAT_TOKEN && window.parent !== window) window.parent.postMessage({ type: 'seat.code', shown, taken: shown && SEAT_HAS_DEVICE }, '*')
}
