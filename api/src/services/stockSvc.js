// src/services/stockSvc.js
//
// Stock read from its documents (inventory phase 4a, migrations 305 to 307;
// docs/INVENTORY.md 6.1): every delivery, approved count and adjustment of
// an item at a venue is a move, and on hand is the item's last approved
// count plus every move after it, by the one rule stockOnHand() in
// shared/stock.js. Nothing stores a stock level. Read by the Stock page
// (routes/stock.js, routes/stockCounts.js), the report subjects (reports/
// work/stock.js), Pepper's stock tools (through the routes) and Today.
//
// A move: { venue_id, item_id, at, kind, qty_base, cost_per_base, source:
// { type, id, label }, by }. qty_base is in the item's base unit; a count's
// is what was counted (it sets the quantity), every other's is signed.
// cost_per_base is pounds per base unit at the time: the price paid for a
// delivery (the invoice's, else the price ordered at), the weighted average
// paid at the venue just before the move for the rest, carried through the
// ledger (paidLedger() in shared/stock.js: deliveries and transfers in weigh
// by what was on hand, a return goes out at what it was credited), else the
// last paid (inventory.paid-cost-follows-stock). Costs are only worked out when asked for
// (`costs: true`); values need Costing view, which the routes check.
//
// Items merged into another (migration 410) are followed here too: mergeMoves().
//
// MOVE_SOURCES is the list of where moves come from. Phase 4b (migration
// 308) added waste: each logged entry's items taken off at its moment, and
// each till void marked wasted (pos_check_lines.void_waste, generated test
// sales left out: D10) broken into items through the recipe its dish uses
// there, read from the till (loadWastedVoids()), never copied as waste, its
// breakdown kept the first time it is read (migration 310; D9);
// and transfers between venues (migration 309): each line's moves by
// transferLineMoves() in shared/stock.js (out of the sender when sent, what
// didn't arrive lost in transit, in at the receiver when received, back at
// the sender when cancelled), valued at the sender's average when sent.
// Phase 5 (migration 311) added usage from sales: each item's use on each of
// the venue's trading days (stock_usage_days, worked out by the job
// jobs/stock-usage.js through services/stockUsageSvc.js), one move per item
// per day at the day's last sale, with how much came from each channel.
// Phase 6a (migration 312) added late sales on a closed day (stock_usage_late:
// what reached a day of a closed period after it was closed), at the day's
// last sale, marked `late` (variance counts it in the period it landed in).
// Phase 9b (migration 321) added returns to the supplier (purchasing's
// purchase_returns): each line of a return not cancelled taken off at the
// moment the return was made, at the price paid for it (like a delivery's,
// so its value needs purchasing prices: MOVE_KINDS' paid); variance's
// returns term reads these same moves (shared/variance.js).
//
//   MOVE_SOURCES, SALES_COUNTED, salesTakenOff(tx, tenantId, venueIds) (up to when
//   sales are taken off at each venue: the last run), salesNote(state, timezone)
//   loadStockMoves(tx, tenantId, { venueIds, itemIds, from, to, kinds, costs, exceptCountId })
//   loadStockOnHand(tx, tenantId, { venueIds, itemIds, allItems, at, exceptCountId })
//     -> [{ venue_id, item_id, ...stockOnHand() }]: every active item at each
//        venue with allItems, else only items with a move there
//   itemCostsAt(tx, tenantId, venueId, itemIds, at) -> Map(item_id -> pounds per base unit
//        at that moment; now when at is left out: the stock value)
//   costLookup(tx, tenantId, venueIds, itemIds, to) -> (venueId, itemId, at) -> pounds per base unit
//   loadCountItems(tx, tenantId, itemIds) -> Map(item_id -> item with `units`
//        (countUnits(): standard, its own, its packs) and `default_unit`)
//   loadStockSettings(tx, tenantId), loadVenueSettings(tx, tenantId, venueId) (its rota, wave 6:
//   venueRota()) 
//   countScope(tx, tenantId, count) -> the items a count covers, by area
//   Waste (phase 4b): ensureWasteReasons(tx, tenantId) (the starting list, once
//   a group), loadWasteReasons(tx, tenantId), venueDay(tx, tenantId, venueId, at)
//   (the venue's trading day at a moment: the till's day start, else 04:00,
//   by venueTradingDay(venue, at), the one rule for it over a venue row read
//   with pos_settings.day_starts_at: venueToday() and the food cost week use it too),
//   wasteCtx(tx, tenantId) (the cost engine's ctx for breaking dishes and
//   batches into items), loadWastedVoids(tx, tenantId, { venueIds, from, to,
//   days, ctx, stale, since }) (the till's voids marked wasted, with their
//   items: kept in stock_void_waste the first time, migration 310),
//   sweepVoidWaste(log) (jobs/stock-voids.js: keeps new voids' items within minutes)
//   saveMark(body), savedBefore(tx, tenantId, table, venueId, mark), changedSince(id, said, instead): a save
//   sent again after a lost answer (migration 410) makes no second record
//   stockPerson(req), who(req): the person a stock document (or purchasing's suggested_by)
//   is kept under: the PIN person on a shared device, else the account (routes/stock.js re-exports them)

import { createHash } from 'node:crypto'
import { systemSql, withSystem, withTenant } from '../config/db.js'
import { wholeGroup } from '../config/venueLimit.js'
import { httpError } from '../middleware/error.js'
import { stockOnHand, countUnits, defaultCountUnit, voidReason, transferLineMoves, paidLedgers, WASTE_REASON_SEEDS } from '../../../shared/stock.js'
import { itemsOf } from '../../../shared/stockItems.js'
import { varianceSettings } from '../../../shared/variance.js'
import { bufferPct } from '../../../shared/forecast.js'
import { itsName } from '../../../shared/procurement.js'
import { returnNumberLabel, RETURN_REASONS } from '../../../shared/returns.js'
import { businessDate } from '../../../shared/pos/reports.js'
import { loadCostItems } from './costingSvc.js'
import { coverageCtx } from './recipeCoverageSvc.js'
import { itemMerges, withMerged, nowItem, ctxBefore } from './itemMerges.js'
import { loadHolds, heldAt } from './stockBatchSvc.js'

export const SALES_COUNTED = true
// A venue's trading day starts at its till's day start, else at 04:00 (the till's own default).
export const DAY_STARTS_AT = '04:00'

/**
 * The person who does it, as the stock documents keep them (counted_by,
 * submitted_by, approved_by, adjusted_by, an area's done by): the person,
 * never only the account (core's rule for shared devices). On a shared
 * device that is the office PIN person switched in, kept by their own
 * sign-in email (users.email), so what they do there and from their own
 * login reads the same and the second person rule compares like with like;
 * else the signed-in account's email (its sub when the token has none).
 * { by, ref, ids }: `by` is what is written, `ref` the person as a reference
 * that outlives a changed email (user:<users.id>, or staff:<id> for a till PIN
 * person; wave 6, kept beside `by` on counts), `ids` every form this person's
 * name takes in what was written before (email, sub and ref), for approvalProblem().
 * Read once a request.
 */
export async function stockPerson(req) {
  if (req.stockPerson) return req.stockPerson
  let by
  let ids
  let ref = null
  if (req.acting) {
    const [u] = req.acting.userId
      ? await withTenant(req.tenantId, tx => tx`SELECT email FROM users WHERE id = ${req.acting.userId} AND tenant_id = ${req.tenantId} LIMIT 1`)
      : []
    by = u?.email || req.acting.sub || req.acting.name || null
    // Wave 6 (inventory.stock-person): the person as a reference that outlives a changed email,
    // an office PIN person's users.id or a till PIN person's staff id.
    ref = req.acting.userId ? 'user:' + req.acting.userId : req.acting.staffId ? 'staff:' + req.acting.staffId : null
    ids = [u?.email, req.acting.sub, by, ref]
  } else {
    by = req.user?.email ?? req.user?.sub ?? null
    const [u] = req.user?.sub && req.tenantId
      ? await withTenant(req.tenantId, tx => tx`SELECT id FROM users WHERE auth0_user_id = ${req.user.sub} AND tenant_id = ${req.tenantId} LIMIT 1`)
      : []
    ref = u ? 'user:' + u.id : null
    ids = [req.user?.email, req.user?.sub, ref]
  }
  req.stockPerson = { by, ref, ids: [...new Set(ids.filter(Boolean))] }
  return req.stockPerson
}

/** Who did it, as the stock documents keep it (stockPerson()'s `by`). */
export const who = async req => (await stockPerson(req)).by

const DAY = 86400000
const ts = v => (v == null ? null : v instanceof Date ? v : new Date(v))
const cutOf = (tx, { venueIds, itemIds, from, to }, venueCol, itemCol, atCol) => tx`
  ${venueIds ? tx`AND ${tx(venueCol)} = ANY(${venueIds}::uuid[])` : tx``}
  ${itemIds ? tx`AND ${tx(itemCol)} = ANY(${itemIds}::uuid[])` : tx``}
  ${from ? tx`AND ${tx(atCol)} >= ${ts(from)}` : tx``}
  ${to ? tx`AND ${tx(atCol)} <= ${ts(to)}` : tx``}`

const COUNT_LABEL = { full: 'Full count', key: 'Key items count' }

// ── Where moves come from ─────────────────────────────────────────────

/**
 * Deliveries booked in at the venue: received packs x the line's own pack size (never today's quote's).
 * Wave 6 (inventory.count-moment): a delivery booked in while a count was being taken there, of an
 * item that count's sheet counted after it was booked in (a line saved later, not a zero confirmed
 * at the submit), was on the shelf when it was counted: it sits at the count's moment, inside the
 * count, so it isn't counted twice. Only while the count was first being taken (booked before its
 * first submit): a line fixed after a reopen never pulls in a later delivery. Its own moment stays in `booked_at`.
 */
