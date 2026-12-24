// Inventory wave 6, counts, waste and transfers (migration 403, 23 Dec 2026):
// a transfer received in two goes, changed once sent, cancelled as a mistake;
// the sender told it arrived and a transfer in transit chased on Today; a
// dish's options and a meal deal's dishes logged with waste; values on the
// adjustments report; who counted kept by reference (a changed email is the
// same person) and a till PIN counting on a shared device; key-item lists per
// venue, frozen when a count starts; the count rota and a missed count chased;
// a delivery booked in while counting placed inside the count, and a day's
// sales split at a count taken mid-trading; a new venue copying the stock
// set-up, its own recipe links and its prices' history.
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const { as, ok, sql, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A } = await import('./support/seed.mjs')
const usage = await import('../src/services/stockUsageSvc.js')

let ids, owner, admin, operator, soho, leeds, sup, chicken, rice, cq, list
const byName = rows => Object.fromEntries(rows.map(r => [r.name, r]))
const onHand = async venueId => byName((await ok(owner.get('/api/stock/venues/' + venueId))).items)
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10)

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  admin = as(A.admin, ids.a)
  operator = as(A.operator, ids.a)
  soho = (await ok(owner.post('/api/venues', { name: 'Soho', slug: 'soho-w6', timezone: 'Europe/London', currency: 'GBP' }))).id
  leeds = (await ok(owner.post('/api/venues', { name: 'Leeds', slug: 'leeds-w6', timezone: 'Europe/London', currency: 'GBP' }))).id
  await ok(owner.put('/api/purchasing/settings', { receive_without_order: 'anyone' }))
  sup = await ok(owner.post('/api/suppliers', { name: 'Poultry Co', send_method: 'print' }))
  chicken = await ok(owner.post('/api/inventory/items', { name: 'Chicken thighs', base_unit: 'g' }))
  cq = (await ok(owner.post(`/api/inventory/items/${chicken.id}/quotes`, { supplier_id: sup.id, pack_name: 'Case', pack_count: 4, pack_qty: 2.5, pack_unit: 'kg', price: 40 }))).quotes[0]
  rice = await ok(owner.post('/api/inventory/items', { name: 'Rice', base_unit: 'g' }))
  await ok(owner.post(`/api/purchasing/venues/${soho}/deliveries`, {
    supplier_id: sup.id, lines: [{ item_id: chicken.id, quote_id: cq.id, received_qty: 2 }],
    check: { packaging_ok: true, damage_ok: true, quality_ok: true, accepted: true },
  }))
  await ok(owner.post(`/api/stock/venues/${soho}/counts`, { lines: [{ item_id: chicken.id, qty: 20, unit: 'kg' }, { item_id: rice.id, qty: 10, unit: 'kg' }], counted_at: new Date(Date.now() - 5 * 86400000).toISOString() }))
  await ok(owner.post(`/api/stock/venues/${leeds}/counts`, { lines: [{ item_id: chicken.id, qty: 5, unit: 'kg' }], counted_at: new Date(Date.now() - 5 * 86400000).toISOString() }))
  list = await ok(owner.post('/api/stock/key-lists', { name: 'Proteins', item_ids: [chicken.id], venue_id: null }))
})
test.after(async () => { await closeApp() })

