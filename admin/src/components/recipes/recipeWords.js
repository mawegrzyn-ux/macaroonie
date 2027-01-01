// The Recipes page in words: its sentences, what a recipe makes, what is
// missing and what stops a save. Relative imports only: api/test reads this
// file (recipes-page-words.test.mjs). Every figure in them comes from the API
// (shared/costing.js): nothing is worked out here.

import { UNITS, fmtNum } from '../../../../shared/procurement.js'
import { AVERAGE_DAYS, needsCheck, perWord, pounds } from '../../../../shared/costing.js'

const many = (n, one, more = one + 's') => n + ' ' + (n === 1 ? one : more)
const list = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])
const capital = s => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '')

export const unitLabel = u => (u === 'portion' ? 'portion' : UNITS[u]?.label ?? u ?? '')

/** An amount with its unit, written out where the short form misreads: "2 portions", "1.5 litres", "400 g". */
export function amountWords(qty, unit) {
  const n = Number(qty)
  if (unit === 'portion') return fmtNum(n) + (n === 1 ? ' portion' : ' portions')
  if (unit === 'l') return fmtNum(n) + (n === 1 ? ' litre' : ' litres')
  return fmtNum(n) + ' ' + unitLabel(unit)
}

/** What a recipe makes: "2 portions", "1.5 litres". */
export function makesText(r) {
  if (!r) return ''
  if (r.kind === 'prep') return Number(r.yield_qty) > 0 && r.yield_unit ? amountWords(r.yield_qty, r.yield_unit) : 'Not set'
  return amountWords(r.portions || 1, 'portion')
}

/** What a cost is divided by, as the cost came back (after cooking's loss). */
export const madeText = (makes, unit) => (makes == null || !unit ? '' : amountWords(makes, unit))

/** The first three names, then how many more. */
export const few = names => (names.length <= 3 ? list(names) : names.slice(0, 3).join(', ') + ' and ' + (names.length - 3) + ' more')

// ── The list ──────────────────────────────────────────────────

/** What is left to fix, as "2 dishes to fix and 1 unit with no size", or ''. */
function toFix({ coverage, units = 0 }) {
  return list([coverage?.dishes?.length ? many(coverage.dishes.length, 'dish', 'dishes') + ' to fix' : null, units ? many(units, 'unit') + ' with no size' : null].filter(Boolean))
}

/** How much of what was sold can be costed (GET /recipes/coverage), one sentence. */
export function coverageSentence(coverage) {
  if (!coverage) return ''
  const at = coverage.venue ? ' at ' + coverage.venue.name : ''
  const days = 'the last ' + coverage.days + ' days'
  if (!coverage.sold) return 'Nothing was sold' + at + ' in ' + days + ' (test till sales don\'t count).'
  if (!coverage.dishes.length) return 'Everything sold' + at + ' in ' + days + ' can be costed.'
  if (coverage.percent == null) return 'None of the sales' + at + ' in ' + days + ' can be costed yet.'
  return fmtNum(coverage.percent) + '% of ' + days + '\' sales' + at + ' can be costed.'
}

/** The sentence under the page's name: the coverage, then how much is left to fix. */
export function recipesSentence({ coverage, units = 0 }) {
  if (!coverage) return ' '
  const left = toFix({ coverage, units })
  return coverageSentence(coverage) + (left ? ' ' + capital(left) + '.' : '')
}

/** A recipe's second line in the list: what it is, what it makes, where it is used. */
export function rowSays(r) {
  const what = r.kind === 'prep' ? 'prep' : 'dish'
  const makes = r.kind === 'prep' && !(Number(r.yield_qty) > 0 && r.yield_unit) ? '' : ', makes ' + makesText(r)
  return [
    capital((r.status === 'draft' ? 'draft ' : '') + what) + makes + (r.used_in ? ', used in ' + many(r.used_in, 'recipe') : '') + '.',
    r.variant_of_name ? 'A variation of ' + r.variant_of_name + '.' : null,
    r.category ? r.category + '.' : null,
  ].filter(Boolean).join(' ')
}

