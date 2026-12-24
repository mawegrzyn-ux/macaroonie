// Inventory wave 8, first part (migration 407, 23 Dec 2026): ordering from
// suppliers. Checked here:
//   - the suggested order works from the sales forecast's figures for the days
//     ahead (salesOutlookFor(): a fresh run kept, never made by reading), says
//     shares and never pounds, and adds waste and transfers out;
//   - what is on its way counts when it comes in time, transfers in too, for
//     Suggest and for up to par, and the day suggested for is where placing starts;
//   - every suggestion is kept, and the report judges it by what was placed and
//     received as the purchase orders stand: a minimum, a changed quantity, a
//     split, a cancelled order, lines added to an order already open;
//   - a supplier's closed days and bank holidays stop or skip a delivery day,
//     and who agreed one is kept on the order (placing, moving, splitting);
//   - another group's suppliers are refused.
// Dates are relative to the venue's stock day (from 04:00); no supplier here has a cutoff.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { addDays, nowAt } from '../../shared/procurement.js'
import { historyDays } from '../../shared/forecast.js'
import { mondayOf } from '../../shared/reports/period.js'

let ids, owner, bOwner, V, W, brakes, chicken, rice, today
const near = (a, b, msg) => assert.ok(a != null && Math.abs(a - b) < 0.01, (msg || '') + ': ' + a + ' is not ' + b)
const line = (s, it) => s.lines.find(l => l.item_id === it.id)
const suggested = (q = '') => ok(owner.get(`/api/stock/venues/${V}/suggested-order?supplier_id=${brakes.id}${q}`))
const order = async (it, qty) => {
  const o = await ok(owner.post('/api/purchasing/orders', { venue_id: V }))
  await ok(owner.put(`/api/purchasing/orders/${o.id}/lines`, { lines: [{ item_id: it.id, qty, quote_id: it.quote.id }] }))
  return o
}
const submit = (o, body) => owner.post(`/api/purchasing/orders/${o.id}/submit`, { suppliers: { [brakes.id]: body } })
async function item(name, extra = {}) {
  const i = await ok(owner.post('/api/inventory/items', { name, base_unit: 'g' }))
  const q = (await ok(owner.post(`/api/inventory/items/${i.id}/quotes`, { supplier_id: brakes.id, pack_name: 'Case', pack_count: 1, pack_qty: 5, pack_unit: 'kg', price: 10, ...extra }))).quotes[0]
  return { ...i, quote: q }
}
const check = { packaging_ok: true, damage_ok: true, quality_ok: true, accepted: true }

