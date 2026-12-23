// Inventory wave 4, recipe editing and reading (23 Dec 2026), through the API:
// the recipe matrix shows only the venues that sell a menu (inventory.matrix-own-venues),
// a recipe photo uploaded with Recipes manage alone (inventory.recipe-page-tidy), a yield
// marked as Pepper's until a person changes it (inventory.yield-from-pepper-marked), the
// lines a read recipe's notes hold added in one tap (inventory.recipe-notes-lines), the
// reader's Word files and every sheet (inventory.recipe-reader-more), the spec reader's
// files and energy (inventory.spec-reader-more), the inventory import's Yield and Energy
// columns and the units recipes use with no size (inventory.item-sizes-in-bulk).
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const { as, ok, sql, getApp, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A } = await import('./support/seed.mjs')
const { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } = await import('../src/middleware/auth.js')
const { default: sharp } = await import('sharp')
const { default: XLSX } = await import('xlsx')
const { sortFiles } = await import('../src/routes/recipeRead.js')
const { specFiles } = await import('../src/routes/allergenRead.js')
const { toRecipes, leftOutLines, notesWithout, wordsLine } = await import('../src/services/recipeReadAi.js')
const { toEnergy } = await import('../src/services/allergenReadAi.js')

let ids, owner, soho, leeds, garlic, oil, dressing

async function asRole(permissions, fn) {
  const [role] = await sql`INSERT INTO tenant_roles (tenant_id, key, label, permissions, is_builtin)
    VALUES (${ids.a}, ${'re_' + randomUUID().slice(0, 8)}, 'Recipes', ${sql.json(permissions)}, false) RETURNING id`
  await sql`UPDATE users SET custom_role_id = ${role.id} WHERE auth0_user_id = ${A.viewer} AND tenant_id = ${ids.a}`
  try { return await fn() } finally {
    await sql`UPDATE users SET custom_role_id = NULL WHERE auth0_user_id = ${A.viewer} AND tenant_id = ${ids.a}`
  }
}

// A .docx: a zip holding word/document.xml.
function docx(xml) {
  const z = XLSX.CFB.utils.cfb_new()
  XLSX.CFB.utils.cfb_add(z, '/word/document.xml', Buffer.from('<w:document><w:body>' + xml + '</w:body></w:document>'))
  return Buffer.from(XLSX.CFB.write(z, { fileType: 'zip', type: 'buffer' })).toString('base64')
}
function workbook(sheets) {
  const wb = XLSX.utils.book_new()
  for (const [name, rows] of Object.entries(sheets)) XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), name)
  return XLSX.write(wb, { type: 'base64', bookType: 'xlsx' })
}

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  soho = (await ok(owner.post('/api/venues', { name: 'Soho', slug: 'soho-re', timezone: 'Europe/London', currency: 'GBP' }))).id
  leeds = (await ok(owner.post('/api/venues', { name: 'Leeds', slug: 'leeds-re', timezone: 'Europe/London', currency: 'GBP' }))).id
  garlic = await ok(owner.post('/api/inventory/items', { name: 'Garlic', base_unit: 'g' }))
  oil = await ok(owner.post('/api/inventory/items', { name: 'Olive oil', base_unit: 'ml' }))
  dressing = await ok(owner.post('/api/recipes', { name: 'Garlic dressing', kind: 'prep', yield_qty: 1, yield_unit: 'l', status: 'live', lines: [{ item_id: oil.id, qty: 900, unit: 'ml' }, { item_id: garlic.id, qty: 3, unit: 'clove' }] }))
})
test.after(async () => { await closeApp() })

test('the recipe matrix of a dish on one venue\'s menu shows that venue only', async () => {
  const m = await ok(owner.post('/api/menus', { name: 'Soho only', slug: 'soho-only-re', venue_id: soho }))
  const full = await ok(owner.get('/api/menus/' + m.id))
  await ok(owner.patch('/api/menus/' + m.id, { ...full, sections: [{ title: 'Mains', items: [{ name: 'Garlic bread', price_pence: 500, is_orderable: true, dietary: [], variant_groups: [], variants: [] }] }] }))
  const dish = (await ok(owner.get('/api/menus/' + m.id))).sections[0].items[0]
  const matrix = await ok(owner.get('/api/recipe-links/dishes/' + dish.id))
  const venues = matrix.rows.filter(r => r.kind === 'venue').map(r => r.venue_id)
  assert.deepEqual(venues, [soho], 'Leeds doesn\'t sell the menu')
  assert.equal(matrix.dish.menu_venue_id, soho)
})

