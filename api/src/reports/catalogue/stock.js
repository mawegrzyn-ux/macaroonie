// src/reports/catalogue/stock.js
//
// Stock in the report catalogue (migration 287; inventory phase 4a,
// migrations 305 to 307): what is on hand, every move of stock (the
// ledger), the counts and each item's line in them (expected against
// counted), and adjustments. On hand, the ledger and the count lines are
// worked out in code for each run by the Stock page's own rules
// (work/stock.js, services/stockSvc.js, shared/stock.js): the last approved
// count plus deliveries and adjustments since, less what sales took off
// (usage from sales, phase 5: one move per item per trading day).
// Quantities are in each item's base unit (grams, millilitres or each), so
// only add up items kept in the same unit. Values are in pounds, at what
// the item cost at the venue then (the average paid, else the last price
// paid), and need Costing view: a value tells what suppliers charge. A
// delivery's own value (Paid: what was received at its supplier's price)
// is that supplier's price and line total, so it needs purchasing prices
// (Supplier orders setup), as the purchasing subjects' money does. Phase 4b
// (migrations 308 and 309): waste (logged, and the till's voids marked
// wasted, broken into items through the recipe; test till sales left out)
// and transfers between venues (sent, received, lost in transit), both
// worked out in code too; on hand and the ledger take them in. Phase 6a
// (migration 312): stock periods between two approved full counts, their
// variance per item (actual usage against theoretical, waste, the
// unexplained part: shared/variance.js) and food cost actual and
// theoretical, a closed period's figures as they were frozen. Phase 9a
// (migrations 319 and 320): the order form's suggestions (Suggest, every one kept,
// shared/forecast.js; migration 407) beside what was placed and received,
// and once the days a suggestion was for have passed, what sales took over
// them against the forecast.

import { subject, text, number, money, percent, yesno, choice, moment, date, sum, count, countDistinct, ratio, one } from './define.js'
import { STOCK_TABLES, MOVE_TABLES, COUNT_LINE_TABLES, ADJUSTMENT_TABLES, WASTE_TABLES, TRANSFER_TABLES, VARIANCE_TABLES } from '../work/stock.js'
import { WASTE_KINDS, WASTE_WHAT, TRANSFER_STATUSES, MOVE_KINDS } from '../../../../shared/stock.js'
import { SALE_KINDS } from '../../../../shared/drinks.js'
import { USAGE_CHANNELS } from '../../../../shared/costing.js'
import { ENDED, STATES } from '../../../../shared/foodKeeps.js'

const COSTING = 'costing'
const PRICES = 'purchasing_setup'
const pounds = (src, opts = {}) => money(src, { unit: 'pounds', needs: COSTING, ...opts })
const value = (src, opts = {}) => sum(src, { type: 'money', unit: 'pounds', needs: COSTING, ...opts })

const UNITS = { g: 'Grams', ml: 'Millilitres', each: 'Each' }
const KINDS = { full: 'Full count', key: 'Key items' }
const STATUSES = { draft: 'Counting', submitted: 'Waiting for approval', approved: 'Approved', cancelled: 'Cancelled' }
const MOVES = Object.fromEntries(Object.entries(MOVE_KINDS).map(([k, v]) => [k, v.label]))
const WASTE_KIND_LABELS = Object.fromEntries(Object.entries(WASTE_KINDS).map(([k, v]) => [k, v.label]))
const WASTE_SOURCES = { logged: 'Logged', till_void: 'Till void marked wasted' }
const TRANSFER_STATUS_LABELS = { ...TRANSFER_STATUSES }
const TRANSFER_DIRECTIONS = { out: 'Sent from here', in: 'Received here' }
const ITEM_NAME = '(SELECT i.name FROM inv_items i WHERE i.id = {t}.item_id AND i.tenant_id = {t}.tenant_id)'
const ITEM_UNIT = '(SELECT i.base_unit FROM inv_items i WHERE i.id = {t}.item_id AND i.tenant_id = {t}.tenant_id)'
// Phase 5: a sold dish's order type and revenue stream (plain ids: one gone reads empty), and where it was sold.
const TYPE_NAME = '(SELECT o.name FROM order_types o WHERE o.id = {t}.order_type_id AND o.tenant_id = {t}.tenant_id)'
const STREAM_NAME = '(SELECT r.name FROM pos_revenue_streams r WHERE r.id = {t}.revenue_stream_id AND r.tenant_id = {t}.tenant_id)'
const DISH_CHANNELS = { ...USAGE_CHANNELS, remake: 'Made again by the kitchen' }
// A dish the kitchen made again was used and not sold (channel 'remake'): in the theoretical cost, never in units or margins.
const SOLD = "({t}.channel <> 'remake')"

// Phase 9a, since 23 Dec 2026 judged against what was placed and received (inventory.suggest-report-placed,
// migration 407): each suggestion Suggest made for a restaurant order's line (every one; `latest` the last on
// its line), with its order's venue and status. What was placed is read from the purchase orders the order
// made (its own, those split off it, and those of every request split from it, once none waits for approval), as they stand: a quantity
// changed there, a split or a cancelled order is followed. What another restaurant order added to one of its lines
// (added_qty) isn't its own; what this one added to an order already open is its placed_base there, never more
// than was added to the line and is still on it. Received: the same share of what was booked in, once none of those orders is still to
// come. And what sales took over the days the suggestion was for (from the day it was made, less what sales had
// taken that day before it, up to the delivery after next), only once the usage job has worked out a day after them.
const SUGGESTIONS = `(
  SELECT g.id, g.tenant_id, g.venue_id, g.order_id, g.item_id, g.item_name, g.base_unit, g.latest, g.suggested_qty, g.suggested_base,
         g.suggestion_basis, g.forecast_base, g.window_from, g.window_to, g.delivery_date, g.suggested_at, g.suggested_by, g.order_status,
         g.submitted_at, g.supplier_name, g.pack_base, g.actual_base,
         CASE WHEN pl.unplaced = 0 THEN pl.placed_base END AS placed_base,
         CASE WHEN pl.unplaced = 0 AND pl.waiting = 0 THEN pl.received_base END AS received_base
    FROM (
      SELECT x.id::text AS id, x.tenant_id, o.venue_id, x.order_id, x.item_id, i.name AS item_name, i.base_unit, x.latest,
             x.qty AS suggested_qty, x.qty_base AS suggested_base, x.basis AS suggestion_basis, x.forecast_base, x.window_from, x.window_to,
             x.delivery_date, x.suggested_at, x.suggested_by, o.status AS order_status, o.submitted_at,
             (SELECT s.name FROM suppliers s WHERE s.id = x.supplier_id AND s.tenant_id = x.tenant_id) AS supplier_name,
             CASE WHEN x.qty > 0 THEN x.qty_base / x.qty ELSE (x.working->>'pack_base_qty')::numeric END AS pack_base,
             CASE WHEN EXISTS (SELECT 1 FROM stock_usage_marks m WHERE m.tenant_id = x.tenant_id AND m.venue_id = o.venue_id AND m.day >= x.window_to)
                  THEN COALESCE((SELECT sum(u.qty_base) FROM stock_usage_days u
                                  WHERE u.tenant_id = x.tenant_id AND u.venue_id = o.venue_id AND u.item_id = x.item_id
                                    AND u.day >= x.window_from AND u.day < x.window_to), 0)
                       + COALESCE((SELECT sum(pi.qty_base) FROM stock_production_items pi JOIN stock_production p ON p.id = pi.production_id AND p.tenant_id = pi.tenant_id
                                    WHERE pi.tenant_id = x.tenant_id AND p.venue_id = o.venue_id AND pi.item_id = x.item_id AND p.undone_at IS NULL
                                      AND p.day >= x.window_from AND p.day < x.window_to), 0)
                       - COALESCE((x.working->'days'->0->>'used')::numeric, 0)
             END AS actual_base
        FROM supply_order_suggestions x
        JOIN supply_orders o ON o.id = x.order_id AND o.tenant_id = x.tenant_id
        JOIN inv_items i ON i.id = x.item_id AND i.tenant_id = x.tenant_id
    ) g
    CROSS JOIN LATERAL (
      WITH RECURSIVE fam AS (
        SELECT g.order_id AS id
        UNION
        SELECT so.id FROM supply_orders so JOIN fam f ON so.split_from = f.id WHERE so.tenant_id = g.tenant_id
      )
      SELECT (SELECT count(so.id) FROM supply_orders so JOIN fam f ON f.id = so.id WHERE so.tenant_id = g.tenant_id AND so.status <> 'submitted') AS unplaced,
             COALESCE(sum(p.part * p.pack_base_qty), 0) AS placed_base,
             COALESCE(sum(CASE WHEN p.qty > 0 THEN COALESCE(p.received_qty, 0) * p.pack_base_qty * p.part / p.qty END), 0) AS received_base,
             count(*) FILTER (WHERE p.status <> 'received') AS waiting
        FROM (
          SELECT l.qty, l.received_qty, l.pack_base_qty, po.status, GREATEST(l.qty - l.added_qty, 0) AS part
            FROM purchase_order_lines l JOIN purchase_orders po ON po.id = l.po_id AND po.tenant_id = l.tenant_id
           WHERE l.tenant_id = g.tenant_id AND l.item_id = g.item_id AND po.status <> 'cancelled'
             AND po.supply_order_id IN (SELECT f.id FROM fam f)
          UNION ALL
          SELECT l.qty, l.received_qty, l.pack_base_qty, po.status, LEAST(l.added_qty, sl.placed_base / l.pack_base_qty) AS part
            FROM fam f
            JOIN supply_orders so ON so.id = f.id
            JOIN supply_order_lines sl ON sl.order_id = so.id AND sl.item_id = g.item_id AND sl.tenant_id = so.tenant_id AND sl.placed_base > 0
            JOIN purchase_orders po ON po.id = ANY(so.added_to_po_ids) AND po.tenant_id = so.tenant_id AND po.status <> 'cancelled'
            JOIN purchase_order_lines l ON l.po_id = po.id AND l.tenant_id = po.tenant_id AND l.item_id = g.item_id AND l.added_qty > 0
           WHERE so.tenant_id = g.tenant_id
        ) p
    ) pl
)`
const PLACED_AS_SUGGESTED = 'abs({t}.placed_base - {t}.suggested_base) < 0.001'
const SUGGEST_BASIS = { forecast: 'From sales', par: 'Up to the usual amount (no sales use)' }
// What the restaurant order did with a suggestion (its supplier, what was ordered, its status, who and when) is
// purchasing's, as on Restaurant orders: Stock view alone sees the suggestion and the forecast, not the order.
const ORDERING = 'purchasing'
const ORDER_STATUS = { draft: 'Being filled in', requested: 'Waiting for approval', submitted: 'Placed' }

