// The catalogue, inventory wave 9 (24 Dec 2026, migration 410). Checked here:
//   inventory.merge-items
//   - merging two items: the preview changes nothing and says what would move; prices, their
//     history, usual suppliers, units, recipes and their kept versions, option rules, lists and
//     usual amounts, areas, open and coming orders go to the kept item; what was recorded stays;
//   - on hand and the average paid add up at every venue, also after a delivery from before the
//     merge is corrected or sent back, and for a venue that never had the kept item;
//   - what stands in the way: another kind of unit, a count not finished, units of two sizes,
//     both on one order, an option that swaps one for the other; a stale preview is refused;
//   - a merged item stays off, and an import row by its name goes to the one it became;
//   - a supplier's new prices for products without a code, by name and pack.
//   inventory.substitutes
//   - what stands in for an item, a line swapped to it in one tap with the same amount, never
//     twice, and put back; people with an order it catches told once when a price runs out.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp, sql } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { pushSenders } from '../src/services/notices.js'
import { nowAt, addDays } from '../../shared/procurement.js'

let ids, owner, viewer, other, soho, leeds, brakes, bidfood
const CHECK = { packaging_ok: true, damage_ok: true, quality_ok: true, accepted: true }
const close = (a, b, what) => assert.ok(a != null && Math.abs(Number(a) - Number(b)) < 1e-6, `${what}: ${a} against ${b}`)
const failed = async (p, status, code) => {
  const r = await p
  assert.equal(r.status, status, r.body)
  if (code) assert.equal(r.json.code, code, r.body)
  return r.json
}
const newItem = (name, more = {}) => ok(owner.post('/api/inventory/items', { name, base_unit: 'g', ...more }), name)
const priced = async (item, supplier, price, more = {}) => (await ok(owner.post(`/api/inventory/items/${item.id}/quotes`, { supplier_id: supplier.id, pack_name: 'Box', pack_qty: 1, pack_unit: 'kg', price, ...more }), 'price')).quotes.find(q => q.price === price && q.supplier_id === supplier.id)
const itemNow = id => ok(owner.get('/api/inventory/items/' + id))
const count = (venue, item, kg) => ok(owner.post(`/api/stock/venues/${venue}/counts`, { lines: [{ item_id: item.id, qty: kg, unit: 'kg' }] }))
const hand = async (venue, item) => (await ok(owner.get(`/api/stock/venues/${venue}/items/${item.id}/moves`))).on_hand.on_hand
const look = (keep, from) => ok(owner.post(`/api/inventory/items/${keep.id}/merge`, { from_item_id: from.id, dry_run: true }), 'preview')
const merge = async (keep, from) => ok(owner.post(`/api/inventory/items/${keep.id}/merge`, { from_item_id: from.id, stamp: (await look(keep, from)).stamp }), 'merge')
async function deliver(venue, supplier, item, quote, packs) {
  const po = await ok(owner.post(`/api/purchasing/venues/${venue}/deliveries`, { supplier_id: supplier.id, lines: [{ item_id: item.id, quote_id: quote.id, received_qty: packs }], check: CHECK }))
  return ok(owner.get('/api/purchasing/pos/' + po.id))
}
const perKg = async (recipe, venue) => (await ok(owner.get(`/api/recipes/${recipe.id}?venue_id=${venue}&basis=average`))).per_unit

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  viewer = as(A.viewer, ids.a)
  other = as(B.owner, ids.b)
  soho = (await ok(owner.post('/api/venues', { name: 'Soho', slug: 'soho-mg', timezone: 'Europe/London', currency: 'GBP' }))).id
  leeds = (await ok(owner.post('/api/venues', { name: 'Leeds', slug: 'leeds-mg', timezone: 'Europe/London', currency: 'GBP' }))).id
  await ok(owner.put('/api/purchasing/settings', { receive_without_order: 'anyone' }))
  brakes = await ok(owner.post('/api/suppliers', { name: 'Brakes', send_method: 'print', lead_days: 1 }))
  bidfood = await ok(owner.post('/api/suppliers', { name: 'Bidfood', send_method: 'print', lead_days: 1 }))
})
after(closeApp)

