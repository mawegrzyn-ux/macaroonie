// Inventory wave 4 (23 Dec 2026), the shared rules: coverage judged by the options picked
// (inventory.coverage-by-picks: soldState() with sold.picked or sold.picked_labels, pickedOf(),
// salesCoverage() judging sales with other picks apart), a recipe line whose deliveries were booked
// in an old base unit says so (inventory.recipe-page-tidy: itemCost()'s old_unit), and the units
// recipes use with no size (inventory.item-sizes-in-bulk: missingSizes()).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dishMap, soldState, salesCoverage, pickedOf, itemCost, recipeCost, missingSizes } from '../costing.js'

const close = (a, b, msg) => assert.ok(a != null && Math.abs(a - b) < 1e-6, (msg || '') + ': ' + a + ' is not ' + b)

const V = 'v1', V2 = 'v2', TAKE = 't-take'
const item = (id, name, base_unit = 'g') => ({ id, name, base_unit, yield_pct: 100, units: [] })
const quote = (itemId, packBase, price) => [{ id: 'q-' + itemId, item_id: itemId, supplier_name: 'Brakes', pack_name: 'Pack', pack_count: 1, pack_qty: packBase, pack_unit: 'g', pack_base_qty: packBase, price, venue_prices: {}, is_active: true }]
const items = { beef: item('beef', 'Beef patty', 'each'), bun: item('bun', 'Brioche bun', 'each'), mayo: item('mayo', 'Mayonnaise', 'ml'), cheddar: item('cheddar', 'Cheddar') }
const quotes = { beef: quote('beef', 10, 15), bun: quote('bun', 24, 7.2), mayo: quote('mayo', 1000, 4), cheddar: quote('cheddar', 1000, 8) }
const recipe = (id, name, lines, extra = {}) => ({
  id, name, kind: 'dish', portions: 1, status: 'live', source: null, variant_of: null,
  lines: lines.map((l, i) => ({ id: id + '-' + i, sort_order: i, yield_pct: null, ...l })), ...extra,
})
const recipes = new Map([
  // £1.50 + £0.30 = £1.80, fully costed.
  ['burger', recipe('burger', 'Burger', [{ item_id: 'beef', qty: 1, unit: 'each' }, { item_id: 'bun', qty: 1, unit: 'each' }])],
  // Read in by Pepper, not checked: costed (£1.80 + 20 ml mayo £0.08), with the draft gap.
  ['read', recipe('read', 'Read burger', [{ item_id: 'beef', qty: 1, unit: 'each' }, { item_id: 'bun', qty: 1, unit: 'each' }, { item_id: 'mayo', qty: 20, unit: 'ml' }], { status: 'draft', source: 'reader' })],
  // A variation a person made: a draft with no source, costed as it is.
  ['copy', recipe('copy', 'Burger (variation)', [{ item_id: 'beef', qty: 1, unit: 'each' }], { status: 'draft', variant_of: 'burger' })],
  // Made by Pepper in the chat and then made live: checked.
  ['made', recipe('made', 'Made burger', [{ item_id: 'beef', qty: 1, unit: 'each' }], { source: 'pepper' })],
  // A dish with a line nobody priced (no quote for it).
  ['salad', recipe('salad', 'Salad', [{ item_id: 'lettuce', qty: 50, unit: 'g' }])],
])
const options = new Map([
  ['o-cheese', { id: 'o-cheese', label: 'Cheese', group_id: 'g-extras', group_name: 'Extras', variation_type: 'addition', price_mode: 'extra', price_pence: 80 }],
  ['o-well', { id: 'o-well', label: 'Well done', group_id: 'g-cook', group_name: 'Cooking', variation_type: 'modification', price_mode: 'extra', price_pence: 0 }],
])
const dish = (id, name, extra = {}) => ({ id, name, price_pence: 1000, kind: null, tax: null, variants: [], variant_groups: [], ...extra })
const menu = {
  id: 'm1', name: 'Lunch', sections: [{ id: 's1', title: 'Mains', items: [
    dish('d-burger', 'Burger'),
    dish('d-cheesy', 'Cheeseburger', { variant_groups: [
      { group_id: 'g-extras', name: 'Extras', price_mode: 'extra', min_select: 0, max_select: 2, options: [{ option_id: 'o-cheese', label: 'Cheese', price_pence: 80 }] },
      { group_id: 'g-cook', name: 'Cooking', price_mode: 'extra', min_select: 0, max_select: 1, options: [{ option_id: 'o-well', label: 'Well done', price_pence: 0 }] },
    ] }),
    dish('d-read', 'Read burger'),
    dish('d-copy', 'Variation burger'),
    dish('d-salad', 'Salad'),
    dish('d-none', 'Soup of the day'),
    dish('d-service', 'Corkage', { item_type: 'service' }),
    // A meal deal with a typed-in choice (no dish, so no recipe).
    dish('d-deal', 'Burger and a drink', { kind: 'combo', combo: { mode: 'manual', steps: [
      { id: 'st-main', name: 'Main', min: 1, max: 1, options: [{ id: 'c1', type: 'item', item_id: 'd-burger' }] },
      { id: 'st-drink', name: 'Drink', min: 1, max: 1, options: [{ id: 'c2', type: 'custom', label: 'Tap water' }] },
    ] } }),
    // An extra whose library option is gone: judged by what the menu offers (a priced extra needs a rule).
    dish('d-gone-opt', 'Burger with a lost extra', { variant_groups: [
      { group_id: 'g-old', name: 'Old extras', price_mode: 'extra', min_select: 0, max_select: 1, options: [{ option_id: 'o-lost', label: 'Bacon', price_pence: 120 }] },
    ] }),
  ] }],
}
const link = (dish_id, recipe_id, extra = {}) => ({ id: 'l-' + dish_id + (extra.order_type_id || ''), dish_id, recipe_id, portions: 1, venue_id: null, revenue_stream_id: null, order_type_id: null, ...extra })
const links = [
  link('d-burger', 'burger'), link('d-cheesy', 'burger'), link('d-read', 'read'), link('d-copy', 'copy'), link('d-salad', 'salad'),
  // Takeaway burgers use the read-in draft.
  link('d-burger', 'read', { order_type_id: TAKE }),
]
const ctx = (extra = {}) => ({
  items: { ...items, lettuce: item('lettuce', 'Lettuce') }, quotes, preferred: {}, recipes, venueId: V, basis: 'standard', links, rules: [], options,
  names: { venues: { [V]: 'Soho', [V2]: 'Leeds' }, streams: {}, types: { [TAKE]: 'Take out' } }, dishes: dishMap([menu]), ...extra,
})


