// src/services/stockForecastSvc.js
//
// The forecast and the suggested order at a venue (inventory phase 9a,
// migrations 319 and 320; docs/INVENTORY.md 9). The rules are
// shared/forecast.js; this file reads what they need, in the caller's
// transaction:
//
//   - usage history: the trading days the usage job worked out in the last
//     FORECAST_WEEKS weeks before today (stock_usage_marks) and what sales
//     took off each item on them (stock_usage_days), and today's so far;
//   - covers: the venue's bookings (the bookings area's, read only, through
//     bookingRows(), cancelled ones left out here) for the window and the
//     same weekdays before it, by their trading day (the till's day start,
//     04:00 when none is set), with when each was made, so booked so far is
//     compared with what had been booked as far ahead before
//     (bookedCovers()), over the weeks since the venue's first booking was
//     made;
//   - on hand (the stock area's loadStockOnHand()) and on order: placed
//     purchase orders not yet received at the venue (to send or sent) whose
//     delivery day is before the delivery after next, an order's own left out;
//   - the group's buffer (stock_settings.buffer_pct).
//
//   loadBuffer(tx, tenantId)                                   the buffer %
//   loadHistory(tx, tenantId, venueId, itemIds, today)         { marked, usage, usedToday }
//   bookingRows(tx, tenantId, venueId, from, to, { timezone, day_starts_at })   every booking by trading day,
//                                                              cancelled too (also the sales forecast's)
//   loadCovers(tx, tenantId, venueId, days, { timezone, day_starts_at, now })   Map day -> { booked, usual }
//   loadIncoming(tx, tenantId, venueId, itemIds, { exceptOrderId })   Map item -> [{ day | null, qty, from }]
//   loadOtherMoves(tx, tenantId, venueId, itemIds, days, { timezone, day_starts_at })   Map item -> waste and transfers out by trading day
//   venuePars(tx, tenantId, venueId, itemIds)                  Map item -> the highest par on the venue's active lists
//   usageAhead(tx, tenantId, { venueId, ids, days, now })      what sales will use of some items on the days ahead
//   suggestFor(tx, tenantId, { venue, supplier, items, deliveryDate, orderId, now })
//   supplierItems(tx, tenantId, venue, supplierId, { today })  what a supplier sells the venue that it orders or sales use
//
// Days are trading days; a forecast never reads the clock itself: `now` is
// passed in (a test pins it), and today is venueToday() at that moment.
//
// Since 23 Dec 2026 (inventory.forecast-better) the days ahead are worked from
// the sales forecast (salesOutlookFor(), the forecast area's one
// implementation), with covers only where it has no figure; days the venue was
// closed are no history, days it will be closed use nothing; waste and
// transfers out are added; and what is on its way (placed orders and
// transfers in, loadIncoming()) counts when it arrives in time.

import { venueToday } from './stockUsageSvc.js'
import { loadStockOnHand, loadStockMoves, venueTradingDay, DAY_STARTS_AT } from './stockSvc.js'
import { resolveQuotes } from './purchasingSvc.js'
import { itemMerges, withMerged, nowItem } from './itemMerges.js'
import { salesOutlookFor } from './salesForecastSvc.js'
import { openDatesOrNull } from './openDays.js'
import { askedFor, isCentralKitchen, suppliedTo } from './stockKitchenSvc.js'
import {
  historyDays, windowDays, bookedCovers, coversFactor, forecastUsage, suggestedOrder, deliveryAfter, bufferPct, FORECAST_WEEKS,
  salesOutlook, otherUse, arrivingBefore, OTHER_USE_KINDS,
} from '../../../shared/forecast.js'
import { addDays, weekdayOf, packLabel } from '../../../shared/procurement.js'

const round4 = n => Math.round(Number(n) * 10000) / 10000

/** The group's buffer on top of the forecast, in % (10 when nothing is saved). */
export async function loadBuffer(tx, tenantId) {
  const [s] = await tx`SELECT buffer_pct::float8 AS buffer_pct FROM stock_settings WHERE tenant_id = ${tenantId}`
  return bufferPct(s?.buffer_pct ?? null)
}

/**
 * What sales took off the items over the weeks the forecast looks back over:
 * marked = the days the usage job worked out then (a day with none of an item
 * taken off is that item's 0), usage = Map item -> { day: qty }, channels =
 * Map item -> { day: { channel: qty } }, and today's
 * so far (Map item -> qty: up to the job's last run).
 */
