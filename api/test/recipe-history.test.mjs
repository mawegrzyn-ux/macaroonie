// Recipe history (inventory.recipe-cost-history, migration 379): the database
// keeps a version of a recipe each time what it costs by changes (its lines,
// portions, what it makes), once per transaction, and not for a save that
// changes nothing it costs by (the method). The recipe page's history lists
// the versions with what changed and what each cost then and at today's
// prices; why_cost_changed costs the dish on the recipe and the menu price as
// they were, and splits the change into recipe changes and supplier prices;
// the report subject Recipe costs on past days; Costing view for money;
// another group's recipe refused.
import test from 'node:test'
import assert from 'node:assert/strict'

const { as, ok, sql, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')
const { getApp } = await import('./support/app.mjs')

let ids, owner, bOwner, viewer, soho, cheddar, recipe, menu, dish
const quiet = { info() {}, warn() {}, error() {}, debug() {}, child() { return this } }
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/
const close = (a, b, what) => assert.ok(Math.abs(Number(a) - Number(b)) < 1e-6, `${what}: ${a} against ${b}`)
const versions = id => sql`SELECT valid_from, content, seeded FROM recipe_versions WHERE recipe_id = ${id} ORDER BY valid_from`
// The venue's days: late on a summer evening London is already on the next one.
const day = n => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date(Date.now() + n * 86400000))

async function pepper(sub, name, input) {
  const { makeContext } = await import('../src/ai/context.js')
  const { audienceTools, parseInput } = await import('../src/ai/tools/index.js')
  const app = await getApp()
  const ctx = makeContext({
    app, channel: 'staff_chat', tenantId: ids.a, log: quiet,
    auth: { authorization: 'Bearer test:' + sub }, principal: { sub, email: sub + '@test.local' }, actor: sub + '@test.local',
  })
  const tool = audienceTools('staff').find(t => t.name === name)
  return tool.run(ctx, parseInput(tool, input))
}

const saveBody = (r, lines, extra = {}) => ({
  name: r.name, kind: r.kind, category: r.category, code: r.code, status: r.status, yield_qty: r.yield_qty, yield_unit: r.yield_unit,
  portions: r.portions, loss_pct: r.loss_pct, method: r.method, photo_url: r.photo_url, shelf_life_hours: r.shelf_life_hours,
  variant_of: r.variant_of, notes: r.notes, is_active: r.is_active,
  lines: lines.map(l => ({ item_id: l.item_id, sub_recipe_id: l.sub_recipe_id ?? null, qty: l.qty, unit: l.unit, yield_pct: l.yield_pct ?? null, note: l.note ?? null })),
  ...extra,
})

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  viewer = as(A.viewer, ids.a)
  bOwner = as(B.owner, ids.b)
  soho = (await ok(owner.post('/api/venues', { name: 'Soho', slug: 'soho-rh', timezone: 'Europe/London', currency: 'GBP' }))).id
  const sup = await ok(owner.post('/api/suppliers', { name: 'Brakes', send_method: 'print' }))
  cheddar = await ok(owner.post('/api/inventory/items', { name: 'Cheddar', base_unit: 'g' }))
  cheddar.quote = (await ok(owner.post(`/api/inventory/items/${cheddar.id}/quotes`, { supplier_id: sup.id, supplier_code: 'CH-1', pack_name: 'Block', pack_count: 1, pack_qty: 1, pack_unit: 'kg', price: 10 }))).quotes[0]
  // Cheese toast: 30 g of cheddar at £10 a kg, £0.30.
  recipe = await ok(owner.post('/api/recipes', { name: 'Cheese toast', kind: 'dish', status: 'live', lines: [{ item_id: cheddar.id, qty: 30, unit: 'g' }] }))
  const m = await ok(owner.post('/api/menus', { name: 'Cafe', slug: 'cafe-rh' }))
  const full = await ok(owner.get('/api/menus/' + m.id))
  await ok(owner.patch('/api/menus/' + m.id, { ...full, sections: [{ title: 'Toasts', items: [{ name: 'Cheese toast', price_pence: 500, is_orderable: true, variant_groups: [], variants: [] }] }] }))
  menu = await ok(owner.get('/api/menus/' + m.id))
  dish = menu.sections[0].items[0].id
  await ok(owner.post(`/api/menus/${menu.id}/publish`, {}))
  await ok(owner.put(`/api/recipe-links/dishes/${dish}/cell`, { recipe_id: recipe.id }))
})
test.after(async () => { await closeApp() })

