// A central kitchen that supplies the venues (inventory.central-kitchen, migration 420;
// docs/INVENTORY.md 6.5): the set-up and what it refuses; a venue asks, changes, cancels;
// the kitchen's list, batches in batches; sent from it, short, twice, cancelled, changed;
// nothing ordered twice; the forecast at both ends; people limited to one venue; Home.
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const { as, ok, sql, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A, B } = await import('./support/seed.mjs')
const usage = await import('../src/services/stockUsageSvc.js')
const { addDays } = await import('../../shared/procurement.js')

let ids, owner, operator, bOwner, hq, soho, leeds, sup, chicken, tomato, sauce, base, sauceItem, baseItem, kitchenId, today, day
const setup = (body = {}, who = owner, venue = hq) => who.put(`/api/stock/venues/${venue}/kitchen/setup`, {
  is_active: true, delivery_days: [], lead_days: 1, cutoff_time: null, items: [{ item_id: sauceItem }, { item_id: chicken.id }], venue_ids: [soho, leeds], ...body,
})
const list = (q = '', who = owner) => ok(who.get(`/api/stock/venues/${hq}/kitchen${q}`))
const asks = (venue, who = owner) => ok(who.get(`/api/purchasing/venues/${venue}/kitchens`))
const ask = (venue, lines, extra = {}, who = operator) => who.post(`/api/purchasing/venues/${venue}/kitchens/${kitchenId}/asks`, { day, lines, ...extra })
const kg = (item_id, qty) => ({ item_id, qty, unit: 'kg' })
const send = (a, lines, rest = 'later', who = operator) => who.post(`/api/stock/venues/${hq}/transfers`, { to_venue_id: a.venue, lines, ask: { id: a.id, version: a.version, rest } })
const now = async id => (await sql`SELECT version, settled_at, closed_at, closed_with FROM kitchen_asks WHERE id = ${id}`)[0]
const seen = async (venue, id) => (await asks(venue)).asks.find(a => a.id === id)
const clear = () => sql`UPDATE kitchen_asks SET cancelled_at = now() WHERE cancelled_at IS NULL AND closed_at IS NULL AND settled_at IS NULL`

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a); operator = as(A.operator, ids.a); bOwner = as(B.owner, ids.b)
  const venue = async name => (await ok(owner.post('/api/venues', { name, slug: name.toLowerCase().replace(/ /g, '-') + '-ck', timezone: 'Europe/London', currency: 'GBP' }))).id
  hq = await venue('Prep HQ'); soho = await venue('Soho'); leeds = await venue('Leeds')
  sup = await ok(owner.post('/api/suppliers', { name: 'Brakes', send_method: 'print', lead_days: 1 }))
  const item = async (name, price) => {
    const i = await ok(owner.post('/api/inventory/items', { name, base_unit: 'g' }))
    i.quote = (await ok(owner.post(`/api/inventory/items/${i.id}/quotes`, { supplier_id: sup.id, pack_name: 'Case', pack_count: 1, pack_qty: 10, pack_unit: 'kg', price }))).quotes[0]
    return i
  }
  chicken = await item('Chicken', 40); tomato = await item('Tomatoes', 10)
  await ok(owner.put('/api/purchasing/settings', { receive_without_order: 'anyone' }))
  await ok(owner.post(`/api/purchasing/venues/${hq}/deliveries`, {
    supplier_id: sup.id, lines: [chicken, tomato].map(i => ({ item_id: i.id, quote_id: i.quote.id, received_qty: 10 })), check: { packaging_ok: true, damage_ok: true, quality_ok: true, accepted: true },
  }))
  await sql`UPDATE purchase_orders SET received_at = now() - interval '5 hours' WHERE tenant_id = ${ids.a}`
  base = await ok(owner.post('/api/recipes', { name: 'Tomato base', kind: 'prep', status: 'live', yield_qty: 5, yield_unit: 'kg', lines: [{ item_id: tomato.id, qty: 5, unit: 'kg' }] }))
  sauce = await ok(owner.post('/api/recipes', { name: 'House sauce', kind: 'prep', status: 'live', yield_qty: 2, yield_unit: 'kg', lines: [{ sub_recipe_id: base.id, qty: 1, unit: 'kg' }, { item_id: tomato.id, qty: 1, unit: 'kg' }] }))
  sauceItem = (await ok(owner.put('/api/stock/production/recipes/' + sauce.id, { keep: true }))).item_id
  baseItem = (await ok(owner.put('/api/stock/production/recipes/' + base.id, { keep: true }))).item_id
  await sql`UPDATE stock_batches SET held_from = now() - interval '10 days' WHERE tenant_id = ${ids.a}`
  ;({ today } = await usage.venueToday(sql, ids.a, hq))
  day = addDays(today, 3)
})
test.after(async () => { await closeApp() })