export async function loadHistory(tx, tenantId, venueId, itemIds, today) {
  const days = historyDays(today)
  const from = days[0], to = days[days.length - 1]
  if (!itemIds.length) return { marked: [], usage: new Map(), channels: new Map(), usedToday: new Map() }
  // What sales took of an item merged into one of these is its history too (migration 410).
  const merges = await itemMerges(tx, tenantId)
  if (merges.length) itemIds = withMerged(merges, itemIds)
  const [marks, sales, now, prep] = await Promise.all([
    tx`SELECT day::text AS day FROM stock_usage_marks
        WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND day BETWEEN ${from}::date AND ${to}::date`,
    tx`SELECT item_id, day::text AS day, qty_base::float8 AS qty, channels FROM stock_usage_days
        WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND item_id = ANY(${itemIds}::uuid[])
          AND day BETWEEN ${from}::date AND ${to}::date`,
    tx`SELECT item_id, qty_base::float8 AS qty FROM stock_usage_days
        WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND item_id = ANY(${itemIds}::uuid[]) AND day = ${today}::date`,
    // What went into prep batches kept as stock is what the kitchen uses of an ingredient, as sales took it before.
    tx`SELECT x.item_id, p.day::text AS day, sum(x.qty_base)::float8 AS qty FROM stock_production_items x
         JOIN stock_production p ON p.id = x.production_id AND p.tenant_id = x.tenant_id
        WHERE x.tenant_id = ${tenantId} AND p.venue_id = ${venueId} AND p.undone_at IS NULL AND x.item_id = ANY(${itemIds}::uuid[])
          AND p.day BETWEEN ${from}::date AND ${today}::date GROUP BY 1, 2`,
  ])
  const rows = [...sales, ...prep.filter(r => r.day <= to)]
  const usage = new Map(), channels = new Map()
  for (const r of rows) {
    const id = nowItem(merges, r.item_id)
    if (!usage.has(id)) { usage.set(id, {}); channels.set(id, {}) }
    const u = usage.get(id), c = channels.get(id)
    u[r.day] = round4((u[r.day] || 0) + r.qty)
    const day = (c[r.day] ||= {})
    for (const [k, v] of Object.entries(r.channels || {})) day[k] = round4((day[k] || 0) + Number(v || 0))
  }
  const usedToday = new Map()
  for (const r of [...now, ...prep.filter(r => r.day === today)]) usedToday.set(nowItem(merges, r.item_id), round4((usedToday.get(nowItem(merges, r.item_id)) || 0) + r.qty))
  return { marked: marks.map(m => m.day), usage, channels, usedToday }
}

/**
 * Every booking at a venue on the trading days from..to (inclusive), cancelled
 * ones too: [{ day, covers, created_at, status, source }]. The day is the
 * booking's start in the venue's zone less the day start (the till's, 04:00
 * when none is given): a booking at 01:00 is the trading day before's. Which
 * count is the caller's: loadCovers() leaves cancelled ones out; the sales
 * forecast counts every one made by a point, cancelled or not, and leaves
 * walk-ins (source 'walk_in') out.
 */
export async function bookingRows(tx, tenantId, venueId, from, to, { timezone, day_starts_at } = {}) {
  const tz = timezone || 'Europe/London'
  const start = day_starts_at || DAY_STARTS_AT
  return tx`
    SELECT ((b.starts_at AT TIME ZONE ${tz}) - ${start}::time::interval)::date::text AS day, b.covers, b.created_at,
           b.status::text AS status, b.source
      FROM bookings b
     WHERE b.tenant_id = ${tenantId} AND b.venue_id = ${venueId}
       AND b.starts_at >= ((${from}::date + ${start}::time)::timestamp AT TIME ZONE ${tz})
       AND b.starts_at <  ((${to}::date + 1 + ${start}::time)::timestamp AT TIME ZONE ${tz})
     ORDER BY b.starts_at, b.id`
}

/**
 * Covers booked for each day and the usual by the same point (bookedCovers()),
 * from the venue's bookings that aren't cancelled (bookingRows()), by trading
 * day. The usual counts only the weeks the venue was already taking bookings:
 * since its first booking was made (any booking, cancelled too, for any day).
 * closed: past days the venue was closed, which say nothing about the usual.
 */
