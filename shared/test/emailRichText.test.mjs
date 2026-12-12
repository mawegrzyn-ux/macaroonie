// The guest email rich text and its sanitiser (shared/emailRichText.js; the
// email designer's spec 2.4 and 7.1): the tree is rebuilt from the allow-list,
// and HTML and plain text are written from the cleaned tree.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanRichText, richTextHtml, richTextPlain, richTextParts, resolveLink, esc, RICH_TEXT } from '../emailRichText.js'

const t = (text, marks) => (marks ? { type: 'text', text, marks } : { type: 'text', text })
const p = (...content) => ({ type: 'paragraph', content })
const doc = (...content) => ({ type: 'doc', content })
const link = href => [{ type: 'link', attrs: { href } }]

const defs = {
  guest_name: { key: 'guest_name', type: 'text' },
  manage_link: { key: 'manage_link', type: 'link' },
  notes: { key: 'notes', type: 'multiline' },
  allergy_note: { key: 'allergy_note', type: 'text', maybe_empty: true },
}
const ctx = (values = {}) => ({ values: { guest_name: 'Bob', manage_link: 'https://site.test/manage/abc', ...values }, defs, origin: 'https://site.test', colour: '#222222', linkColour: '#630812', size: 15 })

const TAGS = ['p', 'h2', 'h3', 'strong', 'em', 'u', 'a', 'ul', 'ol', 'li', 'br']

// Everything the tree holds, as JSON: what the sanitiser must have dropped can't be in it.
const nasty = doc(
  { type: 'script', content: [t('alert(1)')] },
  { type: 'html', content: [t('<b>raw</b>')] },
  { type: 'image', attrs: { src: 'https://evil.test/x.png' } },
  { type: 'paragraph', attrs: { style: 'color:red', class: 'x', onclick: 'alert(1)' }, content: [
    { type: 'text', text: 'styled', marks: [{ type: 'bold', attrs: { style: 'x', onclick: 'y' } }] },
    { type: 'image', attrs: { src: 'x' } },
    { type: 'field', attrs: { key: 'x" onload="alert(1)' } },
    { type: 'field', attrs: { key: 'guest_name', onclick: 'y' } },
  ] },
  { type: 'heading', attrs: { level: 1, style: 'x' }, content: [t('Big')] },
  { type: 'heading', attrs: { level: 4 }, content: [t('Small')] },
  p(t('a', link('javascript:alert(1)')), t('b', link('JaVaScRiPt:alert(1)')), t('c', link(' javascript:alert(1)')),
    t('d', link('java&#x09;script:alert(1)')), t('e', link('data:text/html;base64,PHNjcmlwdD4=')), t('f', link('vbscript:msgbox(1)'))),
  p(t('struck', [{ type: 'strike' }]), t('kept')),
)

test('the sanitiser drops what the allow-list does not name, with its content', () => {
  const clean = cleanRichText(nasty)
  const json = JSON.stringify(clean)
  for (const bad of ['script', 'vbscript', 'data:', 'alert(1)', '<b>raw</b>', '"image"', 'evil.test', '"style"', '"class"', 'onclick', 'onload', 'struck', 'strike']) {
    assert.ok(!json.includes(bad), bad + ' is gone')
  }
  // Every node and mark is on the allow-list, with only the attributes it makes.
  const walk = n => {
    assert.ok(RICH_TEXT.nodes.includes(n.type), n.type)
    if (n.attrs) {
      const keys = Object.keys(n.attrs)
      if (n.type === 'heading') assert.deepEqual(keys, ['level'])
      else assert.deepEqual(keys, ['key'])
    }
    for (const m of n.marks || []) {
      assert.ok(RICH_TEXT.marks.includes(m.type), m.type)
      if (m.attrs) assert.deepEqual(Object.keys(m.attrs), ['href'])
    }
    for (const c of n.content || []) walk(c)
  }
  walk(clean)
  // Headings 1 and 4 become 2 and 3; the field with a bad key is gone, the good one kept.
  const levels = clean.content.filter(n => n.type === 'heading').map(n => n.attrs.level)
  assert.deepEqual(levels, [2, 3])
  assert.deepEqual(richTextParts(clean).fields, ['guest_name'])
  assert.ok(json.includes('"kept"'))
})

