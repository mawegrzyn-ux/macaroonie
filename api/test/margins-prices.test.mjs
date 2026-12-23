// Inventory wave 5, margins and prices (23 Dec 2026, migration 401).
// inventory.alerts-basis-decision: the group setting naming the prices the
// price alerts follow (list prices the default); on average paid a supplier's
// price change makes no alert and a delivery booked in dearer does.
// inventory.cost-alerts-more: alerts from a usual supplier switched, a price
// switched off, a recipe saved; a dish back under; snooze and a note.
// inventory.margins-charges-targets: a dish's own target.
// inventory.margins-basis-more: the matrix at a basis, a scenario keeps its
// basis, the Dish margins report's paid columns.
// inventory.option-rules-more: a rule that adds more than one thing; orphan
// rules and section targets cleaned by the nightly sweep.
// inventory.push-prices-more: Push prices to the same dish on other menus,
// and Undo. inventory.engineering-more: unsold dishes in their sections, the
// report subject by venue.
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const { as, ok, sql, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')

let ids, owner, viewer, bOwner, soho, sup, sup2, chicken, cheese, menu, menu2, platter, platter2, toast, platterR, toastR
const SETTINGS = { target_pct: 30, limit_pct: 35, sections: [], dishes: [], alerts_basis: 'standard' }
const alertsOf = dishId => sql`
  SELECT venue_id, old_cost_pct::float8 AS old_cost_pct, new_cost_pct::float8 AS new_cost_pct, old_band, new_band, source, direction, basis, cause, po_id
    FROM cost_alerts WHERE tenant_id = ${ids.a} AND dish_id = ${dishId} ORDER BY at, id`
const clearAlerts = () => sql`DELETE FROM cost_alerts WHERE tenant_id = ${ids.a}`

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  viewer = as(A.viewer, ids.a)
  bOwner = as(B.owner, ids.b)
  soho = (await ok(owner.post('/api/venues', { name: 'Soho', slug: 'soho-w5', timezone: 'Europe/London', currency: 'GBP' }))).id
  await ok(owner.put('/api/purchasing/settings', { receive_without_order: 'anyone' }))
  await ok(owner.put('/api/menu-margins/settings', SETTINGS))
  sup = await ok(owner.post('/api/suppliers', { name: 'Brakes', send_method: 'print' }))
  sup2 = await ok(owner.post('/api/suppliers', { name: 'Bidfood', send_method: 'print' }))
  const item = async (name, price, code) => {
    const i = await ok(owner.post('/api/inventory/items', { name, base_unit: 'g' }))
    const q = (await ok(owner.post(`/api/inventory/items/${i.id}/quotes`, { supplier_id: sup.id, supplier_code: code, pack_name: 'Bag', pack_count: 1, pack_qty: 1, pack_unit: 'kg', price }))).quotes[0]
    return { ...i, quote: q }
  }
  // Chicken £6 a kg (the platter's 500 g is £3.00 of £10 net: 30%, on target), cheese £8 a kg.
  chicken = await item('Chicken thighs', 6, 'CHX-1')
  cheese = await item('Cheddar', 8, 'CHE-1')
  platterR = await ok(owner.post('/api/recipes', { kind: 'dish', status: 'live', name: 'Chicken platter', lines: [{ item_id: chicken.id, qty: 500, unit: 'g' }] }))
  toastR = await ok(owner.post('/api/recipes', { kind: 'dish', status: 'live', name: 'Cheese toast', lines: [{ item_id: cheese.id, qty: 30, unit: 'g' }] }))
  const dishRow = (name, price_pence) => ({ name, price_pence, is_orderable: true, variant_groups: [], variants: [] })
  const makeMenu = async (name, slug) => {
    const m = await ok(owner.post('/api/menus', { name, slug }))
    const full = await ok(owner.get('/api/menus/' + m.id))
    await ok(owner.patch('/api/menus/' + m.id, { ...full, sections: [{ title: 'Mains', items: [dishRow('Chicken platter', 1200), dishRow('Cheese toast', 400), dishRow('Soup of the day', 500)] }] }))
    const out = await ok(owner.get('/api/menus/' + m.id))
    await ok(owner.post(`/api/menus/${m.id}/publish`, {}))
    return out
  }
  menu = await makeMenu('Grill', 'grill-w5')
  menu2 = await makeMenu('Bar', 'bar-w5')
  const dish = (m, name) => m.sections[0].items.find(i => i.name === name).id
  platter = dish(menu, 'Chicken platter'); toast = dish(menu, 'Cheese toast'); platter2 = dish(menu2, 'Chicken platter')
  for (const [d, r] of [[platter, platterR], [toast, toastR], [platter2, platterR]]) await ok(owner.put(`/api/recipe-links/dishes/${d}/cell`, { recipe_id: r.id }))
})
test.after(async () => { await closeApp() })

