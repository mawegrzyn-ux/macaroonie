// Inventory wave 7, usage, variance and food cost (migration 405): drink cost
// apart from food cost with retail goods in neither (inventory.drink-cost);
// what marks usage to be worked out again (usage-marks-more); a closed day's
// late sales kept apart from a recipe changed since, and in the day's dish
// figures (late-sales-apart); a period's net sales split at a count taken in
// the middle of trading (outstanding 536); an estimated actual for a week
// between counts (weekly-actual-cost); the Sold tab by order type and stream
// with an honest total, food cost on Today (sold-margins-more); rules about one
// item, till voids, undo and reversals (rule-triggers-items); Home's items with
// no price without Purchasing view (setup-gap-no-price); a gone dish under its
// menu (dashboard-trading-week).
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const { as, ok, sql, getApp, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')
const usage = await import('../src/services/stockUsageSvc.js')
const { weekFigures, venueWeek } = await import('../src/services/stockFoodCostSvc.js')
const { foodSales } = await import('../src/services/stockVarianceSvc.js')
const { sweepVoidWaste } = await import('../src/services/stockSvc.js')
const { tellVoidWaste } = await import('../src/services/stockWasteEvents.js')

let ids, owner, viewer, bOwner, soho, today, sup
let chicken, lemon, gin, candle, bowlR, menu, bowl, tart, fizz, candleDish, eatIn, stream, p1
const near = (a, b, msg) => assert.ok(a != null && Math.abs(a - b) < 0.011, (msg || '') + ': ' + a + ' is not ' + b)
const hoursAgo = n => new Date(Date.now() - n * 3600000)

async function asRole(permissions, fn) {
  const [role] = await sql`INSERT INTO tenant_roles (tenant_id, key, label, permissions, is_builtin)
    VALUES (${ids.a}, ${'r_' + Math.random().toString(36).slice(2, 8)}, 'Wave 7', ${sql.json(permissions)}, false) RETURNING id`
  await sql`UPDATE users SET custom_role_id = ${role.id} WHERE auth0_user_id = ${A.viewer} AND tenant_id = ${ids.a}`
  try { return await fn() } finally {
    await sql`UPDATE users SET custom_role_id = NULL WHERE auth0_user_id = ${A.viewer} AND tenant_id = ${ids.a}`
  }
}

/** A closed till check on the trading today, closed at `at`: lines [{ item_id, name, qty, net, status }]. */
async function tillCheck(lines, { at = new Date(), type = null, revenue = null } = {}) {
  const [d] = await sql`
    INSERT INTO pos_days (tenant_id, venue_id, business_date, opened_at, closed_at, is_generated)
    VALUES (${ids.a}, ${soho}, ${today}::date, ${new Date(at.getTime() - 3600000)}, ${at}, false) RETURNING id`
  const id = 'c-' + randomUUID()
  const withIds = lines.map(l => ({ ...l, id: 'l-' + randomUUID() }))
  const state = { id, lines: withIds.map(l => ({ id: l.id, item_id: l.item_id, name: l.name, qty: l.qty, modifiers: [], combo: null })) }
  await sql`
    INSERT INTO pos_checks (id, tenant_id, venue_id, day_id, mode, status, opened_at, closed_at, subtotal, total, state, last_seq, is_generated, order_type_id, revenue_stream_id)
    VALUES (${id}, ${ids.a}, ${soho}, ${d.id}, 'counter', 'closed', ${new Date(at.getTime() - 1800000)}, ${at}, 0, 0, ${sql.json(state)}, 1, false, ${type}, ${revenue})`
  for (const l of withIds) {
    const voided = l.status === 'voided'
    await sql`
      INSERT INTO pos_check_lines (id, tenant_id, venue_id, check_id, day_id, item_id, name, qty, gross, net, vat, status, void_waste, voided_at, void_day_id, void_reason)
      VALUES (${l.id}, ${ids.a}, ${soho}, ${id}, ${d.id}, ${l.item_id}, ${l.name}, ${l.qty}, ${l.net}, ${l.net}, 0, ${l.status || 'sent'},
              ${voided ? true : null}, ${voided ? at : null}, ${voided ? d.id : null}, ${voided ? 'Dropped' : null})`
  }
  return withIds
}

async function count(kind, lines, at) {
  const c = await ok(owner.post(`/api/stock/venues/${soho}/counts`, kind === 'full'
    ? { kind: 'full', counted_at: at.toISOString() }
    : { counted_at: at.toISOString(), lines: lines.map(l => ({ item_id: l.item.id, qty: l.qty, unit: l.item.base_unit })) }))
  if (kind !== 'full') return c
  for (const l of lines) await ok(owner.put(`/api/stock/counts/${c.id}/lines`, { item_id: l.item.id, area_id: null, entries: [{ qty: l.qty, unit: l.item.base_unit }] }))
  await ok(owner.post(`/api/stock/counts/${c.id}/submit`, { all_zero: true }))
  return ok(owner.post(`/api/stock/counts/${c.id}/approve`, {}))
}

const recompute = () => ok(owner.post(`/api/stock/venues/${soho}/usage/recompute`, { from: today, to: today }), 'recompute')
const dirty = async () => (await sql`SELECT dirty_from FROM stock_usage_venues WHERE tenant_id = ${ids.a} AND venue_id = ${soho}`)[0]?.dirty_from ?? null
const clean = () => sql`UPDATE stock_usage_venues SET dirty_from = NULL, dirty_at = NULL WHERE tenant_id = ${ids.a}`
const patchMenu = async sections => {
  const full = await ok(owner.get('/api/menus/' + menu.id))
  await ok(owner.patch('/api/menus/' + menu.id, { ...full, sections: sections(full.sections) }))
}

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  viewer = as(A.viewer, ids.a)
  bOwner = as(B.owner, ids.b)
  soho = (await ok(owner.post('/api/venues', { name: 'Soho', slug: 'soho-w7', timezone: 'Europe/London', currency: 'GBP' }))).id
  sup = await ok(owner.post('/api/suppliers', { name: 'Brakes', send_method: 'print' }))
  const item = async (name, base, price, size = 1000) => {
    const i = await ok(owner.post('/api/inventory/items', { name, base_unit: base }))
    if (price != null) await ok(owner.post(`/api/inventory/items/${i.id}/quotes`, { supplier_id: sup.id, pack_name: 'Pack', pack_count: 1, pack_qty: size, pack_unit: base, price }))
    return i
  }
  // Chicken £6 a kg, lemon £2 a kg, gin £20 a litre, a candle £3.
  chicken = await item('Chicken thighs', 'g', 6)
  lemon = await item('Lemons', 'g', 2)
  gin = await item('House gin', 'ml', 20)
  candle = await item('Candle stock', 'each', 3, 1)
  const recipe = (name, lines) => ok(owner.post('/api/recipes', { name, kind: 'dish', status: 'live', lines }))
  bowlR = await recipe('Chicken bowl', [{ item_id: chicken.id, qty: 200, unit: 'g' }, { item_id: lemon.id, qty: 20, unit: 'g' }])
  const fizzR = await recipe('Gin fizz', [{ item_id: gin.id, qty: 50, unit: 'ml' }, { item_id: lemon.id, qty: 20, unit: 'g' }])
  const candleR = await recipe('Candle', [{ item_id: candle.id, qty: 1, unit: 'each' }])
  menu = await ok(owner.post('/api/menus', { name: 'All day', slug: 'all-day-w7' }))
  const dish = (name, extra = {}) => ({ name, price_pence: 1000, is_orderable: true, variant_groups: [], variants: [], ...extra })
  await patchMenu(() => [
    { title: 'Bowls', items: [dish('Chicken bowl'), dish('Lemon tart')] },
    { title: 'Cocktails', items: [dish('Gin fizz')] },
    { title: 'Shop', item_type: 'goods', items: [dish('Candle')] },
  ])
  const full = await ok(owner.get('/api/menus/' + menu.id))
  const idOf = n => full.sections.flatMap(s => s.items).find(i => i.name === n).id
  bowl = idOf('Chicken bowl'); tart = idOf('Lemon tart'); fizz = idOf('Gin fizz'); candleDish = idOf('Candle')
  await ok(owner.post(`/api/menus/${menu.id}/publish`, {}))
  for (const [d, r] of [[bowl, bowlR], [fizz, fizzR], [candleDish, candleR]]) await ok(owner.put(`/api/recipe-links/dishes/${d}/cell`, { recipe_id: r.id }))
  ;({ today } = await usage.venueToday(sql, ids.a, soho))
  ;[eatIn] = await sql`INSERT INTO order_types (tenant_id, name, sort_order) VALUES (${ids.a}, 'Wave 7 eat in', 90) RETURNING id`
  ;[stream] = await sql`INSERT INTO pos_revenue_streams (tenant_id, venue_id, name) VALUES (${ids.a}, ${soho}, 'Garden bar') RETURNING id`
  await ok(owner.put('/api/stock/variance-settings', { band_pct: 1, item_pct: 3, item_pounds: 2 }))
  await count('full', [{ item: chicken, qty: 10000 }, { item: lemon, qty: 2000 }, { item: gin, qty: 3000 }, { item: candle, qty: 20 }], hoursAgo(72))
  await tillCheck([
    { item_id: bowl, name: 'Chicken bowl', qty: 10, net: 10000 }, { item_id: tart, name: 'Lemon tart', qty: 5, net: 2500 },
    { item_id: candleDish, name: 'Candle', qty: 2, net: 2000 },
  ], { at: hoursAgo(0.5), type: eatIn.id })
  await tillCheck([{ item_id: fizz, name: 'Gin fizz', qty: 10, net: 8000 }], { at: hoursAgo(0.4), revenue: stream.id })
  await recompute()
})
test.after(async () => { await closeApp() })

