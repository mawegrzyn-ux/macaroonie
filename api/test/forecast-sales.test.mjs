// Sales by channel (forecast step F1, docs/FORECAST.md section 1): the one
// reader salesByChannel() (api/src/services/channelSalesSvc.js) and the
// calendar's route GET /api/forecast/sales. Checked here:
//   - our till and kiosks from the till's test sales generator: counted
//     (decision D2) and left out when asked, the kiosk's checks apart, and
//     each day's till plus kiosk equal to the Z's Net sales (dayFigures());
//   - checks written as the till stores them: guests once per check (two
//     checks with the same count), sales on checks with guests, a check
//     opened after midnight on its trading day and in its slot, voided lines
//     and open checks out, ex VAT from the lines' VAT;
//   - online orders: after discounts, ex VAT per rate, each order once, the
//     slot of when it is wanted, cancelled orders out;
//   - GloriaFood orders sent through the push webhook: their subtotal, ex VAT
//     not known; a push link never sets last_poll_at; when the day is final
//     for a push link and for a polling one (no poll yet, a poll before the
//     day's end, a failed poll, a poll after it, 24 hours on);
//   - the other till (the stand-in Loyverse synced by the fixtures) against
//     dayFiguresFromStored(): its net sales with refunds added back and
//     ignored lines taken off; final from the sync (dayCovered());
//   - the till's final day: waiting with no day row, final after three days,
//     an open day, a venue whose till doesn't trade; today so far, days to
//     come not yet;
//   - the route: the channels each person may see (the default Viewer sees
//     online orders only; a custom role with the Till group switched off
//     still sees Loyverse and GloriaFood), sees_sales false with 200, another
//     group's venue and a venue that isn't one refused, at most 62 days;
//   - Delivery apps from Cash Recon (F2): only at a venue whose forecast
//     settings count them, only the delivery sources that count as sales
//     and aren't left out of the reconciliation, VAT in and ex VAT, final
//     with an entry or a submitted day, else after seven days; seen with
//     Cash Recon only;
//   - the manager's forecast on the calendar's days to come (F2): the day's
//     figure as each person sees it, for Forecast View only;
//   - Pepper's figures on the days to come (follow-up, outstanding 215):
//     the manager's where entered, else Pepper's latest, its channels as
//     each person sees them (pepperDayFigure(): a run that still holds
//     delivery never shows its whole-day figure to someone who can't see
//     delivery), the owner's Week grid giving the calendar's Pepper figure,
//     a total the person can't see (forecast_hidden, never "no forecast"),
//     figures by channel they see none of (not hidden), Per part, Weekly
//     (a week with no run keeps its days to come for the week block:
//     forecast_week), the venues with no forecast under Every venue, and
//     nothing new without Forecast.
// The reader's `now` is pinned to noon on the venue's trading day found at
// the start, so the final rules read the same at any hour.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { as, ok, getApp, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { linkDevice } from './support/devices.mjs'
import { withTenant } from '../src/config/db.js'
import { salesByChannel } from '../src/services/channelSalesSvc.js'
import { venueTradingDay } from '../src/services/stockSvc.js'
import { tradingDay } from '../src/services/loyverseSvc.js'
import { remapConnection } from '../src/services/itemMappingSvc.js'
import { dayFigures } from '../../shared/pos/reports.js'
import { dayFiguresFromStored } from '../../shared/externalSales.js'
import { vatIncluded } from '../../shared/orderPricing.js'
import { addDays, mondayOf } from '../../shared/reports/period.js'

const TZ = 'Europe/London'
let ids, filled, owner, bOwner, V, W, X, bVenue, today, now, conn
const ago = n => addDays(today, -n)
// A moment on a trading day at a clock time in London.
const at = (day, hhmm) => tradingDay(day, TZ, hhmm).start

const read = (opts) => withTenant(ids.a, tx => salesByChannel(tx, ids.a, { now, ...opts }))
const rowsOf = (r, venueId, channel, day) => r.rows.filter(x => x.venue_id === venueId && x.channel === channel && (!day || x.day === day))
const sum = (list, f = 'sales_pence') => list.reduce((s, x) => s + (x[f] || 0), 0)

/** A till day at a venue, closed unless open. */
async function tillDay(venueId, day, { open = false } = {}) {
  const [d] = await sql`
    INSERT INTO pos_days (tenant_id, venue_id, business_date, opened_at, closed_at)
    VALUES (${ids.a}, ${venueId}, ${day}, ${at(day, '08:00')}, ${open ? null : at(day, '23:00')})
    RETURNING id`
  return d.id
}
/** A check as the till stores it: lines [{ net, vat, status? }]. */
async function tillCheck(venueId, dayId, openedAt, lines, { covers = null, status = 'closed' } = {}) {
  const id = 'c-' + randomUUID()
  const total = lines.reduce((s, l) => s + l.net, 0)
  await sql`
    INSERT INTO pos_checks (id, tenant_id, venue_id, day_id, mode, status, opened_at, closed_at, subtotal, total, state, last_seq, covers)
    VALUES (${id}, ${ids.a}, ${venueId}, ${dayId}, ${covers ? 'table' : 'counter'}, ${status}, ${openedAt}, ${status === 'closed' ? openedAt : null},
            ${total}, ${total}, ${sql.json({ lines: [] })}, 1, ${covers})`
  for (const l of lines) {
    await sql`
      INSERT INTO pos_check_lines (id, tenant_id, venue_id, check_id, day_id, name, qty, gross, net, vat, status)
      VALUES (${'l-' + randomUUID()}, ${ids.a}, ${venueId}, ${id}, ${dayId}, 'Dish', 1, ${l.net}, ${l.net}, ${l.vat || 0}, ${l.status || 'sent'})`
  }
  return id
}
/** An online order: items [{ total, discount, rate }]. */
async function onlineOrder(venueId, day, items, { status = 'completed', wanted = null } = {}) {
  const total = items.reduce((s, i) => s + i.total - (i.discount || 0), 0)
  const [{ max }] = await sql`SELECT COALESCE(max(order_number), 0)::int AS max FROM orders WHERE venue_id = ${venueId}`
  const [o] = await sql`
    INSERT INTO orders (tenant_id, venue_id, service_date, order_number, status, promised_at, requested_for, guest_name, subtotal_pence, total_pence, payment_method)
    VALUES (${ids.a}, ${venueId}, ${day}, ${max + 1}, ${status}, ${wanted || at(day, '12:00')}, ${wanted}, 'Guest', ${total}, ${total}, 'demo')
    RETURNING id`
  for (const i of items) {
    await sql`
      INSERT INTO order_items (order_id, tenant_id, name, qty, unit_price_pence, line_total_pence, discount_pence, vat_rate)
      VALUES (${o.id}, ${ids.a}, 'Dish', 1, ${i.total}, ${i.total}, ${i.discount || 0}, ${i.rate})`
  }
}

