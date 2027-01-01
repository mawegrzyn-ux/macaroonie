// Deliveroo and Just Eat orders beyond the cash-up (migration 449): sales by
// channel never twice, stock by the names' rules, Transactions and reports,
// the Online orders page on past days, and a week sent as one report.
// Every figure and name is made up.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp, getApp, sql } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { runner, rowsOf, measures, p as pence } from './support/reports.mjs'
import { withTenant } from '../src/config/db.js'
import { salesByChannel } from '../src/services/channelSalesSvc.js'
import { venueChannels } from '../src/services/salesForecastSvc.js'
import { loadSoldLines, loadSold } from '../src/services/recipeCoverageSvc.js'
import { dayFingerprints, workDays, computeDays, changedLines } from '../src/services/stockUsageSvc.js'
import { statusKind, refundCounts } from '../../shared/deliveryApps.js'

const D1 = '2026-03-02', D2 = '2026-03-03', GAP = '2026-03-04', D4 = '2026-03-05'
let ids, owner, viewer, other, V, key, dish
const D = () => `/api/delivery-apps/venues/${V}`
const inA = fn => withTenant(ids.a, fn)
const o = (n, at, x = {}) => ({ order_number: n, placed_at: at, status: 'Delivered', subtotal: 24, items: [{ name: 'Zqx Coffee', quantity: 2, price: 12, subtotal: 24 }], ...x })
const je = (n, at, x = {}) => o(n, at, { service: 'Collection', payment: 'Card', delivery_fee: 0, service_fee: 2, discounts: -4, total: 22, ...x })
async function send(date, sources, x = {}) {
  const r = await (await getApp()).inject({
    method: 'POST', url: '/webhooks/delivery-apps', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
    payload: JSON.stringify({ report_date: date, generated_at: date + 'T23:30:00Z', sources, ...x }),
  })
  assert.equal(r.statusCode, 200, r.body)
  return r.json()
}
const block = (orders, x = {}) => ({ status: 'ok', orders, refunds: [], ...x })
const till = async rung => { const { link } = await ok(owner.get(D() + '/link')); await ok(owner.put(D() + '/link', { is_on: true, rung_up_on_till: rung, day_starts_at: '04:00', mappings: { income: {}, takings: {}, sc: {}, ...link.mappings } })) }
const sales = (by = 'day') => inA(tx => salesByChannel(tx, ids.a, { venueIds: [V], from: '2026-02-27', to: D4, by }))
const apps = r => r.rows.filter(x => x.channel === 'delivery')
const lines = () => inA(tx => loadSoldLines(tx, ids.a, { venueId: V, from: D1, to: D1 })).then(l => l.filter(x => x.channel === 'delivery'))

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [])
  owner = as(A.owner, ids.a); viewer = as(A.viewer, ids.a); other = as(B.owner, ids.b)
  V = filled.ids.venue
  const [d] = await sql`SELECT id FROM menu_items WHERE id = (SELECT target_item_id FROM gloriafood_map_rules WHERE tenant_id = ${ids.a} AND source = 'gloriafood' LIMIT 1)`
  dish = d.id
  await sql`DELETE FROM delivery_app_orders`; await sql`DELETE FROM delivery_app_refunds`; await sql`DELETE FROM delivery_app_days`; await sql`DELETE FROM delivery_app_pushes`
  await sql`UPDATE forecast_venue_settings SET delivery_from_recon = false`
  key = (await ok(owner.post(D() + '/key', {}))).key
  await till(null)
  await send(D1, {
    deliveroo: block([o('11', D1 + 'T12:10:00Z'), o('12', D2 + 'T01:00:00Z'), o('13', D1 + 'T13:00:00Z', { status: 'Cancelled' })],
      { refunds: [{ order_number: '11', date: D2 + 'T10:00:00Z', status: 'Refunded', partner_refund_value: 5 }] }),
    just_eat: block([je('900001', D1 + 'T19:40:00Z')]),
  })
  await send(D2, { deliveroo: block([]), just_eat: { status: 'signed_out' } })
  await send(D4, { deliveroo: block([]), just_eat: block([]) })
})
after(closeApp)

