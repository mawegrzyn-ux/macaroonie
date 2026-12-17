// Pepper writes a printed menu's words in the Menu print designer
// (shared/menuAssist.js; the Pepper in the designers spec, 2.1): the boxes and
// their refs, the data the model is given (no id, price, address or phone),
// empty boxes with and without the tick, and the proposal: only a text or
// footer block's opts.text changes, both limits, every fact and claim kind
// kept with its note, everything else as sent. Pure: no model, no database.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  ASSIST_SCOPES, ASSIST_TYPES, LIMITS, SAVE_LINE, MAX_DISHES,
  assistBoxes, assistData, applyWords, wroteWords,
} from '../menuAssist.js'
import { FOOTER_LINE, renderBlockInner, buildContext } from '../menuLayout.js'

const SEC = '11111111-1111-4111-8111-111111111111'
const SEC2 = '22222222-2222-4222-8222-222222222222'
const HIDDEN = '33333333-3333-4333-8333-333333333333'
const DISH = '44444444-4444-4444-8444-444444444444'
const DISH2 = '55555555-5555-4555-8555-555555555555'
const GONE = '66666666-6666-4666-8666-666666666666'

const menu = {
  id: '77777777-7777-4777-8777-777777777777', name: 'Zqm Lunch', tenant_name: 'Zqm Thai',
  footer_motto: 'Cooked fresh every day', address_line1: '42 Long Acre', postcode: 'WC2E 9LG', phone: '020 7946 0958',
  sections: [
    { id: SEC, title: 'Noodles', items: [{ id: DISH, name: 'Pad Thai', price_pence: 1250 }] },
    { id: SEC2, title: 'Curries', items: [{ id: DISH2, name: 'Green curry', price_pence: 1395 }] },
    { id: HIDDEN, title: 'Staff only', visibility: 'hidden', items: [{ id: 'x', name: 'Staff meal' }] },
  ],
}

const blk = (id, type, opts = {}, extra = {}) => ({ id, type, ref: null, x: 0, y: 0, w: 4, h: 2, opts, ...extra })
// Every page: a footer. Page 1: a heading, a section, an empty text, a dish of Curries.
// Page 2: a body text, a section that isn't this menu's, an empty footer.
function layout() {
  return {
    paper_size: 'A4', orientation: 'landscape', margin_mm: 10, cols: 12, row_mm: 5, font_scale: 100,
    master: [blk('f1', 'footer', { text: 'Thank you for eating with us', align: 'center', box: 'tint' }, { y: 30 })],
    pages: [
      { id: 'p1', hide_master: false, blocks: [
        blk('t1', 'text', { text: 'Welcome to lunch', style: 'heading', font_scale: 120 }),
        blk('s1', 'section', { mode: 'full' }, { ref: SEC, y: 2 }),
        blk('t2', 'text', { text: '', style: 'body' }, { y: 8 }),
        blk('i1', 'item', {}, { ref: DISH2, y: 10 }),
      ] },
      { id: 'p2', blocks: [
        blk('t3', 'text', { text: 'Ask us about\ntoday\'s specials.' }),
        blk('s2', 'section', {}, { ref: GONE }),
        blk('f2', 'footer', {}, { y: 30 }),
      ] },
    ],
  }
}
const answer = (...pairs) => ({ boxes: pairs.map(([ref, words]) => ({ ref, words })) })

test('the constants', () => {
  assert.deepEqual(ASSIST_SCOPES, ['block', 'design'])
  assert.deepEqual(ASSIST_TYPES, ['text', 'footer'])
  assert.deepEqual(LIMITS, { text: 2000, footer: 200 })
  assert.equal(SAVE_LINE, 'Saving changes this printed design at once. It doesn\'t wait for the menu to be published.')
})

test('the boxes: every text and footer block, the every-page part first, refs by kind', () => {
  const input = assistBoxes(layout(), menu)
  assert.deepEqual(input.boxes.map(b => [b.ref, b.kind, b.block, b.page]), [
    ['F1', 'footer', 'f1', 'every page'],
    ['T1', 'text', 't1', 1],
    ['T2', 'text', 't2', 1],
    ['T3', 'text', 't3', 2],
    ['F2', 'footer', 'f2', 2],
  ])
  const [f1, t1, t2, t3, f2] = input.boxes
  assert.equal(t1.style, 'heading')
  assert.equal(t3.style, 'body', 'no style is body')
  assert.equal(f1.style, undefined)
  assert.deepEqual(t1.on_page, ['Noodles', 'Curries'], 'a section block and a dish\'s section, each once')
  assert.deepEqual(t3.on_page, [], 'a section that isn\'t this menu\'s is never named')
  assert.deepEqual([t1.max, f1.max], [2000, 200])
  assert.deepEqual([t2.empty, t2.words, t2.old], [true, '', ''])
  assert.deepEqual([f2.empty, f2.words, f2.old], [true, 'Cooked fresh every day', ''], 'an empty footer shows the menu\'s line')
  assert.equal(assistBoxes(layout(), { ...menu, footer_motto: null }).boxes[4].words, FOOTER_LINE)
  assert.deepEqual(t1.at, { where: 'page', page: 0, index: 0 })
  assert.deepEqual(f1.at, { where: 'master', page: -1, index: 0 })
})

