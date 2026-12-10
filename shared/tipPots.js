// shared/tipPots.js
//
// Tip pot rules both the API and the admin need (rota area).
//
// cleanSurcharges(list): a pot's fees and surcharges as they are stored.
// The API keeps them this way (services/rotaRules.js, the pot.surcharges
// rule and POST /pots), and the admin's pot editor compares the form with
// the pot through it, so an edit that stores the same fees is no change.
//
// potSwitchSteps(name, list, from, on, wc): the steps in Tip pots that
// switch a pot back from a week, as words. A pot's On or Off has no Remove:
// the API's refusal (potSwitchText() in services/rotaRules.js) and the line
// under the entry in Rule changes (potSwitchHint() in
// admin/src/components/staff/shared.jsx) both give these steps.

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

/**
 * How to switch a tip pot back from a week in Tip pots, where a change of
 * its On can't be removed: the steps, one sentence each, the first starting
 * in lower case for "To undo it, " in front. name: the pot's name; list: its
 * On by week (rule pot.active), [{ from, value }] in any order, from '' for
 * how it was before every week; from: the week (a Monday); on: whether the
 * pot is to be on from that week (true to undo an Off); wc: the caller's
 * "w/c 7 Dec 2026" for a Monday.
 * A save or the bin from a week replaces the pot's later On and Off rows. The
 * first of them is what the switch back gives the pot those weeks anyway;
 * each one after it is a step of its own, made again from its own week. The
 * pot editor sends On only when it differs from this week, so a pot on this
 * week is first switched off from the week with the bin, then switched on.
 * Undoing an On with a later Off: that Off's "no pot" rows stay on the
 * sources the bin sends back to another pot, so a step removes them.
 */
export function potSwitchSteps(name, list, from, on, wc) {
  const rows = [...(list ?? [])].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
  const later = rows.filter(e => e.from > from)
  const onNow = rows.length ? rows[rows.length - 1].value !== false : true
  const again = later.length && later[0].value === on ? later.slice(1) : later
  const steps = !on
    ? [`open ${name} in Tip pots, tap Delete tip pot and switch it off from ${wc(from)}, or delete it if it has never been used`]
    : onNow
      ? [`open ${name} in Tip pots, tap Delete tip pot and switch it off from ${wc(from)}, as it is on this week`,
          `Then open it again, tick On and its sources, and save from ${wc(from)}`]
      : [`open ${name} in Tip pots, tick On and its sources, and save from ${wc(from)}`]
  if (!on && later[0]?.value === false) {
    steps.push(`Then, in Rule changes, remove the "no pot" change from ${wc(later[0].from)} of each source Delete tip pot sends back to another pot, where it has one`)
  }
  for (const e of again) {
    steps.push(e.value
      ? `Then switch it on again from ${wc(e.from)}: tick On and its sources, and save from that week`
      : `Then switch it off again from ${wc(e.from)} with Delete tip pot`)
  }
  return steps
}
