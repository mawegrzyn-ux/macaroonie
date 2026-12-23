// Menu margins and the Recipes page's Dishes, Options and Allergens tabs,
// redrawn (Counter step 12): admin/src/components/recipes/marginWords.js.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as w from '../../admin/src/components/recipes/marginWords.js'
import { DIFFERENCE_KINDS, checkState } from '../../shared/allergenCheck.js'
import { OPTION_DEFAULTS } from '../../shared/costing.js'

const margins = (counts, more = {}) => ({ where: 'Eat in at Soho', rows: [], counts: { dishes: 0, costed: 0, partial: 0, uncosted: 0, over: 0, watch: 0, ...counts }, ...more })

test('Menu margins opens on how many dishes cost more than their limit, and where', () => {
  assert.equal(w.marginsSays(margins({ dishes: 3, over: 1, uncosted: 1 })), 'Eat in at Soho: 1 of 3 dishes costs more than its limit. 1 dish can\'t be costed yet.')
  assert.equal(w.marginsSays(margins({ dishes: 40, over: 4, watch: 1 })), 'Eat in at Soho: 4 of 40 dishes cost more than their limit. 1 more is over target.')
  assert.equal(w.marginsSays(margins({ dishes: 40, watch: 2 })), 'Eat in at Soho: no dish costs more than its limit, 2 are over target.')
  assert.equal(w.marginsSays(margins({ dishes: 9, uncosted: 2, partial: 1 })), 'Eat in at Soho: no dish costs more than its target, of the 7 that can be costed. 2 dishes can\'t be costed yet. 1 dish is only partly costed.')
  assert.equal(w.marginsSays(margins({ dishes: 9 }, { where: 'every venue' })), 'Every venue: no dish costs more than its target.')
  // Nothing costed is never "nothing over its limit".
  assert.equal(w.marginsSays(margins({ dishes: 5, uncosted: 5 })), 'Eat in at Soho: none of the 5 dishes can be costed yet.')
  assert.equal(w.marginsSays(margins({}, { message: 'This menu has nothing live yet: publish it, or look at the draft.' })), 'This menu has nothing live yet: publish it, or look at the draft.')
})

test('a dish is explained in one sentence, with its own limit', () => {
  const dish = { kind: 'dish', price_pence: 250, net_pence: 208, cost_pence: 89, gp_pence: 119, cost_pct: 43, band: 'over', thresholds: { target_pct: 27, limit_pct: 32 }, coverage: 'full' }
  assert.equal(w.explainSays(dish), 'Of the £2.08 left after VAT, £0.89 is ingredients and £1.19 is gross profit: a cost of 43.0%. Over its 32% limit.')
  assert.match(w.explainSays({ ...dish, coverage: 'partial' }), /only partly costed, so it costs at least that/)
  assert.equal(w.explainSays({ ...dish, cost_pence: null, cost_pct: null, band: null, coverage: 'none' }), 'It can\'t be costed yet.')
  assert.equal(w.bandSays('watch', { target_pct: 27.5, limit_pct: 32 }), 'Over its 27.5% target')
  assert.equal(w.bandSays('good', dish.thresholds), 'On target')
  assert.equal(w.optionsLine([{ band: 'over', cost: 1 }, { band: null, cost: null }]), '2 options with a price, 1 over the limit, 1 not costed')
  assert.equal(w.dishLine({ section: 'Mains', recipe: { name: 'Pad thai' }, portions: 2, why: 'Soho' }), 'Mains. Recipe: Pad thai x 2, set for Soho.')
})

test('cost targets that can\'t be right are said before they are sent', () => {
  const d = { target_pct: 28, limit_pct: 33, sections: [], dishes: [] }
  assert.equal(w.targetsProblem(d), null)
  assert.match(w.targetsProblem({ ...d, dishes: [{ target_pct: 40, limit_pct: 33 }] }), /above the limit/)
  assert.ok(w.targetsProblem({ ...d, target_pct: null }))
})

test('days are said once, with the month where it changes', () => {
  assert.equal(w.daysWords('2026-12-16', '2026-12-22'), 'from 16 to 22 Dec')
  assert.equal(w.daysWords('2026-11-25', '2026-12-22'), 'from 25 Nov to 22 Dec')
  assert.equal(w.daysWords('2026-12-22', '2026-12-22'), 'on 22 Dec')
  assert.equal(w.daysWords('2026-12-28', '2027-01-03'), 'from 28 Dec 2026 to 3 Jan 2027')
})

