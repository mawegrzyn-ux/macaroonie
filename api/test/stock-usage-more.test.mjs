// Usage from what it left out (inventory wave 11, migration 413): dishes the
// kitchen makes again (kds_log's remakes: a till line's with its options, an
// online order's, one voided and wasted counted once as waste and once as made
// again, a test sale's and one kept before the migration left out, never units
// sold); and GloriaFood orders through the item mapping's rules by name (never
// guessed; options by a rule or by their own words; discounts and tax out; a
// cancelled order putting its stock back, on a closed day too; a rule never
// reaching a closed day; a venue with another till taking nothing off until
// someone says, and nothing at all when the orders are rung up on it); the
// mapping's routes, permissions and other groups; coverage reading them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const { as, ok, sql, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')
const usage = await import('../src/services/stockUsageSvc.js')

let ids, owner, viewer, bOwner, soho, leeds, bVenue, eatIn, delivery
let beef, bun, cheddar, cheese, burger, chips, burgerR, menu, today
const near = (a, b, msg) => assert.ok(a != null && Math.abs(a - b) < 1e-3, (msg || '') + ': ' + a + ' is not ' + b)
const sweep = async () => { const r = await usage.sweepStockUsage(null, { again: 0 }); assert.equal(r.failed, 0); return r }
const used = async (venue, item, day = today) => {
  const [r] = await sql`SELECT qty_base::float8 AS q, channels FROM stock_usage_days WHERE tenant_id = ${ids.a} AND venue_id = ${venue} AND item_id = ${item.id} AND day = ${day}::date`
  return r || { q: 0, channels: {} }
}

async function tillCheck(venueId, lines, { generated = false } = {}) {
  const [d] = await sql`
    INSERT INTO pos_days (tenant_id, venue_id, business_date, opened_at, closed_at, is_generated)
    VALUES (${ids.a}, ${venueId}, ${today}::date, now() - interval '3 hours', now(), ${generated}) RETURNING id`
  const id = 'c-' + randomUUID()
  const withIds = lines.map(l => ({ ...l, id: 'l-' + randomUUID() }))
  await sql`
    INSERT INTO pos_checks (id, tenant_id, venue_id, day_id, mode, status, opened_at, closed_at, subtotal, total, state, last_seq, is_generated, order_type_id)
    VALUES (${id}, ${ids.a}, ${venueId}, ${d.id}, 'counter', 'closed', now() - interval '1 hour', now(), 0, 0,
            ${sql.json({ id, lines: withIds.map(l => ({ id: l.id, item_id: l.item_id, name: l.name, qty: l.qty, modifiers: l.modifiers || [], combo: null })) })}, 1, ${generated}, ${eatIn})`
  for (const l of withIds) {
    const v = l.status === 'voided'
    await sql`
      INSERT INTO pos_check_lines (id, tenant_id, venue_id, check_id, day_id, item_id, name, qty, gross, net, vat, status, void_waste, voided_at, void_day_id, void_reason)
      VALUES (${l.id}, ${ids.a}, ${venueId}, ${id}, ${d.id}, ${l.item_id}, ${l.name}, ${l.qty}, 1200, 1200, 200, ${l.status || 'sent'},
              ${v ? true : null}, ${v ? new Date() : null}, ${v ? d.id : null}, ${v ? 'Dropped' : null})`
  }
  return withIds
}
const remake = (venueId, r) => sql`
  INSERT INTO kds_log (tenant_id, venue_id, kind, kitchen_order_id, event_id, at, item_name, reason, order_source, line_id, dish_id, qty)
  VALUES (${ids.a}, ${venueId}, 'remake', ${r.order || 'c-x'}, ${'e-' + randomUUID()}, now(), ${r.name}, 'Dropped', ${r.source || 'till'}, ${r.line ?? null}, ${r.dish ?? null}, ${r.qty ?? 1})`

