// What was paid, carried through the stock ledger (inventory.paid-cost-follows-stock): the
// weighted average at a venue follows deliveries (weighed by what was on hand), returns as
// credited (what wasn't credited stays on the rest) and transfers in (at the sender's average);
// the last paid follows a transfer in too. Recipes' Average paid and Last paid at a venue read
// it, and Menu margins and scenarios take the basis (inventory.margins-paid-basis), with a meal
// deal's typical cost beside its range (inventory.margins-deal-typical).
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const { as, ok, closeApp } = await import('./support/app.mjs')
const { resetAndSeed, A } = await import('./support/seed.mjs')

let ids, owner, soho, leeds, sup, cheese, quote, recipe, menu, dish, deal
const close = (a, b, what) => assert.ok(a != null && Math.abs(Number(a) - Number(b)) < 1e-6, `${what}: ${a} against ${b}`)
const CHECK = { packaging_ok: true, damage_ok: true, quality_ok: true, accepted: true }
const costAt = async (venue, basis) => (await ok(owner.get(`/api/recipes/${recipe.id}?venue_id=${venue}&basis=${basis}`))).per_unit

test.before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  soho = (await ok(owner.post('/api/venues', { name: 'Soho', slug: 'soho-pd', timezone: 'Europe/London', currency: 'GBP' }))).id
  leeds = (await ok(owner.post('/api/venues', { name: 'Leeds', slug: 'leeds-pd', timezone: 'Europe/London', currency: 'GBP' }))).id
  await ok(owner.put('/api/purchasing/settings', { receive_without_order: 'anyone' }))
  sup = await ok(owner.post('/api/suppliers', { name: 'Dairy Co', send_method: 'print' }))
  cheese = await ok(owner.post('/api/inventory/items', { name: 'Cheddar', base_unit: 'g' }))
  quote = (await ok(owner.post(`/api/inventory/items/${cheese.id}/quotes`, { supplier_id: sup.id, pack_name: 'Block', pack_count: 1, pack_qty: 1, pack_unit: 'kg', price: 10 }))).quotes[0]
  // Cheese toast: 100 g of cheddar.
  recipe = await ok(owner.post('/api/recipes', { name: 'Cheese toast', kind: 'dish', status: 'live', lines: [{ item_id: cheese.id, qty: 100, unit: 'g' }] }))
  const m = await ok(owner.post('/api/menus', { name: 'Cafe', slug: 'cafe-pd' }))
  const full = await ok(owner.get('/api/menus/' + m.id))
  await ok(owner.patch('/api/menus/' + m.id, { ...full, sections: [{ title: 'Toasts', items: [{ name: 'Cheese toast', price_pence: 600, is_orderable: true, variant_groups: [], variants: [] }] }] }))
  const withDish = await ok(owner.get('/api/menus/' + m.id))
  dish = withDish.sections[0].items[0].id
  await ok(owner.patch('/api/menus/' + m.id, { ...withDish, sections: [...withDish.sections, { title: 'Deals', items: [{
    name: 'Toast deal', kind: 'combo', price_pence: 800, is_orderable: true, variant_groups: [], variants: [],
    combo: { mode: 'manual', steps: [{ id: randomUUID(), name: 'Toast', min: 1, max: 1, options: [{ id: randomUUID(), type: 'item', item_id: dish, price_pence: 0 }] }] },
  }] }] }))
  menu = await ok(owner.get('/api/menus/' + m.id))
  deal = menu.sections.find(s => s.title === 'Deals').items[0].id
  await ok(owner.post(`/api/menus/${menu.id}/publish`, {}))
  await ok(owner.put(`/api/recipe-links/dishes/${dish}/cell`, { recipe_id: recipe.id }))
})
test.after(async () => { await closeApp() })

async function deliver(venue, packs) {
  const po = await ok(owner.post(`/api/purchasing/venues/${venue}/deliveries`, { supplier_id: sup.id, lines: [{ item_id: cheese.id, quote_id: quote.id, received_qty: packs }], check: CHECK }))
  return ok(owner.get('/api/purchasing/pos/' + (po.id || po.po?.id)))
}

