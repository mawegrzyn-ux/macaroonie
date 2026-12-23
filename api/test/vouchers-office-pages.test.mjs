// The office's Gift vouchers page, redrawn (Counter step 7): what is still to
// be spent, what one voucher is worth, what a design sells for
// (components/vouchers/voucherWords.js). The rules are shared/vouchers.js.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as words from '../../admin/src/components/vouchers/voucherWords.js'

test('the page says what is still to be spent and what runs out', () => {
  const say = (o, e, enabled = true) => words.vouchersSentence({ outstanding: o, expiring: { days: 60, ...e } }, enabled)
  assert.equal(say({ count: 0 }, { count: 0 }), 'No vouchers are waiting to be spent.')
  assert.equal(say({ count: 31, gross: 124000 }, { count: 2 }), '31 vouchers still to be spent, worth £1,240. 2 run out in the next 60 days.')
  assert.equal(say({ count: 1, gross: 2500 }, { count: 1 }), '1 voucher still to be spent, worth £25. It runs out in the next 60 days.')
  assert.equal(say({ count: 2, gross: 5000 }, { count: 0 }, false), 'Gift vouchers are off: nothing reaches guests yet. 2 vouchers still to be spent, worth £50.')
})

test('a voucher never reads as spent before it was sold', () => {
  const v = o => words.valueLine({ kind: 'money', status: 'active', state: 'active', face_value_pence: 5000, balance_pence: 3000, sold_channel: 'office', ...o })
  assert.equal(v({}), '£30 left of £50')
  assert.equal(v({ status: 'pending', state: 'pending', balance_pence: 0 }), '£50 when paid')
  assert.equal(v({ status: 'inactive', state: 'inactive', balance_pence: 0 }), '£50 when sold')
  assert.equal(v({ status: 'inactive', state: 'inactive', face_value_pence: null }), 'Not sold yet')
  assert.equal(v({ kind: 'item', uses_left: 1, face_value_pence: 4500 }), 'Unused, £45')
  assert.equal(v({ kind: 'item', uses_left: 0, state: 'used' }), 'Used')
})

test('what a design sells for', () => {
  assert.equal(words.priceLine({ kind: 'money', product: { amounts: [2500, 5000], open: { min: 1000, max: 20000 } } }), '£25, £50 or £10 to £200')
  assert.equal(words.priceLine({ kind: 'money', product: { amounts: [] } }), 'No amounts yet')
  assert.equal(words.priceLine({ kind: 'item', product: { item: { label: 'Afternoon tea for two' }, amounts: [4500] } }), 'Afternoon tea for two, £45')
})

test('an action with no answer may have been done; one that was refused was not', () => {
  assert.equal(words.lostAnswer(new TypeError('Failed to fetch')), true)
  assert.equal(words.lostAnswer({ status: 504 }), true)
  assert.equal(words.lostAnswer({ status: 422 }), false)
  assert.equal(words.lostAnswer(null), false)
})
