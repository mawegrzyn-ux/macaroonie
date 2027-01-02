// Online ordering setup, redrawn (Counter step 8):
// shared/orderingSetupWords.js.
//   1  whether guests can order, and what still stops them
//   2  what a save would be refused for, said before it is sent
//   3  a save keeps what changed elsewhere since the page was opened
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as w from '../../shared/orderingSetupWords.js'

const week = (days, windows = [{ open: '11:00', close: '22:00' }]) => w.DAY_ORDER.map(day => ({ day, windows: days.includes(day) ? windows : [] }))
const settings = (o = {}) => ({ is_enabled: true, is_paused: false, hours: week([0, 1, 2, 3, 4, 5, 6]), payment_methods: ['pay_at_venue'], ...o })
const facts = (s, o = {}) => ({ settings: s, menus: [{ id: 'm' }], site: { is_published: true }, stripeReady: true, ...o })
const keys = f => w.whatStops(f).map(s => s.key)

test('1: everything in place stops nothing', () => {
  assert.deepEqual(keys(facts(settings())), [])
  assert.equal(w.setupSentence({ venue: 'Soho', settings: settings(), stops: [] }), 'Guests can order from Soho, to collect every day.')
  assert.equal(w.setupSentence({ venue: 'Soho', settings: settings({ hours: week([5, 6]) }), stops: [] }), 'Guests can order from Soho, to collect on Friday and Saturday.')
  assert.equal(w.setupSentence({ venue: 'Soho', settings: settings({ hours: week([1, 2, 3, 4]) }), stops: [] }), 'Guests can order from Soho, to collect 4 days a week.')
})

test('1: each thing that stops a guest, with where it is put right', () => {
  assert.deepEqual(keys(facts(settings({ hours: week([]), payment_methods: [] }), { menus: [], site: { is_published: false } })), ['site', 'menus', 'hours', 'pay'])
  assert.deepEqual(keys(facts(settings({ payment_methods: ['stripe'] }), { stripeReady: false })), ['stripe'])
  assert.deepEqual(keys(facts(settings({ payment_methods: ['stripe', 'pay_at_venue'] }), { stripeReady: false })), [])
  for (const s of w.whatStops(facts(settings({ hours: week([]), payment_methods: [] }), { menus: [] }))) assert.ok(s.to || s.part, s.key)
})

test('1: what is not known is not said', () => {
  assert.deepEqual(keys(facts(settings({ payment_methods: ['stripe'] }), { site: null, stripeReady: null })), [])
})

test('1: off, stopped and paused each say so', () => {
  const say = (s, stops = []) => w.setupSentence({ venue: 'Soho', settings: s, stops })
  assert.equal(say(settings({ is_enabled: false })), 'Online ordering is off at Soho.')
  assert.equal(say(settings(), [{}, {}]), "Online ordering is on at Soho, but guests can't order yet: 2 things to put right.")
  assert.equal(say(settings({ is_paused: true })), "Online ordering is paused at Soho: guests see the menu and can't order.")
})

test('2: refused before it is sent, naming the day', () => {
  assert.equal(w.setupProblem(settings()), null)
  assert.equal(w.setupProblem(settings({ payment_methods: [] })).part, 'payment')
  assert.match(w.setupProblem(settings({ hours: week([5], [{ open: '18:00', close: '01:00' }]) })).text, /^Friday closes at 01:00, before it opens at 18:00\./)
  assert.match(w.setupProblem(settings({ hours: week([2], [{ open: '', close: '21:00' }]) })).text, /^Tuesday has a time left empty/)
  assert.equal(w.setupProblem(settings({ hours: week([2], [{ open: '12:00', close: '12:00' }]) })), null)
})

test('2: a changed day goes back with the whole week', () => {
  const next = w.withDay(settings(), 0, [])
  assert.equal(next.length, 7)
  assert.deepEqual(next.find(h => h.day === 0).windows, [])
  assert.equal(next.find(h => h.day === 1).windows.length, 1)
})

