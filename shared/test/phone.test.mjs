import test from 'node:test'
import assert from 'node:assert/strict'
import { phoneKey, phoneSearch, phoneHas } from '../phone.js'

test('two numbers are the same by their last ten digits, however they are written', () => {
  for (const v of ['07700 900111', '+44 7700 900111', '0044 7700 900111', '(07700) 900-111', '447700900111']) assert.equal(phoneKey(v), '7700900111', v)
  assert.equal(phoneKey('900111'), '')
  assert.equal(phoneKey(null), '')
})

test('a phone search finds the number whichever way either was typed', () => {
  const found = (typed, stored) => phoneHas(stored, phoneSearch(typed))
  for (const typed of ['0770 090 0111', '07700900111', '+44 7700 900111', '0044 7700', '+447700', '0770', '900111', '900 111']) {
    for (const stored of ['07700900111', '07700 900111', '+44 7700 900111']) assert.ok(found(typed, stored), typed + ' in ' + stored)
  }
  assert.ok(!found('07700 900112', '07700 900111'))
  assert.ok(!found('900111', null))
})

test('a name, an email and a digit or two are not a phone number', () => {
  for (const v of ['Ann', 'ann@x.co', '07', '0', '', null, 'Table 12', '12a4']) assert.equal(phoneSearch(v), null, String(v))
})

test('a number that is all one digit is nobody\'s', () => {
  for (const v of ['00000000000', '0000000', '1111111111']) assert.equal(phoneKey(v), '', v)
  assert.equal(phoneKey('07700 900111'), '7700900111')
})