/** Where these subjects come in the catalogue (index.js gathers this folder by it, then by file name). */
export const order = 102

/**
 * This area's tables that no subject reads, and why (decisions.js gathers
 * them). Counts, their lines, adjustments and the areas' names (on count
 * lines) are read; the rest is how counting is set up.
 */
export const decisions = {
  settings: [
    // The items on each area's shelves, the key-item lists, the group's approval and blind settings, each venue's count day.
    'stock_area_items', 'stock_key_lists', 'stock_key_list_items', 'stock_settings', 'stock_venue_settings',
    // Wave 6 (migration 403): each venue's count rota.
    'stock_count_rota',
    // Migration 414: which prep recipes are kept as stock, and since when.
    'stock_batches',
    // Migration 450: how long each thing keeps once thawed, opened or cut; the dates it gave are on each container.
    'food_keeps',
    // Migration 451: how much to have ready on each weekday, the group's and a venue's own, with the last count typed for the prep list.
    'work_levels', 'work_level_venues',
    // Migration 420: which venues are central kitchens, what they supply and to whom.
    'central_kitchens', 'central_kitchen_items', 'central_kitchen_venues',
    // (waste_reasons is read by Waste: a till void counts under the group's reason of its name.)
  ],
  out: {
    // Usage from sales (phase 5): each worked-out day's fingerprint, and each venue's run (its lease, the days marked).
    'how the usage job keeps track of what it has worked out, not figures': ['stock_usage_marks', 'stock_usage_venues'],
    // Migration 420: a list of work. What was sent for it, and what of it arrived, is Transfers.
    'what venues asked a central kitchen for: what was sent and arrived is on Transfers': ['kitchen_asks', 'kitchen_ask_lines'],
    // Phase 6b (migration 313): the dishes the cost targets sweep last found over target, so a rule fires once per crossing.
    'what the cost targets sweep last found, so a rule fires once a crossing: Dish margins has the figures': ['cost_target_states'],
  },
  // Phase 9a (migration 319): stock_settings.buffer_pct is a setting (stock_settings is listed above);
  // supply_order_suggestions and supply_order_lines.placed_base (migration 407) are read by Suggested orders.
}

const itemFields = () => ({
  item_name: text('item_name', { label: 'Item' }),
  base_unit: choice('base_unit', UNITS, { label: 'Measured in' }),
})

// How much of a sold row was costed, by units, as costedPart() in shared/costing.js has it, and what the
// row counts as (saleKind() in shared/drinks.js), in SQL: api/test/stock-wave7.test.mjs holds each to its rule.
export const COSTED_SHARE = '(CASE WHEN {t}.cost IS NULL THEN 0 WHEN {t}.qty = 0 THEN 1 ELSE 1 - LEAST(1, GREATEST(0, {t}.uncosted_qty / {t}.qty)) END)'
export const SALE_KIND = "(CASE WHEN {t}.item_type = 'service' OR {t}.left_out = 'service' THEN NULL WHEN {t}.item_type = 'goods' THEN 'goods' WHEN {t}.drink THEN 'drink' ELSE 'food' END)"