test('the settings: the alerts basis and a dish\'s own target are saved whole; another group\'s dish refused', async () => {
  const got = await ok(owner.get('/api/menu-margins/settings'))
  assert.equal(got.alerts_basis, 'standard', 'list prices, the default')
  assert.deepEqual(Object.keys(got.alert_bases), ['standard', 'last', 'average'])
  assert.equal((await owner.put('/api/menu-margins/settings', { target_pct: 30, limit_pct: 35, sections: [] })).status, 400, 'every field (rule 13)')
  const bMenu = await ok(bOwner.post('/api/menus', { name: 'Theirs', slug: 'theirs-w5' }))
  const bFull = await ok(bOwner.get('/api/menus/' + bMenu.id))
  await ok(bOwner.patch('/api/menus/' + bMenu.id, { ...bFull, sections: [{ title: 'Mains', items: [{ name: 'Their dish', price_pence: 500, is_orderable: true, variant_groups: [], variants: [] }] }] }))
  const theirs = (await ok(bOwner.get('/api/menus/' + bMenu.id))).sections[0].items[0].id
  assert.equal((await owner.put('/api/menu-margins/settings', { ...SETTINGS, dishes: [{ dish_id: theirs, target_pct: 40, limit_pct: 45 }] })).status, 404)
  assert.equal((await owner.put('/api/menu-margins/settings', { ...SETTINGS, dishes: [{ dish_id: toast, target_pct: 50, limit_pct: 45 }] })).json.code, 'thresholds')
  assert.equal((await viewer.put('/api/menu-margins/settings', SETTINGS)).status, 403)
  const saved = await ok(owner.put('/api/menu-margins/settings', { ...SETTINGS, dishes: [{ dish_id: toast, target_pct: 10, limit_pct: 12 }] }))
  assert.deepEqual(saved.dishes, [{ dish_id: toast, target_pct: 10, limit_pct: 12 }])
  const again = await ok(owner.get('/api/menu-margins/settings'))
  assert.equal(again.dishes[0].name, 'Cheese toast')
  // The toast's £0.24 is 7.2% of £3.33 net: on its own 10% target. Its own limit applies on Menu margins.
  const m = await ok(owner.get(`/api/menu-margins?menu_id=${menu.id}&venue_id=${soho}`))
  const row = m.rows.find(r => r.dish_id === toast)
  assert.equal(row.thresholds.from, 'dish')
  assert.equal(row.band, 'good')
  await ok(owner.put('/api/menu-margins/settings', SETTINGS))
})

