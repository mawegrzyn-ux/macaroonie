// Migration 334 (the theme's accent font): a Scrolling text block that saved
// 'Caveat' takes the theme's accent font (''), wherever it is stored, inside
// columns and tabs too; nothing else changes. The migration's own function
// is run here, under another name, on sample blocks.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { assertTestDatabase } from './support/seed.mjs'

await assertTestDatabase()
const { systemSql } = await import('../src/config/db.js')

const FILE = new URL('../../migrations/334_website_scrolling_text_accent.sql', import.meta.url)
const NAME = 'mcrn_test_scrolling_accent'

before(async () => {
  const sqlText = fs.readFileSync(FILE, 'utf8')
  const start = sqlText.indexOf('CREATE FUNCTION mcrn_tmp_scrolling_accent')
  const end = sqlText.indexOf('END $$;', start) + 'END $$;'.length
  assert.ok(start > 0 && end > start, 'the function is in the migration')
  await systemSql.unsafe('DROP FUNCTION IF EXISTS ' + NAME + '(jsonb)')
  await systemSql.unsafe(sqlText.slice(start, end).replaceAll('mcrn_tmp_scrolling_accent', NAME))
})
after(async () => {
  await systemSql.unsafe('DROP FUNCTION IF EXISTS ' + NAME + '(jsonb)')
  await systemSql.end({ timeout: 1 })
})

async function convert(value) {
  const [row] = await systemSql`SELECT ${systemSql.unsafe(NAME)}(${systemSql.json(value)}) AS v`
  return row.v
}

test('a scrolling text saved in Caveat takes the accent font; another font and other blocks are kept', async () => {
  const out = await convert([
    { id: 'a', type: 'scrolling_text', data: { items: ['Pad Thai'], font_family: 'Caveat', font_size: 28 } },
    { id: 'b', type: 'scrolling_text', data: { items: ['Som Tam'], font_family: 'Lora' } },
    { id: 'c', type: 'heading', data: { heading: 'Hi', font_family: 'Caveat' } },
    { id: 'd', type: 'scrolling_text', data: { items: [] } },
  ])
  assert.deepEqual(out[0].data, { items: ['Pad Thai'], font_family: '', font_size: 28 })
  assert.equal(out[1].data.font_family, 'Lora', 'a font the operator picked stays')
  assert.equal(out[2].data.font_family, 'Caveat', 'only the scrolling text changes')
  assert.deepEqual(out[3].data, { items: [] })
})

test('inside columns and tabs, and in a published snapshot', async () => {
  const st = { id: 's', type: 'scrolling_text', data: { items: ['x'], font_family: 'Caveat' } }
  const out = await convert({
    home_blocks: [
      { id: 'col', type: 'columns', data: { columns: [{ blocks: [st] }] } },
      { id: 'tab', type: 'tabs', data: { tabs: [{ title: 'One', blocks: [st] }] } },
    ],
  })
  assert.equal(out.home_blocks[0].data.columns[0].blocks[0].data.font_family, '')
  assert.equal(out.home_blocks[1].data.tabs[0].blocks[0].data.font_family, '')
  assert.equal(await convert(null), null)
})