test('two items made one: what is used moves, what was recorded stays, stock and the average add up', async () => {
  const keep = await newItem('Tomatoes')
  const from = await newItem('Tomato', { code: 'TOM', yield_pct: 80 })
  const qk = await priced(keep, brakes, 10, { supplier_code: 'T1' })
  const qf = await priced(from, bidfood, 4)
  await ok(owner.patch('/api/inventory/quotes/' + qf.id, { price: 6 }))
  await ok(owner.put(`/api/inventory/items/${from.id}/preferred`, { venue_id: leeds, quote_id: qf.id }))
  await ok(owner.post(`/api/inventory/items/${from.id}/units`, { name: 'slice', base_qty: 20 }))
  const recipe = await ok(owner.post('/api/recipes', { name: 'Tomato salad', kind: 'dish', status: 'live', lines: [{ item_id: from.id, qty: 5, unit: 'slice' }] }))
  const plain = await ok(owner.post('/api/recipes', { name: 'A kilo', kind: 'dish', status: 'live', lines: [{ item_id: keep.id, qty: 1, unit: 'kg' }] }))
  const list = await ok(owner.post('/api/purchasing/lists', { name: 'Veg', venue_ids: [soho, leeds], item_ids: [keep.id, from.id] }))
  await ok(owner.put(`/api/purchasing/lists/${list.id}/pars`, { pars: [
    { item_id: keep.id, venue_id: soho, par_base: 5000 }, { item_id: from.id, venue_id: soho, par_base: 3000 }, { item_id: from.id, venue_id: leeds, par_base: 2000 }] }))
  // Soho has both: 2 kg at £10 and 2 kg at £6. Leeds only ever had the other: 3 kg at £6. Counted first, so on hand is known.
  await count(soho, keep, 0); await count(soho, from, 0); await count(leeds, from, 0)
  await deliver(soho, brakes, keep, qk, 2)
  const early = await deliver(soho, bidfood, from, qf, 2)
  await deliver(leeds, bidfood, from, qf, 3)
  // On an order being filled in, and on one that is coming.
  const draft = await ok(owner.post('/api/purchasing/orders', { venue_id: leeds, list_id: list.id }))
  await ok(owner.put(`/api/purchasing/orders/${draft.id}/lines`, { lines: [{ item_id: from.id, qty: 2, quote_id: qf.id }] }))
  const o2 = await ok(owner.post('/api/purchasing/orders', { venue_id: soho, list_id: list.id }))
  await ok(owner.put(`/api/purchasing/orders/${o2.id}/lines`, { lines: [{ item_id: from.id, qty: 1, quote_id: qf.id }] }))
  await ok(owner.post(`/api/purchasing/orders/${o2.id}/submit`, {}))
  const versions = () => sql`SELECT content->'lines' AS lines, content_hash = md5(content::text) AS right FROM recipe_versions WHERE recipe_id = ${recipe.id} ORDER BY valid_from`
  const before = await versions()

  const p = await look(keep, from)
  assert.deepEqual(p.problems, [])
  assert.deepEqual([p.moves.prices, p.moves.recipes, p.moves.lists, p.moves.open_orders, p.moves.coming.length], [1, ['Tomato salad'], ['Veg'], ['Leeds'], 1])
  assert.deepEqual(p.units, ['slice'])
  assert.deepEqual(p.yield, { keep: 100, from: 80 })
  assert.deepEqual(p.amounts, [{ list: 'Veg', venue: 'Soho', kept: '5 kg', dropped: '3 kg' }])
  assert.deepEqual(p.filled, ['our code'])
  assert.deepEqual(p.stock, [{ venue: 'Leeds', keep: null, from: 3000, after: 3000, count_it: false }, { venue: 'Soho', keep: 2000, from: 2000, after: 4000, count_it: false }])
  assert.equal((await itemNow(from.id)).is_active, true, 'looking changed nothing')
  assert.equal((await itemNow(keep.id)).quotes.length, 1)
  await failed(owner.post(`/api/inventory/items/${keep.id}/merge`, { from_item_id: from.id }), 400)
  // Somebody changes a usual amount meanwhile: the preview is out of date.
  await ok(owner.put(`/api/purchasing/lists/${list.id}/pars`, { pars: [
    { item_id: keep.id, venue_id: soho, par_base: 6000 }, { item_id: from.id, venue_id: soho, par_base: 3000 }, { item_id: from.id, venue_id: leeds, par_base: 2000 }] }))
  await failed(owner.post(`/api/inventory/items/${keep.id}/merge`, { from_item_id: from.id, stamp: p.stamp }), 409, 'changed_meanwhile')
  await merge(keep, from)

  const k = await itemNow(keep.id), f = await itemNow(from.id)
  assert.deepEqual(k.quotes.map(q => q.id).sort(), [qk.id, qf.id].sort())
  assert.equal(k.preferred.venues[leeds], qf.id, 'the usual supplier it had at Leeds')
  assert.deepEqual([k.units.map(u => u.name), k.code, k.yield_pct], [['slice'], 'TOM', 100])
  assert.deepEqual([f.is_active, f.merged_into_name, f.quotes.length, f.units.length], [false, 'Tomatoes', 0, 0])
  assert.equal((await ok(owner.get(`/api/inventory/quotes/${qf.id}/history`))).length, 2, 'its price history came along')
  const l = (await ok(owner.get(`/api/purchasing/lists/${list.id}`))).items
  assert.deepEqual(l.map(i => [i.item_id, i.pars]), [[keep.id, { [soho]: 6000, [leeds]: 2000 }]])
  const r = await ok(owner.get(`/api/recipes/${recipe.id}?venue_id=${soho}`))
  assert.deepEqual([r.lines[0].item_id, r.lines[0].unit, r.lines[0].yield_pct], [keep.id, 'slice', 80], 'the recipe keeps the yield it was costed at')
  const now = await versions()
  assert.equal(now.length, before.length, 'no recipe change is recorded')
  assert.ok(now.every(v => v.right && v.lines[0].item_id === keep.id && v.lines[0].yield_pct === 80), JSON.stringify(now))
  const d = await ok(owner.get(`/api/purchasing/orders/${draft.id}`))
  assert.deepEqual(d.items.filter(i => i.qty > 0).map(i => [i.item_id, i.qty, i.quote.id]), [[keep.id, 2, qf.id]])

  // Stock: both ledgers end at the merge, nothing is counted twice.
  close(await hand(soho, keep), 4000, 'Soho'); close(await hand(soho, from), 0, 'none left on the merged one')
  close(await hand(leeds, keep), 3000, 'Leeds, which never had it before')
  close(await perKg(plain, soho), 8, '2 kg at £10 and 2 kg at £6')
  close(await perKg(plain, leeds), 6, 'what Leeds paid')
  const moves = (await ok(owner.get(`/api/stock/venues/${soho}/items/${from.id}/moves`))).moves
  assert.deepEqual(moves.map(m => m.kind).sort(), ['count', 'delivery', 'merged_out'], 'what was recorded is still there')
  close(moves.find(m => m.kind === 'merged_out').value, -12, '2 kg at £6 went over')
  // The coming order is booked in as the kept item.
  const coming = await sql`SELECT po.id FROM purchase_orders po WHERE po.supply_order_id = ${o2.id}`
  const po = await ok(owner.get('/api/purchasing/pos/' + coming[0].id))
  await ok(owner.post(`/api/purchasing/pos/${po.id}/receive`, { lines: [{ id: po.lines[0].id, received_qty: 1 }], check: CHECK }))
  close(await hand(soho, keep), 5000, 'the kilo that was coming')
  // A delivery from before the merge corrected, and part of it sent back after: both reach the kept item.
  await ok(owner.post(`/api/purchasing/pos/${early.id}/receive`, { lines: [{ id: early.lines[0].id, received_qty: 3 }], check: CHECK }))
  close(await hand(soho, keep), 6000, 'corrected to 3 kg')
  close(await hand(soho, from), 0, 'and still none on the merged one')
  await ok(owner.post(`/api/purchasing/pos/${early.id}/returns`, { lines: [{ po_line_id: early.lines[0].id, qty: 1, reason: 'damaged' }] }))
  close(await hand(soho, keep), 5000, 'a kilo of it sent back')
  const list_ = (await ok(owner.get(`/api/stock/venues/${soho}`))).items
  assert.equal(list_.find(i => i.item_id === keep.id).merged_since, 3000)
  assert.ok(!list_.some(i => i.item_id === from.id), 'the merged item is off the stock list')

  // It stays off, and its name still finds the right item.
  await failed(owner.patch(`/api/inventory/items/${from.id}`, { is_active: true }), 409, 'merged')
  await failed(owner.post('/api/inventory/items/bulk', { ids: [from.id], is_active: true }), 409, 'merged')
  await failed(owner.post(`/api/stock/venues/${soho}/counts`, { lines: [{ item_id: from.id, qty: 1, unit: 'kg' }] }), 422, 'merged')
  assert.equal((await ok(owner.delete(`/api/inventory/items/${keep.id}`))).archived, true)
  await ok(owner.patch(`/api/inventory/items/${keep.id}`, { is_active: true }))
  const csv = 'Item,Supplier,Pack,Pack size,Pack unit,Price\nTomato,Brakes,Crate,5,kg,30\n'
  const imp = await ok(owner.post('/api/inventory/import', { file: Buffer.from(csv).toString('base64') }))
  assert.deepEqual([imp.items_created, imp.items_matched], [0, 1])
  assert.equal((await itemNow(keep.id)).quotes.length, 3)
  await failed(owner.post(`/api/inventory/items/${(await newItem('Passata')).id}/merge`, { from_item_id: from.id, stamp: 'x' }), 409, 'merge_refused')
  await failed(viewer.post(`/api/inventory/items/${keep.id}/merge`, { from_item_id: from.id, dry_run: true }), 403)
  await failed(other.post(`/api/inventory/items/${keep.id}/merge`, { from_item_id: from.id, dry_run: true }), 404)
})

