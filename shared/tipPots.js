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
//
// tipsLeftText(week, money): what stays in the cash or bank once a week's
// tips are paid out, and why, as one sentence (null when nothing stays).
// The Rota page's Tips panel, the dashboard Tips and Tips to pay out
// widgets and Pepper's rota_tips all show this sentence.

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
 * its On can't be removed: the steps, a sentence or two each, the first
 * starting in lower case for "To undo it, " in front. name: the pot's name;
 * list: its On by week (rule pot.active), [{ from, value }] in any order,
 * from '' for how it was before every week; from: the week (a Monday); on:
 * whether the pot is to be on from that week (true to undo an Off); wc: the
 * caller's "w/c 7 Dec 2026" for a Monday.
 * A save or the bin from a week replaces the pot's later On and Off rows. The
 * first of them is what the switch back gives the pot those weeks anyway;
 * each one after it is a step of its own, made again from its own week. The
 * pot editor sends On only when it differs from this week, so a pot on this
 * week is first switched off from the week with the bin, then switched on.
 * Undoing an On with a later Off: that Off's "no pot" rows stay on the
 * sources the bin sends back to another pot, so a step removes them.
 * The bin deletes a pot that holds no money and that no source row names
 * before this week (DELETE /pots/:id), judging the sources as they are now,
 * and the panel then offers Yes, delete. Where the pot is on this week and
 * stays on after the steps, deleting it would lose it and leave the later
 * steps undoable, so the bin step says what to do instead:
 * - Undoing an Off: the bin's switch-off took out every source ticked into
 *   the pot from that week (withoutPot() in services/rotaRules.js), so a pot
 *   fed only by those looks never used. The step says to tick them into the
 *   pot and save from the week, then tap Delete tip pot again, which now
 *   switches it off; only if it still offers Yes, delete did no week's tips
 *   use the pot, and the operator cancels and stops there.
 * - Undoing an On with later rows: the bin's test then holds for the weeks
 *   the switch back reaches (no week before this one has money in the pot or
 *   a source ticked into it now), so cancelling and stopping is the undo.
 * Otherwise (the pot off this week after the steps) its deletion is the
 * undo, and nothing more needs doing.
 */