/** The report's row for each suggestion of an order, latest first. */
async function report(orderId) {
  const keys = ['suggested_qty', 'ordered_qty', 'received_qty', 'as_suggested', 'latest', 'order_status']
  const r = await ok(owner.post('/api/reports/preview', { fresh: true, spec: {
    kind: 'list', subject: 'stock.suggestions', rows: ['item_name', ...keys], sort: [{ by: 'suggested_at', dir: 'desc' }],
    params: [{ key: 'period', type: 'period', default: { from: addDays(today, -60), to: addDays(today, 30) } }],
    filters: [{ field: 'date', op: 'in_period', param: 'period' }],
  } }))
  const cols = r.columns.map(c => c.key)
  const rows = r.rows.map(row => Object.fromEntries(cols.map((k, i) => [k, Array.isArray(row) ? row[i] : row.cells ? row.cells[i] : row[k]])))
  const mine = await sql`SELECT i.name FROM supply_order_suggestions s JOIN inv_items i ON i.id = s.item_id WHERE s.order_id = ${orderId}`
  return rows.filter(x => mine.some(m => m.name === x.item_name))
}
const yes = v => [true, 'Yes', 'yes'].includes(v)

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  bOwner = as(B.owner, ids.b)
  V = (await ok(owner.post('/api/venues', { name: 'Wave Eight', slug: 'wave-eight', timezone: 'Europe/London', currency: 'GBP' }))).id
  W = (await ok(owner.post('/api/venues', { name: 'Wave Other', slug: 'wave-other', timezone: 'Europe/London', currency: 'GBP' }))).id
  brakes = await ok(owner.post('/api/suppliers', { name: 'Brakes', send_method: 'print', lead_days: 1, delivery_days: [] }))
  chicken = await item('Chicken')
  rice = await item('Rice', { min_qty: 4 })
  today = (await ok(owner.get(`/api/stock/venues/${V}/usage`))).today
  // Every day of the last four weeks: £1,000 on the till, 10 kg of chicken used on it.
  for (const d of historyDays(today)) {
    const [day] = await sql`INSERT INTO pos_days (tenant_id, venue_id, business_date, opened_at, closed_at) VALUES (${ids.a}, ${V}, ${d}, ${d + 'T09:00:00Z'}, ${d + 'T21:00:00Z'}) RETURNING id`
    const id = 'c-' + randomUUID()
    await sql`INSERT INTO pos_checks (id, tenant_id, venue_id, day_id, mode, status, opened_at, closed_at, subtotal, total, state, last_seq)
              VALUES (${id}, ${ids.a}, ${V}, ${day.id}, 'counter', 'closed', ${d + 'T12:00:00Z'}, ${d + 'T12:00:00Z'}, 100000, 100000, ${sql.json({ lines: [] })}, 1)`
    await sql`INSERT INTO pos_check_lines (id, tenant_id, venue_id, check_id, day_id, name, qty, gross, net, vat, status)
              VALUES (${'l-' + randomUUID()}, ${ids.a}, ${V}, ${id}, ${day.id}, 'Dish', 1, 100000, 100000, 0, 'sent')`
    await sql`INSERT INTO stock_usage_marks (tenant_id, venue_id, day, fingerprint, lines) VALUES (${ids.a}, ${V}, ${d}::date, '{}', 1)`
    await sql`INSERT INTO stock_usage_days (tenant_id, venue_id, day, item_id, qty_base, channels, at)
              VALUES (${ids.a}, ${V}, ${d}::date, ${chicken.id}, 10000, ${sql.json({ till: 10000 })}, ${d + 'T12:00:00Z'})`
  }
})
after(closeApp)

