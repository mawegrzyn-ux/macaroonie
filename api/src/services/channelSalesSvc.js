// src/services/channelSalesSvc.js
//
// Sales by channel, the one reader (forecast step F1; docs/FORECAST.md
// section 1). Every caller of the forecast plan reads sales through it: the
// calendar's route (GET /api/forecast/sales), and from wave 2 the Forecast
// page, Pepper's proposal and its job. Read live: no stored rollup (1.8; the
// timing run is in docs/claude/areas/forecast.md).
//
//   salesByChannel(tx, tenantId, { venueIds, from, to, by, test, channels, now })
//     -> { rows, final, venues }
//
// The figure (decision D1) is sales after discounts with VAT in: for our till
// the lines' net, which adds up to the Z's Net sales (dayFigures()). No tips,
// service charge, delivery fees or voucher sales; refunds are not taken off.
// What counts as sold on each channel is the recipes area's SOLD_FROM and
// gloriaDayRows() (api/src/services/recipeCoverageSvc.js): never written again
// here. One query per channel, grouped in SQL by venue and day (and slot).
//
// rows: [{ venue_id, day, slot?, channel, system?, orders, covers?,
//          seated_pence?, sales_pence, ex_vat_pence, test_pence? }]
//   channel  till | kiosk | online | gloriafood | imported | delivery
//            (CHANNELS in shared/channelSales.js); imported carries its
//            system (loyverse, square, simphony); delivery is the Delivery
//            apps: typed into Cash Recon at a venue whose forecast settings
//            switch that on (decision D3; F2), a whole day with no slot and no
//            order count; else the Deliveroo and Just Eat orders themselves
//            (migration 449), at a venue that has said no till rings them up.
//            One or the other, never both
//   slot     with by 'slot': the half hour (0 to 47) of the local clock the
//            sale happened in (till: opened; online: wanted; GloriaFood: its
//            day basis; other till: closed); the day is still the source's
//            trading day, so 01:10 on Saturday's trading day is Saturday's
//            slot 2
//   orders   checks, orders or receipts
//   covers   guests on the till's checks (each check once); seated_pence
//            the till's sales on checks that have guests
//   ex_vat_pence  null where the source doesn't know the VAT (GloriaFood)
//   test_pence    the till's generated test sales inside sales_pence
//
// final: { [venue_id]: { [day]: { [channel]: true | reason } } } for every
//   day from..to and each channel the venue has (kiosk where it has a kiosk
//   or kiosk sales, GloriaFood and the other till where linked or sold).
//   Only true is final; anything else is the words for why it isn't
//   ('so far' today, 'not yet' for days to come). The rules (1.6):
//   - till, kiosk: at a venue whose till opened a day in the last 28 days,
//     final when the date's day rows are all closed; with none, after
//     TILL_WAIT_DAYS (the till did not trade). Elsewhere when the day is over.
//   - online orders: when the day is over.
//   - GloriaFood: a polling link, once a poll that did not fail is past the
//     day's end; any link, 24 hours after the day's end (GLORIA_WAIT_HOURS):
//     a push link never polls, so never sets last_poll_at, and a link whose
//     polls keep failing must not hold every day open. Orders with no link:
//     when the day is over.
//   - the other till: dayCovered() (shared/externalSales.js) on the link's
//     sync and history import; rows with no link: when the day is over.
//   - Delivery apps from their orders: once every app's report for the day
//     was read whole (appFinal()); one that never came stays open.
//   - Delivery apps from Cash Recon: once the day's Cash Recon report has an entry for a
//     delivery source that counts, or is submitted; else DELIVERY_WAIT_DAYS
//     after the day.
//
// venues: { [venue_id]: { today, timezone, currency, delivery, day_starts_at,
//   active, level } }, today the venue's trading day now (venueTradingDay());
//   delivery whether its Delivery apps count
//   (forecast_venue_settings.delivery_from_recon); day_starts_at the till's
//   day start (null: DAY_STARTS_AT), for dayStart(); active the venue's
//   is_active (the nightly run skips the others); level its forecast
//   setting's level (null without a settings row). The forecast area's
//   readers use the last three (the calendar's forecasts, F2 follow-up).

