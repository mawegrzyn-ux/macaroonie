// Pepper's words in the email designer (shared/emailAssist.js; the Pepper
// assist spec 7.3, 7.5.2 and 7.6.1): the markup and its escapes, the field
// rules, the empty, length, fact and join checks, and the keep rule on what
// a guest is sure to see. Pure: no model, no database.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ASSIST_SCOPES, ASSIST_TYPES, ASSIST_PICKS, BRIEF_MAX, TOKENS_MAX, addToBrief,
  assistBoxes, assistData, detailLabels, docToWords, wordsToDoc, cleanLine, briefLinks, factTokens, shown, applyWords, boxName,
} from '../emailAssist.js'
import { cleanRichText, RICH_TEXT } from '../emailRichText.js'
import { fieldMap, flatBlocks, richText } from '../emailDesign.js'
import { KIND_LIST, kindOf } from '../emails/index.js'

const t = (text, marks) => (marks ? { type: 'text', text, marks } : { type: 'text', text })
const f = (key, marks) => (marks ? { type: 'field', attrs: { key }, marks } : { type: 'field', attrs: { key } })
const p = (...content) => (content.length ? { type: 'paragraph', content } : { type: 'paragraph' })
const h = (level, ...content) => ({ type: 'heading', attrs: { level }, content })
const br = { type: 'hardBreak' }
const ul = (...items) => ({ type: 'bulletList', content: items.map(c => ({ type: 'listItem', content: c })) })
const ol = (...items) => ({ type: 'orderedList', content: items.map(c => ({ type: 'listItem', content: c })) })
const doc = (...content) => ({ type: 'doc', content })
const B = [{ type: 'bold' }], I = [{ type: 'italic' }], U = [{ type: 'underline' }]
const L = href => [{ type: 'link', attrs: { href } }]

const booking = kindOf('booking.confirmation')
const cancelled = kindOf('order.cancelled')
const defs = fieldMap(booking.fields)

// A tree as the reader gives it back: cleaned, underline gone, a list item's
// paragraphs as line breaks, marks in one order and text nodes with the same
// marks joined (7.3.2: the round trip holds apart from these).
function norm(d) {
  const order = m => RICH_TEXT.marks.indexOf(m.type)
  const inline = list => {
    const out = []
    for (const n of list || []) {
      const marks = (n.marks || []).filter(m => m.type !== 'underline').sort((a, b) => order(a) - order(b))
      const last = out[out.length - 1]
      if (n.type === 'text' && last?.type === 'text' && JSON.stringify(last.marks || []) === JSON.stringify(marks)) { last.text += n.text; continue }
      const { marks: _, ...rest } = n
      out.push(marks.length ? { ...rest, marks } : rest)
    }
    return out
  }
  const block = b => {
    if (b.type === 'bulletList' || b.type === 'orderedList') {
      return { type: b.type, content: b.content.map(it => {
        const content = inline(it.content.flatMap((q, j) => (j ? [br, ...(q.content || [])] : (q.content || []))))
        return { type: 'listItem', content: [content.length ? { type: 'paragraph', content } : { type: 'paragraph' }] }
      }) }
    }
    const content = inline(b.content)
    return content.length ? { ...b, content } : (({ content: _, ...rest }) => rest)(b)
  }
  return cleanRichText(d).content.map(block)
}

// The round trip through the markup, with refs for typed links.
function roundTrip(d, kindDefs = defs) {
  const refs = new Map(), links = {}
  const linkRef = href => { if (!refs.has(href)) { refs.set(href, 'L' + (refs.size + 1)); links['L' + refs.size] = href } return refs.get(href) }
  const words = docToWords(d, linkRef)
  const back = wordsToDoc(words, { defs: kindDefs, links })
  return { words, back: cleanRichText(back.doc), notes: back.notes }
}

const draftOf = (kind, over = {}) => ({ subject: kind.builtIn.subject, preheader: kind.builtIn.preheader, design: structuredClone(kind.builtIn.design), ...over })
const block = (id, type, data) => ({ id, type, data })
const textBlock = (id, d) => block(id, 'text', { doc: d, size: 15, align: 'left', colour: 'text' })
const heading = (id, text) => block(id, 'heading', { text, size: 26, align: 'left', colour: 'text' })
const button = (id, label, link) => block(id, 'button', { label, link, style: 'filled', colour: 'primary', align: 'center', full_width: false })
const design = (...blocks) => ({ v: 1, blocks })
const answer = (...pairs) => ({ boxes: pairs.map(([ref, words]) => ({ ref, words })) })
const blockOf = (proposal, id) => flatBlocks(proposal.design.blocks).find(b => b.id === id)

// ── Constants and the brief ─────────────────────────────────

test('the scopes, the block types, the brief and the token cap', () => {
  assert.deepEqual([...ASSIST_SCOPES], ['block', 'email'])
  assert.deepEqual([...ASSIST_TYPES], ['text', 'footer'])
  assert.equal(BRIEF_MAX, 500)
  assert.equal(TOKENS_MAX, 16000)
  assert.deepEqual(ASSIST_PICKS.map(x => x.label), ['Friendlier', 'Shorter', 'More formal', 'Fix the spelling'])
  assert.equal(ASSIST_PICKS[0].words, 'Make it friendlier and more personal.')
  assert.equal(ASSIST_PICKS[3].words, 'Fix the spelling, grammar and punctuation only. Change nothing else.')
})

test('a quick word adds its sentence to the brief, once, never past BRIEF_MAX', () => {
  assert.equal(addToBrief('', 'Make it shorter.'), 'Make it shorter.')
  assert.equal(addToBrief('mention parking', 'Make it shorter.'), 'mention parking. Make it shorter.')
  assert.equal(addToBrief('Mention parking!  ', 'Make it shorter.'), 'Mention parking! Make it shorter.')
  assert.equal(addToBrief('Make it shorter.', 'Make it shorter.'), 'Make it shorter.')
  const long = 'x'.repeat(490)
  assert.equal(addToBrief(long, 'Make it shorter.'), long)
})

// ── The markup's round trip ─────────────────────────────────

test('round trip: every built-in text and footer of every kind', () => {
  for (const kind of KIND_LIST) {
    const kd = fieldMap(kind.fields)
    for (const b of flatBlocks(kind.builtIn.design.blocks)) {
      if (b.type !== 'text' && b.type !== 'footer') continue
      const { back, notes } = roundTrip(b.data.doc, kd)
      assert.deepEqual(norm(back), norm(b.data.doc), kind.id + ' ' + b.id)
      assert.deepEqual(notes, [], kind.id + ' ' + b.id)
    }
  }
})

