// shared/foodCost.js
//
// Food cost beyond one stock period (inventory phase 6b; docs/INVENTORY.md
// 8.1, 8.2, 10.3), plain ESM for the API, the admin and the tests. One rule
// (CLAUDE.md rule 12): Cash Recon's week line, the dashboard widgets, the
// Overview tile, Today and the rule triggers all call these functions, on top
// of shared/variance.js (a period's figures) and shared/costing.js (margins,
// costShare(): the one place pounds meet pence).
//
// Actual food cost needs a count at both ends, and a week rarely starts and
// ends on counts. So a week has a theoretical food cost of its own (what its
// sales should have used, from usage from sales: dish_cost_days), and an
// actual only as a stock period's: the stored period that covers the whole
// week (its figure is the period's, said so), else the latest closed period,
// named with its dates. Never an actual made up for a week without counts.
//
// Between counts a week has an estimate instead (weekEstimate(), 23 Dec 2026,
// inventory.weekly-actual-cost), always called one and always with what it
// rests on (ESTIMATE_BASES: a stock period, key-item counts, or the running
// period): the week's theoretical cost, plus its logged waste, plus the losses
// the counts found, spread evenly over the time between them. Food and drinks
// each have their own figures (shared/drinks.js).
//
//   daysFoodCost(rows, kind)                    theoretical food (or drink) cost of some trading days
//   weekEstimate({ week, items, from, to, ... })   a week's estimated actual, with what it rests on
//   weekFoodCost({ week, drink, period, covers, estimate, currency })   the week's line: theoretical, estimate, actual from a period, words
//   overTarget(rows)                            dishes over their cost target, one per dish at its worst
//   targetCrossings(states, now)                what went over (or worse) or rose since the last look, what came back
//   marginsByMenu(rows, settings)               sold margins by menu (soldMargins() per menu)
//   overviewWords(row)                          a venue's stock in a line, for the Overview tile
//   varianceEvent(period, frozen, venue)         the rule event for a period closed over the band
//
// Money: costs in pounds, sales in integer pence; they meet in costShare().

import { periodWords, COST_WORDS } from './variance.js'
import { saleKind, kindShares, addKinds } from './drinks.js'
import { costShare, soldMargins, bandedPct } from './costing.js'

const num = v => (v == null || v === '' ? 0 : Number(v))
const round2 = n => (n == null ? null : Math.round(Number(n) * 100) / 100)
const round4 = n => (n == null ? null : Math.round(Number(n) * 10000) / 10000)
const plural = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)
const pct = n => (n == null ? '' : String(round2(n)) + '%')

/** Pence as money in the venue's currency ("£4,210.50"). */
export function penceWords(pence, currency = 'GBP') {
  try {
    return new Intl.NumberFormat('en-GB', { style: 'currency', currency: currency || 'GBP' }).format(num(pence) / 100)
  } catch {
    return '£' + (num(pence) / 100).toFixed(2)
  }
}

/** Pounds in the venue's currency. */
const money = (pounds, currency) => penceWords(Math.round(num(pounds) * 100), currency)

/**
 * The theoretical food cost of some trading days, from their sold rows
 * (dish_cost_days, or sums of them: item_type, left_out, net_pence, cost,
 * qty, uncosted_qty, day, drink). kind: food (the default) or drink, by
 * saleKind() (retail goods and services in neither), as a period's are. A dish with no
 * recipe has no cost, so its sales make the % read low: uncosted_units says
 * how many. So do sales left out of usage (left_out: an open item typed in on
 * the till, a line on no menu dish, a dish no longer on a menu): their net is
 * in the food sales with no cost and no uncosted units; left_out_units says
 * how many. -> { kind, net_food_pence (net_drink_pence for drinks), theoretical_value, theoretical_pct, units, uncosted_units, left_out_units, days }
 */