test('sales by channel: nowhere until somebody answers about the till, then once', async () => {
  assert.deepEqual(apps(await sales()), [])
  assert.ok(!(await inA(tx => venueChannels(tx, ids.a, [V])))[V].includes('delivery'))
  await till(true)
  assert.deepEqual(apps(await sales()), [], 'the till has them')
  await till(false)
  const r = await sales()
  // 24 + 24 on Deliveroo (one of them after midnight), 24 - 4 on Just Eat.
  assert.deepEqual(apps(r).map(x => [x.day, x.orders, x.sales_pence, x.ex_vat_pence]), [[D1, 3, 6800, null]])
  assert.deepEqual(apps(await sales('slot')).map(x => [x.slot, x.sales_pence]).sort((a, b) => a[0] - b[0]), [[2, 2400], [24, 2400], [39, 2000]])
  const f = r.final[V]
  assert.equal(f[D1].delivery, true)
  assert.match(f[D2].delivery, /Just Eat/, 'signed out')
  assert.match(f[GAP].delivery, /have not come in/, 'no report is never a nought')
  assert.equal(f[D4].delivery, true, 'an empty report is')
  assert.equal(f['2026-02-28'].delivery, undefined, 'before the first report there is no such channel')
  assert.ok((await inA(tx => venueChannels(tx, ids.a, [V])))[V].includes('delivery'))
})

test('sales by channel: a venue that counts Delivery apps from Cash-up reads that alone', async () => {
  await sql`INSERT INTO forecast_venue_settings (venue_id, tenant_id, delivery_from_recon) VALUES (${V}, ${ids.a}, true) ON CONFLICT (venue_id) DO UPDATE SET delivery_from_recon = true`
  assert.deepEqual(apps(await sales()), [], 'nothing typed in for these days, and the orders are not added')
  await sql`UPDATE forecast_venue_settings SET delivery_from_recon = false WHERE venue_id = ${V}`
})

