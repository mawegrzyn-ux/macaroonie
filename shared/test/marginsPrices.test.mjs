// Inventory wave 5, margins and prices (23 Dec 2026, migration 402): the
// sources price alerts follow on each basis (inventory.alerts-basis-decision),
// a dish back under its target (inventory.cost-alerts-more), a dish's own cost
// target (inventory.margins-charges-targets) and a rule that adds more than
// one thing (inventory.option-rules-more).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { priceFalls, priceCrossings, creepFollows, alertSummary, ALERT_BASIS_KEYS } from '../priceCreep.js'
import { menuMargins, dishMap, dishCost, thresholdsFor, ruleText, ruleProblem, ruleThings, soldMargins } from '../costing.js'

const close = (a, b, msg) => assert.ok(a != null && Math.abs(a - b) < 1e-6, (msg || '') + ': ' + a + ' is not ' + b)
const V = 'v1'
const item = (id, name, base_unit = 'g') => ({ id, name, base_unit, yield_pct: 100, units: [] })
const items = new Map([['chicken', item('chicken', 'Chicken thighs')], ['bacon', item('bacon', 'Bacon')], ['cheese', item('cheese', 'Cheddar')]])
const quote = (id, itemId, price) => ({
  id, item_id: itemId, supplier_name: 'Brakes', pack_name: 'Bag', pack_count: 1, pack_qty: 1000, pack_unit: 'g', pack_base_qty: 1000,
  price, venue_prices: {}, is_active: true,
})
const quotesAt = chicken => new Map([['chicken', [quote('q-chicken', 'chicken', chicken)]], ['bacon', [quote('q-bacon', 'bacon', 10)]], ['cheese', [quote('q-cheese', 'cheese', 8)]]])
const recipe = (id, name, lines) => ({ id, name, kind: 'dish', portions: 1, status: 'live', variant_of: null, lines: lines.map((l, i) => ({ id: id + '-' + i, sort_order: i, yield_pct: null, ...l })) })
const recipes = new Map([['platter', recipe('platter', 'Chicken platter', [{ item_id: 'chicken', qty: 500, unit: 'g' }])]])
const links = [{ id: 'l1', dish_id: 'd-platter', recipe_id: 'platter', portions: 1, venue_id: null, revenue_stream_id: null, order_type_id: null }]
const options = new Map([['o-loaded', { id: 'o-loaded', label: 'Loaded', group_id: 'g', group_name: 'Extras', variation_type: 'addition', price_mode: 'extra', price_pence: 200 }]])
const loaded = {
  id: 'r-loaded', option_id: 'o-loaded', dish_id: null, option_label: null, action: 'add', item_id: 'bacon', sub_recipe_id: null, swap_item_id: null,
  qty: 30, unit: 'g', factor: null, recipe_id: null, also: [{ item_id: 'cheese', sub_recipe_id: null, qty: 20, unit: 'g' }],
}
const menu = {
  id: 'm1', name: 'Mains', item_type: null, tax: { rate: 'standard', rules: [] },
  sections: [{ id: 's1', title: 'Mains', tax: null, items: [{
    id: 'd-platter', name: 'Chicken platter', price_pence: 1200, kind: null, tax: null, variants: [],
    variant_groups: [{ group_id: 'g', name: 'Extras', price_mode: 'extra', min_select: 0, max_select: 1, options: [{ option_id: 'o-loaded', label: 'Loaded', price_pence: 200 }] }],
  }] }],
}
const rates = [{ id: 'standard', name: 'Standard', rate: 20, values: {}, is_default: true, is_active: true }]
const ctx = (chicken, extra = {}) => ({
  items, quotes: quotesAt(chicken), preferred: new Map(), receipts: {}, recipes, venueId: V, basis: 'standard', links,
  rules: [loaded], options, names: {}, dishes: dishMap([menu]), goods: new Map(), _memo: new Map(), ...extra,
})
const rows = (chicken, settings = { target_pct: 30, limit_pct: 35, sections: [] }) => menuMargins(menu, { venue_id: V, order_type_id: null }, ctx(chicken), { rates, settings, withOptions: false })
  .map(r => ({ ...r, menu_id: menu.id, menu: menu.name, order_type_id: null, order_type: null }))

test('creepFollows: list prices move the standard basis, what was paid the paid ones, a recipe every basis', () => {
  assert.deepEqual(ALERT_BASIS_KEYS, ['standard', 'last', 'average'])
  for (const s of ['manual', 'import', 'price_update', 'invoice', 'usual_supplier', 'price_off']) {
    assert.equal(creepFollows(s, 'standard'), true, s + ' on list prices')
    assert.equal(creepFollows(s, 'average'), false, s + ' moves no price paid')
  }
  for (const s of ['delivery', 'credit_note']) {
    assert.equal(creepFollows(s, 'standard'), false, s + ' moves no list price')
    assert.equal(creepFollows(s, 'last'), true)
    assert.equal(creepFollows(s, 'average'), true)
  }
  for (const b of ALERT_BASIS_KEYS) assert.equal(creepFollows('recipe', b), true)
})