test('a recipe photo is uploaded with Recipes manage alone, into the recipes scope', async () => {
  const data = await sharp({ create: { width: 40, height: 30, channels: 3, background: '#40a060' } }).png().toBuffer()
  const boundary = '----re' + Math.random().toString(16).slice(2)
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="scope"\r\n\r\nwebsite\r\n`),
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="toastie.png"\r\nContent-Type: image/png\r\n\r\n`),
    data, Buffer.from(`\r\n--${boundary}--\r\n`),
  ])
  const send = async () => (await getApp()).inject({
    method: 'POST', url: '/api/media/items/upload', payload,
    headers: { authorization: 'Bearer test:' + A.viewer, 'x-tenant-id': ids.a, 'content-type': `multipart/form-data; boundary=${boundary}`, [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET },
  })
  assert.equal((await asRole({ recipes: 'view' }, send)).statusCode, 403, 'Recipes view can\'t upload')
  const res = await asRole({ recipes: 'manage' }, send)
  assert.equal(res.statusCode, 201, res.body)
  assert.equal(res.json().scope, 'recipes', 'asked for website, put in recipes')
  assert.equal((await asRole({ recipes: 'manage' }, async () => as(A.viewer, ids.a).post('/api/media/categories', { name: 'Mine' }))).status, 403, 'nothing else in Media')
})

test('a yield is marked as Pepper\'s until a person changes it', async () => {
  const one = await ok(owner.patch('/api/inventory/items/' + garlic.id, { yield_pct: 85, yield_source: 'pepper' }))
  assert.equal(one.yield_source, 'pepper')
  const two = await ok(owner.patch('/api/inventory/items/' + garlic.id, { notes: 'Peeled' }))
  assert.equal(two.yield_source, 'pepper', 'another field changed: still Pepper\'s')
  const three = await ok(owner.patch('/api/inventory/items/' + garlic.id, { yield_pct: 80 }))
  assert.equal(three.yield_source, null, 'typed by a person')
  assert.equal((await owner.patch('/api/inventory/items/' + garlic.id, { yield_source: 'guess' })).status, 400)
})

test('the lines a read recipe\'s notes hold are matched and added in one tap', async () => {
  const [d] = await ok(owner.post('/api/recipes/drafts', { source: 'reader', recipes: [{
    key: 'a', name: 'Aioli', kind: 'prep', yield_qty: 1, yield_unit: 'l', lines: [{ item_id: oil.id, qty: 500, unit: 'ml' }],
    left_out: ['20 g garlic', 'a pinch of saffron'],
  }] })).then(r => r.made || r.recipes || r)
  const id = d.id
  const left = await ok(owner.get('/api/recipes/' + id + '/left-out'))
  assert.deepEqual(left.lines.map(l => l.words), ['20 g garlic', 'a pinch of saffron'])
  const g = left.lines[0]
  assert.equal(g.qty, 20)
  assert.equal(g.unit, 'g')
  assert.equal(g.match.state, 'matched')
  assert.equal(g.match.item_id, garlic.id)
  const saved = await ok(owner.post('/api/recipes/' + id + '/left-out', { words: '20 g garlic', item_id: garlic.id, qty: 20, unit: 'g' }))
  assert.equal(saved.lines.length, 2)
  assert.ok(saved.lines.some(l => l.item_id === garlic.id && Number(l.qty) === 20))
  assert.match(saved.notes, /a pinch of saffron/)
  assert.doesNotMatch(saved.notes, /20 g garlic/)
  // The same words again: no longer in the notes.
  assert.equal((await owner.post('/api/recipes/' + id + '/left-out', { words: '20 g garlic', item_id: garlic.id, qty: 20, unit: 'g' })).status, 409)
  // Recipes view reads but can't add.
  await asRole({ recipes: 'view' }, async () => {
    const v = as(A.viewer, ids.a)
    assert.equal((await v.get('/api/recipes/' + id + '/left-out')).status, 200)
    assert.equal((await v.post('/api/recipes/' + id + '/left-out', { words: 'a pinch of saffron', item_id: garlic.id, qty: 1, unit: 'g' })).status, 403)
  })
})

