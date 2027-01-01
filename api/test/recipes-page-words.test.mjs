// The Recipes page, redrawn (Counter step 12): its words are a plain module,
// admin/src/components/recipes/recipeWords.js.
//   1  the page's sentence: how much of the sales can be costed, and what is left to fix
//   2  a recipe's row: what it is, and a chip only when something is missing
//   3  one recipe: its sentence, its settings closed, and what stops a save
//   4  what Pepper read, and what Add will do
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as w from '../../admin/src/components/recipes/recipeWords.js'

test('1: how much of what was sold can be costed, and what is left', () => {
  const sold = o => ({ days: 30, sold: true, percent: 62, dishes: [{}, {}], venue: null, ...o })
  assert.equal(w.recipesSentence({ coverage: null }), ' ')
  assert.equal(w.recipesSentence({ coverage: sold(), units: 1 }), '62% of the last 30 days\' sales can be costed. 2 dishes to fix and 1 unit with no size.')
  assert.equal(w.recipesSentence({ coverage: sold({ percent: 0, dishes: [{}], venue: { name: 'Soho' } }) }), '0% of the last 30 days\' sales at Soho can be costed. 1 dish to fix.')
  assert.equal(w.recipesSentence({ coverage: sold({ percent: 100, dishes: [] }) }), 'Everything sold in the last 30 days can be costed.')
  assert.equal(w.recipesSentence({ coverage: sold({ percent: null }) }), 'None of the sales in the last 30 days can be costed yet. 2 dishes to fix.')
  assert.equal(w.recipesSentence({ coverage: sold({ sold: false, dishes: [] }), units: 3 }), 'Nothing was sold in the last 30 days (test till sales don\'t count). 3 units with no size.')
  assert.equal(w.soldSays({ qty: 3, where: ['Soho'], menu: 'Lunch', mapping: null }), '3 sold at Soho, from Lunch.')
  assert.equal(w.soldSays({ qty: 2, where: [], menu: null, mapping: 'unmapped' }), '2 sold on another till, not mapped to a dish.')
  assert.equal(w.few(['A', 'B', 'C', 'D', 'E']), 'A, B, C and 2 more')
})

test('2: a row says what it is, and its chip only what is missing', () => {
  const dish = { kind: 'dish', status: 'live', portions: 2, line_count: 3, gaps: 0, used_in: 0 }
  const prep = { kind: 'prep', status: 'draft', yield_qty: 1.5, yield_unit: 'l', line_count: 2, gaps: 0, used_in: 3 }
  assert.equal(w.rowSays({ ...dish, category: 'Mains' }), 'Dish, makes 2 portions. Mains.')
  assert.equal(w.rowSays({ ...prep, variant_of_name: 'Stock' }), 'Draft prep, makes 1.5 litres, used in 3 recipes. A variation of Stock.')
  assert.equal(w.rowMissing(dish), null)
  assert.equal(w.rowMissing({ ...dish, gaps: 2 }), '2 lines to fix')
  assert.equal(w.rowMissing({ ...dish, line_count: 0, gaps: 1 }), 'Nothing in it yet')
  assert.equal(w.rowMissing({ ...dish, needs_check: true, gaps: 1 }), 'Not checked yet')
  assert.equal(w.rowMissing({ ...dish, needs_check: true, gaps: 2 }), 'Not checked yet, 1 line to fix')
  assert.equal(w.rowMissing({ ...prep, yield_qty: null, gaps: 2 }), 'Doesn\'t say what it makes')
})

test('3: one recipe says what it costs, or that it has no cost, and never a cost to someone who may not see it', () => {
  const recipe = { kind: 'dish', is_active: true }
  const live = { lines: [{}], gaps: [], per_unit: 0.447, unit: 'portion', makes: 1 }
  const says = o => w.recipeSentence({ recipe, live, costs: true, ...o })
  assert.equal(says({}), 'A dish that costs £0.45 a portion.')
  assert.equal(says({ changed: true }), 'A dish that costs £0.45 a portion with your changes.')
  assert.equal(says({ live: { ...live, gaps: [{}, {}] } }), 'A dish that costs £0.45 a portion so far. 2 things to fix.')
  assert.equal(says({ live: { ...live, per_unit: null, gaps: [{}] } }), 'A dish with no cost yet. 1 thing to fix.')
  assert.equal(says({ costs: false }), 'A dish that makes 1 portion.')
  assert.equal(says({ live: { ...live, lines: [] }, recipe: { kind: 'prep', is_active: false } }), 'A prep recipe with nothing in it yet. Switched off.')
  assert.equal(w.pricesWords('Soho', 'last'), 'at Soho, by the last price paid')
})

test('3: a save is stopped with the reason, and what is folded says only what is set', () => {
  const d = { name: 'Soup', kind: 'dish', portions: 1, yield_qty: null, yield_unit: '', loss_pct: 0, category: '', code: '', notes: '', is_active: true }
  assert.equal(w.detailsProblem(d), null)
  assert.equal(w.detailsProblem({ ...d, name: ' ' }), 'Give it a name.')
  assert.equal(w.detailsProblem({ ...d, portions: null }), null)
  assert.equal(w.detailsProblem({ ...d, portions: 0 }), 'Say how many portions it makes.')
  assert.equal(w.detailsProblem({ ...d, kind: 'prep', yield_qty: 2 }), 'Say what it is made in.')
  assert.equal(w.detailsProblem({ ...d, kind: 'prep', loss_pct: 100 }), 'Less than 100% can be lost in cooking.')
  assert.equal(w.detailsSays(d), 'Dish')
  assert.equal(w.detailsSays({ ...d, kind: 'prep', category: 'Sauces', loss_pct: 25, shelf_life_hours: 48, notes: 'x', is_active: false }), 'Prep, Sauces, loses 25% in cooking, keeps for 48 hours, has notes, switched off')
  const l = { qty: 1, unit: 'g', yield_pct: null }
  const name = () => 'Cheddar'
  assert.equal(w.linesProblem([l], name), null)
  assert.equal(w.linesProblem([l, { ...l, qty: null }], name), 'Cheddar needs an amount.')
  assert.equal(w.linesProblem([{ ...l, yield_pct: 0.5 }], name), 'Cheddar: what is usable is between 1 and 100%.')
  assert.equal(w.lineSays({ note: ' diced ', yield_pct: 80 }), 'diced, 80% usable')
  assert.match(w.deleteSays({ links: [{ dish_id: 1 }, { dish_id: 1 }], rules: 2 }), /1 menu dish and 2 option rules/)
  assert.equal(w.deleteSays(), 'The recipe, its ingredients and its steps on How we work go for good.')
})

test('4: what was read, and what Add will do', () => {
  assert.equal(w.readSentence({ recipes: 2, lines: 9, matched: 5, suggested: 2, not_found: 2 }), '2 recipes with 9 lines: 5 matched, 2 suggested and 2 not found.')
  assert.equal(w.linesRead(1, { matched: 1, suggested: 0, not_found: 0, out: 0 }), '1 line: 1 matched.')
  assert.equal(w.linesRead(0, { matched: 0 }), '0 lines.')
  assert.equal(w.addSays({ recipes: 2, ready: 8, out: 1 }), '8 lines to add. 1 line not matched goes into the notes.')
  assert.equal(w.addSays({ recipes: 0, ready: 0, out: 0 }), 'No recipe is ticked.')
  assert.equal(w.addSays({ recipes: 1, ready: 1, out: 0, unnamed: true }), 'Every ticked recipe needs a name.')
})