test('empty boxes: left out of the whole design unless ticked; one block alone always', () => {
  const plain = assistBoxes(layout(), menu)
  assert.deepEqual(plain.write, ['F1', 'T1', 'T3'])
  assert.equal(plain.emptyLeft, 2)
  const ticked = assistBoxes(layout(), menu, { fillEmpty: true })
  assert.deepEqual(ticked.write, ['F1', 'T1', 'T2', 'T3', 'F2'])
  assert.equal(ticked.emptyLeft, 0)
  assert.deepEqual(assistBoxes(layout(), menu, { scope: 'block', blockId: 't2' }).write, ['T2'])
  assert.deepEqual(assistBoxes(layout(), menu, { scope: 'block', blockId: 'f2' }).write, ['F2'])
  assert.equal(assistBoxes(layout(), menu, { scope: 'block', blockId: 't2' }).emptyLeft, 0)
  // Only spaces is empty too.
  const l = layout()
  l.pages[0].blocks[0].opts.text = '   '
  assert.ok(!assistBoxes(l, menu).write.includes('T1'))
})

test('refused: an unknown scope, a block that is no text or footer, too many words', () => {
  assert.deepEqual(assistBoxes(layout(), menu, { scope: 'page' }), { error: 'scope' })
  for (const id of ['s1', 'i1', 'nosuch', null]) assert.deepEqual(assistBoxes(layout(), menu, { scope: 'block', blockId: id }), { error: 'block' })
  const big = layout()
  big.pages[0].blocks = Array.from({ length: 20 }, (_, i) => blk('b' + i, 'text', { text: String.fromCharCode(97 + i) + ' word'.repeat(299) }))
  assert.deepEqual(assistBoxes(big, menu), { error: 'too_long' })
  assert.ok(assistBoxes(big, menu, { scope: 'block', blockId: 'b3' }).budget > 1000)
})

test('the token budget: 1000, 100 a box to write, half their characters', () => {
  const input = assistBoxes(layout(), menu)
  const chars = input.boxes.filter(b => input.write.includes(b.ref)).reduce((n, b) => n + b.words.length, 0)
  assert.equal(input.budget, 1000 + 100 * 3 + Math.ceil(chars / 2))
})

test('the data: the Brand, the menu\'s names and every box; never an id, a price, the address or the phone', () => {
  const input = assistBoxes(layout(), menu)
  const data = assistData(input, menu)
  assert.equal(data.brand, 'Zqm Thai')
  assert.deepEqual(data.menu, { name: 'Zqm Lunch', sections: [{ title: 'Noodles', dishes: ['Pad Thai'] }, { title: 'Curries', dishes: ['Green curry'] }] })
  assert.deepEqual(data.boxes[0], { ref: 'F1', box: 'footer line', page: 'every page', sections_on_page: [], max: 200, words: 'Thank you for eating with us' })
  assert.deepEqual(data.boxes[1], { ref: 'T1', box: 'text', style: 'heading', page: 1, sections_on_page: ['Noodles', 'Curries'], max: 2000, words: 'Welcome to lunch' })
  assert.equal(data.boxes[4].menu_line, true, 'an empty footer is marked')
  assert.equal(data.boxes[0].menu_line, undefined)
  assert.deepEqual(data.write, ['F1', 'T1', 'T3'])
  const raw = JSON.stringify(data)
  for (const no of [SEC, DISH, GONE, 't1', 'f1', '1250', '12.50', '42 Long Acre', '020 7946 0958', 'Staff only', 'Staff meal']) {
    assert.ok(!raw.includes(no), 'not sent: ' + no)
  }
})

test('the data is capped: at most MAX_DISHES dishes in all', () => {
  const big = { ...menu, sections: Array.from({ length: 30 }, (_, i) => ({ id: 's' + i, title: 'S' + i, items: Array.from({ length: 20 }, (_, j) => ({ id: i + '-' + j, name: 'Dish ' + i + '.' + j })) })) }
  const data = assistData(assistBoxes(layout(), big), big)
  assert.equal(data.menu.sections.reduce((n, s) => n + s.dishes.length, 0), MAX_DISHES)
  assert.equal(data.menu.sections.length, 30, 'every section named')
})