const sold = (extra = {}) => ({ channel: 'till', dish_id: 'd-cheesy', venue_id: V, revenue_stream_id: null, order_type_id: null, qty: 1, sales_pence: 1000, ...extra })

test('coverage by picks: an unruled extra counts only on the sales that picked it', () => {
  const c = ctx()
  assert.equal(soldState(sold(), c).state, 'uncosted', 'picks not known: what is offered counts')
  assert.equal(soldState(sold({ picked: [] }), c).state, 'costed', 'nobody picked the cheese')
  assert.equal(soldState(sold({ picked: ['o-well'] }), c).state, 'costed', 'well done is no addition: no rule needed')
  const withCheese = soldState(sold({ picked: ['o-cheese'] }), c)
  assert.equal(withCheese.state, 'uncosted')
  assert.match(withCheese.fixes[0].text, /^Cheese \(Extras\) adds something, but what isn't said yet\./)
  // An online order's picks by their words.
  assert.equal(soldState(sold({ channel: 'online', picked_labels: [{ group: 'Extras', label: 'Cheese' }] }), c).state, 'uncosted')
  assert.equal(soldState(sold({ channel: 'online', picked_labels: [] }), c).state, 'costed')
  assert.deepEqual([...pickedOf({ picked_labels: [{ group: 'Extras', label: 'Cheese' }] }, c.dishes.get('d-cheesy'))], ['o-cheese'])
  assert.equal(pickedOf({ channel: 'imported' }, c.dishes.get('d-cheesy')), null, 'another till: not known')
  assert.equal(pickedOf({ picked_labels: [{ group: 'Extras', label: 'Smoked cheese' }] }, c.dishes.get('d-cheesy')), null, 'words that match nothing now: not known, so what is offered counts')
  // Sales of the same dish with different picks are judged apart.
  const cov = salesCoverage([sold({ picked: [] }), sold({ picked: ['o-cheese'], sales_pence: 500 })], () => c)
  assert.equal(cov.costed_pence, 1000)
  assert.equal(cov.uncosted_pence, 500)
})

test('a line whose deliveries were booked in an old unit says so, on last and average paid', () => {
  const c = ctx({ basis: 'last', receipts: {}, old_units: new Map([['cheddar', ['each']]]) })
  const got = itemCost(items.cheddar, V, c, 'last')
  assert.equal(got.per_base, null)
  assert.equal(got.problem, 'old_unit')
  assert.deepEqual(got.old_units, ['each'])
  assert.equal(itemCost(items.cheddar, V, { ...c, old_units: new Map() }, 'last').problem, 'no_receipts', 'none at all: as before')
  const r = { id: 'x', name: 'Cheese toastie', kind: 'dish', portions: 1, status: 'live', lines: [{ id: 'x0', sort_order: 0, item_id: 'cheddar', qty: 30, unit: 'g' }] }
  const cost = recipeCost(r, c)
  const gap = cost.gaps.find(g => g.reason === 'old_unit')
  assert.ok(gap, JSON.stringify(cost.gaps))
  assert.match(gap.fix, /booked in each, before it was counted in g/)
})

test('the units recipes use with no size, each item and unit once with its recipes', () => {
  const its = { garlic: { id: 'garlic', name: 'Garlic', base_unit: 'g', units: [] }, oil: { id: 'oil', name: 'Oil', base_unit: 'ml', units: [{ name: 'splash', base_qty: 5 }] } }
  const rs = new Map([
    ['a', { id: 'a', name: 'Stir fry', is_active: true, lines: [{ item_id: 'garlic', qty: 2, unit: 'clove' }, { item_id: 'oil', qty: 1, unit: 'splash' }] }],
    ['b', { id: 'b', name: 'Garlic bread', is_active: true, lines: [{ item_id: 'garlic', qty: 4, unit: 'Clove' }, { item_id: 'garlic', qty: 10, unit: 'g' }] }],
    ['c', { id: 'c', name: 'Old', is_active: false, lines: [{ item_id: 'garlic', qty: 1, unit: 'bulb' }] }],
  ])
  assert.deepEqual(missingSizes(rs, its), [{ item_id: 'garlic', item: 'Garlic', base_unit: 'g', unit: 'clove', recipes: ['Stir fry', 'Garlic bread'], lines: 2 }])
})