before(async () => {
  ids = await resetAndSeed()
  filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  bOwner = as(B.owner, ids.b)
  V = filled.ids.venue
  conn = filled.ids.posConnection
  const [v] = await sql`
    SELECT v.timezone, ps.day_starts_at FROM venues v LEFT JOIN pos_settings ps ON ps.venue_id = v.id WHERE v.id = ${V}`
  assert.equal(v.timezone, TZ)
  today = venueTradingDay(v)
  now = at(today, '12:00')
  // Our own venues for the rows written as the till and online ordering
  // store them, and one whose till never traded.
  W = (await ok(owner.post('/api/venues', { name: 'Fc Wells', slug: 'fc-wells', timezone: TZ, currency: 'GBP' }))).id
  X = (await ok(owner.post('/api/venues', { name: 'Fc Exeter', slug: 'fc-exeter', timezone: TZ, currency: 'GBP' }))).id
  bVenue = (await ok(bOwner.post('/api/venues', { name: 'Theirs', slug: 'fc-theirs', timezone: TZ, currency: 'GBP' }))).id
})
after(closeApp)

test('the till and kiosks from the test sales generator: counted, left out when asked, the Z\'s Net sales', { timeout: 120_000 }, async () => {
  await linkDevice(owner, V, { kind: 'kiosk', name: 'Fc kiosk' })
  const from = ago(12), to = ago(10)
  const out = await ok(owner.post(`/api/venues/${V}/test-data/till/generate`, { date_from: from, date_to: to, per_day: 40, seed: 'fc', skip_closed: false }))

  const r = await read({ venueIds: [V], from, to })
  const days = await sql`SELECT id, business_date::text AS day FROM pos_days WHERE venue_id = ${V} AND business_date BETWEEN ${from} AND ${to} AND is_generated`
  assert.equal(days.length, 3)
  for (const d of days) {
    const till = rowsOf(r, V, 'till', d.day), kiosk = rowsOf(r, V, 'kiosk', d.day)
    assert.equal(till.length, 1, d.day)
    // Every till and kiosk sale here is a test sale.
    assert.equal(till[0].test_pence, till[0].sales_pence)
    // The day's till plus kiosk is the Z's Net sales.
    const states = (await sql`SELECT state FROM pos_checks WHERE day_id = ${d.id}`).map(c => c.state)
    assert.equal(sum(till) + sum(kiosk), dayFigures(states, d.id).sales.net, 'Net sales on ' + d.day)
    // The orders are the closed checks with a line not voided; guests only
    // on the till's (not the kiosk's) checks.
    const [{ n, covers }] = await sql`
      SELECT count(*)::int AS n,
             COALESCE(sum(c.covers) FILTER (WHERE NOT EXISTS (SELECT 1 FROM pos_devices k WHERE k.id = c.server_id AND k.kind = 'kiosk')), 0)::int AS covers
        FROM pos_checks c
       WHERE c.day_id = ${d.id} AND c.status = 'closed'
         AND EXISTS (SELECT 1 FROM pos_check_lines l WHERE l.check_id = c.id AND l.status <> 'voided')`
    assert.equal(till[0].orders + sum(kiosk, 'orders'), n)
    assert.equal(till[0].covers, covers, 'guests')
    for (const k of kiosk) assert.equal(k.covers, undefined)
    assert.equal(r.final[V][d.day].till, true)
  }
  assert.ok(sum(rowsOf(r, V, 'kiosk')) > 0, 'the kiosk sold')
  // Test sales left out when asked.
  const real = await read({ venueIds: [V], from, to, test: false })
  assert.equal(rowsOf(real, V, 'till').length + rowsOf(real, V, 'kiosk').length, 0)

  // The route says it includes test sales.
  const ans = await ok(owner.get(`/api/forecast/sales?from=${from}&to=${to}&venue_id=${V}`))
  assert.equal(ans.sees_sales, true)
  assert.equal(ans.includes_test_sales, true)
  assert.equal(ans.today[V], today)
  const d0 = ans.days[from]
  assert.equal(d0.channels.till + (d0.channels.kiosk || 0), sum(rowsOf(r, V, 'till', from)) + sum(rowsOf(r, V, 'kiosk', from)))
  assert.equal(d0.venues[V].total_pence, d0.total_pence)
})

