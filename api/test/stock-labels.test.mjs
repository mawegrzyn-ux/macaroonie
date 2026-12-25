// Food labels (inventory.labels, migration 415): the words and weights a label
// needs, saved with a product's allergens and on the item; a guest's label for a
// dish on the live menu printed as a job the venue hub collects, and refused
// while anything is missing or it goes against the live menu; a kitchen label
// for a prep batch saying what isn't known; printers that can't print one said;
// permissions and other groups.
import test from 'node:test'
import assert from 'node:assert/strict'
import { toText } from '../../shared/pos/tickets.js'

const { as, ok, sql, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')

let ids, owner, viewer, bOwner, soho, leeds, bVenue, sup, bun, mayo, box, bunQ, mayoQ, sauce, menu, burger, printer, lonely
const label = (body, who = owner, venue = soho) => who.post(`/api/stock/venues/${venue}/labels/preview`, body)
const print = (body, who = owner, venue = soho) => who.post(`/api/stock/venues/${venue}/labels/print`, body)
const dish = () => ({ what: 'dish', dish_id: burger })
const says = l => l.missing.map(m => m.text).join('\n')

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a); viewer = as(A.viewer, ids.a); bOwner = as(B.owner, ids.b)
  soho = (await ok(owner.post('/api/venues', { name: 'Soho', slug: 'soho-lab', timezone: 'Europe/London', currency: 'GBP' }))).id
  leeds = (await ok(owner.post('/api/venues', { name: 'Leeds', slug: 'leeds-lab', timezone: 'Europe/London', currency: 'GBP' }))).id
  bVenue = (await ok(bOwner.post('/api/venues', { name: 'Away', slug: 'away-lab', timezone: 'Europe/London' }))).id
  sup = await ok(owner.post('/api/suppliers', { name: 'Brakes', send_method: 'print' }))
  const item = async (name, base_unit, pack) => {
    const i = await ok(owner.post('/api/inventory/items', { name, base_unit }))
    const q = pack && (await ok(owner.post(`/api/inventory/items/${i.id}/quotes`, { supplier_id: sup.id, pack_name: 'Pack', pack_count: 1, ...pack, price: 5 }))).quotes[0]
    return [i, q]
  }
  ;[bun, bunQ] = await item('Brioche bun', 'each', { pack_qty: 24, pack_unit: 'each' })
  ;[mayo, mayoQ] = await item('Mayonnaise', 'g', { pack_qty: 10, pack_unit: 'kg' })
  ;[box] = await item('Burger box', 'each', null)
  sauce = await ok(owner.post('/api/recipes', { name: 'Burger sauce', kind: 'prep', status: 'live', yield_qty: 1, yield_unit: 'kg', shelf_life_hours: 72, lines: [{ item_id: mayo.id, qty: 1, unit: 'kg' }] }))
  const r = await ok(owner.post('/api/recipes', { name: 'Burger', kind: 'dish', status: 'live', shelf_life_hours: 48, lines: [{ item_id: bun.id, qty: 1, unit: 'each' }, { sub_recipe_id: sauce.id, qty: 40, unit: 'g' }, { item_id: box.id, qty: 1, unit: 'each' }] }))
  const m = await ok(owner.post('/api/menus', { name: 'Lunch', slug: 'lunch-lab' }))
  const full = await ok(owner.get('/api/menus/' + m.id))
  await ok(owner.patch('/api/menus/' + m.id, { ...full, sections: [{ title: 'Mains', items: [{ name: 'Burger', price_pence: 900, is_orderable: true, variant_groups: [], variants: [] }] }] }))
  menu = await ok(owner.get('/api/menus/' + m.id))
  burger = menu.sections[0].items[0].id
  await ok(owner.put(`/api/recipe-links/dishes/${burger}/cell`, { recipe_id: r.id }))
  const [hub] = await sql`INSERT INTO pos_devices (tenant_id, venue_id, name, kind, short_code, secret_hash) VALUES (${ids.a}, ${soho}, 'Hub', 'hub', 'HB', 'x') RETURNING id`
  assert.ok(hub)
  ;[{ id: printer }] = await sql`INSERT INTO pos_printers (tenant_id, venue_id, name, connection, host, columns) VALUES (${ids.a}, ${soho}, 'Pass printer', 'hub', '10.0.0.9', 42) RETURNING id`
  ;[{ id: lonely }] = await sql`INSERT INTO pos_printers (tenant_id, venue_id, name, connection, host, columns) VALUES (${ids.a}, ${leeds}, 'Leeds printer', 'hub', '10.0.0.8', 42) RETURNING id`
})
test.after(async () => { await closeApp() })