test('a transfer changed once sent, received in two goes; the receiver has each part at its moment, the sender loses what never came', async () => {
  const sohoBefore = (await onHand(soho))['Chicken thighs'].on_hand
  const leedsBefore = (await onHand(leeds))['Chicken thighs'].on_hand
  const t = await ok(operator.post(`/api/stock/venues/${soho}/transfers`, { to_venue_id: leeds, lines: [{ item_id: chicken.id, qty: 2, unit: 'kg' }] }))
  assert.equal(t.can_edit, true)
  const changed = await ok(operator.put('/api/stock/transfers/' + t.id, { to_venue_id: leeds, lines: [{ item_id: chicken.id, qty: 3, unit: 'kg' }, { item_id: rice.id, qty: 1, unit: 'kg' }], note: 'Three now' }))
  assert.deepEqual([changed.number, changed.lines.length, changed.edited_by, changed.note], [t.number, 2, 'a-operator@test.local', 'Three now'])
  assert.equal((await onHand(soho))['Chicken thighs'].on_hand, sohoBefore - 3000, 'the change is dated at the send')
  const line = n => changed.lines.find(l => l.name === n).id
  // Part of it arrives: only the chicken, 1 kg; the rest stays in transit.
  const part = await ok(operator.post(`/api/stock/transfers/${t.id}/receive`, { lines: [{ line_id: line('Chicken thighs'), qty: 1, unit: 'kg' }], final: false }))
  assert.deepEqual([part.status, part.part_received, part.receipts.length, part.can_edit, part.can_cancel_mistake], ['sent', true, 1, false, false])
  assert.equal(part.lines.find(l => l.name === 'Chicken thighs').to_come_base, 2000)
  assert.equal((await onHand(leeds))['Chicken thighs'].on_hand, leedsBefore + 1000, 'what came is there already')
  assert.equal((await operator.put('/api/stock/transfers/' + t.id, { to_venue_id: leeds, lines: [{ item_id: chicken.id, qty: 1, unit: 'kg' }] })).status, 409, 'no change once some arrived')
  assert.equal((await operator.post(`/api/stock/transfers/${t.id}/cancel`, { mistake: true })).status, 409, 'nor a mistake')
  assert.equal((await operator.post(`/api/stock/transfers/${t.id}/receive`, { lines: [{ line_id: line('Rice'), qty: 0 }], final: false })).status, 422, 'a part receipt says what came')
  // The rest: 1.5 kg more chicken and the rice; 0.5 kg of chicken never came.
  const done = await ok(operator.post(`/api/stock/transfers/${t.id}/receive`, { lines: [{ line_id: line('Chicken thighs'), qty: 1.5, unit: 'kg' }, { line_id: line('Rice'), qty: 1, unit: 'kg' }] }))
  assert.equal(done.status, 'received')
  const ch = done.lines.find(l => l.name === 'Chicken thighs')
  assert.deepEqual([ch.received_base, ch.lost_base], [2500, 500])
  assert.equal((await onHand(leeds))['Chicken thighs'].on_hand, leedsBefore + 2500)
  assert.equal((await onHand(soho))['Chicken thighs'].on_hand, sohoBefore - 3000, 'the sender: sent and lost at the send')
  const hist = await ok(owner.get(`/api/stock/venues/${leeds}/items/${chicken.id}/moves`))
  assert.equal(hist.moves.filter(m => m.kind === 'transfer_in').length, 2, 'two receipts, two moves')
})

test('cancelled as a mistake: it never left, so neither venue moves; cancelled otherwise it comes back', async () => {
  const before = (await onHand(soho))['Rice'].on_hand
  const m = await ok(operator.post(`/api/stock/venues/${soho}/transfers`, { to_venue_id: leeds, item_id: rice.id, qty: 1, unit: 'kg' }))
  assert.equal((await onHand(soho))['Rice'].on_hand, before - 1000)
  const x = await ok(operator.post(`/api/stock/transfers/${m.id}/cancel`, { mistake: true }))
  assert.deepEqual([x.status, x.cancel_mistake], ['cancelled', true])
  assert.equal((await onHand(soho))['Rice'].on_hand, before)
  const hist = await ok(owner.get(`/api/stock/venues/${soho}/items/${rice.id}/moves`))
  assert.ok(!hist.moves.some(mv => mv.source?.label?.startsWith('Transfer ' + m.number + ' ')), 'no moves at all')
})

test('Today: the sender hears a transfer arrived (and what was short); one in transit past a day is chased at both ends', async () => {
  const feed = await ok(operator.get(`/api/ops/today?venue_id=${soho}`))
  const arrived = feed.tasks.find(t => t.kind === 'stock_transfer_arrived')
  assert.ok(arrived, feed.tasks.map(t => t.kind).join(', '))
  assert.match(arrived.detail, /1 item short: lost on the way/, 'the page\'s words')
  const old = await ok(operator.post(`/api/stock/venues/${soho}/transfers`, { to_venue_id: leeds, item_id: rice.id, qty: 1, unit: 'kg', sent_at: new Date(Date.now() - 30 * 3600000).toISOString() }))
  const out = (await ok(operator.get(`/api/ops/today?venue_id=${soho}`))).tasks.find(t => t.kind === 'stock_transfer_in_transit')
  assert.ok(out && out.group === 'late' && /on its way for 30 hours/.test(out.detail), JSON.stringify(out))
  const inc = (await ok(operator.get(`/api/ops/today?venue_id=${leeds}`))).tasks.find(t => t.kind === 'stock_transfer_to_receive' && t.key.endsWith(old.id))
  assert.equal(inc.group, 'late')
  await ok(operator.post(`/api/stock/transfers/${old.id}/cancel`, {}))
})

