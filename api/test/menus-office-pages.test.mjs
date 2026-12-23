// The office's Menus pages, redrawn (Counter step 7). The words are plain
// modules in admin/src/components/menus.
//   1  the list, tax, tags, translations and print designs (menuWords.js)
//   2  Dish options, and what stops a group being saved (optionWords.js)
//   3  the Deliveroo menu (deliverooWords.js)
//   4  the Allergy check, which never says a dish is safe (allergyWords.js)
//   5  Menu times (menuTimesWords.js)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as menus from '../../admin/src/components/menus/menuWords.js'
import * as options from '../../admin/src/components/menus/optionWords.js'
import * as deliveroo from '../../admin/src/components/menus/deliverooWords.js'
import * as allergy from '../../admin/src/components/menus/allergyWords.js'
import * as times from '../../admin/src/components/menus/menuTimesWords.js'

test('1: a menu says whether guests have its last changes', () => {
  const labels = m => menus.menuState({ is_published: true, ...m }, () => 'Mon').map(s => s.label)
  assert.deepEqual(labels({ publish: { live_at: null } }), ['Not live yet'])
  assert.deepEqual(labels({ publish: { live_at: 'x', changed: true, scheduled_at: 'y' } }), ['Changes not live', 'Goes live Mon'])
  assert.deepEqual(labels({ is_published: false, publish: { live_at: 'x' } }), ['Live', 'Hidden from guests'])
  const m = (name, live_at, changed) => ({ name, publish: { live_at, changed } })
  assert.equal(menus.menusSentence([]), 'No menus yet.')
  assert.equal(menus.menusSentence([m('Dinner', 'x', true), m('Lunch', 'x')]), "2 menus. Dinner has changes that aren't live.")
  assert.equal(menus.menusSentence([m('Dinner', null)]), '1 menu. Nothing is live yet.')
  assert.equal(menus.menusSentence([m('Dinner', 'x')], 'catalogue'), '1 catalogue. Everything is live.')
})

test('1: the other pages each open with how they stand', () => {
  assert.equal(menus.taxSentence([{ name: 'Standard', rate: '20.00', is_active: true, is_default: true }, { name: 'Old', rate: '5', is_active: false }]),
    '1 rate. A dish with no rate of its own is charged Standard, 20%.')
  assert.equal(menus.tagsSentence(13, 1, 1), '13 allergens and 1 diet tag. 1 of the 14 the law names is missing.')
  assert.equal(menus.translationSentence(212, 261, 'Español'), '212 of 261 are in Español. 49 show as written.')
  assert.equal(menus.translationSentence(5, 5, 'Español'), 'Everything is in Español.')
  const own = { name: 'Lunch', print_design_id: 'd' }, auto = { name: 'Dinner', print_design_id: null }
  assert.equal(menus.printSentence([auto], 0), 'No designs yet. Every menu prints in the automatic layout.')
  assert.equal(menus.printSentence([auto], 2), 'Every menu prints in the automatic layout.')
  assert.equal(menus.printSentence([own, auto], 2), 'Lunch prints with a design. The rest use the automatic layout.')
  assert.equal(menus.printSentence([own], 1), 'Lunch prints with its own design.')
})

test('2: how many are picked, and what the price does', () => {
  assert.deepEqual([[1, 1], [0, 1], [0, 3], [2, 4], [2, 2]].map(a => options.pickWords(...a)), ['Pick 1', 'Pick 1 or none', 'Pick up to 3', 'Pick 2 to 4', 'Pick 2'])
  const g = { min_select: 0, max_select: 2, options: [{ label: 'Cheese', price_pence: 80 }] }
  assert.equal(options.groupSays({ ...g, price_mode: 'extra' }), 'Pick up to 2. Prices are added to the dish.')
  assert.equal(options.groupSays({ ...g, price_mode: 'base' }), 'Pick up to 2. The option sets the price.')
  assert.equal(options.groupSays({ ...g, options: [{ label: 'Rare', price_pence: 0 }] }), 'Pick up to 2. No change to the price.')
  assert.equal(options.optionsSentence([{ name: 'Size', options: [{}] }, { name: 'Dips', options: [] }]), '2 option groups. Dips has nothing to pick from yet.')
})

