// shared/faqBlock.js: an FAQ answer's links and line breaks, the link the
// editor adds, and the page's FAQPage search data.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { faqAnswerLines, faqAnswerText, faqLink, faqPageSchema } from '../faqBlock.js'

test('an answer: [words](address) links, line breaks, plain words around them', () => {
  assert.deepEqual(faqAnswerLines('See [our menu](/menu) first.\nOr [call](tel:0123 456)'), [
    [{ text: 'See ' }, { text: 'our menu', href: '/menu' }, { text: ' first.' }],
    // A phone number typed with spaces.
    [{ text: 'Or ' }, { text: 'call', href: 'tel:0123456' }],
  ])
  assert.deepEqual(faqAnswerLines('[Book](#reservations) or [ask](mailto:hi@zqx.test)'), [
    [{ text: 'Book', href: '#reservations' }, { text: ' or ' }, { text: 'ask', href: 'mailto:hi@zqx.test' }],
  ])
  assert.deepEqual(faqAnswerLines('Web: [site](zqx.test/menu)'), [[{ text: 'Web: ' }, { text: 'site', href: 'https://zqx.test/menu' }]])
  assert.deepEqual(faqAnswerLines('[site](zqx.test/our menu)'), [[{ text: 'site' }]], 'a web address with a space is no link')
  assert.deepEqual(faqAnswerLines(null), [[]])
  assert.deepEqual(faqAnswerLines('a\r\nb'), [[{ text: 'a' }], [{ text: 'b' }]])
})

test('a link that may not be opened shows only its words', () => {
  for (const bad of ['javascript:alert(1)', 'data:text/html,x', '//evil.test', 'java"script']) {
    const lines = faqAnswerLines('A [trick](' + bad + ') link')
    assert.equal(lines[0].some(p => p.href), false, bad)
  }
  assert.equal(faqAnswerText('A [trick](javascript:alert(1)) link'), 'A trick) link',
    'the address ends at its first closing bracket')
})

test('the link the editor adds', () => {
  assert.equal(faqLink('our menu', '/menu'), '[our menu](/menu)')
  assert.equal(faqLink('', '#hours'), '[#hours](#hours)', 'no words: the address')
  assert.equal(faqLink('a [b]\nc', '/x'), '[a  b  c](/x)', 'brackets and line breaks would end the link')
  assert.equal(faqLink('x', 'javascript:alert(1)'), null)
  assert.equal(faqLink('x', ''), null)
  const pad = faqLink('Pad thai', 'https://en.wikipedia.org/wiki/Pad_thai_(dish)')
  assert.equal(pad, '[Pad thai](https://en.wikipedia.org/wiki/Pad_thai_%28dish%29)', 'brackets in the address would end the link')
  assert.deepEqual(faqAnswerLines('See ' + pad + '.'), [[
    { text: 'See ' }, { text: 'Pad thai', href: 'https://en.wikipedia.org/wiki/Pad_thai_%28dish%29' }, { text: '.' },
  ]])
  assert.equal(faqLink('', '/a(b)'), '[/a(b)](/a%28b%29)', 'no words: the address as typed')
})

test('FAQPage: questions with an answer, links as their words', () => {
  assert.equal(faqPageSchema([]), null)
  assert.equal(faqPageSchema([{ q: 'Only a question?', a: '' }, { q: '', a: 'Only an answer' }]), null)
  const ld = faqPageSchema([{ q: ' Can I book? ', a: 'Yes, [online](/book).\nOr call.' }, { q: 'Empty?', a: '  ' }, null])
  assert.deepEqual(ld, {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: [{ '@type': 'Question', name: 'Can I book?', acceptedAnswer: { '@type': 'Answer', text: 'Yes, online.\nOr call.' } }],
  })
})