let gfNo = 5000
async function gfOrder(venueId, items, { discount = 0, tax = 0, at = new Date(), ...rest } = {}) {
  const total = items.reduce((s, i) => s + i.total_pence, 0)
  const [o] = await sql`
    INSERT INTO gloriafood_orders (tenant_id, venue_id, gf_order_id, status, source, order_type, total_pence, subtotal_pence, items_pence, discount_pence, tax_pence, items, accepted_at, fulfill_at, received_via)
    VALUES (${ids.a}, ${venueId}, ${++gfNo}, ${rest.status || 'accepted'}, 'website', 'delivery', ${total - discount}, ${total - discount}, ${total}, ${discount}, ${tax}, ${sql.json(items)}, ${at}, ${at}, 'push') RETURNING id`
  return o.id
}
const rule = (r, who = owner) => who.put('/api/gloriafood/mapping/rules', { rules: [{ venue_id: null, what: 'dish', group_name: null, action: 'map', target_item_id: null, target_combo_id: null, target_option_ids: [], ...r }] })

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a); viewer = as(A.viewer, ids.a); bOwner = as(B.owner, ids.b)
  soho = (await ok(owner.post('/api/venues', { name: 'Soho', slug: 'soho-more', timezone: 'Europe/London', currency: 'GBP' }))).id
  leeds = (await ok(owner.post('/api/venues', { name: 'Leeds', slug: 'leeds-more', timezone: 'Europe/London', currency: 'GBP' }))).id
  bVenue = (await ok(bOwner.post('/api/venues', { name: 'Away', slug: 'away-more', timezone: 'Europe/London' }))).id
  const tax = await ok(owner.get('/api/tax-rates'))
  eatIn = tax.order_types.find(t => t.name === 'Eat in').id
  delivery = tax.order_types.find(t => t.name === 'Delivery')?.id || null
  const sup = await ok(owner.post('/api/suppliers', { name: 'Brakes', send_method: 'print' }))
  const item = async (name, base_unit, pack, price) => {
    const i = await ok(owner.post('/api/inventory/items', { name, base_unit }))
    await ok(owner.post(`/api/inventory/items/${i.id}/quotes`, { supplier_id: sup.id, pack_name: 'Pack', pack_count: 1, ...pack, price }))
    return i
  }
  beef = await item('Beef patty', 'each', { pack_qty: 10, pack_unit: 'each' }, 15)
  bun = await item('Brioche bun', 'each', { pack_qty: 24, pack_unit: 'each' }, 7.2)
  cheddar = await item('Cheddar', 'g', { pack_qty: 1, pack_unit: 'kg' }, 8)
  burgerR = await ok(owner.post('/api/recipes', { name: 'Burger', kind: 'dish', status: 'live', lines: [{ item_id: beef.id, qty: 1, unit: 'each' }, { item_id: bun.id, qty: 1, unit: 'each' }] }))
  const extras = await ok(owner.post('/api/menus/variant-groups', { name: 'Extras', price_mode: 'extra', min_select: 0, max_select: 3, variation_type: 'addition', options: [{ label: 'Cheese', price_pence: 80 }] }))
  cheese = extras.options[0]
  const m = await ok(owner.post('/api/menus', { name: 'Lunch', slug: 'lunch-more' }))
  const full = await ok(owner.get('/api/menus/' + m.id))
  await ok(owner.patch('/api/menus/' + m.id, { ...full, sections: [{ title: 'Mains', items: [
    { name: 'Burger', price_pence: 1200, is_orderable: true, variant_groups: [{ group_id: extras.id, overrides: [] }], variants: [] },
    { name: 'Chips', price_pence: 300, is_orderable: true, variant_groups: [], variants: [] },
  ] }] }))
  menu = await ok(owner.get('/api/menus/' + m.id))
  burger = menu.sections[0].items.find(i => i.name === 'Burger').id
  chips = menu.sections[0].items.find(i => i.name === 'Chips').id
  await ok(owner.post(`/api/menus/${menu.id}/publish`, {}))
  await ok(owner.put(`/api/recipe-links/dishes/${burger}/cell`, { recipe_id: burgerR.id }))
  await ok(owner.put('/api/recipe-options/rules', { option_id: cheese.id, dish_id: null, option_label: null, action: 'add', item_id: cheddar.id, sub_recipe_id: null, swap_item_id: null, qty: 20, unit: 'g', factor: null, recipe_id: null, note: null }))
  ;({ today } = await usage.venueToday(sql, ids.a, soho))
  await ok(owner.put(`/api/gloriafood/venues/${soho}/link`, { method: 'push', day_starts_at: '04:00' }))
  await ok(owner.put(`/api/gloriafood/venues/${leeds}/link`, { method: 'push', day_starts_at: '04:00' }))
})
test.after(async () => { await closeApp() })