test('2: a group is not saved with an option that would be dropped', () => {
  const g = { name: 'Dips', min_select: 0, max_select: 2, options: [{ label: 'Ranch' }] }
  assert.equal(options.groupProblem(g), null)
  assert.equal(options.groupProblem({ ...g, name: ' ' }), 'Give the group a name.')
  assert.match(options.groupProblem({ ...g, min_select: 3 }), /can't be less/)
  assert.equal(options.groupProblem({ ...g, options: [{ label: '', price_pence: 50 }] }), 'An option has no name. Name it or take it off.')
  assert.equal(options.groupProblem({ ...g, options: [{ label: '', price_pence: 0 }] }), null)   // an empty row says nothing
})

test('3: the Deliveroo file says what changes and what is left', () => {
  assert.equal(deliveroo.deliverooSentence({ all: 40, changed: 12, check: 2, errors: 1 }), '12 of 40 items change. 2 items to match and 1 problem to put right.')
  assert.equal(deliveroo.deliverooSentence({ all: 4, changed: 0, check: 0, errors: 0 }), 'Nothing changes on 4 items.')
  assert.equal(deliveroo.fillSays({ price_uplift_pct: 20, price_round_pence: 10, price_round_mode: 'up', fill: { delivery_price: true, tax_rate: true, allergens: true } }),
    'Menu price plus 20%, rounded up to 10p. Also fills in the VAT and allergens.')
  assert.equal(deliveroo.fillSays({ fill: {} }), 'Nothing is filled in from the menu.')
})

test('4: the check goes by what was recorded, and says so', () => {
  const tags = [
    { id: 'nut', kind: 'allergen', label: 'Peanuts', standard_key: 'peanuts' }, { id: 'milk', kind: 'allergen', label: 'Milk', standard_key: 'milk' },
    { id: 'vegan', kind: 'dietary', label: 'Vegan' },
  ]
  const fit = (levels, picks = { nut: 'not' }) => allergy.dishFit(levels, tags, picks).key
  assert.equal(fit({ nut: 'contains' }), 'no')
  assert.equal(fit({ nut: 'may_contain' }), 'no')
  assert.equal(fit({ nut: 'removable' }), 'ask')
  assert.equal(fit({ milk: 'contains' }), 'clear')
  assert.equal(fit({}), 'unknown')
  assert.equal(fit({ vegan: 'contains' }), 'unknown')   // a diet tag says nothing about allergens
  assert.equal(fit({ milk: 'contains' }, { vegan: 'has' }), 'no')
  // A combo goes by every dish it can hold.
  const combo = (levels, gaps, picks = { nut: 'not' }) => allergy.dishFit(levels, tags, picks, { gaps })
  assert.deepEqual(combo({ nut: 'contains' }, true), { key: 'no', why: 'Some of its dishes contain peanuts.' })
  assert.deepEqual(combo({ milk: 'contains' }, true), { key: 'unknown', why: 'Some of its dishes have nothing recorded.' })
  assert.equal(combo({ milk: 'contains' }, false).key, 'clear')
  assert.equal(combo({ milk: 'contains' }, false, { vegan: 'has' }).key, 'unknown')
  assert.equal(allergy.recordedWords({ milk: 'contains' }, tags, { gaps: true }).allergens, 'Some of its dishes contain milk. Some of its dishes have nothing recorded: check them.')
  const said = JSON.stringify([allergy.fitGroups(tags, { nut: 'not' }), allergy.allergySentence(tags, { nut: 'not' }, { clear: 2, unknown: 1, no: 3 }), allergy.recordedWords({}, tags)])
  assert.doesNotMatch(said, /\bsafe\b/i)
  assert.equal(allergy.allergySentence(tags, { nut: 'not' }, { clear: 2, ask: 0, unknown: 1, no: 3 }), '2 dishes with no peanuts recorded, 1 with nothing recorded, 3 to avoid.')
})

test('5: with no menu on, a till shows every menu and a kiosk takes no orders', () => {
  const list = [{ id: 'a', name: 'Lunch', live: true }, { id: 'b', name: 'New', live: false }]
  const lunch = { times: [{ days: [1], start: '11:00', end: '15:00' }] }
  const rows = [{ menu_id: 'a', times: lunch }, { menu_id: 'b' }]
  const say = minutes => times.menuTimesSentence({ rows, menus: list, places: ['web', 'kiosk', 'till'], at: { date: '2026-12-21', dow: 1, minutes } })
  assert.match(say(12 * 60), /^On now: Lunch on the website, the kiosks and the tills\.$/)
  assert.match(say(16 * 60), /No menu is on the kiosks now, so they take no orders\. No menu is due on the tills now, so they show every menu\.$/)
})
