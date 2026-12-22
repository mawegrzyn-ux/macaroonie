// shared/test/blockDefaults.test.mjs: a new website block's starting data,
// the one list for the page builder and the API (shared/blockDefaults.js).

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BLOCK_DEFAULTS, BLOCK_TYPES, HERO_DESIGN, newBlockOf } from '../blockDefaults.js'
import { SLOT_FIELD } from '../blockAnchors.js'
import { HEADING_DEFAULTS } from '../headingBlock.js'

let n = 0
const ids = () => 'id' + (++n)

test('every block type the builder offers has its starting data', () => {
  for (const t of ['header', 'footer', 'hero', 'heading', 'text', 'image', 'cta_strip', 'gallery', 'faq',
    'columns', 'tabs', 'divider', 'story_with_stamp', 'opening_hours', 'find_us', 'contact', 'menu_inline',
    'reservations_widget', 'voucher_shop', 'voucher_balance', 'ai_chat', 'scrolling_text', 'reviews_band']) {
    assert.ok(BLOCK_TYPES.includes(t), t)
  }
  assert.equal(BLOCK_TYPES.length, 32)
  assert.deepEqual(BLOCK_DEFAULTS.heading, { ...HEADING_DEFAULTS })
  assert.deepEqual(BLOCK_DEFAULTS.hero.design, HERO_DESIGN)
})

test('the defaults are frozen and a new block is a copy that can change', () => {
  assert.ok(Object.isFrozen(BLOCK_DEFAULTS.hero))
  assert.ok(Object.isFrozen(BLOCK_DEFAULTS.hero.ctas[0]))
  const b = newBlockOf('hero', ids)
  assert.equal(b.type, 'hero')
  assert.ok(!Object.isFrozen(b.data) && !Object.isFrozen(b.data.ctas[0]) && !Object.isFrozen(b.data.design.bg))
  b.data.ctas[0].text = 'Changed'
  b.data.design.bg.angle = 90
  assert.equal(BLOCK_DEFAULTS.hero.ctas[0].text, 'Book a table')
  assert.equal(BLOCK_DEFAULTS.hero.design.bg.angle, 135)
  assert.equal(b.data.anchor_id, '')
})

test('a container gets fresh ids for its columns or tabs, and the block its own', () => {
  for (const t of Object.keys(SLOT_FIELD)) {
    const b = newBlockOf(t, ids)
    const slots = b.data[SLOT_FIELD[t]]
    assert.ok(slots.length >= 2, t)
    const all = [b.id, ...slots.map(s => s.id)]
    assert.equal(new Set(all).size, all.length, t)
    assert.ok(all.every(Boolean), t)
  }
})

test('a block keeps an anchor id it has as a default (the booking widget)', () => {
  assert.equal(newBlockOf('reservations_widget', ids).data.anchor_id, '')
  assert.ok('anchor_id' in BLOCK_DEFAULTS.reservations_widget)
})

test('an unknown type is refused', () => {
  assert.throws(() => newBlockOf('marquee', ids), /Unknown block type/)
  assert.throws(() => newBlockOf('toString', ids), /Unknown block type/)
})
