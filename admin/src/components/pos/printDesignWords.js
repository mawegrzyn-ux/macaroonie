// The Receipt & ticket designer in words: its list and its page. Relative
// imports only, no React: api/test/kiosk-setup-pages.test.mjs reads this file.

import { PRINT_USES } from '../../../../shared/pos/ticketLayout.js'

const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
const unit = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)

/**
 * Where a design prints: "Kitchen tickets at every venue. Grill's tickets at
 * Zqx Ware." uses: used_at[id] of GET /pos/print-designs ({ use, venue_id,
 * station_name }), venue_id null = every venue; venueName(id) names one.
 */
export function printsWhere(uses, venueName) {
  if (!uses?.length) return 'It doesn\'t print anywhere yet.'
  const by = new Map()
  for (const u of uses) {
    // A kitchen printer box with this as its own design (the kitchen flow).
    const what = u.use === 'station' ? u.station_name + '\'s tickets' : PRINT_USES.find(x => x.key === u.use)?.label || u.use
    if (!by.has(what)) by.set(what, [])
    by.get(what).push(u.venue_id ? venueName(u.venue_id) || 'a venue' : 'every venue')
  }
  return [...by].map(([what, at]) => what + ' at ' + (at.includes('every venue') ? 'every venue' : list(at))).join('. ') + '.'
}

/** The sentence on the list. */
export function printDesignsSentence(designs, usedAt) {
  if (!designs.length) return 'No designs yet, so tickets and receipts print the usual way.'
  const n = kind => designs.filter(d => d.kind === kind).length
  const parts = [n('kitchen') && unit(n('kitchen'), 'ticket design'), n('receipt') && unit(n('receipt'), 'receipt design')].filter(Boolean)
  const idle = designs.filter(d => !(usedAt?.[d.id] || []).length)
  return list(parts) + '. ' + (!idle.length ? (designs.length === 1 ? 'It is in use.' : 'All are in use.')
    : idle.length === designs.length ? (designs.length === 1 ? 'It doesn\'t print anywhere yet.' : 'None prints anywhere yet.')
      : idle.length > 2 ? idle.length + ' don\'t print anywhere yet.' : list(idle.map(d => d.name)) + (idle.length === 1 ? ' doesn\'t' : ' don\'t') + ' print anywhere yet.')
}

/** What deleting a design does, when it prints somewhere. */
export const printDesignGoes = (uses, venueName) => (uses?.length ? printsWhere(uses, venueName).replace(/\.$/, '') + ' go back to the usual layout.' : '')