test('waste: a dish with its options and a meal deal with the dishes in it; options not the dish\'s are refused', async () => {
  const beef = await ok(owner.post('/api/inventory/items', { name: 'Beef', base_unit: 'each' }))
  const egg = await ok(owner.post('/api/inventory/items', { name: 'Egg', base_unit: 'each' }))
  const r = await ok(owner.post('/api/recipes', { name: 'Pad thai', kind: 'dish', status: 'live', lines: [{ item_id: rice.id, qty: 100, unit: 'g' }] }))
  const extras = await ok(owner.post('/api/menus/variant-groups', { name: 'Extras', price_mode: 'extra', min_select: 0, max_select: 3, variation_type: 'addition', options: [{ label: 'Egg', price_pence: 80 }] }))
  const m = await ok(owner.post('/api/menus', { name: 'Waste W6', slug: 'waste-w6' }))
  const full = await ok(owner.get('/api/menus/' + m.id))
  await ok(owner.patch('/api/menus/' + m.id, { ...full, sections: [{ title: 'Mains', items: [
    { name: 'Pad thai', price_pence: 1200, is_orderable: true, variant_groups: [{ group_id: extras.id, overrides: [] }], variants: [] },
    { name: 'Beef salad', price_pence: 900, is_orderable: true, variant_groups: [], variants: [] },
  ] }] }))
  const saved = await ok(owner.get('/api/menus/' + m.id))
  const pad = saved.sections[0].items.find(i => i.name === 'Pad thai')
  const salad = saved.sections[0].items.find(i => i.name === 'Beef salad')
  const { menuSaveBody } = await import('../src/routes/menus.js')
  const body = menuSaveBody(saved)
  body.sections.push({ title: 'Deals', items: [{ name: 'Lunch deal', kind: 'combo', price_pence: 1500, is_orderable: true, variant_groups: [], variants: [],
    combo: { mode: 'manual', steps: [{ id: randomUUID(), name: 'Main', min: 1, max: 1, options: [{ id: randomUUID(), type: 'item', item_id: pad.id }, { id: randomUUID(), type: 'item', item_id: salad.id }] }] } }] })
  await ok(owner.patch('/api/menus/' + m.id, body))
  const dealId = (await ok(owner.get('/api/menus/' + m.id))).sections.flatMap(s => s.items).find(i => i.name === 'Lunch deal').id
  await ok(owner.post(`/api/menus/${m.id}/publish`, {}))
  await ok(owner.put(`/api/recipe-links/dishes/${pad.id}/cell`, { recipe_id: r.id }))
  const saladR = await ok(owner.post('/api/recipes', { name: 'Beef salad', kind: 'dish', status: 'live', lines: [{ item_id: beef.id, qty: 1, unit: 'each' }] }))
  await ok(owner.put(`/api/recipe-links/dishes/${salad.id}/cell`, { recipe_id: saladR.id }))
  await ok(owner.put('/api/recipe-options/rules', {
    option_id: extras.options[0].id, dish_id: null, option_label: null, action: 'add', item_id: egg.id, sub_recipe_id: null, swap_item_id: null,
    qty: 1, unit: 'each', factor: null, recipe_id: null, note: null,
  }))
  const p = await ok(operator.get(`/api/stock/venues/${soho}/waste/pickers`))
  const padPick = p.dishes.find(d => d.id === pad.id)
  assert.equal(padPick.choices[0].options[0].label, 'Egg')
  const reason = p.reasons[0].id
  const e = await ok(operator.post(`/api/stock/venues/${soho}/waste`, { what: 'dish', dish_id: pad.id, qty: 1, reason_id: reason, options: [{ option_id: extras.options[0].id }] }))
  assert.equal(e.name, 'Pad thai (Egg)')
  assert.deepEqual(e.items.map(i => i.name).sort(), ['Egg', 'Rice'])
  assert.equal((await operator.post(`/api/stock/venues/${soho}/waste`, { what: 'dish', dish_id: salad.id, qty: 1, reason_id: reason, options: [{ option_id: extras.options[0].id }] })).status, 422)
  const d = await ok(operator.post(`/api/stock/venues/${soho}/waste`, { what: 'dish', dish_id: dealId, qty: 1, reason_id: reason, picks: [{ dish_id: salad.id }] }))
  assert.deepEqual([d.name, d.items.map(i => i.name), d.gaps], ['Lunch deal: Beef salad', ['Beef'], []])
  const list = await ok(operator.get(`/api/stock/venues/${soho}/waste`))
  assert.equal(list.entries.find(x => x.id === d.id).picks[0].name, 'Beef salad')
})

