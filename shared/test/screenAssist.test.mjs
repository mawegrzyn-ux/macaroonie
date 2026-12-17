// Pepper writes a menu screen board's words (shared/screenAssist.js; the
// Pepper in the designers spec, 2.4): the boxes and their refs, the empty-box
// rule, the keep rule with facts and claims, and that nothing but the words
// of the boxes changes.
// Run: node --test shared/test/screenAssist.test.mjs

import test from 'node:test'
import assert from 'node:assert/strict'
import { boardBoxes, assistBoxes, assistData, applyWords, wroteWords, wordsOnly, LISTED_MAX } from '../screenAssist.js'
import { normalizeBoard } from '../screenLayout.js'
import { claimWords } from '../pepperAssist.js'

const MENU_ID = '11111111-1111-4111-8111-111111111111'
const SECTION_ID = '22222222-2222-4222-8222-222222222222'
const FOREIGN = '99999999-9999-4999-8999-999999999999'
const dishes = Array.from({ length: 15 }, (_, i) => ({ id: 'd' + i, name: 'Dish ' + i, price_pence: 1250 + i }))
const MENUS = [{ id: MENU_ID, sections: [{ id: SECTION_ID, title: 'Noodles', items: dishes }] }]

const block = (id, type, opts, extra = {}) => ({ id, type, x: 0, y: 0, w: 800, h: 200, opts, ...extra })
const BOARD = () => normalizeBoard({
  blocks: [
    block('h', 'heading', { text: 'Lunch time', size: 96, upper: true }),
    block('t', 'text', { text: 'Some text', size: 36 }),
    block('k', 'ticker', { text: 'Ask about today\'s specials', size: 48, speed: 120 }),
    block('m', 'menu', { menu_id: MENU_ID, source: 'section', section_id: SECTION_ID, title: '', show_title: true }),
    block('mh', 'menu', { menu_id: MENU_ID, source: 'section', section_id: SECTION_ID, title: 'Hidden', show_title: false }),
    block('md', 'menu', { menu_id: MENU_ID, source: 'dishes', item_ids: dishes.map(d => d.id), title: 'Our picks' }),
    block('mf', 'menu', { menu_id: FOREIGN, source: 'section', section_id: SECTION_ID, title: '' }),
    block('o', 'order_status', { show: 'both', layout: 'side', title_size: 56 }),
    block('o2', 'order_status', { show: 'ready', preparing_title: 'Cooking', ready_title: '' }),
    block('p', 'price', { menu_id: MENU_ID, item_id: 'd1', from_text: 'from' }),
    block('s', 'tech_status', { kit: true }),
    block('i', 'image', { url: 'https://example.com/a.png' }),
    block('e', 'heading', { text: '' }),
  ],
}, 1920, 1080)

test('boardBoxes: refs in block order, hidden titles and columns left out, what shows when empty', () => {
  const boxes = boardBoxes(BOARD(), { menus: MENUS })
  assert.deepEqual(boxes.map(b => b.ref), ['H1', 'T1', 'K1', 'M1', 'M2', 'M3', 'O1p', 'O1r', 'O2r', 'H2'])
  const by = Object.fromEntries(boxes.map(b => [b.ref, b]))
  // A heading: its words, limit, capitals, a rough fit from its size.
  assert.equal(by.H1.words, 'Lunch time')
  assert.equal(by.H1.max, 500)
  assert.equal(by.H1.caps, true)
  assert.equal(by.H1.fit, Math.floor(800 / (96 * 0.55)) * Math.floor(200 / (96 * 1.2)))
  // The placeholder words of a new text block are words, marked as such.
  assert.equal(by.T1.placeholder, true)
  assert.equal(by.T1.empty, false)
  // An empty section title shows the section's name: the box's words, not its own.
  assert.equal(by.M1.words, 'Noodles')
  assert.equal(by.M1.old, '')
  assert.equal(by.M1.own, false)
  assert.equal(by.M1.empty, true)
  assert.deepEqual(by.M1.listing, { section: 'Noodles' })
  assert.equal(by.M1.max, 120)
  // Picked dishes: up to LISTED_MAX names.
  assert.equal(by.M2.listing.dishes.length, LISTED_MAX)
  assert.equal(by.M2.listing.dishes[0], 'Dish 0')
  // A menu that isn't one of the group's names nothing.
  assert.equal(by.M3.words, '')
  assert.equal(by.M3.listing, undefined)
  // Order status: a missing title shows "Preparing" and is empty; an empty one shows nothing.
  assert.equal(by.O1p.words, 'Preparing')
  assert.equal(by.O1p.empty, true)
  assert.equal(by.O1p.max, 40)
  assert.equal(by.O1p.w, 400)            // side by side: half the block
  assert.equal(by.O1r.words, 'Ready')
  assert.equal(by.O2r.words, '')
  assert.equal(by.O2r.empty, true)
  assert.equal(by.O2r.w, 800)            // one column
  assert.equal(by.H2.empty, true)
})