test('2: delivery areas and special days are checked before they are sent', () => {
  const area = (o = {}) => ({ id: 'a', name: 'Ware', postcodes: ['SG12'], fee_pence: 250, min_order_pence: null, ...o })
  const wrong = o => w.setupProblem(settings(o))
  assert.equal(wrong({ delivery_enabled: true, delivery_areas: [area()] }), null)
  assert.deepEqual(wrong({ delivery_enabled: true, delivery_areas: [] }), { text: 'Add the postcodes you deliver to, or choose Collection only on Taking orders.', part: 'delivery' })
  assert.match(wrong({ delivery_areas: [w.withPostcodes(area(), 'SG12, HELLO')] }).text, /^Ware: HELLO isn't a postcode/)
  assert.match(wrong({ delivery_areas: [area(), area({ id: 'b', name: 'Two' })] }).text, /SG12 is in two areas/)
  assert.deepEqual(w.toSave({ delivery_areas: [w.withPostcodes(area(), 'sg12 7, SG13')] }).delivery_areas, [area({ postcodes: ['SG12 7', 'SG13'] })], 'sent without the text of the box')
  const eve = { date: '2026-12-31', name: "New Year's Eve", windows: [{ open: '16:00', close: '21:00' }], early: true }
  assert.equal(wrong({ special_days: [eve, { date: '2027-01-01', name: '', windows: [], early: false }] }), null)
  assert.equal(wrong({ special_days: [eve, eve] }).text, '2026-12-31 is there twice: keep one.')
  assert.equal(wrong({ special_days: [{ ...eve, windows: [{ open: '16:00', close: '' }] }] }).text, "New Year's Eve has a time left empty.")
  // A new day keeps that weekday's times until they are changed, and follows the date meanwhile.
  const usual = settings({ hours: week([3, 4]) })
  const added = w.newDay(usual, '2026-12-30')
  assert.deepEqual(added.windows, [{ open: '11:00', close: '22:00' }])
  assert.deepEqual(w.moveDay(usual, added, '2027-01-01').windows, [], 'a Friday: closed as usual')
  assert.deepEqual(w.moveDay(usual, eve, '2026-12-30').windows, eve.windows, 'times of its own stay')
  // Only that day: guests can order, for it.
  assert.deepEqual(keys(facts(settings({ hours: week([]), special_days: [eve] }), { today: '2026-12-30' })), [])
  // Gone by, it stays saved until the next save, and is no time to order for.
  assert.deepEqual(keys(facts(settings({ hours: week([]), special_days: [eve] }), { today: '2027-01-01' })), ['hours'])
  assert.equal(w.setupSentence({ venue: 'Soho', settings: settings({ hours: week([]), special_days: [eve], delivery_enabled: true, delivery_areas: [area()] }), stops: [], today: '2026-12-31' }), "Guests can order from Soho, to collect on New Year's Eve. You deliver to 1 area.")
  // Switched on with no way to pay for it.
  const gateways = [{ key: 'stripe', online: true }, { key: 'pay_at_venue', online: false }]
  const unpaid = o => w.deliveryUnpaid({ settings: settings({ delivery_enabled: true, ...o }), gateways, stripeReady: false })
  assert.match(unpaid({}), /take card payments \(Payment\), or let them pay the driver/)
  assert.match(unpaid({ payment_methods: ['stripe'] }), /your Stripe account can't take payments/)
  assert.equal(unpaid({ delivery_pay_on_arrival: true }), null)
})

test('1: collection, delivery or both', () => {
  const area = { id: 'a', name: 'Ware', postcodes: ['SG12'], fee_pence: 250, min_order_pence: null }
  const gateways = [{ key: 'stripe', online: true }, { key: 'pay_at_venue', online: false }]
  for (const { value } of w.WAYS) assert.equal(w.waysOf(w.withWays(settings(), value)), value)
  assert.equal(w.waysOf(settings()), 'collection')
  assert.ok(w.WAYS.every(x => { const s = w.withWays(settings(), x.value); return s.collection_enabled || s.delivery_enabled }), 'never neither')

  const only = o => settings({ collection_enabled: false, delivery_enabled: true, delivery_areas: [area], delivery_pay_on_arrival: true, ...o })
  const stops = (s, o = {}) => w.whatStops(facts(s, { gateways, ...o }))
  assert.equal(w.setupSentence({ venue: 'Soho', settings: only(), stops: [] }), 'Guests can order from Soho for delivery every day, to 1 area.')
  assert.deepEqual(stops(only()), [], 'paid to the driver: Stripe says nothing')
  assert.deepEqual(stops(only({ payment_methods: ['stripe'] }), { stripeReady: false }), [])
  // What keeps delivery off the page stops every order when delivery is all there is, and only then.
  assert.deepEqual(stops(only({ delivery_pay_on_arrival: false })).map(s => [s.key, s.part]), [['delivery-pay', 'delivery']])
  assert.deepEqual(stops(only({ delivery_areas: [] })).map(s => s.key), ['areas'])
  assert.deepEqual(stops(only({ collection_enabled: true, delivery_pay_on_arrival: false })), [])
})

test('3: a pause made on the orders board while the page was open is kept', () => {
  const before = settings({ is_paused: false, auto_accept: false, pause_message: null })
  const mine = { ...before, auto_accept: true }
  const now = { ...before, is_paused: true, pause_message: 'Busy' }
  assert.deepEqual(w.keepChanges(before, mine, now), { ...now, auto_accept: true })
  // Changed here too: this page's change wins.
  assert.equal(w.keepChanges(before, { ...mine, pause_message: 'Back at 7' }, now).pause_message, 'Back at 7')
  // Every field of the row goes back, also the ones this page doesn't draw.
  assert.deepEqual(Object.keys(w.keepChanges(before, mine, { ...now, hours_extension: null })).sort(), [...Object.keys(before), 'hours_extension'].sort())
})

test('tips as they are typed', () => {
  assert.deepEqual(w.tipsOf('10, 12, 15'), [10, 12, 15])
  assert.deepEqual(w.tipsOf('10,'), [10])
  assert.deepEqual(w.tipsOf('5, 60, 12.5, 5 8 9 10 11 12'), [5, 8, 9, 10, 11])
  assert.deepEqual(w.tipsOf(''), [])
})

test('a tip that can\'t be offered is refused by name', () => {
  assert.equal(w.tipsProblem('10, 12, 15'), null)
  assert.equal(w.tipsProblem('10% 12%,'), null)
  assert.equal(w.tipsProblem('10, 12.5, 15'), '12.5 can\'t be offered as a tip: use whole numbers from 1 to 50.')
  assert.match(w.tipsProblem('10, sixty'), /^sixty can't/)
  assert.match(w.tipsProblem('10, 60'), /^60 can't/)
  assert.match(w.tipsProblem('5 8 9 10 11 12'), /five tips at most/)
  assert.match(w.tipsProblem(' '), /at least one tip/)
})
