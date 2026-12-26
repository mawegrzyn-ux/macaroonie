// Faster reads for a big group (inventory.speed-at-scale): sales added up between an item's other
// moves (loadStockMoves()'s fold) must come to what they come to day by day, to the last gram and
// penny, at every moment anything else happened; and costs read for the standard price alone
// (loadCosting()'s only) must be the same figures and refuse any other basis.
import test from 'node:test'
import assert from 'node:assert/strict'

const { closeApp } = await import('./support/app.mjs')
const { resetAndSeed } = await import('./support/seed.mjs')
const { withTenant } = await import('../src/config/db.js')
const { runAs } = await import('../src/config/venueLimit.js')
const { loadStockMoves, costLookup } = await import('../src/services/stockSvc.js')
const { weekFigures } = await import('../src/services/stockFoodCostSvc.js')
const { STOCK_WORKS } = await import('../src/reports/work/stock.js')
const { loadCosting } = await import('../src/services/costingSvc.js')
const { itemCost } = await import('../../shared/costing.js')
const { stockOnHand, paidLedgers } = await import('../../shared/stock.js')

let T, venue, items, start
const DAYS = 90
const at = (day, h, m = 0, ms = 0) => new Date(start + day * 864e5 + h * 36e5 + m * 6e4 + ms)
// Two items' sales of one day, one merged into the other, share a moment: either may come first.
const told = list => [...list].sort((a, b) => a.at - b.at || (a.kind === 'usage' && b.kind === 'usage' ? a.qty_base - b.qty_base : 0))
// The same numbers every run.
let seed = 7
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 }
const qty = most => Math.round(rnd() * most * 1e4) / 1e4

test.before(async () => {
  const ids = await resetAndSeed()
  T = ids.a
  start = Date.parse(new Date(Date.now() - (DAYS + 5) * 864e5).toISOString().slice(0, 10))
  await withTenant(T, async tx => {
    [{ id: venue }] = await tx`INSERT INTO venues (tenant_id, name, slug) VALUES (${T}, 'Fold', 'fold-v') RETURNING id`
    const [{ id: sup }] = await tx`INSERT INTO suppliers (tenant_id, name) VALUES (${T}, 'Fold Co') RETURNING id`
    // 0 counted and bought, 1 never counted, 2 merged into 0 half way, 3 only ever sold.
    items = (await tx`INSERT INTO inv_items (tenant_id, name, base_unit) SELECT ${T}, 'Fold ' || n, 'g' FROM generate_series(0, 3) n RETURNING id, name`)
      .sort((a, b) => (a.name < b.name ? -1 : 1)).map(i => i.id)
    await tx`INSERT INTO inv_quotes (tenant_id, item_id, supplier_id, pack_name, pack_count, pack_qty, pack_unit, pack_base_qty, price)
      SELECT ${T}, unnest(${items.slice(0, 2)}::uuid[]), ${sup}, 'Case', 1, 1, 'kg', 1000, 7.35`
    const add = {
      count: async (when, i, q) => {
        const [c] = await tx`INSERT INTO stock_counts (tenant_id, venue_id, counted_at, created_at, kind, status, counted_by) VALUES (${T}, ${venue}, ${when}, ${when}, 'key', 'approved', 'x') RETURNING id`
        await tx`INSERT INTO stock_count_lines (tenant_id, count_id, item_id, qty_base, updated_at) VALUES (${T}, ${c.id}, ${i}, ${q}, ${when})`
      },
      delivery: async (when, i, packs, price) => {
        const [n] = await tx`SELECT COALESCE(max(number), 0)::int + 1 AS n FROM purchase_orders WHERE tenant_id = ${T}`
        const [po] = await tx`INSERT INTO purchase_orders (tenant_id, number, venue_id, supplier_id, status, delivery_date, received_at, received_by) VALUES (${T}, ${n.n}, ${venue}, ${sup}, 'received', ${when}::date, ${when}, 'x') RETURNING id`
        await tx`INSERT INTO purchase_order_lines (tenant_id, po_id, item_id, item_name, base_unit, pack_label, pack_base_qty, price, vat_rate, qty, received_qty, receive_status)
          VALUES (${T}, ${po.id}, ${i}, 'x', 'g', 'Case', 1000, ${price}, 0, ${packs}, ${packs}, 'ok')`
      },
    }
    for (const [n, i] of items.entries()) {
      for (let d = 0; d < DAYS; d++) {
        if (n === 2 && d % 3) continue
        const q = (qty(400) || 1) * (d % 17 === 16 ? -1 : 1)           // a day of refunds puts some back
        // Every ninth day was counted part way through: what sold before the count, sometimes all of it.
        const split = d % 9 === 4 ? { q: d % 2 ? q : Math.round(q * 0.3 * 1e4) / 1e4, at: at(d, 15) } : null
        await tx`INSERT INTO stock_usage_days (tenant_id, venue_id, day, item_id, qty_base, at, before_qty, before_at)
          VALUES (${T}, ${venue}, ${at(d, 0).toISOString().slice(0, 10)}, ${i}, ${q}, ${at(d, 22, d % 5)}, ${split?.q ?? null}, ${split?.at ?? null})`
        if (n === 3) continue
        if (n !== 1 && d % 9 === 4) await add.count(at(d, 15, 0, d % 2), i, qty(9000))        // at the split's own moment, and a millisecond after it
        if (n !== 1 && d % 21 === 7) await add.count(at(d, 22, d % 5), i, qty(9000))          // at the very moment of a day's last sale
        if (d % 6 === n) await add.delivery(at(d, d % 12 === n ? 9 : 22, d % 12 === n ? 0 : d % 5), i, 1 + Math.floor(rnd() * 4), 5 + qty(9))
        if (d % 13 === n) await tx`INSERT INTO stock_adjustments (tenant_id, venue_id, item_id, qty, unit, qty_base, reason, adjusted_at) VALUES (${T}, ${venue}, ${i}, ${-3.3333}, 'g', ${-3.3333}, 'Dropped', ${at(d, 12, 0, 400)})`
      }
    }
    await tx`UPDATE inv_items SET merged_into = ${items[0]}, merged_at = ${at(DAYS / 2, 11)}, merged_by = 'x', is_active = false WHERE id = ${items[2]}`
  })
})
test.after(async () => { await closeApp() })