/**
 * What a recipe in the list is missing, for its chip, or null when nothing is:
 * the first thing to do. `gaps` counts what the cost couldn't use: one a line,
 * and one each for nothing in it, no batch size, and not checked yet.
 */
export function rowMissing(r) {
  if (!r.line_count) return 'Nothing in it yet'
  const noMakes = r.kind === 'prep' && !(Number(r.yield_qty) > 0 && r.yield_unit)
  const lines = Math.max(0, (r.gaps || 0) - (r.needs_check ? 1 : 0) - (noMakes ? 1 : 0))
  if (r.needs_check) return 'Not checked yet' + (lines ? ', ' + many(lines, 'line') + ' to fix' : '')
  if (noMakes) return 'Doesn\'t say what it makes'
  return lines ? many(lines, 'line') + ' to fix' : null
}

/** Where a dish that can't be costed was sold: "3 sold at Zqx Ware, from Zqx Lunch." */
export function soldSays(d) {
  const where = d.where.length === 1 ? ' at ' + d.where[0] : d.where.length > 1 ? ' at ' + d.where.length + ' places' : ''
  const till = !d.mapping ? '' : ' on another till, ' + (d.mapping === 'kept' ? 'kept as sold' : d.mapping === 'bucket' ? 'in a section' : 'not mapped to a dish')
  return fmtNum(d.qty) + ' sold' + where + till + (d.menu ? ', from ' + d.menu : '') + '.'
}

// ── One recipe ────────────────────────────────────────────────

/** "a portion", "a litre", "each". */
const per = unit => (unit ? perWord(unit) : '')

/**
 * The sentence under a recipe's name. live: the cost as it stands (the draft's
 * while it is being changed); costs: whether this person sees costs.
 */
export function recipeSentence({ recipe, live, costs, changed = false }) {
  const kind = recipe.kind === 'prep' ? 'A prep recipe' : 'A dish'
  const off = recipe.is_active === false ? ' Switched off.' : ''
  if (!(live?.lines || []).length) return kind + ' with nothing in it yet.' + off
  const n = live.gaps?.length || 0
  const left = n ? ' ' + many(n, 'thing') + ' to fix.' : ''
  if (!costs) return kind + ' that makes ' + (live.makes != null ? madeText(live.makes, live.unit) : 'an amount not set yet') + '.' + left + off
  if (live.per_unit == null) return kind + ' with no cost yet.' + left + off
  return kind + ' that costs ' + pounds(live.per_unit) + ' ' + per(live.unit) + (n ? ' so far' : '') + (changed ? ' with your changes' : '') + '.' + left + off
}

/** Where and at which prices a cost is worked out: "at Soho's standard prices". */
export function pricesWords(venueName, basis) {
  const whose = venueName ? 'at ' + venueName : 'at the group\'s prices'
  return whose + (basis === 'last' ? ', by the last price paid' : basis === 'average' ? ', by the average price paid' : '')
}

/** The rest of a recipe's settings, closed: only what is set. `head`: the name of the recipe it varies. */
export function detailsSays(d, head) {
  const loss = Number(d.loss_pct)
  return capital([
    d.kind === 'prep' ? 'prep' : 'dish',
    d.category?.trim() || null,
    d.code?.trim() ? 'code ' + d.code.trim() : null,
    d.kind === 'prep' && loss > 0 ? 'loses ' + fmtNum(loss) + '% in cooking' : null,
    d.shelf_life_hours ? 'keeps for ' + many(d.shelf_life_hours, 'hour') : null,
    d.variant_of ? 'a variation of ' + (head || 'another recipe') : null,
    d.notes?.trim() ? 'has notes' : null,
    d.is_active === false ? 'switched off' : null,
  ].filter(Boolean).join(', '))
}

