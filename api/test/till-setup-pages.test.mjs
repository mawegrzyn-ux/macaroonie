// The words of the till set-up pages (Store tech: order types, discounts,
// charges, courses, revenue streams, till roles, till staff, receipts, till to
// cash-up, till layouts, the floor plan) and the rule that keeps a form open
// over a changing server copy. admin/src/components/pos/tillWords.js.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as w from '../../admin/src/components/pos/tillWords.js'
import { POS_PERMISSIONS, DEFAULT_POS_ROLES, normalisePermissions } from '../../shared/pos/permissions.js'

test('a fresh copy from the server never replaces what was typed', () => {
  const base = { name: 'A', vat: '1', list: [1] }
  // Nothing typed: the server's copy as it is, the same object.
  const fresh = { name: 'B', vat: '1', list: [1] }
  assert.equal(w.carry(base, { ...base }, fresh), fresh)
  // The save of what is on screen came back.
  assert.equal(w.carry(base, { name: 'B', vat: '1', list: [1] }, fresh), fresh)
  // Typed after the save was pressed: it stays, and the rest follows the server.
  assert.deepEqual(w.carry(base, { name: 'C', vat: '1', list: [1] }, { name: 'B', vat: '2', list: [1, 2] }), { name: 'C', vat: '2', list: [1, 2] })
})

test('a save sends only what was changed here', () => {
  const base = { till: 'a', phone: '', list: [1] }
  assert.deepEqual(w.changedOnly(base, { till: 'a', phone: 'b', list: [1] }), { phone: 'b' })
  assert.deepEqual(w.changedOnly(base, { till: '', phone: '', list: [1, 2] }), { till: '', list: [1, 2] })
  assert.deepEqual(w.changedOnly(base, { ...base }), {})
})

test('order types, discounts and courses say how they stand', () => {
  assert.equal(w.typesSentence([]), 'No order types yet.')
  assert.equal(w.typesSentence([{ name: 'Eat in', is_active: true }, { name: 'Take out', is_active: true }, { name: 'Old', is_active: false }]),
    '2 ways an order is served, at every venue: Eat in and Take out.')
  assert.match(w.discountsSentence([]), /none yet/)
  assert.equal(w.discountsSentence([{ needs_manager: true }]), '1 discount to pick by name on every till. It needs a manager.')
  assert.equal(w.discountsSentence([{ needs_manager: true }, {}, {}]), '3 discounts to pick by name on every till. 1 needs a manager.')
  assert.equal(w.discountsSentence([{}, {}]), '2 discounts to pick by name on every till. None needs a manager.')
  assert.equal(w.discountSays({ kind: 'percent', value: 50, scope: 'check' }), 'Takes 50% off the whole check. Anyone signed in on a till can use it.')
  assert.equal(w.discountSays({ kind: 'amount', value: 500, scope: 'line', needs_manager: true }), 'Takes £5.00 off the items staff pick.')
  assert.equal(w.coursesSentence([{ name: 'Mains', is_active: false }]), 'The one course isn\'t in use.')
  assert.equal(w.coursesSentence([{ name: 'Mains', is_active: false }, { name: 'Starters', is_active: false }]), 'None of the 2 courses is in use.')
  assert.equal(w.coursesSentence([{ name: 'Starters', is_active: true }, { name: 'Mains', is_active: true, hold_by_default: true }]),
    '2 courses, in the order they go to the kitchen. Mains waits until staff fire it.')
  assert.equal(w.courseSays({ is_active: true, short_name: 'MN', hold_by_default: true }), 'Printed as MN. Waits until staff fire it.')
})

test('what stops a discount or a charge is said, and what to do', () => {
  const ok = { name: 'NHS', kind: 'percent', value: 10 }
  assert.equal(w.discountProblem(ok, 100_000), null)
  assert.match(w.discountProblem({ ...ok, name: ' ' }, 100_000), /name/)
  assert.match(w.discountProblem({ ...ok, value: null }, 100_000), /10%/)
  assert.equal(w.discountProblem({ ...ok, value: 101 }, 100_000), 'It can take off 100% at most.')
  assert.equal(w.discountProblem({ ...ok, kind: 'amount', value: 100_001 }, 100_000), 'It can take off £1,000 at most.')
  const limits = { maxPercent: 50, maxAmount: 100_000 }
  const c = { name: 'Service', kind: 'percent', value: 12.5, basis: 'check', item_ids: [], section_ids: [] }
  assert.equal(w.chargeProblem(c, limits), null)
  assert.equal(w.chargeProblem({ ...c, value: 51 }, limits), 'It can add 50% at most.')
  assert.match(w.chargeProblem({ ...c, basis: 'dishes' }, limits), /Pick the dishes/)
})