test('Sold says what sold and what it made, and what isn\'t in the figures', () => {
  const data = { from: '2026-12-16', to: '2026-12-22', sees_sales: true, total: { qty: 5, net_pence: 133200, cost_pence: 268, gp_pence: 577, uncosted_qty: 2 } }
  assert.equal(w.soldSays(data, 'Soho'), 'Soho: 5 sold from 16 to 22 Dec for £1,332.00 before VAT. £5.77 of it is gross profit, from the ones that can be costed. 2 of them can\'t be costed yet.')
  // Without the till reports in their role nobody reads the sales off the sentence.
  const hidden = w.soldSays({ ...data, sees_sales: false, total: { qty: 5, cost_pence: 268, uncosted_qty: 0 } }, null)
  assert.equal(hidden, 'Every venue: 5 sold from 16 to 22 Dec, £2.68 of ingredients by the recipes.')
  assert.equal(w.soldSays({ ...data, total: { qty: 0 } }), 'Every venue: nothing sold from 16 to 22 Dec has been worked out yet.')
})

test('each kind of dish says what to do with it', () => {
  const said = ['star', 'plough_horse', 'puzzle', 'dog', 'unsold'].map(c => w.dishDoes({ class: c }))
  assert.equal(new Set(said).size, 5)
  assert.match(w.dishDoes({ class: null }), /Give it a recipe/)
  // The class is the till's figures: with no till reports it isn't given away.
  assert.equal(w.dishDoes({ class: null, popular: true }, false), 'One of the popular ones in its section.')
  const data = { from: '2026-11-25', to: '2026-12-22', sees_sales: true, sections: [{}], total: { dish_count: 4, units: 90, classes: { star: 2, plough_horse: 1, puzzle: 0, dog: 0, not_costed: 1, unsold: 0 } } }
  assert.equal(w.engineeringSays(data), 'Every venue, 25 Nov to 22 Dec: 2 stars and 1 plough-horse. 1 dish can\'t be costed yet.')
  assert.equal(w.engineeringSays({ ...data, sees_sales: false }, 'Soho'), 'Soho, 25 Nov to 22 Dec: 4 dishes, 90 sold.')
})

test('a scenario says what it does to the margin', () => {
  const side = (cost_pct, gp_pence, units = 10) => ({ units, cost_pct, gp_pence })
  const figures = (before, after, gp) => ({ total: { before, after, change: { gp_pence: gp }, left_out_units: 0 } })
  const say = (f, more = {}) => w.scenarioSays({ figures: f, sales: true, changes: 1, days: 28, ...more })
  assert.equal(say(figures(side(31.8, 577), side(30.4, 610), 33)), 'At what sold in the last 28 days, the cost goes from 31.8% to 30.4% and you make £0.33 more gross profit.')
  assert.match(say(figures(side(30, 500), side(32, 400), -100)), /£1\.00 less gross profit/)
  assert.doesNotMatch(say(figures(side(30, 500), side(32, 400), -100), { sales: false }), /£/)
  assert.match(say(figures(side(null, null, 0), side(null, null, 0), null)), /Nothing on this menu sold/)
  assert.match(say(null, { changes: 0 }), /Add a change/)
  assert.equal(w.menuOnlyChanges([{ applies: 'all' }, { applies: 'dish' }, { applies: 'section' }]), 2)
})

// One venue with a stream, two order types: the recipe everywhere, and another for take out at the stream.
const cell = (key, set, recipe, from) => ({ key, sold: true, set: set ? { recipe_id: recipe.id, portions: 1 } : null, recipe, from })
const matrix = (() => {
  const rows = [{ key: 'all', kind: 'every', name: 'Every venue' }, { key: 'v:1', kind: 'venue', name: 'Soho' }, { key: 's:1', kind: 'stream', name: 'Bar', venue_name: 'Soho' }]
  const cols = [{ key: 'any', order_type_id: null, name: 'Any order type' }, { key: 't:1', order_type_id: 1, name: 'Take out' }]
  const pad = { id: 'p', name: 'Pad thai' }, box = { id: 'b', name: 'Pad thai, boxed' }
  const cells = {}
  for (const r of rows) for (const c of cols) cells[r.key + '|' + c.key] = cell(r.key + '|' + c.key, false, pad, 'all|any')
  cells['all|any'] = cell('all|any', true, pad, 'all|any')
  cells['s:1|t:1'] = cell('s:1|t:1', true, box, 's:1|t:1')
  return { dish: { kind: 'dish' }, rows, cols, cells }
})()

