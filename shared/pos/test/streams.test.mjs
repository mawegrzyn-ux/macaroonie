// What a till revenue stream offers (shared/pos/streams.js): its named menus
// among the till's, else every one of them (none named, or none of them on
// the till: a menu not published yet, or limited to another venue), and the
// order types it switches on, in the tenant's order. The till
// (pos/src/lib/tillMenus.js, checkOps.js) and an item voucher's VAT
// (voucherSvc.itemVat()) both read it.
// Run: node --test shared/pos/test/

import test from 'node:test'
import assert from 'node:assert/strict'
import { streamMenus, streamTypes } from '../streams.js'

const menus = [{ id: 'main' }, { id: 'drinks' }]

test('a stream shows its named menus that the till has, else every menu the till has', () => {
  assert.deepEqual(streamMenus(menus, ['drinks']).map(m => m.id), ['drinks'])
  assert.deepEqual(streamMenus(menus, ['drinks', 'gone']).map(m => m.id), ['drinks'], 'a named menu not on the till is left out')
  assert.deepEqual(streamMenus(menus, ['not-live-yet']).map(m => m.id), ['main', 'drinks'], 'none of its menus here: every menu, never an empty till')
  assert.deepEqual(streamMenus(menus, []).map(m => m.id), ['main', 'drinks'], 'none named')
  assert.deepEqual(streamMenus(menus, null).map(m => m.id), ['main', 'drinks'])
  assert.deepEqual(streamMenus(null, ['main']), [])
})

test('a stream offers the active order types it switches on, in the tenant\'s order, with what each asks', () => {
  const types = [{ id: 'eat', name: 'Eat in' }, { id: 'out', name: 'Take out' }, { id: 'old', name: 'Old', is_active: false }]
  const stream = { order_types: [
    { order_type_id: 'out', enabled: true, ask_name: 'required' },
    { order_type_id: 'eat', enabled: false },
    { order_type_id: 'old', enabled: true },
  ] }
  assert.deepEqual(streamTypes(types, stream), [{ type: types[1], ask_name: 'required', ask_tent: 'off' }])
  assert.deepEqual(streamTypes(types, null).map(x => x.type.id), ['eat', 'out'], 'no stream: every active type')
  assert.deepEqual(streamTypes(types, null)[0], { type: types[0], ask_name: 'off', ask_tent: 'off' })
  assert.deepEqual(streamTypes(types, { order_types: [] }), [], 'a stream with none on offers none')
  assert.deepEqual(streamTypes(null, stream), [])
})