test('a dish made again comes off stock again, and is never a unit sold', async () => {
  const [two, wasted] = await tillCheck(soho, [
    { item_id: burger, name: 'Burger', qty: 2, modifiers: [{ group_id: 'g', option_id: cheese.id, prefix: null, depth: 0 }] },
    { item_id: burger, name: 'Burger', qty: 1, status: 'voided' },
  ])
  const [test1] = await tillCheck(soho, [{ item_id: burger, name: 'Burger', qty: 1 }], { generated: true })
  await sweep()
  assert.equal((await used(soho, beef)).q, 2, 'the two sold; the void is waste')
  await remake(soho, { name: 'Burger', line: two.id, dish: burger, qty: 2 })     // both made again
  await remake(soho, { name: 'Burger', line: wasted.id, dish: burger })          // made again, then voided: its first is the waste
  await remake(soho, { name: 'Burger', line: test1.id, dish: burger })           // a test till sale
  await remake(soho, { name: 'Burger' })                                         // kept before the migration: no line
  const r = await sweep()
  assert.ok(r.days >= 1, 'a remake alone has the day worked out again')
  const b = await used(soho, beef)
  assert.equal(b.q, 5)
  assert.deepEqual(b.channels, { till: 2, remake: 3 })
  assert.equal((await used(soho, cheddar)).q, 80, 'with the options of the line made again')
  assert.equal((await sweep()).days, 0, 'nothing changed: left alone')
  const waste = await ok(owner.get(`/api/stock/venues/${soho}/waste?date=${today}`))
  assert.equal(JSON.stringify(waste).match(/till_void/g)?.length, 1, 'the void is waste once')
  const u = await ok(owner.get(`/api/stock/venues/${soho}/usage?from=${today}&to=${today}`))
  assert.equal(u.dishes.find(d => d.dish_id === burger).qty, 2)
  assert.equal(u.uncosted.length, 0)
  assert.equal(u.remakes.find(d => d.dish_id === burger).qty, 3)
  near(u.remakes[0].cost, 3 * 1.8 + 2 * 0.16)
  assert.equal(u.days[0].lines, 1, 'a remake is no line sold')
  const sold = await ok(owner.get(`/api/menu-margins/sold?venue_id=${soho}&from=${today}&to=${today}`))
  assert.equal(sold.total.qty, 2)
  near(sold.total.cost_pence, 392, 'the margins are of what sold')
  // The week's food cost has what the remakes used; its units are the ones sold.
  const { weekFigures, weekStart } = await import('../src/services/stockFoodCostSvc.js')
  const week = await weekFigures(sql, ids.a, soho, weekStart(today), { estimate: false })
  near(week.theoretical.theoretical_value, Math.round((2 * 1.96 + 3 * 1.8 + 2 * 0.16) * 100) / 100)
  assert.equal(week.theoretical.units, 2)
})