test('none to begin with; set up by Manage, whole; an item from one kitchen, never round in a circle', async () => {
  assert.equal((await list()).is_kitchen, false)
  assert.deepEqual((await asks(soho)).kitchens, [])
  assert.equal((await ok(owner.get('/api/stock/meta?venue_id=' + hq))).is_kitchen, false)
  assert.equal((await setup({}, operator)).status, 403)
  assert.equal((await setup({ venue_ids: [hq] })).status, 422, 'itself')
  assert.equal((await setup({ venue_ids: [] })).status, 422)
  assert.equal((await setup({ items: [{ item_id: randomUUID() }] })).status, 404)
  const s = await ok(setup())
  assert.deepEqual([s.is_active, s.items.map(i => i.name), s.venue_ids.length], [true, ['House sauce', 'Chicken'], 2])
  kitchenId = (await asks(soho)).kitchens[0].id
  assert.equal((await ok(owner.get('/api/stock/meta?venue_id=' + hq))).is_kitchen, true)
  const twice = await setup({ venue_ids: [leeds] }, owner, soho)
  assert.equal(twice.status, 422); assert.match(twice.body, /Leeds gets House sauce from Prep HQ already/)
  assert.match((await setup({ venue_ids: [hq] }, owner, soho)).body, /circle/)
  assert.equal((await bOwner.get(`/api/stock/venues/${hq}/kitchen/setup`)).status, 404)
})

test('a venue asks once for a day, changes it until the time, and cancels it', async () => {
  const key = randomUUID()
  const a = await ok(ask(soho, [kg(sauceItem, 5), kg(chicken.id, 10)], { note: 'Party', save_key: key }))
  assert.deepEqual([a.state, a.from_name, a.lines.map(l => l.qty_base), a.can_change, a.can_cancel, 'cost' in a], ['asked', 'Prep HQ', [5000, 10000], true, true, false])
  assert.equal((await ok(ask(soho, [kg(sauceItem, 5), kg(chicken.id, 10)], { note: 'Party', save_key: key }))).id, a.id, 'the same save')
  const other = await ask(soho, [kg(sauceItem, 1)])
  assert.deepEqual([other.status, other.json.code, other.json.ask_id], [409, 'already_asked', a.id])
  assert.equal((await ask(soho, [kg(tomato.id, 1)], { day: addDays(day, 1) })).json.code, 'not_supplied')
  assert.match((await ask(soho, [kg(sauceItem, 1)], { day: today })).json.why, /late|past/, 'a day of notice (past, between midnight and the day start)')
  const b = await ok(operator.put('/api/purchasing/kitchen-asks/' + a.id, { day, note: null, lines: [kg(sauceItem, 6)], version: a.version }))
  assert.deepEqual([b.lines.length, b.version, !!b.changed_at], [1, 2, true])
  assert.equal((await operator.put('/api/purchasing/kitchen-asks/' + a.id, { day, lines: [kg(sauceItem, 7)], version: a.version })).json.code, 'changed_meanwhile')
  // The time to ask by has passed: neither moved nor changed, still cancelled.
  await ok(setup({ lead_days: 5 }))
  assert.equal((await operator.put('/api/purchasing/kitchen-asks/' + a.id, { day, lines: [kg(sauceItem, 7)], version: 2 })).json.code, 'too_late')
  assert.equal((await ok(operator.post(`/api/purchasing/kitchen-asks/${a.id}/cancel`, { version: 2 }))).state, 'cancelled')
  await ok(setup())
  assert.equal((await list('?day=' + day)).asks[0].state, 'cancelled', 'the kitchen sees it was')
  assert.equal((await bOwner.put('/api/purchasing/kitchen-asks/' + a.id, { day, lines: [kg(sauceItem, 7)], version: 3 })).status, 404)
})