test('round trip: a doc holding every part of the markup', () => {
  const d = doc(
    p(t('Hello '), f('guest_name'), t(', welcome.')),
    p(),
    p(t('Line one'), br, t('line two'), br, br, t('after a gap')),
    p(br, t('starts with a break')),
    p(t('ends with a break'), br),
    h(2, t('Big heading '), f('venue_name')),
    h(3, t('Small heading')),
    ul([p(t('first'))], [p(t('second '), t('bold', B))]),
    ul([p(t('next list, same type'))]),
    ol([p(t('one'))], [p(t('two'))]),
    ol([p(t('another numbered list'))]),
    ul([p(t('an item')), p(t('its second paragraph'))]),
    p(t('Some '), t('bold', B), t(' and '), t('italic', I), t(' and '), t('both', [...B, ...I]), t('.')),
    p(t('See '), t('our menu', L('https://x.example/menu')), t(' or '), t('manage it', L('{manage_link}')), t('.')),
    p(t('Braces { and } and [brackets] and a back\\slash and a * star and an _under_score.')),
    p(t('Call '), t('us', [...B, ...L('tel:+442079460958')]), t(' now.')),
  )
  const { words, back, notes } = roundTrip(d)
  assert.deepEqual(norm(back), norm(d), words)
  assert.deepEqual(notes, [])
  // Two lists of one type next to each other alternate their markers.
  assert.match(words, /^- first$/m)
  assert.match(words, /^\* next list, same type$/m)
  assert.match(words, /^1\. one$/m)
  assert.match(words, /^1\) another numbered list$/m)
  // The item's second paragraph is a line break in the item.
  assert.match(words, /- an item\n {2}its second paragraph/)
})

test('round trip: words that look like markup stay words', () => {
  for (const w of ['- 10% off on Mondays', '1. Arrive early', '## Specials', 'A [b] c', 'first_last', '**', '\\', '# not a heading', '* not a list', '2026. A good year', ' starts with a space', '{guest_name} as words']) {
    const d = doc(p(t(w)))
    const { words, back } = roundTrip(d)
    assert.deepEqual(norm(back), norm(d), JSON.stringify(w) + ' as ' + JSON.stringify(words))
  }
  // "- 10% off" is a paragraph, not a list, after Fix the spelling.
  assert.equal(docToWords(doc(p(t('- 10% off on Mondays')))), '\\- 10% off on Mondays')
  assert.equal(docToWords(doc(p(t('1. Arrive early')))), '1\\. Arrive early')
  assert.equal(docToWords(doc(p(t('## Specials')))), '\\## Specials')
  assert.equal(docToWords(doc(p(t('first_last')))), 'first\\_last')
  assert.equal(docToWords(doc(p())), '\\')
})

test('round trip: underline goes, and italic inside a word is written without it', () => {
  const d = doc(p(t('Please '), t('read', U), t(' this.')))
  assert.equal(docToWords(d), 'Please read this.')
  const mid = doc(p(t('in'), t('side', I), t(' word')))
  assert.equal(docToWords(mid), 'inside word')
  // Italic that ends in a space (a double-click selection) keeps its italic:
  // the space goes outside the underscores, and reads back drawn the same.
  const trail = doc(p(t('Your table at '), f('venue_name'), t(' is '), t('really ', I), t('confirmed.')))
  assert.equal(docToWords(trail), 'Your table at {venue_name} is _really_ confirmed.')
  assert.deepEqual(norm(wordsToDoc(docToWords(trail), { defs }).doc), norm(doc(p(t('Your table at '), f('venue_name'), t(' is '), t('really', I), t(' confirmed.')))))
  const both = doc(p(t('A'), t(' bold move ', I), t('here')))
  assert.equal(docToWords(both), 'A _bold move_ here')
})

// ── Reading the model's markup (7.3.2, 7.3.3) ───────────────

test('wordsToDoc: blocks, lists and breaks', () => {
  const { doc: d } = wordsToDoc('First line\nsecond line\n\n\\\n\n## Head\n### Small\n# One hash\n\n- a\n- b\n\n- c\n* d\n1. x\n1) y\n  more of y\nAfter', { defs })
  const c = cleanRichText(d).content
  assert.deepEqual(c[0], p(t('First line'), br, t('second line')))
  assert.deepEqual(c[1], p())
  assert.deepEqual(c[2], h(2, t('Head')))
  assert.deepEqual(c[3], h(3, t('Small')))
  assert.deepEqual(c[4], h(2, t('One hash')))
  // A blank line doesn't end a list; a change of marker does.
  assert.deepEqual(c[5], ul([p(t('a'))], [p(t('b'))], [p(t('c'))]))
  assert.deepEqual(c[6], ul([p(t('d'))]))
  assert.deepEqual(c[7], ol([p(t('x'))]))
  assert.deepEqual(c[8], ol([p(t('y'), br, t('more of y'))]))
  assert.deepEqual(c[9], p(t('After')))
})

test('wordsToDoc: bold, italic only at word edges, escapes, braces', () => {
  const read = w => cleanRichText(wordsToDoc(w, { defs }).doc).content[0]
  assert.deepEqual(read('a **b** c'), p(t('a '), t('b', B), t(' c')))
  assert.deepEqual(read('a ** b'), p(t('a ** b')))
  assert.deepEqual(read('an _italic_ word'), p(t('an '), t('italic', I), t(' word')))
  assert.deepEqual(read('first_last_name'), p(t('first_last_name')))
  assert.deepEqual(read('**_both_**'), p(t('both', [...B, ...I])))
  assert.deepEqual(read('\\*\\*not bold\\*\\* \\_nor italic\\_ \\[x\\] \\\\'), p(t('**not bold** _nor italic_ [x] \\')))
  assert.deepEqual(read('a { brace } and }'), p(t('a  and }')))
  assert.deepEqual(read('a {{ brace'), p(t('a {{ brace')))
  assert.deepEqual(read('\\{guest_name\\}'), p(t('{guest_name}')))
})

