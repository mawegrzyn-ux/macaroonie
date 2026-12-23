// Allergen checks for meal deals and dishes sold as a stock item (shared/allergenCheck.js,
// inventory.allergen-checks-wider, 23 Dec 2026): a deal's suggestion from its steps' dishes
// (every choice of a step a guest must pick in: the weakest level they share; some choices, or a
// step a guest may skip: may contain), a typed-in choice unknown, the scopes of every dish it can
// hold, a dish with no recipe whose barcode is an inventory item's taking that item's product, and
// the change hook reaching both.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  dealSuggestion, dealScopes, dishResults, dishCheck, stockItemOf, dishesToCheck, evidenceWords, checksDish, dishItems,
  leftOnPurpose, differenceKey, fingerprint,
} from '../allergenCheck.js'
import { dishMap } from '../costing.js'
import { menuCtx } from '../combos.js'

const SOHO = 'v-soho', LEEDS = 'v-leeds', TAKE = 't-take'
const names = { venues: { [SOHO]: 'Soho', [LEEDS]: 'Leeds' }, streams: {}, types: { [TAKE]: 'Take out' } }
const CHECKED = '2026-11-20T10:00:00Z'
const item = (id, name, base_unit = 'g') => ({ id, name, base_unit, yield_pct: 100, units: [] })
const quote = (id, itemId, allergens = null) => ({
  id, item_id: itemId, supplier_name: 'Brakes', product_name: null, supplier_code: null, pack_name: 'Pack', pack_count: 1, pack_qty: 1000,
  pack_unit: 'g', pack_base_qty: 1000, price: 5, venue_prices: {}, is_active: true,
  allergens_contains: allergens?.contains || [], allergens_may_contain: allergens?.may || [], allergens_checked_at: allergens ? CHECKED : null,
})
const items = new Map([
  ['noodles', item('noodles', 'Rice noodles')], ['egg', item('egg', 'Egg')], ['peanut', item('peanut', 'Peanuts')],
  ['tofu', item('tofu', 'Tofu')], ['crisps', item('crisps', 'Prawn crackers')], ['mystery', item('mystery', 'Mystery sauce')],
])
const quotes = new Map([
  ['noodles', [quote('q-noodles', 'noodles', {})]],
  ['egg', [quote('q-egg', 'egg', { contains: ['eggs'] })]],
  ['peanut', [quote('q-peanut', 'peanut', { contains: ['peanuts'] })]],
  ['tofu', [quote('q-tofu', 'tofu', { contains: ['soya'], may: ['eggs'] })]],
  ['crisps', [quote('q-crisps', 'crisps', { contains: ['crustaceans', 'gluten'] })]],
  ['mystery', [quote('q-mystery', 'mystery', null)]],
])
const recipe = (id, name, lines) => ({
  id, name, kind: 'dish', portions: 1, yield_qty: null, yield_unit: null, loss_pct: 0, status: 'live', source: null, variant_of: null,
  lines: lines.map((l, i) => ({ id: id + '-' + i, sort_order: i, yield_pct: null, ...l })),
})
const recipes = new Map([
  ['padthai', recipe('padthai', 'Pad thai', [{ item_id: 'noodles', qty: 150, unit: 'g' }, { item_id: 'egg', qty: 50, unit: 'g' }, { item_id: 'peanut', qty: 10, unit: 'g' }])],
  ['tofupad', recipe('tofupad', 'Tofu pad thai', [{ item_id: 'noodles', qty: 150, unit: 'g' }, { item_id: 'tofu', qty: 50, unit: 'g' }])],
  ['curry', recipe('curry', 'Curry', [{ item_id: 'mystery', qty: 100, unit: 'g' }])],
])
const dishRow = (id, name, extra = {}) => ({ id, name, price_pence: 900, kind: null, tax: null, variants: [], variant_groups: [], dietary: [], allergen_levels: {}, ...extra })
const step = (id, name, min, options, extra = {}) => ({ id, name, min, max: Math.max(1, min), options, ...extra })
const pick = (id, itemId) => ({ id, type: 'item', item_id: itemId, price_pence: 0 })
const menu = {
  id: 'm1', name: 'Lunch', item_type: null,
  sections: [
    { id: 's-mains', title: 'Mains', items: [dishRow('d-pad', 'Pad thai'), dishRow('d-tofu', 'Tofu pad thai'), dishRow('d-curry', 'Curry')] },
    { id: 's-sides', title: 'Sides', items: [dishRow('d-crackers', 'Prawn crackers', { barcode: '5000' }), dishRow('d-bag', 'Tote bag', { item_type: 'goods' })] },
    { id: 's-deals', title: 'Deals', items: [
      // Main: pad thai or tofu pad thai (must pick one). Side: prawn crackers, may skip.
      dishRow('d-deal', 'Lunch deal', { kind: 'combo', combo: { steps: [
        step('st-main', 'Main', 1, [pick('o-pad', 'd-pad'), pick('o-tofu', 'd-tofu')]),
        step('st-side', 'Side', 0, [pick('o-crackers', 'd-crackers')]),
      ] } }),
      dishRow('d-deal2', 'Curry deal', { kind: 'combo', combo: { steps: [
        step('st-main2', 'Main', 1, [pick('o-curry', 'd-curry'), { id: 'o-chef', type: 'custom', label: 'Chef\'s special', price_pence: 0 }]),
        step('st-gift', 'Gift', 1, [pick('o-bag', 'd-bag')]),
      ] } }),
      dishRow('d-empty', 'Empty deal', { kind: 'combo', combo: { steps: [] } }),
    ] },
  ],
}
const link = (id, dish, recipeId, scope = {}) => ({ id, dish_id: dish, recipe_id: recipeId, portions: 1, venue_id: null, revenue_stream_id: null, order_type_id: null, ...scope })
const ctx = () => ({
  items, recipes, quotes, preferred: new Map(), rules: [], options: new Map(), names,
  links: [link('l1', 'd-pad', 'padthai'), link('l2', 'd-tofu', 'tofupad'), link('l3', 'd-curry', 'curry'), link('l4', 'd-pad', 'tofupad', { order_type_id: TAKE })],
  goods: new Map([['5000', { id: 'crisps', name: 'Prawn crackers' }]]),
  dishes: dishMap([menu]), venueId: null, basis: 'standard',
})
const mctx = menuCtx(menu)