test('which recipe a dish uses where is a list: everywhere, then the places with their own', () => {
  const { base, own } = w.matrixPlaces(matrix)
  assert.equal(base.words, 'Every venue')
  assert.deepEqual(own.map(p => p.words), ['Take out, Bar at Soho'])
  assert.equal(w.dishSays(matrix), 'Made with Pad thai, but not in 1 place.')
  assert.equal(w.sameAs(matrix.cells['v:1|t:1'], matrix), 'every venue')
  assert.equal(w.cellWhy(matrix.cells['v:1|t:1'], matrix), 'It uses Pad thai here now, the same as every venue.')
  assert.equal(w.cellWhy(matrix.cells['s:1|t:1'], matrix), 'It uses Pad thai, boxed here now.')
  const bare = { ...matrix, cells: Object.fromEntries(Object.entries(matrix.cells).map(([k, c]) => [k, { ...c, set: null, recipe: null }])) }
  assert.equal(w.dishSays(bare), 'No recipe yet, so it can\'t be costed.')
  assert.equal(w.dishesSays({ counts: { dishes: 3, unlinked: 1 } }), '1 of 3 dishes has no recipe yet, so it can\'t be costed.')
  const some = { coverage: 'some' }
  assert.equal(w.dishesSays({ counts: { dishes: 3, unlinked: 0 }, dishes: [some, { coverage: 'full' }] }), '1 dish has a recipe in some places only.', 'a recipe at one venue is not "has one"')
  assert.equal(w.dishesSays({ counts: { dishes: 3, unlinked: 1 }, dishes: [some, some] }), '1 of 3 dishes has no recipe yet, so it can\'t be costed. 2 dishes have a recipe in some places only.')
  assert.equal(w.dishesSays({ counts: { dishes: 3, unlinked: 0 }, dishes: [{ coverage: 'full' }] }), 'Every dish that needs a recipe has one.')
})

test('what an option does is a sentence, and one that says nothing yet says so', () => {
  assert.equal(w.optionSays({ rule: { action: 'add', text: 'Adds 30 g Cheddar' }, state: 'rule' }), 'Adds 30 g Cheddar.')
  assert.equal(w.optionSays({ rule: { action: 'scale', factor: 1.5, text: 'Scales the recipe x 1.5' }, state: 'rule' }), 'Makes the recipe 1.5 times the size.')
  assert.equal(w.optionSays({ rule: { action: 'recipe', text: 'Is 2 x Chips' }, state: 'rule' }), 'Adds 2 x Chips, a recipe of its own.')
  assert.equal(w.optionSays({ rule: null, state: 'gap' }, null), 'Costs extra, but what it adds isn\'t said yet.')
  assert.equal(w.optionSays({ rule: null, state: 'default' }, null), 'Changes nothing in the recipe.')
  // Every kind of group with no rule has its words.
  for (const type of Object.keys(OPTION_DEFAULTS)) assert.ok(w.optionSays({ rule: null, state: 'gap' }, type).length > 10, type)
  assert.equal(w.optionsSays({ counts: { options: 4, gap: 3 } }), '3 of 4 options don\'t say what they add yet, so they aren\'t in any cost.')
})

// ── Allergens: what differs is all said, and nothing is ever called safe ──

const diff = (allergen, kind, where = ['Soho', 'Hove']) => ({ allergen, kind, where: kind === 'not_found' ? [] : where, label: allergen })
const check = more => ({ kind: 'dish', checkable: true, complete: true, status: null, differences: [], gaps: [], groups: [{ where: ['Soho', 'Hove'] }], ...more })

test('every difference is in the list, by what is wrong, with where when it isn\'t everywhere', () => {
  const row = check({ status: 'open', differences: [diff('milk', 'missing'), diff('nuts', 'missing', ['Hove']), diff('mustard', 'missing_may'), diff('fish', 'weaker'), diff('sesame', 'not_found'), diff('eggs', 'stronger')] })
  assert.deepEqual(w.differencesSay(row), [
    'In the recipe, not said on the menu: milk, nuts at Hove, mustard (may contain).',
    'In the recipe, but the menu only says may contain: fish.',
    'On the menu, not found in the recipe: sesame.',
    'The menu says contains, the recipe only may contain: eggs.',
  ])
  // No kind of difference is left without a sentence.
  for (const kind of Object.keys(DIFFERENCE_KINDS)) assert.equal(w.differencesSay(check({ differences: [diff('milk', kind)] })).length, 1, kind)
})