test('GloriaFood takes nothing off until a dish is mapped, then what the mapping says', async () => {
  // Two burgers with cheese (its own words), one with a renamed extra, and a dish nobody knows; £4 off £40, £6 tax.
  await gfOrder(soho, [
    { name: 'Beef burger', qty: 2, total_pence: 2800, options: [{ group: 'Extras', name: 'Cheese', qty: 1 }] },
    { name: 'Mystery box', qty: 1, total_pence: 1200, options: [] },
  ], { discount: 400, tax: 600 })
  await sweep()
  assert.equal((await used(soho, beef)).q, 5, 'by its name only: nothing off')
  const page = await ok(owner.get('/api/gloriafood/mapping'))
  const bb = page.dishes.find(d => d.name === 'Beef burger')
  assert.equal(bb.state, 'unmapped')
  assert.equal(bb.suggestion.targets.target_item_id, burger)
  let u = await ok(owner.get(`/api/stock/venues/${soho}/usage?from=${today}&to=${today}`))
  assert.ok(u.uncosted.some(x => x.name === 'Beef burger') && u.uncosted.some(x => x.name === 'Mystery box'))
  await ok(rule({ name: ' beef  BURGER ', target_item_id: burger }))
  await sweep()
  const b = await used(soho, beef)
  assert.equal(b.q, 7)
  assert.equal(b.channels.gloriafood, 2)
  assert.equal((await used(soho, cheddar)).q, 120, 'the cheese by its own words, on both')
  u = await ok(owner.get(`/api/stock/venues/${soho}/usage?from=${today}&to=${today}`))
  assert.ok(!u.uncosted.some(x => x.dish_id === burger))
  assert.ok(u.uncosted.some(x => x.name === 'Mystery box'), 'never guessed')
  const [row] = await sql`SELECT * FROM dish_cost_days WHERE tenant_id = ${ids.a} AND venue_id = ${soho} AND channel = 'gloriafood' AND dish_id = ${burger}`
  assert.equal(Number(row.sales_pence), 2520, 'its part of the order after the discount')
  assert.equal(Number(row.net_pence), 2100, 'less its part of the tax')
  assert.equal(row.order_type_id, delivery, 'the order type of the matrix')
  const after = await ok(owner.get('/api/gloriafood/mapping'))
  assert.equal(after.options.find(o => o.name === 'Cheese').state, 'by_words')
  const { salesCoverageFor } = await import('../src/services/recipeCoverageSvc.js')
  await sql`UPDATE gloriafood_orders SET fulfill_at = now() - interval '2 days', accepted_at = now() - interval '2 days' WHERE tenant_id = ${ids.a}`
  const cov = await salesCoverageFor(sql, ids.a, { venueId: soho })
  assert.equal(cov.channels.gloriafood.costed_pence, 2520)
  assert.equal(cov.dishes.find(d => d.name === 'Mystery box').fixes[0].source, 'gloriafood')
  await sql`UPDATE gloriafood_orders SET fulfill_at = now(), accepted_at = now() WHERE tenant_id = ${ids.a}`
  await sweep()
})

test('an option nothing knows is a gap; a rule says what it is; an extra dish; not a sale', async () => {
  await gfOrder(soho, [
    { name: 'Beef burger', qty: 1, total_pence: 1300, options: [{ group: 'Add', name: 'Double cheddar', qty: 2 }, { group: 'Add', name: 'Side of fries', qty: 1 }] },
    { name: 'Gift card', qty: 1, total_pence: 2000, options: [] },
  ])
  await sweep()
  let u = await ok(owner.get(`/api/stock/venues/${soho}/usage?from=${today}&to=${today}`))
  assert.match(JSON.stringify(u.uncosted.find(x => x.dish_id === burger).gaps), /Double cheddar/)
  await ok(rule({ what: 'option', group_name: 'Add', name: 'Double cheddar', target_option_ids: [cheese.id] }))
  await ok(rule({ what: 'option', group_name: 'Add', name: 'Side of fries', target_item_id: chips }))
  await ok(rule({ name: 'Gift card', action: 'ignore' }))
  const before = (await used(soho, cheddar)).q
  await sweep()
  assert.equal((await used(soho, cheddar)).q, before + 40, 'twice the option')
  u = await ok(owner.get(`/api/stock/venues/${soho}/usage?from=${today}&to=${today}`))
  assert.ok(!u.uncosted.some(x => x.name === 'Gift card'))
  assert.ok(u.uncosted.some(x => x.dish_id === chips), 'the fries are a dish of ours, with no recipe yet')
})