async function deliveryMoves(tx, tenantId, cut) {
  const rows = await tx`
    SELECT x.* FROM (
      SELECT po.venue_id, pl.item_id, COALESCE(cc.counted_at, po.received_at) AS at, po.received_at AS booked_at, cc.count_id,
             (pl.received_qty * pl.pack_base_qty)::float8 AS qty_base,
             pl.received_qty::float8 AS packs, pl.pack_base_qty::float8 AS pack_base_qty,
             -- Booked in without a price: no price paid yet (migration 411), never £0.
             CASE WHEN pl.price_missing THEN NULL ELSE COALESCE(pl.invoice_price, pl.price) END::float8 AS price,
             -- What the supplier credited for charging too much (a credit request's line, shared/invoiceMatch.js): never paid in the end.
             (SELECT sum(CASE WHEN r.credit_amount IS NULL OR r.credit_expected = 0 THEN rl.credit_expected ELSE rl.credit_expected * LEAST(1, r.credit_amount / r.credit_expected) END)
                FROM purchase_return_lines rl JOIN purchase_returns r ON r.id = rl.return_id AND r.tenant_id = rl.tenant_id
               WHERE rl.po_line_id = pl.id AND rl.tenant_id = pl.tenant_id AND rl.reason = 'overcharged' AND r.status = 'credited')::float8 AS overcharged,
             po.id AS source_id, po.number, po.no_order, s.name AS supplier_name, po.received_by AS by
        FROM purchase_order_lines pl
        JOIN purchase_orders po ON po.id = pl.po_id AND po.tenant_id = pl.tenant_id
        JOIN inv_items i ON i.id = pl.item_id AND i.tenant_id = pl.tenant_id
        LEFT JOIN suppliers s ON s.id = po.supplier_id AND s.tenant_id = po.tenant_id
        LEFT JOIN LATERAL (
          SELECT c.id AS count_id, c.counted_at FROM stock_counts c
            JOIN stock_count_lines cl ON cl.count_id = c.id AND cl.tenant_id = c.tenant_id
           WHERE c.tenant_id = po.tenant_id AND c.venue_id = po.venue_id AND c.status <> 'cancelled'
             AND cl.item_id = pl.item_id AND NOT cl.confirmed_zero
             AND c.counted_at < po.received_at AND c.created_at <= po.received_at AND cl.updated_at > po.received_at
             AND (c.first_submitted_at IS NULL OR po.received_at < c.first_submitted_at)
           ORDER BY c.counted_at DESC LIMIT 1) cc ON true
       WHERE pl.tenant_id = ${tenantId} AND pl.received_qty > 0 AND pl.pack_base_qty > 0
         AND po.received_at IS NOT NULL AND po.status <> 'cancelled' AND pl.base_unit = i.base_unit
         ${cutOf(tx, { ...cut, from: null, to: null }, 'po.venue_id', 'pl.item_id', 'po.received_at')}
    ) x WHERE true ${cutOf(tx, { from: cut.from, to: cut.to }, null, null, 'x.at')}`
  return rows.map(r => (r.overcharged && r.price != null ? { ...r, price: Math.max(0, r.price - r.overcharged / r.packs) } : r)).map(r => ({
    venue_id: r.venue_id, item_id: r.item_id, at: r.at, kind: 'delivery', qty_base: r.qty_base,
    cost_per_base: r.price == null ? null : r.price / r.pack_base_qty, packs: r.packs, pack_base_qty: r.pack_base_qty, price: r.price,
    source: { type: 'delivery', id: r.source_id, label: itsName(r) + (r.supplier_name ? ' from ' + r.supplier_name : '') + (r.count_id ? ' (booked in while counting: counted with it)' : '') },
    by: r.by, ...(r.count_id ? { booked_at: r.booked_at } : {}),
  }))
}

/** Approved counts: what was counted of each item (its areas added). */
async function countMoves(tx, tenantId, cut) {
  const rows = await tx`
    SELECT c.venue_id, l.item_id, c.counted_at AS at, sum(l.qty_base)::float8 AS qty_base,
           c.id AS source_id, c.kind, c.key_list_name, c.approved_by AS by
      FROM stock_count_lines l
      JOIN stock_counts c ON c.id = l.count_id AND c.tenant_id = l.tenant_id
     WHERE l.tenant_id = ${tenantId} AND c.status = 'approved'
       ${cut.exceptCountId ? tx`AND c.id <> ${cut.exceptCountId}` : tx``}
       ${cutOf(tx, cut, 'c.venue_id', 'l.item_id', 'c.counted_at')}
     GROUP BY c.id, c.venue_id, l.item_id, c.counted_at, c.kind, c.key_list_name, c.approved_by`
  return rows.map(r => ({
    venue_id: r.venue_id, item_id: r.item_id, at: r.at, kind: 'count', qty_base: r.qty_base, cost_per_base: null,
    source: { type: 'count', id: r.source_id, label: r.key_list_name ? 'Key items count: ' + r.key_list_name : COUNT_LABEL[r.kind] || 'Count' },
    by: r.by,
  }))
}

/** Adjustments: signed, with their reason; a reversal (dated with what it reverses) after the original. */
async function adjustmentMoves(tx, tenantId, cut) {
  const rows = await tx`
    SELECT a.venue_id, a.item_id, a.adjusted_at AS at, a.qty_base::float8 AS qty_base, a.id AS source_id, a.reason, a.adjusted_by AS by
      FROM stock_adjustments a
     WHERE a.tenant_id = ${tenantId} ${cutOf(tx, cut, 'a.venue_id', 'a.item_id', 'a.adjusted_at')}
     ORDER BY a.adjusted_at, a.created_at`
  return rows.map(r => ({
    venue_id: r.venue_id, item_id: r.item_id, at: r.at, kind: 'adjustment', qty_base: r.qty_base, cost_per_base: null,
    source: { type: 'adjustment', id: r.source_id, label: r.reason }, by: r.by,
  }))
}

/**
 * Logged waste (migration 308): each item of each entry not undone, taken off
 * at the entry's moment, at the cost it was logged with (the average paid
 * then; null leaves it to fillCosts()). A reversing entry's items are below
 * zero, so it puts them back, dated with the entry it reverses.
 */
async function wasteMoves(tx, tenantId, cut) {
  const rows = await tx`
    SELECT w.venue_id, wi.item_id, w.wasted_at AS at, (-wi.qty_base)::float8 AS qty_base, wi.cost_per_base::float8 AS cost_per_base,
           w.id AS source_id, w.name, w.reason, w.reverses_id, w.wasted_by AS by
      FROM stock_waste_items wi
      JOIN stock_waste w ON w.id = wi.waste_id AND w.tenant_id = wi.tenant_id
     WHERE wi.tenant_id = ${tenantId} AND w.undone_at IS NULL
       ${cutOf(tx, cut, 'w.venue_id', 'wi.item_id', 'w.wasted_at')}
     ORDER BY w.wasted_at, w.created_at`
  return rows.map(r => ({
    venue_id: r.venue_id, item_id: r.item_id, at: r.at, kind: 'waste', qty_base: r.qty_base, cost_per_base: r.cost_per_base,
    source: { type: 'waste', id: r.source_id, label: (r.reverses_id ? 'Reversed: ' : '') + r.name + ' (' + r.reason + ')' }, by: r.by,
  }))
}

/** Till voids marked wasted: each broken into items by its dish's recipe there, kept the first time it is read. */
async function voidWasteMoves(tx, tenantId, cut) {
  const voids = await loadWastedVoids(tx, tenantId, { venueIds: cut.venueIds, from: cut.from, to: cut.to, ledger: !!cut.ledger })
  const want = cut.itemIds ? new Set(cut.itemIds) : null
  const out = []
  for (const v of voids) {
    for (const i of v.items) {
      if (want && !want.has(i.item_id)) continue
      out.push({
        venue_id: v.venue_id, item_id: i.item_id, at: v.at, kind: 'waste', qty_base: -i.qty_base, cost_per_base: i.cost_per_base ?? null,
        source: { type: 'till_void', id: v.id, label: 'Till void: ' + v.name + ' (' + v.reason + ')' }, by: v.by,
      })
    }
  }
  return out
}

/**
 * Transfers between venues (migration 309): every line of a transfer that
 * touches these venues, as its moves at either end (transferLineMoves()),
 * kept where the venue and the moment are asked for. Each move carries the
 * line's cost: the sender's average when it was sent.
 */
async function transferMoves(tx, tenantId, cut) {
  const rows = await tx`
    SELECT t.id, t.number, t.from_venue_id, t.to_venue_id, t.status, t.sent_at, t.received_at, t.cancelled_at,
           t.sent_by, t.received_by, t.cancelled_by, t.cancel_mistake, fv.name AS from_name, tv.name AS to_name,
           l.item_id, l.qty_base::float8 AS qty_base, l.received_base::float8 AS received_base, l.cost_per_base::float8 AS cost_per_base,
           -- Wave 6: each time some of the line arrived (a transfer received in two goes).
           COALESCE((SELECT json_agg(json_build_object('at', r.received_at, 'qty_base', rl.qty_base::float8, 'by', r.received_by) ORDER BY r.received_at)
                       FROM stock_transfer_receipt_lines rl
                       JOIN stock_transfer_receipts r ON r.id = rl.receipt_id AND r.tenant_id = rl.tenant_id
                      WHERE rl.line_id = l.id AND rl.tenant_id = l.tenant_id), '[]'::json) AS receipts
      FROM stock_transfer_lines l
      JOIN stock_transfers t ON t.id = l.transfer_id AND t.tenant_id = l.tenant_id
      JOIN venues fv ON fv.id = t.from_venue_id AND fv.tenant_id = t.tenant_id
      JOIN venues tv ON tv.id = t.to_venue_id AND tv.tenant_id = t.tenant_id
     WHERE l.tenant_id = ${tenantId}
       ${cut.venueIds ? tx`AND (t.from_venue_id = ANY(${cut.venueIds}::uuid[]) OR t.to_venue_id = ANY(${cut.venueIds}::uuid[]))` : tx``}
       ${cut.itemIds ? tx`AND l.item_id = ANY(${cut.itemIds}::uuid[])` : tx``}
       ${cut.to ? tx`AND t.sent_at <= ${ts(cut.to)}` : tx``}
     ORDER BY t.sent_at, t.number, l.sort_order`
  const venues = cut.venueIds ? new Set(cut.venueIds) : null
  const from = cut.from ? ts(cut.from).getTime() : null
  const to = cut.to ? ts(cut.to).getTime() : null
  // A line's cost is the sender's when it was sent, at both ends: never filled from the receiver's own
  // average (fillCosts()) when the sender had none, so both venues show the same pounds, or none.
  return rows.flatMap(r => transferLineMoves(r, r)).filter(m => {
    const t = ts(m.at).getTime()
    return (!venues || venues.has(m.venue_id)) && (from == null || t >= from) && (to == null || t <= to)
  }).map(m => ({ ...m, cost_fixed: true }))
}