test('what a dish counts as: its section\'s name, the item shared by the dishes that used it', async () => {
  const rows = await sql`SELECT dish_id, drink, item_type, menu_id, menu FROM dish_cost_days WHERE tenant_id = ${ids.a}`
  const of = id => rows.find(r => r.dish_id === id)
  assert.deepEqual([of(bowl).drink, of(fizz).drink, of(candleDish).drink], [false, true, false])
  assert.equal(of(candleDish).item_type, 'goods')
  assert.deepEqual([of(bowl).menu_id, of(bowl).menu], [menu.id, 'All day'], 'the menu it was on is kept')
  const [l] = await sql`SELECT qty_base::float8 AS q, kinds FROM stock_usage_days WHERE tenant_id = ${ids.a} AND item_id = ${lemon.id}`
  assert.equal(l.q, 400)
  assert.deepEqual(l.kinds, { food: 200, drink: 200 })
})

test('a period\'s food cost and drink cost are apart, retail goods in neither', async () => {
  // 300 g of chicken more than the recipes, 100 ml of gin more, one candle gone.
  const closing = await count('full', [{ item: chicken, qty: 7700 }, { item: lemon, qty: 1600 }, { item: gin, qty: 2400 }, { item: candle, qty: 17 }], new Date())
  p1 = closing.periods_made[0]
  const v = await ok(owner.get(`/api/stock/venues/${soho}/variance?period=${p1}`))
  assert.equal(v.food_cost.net_food_pence, 12500, 'the bowls and the tart')
  assert.equal(v.drink_cost.net_drink_pence, 8000)
  near(v.food_cost.theoretical_value, 12 + 0.4, 'chicken and half the lemons')
  near(v.food_cost.actual_value, 13.8 + 0.4)
  near(v.drink_cost.theoretical_value, 10 + 0.4)
  near(v.drink_cost.actual_value, 12 + 0.4)
  near(v.drink_cost.actual_pct, 12.4 / 80 * 100)
  near(v.totals.actual_value, 13.8 + 0.8 + 12 + 9, 'the totals still hold every item, the candles too')
  assert.equal(v.rows.find(r => r.item_id === chicken.id).share_pct, Math.round(1.8 / 205 * 10000) / 100, 'a share of food and drink sales')
  // Without till reports neither is shown.
  await asRole({ stock: 'view', costing: 'view' }, async () => {
    const s = await ok(viewer.get(`/api/stock/venues/${soho}/variance?period=${p1}`))
    assert.equal(s.food_cost, null)
    assert.equal(s.drink_cost, null)
  })
})

