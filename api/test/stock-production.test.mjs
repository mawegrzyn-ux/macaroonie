// Prep batches kept as stock (inventory.production, migration 414): keeping one
// (a prep recipe that says what it makes, off to begin with, Manage only); a
// batch takes its ingredients off and goes on at what they cost there, once for
// one save sent twice; what sold or was wasted before it was kept took the
// ingredients, after it the batch, on one day too; a batch inside another taken
// as the batch; counts, transfers and variance of one; its price never a second
// average; a batch with an unpriced ingredient having no cost, said so; undone
// by whoever made it or Manage; its recipe held to its unit; its item never
// bought, merged, edited or put on a recipe; recipe costs the same whoever keeps
// what; permissions and other groups.
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const { as, ok, sql, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')
const usage = await import('../src/services/stockUsageSvc.js')

let ids, owner, operator, viewer, bOwner, soho, leeds, bVenue, eatIn
let mayo, ketchup, bun, saffron, sauce, special, burgerR, burger, today, sauceItem, specialItem, sup
const near = (a, b, msg) => assert.ok(a != null && Math.abs(a - b) < 1e-3, (msg || '') + ': ' + a + ' is not ' + b)
const sweep = async () => { const r = await usage.sweepStockUsage(null, { again: 0 }); assert.equal(r.failed, 0); return r }
const used = async (venue, item) => {
  const [r] = await sql`SELECT qty_base::float8 AS q FROM stock_usage_days WHERE tenant_id = ${ids.a} AND venue_id = ${venue} AND item_id = ${item} AND day = ${today}::date`
  return r?.q ?? 0
}
const stock = async venue => Object.fromEntries((await ok(owner.get('/api/stock/venues/' + venue))).items.map(i => [i.name, i]))
const batch = (venue, body, who = owner) => who.post(`/api/stock/venues/${venue}/production`, body)
const page = (venue, who = owner) => ok(who.get(`/api/stock/venues/${venue}/production`))
const minsAgo = m => new Date(Date.now() - m * 60_000)

async function sell(venueId, qty, at) {
  const [d] = await sql`INSERT INTO pos_days (tenant_id, venue_id, business_date, opened_at, closed_at) VALUES (${ids.a}, ${venueId}, ${today}::date, ${at}, now()) RETURNING id`
  const id = 'c-' + randomUUID(), line = 'l-' + randomUUID()
  await sql`
    INSERT INTO pos_checks (id, tenant_id, venue_id, day_id, mode, status, opened_at, closed_at, subtotal, total, state, last_seq, order_type_id)
    VALUES (${id}, ${ids.a}, ${venueId}, ${d.id}, 'counter', 'closed', ${at}, ${at}, 0, 0, ${sql.json({ id, lines: [{ id: line, item_id: burger, name: 'Burger', qty, modifiers: [], combo: null }] })}, 1, ${eatIn})`
  await sql`INSERT INTO pos_check_lines (id, tenant_id, venue_id, check_id, day_id, item_id, name, qty, gross, net, vat, status) VALUES (${line}, ${ids.a}, ${venueId}, ${id}, ${d.id}, ${burger}, 'Burger', ${qty}, 1200, 1000, 200, 'sent')`
}

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a); operator = as(A.operator, ids.a); viewer = as(A.viewer, ids.a); bOwner = as(B.owner, ids.b)
  soho = (await ok(owner.post('/api/venues', { name: 'Soho', slug: 'soho-prod', timezone: 'Europe/London', currency: 'GBP' }))).id
  leeds = (await ok(owner.post('/api/venues', { name: 'Leeds', slug: 'leeds-prod', timezone: 'Europe/London', currency: 'GBP' }))).id
  bVenue = (await ok(bOwner.post('/api/venues', { name: 'Away', slug: 'away-prod', timezone: 'Europe/London' }))).id
  await sql`INSERT INTO pos_settings (tenant_id, venue_id) SELECT ${ids.a}, x FROM unnest(${[soho, leeds]}::uuid[]) x ON CONFLICT DO NOTHING`
  eatIn = (await ok(owner.get('/api/tax-rates'))).order_types.find(t => t.name === 'Eat in').id
  await ok(owner.put('/api/purchasing/settings', { receive_without_order: 'anyone' }))
  sup = await ok(owner.post('/api/suppliers', { name: 'Brakes', send_method: 'print' }))
  const lines = []
  const item = async (name, base_unit, pack, price) => {
    const i = await ok(owner.post('/api/inventory/items', { name, base_unit }))
    if (!price) return i
    const q = (await ok(owner.post(`/api/inventory/items/${i.id}/quotes`, { supplier_id: sup.id, pack_name: 'Pack', pack_count: 1, ...pack, price }))).quotes[0]
    lines.push({ item_id: i.id, quote_id: q.id, received_qty: 2 })
    return i
  }
  mayo = await item('Mayonnaise', 'g', { pack_qty: 10, pack_unit: 'kg' }, 40)     // 0.004 a gram
  ketchup = await item('Ketchup', 'g', { pack_qty: 5, pack_unit: 'kg' }, 10)      // 0.002 a gram
  bun = await item('Brioche bun', 'each', { pack_qty: 24, pack_unit: 'each' }, 7.2)
  saffron = await item('Saffron', 'g')
  await ok(owner.post(`/api/purchasing/venues/${soho}/deliveries`, { supplier_id: sup.id, lines, check: { packaging_ok: true, damage_ok: true, quality_ok: true, accepted: true } }))
  await sql`UPDATE purchase_orders SET received_at = now() - interval '5 hours' WHERE tenant_id = ${ids.a}`
  sauce = await ok(owner.post('/api/recipes', { name: 'Burger sauce', kind: 'prep', status: 'live', yield_qty: 2, yield_unit: 'kg', shelf_life_hours: 72, lines: [{ item_id: mayo.id, qty: 1.5, unit: 'kg' }, { item_id: ketchup.id, qty: 500, unit: 'g' }] }))
  special = await ok(owner.post('/api/recipes', { name: 'Smoky sauce', kind: 'prep', status: 'live', yield_qty: 1, yield_unit: 'kg', lines: [{ sub_recipe_id: sauce.id, qty: 800, unit: 'g' }, { item_id: ketchup.id, qty: 200, unit: 'g' }] }))
  burgerR = await ok(owner.post('/api/recipes', { name: 'Burger', kind: 'dish', status: 'live', lines: [{ item_id: bun.id, qty: 1, unit: 'each' }, { sub_recipe_id: sauce.id, qty: 40, unit: 'g' }] }))
  const m = await ok(owner.post('/api/menus', { name: 'Lunch', slug: 'lunch-prod' }))
  const full = await ok(owner.get('/api/menus/' + m.id))
  await ok(owner.patch('/api/menus/' + m.id, { ...full, sections: [{ title: 'Mains', items: [{ name: 'Burger', price_pence: 1200, is_orderable: true, variant_groups: [], variants: [] }] }] }))
  burger = (await ok(owner.get('/api/menus/' + m.id))).sections[0].items[0].id
  await ok(owner.post(`/api/menus/${m.id}/publish`, {}))
  await ok(owner.put(`/api/recipe-links/dishes/${burger}/cell`, { recipe_id: burgerR.id }))
  ;({ today } = await usage.venueToday(sql, ids.a, soho))
})
test.after(async () => { await closeApp() })