test('the proposal: only the written boxes\' opts.text changes; every other key, block and page as sent', () => {
  const sent = layout()
  const input = assistBoxes(sent, menu)
  const out = applyWords(sent, answer(['T1', 'Lunch is served'], ['F1', 'Thanks for coming, see you soon'], ['T3', 'Ask about\n\n\n\ntoday\'s specials.  ']), input, { menu, brief: 'Friendlier.' })
  assert.deepEqual(out.changed, [
    { ref: 'F1', kind: 'footer', block: 'f1', page: 'every page' },
    { ref: 'T1', kind: 'text', block: 't1', page: 1 },
    { ref: 'T3', kind: 'text', block: 't3', page: 2 },
  ])
  assert.deepEqual(out.notes, [])
  const want = layout()
  want.master[0].opts.text = 'Thanks for coming, see you soon'
  want.pages[0].blocks[0].opts.text = 'Lunch is served'
  want.pages[1].blocks[0].opts.text = 'Ask about\n\ntoday\'s specials.'
  assert.deepEqual(out.proposal.layout, want, 'only those words; a text keeps its line breaks, one empty line at most')
  assert.deepEqual(sent, layout(), 'the layout sent is never touched')
  // A key the designer has that the save doesn't know goes back as sent.
  const extra = { ...layout(), something: { a: 1 } }
  assert.deepEqual(applyWords(extra, answer(['T1', 'Hello']), assistBoxes(extra, menu), { menu }).proposal.layout.something, { a: 1 })
})

test('refs not asked for, words not strings, the same words: no change', () => {
  const input = assistBoxes(layout(), menu)
  const out = applyWords(layout(), answer(['T2', 'Not asked'], ['T1', 7], ['T3', 'Ask us about\ntoday\'s specials.'], ['F1', 'Thank you for eating with us  ']), input, { menu })
  assert.deepEqual(out.changed, [])
  assert.deepEqual(out.proposal.layout, layout())
  // An empty footer written as the menu's own line is no change either.
  const empty = assistBoxes(layout(), menu, { scope: 'block', blockId: 'f2' })
  assert.deepEqual(applyWords(layout(), answer(['F2', ' Cooked fresh   every day ']), empty, { menu }).changed, [])
})

test('a footer is one line; both limits keep the box\'s words with a note', () => {
  const input = assistBoxes(layout(), menu, { fillEmpty: true })
  const out = applyWords(layout(), answer(
    ['F1', 'See you\nsoon'],
    ['T1', 'x'.repeat(2001)],
    ['F2', 'y'.repeat(201)],
    ['T3', 'z'.repeat(2000)],
  ), input, { menu })
  assert.deepEqual(out.changed.map(c => c.ref), ['F1', 'T3'])
  assert.equal(out.proposal.layout.master[0].opts.text, 'See you soon')
  assert.equal(out.proposal.layout.pages[1].blocks[0].opts.text, 'z'.repeat(2000), 'exactly the limit goes in')
  assert.deepEqual(out.notes, [
    'Pepper\'s words for the text "Welcome to lunch" were too long, so it keeps its words.',
    'Pepper\'s words for the footer line on page 2 were too long, so it keeps its words.',
  ])
})

test('empty words keep a box\'s words; an empty box left empty has no note', () => {
  const input = assistBoxes(layout(), menu, { fillEmpty: true })
  const out = applyWords(layout(), answer(['T1', '  '], ['T2', ''], ['F2', '\u200b']), input, { menu })
  assert.deepEqual(out.changed, [])
  assert.deepEqual(out.notes, ['Pepper left the text "Welcome to lunch" empty, so it keeps its words.'])
})

test('facts: an address, a phone number, an amount or a % not in the design, the menu or the brief keeps the box\'s words', () => {
  const input = assistBoxes(layout(), menu)
  const out = applyWords(layout(), answer(
    ['F1', 'Book at thaigarden.co.uk'],
    ['T1', 'Call 020 7946 0000 to book'],
    ['T3', 'Two courses for £15.95 or 10% off'],
  ), input, { menu })
  assert.deepEqual(out.changed, [])
  assert.deepEqual(out.notes, [
    'Pepper wrote an address or phone number that isn\'t in the design or what you asked for, so the footer line on every page keeps its words.',
    'Pepper wrote an address or phone number that isn\'t in the design or what you asked for, so the text "Welcome to lunch" keeps its words.',
    'Pepper wrote a price or an offer that isn\'t in the design or what you asked for, so the text "Ask us about today\'s specials." keeps its words.',
  ])
  // In the brief, in another box's words or in a dish's name: allowed.
  const deal = { ...menu, sections: [{ id: SEC, title: 'Deals', items: [{ id: DISH, name: 'Lunch for £9.95' }] }] }
  const l = layout()
  l.pages[1].blocks[0].opts.text = 'Find us at thaigarden.co.uk'
  const ok = applyWords(l, answer(['F1', 'Two courses £15.95'], ['T1', 'Lunch for £9.95, book at thaigarden.co.uk']),
    assistBoxes(l, deal), { menu: deal, brief: 'Mention two courses for £15.95' })
  assert.deepEqual(ok.changed.map(c => c.ref), ['F1', 'T1'])
  // The venue's phone and address are never data: written, they are refused.
  const phone = applyWords(layout(), answer(['T1', 'Call 020 7946 0958']), input, { menu })
  assert.deepEqual(phone.changed, [])
})