test('checks as the till stores them: guests once per check, a check after midnight, slots, ex VAT', async () => {
  const day = ago(5)
  const d = await tillDay(W, day)
  // Two table checks with the same guest count, two lines on the first.
  await tillCheck(W, d, at(day, '19:00'), [{ net: 1000, vat: 167 }, { net: 2000, vat: 333 }], { covers: 4 })
  await tillCheck(W, d, at(day, '19:20'), [{ net: 1500, vat: 250 }, { net: 900, vat: 150, status: 'voided' }], { covers: 4 })
  // A counter check (no guests) and an open check (not a sale yet).
  await tillCheck(W, d, at(day, '12:10'), [{ net: 500, vat: 83 }])
  await tillCheck(W, d, at(day, '20:00'), [{ net: 7000, vat: 0 }], { covers: 2, status: 'open' })
  // Opened at 01:10 the next calendar day, still on this trading day.
  await tillCheck(W, d, at(addDays(day, 1), '01:10'), [{ net: 800, vat: 133 }], { covers: 1 })

  const r = await read({ venueIds: [W], from: day, to: addDays(day, 1) })
  const [t] = rowsOf(r, W, 'till', day)
  assert.equal(t.orders, 4)
  assert.equal(t.covers, 9)                         // 4 + 4 + 1, each check once
  assert.equal(t.seated_pence, 1000 + 2000 + 1500 + 800)
  assert.equal(t.sales_pence, 5800)
  assert.equal(t.ex_vat_pence, 5800 - (167 + 333 + 250 + 83 + 133))
  assert.equal(t.test_pence, 0)
  assert.equal(rowsOf(r, W, 'till', addDays(day, 1)).length, 0, 'the 01:10 check is on its trading day')

  const s = await read({ venueIds: [W], from: day, to: day, by: 'slot' })
  const slot = n => rowsOf(s, W, 'till', day).find(x => x.slot === n)
  assert.equal(slot(38).sales_pence, 4500)          // 19:00 and 19:20
  assert.equal(slot(38).covers, 8)
  assert.equal(slot(24).sales_pence, 500)           // 12:10
  assert.equal(slot(2).sales_pence, 800)            // 01:10
  assert.equal(sum(rowsOf(s, W, 'till', day)), 5800)
})

test('online orders: after discounts, ex VAT per rate, each order once, the slot it is wanted for', async () => {
  const day = ago(6)
  await onlineOrder(W, day, [{ total: 1200, discount: 200, rate: 20 }, { total: 600, rate: 20 }, { total: 500, rate: 0 }], { wanted: at(day, '18:30') })
  await onlineOrder(W, day, [{ total: 900, rate: 20 }], { status: 'cancelled' })
  const r = await read({ venueIds: [W], from: day, to: day })
  const [o] = rowsOf(r, W, 'online', day)
  assert.equal(o.orders, 1)
  assert.equal(o.sales_pence, 1000 + 600 + 500)
  assert.equal(o.ex_vat_pence, 1600 - vatIncluded(1600, 20) + 500)
  const s = await read({ venueIds: [W], from: day, to: day, by: 'slot' })
  const [os] = rowsOf(s, W, 'online', day)
  assert.equal(os.slot, 37)
  assert.equal(os.orders, 1)
})

test('GloriaFood through the push webhook; final for a push link and a polling one', async () => {
  const { push_url } = await ok(owner.get(`/api/gloriafood/venues/${V}/push-url`))
  const token = push_url.split('/').pop()
  const day = ago(4)
  const order = id => ({
    id, restaurant_id: 5150, restaurant_name: 'Fc Ware', status: 'accepted', type: 'pickup', source: 'website',
    payment: 'ONLINE', currency: 'GBP', total_price: 24, sub_total_price: 21.5,
    accepted_at: at(day, '13:00').toISOString(), fulfill_at: at(day, '13:00').toISOString(), updated_at: at(day, '13:00').toISOString(),
    for_later: false, client_first_name: 'Ann', client_last_name: 'Example',
    items: [{ type: 'item', name: 'Pad thai', quantity: 1, total_item_price: 21.5, options: [] },
      { type: 'delivery_fee', name: 'Delivery', quantity: 1, total_item_price: 2.5 }],
  })
  const app = await getApp()
  const res = await app.inject({
    method: 'POST', url: '/webhooks/gloriafood/' + token, headers: { 'content-type': 'application/json' },
    payload: JSON.stringify({ count: 2, orders: [order(880001), order(880002)] }),
  })
  assert.equal(res.statusCode, 200, res.body)
  // A link that only receives pushes never sets last_poll_at.
  const [link] = await sql`SELECT method, last_poll_at FROM gloriafood_venue_links WHERE venue_id = ${V}`
  assert.equal(link.method, 'push')
  assert.equal(link.last_poll_at, null)

  const r = await read({ venueIds: [V], from: day, to: today })
  const [g] = rowsOf(r, V, 'gloriafood', day)
  assert.equal(g.orders, 2)
  assert.equal(g.sales_pence, 4300)                 // the subtotal: no delivery fee
  assert.equal(g.ex_vat_pence, null)                // not known
  // A push link: final a day after the day's end.
  assert.equal(r.final[V][day].gloriafood, true)
  assert.equal(r.final[V][ago(1)].gloriafood, 'Waiting a day for late GloriaFood orders')
  assert.equal(r.final[V][today].gloriafood, 'so far')

  // A polling link: waiting until a poll after the day's end.
  const end = tradingDay(ago(1), TZ, '00:00').end
  const mark = async (set) => {
    await sql`UPDATE gloriafood_venue_links SET method = 'poll', last_poll_at = ${set.poll}, last_error_at = ${set.error || null} WHERE venue_id = ${V}`
    return (await read({ venueIds: [V], from: ago(4), to: ago(1) })).final[V]
  }
  try {
    let f = await mark({ poll: null })
    assert.equal(f[ago(1)].gloriafood, "Waiting for GloriaFood's first check")
    assert.equal(f[ago(4)].gloriafood, true, 'final 24 hours after the day whatever the link')
    f = await mark({ poll: new Date(end.getTime() - 3600_000) })
    assert.equal(f[ago(1)].gloriafood, "Waiting for GloriaFood's next check")
    f = await mark({ poll: new Date(end.getTime() + 600_000) })
    assert.equal(f[ago(1)].gloriafood, true)
    const failed = new Date(end.getTime() + 600_000)
    f = await mark({ poll: failed, error: failed })
    assert.equal(f[ago(1)].gloriafood, "GloriaFood's last check failed")
  } finally {
    await sql`UPDATE gloriafood_venue_links SET method = 'push', last_poll_at = NULL, last_error_at = NULL WHERE venue_id = ${V}`
  }
})