test('nothing is kept to begin with; a prep recipe that says what it makes can be, by Manage', async () => {
  const p = await page(soho)
  assert.deepEqual([p.kept, p.batches], [[], []])
  assert.deepEqual(p.others.map(o => o.name), ['Burger sauce', 'Smoky sauce'])
  assert.equal((await page(soho, viewer)).others.length, 0)
  const early = await batch(soho, { recipe_id: sauce.id, qty: 1, unit: 'batch' })
  assert.equal(early.status, 422); assert.equal(early.json.code, 'not_kept')
  assert.equal((await owner.put('/api/stock/production/recipes/' + burgerR.id, { keep: true })).status, 422)
  assert.equal((await operator.put('/api/stock/production/recipes/' + sauce.id, { keep: true })).status, 403)
  assert.equal((await bOwner.put('/api/stock/production/recipes/' + sauce.id, { keep: true })).status, 404)
  const costBefore = (await ok(owner.get(`/api/recipes/${burgerR.id}?venue_id=${soho}`)))
  sauceItem = (await ok(owner.put('/api/stock/production/recipes/' + sauce.id, { keep: true }))).item_id
  assert.equal((await ok(owner.put('/api/stock/production/recipes/' + sauce.id, { keep: true }))).item_id, sauceItem, 'twice is once')
  const costAfter = (await ok(owner.get(`/api/recipes/${burgerR.id}?venue_id=${soho}`)))
  assert.deepEqual(costAfter.cost, costBefore.cost, 'a recipe costs its ingredients, kept or not')
  // Kept since two hours ago, for what sells either side of it below.
  await sql`UPDATE stock_batches SET held_from = ${minsAgo(120)} WHERE tenant_id = ${ids.a}`
})