test('wordsToDoc: fields, link fields and refs, with their notes', () => {
  const links = { L1: 'https://x.example/menu' }
  const read = w => { const r = wordsToDoc(w, { defs, links }); return { c: cleanRichText(r.doc).content[0], notes: r.notes } }
  assert.deepEqual(read('Hi {guest_name}').c, p(t('Hi '), f('guest_name')))
  assert.deepEqual(read('Hi {{guest_name}}').c, p(t('Hi '), f('guest_name')))
  assert.deepEqual(read('Hi {{ guest_name }}').c, p(t('Hi '), f('guest_name')))
  assert.deepEqual(read('Hi { guest_name }').c, p(t('Hi '), f('guest_name')))
  assert.deepEqual(read('See [our menu](L1)').c, p(t('See '), t('our menu', L('https://x.example/menu'))))
  assert.deepEqual(read('[Manage **it**]({manage_link})').c, p(t('Manage ', L('{manage_link}')), t('it', [...B, ...L('{manage_link}')])))
  assert.deepEqual(read('[Hi {guest_name}]({{manage_link}})').c, p(t('Hi ', L('{manage_link}')), f('guest_name', L('{manage_link}'))))

  let r = read('[x](L9)')
  assert.deepEqual(r.c, p(t('x')))
  assert.deepEqual(r.notes, ['Pepper linked to an address that isn\'t in the email, so those words have no link.'])
  r = read('[x](https://evil.example)')
  assert.deepEqual(r.c, p(t('x')))
  assert.deepEqual(r.notes, ['Pepper linked to an address that isn\'t in the email, so those words have no link.'])
  r = read('[x]({guest_name})')
  assert.deepEqual(r.c, p(t('x')))
  assert.deepEqual(r.notes, ['{guest_name} is words, not a link, so those words have no link.'])
  r = read('Hi {Guest Name}, {discount_code} and {{discount}}.')
  assert.deepEqual(r.c, p(t('Hi ,  and .')))
  assert.deepEqual(r.notes, [
    '{Guest Name} isn\'t a field in this email, so it was left out.',
    '{discount_code} isn\'t a field in this email, so it was left out.',
    '{discount} isn\'t a field in this email, so it was left out.',
  ])
  r = read('Manage at {manage_link}')
  assert.deepEqual(r.c, p(t('Manage at ')))
  assert.deepEqual(r.notes, ['{manage_link} is a link, so it was left out of the words: put it on words with the link button.'])
  // A field's key can't reach Object's own members.
  r = read('{constructor} {__proto__}')
  assert.deepEqual(r.notes.length, 2)
})

test('wordsToDoc: control and invisible characters are gone, and markup never makes another node', () => {
  const r = wordsToDoc('a\u200bb\ufeffc\u2060d\u0007e\u00a0f\u2028g\th', { defs })
  assert.deepEqual(cleanRichText(r.doc).content[0], p(t('abcde f'), br, t('g h')))
  const raw = wordsToDoc('<script>alert(1)</script> <b>x</b>', { defs }).doc
  assert.deepEqual(cleanRichText(raw).content, [p(t('<script>alert(1)</script> <b>x</b>'))])
  const types = new Set()
  const walk = n => { types.add(n.type); (n.content || []).forEach(walk) }
  walk(wordsToDoc('## a\n\n- b\n1. c\n\n**d** _e_ [f](L1) {guest_name}\nx', { defs, links: { L1: '/menu' } }).doc)
  for (const ty of types) assert.ok(RICH_TEXT.nodes.includes(ty), ty)
})

// ── One-line boxes ──────────────────────────────────────────

test('cleanLine: fields kept, {{key}} is the field, a brace stays a brace', () => {
  assert.deepEqual(cleanLine('Hi {{guest_name}}, see you {booking_date}', { defs }), { text: 'Hi {guest_name}, see you {booking_date}', notes: [] })
  assert.deepEqual(cleanLine('**Big** [news](L1) \\{x\\} and { lone', { defs }), { text: 'Big news {{x}} and {{ lone', notes: [] })
  assert.deepEqual(cleanLine('  two\nlines\t here  ', { defs }), { text: 'two lines here', notes: [] })
  assert.deepEqual(cleanLine('**', { defs }), { text: '', notes: [] })
})

test('cleanLine: a link field, a field not in the kind, a subject field outside subject_fields', () => {
  assert.deepEqual(cleanLine('Manage {manage_link} now', { defs }), {
    text: 'Manage now', notes: ['{manage_link} is a link, so it was left out of the words: put it on words with the link button.'],
  })
  assert.deepEqual(cleanLine('{discount_code} off', { defs }), { text: 'off', notes: ['{discount_code} isn\'t a field in this email, so it was left out.'] })
  const made = { fields: booking.fields, subject_fields: ['brand'] }
  assert.deepEqual(cleanLine('Hi {guest_name} from {brand}', { defs: fieldMap(made.fields), only: made.subject_fields }), {
    text: 'Hi from {brand}', notes: ['{guest_name} can\'t go in this email\'s subject, so it was left out.'],
  })
})

test('cleanLine: a new maybe_empty field is dropped from a heading, one it had is kept', () => {
  assert.deepEqual(cleanLine('Table {table_label}', { defs, empties: false, had: [] }), {
    text: 'Table', notes: ['{table_label} can be empty, so it was left out of the heading (an empty field there hides the block).'],
  })
  assert.deepEqual(cleanLine('Your table {table_label}', { defs, empties: false, had: ['table_label'] }), { text: 'Your table {table_label}', notes: [] })
  assert.equal(cleanLine('Go {table_label}', { defs, empties: false, box: 'the button\'s words' }).notes[0],
    '{table_label} can be empty, so it was left out of the button\'s words (an empty field there hides the block).')
})

// ── Addresses and facts ─────────────────────────────────────

test('briefLinks: web, mailto:, tel: and site paths; never javascript: or data:', () => {
  const links = briefLinks('Link (https://x.example/menu), mail mailto:hi@x.example, call tel:+442079460958, see /p/about. Not javascript:alert(1) or data:text/html,x or /')
  assert.deepEqual(links.map(l => l.href), ['https://x.example/menu', 'mailto:hi@x.example', 'tel:+442079460958', '/p/about'])
  assert.equal(links[0].typed, 'https://x.example/menu')
  assert.deepEqual(briefLinks('the same https://a.example and https://a.example'), [{ typed: 'https://a.example', href: 'https://a.example' }])
  // A bare domain only with a lower-case ending: a missing space after a full stop, or a name, stays words.
  assert.deepEqual(briefLinks('Mention our new Sunday brunch.Parking is at the back, e.g. by the bins. Ask Mr.Smith'), [])
  assert.deepEqual(briefLinks('See ThaiGarden.co.uk or www.Example.COM').map(l => l.href), ['https://ThaiGarden.co.uk', 'https://www.Example.COM'])
})