test('the other till against dayFiguresFromStored(): refunds added back, ignored lines taken off; final from the sync', async () => {
  // Ignore the croissant, so a sale line is ignored.
  await ok(owner.post(`/api/integrations/mapping/${conn}/rules`, { kind: 'ignore', item_ref: 'it-croissant' }))
  await remapConnection(ids.a, conn)
  const dates = (await sql`SELECT DISTINCT business_date::text AS d FROM ext_checks WHERE venue_id = ${V} ORDER BY 1`).map(r => r.d)
  assert.ok(dates.length >= 2, 'stored days')
  const r = await read({ venueIds: [V], from: dates[0], to: dates[dates.length - 1] })
  let ignoredSeen = 0, refundSeen = 0
  for (const day of dates) {
    const checks = await sql`
      SELECT id, kind, cancelled, discount_pence, tax_pence, tip_pence, charge_pence, total_pence
        FROM ext_checks WHERE venue_id = ${V} AND business_date = ${day}`
    const lines = await sql`
      SELECT l.check_id, l.line_kind, l.item_ref, l.name, l.gross_pence, l.net_pence, l.map_state
        FROM ext_check_lines l JOIN ext_checks c ON c.id = l.check_id WHERE c.venue_id = ${V} AND c.business_date = ${day}`
    const list = checks.map(c => ({ ...c, lines: lines.filter(l => l.check_id === c.id), payments: [] }))
    const fig = dayFiguresFromStored(list)
    const live = list.filter(c => !c.cancelled)
    const items = (c, f) => c.lines.filter(l => l.line_kind === 'item' && f(l)).reduce((s, l) => s + Math.abs(l.net_pence), 0)
    const refundNet = live.filter(c => c.kind === 'refund').reduce((s, c) => s + items(c, () => true), 0)
    const ignoredNet = live.filter(c => c.kind === 'sale').reduce((s, c) => s + items(c, l => l.map_state === 'ignored'), 0)
    ignoredSeen += ignoredNet; refundSeen += refundNet
    const reader = sum(rowsOf(r, V, 'imported', day))
    assert.equal(reader, fig.net_sales + refundNet - ignoredNet, 'the other till on ' + day)
    for (const x of rowsOf(r, V, 'imported', day)) assert.equal(x.system, 'loyverse')
  }
  assert.ok(ignoredSeen > 0, 'an ignored line')
  assert.ok(refundSeen > 0, 'a refund')

  // Final once the sync has passed the day's end.
  const [old] = await sql`SELECT sales_synced_to FROM pos_connections WHERE id = ${conn}`
  try {
    await sql`UPDATE pos_connections SET sales_synced_to = ${at(ago(1), '14:00')} WHERE id = ${conn}`
    await sql`UPDATE pos_connection_venues SET history_done_at = now() WHERE venue_id = ${V}`
    const f = (await read({ venueIds: [V], from: ago(3), to: ago(1) })).final[V]
    assert.equal(f[ago(1)].imported, 'Loyverse not synced past 14:00')
    assert.equal(f[ago(3)].imported, true)
    await sql`UPDATE pos_connections SET sales_synced_to = NULL WHERE id = ${conn}`
    const g = (await read({ venueIds: [V], from: ago(3), to: ago(3) })).final[V]
    assert.equal(g[ago(3)].imported, 'Loyverse has not synced yet')
  } finally {
    await sql`UPDATE pos_connections SET sales_synced_to = ${old.sales_synced_to} WHERE id = ${conn}`
  }
})

test('the till\'s final day: waiting with no day row, final after three days, an open day; so far and not yet', async () => {
  // W traded (its day five days ago); an open day two days ago.
  await tillDay(W, ago(2), { open: true })
  const r = await read({ venueIds: [W, X], from: ago(4), to: addDays(today, 1) })
  const f = r.final[W]
  assert.equal(f[ago(1)].till, 'Waiting for the till to send its day')
  assert.equal(f[ago(2)].till, "The till's day is still open")
  assert.equal(f[ago(3)].till, true, 'no day row after three days: the till did not trade')
  assert.equal(f[ago(4)].till, true)
  assert.equal(f[today].till, 'so far')
  assert.equal(f[addDays(today, 1)].till, 'not yet')
  assert.equal(f[ago(1)].online, true)
  assert.equal(f[ago(1)].kiosk, undefined, 'no kiosk at this venue')
  assert.equal(f[ago(1)].gloriafood, undefined)
  // A venue whose till has not traded: final when the day is over.
  assert.equal(r.final[X][ago(1)].till, true)
  assert.equal(r.final[X][today].till, 'so far')
})

test('who sees which channel: the Viewer, a custom role with the Till group off, nobody', async () => {
  const from = ago(12), to = ago(1)
  // The default Viewer: online orders only.
  const viewer = await ok(as(A.viewer, ids.a).get(`/api/forecast/sales?from=${from}&to=${to}`))
  assert.equal(viewer.sees_sales, true)
  assert.deepEqual(viewer.channels.map(c => c.key), ['online'])
  assert.deepEqual(viewer.hidden_channels, ['till', 'kiosk', 'gloriafood', 'imported', 'delivery'])
  for (const d of Object.values(viewer.days)) assert.deepEqual(Object.keys(d.channels).filter(k => k !== 'online'), [])

  // A custom role with Cash Recon and Till reports view, then the Till group switched off.
  const role = await ok(owner.post('/api/access/roles', { key: 'fcmgr', label: 'Fc manager', permissions: { cash_recon: 'view', pos_reports: 'view', web_orders: 'none' } }))
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id) VALUES (${ids.a}, 'fc-mgr@test.local', 'operator', 'a-fc-mgr', ${role.id})`
  const mgr = as('a-fc-mgr', ids.a)
  const on = await ok(mgr.get(`/api/forecast/sales?from=${from}&to=${to}&venue_id=${V}`))
  assert.deepEqual(on.channels.map(c => c.key), ['till', 'kiosk', 'gloriafood', 'imported', 'delivery'])
  await ok(owner.patch('/api/access/module-groups/pos', { is_enabled: false }))
  try {
    const off = await ok(mgr.get(`/api/forecast/sales?from=${from}&to=${to}&venue_id=${V}`))
    assert.deepEqual(off.channels.map(c => c.key), ['gloriafood', 'imported', 'delivery'])
    assert.equal(off.channels.find(c => c.key === 'imported').label, 'Loyverse')
    const loyverse = Object.values(off.days).reduce((s, d) => s + (d.channels.imported || 0), 0)
    assert.ok(loyverse > 0, 'Loyverse sales still seen')
    for (const d of Object.values(off.days)) assert.equal(d.channels.till, undefined)
    // The owner too.
    const own = await ok(owner.get(`/api/forecast/sales?from=${from}&to=${to}&venue_id=${V}`))
    assert.deepEqual(own.hidden_channels, ['till', 'kiosk'])
  } finally {
    await ok(owner.patch('/api/access/module-groups/pos', { is_enabled: true }))
  }

  // Nobody: a role with none of the three modules gets sees_sales false, not an error.
  const none = await ok(owner.post('/api/access/roles', { key: 'fcnone', label: 'Fc none', permissions: { cash_recon: 'none', pos_reports: 'none', web_orders: 'none', local_info: 'view' } }))
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id) VALUES (${ids.a}, 'fc-none@test.local', 'operator', 'a-fc-none', ${none.id})`
  const res = await as('a-fc-none', ids.a).get(`/api/forecast/sales?from=${from}&to=${to}`)
  assert.equal(res.status, 200)
  assert.equal(res.json.sees_sales, false)
  assert.deepEqual(res.json.days, {})
})