test('the kitchen\'s list: over the venues, what is there and kept back, batches in batches', async () => {
  const a = await ok(ask(soho, [kg(sauceItem, 5), kg(chicken.id, 10)]))
  await ok(ask(leeds, [kg(sauceItem, 3)], { day: addDays(day, 1) }))
  let l = await list()
  assert.deepEqual([l.day, l.days.map(d => d.count), l.asks.filter(x => x.state === 'asked').length], [day, [1, 1], 1], 'the first day waiting')
  assert.deepEqual(l.to_make.map(r => [r.name, r.count_first, r.to_make_base]), [['House sauce', true, null], ['Tomato base', true, null]], 'never counted: no figure')
  await ok(owner.post(`/api/stock/venues/${hq}/counts`, { lines: [{ item_id: sauceItem, qty: 1, unit: 'kg' }, { item_id: baseItem, qty: 500, unit: 'g' }, { item_id: chicken.id, qty: 100, unit: 'kg' }] }))
  await sql`UPDATE stock_counts SET counted_at = now() - interval '1 hour' WHERE tenant_id = ${ids.a}`
  l = await list('?day=' + addDays(day, 1))
  assert.deepEqual(l.to_make.map(r => [r.name, r.asked_base, r.for_batches_base, r.to_make_base]), [['House sauce', 8000, 0, 7000], ['Tomato base', 0, 3500, 3000]])
  assert.deepEqual(l.to_get_in.map(r => [r.name, r.on_hand, r.to_make_base]), [['Chicken', 100000, 0]])
  await ok(setup({ items: [{ item_id: sauceItem, keep_base: 2000 }, { item_id: chicken.id }] }))
  assert.equal((await list('?day=' + addDays(day, 1))).to_make[0].to_make_base, 9000)
  await ok(setup())
  await ok(operator.post(`/api/stock/venues/${hq}/production`, { recipe_id: base.id, qty: 3, unit: 'kg' }))
  await ok(operator.post(`/api/stock/venues/${hq}/production`, { recipe_id: sauce.id, qty: 7, unit: 'kg' }))
  assert.deepEqual((await list('?day=' + addDays(day, 1))).to_make.map(r => r.to_make_base), [0])
  assert.equal(a.state, 'asked')
})