test('list prices: a usual supplier switched and a price switched off each make an alert; a fall back is an alert going down', async () => {
  await clearAlerts()
  // Bidfood's chicken at £9 a kg, made the usual supplier: the platter goes to 45%, over its limit.
  const dear = (await ok(owner.post(`/api/inventory/items/${chicken.id}/quotes`, { supplier_id: sup2.id, supplier_code: 'BF-CHX', pack_name: 'Bag', pack_count: 1, pack_qty: 1, pack_unit: 'kg', price: 9 })))
    .quotes.find(q => q.supplier_id === sup2.id)
  await sql`DELETE FROM cost_alerts WHERE tenant_id = ${ids.a}`
  await ok(owner.put(`/api/inventory/items/${chicken.id}/preferred`, { venue_id: null, quote_id: dear.id }))
  let rows = await alertsOf(platter)
  assert.ok(rows.length >= 1, 'an alert from the switch')
  assert.deepEqual([rows[0].source, rows[0].new_band, rows[0].direction, rows[0].basis], ['usual_supplier', 'over', 'up', 'standard'])
  assert.match(rows[0].cause, /^Chicken thighs up 50%/)
  // Bidfood's price switched off: back to Brakes' £6, the platter back on target (a fall).
  await clearAlerts()
  await ok(owner.patch('/api/inventory/quotes/' + dear.id, { is_active: false }))
  rows = await alertsOf(platter)
  assert.ok(rows.length >= 1, 'an alert from the switch-off')
  assert.deepEqual([rows[0].source, rows[0].old_band, rows[0].new_band, rows[0].direction], ['price_off', 'over', 'good', 'down'])
  // The banner's words count it apart.
  const s = await ok(owner.get('/api/cost-alerts/summary?venue_id=' + soho))
  assert.equal(s.count, 0)
  assert.match(s.words, /back under/)
  await ok(owner.put(`/api/inventory/items/${chicken.id}/preferred`, { venue_id: null, quote_id: null }))
})

test('a recipe saved dearer makes an alert; snoozed it leaves the banner, a note is kept', async () => {
  await clearAlerts()
  const r = await ok(owner.get('/api/recipes/' + platterR.id))
  const body = {
    name: r.name, kind: r.kind, category: r.category ?? null, code: r.code ?? null, status: r.status, portions: r.portions, yield_qty: r.yield_qty ?? null, yield_unit: r.yield_unit ?? null,
    loss_pct: r.loss_pct ?? 0, is_active: true, method: r.method ?? null, photo_url: r.photo_url ?? null, shelf_life_hours: r.shelf_life_hours ?? null, notes: r.notes ?? null, variant_of: r.variant_of ?? null,
    lines: [{ item_id: chicken.id, sub_recipe_id: null, qty: 700, unit: 'g', yield_pct: null, note: null }],
  }
  const saved = await owner.put('/api/recipes/' + platterR.id, body)
  assert.equal(saved.status, 200, JSON.stringify(saved.json))
  const rows = await alertsOf(platter)
  assert.ok(rows.length >= 1, 'the recipe made one')
  assert.deepEqual([rows[0].source, rows[0].new_band, rows[0].old_cost_pct, rows[0].new_cost_pct], ['recipe', 'over', 30, 42])
  const list = await ok(owner.get('/api/cost-alerts?venue_id=' + soho))
  const a = list.alerts.find(x => x.dish_id === platter && x.menu_id === menu.id)
  // Snooze: not today, not past 90 days, and off the banner until then.
  const day = n => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10)
  assert.equal((await owner.post(`/api/cost-alerts/${a.id}/snooze`, { until: day(0) })).json.code, 'until')
  assert.equal((await owner.post(`/api/cost-alerts/${a.id}/snooze`, { until: day(120) })).json.code, 'until')
  assert.equal((await viewer.post(`/api/cost-alerts/${a.id}/snooze`, { until: day(3) })).status, 403)
  const before = await ok(owner.get('/api/cost-alerts/summary?venue_id=' + soho))
  await ok(owner.post(`/api/cost-alerts/${a.id}/snooze`, { until: day(3) }))
  const after = await ok(owner.get('/api/cost-alerts/summary?venue_id=' + soho))
  assert.equal(after.count, before.count - 1)
  await ok(owner.put(`/api/cost-alerts/${a.id}/note`, { note: 'Supplier says it falls in January' }))
  const one = (await ok(owner.get('/api/cost-alerts?venue_id=' + soho))).alerts.find(x => x.id === a.id)
  assert.equal(one.note, 'Supplier says it falls in January')
  assert.equal(one.snoozed_until, day(3))
  assert.equal((await bOwner.put(`/api/cost-alerts/${a.id}/note`, { note: 'x' })).status, 404, 'another group\'s alert')
  // Back to 500 g: a fall.
  await ok(owner.put('/api/recipes/' + platterR.id, { ...body, lines: [{ ...body.lines[0], qty: 500 }] }))
  assert.ok((await alertsOf(platter)).some(x => x.direction === 'down' && x.source === 'recipe'))
})