test('the adjustments report has each adjustment\'s value at the cost then', async () => {
  await ok(owner.post(`/api/stock/venues/${soho}/adjustments`, { item_id: chicken.id, qty: -1, unit: 'kg', reason: 'Spoilt in the fridge' }))
  const run = await ok(owner.post('/api/reports/preview', { spec: { kind: 'list', subject: 'stock.adjustments', rows: ['item_name', 'change', 'value'] } }))
  const row = run.rows.find(x => x.cells[0] === 'Chicken thighs')
  assert.ok(row, JSON.stringify(run.rows))
  assert.equal(Number(row.cells[2]), -4, '1 kg at £0.004 a gram')
})

test('who counted is kept by reference: a changed sign-in email is still the counter to the second person rule', async () => {
  await ok(owner.put('/api/stock/settings', { second_person_approves: true, blind_count: false, refunds_return_stock: false }))
  try {
    const c = await ok(admin.post(`/api/stock/venues/${soho}/counts`, { kind: 'key', key_list_id: list.id }))
    await ok(admin.put(`/api/stock/counts/${c.id}/lines`, { item_id: chicken.id, area_id: null, entries: [{ qty: 15, unit: 'kg' }] }))
    await ok(admin.post(`/api/stock/counts/${c.id}/submit`, {}))
    const [row] = await sql`SELECT started_ref, submitted_ref FROM stock_counts WHERE id = ${c.id}`
    assert.match(row.submitted_ref, /^user:/)
    // The admin's email changes; they are the same person.
    await sql`UPDATE users SET email = 'renamed-admin@test.local' WHERE tenant_id = ${ids.a} AND auth0_user_id = ${A.admin}`
    const again = await admin.post(`/api/stock/counts/${c.id}/approve`, {})
    assert.equal(again.status, 403)
    assert.equal(again.json.code, 'second_person')
    assert.ok(!JSON.stringify(await ok(owner.get('/api/stock/counts/' + c.id))).includes('user:'), 'references stay the server\'s')
    await ok(owner.post(`/api/stock/counts/${c.id}/cancel`, {}))
  } finally {
    await ok(owner.put('/api/stock/settings', { second_person_approves: false, blind_count: false, refunds_return_stock: false }))
  }
})

test('a till PIN counts on a shared device; approving needs an office PIN', async () => {
  const { DEVICE_HEADER, ACT_HEADER } = await import('../src/middleware/sharedDevice.js')
  const staff = await ok(owner.post(`/api/rota/venues/${soho}/staff`, { name: 'Sam Till', pay_type: 'hourly', default_rate: 11 }))
  await ok(owner.put(`/api/pos/venues/${soho}/staff/${staff.id}/pos`, { pin: '4826' }))
  const device = await ok(owner.post('/api/shared-devices', { venue_id: soho, name: 'Walk-in tablet' }))
  const on = a => ({ [DEVICE_HEADER]: device.token, ...(a ? { [ACT_HEADER]: a } : {}) })
  try {
    const sam = on((await ok(owner.post('/api/shared-devices/act', { person: 'staff:' + staff.id, pin: '4826' }, on()))).token)
    const c = await ok(owner.post(`/api/stock/venues/${soho}/counts`, { kind: 'key', key_list_id: list.id }, sam))
    await ok(owner.put(`/api/stock/counts/${c.id}/lines`, { item_id: chicken.id, area_id: null, entries: [{ qty: 14, unit: 'kg' }] }, sam))
    const sent = await ok(owner.post(`/api/stock/counts/${c.id}/submit`, {}, sam))
    assert.deepEqual([sent.status, sent.submitted_by, sent.can_approve], ['submitted', 'Sam Till', false])
    const [row] = await sql`SELECT submitted_ref FROM stock_counts WHERE id = ${c.id}`
    assert.equal(row.submitted_ref, 'staff:' + staff.id)
    const tried = await owner.post(`/api/stock/counts/${c.id}/approve`, {}, sam)
    assert.equal(tried.json.code, 'office_pin_needed')
    await ok(owner.post(`/api/stock/counts/${c.id}/approve`, {}))
  } finally {
    await ok(owner.delete('/api/shared-devices/' + device.device.id))
  }
})

