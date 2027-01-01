// src/components/bookings/bookingText.js
//
// What a booking says about itself, in words: the office's list and panel and
// the phone's pages share it. No React (api/test reads it).

import { tableIdsOf } from '../../../../shared/bookingTables.js'

/** "4 guests", "1 guest". */
export const guestsText = n => n + (Number(n) === 1 ? ' guest' : ' guests')

// Words in a guest's notes that need the kitchen told: the 14 allergens and
// the usual ways guests write about allergies and intolerances.
const ALLERGY_RE = /\b(allerg\w*|anaphyla\w*|epi-?pen|coeliac|celiac|intoleran\w*|gluten|wheat|nuts?|peanuts?|tree ?nuts?|dairy|lactose|milk|eggs?|fish|shellfish|crustaceans?|molluscs?|sesame|soya?|mustard|celery|lupin|sulphites?|sulfites?)\b/i
/** Whether a booking's notes mention an allergy or intolerance. */
export function allergyIn(booking) {
  return ALLERGY_RE.test(booking?.guest_notes || '') || ALLERGY_RE.test(booking?.operator_notes || '')
}

/**
 * The table (or tables) a booking sits at. A combination is named by its
 * tables ("T4 + T5", sort order) when the venue's tables are given: its own
 * name is whatever was typed on the Tables page and may not say which.
 */
export function tableText(b, tables) {
  if (b.table_is_unallocated) return 'No table yet'
  const ids = tableIdsOf(b)
  if (ids.length > 1 && tables?.length) {
    const labels = ids.map(id => tables.find(t => t.id === id)?.label).filter(Boolean)
    if (labels.length === ids.length) return labels.join(' + ')
  }
  return b.combination_name || b.table_label || ''
}

/** "Table 5", "Tables 4 + 5", or "No table yet" for one waiting for a table. */
export function placeText(b, tables) {
  if (b.table_is_unallocated) return 'No table yet'
  const place = tableText(b, tables)
  return place ? (place.includes(' + ') ? 'Tables ' : /^table\b/i.test(place) ? '' : 'Table ') + place : 'No table'
}

/**
 * Where a booking a table save moved went (/relocate's displaced): its table,
 * or its tables once the day's list (`bookings`) has it on the combination it
 * was moved to. '' when it was left with no table.
 */
export function movedPlace(d, tables, bookings) {
  const t = tables?.find(x => x.id === d.table_id)
  if (t?.is_unallocated) return ''
  const now = d.combination_id && bookings?.find(b => b.id === d.id && b.combination_id === d.combination_id)
  return (now && tableText(now, tables)) || t?.label || ''
}

/** "Moved: Omar Haddad to T3", said after a table save that moved others. */
export function movedLine(d, tables, bookings) {
  const to = movedPlace(d, tables, bookings)
  return to ? 'Moved: ' + d.guest_name + ' to ' + to : d.guest_name + ' has no table now: give them one'
}

/** A place as the API names it in a move ("T3", "Unallocated"), in the page's words. */
export const placeWord = place => (place === 'Unallocated' ? 'no table' : place)