test('average paid: a supplier price change makes no alert; a delivery booked in dearer does', async () => {
  await clearAlerts()
  await ok(owner.put('/api/menu-margins/settings', { ...SETTINGS, alerts_basis: 'average' }))
  // A first delivery at £6 a kg: what Soho paid.
  const deliver = price => ok(owner.post(`/api/purchasing/venues/${soho}/deliveries`, {
    supplier_id: sup.id, lines: [{ item_id: chicken.id, quote_id: chicken.quote.id, received_qty: 10, invoice_price: price }],
    check: { packaging_ok: true, damage_ok: true, quality_ok: true, accepted: true },
  }))
  await deliver(6)
  await clearAlerts()
  await ok(owner.patch('/api/inventory/quotes/' + chicken.quote.id, { price: 12 }))
  assert.equal((await alertsOf(platter)).length, 0, 'a list price moves no price paid')
  // Ten more bags at £12: the average paid is £9 a kg, the platter £4.50 (45%).
  const po = await deliver(12)
  const rows = await alertsOf(platter)
  assert.ok(rows.length >= 1, 'the delivery made one')
  assert.deepEqual([rows[0].source, rows[0].basis, rows[0].new_band, rows[0].po_id], ['delivery', 'average', 'over', po.id])
  assert.match(rows[0].cause, /^Chicken thighs up 50%/)
  await ok(owner.patch('/api/inventory/quotes/' + chicken.quote.id, { price: 6 }))
  await ok(owner.put('/api/menu-margins/settings', SETTINGS))
})

test('the matrix and a scenario at a basis; the Dish margins report\'s paid columns', async () => {
  const std = await ok(owner.get(`/api/recipe-links/dishes/${platter}`))
  const avg = await ok(owner.get(`/api/recipe-links/dishes/${platter}?basis=average`))
  assert.equal(std.basis, 'standard')
  assert.equal(avg.basis, 'average')
  const key = 'v:' + soho + '|any'
  assert.equal(std.cells[key].cost, 3)
  assert.equal(avg.cells[key].cost, 4.5, 'the average paid at Soho')
  assert.equal((await owner.get(`/api/recipe-links/dishes/${platter}?basis=cheapest`)).status, 400)
  const s = await ok(owner.post('/api/cost-scenarios', {
    name: 'Paid', menu_id: menu.id, venue_id: soho, revenue_stream_id: null, order_type_id: null, mix_days: 7, notes: null, basis: 'average', changes: [],
  }))
  assert.equal(s.basis, 'average')
  const opened = await ok(owner.get('/api/cost-scenarios/' + s.id))
  assert.equal(opened.basis, 'average', 'it opens at its own basis')
  assert.equal((await ok(owner.get('/api/cost-scenarios/' + s.id + '?basis=standard'))).basis, 'standard')
  const copy = await ok(owner.post(`/api/cost-scenarios/${s.id}/copy`, {}))
  assert.equal(copy.basis, 'average')
  const run = await ok(owner.post('/api/reports/preview', { spec: {
    subject: 'recipes.margins', kind: 'list', rows: ['dish', 'venue.name', 'cost', 'cost_average', 'cost_pct_average'], sort: [{ by: 'dish', dir: 'asc' }],
  }, fresh: true }))
  assert.match(JSON.stringify(run), /4\.5/, 'the platter at the average paid at Soho')
})