test('venues and ranges: another group\'s venue and a venue that isn\'t one refused, at most 62 days', async () => {
  const from = ago(3), to = ago(1)
  assert.equal((await owner.get(`/api/forecast/sales?from=${from}&to=${to}&venue_id=${bVenue}`)).status, 404)
  assert.equal((await owner.get(`/api/forecast/sales?from=${from}&to=${to}&venue_id=${randomUUID()}`)).status, 404)
  assert.equal((await bOwner.get(`/api/forecast/sales?from=${from}&to=${to}&venue_id=${V}`)).status, 404)
  // The other group sees only its own (nothing of A's) with every venue.
  const theirs = await ok(bOwner.get(`/api/forecast/sales?from=${ago(12)}&to=${to}`))
  assert.deepEqual(Object.keys(theirs.today), [bVenue])
  assert.deepEqual(theirs.days, {})
  assert.equal((await owner.get(`/api/forecast/sales?from=${to}&to=${from}`)).status, 400)
  assert.equal((await owner.get(`/api/forecast/sales?from=${ago(62)}&to=${ago(1)}`)).status, 200)
  assert.equal((await owner.get(`/api/forecast/sales?from=${ago(63)}&to=${ago(1)}`)).status, 400)
  assert.equal((await owner.get(`/api/forecast/sales?from=x&to=${to}`)).status, 400)
  // Every venue: one currency, each venue's today; days after today left out.
  const all = await ok(owner.get(`/api/forecast/sales?from=${ago(6)}&to=${addDays(today, 3)}`))
  assert.equal(all.currency, 'GBP')
  assert.equal(all.today[W], today)
  // Days after today only as days to come (a venue's forecast).
  assert.ok(Object.entries(all.days).every(([d, x]) => d <= today || x.to_come))
  assert.equal(all.days[ago(5)].venues[W].total_pence, 5800)
  assert.equal(all.days[ago(6)].venues[W].channels.online, 2100)
})

test('Delivery apps from Cash Recon: only where the venue counts them, the sources that are sales, final with an entry', async () => {
  const src = (body) => ok(owner.post(`/api/venues/${W}/cash-recon/config/income-sources`, { type: 'delivery', vat_rate: 20, ...body }))
  const deliveroo = await src({ name: 'Fc Deliveroo' })
  const ubereats = await src({ name: 'Fc Uber Eats' })
  const payout = await src({ name: 'Fc Just Eat payout', exclude_from_recon: true })
  const notSales = await src({ name: 'Fc delivery deposit', counts_as_sales: false })
  const till = await ok(owner.post(`/api/venues/${W}/cash-recon/config/income-sources`, { name: 'Fc till', type: 'pos' }))
  const entry = (s, gross) => ({ source_id: s.id, gross_amount: gross, vat_amount: Math.round(gross / 6 * 100) / 100, net_amount: Math.round(gross / 1.2 * 100) / 100 })
  const d1 = ago(9), d2 = ago(8), d3 = ago(4)
  await ok(owner.put(`/api/venues/${W}/cash-recon/daily/${d1}`, { income: [entry(deliveroo, 120), entry(ubereats, 60), entry(payout, 500), entry(notSales, 40), entry(till, 900)] }))
  // A day typed with the delivery apps at 0, and one with only the till.
  await ok(owner.put(`/api/venues/${W}/cash-recon/daily/${d2}`, { income: [entry(deliveroo, 0), entry(till, 300)] }))
  await ok(owner.put(`/api/venues/${W}/cash-recon/daily/${d3}`, { income: [entry(till, 300)] }))

  // Off by default (decision D3): no delivery channel at all.
  const off = await read({ venueIds: [W], from: ago(10), to: ago(1) })
  assert.equal(rowsOf(off, W, 'delivery').length, 0)
  assert.equal(off.final[W][d1].delivery, undefined)
  assert.equal(off.venues[W].delivery, false)

  await ok(owner.put(`/api/forecast/venues/${W}/settings`, { delivery_from_recon: true }))
  const on = await read({ venueIds: [W], from: ago(10), to: ago(1) })
  assert.equal(on.venues[W].delivery, true)
  const [row] = rowsOf(on, W, 'delivery', d1)
  assert.equal(row.sales_pence, 18000)
  assert.equal(row.ex_vat_pence, 10000 + 5000)
  assert.equal(row.orders, null)
  assert.equal(rowsOf(on, W, 'delivery', d2).length, 0)
  // Final: a day with an entry; a day without one waits until seven days have passed.
  assert.equal(on.final[W][d1].delivery, true)
  assert.equal(on.final[W][d2].delivery, true)
  assert.equal(on.final[W][d3].delivery, 'Waiting for the delivery apps in Cash Recon')
  assert.equal(on.final[W][ago(10)].delivery, true)
  // By slot: a whole day, so no slot (the Rest of the day).
  const slots = await read({ venueIds: [W], from: d1, to: d1, by: 'slot' })
  assert.deepEqual(rowsOf(slots, W, 'delivery').map(r => r.slot), [null])
  // The calendar: seen with Cash Recon, not by the Viewer.
  const cal = await ok(owner.get(`/api/forecast/sales?from=${ago(10)}&to=${ago(1)}&venue_id=${W}`))
  assert.equal(cal.days[d1].channels.delivery, 18000)
  assert.equal(cal.channels.find(c => c.key === 'delivery').label, 'Delivery apps')
  assert.equal(cal.days[d3].waiting.delivery, 'Waiting for the delivery apps in Cash Recon')
  const v = await ok(as(A.viewer, ids.a).get(`/api/forecast/sales?from=${ago(10)}&to=${ago(1)}&venue_id=${W}`))
  assert.equal(v.days[d1]?.channels?.delivery, undefined)
  await ok(owner.put(`/api/forecast/venues/${W}/settings`, { delivery_from_recon: false }))
})