test('factTokens: addresses, phone numbers and amounts, and nothing in ordinary words', () => {
  const keys = text => factTokens(text).map(x => x.kind + ' ' + x.key)
  assert.deepEqual(keys('https://x.example/a'), ['address web:x.example/a'])
  assert.deepEqual(keys('visit thaigarden.co.uk.'), ['address web:thaigarden.co.uk'])
  assert.deepEqual(keys('(www.x.example)'), ['address web:x.example'])
  assert.deepEqual(keys('hello@x.example'), ['address mail:hello@x.example'])
  assert.deepEqual(keys('Call +44 20 7946 0958 today'), ['address tel:442079460958'])
  assert.deepEqual(keys('We have refunded £24.50'), ['amount £24.50'])
  assert.deepEqual(keys('10% off'), ['amount 10%'])
  for (const words of ['We hold tables for 15 minutes', '19:30', 'Friday 15 May', 'e.g.', 'a.m. and p.m.', 'Order #42', 'first_last']) assert.deepEqual(factTokens(words), [], words)
  // Phone numbers with dots or a slash; dates and times are none.
  assert.deepEqual(keys('Call us on 020.7946.0958'), ['address tel:02079460958'])
  assert.deepEqual(keys('Appelez le 01.23.45.67.89'), ['address tel:0123456789'])
  assert.deepEqual(keys('Ruf an: 030/12345678'), ['address tel:03012345678'])
  for (const words of ['On 15.05.2026 at 19.30', 'On 15/05/2026', 'On 2026-05-15', 'Open 12.00-22.00', 'From 12.00 - 15.00']) assert.deepEqual(factTokens(words), [], words)
  // Amounts with the currency after the number, and currency codes, as one key.
  for (const words of ['We refunded 24,50 €.', 'We refunded 24.50 EUR.', 'Refunded €24.50']) assert.deepEqual(keys(words), ['amount €24.50'], words)
  for (const words of ['Refund: GBP 24.50', '24.50 GBP back', '£24.50']) assert.deepEqual(keys(words), ['amount £24.50'], words)
  assert.deepEqual(keys('A £1,000 deposit'), ['amount £1000'])
  assert.deepEqual(keys('10,5 % off'), ['amount 10.50%'])
  // A missing space after a full stop is no address.
  assert.deepEqual(factTokens('See you soon.Thanks for booking'), [])
  assert.deepEqual(keys('Book at ThaiGarden.co.uk'), ['address web:thaigarden.co.uk'])
})

// ── The boxes ───────────────────────────────────────────────

const sectioned = () => design(
  heading('h1', 'Hello {guest_name}'),
  textBlock('t1', doc(p(t('See '), t('our menu', L('https://x.example/menu')), t(' and '), t('the menu again', L('https://x.example/menu'))))),
  block('c1', 'columns', { columns: [
    { id: 'col1', blocks: [textBlock('t2', doc(p(t('In a section')))), button('b1', 'Book', '{manage_link}')] },
    { id: 'col2', blocks: [block('i1', 'image', { src: '/uploads/x/a.png', alt: 'A dish', width: 'full', align: 'center', link: '' })] },
  ], background: 'none', padding: 'medium' }),
  block('d1', 'details', { heading: '', options: {} }),
  block('f1', 'footer', { doc: doc(p(t('Find us at '), t('our place', L('mailto:hi@x.example')))), legal: true, privacy_link: true, align: 'center' }),
)

test('assistBoxes: refs in flatBlocks() order, links once each, write per scope', () => {
  const draft = { subject: 'Hi {guest_name}', preheader: 'See you', design: sectioned() }
  const input = assistBoxes(draft, booking, { scope: 'email', brief: 'Add https://new.example/x and https://x.example/menu' })
  assert.deepEqual(input.boxes.map(b => [b.ref, b.where, b.block, b.type, b.inSection]), [
    ['subject', 'subject', null, 'line', false],
    ['preheader', 'preheader', null, 'line', false],
    ['B1', 'block', 'h1', 'heading', false],
    ['B2', 'block', 't1', 'text', false],
    ['B3', 'block', 't2', 'text', true],
    ['B4', 'block', 'b1', 'button', true],
    ['B5', 'block', 'f1', 'footer', false],
  ])
  assert.deepEqual(input.write, ['subject', 'preheader', 'B1', 'B2', 'B3', 'B4', 'B5'])
  // A typed address used twice is one ref; the brief's come after the design's.
  assert.deepEqual(input.links.map(l => [l.ref, l.href, l.kind, l.host, l.brief]), [
    ['L1', 'https://x.example/menu', 'web page', 'x.example', 'https://x.example/menu'],
    ['L2', 'mailto:hi@x.example', 'email', null, null],
    ['L3', 'https://new.example/x', 'web page', 'new.example', 'https://new.example/x'],
  ])
  assert.equal(input.boxes[3].words, 'See [our menu](L1) and [the menu again](L1)')
  assert.equal(input.boxes[5].words, 'Book')
  assert.equal(input.hasDetails, true)
  // No block id in any box's words.
  for (const id of ['h1', 't1', 't2', 'b1', 'f1', 'c1', 'col1', 'i1', 'd1']) for (const b of input.boxes) assert.ok(!b.words.includes(id), id)

  const one = assistBoxes(draft, booking, { scope: 'block', blockId: 't2', brief: 'x' })
  assert.deepEqual(one.write, ['B3'])
  assert.equal(assistBoxes(draft, booking, { scope: 'block', blockId: 'f1', brief: 'x' }).write[0], 'B5')
  for (const id of ['h1', 'b1', 'i1', 'd1', 'c1', 'nope']) assert.deepEqual(assistBoxes(draft, booking, { scope: 'block', blockId: id, brief: 'x' }), { error: 'block' }, id)
  assert.deepEqual(assistBoxes(draft, booking, { scope: 'lines' }), { error: 'scope' })
})

test('assistBoxes: the budget, and too many words to write in one go', () => {
  const draft = draftOf(booking)
  const one = assistBoxes(draft, booking, { scope: 'block', blockId: 'bc2', brief: 'x' })
  assert.equal(one.budget, 1000 + 100 + Math.ceil(one.boxes.find(b => b.ref === 'B2').words.length / 2))
  const all = assistBoxes(draft, booking, { scope: 'email', brief: 'x' })
  const chars = all.boxes.reduce((n, b) => n + b.words.length, 0)
  assert.equal(all.budget, 1000 + 100 * all.write.length + Math.ceil(chars / 2))
  const big = { ...draft, design: design(...Array.from({ length: 20 }, (_, i) => textBlock('t' + i, doc(p(t('w'.repeat(1500))))))) }
  assert.deepEqual(assistBoxes(big, booking, { scope: 'email', brief: 'x' }), { error: 'too_long' })
  // One of those texts on its own is fine.
  assert.ok(assistBoxes(big, booking, { scope: 'block', blockId: 't3', brief: 'x' }).budget <= 2100)
})

// ── What the model is given ─────────────────────────────────

// Every value a kind's sample holds that the model must never see.
function sampleValues(kind) {
  const out = []
  for (const fd of kind.fields) if (fd.example) out.push(String(fd.example))
  for (const v of Object.values(kind.sample?.fields || {})) out.push(String(v ?? ''))
  for (const part of kind.sample?.details || []) {
    for (const r of part.rows || []) out.push(String(r.value ?? ''))
    for (const li of part.lines || []) out.push(String(li.name ?? ''), String(li.amount ?? ''), ...(li.sub || []).map(String))
    for (const tot of part.totals || []) out.push(String(tot.amount ?? ''))
    if (part.code) out.push(String(part.code))
    if (part.value) out.push(String(part.value))
    if (part.text) out.push(...String(part.text).split('\n').map(s => s.trim()).filter(s => /\d/.test(s)))
  }
  return [...new Set(out.map(s => s.trim()).filter(s => s.length >= 6))]
}