test('the reader takes a Word file and every sheet; a prep recipe of the same file is matched by name', () => {
  const read = sortFiles([
    { name: 'card.docx', data: docx('<w:p><w:r><w:t>Aioli</w:t></w:r></w:p><w:p><w:r><w:t>20 g garlic</w:t></w:r></w:p>') },
    { name: 'book.xlsx', data: workbook({ Mains: [['Dish', 'Line'], ['Pasta', '100 g pasta']], Sauces: [['Dish', 'Line'], ['Pesto', '50 g basil']] }) },
  ])
  assert.deepEqual(read.texts.map(t => [t.kind, t.name]), [['text', 'card.docx'], ['sheet', 'book.xlsx, sheet Mains'], ['sheet', 'book.xlsx, sheet Sauces']])
  assert.match(read.texts[0].text, /Aioli\n20 g garlic/)
  const out = toRecipes({ recipes: [
    { name: 'Pasta', kind: 'dish', lines: [{ words: '50 ml garlic dressing', what: 'Garlic dressing', qty: '50', unit: 'ml', ref: '' }] },
    { name: 'Garlic dressing', kind: 'prep', yield_qty: '1', yield_unit: 'l', lines: [] },
  ] }, { items: [], preps: [] })
  assert.equal(out.recipes[0].lines[0].match.kind, 'new')
  assert.equal(out.recipes[0].lines[0].match.how, 'name')
})

test('the spec reader takes Word files and spreadsheets, and reads the energy', () => {
  const s = specFiles([
    { name: 'spec.docx', data: docx('<w:p><w:r><w:t>Contains: milk</w:t></w:r></w:p>') },
    { name: 'spec.csv', data: Buffer.from('Allergen,Present\nMilk,Yes\n').toString('base64') },
  ])
  assert.equal(s.files.length, 0)
  assert.deepEqual(s.texts.map(t => t.kind), ['text', 'sheet'])
  assert.deepEqual(toEnergy({ kcal: '250', per: '100g', words: 'Energy 1046 kJ / 250 kcal' }), { kcal: 250, per: '100g', words: 'Energy 1046 kJ / 250 kcal' })
  assert.equal(toEnergy({ kcal: '', per: 'none', words: '' }), null)
  assert.equal(toEnergy({ kcal: '5000', per: '100g', words: '' }), null, 'past what 100 g can hold')
})

test('the inventory import reads Yield and Energy columns, and the units recipes use with no size are listed', async () => {
  const csv = 'Item,Base unit,Yield %,Energy kcal\nGarlic,g,90,149\nShallots,g,85,72\nBad yield,g,140,\n'
  const r = await ok(owner.post('/api/inventory/import', { file: Buffer.from(csv).toString('base64') }))
  assert.equal(r.sizes_set, 2)
  assert.ok(r.notes.some(n => /Yield 140/.test(n.note)))
  const items = await ok(owner.get('/api/inventory/items'))
  const list = items.items || items
  const g = list.find(i => i.name === 'Garlic')
  assert.equal(Number(g.yield_pct), 90)
  assert.equal(Number(g.kcal_per_100g), 149)
  assert.equal(g.yield_source, null)
  const sh = list.find(i => i.name === 'Shallots')
  assert.equal(Number(sh.kcal_per_100g), 72)
  // The dressing gives garlic in cloves, which garlic has no size for.
  const missing = await ok(owner.get('/api/recipes/missing-sizes'))
  const clove = missing.units.find(u => u.item_id === garlic.id && u.unit === 'clove')
  assert.ok(clove)
  assert.deepEqual(clove.recipes, ['Garlic dressing'])
  await ok(owner.post('/api/inventory/items/' + garlic.id + '/units', { name: 'clove', base_qty: 5 }))
  assert.ok(!(await ok(owner.get('/api/recipes/missing-sizes'))).units.some(u => u.item_id === garlic.id && u.unit === 'clove'))
})

test('the notes\' lines: the words that didn\'t fit are never a line, and a sized count offers no quantity', () => {
  const n = 'Keep cold.\n\nRead but not matched (add them): 200 g tamarind paste; and 2 more that didn\'t fit here: add them from the recipe card.'
  assert.deepEqual(leftOutLines(n), ['200 g tamarind paste'])
  const left = notesWithout(n, ['200 g tamarind paste'])
  assert.match(left, /2 lines that didn't fit here/)
  assert.deepEqual(leftOutLines(left), [], 'what didn\'t fit is not a line to add')
  assert.equal(wordsLine('2 x 400g tins tomatoes').qty, null)
  assert.equal(wordsLine('1 1/2 cups flour').qty, null)
  assert.deepEqual(wordsLine('2 tbsp fish sauce'), { qty: 2, unit: 'tbsp', what: 'fish sauce' })
})
