// shared/texts.js and ukMobile(): how long a text is, its words, and which numbers get one.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ukMobile } from '../phone.js'
import { KINDS, SAMPLE, fillWords, measure, nameForText, plainWords, senderProblem, wordsProblem } from '../texts.js'

test('UK mobiles however they are typed, and nothing else', () => {
  for (const n of ['07700 900111', '+44 7700 900111', '00447700900111', '+44 (0)7700 900111', '447700900111']) assert.equal(ukMobile(n), '+447700900111', n)
  for (const n of ['07000 900111', '07600 900111', '01920 123456', '+33 7700 900111', '0770090011', '', null, 'call me']) assert.equal(ukMobile(n), null, String(n))
})

test('how many texts it is charged as', () => {
  assert.deepEqual(measure('a'.repeat(160)), { length: 160, plain: true, parts: 1 })
  assert.equal(measure('a'.repeat(161)).parts, 2)
  assert.equal(measure('a'.repeat(307)).parts, 3)
  assert.equal(measure('\u20ac'.repeat(81)).parts, 2, 'the euro counts twice')
  assert.deepEqual(measure('\u{1F600}' + 'a'.repeat(69)), { length: 71, plain: false, parts: 2 })
})

test('curly quotes, dashes and accents are made plain; Thai stays', () => {
  assert.equal(plainWords('It\u2019s \u201cok\u201d \u2013 \u0141uk\u00e3\u2026'), 'It\'s "ok" - Luka...')
  assert.equal(measure(plainWords('\u0e44\u0e17\u0e22')).plain, false)
})

test('the standard words are one text each, and pass', () => {
  for (const [k, { words }] of Object.entries(KINDS)) {
    assert.equal(measure(fillWords(words, { ...SAMPLE, total: '\u00a3131.40' })).parts, 1, k)
    if (k.startsWith('booking')) assert.equal(wordsProblem(words), null, k)
  }
  assert.equal(fillWords('{venue} {constructor}', { venue: 'V' }), 'V')
})

test('a name is one word of letters', () => {
  assert.equal(nameForText('Zo\u00eb Smith'), 'Zoe')
  for (const n of ['www.evil.example', '\u00a350 off', '', null, '\u0e2a\u0e21\u0e0a\u0e32\u0e22']) assert.equal(nameForText(n), 'guest')
})

test('senders', () => {
  for (const s of ['OneThaiCafe', 'Thai Cafe', '+447700900123']) assert.equal(senderProblem(s), null, s)
  for (const s of ['One Thai Cafe', '12345', 'Caf\u00e9', 'ab', '']) assert.ok(senderProblem(s), s)
})

test('the phone order\'s words: its own fields, and never without the link or who it is from', () => {
  const bad = w => wordsProblem(w, SAMPLE, 'order_pay')
  assert.equal(bad(KINDS.order_pay.words), null)
  assert.equal(bad('Hi {name}, {venue} here. Pay {total} by {time}: {link}'), null)
  assert.match(bad('{venue}: pay {total}'), /Put \{link\} in once/)
  assert.match(bad('Pay {total}: {link}'), /Put \{venue\} in/)
  assert.match(bad('{venue} {guests} {link}'), /isn't one of the fields/)
  assert.match(wordsProblem('{total} {link}'), /isn't one of the fields/, 'a booking has no total')
})