test('refused links are drawn as words, never as an href', () => {
  const html = richTextHtml(nasty, ctx())
  assert.ok(!/javascript:/i.test(html) && !/vbscript:/i.test(html) && !/data:/i.test(html), html)
  assert.ok(!/<a /.test(html), 'no link survives')
  for (const w of ['a', 'b', 'c', 'd', 'e', 'f']) assert.ok(html.includes('>' + w) || html.includes(w + '<') || html.includes(w), w)
  for (const href of ['javascript:alert(1)', 'JaVaScRiPt:x', ' javascript:x', 'java&#x09;script:x', 'data:text/html,x', 'vbscript:x']) {
    assert.equal(resolveLink(href, ctx()), null, href)
  }
})

test('the HTML holds only the eleven tags, no handlers and no style but the writer\'s own', () => {
  const html = richTextHtml(nasty, ctx())
  for (const [, tag] of html.matchAll(/<\/?([a-z0-9]+)/gi)) assert.ok(TAGS.includes(tag.toLowerCase()), tag)
  assert.ok(!/\son[a-z]+=/i.test(html), 'no on...= handler')
  assert.ok(!/class=/.test(html))
  for (const [, style] of html.matchAll(/style="([^"]*)"/g)) assert.ok(!/color:red/.test(style), style)
})

test('a value is escaped in HTML and printed as typed in plain text', () => {
  const d = doc(p(t('Hi '), { type: 'field', attrs: { key: 'guest_name' } }))
  const evil = '<img src=x onerror=alert(1)>'
  const html = richTextHtml(d, ctx({ guest_name: evil }))
  assert.ok(html.includes('&lt;img src=x onerror=alert(1)&gt;'), html)
  assert.ok(!html.includes('<img'))
  assert.equal(richTextPlain(d, ctx({ guest_name: evil })), 'Hi ' + evil)
  assert.equal(esc('& < > " \''), '&amp; &lt; &gt; &quot; &#39;')
})

test('plain text: no tags, words (address), list markers, breaks kept', () => {
  const d = doc(
    { type: 'heading', attrs: { level: 2 }, content: [t('Welcome', [{ type: 'bold' }])] },
    p(t('Manage it '), t('here', link('{manage_link}')), t(' or see '), t('the menu', link('/menu'))),
    p(t('Line one'), { type: 'hardBreak' }, t('line two')),
    { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('first'))] }, { type: 'listItem', content: [p(t('second'))] }] },
    { type: 'orderedList', content: [{ type: 'listItem', content: [p(t('one'))] }, { type: 'listItem', content: [p(t('two'))] }] },
    p({ type: 'field', attrs: { key: 'notes' } }),
  )
  const text = richTextPlain(d, ctx({ notes: 'Window seat\nHigh chair' }))
  assert.ok(!/[<>]/.test(text), text)
  assert.equal(text, [
    'Welcome',
    'Manage it here (https://site.test/manage/abc) or see the menu (https://site.test/menu)',
    'Line one\nline two',
    '- first\n- second',
    '1. one\n2. two',
    'Window seat\nHigh chair',
  ].join('\n\n'))
  // The HTML: the link field and the site path made absolute, a multiline value's breaks as <br>.
  const html = richTextHtml(d, ctx({ notes: 'Window seat\nHigh chair' }))
  assert.ok(html.includes('href="https://site.test/manage/abc"'))
  assert.ok(html.includes('href="https://site.test/menu"'))
  assert.ok(html.includes('Window seat<br>High chair'))
})