export const subjects = [
  // Moved from purchasing (purchasing.stock) in phase 4a.
  subject({
    key: 'stock.on_hand',
    label: 'Stock on hand',
    one: 'item at a venue',
    area: 'stock',
    module: 'stock',
    about: 'Each item at each venue that was counted, delivered or adjusted there: its last approved stock count, what was received and adjusted since, and what that leaves on hand now, in the item\'s own unit (grams, millilitres or each), less what sales took off (usage from sales, up to its last run). Not by period: it is now.',
    from: { work: 'stock_on_hand', tables: STOCK_TABLES },
    idType: 'text',
    venue: 'venue_id',
    name: 'item_name',
    open: { page: '/stock?venue=:venue&item=:id', module: 'stock', id: 'item_id', with: { venue: 'venue_id' } },
    fields: {
      ...itemFields(),
      category: text('category', { label: 'Category' }),
      on_hand: number('on_hand', { label: 'On hand', synonyms: ['stock', 'stock level', 'in stock', 'how much we have'], about: 'The last approved count plus what was received and adjusted since. Empty until the item is counted at the venue.' }),
      counted: number('counted', { label: 'Last count' }),
      counted_at: moment('counted_at', { label: 'Counted at' }),
      received_since: number('received_since', { label: 'Received since the count', about: 'Delivered and booked in at the venue after the last count (everything received, when never counted).' }),
      adjusted_since: number('adjusted_since', { label: 'Adjusted since the count' }),
      sold_since: number('sold_since', { label: 'Taken off by sales since the count', synonyms: ['used by sales', 'sold since'], about: 'What usage from sales took off since the last count (below zero), up to its last run.' }),
      never_counted: yesno('never_counted', { label: 'Never counted' }),
      value: pounds('value', { label: 'Stock value', about: 'On hand at what the item cost at the venue lately: the average paid over the last 90 days, else the last price paid.' }),
    },
    measures: {
      total_on_hand: sum('on_hand', { label: 'Total on hand', about: 'Added up in each item\'s own unit: only add up items counted the same way.' }),
      items: count({ label: 'Items' }),
      uncounted: count({ label: 'Items never counted', where: '{t}.never_counted' }),
      stock_value: value('value', { label: 'Stock value', synonyms: ['value of stock', 'stock worth'] }),
    },
    links: {
      item: one('purchasing.items', 'item_id', { label: 'Item' }),
    },
    list: ['item_name', 'venue.name', 'on_hand', 'base_unit', 'counted_at', 'received_since'],
    sort: [{ by: 'item_name', dir: 'asc' }],
  }),

  subject({
    key: 'stock.moves',
    label: 'Stock moves',
    one: 'move of stock',
    area: 'stock',
    module: 'stock',
    about: 'Every move of stock at a venue, the ledger: each delivery booked in, each approved count, each adjustment, each item wasted (the till\'s voids marked wasted too), each prep batch made with what went into it, and each transfer out, in or lost in transit, with the change it made and the balance after it (the balance starts at the first count). A count\'s change is what it found over what was expected. What each trading day\'s sales took off is one move per item (Sales).',
    from: { work: 'stock_moves', tables: MOVE_TABLES },
    idType: 'text',
    venue: 'venue_id',
    date: { sql: '{t}.date', label: 'Day' },
    name: 'item_name',
    open: { page: '/stock?venue=:venue&item=:id', module: 'stock', id: 'item_id', with: { venue: 'venue_id' } },
    fields: {
      ...itemFields(),
      kind: choice('kind', MOVES, { label: 'Kind of move' }),
      at: moment('at', { label: 'When' }),
      change: number('change', { label: 'Change', about: 'In the item\'s own unit: what came in or went out; for a count, what it found over what was expected.' }),
      counted: number('counted', { label: 'Counted' }),
      balance: number('balance', { label: 'Balance after', about: 'What the ledger says was there after the move; empty before the item\'s first count.' }),
      source: text('source', { label: 'From', about: 'The supplier order, the count or the adjustment\'s reason.' }),
      by: text('by', { label: 'By' }),
      value: pounds('value', { label: 'Value', about: 'A count\'s, an adjustment\'s or waste\'s change at what the item cost at the venue then (the average paid, else the last price paid); a transfer\'s at the sender\'s average when it was sent; a prep batch\'s at what its ingredients cost there. Empty for a delivery and a return to the supplier: their value is Paid.' }),
      paid: pounds('paid', { label: 'Paid', needs: PRICES, about: 'A delivery: what was received at the price its supplier charged (the invoice\'s, else the price ordered at); a return to the supplier: what went back at the price paid for it (below zero). Needs supplier prices, as supplier orders do.' }),
    },
    measures: {
      moves: count({ label: 'Moves' }),
      received: sum('change', { label: 'Received', where: "{t}.kind = 'delivery'", about: 'In each item\'s own unit.' }),
      adjusted: sum('change', { label: 'Adjusted', where: "{t}.kind = 'adjustment'", about: 'In each item\'s own unit.' }),
      count_difference: sum('change', { label: 'Count differences', where: "{t}.kind = 'count'", about: 'What counts found over what was expected, in each item\'s own unit.' }),
      received_value: value('paid', { label: 'Value received', needs: PRICES, where: "{t}.kind = 'delivery'" }),
      count_value: value('value', { label: 'Value of count differences', where: "{t}.kind = 'count'", synonyms: ['shrinkage', 'stock loss'] }),
      adjusted_value: value('value', { label: 'Value adjusted', where: "{t}.kind = 'adjustment'" }),
      wasted: sum('change', { label: 'Wasted', where: "{t}.kind = 'waste'", about: 'In each item\'s own unit: below zero.' }),
      wasted_value: value('value', { label: 'Value wasted', where: "{t}.kind = 'waste'", synonyms: ['wastage'] }),
      transferred: sum('change', { label: 'Moved between venues', where: "{t}.kind IN ('transfer_out', 'transfer_in', 'lost_in_transit')", about: 'In each item\'s own unit: out and lost below zero, in above.' }),
      // Migration 414: prep batches kept as stock.
      made: sum('change', { label: 'Made here', where: "{t}.kind = 'made'", about: 'Prep batches made, in each one\'s own unit.' }),
      prepped: sum('change', { label: 'Went into batches', where: "{t}.kind = 'used_in_prep'", about: 'What prep batches took, in each item\'s own unit: below zero.' }),
      // Phase 9b (migration 321): returns to the supplier, at the moment each was made.
      returned: sum('change', { label: 'Returned to suppliers', where: "{t}.kind = 'return'", about: 'In each item\'s own unit: below zero. A cancelled return moves nothing.' }),
      returned_value: value('paid', { label: 'Value returned', needs: PRICES, where: "{t}.kind = 'return'", about: 'What went back at the price paid for it (below zero).' }),
    },
    links: {
      item: one('purchasing.items', 'item_id', { label: 'Item' }),
    },
    list: ['date', 'item_name', 'venue.name', 'kind', 'change', 'balance', 'source', 'by'],
    sort: [{ by: 'at', dir: 'desc' }],
  }),

  subject({
    key: 'stock.counts',
    label: 'Stock counts',
    one: 'count',
    area: 'stock',
    module: 'stock',
    about: 'Every stock count at a venue: a full count (what isn\'t counted is confirmed as zero) or a key-item count from a short list, counting, waiting for approval, approved or cancelled. Only approved counts move stock.',
    from: 'stock_counts',
    venue: 'venue_id',
    date: { sql: '({t}.counted_at AT TIME ZONE {tz})::date', bound: '{t}.counted_at', label: 'Day counted' },
    open: { page: '/stock?tab=counts&venue=:venue&count=:id', module: 'stock', with: { venue: 'venue_id' } },
    fields: {
      kind: choice('kind', KINDS, { label: 'Kind of count' }),
      status: choice('status', STATUSES, { label: 'Status' }),
      key_list: text('key_list_name', { label: 'Key-item list' }),
      counted_at: moment('counted_at', { label: 'Counted at' }),
      started_by: text('started_by', { label: 'Started by' }),
      submitted_at: moment('submitted_at', { label: 'Submitted at' }),
      submitted_by: text('submitted_by', { label: 'Submitted by' }),
      approved_at: moment('approved_at', { label: 'Approved at' }),
      approved_by: text('approved_by', { label: 'Approved by' }),
      cancelled_at: moment('cancelled_at', { label: 'Cancelled at' }),
      note: text('note', { label: 'Note' }),
      lines: number({ sql: '(SELECT count(DISTINCT l.item_id) FROM stock_count_lines l WHERE l.count_id = {t}.id AND l.tenant_id = {t}.tenant_id)' }, { label: 'Items counted', decimals: 0 }),
    },
    measures: {
      counts: count({ label: 'Counts', where: "{t}.status <> 'cancelled'", synonyms: ['stocktake', 'stock take', 'stocktakes'] }),
      approved: count({ label: 'Approved', where: "{t}.status = 'approved'" }),
      waiting: count({ label: 'Waiting for approval', where: "{t}.status = 'submitted'" }),
      full_counts: count({ label: 'Full counts', where: "{t}.kind = 'full' AND {t}.status = 'approved'" }),
    },
    list: ['date', 'venue.name', 'kind', 'status', 'lines', 'submitted_by', 'approved_by'],
    sort: [{ by: 'counted_at', dir: 'desc' }],
    // key_list_id: the list may be deleted; the count keeps its name (key_list_name). counted_by:
    // who started it in a one-step count (started_by says the same). areas_done: the sheet's progress.
    skip: ['key_list_id', 'counted_by', 'areas_done', 'cancelled_by', 'created_at', 'updated_at'],
  }),

  subject({
    key: 'stock.count_lines',
    label: 'Count lines',
    one: 'item in a count',
    area: 'stock',
    module: 'stock',
    about: 'Each item of a submitted or approved stock count: what was counted (its storage areas added), what was expected at the count\'s moment (the last approved count before it plus what moved since), the difference and its value. A full count\'s items nobody counted were confirmed as zero.',
    from: { work: 'stock_count_lines', tables: COUNT_LINE_TABLES },
    idType: 'text',
    venue: 'venue_id',
    date: { sql: '{t}.date', label: 'Day counted' },
    name: 'item_name',
    open: { page: '/stock?tab=counts&venue=:venue&count=:id', module: 'stock', id: 'count_id', with: { venue: 'venue_id' } },
    fields: {
      ...itemFields(),
      counted_at: moment('counted_at', { label: 'Counted at' }),
      kind: choice('kind', KINDS, { label: 'Kind of count' }),
      status: choice('status', STATUSES, { label: 'Count status' }),
      counted: number('counted', { label: 'Counted' }),
      expected: number('expected', { label: 'Expected', about: 'What the ledger said was there at the count\'s moment; empty when the item had never been counted before.' }),
      difference: number('difference', { label: 'Difference', synonyms: ['count difference', 'over or short'], about: 'Counted less expected, in the item\'s own unit: below zero is stock missing.' }),
      value: pounds('value', { label: 'Value of the difference', about: 'The difference at what the item cost at the venue then (the average paid, else the last price paid).' }),
      areas: text('areas', { label: 'Storage areas' }),
      counted_by: text('counted_by', { label: 'Counted by' }),
      confirmed_zero: yesno('confirmed_zero', { label: 'Confirmed as zero' }),
      off: yesno('off', { label: 'Has a difference' }),
      latest: yesno('latest', { label: 'Latest count', about: 'From the venue\'s latest approved count, in any period.' }),
    },
    measures: {
      lines: count({ label: 'Items counted' }),
      items_off: count({ label: 'Items with a difference', where: 'COALESCE({t}.difference, 0) <> 0' }),
      net_value: value('value', { label: 'Net value of differences' }),
      missing_value: value('value', { label: 'Value missing', where: '{t}.value < 0', synonyms: ['shrinkage', 'stock loss', 'missing stock'] }),
      found_value: value('value', { label: 'Value found', where: '{t}.value > 0' }),
      counts: countDistinct('count_id', { label: 'Counts' }),
    },
    list: ['date', 'item_name', 'venue.name', 'counted', 'expected', 'difference', 'value'],
    sort: [{ by: 'value', dir: 'asc' }, { by: 'item_name', dir: 'asc' }],
  }),

  subject({
    key: 'stock.adjustments',
    label: 'Stock adjustments',
    one: 'adjustment',
    area: 'stock',
    module: 'stock',
    about: 'Every adjustment of stock at a venue, for what fits no other record, each with its reason: the quantity as typed and in the item\'s own unit (minus takes stock off), and its value at what the item cost at the venue then. An adjustment is put right by reversing it, which is an adjustment too.',
    from: { work: 'stock_adjustments', tables: ADJUSTMENT_TABLES },
    venue: 'venue_id',
    date: { sql: '{t}.date', label: 'Day adjusted' },
    name: 'reason',
    open: { page: '/stock?tab=adjustments&venue=:venue&adjustment=:id', module: 'stock', with: { venue: 'venue_id' } },
    fields: {
      item_name: text({ sql: ITEM_NAME }, { label: 'Item' }),
      base_unit: choice({ sql: ITEM_UNIT }, UNITS, { label: 'Measured in' }),
      qty: number('qty', { label: 'Quantity as typed' }),
      unit: text('unit', { label: 'Unit as typed' }),
      change: number('qty_base', { label: 'Change', about: 'In the item\'s own unit (grams, millilitres or each): below zero takes stock off.' }),
      reason: text('reason', { label: 'Reason', synonyms: ['why'] }),
      note: text('note', { label: 'Note' }),
      adjusted_at: moment('adjusted_at', { label: 'Adjusted at' }),
      adjusted_by: text('adjusted_by', { label: 'Adjusted by' }),
      reverses: yesno({ sql: '({t}.reverses_id IS NOT NULL)' }, { label: 'Reverses another' }),
      cost_per_base: pounds('cost_per_base', { label: 'Cost per unit', about: 'What one of the item\'s own unit cost at the venue when it was adjusted (the average paid, else the last price paid).' }),
      value: pounds('value', { label: 'Value', synonyms: ['value adjusted', 'cost'], about: 'The change at the cost then: below zero is stock written off.' }),
    },
    measures: {
      adjustments: count({ label: 'Adjustments', synonyms: ['adjustment', 'write-off', 'write-offs'] }),
      value_adjusted: value('value', { label: 'Value adjusted', synonyms: ['value written off', 'adjustments value'] }),
      value_off: value('value', { label: 'Value taken off', where: '{t}.value < 0' }),
      taken_off: count({ label: 'Taken off', where: '{t}.qty_base < 0' }),
      added: count({ label: 'Added', where: '{t}.qty_base > 0' }),
    },
    links: {
      item: one('purchasing.items', 'item_id', { label: 'Item' }),
    },
    list: ['date', 'item_name', 'venue.name', 'change', 'base_unit', 'value', 'reason', 'adjusted_by'],
    sort: [{ by: 'adjusted_at', dir: 'desc' }],
    skip: ['created_at'],
  }),

  // Phase 4b: waste and transfers.
  subject({
    key: 'stock.waste',
    label: 'Waste',
    one: 'item wasted',
    area: 'stock',
    module: 'stock',
    about: 'What was thrown away at a venue, a row for each item of each waste entry: an item logged as wasted, a prep batch or a dish broken into its items by its recipe, and each dish voided on the till and marked wasted (broken into items the same way; test till sales left out). With its reason, WRAP\'s kind (spoilage, preparation or plate), who logged it and, with Costing view, its value at what was paid then. An undone entry is left out; a reversing entry is below zero. An entry that couldn\'t be broken into items is a row with no item. Quantities are in each item\'s own unit.',
    from: { work: 'stock_waste', tables: WASTE_TABLES },
    idType: 'text',
    venue: 'venue_id',
    date: { sql: '{t}.date', label: 'Trading day' },
    name: 'name',
    // The Waste tab at the row's venue on its trading day (?date=), the entry picked out (?waste=: a logged
    // entry's id, or a till void's line id).
    open: { page: '/stock?tab=waste&venue=:venue&date=:date&waste=:id', module: 'stock', id: 'entry_id', with: { venue: 'venue_id', date: 'date' } },
    fields: {
      name: text('name', { label: 'Wasted', synonyms: ['dish', 'what was wasted'], about: 'What was logged: the item, the prep batch or the dish.' }),
      what: choice('what', WASTE_WHAT, { label: 'Logged as' }),
      source: choice('source', WASTE_SOURCES, { label: 'From', about: 'Logged on the Stock page, the phone or by Pepper; or a dish voided on the till and marked wasted.' }),
      entry_qty: number('entry_qty', { label: 'Quantity logged' }),
      entry_unit: text('entry_unit', { label: 'Unit logged' }),
      ...itemFields(),
      qty: number('qty', { label: 'Quantity of the item', about: 'In the item\'s own unit, as bought (after its yield): what it took off stock.' }),
      reason: text('reason', { label: 'Reason', synonyms: ['why', 'waste reason'] }),
      kind: choice('kind', WASTE_KIND_LABELS, { label: 'Kind of waste', synonyms: ['spoilage', 'plate waste', 'preparation waste', 'wrap'], about: 'WRAP\'s three kinds: spoilage (gone off or out of date), preparation (lost in the kitchen) and plate (what guests leave or send back).' }),
      by: text('by', { label: 'Logged by', synonyms: ['who', 'person'] }),
      at: moment('at', { label: 'When' }),
      value: pounds('value', { label: 'Value', about: 'The item\'s quantity at what it cost at the venue then (the average paid, else the last price paid).' }),
      gaps: text('gaps', { label: 'What the recipe couldn\'t say', about: 'Why a batch or a dish couldn\'t be broken into items in full: no recipe, a unit with no size, a draft nobody checked.' }),
      reverses: yesno('reverses', { label: 'Reverses another' }),
    },
    measures: {
      entries: countDistinct('entry_id', { label: 'Waste entries', synonyms: ['wastage', 'waste', 'things wasted', 'binned'], examples: ['waste by reason this week'] }),
      wasted: sum('qty', { label: 'Quantity wasted', about: 'In each item\'s own unit: only add up items kept the same way.' }),
      waste_value: value('value', { label: 'Value wasted', synonyms: ['wastage', 'waste value', 'spoilage', 'cost of waste'], examples: ['what did we waste this week'] }),
      items_wasted: countDistinct('item_id', { label: 'Items wasted' }),
    },
    links: {
      item: one('purchasing.items', 'item_id', { label: 'Item' }),
    },
    list: ['date', 'name', 'entry_qty', 'item_name', 'qty', 'base_unit', 'reason', 'kind', 'by', 'value'],
    sort: [{ by: 'at', dir: 'desc' }],
    skip: ['dish_id', 'check_id'],
  }),

  // inventory.production (migration 414): prep batches kept as stock.
  subject({
    key: 'stock.production',
    label: 'Prep batches made',
    one: 'prep batch',
    area: 'stock',
    module: 'stock',
    about: 'Each batch of a prep recipe kept as stock that was logged as made at a venue (one undone is left out): how much, by whom, its use-by, and with Costing view what its ingredients cost there. What went into it is in Stock moves (Used to make a batch).',
    from: 'stock_production',
    where: '{t}.undone_at IS NULL',
    venue: 'venue_id',
    date: { sql: '{t}.day', label: 'Trading day' },
    name: 'name',
    // The item's history at the venue: the batch is in it, with what went into it.
    open: { page: '/stock?venue=:venue&item=:id', module: 'stock', id: 'item_id', with: { venue: 'venue_id' } },
    fields: {
      name: text('name', { label: 'Prep recipe', synonyms: ['batch', 'what was made'] }),
      qty_base: number('qty_base', { label: 'Made', about: 'In grams, millilitres or each.' }),
      base_unit: choice({ sql: ITEM_UNIT }, UNITS, { label: 'Measured in' }),
      at: moment('made_at', { label: 'Made at' }),
      use_by: moment('use_by', { label: 'Use by', about: 'When it was made plus how long its recipe says it keeps; empty when the recipe doesn\'t say.' }),
      by: text('made_by', { label: 'Logged by', synonyms: ['who', 'person'] }),
      note: text('note', { label: 'Note' }),
      cost: pounds('cost', { label: 'What it cost', about: 'What its ingredients cost at the venue then; empty when one of them had no price or couldn\'t be measured.' }),
      cost_known: yesno({ sql: '{t}.cost IS NOT NULL' }, { label: 'Costed in full' }),
    },
    measures: {
      batches: count({ label: 'Batches made', synonyms: ['production', 'prep made'], examples: ['what did we prep this week'] }),
      made: sum('qty_base', { label: 'Quantity made', about: 'In each one\'s own unit: only add up batches of the same recipe.' }),
      batches_cost: value('cost', { label: 'Cost of batches', about: 'Leaves out a batch whose cost isn\'t known.' }),
    },
    links: { item: one('purchasing.items', 'item_id', { label: 'Item' }) },
    list: ['date', 'name', 'qty_base', 'base_unit', 'by', 'use_by', 'cost'],
    sort: [{ by: 'at', dir: 'desc' }],
    skip: ['recipe_id', 'unpriced', 'gaps', 'undone_by', 'save_key', 'save_hash', 'created_at', 'cost_per_base', 'qty', 'unit'],
  }),

  // How we work, step 7 (migration 450): the containers of food labelled in the kitchen.
  subject({
    key: 'stock.ready',
    label: 'Food labelled in the kitchen',
    one: 'container',
    area: 'stock',
    module: 'stock',
    about: 'Each tray, tub or box of food logged in a venue\'s kitchen as thawed, opened, cut, portioned, delivered, put out or made, with its dates and how it went: used, thrown away, its batch undone, or still on the list. Not stock: what was thrown away is only waste once that is logged (Waste).',
    from: 'work_ready',
    venue: 'venue_id',
    date: { sql: '{t}.day', label: 'Trading day' },
    name: 'name',
    fields: {
      name: text('name', { label: 'What it is', synonyms: ['food', 'product', 'item'] }),
      state: choice('state', Object.fromEntries(Object.entries(STATES).map(([k, s]) => [k, s.label])), { label: 'What was done', synonyms: ['thawed', 'opened', 'state'] }),
      started: moment('started_at', { label: 'Done at' }),
      ready_at: moment('ready_at', { label: 'Ready at', about: 'Empty when it was ready at once.' }),
      use_by: moment('use_by', { label: 'Use by', about: 'Empty when nobody has said how long it keeps.' }),
      ended_how: choice('ended_how', ENDED, { label: 'How it went', about: 'Empty while it is on the list.' }),
      ended: moment('ended_at', { label: 'Went at' }),
      by: text('made_by', { label: 'Logged by', synonyms: ['who', 'person'] }),
      ended_by: text('ended_by', { label: 'Taken off by' }),
      holds: number('holds_qty', { label: 'Holds', about: 'In its own unit (Held in); empty when nobody said.' }),
      holds_unit: text('holds_unit', { label: 'Held in' }),
      late: yesno({ sql: '({t}.use_by IS NOT NULL AND {t}.use_by < COALESCE({t}.ended_at, now()))' }, { label: 'Went past its use-by' }),
    },
    measures: {
      containers: count({ label: 'Containers', synonyms: ['trays', 'tubs', 'labels'], examples: ['how much did we thaw this week'] }),
    },
    links: { item: one('purchasing.items', 'item_id', { label: 'Item' }) },
    list: ['date', 'name', 'state', 'started', 'use_by', 'ended_how', 'by'],
    sort: [{ by: 'started', dir: 'desc' }],
    skip: ['log_id', 'recipe_id', 'production_id', 'from_id', 'use_by_from', 'not_after', 'contains', 'may_contain', 'allergens_known', 'top_up', 'save_key', 'save_hash', 'created_at'],
  }),

  subject({
    key: 'stock.transfers',
    label: 'Stock transfers',
    one: 'item transferred',
    area: 'stock',
    module: 'stock',
    about: 'Stock moved between the group\'s venues, a row for each item of each transfer at each end: sent from a venue (out) and received at the other (in), with what was sent, what arrived and what was lost in transit (sent less received, never below zero), in transit until it is received, or cancelled (back at the sender). Valued at the sender\'s average cost when it was sent, with Costing view. A transfer counts on the day it was sent at the sender and on the day it was received at the receiver.',
    from: { work: 'stock_transfer_lines', tables: TRANSFER_TABLES },
    idType: 'text',
    venue: 'venue_id',
    date: { sql: '{t}.date', label: 'Day' },
    name: 'item_name',
    open: { page: '/stock?tab=transfers&venue=:venue&transfer=:id', module: 'stock', id: 'transfer_id', with: { venue: 'venue_id' } },
    fields: {
      ...itemFields(),
      number: number('number', { label: 'Transfer number', decimals: 0 }),
      direction: choice('direction', TRANSFER_DIRECTIONS, { label: 'Direction', synonyms: ['sent or received'] }),
      status: choice('status', TRANSFER_STATUS_LABELS, { label: 'Status', synonyms: ['in transit'] }),
      sent: number('sent', { label: 'Sent' }),
      received: number('received', { label: 'Received', about: 'What arrived; empty until it is received.' }),
      lost: number('lost', { label: 'Lost in transit', synonyms: ['lost', 'missing', 'short'], about: 'Sent less received, never below zero; empty until it is received.' }),
      sent_at: moment('sent_at', { label: 'Sent at' }),
      received_at: moment('received_at', { label: 'Received at' }),
      sent_by: text('sent_by', { label: 'Sent by' }),
      received_by: text('received_by', { label: 'Received by' }),
      note: text('note', { label: 'Note' }),
      value: pounds('value', { label: 'Value sent', about: 'What was sent at the sender\'s average cost when it was sent.' }),
      received_value: pounds('received_value', { label: 'Value received' }),
      lost_value: pounds('lost_value', { label: 'Value lost in transit' }),
    },
    measures: {
      transfers: countDistinct('transfer_id', { label: 'Transfers', synonyms: ['transfer', 'transfers', 'moved stock', 'stock moved'] }),
      sent_qty: sum('sent', { label: 'Quantity sent', where: "{t}.direction = 'out'", about: 'In each item\'s own unit.' }),
      received_qty: sum('received', { label: 'Quantity received', where: "{t}.direction = 'in'", about: 'In each item\'s own unit.' }),
      lost_qty: sum('lost', { label: 'Quantity lost in transit', where: "{t}.direction = 'out'", synonyms: ['lost in transit', 'lost'], about: 'In each item\'s own unit.' }),
      sent_value: value('value', { label: 'Value sent', where: "{t}.direction = 'out'" }),
      lost_value_total: value('lost_value', { label: 'Value lost in transit', where: "{t}.direction = 'out'", synonyms: ['lost in transit', 'transit loss'] }),
      in_transit: countDistinct('transfer_id', { label: 'In transit', where: "{t}.status = 'sent' AND {t}.direction = 'out'", synonyms: ['in transit', 'on its way'] }),
    },
    links: {
      item: one('purchasing.items', 'item_id', { label: 'Item' }),
      other_venue: one('venue', 'other_venue_id', { label: 'The other venue' }),
    },
    list: ['date', 'number', 'direction', 'venue.name', 'other_venue.name', 'item_name', 'sent', 'received', 'lost', 'base_unit', 'status'],
    sort: [{ by: 'sent_at', dir: 'desc' }],
  }),

  // Phase 5 (migration 311): usage from sales, kept by the job (jobs/stock-usage.js) per trading day.
  subject({
    key: 'stock.usage',
    label: 'Usage from sales',
    one: 'item used by sales on a trading day',
    area: 'stock',
    module: 'stock',
    about: 'What each trading day\'s sales took off stock at a venue, for each item: every dish sold on the till, kiosks, online, on other tills, through GloriaFood and on Deliveroo and Just Eat (each through its item mapping), and every dish the kitchen made again, broken into its items by its recipe (the one its venue, revenue stream and order type use, with its options and a meal deal\'s picks), as bought (each line\'s yield). Test till sales and voids are left out (a void marked wasted is waste). Worked out every few minutes for the last 14 days; today\'s is up to the last run. Quantities are in each item\'s own unit.',
    from: 'stock_usage_days',
    id: { sql: "({t}.venue_id::text || '|' || {t}.day::text || '|' || {t}.item_id::text)" },
    idType: 'text',
    venue: 'venue_id',
    date: { sql: '{t}.day', label: 'Trading day' },
    name: 'item_name',
    // A row opens the item's history at the venue (its day of sales is a move there).
    open: { page: '/stock?venue=:venue&item=:id', module: 'stock', id: 'item_id', with: { venue: 'venue_id' } },
    fields: {
      item_name: text({ sql: ITEM_NAME }, { label: 'Item' }),
      base_unit: choice({ sql: ITEM_UNIT }, UNITS, { label: 'Measured in' }),
      used: number('qty_base', { label: 'Used by sales', adds: true, synonyms: ['usage', 'theoretical usage', 'used', 'sold'], about: 'In the item\'s own unit; below zero when refunds gave more back than sales took (a setting).' }),
      till: number({ sql: "COALESCE(({t}.channels->>'till')::numeric, 0)" }, { label: 'Used by till sales', adds: true }),
      kiosk: number({ sql: "COALESCE(({t}.channels->>'kiosk')::numeric, 0)" }, { label: 'Used by kiosk sales', adds: true }),
      online: number({ sql: "COALESCE(({t}.channels->>'online')::numeric, 0)" }, { label: 'Used by online orders', adds: true }),
      imported: number({ sql: "COALESCE(({t}.channels->>'imported')::numeric, 0)" }, { label: 'Used by other tills\' sales', adds: true }),
      gloriafood: number({ sql: "COALESCE(({t}.channels->>'gloriafood')::numeric, 0)" }, { label: 'Used by GloriaFood orders', adds: true }),
      delivery: number({ sql: "COALESCE(({t}.channels->>'delivery')::numeric, 0)" }, { label: 'Used by delivery app orders', adds: true, synonyms: ['deliveroo', 'just eat'] }),
      remakes: number({ sql: "COALESCE(({t}.channels->>'remake')::numeric, 0)" }, { label: 'Used by dishes made again', adds: true, synonyms: ['remakes'], about: 'What the kitchen\'s remakes took: used, and not sold.' }),
      cost_per_base: pounds('cost_per_base', { label: 'Cost per unit', adds: false, about: 'Pounds per gram, millilitre or each at the day\'s last sale: the average paid at the venue, else the last paid, else the standard price.' }),
      cost_how: choice('cost_how', { average: 'Average paid', last: 'Last paid', standard: 'Standard price' }, { label: 'Cost from' }),
      value: pounds({ sql: '({t}.qty_base * {t}.cost_per_base)' }, { label: 'Value used', synonyms: ['theoretical food cost', 'usage value'] }),
      last_sale_at: moment('at', { label: 'Last sale of the day' }),
      worked_out_at: moment('computed_at', { label: 'Worked out at' }),
    },
    measures: {
      used_total: sum('qty_base', { label: 'Used by sales', about: 'Added up in each item\'s own unit: only add up items kept in the same unit.' }),
      used_value: value({ sql: '({t}.qty_base * {t}.cost_per_base)' }, { label: 'Value used by sales', synonyms: ['theoretical food cost', 'theoretical usage'] }),
      items: countDistinct('item_id', { label: 'Items used' }),
    },
    links: {
      item: one('purchasing.items', 'item_id', { label: 'Item' }),
    },
    list: ['date', 'venue.name', 'item_name', 'used', 'base_unit', 'till', 'online', 'imported', 'value'],
    sort: [{ by: 'date', dir: 'desc' }],
  }),

  subject({
    key: 'stock.dish_sales',
    label: 'Dish sales and theoretical cost',
    one: 'dish sold on a trading day',
    area: 'stock',
    module: COSTING,
    about: 'Each dish sold at a venue on a trading day, by revenue stream, order type and where it was sold (till, kiosk, online, other tills, GloriaFood, delivery apps), and what the kitchen made again (its cost only: it wasn\'t sold): units, sales and net of VAT, and its theoretical cost (the items its recipe took off stock, at what was paid for them then), so its gross profit and cost % as sold. What couldn\'t be costed (no recipe, an option with no rule, a unit with no size, a draft not checked, an item with no price) is counted with why. Worked out every few minutes for the last 14 days by usage from sales; test till sales are left out.',
    from: 'dish_cost_days',
    venue: 'venue_id',
    date: { sql: '{t}.day', label: 'Trading day' },
    name: 'dish',
    open: { page: '/recipes?tab=dishes&dish=:id', module: 'recipes', id: 'dish_id' },
    fields: {
      dish: text('name', { label: 'Dish', synonyms: ['menu item', 'dish sold'] }),
      section: text('section', { label: 'Section' }),
      menu: text('menu', { label: 'Menu', about: 'The menu the dish was on when it sold.' }),
      kind: choice({ sql: SALE_KIND }, SALE_KINDS, { label: 'Food or drink', about: 'A dish is a drink by its menu section: Menu margins, Drinks.' }),
      late: yesno({ sql: '({t}.late_id IS NOT NULL)' }, { label: 'Late sale', about: 'It reached the day after its stock period was closed: in the day\'s sales here, and in the next period\'s food cost.' }),
      channel: choice('channel', DISH_CHANNELS, { label: 'Sold through' }),
      order_type: text({ sql: TYPE_NAME }, { label: 'Order type' }),
      revenue_stream: text({ sql: STREAM_NAME }, { label: 'Revenue stream' }),
      recipe: text('recipe_name', { label: 'Recipe used' }),
      units: number({ sql: '(CASE WHEN ' + SOLD + ' THEN {t}.qty ELSE 0 END)' }, { label: 'Units sold', adds: true, decimals: 0 }),
      remade_units: number({ sql: '(CASE WHEN ' + SOLD + ' THEN 0 ELSE {t}.qty END)' }, { label: 'Units made again', adds: true, decimals: 0 }),
      sales: money('sales_pence', { label: 'Sales', needs: 'pos_reports', about: 'What it sold for after discounts, VAT included.' }),
      net: money('net_pence', { label: 'Net sales', needs: 'pos_reports', synonyms: ['net sales', 'sales ex vat'], about: 'After discounts, VAT out.' }),
      cost: pounds('cost', { label: 'Theoretical cost', synonyms: ['theoretical cost', 'food cost', 'cost of sales', 'plate cost'], about: 'What its recipes took off stock, at what was paid for the items then (the average paid, else the last paid, else the standard price).' }),
      gp: money({ sql: '(CASE WHEN ' + SOLD + ' AND {t}.cost IS NOT NULL THEN round(({t}.net_pence - {t}.cost * 100) * ' + COSTED_SHARE + ') END)' }, { label: 'Gross profit', needs: 'pos_reports', synonyms: ['gp', 'gross profit', 'margin'], about: 'Net sales less the theoretical cost, of the units that could be costed.' }),
      cost_pct: percent({ sql: "(CASE WHEN {t}.net_pence > 0 AND {t}.cost IS NOT NULL THEN {t}.cost * 10000 / {t}.net_pence END)" }, { label: 'Cost %', needs: 'pos_reports', synonyms: ['food cost percent', 'cost percentage'] }),
      uncosted_units: number({ sql: '(CASE WHEN ' + SOLD + ' THEN {t}.uncosted_qty ELSE 0 END)' }, { label: 'Units not costed', adds: true, decimals: 0 }),
      typical_units: number('typical_qty', { label: 'Units at typical meal deal picks', adds: true, decimals: 0, about: 'Meal deals from other tills, whose picks aren\'t known: costed at the dishes guests pick most.' }),
      costed: yesno({ sql: '({t}.uncosted_qty = 0 AND {t}.left_out IS NULL)' }, { label: 'Fully costed' }),
      left_out: choice('left_out', { open: 'An open item (no dish)', service: 'A service', gone: 'No longer on a menu, no recipe known' }, { label: 'Left out' }),
      why: text({ sql: "({t}.gaps->0->>'text')" }, { label: 'Why not costed' }),
      fix: text({ sql: "({t}.gaps->0->>'fix')" }, { label: 'How to fix' }),
      worked_out_at: moment('computed_at', { label: 'Worked out at' }),
    },
    measures: {
      units_sold: sum({ sql: '(CASE WHEN ' + SOLD + ' THEN {t}.qty ELSE 0 END)' }, { label: 'Units sold' }),
      net_sales: sum('net_pence', { type: 'money', label: 'Net sales', needs: 'pos_reports' }),
      theoretical_cost: sum('cost', { type: 'money', unit: 'pounds', label: 'Theoretical cost', needs: COSTING, synonyms: ['theoretical food cost', 'food cost', 'cost of sales'] }),
      gross_profit: sum({ sql: '(CASE WHEN ' + SOLD + ' THEN COALESCE({t}.net_pence - {t}.cost * 100, 0) ELSE 0 END * ' + COSTED_SHARE + ')' }, { type: 'money', label: 'Gross profit', needs: 'pos_reports' }),
      // GP and cost % over what was costed, as the Sold tab has them: a dish with no recipe is in neither.
      costed_net_sales: sum({ sql: '({t}.net_pence * ' + COSTED_SHARE + ')' }, { type: 'money', label: 'Net sales that were costed', needs: 'pos_reports' }),
      costed_cost: sum({ sql: '(CASE WHEN ' + SOLD + ' THEN COALESCE({t}.cost, 0) ELSE 0 END * ' + COSTED_SHARE + ')' }, { type: 'money', unit: 'pounds', label: 'Theoretical cost of the units costed', needs: COSTING }),
      theoretical_cost_pct: ratio('costed_cost', 'costed_net_sales', { type: 'percent', label: 'Theoretical food cost %', needs: 'pos_reports', synonyms: ['theoretical food cost', 'food cost percent'], about: 'The theoretical cost as a share of net sales, over what could be costed (as Menu margins\' Sold tab).' }),
      uncosted: sum({ sql: '(CASE WHEN ' + SOLD + ' THEN {t}.uncosted_qty ELSE 0 END)' }, { label: 'Units not costed', synonyms: ['uncosted', 'sold without a recipe'] }),
      dishes: countDistinct({ sql: "COALESCE({t}.dish_id::text, {t}.name)" }, { label: 'Dishes' }),
    },
    // The section and recipe are kept by name (plain ids: a menu save re-inserts sections, a recipe may go).
    skip: ['section_id', 'recipe_id', 'menu_id', 'before_net_pence'],
    list: ['date', 'venue.name', 'dish', 'channel', 'units', 'net', 'cost', 'gp', 'cost_pct', 'uncosted_units'],
    sort: [{ by: 'date', dir: 'desc' }],
  }),

  // Phase 6a (migration 312): stock periods, variance by period, food cost actual and theoretical.
  subject({
    key: 'stock.variance',
    label: 'Stock variance by period',
    one: 'item in a stock period',
    area: 'stock',
    module: 'stock',
    about: 'Each item in each stock period at a venue (a period runs between two approved full counts, on the day it ends): its actual usage (the opening count plus what was received, moved in and made here, less what moved out, went into prep batches and the closing count) against what sales took by their recipes (theoretical, late sales from a closed period marked), its waste (the till\'s voids marked wasted too) and adjustments, the variance and the part nothing explains. A closed period\'s figures are the ones frozen when it was closed. Quantities are in each item\'s own unit; values are at the average paid at the venue (else the last paid, else the standard price) and need Costing view.',
    from: { work: 'stock_variance', tables: VARIANCE_TABLES },
    idType: 'text',
    venue: 'venue_id',
    date: { sql: '{t}.date', label: 'Period ends' },
    name: 'item_name',
    open: { page: '/stock?tab=variance&venue=:venue&period=:id', module: 'stock', id: 'period_id', with: { venue: 'venue_id' } },
    fields: {
      ...itemFields(),
      category: text('category', { label: 'Category' }),
      status: choice('status', { open: 'Open', closed: 'Closed' }, { label: 'Period' }),
      from_at: moment('from_at', { label: 'Period starts' }),
      to_at: moment('to_at', { label: 'Period ends at' }),
      opening: number('opening', { label: 'Opening count' }),
      received: number('received', { label: 'Received' }),
      transfers_in: number('transfers_in', { label: 'Transfers in' }),
      transfers_out: number('transfers_out', { label: 'Transfers out', about: 'What was sent to another venue, what was lost on the way included.' }),
      returns: number('returns', { label: 'Returned to suppliers', about: 'What went back to the supplier in the period (returns not cancelled).' }),
      made: number('made', { label: 'Made here', about: 'Of a prep recipe kept as stock: what its batches made.' }),
      prepped: number('prepped', { label: 'Went into batches', about: 'What prep batches made in the period took.' }),
      closing: number('closing', { label: 'Closing count' }),
      actual: number('actual', { label: 'Actual usage', synonyms: ['actual usage'], about: 'Opening + received + transfers in + made here - transfers out - returns - what went into batches - closing.' }),
      theoretical: number('theoretical', { label: 'Theoretical usage', about: 'What sales took by their recipes in the period, late sales from a closed period that landed in it included.' }),
      late: number('late', { label: 'Late sales in it' }),
      waste: number('waste', { label: 'Waste' }),
      adjusted: number('adjusted', { label: 'Adjusted' }),
      variance: number('variance', { label: 'Variance', synonyms: ['variance'], about: 'Actual less theoretical usage: above zero, more was used than sales explain.' }),
      unexplained: number('unexplained', { label: 'Unexplained', synonyms: ['unexplained loss'], about: 'The variance less waste and adjustments: what the counts found against the documents.' }),
      unexplained_pct: percent('unexplained_pct', { label: 'Unexplained % of what was used', about: 'Of what sales took by their recipes and what went into prep batches.' }),
      unexplained_value: pounds('unexplained_value', { label: 'Unexplained value', synonyms: ['shrinkage'] }),
      variance_value: pounds('variance_value', { label: 'Variance value' }),
      actual_value: pounds('actual_value', { label: 'Actual usage value' }),
      theoretical_value: pounds('theoretical_value', { label: 'Theoretical usage value' }),
      waste_value: pounds('waste_value', { label: 'Waste value' }),
      // From pounds and sales: Costing view and till reports view, as the Variance tab gives it (stockAccess().sees_sales).
      share_pct: percent('share_pct', { label: 'Unexplained, points of food and drink sales', needs: [COSTING, 'pos_reports'], about: 'The unexplained value as a share of the venue\'s net food and drink sales in the period.' }),
      flagged: yesno('flagged', { label: 'Flagged', about: 'Over the group\'s band: by default over 3% of what sales took and over £50.' }),
      reviewed: yesno('reviewed', { label: 'Reviewed' }),
    },
    measures: {
      items: count({ label: 'Items' }),
      flagged_items: count({ label: 'Flagged items', where: '{t}.flagged' }),
      unexplained_total: value('unexplained_value', { label: 'Unexplained loss', synonyms: ['shrinkage', 'variance'], examples: ['variance by item last month'] }),
      variance_total: value('variance_value', { label: 'Variance value' }),
      actual_total: value('actual_value', { label: 'Actual usage value' }),
      theoretical_total: value('theoretical_value', { label: 'Theoretical usage value' }),
      waste_total: value('waste_value', { label: 'Waste value in the periods' }),
    },
    links: {
      item: one('purchasing.items', 'item_id', { label: 'Item' }),
    },
    list: ['date', 'venue.name', 'item_name', 'actual', 'theoretical', 'waste', 'unexplained', 'base_unit', 'unexplained_value', 'flagged'],
    sort: [{ by: 'unexplained_value', dir: 'desc' }],
    skip: ['period_id', 'price'],
  }),

  subject({
    key: 'stock.food_cost',
    label: 'Food cost by period',
    one: 'stock period',
    area: 'stock',
    module: COSTING,
    about: 'Each stock period at a venue (between two approved full counts, on the day it ends): net food sales (not drinks, retail goods or services), the actual food cost (what the counts say was used, at the average paid) and the theoretical (what sales took by their recipes), each as a percentage of net food sales, and the same for drinks beside them. By week, the periods that ended in it. A closed period\'s figures are the ones frozen when it was closed. A period whose counts left out an item sales used has no actual food cost (both sides cover the same items), and the actual food cost % over several periods counts only the sales of the ones that have it.',
    from: { work: 'stock_food_cost', tables: VARIANCE_TABLES },
    idType: 'text',
    venue: 'venue_id',
    date: { sql: '{t}.date', label: 'Period ends' },
    open: { page: '/stock?tab=variance&venue=:venue&period=:id', module: 'stock', id: 'id', with: { venue: 'venue_id' } },
    fields: {
      status: choice('status', { open: 'Open', closed: 'Closed' }, { label: 'Period' }),
      from_at: moment('from_at', { label: 'Period starts' }),
      net_food: money('net_food_pence', { label: 'Net food sales', needs: 'pos_reports', about: 'Food sold in the period, VAT out, late sales that landed in it included. Drinks are apart.' }),
      net_drink: money('net_drink_pence', { label: 'Net drink sales', needs: 'pos_reports', about: 'Drinks sold in the period, VAT out: the dishes of the menu sections ticked as drinks on Menu margins.' }),
      drink_actual_cost: pounds('drink_actual_cost', { label: 'Actual drink cost', synonyms: ['drink cost', 'beverage cost'] }),
      drink_theoretical_cost: pounds('drink_theoretical_cost', { label: 'Theoretical drink cost' }),
      drink_actual_pct: percent('drink_actual_pct', { label: 'Actual drink cost %', needs: 'pos_reports', synonyms: ['drink cost percent', 'beverage cost percent'] }),
      drink_theoretical_pct: percent('drink_theoretical_pct', { label: 'Theoretical drink cost %', needs: 'pos_reports' }),
      actual_cost: pounds('actual_cost', { label: 'Actual food cost', synonyms: ['actual food cost'] }),
      theoretical_cost: pounds('theoretical_cost', { label: 'Theoretical food cost (periods)' }),
      actual_pct: percent('actual_pct', { label: 'Actual food cost %', needs: 'pos_reports', synonyms: ['food cost percent', 'actual food cost'] }),
      theoretical_pct: percent('theoretical_pct', { label: 'Theoretical food cost % (periods)', needs: 'pos_reports' }),
      gap_pts: number('gap_pts', { label: 'Gap (points)', needs: 'pos_reports', about: 'Actual less theoretical food cost %, in points.' }),
      over_band: yesno('over_band', { label: 'Over the band', needs: 'pos_reports', about: 'The unexplained value is more points of net food and drink sales than the group\'s venue band.' }),
    },
    measures: {
      periods: count({ label: 'Periods' }),
      net_food_sales: sum('net_food_pence', { type: 'money', label: 'Net food sales', needs: 'pos_reports' }),
      actual_food_cost: sum('actual_cost', { type: 'money', unit: 'pounds', label: 'Actual food cost', needs: COSTING, synonyms: ['actual food cost'] }),
      // The sales the actual food cost is over: a period with no actual (an item sales used not counted) is left out of both.
      net_food_sales_counted: sum({ sql: '(CASE WHEN {t}.actual_cost IS NOT NULL THEN {t}.net_food_pence END)' }, { type: 'money', label: 'Net food sales (periods with an actual food cost)', needs: 'pos_reports' }),
      net_drink_sales: sum('net_drink_pence', { type: 'money', label: 'Net drink sales', needs: 'pos_reports' }),
      net_drink_sales_counted: sum({ sql: '(CASE WHEN {t}.drink_actual_cost IS NOT NULL THEN {t}.net_drink_pence END)' }, { type: 'money', label: 'Net drink sales (periods with an actual drink cost)', needs: 'pos_reports' }),
      actual_drink_cost: sum('drink_actual_cost', { type: 'money', unit: 'pounds', label: 'Actual drink cost', needs: COSTING }),
      actual_drink_cost_pct: ratio('actual_drink_cost', 'net_drink_sales_counted', { type: 'percent', label: 'Actual drink cost %', needs: 'pos_reports', about: 'The actual drink cost as a share of net drink sales, over the periods that have one.' }),
      theoretical_food_cost: sum('theoretical_cost', { type: 'money', unit: 'pounds', label: 'Theoretical food cost (periods)', needs: COSTING }),
      actual_food_cost_pct: ratio('actual_food_cost', 'net_food_sales_counted', { type: 'percent', label: 'Actual food cost %', needs: 'pos_reports', synonyms: ['food cost percent', 'actual food cost'], about: 'The actual food cost as a share of net food sales, over the periods that have an actual food cost.' }),
      theoretical_food_cost_pct: ratio('theoretical_food_cost', 'net_food_sales', { type: 'percent', label: 'Theoretical food cost % (periods)', needs: 'pos_reports', about: 'What sales took by their recipes as a share of net food sales.' }),
    },
    list: ['date', 'venue.name', 'net_food', 'actual_pct', 'theoretical_pct', 'gap_pts', 'status'],
    sort: [{ by: 'date', dir: 'desc' }],
    skip: ['to_at', 'unexplained_value', 'items', 'flagged'],
  }),

  subject({
    key: 'stock.periods',
    label: 'Stock periods',
    one: 'stock period',
    area: 'stock',
    module: 'stock',
    about: 'Each stock period at a venue: from one approved full count to the next, open (its figures follow the documents) or closed by a manager (its figures frozen), with who closed and reopened it and why, and how many of its items were flagged by the variance band.',
    from: 'stock_periods',
    venue: 'venue_id',
    date: { sql: "({t}.to_at AT TIME ZONE COALESCE((SELECT v.timezone FROM venues v WHERE v.id = {t}.venue_id AND v.tenant_id = {t}.tenant_id), 'Europe/London'))::date", label: 'Period ends' },
    open: { page: '/stock?tab=variance&venue=:venue&period=:id', module: 'stock', id: 'id', with: { venue: 'venue_id' } },
    fields: {
      status: choice('status', { open: 'Open', closed: 'Closed' }, { label: 'Status' }),
      from_at: moment('from_at', { label: 'Starts' }),
      to_at: moment('to_at', { label: 'Ends' }),
      closed_by: text('closed_by', { label: 'Closed by' }),
      closed_at: moment('closed_at', { label: 'Closed at' }),
      reopened_by: text('reopened_by', { label: 'Reopened by' }),
      reopened_at: moment('reopened_at', { label: 'Reopened at' }),
      reopen_note: text('reopen_note', { label: 'Why it was reopened' }),
      flagged_items: number({ sql: "(SELECT count(*) FROM jsonb_array_elements(COALESCE({t}.figures->'rows', '[]'::jsonb)) r WHERE (r->>'flagged')::boolean)" }, { label: 'Items flagged when closed', decimals: 0 }),
    },
    measures: {
      periods: count({ label: 'Stock periods' }),
      closed: count({ label: 'Closed periods', where: "{t}.status = 'closed'" }),
      open_periods: count({ label: 'Open periods', where: "{t}.status = 'open'" }),
    },
    list: ['date', 'venue.name', 'from_at', 'to_at', 'status', 'closed_by', 'flagged_items'],
    sort: [{ by: 'to_at', dir: 'desc' }],
    skip: ['opening_count_id', 'closing_count_id', 'days_from', 'days_to', 'history', 'created_at', 'updated_at'],
  }),

  // Phase 9a (migration 320): the order form's suggestions beside what was ordered.
  subject({
    key: 'stock.suggestions',
    label: 'Suggested orders',
    one: 'suggested order line',
    area: 'stock',
    module: 'stock',
    about: 'Each suggestion the order form\'s Suggest made for a line (every one: Latest says which is the last on its line): what was suggested from the forecast until the delivery after next, plus the buffer, less on hand and what was on its way (up to the usual amount for an item with no history), against what was then placed with the supplier (as those orders stand: a quantity changed there, a split or a cancelled order counts) and what arrived, and, once those dates have passed, what was really used against the forecast. Quantities are in each item\'s own unit, packs in the packs suggested.',
    from: { sql: SUGGESTIONS, tables: ['supply_order_suggestions', 'supply_order_lines', 'supply_orders', 'purchase_orders', 'purchase_order_lines'] },
    idType: 'text',
    venue: 'venue_id',
    date: { sql: '{t}.window_from', label: 'Suggested on' },
    name: 'item_name',
    open: { page: '/purchasing?order=:id', module: 'purchasing', id: 'order_id' },
    fields: {
      ...itemFields(),
      supplier: text('supplier_name', { label: 'Supplier', needs: ORDERING }),
      basis: choice('suggestion_basis', SUGGEST_BASIS, { label: 'Suggested from', synonyms: ['par', 'up to par'] }),
      order_status: choice('order_status', ORDER_STATUS, { label: 'Order', needs: ORDERING }),
      suggested_at: moment('suggested_at', { label: 'Suggested at' }),
      suggested_by: text('suggested_by', { label: 'Suggested by', needs: ORDERING }),
      placed_at: moment('submitted_at', { label: 'Placed at', needs: ORDERING }),
      latest: yesno('latest', { label: 'Latest suggestion', about: 'The last suggestion made for the line; an earlier one was asked again on another day, or came out differently.' }),
      arrives: date('delivery_date', { label: 'For delivery on', about: 'The delivery day the suggestion was for.' }),
      until: date('window_to', { label: 'To last until', about: 'The delivery after the one it was for: the suggestion is for the dates up to it.' }),
      suggested: number('suggested_qty', { label: 'Packs suggested', adds: true, synonyms: ['suggested order', 'suggestion', 'suggested quantity'] }),
      ordered: number({ sql: '({t}.placed_base / NULLIF({t}.pack_base, 0))' }, { label: 'Packs placed', adds: true, needs: ORDERING, synonyms: ['packs ordered'], about: 'What was ordered from the suppliers, in the packs suggested; empty until the order is placed.' }),
      suggested_qty: number('suggested_base', { label: 'Suggested', adds: true, about: 'In the item\'s own unit.' }),
      ordered_qty: number('placed_base', { label: 'Placed', adds: true, needs: ORDERING, synonyms: ['ordered'], about: 'In the item\'s own unit: what was ordered from the suppliers for this order, as it stands now.' }),
      received_qty: number('received_base', { label: 'Received', adds: true, needs: ORDERING, about: 'In the item\'s own unit: what was booked in of it, once nothing of it is still to come.' }),
      difference: number({ sql: '({t}.placed_base - {t}.suggested_base)' }, { label: 'Placed over suggested', adds: true, needs: ORDERING, about: 'In the item\'s own unit: above zero when more was placed than suggested.' }),
      as_suggested: yesno({ sql: '(' + PLACED_AS_SUGGESTED + ')' }, { label: 'Placed as suggested', needs: ORDERING, about: 'Empty until the order is placed.' }),
      forecast: number('forecast_base', { label: 'Forecast use', adds: true, synonyms: ['forecast', 'expected use'], about: 'The forecast until the delivery after next, before the buffer; empty for an item filled up to its usual amount.' }),
      actual: number('actual_base', { label: 'Really used', adds: true, about: 'What was taken off by what sold over the same dates, once they have passed (empty until then).' }),
      forecast_error: percent({ sql: "(CASE WHEN {t}.forecast_base > 0 AND {t}.actual_base IS NOT NULL THEN ({t}.actual_base - {t}.forecast_base) / {t}.forecast_base END)" }, { unit: 'fraction', label: 'Used over the forecast', about: 'How far what was really used was over (above zero) or under the forecast.' }),
    },
    measures: {
      suggestions: count({ label: 'Suggestions', synonyms: ['suggested orders', 'suggestions'] }),
      lines_suggested: count({ label: 'Lines suggested', where: '{t}.latest' }),
      placed: count({ label: 'Lines placed', where: "{t}.latest AND {t}.order_status = 'submitted'", needs: ORDERING, about: 'Each line once, by its latest suggestion.' }),
      placed_as_suggested: count({ label: 'Placed as suggested', where: "{t}.latest AND {t}.order_status = 'submitted' AND " + PLACED_AS_SUGGESTED, needs: ORDERING }),
      as_suggested_share: ratio('placed_as_suggested', 'placed', { type: 'percent', label: 'Share placed as suggested', needs: ORDERING, synonyms: ['suggestion accuracy', 'taken as suggested'] }),
      suggested_total: sum('suggested_base', { label: 'Suggested', where: '{t}.latest', about: 'Each line\'s latest suggestion, added up in each item\'s own unit: only add up items kept in the same unit.' }),
      ordered_total: sum('placed_base', { label: 'Placed', where: '{t}.latest', needs: ORDERING, about: 'Added up in each item\'s own unit.' }),
      received_total: sum('received_base', { label: 'Received', where: '{t}.latest', needs: ORDERING, about: 'Of the orders that have all come, added up in each item\'s own unit.' }),
      forecast_total: sum('forecast_base', { label: 'Forecast use', where: '{t}.actual_base IS NOT NULL', about: 'Of the suggestions whose dates have passed, in each item\'s own unit.' }),
      actual_total: sum('actual_base', { label: 'Really used', where: '{t}.forecast_base IS NOT NULL', about: 'Over the same dates, for the same suggestions.' }),
      forecast_ratio: ratio('actual_total', 'forecast_total', { type: 'percent', label: 'Used against the forecast', synonyms: ['forecast accuracy'], about: 'What was really used as a share of the forecast: 100% is a forecast that was right; over it, more was used.' }),
    },
    links: {
      item: one('purchasing.items', 'item_id', { label: 'Item' }),
      order: one('purchasing.restaurant_orders', 'order_id', { label: 'Restaurant order', needs: ORDERING }),
    },
    list: ['date', 'venue.name', 'supplier', 'item_name', 'basis', 'suggested', 'ordered', 'latest', 'order_status', 'forecast', 'actual'],
    sort: [{ by: 'suggested_at', dir: 'desc' }],
  }),
]
