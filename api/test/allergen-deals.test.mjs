// Allergen checks for meal deals and dishes sold as a stock item (inventory.allergen-checks-wider,
// 23 Dec 2026): a deal is checked from the dishes its steps offer (shared/allergenCheck.js
// dealSuggestion()), a dish with no recipe whose barcode is an inventory item's by that item's
// product, a change to a dish's ingredient opens the deal holding it, and the reports by venue
// (inventory.allergen-reports) list both.
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID as u } from 'node:crypto'

const { as, ok, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A } = await import('./support/seed.mjs')
const { menuSaveBody } = await import('../src/routes/menus.js')

let ids, owner, soho, brakes, menuId, pad, crackers, deal, peanut, crisps

// A GTIN-13 with its check digit.
const gtin = body => { const d = [...body].map(Number); const s = d.reduce((a, x, i) => a + x * (i % 2 ? 3 : 1), 0); return body + ((10 - (s % 10)) % 10) }
const BARCODE = gtin('500000000001')
const rowOf = (list, id) => list.rows.find(r => r.dish_id === id)

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  soho = (await ok(owner.post('/api/venues', { name: 'Soho', slug: 'soho-ad', timezone: 'Europe/London', currency: 'GBP' }))).id
  const { sql } = await import('./support/app.mjs')
  await sql`UPDATE venues SET is_active = false WHERE tenant_id = ${ids.a} AND id <> ${soho}`
  await ok(owner.post('/api/menus/dietary/standard-allergens', {}))
  brakes = await ok(owner.post('/api/suppliers', { name: 'Brakes', send_method: 'print' }))
  const item = async (name, contains, extra = {}) => {
    let i = await ok(owner.post('/api/inventory/items', { name, base_unit: 'g', ...extra }))
    i = await ok(owner.post(`/api/inventory/items/${i.id}/quotes`, { supplier_id: brakes.id, pack_name: 'Pack', pack_qty: 1, pack_unit: 'kg', price: 3 }))
    await ok(owner.put(`/api/inventory/quotes/${i.quotes[0].id}/allergens`, { known: true, contains, may_contain: [], source: 'Spec sheet' }))
    return i
  }
  const noodles = await item('Rice noodles', [])
  peanut = await item('Peanuts', ['peanuts'])
  crisps = await item('Prawn crackers', ['crustaceans', 'gluten'], { barcode: BARCODE })
  const padR = await ok(owner.post('/api/recipes', { name: 'Pad thai', kind: 'dish', status: 'live', lines: [{ item_id: noodles.id, qty: 150, unit: 'g' }] }))
  const m = await ok(owner.post('/api/menus', { name: 'Lunch', slug: 'lunch-ad' }))
  menuId = m.id
  const full = await ok(owner.get('/api/menus/' + m.id))
  await ok(owner.patch('/api/menus/' + m.id, { ...full, sections: [{ title: 'Mains', items: [
    { name: 'Pad thai', price_pence: 1000, is_orderable: true, dietary: [], variant_groups: [], variants: [] },
    // Sold as it is bought: no recipe, the barcode of the stock item.
    { name: 'Prawn crackers', price_pence: 300, is_orderable: true, dietary: [], variant_groups: [], variants: [], barcode: BARCODE },
  ] }] }))
  let menu = await ok(owner.get('/api/menus/' + m.id))
  pad = menu.sections[0].items.find(i => i.name === 'Pad thai').id
  crackers = menu.sections[0].items.find(i => i.name === 'Prawn crackers').id
  await ok(owner.put(`/api/recipe-links/dishes/${pad}/cell`, { recipe_id: padR.id, portions: 1 }))
  // The deal: pad thai (must pick), prawn crackers on the side (may skip). It declares gluten only.
  const body = menuSaveBody(menu)
  body.sections.push({ id: u(), title: 'Deals', items: [{
    id: u(), name: 'Lunch deal', kind: 'combo', price_pence: 1200, is_orderable: true, dietary: ['gluten'],
    combo: { mode: 'manual', steps: [
      { id: u(), name: 'Main', min: 1, max: 1, options: [{ id: u(), type: 'item', item_id: pad }] },
      { id: u(), name: 'Side', min: 0, max: 1, options: [{ id: u(), type: 'item', item_id: crackers }] },
    ] },
  }] })
  await ok(owner.patch('/api/menus/' + m.id, body))
  menu = await ok(owner.get('/api/menus/' + m.id))
  deal = menu.sections.find(s => s.title === 'Deals').items[0].id
})
test.after(async () => { await closeApp() })

