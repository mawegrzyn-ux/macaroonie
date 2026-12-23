// The page builder in words
// (admin/src/components/website-builder/builderWords.js): the blocks a page
// is made of, finding one, and what the builder says about the page. No database.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  BLOCK_GROUPS, BLOCK_WORDS, WIDTHS, blocks, deletedSays, findBlocks, lockedSays, pageHolds, pageSays, refusedSays, replaceSays, saveSays, spaceChoices,
} from '../../admin/src/components/website-builder/builderWords.js'
import { BLOCK_TYPES } from '../../shared/blockDefaults.js'
import { blockTypeName } from '../../shared/pageAssist.js'
import { saveState } from '../../admin/src/components/kit/rules.js'

const LIST = Object.entries(BLOCK_WORDS).map(([key, b]) => ({ key, label: b.name, description: b.line, also: b.also }))
const found = typed => findBlocks(LIST, typed).map(b => b.key)

test('every block a page can hold has its words, a name of its own and a group', () => {
  assert.deepEqual(Object.keys(BLOCK_WORDS).sort(), [...BLOCK_TYPES].sort())
  const names = LIST.map(b => b.label)
  assert.equal(new Set(names).size, names.length, 'no two blocks share a name')
  const groups = new Set(BLOCK_GROUPS.map(g => g.key))
  for (const [key, b] of Object.entries(BLOCK_WORDS)) {
    assert.ok(groups.has(b.group), key + ' is in a group that is shown')
    assert.ok(b.line.length <= 90 && b.line.endsWith('.'), key + ': one line')
  }
  for (const g of groups) assert.ok(Object.values(BLOCK_WORDS).some(b => b.group === g), g + ' holds something')
})

test('Pepper and its publish card call a block what the page builder calls it', () => {
  for (const [key, b] of Object.entries(BLOCK_WORDS)) assert.equal(blockTypeName(key), b.name, key)
  assert.equal(blockTypeName('no_such_block'), null)
})

test('no words of a web builder in the names and lines', () => {
  for (const b of LIST) {
    assert.doesNotMatch(b.label + ' ' + b.description, /\b(hero|cta|strip|inline|embed|widget'?s? script|render|config|slug|tenant|schema|override)\b/i, b.key)
    assert.doesNotMatch(b.label + b.description, /[\u2014\u00b7]/, b.key)
  }
})

test('a block is found by its name, by its old name and by what it is for', () => {
  assert.equal(found('text')[0], 'text')
  assert.equal(found('menu')[0], 'menu_inline')
  assert.equal(found('columns')[0], 'columns')
  for (const [typed, key] of [['hero', 'hero'], ['cta strip', 'cta_strip'], ['rich text', 'text'], ['image', 'image'], ['faq', 'faq'], ['divider', 'divider'],
    ['map', 'find_us'], ['photos', 'gallery'], ['photo', 'image'], ['deliveroo', 'order_options'], ['instagram', 'contact'], ['testimonials', 'reviews_band'], ['gift card', 'voucher_shop']]) {
    assert.equal(found(typed)[0], key, typed)
  }
  assert.equal(found('').length, LIST.length, 'nothing typed: every block')
  assert.deepEqual(found('zebra'), [])
})

test('the line under the page\'s name', () => {
  assert.equal(pageSays(), 'Nothing on this page yet.')
  assert.equal(pageSays({ count: 1 }), '1 block.')
  assert.equal(pageSays({ count: 7, hidden: 2 }), '7 blocks, 2 hidden from guests.')
  assert.equal(pageSays({ count: 7, writing: 'Pepper' }), 'Pepper is working on this page.')
  assert.equal(blocks(1), '1 block')
})

test('beside Save: saved from the start, not saved yet once something changes', () => {
  // As PageBuilder.jsx asks: what was sent is the baseline as soon as it is saved.
  const says = x => saveSays(saveState({ dirty: false, isPending: false, isSuccess: false, failed: false, ...x }))
  assert.equal(says({}), 'Saved')
  assert.equal(says({ dirty: true }), 'Not saved yet')
  assert.equal(says({ dirty: true, isPending: true }), 'Saving')
  assert.equal(says({ dirty: true, failed: true }), 'Not saved')
})

test('a refused save says why and that nothing is lost', () => {
  assert.equal(refusedSays('A locked block can\'t be changed.'), 'This page wasn\'t saved: A locked block can\'t be changed. Your changes are still here.')
  assert.equal(refusedSays(''), 'This page wasn\'t saved. Your changes are still here.')
  assert.equal(deletedSays('Lunch offer'), 'Lunch offer deleted.')
  assert.match(lockedSays(true), /Unlock it first/)
  assert.match(lockedSays(false), /Only an owner or an admin/)
})

test('a ready-made page says what goes, and when it changes the whole website', () => {
  assert.equal(replaceSays({ count: 1 }), 'The block on this page goes. Nothing is kept until you save, and Undo brings your page back.')
  assert.match(replaceSays({ count: 4, look: 'Modern' }), /^The 4 blocks on this page go\. The whole website gets the Modern look too\./)
  assert.equal(pageHolds(['hero', 'text', 'text', 'gallery']), 'Welcome banner, Text and Gallery.')
  assert.match(pageHolds([]), /^Nothing/)
})

test('spaces and widths in words, each step with its size', () => {
  const steps = [{ value: 16, unit: 'px' }, { value: 24, unit: 'px' }, { value: 5, unit: '%' }, { value: 64 }, { value: 96, unit: 'px' }]
  assert.deepEqual(spaceChoices(steps).map(o => o.value), ['', '0', '1', '2', '3', '4', '5'])
  assert.deepEqual(spaceChoices(steps).map(o => o.label),
    ['As usual', 'None', 'Very small (16 px)', 'Small (24 px)', 'Medium (5%)', 'Large (64 px)', 'Very large (96 px)'])
  assert.deepEqual(spaceChoices(steps, { usual: 'As on computers', none: false }).map(o => o.value), ['', '1', '2', '3', '4', '5'])
  assert.deepEqual(WIDTHS.map(w => w.value), ['boxed', 'wide', 'full'])
})