test('the group says which sections are drinks: the open days are worked out again; nobody else\'s sections', async () => {
  await clean()
  const { sections } = await ok(owner.get('/api/menu-margins/drinks'))
  assert.deepEqual(sections.map(s => [s.title, s.drink]), [['Bowls', false], ['Cocktails', true]], 'the shop is not food or drink')
  const all = on => sections.map(s => ({ section_id: s.section_id, drink: on(s) }))
  await ok(owner.put('/api/menu-margins/drinks', { sections: all(s => s.drink) }))
  assert.equal(await dirty(), null, 'the same ticks change nothing')
  const r = await ok(owner.put('/api/menu-margins/drinks', { sections: all(() => false) }))
  assert.ok(r.sections.every(s => !s.drink))
  assert.ok(await dirty(), 'marked')
  await recompute()
  const v = await ok(owner.get(`/api/stock/venues/${soho}/variance?period=${p1}`))
  assert.equal(v.drink_cost, null)
  assert.equal(v.food_cost.net_food_pence, 20500)
  await ok(owner.put('/api/menu-margins/drinks', { sections: all(s => s.by_name) }))
  assert.deepEqual((await sql`SELECT drink_sections FROM costing_settings WHERE tenant_id = ${ids.a}`)[0].drink_sections, [], 'back to the names')
  await recompute()
  // The targets' Save leaves the ticks alone, and View can't save them.
  assert.equal((await viewer.put('/api/menu-margins/drinks', { sections: [] })).status, 403)
  assert.equal((await owner.put('/api/menu-margins/drinks', { sections: [{ section_id: randomUUID(), drink: true }] })).status, 404)
  assert.equal((await bOwner.put('/api/menu-margins/drinks', { sections: all(() => true) })).status, 404, 'another group\'s sections')
})

