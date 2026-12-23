// Items and prices, Order lists and Suppliers, redrawn (Counter step 13): how a
// pack and a price are said, which of an item's prices is ordered and which is
// the cheapest, when a supplier delivers and by when to order
// (admin/src/components/purchasing/itemWords.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as w from '../../admin/src/components/purchasing/itemWords.js'

const quote = (id, supplier, price, base, more = {}) => ({
  id, supplier_id: supplier, supplier_name: supplier, price, pack_base_qty: base, pack_name: 'Case', pack_count: 1, pack_qty: base, pack_unit: 'g',
  is_active: true, supplier_active: true, vat_rate: 0, venue_prices: {}, ...more,
})
const item = (name, quotes, more = {}) => ({ id: name, name, base_unit: 'g', storage: 'ambient', is_active: true, quotes, preferred: { default: null, venues: {} }, list_count: 0, ...more })

test('a pack is its name and its size, and one of something is only its name', () => {
  assert.equal(w.packWords({ pack_name: 'case', pack_count: 6, pack_qty: 2, pack_unit: 'kg' }), 'Case, 6 × 2 kg')
  assert.equal(w.packWords({ pack_name: 'Bunch', pack_count: 1, pack_qty: 1, pack_unit: 'each' }), 'Bunch')
  assert.equal(w.packWords({ pack_name: 'Box', pack_size: '48 each' }), 'Box, 48 each', 'a price as an order or a list has it')
  assert.equal(w.packWords(null), '')
})

test('a price is said by the kg, the litre or the piece, whatever the pack', () => {
  assert.equal(w.perWords(29.5, 5000, 'g'), '£5.90 per kg')
  assert.equal(w.perWords(15.9, 4800, 'ml'), '£3.31 per litre')
  assert.equal(w.perWords(5.6, 30, 'each'), '£0.187 each', 'three places under a pound')
  assert.equal(w.perWords(null, 5000, 'g'), '')
})

test('a new price says how far it is from the old one', () => {
  assert.equal(w.priceMove(20, 21), '5% more than now.')
  assert.equal(w.priceMove(20, 15), '25% less than now.')
  assert.equal(w.priceMove(20, 20.1), 'Under 1% more than now.')
  assert.equal(w.priceMove(20, 20), 'The same as now.')
  assert.equal(w.priceMove(0, 20), '', 'nothing to compare with')
})

test('the price ordered first comes first, then the others from the cheapest, then the ones switched off', () => {
  const a = quote('a', 'Greens', 7, 1000), b = quote('b', 'Thames', 6, 1000), c = quote('c', 'Hill', 5, 1000, { is_active: false }), d = quote('d', 'Off', 1, 1000, { supplier_active: false }), e = quote('e', 'Dear', 9, 1000)
  const s = w.sellers(item('Coriander', [a, b, c, d, e]))
  assert.deepEqual(s.rows.map(q => q.id), ['b', 'a', 'e', 'c', 'd'])
  assert.equal(s.how, 'cheapest'); assert.equal(s.cheapest.id, 'b'); assert.equal(s.cheaper, null)
  assert.equal(w.orderedWords(s, 'g'), 'You order the cheapest, by the kg. Pick another if you would rather.')
  assert.equal(w.orderedWords(s, 'g', false), 'You order the cheapest, by the kg.', 'nothing to pick for someone who only looks')
})

test('a choice that costs more says who is cheaper, and one as cheap as any does not', () => {
  const a = quote('a', 'Greens', 7, 1000), b = quote('b', 'Thames', 3, 500)
  const s = w.sellers(item('Coriander', [a, b], { preferred: { default: 'a', venues: {} } }))
  assert.equal(s.pick.id, 'a'); assert.equal(s.cheaper.id, 'b'); assert.equal(s.cheapest.id, 'b')
  assert.equal(w.orderedWords(s, 'g'), 'Greens is your choice for every venue. Thames is cheaper.')
  const same = w.sellers(item('Coriander', [a, quote('b', 'Thames', 3.5, 500)], { preferred: { default: 'b', venues: {} } }))
  assert.equal(same.cheaper, null); assert.equal(same.cheapest.id, 'b', 'two at one price: the one ordered is the cheapest too')
  assert.equal(w.orderedWords(same, 'g'), 'Thames is your choice for every venue. It is the cheapest too.')
  assert.equal(w.sellers(item('Salt', [a])).cheapest, null, 'one price is not the cheapest of anything')
  assert.equal(w.orderedWords(w.sellers(item('Salt', [a])), 'g'), '')
  assert.equal(w.orderedWords(w.sellers(item('Salt', [a], { preferred: { default: 'a', venues: {} } })), 'g'), 'Greens stays your choice when somebody else sells it too.')
})