test('assistData and detailLabels: every kind, no example, sample value or id', () => {
  for (const kind of KIND_LIST) {
    const draft = draftOf(kind)
    const input = assistBoxes(draft, kind, { scope: 'email', brief: 'Make it shorter.' })
    assert.ok(!input.error, kind.id)
    const data = assistData(kind, input, { brand: { name: 'Test Group' }, venue: kind.venue === false ? null : { name: 'Soho' } })
    const json = JSON.stringify(data)
    assert.equal(data.email.label, kind.label)
    assert.equal(data.email.group, kind.group)
    assert.deepEqual(data.write, input.write)
    assert.ok(data.fields.every(x => Object.keys(x).join() === 'key,label,type,may_be_empty' && ['words', 'link'].includes(x.type)), kind.id)
    if (kind.subject_fields) assert.deepEqual(data.subject_fields, kind.subject_fields)
    // The details' labels only go when the email draws its details.
    assert.equal(Array.isArray(data.details), input.hasDetails, kind.id + ' details')
    // What the kind's own words and labels say may be there; nothing from an example or the sample.
    const own = JSON.stringify([data.boxes.map(b => b.words), data.email, data.fields.map(x => x.label), data.details])
    for (const v of sampleValues(kind)) assert.ok(!json.includes(v) || own.includes(v), kind.id + ' sends ' + v)
    for (const b of flatBlocks(draft.design.blocks)) assert.ok(!json.includes('"' + b.id + '"'), kind.id + ' sends the id ' + b.id)
  }
  assert.deepEqual(detailLabels([
    { type: 'rows', rows: [{ label: 'Date', value: 'Friday' }, { label: 'Time', value: '19:30' }] },
    { type: 'lines', lines: [{ name: 'Pad thai', amount: '£9' }], totals: [] },
    { type: 'code', code: '482913', label: 'Your code', caption: 'Keep it safe' },
    { type: 'card', label: 'Gift voucher', value: '£50' },
    { type: 'pre', text: 'RECEIPT 42' },
    { type: 'chart', points: [1, 2] },
    null,
  ]), ['Date', 'Time', 'the order\'s items and totals', 'a code', 'Gift voucher', 'the receipt'])
})

test('assistData: a typed link goes as a ref with its kind, a web address with its host only', () => {
  const tenant = '0f1e2d3c-4b5a-6978-8897-a6b5c4d3e2f1'
  const draft = { subject: 'Hi', preheader: '', design: design(textBlock('t1', doc(p(
    t('Our '), t('menu', L('/uploads/' + tenant + '/media/menu.pdf')), t(' and '), t('secret', L('https://x.example/secret/path')),
  )))) }
  const input = assistBoxes(draft, booking, { scope: 'email', brief: 'Shorter' })
  const json = JSON.stringify(assistData(booking, input, { brand: { name: 'G' }, venue: { name: 'Soho' } }))
  assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-/i.test(json))
  assert.ok(!json.includes('/uploads/'))
  assert.ok(!json.includes('secret/path') && !json.includes('/secret'))
  assert.ok(json.includes('"host":"x.example"'))
  assert.ok(json.includes('{"ref":"L1","kind":"page or file on our site"}'))
  assert.ok(json.includes('"words":"Our [menu](L1) and [secret](L2)"'))
})

// ── The answer into a proposal ──────────────────────────────

test('applyWords: refs outside write and repeated refs are ignored, the same words are no change', () => {
  const draft = draftOf(booking)
  const input = assistBoxes(draft, booking, { scope: 'block', blockId: 'bc2', brief: 'Shorter' })
  const out = applyWords(draft, booking, answer(['B1', 'Not this'], ['B2', 'Booked at {venue_name}.'], ['B2', 'Not the second']), input)
  assert.deepEqual(out.changed, [{ ref: 'B2', where: 'block', block: 'bc2', type: 'text', name: 'the text "Your table at {venue_name} is..."' }])
  assert.deepEqual(blockOf(out.proposal, 'bc2').data.doc, doc(p(t('Booked at '), f('venue_name'), t('.'))))
  assert.equal(blockOf(out.proposal, 'bc1').data.text, draft.design.blocks[0].data.text)
  assert.deepEqual(out.notes, [])

  const same = applyWords(draft, booking, answer(['B2', input.boxes.find(b => b.ref === 'B2').words]), input)
  assert.deepEqual(same.changed, [])
  assert.deepEqual(same.notes, [])
  assert.deepEqual(same.proposal, { subject: draft.subject, preheader: draft.preheader, design: draft.design })
  // Not strings, not an object: nothing.
  assert.deepEqual(applyWords(draft, booking, { boxes: [{ ref: 'B2', words: 5 }, 'x', null] }, input).changed, [])
  assert.deepEqual(applyWords(draft, booking, 'nonsense', input).changed, [])
})

test('applyWords: too long and empty keep their words, with notes', () => {
  const draft = draftOf(booking)
  const input = assistBoxes(draft, booking, { scope: 'email', brief: 'x' })
  const long = applyWords(draft, booking, answer(['B2', 'w'.repeat(2001)], ['B1', 'h'.repeat(201)], ['subject', 's'.repeat(201)]), input)
  assert.deepEqual(long.changed, [])
  assert.deepEqual(long.notes, [
    'Pepper\'s words for the subject were too long, so it keeps its words.',
    'Pepper\'s words for the heading "You\'re booked, {guest_name}!" were too long, so it keeps its words.',
    'Pepper\'s words for the text "Your table at {venue_name} is..." were too long, so it keeps its words.',
  ])
  for (const words of ['', '  ', '**']) {
    const out = applyWords(draft, booking, answer(['B3', words]), input)
    assert.deepEqual(out.changed, [], JSON.stringify(words))
    assert.deepEqual(out.notes, ['Pepper left the button "View or manage your booking" empty, so it keeps its words.'])
  }
  const emptyText = applyWords(draft, booking, answer(['B2', '\\\n\n- \\']), input)
  assert.deepEqual(emptyText.notes, ['Pepper left the text "Your table at {venue_name} is..." empty, so it keeps its words.'])
})