test('a batch takes its ingredients off and goes on at what they cost; one save is one batch', async () => {
  const body = { recipe_id: sauce.id, qty: 1, unit: 'batch', made_at: minsAgo(100).toISOString() }
  const pv = await ok(owner.post(`/api/stock/venues/${soho}/production/preview`, body))
  assert.equal(pv.qty_base, 2000)
  near(pv.cost, 7, '1.5 kg at 4 and 500 g at 2')
  assert.deepEqual(pv.items.map(i => [i.name, i.qty_base]), [['Ketchup', 500], ['Mayonnaise', 1500]])
  assert.equal((await page(soho)).batches.length, 0, 'a preview saves nothing')
  const save_key = randomUUID()
  const first = await batch(soho, { ...body, save_key })
  assert.equal(first.status, 201)
  const again = await batch(soho, { ...body, save_key })
  assert.equal(again.status, 200); assert.equal(again.json.id, first.json.id); assert.equal(again.json.again, true)
  const changed = await batch(soho, { ...body, qty: 2, save_key })
  assert.equal(changed.status, 409); assert.equal(changed.json.code, 'saved_before')
  const p = await page(soho)
  assert.equal(p.batches.length, 1)
  assert.equal(new Date(p.batches[0].use_by) - new Date(p.batches[0].made_at), 72 * 3600_000)
  assert.equal(p.kept[0].on_hand, null, 'never counted: not known, as any item')
  const s = await stock(soho)
  assert.equal(s['Burger sauce'].made_since, 2000)
  assert.equal(s.Mayonnaise.prepped_since, -1500)
  const moves = await ok(owner.get(`/api/stock/venues/${soho}/items/${sauceItem}/moves`))
  assert.ok(JSON.stringify(moves).includes('Batch made: Burger sauce'))
  assert.equal((await batch(soho, { recipe_id: sauce.id, qty: 1, unit: 'batch', made_at: minsAgo(180).toISOString() })).json.code, 'before_kept')
  assert.equal((await batch(soho, { recipe_id: sauce.id, qty: 1, unit: 'l' })).status, 422)
})

test('what sold before it was kept took the ingredients, after it the batch, on one day', async () => {
  await sell(soho, 5, minsAgo(150))
  await sell(soho, 10, minsAgo(60))
  await sweep()
  assert.equal(await used(soho, sauceItem), 400, 'ten burgers of the batch')
  assert.equal(await used(soho, mayo.id), 150, 'five burgers of its mayonnaise, by 30 g each')
  assert.equal(await used(soho, bun.id), 15)
  const [d] = await sql`SELECT sum(cost)::float8 AS cost FROM dish_cost_days WHERE tenant_id = ${ids.a} AND dish_id = ${burger} AND venue_id = ${soho}`
  near(d.cost, 15 * 0.3 + 15 * 0.04 * 3.5, 'the batch costs what its ingredients did, so the dish costs the same either way')
  assert.equal((await sweep()).days, 0)
})

