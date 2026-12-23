// The office's Order flows, redrawn (Counter step 11): each flow as one
// sentence, where it runs, and the designer's steps in words
// (components/pos/orderFlowWords.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as words from '../../admin/src/components/pos/orderFlowWords.js'
import { newOrderFlow, normaliseOrderFlow } from '../../shared/pos/orderFlows.js'

const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0')
const [COKE, FANTA, BURGER, MILK, SODA] = [1, 2, 3, 4, 5].map(id), [DRINKS] = [20].map(id), [DEL, EAT] = [30, 31].map(id), [BAG] = [40].map(id), [WARE] = [50].map(id), [FRONT] = [60].map(id)
const catalog = {
  menus: [{ id: id(90), sections: [{ id: DRINKS, title: 'Drinks', items: [{ id: COKE, name: 'Coke', price_pence: 200, needs_choices: true }, { id: FANTA, name: 'Fanta' }, { id: MILK, name: 'Milk' }, { id: SODA, name: 'Soda' }] }, { id: id(21), title: 'Food', items: [{ id: BURGER, name: 'Burger' }] }] }],
  order_types: [{ id: DEL, name: 'Delivery' }, { id: EAT, name: 'Eat in' }], charges: [{ id: BAG, name: 'Bag charge' }],
  venues: [{ id: WARE, name: 'Ware' }], tills: [{ id: FRONT, name: 'Front till', venue_id: WARE }], kiosks: [], channels: [{ name: 'Bar  Area', venues: [{ id: WARE }] }],
}
const names = words.namesOf(catalog)
const flow = (kind, more = {}) => {
  const f = newOrderFlow(id(99), kind, 'A flow')
  return normaliseOrderFlow({ ...f, ...more, match: { ...f.match, ...more.match }, ask: kind === 'ask' ? { ...f.ask, title: 'Add a drink?', item_ids: [COKE], ...more.ask } : null })
}
const say = f => words.flowSentence(f, names)

test('a question in a sentence', () => {
  assert.equal(say(flow('ask', { match: { item_ids: [BURGER] }, ask: { item_ids: [COKE, FANTA], skip_if_has: false } })), 'When Burger is added, ask "Add a drink?" and offer Coke or Fanta.')
  assert.equal(say(flow('ask', { match: { section_ids: [DRINKS], type_ids: [EAT], stream_names: ['Bar'] }, ask: { skip_if_has: true } })),
    'When a dish from Drinks is added to an Eat in order in Bar, ask "Add a drink?" and offer Coke, unless the order has it already.')
  assert.equal(say(flow('ask', { trigger: 'checkout', ask: { skip_if_has: true, item_ids: [COKE, FANTA] } })), 'At checkout, ask "Add a drink?" and offer Coke or Fanta, unless the order has one of those already.')
  assert.equal(say(flow('ask', { trigger: 'checkout', match: { type_ids: [DEL] }, ask: { skip_if_has: false } })), 'At checkout on Delivery orders, ask "Add a drink?" and offer Coke.')
  assert.equal(say(flow('ask', { trigger: 'checkout', match: { item_ids: [BURGER], type_ids: [DEL] }, ask: { skip_if_has: false } })), 'At checkout, when a Delivery order has Burger, ask "Add a drink?" and offer Coke.')
  assert.equal(say(flow('ask', { ask: { title: '', item_ids: [], skip_if_has: false } })), 'When any dish is added, ask a question not written yet and offer dishes not picked yet.')
  assert.match(say(flow('ask', { ask: { item_ids: [COKE, FANTA, BURGER, MILK, SODA], skip_if_has: false } })), /and offer 5 dishes\.$/)
})

test('something added in a sentence', () => {
  const bag = { kind: 'charge', charge_id: BAG, removable: false }
  assert.equal(say(flow('add', { match: { type_ids: [DEL] }, adds: [bag, { kind: 'dish', item_id: COKE, qty: 2, removable: true }] })), 'On Delivery orders, add Bag charge and 2 x Coke.')
  assert.equal(say(flow('add', { adds: [bag] })), 'On every order, add Bag charge.')
  assert.equal(say(flow('add', { match: { stream_names: ['Bar'] }, adds: [bag] })), 'On orders in Bar, add Bag charge.')
  assert.equal(say(flow('add', { match: { item_ids: [BURGER], not_section_ids: [DRINKS] }, adds: [bag] })), 'When an order has Burger, add Bag charge, unless the order has a dish from Drinks.')
  assert.equal(say(flow('add')), 'On every order, add something not picked yet.')
  assert.deepEqual(words.thenLines(flow('add', { adds: [bag] }), names), ['Add Bag charge.', 'Only a manager can take off Bag charge.'])
})

test('where a flow runs', () => {
  const where = more => words.whereWords(flow('ask', more), names)
  assert.equal(where({ apps: ['till'] }), 'On every till at every venue.')
  assert.equal(where({ apps: ['till', 'kiosk', 'online'], till_ids: [FRONT], venue_ids: [WARE] }), 'On Front till, every kiosk and online orders at Ware.')
  assert.equal(where({ apps: [] }), 'Nowhere yet: pick tills, kiosks or online ordering.')
  assert.equal(where({ apps: ['till'], till_ids: [], venue_ids: [] }), 'On no till yet at no venue yet.')
})

test('the If step says each thing an order needs, and nothing for every order', () => {
  assert.deepEqual(words.ifLines(flow('add'), names), [])
  assert.deepEqual(words.ifLines(flow('ask', { match: { type_ids: [EAT, DEL], item_ids: [BURGER], stream_names: ['Bar'], not_item_ids: [COKE] }, ask: { skip_if_has: true } }), names), [
    'The order is in Bar.', 'It is an Eat in or Delivery order.', 'The dish added is Burger.', 'It doesn\'t have Coke.', 'It has none of the dishes offered yet.',
  ])
})

test('the list says how many are on, and which need finishing', () => {
  const f = (on, problems = []) => ({ on, problems })
  assert.equal(words.flowsSentence([f(true)]), '1 order flow, and it is on.')
  assert.equal(words.flowsSentence([f(true), f(true)]), 'Both order flows are on.')
  assert.equal(words.flowsSentence([f(true), f(false, [1]), f(false)]), '1 of 3 order flows is on. 1 needs finishing first.')
  // The first flow anyone makes starts switched off.
  assert.equal(words.flowsSentence([f(false, [1])]), '1 order flow, and it is switched off. 1 needs finishing first.')
  assert.equal(words.flowsSentence([f(false), f(false)]), 'Both order flows are switched off.')
  assert.match(words.flowsSentence([]), /^Suggest a dish/)
})

test('what the catalogue calls things, for the warnings', () => {
  const places = words.placesOf(catalog)
  assert.deepEqual(places.channels, { 'bar area': [WARE] })
  assert.deepEqual([...places.choices], [COKE])
  assert.deepEqual(places.tills, { [FRONT]: WARE })
  assert.equal(names.prices[COKE], 200)
})
