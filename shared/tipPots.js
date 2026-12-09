// shared/tipPots.js
//
// Tip pot rules both the API and the admin need (rota area).
//
// cleanSurcharges(list): a pot's fees and surcharges as they are stored.
// The API keeps them this way (services/rotaRules.js, the pot.surcharges
// rule and POST /pots), and the admin's pot editor compares the form with
// the pot through it, so an edit that stores the same fees is no change.

const round2 = n => Math.round(Number(n) * 100) / 100

/**
 * Surcharges as stored: [{ name, pct }] with a blank name as null, the
 * percentage to 2 decimal places, and rows at 0% (or blank, or not a
 * number) left out. The order is kept: fees apply in it.
 */
export function cleanSurcharges(list) {
  return (list ?? [])
    .map(s => ({ name: String(s?.name ?? '').trim() || null, pct: round2(s?.pct === '' || s?.pct == null ? 0 : s.pct) }))
    .filter(s => s.pct > 0)
}