test('assistBoxes: empty boxes only for one box asked for or with the tick', () => {
  const layout = BOARD()
  const all = assistBoxes(layout, { scope: 'board', menus: MENUS })
  assert.deepEqual(all.write, ['H1', 'T1', 'K1', 'M2'])
  const filled = assistBoxes(layout, { scope: 'board', fillEmpty: true, menus: MENUS })
  assert.deepEqual(filled.write, ['H1', 'T1', 'K1', 'M1', 'M2', 'M3', 'O1p', 'O1r', 'O2r', 'H2'])
  assert.equal(typeof filled.budget, 'number')
  // One box asked for: written though empty.
  assert.deepEqual(assistBoxes(layout, { scope: 'block', blockId: 'e', menus: MENUS }).write, ['H2'])
  assert.deepEqual(assistBoxes(layout, { scope: 'block', blockId: 'o2', menus: MENUS }).write, ['O2r'])
  // A block of two empty boxes needs the tick.
  assert.deepEqual(assistBoxes(layout, { scope: 'block', blockId: 'o', menus: MENUS }), { error: 'empty' })
  assert.deepEqual(assistBoxes(layout, { scope: 'block', blockId: 'o', fillEmpty: true, menus: MENUS }).write, ['O1p', 'O1r'])
  // A block with no words Pepper writes, a block not on the board, a scope not known.
  for (const id of ['s', 'p', 'i', 'mh', 'nope', null]) assert.deepEqual(assistBoxes(layout, { scope: 'block', blockId: id }), { error: 'block' })
  assert.deepEqual(assistBoxes(layout, { scope: 'zone' }), { error: 'scope' })
  assert.deepEqual(assistBoxes(normalizeBoard({ blocks: [block('i', 'image', {})] }), { scope: 'board' }), { error: 'nothing' })
  // Too many words for one answer.
  const big = normalizeBoard({ blocks: Array.from({ length: 60 }, (_, i) => block('t' + i, 'text', { text: 'w'.repeat(500) })) })
  assert.deepEqual(assistBoxes(big, { scope: 'board' }), { error: 'too_long' })
})

test('assistData: refs and words, never an id, a price or an order', () => {
  const layout = BOARD()
  const input = assistBoxes(layout, { scope: 'board', menus: MENUS })
  const data = assistData(layout, input, { name: 'Lunch board', brand: 'Thai Garden' })
  assert.equal(data.brand, 'Thai Garden')
  assert.deepEqual(data.board, { name: 'Lunch board', width: 1920, height: 1080 })
  const text = JSON.stringify(data)
  assert.doesNotMatch(text, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)
  assert.doesNotMatch(text, /125\d|price|"id"|"block"/)
  const t1 = data.boxes.find(b => b.ref === 'T1')
  assert.equal(t1.placeholder, true)
  assert.equal(t1.line_breaks, true)
  assert.deepEqual(data.boxes.find(b => b.ref === 'M1').lists, { section: 'Noodles' })
  assert.equal(data.boxes.find(b => b.ref === 'O1p').column, 'orders being prepared')
  assert.deepEqual(data.write, input.write)
})