test('a dish with no recipe whose barcode is an inventory item\'s is checked by that item\'s product', () => {
  const c = ctx()
  assert.deepEqual(stockItemOf(c.dishes.get('d-crackers'), c), { id: 'crisps', name: 'Prawn crackers' })
  assert.equal(stockItemOf(c.dishes.get('d-pad'), c), null, 'no barcode')
  const w = dishItems('d-crackers', { venue_id: SOHO }, c)
  assert.deepEqual(w.recipe, { id: null, name: 'Prawn crackers', stock_item_id: 'crisps' })
  assert.deepEqual(w.gaps, [], 'no "no recipe" gap: the item is what is sold')
  const { results } = dishResults(c.dishes.get('d-crackers'), c, [SOHO], mctx)
  const check = dishCheck(c.dishes.get('d-crackers'), results, {}, names)
  assert.equal(check.checkable, true)
  assert.deepEqual(check.differences.map(d => [d.allergen, d.kind]), [['gluten', 'missing'], ['crustaceans', 'missing']])
  // A link wins: the person said which recipe it is.
  const linked = { ...c, links: [...c.links, link('l9', 'd-crackers', 'curry')] }
  assert.equal(stockItemOf(linked.dishes.get('d-crackers'), linked), null)
  // Goods declare no allergens, so they are never checked.
  assert.ok(!checksDish(c.dishes.get('d-bag')))
  assert.ok(checksDish(c.dishes.get('d-deal')))
})