// Made once: a formatter costs a tenth of a millisecond, and a venue's ledger has a few hundred thousand days of sales.
const DAY_WORDS = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const dayWords = d => {
  try {
    return DAY_WORDS.format(new Date(d + 'T12:00:00Z'))
  } catch {
    return d
  }
}

/**
 * Usage from sales (phase 5, migration 311): what each trading day's sales
 * took off, one move per item per day at the day's last sale (so a count
 * after closing has the day inside it, one before opening has it after),
 * with how much came from each channel and its cost then (kept with it: the
 * average paid, else the last paid, else the standard price). A refund given
 * back (a setting) is a day's total below zero.
 */
async function usageMoves(tx, tenantId, cut) {
  const rows = await tx`
    SELECT u.venue_id, u.item_id, u.at, (-u.qty_base)::float8 AS qty_base, u.cost_per_base::float8 AS cost_per_base,
           u.day::text AS day, u.channels, u.kinds, (-u.before_qty)::float8 AS before_qty, u.before_at
      FROM stock_usage_days u
     WHERE u.tenant_id = ${tenantId}
       ${cut.venueIds ? tx`AND u.venue_id = ANY(${cut.venueIds}::uuid[])` : tx``}
       ${cut.itemIds ? tx`AND u.item_id = ANY(${cut.itemIds}::uuid[])` : tx``}
       ${cut.notItems?.length ? tx`AND NOT u.item_id = ANY(${cut.notItems}::uuid[])` : tx``}
       ${cut.after ? tx`AND GREATEST(u.at, COALESCE(u.before_at, u.at)) > ${ts(cut.after)}` : tx``}
       ${cut.to ? tx`AND LEAST(u.at, COALESCE(u.before_at, u.at)) <= ${ts(cut.to)}` : tx``}
       ${cut.from ? tx`AND u.at >= ${ts(cut.from)}` : tx``}
     -- Two items' sales of one day share a moment: one merged into the other reads the same every time.
     ORDER BY u.at, u.item_id`
  const from = cut.from ? ts(cut.from).getTime() : null
  const to = cut.to ? ts(cut.to).getTime() : null
  const after = cut.after ? ts(cut.after).getTime() : null
  const inCut = m => (from == null || ts(m.at).getTime() >= from) && (to == null || ts(m.at).getTime() <= to) && (after == null || ts(m.at).getTime() > after)
  // Wave 6 (inventory.count-moment): a day split by a count taken mid-trading is two moves, what
  // sold before the count at the last sale before it, the rest at the day's last sale.
  return rows.flatMap(r => {
    const base = { venue_id: r.venue_id, item_id: r.item_id, kind: 'usage', cost_per_base: r.cost_per_base, cost_fixed: r.cost_per_base != null, day: r.day, channels: r.channels || {}, kinds: r.kinds || null, by: null }
    const label = 'Sales on ' + dayWords(r.day)
    if (r.before_qty == null || !r.before_at) return [{ ...base, at: r.at, qty_base: r.qty_base, source: { type: 'usage', id: r.day, label } }]
    return [
      { ...base, at: r.before_at, qty_base: r.before_qty, source: { type: 'usage', id: r.day, label: label + ', before the count' } },
      { ...base, at: r.at, qty_base: Math.round((r.qty_base - r.before_qty) * 10000) / 10000, source: { type: 'usage', id: r.day, label: label + ', after the count' } },
    ].filter(m => m.qty_base !== 0)
  }).filter(inCut)
}

/**
 * Usage from sales added up between an item's other moves, for a reader that
 * needs what is left and never the days themselves (loadStockMoves()'s `fold`):
 * two years of sales are most of a venue's moves, and every one of them went
 * through this process to be added up.
 *
 * others: every other move of these venues and items. For each item, one move
 * for the sales between two moments of its others (its counts, deliveries,
 * waste...), at the last of them, and one of its own for sales at the very moment
 * of another move, so what comes before what is as it was. Up to `until` (a
 * moment, or null for all) only: from there on every day is a move, as
 * usageMoves() gives it. Moments are compared to the millisecond, as the ledger
 * does. The same quantities, to the last decimal: they are kept to four, and
 * added up as such.
 */
async function foldedUsage(tx, tenantId, cut, others) {
  const until = cut.fold === true ? null : ts(cut.fold)
  const at = new Map() // venue|item -> the moments of its other moves
  for (const m of others) {
    const t = ts(m.at).getTime()
    if (until && t > until.getTime()) continue
    const k = m.venue_id + '|' + m.item_id
    const had = at.get(k)
    if (had) had.add(t); else at.set(k, new Set([t]))
  }
  const keys = [...at.keys()]
  const moments = keys.map(k => '{' + [...at.get(k)].sort((a, b) => a - b).map(t => new Date(t).toISOString()).join(',') + '}')
  const rows = await tx`
    WITH marks AS MATERIALIZED ( -- its text read once, not again for every day of sales
      SELECT v AS venue_id, i AS item_id, t::timestamptz[] AS t
        FROM unnest(${keys.map(k => k.slice(0, 36))}::uuid[], ${keys.map(k => k.slice(37))}::uuid[], ${moments}::text[]) x(v, i, t)
    ), sales AS (
      -- As usageMoves(): a day split by a count is two moves (part 2 is what sold before it), one that comes to nothing none.
      SELECT u.venue_id, u.item_id, x.qty, x.at, date_trunc('milliseconds', x.at) AS ms
        FROM stock_usage_days u
        CROSS JOIN (VALUES (1), (2)) p(part)
        CROSS JOIN LATERAL (SELECT u.before_qty IS NOT NULL AND u.before_at IS NOT NULL AS split) y
        CROSS JOIN LATERAL (SELECT CASE WHEN p.part = 2 THEN u.before_qty WHEN y.split THEN u.qty_base - u.before_qty ELSE u.qty_base END AS qty,
                                   CASE WHEN p.part = 2 THEN u.before_at ELSE u.at END AS at) x
       WHERE u.tenant_id = ${tenantId} AND (p.part = 1 OR y.split) AND NOT (y.split AND x.qty = 0)
         ${cut.venueIds ? tx`AND u.venue_id = ANY(${cut.venueIds}::uuid[])` : tx``}
         ${cut.itemIds ? tx`AND u.item_id = ANY(${cut.itemIds}::uuid[])` : tx``}
         ${cut.notItems?.length ? tx`AND NOT u.item_id = ANY(${cut.notItems}::uuid[])` : tx``}
         ${cut.to ? tx`AND x.at <= ${ts(cut.to)}` : tx``}
         ${until ? tx`AND x.at <= ${until}` : tx``}
    ), placed AS (
      SELECT s.*, m.t, width_bucket(s.ms, COALESCE(m.t, '{}'::timestamptz[])) AS n
        FROM sales s LEFT JOIN marks m ON m.venue_id = s.venue_id AND m.item_id = s.item_id
    )
    SELECT venue_id, item_id, max(at) AS at, (-sum(qty))::float8 AS qty_base
      FROM placed GROUP BY venue_id, item_id, n, (n > 0 AND t[n] = ms)`
  return rows.map(r => ({
    venue_id: r.venue_id, item_id: r.item_id, at: r.at, kind: 'usage', qty_base: r.qty_base, cost_per_base: null, cost_fixed: true, folded: true,
    channels: {}, kinds: null, by: null, source: { type: 'usage', id: null, label: 'Sales' },
  }))
}

/**
 * Up to when sales are taken off at these venues: { venueId: { up_to (the
 * last run's moment: today's part day counts up to then), last_sale_at,
 * days, uncosted_lines } } from the job's marks of the last two weeks.
 */
export async function salesTakenOff(tx, tenantId, venueIds) {
  if (!venueIds?.length) return {}
  // Up to the last run: a run that found no sales changed works nothing out again but has still read them
  // (stock_usage_venues.last_run_at, when it didn't fail), so it is the later of that and the last day worked out.
  const rows = await tx`
    SELECT m.venue_id,
           GREATEST(max(m.computed_at), max(CASE WHEN u.last_error IS NULL THEN u.last_run_at END)) AS up_to,
           max(m.last_sale_at) AS last_sale_at, count(*)::int AS days, sum(m.uncosted_lines)::int AS uncosted_lines
      FROM stock_usage_marks m
      LEFT JOIN stock_usage_venues u ON u.venue_id = m.venue_id AND u.tenant_id = m.tenant_id
     WHERE m.tenant_id = ${tenantId} AND m.venue_id = ANY(${venueIds}::uuid[]) AND m.day >= current_date - 15
     GROUP BY m.venue_id`
  return Object.fromEntries(rows.map(r => [r.venue_id, { up_to: r.up_to, last_sale_at: r.last_sale_at, days: r.days, uncosted_lines: r.uncosted_lines }]))
}