export function daysFoodCost(rows = [], kind = 'food') {
  let net = 0, cost = 0, costed = false, units = 0, uncosted = 0, leftOut = 0
  const days = new Set()
  for (const r of rows || []) {
    if (saleKind(r) !== kind) continue
    if (r.day) days.add(String(r.day).slice(0, 10))
    net += Math.round(num(r.net_pence))
    if (r.cost != null) { cost += num(r.cost); costed = true }
    units += num(r.qty)
    uncosted += num(r.uncosted_qty)
    if (r.left_out) leftOut += num(r.qty)
  }
  const value = costed ? round2(cost) : null
  return {
    kind, ['net_' + kind + '_pence']: net, theoretical_value: value, theoretical_pct: costShare(value, net),
    units: round4(units), uncosted_units: round4(uncosted), left_out_units: round4(leftOut), days: days.size,
  }
}

/** Why a theoretical % reads low, in words ('' when nothing does): units without a full recipe, units left out of usage. */
function readsLow(w) {
  const why = []
  if (w.uncosted_units > 0) why.push(plural(Math.round(w.uncosted_units), 'unit') + ' sold without a full recipe')
  if (w.left_out_units > 0) why.push(plural(Math.round(w.left_out_units), 'unit') + ' left out of usage (open items, dishes no longer on a menu)')
  return why.length ? ' (' + why.join(', ') + ', so it reads low)' : ''
}

/**
 * One item's part of a week, from its moves at the venue: what sales took on
 * the week's trading days (startDay to endDay) and by what kind of dish, and the
 * waste logged less adjustments between the week's moments.
 * -> { theoretical, kinds, explained }
 */
export function itemWeek(moves = [], { from, to, startDay, endDay } = {}) {
  const kinds = { food: 0, drink: 0, goods: 0 }
  let theoretical = 0, explained = 0
  for (const m of moves || []) {
    if (m.kind === 'usage') {
      if (!m.day || m.day < startDay || m.day > endDay) continue
      const q = -num(m.qty_base)
      theoretical += q
      addKinds(kinds, q, m.kinds)
    } else if ((m.kind === 'waste' || m.kind === 'adjustment') && ms(m.at) > ms(from) && ms(m.at) <= ms(to)) explained -= num(m.qty_base)
  }
  return { theoretical: round4(theoretical), kinds, explained: round4(explained) }
}