test('a yield, a unit\'s size and a menu save mark usage; a name doesn\'t, nor does a group with no recipes', async () => {
  const marks = async (what, fn, want = true) => { await clean(); await fn(); assert.equal(!!(await dirty()), want, what) }
  await marks('an item\'s name', () => ok(owner.patch('/api/inventory/items/' + lemon.id, { notes: 'Unwaxed' })), false)
  await marks('its yield', () => ok(owner.patch('/api/inventory/items/' + lemon.id, { yield_pct: 80 })))
  await marks('the same yield', () => ok(owner.patch('/api/inventory/items/' + lemon.id, { yield_pct: 80 })), false)
  await ok(owner.patch('/api/inventory/items/' + lemon.id, { yield_pct: 100 }))
  let unit
  await marks('a unit added', async () => { unit = (await ok(owner.post(`/api/inventory/items/${lemon.id}/units`, { name: 'slice', base_qty: 5 }))).units[0] })
  await marks('its size', () => ok(owner.patch('/api/inventory/units/' + unit.id, { base_qty: 6 })))
  await marks('its name', () => ok(owner.patch('/api/inventory/units/' + unit.id, { name: 'wedge' })), false)
  await marks('the import\'s yield', () => ok(owner.post('/api/inventory/import', { file: Buffer.from('Item,Base unit,Yield %\nLemons,g,90').toString('base64') })))
  await ok(owner.patch('/api/inventory/items/' + lemon.id, { yield_pct: 100 }))
  await marks('a menu saved', () => patchMenu(s => s))
  await marks('a translation read', () => ok(owner.get('/api/menus/' + menu.id)), false)
  const m = await ok(bOwner.post('/api/menus', { name: 'Theirs', slug: 'theirs-w7' }))
  await ok(bOwner.patch('/api/menus/' + m.id, { ...(await ok(bOwner.get('/api/menus/' + m.id))), sections: [] }))
  assert.equal((await sql`SELECT count(*)::int AS n FROM stock_usage_venues WHERE tenant_id = ${ids.b}`)[0].n, 0, 'no recipes: nothing starts')
})

test('the Sold tab: by order type and revenue stream, and a total over what was costed', async () => {
  const s = await ok(owner.get(`/api/menu-margins/sold?venue_id=${soho}&from=${today}&to=${today}`))
  assert.deepEqual(s.order_types.map(t => [t.name, t.net_pence]), [['Wave 7 eat in', 14500], [null, 8000]])
  assert.deepEqual(s.streams.map(t => [t.name, t.net_pence]), [[null, 14500], ['Garden bar', 8000]])
  assert.equal(s.total.net_pence, 22500)
  assert.equal(s.total.costed_net_pence, 20000, 'the tart has no recipe')
  assert.equal(s.total.costed_share_pct, 88.9)
  const cost = 12.4 + 10.4 + 6
  near(s.total.cost_pct, Math.round(cost / 200 * 1000) / 10)
  assert.equal(s.total.gp_pence, 20000 - Math.round(cost * 100), 'GP leaves the tart\'s sales out')
  await asRole({ costing: 'view' }, async () => {
    const c = await ok(viewer.get(`/api/menu-margins/sold?venue_id=${soho}&from=${today}&to=${today}`))
    for (const k of ['net_pence', 'costed_net_pence', 'costed_share_pct', 'gp_pence']) assert.ok(!(k in c.total) && !(k in c.order_types[0]), k)
  })
})