test('sent from the request: short, by two cooks, cancelled, changed; the figures are the transfers\'', async () => {
  const a = { ...(await asks(soho)).asks.find(x => x.open), venue: soho }
  assert.equal((await send({ ...a, venue: leeds }, [kg(sauceItem, 1)])).status, 422, 'another venue\'s')
  const t = await ok(send(a, [kg(sauceItem, 4), kg(chicken.id, 10)]))
  assert.equal((await send(a, [kg(sauceItem, 4)])).json.code, 'changed_meanwhile', 'the second cook')
  let v = await seen(soho, a.id)
  assert.deepEqual([v.state, v.lines.map(l => l.to_send_base), v.can_change, v.can_cancel], ['part_sent', [1000, 0], false, false])
  assert.equal((await operator.post(`/api/purchasing/kitchen-asks/${a.id}/cancel`, { version: v.version })).json.code, 'too_late')
  // Part of it arrives, the rest is cancelled: what arrived stays sent.
  const line = t.lines.find(l => l.name === 'House sauce')
  await ok(operator.post(`/api/stock/transfers/${t.id}/receive`, { lines: [{ line_id: line.id, qty: 3, unit: 'kg' }], final: false }))
  await ok(operator.post(`/api/stock/transfers/${t.id}/cancel`, {}))
  v = await seen(soho, a.id)
  assert.deepEqual([v.state, v.lines.map(l => [l.sent_base, l.arrived_base, l.to_send_base])], ['part_sent', [[3000, 3000, 2000], [0, 0, 10000]]])
  // Sent short, and that is all: over, and the venue is told; cancelled, it is owed again.
  const short = await ok(send({ ...v, venue: soho }, [kg(sauceItem, 1), kg(chicken.id, 10)], 'none'))
  v = await seen(soho, a.id)
  assert.deepEqual([v.state, v.open, v.lines[0].to_send_base], ['on_way', false, 1000])
  const card = async (venue, kind) => (await ok(owner.get('/api/ops/today?venue_id=' + venue))).tasks.find(x => x.kind === kind)
  assert.match((await card(soho, 'kitchen_short')).detail, /1 kg of House sauce not coming/)
  await ok(operator.post(`/api/stock/transfers/${short.id}/cancel`, { mistake: true }))
  assert.equal((await now(a.id)).closed_at, null)
  // All of it sent, then the transfer changed to less: open again. It can't go to another venue.
  v = await seen(soho, a.id)
  const all = await ok(send({ ...v, venue: soho }, [kg(sauceItem, 2), kg(chicken.id, 10)]))
  assert.ok((await now(a.id)).settled_at)
  assert.equal((await operator.put('/api/stock/transfers/' + all.id, { to_venue_id: leeds, lines: [kg(sauceItem, 2)] })).status, 422)
  await ok(operator.put('/api/stock/transfers/' + all.id, { to_venue_id: soho, lines: [kg(sauceItem, 2), kg(chicken.id, 8)] }))
  assert.equal((await now(a.id)).settled_at, null)
  v = await seen(soho, a.id)
  const done = await ok(operator.post(`/api/stock/venues/${hq}/kitchen/asks/${a.id}/close`, { version: v.version, note: 'No more chicken' }))
  assert.deepEqual([done.state, done.closed_note], ['on_way', 'No more chicken'])
const sentNow = await ok(owner.get('/api/stock/transfers/' + all.id))
  await ok(operator.post(`/api/stock/transfers/${all.id}/receive`, { lines: sentNow.lines.map(l => ({ line_id: l.id, qty: l.name === 'Chicken' ? 7 : 2, unit: 'kg' })) }))
  v = await seen(soho, a.id)
  assert.deepEqual([v.state, v.lines.map(l => [l.qty_base, l.sent_base, l.arrived_base])], ['arrived', [[5000, 5000, 5000], [10000, 8000, 7000]]])
  assert.equal((await operator.post(`/api/stock/venues/${soho}/kitchen/asks/${a.id}/close`, { version: v.version + 1 })).status, 404, 'not that venue\'s')
  await clear()
})