test('priceFalls: a dish over its limit back on target is an alert going down; a rise is not a fall', () => {
  // £9 a kg: the platter costs £4.50 of £10 net (45%, over the limit); £6 a kg: £3.00 (30%, on target).
  const [dear, cheap] = [rows(9), rows(6)]
  assert.equal(dear[0].band, 'over')
  assert.equal(cheap[0].band, 'good')
  const down = priceFalls(dear, cheap)
  assert.equal(down.length, 1)
  assert.equal(down[0].direction, 'down')
  assert.equal(down[0].old_band, 'over')
  assert.equal(down[0].new_band, 'good')
  assert.equal(down[0].threshold_pct, 35, 'the line it fell back under: the limit')
  close(down[0].new_cost_pct, 30)
  assert.deepEqual(priceFalls(cheap, dear), [], 'a rise')
  assert.equal(priceCrossings(cheap, dear).length, 1, 'which is a crossing')
  // Over the limit to over target only (watch): still a fall, under the limit.
  const watch = priceFalls(dear, rows(6.6))
  assert.equal(watch[0].new_band, 'watch')
})

test('alertSummary: what crossed in the words, dishes back under counted apart', () => {
  const up = { dish_id: 'a', venue_id: V, day: '2026-12-20', threshold_pct: 35, new_band: 'over', causes: [] }
  const down = { dish_id: 'b', venue_id: V, day: '2026-12-21', threshold_pct: 35, new_band: 'good', direction: 'down', causes: [] }
  const s = alertSummary([up, down])
  assert.equal(s.count, 1)
  assert.equal(s.back_under, 1)
  assert.equal(s.words, '1 dish crossed 35% since 20 Dec; 1 dish back under')
  assert.equal(alertSummary([down]).words, '1 dish back under')
})

test('thresholdsFor: a dish\'s own target beats its section\'s, which beats the group\'s', () => {
  const settings = { target_pct: 30, limit_pct: 35, sections: [{ section_id: 's1', target_pct: 25, limit_pct: 28 }], dishes: [{ dish_id: 'd-platter', target_pct: 40, limit_pct: 45 }] }
  assert.deepEqual(thresholdsFor(settings, 's1', 'd-platter'), { target_pct: 40, limit_pct: 45, from: 'dish' })
  assert.deepEqual(thresholdsFor(settings, 's1', 'other'), { target_pct: 25, limit_pct: 28, from: 'section' })
  assert.deepEqual(thresholdsFor(settings, 's2'), { target_pct: 30, limit_pct: 35, from: 'group' })
  // On Menu margins: the platter at 45% is over the group's limit, at its own limit.
  assert.equal(rows(9, settings)[0].band, 'watch')
  assert.equal(rows(9, settings)[0].thresholds.from, 'dish')
  // And on what sold.
  const sold = soldMargins([{ dish_id: 'd-platter', name: 'Chicken platter', section_id: 's1', section: 'Mains', qty: 1, sales_pence: 1200, net_pence: 1000, cost: 4.5, uncosted_qty: 0, typical_qty: 0 }], settings)
  assert.equal(sold.dishes[0].band, 'watch')
})

test('a rule that adds more than one thing: each line costed, named and checked', () => {
  const c = dishCost('d-platter', { options: [{ option_id: 'o-loaded' }] }, { venue_id: V }, ctx(6))
  // £3.00 platter + 30 g bacon at £10 a kg (£0.30) + 20 g cheddar at £8 a kg (£0.16).
  close(c.cost, 3.46, 'the platter, loaded')
  assert.equal(ruleText(loaded, { items, recipes }), 'Adds 30 g Bacon, 20 g Cheddar')
  assert.deepEqual(ruleThings(loaded).map(t => t.item_id), ['bacon', 'cheese'])
  assert.equal(ruleProblem(loaded), null)
  assert.equal(ruleProblem({ ...loaded, also: [{ item_id: 'cheese', qty: 0, unit: 'g' }] }), 'Say how much each line adds and in what unit')
  assert.equal(ruleProblem({ ...loaded, also: [{ item_id: null, sub_recipe_id: null, qty: 1, unit: 'g' }] }), 'Pick the item or prep recipe each line adds')
  assert.equal(ruleProblem({ ...loaded, action: 'remove', also: [{ item_id: 'cheese', qty: 1, unit: 'g' }] }), 'Only a rule that adds puts in more than one thing')
})