test('claims: an allergen, a group tag, a -free word or "free from" not in the box or the brief keeps its words', () => {
  const input = assistBoxes(layout(), menu)
  const out = applyWords(layout(), answer(
    ['F1', 'Every curry is Vegan'],
    ['T1', 'Our noodles hold no peanuts'],
    ['T3', 'All of it gluten-free and free from dairy'],
  ), input, { menu, tagLabels: ['Vegan', 'Spicy'] })
  assert.deepEqual(out.changed, [])
  assert.deepEqual(out.notes, [
    'Pepper wrote "Vegan", an allergen or diet word that isn\'t in its words or what you asked for, so the footer line on every page keeps its words.',
    'Pepper wrote "peanuts", an allergen or diet word that isn\'t in its words or what you asked for, so the text "Welcome to lunch" keeps its words.',
    'Pepper wrote "gluten-free" and "free from", allergen or diet words that aren\'t in its words or what you asked for, so the text "Ask us about today\'s specials." keeps its words.',
  ])
  // Held by the brief, or by the box's own words: allowed.
  const ok = applyWords(layout(), answer(['F1', 'Every curry is vegan'], ['T1', 'Welcome to a gluten free lunch']),
    input, { menu, brief: 'Say the curries are Vegan', tagLabels: ['Vegan'] })
  assert.deepEqual(ok.changed.map(c => c.ref), ['F1'])
  assert.match(ok.notes[0], /"gluten"/)
  const l = layout()
  l.pages[0].blocks[0].opts.text = 'Welcome to our gluten-free lunch'
  assert.deepEqual(applyWords(l, answer(['T1', 'A gluten-free lunch for you']), assistBoxes(l, menu), { menu }).changed.map(c => c.ref), ['T1'])
})

test('words are cleaned (plainChars()): no invisible characters, a no-break space or odd line break', () => {
  const input = assistBoxes(layout(), menu)
  const out = applyWords(layout(), answer(['T1', '\ufeffLunch\u00a0is\u200b served\u2028now']), input, { menu })
  assert.equal(out.proposal.layout.pages[0].blocks[0].opts.text, 'Lunch is served\nnow')
})

test('what Pepper wrote prints through the one renderer', () => {
  const input = assistBoxes(layout(), menu, { fillEmpty: true })
  const out = applyWords(layout(), answer(['T2', 'Line one\nLine <two>'], ['F2', 'Our own footer']), input, { menu })
  const ctx = buildContext(menu, out.proposal.layout)
  const [t2, f2] = [out.proposal.layout.pages[0].blocks[2], out.proposal.layout.pages[1].blocks[2]]
  assert.equal(renderBlockInner(t2, ctx, 0), '<div class="ml-text ml-text-body">Line one<br>Line &lt;two&gt;</div>')
  assert.equal(renderBlockInner(f2, ctx, 1), '<div class="ml-foot">Our own footer</div>')
  assert.equal(renderBlockInner(layout().pages[1].blocks[2], ctx, 1), '<div class="ml-foot">Cooked fresh every day</div>', 'an empty footer prints the menu\'s line')
})

test('wroteWords: what Pepper wrote, for the strip', () => {
  assert.equal(wroteWords([{ kind: 'text' }]), 'Pepper wrote new words for a text block. Not saved: check them on the page, then Save.')
  assert.equal(wroteWords([{ kind: 'text' }, { kind: 'text' }, { kind: 'footer' }]), 'Pepper wrote new words for 2 text blocks and the footer line. Not saved: check them on the page, then Save.')
  assert.equal(wroteWords([{ kind: 'footer' }, { kind: 'footer' }]), 'Pepper wrote new words for 2 footer lines. Not saved: check them on the page, then Save.')
  assert.equal(wroteWords(null), 'Pepper wrote new words for the design. Not saved: check them on the page, then Save.')
})