import { SOLD_FROM, gloriaDayRows } from './recipeCoverageSvc.js'
import { venueTradingDay } from './stockSvc.js'
import { appSales, appVenues, appFinal } from './deliveryAppsSvc.js'
import { tradingDay } from './loyverseSvc.js'
import { dayCovered, SYSTEMS } from '../../../shared/externalSales.js'
import { vatIncluded } from '../../../shared/orderPricing.js'
import { addDays } from '../../../shared/reports/period.js'
import { isSales } from '../../../shared/cashRecon.js'
import {
  CHANNELS, slotOf, TILL_WAIT_DAYS, TILL_TRADED_DAYS, GLORIA_WAIT_HOURS, DELIVERY_WAIT_DAYS,
} from '../../../shared/channelSales.js'

const HOUR = 3600_000

/** Every day from..to (YYYY-MM-DD, inclusive). */
export function daysBetween(from, to) {
  const out = []
  for (let d = from; d <= to && out.length < 4000; d = addDays(d, 1)) out.push(d)
  return out
}

// The half hour of the local clock, in SQL, for a timestamptz column of x and
// each venue's zone, given as { [venue_id]: zone }. The zones go in as one
// value rather than a join to venues: joined, the planner misjudged the
// venues and worked the whole subquery out once per venue (the timing run in
// docs/claude/areas/forecast.md).
const slotSql = (tx, col, zones) => {
  const at = tx`(${tx(col)} AT TIME ZONE COALESCE(${tx.json(zones)}::jsonb ->> x.venue_id::text, 'Europe/London'))`
  return tx`(EXTRACT(HOUR FROM ${at})::int * 2 + (EXTRACT(MINUTE FROM ${at})::int >= 30)::int)`
}

const n = v => (v == null ? 0 : Number(v))

/** Our till and kiosks: one row per venue, day (and slot) and channel; each check's guests counted once. */
async function tillRows(tx, tenantId, venues, from, to, { bySlot, test, zones }) {
  return tx`
    SELECT x.venue_id, x.day, x.kiosk,
           ${bySlot ? slotSql(tx, 'x.opened_at', zones) : tx`NULL::int`} AS slot,
           count(*)::int AS orders,
           sum(x.covers)::int AS covers,
           sum(x.net) FILTER (WHERE x.covers > 0)::int AS seated_pence,
           sum(x.net)::int AS sales_pence,
           sum(x.net - x.vat)::int AS ex_vat_pence,
           sum(x.net) FILTER (WHERE x.generated)::int AS test_pence
      FROM (
        SELECT c.venue_id, d.business_date::text AS day, (k.id IS NOT NULL) AS kiosk, c.id,
               COALESCE(max(c.covers), 0) AS covers, max(c.opened_at) AS opened_at,
               sum(l.net) AS net, sum(l.vat) AS vat, bool_or(c.is_generated) AS generated
        ${SOLD_FROM.till(tx, tenantId, venues, from, to, { test })}
         GROUP BY c.venue_id, d.business_date, (k.id IS NOT NULL), c.id
      ) x
     GROUP BY x.venue_id, x.day, x.kiosk ${bySlot ? tx`, 4` : tx``}`
}

/** Our own online orders: sales and orders per venue, day (and slot), with the sales per VAT rate for ex VAT. */
async function onlineRows(tx, tenantId, venues, from, to, { bySlot, zones }) {
  return tx`
    SELECT x.venue_id, x.day, x.slot, x.rate, GROUPING(x.rate) AS all_rates,
           count(DISTINCT x.order_id)::int AS orders, sum(x.sales)::int AS sales_pence
      FROM (
        SELECT x.*, ${bySlot ? slotSql(tx, 'x.at', zones) : tx`NULL::int`} AS slot
          FROM (
            SELECT o.venue_id, o.service_date::text AS day, o.id AS order_id,
                   COALESCE(o.requested_for, o.promised_at, o.placed_at) AS at,
                   COALESCE(i.vat_rate, 0)::float8 AS rate, (i.line_total_pence - i.discount_pence) AS sales
            ${SOLD_FROM.online(tx, tenantId, venues, from, to)}
          ) x
      ) x
     GROUP BY GROUPING SETS ((x.venue_id, x.day, x.slot, x.rate), (x.venue_id, x.day, x.slot))`
}