test('a cancelled order puts its stock back', async () => {
  const before = (await used(soho, beef)).q
  const id = await gfOrder(soho, [{ name: 'Beef burger', qty: 3, total_pence: 3600, options: [] }])
  await sweep()
  assert.equal((await used(soho, beef)).q, before + 3)
  await sql`UPDATE gloriafood_orders SET status = 'canceled', updated_at = now() WHERE id = ${id}`
  await sweep()
  assert.equal((await used(soho, beef)).q, before)
})

test('a remade GloriaFood dish goes by the mapping, not by the name the kitchen found', async () => {
  const id = await gfOrder(soho, [{ name: 'Beef burger', qty: 1, total_pence: 1200, options: [] }, { name: 'Chips', qty: 1, total_pence: 300, options: [] }])
  await sweep()
  const before = await used(soho, beef)
  await remake(soho, { name: 'Burger', source: 'gloriafood', order: 'gf-' + id, line: '0', dish: null })
  await remake(soho, { name: 'Chips', source: 'gloriafood', order: 'gf-' + id, line: '1', dish: chips })
  await sweep()
  const b = await used(soho, beef)
  assert.equal(b.q, before.q + 1)
  assert.equal(b.channels.remake, 4)
  const [c] = await sql`SELECT dish_id, gaps FROM dish_cost_days WHERE tenant_id = ${ids.a} AND venue_id = ${soho} AND channel = 'remake' AND name = 'Chips'`
  assert.equal(c.dish_id, null)
  assert.equal(c.gaps[0].reason, 'gloriafood')
})

test('a venue with another till: nothing off until someone says, and never twice', async () => {
  const [c] = await sql`INSERT INTO pos_connections (tenant_id, name, access_token, token_hint) VALUES (${ids.a}, 'Loyverse', 'sealed-stand-in', 'abcd') RETURNING id`
  await sql`INSERT INTO pos_connection_venues (tenant_id, connection_id, venue_id, location_id, location_name) VALUES (${ids.a}, ${c.id}, ${leeds}, 's1', 'Leeds')`
  await gfOrder(leeds, [{ name: 'Beef burger', qty: 1, total_pence: 1200, options: [] }])
  const [e] = await sql`INSERT INTO ext_checks (tenant_id, connection_id, venue_id, external_id, kind, business_date, closed_at) VALUES (${ids.a}, ${c.id}, ${leeds}, 'r1', 'sale', ${today}::date, now()) RETURNING id`
  const [l] = await sql`INSERT INTO ext_check_lines (tenant_id, check_id, line_no, line_kind, name, qty, net_pence, gross_pence, tax_pence, map_state) VALUES (${ids.a}, ${e.id}, 0, 'item', 'LV Burger', 1, 1200, 1200, 200, 'mapped') RETURNING id`
  await sql`INSERT INTO ext_line_parts (tenant_id, check_id, line_id, part_no, role, item_id, qty, net_pence) VALUES (${ids.a}, ${e.id}, ${l.id}, 0, 'main', ${burger}, 1, 1200)`
  await sweep()
  assert.deepEqual((await used(leeds, beef)).channels, { imported: 1 }, 'asked first')
  const [ask] = await sql`SELECT gaps FROM dish_cost_days WHERE tenant_id = ${ids.a} AND venue_id = ${leeds} AND channel = 'gloriafood'`
  assert.equal(ask.gaps[0].reason, 'gloriafood_till')
  assert.equal((await ok(owner.get('/api/gloriafood/mapping/venues'))).venues.find(v => v.venue_id === leeds).takes, 'ask')
  await ok(owner.put(`/api/gloriafood/mapping/venues/${leeds}/till`, { rung_up_on_till: true }))
  await sweep()
  assert.deepEqual((await used(leeds, beef)).channels, { imported: 1 })
  assert.equal((await sql`SELECT count(*)::int AS n FROM dish_cost_days WHERE tenant_id = ${ids.a} AND venue_id = ${leeds} AND channel = 'gloriafood'`)[0].n, 0, 'the till\'s sale, once')
  await ok(owner.put(`/api/gloriafood/mapping/venues/${leeds}/till`, { rung_up_on_till: false }))
  await sweep()
  assert.deepEqual((await used(leeds, beef)).channels, { imported: 1, gloriafood: 1 })
  // Saving the GloriaFood link keeps the answer.
  await ok(owner.put(`/api/gloriafood/venues/${leeds}/link`, { method: 'push', day_starts_at: '04:00' }))
  assert.equal((await ok(owner.get('/api/gloriafood/mapping/venues'))).venues.find(v => v.venue_id === leeds).rung_up_on_till, false)
})