test('never ordered twice: what is asked for is on its way until its day; the supplier order leaves it out', async () => {
  const l = await ok(owner.post('/api/purchasing/lists', { name: 'Weekly' }))
  await ok(owner.put(`/api/purchasing/lists/${l.id}/items`, { item_ids: [chicken.id, tomato.id] }))
  await ok(owner.put(`/api/purchasing/lists/${l.id}/venues`, { venue_ids: [soho] }))
  const full = await ok(owner.get('/api/purchasing/lists/' + l.id))
  await ok(owner.put(`/api/purchasing/lists/${l.id}/pars`, { pars: full.items.map(i => ({ list_item_id: i.list_item_id ?? i.id, item_id: i.item_id, venue_id: soho, par_base: 20000 })) }))
  const o = await ok(owner.post('/api/purchasing/orders', { venue_id: soho, list_id: l.id }))
  const row = Object.fromEntries(o.items.map(i => [i.name, i]))
  assert.deepEqual([row.Chicken.kitchen_name, row.Chicken.par_base, row.Chicken.par_packs, row.Tomatoes.par_base], ['Prep HQ', null, null, 20000])
  const s = await ok(owner.post(`/api/purchasing/orders/${o.id}/suggest`, { supplier_id: sup.id }))
  assert.deepEqual(s.lines.map(x => x.name), ['Tomatoes'])
  assert.ok(!(await ok(owner.get(`/api/stock/venues/${soho}/suggested-order?supplier_id=${sup.id}`))).lines.some(x => x.name === 'Chicken'))
  // The form: usual, last time; its own request isn't counted against itself, another's is.
  const url = q => `/api/purchasing/venues/${soho}/kitchens/${kitchenId}${q}`
  const a = await ok(ask(soho, [kg(chicken.id, 12)]))
  const f = async q => Object.fromEntries((await ok(owner.get(url(q)))).items.map(i => [i.name, i]))
  assert.equal((await f('?day=' + addDays(day, 1))).Chicken.on_order, 12000, 'the 12 asked for')
  assert.equal((await f('?ask_id=' + a.id)).Chicken.on_order, 0)
  assert.equal((await f('')).Chicken.par_base, 20000)
  const g = async q => Object.fromEntries((await ok(owner.get(url('/suggest' + q)))).lines.map(i => [i.name, i]))
  assert.equal((await g('?day=' + day + '&ask_id=' + a.id)).Chicken.qty, 20, 'itself left out')
  assert.equal((await g('?day=' + addDays(day, 1))).Chicken.qty, 8)
  assert.equal((await g('?day=' + day))['House sauce'].basis, 'last', 'nothing to go on: as last time')
  // Its day over and never sent, it hides nothing.
  await sql`UPDATE kitchen_asks SET day = ${addDays(today, -1)}::date WHERE id = ${a.id}`
  assert.equal((await f('')).Chicken.on_order, 0)
  assert.equal((await list()).days[0].late, true)
  await clear()
})

test('the forecast: the kitchen uses what it sends; a venue\'s batch has history from when it was kept', async () => {
  const marks = async v => { for (let i = 1; i <= 28; i++) await sql`INSERT INTO stock_usage_marks (tenant_id, venue_id, day, fingerprint, lines) VALUES (${ids.a}, ${v}, ${addDays(today, -i)}::date, '{}', 1) ON CONFLICT DO NOTHING` }
  await marks(hq); await marks(soho)
  // 7 kg of chicken sent on each of the last 14 days, at noon.
  for (let i = 1; i <= 14; i++) {
    const [t] = await sql`INSERT INTO stock_transfers (tenant_id, number, from_venue_id, to_venue_id, status, sent_at) VALUES (${ids.a}, ${900 + i}, ${hq}, ${leeds}, 'sent', (${addDays(today, -i)} || ' 12:00')::timestamptz) RETURNING id`
    await sql`INSERT INTO stock_transfer_lines (tenant_id, transfer_id, item_id, qty, unit, qty_base) VALUES (${ids.a}, ${t.id}, ${chicken.id}, 7, 'kg', 7000)`
  }
  const s = await ok(owner.get(`/api/stock/venues/${hq}/suggested-order?supplier_id=${sup.id}`))
  assert.equal(s.lines.find(l => l.name === 'Chicken')?.basis, 'forecast', 'what it only passes on is in its order')
  const { suggestFor } = await import('../src/services/stockForecastSvc.js')
  const [v] = await sql`SELECT * FROM venues WHERE id = ${hq}`
  const at = (venue, item) => suggestFor(sql, ids.a, { venue, supplier: { id: sup.id, name: 'x', delivery_days: [], lead_days: 1, next_delivery: addDays(today, 1) }, items: [item] })
  const c = (await at(v, { item_id: chicken.id, name: 'Chicken', base_unit: 'g', quote: null })).lines[0]
  assert.equal(c.basis, 'forecast', 'passed on is used')
  assert.ok(c.forecast_base > 4000 && c.other_base === 0, 'once: ' + JSON.stringify([c.forecast_base, c.other_base]))
  // Soho sold 1 kg of sauce on each of the 4 days it has been kept.
  const [w] = await sql`SELECT * FROM venues WHERE id = ${soho}`
  for (let i = 1; i <= 4; i++) await sql`INSERT INTO stock_usage_days (tenant_id, venue_id, day, item_id, qty_base, channels, at) VALUES (${ids.a}, ${soho}, ${addDays(today, -i)}::date, ${sauceItem}, 1000, '{}', now() - make_interval(days => ${i}))`
  const line = { item_id: sauceItem, name: 'House sauce', base_unit: 'g', quote: null }
  const fresh = (await at(w, { ...line, since: addDays(today, -4) })).lines[0], old = (await at(w, line)).lines[0]
  assert.equal(fresh.forecast_base, 2000, 'today and tomorrow')
  assert.ok(old.forecast_base < 2000, 'the days before would read as none used')
})