test('sales added up between the other moves come to what they come to day by day', () => withTenant(T, async tx => {
  const cases = [
    ['everything', {}], ['up to a moment', { to: at(40, 15) }], ['up to a day\'s last sale', { to: at(28, 22, 3) }],
    ['the kept item', { itemIds: [items[0]] }], ['the merged one', { itemIds: [items[2]] }], ['never counted', { itemIds: [items[1]] }], ['only ever sold', { itemIds: [items[3]] }],
  ]
  let held = 0
  for (const [what, cut] of cases) {
    const slow = await loadStockMoves(tx, T, { venueIds: [venue], ...cut })
    for (const fold of [true, at(30, 0), at(31, 15), at(31, 22, 1), at(-3, 0), at(DAYS + 2, 0)]) {
      const fast = await loadStockMoves(tx, T, { venueIds: [venue], ...cut, fold })
      const from = fold === true ? null : fold
      const name = `${what}, folded ${from ? 'to ' + from.toISOString() : 'all'}`
      const [a, b] = [paidLedgers(fast), paidLedgers(slow)]
      for (const i of items) {
        const of = list => list.filter(m => m.item_id === i)
        // Every moment something else happened, and with a cut every one after it.
        const moments = [...new Set(of(slow).filter(m => m.kind !== 'usage' || (from && m.at > from)).map(m => new Date(m.at).getTime()))].map(t => new Date(t))
        for (const t of [...moments, from, null]) {
          assert.deepEqual(stockOnHand({ moves: of(fast), at: t }), stockOnHand({ moves: of(slow), at: t }), `${name}: on hand at ${t?.toISOString()}`)
          for (const before of [false, true]) assert.deepEqual(a(venue, i).at(t, { before }), b(venue, i).at(t, { before }), `${name}: paid at ${t?.toISOString()}`)
          held++
        }
        if (from) assert.deepEqual(told(of(fast).filter(m => m.at > from)), told(of(slow).filter(m => m.at > from)), `${name}: every move after it, as it is`)
      }
      if (fold === true && what === 'everything') assert.ok(fast.length < slow.length * 0.75, `fewer moves: ${fast.length} of ${slow.length}`)
    }
  }
  assert.ok(held > 1000, `moments compared: ${held}`)
}))