test('late sales on a closed day are the late sales alone, whatever the recipe says since, and in the day\'s dish figures', async () => {
  await ok(owner.post(`/api/stock/periods/${p1}/close`, {}))
  await sql`UPDATE recipe_lines SET qty = 250 WHERE tenant_id = ${ids.a} AND recipe_id = ${bowlR.id} AND item_id = ${chicken.id}`
  await recompute()
  assert.equal((await sql`SELECT count(*)::int AS n FROM stock_usage_late WHERE tenant_id = ${ids.a}`)[0].n, 0, 'a recipe alone makes nothing late')
  await tillCheck([{ item_id: bowl, name: 'Chicken bowl', qty: 4, net: 4000 }], { at: hoursAgo(0.3), type: eatIn.id })
  await recompute()
  const late = await sql`SELECT li.qty_base::float8 AS q, l.net_food_pence::int AS food, l.net_drink_pence::int AS drink, l.lines FROM stock_usage_late l
    JOIN stock_usage_late_items li ON li.late_id = l.id WHERE l.tenant_id = ${ids.a} AND li.item_id = ${chicken.id}`
  assert.deepEqual(late.map(x => ({ ...x })), [{ q: 1000, food: 4000, drink: 0, lines: 1 }], 'four bowls, and nothing of the ten sold before')
  await recompute()
  assert.equal((await sql`SELECT count(*)::int AS n FROM stock_usage_late WHERE tenant_id = ${ids.a}`)[0].n, 1, 'kept once')
  const soldBowls = async () => (await ok(owner.get(`/api/menu-margins/sold?venue_id=${soho}&from=${today}&to=${today}`))).dishes.find(d => d.dish_id === bowl)
  assert.deepEqual([(await soldBowls()).qty, (await soldBowls()).net_pence], [14, 14000], 'the Sold tab has them')
  const week = await weekFigures(sql, ids.a, soho, await venueWeek(sql, ids.a, soho), { estimate: false })
  assert.equal(week.theoretical.net_food_pence, 16500, 'and so does the week')
  // The closed period stands; they are in the next one's sales, once.
  assert.equal((await ok(owner.get(`/api/stock/venues/${soho}/variance?period=${p1}`))).food_cost.net_food_pence, 12500)
  assert.equal((await ok(owner.get(`/api/stock/venues/${soho}/variance?period=current`))).food_cost.net_food_pence, 4000)
  // A late line taken back (a check voided after all) goes back out.
  await sql`UPDATE pos_check_lines SET qty = 3, net = 3000, gross = 3000 WHERE tenant_id = ${ids.a} AND item_id = ${bowl} AND qty = 4`
  await sql`UPDATE pos_checks SET updated_at = now() WHERE tenant_id = ${ids.a}`
  await recompute()
  assert.deepEqual([(await soldBowls()).qty, (await soldBowls()).net_pence], [13, 13000])
  // Reopened: the day is worked out whole again, nothing twice.
  await ok(owner.post(`/api/stock/periods/${p1}/reopen`, { note: 'Late sales' }))
  assert.equal((await sql`SELECT count(*)::int AS n FROM dish_cost_days WHERE tenant_id = ${ids.a} AND late_id IS NOT NULL`)[0].n, 0)
  assert.equal((await soldBowls()).qty, 13)
})

test('a period\'s net sales are split at a count taken in the middle of trading, as its usage is', async () => {
  const at = m => new Date(Date.parse(today + 'T12:00:00Z') + m * 60000)
  const [mark] = await sql`SELECT last_sale_at, before_at FROM stock_usage_marks WHERE tenant_id = ${ids.a} AND venue_id = ${soho} AND day = ${today}::date`
  await sql`UPDATE stock_usage_marks SET before_at = ${at(0)}, last_sale_at = ${at(60)} WHERE tenant_id = ${ids.a} AND venue_id = ${soho} AND day = ${today}::date`
  await sql`UPDATE dish_cost_days SET before_net_pence = 5000 WHERE tenant_id = ${ids.a} AND dish_id = ${bowl}`
  try {
    const [first, second] = await Promise.all([
      foodSales(sql, ids.a, { id: randomUUID(), venue_id: soho, from_at: at(-600), to_at: at(30) }),
      foodSales(sql, ids.a, { id: randomUUID(), venue_id: soho, from_at: at(30), to_at: at(600) }),
    ])
    assert.equal(first.net_food_pence, 5000, 'what sold before the count')
    assert.equal(first.net_drink_pence, 0)
    assert.equal(second.net_food_pence, 15500 - 5000)
    assert.equal(second.net_drink_pence, 8000)
  } finally {
    await sql`UPDATE stock_usage_marks SET before_at = ${mark.before_at}, last_sale_at = ${mark.last_sale_at} WHERE tenant_id = ${ids.a} AND venue_id = ${soho} AND day = ${today}::date`
    await recompute()
  }
})