test('applyWords: only the boxes\' keys change; block order, Store status and every other key as sent', () => {
  const layout = BOARD()
  const input = assistBoxes(layout, { scope: 'board', fillEmpty: true, menus: MENUS })
  const answer = { boxes: [
    { ref: 'H1', words: 'Lunch  is   served\n\n\n\nevery day' },
    { ref: 'T1', words: 'Fresh noodles, made to order.' },
    { ref: 'K1', words: 'Try our\nnoodles' },
    { ref: 'M1', words: 'Noodle bar' },
    { ref: 'O1p', words: 'Preparing' },          // what already shows: no change
    { ref: 'O2r', words: 'Ready to collect' },
    { ref: 'X9', words: 'not a box' },
    { ref: 'H1', words: 'second answer for H1' },
  ] }
  const out = applyWords(layout, answer, input, { brief: 'lunch words', name: 'Lunch board' })
  assert.equal(out.error, undefined)
  const next = out.proposal.layout
  const opts = id => next.blocks.find(b => b.id === id).opts
  assert.equal(opts('h').text, 'Lunch is served\n\nevery day')
  assert.equal(opts('h').size, 96)
  assert.equal(opts('h').upper, true)
  assert.equal(opts('t').text, 'Fresh noodles, made to order.')
  assert.equal(opts('k').text, 'Try our noodles')
  assert.equal(opts('m').title, 'Noodle bar')
  assert.equal('preparing_title' in opts('o'), false)   // still missing
  assert.equal(opts('o2').ready_title, 'Ready to collect')
  assert.equal(opts('o2').preparing_title, 'Cooking')   // a hidden column: as sent
  assert.deepEqual(next.blocks.map(b => b.id), layout.blocks.map(b => b.id))
  assert.deepEqual(next.blocks.find(b => b.id === 's'), layout.blocks.find(b => b.id === 's'))
  assert.deepEqual(next.blocks.find(b => b.id === 'p'), layout.blocks.find(b => b.id === 'p'))
  assert.equal(next.background, layout.background)
  assert.deepEqual(out.changed.map(c => c.ref), ['H1', 'T1', 'K1', 'M1', 'O2r'])
  assert.ok(wordsOnly(layout, next, input.boxes))
  // The draft itself is never touched.
  assert.equal(layout.blocks.find(b => b.id === 'h').opts.text, 'Lunch time')
  assert.match(wroteWords(out.changed), /^Pepper wrote new words for a heading, a text block, the scrolling text, a menu title and a column title\. Not saved/)
})

test('applyWords: a box keeps its words for an empty, too long, new fact or new claim answer, with a note', () => {
  const layout = BOARD()
  const input = assistBoxes(layout, { scope: 'board', menus: MENUS })
  const claims = claimWords({ tagLabels: ['Vegan'] })
  const answer = { boxes: [
    { ref: 'H1', words: '   ' },
    { ref: 'T1', words: 'x'.repeat(501) },
    { ref: 'K1', words: 'Lunch deal: two dishes for £12' },
    { ref: 'M2', words: 'Vegan picks' },
  ] }
  const out = applyWords(layout, answer, input, { brief: 'a lunch deal', claims })
  assert.deepEqual(out.changed, [])
  assert.equal(out.notes.length, 4)
  assert.match(out.notes[0], /left the heading "Lunch time" empty/)
  assert.match(out.notes[1], /too long/)
  assert.match(out.notes[2], /price or an offer that isn't in the board/)
  assert.match(out.notes[3], /"Vegan"/)
  // The brief holds them: they go in.
  const ok = applyWords(layout, answer, input, { brief: 'two dishes for £12, and say vegan', claims })
  assert.deepEqual(ok.changed.map(c => c.ref), ['K1', 'M2'])
  // A dish name the block lists is a fact the board holds.
  const named = normalizeBoard({ blocks: [block('m', 'menu', { menu_id: MENU_ID, source: 'dishes', item_ids: ['d1'], title: 'Picks' })] })
  const menus = [{ id: MENU_ID, sections: [{ id: SECTION_ID, title: 'Deals', items: [{ id: 'd1', name: 'Meal for £9', price_pence: 900 }] }] }]
  const inp = assistBoxes(named, { scope: 'board', menus })
  assert.deepEqual(applyWords(named, { boxes: [{ ref: 'M1', words: 'The £9 meal' }] }, inp, {}).changed.map(c => c.ref), ['M1'])
})

test('applyWords: a block ask writes only its own boxes', () => {
  const layout = BOARD()
  const input = assistBoxes(layout, { scope: 'block', blockId: 'k', menus: MENUS })
  assert.deepEqual(input.write, ['K1'])
  const out = applyWords(layout, { boxes: [{ ref: 'H1', words: 'Nope' }, { ref: 'K1', words: 'Noodles all day' }] }, input, {})
  assert.deepEqual(out.changed.map(c => c.ref), ['K1'])
  assert.equal(out.proposal.layout.blocks.find(b => b.id === 'h').opts.text, 'Lunch time')
})