test('a meal deal: what every choice of a step a guest must pick has, at the weakest level; the rest may contain', () => {
  const c = ctx()
  const s = dealSuggestion('d-deal', { venue_id: SOHO }, c, mctx)
  assert.deepEqual(s.recipe, { id: null, name: 'Lunch deal', deal: true })
  // Eggs: pad thai contains, tofu pad thai may contain: every main has it, the weaker is may contain.
  // Peanuts: only pad thai, so may contain. Soya: only tofu: may contain. Crackers' side can be skipped: may contain.
  assert.deepEqual(s.levels, { eggs: 'may_contain', peanuts: 'may_contain', soya: 'may_contain', crustaceans: 'may_contain', gluten: 'may_contain' })
  assert.equal(s.complete, true)
  const egg = s.evidence.eggs.find(e => e.item_id === 'egg')
  assert.equal(egg.choice, 'Pad thai')
  assert.equal(egg.step, 'Main')
  assert.equal(evidenceWords(egg), 'Egg in Pad thai (Main; Brakes)', 'every main has eggs: each line at its own level')
  // A dish sold as its stock item isn't named twice.
  assert.equal(evidenceWords(s.evidence.gluten[0]), 'Prawn crackers (Side; Brakes), may contain')
  // When both mains contain an allergen, the deal contains it.
  const both = { ...c, quotes: new Map([...quotes, ['tofu', [quote('q-tofu', 'tofu', { contains: ['soya', 'eggs'] })]]]) }
  assert.equal(dealSuggestion('d-deal', { venue_id: SOHO }, both, mctx).levels.eggs, 'contains')
  // The check of the deal names the step and the dish in its evidence.
  const { scopes, results } = dishResults(c.dishes.get('d-deal'), c, [SOHO], mctx)
  assert.deepEqual(scopes.map(x => x.order_type_id), [null, TAKE], 'the scopes of every dish it can hold (pad thai\'s take out link)')
  const check = dishCheck(c.dishes.get('d-deal'), results, { eggs: 'contains' }, names)
  assert.ok(check.checkable)
  // At take out pad thai is the tofu recipe, so every main has soya there: the deal contains it. Eggs is
  // may contain for the deal, but pad thai contains them: declaring contains is right, never "stronger".
  assert.deepEqual(check.differences.map(d => [d.allergen, d.kind]).sort(), [['crustaceans', 'missing_may'], ['gluten', 'missing_may'], ['peanuts', 'missing_may'], ['soya', 'missing']])
  assert.equal(check.differences.find(d => d.allergen === 'soya').text, 'Its dishes have soya; the meal deal does not say so')
  // A deal that declares contains for what only a dish that may contain it holds is still stronger.
  const mayOnly = dishCheck(c.dishes.get('d-deal'), results, { crustaceans: 'contains', gluten: 'contains', peanuts: 'contains', soya: 'contains', eggs: 'contains' }, names)
  assert.deepEqual(mayOnly.differences.map(d => d.kind), [], 'crackers and pad thai contain each one: none is stronger')
})

test('a deal\'s typed-in choice is unknown, a goods choice holds none, and a deal with no dishes can\'t be checked', () => {
  const c = ctx()
  const s = dealSuggestion('d-deal2', { venue_id: SOHO }, c, mctx)
  assert.equal(s.complete, false)
  const reasons = s.gaps.map(g => g.reason).sort()
  assert.deepEqual(reasons, ['custom_choice', 'unknown'])
  assert.match(s.gaps.find(g => g.reason === 'custom_choice').text, /Chef's special is no dish/)
  assert.ok(!s.gaps.some(g => /Curry: Curry/.test(g.text)), 'a gap naming its dish isn\'t prefixed again')
  const empty = dealSuggestion('d-empty', { venue_id: SOHO }, c, mctx)
  assert.equal(empty.recipe, null)
  assert.equal(empty.gaps[0].reason, 'no_picks')
  assert.deepEqual(dealScopes(c.dishes.get('d-empty'), c, [SOHO, LEEDS], mctx).map(x => x.venue_id), [SOHO, LEEDS])
})

test('a change reaches the dishes sold as an item and the deals holding a changed dish', () => {
  const c = ctx()
  assert.deepEqual([...dishesToCheck({ itemIds: ['crisps'] }, c, [menu])].sort(), ['d-crackers', 'd-deal'])
  assert.deepEqual([...dishesToCheck({ itemIds: ['peanut'] }, c, [menu])].sort(), ['d-deal', 'd-pad'])
  assert.deepEqual([...dishesToCheck({ itemIds: ['peanut'] }, c)].sort(), ['d-pad'], 'no menus given: no deals')
})

test('differences left unticked at an Accept are remembered while each stays the same', () => {
  const sesame = { allergen: 'sesame', kind: 'missing_may', suggested: 'may_contain', declared: null }
  const celery = { allergen: 'celery', kind: 'not_found', suggested: null, declared: 'contains' }
  const left = [{ key: differenceKey(sesame), allergen: 'sesame', by: 'Sam', at: '2026-12-23T10:00:00Z' }, { key: differenceKey(celery), allergen: 'celery', by: 'Sam', at: null }]
  assert.deepEqual([...leftOnPurpose([sesame, celery], left).keys()].sort(), ['celery', 'sesame'])
  // Sesame now contains: a different difference, asked about afresh.
  const stronger = { ...sesame, kind: 'missing', suggested: 'contains' }
  assert.deepEqual([...leftOnPurpose([stronger, celery], left).keys()], ['celery'])
  assert.equal(leftOnPurpose([sesame], left).get('sesame').by, 'Sam')
  assert.equal(fingerprint([sesame]), differenceKey(sesame), 'the key is the fingerprint\'s own part')
})