test('the manager\'s forecast on the calendar\'s days to come, as each person sees it', async () => {
  const week = await ok(owner.get(`/api/forecast/venues/${X}/weeks/${mondayOf(addDays(today, 7))}`))
  const d1 = addDays(week.week_start, 1), d2 = addDays(week.week_start, 2)
  await ok(owner.put(`/api/forecast/venues/${X}/weeks/${week.week_start}`, {
    last_save_id: null,
    cells: [
      { span: 'day', day: d1, channel: 'till', amount_pence: 50000 },
      { span: 'day', day: d1, channel: 'online', amount_pence: 12000 },
      { span: 'day', day: d2, channel: 'all', amount_pence: 80000 },
    ],
  }))
  const url = `/api/forecast/sales?from=${today}&to=${addDays(week.week_start, 6)}&venue_id=${X}`
  const own = await ok(owner.get(url))
  assert.equal(own.days[d1].to_come, true)
  assert.equal(own.days[d1].forecast_pence, 62000)
  assert.equal(own.days[d1].venues[X].forecast_pence, 62000)
  assert.equal(own.days[d2].forecast_pence, 80000)
  assert.equal(own.days[addDays(week.week_start, 3)], undefined)
  // Every venue: the venue's figure in the day and under it.
  const every = await ok(owner.get(`/api/forecast/sales?from=${today}&to=${addDays(week.week_start, 6)}`))
  assert.equal(every.days[d1].venues[X].forecast_pence, 62000)
  // A role with Forecast and online orders only: its channel, never the total.
  const role = await ok(owner.post('/api/access/roles', { key: 'fconline', label: 'Fc online', permissions: { forecast: 'view', web_orders: 'view', pos_reports: 'none', cash_recon: 'none' } }))
  await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id) VALUES (${ids.a}, 'fc-online@test.local', 'operator', 'a-fc-online', ${role.id})`
  const mine = await ok(as('a-fc-online', ids.a).get(url))
  assert.equal(mine.days[d1].forecast_pence, 12000)
  // The total on d2 is not theirs, and X has no run of Pepper's: the day
  // says a figure is there (forecast_hidden), never that X has none.
  assert.equal(mine.days[d2].to_come, true)
  assert.equal(mine.days[d2].forecast_pence, undefined)
  assert.deepEqual(mine.days[d2].forecast_hidden, [X])
  assert.equal(mine.days[d2].forecast_missing, undefined)
  assert.equal(mine.days[d2].venues[X].yours_hidden, true)
  assert.equal(mine.days[d2].venues[X].yours_pence, undefined)
  const mineEvery = await ok(as('a-fc-online', ids.a).get(`/api/forecast/sales?from=${today}&to=${addDays(week.week_start, 6)}`))
  assert.ok(mineEvery.days[d2].forecast_hidden.includes(X))
  assert.ok(!(mineEvery.days[d2].forecast_missing || []).includes(X), 'a hidden total is not "no forecast"')
  // The Viewer has no Forecast: no days to come at all.
  const viewer = await ok(as(A.viewer, ids.a).get(url))
  assert.ok(Object.keys(viewer.days).every(d => d <= today))
})

/** A run of Pepper's as the proposal keeps it at a venue: figures by channel per day (extra: more channels). */
async function pepperRun(venueId, weekStart, madeAt, tillOf, onlineOf, extra = () => ({}), more = () => ({})) {
  const days = Object.fromEntries(Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).map(d => {
    const channels = { till: tillOf(d), online: onlineOf(d), ...extra(d) }
    const f = Object.values(channels).reduce((a, p) => a + p, 0)
    return [d, { figure: f, before_bias: f, quality: 'full', closed: false, channels, steps: [{ key: 'base', label: 'The usual', words: 'Fc', pence: f }], ...more(d) }]
  }))
  const [r] = await sql`
    INSERT INTO sales_forecast_proposals (tenant_id, venue_id, week_start, made_at, made_by_name, quality, inputs, days)
    VALUES (${ids.a}, ${venueId}, ${weekStart}, ${madeAt}, 'Fc', 'full', ${sql.json({ screened: [] })}, ${sql.json(days)})
    RETURNING id`
  return r.id
}

test("Pepper's figures on the calendar's days to come: the manager's where entered, else Pepper's, as each person sees them", async () => {
  // W counts no Delivery apps now; a run made while it did still holds them.
  await ok(owner.put(`/api/forecast/venues/${W}/settings`, { delivery_from_recon: false }))
  const next = addDays(mondayOf(today), 7)                    // always to come
  const days = Array.from({ length: 7 }, (_, i) => addDays(next, i))
  const tillOf = d => 50000 + days.indexOf(d) * 1000, onlineOf = () => 10000
  const made = new Date(Date.now() - 3_600_000)
  const runs = [await pepperRun(W, next, made, tillOf, onlineOf, () => ({ delivery: 5000 }))]
  const whole = d => tillOf(d) + onlineOf(d) + 5000
  // V has Pepper's figures too (Every venue below).
  runs.push(await pepperRun(V, next, made, () => 30000, () => 2000))
  try {
    // The manager's: Tuesday by channel, Wednesday as a total, Friday online only.
    const put = await ok(owner.put(`/api/forecast/venues/${W}/weeks/${next}`, {
      last_save_id: null,
      cells: [
        { span: 'day', day: days[1], channel: 'till', amount_pence: 70000 },
        { span: 'day', day: days[2], channel: 'all', amount_pence: 90000 },
        { span: 'day', day: days[4], channel: 'online', amount_pence: 15000 },
      ],
    }))
    assert.equal(put.level, 'day')
    const url = `/api/forecast/sales?from=${next}&to=${days[6]}&venue_id=${W}`
    const own = await ok(owner.get(url))
    for (const d of [days[0], days[3], days[6]]) {
      assert.equal(own.days[d].to_come, true, d)
      assert.equal(own.days[d].forecast_pence, tillOf(d) + onlineOf(d), 'Pepper\'s till and online, not delivery: ' + d)
      assert.equal(own.days[d].forecast_whose, 'pepper')
      assert.equal(own.days[d].venues[W].forecast_whose, 'pepper')
      assert.equal(own.days[d].venues[W].pepper_pence, tillOf(d) + onlineOf(d))
      assert.equal(own.days[d].forecast_missing, undefined, 'one venue with a figure: nothing missing')
    }
    assert.equal(own.days[days[1]].forecast_pence, 70000)
    assert.equal(own.days[days[1]].forecast_whose, 'yours')
    assert.equal(own.days[days[1]].venues[W].yours_pence, 70000)
    assert.equal(own.days[days[1]].venues[W].pepper_pence, tillOf(days[1]) + onlineOf(days[1]))
    assert.equal(own.days[days[2]].forecast_pence, 90000)
    assert.equal(own.days[days[2]].forecast_whose, 'yours')
    assert.equal(own.days[days[4]].forecast_pence, 15000)

    // The owner's Week grid gives Pepper's figures as the calendar does: the
    // venue's channels they see, never the run's delivery (one visible list
    // for pepperDayFigure() in every reader).
    const wk = await ok(owner.get(`/api/forecast/venues/${W}/weeks/${next}`))
    assert.equal(wk.sees_every, true)
    for (const d of days) {
      assert.equal(wk.pepper.days[d].figure, own.days[d].venues[W].pepper_pence, 'the grid and the calendar on ' + d)
      assert.equal(wk.pepper.days[d].figure, tillOf(d) + onlineOf(d), d)
      assert.equal(wk.pepper.days[d].channels.delivery, undefined, d)
    }

    // A role that sees the till and online, not delivery: the same figures,
    // and never the run's whole-day figure.
    const both = await ok(owner.post('/api/access/roles', { key: 'fcboth', label: 'Fc both', permissions: { forecast: 'view', pos_reports: 'view', web_orders: 'view', cash_recon: 'none' } }))
    await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id) VALUES (${ids.a}, 'fc-both@test.local', 'operator', 'a-fc-both', ${both.id})`
    const b = await ok(as('a-fc-both', ids.a).get(url))
    assert.ok(!b.channels.some(c => c.key === 'delivery'))
    for (const d of days) {
      assert.equal(b.days[d].forecast_pence, own.days[d].forecast_pence, d)
      for (const v of Object.values(b.days[d].venues)) {
        for (const p of [v.forecast_pence, v.pepper_pence, v.yours_pence]) assert.notEqual(p, whole(d), 'the whole-day figure on ' + d)
      }
    }
    // Without online orders: the till only, and the total typed on
    // Wednesday is not theirs: Pepper's for their channels, said so.
    const tillRole = await ok(owner.post('/api/access/roles', { key: 'fctill', label: 'Fc till', permissions: { forecast: 'view', pos_reports: 'view', web_orders: 'none', cash_recon: 'none' } }))
    await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id) VALUES (${ids.a}, 'fc-till@test.local', 'operator', 'a-fc-till', ${tillRole.id})`
    const t = await ok(as('a-fc-till', ids.a).get(url))
    assert.equal(t.days[days[0]].forecast_pence, tillOf(days[0]))
    assert.equal(t.days[days[1]].forecast_pence, 70000, 'the manager\'s till figure is theirs')
    assert.equal(t.days[days[2]].venues[W].yours_hidden, true)
    assert.equal(t.days[days[2]].venues[W].yours_pence, undefined)
    assert.equal(t.days[days[2]].forecast_whose, 'pepper')
    assert.equal(t.days[days[2]].forecast_pence, tillOf(days[2]))
    // Friday's figure is for online orders, which they don't see: not
    // theirs, and not a hidden total either (nothing typed for every channel).
    assert.equal(t.days[days[4]].venues[W].yours_hidden, undefined)
    assert.equal(t.days[days[4]].venues[W].yours_pence, undefined)
    assert.equal(t.days[days[4]].forecast_whose, 'pepper')
    assert.equal(t.days[days[4]].forecast_pence, tillOf(days[4]))

    // Every venue: X (active, no run, no figure that day) is missing, V and
    // W are not; Tuesday mixes the manager's (W) and Pepper's (V).
    const every = await ok(owner.get(`/api/forecast/sales?from=${next}&to=${days[6]}`))
    const mon = every.days[days[0]]
    assert.ok(mon.forecast_missing.includes(X), 'X has no forecast on Monday')
    assert.ok(!mon.forecast_missing.includes(V) && !mon.forecast_missing.includes(W))
    assert.equal(mon.forecast_whose, 'pepper')
    assert.equal(mon.venues[V].forecast_pence, 32000)
    assert.equal(mon.forecast_pence, 32000 + tillOf(days[0]) + onlineOf(days[0]))
    assert.equal(every.days[days[1]].forecast_whose, 'mixed')
    assert.equal(every.days[days[1]].venues[V].forecast_whose, 'pepper')
    assert.equal(every.days[days[1]].venues[W].forecast_whose, 'yours')

    // The Viewer has no Forecast: none of it.
    const viewer = await ok(as(A.viewer, ids.a).get(`/api/forecast/sales?from=${ago(10)}&to=${days[6]}`))
    assert.equal(viewer.weeks, undefined)
    for (const [d, x] of Object.entries(viewer.days)) {
      assert.ok(d <= today && !x.to_come, d)
      for (const k of ['forecast_pence', 'forecast_whose', 'forecast_missing']) assert.equal(x[k], undefined, k)
      for (const v of Object.values(x.venues)) {
        for (const k of ['yours_pence', 'yours_hidden', 'pepper_pence', 'closed', 'vs', 'left_out', 'forecast_pence']) assert.equal(v[k], undefined, k)
      }
    }
  } finally {
    await sql`DELETE FROM sales_forecast_proposals WHERE id = ANY(${runs}::uuid[])`
  }
})

test('Per part and Weekly on the calendar: the parts added up, never Pepper\'s parts; a weekly figure in weeks, Pepper\'s days on the days', async () => {
  const w1 = addDays(mondayOf(today), 14), w2 = addDays(mondayOf(today), 21)
  const daysOf = w => Array.from({ length: 7 }, (_, i) => addDays(w, i))
  const made = new Date(Date.now() - 3_600_000)
  // Pepper's runs, the first with parts by channel (never added in).
  const runs = [
    await pepperRun(W, w1, made, () => 40000, () => 6000, () => ({}), () => ({ parts: { till: { rest: 99999 }, online: { rest: 88888 } } })),
    await pepperRun(W, w2, made, () => 45000, () => 5000),
  ]
  try {
    // Per part: a part's figure and the Rest of the day on Monday.
    const set = await ok(owner.put(`/api/forecast/venues/${W}/settings`, { level: 'part' }))
    const lunch = set.parts[0]
    await ok(owner.put(`/api/forecast/venues/${W}/weeks/${w1}`, {
      last_save_id: null,
      cells: [
        { span: 'part', day: w1, part_id: lunch.id, channel: 'till', amount_pence: 30000 },
        { span: 'part', day: w1, part_id: null, channel: 'till', amount_pence: 8000 },
      ],
    }))
    // Weekly: one figure for the whole week.
    await ok(owner.put(`/api/forecast/venues/${W}/settings`, { level: 'week' }))
    await ok(owner.put(`/api/forecast/venues/${W}/weeks/${w2}`, {
      last_save_id: null,
      cells: [{ span: 'week', day: w2, channel: 'all', amount_pence: 400000 }],
    }))
    const ans = await ok(owner.get(`/api/forecast/sales?from=${w1}&to=${addDays(w2, 6)}&venue_id=${W}`))
    assert.equal(ans.days[w1].venues[W].forecast_pence, 38000)
    assert.equal(ans.days[w1].forecast_whose, 'yours')
    assert.equal(ans.days[addDays(w1, 1)].forecast_pence, 46000, 'Pepper\'s day, its parts never added in')
    assert.equal(ans.days[addDays(w1, 1)].forecast_whose, 'pepper')
    for (const d of daysOf(w2)) {
      assert.equal(ans.days[d].forecast_whose, 'pepper', d)
      assert.equal(ans.days[d].forecast_pence, 50000)
      assert.equal(ans.days[d].venues[W].yours_pence, undefined, 'a weekly figure has no day')
    }
    assert.deepEqual(ans.weeks[w2][W], { yours_pence: 400000, yours_hidden: false, pepper_pence: 7 * 50000, actual_pence: null, final: false })
    assert.equal(ans.weeks[w1], undefined, 'a Per part week has no week block')
    // Someone who can't see every channel: the week's total is not theirs.
    const t = await ok(as('a-fc-till', ids.a).get(`/api/forecast/sales?from=${w2}&to=${addDays(w2, 6)}&venue_id=${W}`))
    assert.equal(t.weeks[w2][W].yours_hidden, true)
    assert.equal(t.weeks[w2][W].yours_pence, null)
    assert.equal(t.weeks[w2][W].pepper_pence, 7 * 45000)

    // A Weekly week with no run of Pepper's: each day to come is kept, with
    // no figure, so its window shows the week block; the venue is never "no forecast".
    const w3 = addDays(mondayOf(today), 35)
    await ok(owner.put(`/api/forecast/venues/${W}/weeks/${w3}`, {
      last_save_id: null,
      cells: [{ span: 'week', day: w3, channel: 'all', amount_pence: 420000 }],
    }))
    const solo = await ok(owner.get(`/api/forecast/sales?from=${w3}&to=${addDays(w3, 6)}&venue_id=${W}`))
    assert.equal(solo.weeks[w3][W].yours_pence, 420000)
    assert.equal(solo.weeks[w3][W].pepper_pence, null)
    for (const d of daysOf(w3)) {
      assert.equal(solo.days[d].to_come, true, d)
      assert.equal(solo.days[d].forecast_pence, undefined, d)
      assert.deepEqual(solo.days[d].forecast_week, [W], d)
      assert.equal(solo.days[d].forecast_missing, undefined, d)
    }
    const all3 = await ok(owner.get(`/api/forecast/sales?from=${w3}&to=${addDays(w3, 6)}`))
    assert.ok(all3.days[w3].forecast_week.includes(W))
    assert.ok(!(all3.days[w3].forecast_missing || []).includes(W), 'a week figure is not "no forecast"')
    assert.ok(all3.days[w3].forecast_missing.includes(X), 'X, active with no figure, has none')
    // The week's total is hidden from the till-only person: still a forecast.
    const t3 = await ok(as('a-fc-till', ids.a).get(`/api/forecast/sales?from=${w3}&to=${addDays(w3, 6)}&venue_id=${W}`))
    assert.equal(t3.weeks[w3][W].yours_hidden, true)
    assert.deepEqual(t3.days[w3].forecast_week, [W])
  } finally {
    await sql`DELETE FROM sales_forecast_proposals WHERE id = ANY(${runs}::uuid[])`
    await ok(owner.put(`/api/forecast/venues/${W}/settings`, { level: 'day' }))
  }
})
