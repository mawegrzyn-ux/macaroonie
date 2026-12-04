// The website's inline menu block prices (shared/menuBlock.js), used by
// menu_inline.eta and the page builder's MenuInlineCanvas.
// Run: node --test shared/test/menuBlock.test.mjs

import test from 'node:test'
import assert from 'node:assert/strict'
import { menuItemPrices, menuCurrency } from '../menuBlock.js'

const menu = { hide_unpriced_variants: false, hide_zero_priced_variants: false, sections: [] }

test('a plain dish shows its price in the venue currency', () => {
  assert.equal(menuItemPrices({ price_pence: 1250 }, menu).price, '£12.50')
  assert.equal(menuItemPrices({ price_pence: 1250 }, menu, { currency: 'EUR' }).price, '€12.50')
})

test('a dish priced by size shows "from" its cheapest option, and each option its price', () => {
  const item = { price_pence: null, variants: [{ label: 'Small', price_pence: 900 }, { label: 'Large', price_pence: 1300 }] }
  const r = menuItemPrices(item, menu, { currency: 'EUR' })
  assert.equal(r.price, 'from €9.00')
  assert.deepEqual(r.groups, [{ name: '', options: [{ label: 'Small', price: '€9.00' }, { label: 'Large', price: '€13.00' }] }])
})

test('included options show no price, extras show a plus', () => {
  const item = {
    price_pence: 1100,
    variant_groups: [
      { group_id: 'g1', name: 'Sauce', price_mode: 'base', min_select: 1, max_select: 1,
        options: [{ option_id: 'a', label: 'Mild', price_pence: 0 }, { option_id: 'b', label: 'Hot', price_pence: null }] },
      { group_id: 'g2', name: 'Extras', price_mode: 'extra', min_select: 0, max_select: 3,
        options: [{ option_id: 'c', label: 'Egg', price_pence: 100 }, { option_id: 'd', label: 'Lime', price_pence: 0 }] },
    ],
  }
  const r = menuItemPrices(item, menu)
  assert.equal(r.price, '£11.00', 'options at 0 keep the dish price, no "from"')
  assert.deepEqual(r.groups[0], { name: 'Sauce', options: [{ label: 'Mild', price: '' }, { label: 'Hot', price: '' }] })
  assert.deepEqual(r.groups[1], { name: 'Extras', options: [{ label: 'Egg', price: '+£1.00' }, { label: 'Lime', price: '' }] })
})

test("the menu's hide unpriced setting leaves those options out", () => {
  const item = { price_pence: 800, variants: [{ label: 'Plain', price_pence: 0 }, { label: 'Deluxe', price_pence: 1000 }] }
  const r = menuItemPrices(item, { ...menu, hide_unpriced_variants: true })
  assert.deepEqual(r.groups[0].options.map(o => o.label), ['Deluxe'])
})

test('hidden prices keep the labels', () => {
  const item = { price_pence: null, variants: [{ label: 'Small', price_pence: 900 }] }
  const r = menuItemPrices(item, menu, { hidePrices: true })
  assert.equal(r.price, '')
  assert.deepEqual(r.groups[0].options, [{ label: 'Small', price: '' }])
})

test('the currency comes from the menu\'s venue, the page venue, the first venue, then GBP', () => {
  const venues = [{ id: 'v1', currency: 'GBP' }, { id: 'v2', currency: 'EUR' }]
  assert.equal(menuCurrency({ venue_id: 'v2' }, null, venues), 'EUR')
  assert.equal(menuCurrency({ venue_id: null }, { currency: 'USD' }, venues), 'USD')
  assert.equal(menuCurrency({}, null, venues), 'GBP')
  assert.equal(menuCurrency({ venue_id: 'v2' }, { currency: 'USD' }, venues), 'EUR', 'the menu\'s own location first')
  assert.equal(menuCurrency(null, null, null), 'GBP')
})