/** Another till's receipts: per venue, day (and slot) and connection (its system is looked up after). */
async function importedRows(tx, tenantId, venues, from, to, { bySlot, zones }) {
  return tx`
    SELECT x.venue_id, x.day, x.connection_id,
           ${bySlot ? slotSql(tx, 'x.at', zones) : tx`NULL::int`} AS slot,
           count(*)::int AS orders, sum(x.net)::int AS sales_pence, sum(x.net - x.tax)::int AS ex_vat_pence
      FROM (
        SELECT e.venue_id, e.business_date::text AS day, e.connection_id, e.id,
               COALESCE(e.closed_at, e.opened_at) AS at, sum(l.net_pence) AS net, sum(l.tax_pence) AS tax
        ${SOLD_FROM.imported(tx, tenantId, venues, from, to)}
         GROUP BY e.venue_id, e.business_date, e.connection_id, e.id
      ) x
     GROUP BY x.venue_id, x.day, x.connection_id ${bySlot ? tx`, 4` : tx``}`
}

/**
 * Delivery apps typed into Cash Recon (F2): per venue and day, the income
 * entries of its delivery sources that count as sales (isSales() in
 * shared/cashRecon.js, the Cash Recon rule) and are not left out of the
 * reconciliation, with VAT in (gross) and ex VAT (net); and which days have
 * such an entry or a submitted report, for the final mark.
 */
async function deliveryRows(tx, tenantId, venues, from, to) {
  const list = await tx`
    SELECT r.venue_id, r.report_date::text AS day, r.status, s.counts_as_sales,
           e.id AS entry_id, e.gross_amount::float8 AS gross, e.net_amount::float8 AS net
      FROM cash_daily_reports r
      LEFT JOIN cash_income_entries e ON e.report_id = r.id AND e.tenant_id = r.tenant_id
      LEFT JOIN cash_income_sources s ON s.id = e.source_id AND s.tenant_id = r.tenant_id
             AND s.type = 'delivery' AND s.is_active AND NOT s.exclude_from_recon
     WHERE r.tenant_id = ${tenantId} AND r.venue_id = ANY(${venues}::uuid[])
       AND r.report_date BETWEEN ${from}::date AND ${to}::date`
  const rows = new Map()
  const entered = new Set()
  for (const x of list) {
    const key = x.venue_id + '|' + x.day
    if (x.status === 'submitted') entered.add(key)
    if (x.counts_as_sales == null || !isSales({ counts_as_sales: x.counts_as_sales })) continue
    entered.add(key)
    const a = rows.get(key) || { venue_id: x.venue_id, day: x.day, channel: 'delivery', orders: null, sales_pence: 0, ex_vat_pence: 0 }
    a.sales_pence += Math.round(n(x.gross) * 100)
    a.ex_vat_pence += Math.round(n(x.net) * 100)
    rows.set(key, a)
  }
  return { rows: [...rows.values()].filter(r => r.sales_pence !== 0), entered }
}

/**
 * Sales by channel at some venues between two trading days (see the header).
 * venueIds null: every venue of the tenant (the caller narrows to what the
 * person may see with `channels`, from visibleChannels()). test: count the
 * till's generated test sales (decision D2, on while pre-production).
 */