test('a version is kept once per save, and not for a save that changes nothing it costs by', async () => {
  const first = await versions(recipe.id)
  assert.equal(first.length, 1, 'made: one version, after its lines were written')
  assert.equal(first[0].seeded, false)
  assert.equal(first[0].content.lines.length, 1)
  assert.equal(first[0].content.lines[0].qty, 30)
  // The method alone: no version.
  const r = await ok(owner.get('/api/recipes/' + recipe.id))
  await ok(owner.put('/api/recipes/' + recipe.id, saveBody(r, r.lines, { method: 'Toast the bread.' })))
  assert.equal((await versions(recipe.id)).length, 1)
})

test('history and why_cost_changed: the recipe and the menu price as they were, the change split', async () => {
  // Ten days ago: the recipe, the price and the menu as they are now.
  await sql`UPDATE recipe_versions SET valid_from = now() - interval '10 days' WHERE recipe_id = ${recipe.id}`
  await sql`UPDATE recipes SET created_at = now() - interval '10 days' WHERE id = ${recipe.id}`
  await sql`UPDATE inv_quotes SET created_at = now() - interval '11 days' WHERE id = ${cheddar.quote.id}`
  await sql`UPDATE inv_price_history SET changed_at = now() - interval '11 days' WHERE quote_id = ${cheddar.quote.id}`
  await sql`UPDATE menu_releases SET goes_live_at = now() - interval '10 days', created_at = now() - interval '10 days' WHERE menu_id = ${menu.id}`
  // Today: 40 g in the recipe, cheddar to £12 a kg, the dish to £6.
  const r = await ok(owner.get('/api/recipes/' + recipe.id))
  await ok(owner.put('/api/recipes/' + recipe.id, saveBody(r, [{ ...r.lines[0], qty: 40 }])))
  await ok(owner.patch('/api/inventory/quotes/' + cheddar.quote.id, { price: 12 }))
  const m = await ok(owner.get('/api/menus/' + menu.id))
  m.sections[0].items[0].price_pence = 600
  await ok(owner.patch('/api/menus/' + menu.id, m))
  await ok(owner.post(`/api/menus/${menu.id}/publish`, {}))
  assert.equal((await versions(recipe.id)).length, 2)

  const w = await ok(owner.get(`/api/cost-alerts/why?dish_id=${dish}&venue_id=${soho}&since=${day(-5)}`))
  close(w.cost_then, 0.3, 'then: 30 g at £10 a kg')
  close(w.cost_now, 0.48, 'now: 40 g at £12 a kg')
  close(w.change, 0.18, 'the change')
  close(w.from_recipes, 0.1, '10 g more at then\'s price')
  close(w.from_prices, 0.08, 'today\'s 40 g at £2 a kg more')
  assert.equal(w.price_then_pence, 500)
  assert.equal(w.price_pence, 600)
  assert.equal(w.on_menu_then, true)
  assert.equal(w.recipes_changed.length, 1)
  assert.deepEqual(w.recipes_changed[0].changes, ['Cheddar: 30 g to 40 g'])
  assert.deepEqual(w.recipes_no_history, [])
  // Pepper: the split and the change in words, no ids.
  const out = await pepper(A.owner, 'why_cost_changed', { dish: 'cheese toast', venue: 'Soho', since: day(-5) })
  assert.equal(out.change_from, '+£0.10 from recipe changes, +£0.08 from supplier prices')
  assert.match(out.recipes_changed_since[0], /^Cheese toast \(last .*\): Cheddar: 30 g to 40 g$/)
  assert.match(out.cost_pct, / then at £5\.00, .* now at £6\.00/)
  assert.doesNotMatch(JSON.stringify(out), UUID)

  // The page's history: newest first, what changed, then and at today's prices.
  const h = await ok(owner.get(`/api/recipes/${recipe.id}/history?venue_id=${soho}`))
  assert.equal(h.versions.length, 2)
  assert.equal(h.versions[0].current, true)
  assert.deepEqual(h.versions[0].changes, ['Cheddar: 30 g to 40 g'])
  close(h.versions[0].per_unit_then, 0.48, 'the current version at today\'s prices')
  assert.deepEqual(h.versions[1].changes, ['Made'])
  close(h.versions[1].per_unit_then, 0.3, 'the first version at its own day\'s price')
  close(h.versions[1].per_unit_today_prices, 0.36, 'the first version\'s 30 g at today\'s £12')
  assert.equal(h.costs_shown, true)
})