export async function loadCovers(tx, tenantId, venueId, days, { timezone, day_starts_at, now, closed = new Set() }) {
  if (!days.length) return new Map()
  const first = addDays(days[0], -7 * FORECAST_WEEKS), last = days[days.length - 1]
  const [rows, [started]] = await Promise.all([
    bookingRows(tx, tenantId, venueId, first, last, { timezone, day_starts_at }),
    tx`SELECT min(created_at) AS since FROM bookings WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`,
  ])
  return bookedCovers(rows.filter(b => b.status !== 'cancelled'), {
    days, now, since: started?.since ?? null,
    compareDays: day => Array.from({ length: FORECAST_WEEKS }, (_, i) => addDays(day, -7 * (i + 1))).filter(d => !closed.has(d)),
  })
}

/**
 * What is on its way to the venue for the items, each with the day it
 * arrives, in the item's base unit: placed purchase orders to send or sent
 * there and not received, on their delivery day (late ones too: they are
 * still coming; lines of another unit left out, as on hand reads
 * deliveries), and transfers sent to it not all received yet (day null: on
 * the road now). A restaurant order's own purchase orders are left out.
 * arrivingBefore() (shared/forecast.js) says what comes in time: the
 * suggested order and the order form's up to par both read this.
 * -> Map item -> [{ day, qty, from: 'order' | 'transfer' }]
 */
export async function loadIncoming(tx, tenantId, venueId, itemIds, { exceptOrderId = null, exceptAskId = null } = {}) {
  if (!itemIds.length) return new Map()
  const [orders, transfers, asked] = await Promise.all([
    tx`
    SELECT pl.item_id, po.delivery_date::text AS day, sum(pl.qty * pl.pack_base_qty)::float8 AS qty
      FROM purchase_order_lines pl
      JOIN purchase_orders po ON po.id = pl.po_id AND po.tenant_id = pl.tenant_id
      JOIN inv_items i ON i.id = pl.item_id AND i.tenant_id = pl.tenant_id
     WHERE pl.tenant_id = ${tenantId} AND po.venue_id = ${venueId} AND po.status IN ('to_send', 'sent') AND NOT po.no_order
       AND pl.item_id = ANY(${itemIds}::uuid[]) AND pl.qty > 0 AND pl.pack_base_qty > 0 AND pl.base_unit = i.base_unit
       AND (${exceptOrderId}::uuid IS NULL OR po.supply_order_id IS DISTINCT FROM ${exceptOrderId}::uuid)
     GROUP BY pl.item_id, po.delivery_date`,
    tx`
    SELECT l.item_id, sum(GREATEST(l.qty_base - COALESCE((
             SELECT sum(rl.qty_base) FROM stock_transfer_receipt_lines rl WHERE rl.line_id = l.id AND rl.tenant_id = l.tenant_id), 0), 0))::float8 AS qty
      FROM stock_transfer_lines l
      JOIN stock_transfers t ON t.id = l.transfer_id AND t.tenant_id = l.tenant_id
     WHERE l.tenant_id = ${tenantId} AND t.to_venue_id = ${venueId} AND t.status = 'sent' AND l.item_id = ANY(${itemIds}::uuid[])
     GROUP BY l.item_id`,
    // Asked for from a central kitchen and not sent yet, on its day (migration 420); once sent it is the transfer's.
    venueToday(tx, tenantId, venueId).then(({ today }) => askedFor(tx, tenantId, venueId, itemIds, { today, exceptAskId })),
  ])
  const out = new Map()
  const add = (id, x) => { if (x.qty > 0) out.set(id, [...(out.get(id) || []), x]) }
  for (const r of orders) add(r.item_id, { day: r.day, qty: round4(r.qty), from: 'order' })
  for (const r of transfers) add(r.item_id, { day: null, qty: round4(r.qty), from: 'transfer' })
  for (const [id, list] of asked) for (const a of list) add(id, { day: a.day, qty: a.qty, from: 'kitchen' })
  return out
}