test('what accepting writes is said before it is asked, a taking off as well', () => {
  const says = w.acceptSays([diff('milk', 'missing'), diff('mustard', 'missing_may'), diff('sesame', 'not_found')], k => DIFFERENCE_KINDS[k]?.suggest)
  assert.equal(says, 'It will say it contains milk, say it may contain mustard and no longer say sesame.')
  assert.equal(w.acceptDoes(null), 'Accepting takes it off the menu.')
})

test('the words about allergens never call a dish safe or free from anything', () => {
  const rows = [
    check({ status: 'open', differences: [diff('milk', 'missing')] }),
    check({ status: 'open', substitutes: [{}] }),
    check({ complete: false, gaps: [{ text: 'Oyster sauce: not known' }] }),
    check({ checkable: false, gaps: [{ text: 'No recipe', fix: 'Link one.' }] }),
    check({}), check({ status: 'dismissed' }), check({ status: 'accepted' }),
  ]
  const counts = { open: 0, incomplete: 0, accepted: 0, dismissed: 0, agree: 0, not_checkable: 0 }
  for (const r of rows) counts[checkState(r)]++
  const said = [
    ...rows.map(w.checkTodo), ...rows.flatMap(w.differencesSay), w.allergensSays({ rows, counts }),
    w.allergensSays({ rows: [check({})], counts: { ...counts, open: 0, incomplete: 0, not_checkable: 0 } }),
    w.allergenWords({}, 'No allergens declared'), w.allergenWords({ milk: 'contains', nuts: 'removable', eggs: 'may_contain' }),
  ]
  for (const s of said) assert.doesNotMatch(s, /\bsafe\b|\bfree\b|no allergens in|\bfine\b|all clear/i, s)
  // Nothing known differing is not an answer while something isn't known.
  assert.match(w.checkTodo(rows[2]), /isn't known/)
  assert.match(w.allergensSays({ rows, counts }), /^2 dishes need a decision\. 1 dish has ingredients whose allergens aren't known\. 1 dish can't be checked yet\.$/)
  assert.equal(said.at(-1), 'Eggs (may contain), milk, nuts (can be left out)')
})

test('for one venue the allergens sentence says which: another venue\'s dish may still need a decision', () => {
  const none = { open: 0, incomplete: 0, not_checkable: 0 }
  assert.equal(w.allergensSays({ rows: [check({})], counts: none }, 'Soho'), 'At Soho, no dish is waiting for a decision.')
  assert.equal(w.allergensSays({ rows: [check({})], counts: { ...none, open: 2, incomplete: 1 } }, 'Soho'), 'At Soho, 2 dishes need a decision. 1 dish has ingredients whose allergens aren\'t known.')
  assert.equal(w.allergensSays({ rows: [], counts: none }, 'Soho'), 'At Soho, no dishes to check yet.')
  assert.equal(w.allergensSays({ rows: [check({})], counts: none }, ''), 'No dish is waiting for a decision.')
  assert.equal(w.atVenue('Soho', 'Nothing open: every dish agrees.'), 'At Soho, nothing open: every dish agrees.')
})

test('another recipe somewhere: what was chosen stays when the place is picked after it, and what the place uses is no choice', () => {
  const soho = { set: null, recipe: { id: 'curry' }, portions: 2 }
  const camden = { set: { recipe_id: 'stew', portions: 3 }, recipe: { id: 'stew' }, portions: 3 }
  // Only a place picked: it shows what is used there, with nothing to save or to lose.
  assert.deepEqual(w.placeChoice(soho, {}, true), { recipeId: 'curry', portions: 2, changed: false, dirty: false })
  // A recipe picked first, then the place: the recipe stays, the portions are the place's.
  assert.deepEqual(w.placeChoice(soho, { recipeId: 'pie' }, true), { recipeId: 'pie', portions: 2, changed: true, dirty: true })
  assert.deepEqual(w.placeChoice(camden, { recipeId: 'pie' }, true), { recipeId: 'pie', portions: 3, changed: true, dirty: true })
  assert.deepEqual(w.placeChoice(camden, { recipeId: 'pie', portions: 1 }, true), { recipeId: 'pie', portions: 1, changed: true, dirty: true })
  assert.deepEqual(w.placeChoice(camden, { recipeId: 'stew' }, true), { recipeId: 'stew', portions: 3, changed: false, dirty: false }, 'the same as its own')
  // A place opened by itself: the recipe it takes from elsewhere can be made its own.
  assert.deepEqual(w.placeChoice(soho, {}, false), { recipeId: 'curry', portions: 2, changed: true, dirty: false })
  assert.equal(w.placeChoice({ set: null, recipe: null }, { portions: 2 }, true).changed, false, 'no recipe, nothing to save')
})