/** The words on hand carries about sales: up to the last run, or not worked out yet. */
export function salesNote(state, timezone = 'Europe/London') {
  if (!state?.up_to) return 'Sales are taken off as usage from sales is worked out, every few minutes: nothing has been worked out here yet, so on hand doesn\'t take sales off yet.'
  let when
  try {
    when = new Intl.DateTimeFormat('en-GB', { timeZone: timezone, hour: '2-digit', minute: '2-digit', hour12: false, day: 'numeric', month: 'short' }).format(new Date(state.up_to))
  } catch {
    when = new Date(state.up_to).toISOString().slice(0, 16).replace('T', ' ')
  }
  return 'Sales are taken off up to the last run at ' + when + ' (usage from sales is worked out every few minutes; a dish with no recipe takes nothing off).'
}

/**
 * Late sales on a closed day (phase 6a, migration 312): what reached a day
 * inside a closed period after it was closed, kept apart (stock_usage_late)
 * and never written into the day itself. On the ledger each sits at the
 * day's last sale (inside the closed period, before its closing count, so
 * on hand after that count is as it was); `late` tells variance to count it
 * in the period it landed in, not by its moment.
 */
async function lateUsageMoves(tx, tenantId, cut) {
  const rows = await tx`
    SELECT l.venue_id, li.item_id, l.at, (-li.qty_base)::float8 AS qty_base, li.cost_per_base::float8 AS cost_per_base,
           li.kinds, l.day::text AS day, l.id AS source_id
      FROM stock_usage_late_items li
      JOIN stock_usage_late l ON l.id = li.late_id AND l.tenant_id = li.tenant_id
     WHERE li.tenant_id = ${tenantId} ${cutOf(tx, cut, 'l.venue_id', 'li.item_id', 'l.at')}
     ORDER BY l.at, l.found_at`
  return rows.map(r => ({
    venue_id: r.venue_id, item_id: r.item_id, at: r.at, kind: 'usage', qty_base: r.qty_base, cost_per_base: r.cost_per_base,
    cost_fixed: r.cost_per_base != null, day: r.day, channels: {}, kinds: r.kinds || null, late: true,
    source: { type: 'late_usage', id: r.source_id, label: 'Late sales on ' + dayWords(r.day) + ' (counted in a later period)' }, by: null,
  }))
}

/**
 * Returns to the supplier (phase 9b, migration 321): each line of a return not
 * cancelled, out of the venue at the moment the return was made, packs x the
 * delivery line's own pack size, at the price paid for it (the invoice's,
 * else the price ordered at, kept on the line). Only lines in the item's
 * base unit as it is now, as deliveries.
 */
/**
 * What a return line was credited per base unit, for the paid ledger (paidLedger()): its share
 * of the credit note (by the credit expected on it), nothing when refused, and null (what was
 * paid) while the credit is still expected.
 */
function creditPerBase(r) {
  if (!(r.line_base > 0)) return null
  if (r.status === 'refused') return 0
  if (r.status !== 'credited' || r.credit_amount == null) return null
  const share = r.credit_expected > 0 ? r.line_expected / r.credit_expected : 0
  return (r.credit_amount * share) / r.line_base
}

async function returnMoves(tx, tenantId, cut) {
  const rows = await tx`
    SELECT r.venue_id, rl.item_id, r.returned_at AS at, (-rl.qty_base)::float8 AS qty_base,
           rl.price::float8 AS price, rl.pack_base_qty::float8 AS pack_base_qty, rl.reason,
           r.status, r.credit_amount::float8 AS credit_amount, r.credit_expected::float8 AS credit_expected,
           rl.credit_expected::float8 AS line_expected, rl.qty_base::float8 AS line_base,
           r.id AS source_id, r.number, s.name AS supplier_name, r.created_by AS by
      FROM purchase_return_lines rl
      JOIN purchase_returns r ON r.id = rl.return_id AND r.tenant_id = rl.tenant_id
      JOIN inv_items i ON i.id = rl.item_id AND i.tenant_id = rl.tenant_id
      LEFT JOIN suppliers s ON s.id = r.supplier_id AND s.tenant_id = r.tenant_id
     WHERE rl.tenant_id = ${tenantId} AND r.kind = 'return' AND r.status <> 'cancelled' AND rl.base_unit = i.base_unit
       ${cutOf(tx, cut, 'r.venue_id', 'rl.item_id', 'r.returned_at')}
     ORDER BY r.returned_at, r.number, rl.sort_order`
  return rows.map(r => ({
    venue_id: r.venue_id, item_id: r.item_id, at: r.at, kind: 'return', qty_base: r.qty_base,
    cost_per_base: r.price / r.pack_base_qty, price: r.price, pack_base_qty: r.pack_base_qty,
    credit_per_base: creditPerBase(r),
    source: { type: 'return', id: r.source_id, label: returnNumberLabel(r.number) + (r.supplier_name ? ' to ' + r.supplier_name : '') + ' (' + (RETURN_REASONS[r.reason] || r.reason).toLowerCase() + ')' },
    by: r.by,
  }))
}

/**
 * Prep batches made (inventory.production, migration 414), undone ones left out:
 * the batch in at what its ingredients cost there then, each ingredient out, at
 * the moment it was made. Its costs are the document's own (cost_fixed), as a
 * transfer line's are: one with an ingredient nobody had paid for has none.
 */
async function productionMoves(tx, tenantId, cut) {
  const [made, used] = await Promise.all([
    tx`
      SELECT p.id, p.venue_id, p.item_id, p.name, p.made_at AS at, p.made_by AS by, p.qty_base::float8 AS qty_base, p.cost_per_base::float8 AS cost_per_base
        FROM stock_production p
       WHERE p.tenant_id = ${tenantId} AND p.undone_at IS NULL ${cutOf(tx, cut, 'p.venue_id', 'p.item_id', 'p.made_at')}
       ORDER BY p.made_at, p.created_at`,
    tx`
      SELECT p.id, p.venue_id, x.item_id, p.name, p.made_at AS at, p.made_by AS by, (-x.qty_base)::float8 AS qty_base, x.cost_per_base::float8 AS cost_per_base
        FROM stock_production_items x JOIN stock_production p ON p.id = x.production_id AND p.tenant_id = x.tenant_id
       WHERE x.tenant_id = ${tenantId} AND p.undone_at IS NULL ${cutOf(tx, cut, 'p.venue_id', 'x.item_id', 'p.made_at')}
       ORDER BY p.made_at, p.created_at`,
  ])
  const move = kind => ({ id, name, ...r }) => ({ ...r, kind, cost_fixed: true, source: { type: 'production', id, label: (kind === 'made' ? 'Batch made: ' : 'Went into ') + name } })
  return [...used.map(move('used_in_prep')), ...made.map(move('made'))]
}

// Where moves come from. Phase 4b added waste (logged, and the till's voids marked wasted) and transfers.
export const MOVE_SOURCES = [
  { kind: 'delivery', load: deliveryMoves },
  { kind: 'count', load: countMoves },
  { kind: 'adjustment', load: adjustmentMoves },
  { kind: 'waste', load: wasteMoves },
  { kind: 'waste', load: voidWasteMoves },
  { kind: 'transfer', load: transferMoves },
  // Phase 5: usage from sales, one move per item per trading day.
  { kind: 'usage', load: usageMoves },
  // Phase 6a: late sales on a closed day, at the day's last sale.
  { kind: 'usage', load: lateUsageMoves },
  // Phase 9b: returns to the supplier, at the moment each was made.
  { kind: 'return', load: returnMoves },
  // inventory.production: prep batches made, and what went into them.
  { kind: 'production', load: productionMoves },
]

/**
 * Every move of these items at these venues between from and to (timestamps,
 * both inclusive; null = no limit), in time order. kinds narrows the
 * sources; costs: true fills cost_per_base and value (signed pounds; a
 * count's value is left to the caller, which knows its change).
 *
 * fold: for a reader that never looks at the single days of sales, or only at
 * those after a moment: true, or that moment. The sales before it come added up
 * between the item's other moves (foldedUsage()), so on hand, the balance at any
 * other move and what was paid are the same, from a few rows instead of every
 * day's. A folded move has no day, channels or cost. Not with `from` or `kinds`.
 */
export async function loadStockMoves(tx, tenantId, { venueIds = null, itemIds = null, from = null, to = null, kinds = null, costs = false, exceptCountId = null, ledger = false, fold = null } = {}) {
  if ((venueIds && !venueIds.length) || (itemIds && !itemIds.length)) return []
  // Postgres guesses these dear (every row's venue rules are costed as if each looked its parent up) and compiles
  // them first: a quarter of a second for a read of 30 ms. Off for the rest of this transaction.
  await tx`SELECT set_config('jit', 'off', true)`
  // ledger: read for the paid ledger only (quantities and paid-in costs): a till void not yet broken in
  // gives its quantities without a cost and is not kept, as its cost would read this ledger again.
  const load = (sources, cut) => Promise.all(sources.map(s => s.load(tx, tenantId, { venueIds, exceptCountId, ledger, ...cut })))
  // Items merged into these (migration 410): what is recorded for one after its merge counts for the item it became.
  const merges = await itemMerges(tx, tenantId)
  // A merged item's sales are followed day by day: which item they are for turns on the merge's moment.
  const inMerge = [...new Set(merges.flatMap(g => [g.from, g.to]))]
  const read = async cut => {
    const sources = MOVE_SOURCES.filter(s => !kinds || kinds.includes(s.kind))
    if (!fold || from || kinds) return (await load(sources, cut)).flat()
    const at = sources.findIndex(s => s.load === usageMoves)
    const others = await load(sources.filter((_, n) => n !== at), cut)
    const [folded, days, merged] = await Promise.all([
      foldedUsage(tx, tenantId, { venueIds, ...cut, fold, notItems: inMerge }, others.flat()),
      fold === true ? [] : usageMoves(tx, tenantId, { venueIds, ...cut, after: fold, notItems: inMerge }),
      inMerge.length ? usageMoves(tx, tenantId, { venueIds, ...cut, itemIds: inMerge.filter(id => !cut.itemIds || cut.itemIds.includes(id)) }) : [],
    ])
    // In the sources' own order: it settles two moves at one moment.
    others.splice(at, 0, [...folded, ...days, ...merged])
    return others.flat()
  }
  let moves = await read({ itemIds: itemIds && merges.length ? withMerged(merges, itemIds) : itemIds, from, to })
  if (merges.length) {
    const want = itemIds ? new Set(itemIds) : null
    const known = list => list.map(m => (m.kind === 'count' ? m : { ...m, item_id: nowItem(merges, m.item_id, m.at) }))
    moves = known(moves)
    // The merges between from and to of the items asked for, and every one before them that they build on.
    const shown = kinds ? [] : merges.filter(g => (!want || want.has(g.from) || want.has(g.to)) && (!from || new Date(g.at) >= ts(from)) && (!to || new Date(g.at) <= ts(to)))
    if (shown.length) {
      const ids = withMerged(merges, [...new Set(shown.flatMap(g => [g.from, g.to]))])
      const last = shown[shown.length - 1].at
      // Every move of theirs up to the last of these merges, read once however many merges there are.
      const prior = from || itemIds ? known(await read({ itemIds: ids, from: null, to: last, ledger: true })) : moves
      const asked = new Set(shown)
      for (const [g, made] of mergeMoves(merges.filter(g => ids.includes(g.from) && new Date(g.at) <= new Date(last)), prior)) if (asked.has(g)) moves.push(...made)
    }
    if (want) moves = moves.filter(m => want.has(m.item_id))
  }
  moves.sort((a, b) => new Date(a.at) - new Date(b.at))
  // Every move there is of these items up to `to` is the paid ledger's own reading: it isn't read again.
  if (costs) await fillCosts(tx, tenantId, moves, { whole: !from && !kinds && !exceptCountId })
  return moves
}

