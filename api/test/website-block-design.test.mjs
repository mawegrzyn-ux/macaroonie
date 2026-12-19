// Migration 333 (website builder step D1): the old per-block background
// options become data.design (shared/blockStyle.js) wherever a block is
// stored, inside columns and tabs too, and are removed. The migration's own
// function is run here, under another name, on sample blocks.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { assertTestDatabase } from './support/seed.mjs'
import { normaliseDesign } from '../../shared/blockStyle.js'

await assertTestDatabase()
const { systemSql } = await import('../src/config/db.js')

const FILE = new URL('../../migrations/333_website_block_design.sql', import.meta.url)
const NAME = 'mcrn_test_block_design'

before(async () => {
  const sqlText = fs.readFileSync(FILE, 'utf8')
  const start = sqlText.indexOf('CREATE FUNCTION mcrn_tmp_block_design')
  const end = sqlText.indexOf('END $$;', start) + 'END $$;'.length
  assert.ok(start > 0 && end > start, 'the function is in the migration')
  await systemSql.unsafe('DROP FUNCTION IF EXISTS ' + NAME + '(jsonb)')
  await systemSql.unsafe(sqlText.slice(start, end).replaceAll('mcrn_tmp_block_design', NAME))
})
after(async () => {
  await systemSql.unsafe('DROP FUNCTION IF EXISTS ' + NAME + '(jsonb)')
  await systemSql.end({ timeout: 1 })
})

async function convert(value) {
  const [row] = await systemSql`SELECT ${systemSql.unsafe(NAME)}(${systemSql.json(value)}) AS v`
  return row.v
}
const one = async (type, data) => (await convert([{ id: 'b', type, data }]))[0].data

test('text, tabs and columns: Subtle is a surface colour, Accent the accent scheme', async () => {
  assert.deepEqual(await one('text', { html: '<p>x</p>', background: 'surface' }),
    { html: '<p>x</p>', design: { bg: { type: 'colour', colour: 'surface' } } })
  assert.deepEqual(await one('tabs', { tabs: [], background: 'accent' }), { tabs: [], design: { scheme: 'accent' } })
  assert.deepEqual(await one('columns', { columns: [], background: 'default' }), { columns: [] })
  assert.deepEqual(await one('text', { html: '' }), { html: '' }, 'nothing to convert: untouched')
})

test('the bands: each type\'s old default and choices become schemes', async () => {
  assert.deepEqual((await one('order_options', { heading: 'h' })).design, { scheme: 'dark' }, 'no bg_style was dark')
  assert.deepEqual((await one('reviews_band', {})).design, { scheme: 'brand' }, 'no bg_style was primary')
  assert.deepEqual((await one('scrolling_text', { bg_style: 'accent' })).design, { scheme: 'accent' })
  assert.deepEqual((await one('reviews_band', { bg_style: '' })).design, { scheme: 'brand' }, 'an empty choice was the default band')
  assert.deepEqual((await one('cta_strip', { bg_style: 'light' })).design, { bg: { type: 'colour', colour: 'surface' } })
  assert.deepEqual((await one('cta_strip', { bg_style: 'dark' })).design, { scheme: 'dark' })
  const kept = await one('reviews_band', { design: { scheme: 'accent' } })
  assert.deepEqual(kept, { design: { scheme: 'accent' } }, 'a block already designed is left alone')
  assert.equal('bg_style' in (await one('order_options', { bg_style: 'surface' })), false)
})

test('the heading\'s background colour and the hero\'s picture, gradient and shade', async () => {
  assert.deepEqual(await one('heading', { heading: 'Hi', background: 'surface' }),
    { heading: 'Hi', design: { bg: { type: 'colour', colour: 'surface' } } })
  assert.deepEqual(await one('heading', { heading: 'Hi', background: '' }), { heading: 'Hi' })
  assert.deepEqual(await one('hero', { heading: 'H', bg_style: 'image', image_url: '/uploads/a.jpg', overlay_opacity: 0.25 }), {
    heading: 'H',
    design: { bg: { type: 'image', image_url: '/uploads/a.jpg', focal: [0.5, 0.5], overlay: { colour: '#000000', opacity: 0.25 } } },
  })
  assert.deepEqual((await one('hero', { image_url: '/uploads/a.jpg' })).design.bg.overlay, { colour: '#000000', opacity: 0.4 },
    'no opacity set was 0.4')
  assert.equal((await one('hero', { image_url: '/uploads/a.jpg', overlay_opacity: 0 })).design.bg.overlay, undefined)
  assert.deepEqual((await one('hero', { heading: 'H' })).design.bg, { type: 'gradient', from: 'primary', to: 'accent', angle: 135 },
    'a picture background with no picture was the gradient')
  assert.deepEqual((await one('hero', { bg_style: 'gradient', image_url: '/uploads/unused.jpg' })).design.bg.type, 'gradient')
  assert.deepEqual(await one('hero', { heading: 'H', bg_style: 'transparent', image_url: null }), { heading: 'H' })
  assert.deepEqual((await one('hero', { bg_style: 'surface' })).design, { bg: { type: 'colour', colour: 'surface' } })
  assert.deepEqual((await one('hero', { bg_style: '', image_url: '/uploads/a.jpg' })).design.bg.type, 'image', 'an empty choice was a picture')
})

test('blocks inside columns and tabs, and a published snapshot\'s pages, are converted; other values are kept', async () => {
  const snapshot = {
    home_blocks: [{ id: 'c', type: 'columns', data: { background: 'surface', columns: [
      { id: 'k1', blocks: [{ id: 't', type: 'text', data: { html: 'a', background: 'accent' } }] },
    ] } }],
    pages: [{ slug: 'p', blocks: [{ id: 'tb', type: 'tabs', data: { tabs: [{ id: 'x', blocks: [{ id: 'h', type: 'hero', data: { bg_style: 'surface' } }] }] } }] }],
    when: '2026-12-04', count: 3, flag: true, nothing: null,
  }
  const out = await convert(snapshot)
  assert.deepEqual(out.home_blocks[0].data.design, { bg: { type: 'colour', colour: 'surface' } })
  assert.deepEqual(out.home_blocks[0].data.columns[0].blocks[0].data, { html: 'a', design: { scheme: 'accent' } })
  assert.deepEqual(out.pages[0].blocks[0].data.tabs[0].blocks[0].data, { design: { bg: { type: 'colour', colour: 'surface' } } })
  assert.deepEqual([out.when, out.count, out.flag, out.nothing], ['2026-12-04', 3, true, null])
  // What the migration writes is what the site reads, unchanged by the rule.
  for (const d of [out.home_blocks[0].data.design, out.home_blocks[0].data.columns[0].blocks[0].data.design]) {
    assert.deepEqual(normaliseDesign(d), d)
  }
})