test('the days ahead follow the sales forecast: its figure moves the use, in shares and never in pounds; reading makes no run', async () => {
  const s0 = await suggested()
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM sales_forecast_proposals WHERE venue_id = ${V}`
  assert.equal(n, 0, 'worked out for the suggestion, not kept as a run')
  assert.ok(s0.outlook.every(o => o.words), 'four weeks of sales are enough for a figure: ' + JSON.stringify(s0.outlook))
  assert.equal(line(s0, chicken).days[1].from, 'sales')
  near(line(s0, chicken).days[1].qty, 10000, 'the same every day: the usual')
  // This morning's run has tomorrow half up again (a holiday and bookings).
  const day = s0.window.days[1]
  const weeks = [...new Set(s0.window.days.map(mondayOf))]
  const runDay = figure => ({ figure, channels: { till: figure }, quality: 'full', closed: false, holiday: null, steps: [{ key: 'base', pence: 100000 }] })
  for (const w of weeks) {
    const days = Object.fromEntries(Array.from({ length: 7 }, (_, i) => addDays(w, i)).map(d => [d, d === day
      ? { ...runDay(150000), holiday: { key: 'x', name: 'Boxing Day', kind: 'bank' }, steps: [{ key: 'base', pence: 120000 }, { key: 'bookings', pence: 30000 }] }
      : runDay(100000)]))
    await sql`INSERT INTO sales_forecast_proposals (tenant_id, venue_id, week_start, made_at, quality, inputs, days)
              VALUES (${ids.a}, ${V}, ${w}::date, now(), 'full', '{}', ${sql.json(days)})`
  }
  const s = await suggested()
  const row = line(s, chicken).days.find(d => d.day === day)
  near(row.qty, 15000, 'half as much again')
  assert.equal(row.sales_pct, 50)
  assert.match(s.outlook.find(o => o.day === day).words, /^sales forecast 50% above recent \w+days \(Boxing Day, bookings\)$/)
  assert.ok(line(s, chicken).words.some(w => w.includes('50% above')))
  assert.doesNotMatch(JSON.stringify(s), /150000|100000|£/, 'no takings in a suggestion')
  // A day-old run is stale: worked out again.
  await sql`UPDATE sales_forecast_proposals SET made_at = now() - interval '40 hours' WHERE venue_id = ${V}`
  near(line(await suggested(), chicken).days.find(d => d.day === day).qty, 10000, 'the old run is left alone')
  await sql`DELETE FROM sales_forecast_proposals WHERE venue_id = ${V}`
})

test('a day the venue is closed uses nothing, and closed weeks behind don\'t pull the usual down', async () => {
  const s0 = await suggested()
  const day = s0.window.days[1]
  for (let dow = 0; dow < 7; dow++) await ok(owner.put(`/api/venues/${V}/schedule/template/${dow}`, { is_open: true }))
  const ex = await ok(owner.post(`/api/venues/${V}/schedule/exceptions`, { name: 'Shut', date_from: day, date_to: day, is_closed: true }))
  const shut = await suggested()
  assert.deepEqual([shut.outlook[1].closed, line(shut, chicken).days[1].qty], [true, 0])
  await ok(owner.delete(`/api/venues/${V}/schedule/exceptions/${ex.id}`))
  // The weekday switched off in the booking schedule, but it sold every week: takeaway goes on, so it is used.
  const dow = new Date(day + 'T00:00:00Z').getUTCDay()
  await ok(owner.put(`/api/venues/${V}/schedule/template/${dow}`, { is_open: false }))
  near(line(await suggested(), chicken).days[1].qty, 10000, 'no bookings that day is not closed')
  await ok(owner.put(`/api/venues/${V}/schedule/template/${dow}`, { is_open: true }))
  // Shut for the second week back: nothing sold and nothing used, marked all the same.
  const gone = historyDays(today).slice(14, 21)
  await sql`DELETE FROM pos_check_lines WHERE venue_id = ${V} AND day_id IN (SELECT id FROM pos_days WHERE venue_id = ${V} AND business_date = ANY(${gone}::date[]))`
  await sql`DELETE FROM pos_checks WHERE venue_id = ${V} AND day_id IN (SELECT id FROM pos_days WHERE venue_id = ${V} AND business_date = ANY(${gone}::date[]))`
  await sql`DELETE FROM stock_usage_days WHERE venue_id = ${V} AND day = ANY(${gone}::date[])`
  near(line(await suggested(), chicken).days[1].usual, 10000, 'the week it was shut is no week')
})

test('waste and transfers out are added, a cancelled transfer isn\'t', async () => {
  const days = historyDays(today)
  for (const [k, d] of [[1, days[26]], [2, days[17]], [3, days[10]], [4, days[3]]]) {
    await sql`INSERT INTO stock_transfers (tenant_id, number, from_venue_id, to_venue_id, status, sent_at) VALUES (${ids.a}, ${900 + k}, ${V}, ${W}, 'sent', ${d + 'T12:00:00Z'})`
    const [t] = await sql`SELECT id FROM stock_transfers WHERE tenant_id = ${ids.a} AND number = ${900 + k}`
    await sql`INSERT INTO stock_transfer_lines (tenant_id, transfer_id, item_id, qty, unit, qty_base) VALUES (${ids.a}, ${t.id}, ${chicken.id}, 7, 'kg', 7000)`
  }
  const s = await suggested()
  // 7 kg a week over seven open days in the weeks it was open: 1 kg a day.
  near(line(s, chicken).other_base, 1000 * s.window.days.length, 'a kilo a day')
  await sql`UPDATE stock_transfers SET status = 'cancelled', cancelled_at = sent_at + interval '1 hour' WHERE tenant_id = ${ids.a} AND number > 900`
  assert.equal(line(await suggested(), chicken).other_base, 0, 'they came back: no use')
  await sql`DELETE FROM stock_transfers WHERE tenant_id = ${ids.a} AND number > 900`
})

test('on its way in time: transfers in and orders before the delivery after, for Suggest and up to par', async () => {
  const [t] = await sql`INSERT INTO stock_transfers (tenant_id, number, from_venue_id, to_venue_id, status) VALUES (${ids.a}, 950, ${W}, ${V}, 'sent') RETURNING id`
  const [tl] = await sql`INSERT INTO stock_transfer_lines (tenant_id, transfer_id, item_id, qty, unit, qty_base) VALUES (${ids.a}, ${t.id}, ${chicken.id}, 8, 'kg', 8000) RETURNING id`
  const [rc] = await sql`INSERT INTO stock_transfer_receipts (tenant_id, transfer_id) VALUES (${ids.a}, ${t.id}) RETURNING id`
  await sql`INSERT INTO stock_transfer_receipt_lines (tenant_id, receipt_id, line_id, qty, unit, qty_base) VALUES (${ids.a}, ${rc.id}, ${tl.id}, 2, 'kg', 2000)`
  const far = addDays(today, 20)
  await ok(submit(await order(chicken, 3), { delivery_date: far }))
  const s = await suggested()
  assert.equal(line(s, chicken).on_order, 6000, 'the 6 kg still on the road; 15 kg in three weeks isn\'t in time')
  assert.ok(line(s, chicken).words.some(w => w === 'Another 15 kg is on order for later: not counted.'))
  // The order form's up to par reads the same.
  const form = await ok(owner.get(`/api/purchasing/orders/${(await order(chicken, 1)).id}`))
  const st = form.items.find(i => i.item_id === chicken.id).stock
  assert.deepEqual([st.on_order, st.on_order_later], [6000, 15000])
  // Suggested for a day after it, it counts; and the form starts placing on the day suggested for.
  const later = addDays(far, 1)
  const o = await order(chicken, 1)
  const r = await ok(owner.post(`/api/purchasing/orders/${o.id}/suggest`, { supplier_id: brakes.id, delivery_date: later }))
  assert.equal(line(r, chicken).on_order, 21000)
  const after = await ok(owner.get(`/api/purchasing/orders/${o.id}`))
  assert.deepEqual(after.suggested_for, { [brakes.id]: later })
  assert.equal(after.items.find(i => i.item_id === chicken.id).stock.on_order, 21000)
  // Sent for approval since for another day: that day is the order's, until someone suggests again.
  const sent = await ok(owner.post(`/api/purchasing/orders/${o.id}/request`, { suppliers: { [brakes.id]: { delivery_date: addDays(today, 3) } } }))
  assert.deepEqual([sent.suggested_for, sent.items.find(i => i.item_id === chicken.id).stock.on_order], [{}, 6000])
  // Placed with no day given (as Pepper does): the day it was suggested for.
  const p = await order(chicken, 1)
  await ok(owner.post(`/api/purchasing/orders/${p.id}/suggest`, { supplier_id: brakes.id, delivery_date: addDays(today, 9) }))
  assert.equal((await ok(submit(p, {}))).purchase_orders[0].delivery_date, addDays(today, 9))
  await sql`UPDATE purchase_orders SET status = 'cancelled' WHERE venue_id = ${V}`
  await sql`DELETE FROM stock_transfers WHERE id = ${t.id}`
  await sql`DELETE FROM supply_orders WHERE venue_id = ${V}`
})

test('every suggestion is kept, and judged by what was placed and received as the orders stand', async () => {
  const o = await order(chicken, 1)
  const first = line(await ok(owner.post(`/api/purchasing/orders/${o.id}/suggest`, { supplier_id: brakes.id })), chicken)
  const again = await ok(owner.post(`/api/purchasing/orders/${o.id}/suggest`, { supplier_id: brakes.id, delivery_date: addDays(today, 6) }))
  const second = line(again, chicken)
  assert.ok(second.qty > first.qty, 'more days, more chicken')
  await ok(owner.put(`/api/purchasing/orders/${o.id}/lines`, { lines: [{ item_id: chicken.id, qty: second.qty, quote_id: chicken.quote.id }] }))
  let rows = await report(o.id)
  assert.equal(rows.length, 2, 'both are there')
  assert.deepEqual(rows.map(r => yes(r.latest)), [true, false])
  assert.equal(rows[0].ordered_qty ?? null, null, 'nothing placed yet')
  const placed = await ok(submit(o, { delivery_date: addDays(today, 6) }))
  const po = placed.purchase_orders[0]
  rows = await report(o.id)
  near(Number(rows[0].ordered_qty), second.suggested_base, 'placed as suggested')
  assert.equal(yes(rows[0].as_suggested), true)
  assert.equal(yes(rows[1].as_suggested), false, 'the first one wasn\'t')
  assert.equal(rows[0].received_qty ?? null, null, 'still to come')
  // Changed on the purchase order, then split in two: the placed figure follows.
  const lines = async id => (await ok(owner.get('/api/purchasing/pos/' + id))).lines
  await ok(owner.put(`/api/purchasing/pos/${po.id}/lines`, { lines: [{ id: (await lines(po.id))[0].id, qty: second.qty + 3 }] }))
  near(Number((await report(o.id))[0].ordered_qty), second.suggested_base + 15000, 'three cases more')
  const split = await ok(owner.post(`/api/purchasing/pos/${po.id}/split`, { lines: [{ id: (await lines(po.id))[0].id, qty: 3 }], delivery_date: addDays(today, 8) }))
  near(Number((await report(o.id))[0].ordered_qty), second.suggested_base + 15000, 'both parts')
  await ok(owner.post(`/api/purchasing/pos/${split.new_po.id}/cancel`))
  assert.equal(yes((await report(o.id))[0].as_suggested), true, 'the cancelled part is out again')
  // One case short.
  await ok(owner.post(`/api/purchasing/pos/${po.id}/receive`, { lines: [{ id: (await lines(po.id))[0].id, received_qty: second.qty - 1 }], check }))
  near(Number((await report(o.id))[0].received_qty), second.suggested_base - 5000, 'a case short')
})

test('lines added to an order already open: each order is judged by its own part, minimums included', async () => {
  await sql`DELETE FROM supply_orders WHERE venue_id = ${V}`
  await sql`DELETE FROM purchase_orders WHERE venue_id = ${V}`
  const day = addDays(today, 5)
  const list = await ok(owner.post('/api/purchasing/lists', { name: 'Dry store', venue_ids: [V], item_ids: [rice.id] }))
  await ok(owner.put(`/api/purchasing/lists/${list.id}/pars`, { pars: [{ item_id: rice.id, venue_id: V, par_base: 5000 }] }))
  const mk = async () => {
    const o = await ok(owner.post('/api/purchasing/orders', { venue_id: V, list_id: list.id }))
    const s = line(await ok(owner.post(`/api/purchasing/orders/${o.id}/suggest`, { supplier_id: brakes.id, delivery_date: day })), rice)
    return { o, s }
  }
  const a = await mk()
  assert.deepEqual([a.s.basis, a.s.qty], ['par', 4], 'a bag is the par, four the minimum')
  // Typed under the minimum: what is placed is the minimum, as suggested.
  await ok(owner.put(`/api/purchasing/orders/${a.o.id}/lines`, { lines: [{ item_id: rice.id, qty: 1, quote_id: rice.quote.id }] }))
  const po = (await ok(submit(a.o, { delivery_date: day }))).purchase_orders[0]
  assert.equal(yes((await report(a.o.id))[0].as_suggested), true, 'judged as placed, not as typed')
  // A second order adds two bags to the same purchase order.
  const b = await ok(owner.post('/api/purchasing/orders', { venue_id: V, list_id: list.id }))
  await ok(owner.post(`/api/purchasing/orders/${b.id}/suggest`, { supplier_id: brakes.id, delivery_date: addDays(day, 3) }))
  await ok(owner.put(`/api/purchasing/orders/${b.id}/lines`, { lines: [{ item_id: rice.id, qty: 5, quote_id: rice.quote.id }] }))
  const r = await ok(submit(b, { delivery_date: day, existing: 'add' }))
  assert.deepEqual(r.added_to, [po.id])
  const [l] = await sql`SELECT qty::float8 AS qty, added_qty::float8 AS added FROM purchase_order_lines WHERE po_id = ${po.id}`
  assert.deepEqual([l.qty, l.added], [9, 5])
  const all = (await report(a.o.id)).map(x => Number(x.ordered_qty)).sort((x, y) => x - y)
  assert.deepEqual(all, [20000, 25000], 'four bags for the first order, five for the second')
  // The shared line split over two days: each order still has its own bags.
  const [pl] = await sql`SELECT id FROM purchase_order_lines WHERE po_id = ${po.id}`
  await sql`UPDATE inv_quotes SET min_qty = NULL WHERE id = ${rice.quote.id}`
  await ok(owner.post(`/api/purchasing/pos/${po.id}/split`, { lines: [{ id: pl.id, qty: 7 }], delivery_date: addDays(day, 2) }))
  assert.deepEqual((await report(a.o.id)).map(x => Number(x.ordered_qty)).sort((x, y) => x - y), [20000, 25000], 'the same after the split')
})

test('a day suggested for is dropped once its deadline has passed; a request split for an agreed day keeps who agreed it', async () => {
  const o = await order(chicken, 4)
  await ok(owner.post(`/api/purchasing/orders/${o.id}/suggest`, { supplier_id: brakes.id, delivery_date: addDays(today, 2) }))
  assert.deepEqual((await ok(owner.get('/api/purchasing/orders/' + o.id))).suggested_for, { [brakes.id]: addDays(today, 2) })
  await ok(owner.patch('/api/suppliers/' + brakes.id, { lead_days: 3 }))
  assert.deepEqual((await ok(owner.get('/api/purchasing/orders/' + o.id))).suggested_for, {}, 'three days\' notice now: too late for it')
  await ok(owner.post(`/api/purchasing/orders/${o.id}/request`, { suppliers: { [brakes.id]: { delivery_date: addDays(today, 5) } } }))
  const split = await ok(owner.post(`/api/purchasing/orders/${o.id}/split`, { lines: [{ item_id: chicken.id, qty: 1 }], suppliers: { [brakes.id]: { delivery_date: addDays(today, 1), agreed: true, agreed_with: 'Jo' } } }))
  const po = (await ok(owner.post(`/api/purchasing/orders/${split.new_order_id}/submit`, {}))).purchase_orders[0]
  const d = await ok(owner.get('/api/purchasing/pos/' + po.id))
  assert.deepEqual([d.delivery_date, d.day_agreed_with, d.day_agreed_by], [addDays(today, 1), 'Jo', A.owner + '@test.local'])
  assert.doesNotMatch(d.day_agreed_for, /today|yesterday|tomorrow/, 'kept words name their days')
  await ok(owner.patch('/api/suppliers/' + brakes.id, { lead_days: 1 }))
  await sql`UPDATE purchase_orders SET status = 'cancelled' WHERE venue_id = ${V}`
})

test('closed days and bank holidays: skipped, refused until agreed, and who agreed kept on the order', async () => {
  const other = await ok(owner.post('/api/suppliers', { name: 'Fresh', send_method: 'print', lead_days: 1, delivery_days: [], no_bank_holidays: true }))
  assert.equal(other.no_bank_holidays, true)
  const shut = { date_from: addDays(today, 1), date_to: addDays(today, 3), note: 'Stocktake' }
  const saved = await ok(owner.put(`/api/suppliers/${brakes.id}/closures`, { closures: [shut] }))
  assert.deepEqual(saved.closures, [shut])
  assert.equal((await owner.put(`/api/suppliers/${brakes.id}/closures`, { closures: [{ date_from: today, date_to: addDays(today, -1) }] })).status, 400)
  assert.equal((await owner.put(`/api/suppliers/${brakes.id}/closures`, { closures: [{ date_from: '2027-02-30', date_to: '2027-03-01' }] })).status, 400)
  assert.equal((await bOwner.put(`/api/suppliers/${brakes.id}/closures`, { closures: [] })).status, 404, 'another group\'s')
  assert.equal((await as(A.viewer, ids.a).put(`/api/suppliers/${brakes.id}/closures`, { closures: [] })).status, 403)
  assert.equal((await suggested()).next_delivery, addDays(today, 4), 'the next delivery is past the closure')

  const o = await order(chicken, 1)
  const no = await submit(o, { delivery_date: addDays(today, 2) })
  assert.deepEqual([no.status, no.json.code, no.json.problem], [422, 'delivery_day', 'closed'])
  const po = (await ok(submit(o, { delivery_date: addDays(today, 2), agreed: true, agreed_with: 'Sam in the office' }))).purchase_orders[0]
  let d = await ok(owner.get('/api/purchasing/pos/' + po.id))
  assert.deepEqual([d.day_agreed_by, d.day_agreed_with], [A.owner + '@test.local', 'Sam in the office'])
  assert.match(d.day_agreed_for, /^Brakes is closed on .+ \(Stocktake\)/)
  // Saved again with another closure beside it: who added the first stays.
  const [c0] = await sql`SELECT created_at FROM supplier_closures WHERE supplier_id = ${brakes.id}`
  await ok(as(A.admin, ids.a).put(`/api/suppliers/${brakes.id}/closures`, { closures: [shut, { date_from: addDays(today, 90), date_to: addDays(today, 91) }] }))
  const cs = await sql`SELECT created_by, created_at FROM supplier_closures WHERE supplier_id = ${brakes.id} ORDER BY date_from`
  assert.deepEqual(cs.map(c => c.created_by), [A.owner + '@test.local', A.admin + '@test.local'])
  assert.equal(+cs[0].created_at, +c0.created_at)
  assert.ok(d.day_agreed_at)
  // Moved to an ordinary day: nothing left to agree. Split for a closed day again: kept on the new one.
  d = await ok(owner.patch('/api/purchasing/pos/' + po.id, { delivery_date: addDays(today, 6) }))
  assert.deepEqual([d.day_agreed_by, d.day_agreed_at, d.day_agreed_for], [null, null, null])
  await ok(owner.put(`/api/purchasing/pos/${po.id}/lines`, { lines: [{ id: d.lines[0].id, qty: 4 }] }))
  const split = await ok(owner.post(`/api/purchasing/pos/${po.id}/split`, { lines: [{ id: d.lines[0].id, qty: 2 }], delivery_date: addDays(today, 3), agreed: true }))
  assert.equal(split.new_po.day_agreed_by, A.owner + '@test.local')
  assert.equal(split.po.day_agreed_by, null)
  await ok(owner.put(`/api/suppliers/${brakes.id}/closures`, { closures: [] }))
  // Delivery days go by the calendar. `today` is the stock's day, which is still yesterday until 04:00.
  assert.equal((await suggested()).next_delivery, addDays(nowAt('Europe/London').date, 1))
})