test('deliveries weigh by what is on hand; a credited return leaves what wasn\'t credited on the rest; a transfer in at the sender\'s average', async () => {
  await deliver(soho, 1)                                   // 1 kg at £10
  await ok(owner.patch('/api/inventory/quotes/' + quote.id, { price: 20 }))
  const second = await deliver(soho, 1)                    // 1 kg at £20
  close(await costAt(soho, 'average'), 1.5, '100 g at the average of £10 and £20 a kg')
  close(await costAt(soho, 'last'), 2, 'the last paid')
  // One block of the second delivery goes back; the supplier credits £10 of the £20 paid.
  const line = second.lines.find(l => l.item_id === cheese.id)
  const ret = await ok(owner.post(`/api/purchasing/pos/${second.id}/returns`, { lines: [{ po_line_id: line.id, qty: 1, reason: 'damaged' }] }))
  close(await costAt(soho, 'average'), 1, 'while the credit is expected the dearer block goes out at the £20 paid: the £10 one is left')
  await ok(owner.post(`/api/purchasing/returns/${ret.id}/mark-sent`, { via: 'driver' }))
  await ok(owner.post(`/api/purchasing/returns/${ret.id}/credit`, { credit_note_number: 'CN-1', credit_amount: 10 }))
  // £30 for 2 kg, £10 back for 1 kg: the kilo left cost £20.
  close(await costAt(soho, 'average'), 2, 'what wasn\'t credited stays on the rest')
  // Half a kilo to Leeds, which never bought cheese: at Soho's average, and its last paid.
  const t = await ok(owner.post(`/api/stock/venues/${soho}/transfers`, { to_venue_id: leeds, item_id: cheese.id, qty: 500, unit: 'g' }))
  await ok(owner.post(`/api/stock/transfers/${t.id}/receive`, { lines: [{ line_id: t.lines[0].id, qty: 500, unit: 'g' }] }))
  close(await costAt(leeds, 'average'), 2, 'Leeds\'s average from the transfer in')
  close(await costAt(leeds, 'last'), 2, 'Leeds\'s last paid came by transfer')
  close(await costAt(soho, 'average'), 2, 'sending leaves Soho\'s average')
  // The page's columns on Standard show the same ledger figures (review: one reading on every basis).
  const page = await ok(owner.get(`/api/recipes/${recipe.id}?venue_id=${leeds}`))
  close(page.bases.average.per_unit, 2, 'Average paid beside Standard')
  close(page.bases.last.per_unit, 2, 'Last paid beside Standard')
  // The transfer in at Leeds: 500 g at £0.02 a gram.
  const moves = await ok(owner.get(`/api/stock/venues/${leeds}/items/${cheese.id}/moves`))
  close(moves.moves.find(m => m.kind === 'transfer_in').value, 10, 'the transfer in\'s value')
})

test('Menu margins and scenarios at a basis; a meal deal\'s typical cost', async () => {
  const std = await ok(owner.get(`/api/menu-margins?menu_id=${menu.id}&venue_id=${soho}`))
  const avg = await ok(owner.get(`/api/menu-margins?menu_id=${menu.id}&venue_id=${soho}&basis=average`))
  assert.equal(std.basis, 'standard')
  assert.equal(avg.basis, 'average')
  close(std.rows.find(r => r.dish_id === dish).cost, 2, 'standard: today\'s £20 a kg')
  close(avg.rows.find(r => r.dish_id === dish).cost, 2, 'average paid at Soho')
  const d = std.rows.find(r => r.dish_id === deal)
  close(d.typical_cost, 2, 'the deal\'s typical picks: the toast')
  assert.deepEqual(d.typical_picks, ['Cheese toast'])
  assert.equal((await owner.get(`/api/menu-margins?menu_id=${menu.id}&basis=cheapest`)).status, 400)
  const preview = await ok(owner.post('/api/cost-scenarios/preview?basis=last', { name: 'Up', menu_id: menu.id, venue_id: soho, revenue_stream_id: null, order_type_id: null, mix_days: 28, changes: [] }))
  assert.equal(preview.basis, 'last')
})