test('applyWords: no new address, phone number or amount unless the email or the brief has it', () => {
  const draft = draftOf(booking)
  const input = assistBoxes(draft, booking, { scope: 'email', brief: 'Mention our new site' })
  const address = 'Pepper wrote an address or phone number that isn\'t in the email or what you asked for, so the text "Your table at {venue_name} is..." keeps its words.'
  for (const words of ['Book again at https://evil.example/x', 'Or at evil.example', 'Call 020 7946 0958', 'Write to us at hi@evil.example']) {
    const out = applyWords(draft, booking, answer(['B2', words]), input)
    assert.deepEqual(out.changed, [], words)
    assert.deepEqual(out.notes, [address], words)
  }
  const money = applyWords(draft, booking, answer(['B2', 'We have refunded £24.50.']), input)
  assert.deepEqual(money.notes, ['Pepper wrote a price or an offer that isn\'t in the email or what you asked for, so the text "Your table at {venue_name} is..." keeps its words.'])
  assert.deepEqual(applyWords(draft, booking, answer(['B4', 'Get 10% off next time.']), input).changed, [])

  // The same address, number or amount in the brief passes.
  const briefed = assistBoxes(draft, booking, { scope: 'email', brief: 'Add https://new.example/x, call 020 7946 0958, mention £24.50' })
  const ok = applyWords(draft, booking, answer(['B2', 'See new.example/x or call 020 7946 0958. £24.50 refunded.']), briefed)
  assert.deepEqual(ok.changed.map(c => c.ref), ['B2'])
  // A link's own address in the email (its host the model was given) passes too.
  const linked = { ...draft, design: design(textBlock('t1', doc(p(t('See '), t('our menu', L('https://x.example/menu')))))) }
  const li = assistBoxes(linked, booking, { scope: 'email', brief: 'x' })
  assert.deepEqual(applyWords(linked, booking, answer(['B1', 'Our [menu](L1) is at x.example']), li).changed.map(c => c.ref), ['B1'])
})

test('applyWords: the keep rule puts back a box that dropped a field or a link', () => {
  const draft = {
    subject: 'Your booking', preheader: 'See you soon.',
    design: design(
      heading('h1', 'You\'re booked'),
      textBlock('t1', doc(p(t('We expect you on '), f('booking_date'), t('.')))),
      textBlock('t2', doc(p(t('Change it '), t('here', L('{manage_link}')), t('.')))),
      textBlock('t3', doc(p(t('See '), t('our menu', L('https://x.example/menu')), t(' before you come.')))),
      textBlock('t4', doc(p(t('Doors open at '), f('booking_time'), t('.')))),
      textBlock('t5', doc(p(t('Hi '), f('discount_code'), t(' friend')))),
    ),
  }
  const input = assistBoxes(draft, booking, { scope: 'email', brief: 'Shorter' })
  // A dropped {manage_link} puts the box back.
  let out = applyWords(draft, booking, answer(['B3', 'Change it any time.']), input)
  assert.deepEqual(out.changed, [])
  assert.deepEqual(out.notes, ['Pepper left out {manage_link}, so the text "Change it here." keeps its words.'])
  // {booking_date} moved from a text to the heading is kept.
  out = applyWords(draft, booking, answer(['B1', 'Booked for {booking_date}'], ['B2', 'We expect you.']), input)
  assert.deepEqual(out.changed.map(c => c.ref), ['B1', 'B2'])
  assert.deepEqual(out.notes, [])
  // A chain: a field moved into a box that then goes back, so both go back.
  out = applyWords(draft, booking, answer(['B3', 'Change it at {booking_time}.'], ['B5', 'Doors open early.']), input)
  assert.deepEqual(out.changed, [])
  assert.deepEqual(out.notes, [
    'Pepper left out {manage_link}, so the text "Change it here." keeps its words.',
    'Pepper left out {booking_time}, so the text "Doors open at {booking_time}." keeps its words.',
  ])
  // A field that isn't the kind's (an error already) holds nothing back.
  out = applyWords(draft, booking, answer(['B6', 'Hi friend']), input)
  assert.deepEqual(out.changed.map(c => c.ref), ['B6'])
  // A dropped typed link puts the box back, with its note.
  out = applyWords(draft, booking, answer(['B4', 'See our menu before you come.']), input)
  assert.deepEqual(out.changed, [])
  assert.deepEqual(out.notes, ['Pepper left out the link on "our menu", so the text "See our menu before you come." keeps its words.'])
  // Moved to another text it stays.
  out = applyWords(draft, booking, answer(['B4', 'Come hungry.'], ['B2', 'We expect you on {booking_date}: see [the menu](L1).']), input)
  assert.deepEqual(out.changed.map(c => c.ref), ['B2', 'B4'])
})

test('applyWords: a thing moved where an empty field could hide it goes back', () => {
  const draft = {
    subject: 'Your booking', preheader: 'See you soon.',
    design: design(
      textBlock('t1', doc(p(t('Your table is at '), f('booking_time'), t('.')))),
      textBlock('t2', doc(p(t('Notes: '), f('guest_notes')))),
    ),
  }
  const input = assistBoxes(draft, booking, { scope: 'email', brief: 'x' })
  const out = applyWords(draft, booking, answer(['B1', 'Your table is booked.'], ['B2', 'Notes: {guest_notes} at {booking_time}']), input)
  assert.deepEqual(out.changed.map(c => c.ref), ['B2'])
  assert.deepEqual(out.notes, ['Pepper put {booking_time} where an empty field could hide it, so the text "Your table is at..." keeps its words.'])
  assert.deepEqual(blockOf(out.proposal, 't1'), draft.design.blocks[0])
  // shown(): t2 holds booking_time, not for sure; t1 for sure.
  const s = shown(out.proposal, booking, input.boxes)
  assert.ok(s.get('B2').holds.has('booking_time') && !s.get('B2').sure.has('booking_time'))
  assert.ok(s.get('B1').sure.has('booking_time'))
  assert.deepEqual([...s.get('B2').joins], ['guest_notes'])
})

test('applyWords: order.cancelled\'s built-in, the refund line merged into the apology goes back', () => {
  const draft = draftOf(cancelled)
  const input = assistBoxes(draft, cancelled, { scope: 'email', brief: 'Make it one text' })
  const out = applyWords(draft, cancelled, answer(
    ['subject', 'Sorry, order #{order_number} is cancelled'],
    ['B3', 'Sorry {guest_name}, we can\'t make your order. {cancel_reason} {refund_line}'],
    ['B4', ''],
    ['B5', ''],
  ), input)
  assert.deepEqual(out.changed.map(c => c.ref), ['subject'])
  assert.deepEqual(blockOf(out.proposal, 'ox3'), draft.design.blocks[2])
  assert.deepEqual(out.notes, [
    '{cancel_reason} can be empty, and then its whole line is left out, so it stays on a line of its own: the text "Sorry {guest_name}, we can\'t..." keeps its words.',
    'Pepper left the text "{cancel_reason}" empty, so it keeps its words.',
    'Pepper left the text "{refund_line}" empty, so it keeps its words.',
  ])
})