test('a third one merged in: what went into the second goes along', async () => {
  const [a, b, c] = [await newItem('Basil'), await newItem('Basil leaf'), await newItem('Fresh basil')]
  for (const [i, kg] of [[a, 1], [b, 2], [c, 4]]) await count(soho, i, kg)
  await merge(b, c)
  close(await hand(soho, b), 6000, 'two in one')
  await merge(a, b)
  close(await hand(soho, a), 7000, 'three in one')
  close(await hand(soho, b), 0, 'nothing left')
  await count(soho, a, 3)
  close(await hand(soho, a), 3000, 'a count after it is the last word')
})

test('what stands in the way of a merge', async () => {
  const oil = await newItem('Oil', { base_unit: 'ml' }), [x, y] = [await newItem('Onion'), await newItem('Onions')]
  assert.match((await look(x, oil)).problems[0], /kept by weight and Oil by volume/)
  await failed(owner.post(`/api/inventory/items/${x.id}/merge`, { from_item_id: oil.id, stamp: 'x' }), 409, 'merge_refused')
  assert.match((await look(x, x)).problems[0], /Pick another item/)
  await ok(owner.post(`/api/inventory/items/${x.id}/units`, { name: 'bag', base_qty: 1000 }))
  const u = (await ok(owner.post(`/api/inventory/items/${y.id}/units`, { name: 'Bag', base_qty: 2500 }))).units[0]
  const c = await ok(owner.post(`/api/stock/venues/${soho}/counts`, { kind: 'full' }))
  const [qx, qy] = [await priced(x, brakes, 1), await priced(y, brakes, 2)]
  const o = await ok(owner.post('/api/purchasing/orders', { venue_id: soho }))
  await ok(owner.put(`/api/purchasing/orders/${o.id}/lines`, { lines: [{ item_id: x.id, qty: 1, quote_id: qx.id }, { item_id: y.id, qty: 1, quote_id: qy.id }] }))
  const all = (await look(x, y)).problems.join(' | ')
  assert.match(all, /stock count .* isn't finished at Soho/)
  assert.match(all, /unit called bag, of different sizes \(1 kg and 2.5 kg\)/)
  assert.match(all, /Both are on an order not placed yet at Soho/)
  await ok(owner.post(`/api/stock/counts/${c.id}/cancel`, {}))
  await ok(owner.delete('/api/inventory/units/' + u.id))
  await ok(owner.put(`/api/purchasing/orders/${o.id}/lines`, { lines: [{ item_id: x.id, qty: 0 }] }))
  assert.deepEqual((await look(x, y)).problems, [])
  // An item that was switched off: its prices come switched off, so nobody starts ordering on them.
  await ok(owner.put(`/api/purchasing/orders/${o.id}/lines`, { lines: [{ item_id: y.id, qty: 0 }] }))
  await ok(owner.patch(`/api/inventory/items/${y.id}`, { is_active: false }))
  assert.equal((await merge(x, y)).moves.prices_off, true)
  assert.deepEqual((await itemNow(x.id)).quotes.map(q => q.is_active).sort(), [false, true])
})

test('new prices for products without a code: by their name, by the pack when two share it, never by a likeness', async () => {
  const thai = await ok(owner.post('/api/suppliers', { name: 'Thai Direct', send_method: 'print' }))
  const [fish, noodle] = [await newItem('Fish sauce'), await newItem('Rice noodles')]
  const qf = await priced(fish, thai, 5, { product_name: 'Squid Brand 1kg' })
  const small = await priced(noodle, thai, 3), big = await priced(noodle, thai, 9, { pack_qty: 5 })
  const up = body => ok(owner.post('/api/inventory/price-update', { supplier_id: thai.id, dry_run: true, ...body }))
  const t = await up({ text: 'Squid Brand 1kg, 6.50\nfish sauce 7\nFish, 1\nRice noodles, 4\n' })
  assert.deepEqual(t.changes.map(c => [c.quote_id, c.new_price]), [[qf.id, 6.5]])
  assert.match(t.errors[0].error, /Already in row 1/, 'the same product by its other name')
  assert.deepEqual(t.unknown.map(u => u.code), ['Fish'])
  assert.deepEqual(t.ambiguous.map(a => a.items), [['Rice noodles (Box, 1 kg)', 'Rice noodles (Box, 5 kg)']])
  // The file of their prices now, changed and sent back.
  const csv = (await owner.get(`/api/inventory/price-update/template?supplier_id=${thai.id}`)).body
  const back = csv.replace(',3.00,Rice', ',3.30,Rice').replace(',9.00,Rice', ',9.90,Rice')
  const r = await ok(owner.post('/api/inventory/price-update', { supplier_id: thai.id, file: Buffer.from(back).toString('base64') }))
  assert.deepEqual(r.changes.map(c => [c.quote_id, c.new_price]).sort(), [[small.id, 3.3], [big.id, 9.9]].sort())
  assert.deepEqual([r.unchanged, r.unknown, r.ambiguous, r.errors], [1, [], [], []])
})

test('a line swapped to what stands in for it in one tap, and people told when a price runs out', async () => {
  const [breast, thigh] = [await newItem('Chicken breast'), await newItem('Chicken thigh')]
  const qb = await priced(breast, brakes, 30, { pack_qty: 5 }), qt = await priced(thigh, bidfood, 9, { pack_qty: 2 })
  const eggs = await newItem('Eggs', { base_unit: 'each' })
  const put = list => owner.put(`/api/inventory/items/${breast.id}/substitutes`, { item_ids: list })
  await failed(put([eggs.id]), 422, 'substitute_unit')
  await failed(put([breast.id]), 422)
  await failed(as(B.owner, ids.b).put(`/api/inventory/items/${breast.id}/substitutes`, { item_ids: [] }), 404)
  assert.deepEqual((await ok(put([thigh.id]))).substitutes.map(s => s.name), ['Chicken thigh'])
  const o = await ok(owner.post('/api/purchasing/orders', { venue_id: leeds }))
  await ok(owner.put(`/api/purchasing/orders/${o.id}/lines`, { lines: [{ item_id: breast.id, qty: 2, quote_id: qb.id }] }))

  const sent = [], was = { ...pushSenders }
  pushSenders.app = async (token, payload) => { sent.push(payload); return { ok: true } }
  const settled = async n => { for (let i = 0; i < 100 && sent.length < n; i++) await new Promise(r => setTimeout(r, 20)); await new Promise(r => setTimeout(r, 80)) }
  const today = nowAt('Europe/London').date
  try {
    const admin = as(A.admin, ids.a)
    await ok(admin.post('/api/notices/devices', { kind: 'app', token: 'ExponentPushToken[adminxxxxxxxxxxx]' }))
    await ok(owner.put(`/api/purchasing/quotes/${qb.id}/stock`, { until: addDays(today, 9) }))
    await settled(1)
    assert.equal(sent.length, 1)
    assert.equal(sent[0].title, 'Chicken breast is out of stock')
    assert.match(sent[0].body, /^Brakes can't deliver it before .* It is on the order being filled in\. Chicken thigh can go on instead\.$/)
    assert.equal(sent[0].url, '/purchasing?order=' + o.id)
    await ok(owner.put(`/api/purchasing/quotes/${qb.id}/stock`, { until: addDays(today, 9), note: 'depot' }))
    await ok(owner.put(`/api/purchasing/quotes/${qt.id}/stock`, { until: null }))
    await settled(2)
    assert.equal(sent.length, 1, 'the same day again, and one nobody has on order, tell nobody')
  } finally { Object.assign(pushSenders, was) }

  const line = (await ok(owner.get(`/api/purchasing/orders/${o.id}`))).items.find(i => i.item_id === breast.id)
  assert.deepEqual(line.substitutes.map(s => [s.name, s.quote.id]), [['Chicken thigh', qt.id]])
  const swap = { item_id: breast.id, to_item_id: thigh.id, qty: 2 }
  const s = await ok(owner.post(`/api/purchasing/orders/${o.id}/swap`, swap))
  assert.deepEqual(s.order.items.filter(i => i.qty > 0).map(i => [i.item_id, i.qty, i.instead_of?.name]), [[thigh.id, 5, 'Chicken breast']], '10 kg is 5 of 2 kg')
  await failed(owner.post(`/api/purchasing/orders/${o.id}/swap`, swap), 409, 'order_changed')
  await failed(viewer.post(`/api/purchasing/orders/${o.id}/swap`, swap), 403)
  // Put it back, and with the stand-in out of stock too there is nothing to swap to.
  await ok(owner.put(`/api/purchasing/orders/${o.id}/lines`, { lines: s.was }))
  await ok(owner.put(`/api/purchasing/quotes/${qt.id}/stock`, { until: addDays(today, 9) }))
  const again = (await ok(owner.get(`/api/purchasing/orders/${o.id}`))).items.find(i => i.item_id === breast.id)
  assert.deepEqual([again.qty, again.substitutes], [2, []])
  await failed(owner.post(`/api/purchasing/orders/${o.id}/swap`, swap), 422, 'substitute_out')
})