test('an empty text node is dropped; an empty paragraph is &nbsp; in HTML and a blank line in text', () => {
  const clean = cleanRichText(doc(p(t(''), t('x')), p()))
  assert.deepEqual(clean.content[0], p(t('x')))
  assert.deepEqual(cleanRichText(doc()), doc({ type: 'paragraph' }))
  const d = doc(p(t('a')), p(), p(t('b')))
  assert.ok(richTextHtml(d, ctx()).includes('>&nbsp;</p>'))
  assert.equal(richTextPlain(d, ctx()), 'a\n\n\nb')
})

test('every h2, h3, p, ul, ol and li carries its font, colour and line-height', () => {
  const d = doc(
    { type: 'heading', attrs: { level: 2 }, content: [t('Large')] },
    { type: 'heading', attrs: { level: 3 }, content: [t('Small')] },
    p(t('words')),
    { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('item'))] }] },
    { type: 'orderedList', content: [{ type: 'listItem', content: [p(t('item'))] }] },
  )
  const html = richTextHtml(d, ctx())
  for (const tag of ['h2', 'h3', 'p', 'ul', 'ol', 'li']) {
    const opens = [...html.matchAll(new RegExp('<' + tag + '( [^>]*)?>', 'g'))]
    assert.ok(opens.length, tag)
    for (const [open] of opens) {
      assert.match(open, /font-family:Arial, Helvetica, sans-serif/, open)
      assert.match(open, /color:#222222/, open)
      assert.match(open, /line-height:/, open)
      assert.match(open, /margin:/, open)
    }
  }
})

test('a nested list is lifted a level; a list item holds paragraphs only', () => {
  const nested = doc({ type: 'bulletList', content: [
    { type: 'listItem', content: [p(t('a')), { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('b'))] }] }, { type: 'heading', attrs: { level: 2 }, content: [t('x')] }] },
    { type: 'listItem', content: [p(t('c'))] },
  ] })
  const clean = cleanRichText(nested)
  assert.deepEqual(clean.content[0].content.map(it => it.content[0].content[0].text), ['a', 'b', 'c'])
  assert.ok(!JSON.stringify(clean).includes('"x"'))
})

test('limits cut the tree: characters and nodes', () => {
  const long = doc(p(t('x'.repeat(50))), p(t('y'.repeat(50))))
  const cut = cleanRichText(long, { maxChars: 60 })
  assert.equal(richTextParts(cut).chars, 60)
  const many = doc(...Array.from({ length: 30 }, () => p(t('z'))))
  assert.ok(richTextParts(cleanRichText(many, { maxNodes: 10 })).nodes <= 10)
})

test('a line holding an empty maybe_empty field is left out of HTML and text (H13)', () => {
  const d = doc(p(t('Hello')), p(t('Allergies: '), { type: 'field', attrs: { key: 'allergy_note' } }),
    { type: 'bulletList', content: [{ type: 'listItem', content: [p({ type: 'field', attrs: { key: 'allergy_note' } })] }] })
  const html = richTextHtml(d, ctx({ allergy_note: '' }))
  assert.ok(!html.includes('Allergies') && !html.includes('<ul'), html)
  assert.equal(richTextPlain(d, ctx({ allergy_note: '' })), 'Hello')
  assert.ok(richTextHtml(d, ctx({ allergy_note: 'Nuts' })).includes('Allergies: Nuts'))
})

test('a link field names a link: a text field or an empty value gives words', () => {
  assert.equal(resolveLink('{manage_link}', ctx()), 'https://site.test/manage/abc')
  assert.equal(resolveLink('{guest_name}', ctx()), null)
  assert.equal(resolveLink('{manage_link}', ctx({ manage_link: '' })), null)
  assert.equal(resolveLink('{manage_link}', ctx({ manage_link: 'javascript:alert(1)' })), null)
  assert.equal(resolveLink('example.com/menu', ctx()), 'https://example.com/menu')
  assert.equal(resolveLink('mailto:hi@example.com', ctx()), 'mailto:hi@example.com')
  assert.equal(resolveLink('/menu', { ...ctx(), origin: '' }), null)
})