test('the page says how many items, what has no price and what is cheaper elsewhere', () => {
  const priced = item('Rice', [quote('a', 'Thames', 5, 1000)])
  const dear = item('Coriander', [quote('b', 'Greens', 7, 1000), quote('c', 'Thames', 6, 1000)], { preferred: { default: 'b', venues: {} } })
  const bare = item('Salt', []), off = item('Old', [], { is_active: false })
  assert.equal(w.itemsSays(undefined), '')
  assert.equal(w.itemsSays([]), 'What you buy, who sells it and what each one charges.')
  assert.equal(w.itemsSays([priced, off]), '1 item from 1 supplier. Every one has a price.')
  assert.equal(w.itemsSays([priced, bare, dear]), '3 items from 2 suppliers. 1 has no price yet, so it can\'t be ordered. 1 is cheaper from another supplier.')
  assert.equal(w.itemsSays([bare]), '1 item. None of them has a price yet, so nothing can be ordered.')
  assert.equal(w.itemsSays([off]), 'Every item is switched off.')
  assert.deepEqual(w.whichChoices([priced, bare, dear, off], 'active').map(o => o.label), ['In use (3)', 'No price yet (1)', 'Cheaper elsewhere (1)', 'Switched off (1)', 'All items (4)'])
  assert.deepEqual(w.whichChoices([priced], 'active').map(o => o.value), ['active'], 'a list with nothing on it is not offered')
  assert.deepEqual(w.whichChoices([priced], 'off').map(o => o.value), ['active', 'off'], 'but the one that is open stays')
})

test('an item\'s small line', () => {
  assert.equal(w.itemLine(item('Coriander', [], { category_name: 'Vegetables', storage: 'chilled', list_count: 2, code: 'V1' })), 'Vegetables, chilled, code V1, on 2 order lists')
  assert.equal(w.itemSubtitle(item('Oil', [], { base_unit: 'ml' })), 'No category. Counted by volume.')
  assert.equal(w.quoteRules({ vat_rate: 20, min_qty: 4, order_multiple: 0.5 }), 'At least 4. In steps of 0.5. VAT 20%.')
  assert.equal(w.quoteRules({ vat_rate: 0 }), 'No VAT.')
  assert.equal(w.historyWho({ venue_name: null, source: 'invoice' }), 'Every venue, from an invoice')
  assert.equal(w.historyWho({ venue_name: 'Ware', source: 'manual' }), 'Ware')
})

test('an import says only what it brings in', () => {
  assert.deepEqual(w.importLines({ items_created: 0, items_matched: 2, quotes_created: 1, quotes_updated: 3, prices_changed: 1, order_lines_converted: 2, suppliers_created: 0, categories_created: 2 }),
    ['2 items you have already', '1 new price', '3 prices you have already, 1 of them at a new amount', 'A new pack for 2 items on open orders, which keep the amount ordered', '2 new categories'])
  assert.deepEqual(w.importLines({ items_created: 0, items_matched: 0, quotes_created: 0, quotes_updated: 0, prices_changed: 0 }), [])
})

test('delivery days are said as people say them, Monday first', () => {
  assert.equal(w.daysWords([1, 2, 3, 4, 5]), 'Monday to Friday')
  assert.equal(w.daysWords([2, 4, 5, 6]), 'Tuesday and Thursday to Saturday')
  assert.equal(w.daysWords([0, 1]), 'Monday and Sunday')
  assert.equal(w.daysWords([1, 2]), 'Monday and Tuesday')
  assert.equal(w.daysWords([]), 'any day')
  assert.equal(w.daysWords(null), 'any day')
  assert.equal(w.daysWords([0, 1, 2, 3, 4, 5, 6]), 'every day')
})