test('a charge is a sentence', () => {
  const c = { kind: 'percent', value: 12.5, optional: true, min_covers: 6, basis: 'check', per: 'check', item_ids: [], section_ids: [] }
  assert.equal(w.chargeSays(c), 'Adds 12.5% to checks of 6 or more guests. Staff can take it off. No VAT on it.')
  assert.equal(w.chargeSays({ ...c, min_covers: 0, optional: false }, { rate: 'Standard (20%)' }), 'Adds 12.5% to the check. Only a manager can take it off. VAT on it: Standard (20%).')
  const names = { items: {}, sections: { s: 'Hot drinks' } }
  const cup = { kind: 'amount', value: 25, optional: true, min_covers: 0, basis: 'dishes', per: 'dish', item_ids: [], section_ids: ['s'] }
  assert.equal(w.chargeSays(cup, { names }), 'Adds £0.25 for each of these: Hot drinks. Staff can take it off. No VAT on it.')
  assert.equal(w.chargeSays({ ...cup, per: 'check', min_covers: 4 }, { names }), 'Adds £0.25 when the check has Hot drinks, on checks of 4 or more guests. Staff can take it off. No VAT on it.')
  const at = { where: [{ stream: 'b', type: 't2' }, { stream: 'b', type: 't1' }] }
  assert.equal(w.chargeWhere(at, [{ id: 'a', name: 'Bar' }, { id: 'b', name: 'Terrace' }], [{ id: 't1', name: 'Eat in' }, { id: 't2', name: 'Take out' }]), 'Terrace (Eat in, Take out)')
  assert.equal(w.chargesSentence([{ name: 'Service', where: [{}] }, { name: 'Bag', where: [] }], 'Ware'), '2 charges. Service goes on checks by itself at Ware.')
  assert.equal(w.chargesSentence([{ name: 'Bag' }], 'Ware'), '1 charge. None goes on a check by itself at Ware.')
})

test('a revenue stream says what it offers, sells and asks', () => {
  const types = [{ id: 1, name: 'Eat in' }, { id: 2, name: 'Take out' }]
  const s = { default_order_type_id: 1, menu_ids: ['m'], covers: 'must', receipt_mode: 'never', seats: false,
    order_types: [{ order_type_id: 1, enabled: true, ask_name: 'off', ask_tent: 'off' }, { order_type_id: 2, enabled: true, ask_name: 'ask', ask_tent: 'required' }] }
  assert.deepEqual(w.streamSays(s, { types, menus: [{ id: 'm', name: 'Lunch' }] }), [
    'Offers Eat in and Take out (asks for a name, must have a tent number). New checks start as Eat in.',
    'Sells Lunch.',
    'Must know how many guests, prints no receipt, no seat numbers.',
  ])
  assert.equal(w.streamsSentence([{ name: 'Bar', is_active: true }, { name: 'Old', is_active: false }], 'Ware'), 'Sales at Ware are counted under Bar. 1 stream is switched off.')
})