/**
 * Items merged into another (inventory.merge-items, migration 410): at the moment of the merge,
 * what was left of the one goes out and comes in on the other, at what was paid for it. Worked
 * out from both ledgers up to then each time, never stored, so a delivery corrected or sales
 * worked out again for a day before the merge still end up on the item that was kept. A venue
 * that never counted the merged item has nothing known to carry (0, with its price); one where
 * the kept item was never counted and never came in takes the other's figure as its count, less
 * what went out under the kept item's name since the other's last count.
 * merges: oldest first; moves: every one of their items' moves (nowItem() applied).
 * -> [[merge, its moves]]
 */
function mergeMoves(merges, moves) {
  const pairs = new Map() // venue|item -> its moves, the ones made here for an earlier merge with them
  const at = (v, i) => pairs.get(v + '|' + i) || pairs.set(v + '|' + i, []).get(v + '|' + i)
  const venues = new Set()
  for (const m of moves) { at(m.venue_id, m.item_id).push(m); venues.add(m.venue_id) }
  return merges.map(g => {
    const t = new Date(g.at)
    const out = []
    for (const venueId of venues) {
      const of = id => at(venueId, id).filter(m => new Date(m.at) <= t).sort((a, b) => new Date(a.at) - new Date(b.at))
      const gone = of(g.from)
      if (!gone.length) continue
      const kept = of(g.to)
      const left = stockOnHand({ moves: gone }).on_hand
      const paid = paidLedgers(gone)(venueId, g.from).at(null)
      const base = { venue_id: venueId, at: t, cost_per_base: paid?.average ?? null, cost_fixed: true, by: g.by }
      const made = [
        { ...base, item_id: g.from, kind: 'merged_out', qty_base: left ? -left : 0, source: { type: 'merge', id: g.to, label: 'Merged into ' + g.to_name } },
        {
          ...base, item_id: g.to, kind: 'merged_in', qty_base: left ?? 0, source: { type: 'merge', id: g.from, label: 'Merged in: ' + g.from_name },
          last_paid: paid?.last ?? null, last_paid_from: paid?.last_from ?? null, last_paid_at: paid?.last_at ?? null,
        },
      ]
      if (left != null && !kept.some(m => m.kind === 'count' || m.qty_base > 0)) {
        const counted = gone.filter(m => m.kind === 'count').at(-1)
        const since = kept.filter(m => new Date(m.at) > new Date(counted.at)).reduce((s, m) => s + m.qty_base, 0)
        made.push({ ...base, cost_per_base: null, item_id: g.to, kind: 'count', qty_base: Math.round((left + since) * 1e4) / 1e4, source: { type: 'merge', id: g.from, label: 'Carried over from ' + g.from_name } })
      }
      for (const m of made) at(venueId, m.item_id).push(m)
      out.push(...made)
    }
    return [g, out]
  })
}

/**
 * What each move cost at its time: the delivery's own price, else the weighted average paid at the
 * venue just before it (paidLedger() over every move of the item there: deliveries, transfers in,
 * returns as credited), else the last paid. A move whose cost is its document's (cost_fixed: a
 * transfer line's) keeps it, even none. whole: these are every move of their items there.
 */
async function fillCosts(tx, tenantId, moves, { whole = false } = {}) {
  const need = moves.filter(m => m.cost_per_base == null && !m.cost_fixed)
  if (need.length) {
    const itemIds = [...new Set(need.map(m => m.item_id))]
    const venueIds = [...new Set(need.map(m => m.venue_id))]
    const latest = new Date(Math.max(...need.map(m => new Date(m.at).getTime())))
    const ledger = paidLedgers(whole ? moves : await loadStockMoves(tx, tenantId, { venueIds, itemIds, to: latest, ledger: true, fold: true }))
    // All worked out before any is written: the ledger reads these same moves, as their documents have them.
    const costs = need.map(m => paidOf(ledger(m.venue_id, m.item_id).at(m.at, { before: true }))?.per_base ?? null)
    need.forEach((m, n) => { m.cost_per_base = costs[n] })
  }
  for (const m of moves) {
    m.value = m.kind === 'count' || m.cost_per_base == null ? null : Math.round(m.qty_base * m.cost_per_base * 100) / 100
  }
}

/** A ledger reading as { per_base, how }: the weighted average, else the last paid; null when neither. */
function paidOf(p) {
  if (!p) return null
  if (p.average != null) return { per_base: p.average, how: 'average' }
  return p.last == null ? null : { per_base: p.last, how: 'last' }
}

/**
 * A way to ask what an item cost at a venue at a moment, with the moves read
 * once: (venueId, itemId, at) -> pounds per base unit or null (the weighted
 * average paid carried through the ledger, else the last paid). For many
 * moments at once (a report's count lines). how: true answers { per_base,
 * how: 'average' | 'last', last, last_from } or null instead. moves: the ledger of
 * these items at these venues up to `to` when the caller has read it already.
 */
export async function costLookup(tx, tenantId, venueIds, itemIds, to = null, { how = false, moves = null } = {}) {
  if (!itemIds.length || !venueIds.length) return () => null
  // Sales leave the average paid as it is, whatever day they were: only what was held at each delivery counts.
  const ledger = paidLedgers(moves || await loadStockMoves(tx, tenantId, { venueIds, itemIds, to, ledger: true, fold: true }))
  const paid = (venueId, itemId, at) => {
    const p = ledger(venueId, itemId).at(at ?? new Date())
    const o = paidOf(p)
    return o ? { ...o, last: p.last, last_from: p.last_from, last_at: p.last_at } : null
  }
  return how ? paid : (venueId, itemId, at) => paid(venueId, itemId, at)?.per_base ?? null
}

/** What each item cost at the venue at a moment (now: the stock value), pounds per base unit, by costLookup(). */
export async function itemCostsAt(tx, tenantId, venueId, itemIds, at = null, { moves = null } = {}) {
  const out = new Map()
  if (!itemIds.length) return out
  const costOf = await costLookup(tx, tenantId, [venueId], itemIds, at, { moves })
  for (const id of itemIds) out.set(id, costOf(venueId, id, at))
  return out
}

// ── On hand ───────────────────────────────────────────────────────────

/**
 * Each item at each venue by stockOnHand(), as it stands now (or at `at`).
 * read: is given the moves it was worked out from (costLookup()'s `moves`).
 */
export async function loadStockOnHand(tx, tenantId, { venueIds = null, itemIds = null, allItems = false, at = null, exceptCountId = null, read = null } = {}) {
  const moves = await loadStockMoves(tx, tenantId, { venueIds, itemIds, to: at, exceptCountId, fold: true })
  read?.(moves)
  const key = (v, i) => v + '|' + i
  const byPair = new Map()
  for (const m of moves) {
    const k = key(m.venue_id, m.item_id)
    if (!byPair.has(k)) byPair.set(k, [])
    byPair.get(k).push(m)
  }
  // An item merged into another holds nothing of its own from then on: it shows only when asked for by name.
  if (!itemIds) {
    const gone = new Set((await itemMerges(tx, tenantId)).filter(m => at == null || new Date(m.at) <= new Date(at)).map(m => m.from))
    if (gone.size) for (const k of [...byPair.keys()]) if (gone.has(k.split('|')[1])) byPair.delete(k)
  }
  if (allItems) {
    const venues = venueIds || (await tx`SELECT id FROM venues WHERE tenant_id = ${tenantId}`).map(v => v.id)
    const active = await tx`SELECT id FROM inv_items WHERE tenant_id = ${tenantId} AND is_active ${itemIds ? tx`AND id = ANY(${itemIds}::uuid[])` : tx``}`
    for (const v of venues) for (const i of active) if (!byPair.has(key(v, i.id))) byPair.set(key(v, i.id), [])
  }
  return [...byPair.entries()].map(([k, list]) => {
    const [venue_id, item_id] = k.split('|')
    return { venue_id, item_id, ...stockOnHand({ moves: list, at }) }
  })
}

// ── Counting ──────────────────────────────────────────────────────────

