// An amount as somebody typed it (shared/amounts.js): "12,50" is twelve pounds
// fifty, never 1250, wherever it is typed.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { amountKeys, isAmount, rateKeys, readAmount } from '../amounts.js'
import { bodyOf, problemOf, savedLine } from '../plainForm.js'

test('an amount is read as it was typed: pounds, thousands, a decimal comma', () => {
  for (const [typed, want] of [['12.40', 12.4], ['£1,240.50', 1240.5], ['1,240', 1240], ['1,2', 1.2], ['12,50', 12.5], ['1.240,50', 1240.5], ['-3,5', -3.5],
    ['12,345,678', 12345678], [' 9 ', 9], ['', 0], [null, 0], ['.', 0], ['abc', 0], [7.25, 7.25], [NaN, 0]]) assert.equal(readAmount(typed), want, JSON.stringify(typed))
  assert.equal(amountKeys('£1,2'), '1,2', 'the comma stays until it is read: "1,2" may be on its way to "1,234"')
  assert.equal(amountKeys('-12a,5', { minus: false }), '12,5')
  for (const [typed, want] of [['12,5%', '12.5'], ['7.5', '7.5'], ['20', '20'], ['1.250,00', '1.25000'], ['1.2.3', '1.23'], ['.', '.'], ['', '']]) assert.equal(rateKeys(typed), want, typed)
})

test('what isn\'t an amount is said, not read as part of one', () => {
  for (const yes of ['5', '12,50', '£1,240.50', '-3', 0, '1,250']) assert.equal(isAmount(yes), true, String(yes))
  for (const no of ['', null, '-', '.', 'twelve', 'about 12', '1.2.3', '1-2', NaN]) assert.equal(isAmount(no), false, String(no))
})

test('a plain form sends the amount that was typed', () => {
  const f = { key: 'amount', label: 'Amount (£)', type: 'money', min: 0, max: 5000 }
  assert.deepEqual(bodyOf([f], { amount: '12,50' }), { amount: 12.5 })
  assert.deepEqual(bodyOf([f], { amount: '1,250' }), { amount: 1250 })
  assert.equal(savedLine('Expense of {amount}', [f], { amount: '12,50' }), 'Expense of £12.50')
  assert.equal(problemOf(f, '12,50'), null)
  assert.equal(problemOf(f, '6,000'), 'At most 5000')
  assert.equal(problemOf(f, '-'), 'A number')
  assert.equal(problemOf({ ...f, type: 'int' }, '12,5'), 'A whole number')
})