test('key-item lists per venue, frozen when a count starts; the rota and a missed count chased', async () => {
  const own = await ok(owner.post('/api/stock/key-lists', { name: 'Soho rice', item_ids: [rice.id], venue_id: soho }))
  assert.equal(own.venue_name, 'Soho')
  assert.ok(!(await ok(owner.get('/api/stock/key-lists?venue=' + leeds))).some(l => l.id === own.id), 'not offered at Leeds')
  assert.equal((await owner.post(`/api/stock/venues/${leeds}/counts`, { kind: 'key', key_list_id: own.id })).status, 422)
  assert.equal((await owner.put(`/api/stock/venues/${leeds}/settings`, { rota: [{ weekday: 1, kind: 'key', key_list_id: own.id }], par_mode: null })).status, 404)
  // Frozen: an item added to the list while counting waits for the next count.
  const c = await ok(owner.post(`/api/stock/venues/${soho}/counts`, { kind: 'key', key_list_id: own.id }))
  await ok(owner.put('/api/stock/key-lists/' + own.id, { name: 'Soho rice', item_ids: [rice.id, chicken.id], venue_id: soho }))
  const sheet = await ok(owner.get('/api/stock/counts/' + c.id))
  assert.ok(!JSON.stringify(sheet.sheet || sheet).includes(chicken.id) || !sheet.scope?.item_ids?.includes(chicken.id), 'chicken not on the sheet')
  await ok(owner.post(`/api/stock/counts/${c.id}/cancel`, {}))
  // The rota: a full count every day two days ago and today's weekday; nobody counted two days ago.
  const { today } = await usage.venueToday(sql, ids.a, soho)
  const wd = d => new Date(d + 'T12:00:00Z').getUTCDay()
  const two = addDays(today, -2)
  await ok(owner.put(`/api/stock/venues/${soho}/settings`, { rota: [{ weekday: wd(two), kind: 'full', key_list_id: null }, { weekday: wd(addDays(today, -1)), kind: 'key', key_list_id: own.id }], par_mode: null }))
  assert.equal((await ok(owner.get(`/api/stock/venues/${soho}/today?date=${today}`))).missed, null, 'a day before the rota asked for it was never due')
  await sql`UPDATE stock_count_rota SET created_at = now() - interval '7 days' WHERE venue_id = ${soho}`
  const t = await ok(owner.get(`/api/stock/venues/${soho}/today?date=${today}`))
  assert.ok(t.missed, JSON.stringify(t))
  assert.equal(t.missed.day, addDays(today, -1), 'the latest day missed: yesterday\'s key list')
  const feed = await ok(operator.get(`/api/ops/today?venue_id=${soho}`))
  const card = feed.tasks.find(x => x.kind === 'stock_count_missed')
  assert.ok(card && card.group === 'late' && /Soho rice/.test(card.title), JSON.stringify(card))
  // A full count clears it.
  const full = await ok(owner.post(`/api/stock/venues/${soho}/counts`, { kind: 'full' }))
  await ok(owner.post(`/api/stock/counts/${full.id}/submit`, { all_zero: true }))
  assert.equal((await ok(owner.get(`/api/stock/venues/${soho}/today?date=${today}`))).missed, null)
  await ok(owner.post(`/api/stock/counts/${full.id}/cancel`, {}))
  await ok(owner.put(`/api/stock/venues/${soho}/settings`, { rota: [], par_mode: null }))
})

test('a delivery booked in while counting, of an item counted after it, is inside the count', async () => {
  const c = await ok(owner.post(`/api/stock/venues/${leeds}/counts`, { kind: 'key', key_list_id: list.id }))
  await new Promise(r => setTimeout(r, 20))
  await ok(owner.post(`/api/purchasing/venues/${leeds}/deliveries`, {
    supplier_id: sup.id, lines: [{ item_id: chicken.id, quote_id: cq.id, received_qty: 1 }],
    check: { packaging_ok: true, damage_ok: true, quality_ok: true, accepted: true },
  }))
  await new Promise(r => setTimeout(r, 20))
  // The case is on the shelf now: counted with it, 20 kg.
  await ok(owner.put(`/api/stock/counts/${c.id}/lines`, { item_id: chicken.id, area_id: null, entries: [{ qty: 20, unit: 'kg' }] }))
  await ok(owner.post(`/api/stock/counts/${c.id}/submit`, {}))
  await ok(owner.post(`/api/stock/counts/${c.id}/approve`, {}))
  assert.equal((await onHand(leeds))['Chicken thighs'].on_hand, 20000, 'not 30 kg: the case isn\'t counted twice')
  const hist = await ok(owner.get(`/api/stock/venues/${leeds}/items/${chicken.id}/moves`))
  assert.ok(hist.moves.some(m => m.kind === 'delivery' && /booked in while counting/.test(m.source.label)))
})