test('a week between counts has an estimate that says what it rests on, never as a counted figure', async () => {
  const start = await venueWeek(sql, ids.a, soho)
  const w = await ok(owner.get(`/api/stock/venues/${soho}/food-cost/week`))
  assert.equal(w.week_start, start)
  assert.ok(w.estimate, JSON.stringify(w.lines))
  // By now 13 bowls at 250 g say more than the counts found gone, and more gin went than was sold (nothing yet, minutes into a new week).
  assert.ok(w.estimate.loss_value <= 0 && w.drink.estimate.loss_value >= 0, JSON.stringify([w.estimate, w.drink.estimate]))
  assert.ok(['period', 'key_counts', 'running'].includes(w.estimate.basis))
  assert.match(w.lines.join(' '), /an estimate and not a counted figure/)
  assert.match(w.estimate.words, /^Rests on/)
  near(w.estimate.value, w.theoretical.theoretical_value + w.estimate.waste_value + w.estimate.loss_value)
  assert.notEqual(w.actual?.own, true, 'no period is this very week')
  const brief = await ok(owner.get(`/api/stock/venues/${soho}/food-cost/week?brief=1`))
  assert.equal(brief.estimate, null)
  assert.deepEqual(await ok(owner.get(`/api/stock/venues/${soho}/week`)).then(r => r.week_start), start)
  assert.equal((await bOwner.get(`/api/stock/venues/${soho}/week`)).status, 404)
  // A venue with one count has nothing to estimate from.
  const other = (await ok(owner.post('/api/venues', { name: 'Leeds', slug: 'leeds-w7', timezone: 'Europe/London', currency: 'GBP' }))).id
  assert.equal((await ok(owner.get(`/api/stock/venues/${other}/food-cost/week`))).estimate, null)
})

test('Today: the week\'s theoretical food cost for Costing and Till reports view', async () => {
  const feed = await ok(owner.get(`/api/ops/today?venue_id=${soho}`))
  const w = await ok(owner.get(`/api/stock/venues/${soho}/food-cost/week?brief=1`))
  assert.equal(feed.summary.food_cost.theoretical_pct, w.theoretical.theoretical_pct)
  assert.equal(feed.summary.food_cost.drink_pct, w.drink.theoretical.theoretical_pct)
  assert.equal(feed.summary.food_cost.reads_low, true, 'the tart has no recipe')
  await asRole({ costing: 'view', stock: 'view' }, async () => {
    assert.equal((await ok(viewer.get(`/api/ops/today?venue_id=${soho}`))).summary.food_cost, undefined)
  })
})

test('Home offers items with no price to a Supplier orders setup manager without Purchasing view', async () => {
  const saffron = await ok(owner.post('/api/inventory/items', { name: 'Saffron', base_unit: 'g' }))
  await ok(owner.post('/api/recipes', { name: 'Saffron rice', kind: 'dish', status: 'live', lines: [{ item_id: saffron.id, qty: 1, unit: 'g' }] }))
  await asRole({ purchasing_setup: 'manage' }, async () => {
    const home = await ok(viewer.get(`/api/ops/today?venue_id=${soho}`))
    const s = home.suggestions.find(x => x.key === 'setup:items_no_price')
    assert.ok(s, JSON.stringify(home.suggestions))
    assert.deepEqual([s.link, s.label], ['/inventory', 'Items and prices'])
  })
  // Hidden from their role in the menu designer: not offered.
  await asRole({ purchasing_setup: 'manage' }, async () => {
    const [u] = await sql`SELECT custom_role_id FROM users WHERE auth0_user_id = ${A.viewer} AND tenant_id = ${ids.a}`
    await sql`UPDATE nav_items SET hidden_role_ids = ARRAY[${u.custom_role_id}]::uuid[] WHERE tenant_id = ${ids.a} AND route = '/inventory'`
    try {
      assert.ok(!(await ok(viewer.get(`/api/ops/today?venue_id=${soho}`))).suggestions.some(x => x.key === 'setup:items_no_price'))
    } finally { await sql`UPDATE nav_items SET hidden_role_ids = '{}' WHERE tenant_id = ${ids.a} AND route = '/inventory'` }
  })
})