test('a dish sold as a stock item is checked by that item\'s product; a meal deal by its dishes', async () => {
  const list = await ok(owner.get('/api/allergen-checks'))
  const c = rowOf(list, crackers)
  assert.ok(c, 'the dish sold as a stock item is listed')
  assert.equal(c.checkable, true)
  assert.deepEqual(c.differences.map(d => [d.allergen, d.kind]).sort(), [['crustaceans', 'missing'], ['gluten', 'missing']])
  const d = rowOf(list, deal)
  assert.ok(d, 'the meal deal is listed')
  assert.equal(d.kind, 'deal')
  assert.equal(d.checkable, true)
  // Crackers are a side a guest may skip: may contain, never contains. Gluten is declared as contains, which the
  // crackers do contain: right as it is, never "stronger".
  assert.deepEqual(d.differences.map(x => [x.allergen, x.kind]).sort(), [['crustaceans', 'missing_may']])
  assert.equal(d.calories, null, 'a meal deal\'s calories aren\'t checked')
  assert.ok(d.differences.find(x => x.allergen === 'crustaceans').evidence.some(e => e.choice === 'Prawn crackers' && e.step === 'Side'))
})

test('a change to a dish\'s ingredient opens the meal deal holding it', async () => {
  // Peanuts go into pad thai: the deal's every main has them now, so it contains them.
  const padR = (await ok(owner.get(`/api/recipe-links/dishes/${pad}`))).links[0].recipe_id
  const r = await ok(owner.get('/api/recipes/' + padR))
  // A whole-tree save: every field sent back (rule 13), the lines with one more.
  const keep = ['name', 'kind', 'status', 'category', 'code', 'yield_qty', 'yield_unit', 'portions', 'loss_pct', 'method', 'photo_url', 'shelf_life_hours', 'variant_of', 'notes', 'is_active']
  const body = Object.fromEntries(keep.map(k => [k, r[k] ?? null]))
  const lines = r.lines.map(l => ({ item_id: l.item_id, sub_recipe_id: l.sub_recipe_id ?? null, qty: l.qty, unit: l.unit, yield_pct: l.yield_pct ?? null, note: l.note ?? null }))
  await ok(owner.put('/api/recipes/' + padR, { ...body, lines: [...lines, { item_id: peanut.id, sub_recipe_id: null, qty: 10, unit: 'g', yield_pct: null, note: null }] }))
  const list = await ok(owner.get('/api/allergen-checks'))
  const d = rowOf(list, deal)
  assert.ok(d.differences.some(x => x.allergen === 'peanuts' && x.kind === 'missing'))
  assert.match(String(d.change), /Pad thai changed/)
})

test('the reports by venue list the deal and the dish sold as a stock item', async () => {
  const r = JSON.stringify(await ok(owner.post('/api/reports/starter:allergen_checks_by_venue/run', { fresh: true })))
  assert.match(r, /Lunch deal/)
  assert.match(r, /Prawn crackers/)
  assert.match(r, /Soho/)
  // Every product is known here, so no gaps.
  const g = await ok(owner.post('/api/reports/starter:items_with_unknown_allergens/run', { fresh: true }))
  assert.equal(g.rows.length, 0)
  // The calorie check's words are stored (migration 397): the report reads them.
  const cal = await ok(owner.post('/api/reports/starter:dishes_with_calorie_differences/run', { fresh: true }))
  assert.ok(Array.isArray(cal.rows))
})