test('Push prices to the same dish on another menu, then Undo where the price is still as pushed', async () => {
  const s = await ok(owner.post('/api/cost-scenarios', {
    name: 'Platter up', menu_id: menu.id, venue_id: null, revenue_stream_id: null, order_type_id: null, mix_days: 7, notes: null, basis: 'standard',
    changes: [{ what: 'price', applies: 'dish', section_id: null, dish_id: platter, how: 'amount', value: 1, round_to: 1, round: 'nearest' }],
  }))
  const alone = await ok(owner.post(`/api/cost-scenarios/${s.id}/push/preview`, {}))
  assert.equal(alone.prices.length, 1)
  assert.deepEqual(alone.other_menus.map(m => m.id), [menu2.id], 'the Bar menu has a Chicken platter too')
  const both = await ok(owner.post(`/api/cost-scenarios/${s.id}/push/preview`, { menu_ids: [menu2.id] }))
  assert.deepEqual(both.prices.map(p => [p.menu_id, p.from_pence, p.to_pence]), [[menu.id, 1200, 1300], [menu2.id, 1200, 1300]])
  assert.equal((await owner.post(`/api/cost-scenarios/${s.id}/push`, { stamp: alone.stamp, menu_ids: [menu2.id] })).json.code, 'changed', 'the stamp covers both')
  const theirs = await ok(bOwner.post('/api/menus', { name: 'Away', slug: 'away-w5' }))
  assert.equal((await owner.post(`/api/cost-scenarios/${s.id}/push/preview`, { menu_ids: [theirs.id] })).status, 404)
  const pushed = await ok(owner.post(`/api/cost-scenarios/${s.id}/push`, { stamp: both.stamp, menu_ids: [menu2.id] }))
  assert.equal(pushed.pushed, 2)
  const priceOn = async (m, d) => (await ok(owner.get('/api/menus/' + m.id))).sections[0].items.find(i => i.id === d).price_pence
  assert.equal(await priceOn(menu, platter), 1300)
  assert.equal(await priceOn(menu2, platter2), 1300)
  // Someone sets the Bar's platter by hand since: Undo keeps it and puts the Grill's back.
  const bar = await ok(owner.get('/api/menus/' + menu2.id))
  bar.sections[0].items.find(i => i.id === platter2).price_pence = 1450
  await ok(owner.patch('/api/menus/' + menu2.id, bar))
  const undo = await ok(owner.post(`/api/cost-scenarios/${s.id}/push/undo`, {}))
  assert.equal(undo.undone, 1)
  assert.deepEqual(undo.kept.map(k => [k.menu_id, k.now_pence, k.why]), [[menu2.id, 1450, 'changed']])
  assert.equal(await priceOn(menu, platter), 1200)
  assert.equal(await priceOn(menu2, platter2), 1450)
  assert.equal((await owner.post(`/api/cost-scenarios/${s.id}/push/undo`, {})).json.code, 'nothing', 'once')
})

test('the nightly sweep: a deleted library option\'s rules and the targets of a section or dish on no menu go', async () => {
  const { sweepRecipeLinks } = await import('../src/services/dishCostSvc.js')
  const gone = randomUUID()
  await sql`INSERT INTO recipe_option_rules (tenant_id, option_id, action) VALUES (${ids.a}, ${gone}, 'nothing')`
  await ok(owner.put('/api/menu-margins/settings', { ...SETTINGS, sections: [{ section_id: menu.sections[0].id, target_pct: 25, limit_pct: 30 }], dishes: [{ dish_id: toast, target_pct: 20, limit_pct: 25 }] }))
  const ghost = randomUUID()
  await sql`UPDATE costing_settings SET dishes = dishes || ${sql.json([{ dish_id: ghost, target_pct: 20, limit_pct: 25 }])}::jsonb,
            sections = sections || ${sql.json([{ section_id: ghost, target_pct: 20, limit_pct: 25 }])}::jsonb WHERE tenant_id = ${ids.a}`
  await sweepRecipeLinks()
  assert.equal((await sql`SELECT 1 FROM recipe_option_rules WHERE tenant_id = ${ids.a} AND option_id = ${gone}`).length, 0)
  const got = await ok(owner.get('/api/menu-margins/settings'))
  assert.deepEqual(got.dishes.map(d => d.dish_id), [toast])
  assert.deepEqual(got.sections.map(x => x.section_id), [menu.sections[0].id])
  await ok(owner.put('/api/menu-margins/settings', SETTINGS))
})