test('wasted before it was kept its ingredients went, after it the batch', async () => {
  const reason = (await ok(owner.get('/api/stock/waste-reasons')))[0].id
  const w = at => ok(owner.post(`/api/stock/venues/${soho}/waste`, { what: 'recipe', recipe_id: sauce.id, qty: 200, unit: 'g', reason_id: reason, wasted_at: minsAgo(at).toISOString() }))
  assert.deepEqual((await w(150)).items.map(i => i.name).sort(), ['Ketchup', 'Mayonnaise'])
  const after = await w(50)
  assert.deepEqual(after.items.map(i => [i.name, i.qty_base]), [['Burger sauce', 200]])
  near(after.value, 0.7)
  // Nobody has made any at Leeds, where nothing was booked in: its recipe's price there, and nothing known of the shelf.
  await sell(leeds, 1, minsAgo(40))
  await sweep()
  assert.equal(await used(leeds, sauceItem), 40)
  assert.equal(await used(leeds, mayo.id), 0)
  const [d] = await sql`SELECT cost::float8 AS cost FROM dish_cost_days WHERE tenant_id = ${ids.a} AND venue_id = ${leeds}`
  near(d.cost, 0.3 + 0.14)
})

test('a batch made with another takes that one, never its ingredients again', async () => {
  specialItem = (await ok(owner.put('/api/stock/production/recipes/' + special.id, { keep: true }))).item_id
  const before = await stock(soho)
  // Nine tenths came out of one batch's ingredients.
  const b = await ok(batch(soho, { recipe_id: special.id, qty: 900, unit: 'g', batches: 1 }))
  assert.deepEqual(b.items.map(i => [i.name, i.qty_base]), [['Burger sauce', 800], ['Ketchup', 200]])
  near(b.cost, 800 * 0.0035 + 200 * 0.002)
  const s = await stock(soho)
  assert.equal(s['Smoky sauce'].made_since, 900)
  assert.equal(s['Burger sauce'].prepped_since, -800)
  assert.equal(s.Mayonnaise.prepped_since, before.Mayonnaise.prepped_since, 'no mayonnaise a second time')
})

test('it is counted, moved and explained as any item, at one average paid', async () => {
  const count = async (qty) => {
    const c = await ok(owner.post(`/api/stock/venues/${soho}/counts`, { kind: 'full' }))
    await ok(owner.put(`/api/stock/counts/${c.id}/lines`, { item_id: sauceItem, area_id: null, entries: [{ qty, unit: 'g' }] }))
    await ok(owner.post(`/api/stock/counts/${c.id}/submit`, { all_zero: true }))
    return ok(owner.post(`/api/stock/counts/${c.id}/approve`, {}))
  }
  await count(600)
  assert.equal((await stock(soho))['Burger sauce'].on_hand, 600)
  await ok(batch(soho, { recipe_id: sauce.id, qty: 500, unit: 'g' }))
  const t = await ok(owner.post(`/api/stock/venues/${soho}/transfers`, { to_venue_id: leeds, item_id: sauceItem, qty: 300, unit: 'g' }))
  await ok(owner.post(`/api/stock/transfers/${t.id}/receive`, { lines: [{ line_id: t.lines[0].id, qty: 300, unit: 'g' }] }))
  assert.equal((await stock(soho))['Burger sauce'].on_hand, 800)
  await count(750)
  const [{ id: period }] = await sql`SELECT id FROM stock_periods WHERE tenant_id = ${ids.a} AND venue_id = ${soho} AND to_at IS NOT NULL`
  const v = await ok(owner.get(`/api/stock/venues/${soho}/variance?period=${period}`))
  const row = v.rows.find(r => r.item_id === sauceItem)
  assert.deepEqual([row.opening, row.made, row.transfers_out, row.closing, row.actual, row.unexplained], [600, 500, 300, 750, 50, 50])
  near(row.price, 0.0035)
  const m = v.rows.find(r => r.item_id === mayo.id)
  assert.equal(m.prepped, 375); assert.equal(m.unexplained, m.actual)
})