/** What stops a recipe's settings from being saved, or null. */
export function detailsProblem(d) {
  if (!(d.name || '').trim()) return 'Give it a name.'
  if (d.kind === 'dish' && d.portions != null && !(d.portions > 0)) return 'Say how many portions it makes.'
  if (d.kind === 'prep' && d.yield_qty != null && !(d.yield_qty > 0)) return 'What it makes is more than nothing.'
  if (d.kind === 'prep' && d.yield_qty > 0 && !d.yield_unit) return 'Say what it is made in.'
  if (d.loss_pct != null && (d.loss_pct < 0 || d.loss_pct >= 100)) return 'Less than 100% can be lost in cooking.'
  return null
}

/** What stops the ingredients from being saved, or null. nameOf(line): what the line is called. */
export function linesProblem(lines, nameOf = () => 'An ingredient') {
  const noQty = lines.find(l => !(Number(l.qty) > 0))
  if (noQty) return nameOf(noQty) + ' needs an amount.'
  const noUnit = lines.find(l => !l.unit)
  if (noUnit) return nameOf(noUnit) + ' needs a unit.'
  const usable = lines.find(l => l.yield_pct != null && l.yield_pct !== '' && !(Number(l.yield_pct) >= 1 && Number(l.yield_pct) <= 100))
  if (usable) return nameOf(usable) + ': what is usable is between 1 and 100%.'
  return null
}

/** Why a line has no cost, for its row. */
export const problemWords = p => ({
  no_price: 'No supplier price', no_receipts: 'Nothing booked in here yet', no_recent: 'Nothing booked in here in the last ' + AVERAGE_DAYS + ' days',
  old_unit: 'Booked in only in its old unit', no_unit: 'No size for that unit', missing: 'It is gone', empty: 'Nothing in it yet',
  no_yield: 'Doesn\'t say what it makes', sub_partial: 'Partly costed', cycle: 'It is inside itself', too_deep: 'Too many recipes inside each other',
}[p] || 'Not costed')

/** What an ingredient's row says under its name: its note, and what is usable of it when that is its own. */
export const lineSays = l => [(l.note || '').trim(), l.yield_pct != null && l.yield_pct !== '' ? fmtNum(Number(l.yield_pct)) + '% usable' : null].filter(Boolean).join(', ')

/** Whether a recipe still waits for a person's check. */
export const waitsForCheck = needsCheck

/** What deleting it takes with it. links: its menu dishes; rules: how many option rules. */
export function deleteSays({ links = [], rules = 0 } = {}) {
  const dishes = new Set(links.map(l => l.dish_id)).size
  const gone = list([dishes ? many(dishes, 'menu dish', 'menu dishes') : null, rules ? many(rules, 'option rule') : null].filter(Boolean))
  return gone ? 'It also unlinks ' + gone + ', which then have no recipe there. Its steps on How we work go too. Switch it off instead to keep them.' : 'The recipe, its ingredients and its steps on How we work go for good.'
}

// ── Reading recipes in ────────────────────────────────────────

/** How the lines read were matched, the ones there are: "5 matched, 2 suggested and 2 not found". */
export const matchedSays = c => list([
  c.matched ? c.matched + ' matched' : null, c.suggested ? c.suggested + ' suggested' : null, c.not_found ? c.not_found + ' not found' : null, c.out ? c.out + ' left out' : null,
].filter(Boolean))

/** What was read: "2 recipes with 9 lines: 5 matched, 2 suggested and 2 not found." */
export const readSentence = c => many(c.recipes, 'recipe') + ' with ' + linesRead(c.lines, c)

/** One recipe's lines: "3 lines: 1 matched and 2 not found." */
export const linesRead = (n, c) => many(n, 'line') + (matchedSays(c) ? ': ' + matchedSays(c) : '') + '.'

/** What Add will do. summary: { recipes, ready, out, unnamed }. */
export function addSays({ recipes, ready, out, unnamed }) {
  if (!recipes) return 'No recipe is ticked.'
  if (unnamed) return 'Every ticked recipe needs a name.'
  return many(ready, 'line') + ' to add.' + (out ? ' ' + many(out, 'line') + ' not matched ' + (out === 1 ? 'goes' : 'go') + ' into the notes.' : '')
}