test('a day before the dish was on the live menu: no cost % then, and Pepper says so once', async () => {
  const w = await ok(owner.get(`/api/cost-alerts/why?dish_id=${dish}&venue_id=${soho}&since=${day(-15)}`))
  assert.equal(w.on_menu_then, false)
  assert.equal(w.cost_pct_then, null)
  assert.equal(w.price_then_pence, null)
  assert.ok(w.cost_pct_now > 0)
  const out = await pepper(A.owner, 'why_cost_changed', { dish: 'cheese toast', venue: 'Soho', since: day(-15) })
  assert.doesNotMatch(out.cost_pct, /then/)
  assert.equal(out.menu_then, 'Not on the live menu then: no cost % then')
})

test('the report: Recipe costs on past days, at each end of the period', async () => {
  const rep = await ok(owner.post('/api/reports/preview', {
    spec: {
      subject: 'recipes.cost_history', kind: 'list', rows: ['date', 'name', 'venue.name', 'unit_cost', 'known'],
      params: [{ key: 'period', type: 'period', default: { from: day(-5), to: day(0) } }], filters: [{ field: 'date', op: 'in_period', param: 'period' }],
    },
  }))
  const at = d => rep.rows.find(x => String(x.cells[0]).slice(0, 10) === d && x.cells[1] === 'Cheese toast' && x.cells[2] === 'Soho')?.cells
  close(at(day(-5))[3], 0.3, 'five days ago')
  close(at(day(0))[3], 0.48, 'today')
  assert.equal(at(day(-5))[4], true)
})

test('money needs Costing view; another group\'s recipe is not found', async () => {
  const [role] = await sql`INSERT INTO tenant_roles (tenant_id, key, label, permissions, is_builtin)
    VALUES (${ids.a}, 'rh_cook', 'Cook', ${sql.json({ recipes: 'view' })}, false) RETURNING id`
  await sql`UPDATE users SET custom_role_id = ${role.id} WHERE auth0_user_id = ${A.viewer} AND tenant_id = ${ids.a}`
  try {
    const h = await ok(viewer.get(`/api/recipes/${recipe.id}/history`))
    assert.equal(h.costs_shown, false)
    assert.ok(h.versions.every(v => !('cost_then' in v) && !('per_unit_then' in v)))
    assert.deepEqual(h.versions[0].changes, ['Cheddar: 30 g to 40 g'], 'what changed shows without money')
  } finally {
    await sql`UPDATE users SET custom_role_id = NULL WHERE auth0_user_id = ${A.viewer} AND tenant_id = ${ids.a}`
  }
  assert.equal((await bOwner.get(`/api/recipes/${recipe.id}/history`)).status, 404)
})