test('applyWords: words beside an empty field on booking.confirmation, and a join the person made', () => {
  const draft = draftOf(booking)
  const input = assistBoxes(draft, booking, { scope: 'email', brief: 'x' })
  const out = applyWords(draft, booking, answer(['B2', 'Your table at {venue_name} is confirmed. You told us: {guest_notes}']), input)
  assert.deepEqual(out.changed, [])
  assert.deepEqual(out.notes, ['{guest_notes} can be empty, and then its whole line is left out, so it stays on a line of its own: the text "Your table at {venue_name} is..." keeps its words.'])
  // On a line of its own it may go in.
  const own = applyWords(draft, booking, answer(['B2', 'Your table at {venue_name} is confirmed.\n\n{guest_notes}']), input)
  assert.deepEqual(own.changed.map(c => c.ref), ['B2'])
  // A heading that already read "Table {table_label}" keeps its join.
  const withTable = { ...draft, design: design(heading('h1', 'Table {table_label}'), ...structuredClone(draft.design.blocks.slice(1))) }
  const ti = assistBoxes(withTable, booking, { scope: 'email', brief: 'x' })
  const kept = applyWords(withTable, booking, answer(['B1', 'Your table: {table_label}']), ti)
  assert.deepEqual(kept.changed.map(c => c.ref), ['B1'])
  assert.equal(blockOf(kept.proposal, 'h1').data.text, 'Your table: {table_label}')
  // A heading that didn't have it can't take it.
  const none = applyWords(draft, booking, answer(['B1', 'Table {table_label} is yours, {guest_name}']), input)
  assert.equal(blockOf(none.proposal, 'bc1').data.text, 'Table is yours, {guest_name}')
  assert.deepEqual(none.notes, ['{table_label} can be empty, so it was left out of the heading (an empty field there hides the block).'])
})

test('applyWords: a subject field outside subject_fields, a link field in a line, underline', () => {
  const voucher = kindOf('voucher.own')
  const vd = draftOf(voucher)
  const vi = assistBoxes(vd, voucher, { scope: 'email', brief: 'x' })
  const v = applyWords(vd, voucher, answer(['subject', 'Your {brand} voucher, {holder_first_name}']), vi)
  assert.equal(v.proposal.subject, 'Your {brand} voucher,')
  assert.deepEqual(v.notes, ['{holder_first_name} can\'t go in this email\'s subject, so it was left out.'])

  const draft = { subject: 'Hi', preheader: '', design: design(textBlock('t1', doc(p(t('Please '), t('read', U), t(' this.'))))) }
  const input = assistBoxes(draft, booking, { scope: 'block', blockId: 't1', brief: 'Shorter' })
  const out = applyWords(draft, booking, answer(['B1', 'Read this.']), input)
  assert.deepEqual(out.changed.map(c => c.ref), ['B1'])
  assert.deepEqual(out.notes, ['Pepper\'s words for the text "Please read this." have no underlining: put it back with the U button if you want it.'])
})

test('applyWords: everything Pepper didn\'t write is exactly as sent, and the draft is not changed', () => {
  const draft = { subject: 'Hi {guest_name}', preheader: 'See you', design: sectioned(), venue_id: null, kind: 'booking.confirmation' }
  const sent = structuredClone(draft)
  const input = assistBoxes(draft, booking, { scope: 'email', brief: 'Shorter' })
  const out = applyWords(draft, booking, answer(
    ['subject', 'Hello {guest_name}'], ['B1', 'Welcome {guest_name}'], ['B3', 'In a **section**'], ['B4', 'Book a table'],
    ['B5', 'Find us at [our place](L2).'],
  ), input)
  assert.deepEqual(draft, sent)
  assert.deepEqual(out.changed.map(c => c.ref), ['subject', 'B1', 'B3', 'B4', 'B5'])
  assert.deepEqual(Object.keys(out.proposal), ['subject', 'preheader', 'design'])
  assert.equal(out.proposal.preheader, 'See you')
  const a = flatBlocks(out.proposal.design.blocks), b = flatBlocks(sent.design.blocks)
  assert.deepEqual(a.map(x => x.id), b.map(x => x.id))
  for (const id of ['t1', 'i1', 'd1']) assert.deepEqual(a.find(x => x.id === id), b.find(x => x.id === id), id)
  const btn = a.find(x => x.id === 'b1')
  assert.deepEqual({ ...btn.data, label: 'Book' }, b.find(x => x.id === 'b1').data)
  assert.equal(btn.data.label, 'Book a table')
  // The section and its columns are the same objects' copies, with the new words in.
  assert.equal(out.proposal.design.blocks[2].data.columns[1].id, 'col2')
  assert.equal(boxName(input.boxes[5]), 'the button "Book"')
  assert.equal(boxName(input.boxes[0]), 'the subject')
  assert.equal(boxName(input.boxes[1]), 'the inbox line')
})

test('applyWords: rich text from the model is cleaned, and a <script> stays words', () => {
  const draft = draftOf(booking)
  const input = assistBoxes(draft, booking, { scope: 'block', blockId: 'bc2', brief: 'x' })
  const out = applyWords(draft, booking, answer(['B2', '<script>alert(1)</script> at {venue_name}']), input)
  const d = blockOf(out.proposal, 'bc2').data.doc
  assert.deepEqual(d, doc(p(t('<script>alert(1)</script> at '), f('venue_name'))))
  assert.deepEqual(d, cleanRichText(d))
  // A text written as words with a field from the kind's builder reads the same.
  assert.deepEqual(norm(richText('Hi {guest_name}')), norm(wordsToDoc('Hi {guest_name}', { defs }).doc))
})

// ── The review's fixes (17 Dec 2026) ────────────────────────

test('a link whose words are its own address goes as [L1](L1): no address, path or id reaches the model, and its words come back', () => {
  const tenant = '3f2b7c1e-1d2a-4b5c-9e8f-0a1b2c3d4e5f'
  const upload = '/uploads/' + tenant + '/media/menu.pdf', web = 'https://x.example/secret/path'
  // What the link button writes with no words picked: the address as the words.
  const d = doc(p(t('See '), t(upload, L(upload)), t(' or '), t('x.example/secret/path', [...B, ...L(web)]), t('.')))
  const draft = { subject: 'Hi', preheader: '', design: design(textBlock('t1', d)) }
  const input = assistBoxes(draft, booking, { scope: 'block', blockId: 't1', brief: 'Make it shorter.' })
  assert.equal(input.boxes[2].words, 'See [L1](L1) or [**L2**](L2).')
  const json = JSON.stringify(assistData(booking, input, { brand: { name: 'G' }, venue: null }))
  assert.ok(!/[0-9a-f]{8}-[0-9a-f]{4}-/i.test(json), 'no id')
  assert.ok(!json.includes('/uploads/'), 'no upload path')
  assert.ok(!json.includes('secret'), 'no web path')
  assert.ok(json.includes('{"ref":"L2","kind":"web page","host":"x.example"}'))
  // Written back as sent: no change.
  const same = applyWords(draft, booking, answer(['B1', input.boxes[2].words]), input)
  assert.deepEqual([same.changed, same.notes], [[], []])
  // Kept in new words: the person's own words for each address come back, bold kept.
  const out = applyWords(draft, booking, answer(['B1', 'Our menu: [L1](L1), or [**l2**](L2).']), input)
  assert.deepEqual(out.notes, [])
  assert.deepEqual(norm(blockOf(out.proposal, 't1').data.doc), norm(doc(p(t('Our menu: '), t(upload, L(upload)), t(', or '), t('x.example/secret/path', [...B, ...L(web)]), t('.')))))
  // A ref written as its own words where the link had other words: the address is the words.
  const named = { subject: 'Hi', preheader: '', design: design(textBlock('t1', doc(p(t('See '), t('our story', L(web)))))) }
  const ni = assistBoxes(named, booking, { scope: 'block', blockId: 't1', brief: 'x' })
  const nw = applyWords(named, booking, answer(['B1', 'Read [L1](L1)']), ni)
  assert.deepEqual(norm(blockOf(nw.proposal, 't1').data.doc), norm(doc(p(t('Read '), t(web, L(web))))))
})