/** Waste and transfers out of the items on some trading days (otherUse()'s moves): Map item -> [{ day, kind, qty_base }]. */
export async function loadOtherMoves(tx, tenantId, venueId, itemIds, days, { timezone, day_starts_at }) {
  if (!itemIds.length || !days.length) return new Map()
  const from = new Date(Date.parse(days[0] + 'T00:00:00Z') - 86400000), to = new Date(Date.parse(days[days.length - 1] + 'T00:00:00Z') + 3 * 86400000)
  const wanted = new Set(days)
  const moves = await loadStockMoves(tx, tenantId, { venueIds: [venueId], itemIds, from, to, kinds: ['waste', 'transfer'] })
  // A transfer cancelled after it went came back (its transfer_in here has the same document): it was no use.
  const backOf = m => m.source?.id + '|' + m.item_id
  const cameBack = new Map()
  for (const m of moves) if (m.kind === 'transfer_in') cameBack.set(backOf(m), (cameBack.get(backOf(m)) || 0) + m.qty_base)
  const out = new Map()
  for (const m of moves) {
    if (!OTHER_USE_KINDS.includes(m.kind)) continue
    const day = venueTradingDay({ timezone, day_starts_at }, new Date(m.at))
    if (wanted.has(day)) out.set(m.item_id, [...(out.get(m.item_id) || []), { day, kind: m.kind, qty_base: m.kind === 'transfer_out' ? m.qty_base + (cameBack.get(backOf(m)) || 0) : m.qty_base }])
  }
  return out
}

/** Transfers out counted as use, day by day, and taken out of the other moves so they count once. */
function sentAsUse(history, others, today) {
  for (const [id, moves] of others) {
    for (const m of moves) {
      if (m.kind !== 'transfer_out' || !(m.qty_base < 0)) continue
      if (m.day === today) { history.usedToday.set(id, round4((history.usedToday.get(id) || 0) - m.qty_base)); continue }
      if (!history.usage.has(id)) history.usage.set(id, {})
      const u = history.usage.get(id)
      u[m.day] = round4((u[m.day] || 0) - m.qty_base)
    }
    others.set(id, moves.filter(m => m.kind !== 'transfer_out'))
  }
}

/** Those of some days that a dated closure or a day's own opening times say about (not the weekly schedule). -> Set of days */
async function datedClosures(tx, tenantId, venueId, days) {
  if (!days.length) return new Set()
  const rows = await tx`
    SELECT d::text AS day FROM unnest(${days}::date[]) AS d
     WHERE EXISTS (SELECT 1 FROM schedule_exceptions e WHERE e.tenant_id = ${tenantId} AND e.venue_id = ${venueId} AND d BETWEEN e.date_from AND e.date_to)
        OR EXISTS (SELECT 1 FROM schedule_date_overrides o WHERE o.tenant_id = ${tenantId} AND o.venue_id = ${venueId} AND o.override_date = d)`
  return new Set(rows.map(r => r.day))
}

/** Each item's par at the venue: the highest on the venue's active order lists (as the Stock page reads it). */
export async function venuePars(tx, tenantId, venueId, itemIds) {
  if (!itemIds.length) return new Map()
  const rows = await tx`
    SELECT li.item_id, max(p.par_base)::float8 AS par
      FROM order_list_pars p
      JOIN order_list_items li ON li.id = p.list_item_id AND li.tenant_id = p.tenant_id
      JOIN order_lists l ON l.id = li.list_id AND l.tenant_id = li.tenant_id AND l.is_active
     WHERE p.tenant_id = ${tenantId} AND p.venue_id = ${venueId} AND p.par_base IS NOT NULL AND li.item_id = ANY(${itemIds}::uuid[])
     GROUP BY li.item_id`
  return new Map(rows.map(r => [r.item_id, r.par]))
}

/**
 * What sales will use of some items at a venue on the days ahead, one reading
 * for everything that plans by it (the suggested order here, the prep list's
 * suggested amounts in prepListSvc.js). days: trading days from today on, or
 * later.
 * -> { today, whole (the venue's history for the rules), outlook: Map day -> the sales forecast's | { closed } | null,
 *      covers: Map day -> { booked, usual }, forecastOf({ item_id, base_unit, since }) -> forecastUsage() }
 */