test('a count mid-trading splits the day\'s sales: what sold before it is inside the count', async () => {
  const dish = await ok(owner.post('/api/recipes', { name: 'Rice bowl', kind: 'dish', status: 'live', lines: [{ item_id: rice.id, qty: 200, unit: 'g' }] }))
  const m = await ok(owner.post('/api/menus', { name: 'Bowls W6', slug: 'bowls-w6' }))
  const full = await ok(owner.get('/api/menus/' + m.id))
  await ok(owner.patch('/api/menus/' + m.id, { ...full, sections: [{ title: 'Bowls', items: [{ name: 'Rice bowl', price_pence: 900, is_orderable: true, variant_groups: [], variants: [] }] }] }))
  const bowl = (await ok(owner.get('/api/menus/' + m.id))).sections[0].items[0]
  await ok(owner.post(`/api/menus/${m.id}/publish`, {}))
  await ok(owner.put(`/api/recipe-links/dishes/${bowl.id}/cell`, { recipe_id: dish.id }))
  const { today } = await usage.venueToday(sql, ids.a, soho)
  const [d] = await sql`INSERT INTO pos_days (tenant_id, venue_id, business_date, opened_at) VALUES (${ids.a}, ${soho}, ${today}::date, now() - interval '3 hours') RETURNING id`
  const sale = async (minutesAgo, qty) => {
    const id = 'c-' + randomUUID()
    const lid = 'l-' + randomUUID()
    const at = new Date(Date.now() - minutesAgo * 60000)
    await sql`INSERT INTO pos_checks (id, tenant_id, venue_id, day_id, mode, status, opened_at, closed_at, subtotal, total, state, last_seq)
              VALUES (${id}, ${ids.a}, ${soho}, ${d.id}, 'counter', 'closed', ${at}, ${at}, 0, 0, ${sql.json({ id, lines: [{ id: lid, item_id: bowl.id, name: 'Rice bowl', qty, modifiers: [] }] })}, 1)`
    await sql`INSERT INTO pos_check_lines (id, tenant_id, venue_id, check_id, day_id, item_id, name, qty, gross, net, vat, status)
              VALUES (${lid}, ${ids.a}, ${soho}, ${id}, ${d.id}, ${bowl.id}, 'Rice bowl', ${qty}, 900, 750, 150, 'sent')`
  }
  await sale(120, 2) // 400 g before the count
  await sale(30, 3) // 600 g after it
  await usage.runVenueUsage(sql, ids.a, soho, { force: true })
  // The count, entered afterwards for an hour ago: no sale changes, yet the day is worked out again (its fingerprint has the count).
  const c = await ok(owner.post(`/api/stock/venues/${soho}/counts`, { lines: [{ item_id: rice.id, qty: 5, unit: 'kg' }], counted_at: new Date(Date.now() - 60 * 60000).toISOString() }))
  assert.equal(c.status, 'approved')
  await usage.runVenueUsage(sql, ids.a, soho)
  const [u] = await sql`SELECT qty_base::float8 AS q, before_qty::float8 AS b FROM stock_usage_days WHERE venue_id = ${soho} AND item_id = ${rice.id} AND day = ${today}::date`
  assert.deepEqual([u.q, u.b], [1000, 400])
  assert.equal((await onHand(soho))['Rice'].on_hand, 4300, 'the count, less only what sold after it (600 g) and the pad thai wasted since (100 g)')
})

