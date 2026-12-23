// Whether a sold dish is food, a drink or retail goods (shared/drinks.js,
// inventory.drink-cost): by its menu section, the group's tick first; and how
// an item's usage is shared between them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { looksLikeDrinks, drinkSections, isDrinkSection, saleKind, kindShares, addKinds } from '../drinks.js'
import { itemVariance, periodVariance, isFoodSale } from '../variance.js'

test('a section\'s name says it holds drinks, else its menu\'s; a name with food in it is food', () => {
  for (const t of ['Drinks', 'Hot drinks', 'Wine', 'Draught beer', 'Cocktails', 'Coffee & tea', 'Milkshakes', 'Softs', 'SPIRITS']) assert.equal(looksLikeDrinks(t), true, t)
  for (const t of ['Mains', 'Food and drink', 'Beer snacks', 'Afternoon tea', 'Steak', 'Ginger chicken', 'Meal deals with a drink', '', null]) assert.equal(looksLikeDrinks(t), false, String(t))
  assert.equal(looksLikeDrinks('Reds', 'Wine list'), true)
  assert.equal(looksLikeDrinks('Bar snacks', 'Drinks menu'), true, 'no drink word of its own: the menu says it (the group unticks it)')
  assert.equal(looksLikeDrinks('Beer snacks', 'Drinks menu'), false, 'the section says food')
})

test('the group\'s tick beats the name, both ways', () => {
  const ticks = [{ section_id: 's1', drink: true }, { section_id: 's2', drink: false }, { section_id: 's3' }]
  assert.equal(drinkSections(ticks).size, 2)
  assert.equal(isDrinkSection({ id: 's1', title: 'Specials' }, ticks), true)
  assert.equal(isDrinkSection({ id: 's2', title: 'Wine' }, ticks), false)
  assert.equal(isDrinkSection({ id: 's3', title: 'Wine' }, ticks), true)
  assert.equal(isDrinkSection({}, null), false)
})

test('a sold row\'s kind: goods and services never food; a line with no dish is food', () => {
  assert.equal(saleKind({ item_type: 'food', drink: false }), 'food')
  assert.equal(saleKind({ item_type: 'food', drink: true }), 'drink')
  assert.equal(saleKind({ item_type: 'goods', drink: true }), 'goods')
  assert.equal(saleKind({ item_type: 'service' }), null)
  assert.equal(saleKind({ item_type: null, left_out: 'open' }), 'food')
  assert.equal(isFoodSale({ item_type: 'food', drink: true }), true, 'the band is over food and drink')
})

test('an item\'s usage is shared by what used it, else by what usually does, else food', () => {
  assert.deepEqual(kindShares({ food: 300, drink: 100 }), { food: 0.75, drink: 0.25, goods: 0 })
  assert.deepEqual(kindShares({ food: 0, drink: 0 }, { goods: 5 }), { food: 0, drink: 0, goods: 1 })
  assert.deepEqual(kindShares(null, null), { food: 1, drink: 0, goods: 0 })
  assert.deepEqual(kindShares({ drink: -4 }), { food: 0, drink: 1, goods: 0 }, 'drinks taken back are drinks')
  assert.deepEqual(addKinds({ food: 0, drink: 0, goods: 0 }, 50, { food: 75, drink: 25 }), { food: 37.5, drink: 12.5, goods: 0 }, 'part of a day')
  assert.deepEqual(addKinds({ food: 0, drink: 0, goods: 0 }, -40, { food: 40, drink: -80 }), { food: 40, drink: -80, goods: 0 }, 'each with its sign')
  assert.deepEqual(addKinds({}, 5, null), { food: 5, drink: 0, goods: 0 })
})

test('a period: food and drink costs over their own sales, a shared item split, goods in neither', () => {
  const T = h => new Date(Date.UTC(2026, 11, 1) + h * 3600000).toISOString()
  const item = (name, price, used, closing, kinds) => ({ item_id: name, name, base_unit: 'g', ...itemVariance({
    moves: [{ kind: 'count', at: T(0), qty_base: 1000 }, { kind: 'usage', at: T(5), qty_base: -used, kinds }, { kind: 'count', at: T(9), qty_base: closing }], from: T(0), to: T(9), price,
  }) })
  const rows = [item('Beef', 0.01, 500, 450, { food: 500 }), item('Lemon', 0.002, 100, 880, { food: 25, drink: 75 }), item('Gin', 0.02, 300, 700, { drink: 300 }), item('Candle', 1, 4, 994, { goods: 4 })]
  const v = periodVariance({ items: rows, net_food_pence: 2000, net_drink_pence: 1000 })
  assert.equal(v.food_cost.actual_value, Math.round((5.5 + 0.24 * 0.25) * 100) / 100)
  assert.equal(v.drink_cost.actual_value, Math.round((6 + 0.24 * 0.75) * 100) / 100)
  assert.equal(v.drink_cost.net_drink_pence, 1000)
  assert.equal(v.band.unexplained_pct, Math.round((0.5 + 0.04 + 2) / 30 * 10000) / 100, 'the band is every item over food and drink sales')
  // Not counted since: only the side that used it isn't known.
  const gin = { ...rows[2], actual: null, actual_value: null }
  const w = periodVariance({ items: [rows[0], gin], net_food_pence: 2000, net_drink_pence: 1000 })
  assert.equal(w.food_cost.complete, true)
  assert.equal(w.drink_cost.complete, false)
  assert.equal(periodVariance({ items: [rows[0]], net_food_pence: 2000 }).drink_cost, null, 'no drinks at all')
})

test('drinks taken back late come off drinks, never off food', () => {
  const T = h => new Date(Date.UTC(2026, 11, 1) + h * 3600000).toISOString()
  const item = (name, price, late, lateKinds) => ({ item_id: name, name, base_unit: 'g', ...itemVariance({ moves: [{ kind: 'count', at: T(0), qty_base: 1000 }], from: T(0), price, late, lateKinds }) })
  const v = periodVariance({ items: [item('Gin', 0.02, -200, { drink: -200 }), item('Lemon', 0.002, -40, { food: 40, drink: -80 })], net_food_pence: 2000, net_drink_pence: -4000 })
  assert.equal(v.food_cost.theoretical_value, 0.08)
  assert.equal(v.drink_cost.theoretical_value, -4.16)
})