test('a substitute sent is something sent; last time\'s amount holds when its unit changes size', async () => {
  const other = await ok(owner.post('/api/inventory/items', { name: 'Rice', base_unit: 'g' }))
  const tray = await ok(owner.post(`/api/inventory/items/${other.id}/units`, { name: 'tray', base_qty: 2000 }))
  await ok(setup({ items: [{ item_id: sauceItem }, { item_id: chicken.id }, { item_id: other.id }] }))
  const d5 = addDays(day, 2)
  const a = await ok(ask(soho, [{ item_id: other.id, qty: 4, unit: 'tray' }], { day: d5 }))
  const t = await ok(send({ ...a, venue: soho }, [kg(tomato.id, 8)]))
  const v = await seen(soho, a.id)
  assert.deepEqual([v.state, v.can_change, v.can_cancel], ['part_sent', false, false])
  assert.equal((await operator.post(`/api/purchasing/kitchen-asks/${a.id}/cancel`, { version: v.version })).json.code, 'too_late')
  await ok(operator.post(`/api/stock/transfers/${t.id}/cancel`, { mistake: true }))
  const unit = tray.units?.find(u => u.name === 'tray') || tray
  await ok(owner.patch('/api/inventory/units/' + unit.id, { name: 'tray', base_qty: 2500 }))
  const s = (await ok(owner.get(`/api/purchasing/venues/${soho}/kitchens/${kitchenId}/suggest?day=${addDays(d5, 1)}`))).lines.find(l => l.name === 'Rice')
  if (s.basis === 'last') assert.deepEqual([s.qty, s.unit], [8, 'kg'], '4 trays of 2 kg')
  else assert.equal(s.qty, 0)
  // On its way, all of it: still not to be merged away, as a cancel would open the request again.
  const b = await seen(soho, a.id)
  await ok(send({ ...b, venue: soho }, [kg(other.id, 8)]))
  await ok(setup())
  const m = await owner.post(`/api/inventory/items/${tomato.id}/merge`, { from_item_id: other.id, dry_run: true })
  assert.match(m.body, /not received/)
  await clear()
})

