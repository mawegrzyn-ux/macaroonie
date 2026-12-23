// Menu margins, and the Recipes page's Dishes, Options and Allergens tabs, in
// words: the sentence under the page's name, what to do with a dish, where a
// dish uses another recipe. Relative imports only: api/test reads this file
// (recipes-margin-words.test.mjs). Every figure comes from the API
// (shared/costing.js, engineering.js, scenarios.js, allergenCheck.js): nothing
// is worked out here. The words about allergens never call a dish safe or
// free from anything: they say what differs and what isn't known.

import { STANDARD_ALLERGENS } from '../../../../shared/menuTags.js'
import { fmtNum } from '../../../../shared/procurement.js'
import { thresholdProblem } from '../../../../shared/costing.js'
import { checkState } from '../../../../shared/allergenCheck.js'

const many = (n, one, more = one + 's') => Number(n || 0).toLocaleString('en-GB') + ' ' + (n === 1 ? one : more)
const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
const capital = s => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '')
const lower = s => (s ? s.charAt(0).toLowerCase() + s.slice(1) : '')
const sentences = parts => parts.filter(Boolean).join(' ')
const pct = p => Number(p).toFixed(1) + '%'

/** Pence in a sentence: "£1,234.50", "-£3.20". */
export const moneyWords = p => (p == null ? '' : (p < 0 ? '-£' : '£') + (Math.abs(p) / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
/** Units sold: "3", "2.5". */
export const qtyWords = n => (Number.isInteger(n) ? n.toLocaleString('en-GB') : Number(n).toFixed(1))

const DAY = { day: 'numeric' }, MONTH = { day: 'numeric', month: 'short' }, YEAR = { day: 'numeric', month: 'short', year: 'numeric' }
const say = (day, how) => new Intl.DateTimeFormat('en-GB', { ...how, timeZone: 'UTC' }).format(new Date(String(day).slice(0, 10) + 'T12:00:00Z'))
/** One day: "22 Dec". */
export const dayText = day => (day ? say(day, MONTH) : '')
/** Some days: "from 16 to 22 Dec", "from 25 Nov to 22 Dec", "on 22 Dec". */
export function daysWords(from, to) {
  if (!from || !to) return ''
  if (from === to) return 'on ' + say(from, MONTH)
  if (from.slice(0, 4) !== to.slice(0, 4)) return 'from ' + say(from, YEAR) + ' to ' + say(to, YEAR)
  return 'from ' + say(from, from.slice(0, 7) === to.slice(0, 7) ? DAY : MONTH) + ' to ' + say(to, MONTH)
}

// ── Margins ───────────────────────────────────────────────────

/** The answer: how many dishes cost more than their limit, where. data: GET /menu-margins with a menu. */
export function marginsSays(data) {
  if (!data?.rows) return ' '
  if (data.message) return data.message
  const n = data.counts
  if (!n.dishes) return 'No dishes on this menu yet.'
  const can = n.dishes - n.uncosted
  const at = capital(data.where) + ': '
  if (!can) return at + (n.dishes === 1 ? 'the one dish can\'t be costed yet.' : 'none of the ' + n.dishes + ' dishes can be costed yet.')
  const over = n.over ? n.over + ' of ' + many(n.dishes, 'dish', 'dishes') + (n.over === 1 ? ' costs more than its limit.' : ' cost more than their limit.') : null
  const watch = n.watch ? (over ? n.watch + (n.watch === 1 ? ' more is' : ' more are') + ' over target.' : 'no dish costs more than its limit, ' + n.watch + (n.watch === 1 ? ' is' : ' are') + ' over target.') : null
  const fine = over || watch ? null : 'no dish costs more than its target' + (n.uncosted ? ', of the ' + can + ' that can be costed.' : '.')
  return at + sentences([over, watch, fine,
    n.uncosted ? many(n.uncosted, 'dish', 'dishes') + ' can\'t be costed yet.' : null,
    n.partial ? many(n.partial, 'dish', 'dishes') + (n.partial === 1 ? ' is' : ' are') + ' only partly costed.' : null])
}

/** What the figures use, for the fold that changes it: "The live menu, at the price each venue orders on today." */
export function usesSays({ version, basis }) {
  return 'The ' + (version === 'draft' ? 'draft' : 'live') + ' menu, ' + (basis === 'last' ? 'at the last price paid for each ingredient.'
    : basis === 'average' ? 'at the average price paid for each ingredient.' : 'at today\'s supplier prices.')
}

/** A dish's second line: its section, and the recipe it uses there. */
export function dishLine(r) {
  const recipe = r.recipe ? r.recipe.name + (Number(r.portions || 1) !== 1 ? ' x ' + fmtNum(r.portions) : '') + (r.why && r.why !== 'every venue' ? ', set for ' + r.why : '') : null
  return sentences([r.section ? r.section + '.' : null, recipe ? 'Recipe: ' + recipe + '.' : null])
}

/** A cost % against the dish's own target and limit: what its chip says. */
export function bandSays(band, thresholds) {
  if (band === 'over') return thresholds?.limit_pct != null ? 'Over its ' + fmtNum(thresholds.limit_pct) + '% limit' : 'Over the limit'
  if (band === 'watch') return thresholds?.target_pct != null ? 'Over its ' + fmtNum(thresholds.target_pct) + '% target' : 'Over target'
  return band === 'good' ? 'On target' : ''
}

/** A dish's priced options, closed: "2 options with a price, 1 over the limit". */
export function optionsLine(options = []) {
  const over = options.filter(o => o.band === 'over').length
  const none = options.filter(o => o.cost == null).length
  return many(options.length, 'option') + ' with a price' + (over ? ', ' + over + ' over the limit' : '') + (none ? ', ' + none + ' not costed' : '')
}

/** One dish, first in its window: what it costs, what is left, and whether that is too much. margin: the dish's row. */
export function explainSays(m) {
  if (!m) return ''
  if (m.kind === 'deal') {
    if (m.cost_pct_min == null) return 'A meal deal: it can\'t be costed yet.'
    return 'By what is picked, it costs ' + (m.cost_pct_min === m.cost_pct_max ? pct(m.cost_pct_max) : pct(m.cost_pct_min) + ' to ' + pct(m.cost_pct_max)) + ' of its price before VAT.' + (m.band ? ' ' + bandSays(m.band, m.thresholds) + '.' : '')
  }
  if (m.coverage === 'not_needed') return 'A service: it uses no stock, so it costs nothing here.'
  if (m.cost_pct == null || m.net_pence == null) return m.price_pence == null ? 'It has no price on the menu.' : 'It can\'t be costed yet.'
  return 'Of the ' + moneyWords(m.net_pence) + ' left after VAT, ' + moneyWords(m.cost_pence) + ' is ingredients and ' + moneyWords(m.gp_pence) + ' is gross profit: a cost of ' + pct(m.cost_pct) + '.'
    + (m.band ? ' ' + bandSays(m.band, m.thresholds) + '.' : '') + (m.coverage === 'partial' ? ' It is only partly costed, so it costs at least that.' : '')
}

/** What stops the cost targets from being saved, or null: the group's, a section's or a dish's own. */
export const targetsProblem = d => [d, ...d.sections, ...d.dishes].map(thresholdProblem).find(Boolean) ?? null

/** What a price change did to one dish: "Its cost went from 24.0% to 43.0%, over its 33% limit." a: a cost alert. */
export function alertSays(a) {
  const down = a.direction === 'down'
  const what = (down ? a.old_band : a.new_band) === 'over' ? 'limit' : 'target'
  const cost = a.old_cost_pct != null && a.new_cost_pct != null ? 'Its cost went from ' + pct(a.old_cost_pct) + ' to ' + pct(a.new_cost_pct) + ', ' : 'Its cost is '
  return cost + (down ? 'back under its ' : 'over its ') + (a.threshold_pct != null ? fmtNum(Number(a.threshold_pct)) + '% ' : '') + what
    + (a.basis === 'last' ? ', at the last price paid.' : a.basis === 'average' ? ', at the average price paid.' : '.')
}

/** Good news alone: nothing went over, but a price change brought dishes back. */
export const backUnder = n => 'A price change brought ' + many(n, 'dish', 'dishes') + ' back under ' + (n === 1 ? 'its' : 'their') + ' cost target.'

// ── Sold ──────────────────────────────────────────────────────

/** What sold and what it made. data: GET /menu-margins/sold; venue: its name, or none for every venue. */
export function soldSays(data, venue) {
  if (!data) return ' '
  const at = (venue || 'Every venue') + ': '
  const when = daysWords(data.from, data.to)
  const t = data.total
  if (!t || !(t.qty > 0)) return at + 'nothing sold ' + when + ' has been worked out yet.'
  const left = t.uncosted_qty > 0 ? qtyWords(t.uncosted_qty) + ' of them can\'t be costed yet.' : null
  if (!data.sees_sales) return at + sentences([qtyWords(t.qty) + ' sold ' + when + (t.cost_pence != null ? ', ' + moneyWords(t.cost_pence) + ' of ingredients by the recipes.' : '.'), left])
  return at + sentences([qtyWords(t.qty) + ' sold ' + when + ' for ' + moneyWords(t.net_pence) + ' before VAT.',
    t.gp_pence != null ? moneyWords(t.gp_pence) + ' of it is gross profit' + (left ? ', from the ones that can be costed.' : '.') : null, left])
}

/** What a sold line leaves out, under its name. */
export const soldLine = r => [
  r.uncosted_qty > 0 ? qtyWords(r.uncosted_qty) + ' not costed' : null,
  r.typical_qty > 0 ? qtyWords(r.typical_qty) + ' at the usual meal deal picks' : null,
].filter(Boolean).join(', ')

// ── Engineering ───────────────────────────────────────────────

// Each kind of dish: its name for several, what it is and what to do, a line each.
export const KINDS_OF_DISH = {
  star: { many: 'Stars', is: 'Sell well and earn well.', todo: 'Keep them as they are.' },
  plough_horse: { many: 'Plough-horses', is: 'Sell well, earn little.', todo: 'Cut the cost or raise the price a little.' },
  puzzle: { many: 'Puzzles', is: 'Earn well, sell little.', todo: 'Get them noticed.' },
  dog: { many: 'Dogs', is: 'Sell little, earn little.', todo: 'Rework them or take them off.' },
}
const DO = {
  star: 'Keep it as it is, in the best place on the menu.',
  plough_horse: 'Make it cheaper to cook, or raise its price a little.',
  puzzle: 'Move it up the menu, describe it better, or have staff suggest it.',
  dog: 'Rework it, or take it off the menu.',
  unsold: 'It sold nothing. Check it can be ordered, or take it off the menu.',
}

/** What to do with one dish, in a sentence. sales: whether this person sees what the till took. */
export function dishDoes(d, sales = true) {
  if (d.class === 'unsold') return DO.unsold
  if (!sales) return d.popular ? 'One of the popular ones in its section.' : 'Not one of the popular ones in its section.'
  return DO[d.class] || 'None of what sold could be costed. Give it a recipe to see what it earns.'
}

/** The tab's sentence. data: GET /menu-margins/engineering. */
export function engineeringSays(data, venue) {
  if (!data) return ' '
  const at = (venue || 'Every venue') + ', ' + daysWords(data.from, data.to).replace(/^(from|on) /, '') + ': '
  const t = data.total
  if (!data.sections?.length || !t) return at + 'nothing sold has been worked out yet.'
  const c = t.classes || {}
  const named = data.sees_sales ? [c.star && many(c.star, 'star'), c.plough_horse && many(c.plough_horse, 'plough-horse'), c.puzzle && many(c.puzzle, 'puzzle'), c.dog && many(c.dog, 'dog')].filter(Boolean) : []
  const rest = [c.unsold && many(c.unsold, 'dish', 'dishes') + ' sold nothing.', data.sees_sales && c.not_costed && many(c.not_costed, 'dish', 'dishes') + ' can\'t be costed yet.']
  return at + sentences([named.length ? list(named) + '.' : many(t.dish_count, 'dish', 'dishes') + ', ' + qtyWords(t.units) + ' sold.', ...rest])
}

/** What a section's lines are drawn at: "Popular from 35.0% of what the section sells. Earns well from £1.92 each, the section's average." */
export function sectionLines(s, sales) {
  return sentences([
    'Popular from ' + pct(s.popular_pct) + ' of what the section sells.',
    sales && s.avg_gp_per_unit_pence != null ? 'Earns well from ' + moneyWords(Math.round(s.avg_gp_per_unit_pence)) + ' each, the section\'s average.' : null,
    s.uncosted_units > 0 ? qtyWords(s.uncosted_units) + ' sold couldn\'t be costed, so they count as sold but not as earning.' : null,
  ])
}

// ── Scenarios ─────────────────────────────────────────────────

export const scenariosSays = rows => (rows == null ? ' ' : (rows.length ? many(rows.length, 'scenario') + ' saved. ' : 'Try a price or a cost change before you make it. ')
  + 'Nothing here changes a menu until you push the prices to its draft.')

/** What the open scenario does, at what really sold. figures: the preview's; days: how far back the sales go. */
export function scenarioSays({ figures, sales, changes, days }) {
  if (!figures) return changes ? ' ' : 'Add a change to see what it does.'
  const { before: b, after: a, change } = figures.total
  const at = 'At what sold in the last ' + days + ' days, '
  if (!(b.units > 0) && !(figures.total.left_out_units > 0)) return 'Nothing on this menu sold there in the last ' + days + ' days, so there is no total. Each dish is below.'
  if (!(b.units > 0) || b.cost_pct == null || a.cost_pct == null) return 'Nothing that sold in the last ' + days + ' days can be costed, so there is no total. Each dish is below.'
  if (!changes) return at + 'the cost is ' + pct(b.cost_pct) + '. Add a change to see what it does.'
  const cost = b.cost_pct === a.cost_pct ? 'the cost stays at ' + pct(a.cost_pct) : 'the cost goes from ' + pct(b.cost_pct) + ' to ' + pct(a.cost_pct)
  if (!sales || change?.gp_pence == null) return at + cost + '.'
  return at + cost + (change.gp_pence === 0 ? ' and gross profit is the same.' : ' and you make ' + moneyWords(Math.abs(change.gp_pence)) + (change.gp_pence > 0 ? ' more' : ' less') + ' gross profit.')
}

/** A saved scenario's line: what it is for, how many changes, whether its prices went to the menu. */
export function scenarioLine(s) {
  const type = s.order_type || 'any order type'
  return sentences([s.menu + ', ' + (s.stream ? s.stream + ' at ' + s.venue : s.venue || 'every venue') + ', ' + type + '.', many(s.changes, 'change') + '.',
    s.pushed_at ? 'Prices pushed to the draft on ' + say(new Date(s.pushed_at).toISOString(), MONTH) + '.' : null])
}

/** How many of the changes are for one section or dish, which another menu doesn't have. */
export const menuOnlyChanges = changes => changes.filter(c => c.applies !== 'all').length

// ── Dishes: which recipe, where ───────────────────────────────

/** The Dishes tab's sentence. data: GET /recipe-links/dishes. */
export function dishesSays(data) {
  if (!data) return ' '
  const n = data.counts
  if (!n.dishes) return 'No dishes yet: they are made on the Menus page.'
  // With no recipe for every venue, only some places' own: not "has one".
  const some = (data.dishes || []).filter(d => d.coverage === 'some').length
  return sentences([
    n.unlinked ? n.unlinked + ' of ' + many(n.dishes, 'dish', 'dishes') + (n.unlinked === 1 ? ' has' : ' have') + ' no recipe yet, so ' + (n.unlinked === 1 ? 'it can\'t' : 'they can\'t') + ' be costed.' : null,
    some ? many(some, 'dish', 'dishes') + (some === 1 ? ' has' : ' have') + ' a recipe in some places only.' : null,
  ]) || 'Every dish that needs a recipe has one.'
}

/** Where a cell of the matrix is, in words: "Every venue", "Soho, take out", "Take out everywhere". */
export function placeWords(row, col) {
  const type = col?.order_type_id ? col.name : null
  if (row.kind === 'every') return type ? type + ', every venue' : 'Every venue'
  const place = row.kind === 'stream' ? row.name + ' at ' + row.venue_name : row.name
  return type ? type + ', ' + place : place
}

/**
 * The matrix as a list anyone can read: the recipe a dish uses everywhere
 * (`base`, null when none), and the places that use one of their own, in the
 * grid's order. data: GET /recipe-links/dishes/:id. Each is { cell, row, col, words }.
 */
export function matrixPlaces(data) {
  const at = (row, col) => ({ cell: data.cells[row.key + '|' + col.key], row, col, words: placeWords(row, col) })
  const all = data.rows.flatMap(row => data.cols.map(col => at(row, col)))
  const base = all.find(p => p.row.kind === 'every' && !p.col.order_type_id) || null
  return { base, own: all.filter(p => p !== base && p.cell?.set), empty: all.filter(p => p.cell && !p.cell.recipe && p.cell.sold).length }
}

/** The sentence under a dish's name on its own page. */
export function dishSays(data) {
  if (!data) return ' '
  const d = data.dish
  if (d.kind === 'deal') return 'A meal deal. It costs what the dishes picked in it cost.'
  if (d.kind === 'service') return 'A service. It uses no stock, so it needs no recipe.'
  const { base, own } = matrixPlaces(data)
  if (!base?.cell?.recipe) return own.length ? 'Has a recipe in ' + many(own.length, 'place') + ', and none for the rest.' : 'No recipe yet, so it can\'t be costed.'
  return 'Made with ' + base.cell.recipe.name + (own.length ? ', but not in ' + many(own.length, 'place') + '.' : ' everywhere.')
}

/** The place a cell takes its recipe from, inside a sentence: "every venue", "Soho". data: as matrixPlaces(). */
export function sameAs(cell, data) {
  const [r, c] = String(cell.from || '').split('|')
  const row = data.rows.find(x => x.key === r), col = data.cols.find(x => x.key === c)
  if (!row || !col) return 'another place'
  return row.kind === 'every' && !col.order_type_id ? 'every venue' : placeWords(row, col)
}

/** Why a place uses the recipe it does. */
export function cellWhy(cell, data) {
  if (!cell.recipe) return 'No recipe is used here yet.'
  if (cell.set) return 'It uses ' + cell.recipe.name + ' here now.'
  return 'It uses ' + cell.recipe.name + ' here now, the same as ' + sameAs(cell, data) + '.'
}

// ── Options ───────────────────────────────────────────────────

export const TYPE_WORDS = { addition: 'Each adds something to the dish', side: 'Each is a side', modification: 'Each changes how the dish is made' }

/** The Options tab's sentence. data: GET /recipe-options. */
export function optionsSays(data) {
  if (!data) return ' '
  const c = data.counts
  if (!c.options) return 'No options yet: they are made under Menus, Dish options.'
  return c.gap ? c.gap + ' of ' + many(c.options, 'option') + (c.gap === 1 ? ' doesn\'t' : ' don\'t') + ' say what ' + (c.gap === 1 ? 'it adds' : 'they add') + ' yet, so ' + (c.gap === 1 ? 'it isn\'t' : 'they aren\'t') + ' in any cost.'
    : 'Every option that adds something says what.'
}

const NOT_SAID = {
  addition: 'Adds something, but what isn\'t said yet.',
  side: 'A side, but its recipe isn\'t picked yet.',
  modification: 'Changes nothing in the recipe.',
  none: 'Changes nothing in the recipe.',
  extra: 'Costs extra, but what it adds isn\'t said yet.',
}
/**
 * What an option does to a recipe, as a sentence. o: { rule: { action, text },
 * state, price_pence }; type: its group's variation_type.
 */
export function optionSays(o, type) {
  if (o.rule) return o.rule.action === 'scale' ? 'Makes the recipe ' + fmtNum(o.rule.factor, 3) + ' times the size.'
    : o.rule.action === 'nothing' ? 'Changes nothing in the recipe.' : o.rule.action === 'recipe' ? 'Adds ' + lower(o.rule.text).replace(/^is /, '') + ', a recipe of its own.' : o.rule.text + '.'
  return NOT_SAID[type] && type !== 'none' ? NOT_SAID[type] : o.state === 'gap' ? NOT_SAID.extra : NOT_SAID.none
}

/** One option's page: the sentence under its name. data: GET /recipe-options/options/:id. */
export function optionPageSays(data) {
  if (!data) return ' '
  const own = data.dishes.filter(d => d.rule_from === 'dish').length
  return optionSays({ rule: data.rule, state: data.state, price_pence: data.option.price_pence }, data.option.variation_type) + ' '
    + (data.dishes.length ? 'On ' + many(data.dishes.length, 'dish', 'dishes') + (own ? ', ' + own + ' with ' + (own === 1 ? 'its' : 'their') + ' own answer.' : '.') : 'No dish has it yet.')
}

// ── Allergens ─────────────────────────────────────────────────

const LABEL = Object.fromEntries(STANDARD_ALLERGENS.map(a => [a.key, a.label]))
const nameOf = d => lower(LABEL[d.allergen] || d.label || d.allergen)

/** Allergens in words: "Milk, mustard (may contain)"; `none` when there are none. */
export function allergenWords(levels, none) {
  const on = STANDARD_ALLERGENS.map(a => a.key).filter(k => levels?.[k])
  if (!on.length) return none
  return capital(on.map(k => lower(LABEL[k]) + (levels[k] === 'may_contain' ? ' (may contain)' : levels[k] === 'removable' ? ' (can be left out)' : '')).join(', '))
}

/** A sentence about one venue says which: "At Soho, no dish ..."; with no venue it is as it was. */
export const atVenue = (venue, text) => (venue ? 'At ' + venue + ', ' + text[0].toLowerCase() + text.slice(1) : text)

/**
 * The Allergens tab's sentence. data: GET /allergen-checks; venue: the name of the
 * one it is for, said whenever there is one: another venue's dish may still need a
 * decision. It says what to decide and what isn't known, never that a dish is fine to eat.
 */
export function allergensSays(data, venue = '') {
  if (!data) return ' '
  const n = data.counts
  if (!data.rows.length) return atVenue(venue, 'No dishes to check yet.')
  const cal = data.rows.filter(r => r.calories?.state === 'open').length
  return sentences([
    atVenue(venue, n.open ? many(n.open, 'dish', 'dishes') + (n.open === 1 ? ' needs' : ' need') + ' a decision.' : 'No dish is waiting for a decision.'),
    n.incomplete ? many(n.incomplete, 'dish', 'dishes') + (n.incomplete === 1 ? ' has' : ' have') + ' ingredients whose allergens aren\'t known.' : null,
    n.not_checkable ? many(n.not_checkable, 'dish', 'dishes') + ' can\'t be checked yet.' : null,
    cal ? many(cal, 'dish\'s calories differ', 'dishes\' calories differ') + ' from ' + (cal === 1 ? 'its recipe.' : 'their recipes.') : null,
  ])
}

/** Places a difference is at, short: "" when it is everywhere the check looked. */
export function placesWords(where = [], all = []) {
  const w = [...new Set(where)]
  if (!w.length || w.length >= new Set(all).size) return ''
  return w.length <= 2 ? list(w) : w.slice(0, 2).join(', ') + ' and ' + many(w.length - 2, 'more place')
}

/** What differs, all of it, a sentence for each kind of difference. all: every place the check looked at. */
export function differencesSay(row) {
  const all = (row.groups || []).flatMap(g => g.where)
  const its = row.kind === 'deal' ? 'its dishes' : 'the recipe'
  const named = kind => row.differences.filter(d => d.kind === kind).map(d => {
    const at = placesWords(d.where, all)
    return nameOf(d) + (kind === 'missing_may' ? ' (may contain)' : '') + (at ? ' at ' + at : '')
  })
  const missing = [...named('missing'), ...named('missing_may')]
  const line = (names, words) => (names.length ? words + ' ' + names.join(', ') + '.' : null)
  return [
    line(missing, 'In ' + its + ', not said on the menu:'),
    line(named('weaker'), 'In ' + its + ', but the menu only says may contain:'),
    line(named('not_found'), 'On the menu, not found in ' + its + ':'),
    line(named('stronger'), 'The menu says contains, ' + its + ' only may contain:'),
  ].filter(Boolean)
}

/** What to do about a dish's check, in a sentence. */
export function checkTodo(row) {
  const state = checkState(row)
  if (state === 'open') return row.differences.length ? 'Open it and decide: change what the menu says, or keep it and write down why.' : 'Find out what came in the delivery, then decide.'
  if (state === 'incomplete') return 'Nothing known differs, but ' + many(row.gaps.length, 'thing') + (row.gaps.length === 1 ? ' isn\'t' : ' aren\'t') + ' known. Put the missing allergens in to finish the check.'
  if (state === 'not_checkable') return (row.gaps[0]?.text || 'No recipe is linked') + '. ' + (row.gaps[0]?.fix || '')
  return ''
}

/** What accepting a difference does, for its line. suggest: DIFFERENCE_KINDS's. */
export const acceptDoes = suggest => (suggest === 'contains' ? 'Accepting makes the menu say contains.' : suggest === 'may_contain' ? 'Accepting makes the menu say may contain.' : 'Accepting takes it off the menu.')

/** What an accept will write, before it is asked: "It will say it contains milk, that it may contain mustard, and no longer say sesame." suggestOf(kind): DIFFERENCE_KINDS's suggest. */
export function acceptSays(chosen, suggestOf) {
  const of = suggest => chosen.filter(d => (suggestOf(d.kind) || null) === suggest).map(nameOf)
  const parts = [
    of('contains').length ? 'say it contains ' + list(of('contains')) : null,
    of('may_contain').length ? 'say it may contain ' + list(of('may_contain')) : null,
    of(null).length ? 'no longer say ' + list(of(null)) : null,
  ].filter(Boolean)
  return parts.length ? 'It will ' + list(parts) + '.' : ''
}

/**
 * The recipe picked for a place of a dish (DishMatrix's window). cell: the place now;
 * mine: what the person chose, { recipeId, portions }, each only once touched, so
 * another place picked after it keeps their choice and fills in the rest from there.
 * adding: the place is picked in the window, so what it uses now is no choice yet.
 * -> { recipeId, portions, changed: there is something to save, dirty: there is something to lose }
 */
export function placeChoice(cell, mine, adding) {
  const now = { recipeId: cell.set?.recipe_id || cell.recipe?.id || null, portions: cell.set?.portions ?? cell.portions ?? 1 }
  const { recipeId, portions } = { ...now, ...mine }
  const touched = Object.keys(mine).length > 0
  const differs = recipeId !== cell.set?.recipe_id || Number(portions) !== Number(cell.set?.portions ?? NaN)
  return {
    recipeId, portions, changed: !!recipeId && differs && (touched || !adding),
    dirty: touched && (recipeId !== now.recipeId || Number(portions) !== Number(now.portions)),
  }
}