test('a dish not on a live menu has no label; on one, everything not known is said and nothing prints', async () => {
  assert.equal((await label(dish())).json.code, 'not_live')
  await ok(owner.post(`/api/menus/${menu.id}/publish`, {}))
  const p = await ok(label(dish()))
  assert.equal(p.label.can_print, false); assert.equal(p.ops, null)
  assert.match(says(p.label), /Allergens unknown for Brioche bun/)
  assert.match(says(p.label), /How Mayonnaise is written on a label isn't known/)
  assert.match(says(p.label), /What one Brioche bun weighs/)
  assert.match(says(p.label), /Burger box/, 'a box is an ingredient until someone says it isn\'t food')
  const no = await print({ ...dish(), printer_id: printer })
  assert.equal(no.status, 422); assert.equal(no.json.code, 'label_incomplete')
  assert.equal((await sql`SELECT 1 FROM pos_print_jobs WHERE tenant_id = ${ids.a}`).length, 0)
})

test('the words are kept with the product\'s allergens, and saving its allergens alone keeps them', async () => {
  const put = (q, body) => owner.put(`/api/inventory/quotes/${q.id}/allergens`, { known: true, contains: [], may_contain: [], source: 'Spec sheet', ...body })
  assert.equal((await put(bunQ, { contains: ['gluten'], ingredients_text: 'wheat flour. May contain nuts' })).json.code, 'label_words')
  await ok(put(bunQ, { contains: ['gluten', 'milk'], ingredients_text: 'wheat flour, butter, yeast' }))
  const saved = await ok(put(bunQ, { contains: ['gluten', 'milk'] }))
  assert.equal(saved.quotes[0].ingredients_text, 'wheat flour, butter, yeast')
  await ok(put(mayoQ, { contains: ['eggs'], may_contain: ['mustard'], ingredients_text: 'rapeseed oil, egg yolk' }))
  await ok(owner.patch('/api/inventory/items/' + bun.id, { each_weight_g: 60 }))
  assert.equal((await owner.patch('/api/inventory/items/' + mayo.id, { each_weight_g: 60 })).json.code, 'each_weight')
  await ok(owner.patch('/api/inventory/items/' + box.id, { not_food: true }))
  const p = await ok(label(dish()))
  assert.deepEqual(p.label.missing.map(m => m.text), [
    'Its recipe has gluten, eggs, milk, and the live menu doesn\'t say so', 'Its recipe may contain mustard, and the live menu doesn\'t say so',
  ])
  assert.equal((await print({ ...dish(), printer_id: printer })).status, 422)
})

test('once it agrees with the live menu it prints: a job for the hub, a cut after each', async () => {
  const tags = await sql`SELECT code, standard_key FROM menu_dietary_tags WHERE tenant_id = ${ids.a} AND standard_key IS NOT NULL`
  const code = k => tags.find(t => t.standard_key === k).code
  const full = await ok(owner.get('/api/menus/' + menu.id))
  full.sections[0].items[0].dietary = ['gluten', 'milk', 'eggs', 'mustard'].map(code)
  full.sections[0].items[0].allergen_levels = { [code('mustard')]: 'may_contain' }
  await ok(owner.patch('/api/menus/' + menu.id, full))
  assert.equal((await ok(label(dish()))).label.can_print, false, 'the draft says so, the live menu not yet')
  await ok(owner.post(`/api/menus/${menu.id}/publish`, {}))
  const p = await ok(label(dish()))
  assert.equal(says(p.label), '')
  const text = toText(p.ops, 42).replace(/\s+/g, ' ')
  assert.match(text, /Burger .*Ingredients: Brioche bun \(WHEAT flour, butter, yeast; contains MILK\), Mayonnaise \(rapeseed oil, EGG yolk\)\. May contain: MUSTARD\..*USE BY/)
  const job = await ok(print({ ...dish(), printer_id: printer, copies: 2 }))
  const [row] = await sql`SELECT kind, status, title, ops, venue_id FROM pos_print_jobs WHERE id = ${job.id}`
  assert.deepEqual([row.kind, row.status, row.title, row.venue_id], ['label', 'queued', 'Label: Burger', soho])
  assert.equal(row.ops.filter(o => o.t === 'cut').length, 2)
  assert.ok(row.ops.find(o => o.spans)?.spans.length >= 3)
  const old = await ok(label({ ...dish(), made_at: new Date(Date.now() - 50 * 3600_000).toISOString() }))
  assert.match(says(old.label), /use-by has passed/)
  assert.equal((await print({ ...dish(), printer_id: printer, copies: 31 })).status, 400)
  assert.equal((await label({ ...dish(), options: [{ option_id: 'nope' }] })).json.code, 'option')
})

test('its choices are the live menu\'s, and an allergen of the group\'s own is on it', async () => {
  const [tag] = await sql`INSERT INTO menu_dietary_tags (tenant_id, code, label, glyph, colour, kind) VALUES (${ids.a}, 'kiwi', 'Kiwi', 'Ki', '#15803d', 'allergen') RETURNING code`
  const full = await ok(owner.get('/api/menus/' + menu.id))
  const d = full.sections[0].items[0]
  d.dietary = [...d.dietary, tag.code]
  d.variants = [{ label: 'Chicken', price_pence: 900 }, { label: 'Prawn', price_pence: 1100 }]
  await ok(owner.patch('/api/menus/' + menu.id, full))
  await ok(owner.post(`/api/menus/${menu.id}/publish`, {}))
  const later = await ok(owner.get('/api/menus/' + menu.id))
  later.sections[0].items[0].variants = []
  await ok(owner.patch('/api/menus/' + menu.id, later))
  const p = await ok(label(dish()))
  assert.match(says(p.label), /comes with a choice/, 'taken out of the draft only: a guest still picks one')
  const [picker] = (await ok(owner.get(`/api/stock/venues/${soho}/labels/pickers`))).dishes
  assert.deepEqual(picker.choices[0].options.map(o => o.label), ['Chicken', 'Prawn'])
  const prawn = await ok(label({ ...dish(), options: [{ option_id: picker.choices[0].options[1].id }] }))
  assert.match(says(prawn.label), /What Prawn changes isn't said/)
  await ok(owner.post(`/api/menus/${menu.id}/publish`, {}))
  assert.match(toText((await ok(label(dish()))).ops, 42), /Also contains: KIWI/)
})

test('a prep batch\'s kitchen label prints with something not known, and says so', async () => {
  const body = { what: 'recipe', recipe_id: sauce.id }
  const p = await ok(label(body))
  assert.match(toText(p.ops, 42), /KITCHEN USE ONLY[\s\S]*Contains: EGGS\.[\s\S]*May contain: MUSTARD/)
  await ok(owner.put(`/api/inventory/quotes/${mayoQ.id}/allergens`, { known: false, contains: [], may_contain: [], source: null }))
  const q = await ok(label(body))
  assert.equal(q.label.allergens_known, false)
  assert.match(toText(q.ops, 42).replace(/\s+/g, ' '), /ALLERGENS NOT ALL KNOWN/)
  assert.equal((await print({ ...body, printer_id: printer })).status, 201)
  assert.equal((await label(dish())).json.label.can_print, false, 'the guest\'s label stops again')
})

test('the printers, who may print, and other groups', async () => {
  const p = await ok(owner.get(`/api/stock/venues/${soho}/labels/pickers`))
  assert.deepEqual([p.dishes.map(d => d.name), p.recipes.map(r => r.name), p.printers.map(x => x.problem), p.can_print], [['Burger'], ['Burger sauce'], [null], true])
  const l = await ok(owner.get(`/api/stock/venues/${leeds}/labels/pickers`))
  assert.match(l.printers[0].problem, /No venue hub/)
  assert.equal((await print({ what: 'recipe', recipe_id: sauce.id, printer_id: lonely }, owner, leeds)).json.code, 'printer')
  assert.equal((await print({ what: 'recipe', recipe_id: sauce.id, printer_id: lonely })).status, 404, 'another venue\'s printer')
  assert.equal((await print({ what: 'recipe', recipe_id: sauce.id, printer_id: printer }, viewer)).status, 403)
  assert.equal((await label(dish(), bOwner)).status, 404)
  assert.equal((await label({ what: 'recipe', recipe_id: sauce.id }, bOwner, bVenue)).status, 404)
  assert.equal((await label(dish(), bOwner, bVenue)).status, 404)
})