test('a ledger already read gives the costs a read of its own does', () => withTenant(T, async tx => {
  const moves = await loadStockMoves(tx, T, { venueIds: [venue], fold: true })
  const [shared, own] = [await costLookup(tx, T, [venue], items, null, { moves, how: true }), await costLookup(tx, T, [venue], items, null, { how: true })]
  for (const i of items) for (let d = 0; d < DAYS; d += 4) assert.deepEqual(shared(venue, i, at(d, 23)), own(venue, i, at(d, 23)))
  assert.ok(own(venue, items[0], null).per_base > 0)
}))

// Migration 426: the rows a table knows the venue of by its parent, seen through the parent's own rule.
test('someone limited to the venue reads the same ledger, someone limited to another reads none of it', async () => {
  const read = limit => runAs(limit, () => withTenant(T, tx => loadStockMoves(tx, T, { venueIds: [venue], costs: true, fold: at(30, 0) })))
  const all = await read(null)
  assert.ok(all.some(m => m.kind === 'delivery') && all.some(m => m.kind === 'count'))
  assert.deepEqual(await read([venue]), all)
  const [{ id: other }] = await withTenant(T, tx => tx`INSERT INTO venues (tenant_id, name, slug) VALUES (${T}, 'Not theirs', 'fold-o') RETURNING id`)
  assert.deepEqual(await read([other]), [])
  const lines = limit => runAs(limit, () => withTenant(T, async tx => [(await tx`SELECT count(*)::int AS n FROM purchase_order_lines`)[0].n, (await tx`SELECT count(*)::int AS n FROM stock_count_lines`)[0].n]))
  assert.ok((await lines([venue])).every(n => n > 0))
  assert.deepEqual(await lines([other]), [0, 0])
  // Nor written: a line on a delivery of a venue that isn't theirs is refused.
  const [po] = await withTenant(T, tx => tx`SELECT id FROM purchase_orders WHERE venue_id = ${venue} LIMIT 1`)
  await assert.rejects(runAs([other], () => withTenant(T, tx => tx`
    INSERT INTO purchase_order_lines (tenant_id, po_id, item_id, item_name, base_unit, pack_label, pack_base_qty, price, vat_rate, qty)
    VALUES (${T}, ${po.id}, ${items[0]}, 'x', 'g', 'Case', 1000, 1, 0, 1)`)), /row-level security/)
})

// Both found by the step's review: sales folded over a moment, or out of a day, somebody asks about.
test('a count waiting for approval is held against the sales up to its own moment', () => withTenant(T, async tx => {
  const i = items[1]                            // (a merged item's sales are read day by day anyway)
  const when = at(73, 23)                       // between two days' sales: no move of the item's is at it, nor for days after
  let c
  for (const [t, status] of [[at(60, 23), 'approved'], [when, 'submitted'], [at(80, 23), 'approved']]) {
    const [made] = await tx`INSERT INTO stock_counts (tenant_id, venue_id, counted_at, created_at, kind, status, counted_by) VALUES (${T}, ${venue}, ${t}, ${t}, 'key', ${status}, 'x') RETURNING id`
    await tx`INSERT INTO stock_count_lines (tenant_id, count_id, item_id, qty_base, updated_at) VALUES (${T}, ${made.id}, ${i}, 1234.5, ${t})`
    if (status === 'submitted') c = made
  }
  const rows = await STOCK_WORKS.stock_count_lines.fill(tx, { tenantId: T, venueIds: [venue], ranges: null })
  const slow = await loadStockMoves(tx, T, { venueIds: [venue], itemIds: [i] })
  for (const r of rows.filter(r => r.item_id === i)) {
    const own = slow.filter(m => !(m.kind === 'count' && m.source.id === r.count_id))
    assert.equal(r.expected, stockOnHand({ moves: own, at: r.counted_at }).on_hand, `${r.status} count at ${new Date(r.counted_at).toISOString()}`)
  }
  assert.ok(rows.some(r => r.count_id === c.id) && rows.some(r => r.status === 'approved' && r.counted_at > when), 'an approved one after it')
}))