/** Items with the units each can be counted in: standard, its own and its supplier prices' packs. */
export async function loadCountItems(tx, tenantId, itemIds) {
  const items = await loadCostItems(tx, tenantId, itemIds)
  if (!items.size) return items
  const ids = [...items.keys()]
  const [packs, extra] = await Promise.all([
    tx`SELECT id, item_id, pack_name, pack_count::float8 AS pack_count, pack_qty::float8 AS pack_qty, pack_unit, pack_base_qty::float8 AS pack_base_qty
         FROM inv_quotes WHERE tenant_id = ${tenantId} AND item_id = ANY(${ids}::uuid[]) AND is_active ORDER BY created_at`,
    tx`SELECT i.id, i.barcode,
              ARRAY(SELECT q.barcode FROM inv_quotes q WHERE q.item_id = i.id AND q.tenant_id = i.tenant_id AND q.barcode IS NOT NULL) AS quote_barcodes
         FROM inv_items i WHERE i.tenant_id = ${tenantId} AND i.id = ANY(${ids}::uuid[])`,
  ])
  const extraOf = new Map(extra.map(e => [e.id, e]))
  for (const item of items.values()) {
    const choices = countUnits(item, packs.filter(p => p.item_id === item.id))
    item.count_units = choices
    item.default_unit = defaultCountUnit(item, choices)
    item.barcode = extraOf.get(item.id)?.barcode ?? null
    item.quote_barcodes = extraOf.get(item.id)?.quote_barcodes ?? []
  }
  return items
}

export async function loadStockSettings(tx, tenantId) {
  const [s] = await tx`
    SELECT second_person_approves, blind_count, refunds_return_stock,
           variance_band_pct::float8 AS variance_band_pct, variance_item_pct::float8 AS variance_item_pct, variance_item_pounds::float8 AS variance_item_pounds,
           buffer_pct::float8 AS buffer_pct
      FROM stock_settings WHERE tenant_id = ${tenantId}`
  return {
    second_person_approves: !!s?.second_person_approves, blind_count: !!s?.blind_count, refunds_return_stock: !!s?.refunds_return_stock,
    // Phase 6a (migration 312): the variance band (saved on its own: PUT /api/stock/variance-settings).
    variance: varianceSettings(s || null),
    // Phase 9a (migration 319): the suggested order's buffer (saved on its own: PUT /api/stock/forecast-settings).
    buffer_pct: bufferPct(s?.buffer_pct ?? null),
  }
}

export async function loadVenueSettings(tx, tenantId, venueId) {
  const [[s], rota] = await Promise.all([
    tx`SELECT par_mode FROM stock_venue_settings WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`,
    venueRota(tx, tenantId, venueId),
  ])
  return { venue_id: venueId, rota, par_mode: s?.par_mode ?? null }
}

/** A venue's count rota (wave 6): [{ weekday, kind, key_list_id, key_list_name, since (the day it was set) }] by weekday. */
export async function venueRota(tx, tenantId, venueId) {
  return tx`
    SELECT r.weekday::int AS weekday, r.kind, r.key_list_id, l.name AS key_list_name,
           (r.created_at AT TIME ZONE COALESCE(v.timezone, 'Europe/London'))::date::text AS since
      FROM stock_count_rota r LEFT JOIN stock_key_lists l ON l.id = r.key_list_id AND l.tenant_id = r.tenant_id
      JOIN venues v ON v.id = r.venue_id AND v.tenant_id = r.tenant_id
     WHERE r.tenant_id = ${tenantId} AND r.venue_id = ${venueId} ORDER BY r.weekday`
}

/**
 * The items a count covers, in sheet order: each of the venue's areas with
 * its items (shelf order), then `other` (covered, in no area). A full count
 * covers the active items in the venue's areas and every active item with a
 * move at the venue (counted, delivered, adjusted or received by transfer
 * there before); a key-item count
 * its list's items. Items counted outside that (found on a shelf) are lines
 * all the same.
 */
export async function countScope(tx, tenantId, count) {
  const areas = await tx`
    SELECT a.id, a.name, a.sort_order,
           COALESCE(array_agg(ai.item_id ORDER BY ai.sort_order, ai.id) FILTER (WHERE ai.item_id IS NOT NULL AND i.is_active), '{}') AS item_ids
      FROM stock_areas a
      LEFT JOIN stock_area_items ai ON ai.area_id = a.id AND ai.tenant_id = a.tenant_id
      LEFT JOIN inv_items i ON i.id = ai.item_id AND i.tenant_id = ai.tenant_id
     WHERE a.tenant_id = ${tenantId} AND a.venue_id = ${count.venue_id}
     GROUP BY a.id ORDER BY a.sort_order, lower(a.name)`
  let covered
  if (count.kind === 'key' && Array.isArray(count.key_item_ids)) {
    // Wave 6 (inventory.count-lists-rota): the list as it was when the count started.
    const ids = count.key_item_ids
    const on = ids.length ? new Set((await tx`SELECT id FROM inv_items WHERE tenant_id = ${tenantId} AND is_active AND id = ANY(${ids}::uuid[])`).map(r => r.id)) : new Set()
    covered = ids.filter(id => on.has(id))
  } else if (count.kind === 'key') {
    covered = count.key_list_id ? (await tx`
      SELECT li.item_id FROM stock_key_list_items li JOIN inv_items i ON i.id = li.item_id AND i.tenant_id = li.tenant_id AND i.is_active
       WHERE li.tenant_id = ${tenantId} AND li.list_id = ${count.key_list_id} ORDER BY li.sort_order, li.id`).map(r => r.item_id) : []
  } else {
    const seen = await tx`
      SELECT DISTINCT x.item_id FROM (
        SELECT l.item_id FROM stock_count_lines l JOIN stock_counts c ON c.id = l.count_id AND c.tenant_id = l.tenant_id
         WHERE l.tenant_id = ${tenantId} AND c.venue_id = ${count.venue_id} AND c.status = 'approved'
        UNION
        SELECT pl.item_id FROM purchase_order_lines pl JOIN purchase_orders po ON po.id = pl.po_id AND po.tenant_id = pl.tenant_id
         WHERE pl.tenant_id = ${tenantId} AND po.venue_id = ${count.venue_id} AND pl.item_id IS NOT NULL AND pl.received_qty > 0 AND po.received_at IS NOT NULL
        UNION
        SELECT a.item_id FROM stock_adjustments a WHERE a.tenant_id = ${tenantId} AND a.venue_id = ${count.venue_id}
        UNION
        SELECT l.item_id FROM stock_transfer_lines l JOIN stock_transfers t ON t.id = l.transfer_id AND t.tenant_id = l.tenant_id
         WHERE l.tenant_id = ${tenantId} AND t.to_venue_id = ${count.venue_id} AND t.status IN ('received', 'sent', 'cancelled') AND l.received_base > 0
        UNION
        SELECT x.item_id FROM stock_production_items x JOIN stock_production p ON p.id = x.production_id AND p.tenant_id = x.tenant_id
         WHERE x.tenant_id = ${tenantId} AND p.venue_id = ${count.venue_id} AND p.undone_at IS NULL
        UNION
        SELECT p.item_id FROM stock_production p WHERE p.tenant_id = ${tenantId} AND p.venue_id = ${count.venue_id} AND p.undone_at IS NULL
        UNION
        -- Asked item by item (an index has them): two years of sales days are never read through for it.
        SELECT n.id FROM inv_items n CROSS JOIN LATERAL (
          SELECT 1 FROM stock_usage_days u WHERE u.tenant_id = ${tenantId} AND u.venue_id = ${count.venue_id} AND u.item_id = n.id LIMIT 1) u
         WHERE n.tenant_id = ${tenantId}
      ) x JOIN inv_items i ON i.id = x.item_id AND i.tenant_id = ${tenantId}
       AND (i.is_active OR (i.prep_recipe_id IS NOT NULL AND (
         -- A prep batch nobody keeps any more is counted until a full count since then finds none of it:
         -- left out, the period sales used it in would never know its food cost, and what was left would stay on stock.
         EXISTS (SELECT 1 FROM stock_batches b WHERE b.tenant_id = i.tenant_id AND b.item_id = i.id AND b.held_until > COALESCE((
                   SELECT max(c.counted_at) FROM stock_counts c
                    WHERE c.tenant_id = i.tenant_id AND c.venue_id = ${count.venue_id} AND c.kind = 'full' AND c.status = 'approved' AND c.id IS DISTINCT FROM ${count.id ?? null}::uuid), '-infinity'))
         OR (SELECT sum(l.qty_base) FROM stock_count_lines l
              WHERE l.tenant_id = i.tenant_id AND l.item_id = i.id AND l.count_id = (
                    SELECT c.id FROM stock_counts c
                     WHERE c.tenant_id = i.tenant_id AND c.venue_id = ${count.venue_id} AND c.kind = 'full' AND c.status = 'approved' AND c.id IS DISTINCT FROM ${count.id ?? null}::uuid
                     ORDER BY c.counted_at DESC LIMIT 1)) > 0)))
       ORDER BY x.item_id`
    // An item merged into one brings its places along: the kept item is on the shelf where the other was.
    const merges = await itemMerges(tx, tenantId)
    const kept = merges.length ? (await tx`SELECT id FROM inv_items WHERE tenant_id = ${tenantId} AND is_active AND id = ANY(${[...new Set(merges.map(m => nowItem(merges, m.from)))]}::uuid[])`).map(r => r.id) : []
    const been = kept.length ? (await loadStockOnHand(tx, tenantId, { venueIds: [count.venue_id], itemIds: kept })).map(r => r.item_id) : []
    covered = [...new Set([...areas.flatMap(a => a.item_ids), ...seen.map(r => r.item_id), ...been])]
  }
  const inScope = new Set(covered)
  const inArea = new Set()
  const sheet = areas.map(a => {
    const ids = count.kind === 'key' ? a.item_ids.filter(id => inScope.has(id)) : a.item_ids
    ids.forEach(id => inArea.add(id))
    return { id: a.id, name: a.name, item_ids: ids }
  })
  return { areas: sheet, other: covered.filter(id => !inArea.has(id)), item_ids: covered }
}

// ── Waste (phase 4b, migration 308) ───────────────────────────────────