/** What a week's estimate rests on, best first. */
export const ESTIMATE_BASES = {
  period: 'a stock period',
  key_counts: 'key-item counts',
  running: 'the running period',
}
// The share of the week's time that must lie between an item's counts for it to count as counted.
const COVERED = 0.9
const ESTIMATE_BACK_DAYS = 62
const ms = at => new Date(at).getTime()
const dayMonth = at => new Date(at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

/**
 * A week's estimated actual food (or drink) cost, from what the counts around
 * it found (inventory.weekly-actual-cost). Never a counted figure: a count at
 * both ends of the week is a stock period, whose own figure is shown as counted.
 *
 *   estimate = theoretical (week's, as shown) + logged waste less adjustments
 *              in the week + losses the counts found
 *
 * A count's unexplained loss (or gain) is spread evenly over the time since the
 * item's count before it, and the week takes the part that falls in it. Time in
 * the week after an item's last count carries on at the rate of its latest two
 * counts, when the later is no older than ESTIMATE_BACK_DAYS. An item never
 * counted twice adds only its waste.
 *
 *   week:   daysFoodCost(rows, kind)
 *   items:  [{ item_id, price, kinds (what sales took in the week), usual_kinds,
 *            theoretical (base units), explained (waste less adjustments),
 *            intervals: [{ from, to, unexplained, period (inside or making a
 *            stored period between full counts), key }] oldest first }]
 *   from, to: the week's moments; to is capped at now by the caller
 * -> null when the week has no theoretical cost or no item was counted twice, else
 * { kind, pct, value, gap_pts, theoretical_value, waste_value, loss_value,
 *   basis, basis_label, counted_pct (the share of what sales used, by value, from
 *   items counted around the week), counted_items, carried_items, used_items,
 *   counts: { from, to } the first and last count it rests on, words }
 */
export function weekEstimate({ week, items = [], from, to } = {}) {
  const kind = week?.kind || 'food'
  const net = week?.['net_' + kind + '_pence']
  if (!week || week.theoretical_value == null || !(net > 0)) return null
  const a = ms(from), b = ms(to)
  if (!(b > a)) return null
  let waste = 0, loss = 0, used = 0, countedValue = 0, usedItems = 0, countedItems = 0, periodItems = 0, carriedItems = 0
  let first = null, last = null
  for (const i of items || []) {
    const share = kindShares(i.kinds, i.usual_kinds)[kind]
    const price = i.price == null ? null : Number(i.price) * share
    if (!share || price == null) continue
    waste += num(i.explained) * price
    const worth = Math.max(0, num(i.theoretical)) * price
    if (worth > 0) { used += worth; usedItems++ }
    const list = (i.intervals || []).filter(x => x.unexplained != null && ms(x.to) > ms(x.from))
    let covered = 0, byPeriod = 0, found = false
    const rest = x => {
      found = true
      if (first == null || ms(x.from) < first) first = ms(x.from)
      if (last == null || ms(x.to) > last) last = ms(x.to)
    }
    for (const x of list) {
      const over = Math.min(b, ms(x.to)) - Math.max(a, ms(x.from))
      if (over <= 0) continue
      loss += num(x.unexplained) * over / (ms(x.to) - ms(x.from)) * price
      covered += over
      if (x.period) byPeriod += over
      rest(x)
    }
    const whole = covered / (b - a) >= COVERED
    // Carried on only from its very last count: a later one that ends after the week covers those days already.
    const latest = ms(list.at(-1)?.to ?? to) < b ? list.at(-1) : null
    const tail = latest ? b - Math.max(a, ms(latest.to)) : 0
    if (!whole && tail > 0 && b - ms(latest.to) <= ESTIMATE_BACK_DAYS * 86400000) {
      loss += num(latest.unexplained) * tail / (ms(latest.to) - ms(latest.from)) * price
      rest(latest)
      if (found) carriedItems++
    } else if (whole) {
      countedItems++
      countedValue += worth
      if (byPeriod / (b - a) >= COVERED) periodItems++
    }
  }
  if (first == null) return null
  const value = round2(num(week.theoretical_value) + waste + loss)
  const countedPct = used > 0 ? Math.round(countedValue / used * 1000) / 10 : 0
  // What was counted around the week lies in stored periods: it rests on them. Some of it was
  // counted since the latest full count: on those counts. None of it: on the running period.
  const basis = !countedItems ? 'running' : periodItems >= countedItems * COVERED ? 'period' : 'key_counts'
  const pctNow = costShare(value, net)
  const counts = { from: new Date(first).toISOString(), to: new Date(last).toISOString() }
  const between = dayMonth(counts.from) + ' to ' + dayMonth(counts.to)
  const words = basis === 'period'
    ? 'Rests on the counts of a stock period, ' + between + ': the losses they found are spread evenly over the days between them.' +
      (countedPct < COVERED * 100 ? ' They cover ' + pct(countedPct) + ' of what sales used by value; the rest is taken at the recipes, with its waste and adjustments.' : '') +
      (carriedItems ? ' For ' + plural(carriedItems, 'item') + ' the losses of earlier counts are carried on.' : '')
    : basis === 'key_counts'
      ? 'Rests on the counts of ' + plural(countedItems, 'item') + ' around the week (' + between + '), ' + pct(countedPct) + ' of what sales used by value. The rest is taken at the recipes, with its waste and adjustments' +
        (carriedItems ? ', and at the losses of earlier counts for ' + plural(carriedItems, 'item') : '') + '.'
      : 'Rests on the running period: nothing sales used has been counted at the end of this week yet, so the losses found between the counts of ' + between + ' are carried on. A key-item count makes it firmer.'
  return {
    kind, pct: pctNow, value, gap_pts: pctNow == null || week.theoretical_pct == null ? null : round2(pctNow - week.theoretical_pct),
    theoretical_value: week.theoretical_value, waste_value: round2(waste), loss_value: round2(loss),
    basis, basis_label: ESTIMATE_BASES[basis], counted_pct: countedPct, counted_items: countedItems, carried_items: carriedItems, used_items: usedItems,
    counts, words,
  }
}

/**
 * A week's food cost line (Cash Recon's week view, the food cost widget).
 *   week:    daysFoodCost() of the week's trading days (food)
 *   drink:   the same for drinks (daysFoodCost(rows, 'drink')), or null
 *   estimate: { food, drink } weekEstimate()s, or null
 *   period:  a stock period with its food cost, or null:
 *            { from_at, to_at, status, food_cost, drink_cost: periodVariance()'s }
 *   covers:  the period holds the whole week (else it is the latest closed one)
 *   own:     the period is this very week (its days and no others): the week's own counted actual
 * Actual comes only from the period, and only when its food cost is complete
 * (every item sales used was counted at both ends): never the week's own.
 * drink is the same three for drinks, null when none sold.
 * -> { theoretical, estimate, actual: { pct, theoretical_pct, gap_pts, complete, uncounted_used, covers, period } | null,
 *      drink: { theoretical, estimate, actual } | null, lines }
 */
export function weekFoodCost({ week = null, drink = null, period = null, covers = false, own = false, estimate = null, currency = 'GBP' } = {}) {
  const w = week || daysFoodCost([])
  const lines = []
  if (!(w.net_food_pence > 0)) {
    lines.push('No food sales worked out for this week yet (usage from sales works the days out as they trade).')
  } else if (w.theoretical_pct == null) {
    lines.push('Net food sales ' + penceWords(w.net_food_pence, currency) + ', but nothing sold has a recipe yet, so there is no theoretical food cost.')
  } else {
    lines.push('Theoretical food cost ' + pct(w.theoretical_pct) + ' of ' + penceWords(w.net_food_pence, currency) + ' net food sales' + readsLow(w) + '.')
  }
  let actual = null
  if (!period) {
    lines.push('No actual food cost: it needs a full stock count at both ends of a period, and no stock period covers this week or has been closed yet.')
  } else {
    const fc = period.food_cost || {}
    const words = periodWords(period)
    const complete = !!fc.complete && fc.actual_pct != null
    actual = {
      pct: complete ? fc.actual_pct : null, theoretical_pct: fc.theoretical_pct ?? null, gap_pts: complete ? fc.gap_pts ?? null : null,
      complete, uncounted_used: num(fc.uncounted_used), covers: !!covers, own: !!own,
      period: { id: period.id ?? null, from_at: period.from_at, to_at: period.to_at, status: period.status, words },
    }
    const missing = !complete
      ? (num(fc.uncounted_used) > 0 ? plural(num(fc.uncounted_used), 'item') + ' sales used weren\'t counted at both ends' : 'its net food sales aren\'t known')
      : null
    if (covers) {
      lines.push(complete
        ? 'Actual ' + pct(fc.actual_pct) + ' against theoretical ' + pct(fc.theoretical_pct) + ' for the stock period ' + words +
          (own ? ', which is this week: counted at both ends.' : ', which covers this week: actual is known only between two full counts, so this is the period\'s figure, not the week\'s.')
        : 'The stock period ' + words + ' covers this week, but its actual food cost isn\'t known yet: ' + missing + '.')
    } else {
      lines.push('No stock period covers this week (actual needs a full count at both ends). ' + (complete
        ? 'The latest closed period, ' + words + ', had actual ' + pct(fc.actual_pct) + ' against theoretical ' + pct(fc.theoretical_pct) + '.'
        : 'The latest closed period, ' + words + ', has no actual food cost: ' + missing + '.'))
    }
  }
  // The week's own full counts at both ends need no estimate beside them.
  const guess = estimate?.food || null
  if (guess) {
    lines.push('Estimated actual ' + pct(guess.pct) + ', an estimate and not a counted figure: theoretical ' + money(guess.theoretical_value, currency) + ', waste and stock adjustments ' + money(guess.waste_value, currency) +
      ', losses found by counts ' + money(guess.loss_value, currency) + '. ' + guess.words)
  } else if (w.theoretical_pct != null && !own) {
    lines.push('No estimate of the actual yet: it needs items counted twice at this venue (two counts of the same key items are enough).')
  }
  let drinks = null
  if (drink?.net_drink_pence > 0) {
    const dc = period?.drink_cost || null
    const complete = !!dc?.complete && dc.actual_pct != null
    drinks = {
      theoretical: drink, estimate: estimate?.drink || null,
      actual: dc ? { pct: complete ? dc.actual_pct : null, theoretical_pct: dc.theoretical_pct ?? null, gap_pts: complete ? dc.gap_pts ?? null : null, complete, uncounted_used: num(dc.uncounted_used), covers: !!covers, own: !!own } : null,
    }
    lines.push(COST_WORDS.drink + ' is apart: theoretical ' + (drink.theoretical_pct == null ? 'not known (no recipes)' : pct(drink.theoretical_pct)) + ' of ' + penceWords(drink.net_drink_pence, currency) + ' net drink sales' + readsLow(drink) +
      '.' + (drinks.estimate ? ' Estimated actual ' + pct(drinks.estimate.pct) + ', an estimate and not a counted figure. ' + drinks.estimate.words : ''))
  }
  return { theoretical: w, estimate: guess, actual, drink: drinks, lines }
}

/**
 * Dishes over their cost target, from dishMargin() rows (menuMargins() of
 * each live menu at each order type, as the report work dish_margins walks
 * them), each carrying menu_id, menu, order_type_id and order_type. A dish
 * counts at its worst order type (a meal deal at its highest cost %), over
 * when its band is watch (over the target) or over (over the limit).
 * Dearest first. -> [{ dish_id, name, menu_id, menu, section, cost_pct, band,
 *                      target_pct, limit_pct, order_type_id, order_type, coverage }]
 */
export function overTarget(rows = []) {
  const worst = new Map()
  for (const r of rows || []) {
    if (r.band !== 'watch' && r.band !== 'over') continue
    const p = bandedPct(r)
    if (p == null) continue
    const key = r.dish_id || (r.menu_id + ':' + r.name)
    const was = worst.get(key)
    if (!was || p > was.cost_pct) {
      worst.set(key, {
        dish_id: r.dish_id ?? null, name: r.name, menu_id: r.menu_id ?? null, menu: r.menu ?? null, section: r.section ?? null,
        cost_pct: round2(p), band: r.band, target_pct: r.thresholds?.target_pct ?? r.target_pct ?? null,
        limit_pct: r.thresholds?.limit_pct ?? r.limit_pct ?? null,
        order_type_id: r.order_type_id ?? null, order_type: r.order_type ?? null, coverage: r.coverage ?? null,
      })
    }
  }
  return [...worst.values()].sort((a, b) => b.cost_pct - a.cost_pct || String(a.name).localeCompare(String(b.name)))
}

const RANK = { watch: 1, over: 2 }

/**
 * What changed since the last look (the rule trigger "a dish goes over its
 * cost target"): states are the dishes kept as over last time ({ dish_id,
 * band, since, cost_pct }), now is overTarget()'s. A dish newly over, or
 * moved from over the target to over the limit, has crossed (an event of
 * its own); one no longer over is cleared (a later crossing is a new event);
 * the rest are kept with their `since`, and of those the ones whose cost %
 * went up have risen (an event too, but only for a rule with a percentage of
 * its own, which it may just have passed: matches() in shared/rules.js).
 * Every crossed and kept row carries the last look's prev_band and
 * prev_cost_pct (null for a dish new to the states).
 * -> { crossed: [now rows], cleared: [dish ids], kept: [now rows with since], rose: [the kept rows that rose] }
 */
export function targetCrossings(states = [], now = []) {
  const was = new Map((states || []).map(s => [s.dish_id, s]))
  const crossed = []
  const kept = []
  const rose = []
  for (const r of now || []) {
    if (!r.dish_id) continue
    const s = was.get(r.dish_id)
    const prev = { prev_band: s?.band ?? null, prev_cost_pct: s?.cost_pct == null ? null : Number(s.cost_pct) }
    if (!s || (RANK[r.band] || 0) > (RANK[s.band] || 0)) { crossed.push({ ...r, ...prev }); continue }
    const k = { ...r, ...prev, since: s.since }
    kept.push(k)
    if (r.cost_pct != null && prev.prev_cost_pct != null && Number(r.cost_pct) > prev.prev_cost_pct) rose.push(k)
  }
  const here = new Set((now || []).map(r => r.dish_id))
  const cleared = (states || []).filter(s => !here.has(s.dish_id)).map(s => s.dish_id)
  return { crossed, cleared, kept, rose }
}

/**
 * Sold margins by menu (the "margin by menu" widget): dish_cost_days rows
 * with their menu (menu_id, menu; null for a dish whose section is on no
 * menu now), each menu's total by soldMargins(). Biggest net sales first.
 * -> [{ menu_id, menu, qty, net_pence, cost_pence, gp_pence, cost_pct, gp_pct, uncosted_qty, ... }]
 */
export function marginsByMenu(rows = [], settings = null) {
  const by = new Map()
  for (const r of rows || []) {
    const key = r.menu_id || 'none'
    if (!by.has(key)) by.set(key, { menu_id: r.menu_id ?? null, menu: r.menu ?? null, rows: [] })
    by.get(key).rows.push(r)
  }
  return [...by.values()].map(m => ({ menu_id: m.menu_id, menu: m.menu, ...soldMargins(m.rows, settings).total }))
    .filter(m => m.qty > 0 || m.net_pence)
    .sort((a, b) => b.net_pence - a.net_pence || String(a.menu || '').localeCompare(String(b.menu || '')))
}

/**
 * A venue's stock in a line for the Overview tile: what needs doing first
 * (counts to approve, transfers to receive, flagged items to review), then
 * when it was last counted.
 *   row: { last_full_count_at, to_approve, incoming, flagged, unreviewed }
 */
export function overviewWords(row = {}) {
  const out = []
  if (num(row.to_approve)) out.push(plural(num(row.to_approve), 'count') + ' to approve')
  if (num(row.incoming)) out.push(plural(num(row.incoming), 'transfer') + ' to receive')
  if (num(row.unreviewed)) out.push(plural(num(row.unreviewed), 'flagged item') + ' to review')
  if (!row.last_full_count_at) out.push('no full count yet')
  return out.length ? out.join(' · ') : 'Nothing waiting'
}

/**
 * The rule event for a period just closed (variance_over_band), or null when
 * nothing in it is unexplained: `over` when the venue's unexplained loss is
 * over its band (band.over) or items are flagged by the item rule (what a rule
 * with no item of its own hears), and every item with an unexplained part in
 * `items`, for a rule on one item (matches() and eventFor() in shared/rules.js).
 * Its key is the period and the moment it was closed: closing it again after a
 * reopen is a new event.
 */
export function varianceEvent(p, frozen, venueName = '') {
  const over = !!frozen.band?.over
  const flagged = Number(frozen.flagged) || 0
  const pounds = v => (v == null ? '' : Number(v).toFixed(2))
  const items = (frozen.rows || []).filter(r => num(r.unexplained) !== 0).map(r => ({ name: r.name, flagged: !!r.flagged, value: r.unexplained_value ?? null, words: pounds(r.unexplained_value) }))
  if (!over && !flagged && !items.length) return null
  const top = (frozen.rows || []).find(r => r.flagged && Number(r.unexplained_value) > 0) || (frozen.rows || []).find(r => r.flagged) || null
  const unexplained = frozen.totals?.unexplained_value
  return {
    trigger: 'variance_over_band', key: p.id + ':' + new Date(p.closed_at).getTime(), day: new Date(p.closed_at).toISOString().slice(0, 10),
    venue_id: p.venue_id, venue: venueName || '', period: periodWords(p), flagged,
    unexplained: unexplained == null ? '' : Number(unexplained).toFixed(2), unexplained_value: unexplained == null ? null : Number(unexplained),
    unexplained_pts: frozen.band?.unexplained_pct == null ? '' : String(frozen.band.unexplained_pct),
    band_pts: String(frozen.band?.band_pct ?? frozen.settings?.band_pct ?? ''), top_item: top?.name || '', over_band: over, over: over || flagged > 0, items,
  }
}
