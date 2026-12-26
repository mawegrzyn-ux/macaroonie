// A device switched on in the office's live restaurant (docs/RESTAURANT_SCENE.md
// 8): this app in a frame, opened with ?seat=<token> for one place on the floor
// plan (api/src/services/deviceSeats.js). Several stand in one browser, so what
// a device keeps (its pairing, checks, settings) is kept under its place's name.
// With no seat every name is as it always was.

// Some of what keeps things here is also run by tests, with no page.
const TOKEN = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('seat') || null

/**
 * The place, out of the token's readable half, so the next token for the same
 * place finds what this one kept. One that can't be read still has a store of
 * its own: never the real device's of this browser.
 */
export function seatName(token) {
  if (!token) return ''
  try {
    const s = JSON.parse(atob(token.split('.')[0].replace(/-/g, '+').replace(/_/g, '/')))
    if (s.v && s.p) return s.v + '/' + s.p
  } catch { /* not one of ours */ }
  return 'unknown'
}

/** Sent with the code this device shows, which is for that place. */
export const SEAT_TOKEN = TOKEN
const SEAT = seatName(TOKEN)
/** A database's or a key's name for this device. */
export const seated = name => (SEAT ? name + '@' + SEAT : name)

/** localStorage, kept apart for each seat. Throws as it does (private mode). */
export const kept = {
  getItem: k => localStorage.getItem(seated(k)),
  setItem: (k, v) => localStorage.setItem(seated(k), v),
  removeItem: k => localStorage.removeItem(seated(k)),
}

/** Tells the page round a seat whether its device is showing a code now, so it asks for one only then. */
export function tellCode(shown) {
  if (SEAT_TOKEN && window.parent !== window) window.parent.postMessage({ type: 'seat.code', shown }, '*')
}