test('an option rule that adds more than one thing is saved, priced and refused for another group\'s item', async () => {
  const blank = { option_id: null, dish_id: null, option_label: null, item_id: null, sub_recipe_id: null, swap_item_id: null, qty: null, unit: null, factor: null, recipe_id: null, note: null }
  const full = await ok(owner.get('/api/menus/' + menu.id))
  const it = full.sections[0].items.find(i => i.id === platter)
  it.variants = [{ label: 'Loaded', price_pence: 200 }]
  await ok(owner.patch('/api/menus/' + menu.id, full))
  await ok(owner.post(`/api/menus/${menu.id}/publish`, {}))
  const body = { ...blank, dish_id: platter, option_label: 'Loaded', action: 'add', item_id: cheese.id, qty: 30, unit: 'G', also: [{ item_id: chicken.id, sub_recipe_id: null, qty: 100, unit: 'g' }] }
  const saved = await ok(owner.put('/api/recipe-options/rules', body))
  assert.equal(saved.rule.text, 'Adds 30 g Cheddar, 100 g Chicken thighs')
  assert.deepEqual(saved.rule.also, [{ item_id: chicken.id, sub_recipe_id: null, qty: 100, unit: 'g' }])
  const bItem = await ok(bOwner.post('/api/inventory/items', { name: 'Theirs', base_unit: 'g' }))
  assert.equal((await owner.put('/api/recipe-options/rules', { ...body, also: [{ item_id: bItem.id, sub_recipe_id: null, qty: 1, unit: 'g' }] })).status, 404)
  assert.equal((await owner.put('/api/recipe-options/rules', { ...body, action: 'remove', also: body.also })).json.code, 'rule')
  // Costed: the platter £3.00, with Loaded 30 g cheese (£0.24) and 100 g chicken (£0.60).
  const cost = await ok(owner.get(`/api/recipe-links/dishes/${platter}/cost?venue_id=${soho}&options=` + encodeURIComponent(JSON.stringify([{ option_id: 'v:Loaded' }]))))
  assert.match(JSON.stringify(cost), /3\.84/)
  // The one-off option taken off again (its price would be the platter's from price).
  const back = await ok(owner.get('/api/menus/' + menu.id))
  back.sections[0].items.find(i => i.id === platter).variants = []
  await ok(owner.patch('/api/menus/' + menu.id, back))
  await ok(owner.post(`/api/menus/${menu.id}/publish`, {}))
})

test('review fix: a recipe save that swaps an ingredient costs before with the one taken out', async () => {
  await clearAlerts()
  const r = await ok(owner.get('/api/recipes/' + platterR.id))
  const body = {
    name: r.name, kind: r.kind, category: r.category ?? null, code: r.code ?? null, status: r.status, portions: r.portions, yield_qty: r.yield_qty ?? null, yield_unit: r.yield_unit ?? null,
    loss_pct: r.loss_pct ?? 0, is_active: true, method: r.method ?? null, photo_url: r.photo_url ?? null, shelf_life_hours: r.shelf_life_hours ?? null, notes: r.notes ?? null, variant_of: r.variant_of ?? null,
    lines: [{ item_id: cheese.id, sub_recipe_id: null, qty: 500, unit: 'g', yield_pct: null, note: null }],
  }
  // 500 g chicken (£3.00, 30%) swapped for 500 g cheddar (£4.00, 40%): crossed from 30%, never from an uncosted 0%.
  await ok(owner.put('/api/recipes/' + platterR.id, body))
  const rows = (await alertsOf(platter)).filter(x => x.source === 'recipe')
  const m = await ok(owner.get(`/api/menu-margins?menu_id=${menu.id}&venue_id=${soho}`))
  assert.ok(rows.length >= 1, JSON.stringify(m.rows.map(x => [x.name, x.cost, x.cost_pct, x.band, x.price_pence])))
  assert.deepEqual([rows[0].old_cost_pct, rows[0].new_cost_pct, rows[0].direction], [30, 40, 'up'])
  await ok(owner.put('/api/recipes/' + platterR.id, { ...body, lines: [{ ...body.lines[0], item_id: chicken.id }] }))
})