test('a supplier says when it delivers and by when to order', () => {
  assert.equal(w.deliverySays({ delivery_days: [1, 2, 3, 4, 5], cutoff_time: '14:00:00', lead_days: 1 }), 'Delivers Monday to Friday. Order by 14:00 the day before.')
  assert.equal(w.deliverySays({ delivery_days: [2, 5], cutoff_time: '17:00', lead_days: 2 }), 'Delivers Tuesday and Friday. Order by 17:00, 2 days before.')
  assert.equal(w.deliverySays({ delivery_days: [], cutoff_time: null, lead_days: 0 }), 'Delivers any day. Order the same day.')
  assert.equal(w.deliveryExample({ delivery_days: [2, 5], cutoff_time: '17:00', lead_days: 2 }), 'For Tuesday, order by 17:00 on Sunday.')
  assert.equal(w.deliveryExample({ delivery_days: [2], cutoff_time: null, lead_days: 0 }), '', 'the same day needs no example')
  assert.equal(w.deliveryExample({ delivery_days: [2], cutoff_time: null, lead_days: 9 }), '')
})

test('Suppliers says who orders can\'t reach', () => {
  const s = (name, more = {}) => ({ name, is_active: true, send_method: 'print', quote_count: 3, ...more })
  assert.equal(w.suppliersSays([s('Greens'), s('Fish', { send_method: 'email', email: null })]), '2 suppliers. Fish gets its orders by email and has no address.')
  assert.equal(w.suppliersSays([s('Greens'), s('New', { quote_count: 0 })]), '2 suppliers. New has no items yet.')
  assert.equal(w.suppliersSays([s('Greens'), s('Old', { is_active: false, send_method: 'email' })]), '1 supplier. Orders can reach every one.')
  assert.equal(w.suppliersSays([]), 'Who you buy from, when they deliver and by when to order.')
  assert.equal(w.supplierLine(s('Greens', { send_method: 'email', email: 'a@b.test', min_order: 40, quote_count: 1 })), 'Orders are emailed to a@b.test. 1 item, minimum order £40.00.')
})

test('a venue says what is its own with a supplier', () => {
  const s = { delivery_days: [1, 2, 3, 4, 5], cutoff_time: '14:00', lead_days: 1 }
  assert.equal(w.venueSays(undefined, s), 'Everything as the supplier has it.')
  assert.equal(w.venueSays({ account_ref: 'A1', delivery_days: null, cutoff_time: null, lead_days: null }, s), 'Account A1.')
  assert.equal(w.venueSays({ delivery_days: null, cutoff_time: '10:00:00', lead_days: null, slot_from: '07:00:00', slot_to: '10:00:00' }, s),
    'Delivers Monday to Friday. Order by 10:00 the day before. Drivers come 07:00 to 10:00.')
})

test('Order lists says which list nobody can use yet', () => {
  const l = (name, more = {}) => ({ name, is_active: true, venue_ids: ['v'], item_count: 4, ...more })
  assert.equal(w.listsSays([]), 'What your venues order from: the items, and the usual amount of each.')
  assert.equal(w.listsSays([l('Daily'), l('Dry')]), '2 lists. Every one has items and a venue.')
  assert.equal(w.listsSays([l('Daily'), l('Dry', { venue_ids: [] })]), '2 lists. Dry has no venue yet, so nobody can order from it.')
  assert.equal(w.listsSays([l('Daily', { item_count: 0 }), l('Old', { is_active: false })]), '1 list in use. Daily has nothing on it yet.')
  assert.equal(w.listLine(l('Daily'), ['Ealing', 'Soho']), '4 items, for Ealing and Soho')
  assert.equal(w.listLine(l('Daily', { item_count: 1 }), []), '1 item, no venue yet')
})