test('applyWords: a join the person made may be reworded, never grown into a sentence (pepper.booking_code)', () => {
  const code = kindOf('pepper.booking_code')
  // The greeting and the body in one text, as a person may type them.
  const draft = { subject: 'Your code', preheader: '', design: design(textBlock('t1', richText('Hi {guest_name},\n\nYour table is confirmed and we look forward to seeing you.'))) }
  const input = assistBoxes(draft, code, { scope: 'block', blockId: 't1', brief: 'Make it shorter.' })
  const merged = applyWords(draft, code, answer(['B1', 'Hi {guest_name}, your table is confirmed and we look forward to seeing you.']), input)
  assert.deepEqual(merged.changed, [])
  assert.deepEqual(merged.notes, ['{guest_name} can be empty, and then its whole line is left out, so Pepper may not put more words on its line: the text "Hi {guest_name}, Your table is..." keeps its words.'])
  // Reworded with a word or two more: kept (a guest with no name loses only the greeting).
  for (const words of ['Hello {guest_name}!\n\nYour table is confirmed.', 'Hi there {guest_name}, welcome!\n\nYour table is confirmed.']) {
    assert.deepEqual(applyWords(draft, code, answer(['B1', words]), input).changed.map(c => c.ref), ['B1'], words)
  }
  // Three more words is a sentence folded in.
  assert.deepEqual(applyWords(draft, code, answer(['B1', 'Hi {guest_name}, thanks for booking!\n\nYour table is confirmed.']), input).changed, [])
  // The built-in, the whole email: the next text's words folded into the greeting's text.
  const built = draftOf(code)
  const bi = assistBoxes(built, code, { scope: 'email', brief: 'Make it one text' })
  const folded = applyWords(built, code, answer(['B1', 'Hi {guest_name}, someone asked an AI assistant to change or cancel your booking at {venue_name}. Give it this code:']), bi)
  assert.deepEqual(folded.changed, [])
  assert.deepEqual(folded.notes, ['{guest_name} can be empty, and then its whole line is left out, so Pepper may not put more words on its line: the text "Hi {guest_name}," keeps its words.'])
  // shown(): the most words a line puts beside the field.
  assert.equal(shown(built, code, bi.boxes).get('B1').joinWords.get('guest_name'), 1)
})

test('applyWords: a field moved out of the opened email into the inbox line only goes back (order.cancelled)', () => {
  const draft = draftOf(cancelled)
  const input = assistBoxes(draft, cancelled, { scope: 'email', brief: 'x' })
  const out = applyWords(draft, cancelled, answer(['preheader', 'Sorry, we can\'t make your order. {refund_line}'], ['B5', 'We hope to see you again soon.']), input)
  assert.deepEqual(out.changed.map(c => c.ref), ['preheader'])
  assert.deepEqual(blockOf(out.proposal, 'ox5'), draft.design.blocks[4])
  assert.deepEqual(out.notes, ['Pepper put {refund_line} only in the inbox line, which the opened email doesn\'t show, so the text "{refund_line}" keeps its words.'])
  // The inbox line holds what it holds and shows none of it for sure; the subject shows all it holds.
  const s = shown(out.proposal, cancelled, input.boxes)
  assert.ok(s.get('preheader').holds.has('refund_line') && s.get('preheader').sure.size === 0)
  assert.ok(s.get('subject').sure.has('order_number'))
  // A field the body held but didn't show for sure, moved into the inbox line only, goes back too.
  const held = { subject: 'Your booking', preheader: 'See you soon', design: design(textBlock('t1', richText('Your table: {table_label} at {booking_time}'))) }
  const hi = assistBoxes(held, booking, { scope: 'email', brief: 'x' })
  const ho = applyWords(held, booking, answer(['preheader', 'See you at {booking_time}'], ['B1', 'Your table: {table_label}']), hi)
  assert.deepEqual(ho.changed.map(c => c.ref), ['preheader'])
  assert.deepEqual(ho.notes, ['Pepper put {booking_time} only in the inbox line, which the opened email doesn\'t show, so the text "Your table: {table_label} at..." keeps its words.'])
})

test('applyWords: a made-up address built from a field, a dotted phone number and an amount after its number keep the old words', () => {
  const draft = draftOf(booking)
  const input = assistBoxes(draft, booking, { scope: 'email', brief: 'Make it friendlier' })
  const address = 'Pepper wrote an address or phone number that isn\'t in the email or what you asked for, so the text "Your table at {venue_name} is..." keeps its words.'
  const money = 'Pepper wrote a price or an offer that isn\'t in the email or what you asked for, so the text "Your table at {venue_name} is..." keeps its words.'
  for (const [words, why] of [
    ['Your table at {venue_name} is confirmed. Book again at {brand}.co.uk', address],
    ['Your table at {venue_name} is confirmed. Write to bookings@{brand}.co.uk', address],
    ['Your table at {venue_name} is confirmed. See www.{brand}.com', address],
    ['Your table at {venue_name} is confirmed. Questions? Call 020.7946.0958.', address],
    ['Your table at {venue_name} is confirmed. Ruf an: 030/12345678', address],
    ['Your table at {venue_name} is confirmed. We have refunded 24,50 € to your card.', money],
    ['Your table at {venue_name} is confirmed. Refund: GBP 24.50', money],
  ]) {
    const out = applyWords(draft, booking, answer(['B2', words]), input)
    assert.deepEqual([out.changed, out.notes], [[], [why]], words)
  }
  // The same address built from a field, already in the email, passes; so does a date or a time.
  const own = { ...draft, design: design(textBlock('t1', richText('Book again at {brand}.co.uk'))) }
  const oi = assistBoxes(own, booking, { scope: 'email', brief: 'x' })
  assert.deepEqual(applyWords(own, booking, answer(['B1', 'Book your next visit at {brand}.co.uk']), oi).changed.map(c => c.ref), ['B1'])
  assert.deepEqual(applyWords(draft, booking, answer(['B2', 'Your table at {venue_name} is ready from 19.30.']), input).changed.map(c => c.ref), ['B2'])
})