test('a new venue copies the stock set-up, its own recipe links and its prices\' history', async () => {
  const { createStore } = await import('../src/services/storeSetup.js')
  const area = await ok(owner.post(`/api/stock/venues/${leeds}/areas`, { name: 'Walk-in' }))
  await ok(owner.put(`/api/stock/areas/${area.id}/items`, { item_ids: [chicken.id] }))
  const own = await ok(owner.post('/api/stock/key-lists', { name: 'Leeds fish', item_ids: [rice.id], venue_id: leeds }))
  await ok(owner.put(`/api/stock/venues/${leeds}/settings`, { rota: [{ weekday: 1, kind: 'key', key_list_id: own.id }, { weekday: 4, kind: 'full', key_list_id: null }], par_mode: 'order' }))
  await sql`INSERT INTO inv_quote_venue_prices (quote_id, venue_id, tenant_id, price) VALUES (${cq.id}, ${leeds}, ${ids.a}, 42)`
  const r = await ok(owner.post('/api/recipes', { name: 'Leeds dish', kind: 'dish', status: 'live', lines: [{ item_id: rice.id, qty: 1, unit: 'g' }] }))
  const dishId = randomUUID()
  await sql`INSERT INTO recipe_links (tenant_id, dish_id, recipe_id, venue_id) VALUES (${ids.a}, ${dishId}, ${r.id}, ${leeds})`
  const plan = { template_venue_id: leeds, venue: { name: 'York', slug: 'york-w6', timezone: 'Europe/London', currency: 'GBP' }, modes: { purchasing: 'copy' }, purchasing: { pars_percent: 100 } }
  const made = await sql.begin(async tx => {
    await tx`SELECT set_config('app.tenant_id', ${ids.a}, true)`
    return createStore(tx, { tenantId: ids.a, plan, by: 'owner@test.local', allowed: () => true, allowedModule: () => true, today: new Date().toISOString().slice(0, 10) })
  })
  const york = made.venue.id
  assert.ok(made.results.purchasing.lines.some(l => /1 storage area/.test(l)), JSON.stringify(made.results.purchasing))
  const areas = await ok(owner.get(`/api/stock/venues/${york}/areas`))
  assert.deepEqual(areas.map(a => [a.name, a.items.length]), [['Walk-in', 1]])
  const lists = await ok(owner.get('/api/stock/key-lists?venue=' + york))
  const yorkFish = lists.find(l => l.venue_id === york)
  assert.equal(yorkFish.name, 'Leeds fish')
  const settings = (await ok(owner.get('/api/stock/settings'))).venues.find(v => v.venue_id === york)
  assert.deepEqual([settings.par_mode, settings.rota.map(x => [x.weekday, x.kind, x.key_list_id])], ['order', [[1, 'key', yorkFish.id], [4, 'full', null]]])
  const [h] = await sql`SELECT price::float8 AS price FROM inv_price_history WHERE quote_id = ${cq.id} AND venue_id = ${york}`
  assert.equal(h.price, 42)
  const [link] = await sql`SELECT recipe_id FROM recipe_links WHERE dish_id = ${dishId} AND venue_id = ${york}`
  assert.equal(link.recipe_id, r.id)
})

test('an approval undone: back to waiting for approval, on hand without it, its open periods joined up; refused while a period is closed', async () => {
  const york = (await ok(owner.post('/api/venues', { name: 'Bath', slug: 'bath-w6', timezone: 'Europe/London', currency: 'GBP' }))).id
  const full = async (kg, daysAgo) => {
    const c = await ok(owner.post(`/api/stock/venues/${york}/counts`, { kind: 'full', counted_at: new Date(Date.now() - daysAgo * 86400000).toISOString() }))
    await ok(owner.put(`/api/stock/counts/${c.id}/lines`, { item_id: rice.id, area_id: null, entries: [{ qty: kg, unit: 'kg' }] }))
    await ok(owner.post(`/api/stock/counts/${c.id}/submit`, { all_zero: true }))
    return ok(owner.post(`/api/stock/counts/${c.id}/approve`, {}))
  }
  const a = await full(10, 6)
  const b = await full(8, 4)
  const c = await full(5, 2)
  const periods = async () => (await sql`SELECT opening_count_id, closing_count_id FROM stock_periods WHERE venue_id = ${york} ORDER BY from_at`).map(p => [p.opening_count_id, p.closing_count_id])
  assert.deepEqual(await periods(), [[a.id, b.id], [b.id, c.id]])
  assert.equal((await operator.post(`/api/stock/counts/${b.id}/undo-approval`, { note: 'x' })).status, 403, 'Stock manage only')
  assert.equal((await owner.post(`/api/stock/counts/${b.id}/undo-approval`, {})).status, 400, 'says why')
  const undone = await ok(owner.post(`/api/stock/counts/${b.id}/undo-approval`, { note: 'Approved the wrong count' }))
  assert.deepEqual([undone.status, undone.approved_by, undone.approval_undos.map(u => u.note), undone.can_approve], ['submitted', null, ['Approved the wrong count'], true])
  assert.deepEqual(await periods(), [[a.id, c.id]], 'the counts either side make one period')
  // Undo the latest one: on hand goes back to the count before it.
  await ok(owner.post(`/api/stock/counts/${c.id}/undo-approval`, { note: 'Not finished' }))
  assert.equal((await onHand(york))['Rice'].on_hand, 10000)
  assert.deepEqual(await periods(), [], 'no period runs to a count waiting for approval')
  // A closed period is frozen on its counts: reopen it first.
  await ok(owner.post(`/api/stock/counts/${c.id}/approve`, {}))
  const [p] = await sql`SELECT id FROM stock_periods WHERE venue_id = ${york} AND closing_count_id = ${c.id}`
  await ok(owner.post(`/api/stock/periods/${p.id}/close`, { note: 'Checked' }))
  const refused = await owner.post(`/api/stock/counts/${c.id}/undo-approval`, { note: 'Again' })
  assert.deepEqual([refused.status, refused.json.code], [409, 'period_closed'])
})