test('every till permission is in one group, with words', () => {
  const keys = w.ROLE_GROUPS.flatMap(g => g.keys)
  assert.deepEqual([...keys].sort(), POS_PERMISSIONS.map(p => p.key).sort())
  assert.equal(new Set(keys).size, keys.length)
  assert.deepEqual(w.roleGroups().map(g => g.key), ['check', 'money', 'day', 'others'])
  const role = name => normalisePermissions(DEFAULT_POS_ROLES.find(r => r.name === name).permissions)
  assert.equal(w.roleSays(role('Server')), 'Can take orders and payments, move items between checks and take phone orders.')
  assert.equal(w.roleSays({ transfer: true }), 'Can take orders and payments, and move items between checks.')
  assert.match(w.roleSays(role('Supervisor')), /type a discount up to 25%/)
  assert.equal(w.roleSays(role('Manager')), 'Can do everything on the till.')
  assert.equal(w.roleSays({ ...role('Manager'), discount_max_pct: 30 }), 'Can do everything on the till, with a typed discount up to 30%.')
  assert.equal(w.roleSays({}), 'Can take orders and payments, nothing more.')
  assert.match(w.rolesSentence([{ name: 'Server', permissions: {} }]), /nobody's PIN/)
})

test('a PIN is described, never shown', () => {
  assert.equal(w.pinProblem('', ''), null)
  assert.equal(w.pinProblem('123', ''), 'A PIN is 4 to 6 digits.')
  assert.equal(w.pinProblem('48213', ''), 'Type the PIN again, to be sure.')
  assert.equal(w.pinProblem('', '48213'), 'A PIN is 4 to 6 digits.')
  assert.equal(w.pinProblem('48213', '48214'), 'The two PINs aren\'t the same. Type them again.')
  assert.equal(w.pinProblem('48213', '48213'), null)
  for (const said of [w.pinProblem('48213', '48214'), w.pinProblem('482139999', '1')]) assert.doesNotMatch(said, /48213/)
  assert.equal(w.staffSentence([{ has_pin: true }, { has_pin: false }], 'Ware'), '2 people at Ware. 1 has no PIN, so can\'t sign in on a till.')
  assert.equal(w.staffSentence([{ has_pin: true }], 'Ware'), '1 person at Ware. Everyone has a PIN.')
})

test('receipts and the cash-up', () => {
  assert.equal(w.receiptsSentence({ tenders: [{ label: 'Cash', enabled: true }, { label: 'Card', enabled: true }, { label: 'Other', enabled: false }], day_starts_at: '04:00:00' }, 'Ware'),
    'Ware takes Cash and Card. Its trading day starts at 04:00.')
  const fields = { income: [{ id: 'i' }], takings: [{ id: 't' }], sc: [] }
  assert.equal(w.reconSentence({ income: [], takings: [], sc: [] }, {}, false, 'Ware'), 'The cash-up at Ware has nothing to fill in yet.')
  assert.equal(w.reconSentence(fields, {}, true, 'Ware'), 'The till fills nothing in the cash-up at Ware yet.')
  assert.equal(w.reconSentence(fields, { income: { i: ['all'] } }, true, 'Ware'), 'The till fills 1 of 2 lines of the cash-up at Ware, when the day is closed.')
  assert.equal(w.reconSentence(fields, { income: { i: ['all'] }, takings: { t: ['cash'] } }, false, 'Ware'), 'The till fills all 2 lines of the cash-up at Ware, when someone asks it to in Till reports.')
})

test('a layout says who uses it and who goes back when it is deleted', () => {
  const used = { venues: [{ id: 'v', name: 'Ware', phone: false }], tills: [{ name: 'Till 1', venue_name: 'Hertford' }] }
  assert.equal(w.layoutUsedBy(used), 'Used by the tills at Ware and Till 1 at Hertford')
  assert.equal(w.layoutUsedBy({ venues: [], tills: [] }), 'Not used yet')
  assert.equal(w.layoutGoes(used), 'The tills at Ware go back to the standard screen. Till 1 goes back to what the venue uses.')
  assert.equal(w.layoutGoes({ venues: [], tills: [] }), null)
  assert.equal(w.layoutsSentence([{ id: 'l', name: 'Counter' }], { till_layout_id: 'l' }, 'Ware'), 'Tills at Ware show Counter, and the built-in phone screen on a phone.')
  assert.equal(w.buttonsSays({ view: 'grid', cols: 4, rows: 2, font: 16 }), '4 across, 2 down, text size 16')
  assert.equal(w.buttonsSays({ view: 'list', cols: 1, rows: 6, font: 16 }), 'A list, 6 rows, text size 16')
  assert.equal(w.placeSays({ x: 0, y: 2, w: 6, h: 1 }), '6 wide and 1 high, at the left, 2 from the top')
  assert.equal(w.lookSays({ border: { style: 'none' }, button_border: { style: 'standard' } }), 'As the till draws it')
  assert.equal(w.lookSays({ background: '#fff', border: { style: 'bold' } }), 'A colour behind it and a bold line round it')
})

test('the floor plan', () => {
  assert.equal(w.floorSentence(null), 'The map of tables staff see on the till.')
  assert.equal(w.floorSentence({ name: 'Patio' }, 2, 1), 'Patio has 2 tables on it. 1 table isn\'t on any plan yet.')
  assert.equal(w.floorSentence({ name: 'Patio' }, 0, 3), 'Patio has no tables on it. 3 tables aren\'t on any plan yet.')
  assert.equal(w.floorSentence({ name: 'Patio' }, 3, 0), 'Patio has 3 tables on it. Every table is on a plan.')
  assert.equal(w.metres(3), '1.5 m')
})