const firings = id => sql`SELECT event_key, status, result FROM pepper_rule_firings WHERE tenant_id = ${ids.a} AND rule_id = ${id} ORDER BY fired_at`
async function waitFor(fn, what) {
  for (let i = 0; i < 60; i++) { const r = await fn(); if (r) return r; await new Promise(r2 => setTimeout(r2, 100)) }
  assert.fail('waited for ' + what)
}

test('rules on one item: waste with it in, a till void once, an undo only when asked, variance on it', async () => {
  const make = (name, trigger, conditions, task) => ok(owner.post('/api/ai/rules', { rule: { name, trigger, conditions, action_tool: 'add_hs_action', action_input: { task } } }))
  const lemons = await make('Lemons wasted', 'waste_logged', { item: 'lemon' }, 'Why was {item} wasted in {what}? ({how})')
  const undone = await make('Undone', 'waste_logged', { source: 'undone' }, '{what} was {how}')
  const reasons = await ok(owner.get('/api/stock/waste-reasons'))
  const logged = await ok(owner.post(`/api/stock/venues/${soho}/waste`, { what: 'dish', dish_id: bowl, qty: 1, unit: 'each', reason_id: reasons[0].id }))
  await ok(owner.post(`/api/stock/venues/${soho}/waste`, { what: 'item', item_id: chicken.id, qty: 100, unit: 'g', reason_id: reasons[0].id }))
  await waitFor(async () => (await firings(lemons.id)).some(f => f.status === 'done'), 'the lemons rule')
  assert.deepEqual((await firings(lemons.id)).map(f => f.event_key), ['waste_logged:' + logged.id], 'the bowl has lemon in it, the chicken has none')
  await ok(owner.post(`/api/stock/waste/${logged.id}/undo`, {}))
  await waitFor(async () => (await firings(undone.id)).some(f => f.status === 'done'), 'the undo rule')
  assert.equal((await firings(lemons.id)).length, 1, 'an undo is not waste')
  // A till void marked wasted: kept by the sweep, told once.
  const [line] = await tillCheck([{ item_id: bowl, name: 'Chicken bowl', qty: 2, net: 2000, status: 'voided' }], { at: hoursAgo(0.2) })
  await sweepVoidWaste()
  const app = await getApp()
  assert.equal((await tellVoidWaste(app, null, { tenantIds: [ids.a] })).voids, 1)
  assert.equal((await firings(lemons.id)).at(-1).event_key, 'waste_logged:void:' + line.id)
  await ok(owner.get(`/api/stock/venues/${soho}/waste`))
  assert.equal((await tellVoidWaste(app, null, { tenantIds: [ids.a] })).voids, 0, 'read again, never told again')
  const tasks = await sql`SELECT task FROM hs_action_log WHERE tenant_id = ${ids.a} AND task LIKE 'Why was Lemons%'`
  assert.deepEqual(tasks.map(t => t.task).sort(), ['Why was Lemons wasted in Chicken bowl? (logged by a person)', 'Why was Lemons wasted in Chicken bowl? (voided on the till)'])
  // Variance: the gin over £1, on closing; the chicken's rule by the flag; lemons never.
  const ginRule = await make('Gin', 'variance_over_band', { item: 'gin', pounds_over: 1 }, 'Count {item} again')
  const lemonRule = await make('Lemon variance', 'variance_over_band', { item: 'lemon' }, 'Count {item} again')
  await ok(owner.post(`/api/stock/periods/${p1}/close`, {}))
  await waitFor(async () => (await firings(ginRule.id)).some(f => f.status === 'done'), 'the gin rule')
  assert.equal((await firings(lemonRule.id)).length, 0)
  assert.equal((await sql`SELECT count(*)::int AS n FROM hs_action_log WHERE tenant_id = ${ids.a} AND task = 'Count House gin again'`)[0].n, 1)
  // An item's amount never goes into an H&S action.
  const r = await owner.post('/api/ai/rules', { rule: { name: 'x', trigger: 'waste_logged', conditions: {}, action_tool: 'add_hs_action', action_input: { task: '{item} £{item_value}' } } })
  assert.equal(r.status, 422)
})