test('a week holds its own days\' sales when one of them was placed before the week began', () => withTenant(T, async tx => {
  // The Monday some weeks in; its sales are of drinks, the part before a count at Sunday 20:00; everything before was food.
  const monday = new Date(at(60, 0)); while (monday.getUTCDay() !== 1) monday.setUTCDate(monday.getUTCDate() + 1)
  const d = n => new Date(monday.getTime() + n * 864e5).toISOString().slice(0, 10)
  const [i] = await tx`INSERT INTO inv_items (tenant_id, name, base_unit) VALUES (${T}, 'Fold lime', 'g') RETURNING id`
  const [{ id: v }] = await tx`INSERT INTO venues (tenant_id, name, slug) VALUES (${T}, 'Fold week', 'fold-w') RETURNING id`
  const sun = h => new Date(monday.getTime() - 864e5 + h * 36e5)
  for (let n = -20; n < 0; n++) await tx`INSERT INTO stock_usage_days (tenant_id, venue_id, day, item_id, qty_base, at, kinds, cost_per_base) VALUES (${T}, ${v}, ${d(n)}, ${i.id}, 100, ${new Date(monday.getTime() + n * 864e5 + 72e6 - 36e5)}, ${tx.json({ food: 100 })}, 0.01)`
  await tx`INSERT INTO stock_usage_days (tenant_id, venue_id, day, item_id, qty_base, at, before_qty, before_at, kinds, cost_per_base) VALUES (${T}, ${v}, ${d(0)}, ${i.id}, 2000, ${sun(20)}, NULL, NULL, ${tx.json({ drink: 2000 })}, 0.01)`
  for (const [when, q] of [[sun(-120), 9000], [sun(22), 5000], [new Date(monday.getTime() + 7 * 864e5 + 36e5), 3000]]) {
    const [c] = await tx`INSERT INTO stock_counts (tenant_id, venue_id, counted_at, created_at, kind, status, counted_by) VALUES (${T}, ${v}, ${when}, ${when}, 'full', 'approved', 'x') RETURNING id`
    await tx`INSERT INTO stock_count_lines (tenant_id, count_id, item_id, qty_base, updated_at) VALUES (${T}, ${c.id}, ${i.id}, ${q}, ${when})`
  }
  const [sup] = await tx`SELECT id FROM suppliers WHERE tenant_id = ${T} LIMIT 1`
  await tx`INSERT INTO inv_quotes (tenant_id, item_id, supplier_id, pack_name, pack_count, pack_qty, pack_unit, pack_base_qty, price) VALUES (${T}, ${i.id}, ${sup.id}, 'Case', 1, 1, 'kg', 1000, 10)`
  for (const [type, drink] of [['food', false], ['food', true]]) await tx`
    INSERT INTO dish_cost_days (tenant_id, venue_id, day, channel, dish_id, name, qty, sales_pence, net_pence, cost, uncosted_qty, item_type, drink)
    VALUES (${T}, ${v}, ${d(0)}, 'till', gen_random_uuid(), 'x', 10, 12000, 10000, 20, 0, ${type}, ${drink})`
  const w = await weekFigures(tx, T, v, d(0), { now: new Date(monday.getTime() + 9 * 864e5) })
  // The 2 kg the counts found missing is the drinks': none of it is food.
  assert.ok(w.drink.estimate.value > w.drink.theoretical.theoretical_value + 1, JSON.stringify(w.drink))
  assert.equal(w.estimate, null, 'nothing was found missing of the food')
}))

test('costs read for the standard price alone are the same, and refuse to say what was paid', () => withTenant(T, async tx => {
  const [all, only] = [await loadCosting(tx, T, venue, { itemIds: items }), await loadCosting(tx, T, venue, { itemIds: items, only: true })]
  for (const i of items) assert.deepEqual(itemCost(only.items.get(i), venue, only, 'standard'), itemCost(all.items.get(i), venue, all, 'standard'))
  assert.ok(itemCost(only.items.get(items[0]), venue, only, 'standard').per_base > 0)
  assert.ok(itemCost(all.items.get(items[0]), venue, all, 'average').per_base > 0, 'the whole read has it')
  for (const basis of ['last', 'average']) assert.throws(() => itemCost(only.items.get(items[0]), venue, only, basis), /standard price only/)
  // Asked for a paid basis, it reads what was paid whatever `only` says.
  const paid = await loadCosting(tx, T, venue, { basis: 'average', itemIds: items, only: true })
  assert.deepEqual(itemCost(paid.items.get(items[0]), venue, paid, 'average'), itemCost(all.items.get(items[0]), venue, all, 'average'))
}))