export async function usageAhead(tx, tenantId, { venueId, ids, days, now = new Date() }) {
  const { today, timezone, day_starts_at } = await venueToday(tx, tenantId, venueId, now)
  const back = historyDays(today)
  const [history, sales, open, others, kitchen] = await Promise.all([
    loadHistory(tx, tenantId, venueId, ids, today),
    salesOutlookFor(tx, tenantId, { venueId, days, from: back[0], to: back[back.length - 1], now }),
    openDatesOrNull(tx, tenantId, venueId, days),
    loadOtherMoves(tx, tenantId, venueId, ids, [...back, today], { timezone, day_starts_at }),
    isCentralKitchen(tx, tenantId, venueId),
  ])
  // A central kitchen uses what it sends: a thing only passed on would read as never used.
  if (kitchen) sentAsUse(history, others, today)
  // A past day that sold nothing on any channel was closed (the sales forecast's rule), once the venue
  // has sold anything in those weeks: it is no history. Closed ahead is what the opening times say now.
  const real = new Set(sales.traded)
  const traded = d => real.has(d)
  // Not at a central kitchen: it may sell nothing, and it cooks on days it is closed. Each weekday's own usual stands there.
  const closed = new Set(!kitchen && back.some(traded) ? back.filter(d => !traded(d)) : [])
  const marked = history.marked.filter(d => !closed.has(d))
  const openSet = open ? new Set(open) : null
  // The opening times are the booking schedule's: a weekday switched off there that sold in those weeks
  // (takeaway, the till) isn't closed. A date closed on purpose is, whatever its weekday did.
  const soldOn = new Set(back.filter(traded).map(weekdayOf))
  const doubtful = openSet ? days.filter(d => !openSet.has(d) && soldOn.has(weekdayOf(d))) : []
  const onPurpose = await datedClosures(tx, tenantId, venueId, doubtful)
  for (const d of doubtful) if (!onPurpose.has(d)) openSet.add(d)
  const outlook = new Map(days.map(d => {
    if (kitchen) return [d, null]
    const isClosed = openSet ? !openSet.has(d) : !!sales.ahead[d]?.closed
    // A run kept before the opening times changed had the day closed: covers stand for it.
    return [d, isClosed ? { closed: true } : sales.ahead[d]?.closed ? null : sales.ahead[d]]
  }))
  const covers = kitchen ? new Map() : await loadCovers(tx, tenantId, venueId, days, { timezone, day_starts_at, now, closed })
  const whole = { marked, sales: sales.sold, today }
  const forecastOf = it => {
    // since: a batch has history of its own from when it was kept; before that its ingredients were used.
    const own = { ...whole, ...(it.since ? { marked: marked.filter(d => d >= it.since) } : {}), usage: history.usage.get(it.item_id) || {}, channels: history.channels.get(it.item_id) || {} }
    return forecastUsage({
      history: own,
      other: otherUse(others.get(it.item_id), own),
      days: days.map(d => ({ day: d, covers: covers.get(d) || null, sales: outlook.get(d) || null, used: d === today ? history.usedToday.get(it.item_id) ?? 0 : null })),
      unit: it.base_unit, todayDay: today,
    })
  }
  return { today, whole, outlook, covers, forecastOf }
}

/**
 * The suggested order for a supplier at a venue (suggestedOrder() per item):
 * supplier = loadSuppliersForVenue()'s row for the venue (its delivery days
 * and next delivery there); items = [{ item_id, name, base_unit, quote
 * (the price it is ordered on, of this supplier), par_base }]. The order
 * arrives on `deliveryDate` (the supplier's next delivery when not given)
 * and has to last until the delivery after it. orderId: a restaurant order
 * whose own purchase orders aren't on order for it.
 * -> { supplier_id, supplier_name, today, next_delivery, after, window: { from, to, days },
 *      buffer_pct, covers: [{ day, pct, words }] (booked against the usual, on days worked from covers),
 *      outlook: [{ day, pct, words, closed }] (the sales forecast against the usual: shares, no pounds), lines: [...] }
 */