test('an ingredient with no price: the batch has no cost, and the page says so', async () => {
  const odd = await ok(owner.post('/api/recipes', { name: 'Saffron water', kind: 'prep', status: 'live', yield_qty: 1, yield_unit: 'l', lines: [{ item_id: saffron.id, qty: 2, unit: 'g' }, { item_id: ketchup.id, qty: 10, unit: 'g' }] }))
  const empty = await ok(owner.post('/api/recipes', { name: 'Water', kind: 'prep', status: 'live', yield_qty: 1, yield_unit: 'l', lines: [] }))
  for (const r of [odd, empty]) await ok(owner.put('/api/stock/production/recipes/' + r.id, { keep: true }))
  const b = await ok(batch(soho, { recipe_id: odd.id, qty: 500, unit: 'ml' }))
  assert.equal(b.cost, null); assert.equal(b.unpriced, 1); assert.equal(b.qty_base, 500)
  assert.equal((await batch(soho, { recipe_id: empty.id, qty: 1, unit: 'batch' })).json.code, 'nothing_taken')
  assert.equal((await stock(soho))['Saffron water'].value ?? null, null)
})

test('undone it was never made: whoever logged it that day, or Manage', async () => {
  const b = await ok(batch(soho, { recipe_id: sauce.id, qty: 1, unit: 'kg' }))
  const had = (await stock(soho)).Mayonnaise.on_hand
  assert.equal((await viewer.post(`/api/stock/production/${b.id}/undo`, {})).status, 403)
  assert.equal((await bOwner.post(`/api/stock/production/${b.id}/undo`, {})).status, 404)
  const u = await ok(owner.post(`/api/stock/production/${b.id}/undo`, {}))
  assert.ok(u.undone_at)
  assert.equal((await stock(soho)).Mayonnaise.on_hand, had + 750)
  assert.equal((await owner.post(`/api/stock/production/${b.id}/undo`, {})).status, 409)
})

test('its item is never bought, edited, merged or put on a recipe; its recipe stays in its unit', async () => {
  const quote = await owner.post(`/api/inventory/items/${sauceItem}/quotes`, { supplier_id: sup.id, pack_name: 'Tub', pack_count: 1, pack_qty: 1, pack_unit: 'kg', price: 5 })
  assert.equal(quote.json.code, 'prep_batch')
  await assert.rejects(sql`INSERT INTO inv_quotes (tenant_id, item_id, supplier_id, pack_qty, pack_unit, pack_base_qty, price) VALUES (${ids.a}, ${sauceItem}, ${sup.id}, 1, 'kg', 1000, 5)`)
  const list = await ok(owner.get('/api/inventory/items'))
  assert.ok(!(list.items || list).some(i => i.id === sauceItem), 'not on Items and prices')
  const merge = await owner.post(`/api/inventory/items/${mayo.id}/merge`, { from_id: sauceItem, item_id: sauceItem })
  assert.ok(merge.status >= 400 || (merge.json.problems || []).length, JSON.stringify(merge.json))
  const dish = await owner.post('/api/recipes', { name: 'Dip', kind: 'dish', status: 'live', lines: [{ item_id: sauceItem, qty: 50, unit: 'g' }] })
  assert.equal(dish.json.code, 'prep_batch')
  const full = await ok(owner.get('/api/recipes/' + sauce.id))
  const asBody = r => ({ category: r.category ?? null, code: r.code ?? null, portions: r.portions ?? 1, method: r.method ?? null, photo_url: null, variant_of: null, notes: null, is_active: true, name: r.name, kind: r.kind, status: r.status, yield_qty: r.yield_qty, yield_unit: r.yield_unit, loss_pct: r.loss_pct, shelf_life_hours: r.shelf_life_hours, lines: r.lines.map(l => ({ item_id: l.item_id, sub_recipe_id: l.sub_recipe_id, qty: l.qty, unit: l.unit })) })
  const body = asBody(full.recipe || full)
  const litres = await owner.put('/api/recipes/' + sauce.id, { ...body, yield_unit: 'l' })
  assert.equal(litres.json.code, 'kept_as_stock', JSON.stringify(litres.json))
  await ok(owner.put('/api/recipes/' + sauce.id, { ...body, name: 'House sauce' }))
  assert.ok((await stock(soho))['House sauce'], 'its item takes the new name')
  assert.ok((await owner.delete('/api/recipes/' + sauce.id)).status >= 400)
})