test('the report\'s own SQL for what a row counts as and how much was costed follows the shared rules', async () => {
  const { SALE_KIND, COSTED_SHARE } = await import('../src/reports/catalogue/stock.js')
  const { saleKind } = await import('../../shared/drinks.js')
  const { costedPart } = await import('../../shared/costing.js')
  const rows = []
  for (const item_type of ['food', 'goods', 'service', null]) for (const left_out of [null, 'open', 'service', 'gone']) for (const drink of [true, false]) rows.push({ item_type, left_out, drink, qty: 1, cost: 1, uncosted_qty: 0 })
  for (const [qty, cost, uncosted_qty] of [[10, null, 10], [10, 3, 0], [10, 3, 5], [10, 3, 10], [-2, -1, 0], [-2, -1, -1], [0, 1, 0]]) rows.push({ item_type: 'food', left_out: null, drink: false, qty, cost, uncosted_qty })
  const got = await sql`SELECT ${sql.unsafe(SALE_KIND.replaceAll('{t}', 't'))} AS kind, (${sql.unsafe(COSTED_SHARE.replaceAll('{t}', 't'))})::float8 AS share
    FROM jsonb_to_recordset(${sql.json(rows)}) AS t(item_type text, left_out text, drink boolean, qty numeric, cost numeric, uncosted_qty numeric)`
  assert.deepEqual(got.map(g => [g.kind, g.share]), rows.map(r => [saleKind(r), costedPart(r).share]))
})

test('a day closed before its lines were kept starts keeping them; a copied menu keeps its drink ticks', async () => {
  const { sections } = await ok(owner.get('/api/menu-margins/drinks'))
  await sql`UPDATE stock_usage_marks SET sold = NULL WHERE tenant_id = ${ids.a} AND venue_id = ${soho} AND day = ${today}::date`
  await recompute()
  assert.equal((await sql`SELECT sold IS NULL AS none FROM stock_usage_marks WHERE tenant_id = ${ids.a} AND venue_id = ${soho} AND day = ${today}::date`)[0].none, false)
  await ok(owner.put('/api/menu-margins/drinks', { sections: sections.map(s => ({ section_id: s.section_id, drink: true })) }))
  const copy = await ok(owner.post(`/api/menus/${menu.id}/duplicate`, {}))
  const now = (await ok(owner.get('/api/menu-margins/drinks'))).sections
  assert.equal(now.find(s => s.menu_id === copy.id && s.title === 'Bowls').drink, true)
  await ok(owner.delete('/api/menus/' + copy.id))
  await ok(owner.put('/api/menu-margins/drinks', { sections: sections.map(s => ({ section_id: s.section_id, drink: s.by_name })) }))
  await recompute()
})

test('a late sale isn\'t in the week\'s estimate twice: the period\'s losses held that stock already', async () => {
  const start = await venueWeek(sql, ids.a, soho)
  const before = (await weekFigures(sql, ids.a, soho, start)).estimate
  await tillCheck([{ item_id: fizz, name: 'Gin fizz', qty: 2, net: 1600 }, { item_id: bowl, name: 'Chicken bowl', qty: 2, net: 2000 }], { at: hoursAgo(0.1) })
  await recompute()
  const after = (await weekFigures(sql, ids.a, soho, start)).estimate
  const more = after.theoretical_value - before.theoretical_value
  assert.ok(more > 2, 'two bowls more by the recipes')
  assert.ok(after.loss_value < before.loss_value || Date.now() - Date.parse(start + 'T04:00:00Z') < 3600000, 'and their stock less lost')
})

test('a dish taken off its menu stays under it in margin by menu', async () => {
  await patchMenu(s => s.filter(x => x.title !== 'Cocktails'))
  await ok(owner.post(`/api/menus/${menu.id}/publish`, {}))
  const m = await ok(owner.get(`/api/stock/venues/${soho}/margins-by-menu`))
  assert.deepEqual(m.menus.map(x => x.menu), ['All day'])
  const [all] = await sql`SELECT sum(net_pence)::int AS n FROM dish_cost_days WHERE tenant_id = ${ids.a} AND venue_id = ${soho}`
  assert.equal(m.menus[0].net_pence, all.n, 'the gin fizz with the rest')
  await ok(owner.get(`/api/stock/venues/${soho}/waste/summary`))

})