test('stock: an unanswered venue, a name not matched, then the dish with its own VAT out', async () => {
  await till(null)
  assert.deepEqual([...new Set((await lines()).map(l => l.mapping))], ['ask'])
  await till(true)
  assert.ok((await lines()).every(l => l.uncounted))
  await till(false)
  // The fixtures' GloriaFood rule for the same name is not this one's.
  const named = await ok(owner.get('/api/gloriafood/mapping?source=delivery_apps&venue_id=' + V))
  assert.deepEqual(named.dishes.map(d => [d.name, d.qty, d.state]), [])
  assert.ok((await lines()).every(l => l.dish_id === null && l.mapping === 'unmapped'))
  const before = await inA(tx => dayFingerprints(tx, ids.a, V, D1, D1))
  assert.match(before.get(D1), /"delivery":\[3,/)
  const rule = { venue_id: null, what: 'dish', name: 'Zqx Coffee', group_name: null, action: 'map', target_item_id: dish, target_combo_id: null, target_option_ids: [] }
  await ok(owner.put('/api/gloriafood/mapping/rules', { source: 'delivery_apps', rules: [rule] }))
  assert.equal((await viewer.put('/api/gloriafood/mapping/rules', { source: 'delivery_apps', rules: [rule] })).status, 403)
  assert.equal((await sql`SELECT count(*)::int AS n FROM gloriafood_map_rules WHERE ref = 'zqx coffee'`)[0].n, 2, 'one for GloriaFood, one for the apps')
  const mapped = await lines()
  assert.equal(mapped.length, 3, 'the cancelled one is no sale')
  assert.ok(mapped.every(l => l.dish_id === dish && l.qty === 2 && l.net_pence <= l.sales_pence))
  assert.deepEqual(mapped.map(l => l.sales_pence).sort(), [2000, 2400, 2400], 'the discount is off')
  const sold = await inA(tx => loadSold(tx, ids.a, { venues: [V], from: D1, to: D1 }))
  assert.equal(sold.filter(r => r.channel === 'delivery').reduce((n, r) => n + r.qty, 0), 6)
  await inA(tx => computeDays(tx, ids.a, V, [D1]))
  const kept = await sql`SELECT channel, qty::float8 AS qty, sales_pence FROM dish_cost_days WHERE venue_id = ${V} AND day = ${D1} AND channel = 'delivery'`
  assert.equal(kept.reduce((n, r) => n + r.qty, 0), 6)
  const w = await inA(tx => workDays(tx, ids.a, V, [D1]))
  assert.ok(w.dishRows.length)
  // A closed day knows a line by its place in its order, whatever a rule makes of it since.
  const unmapped = mapped.map(l => ({ ...l, dish_id: null, mapping: 'unmapped' }))
  assert.deepEqual(changedLines(unmapped, mapped).added, [])
})

test('Transactions and the report: every order on its trading day, refunds on the order they name', async () => {
  const q = `/api/orders/transactions?venue_id=${V}&from=${D1}&to=${D1}`
  const r = await ok(owner.get(q))
  const roo = r.rows.filter(x => x.source === 'deliveroo')
  assert.deepEqual(roo.map(x => [x.number, x.counted, x.total_pence, x.refunded_pence]).sort(), [['11', true, 2400, 500], ['12', true, 2400, 0], ['13', false, 2400, 0]])
  const j = r.rows.find(x => x.source === 'just_eat')
  assert.deepEqual([j.total_pence, j.discount_pence, j.fees_pence, j.type_label], [2200, 400, 200, 'Pickup'])
  assert.equal(r.by_source.find(s => s.key === 'deliveroo').net_pence, 4300)
  assert.equal((await ok(owner.get(q + '&source=just_eat'))).rows.length, 1)
  const res = await runner(ids.a)({ subject: 'online.sales', rows: ['source'], values: measures(['orders', 'net_sales']), filters: [
    { field: 'date', op: 'in_period', value: { from: D1, to: D1 } }, { field: 'venue', op: 'in', value: [V] },
  ] })
  const net = Object.fromEntries(rowsOf(res).map(x => [x.source, [x.orders, pence(x.net_sales)]]))
  assert.deepEqual([net.deliveroo, net.just_eat], [[2, 4300], [1, 2200]], JSON.stringify(net))
})

test('the Online orders page: on past days only, to look at, and never the kitchen', async () => {
  const day = await ok(owner.get(`/api/orders?venue_id=${V}&date=${D1}`))
  const mine = day.orders.filter(x => ['deliveroo', 'just_eat'].includes(x.source))
  assert.deepEqual(mine.map(x => [x.order_number, x.status, x.counted]), [['11', 'completed', true], ['13', 'cancelled', false], ['900001', 'completed', true]])
  assert.ok(mine.every(x => x.imported))
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(new Date())
  const now = new Date(Date.now() - 60_000).toISOString()
  await send(today, { deliveroo: block([o('77', now)]) }, { generated_at: now })
  assert.ok(!(await ok(owner.get(`/api/orders?venue_id=${V}&date=${today}`))).orders.some(x => x.source === 'deliveroo'), 'never on today\'s board')
  assert.equal((await owner.post(`/api/orders/gloriafood/${mine[0].id}/status`, { to: 'ready' })).status, 404)
  assert.equal((await sql`SELECT count(*)::int AS n FROM kds_orders WHERE payload::text LIKE '%900001%'`.catch(() => [{ n: 0 }]))[0].n, 0)
  assert.equal((await other.get(`/api/orders?venue_id=${V}&date=${D1}`)).status, 404)
})

test('a week sent as one report: its orders are kept on their days, its totals on none', async () => {
  const wide = '2026-04-10', inside = '2026-04-08'
  const r = await send(wide, { deliveroo: block([o('21', inside + 'T12:00:00Z'), o('22', wide + 'T12:00:00Z')], { sales: { gross_sales: 900, net_sales: 800, orders: 40 } }) })
  assert.ok(r.warnings.some(w => /one report for each day/i.test(w)), JSON.stringify(r.warnings))
  const day = async d => (await ok(owner.get(`${D()}/day?date=${d}`))).apps.find(a => a.source === 'deliveroo')
  const own = await day(wide)
  assert.deepEqual([own.figures.orders, own.figures.gross, own.several_days], [24, null, true])
  assert.equal((await day(inside)).figures.orders, null, 'that day needs its own report')
  await send(wide, { deliveroo: block([o('22', wide + 'T12:00:00Z')], { sales: { gross_sales: 24, net_sales: 20, orders: 1 } }) }, { generated_at: wide + 'T23:50:00Z' })
  assert.deepEqual([(await day(wide)).figures.gross, (await day(wide)).several_days], [24, false])
})

test('the migration\'s words and statusKind() agree', async () => {
  const words = ['Delivered', 'Cancelled by restaurant', 'canceled', 'Rejected', 'Not delivered', 'Refunded', 'Partially refunded', 'On hold', 'Not collected', '', 'In progress', 'Ready for collection', 'Undelivered']
  const fs = await import('node:fs')
  const text = fs.readFileSync(new URL('../../migrations/449_cash_delivery_apps_sales.sql', import.meta.url), 'utf8')
  const cases = /SET kind = (CASE[\s\S]*?END)\n/.exec(text)[1]
  const rows = await sql.unsafe(`SELECT s.status, ${cases} AS kind FROM (SELECT status, btrim(regexp_replace(lower(COALESCE(status, '')), '[^a-z]+', ' ', 'g')) AS w FROM unnest($1::text[]) AS t(status)) s`, [words])
  assert.deepEqual(rows.map(r => [r.status, r.kind]), words.map(w => [w, statusKind(w)]))
  assert.equal(refundCounts({ status: 'Pending' }), false)
})