test('a receipt says what had arrived when it was opened: sent again after a lost answer, or over somebody else\'s, it is refused and counts once', async () => {
  const before = (await onHand(leeds))
  const t = await ok(operator.post(`/api/stock/venues/${soho}/transfers`, { to_venue_id: leeds, lines: [{ item_id: chicken.id, qty: 3, unit: 'kg' }, { item_id: rice.id, qty: 1, unit: 'kg' }] }))
  const line = n => t.lines.find(l => l.name === n).id
  const receive = body => operator.post(`/api/stock/transfers/${t.id}/receive`, body)
  const chick = (qty, of) => ({ line_id: line('Chicken thighs'), qty, unit: 'kg', of })
  const part = { lines: [chick(1, 0)], final: false }
  assert.equal((await ok(receive(part))).lines[0].received_base, 1000)
  // The answer never came, so the same is sent again: nothing arrives twice.
  const again = await receive(part)
  assert.deepEqual([again.status, again.json.code], [409, 'changed_meanwhile'])
  assert.match(again.json.error, /1 kg of Chicken thighs/)
  assert.match(again.json.error, /your last try did get there/)
  // Nor when it is closed over a part that arrived since: what is still to come would be counted with what came.
  const close = await receive({ lines: [chick(3, 0), { line_id: line('Rice'), qty: 1, unit: 'kg', of: 0 }] })
  assert.deepEqual([close.status, close.json.code], [409, 'changed_meanwhile'])
  const now = await ok(operator.get('/api/stock/transfers/' + t.id))
  assert.deepEqual([now.status, now.receipts.length, now.lines.find(l => l.name === 'Chicken thighs').received_base], ['sent', 1, 1000])
  assert.equal((await onHand(leeds))['Chicken thighs'].on_hand, before['Chicken thighs'].on_hand + 1000)
  // Somebody else's part of another item is no reason to refuse this one.
  await ok(receive({ lines: [{ line_id: line('Rice'), qty: 1, unit: 'kg', of: 0 }], final: false }))
  const done = await ok(receive({ lines: [chick(2, 1000)] }))
  assert.deepEqual([done.status, ...done.lines.map(l => l.received_base)], ['received', 3000, 1000])
  assert.equal((await onHand(leeds))['Chicken thighs'].on_hand, before['Chicken thighs'].on_hand + 3000)
})

test('a transfer the sender changed while it was open at the receiver is looked at again, not refused as a wrong line', async () => {
  const t = await ok(operator.post(`/api/stock/venues/${soho}/transfers`, { to_venue_id: leeds, item_id: rice.id, qty: 1, unit: 'kg' }))
  await ok(operator.put('/api/stock/transfers/' + t.id, { to_venue_id: leeds, lines: [{ item_id: rice.id, qty: 2, unit: 'kg' }] }))
  const was = { line_id: t.lines[0].id, qty: 1, unit: 'kg' }
  const r = await operator.post(`/api/stock/transfers/${t.id}/receive`, { lines: [{ ...was, of: 0 }] })
  assert.deepEqual([r.status, r.json.code], [409, 'changed_meanwhile'])
  assert.equal((await operator.post(`/api/stock/transfers/${t.id}/receive`, { lines: [was] })).status, 422, 'without what was shown, a line that isn\'t there')
  await ok(operator.post(`/api/stock/transfers/${t.id}/cancel`, {}))
})