/** The group's starting reasons, once (a flag on stock_settings, so deleting them all doesn't bring them back). */
export async function ensureWasteReasons(tx, tenantId) {
  const [s] = await tx`SELECT waste_reasons_seeded FROM stock_settings WHERE tenant_id = ${tenantId}`
  if (s?.waste_reasons_seeded) return
  const rows = WASTE_REASON_SEEDS.map((r, i) => ({ tenant_id: tenantId, name: r.name, kind: r.kind, sort_order: i }))
  await tx`INSERT INTO waste_reasons ${tx(rows, 'tenant_id', 'name', 'kind', 'sort_order')} ON CONFLICT DO NOTHING`
  await tx`
    INSERT INTO stock_settings (tenant_id, waste_reasons_seeded) VALUES (${tenantId}, true)
    ON CONFLICT (tenant_id) DO UPDATE SET waste_reasons_seeded = true`
}

/** The group's waste reasons in their order, each with how many entries use it. */
export async function loadWasteReasons(tx, tenantId) {
  await ensureWasteReasons(tx, tenantId)
  return tx`
    SELECT r.id, r.name, r.kind, r.sort_order, r.is_active,
           (SELECT count(*)::int FROM stock_waste w WHERE w.reason_id = r.id AND w.tenant_id = r.tenant_id) AS used
      FROM waste_reasons r WHERE r.tenant_id = ${tenantId}
     ORDER BY r.sort_order, lower(r.name)`
}

/**
 * A venue's trading day (YYYY-MM-DD) at a moment, from its row: { timezone,
 * day_starts_at } (pos_settings' day start, read with the venue; DAY_STARTS_AT
 * when it has none). Before the day start it is still yesterday's trading day,
 * so a Monday at 03:30 is Sunday's and its week last week's. The one rule for
 * "the venue's day now" (venueDay(), venueToday(), the food cost week and the
 * Overview's tile): never the calendar date in the zone.
 */
export const venueTradingDay = (venue, at = new Date()) =>
  businessDate(at, venue?.timezone || 'Europe/London', venue?.day_starts_at || DAY_STARTS_AT)

/** The venue's trading day (YYYY-MM-DD) at a moment: its till's day start, else DAY_STARTS_AT, in its time zone. */
export async function venueDay(tx, tenantId, venueId, at = new Date()) {
  const [v] = await tx`
    SELECT v.timezone, ps.day_starts_at FROM venues v
      LEFT JOIN pos_settings ps ON ps.venue_id = v.id AND ps.tenant_id = v.tenant_id
     WHERE v.id = ${venueId} AND v.tenant_id = ${tenantId}`
  return venueTradingDay(v, at)
}

/**
 * The cost engine's ctx for breaking dishes and batches into items: every
 * recipe, link, option rule and option, and every dish on a menu (the
 * draft's definition over what is live: a till sells from the live release,
 * which keeps the draft's ids). Prices aren't needed: what an item cost is
 * the weighted average paid at the venue (costLookup()), never the recipe's standard.
 * at(moment) gives it as it was then for an item merged into another since.
 */
export async function wasteCtx(tx, tenantId) {
  const [{ ctx }, merges, holds] = await Promise.all([coverageCtx(tx, tenantId), itemMerges(tx, tenantId), loadHolds(tx, tenantId)])
  // at(moment): the ctx for something thrown away at a moment, before an item was merged into another (migration 410).
  // And with the prep recipes kept as stock then: a batch thrown away is the batch, not its ingredients again.
  const back = ctxBefore(merges)
  const kept = heldAt(holds)
  const now = { ...ctx, _memo: new Map() }
  return { ...now, at: when => kept(back(now, when), when) }
}

/**
 * The till's voids marked wasted (pos_check_lines.void_waste: the dish had
 * been made), generated test sales left out (decision D10): each with its
 * venue, moment (the void's, else the line's send), trading day (its till
 * day's, else the venue's at that moment: the till's day start), dish, qty,
 * reason (voidReason(): the group's reason of that name, else the void's
 * words as preparation), who voided it (the till's staff), its check, and
 * its items with what each cost at the void's moment, and what couldn't be
 * broken in (gaps). Read only: the till is their record.
 *
 * The items are kept (stock_void_waste, migration 310) the first time a void
 * is read, so a dish that later leaves every menu, or a recipe or link
 * changed, leaves past waste as it was (D9: closed periods never change).
 * A void is broken in (itemsOf() through the recipe its dish uses at its
 * venue, revenue stream and order type, its options and a meal deal's picks
 * from the check's own record) when nothing is kept for it, when its own
 * record changed since (another moment or quantity), or while its till day
 * is open (D9: open days are recomputed); a dish on no menu now keeps what
 * was kept, and isn't kept when nothing was (it would say nothing). Keeping
 * is skipped where the transaction can't write as it reads (a report run's
 * repeatable read, a read-only one): what is read is the same.
 * from / to: moments; days: { from, to } trading days (YYYY-MM-DD);
 * stale: only voids with nothing kept, or whose record changed (the sweep);
 * since: only voids from that moment on.
 */
export async function loadWastedVoids(tx, tenantId, { venueIds = null, from = null, to = null, days = null, ctx = null, reasons = null, stale = false, since = null, ledger = false } = {}) {
  if (venueIds && !venueIds.length) return []
  const rows = await tx`
    SELECT x.* FROM (
      SELECT l.id, l.check_id, c.venue_id, c.number, c.number_code, l.item_id AS dish_id, l.name, l.qty::float8 AS qty,
             l.void_reason, COALESCE(l.voided_at, l.sent_at, c.opened_at) AS at, l.gross::int AS gross,
             COALESCE(d.business_date, ((COALESCE(l.voided_at, l.sent_at, c.opened_at) - (COALESCE(ps.day_starts_at, ${DAY_STARTS_AT}) || ':00')::interval)
                                         AT TIME ZONE COALESCE(v.timezone, 'Europe/London'))::date) AS day,
             (d.id IS NOT NULL AND d.closed_at IS NULL) AS day_open,
             COALESCE(l.revenue_stream_id, c.revenue_stream_id) AS revenue_stream_id, c.order_type_id, s.name AS by,
             k.line_id IS NOT NULL AS kept, k.at AS kept_at, k.qty::float8 AS kept_qty, k.recipe_id AS kept_recipe_id,
             k.recipe_name AS kept_recipe_name, k.gaps AS kept_gaps
        FROM pos_check_lines l
        JOIN pos_checks c ON c.id = l.check_id AND c.tenant_id = l.tenant_id
        JOIN venues v ON v.id = c.venue_id AND v.tenant_id = c.tenant_id
        LEFT JOIN pos_settings ps ON ps.venue_id = v.id AND ps.tenant_id = v.tenant_id
        LEFT JOIN pos_days d ON d.id = l.void_day_id AND d.tenant_id = l.tenant_id
        LEFT JOIN cash_staff s ON s.id = l.voided_by AND s.tenant_id = l.tenant_id
        LEFT JOIN stock_void_waste k ON k.tenant_id = l.tenant_id AND k.line_id = l.id
       WHERE l.tenant_id = ${tenantId} AND l.status = 'voided' AND l.void_waste AND NOT c.is_generated
         ${venueIds ? tx`AND c.venue_id = ANY(${venueIds}::uuid[])` : tx``}
    ) x
     WHERE true
       ${from ? tx`AND x.at >= ${ts(from)}` : tx``}
       ${to ? tx`AND x.at <= ${ts(to)}` : tx``}
       ${since ? tx`AND x.at >= ${ts(since)}` : tx``}
       ${days?.from ? tx`AND x.day >= ${days.from}::date` : tx``}
       ${days?.to ? tx`AND x.day <= ${days.to}::date` : tx``}
       ${stale ? tx`AND (NOT x.kept OR date_trunc('milliseconds', x.kept_at) <> date_trunc('milliseconds', x.at) OR x.kept_qty <> x.qty)` : tx``}
     ORDER BY x.at, x.id`
  if (!rows.length) return []
  const fresh = rows.filter(r => !sameRecord(r) || r.day_open)
  const keptIds = rows.filter(r => r.kept).map(r => r.id)
  const dishLines = fresh.filter(r => r.dish_id).map(r => r.id)
  const [keptItems, why, lines] = await Promise.all([
    keptIds.length ? tx`
      SELECT line_id, item_id, qty_base::float8 AS qty_base, cost_per_base::float8 AS cost_per_base
        FROM stock_void_waste_items WHERE tenant_id = ${tenantId} AND line_id = ANY(${keptIds}::text[])
       ORDER BY line_id, item_id` : [],
    reasons || tx`SELECT id, name, kind FROM waste_reasons WHERE tenant_id = ${tenantId}`,
    // The check's own record of each line broken in now: its options and a meal deal's picks.
    dishLines.length ? tx`
      SELECT l.id, (SELECT j FROM jsonb_array_elements(c.state->'lines') j WHERE j->>'id' = l.id LIMIT 1) AS line
        FROM pos_check_lines l JOIN pos_checks c ON c.id = l.check_id AND c.tenant_id = l.tenant_id
       WHERE l.tenant_id = ${tenantId} AND l.id = ANY(${dishLines}::text[])` : [],
  ])
  const keptOf = new Map()
  for (const i of keptItems) {
    if (!keptOf.has(i.line_id)) keptOf.set(i.line_id, [])
    keptOf.get(i.line_id).push({ item_id: i.item_id, qty_base: i.qty_base, cost_per_base: i.cost_per_base })
  }
  const kept = r => ({
    items: keptOf.get(r.id) || [], gaps: r.kept_gaps || [],
    recipe: r.kept_recipe_name ? { id: r.kept_recipe_id, name: r.kept_recipe_name } : null,
  })

  // Broken in now: by the recipe now, with each item's cost at the void's moment.
  const made = new Map()
  if (fresh.length) {
    const engine = dishLines.length ? await (ctx || wasteCtx(tx, tenantId)) : null
    const lineOf = new Map(lines.map(l => [l.id, l.line || {}]))
    const parts = new Map()
    for (const r of fresh) {
      if (!r.dish_id) {
        parts.set(r.id, { items: [], gaps: [r.name + ' was typed in on the till (no dish), so it has no recipe'], recipe: null, known: true })
        continue
      }
      const line = lineOf.get(r.id) || {}
      const known = !!(engine.dishes?.get ? engine.dishes.get(r.dish_id) : engine.dishes?.[r.dish_id])
      parts.set(r.id, {
        ...itemsOf({
          dish_id: r.dish_id, qty: r.qty, options: line.modifiers || [], picks: line.combo ?? null,
          scope: { venue_id: r.venue_id, revenue_stream_id: r.revenue_stream_id, order_type_id: r.order_type_id },
        }, engine.at ? engine.at(r.at) : engine),
        known,
      })
    }
    const itemIds = [...new Set([...parts.values()].flatMap(p => p.items.map(i => i.item_id)))]
    const latest = new Date(Math.max(...fresh.map(r => ts(r.at).getTime())))
    // For the paid ledger itself (ledger: true) no cost: it would read this ledger again.
    const costOf = itemIds.length && !ledger ? await costLookup(tx, tenantId, [...new Set(fresh.map(r => r.venue_id))], itemIds, latest) : () => null
    for (const r of fresh) {
      const p = parts.get(r.id)
      // A dish on no menu now says nothing about the void: what was kept stands (nothing, when nothing was).
      if (!p.known && r.kept) continue
      made.set(r.id, {
        items: p.items.map(i => ({ item_id: i.item_id, qty_base: i.qty_base, cost_per_base: costOf(r.venue_id, i.item_id, r.at) })),
        gaps: p.gaps, recipe: p.recipe, keep: p.known,
      })
    }
    if (!ledger) await keepVoidWaste(tx, tenantId, rows.filter(r => made.get(r.id)?.keep && !sameBreakdown(r, kept(r), made.get(r.id))), made)
  }

  return rows.map(r => {
    const rr = voidReason(r.void_reason, why)
    const parts = made.get(r.id) || kept(r)
    return {
      id: r.id, kind: 'till_void', check_id: r.check_id, check_number: r.number_code || (r.number != null ? String(r.number) : null),
      venue_id: r.venue_id, at: r.at, day: dayOf(r.day), dish_id: r.dish_id, name: r.name, qty: r.qty, unit: 'each',
      reason_id: rr.reason_id, reason: rr.reason, reason_kind: rr.kind, by: r.by || null, gross_pence: r.gross,
      revenue_stream_id: r.revenue_stream_id, order_type_id: r.order_type_id,
      items: parts.items, gaps: parts.gaps, recipe: parts.recipe,
    }
  })
}

