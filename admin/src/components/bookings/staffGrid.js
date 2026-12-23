// src/components/bookings/staffGrid.js
//
// The staff grid's rows (GET /bookings/slots, BK2 R2) as the phone's and the
// office's New booking offer them (R12), and who moves (R14), in one place:
//   GET  /bookings/slots   each row: table_id / combination_id (a free place),
//                          limits (what booking it goes past) and moves:
//                          { combination_id, bookings: [{ guest_name, covers, from, to }] }
//                          when moving other bookings frees a combination
//   POST /bookings/holds   with move_others: moved: [{ booking_id, guest_name, covers, to }]
//                          ([] when the time had come free since it was listed)

import { placeWord } from './bookingText.js'

/** A row with a place: a table or a combination free then. */
export const hasPlace = s => !!(s?.table_id || s?.combination_id)

// Two sittings that overlap (All day and Dinner) each list the times they
// share: a time is offered once, as the row that costs least, a free place
// inside every limit before one past a limit, before one that moves others.
const cost = s => (hasPlace(s) ? 0 : s.moves ? 1000 : 2000) + (s.limits?.length ?? 0)
function oncePerTime(rows) {
  const by = new Map()
  for (const s of rows ?? []) {
    const has = by.get(s.slot_time)
    if (!has || cost(s) < cost(has)) by.set(s.slot_time, s)
  }
  return [...by.values()].sort((a, b) => Date.parse(a.slot_time) - Date.parse(b.slot_time))
}

/**
 * The rows to offer: today from the time running now on (the quarter begun
 * still counts), any other day every row. Split into `withPlace` (in time
 * order), `free` (a place, no limits), `past` (a place past a limit: amber)
 * and `movable` (no place, free if others move).
 */
export function staffTimes(rows, { date, today, now = Date.now() }) {
  const shown = oncePerTime(rows).filter(s => date !== today || Date.parse(s.slot_time) > now - 15 * 60_000)
  const withPlace = shown.filter(hasPlace)
  return {
    shown,
    withPlace,
    free:    withPlace.filter(s => !s.limits?.length),
    past:    withPlace.filter(s => s.limits?.length > 0),
    movable: shown.filter(s => !hasPlace(s) && s.moves),
  }
}

/** Who a moves time moves: "Smith (4) T4 to T6, Lee (2) T5 to T7". */
export function movesText(moves) {
  return (moves?.bookings ?? []).map(b => `${b.guest_name} (${b.covers}) ${placeWord(b.from)} to ${placeWord(b.to)}`).join(', ')
}

/**
 * What a move_others hold moved: "Moved for this time: Smith (4) to T6,
 * Lee (2) to T7. They stay moved if you cancel.", or '' when it moved no one.
 */
export function movedText(moved) {
  if (!Array.isArray(moved) || !moved.length) return ''
  return 'Moved for this time: ' + moved.map(m => `${m.guest_name} (${m.covers}) to ${placeWord(m.to)}`).join(', ')
    + '. They stay moved if you cancel.'
}