export function potSwitchSteps(name, list, from, on, wc) {
  const rows = [...(list ?? [])].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0))
  const later = rows.filter(e => e.from > from)
  const onNow = rows.length ? rows[rows.length - 1].value !== false : true
  const again = later.length && later[0].value === on ? later.slice(1) : later
  const bin = `open ${name} in Tip pots, tap Delete tip pot and switch it off from ${wc(from)}`
  const unused = `${name} has never held money or been fed by a source before this week`
  // On this week after the steps too: an On undone with a later On, or an
  // Off undone while on this week.
  const keep = onNow && later.length > 0
  // What to do when the bin offers Yes, delete where the pot must stay (above).
  const stopOff = `If the panel offers Yes, delete instead, tap Cancel: Delete tip pot judges ${name} by its sources as they are now, and the switch-off took out the ones ticked into it from that week. Tick those into ${name} and save from ${wc(from)}, then tap Delete tip pot again. If it still offers Yes, delete, tap Cancel and stop there: no week's tips used ${name}, so switching it back changes nothing, and deleting it would lose the pot`
  const stopOn = `If the panel offers Yes, delete instead, tap Cancel and stop there: no week before this one has money in ${name} or a source ticked into it now, so switching it back changes no week's tips, and deleting it would lose the pot`
  const steps = !on
    ? [keep ? `${bin}. ${stopOn}`
        : `${bin}. If ${unused}, Delete tip pot deletes it instead${later.length ? ', and nothing more needs doing' : ''}`]
    : onNow
      ? [`${bin}, as it is on this week. ${stopOff}`,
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

const pn = n => Math.round(Number(n || 0) * 100)
const gbp = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' }).format
const MINUS = '−'   // the minus on the Tips panel's buttons

/**
 * What stays in the cash or bank once a week's tips are paid out, and why,
 * as one sentence, or null when nothing stays either way. `week` is the rota
 * pay payload ({ totals, pots, tip_settled_in }: computeRotaWeek()'s, after
 * redactWeek()); `money` formats a positive amount (the admin passes fmt,
 * Pepper n => money(n, cur)). Each reason says only what this week's figures
 * prove: none claims a carry (the Tips in line says what carries over).
 */
export function tipsLeftText(week, money = gbp) {
  const t = week?.totals ?? {}
  const cash = pn(t.tips_cash_left), bank = pn(t.tips_bank_left)
  if (cash === 0 && bank === 0) return null
  const m = pence => money(Math.abs(pence) / 100)
  const manual = sign => (week.pots ?? []).filter(p => p.distribution === 'manual' && sign * pn(p.difference) > 0)
  const named = (list, one, many) => (list.length === 1 ? one(list[0].name) : many)
  // [value as it adds to cash + bank, words when above 0, words when below 0]
  const reasons = [
    [pn(t.tips_taken_out), a => a + ' taken out'],
    [pn(t.tips_left_over), a => a + ' left over from sharing'],
    [pn(t.tips_not_shared), a => a + named(manual(-1), n => ' still to share in ' + n, ' still to share in pots shared by hand')],
    [pn(t.tips_set_aside), a => a + ' more taken off with ' + MINUS + ' than given out with +',
      a => a + ' more given out with + than taken off with ' + MINUS],
    [pn(t.tips_unallocated_points), a => a + ' held by spare points'],
    [-pn(t.tips_added), a => a + ' added'],
    [-pn(t.tips_paid_over), a => 'rounding paid out ' + a + ' more than the pots'],
    [-pn(t.tips_typed_over), a => named(manual(1), n => 'shares typed for ' + n + ' come to ' + a + ' more than the pot',
      'shares typed by hand come to ' + a + ' more than their pots')],
    [-pn(t.tips_floored), a => a + ' not taken off because nobody\'s tips go below ' + money(0)],
  ].map(([v, up, down = up], i) => ({ v, i, text: v > 0 ? up(m(v)) : down(m(v)) })).filter(r => r.v !== 0)
  const bySize = (a, b) => Math.abs(b.v) - Math.abs(a.v) || a.i - b.i
  const net = cash + bank
  const first = reasons.filter(r => (net < 0 ? r.v < 0 : r.v > 0)).sort(bySize)
  const rest = reasons.filter(r => (net < 0 ? r.v > 0 : r.v < 0)).sort(bySize)
  const ordered = net === 0 ? [...reasons].sort(bySize) : [...first, ...rest]

  // Money handed on is in the channel differences are settled in (always the
  // cash today), so the clause goes on that channel's phrase.
  const handed = pn(t.tips_handed_on)
  const settle = week.tip_settled_in === 'bank' ? 'bank' : 'cash'
  const once = handed > 0 ? ' (once ' + m(handed) + ' is handed on)' : ''
  const onCash = settle === 'cash' && cash !== 0 ? once : ''
  const onBank = settle === 'bank' && bank !== 0 ? once : ''
  let head
  if (cash > 0 && bank > 0) head = m(cash) + ' stays in the cash' + onCash + ' and ' + m(bank) + ' in the bank' + onBank
  else if (cash < 0 && bank < 0) head = m(cash) + ' more paid in cash' + onCash + ' and ' + m(bank) + ' more by bank' + onBank + ' than their pots hold'
  else head = [
    cash > 0 ? m(cash) + ' stays in the cash' + onCash : cash < 0 ? m(cash) + ' more paid in cash than the cash pots hold' + onCash : null,
    bank > 0 ? m(bank) + ' stays in the bank' + onBank : bank < 0 ? m(bank) + ' more paid by bank than the bank pots hold' + onBank : null,
  ].filter(Boolean).join(' and ')
  if (handed > 0 && (settle === 'cash' ? cash : bank) === 0) {
    head += ' (the ' + settle + ' comes out even once ' + m(handed) + ' is handed on)'
  }
  return head + (ordered.length ? ': ' + ordered.map(r => r.text).join(', ') : '') + '.'
}