export async function salesByChannel(tx, tenantId, {
  venueIds = null, from, to, by = 'day', test = true, channels = null, now = new Date(),
} = {}) {
  const want = new Set(channels || CHANNELS)
  const bySlot = by === 'slot'
  const venueList = await tx`
    SELECT v.id, v.timezone, v.currency, v.is_active, ps.day_starts_at, COALESCE(fs.delivery_from_recon, false) AS delivery, fs.level
      FROM venues v
      LEFT JOIN pos_settings ps ON ps.venue_id = v.id AND ps.tenant_id = v.tenant_id
      LEFT JOIN forecast_venue_settings fs ON fs.venue_id = v.id AND fs.tenant_id = v.tenant_id
     WHERE v.tenant_id = ${tenantId} ${venueIds ? tx`AND v.id = ANY(${venueIds}::uuid[])` : tx``}`
  const apps = await appVenues(tx, tenantId, venueList.map(v => v.id))
  const venues = {}
  for (const v of venueList) {
    venues[v.id] = {
      today: venueTradingDay(v, now), timezone: v.timezone || 'Europe/London', currency: v.currency || 'GBP', delivery: v.delivery === true || apps.get(v.id)?.takes === 'yes', from_recon: v.delivery === true,
      day_starts_at: v.day_starts_at || null, active: v.is_active !== false, level: v.level || null,
    }
  }
  const ids = Object.keys(venues)
  if (!ids.length || !from || !to || from > to) return { rows: [], final: {}, venues }

  const tillWanted = want.has('till') || want.has('kiosk')
  const deliveryVenues = want.has('delivery') ? ids.filter(id => venues[id].delivery) : []
  const reconVenues = deliveryVenues.filter(id => venues[id].from_recon), appIds = deliveryVenues.filter(id => !venues[id].from_recon)
  const zones = Object.fromEntries(ids.map(id => [id, venues[id].timezone]))
  const todays = ids.map(id => venues[id].today).sort()
  const tradedFrom = addDays(todays[0], -TILL_TRADED_DAYS)

  // Plans made for this range, not a generic one: postgres.js prepares each
  // query, and after five runs on a connection Postgres may keep a generic
  // plan that doesn't know how many days the range holds (one venue over 830
  // days: 2.2 s generic, 0.7 s planned for the range). For this transaction
  // only, put back at the end.
  const [{ mode }] = await tx`SELECT current_setting('plan_cache_mode') AS mode`
  await tx`SELECT set_config('plan_cache_mode', 'force_custom_plan', true)`

  const [till, online, imported, tillDays, kioskVenues, gloriaLinks, extLinks, connections, delivery] = await Promise.all([
    tillWanted ? tillRows(tx, tenantId, ids, from, to, { bySlot, test, zones }) : [],
    want.has('online') ? onlineRows(tx, tenantId, ids, from, to, { bySlot, zones }) : [],
    want.has('imported') ? importedRows(tx, tenantId, ids, from, to, { bySlot, zones }) : [],
    // The till's day rows: which dates have one, whether one is still open,
    // and whether the till traded at all lately.
    tillWanted
      ? tx`SELECT venue_id, business_date::text AS day, bool_or(closed_at IS NULL) AS open
             FROM pos_days
            WHERE tenant_id = ${tenantId} AND venue_id = ANY(${ids}::uuid[])
              AND business_date BETWEEN LEAST(${from}::date, ${tradedFrom}::date) AND GREATEST(${to}::date, ${todays[todays.length - 1]}::date)
              ${test ? tx`` : tx`AND NOT is_generated`}
            GROUP BY venue_id, business_date`
      : [],
    want.has('kiosk')
      ? tx`SELECT DISTINCT venue_id FROM pos_devices WHERE tenant_id = ${tenantId} AND kind = 'kiosk' AND venue_id = ANY(${ids}::uuid[])`
      : [],
    want.has('gloriafood')
      ? tx`SELECT venue_id, method, day_starts_at, last_poll_at, last_error_at FROM gloriafood_venue_links
            WHERE tenant_id = ${tenantId} AND venue_id = ANY(${ids}::uuid[])`
      : [],
    want.has('imported')
      ? tx`SELECT l.venue_id, l.day_starts_at, l.history_from, l.history_to, l.history_next_from, l.history_done_at,
                  c.system, c.sales_synced_to
             FROM pos_connection_venues l
             JOIN pos_connections c ON c.id = l.connection_id AND c.tenant_id = l.tenant_id
            WHERE l.tenant_id = ${tenantId} AND l.venue_id = ANY(${ids}::uuid[])`
      : [],
    want.has('imported') ? tx`SELECT id, system FROM pos_connections WHERE tenant_id = ${tenantId}` : [],
    reconVenues.length ? deliveryRows(tx, tenantId, reconVenues, from, to) : { rows: [], entered: new Set() },
  ])

  // GloriaFood: the venues with a link, or with orders even so.
  let gloria = []
  if (want.has('gloriafood')) {
    const withOrders = await tx`
      SELECT v.id AS venue_id FROM unnest(${ids}::uuid[]) AS v(id)
       WHERE EXISTS (SELECT 1 FROM gloriafood_orders g WHERE g.tenant_id = ${tenantId} AND g.venue_id = v.id)`
    const gVenues = [...new Set([...gloriaLinks.map(l => l.venue_id), ...withOrders.map(r => r.venue_id)])]
    const perVenue = await Promise.all(gVenues.map(async venueId => {
      const list = await gloriaDayRows(tx, tenantId, venueId, from, to, { items: false })
      const tz = venues[venueId].timezone
      const acc = new Map()
      for (const g of list) {
        const slot = bySlot ? slotOf(g.at, tz) : null
        const key = g.day + '|' + slot
        const a = acc.get(key) || { venue_id: venueId, day: g.day, ...(bySlot ? { slot } : {}), channel: 'gloriafood', orders: 0, sales_pence: 0, ex_vat_pence: null }
        a.orders += 1
        a.sales_pence += n(g.subtotal_pence)
        acc.set(key, a)
      }
      return { venueId, rows: [...acc.values()] }
    }))
    gloria = perVenue
  }

  // The rows, in one shape.
  const rows = []
  const withSlot = (r, o) => (bySlot ? { ...o, slot: r.slot == null ? null : Number(r.slot) } : o)
  for (const r of till) {
    const channel = r.kiosk ? 'kiosk' : 'till'
    if (!want.has(channel)) continue
    rows.push(withSlot(r, {
      venue_id: r.venue_id, day: r.day, channel, orders: n(r.orders),
      ...(r.kiosk ? {} : { covers: n(r.covers), seated_pence: n(r.seated_pence) }),
      sales_pence: n(r.sales_pence), ex_vat_pence: n(r.ex_vat_pence), test_pence: n(r.test_pence),
    }))
  }
  const onlineAt = new Map()
  for (const r of online) {
    const key = r.venue_id + '|' + r.day + '|' + r.slot
    const a = onlineAt.get(key) || withSlot(r, { venue_id: r.venue_id, day: r.day, channel: 'online', orders: 0, sales_pence: 0, ex_vat_pence: 0 })
    if (Number(r.all_rates) === 1) a.orders = n(r.orders)
    else {
      // Ex VAT per rate, with the one rule (vatIncluded()).
      const sales = n(r.sales_pence)
      a.sales_pence += sales
      a.ex_vat_pence += sales - vatIncluded(sales, r.rate)
    }
    onlineAt.set(key, a)
  }
  rows.push(...onlineAt.values())
  for (const g of gloria) rows.push(...g.rows)
  // The other till: one row per venue, day (and slot) and system, however
  // many connections of that system the venue has.
  const systemOf = new Map(connections.map(c => [c.id, c.system]))
  const importedAt = new Map()
  for (const r of imported) {
    const system = systemOf.get(r.connection_id) || null
    const key = r.venue_id + '|' + r.day + '|' + r.slot + '|' + system
    const a = importedAt.get(key) || withSlot(r, { venue_id: r.venue_id, day: r.day, channel: 'imported', system, orders: 0, sales_pence: 0, ex_vat_pence: 0 })
    a.orders += n(r.orders)
    a.sales_pence += n(r.sales_pence)
    a.ex_vat_pence += n(r.ex_vat_pence)
    importedAt.set(key, a)
  }
  rows.push(...importedAt.values())
  // Deliveroo and Just Eat orders, where they aren't read from Cash-up.
  const appWords = appIds.length ? await appFinal(tx, tenantId, appIds, from, to) : () => null
  if (appIds.length) {
    const at = new Map()
    for (const o of await appSales(tx, tenantId, appIds, from, to)) {
      const slot = bySlot ? slotOf(o.at, venues[o.venue_id].timezone) : null
      const key = o.venue_id + '|' + o.day + '|' + slot
      const a = at.get(key) || { venue_id: o.venue_id, day: o.day, ...(bySlot ? { slot } : {}), channel: 'delivery', orders: 0, sales_pence: 0, ex_vat_pence: null }
      a.orders += 1
      a.sales_pence += n(o.sales_pence)
      at.set(key, a)
    }
    rows.push(...at.values())
  }
  // Delivery apps from Cash-up: a whole day, so in the Rest of the day when split.
  for (const r of delivery.rows) rows.push(bySlot ? { ...r, slot: null } : r)

  // When each day is final.
  const days = daysBetween(from, to)
  const tillDay = new Map(tillDays.map(r => [r.venue_id + '|' + r.day, r]))
  const traded = new Set()
  for (const r of tillDays) if (r.day >= addDays(venues[r.venue_id].today, -TILL_TRADED_DAYS) && r.day <= venues[r.venue_id].today) traded.add(r.venue_id)
  const hasKiosk = new Set([...kioskVenues.map(r => r.venue_id), ...rows.filter(r => r.channel === 'kiosk').map(r => r.venue_id)])
  const gLink = new Map(gloriaLinks.map(l => [l.venue_id, l]))
  const hasGloria = new Set(gloria.map(g => g.venueId))
  const xLink = new Map(extLinks.map(l => [l.venue_id, l]))
  const hasImported = new Set([...extLinks.map(l => l.venue_id), ...rows.filter(r => r.channel === 'imported').map(r => r.venue_id)])
  const nowMs = now instanceof Date ? now.getTime() : new Date(now).getTime()

  const tillFinal = (venueId, day) => {
    const v = venues[venueId]
    if (!traded.has(venueId)) return true
    const row = tillDay.get(venueId + '|' + day)
    if (!row) return addDays(day, TILL_WAIT_DAYS) <= v.today ? true : 'Waiting for the till to send its day'
    return row.open ? "The till's day is still open" : true
  }
  // A trading day's span, worked out once per day, zone and day start
  // (tradingDay() builds date formats: slow over hundreds of days).
  const spans = new Map()
  const spanOf = (day, tz, start) => {
    const key = day + '|' + tz + '|' + start
    if (!spans.has(key)) spans.set(key, tradingDay(day, tz, start))
    return spans.get(key)
  }
  // A day this far back is past its end plus the GloriaFood wait whatever
  // the zone, day start or clock change.
  const gloriaSureDays = Math.ceil(GLORIA_WAIT_HOURS / 24) + 3
  const gloriaFinal = (venueId, day) => {
    const link = gLink.get(venueId)
    if (!link) return true
    if (day <= addDays(venues[venueId].today, -gloriaSureDays)) return true
    const end = spanOf(day, venues[venueId].timezone, link.day_starts_at || '00:00').end.getTime()
    if (nowMs >= end + GLORIA_WAIT_HOURS * HOUR) return true
    if (link.method !== 'poll') return 'Waiting a day for late GloriaFood orders'
    if (!link.last_poll_at) return "Waiting for GloriaFood's first check"
    const polled = new Date(link.last_poll_at).getTime()
    const failed = link.last_error_at != null && new Date(link.last_error_at).getTime() >= polled
    if (failed) return "GloriaFood's last check failed"
    return polled >= end ? true : "Waiting for GloriaFood's next check"
  }
  const importedFinal = (venueId, day) => {
    const link = xLink.get(venueId)
    if (!link) return true
    const span = spanOf(day, venues[venueId].timezone, link.day_starts_at || '00:00')
    const cover = {
      synced_to: link.sales_synced_to, history_from: link.history_from, history_to: link.history_to,
      history_next_from: link.history_next_from, history_done_at: link.history_done_at,
    }
    if (dayCovered(cover, span)) return true
    const name = SYSTEMS[link.system]?.label || 'The other till'
    if (!link.sales_synced_to) return name + ' has not synced yet'
    const synced = new Date(link.sales_synced_to)
    if (synced.getTime() < span.end.getTime()) return name + ' not synced past ' + clockWords(synced, venues[venueId].timezone, day)
    return name + "'s history import hasn't reached this day"
  }

  const deliveryFinal = (venueId, day) => {
    if (delivery.entered.has(venueId + '|' + day)) return true
    return addDays(day, DELIVERY_WAIT_DAYS) <= venues[venueId].today ? true : 'Waiting for the delivery apps in Cash-up'
  }

  const final = {}
  for (const venueId of ids) {
    const v = venues[venueId]
    const list = []
    if (want.has('till')) list.push(['till', tillFinal])
    if (want.has('kiosk') && hasKiosk.has(venueId)) list.push(['kiosk', tillFinal])
    if (want.has('online')) list.push(['online', () => true])
    if (want.has('gloriafood') && hasGloria.has(venueId)) list.push(['gloriafood', gloriaFinal])
    if (want.has('imported') && hasImported.has(venueId)) list.push(['imported', importedFinal])
    if (reconVenues.includes(venueId)) list.push(['delivery', deliveryFinal])
    if (appIds.includes(venueId)) list.push(['delivery', appWords])
    final[venueId] = {}
    for (const day of days) {
      const marks = {}
      for (const [ch, rule] of list) {
        const mark = day > v.today ? 'not yet' : day === v.today ? 'so far' : rule(venueId, day)
        if (mark != null) marks[ch] = mark // null: the channel wasn't read that day
      }
      final[venueId][day] = marks
    }
  }
  await tx`SELECT set_config('plan_cache_mode', ${mode}, true)`
  return { rows, final, venues }
}

/** A sync's time in the venue's zone: "14:00" on the day itself, else "14 Dec 14:00". */
function clockWords(at, timeZone, day) {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone, day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
  const p = Object.fromEntries(f.formatToParts(at).map(x => [x.type, x.value]))
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
  return ymd === day ? `${p.hour}:${p.minute}` : `${p.day} ${p.month} ${p.hour}:${p.minute}`
}