export async function suggestFor(tx, tenantId, { venue, supplier, items, deliveryDate = null, orderId = null, exceptAskId = null, now = new Date() }) {
  const { today } = await venueToday(tx, tenantId, venue.id, now)
  const next = deliveryDate || supplier.next_delivery
  const after = deliveryAfter(supplier, next)
  const days = windowDays(today, after)
  const ids = items.map(i => i.item_id)
  const [{ outlook, covers, whole, forecastOf }, hand, incoming, buffer] = await Promise.all([
    usageAhead(tx, tenantId, { venueId: venue.id, ids, days, now }),
    ids.length ? loadStockOnHand(tx, tenantId, { venueIds: [venue.id], itemIds: ids }) : [],
    loadIncoming(tx, tenantId, venue.id, ids, { exceptOrderId: orderId, exceptAskId }),
    loadBuffer(tx, tenantId),
  ])
  const handOf = new Map(hand.map(h => [h.item_id, h.on_hand]))
  const lines = items.map(it => {
    const forecast = forecastOf(it)
    const coming = arrivingBefore(incoming.get(it.item_id), after)
    const stock = { on_hand: handOf.get(it.item_id) ?? null, on_order: coming.in_time, later: coming.later }
    const s = suggestedOrder({ forecast, par_base: it.par_base ?? null, stock, quote: it.quote, buffer_pct: buffer, unit: it.base_unit, after })
    return {
      item_id: it.item_id, name: it.name, base_unit: it.base_unit, par_base: it.par_base ?? null,
      quote_id: it.quote?.id ?? null, pack_label: it.quote ? it.quote.pack_label || packLabel(it.quote) : null,
      ...s,
      days: forecast.days.map(d => ({ day: d.day, usual: d.usual, how: d.how, from: d.from, covers_pct: d.covers_pct, sales_pct: d.sales_pct, qty: d.qty, used: d.used, rest: d.rest })),
    }
  })
  const out = new Map(days.map(d => [d, salesOutlook(whole, d, outlook.get(d))]))
  return {
    supplier_id: supplier.id, supplier_name: supplier.name, today, next_delivery: next, after,
    window: { from: today, to: after, days }, buffer_pct: buffer,
    // Covers are said only for days worked from them: the sales forecast has the bookings in it already.
    covers: days.map(d => {
      const f = out.get(d).pct != null || out.get(d).closed ? { pct: null, words: null } : coversFactor(covers.get(d) || {})
      return { day: d, pct: f.pct, words: f.words }
    }),
    outlook: days.map(d => ({ day: d, ...out.get(d) })),
    lines,
  }
}

/**
 * What a supplier sells the venue that the venue orders or sales use: items
 * whose usual price at the venue (chooseQuote()) is this supplier's and that
 * are on one of the venue's active order lists, or that sales or prep batches used in the
 * weeks the forecast looks back over. -> [{ item_id, name, base_unit, quote, par_base }]
 */
export async function supplierItems(tx, tenantId, venue, supplierId, { today }) {
  const from = historyDays(today)[0]
  const all = await tx`
    SELECT DISTINCT i.id AS item_id, i.name, i.base_unit
      FROM inv_items i
      JOIN inv_quotes q ON q.item_id = i.id AND q.tenant_id = i.tenant_id AND q.supplier_id = ${supplierId} AND q.is_active
     WHERE i.tenant_id = ${tenantId} AND i.is_active
       AND (EXISTS (SELECT 1 FROM order_list_items li
                      JOIN order_lists l ON l.id = li.list_id AND l.tenant_id = li.tenant_id AND l.is_active
                      JOIN order_list_venues lv ON lv.list_id = l.id AND lv.tenant_id = l.tenant_id AND lv.venue_id = ${venue.id}
                     WHERE li.item_id = i.id AND li.tenant_id = i.tenant_id)
            OR EXISTS (SELECT 1 FROM stock_usage_days u
                        WHERE u.tenant_id = i.tenant_id AND u.venue_id = ${venue.id} AND u.item_id = i.id AND u.day >= ${from}::date)
            OR EXISTS (SELECT 1 FROM stock_production_items x JOIN stock_production p ON p.id = x.production_id AND p.tenant_id = x.tenant_id
                        WHERE x.tenant_id = i.tenant_id AND x.item_id = i.id AND p.venue_id = ${venue.id} AND p.undone_at IS NULL AND p.day >= ${from}::date)
            -- What a central kitchen supplies it uses by sending it.
            OR EXISTS (SELECT 1 FROM central_kitchen_items ck JOIN central_kitchens k ON k.id = ck.kitchen_id AND k.tenant_id = ck.tenant_id
                        WHERE ck.tenant_id = i.tenant_id AND ck.item_id = i.id AND k.venue_id = ${venue.id} AND k.is_active))`
  // What a central kitchen supplies here is asked for from it, never ordered as well.
  const supplied = await suppliedTo(tx, tenantId, venue.id, all.map(r => r.item_id))
  const rows = all.filter(r => !supplied.has(r.item_id))
  if (!rows.length) return []
  const ids = rows.map(r => r.item_id)
  const [{ picks }, pars] = await Promise.all([resolveQuotes(tx, tenantId, venue.id, ids), venuePars(tx, tenantId, venue.id, ids)])
  return rows
    .map(r => ({ ...r, quote: picks.get(r.item_id)?.quote || null, par_base: pars.get(r.item_id) ?? null }))
    .filter(r => r.quote?.supplier_id === supplierId)
    .sort((a, b) => a.name.localeCompare(b.name))
}