test('a closed day: a rule or an answer made since never reaches it, a cancelled order does, once, as late sales', async () => {
  const id = await gfOrder(soho, [{ name: 'Beef burger', qty: 2, total_pence: 2400, options: [] }])
  await gfOrder(soho, [{ name: 'Mystery box', qty: 1, total_pence: 900, options: [] }])
  await sweep()
  const kept = await used(soho, beef)
  const keep = usage.usageHooks.isDayClosed
  usage.usageHooks.isDayClosed = (venueId, day) => day === today
  try {
    await ok(rule({ name: 'Mystery box', target_item_id: burger }))
    await sweep()
    const late = () => sql`SELECT i.item_id, i.qty_base::float8 AS q FROM stock_usage_late l JOIN stock_usage_late_items i ON i.late_id = l.id WHERE l.tenant_id = ${ids.a} AND l.venue_id = ${soho} AND i.item_id = ${beef.id}`
    assert.equal((await late()).length, 0, 'the rule leaves a closed day alone')
    await sql`UPDATE gloriafood_orders SET status = 'canceled', updated_at = now() WHERE id = ${id}`
    await sweep()
    assert.deepEqual((await late()).map(x => x.q), [-2], 'only the cancelled burgers, put back')
    assert.equal((await used(soho, beef)).q, kept.q, 'the day itself as it was')
    await sweep()
    assert.equal((await late()).length, 1, 'once')
  } finally { usage.usageHooks.isDayClosed = keep }
})

test('a closed day: a rule that makes two lines of a dish, or none, changes nothing; what is cancelled is taken back as it was counted', async () => {
  const day = new Date(Date.parse(today) - 3 * 86400000)
  const on = day.toISOString().slice(0, 10), at = new Date(on + 'T13:00:00Z')
  const order = (items, minutes = 0) => gfOrder(soho, items, { at: new Date(at.getTime() + minutes * 60000) })
  const burgerOf = options => ({ name: 'Beef burger', qty: 1, total_pence: 1200, options })
  // Two alike but for the cheese, one with an option to come, a voucher sold, and one made again.
  await order([burgerOf([{ group: 'Extras', name: 'Cheese', qty: 1 }])])
  const plain = await order([burgerOf([])], 1)
  const extra = await order([burgerOf([{ group: 'Add', name: 'Another burger', qty: 1 }]), { name: 'Voucher', qty: 1, total_pence: 5000, options: [] }], 2)
  await sql`INSERT INTO kds_log (tenant_id, venue_id, kind, kitchen_order_id, event_id, at, item_name, order_source, line_id, dish_id, qty)
            VALUES (${ids.a}, ${soho}, 'remake', ${'gf-' + extra}, ${'e-' + randomUUID()}, ${at}, 'Voucher', 'gloriafood', '1', null, 1)`
  await sweep()
  assert.equal((await used(soho, beef, on)).q, 3)
  const keep = usage.usageHooks.isDayClosed
  usage.usageHooks.isDayClosed = (venueId, d) => d === on
  const late = () => sql`SELECT l.net_pence::int AS net, l.lines, (SELECT json_object_agg(i.item_id, i.qty_base::float8) FROM stock_usage_late_items i WHERE i.late_id = l.id) AS items
                           FROM stock_usage_late l WHERE l.tenant_id = ${ids.a} AND l.day = ${on}::date ORDER BY l.found_at`
  try {
    await ok(rule({ what: 'option', group_name: 'Add', name: 'Another burger', target_item_id: burger }))
    await ok(rule({ name: 'Voucher', action: 'ignore' }))
    await sweep()
    assert.equal((await late()).length, 0, 'the rules alone')
    await order([{ name: 'Water', qty: 1, total_pence: 100, options: [] }], 3)
    await sweep()
    let l = await late()
    assert.deepEqual([l.length, l[0].net, l[0].items], [1, 100, null], 'only the water, which nobody has mapped')
    await sql`UPDATE gloriafood_orders SET status = 'canceled', updated_at = now() WHERE id = ${plain}`
    await sweep()
    l = await late()
    assert.deepEqual([l.length, l[1].items], [2, { [beef.id]: -1, [bun.id]: -1 }], 'the plain one: no cheese comes back')
    await sql`UPDATE gloriafood_orders SET status = 'canceled', updated_at = now() WHERE id = ${extra}`
    await sweep()
    l = await late()
    assert.deepEqual([l[2].net, l[2].items], [-6200, { [beef.id]: -1, [bun.id]: -1 }], 'as it was counted, not as it is mapped now')
  } finally { usage.usageHooks.isDayClosed = keep }
})