test('suggesting, ordering and booking in: an ingredient of a batch is offered, the batch never', async () => {
  const { supplierItems } = await import('../src/services/stockForecastSvc.js')
  let offered
  await assert.rejects(sql.begin(async tx => {
    await tx`DELETE FROM stock_usage_days WHERE tenant_id = ${ids.a} AND item_id = ${mayo.id}`
    offered = await supplierItems(tx, ids.a, { id: soho }, sup.id, { today })
    throw new Error('put back')
  }), /put back/)
  assert.ok(offered.some(i => i.item_id === mayo.id), 'only batches use it')
  assert.equal((await ok(owner.get(`/api/purchasing/venues/${soho}/catalog?all=1&search=sauce`))).length, 0)
  const booked = await owner.post(`/api/purchasing/venues/${soho}/deliveries`, { supplier_id: sup.id, lines: [{ item_id: sauceItem, received_qty: 1, pack_name: 'Tub', pack_count: 1, pack_qty: 1, pack_unit: 'kg' }], check: { packaging_ok: true, damage_ok: true, quality_ok: true, accepted: true } })
  assert.ok(booked.status >= 400 && booked.status < 500, JSON.stringify(booked.json))
})

test('stopped, what sells takes the ingredients again, and what sold while it was kept still took the batch', async () => {
  await ok(owner.put('/api/stock/production/recipes/' + sauce.id, { keep: false }))
  const was = await used(soho, sauceItem)
  const mayoWas = await used(soho, mayo.id)
  await sell(soho, 2, new Date())
  await sweep()
  assert.equal(await used(soho, sauceItem), was)
  near(await used(soho, mayo.id), mayoWas + 60)
  assert.ok(!(await page(soho)).kept.some(k => k.recipe_id === sauce.id))
  assert.equal((await ok(owner.put('/api/stock/production/recipes/' + sauce.id, { keep: true }))).item_id, sauceItem, 'kept again: the same item')
  // Stopped again: still in the next full count, and gone from the one after a count that finds none.
  await ok(owner.put('/api/stock/production/recipes/' + sauce.id, { keep: false }))
  const full = async () => {
    const c = await ok(owner.post(`/api/stock/venues/${soho}/counts`, { kind: 'full' }))
    const has = !!(await ok(owner.get('/api/stock/counts/' + c.id))).items?.[sauceItem]
    await ok(owner.post(`/api/stock/counts/${c.id}/submit`, { all_zero: true }))
    await ok(owner.post(`/api/stock/counts/${c.id}/approve`, {}))
    return has
  }
  assert.equal(await full(), true, 'what was left is counted, so the period knows its food cost')
  assert.equal(await full(), false)
  const r = await ok(owner.get('/api/recipes/' + sauce.id))
  const rec = r.recipe || r
  const body = { name: rec.name, category: null, code: rec.code ?? null, kind: 'prep', status: 'live', portions: 1, yield_qty: 2, yield_unit: 'l', loss_pct: 0, shelf_life_hours: 72, method: null, photo_url: null, variant_of: null, notes: null, is_active: true, lines: rec.lines.map(l => ({ item_id: l.item_id, sub_recipe_id: l.sub_recipe_id, qty: l.qty, unit: l.unit })) }
  assert.equal((await owner.put('/api/recipes/' + sauce.id, body)).json.code, 'kept_as_stock', 'days sold while it was kept still need its unit')
  await ok(owner.patch(`/api/recipes/${sauce.id}/active`, { is_active: false }))
  await ok(owner.patch(`/api/recipes/${sauce.id}/active`, { is_active: true }))
  assert.equal((await batch(bVenue, { recipe_id: sauce.id, qty: 1, unit: 'batch' })).status, 404)
  assert.equal((await batch(soho, { recipe_id: sauce.id, qty: 1, unit: 'batch' }, viewer)).status, 403)
})
