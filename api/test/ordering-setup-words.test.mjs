// Online ordering setup, redrawn (Counter step 8):
// admin/src/components/orders/setupWords.js.
//   1  whether guests can order, and what still stops them
//   2  what a save would be refused for, said before it is sent
//   3  a save keeps what changed elsewhere since the page was opened
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as w from '../../admin/src/components/orders/setupWords.js'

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