test('a GloriaFood test order made again is nothing; a paused till doesn\'t ask', async () => {
  const id = await gfOrder(soho, [{ name: 'Beef burger', qty: 1, total_pence: 1200, options: [] }])
  await sql`UPDATE gloriafood_orders SET source = 'admin' WHERE id = ${id}`
  await sweep()
  const before = (await used(soho, beef)).q
  await remake(soho, { name: 'Burger', source: 'gloriafood', order: 'gf-' + id, line: '0' })
  await sweep()
  assert.equal((await used(soho, beef)).q, before)
  await ok(owner.put(`/api/gloriafood/mapping/venues/${leeds}/till`, { rung_up_on_till: null }))
  await sql`UPDATE pos_connections SET status = 'paused' WHERE tenant_id = ${ids.a}`
  assert.equal((await ok(owner.get('/api/gloriafood/mapping/venues'))).venues.find(v => v.venue_id === leeds).takes, 'yes')
})

test('the mapping: who may, whose ids, and what a rule may name', async () => {
  assert.equal((await rule({ name: 'X', target_item_id: burger }, viewer)).status, 403)
  assert.equal((await rule({ name: 'X', target_item_id: burger }, bOwner)).status, 422, 'another group\'s dish')
  assert.equal((await rule({ name: 'X', venue_id: bVenue, target_item_id: burger })).status, 404, 'another group\'s venue')
  assert.equal((await rule({ name: 'X' })).status, 422, 'mapped to nothing')
  assert.equal((await rule({ name: 'X', what: 'option', target_item_id: chips, target_option_ids: [cheese.id] })).status, 422, 'one or the other')
  assert.equal((await owner.put(`/api/gloriafood/mapping/venues/${bVenue}/till`, { rung_up_on_till: true })).status, 404)
  const own = (await ok(rule({ name: 'Beef burger', venue_id: leeds, target_item_id: chips }))).rules[0]
  const page = await ok(owner.get('/api/gloriafood/mapping?venue_id=' + leeds))
  assert.equal(page.dishes.find(d => d.name === 'Beef burger').rule.target_item_id, chips, 'the venue\'s own first')
  assert.equal((await bOwner.delete('/api/gloriafood/mapping/rules/' + own.id)).status, 404)
  await ok(owner.delete('/api/gloriafood/mapping/rules/' + own.id))
  const again = await ok(owner.get('/api/gloriafood/mapping?venue_id=' + leeds))
  assert.equal(again.dishes.find(d => d.name === 'Beef burger').rule.target_item_id, burger)
})