const dayOf = d => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10))

/** Whether what is kept for a void was broken in for its record as it is (the same moment, to the millisecond a Date holds, and quantity). */
const sameRecord = r => r.kept && ts(r.kept_at).getTime() === ts(r.at).getTime() && Number(r.kept_qty) === Number(r.qty)

/** Whether a void's breakdown now is what is kept for it already (its record, items, costs, gaps and recipe). */
function sameBreakdown(r, kept, made) {
  if (!sameRecord(r)) return false
  const key = p => JSON.stringify([
    [...p.items].sort((a, b) => String(a.item_id).localeCompare(String(b.item_id)))
      .map(i => [i.item_id, Math.round(Number(i.qty_base) * 10000), i.cost_per_base == null ? null : Math.round(Number(i.cost_per_base) * 1e8)]),
    p.gaps || [], p.recipe?.id ?? null, p.recipe?.name ?? null,
  ])
  return key(kept) === key(made)
}

/**
 * Keep the breakdown of these voids (stock_void_waste and its items),
 * replacing what was kept for them. Only where the transaction reads each
 * statement afresh and can write (read committed, not read only), under the
 * group's lock so two reads keeping the same void one after the other both
 * land; in a savepoint, so a read never fails for want of keeping.
 */
async function keepVoidWaste(tx, tenantId, rows, made) {
  if (!rows.length) return
  const [mode] = await tx`SELECT current_setting('transaction_isolation') AS iso, current_setting('transaction_read_only') AS ro`
  if (mode.iso !== 'read committed' || mode.ro === 'on') return
  try {
    await tx.savepoint(async sp => {
      await sp`SELECT pg_advisory_xact_lock(hashtext(${'stock_void_waste:' + tenantId}))`
      const ids = rows.map(r => r.id)
      // A void told to the group's rules already stays told (told_at: services/stockWasteEvents.js).
      const was = await sp`DELETE FROM stock_void_waste WHERE tenant_id = ${tenantId} AND line_id = ANY(${ids}::text[]) RETURNING line_id, told_at`
      const told = new Map(was.map(w => [w.line_id, w.told_at]))
      await sp`INSERT INTO stock_void_waste ${sp(rows.map(r => {
        const m = made.get(r.id)
        return {
          tenant_id: tenantId, line_id: r.id, check_id: r.check_id, venue_id: r.venue_id, at: ts(r.at), qty: r.qty,
          recipe_id: m.recipe?.id ?? null, recipe_name: m.recipe?.name ?? null, gaps: sp.json(m.gaps || []),
          told_at: told.get(r.id) ?? null,
        }
      }), 'tenant_id', 'line_id', 'check_id', 'venue_id', 'at', 'qty', 'recipe_id', 'recipe_name', 'gaps', 'told_at')}`
      const items = rows.flatMap(r => made.get(r.id).items.filter(i => Number(i.qty_base) !== 0).map(i => ({
        tenant_id: tenantId, line_id: r.id, item_id: i.item_id, qty_base: i.qty_base, cost_per_base: i.cost_per_base ?? null,
      })))
      if (items.length) await sp`INSERT INTO stock_void_waste_items ${sp(items, 'tenant_id', 'line_id', 'item_id', 'qty_base', 'cost_per_base')}`
    })
  } catch {
    // Kept on a later read, or by the sweep.
  }
}

/**
 * The sweep (jobs/stock-voids.js, every few minutes): each group's voids
 * marked wasted in the last SWEEP_DAYS with nothing kept for them yet (or
 * whose record changed) are broken in and kept, so what a void took off is
 * kept within minutes of it, whoever reads stock and whenever. System mode,
 * each group in its own transaction, every query filtered by that group.
 */
export const SWEEP_DAYS = 14
export async function sweepVoidWaste(log = null) {
  const since = new Date(Date.now() - SWEEP_DAYS * DAY)
  const groups = await systemSql`
    SELECT DISTINCT l.tenant_id FROM pos_check_lines l
      JOIN pos_checks c ON c.id = l.check_id AND c.tenant_id = l.tenant_id
      LEFT JOIN stock_void_waste k ON k.tenant_id = l.tenant_id AND k.line_id = l.id
     WHERE l.status = 'voided' AND l.void_waste AND NOT c.is_generated
       AND COALESCE(l.voided_at, l.sent_at, c.opened_at) >= ${since}
       AND (k.line_id IS NULL OR k.qty <> l.qty
            OR date_trunc('milliseconds', k.at) <> date_trunc('milliseconds', COALESCE(l.voided_at, l.sent_at, c.opened_at)))`
  const total = { groups: 0, voids: 0 }
  for (const { tenant_id: tenantId } of groups) {
    try {
      const n = await withSystem(async tx => (await loadWastedVoids(tx, tenantId, { stale: true, since })).length)
      total.groups++
      total.voids += n
    } catch (err) {
      log?.warn?.({ err: err?.message, tenantId }, 'Till voids sweep failed for a group')
    }
  }
  return total
}

// ── A save sent again after a lost answer (migration 410) ───────────────
// Logging waste, sending stock and an adjustment make a new record each time, so the same
// one sent again would count twice. Its window makes a key (`save_key`, a uuid) and sends it
// with every try; the record keeps the key and a hash of what was sent.
const KEYED = { stock_waste: 'venue_id', stock_production: 'venue_id', work_ready: 'venue_id', stock_transfers: 'from_venue_id', stock_adjustments: 'venue_id', kitchen_asks: 'to_venue_id' }

/** What a record keeps of the save that made it, from the route's parsed body (its fields are in the schema's order). */
export function saveMark({ save_key, ...sent }) {
  return save_key
    ? { save_key, save_hash: createHash('sha256').update(JSON.stringify(sent)).digest('hex') }
    : { save_key: null, save_hash: null }
}

/**
 * The record this save made already at this venue: { id, same } (same: nothing was changed
 * since), or null. Asked first in the save's own transaction: one still on its way with the
 * same key is waited for, so of two at once the second finds the first.
 */
export async function savedBefore(tx, tenantId, table, venueId, mark) {
  if (!mark.save_key) return null
  await tx`SELECT pg_advisory_xact_lock(hashtext(${'stock_save:' + mark.save_key}))`
  const [row] = await tx`
    SELECT id, save_hash FROM ${tx(table)}
     WHERE tenant_id = ${tenantId} AND ${tx(KEYED[table])} = ${venueId} AND save_key = ${mark.save_key}`
  return row ? { id: row.id, same: row.save_hash === mark.save_hash } : null
}

/** The refusal of a save changed since its last try, which did get there: said: what is saved, instead: what to do about it. */
export const changedSince = (id, said, instead) => httpError(409,
  'Your last try did get there: ' + said + '. What you changed since isn\'t saved: ' + instead + '.', { code: 'saved_before', id })

/**
 * The names of both ends of transfers the person can see: [{ id, name }]. The
 * one thing about a venue that isn't theirs someone limited is shown
 * (docs/VENUE_ACCESS.md 5). The transfers are read with their limit first.
 */
export async function transferVenueNames(tx, tenantId, transferIds) {
  const seen = await tx`SELECT from_venue_id, to_venue_id FROM stock_transfers WHERE tenant_id = ${tenantId} AND id = ANY(${transferIds}::uuid[])`
  const ids = [...new Set(seen.flatMap(t => [t.from_venue_id, t.to_venue_id]))]
  return wholeGroup(tx, () => tx`SELECT id, name FROM venues WHERE tenant_id = ${tenantId} AND id = ANY(${ids}::uuid[])`)
}