test('what a kitchen supplies or was asked for is not merged, nor stopped being kept; taken off, it stays to be sent', async () => {
  const other = await ok(owner.post('/api/inventory/items', { name: 'Chicken old', base_unit: 'g' }))
  const m = await owner.post(`/api/inventory/items/${chicken.id}/merge`, { from_item_id: other.id, dry_run: true })
  assert.match(m.body, /supplied by Prep HQ/)
  assert.match((await owner.put('/api/stock/production/recipes/' + sauce.id, { keep: false })).body, /supplied by Prep HQ/)
  const a = await ok(ask(soho, [kg(sauceItem, 1), kg(chicken.id, 1)]))
  await ok(setup({ items: [{ item_id: chicken.id }], venue_ids: [leeds] }))
  assert.match((await owner.put('/api/stock/production/recipes/' + sauce.id, { keep: false })).body, /not sent, or not received, yet/)
  assert.equal((await ask(soho, [kg(chicken.id, 1)], { day: addDays(day, 1) })).status, 404, 'no longer supplied')
  assert.equal((await ok(operator.put('/api/purchasing/kitchen-asks/' + a.id, { day, lines: [kg(sauceItem, 2)], version: a.version }))).lines[0].qty_base, 2000)
  await ok(setup({ is_active: false }))
  const l = await list()
  assert.deepEqual([l.is_kitchen, l.asks.length > 0, (await ok(owner.get('/api/stock/meta?venue_id=' + hq))).is_kitchen], [false, true, true])
  await ok(setup())
  await clear()
})

test('limited to a venue: asks and receives there, sees no other; to the kitchen: sees what was asked, sends, changes nothing of theirs', async () => {
  const me = (await ok(owner.get('/api/team'))).find(u => u.email === 'a-operator@test.local')
  const only = (list, stock = {}) => ok(owner.put(`/api/team/${me.id}/venues`, { venue_ids: list, stock }))
  const theirs = await ok(ask(leeds, [kg(sauceItem, 2)], { note: 'Secret Leeds note' }))
  await only([soho], { [soho]: 'view' })
  const a = await ok(ask(soho, [kg(sauceItem, 1)]))
  const mine = await operator.get(`/api/purchasing/venues/${soho}/kitchens`)
  assert.equal(mine.status, 200)
  for (const hidden of ['Secret', 'Leeds', hq, leeds]) assert.ok(!mine.body.includes(hidden), hidden)
  assert.equal((await ask(leeds, [kg(sauceItem, 1)])).status, 403)
  assert.equal((await operator.get(`/api/stock/venues/${hq}/kitchen`)).status, 403)
  assert.equal((await operator.get(`/api/stock/venues/${soho}/kitchen/setup`)).status, 403)
  assert.equal((await operator.post(`/api/purchasing/kitchen-asks/${theirs.id}/cancel`, { version: 1 })).status, 404)
  await only([hq])
  const l = await list('', operator)
  assert.deepEqual(l.asks.filter(x => x.state === 'asked').map(x => x.to_name).sort(), ['Leeds', 'Soho'])
  assert.equal((await operator.get(`/api/purchasing/venues/${soho}/kitchens`)).status, 403)
  assert.equal((await operator.post(`/api/purchasing/kitchen-asks/${a.id}/cancel`, { version: 1 })).status, 403, 'seen, not theirs to cancel')
  await ok(send({ ...a, venue: soho }, [kg(sauceItem, 1)]))
  await only([hq], { [hq]: 'view' })
  assert.equal((await list('', operator)).can_act, false)
  assert.equal((await operator.post(`/api/stock/venues/${hq}/kitchen/asks/${theirs.id}/close`, { version: 1 })).status, 403)
  await sql`UPDATE users SET venues_limited = false WHERE id = ${me.id}`
  // The task speaks of the calendar's day: between midnight and the day start the trading day is still yesterday's.
  await sql`UPDATE kitchen_asks SET day = (now() AT TIME ZONE 'Europe/London')::date WHERE id = ${theirs.id}`
  const t = (await ok(owner.get('/api/ops/today?venue_id=' + hq))).tasks.find(x => x.kind === 'kitchen_to_send')
  assert.match(t.title, /Send today's food to Leeds/)
})
