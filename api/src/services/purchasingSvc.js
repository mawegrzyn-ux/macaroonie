// src/services/purchasingSvc.js
//
// Server side of purchasing (migration 153). Prices and pack maths come from
// shared/procurement.js; this file loads rows, picks quotes for a venue,
// numbers and builds purchase orders, renders them (HTML for print, Excel,
// PDF) and emails them. Every query filters tenant_id itself (the app's
// database role isn't held to row security).

import * as XLSX from 'xlsx'
import {
  chooseQuote, quotePrice, packLabel, packParts, orderTotals, lineAmounts, fitQty, packBaseQty,
  supplierForVenue, nextDeliveryDate, minutesToCutoff, poNumberLabel, fmtNum, round2, convertQty, slotText,
  supplierQuickOrder, orderDeadline, deadlinePassed,
} from '../../../shared/procurement.js'
import { localParts, zonedToUtc, addDays } from './orderSvc.js'
import { PdfDoc, A4, fitText, wrapText } from './pdfDoc.js'
import { sendEmail, emailCredentials } from './emailSvc.js'
import { env } from '../config/env.js'
import { withTenant, withSystem } from '../config/db.js'
import { wholeGroup } from '../config/venueLimit.js'
import { httpError } from '../middleware/error.js'
import { loadBusinessNames } from './businessNamesSvc.js'

const num = v => (v == null || v === '' ? 0 : Number(v))

// Same list migration 153 gives every tenant that existed then.
export const DEFAULT_CATEGORIES = [
  'Vegetables', 'Fruit', 'Herbs & Garnish', 'Meat & Poultry', 'Fish & Seafood', 'Dairy & Eggs', 'Dry Goods',
  'Oils, Sauces & Condiments', 'Bakery', 'Beverages', 'Cleaning Supplies', 'Packaging',
]

export async function seedInventoryCategories(tx, tenantId) {
  const [has] = await tx`SELECT 1 FROM inv_categories WHERE tenant_id = ${tenantId} LIMIT 1`
  if (has) return
  await tx`INSERT INTO inv_categories ${tx(DEFAULT_CATEGORIES.map((name, i) => ({ tenant_id: tenantId, name, sort_order: i })))}`
}

// ── Quotes ───────────────────────────────────────────────────────

/** Active quotes of active suppliers for these items: Map item_id -> quotes[]. */
export async function loadItemQuotes(tx, tenantId, itemIds) {
  const map = new Map()
  if (!itemIds.length) return map
  const rows = await tx`
    SELECT q.*, q.pack_base_qty::float8 AS pack_base_qty, q.price::float8 AS price, q.vat_rate::float8 AS vat_rate,
           q.pack_count::float8 AS pack_count, q.pack_qty::float8 AS pack_qty,
           q.min_qty::float8 AS min_qty, q.order_multiple::float8 AS order_multiple,
           q.out_of_stock_until::text AS out_of_stock_until,
           s.name AS supplier_name,
           COALESCE((SELECT jsonb_object_agg(vp.venue_id::text, vp.price::float8)
                       FROM inv_quote_venue_prices vp
                      WHERE vp.quote_id = q.id AND vp.tenant_id = ${tenantId}), '{}'::jsonb) AS venue_prices
      FROM inv_quotes q
      JOIN suppliers s ON s.id = q.supplier_id AND s.tenant_id = ${tenantId}
     WHERE q.tenant_id = ${tenantId}
       AND q.item_id = ANY(${itemIds}::uuid[])
       AND q.is_active AND s.is_active
  `
  for (const r of rows) {
    if (!map.has(r.item_id)) map.set(r.item_id, [])
    map.get(r.item_id).push(r)
  }
  return map
}

/**
 * Quotes by id whatever their state (a line's pinned price that has since
 * been switched off), with is_active, the supplier's name and whether the
 * supplier is still active: Map id -> quote.
 */
export async function loadQuotesById(tx, tenantId, ids) {
  if (!ids.length) return new Map()
  const rows = await tx`
    SELECT q.*, q.pack_base_qty::float8 AS pack_base_qty, q.price::float8 AS price, q.vat_rate::float8 AS vat_rate,
           q.pack_count::float8 AS pack_count, q.pack_qty::float8 AS pack_qty,
           q.min_qty::float8 AS min_qty, q.order_multiple::float8 AS order_multiple,
           q.out_of_stock_until::text AS out_of_stock_until,
           s.name AS supplier_name, s.is_active AS supplier_active
      FROM inv_quotes q
      JOIN suppliers s ON s.id = q.supplier_id AND s.tenant_id = ${tenantId}
     WHERE q.tenant_id = ${tenantId} AND q.id = ANY(${ids}::uuid[])
  `
  return new Map(rows.map(r => [r.id, r]))
}

/**
 * The venues with an open order (a draft, or waiting for approval) that has
 * a quantity on one of these supplier prices: such a price is switched off
 * rather than deleted, so the order says so instead of quietly moving to
 * another price.
 */
export async function openOrderVenues(tx, tenantId, quoteIds) {
  if (!quoteIds.length) return []
  const rows = await tx`
    SELECT DISTINCT v.name FROM supply_order_lines sl
      JOIN supply_orders o ON o.id = sl.order_id AND o.tenant_id = ${tenantId} AND o.status IN ('draft', 'requested')
      JOIN venues v ON v.id = o.venue_id AND v.tenant_id = ${tenantId}
     WHERE sl.tenant_id = ${tenantId} AND sl.quote_id = ANY(${quoteIds}::uuid[]) AND sl.qty > 0
     ORDER BY v.name
  `
  return rows.map(r => r.name)
}

/**
 * Items with a quantity on an open order (a draft, or waiting for
 * approval), with the venues of those orders: switching such an item off
 * leaves the line asking to be taken off. [{ item_id, item_name, venues }]
 */
export async function openOrderItems(tx, tenantId, itemIds) {
  if (!itemIds.length) return []
  return tx`
    SELECT sl.item_id, i.name AS item_name, array_agg(DISTINCT v.name ORDER BY v.name) AS venues
      FROM supply_order_lines sl
      JOIN supply_orders o ON o.id = sl.order_id AND o.tenant_id = ${tenantId} AND o.status IN ('draft', 'requested')
      JOIN venues v ON v.id = o.venue_id AND v.tenant_id = ${tenantId}
      JOIN inv_items i ON i.id = sl.item_id AND i.tenant_id = ${tenantId}
     WHERE sl.tenant_id = ${tenantId} AND sl.item_id = ANY(${itemIds}::uuid[]) AND sl.qty > 0
     GROUP BY sl.item_id, i.name
     ORDER BY lower(i.name)
  `
}

// ── A supplier's product code names one product ─────────────────
//
// Among a supplier's prices that are switched on, for items that are
// switched on, one code is on one price only (case and spaces at the ends
// don't count): orders by code, quick orders and price updates by code
// would otherwise not know which product is meant. Switched-off prices
// and items may keep a code a live one has; switching them on is then
// refused. Prices that already share a code (from before this check) are
// listed by the catalogue check and can still be edited, as long as the
// edit doesn't change their code, supplier or switch them on.

/** One lock per supplier, so two saves of the same code can't both pass. */
export function lockSupplierCodes(tx, supplierId) {
  return tx`SELECT pg_advisory_xact_lock(hashtext(${'inv-code:' + supplierId}))`
}

/**
 * The live price (switched on, on an item switched on) of this supplier
 * that has the code already, or null. except: a quote id to leave out
 * (the price being changed). Takes the supplier's lock first.
 */
export async function codeTaken(tx, tenantId, supplierId, code, { except = null } = {}) {
  const c = String(code ?? '').trim()
  if (!c || !supplierId) return null
  await lockSupplierCodes(tx, supplierId)
  const [row] = await tx`
    SELECT q.id AS quote_id, q.item_id, i.name AS item_name, s.name AS supplier_name, q.supplier_code AS code
      FROM inv_quotes q
      JOIN inv_items i ON i.id = q.item_id AND i.tenant_id = ${tenantId} AND i.is_active
      JOIN suppliers s ON s.id = q.supplier_id AND s.tenant_id = ${tenantId}
     WHERE q.tenant_id = ${tenantId} AND q.supplier_id = ${supplierId} AND q.is_active
       AND lower(btrim(q.supplier_code)) = lower(${c})
       ${except ? tx`AND q.id <> ${except}` : tx``}
     ORDER BY lower(i.name), q.id
     LIMIT 1
  `
  return row || null
}

/** The refusal for a code another live price has (409 duplicate_code). */
export function codeTakenError(taken) {
  return httpError(409,
    `${taken.supplier_name} already has code ${taken.code} on ${taken.item_name}. A product code names one product: ` +
    'change one of the codes, or switch that price off first.',
    { code: 'duplicate_code', quote_id: taken.quote_id, item_id: taken.item_id })
}

/**
 * Items about to be switched on whose live prices have a code another live
 * price of the same supplier has (another item's switched on, or one of
 * these items' own). One entry per supplier and code:
 * [{ item_id, item_name, supplier_name, code, other_item_id, other_item_name }].
 * Takes the lock of each supplier involved.
 */
export async function itemCodeConflicts(tx, tenantId, itemIds) {
  if (!itemIds.length) return []
  const sups = await tx`
    SELECT DISTINCT supplier_id::text AS id FROM inv_quotes
     WHERE tenant_id = ${tenantId} AND item_id = ANY(${itemIds}::uuid[]) AND is_active
       AND btrim(COALESCE(supplier_code, '')) <> ''
     ORDER BY 1
  `
  for (const s of sups) await lockSupplierCodes(tx, s.id)
  if (!sups.length) return []
  return tx`
    SELECT DISTINCT ON (q.supplier_id, lower(btrim(q.supplier_code)))
           q.item_id, i.name AS item_name, s.name AS supplier_name, q.supplier_code AS code,
           q2.item_id AS other_item_id, i2.name AS other_item_name
      FROM inv_quotes q
      JOIN inv_items i ON i.id = q.item_id AND i.tenant_id = ${tenantId}
      JOIN suppliers s ON s.id = q.supplier_id AND s.tenant_id = ${tenantId}
      JOIN inv_quotes q2 ON q2.tenant_id = ${tenantId} AND q2.supplier_id = q.supplier_id AND q2.id <> q.id AND q2.is_active
       AND lower(btrim(q2.supplier_code)) = lower(btrim(q.supplier_code))
      JOIN inv_items i2 ON i2.id = q2.item_id AND i2.tenant_id = ${tenantId}
       AND (i2.is_active OR i2.id = ANY(${itemIds}::uuid[]))
     WHERE q.tenant_id = ${tenantId} AND q.item_id = ANY(${itemIds}::uuid[]) AND q.is_active
       AND btrim(COALESCE(q.supplier_code, '')) <> ''
     ORDER BY q.supplier_id, lower(btrim(q.supplier_code)), lower(i.name), lower(i2.name)
  `
}

/** The refusal for switching items on whose codes clash (409 duplicate_code). */
export function itemCodesError(conflicts) {
  const c = conflicts[0]
  const more = conflicts.length > 1 ? ` (and ${conflicts.length - 1} more)` : ''
  return httpError(409,
    `${c.item_name}'s code ${c.code} at ${c.supplier_name} is ${c.other_item_name === c.item_name ? 'on another of its prices' : c.other_item_name + "'s"} too${more}. ` +
    'A product code names one product: change one of the codes, or switch that price off first.',
    { code: 'duplicate_code', conflicts })
}

/**
 * A supplier price's pack changed (before -> after, each with pack_base_qty
 * and the new one's min_qty / order_multiple): open orders with a quantity
 * on it keep the amount in the new packs (convertQty(): 3 x 5 kg becomes
 * 2 x 10 kg, not 3 x 10 kg), and so does what a request asked for.
 * Returns how many lines changed.
 */
export async function keepOpenAmounts(tx, tenantId, quoteId, before, after) {
  if (Math.abs(num(before.pack_base_qty) - num(after.pack_base_qty)) < 1e-9) return 0
  const lines = await tx`
    SELECT sl.order_id, sl.item_id, sl.qty::float8 AS qty FROM supply_order_lines sl
      JOIN supply_orders o ON o.id = sl.order_id AND o.tenant_id = ${tenantId} AND o.status IN ('draft', 'requested')
     WHERE sl.tenant_id = ${tenantId} AND sl.quote_id = ${quoteId} AND sl.qty > 0
  `
  for (const l of lines) {
    await tx`
      UPDATE supply_order_lines SET qty = ${convertQty(l.qty, before, after)}
       WHERE order_id = ${l.order_id} AND item_id = ${l.item_id} AND tenant_id = ${tenantId}
    `
  }
  const asked = await tx`
    SELECT id, requested_lines FROM supply_orders
     WHERE tenant_id = ${tenantId} AND status = 'requested' AND requested_lines IS NOT NULL
       AND EXISTS (SELECT 1 FROM jsonb_each(requested_lines) e WHERE e.value->>'quote_id' = ${quoteId}::text)
  `
  for (const o of asked) {
    const next = Object.fromEntries(Object.entries(o.requested_lines).map(([k, v]) => [k,
      v?.quote_id === quoteId ? { ...v, qty: convertQty(v.qty, before, after) } : v]))
    await tx`UPDATE supply_orders SET requested_lines = ${tx.json(next)} WHERE id = ${o.id} AND tenant_id = ${tenantId}`
  }
  return lines.length
}

/** Preferred quotes: Map item_id -> { default, venues: { venueId: quoteId } }. */
export async function loadPreferred(tx, tenantId, itemIds) {
  const map = new Map()
  if (!itemIds.length) return map
  const rows = await tx`
    SELECT item_id, venue_id, quote_id FROM inv_preferred
     WHERE tenant_id = ${tenantId} AND item_id = ANY(${itemIds}::uuid[])
  `
  for (const r of rows) {
    if (!map.has(r.item_id)) map.set(r.item_id, { default: null, venues: {} })
    const p = map.get(r.item_id)
    if (r.venue_id) p.venues[r.venue_id] = r.quote_id
    else p.default = r.quote_id
  }
  return map
}

/** The quote each item is ordered on at a venue: Map item_id -> { quote, how }. */
export async function resolveQuotes(tx, tenantId, venueId, itemIds) {
  const [quotes, preferred] = await Promise.all([
    loadItemQuotes(tx, tenantId, itemIds),
    loadPreferred(tx, tenantId, itemIds),
  ])
  const out = new Map()
  for (const id of itemIds) {
    const pick = chooseQuote(quotes.get(id) || [], venueId, preferred.get(id) || {})
    if (pick) out.set(id, pick)
  }
  return { picks: out, quotes }
}

/** What the restaurant sees for a quote (price only when allowed). */
export function quoteView(q, venueId, withPrice) {
  if (!q) return null
  return {
    id: q.id,
    supplier_id: q.supplier_id,
    supplier_name: q.supplier_name,
    supplier_code: q.supplier_code,
    barcode: q.barcode ?? null,
    product_name: q.product_name ?? null,
    pack_label: packLabel(q),
    pack_name: packParts(q).name,
    pack_size: packParts(q).size,
    pack_base_qty: num(q.pack_base_qty),
    min_qty: q.min_qty,
    order_multiple: q.order_multiple,
    vat_rate: num(q.vat_rate),
    // Out of stock until a date (migration 234): the first day it can be delivered again.
    out_of_stock_until: q.out_of_stock_until ? String(q.out_of_stock_until).slice(0, 10) : null,
    out_of_stock_note: q.out_of_stock_until ? q.out_of_stock_note ?? null : null,
    out_of_stock_by: q.out_of_stock_until ? q.out_of_stock_by ?? null : null,
    out_of_stock_at: q.out_of_stock_until ? q.out_of_stock_at ?? null : null,
    ...(withPrice ? { price: quotePrice(q, venueId) } : {}),
  }
}

// ── Invoices (migration 197) ─────────────────────────────────────

const INVOICE_LINE_MONEY = ['unit_price', 'line_total', 'price_pack']
const INVOICE_MONEY = ['subtotal', 'vat', 'delivery_charge', 'total']

/** An invoice reading as the admin sees it (no prices without price access). */
export function invoiceView(row, prices) {
  const lines = (row.lines || []).map(l => {
    if (prices) return l
    const out = { ...l }
    for (const k of INVOICE_LINE_MONEY) delete out[k]
    return out
  })
  const head = {
    id: row.id, po_id: row.po_id,
    // Private (services/invoiceFiles.js): each is asked for by its place, and only by someone who sees prices.
    files: (row.files || []).map((f, n) => ({ n, name: f.name ?? null, media_type: f.media_type, bytes: f.bytes })), supplier_name: row.supplier_name,
    invoice_number: row.invoice_number, invoice_date: row.invoice_date, prices_include_vat: row.prices_include_vat,
    notes: row.notes, read_by: row.read_by, read_at: row.read_at, applied_by: row.applied_by, applied_at: row.applied_at,
  }
  if (prices) for (const k of INVOICE_MONEY) head[k] = row[k] == null ? null : Number(row[k])
  return { ...head, lines }
}

// ── Settings (migration 238) ─────────────────────────────────────

/** Who may book in a delivery without an order: off | anyone | approvers. */
export const RECEIVE_WITHOUT_ORDER = ['off', 'anyone', 'approvers']

/** The group's purchasing settings; no row = the defaults. */
export async function loadPurchasingSettings(tx, tenantId) {
  const [s] = await tx`SELECT receive_without_order, place_up_to::float8 AS place_up_to FROM purchasing_settings WHERE tenant_id = ${tenantId}`
  const rules = await tx`
    SELECT r.venue_id, r.supplier_id, r.who, COALESCE(v.name, s.name) AS name FROM no_order_rules r
      LEFT JOIN venues v ON v.id = r.venue_id AND v.tenant_id = r.tenant_id
      LEFT JOIN suppliers s ON s.id = r.supplier_id AND s.tenant_id = r.tenant_id
     WHERE r.tenant_id = ${tenantId} ORDER BY r.supplier_id IS NOT NULL, lower(COALESCE(v.name, s.name)), r.id`
  return { receive_without_order: s?.receive_without_order || 'off', place_up_to: s?.place_up_to ?? null, no_order_rules: rules.map(r => ({ ...r })) }
}

/**
 * Whether someone with these levels ({ purchasing, purchasing_approve })
 * may book in a delivery without an order under the setting.
 */
export function mayReceiveWithoutOrder(setting, lv) {
  if (setting === 'approvers') return lv.purchasing_approve === 'manage'
  if (setting === 'anyone') return lv.purchasing === 'manage' || lv.purchasing_approve === 'manage'
  return false
}

/** The refusal when the setting doesn't let them. */
export function withoutOrderRefusal(setting) {
  return setting === 'approvers'
    ? httpError(403, 'Only someone with Order approval can book in a delivery without an order')
    : httpError(403, 'Booking in a delivery without an order is switched off here (Supplier orders settings)')
}

// ── Venues and suppliers ─────────────────────────────────────────

export async function loadVenue(tx, tenantId, venueId) {
  const [v] = await tx`
    SELECT v.id, v.name, v.timezone, v.currency,
           wc.address_line1, wc.address_line2, wc.city, wc.postcode, wc.phone, wc.email
      FROM venues v
      LEFT JOIN website_config wc ON wc.venue_id = v.id AND wc.tenant_id = ${tenantId}
     WHERE v.id = ${venueId} AND v.tenant_id = ${tenantId}
  `
  if (!v) throw httpError(404, 'Venue not found')
  return v
}

export function venueNow(venue) {
  return localParts(new Date(), venue?.timezone || 'Europe/London')
}

/**
 * A supplier's closed days still to come (migration 407) as a column, for
 * supplierForVenue(): [{ date_from, date_to, note }]. s: the suppliers row's
 * alias is `s` in every query that uses it.
 */
export const CLOSURES_COL = tx => tx`COALESCE((
  SELECT jsonb_agg(jsonb_build_object('date_from', sc.date_from::text, 'date_to', sc.date_to::text, 'note', sc.note) ORDER BY sc.date_from)
    FROM supplier_closures sc WHERE sc.supplier_id = s.id AND sc.tenant_id = s.tenant_id AND sc.date_to >= current_date - 1), '[]'::jsonb) AS closures`

/** Suppliers with their per-venue settings and next delivery date. */
export async function loadSuppliersForVenue(tx, tenantId, venue, supplierIds = null) {
  const rows = await tx`
    SELECT s.*, s.min_order::float8 AS min_order, s.delivery_charge::float8 AS delivery_charge,
           s.cutoff_time::text AS cutoff_time, ${CLOSURES_COL(tx)},
           sv.account_ref AS venue_account_ref, sv.delivery_days AS venue_delivery_days,
           sv.cutoff_time::text AS venue_cutoff_time, sv.lead_days AS venue_lead_days,
           sv.delivery_phone AS venue_delivery_phone, sv.driver_instructions AS venue_driver_instructions,
           sv.slot_from::text AS venue_slot_from, sv.slot_to::text AS venue_slot_to
      FROM suppliers s
      LEFT JOIN supplier_venues sv ON sv.supplier_id = s.id AND sv.venue_id = ${venue.id} AND sv.tenant_id = ${tenantId}
     WHERE s.tenant_id = ${tenantId}
       ${supplierIds ? tx`AND s.id = ANY(${supplierIds}::uuid[])` : tx``}
  `
  const now = venueNow(venue)
  const out = {}
  for (const s of rows) {
    const eff = supplierForVenue(s, {
      account_ref: s.venue_account_ref, delivery_days: s.venue_delivery_days, cutoff_time: s.venue_cutoff_time,
      lead_days: s.venue_lead_days, delivery_phone: s.venue_delivery_phone,
      driver_instructions: s.venue_driver_instructions, slot_from: s.venue_slot_from, slot_to: s.venue_slot_to,
    })
    out[s.id] = {
      id: s.id, name: s.name, email: s.email, phone: s.phone, website: s.website,
      send_method: s.send_method, email_attachment: s.email_attachment, ref_required: !!s.ref_required, quick_order: s.quick_order ?? null,
      min_order: s.min_order, delivery_charge: s.delivery_charge,
      ...eff,
      next_delivery: nextDeliveryDate(eff, now),
      minutes_to_cutoff: minutesToCutoff(eff.cutoff_time, now),
    }
  }
  return out
}

// ── Sent on time or late (migration 247) ─────────────────────────

/**
 * How an order went against its order deadline when it went to the supplier
 * at `sentAt` (a Date): { deadline_at, sent_late }. The deadline is the one
 * for its delivery day with the supplier's settings for the venue
 * (supplierForVenue(): cutoff and days' notice); sent_late is
 * deadlinePassed() at the moment it went, at the venue, so the rule Today
 * and the order screens use decides. deadline_at is the moment that
 * deadline passes: the cutoff on the deadline day, else the start of the
 * day after it (with no cutoff the whole deadline day counts).
 */
export function sendLateness(settings, deliveryDate, sentAt, tz) {
  const zone = tz || 'Europe/London'
  const dl = orderDeadline(settings, deliveryDate)
  const deadline_at = dl.time ? zonedToUtc(dl.date, dl.time, zone) : zonedToUtc(addDays(dl.date, 1), '00:00', zone)
  return { deadline_at, sent_late: deadlinePassed(settings, deliveryDate, localParts(sentAt, zone)) }
}

/**
 * Judge a purchase order's first send, once: call right after it is marked
 * sent or emailed, in the transaction that marked it. A delivery booked in
 * without an order is never judged, and an order judged already keeps its
 * judgement (a resend after a change doesn't move it). An order changed
 * after sending before migration 247 doesn't know when it first went and
 * stays unjudged. Returns the judgement it made, or null when it made none.
 */
export async function judgeFirstSend(tx, tenantId, poId) {
  const [po] = await tx`
    SELECT po.id, po.venue_id, po.supplier_id, po.delivery_date::text AS day, po.no_order, po.sent_late,
           po.first_sent_at, po.sent_at, po.amended_at, v.timezone
      FROM purchase_orders po
      JOIN venues v ON v.id = po.venue_id AND v.tenant_id = po.tenant_id
     WHERE po.id = ${poId} AND po.tenant_id = ${tenantId}`
  if (!po || po.no_order || po.sent_late != null) return null
  const at = po.first_sent_at || (po.amended_at ? null : po.sent_at)
  if (!at) return null
  const venue = { id: po.venue_id, timezone: po.timezone }
  const settings = (await loadSuppliersForVenue(tx, tenantId, venue, [po.supplier_id]))[po.supplier_id]
  if (!settings) return null
  const j = sendLateness(settings, po.day, new Date(at), po.timezone)
  await tx`
    UPDATE purchase_orders SET first_sent_at = ${at}, deadline_at = ${j.deadline_at}, sent_late = ${j.sent_late}
     WHERE id = ${po.id} AND tenant_id = ${tenantId} AND sent_late IS NULL`
  return j
}

/**
 * Judge the orders sent before migration 247 (it set their first_sent_at)
 * with each supplier's settings for the venue as they are now. Run when the
 * API starts, a batch at a time, by one process at a time.
 */
export async function backfillSentLate(log, { batch = 200 } = {}) {
  let done = 0
  for (;;) {
    const n = await withSystem(async tx => {
      const [lock] = await tx`SELECT pg_try_advisory_xact_lock(hashtext('purchasing:sent-late')) AS ok`
      if (!lock.ok) return -1
      const rows = await tx`
        SELECT po.id, po.tenant_id, po.venue_id, po.supplier_id, po.delivery_date::text AS day, po.first_sent_at, v.timezone
          FROM purchase_orders po
          JOIN venues v ON v.id = po.venue_id AND v.tenant_id = po.tenant_id
         WHERE po.first_sent_at IS NOT NULL AND po.sent_late IS NULL AND NOT po.no_order
         ORDER BY po.tenant_id, po.venue_id, po.id
         LIMIT ${batch}`
      const settingsAt = new Map()
      let judged = 0
      for (const r of rows) {
        const key = r.tenant_id + '|' + r.venue_id
        if (!settingsAt.has(key)) {
          settingsAt.set(key, await loadSuppliersForVenue(tx, r.tenant_id, { id: r.venue_id, timezone: r.timezone }))
        }
        const s = settingsAt.get(key)[r.supplier_id]
        if (!s) continue
        const j = sendLateness(s, r.day, new Date(r.first_sent_at), r.timezone)
        await tx`
          UPDATE purchase_orders SET deadline_at = ${j.deadline_at}, sent_late = ${j.sent_late}
           WHERE id = ${r.id} AND tenant_id = ${r.tenant_id} AND sent_late IS NULL`
        judged++
      }
      return judged
    })
    if (n <= 0) break
    done += n
  }
  if (done) log?.info({ orders: done }, 'Supplier orders judged sent on time or late')
  return done
}

// ── Purchase orders ──────────────────────────────────────────────

/** Next PO number for the tenant (call inside the creating transaction). */
export async function nextPoNumber(tx, tenantId) {
  await tx`SELECT pg_advisory_xact_lock(hashtext(${'po-number:' + tenantId}))`
  // The group's highest, whoever's venues it is at (docs/VENUE_ACCESS.md 9.2).
  const [r] = await wholeGroup(tx, () => tx`SELECT COALESCE(MAX(number), 0) + 1 AS n FROM purchase_orders WHERE tenant_id = ${tenantId}`)
  return Number(r.n)
}

/**
 * Create one purchase order (status to_send) from lines
 * [{ item, quote, qty }] (item: { id, name, category_name, storage, base_unit }).
 * agreed: who said a day the supplier doesn't normally make was agreed (dayAgreed()), else null.
 */
export async function createPurchaseOrder(tx, tenantId, { venue, supplier, deliveryDate, notes, lines, supplyOrderId = null, createdBy = null, requestedBy = null, agreed = null }) {
  const number = await nextPoNumber(tx, tenantId)
  const snap = lines.map((l, i) => ({
    tenant_id: tenantId,
    item_id: l.item.id,
    quote_id: l.quote.id,
    item_name: l.item.name,
    category_name: l.item.category_name ?? null,
    storage: l.item.storage || 'ambient',
    base_unit: l.item.base_unit,
    supplier_code: l.quote.supplier_code ?? null,
    product_name: l.quote.product_name ?? null,
    pack_label: packLabel(l.quote),
    pack_base_qty: num(l.quote.pack_base_qty),
    price: quotePrice(l.quote, venue.id),
    vat_rate: num(l.quote.vat_rate),
    qty: num(l.qty),
    // What another restaurant order had added, when the line is moved from an order it was on.
    added_qty: num(l.addedQty) || 0,
    sort_order: i,
  }))
  const totals = orderTotals(snap, supplier.delivery_charge)
  const [po] = await tx`
    INSERT INTO purchase_orders (tenant_id, number, supply_order_id, venue_id, supplier_id, status, delivery_date,
                                 notes, subtotal, vat, delivery_charge, total, created_by, requested_by,
                                 day_agreed_by, day_agreed_at, day_agreed_with, day_agreed_for)
    VALUES (${tenantId}, ${number}, ${supplyOrderId}, ${venue.id}, ${supplier.id}, 'to_send', ${deliveryDate},
            ${notes ?? null}, ${totals.subtotal}, ${totals.vat}, ${totals.delivery_charge}, ${totals.total}, ${createdBy}, ${requestedBy},
            ${agreed?.day_agreed_by ?? null}, ${agreed?.day_agreed_at ?? null}, ${agreed?.day_agreed_with ?? null}, ${agreed?.day_agreed_for ?? null})
    RETURNING *
  `
  if (snap.length) await tx`INSERT INTO purchase_order_lines ${tx(snap.map(l => ({ ...l, po_id: po.id })))}`
  return po
}

/** Lines of a PO, numbers as numbers. */
export async function loadPoLines(tx, tenantId, poId) {
  return tx`
    SELECT l.*, l.pack_base_qty::float8 AS pack_base_qty, l.price::float8 AS price, l.vat_rate::float8 AS vat_rate,
           l.qty::float8 AS qty, l.received_qty::float8 AS received_qty,
           l.invoice_price::float8 AS invoice_price, l.invoice_vat_rate::float8 AS invoice_vat_rate, l.invoice_qty::float8 AS invoice_qty,
           -- What a credit request asks back of its price for charging too much (paidPrice() in shared/returns.js).
           (SELECT max(rl.price)::float8 FROM purchase_return_lines rl JOIN purchase_returns r ON r.id = rl.return_id AND r.tenant_id = rl.tenant_id
             WHERE rl.po_line_id = l.id AND rl.tenant_id = l.tenant_id AND rl.reason = 'overcharged' AND r.status IN ('open', 'sent', 'credited')) AS over_asked,
           -- The supplier's minimum and steps today, while the price is still for the same pack.
           CASE WHEN abs(q.pack_base_qty - l.pack_base_qty) < 0.000001 THEN q.min_qty::float8 END AS min_qty,
           CASE WHEN abs(q.pack_base_qty - l.pack_base_qty) < 0.000001 THEN q.order_multiple::float8 END AS order_multiple,
           -- Out of stock at the supplier until a date (migration 234), as marked now.
           q.out_of_stock_until::text AS out_of_stock_until, q.out_of_stock_note
      FROM purchase_order_lines l
      LEFT JOIN inv_quotes q ON q.id = l.quote_id AND q.tenant_id = ${tenantId}
     WHERE l.po_id = ${poId} AND l.tenant_id = ${tenantId}
     ORDER BY l.sort_order, l.item_name
  `
}

/** Minutes an email may wait before the screens say it hasn't gone yet, instead of that it is on its way. */
export const LATE_MINUTES = 3
/** An order email's status as the screens read it (e = purchase_order_emails): `late` for one still waiting after LATE_MINUTES. */
export const emailStatus = tx => tx`CASE WHEN e.status = 'waiting' AND e.asked_at < now() - make_interval(mins => ${LATE_MINUTES}) THEN 'late' ELSE e.status END`

/** asSent false: today's settings, for the next copy to go. */
export async function loadPo(tx, tenantId, poId, { asSent = true } = {}) {
  const [po] = await tx`
    SELECT po.*, po.delivery_date::text AS delivery_date,
           po.subtotal::float8 AS subtotal, po.vat::float8 AS vat, po.delivery_charge::float8 AS delivery_charge,
           po.total::float8 AS total,
           s.name AS supplier_name, s.email AS supplier_email, s.phone AS supplier_phone, s.website AS supplier_website,
           s.send_method, s.email_attachment, s.cc_emails, s.contact_name AS supplier_contact, s.ref_required, s.quick_order,
           COALESCE(sv.account_ref, s.account_ref) AS account_ref,
           -- The venue's delivery details for this supplier (migration 233), as they are now.
           sv.delivery_phone, sv.driver_instructions, sv.slot_from::text AS slot_from, sv.slot_to::text AS slot_to,
           v.name AS venue_name,
           (SELECT p2.number FROM purchase_orders p2 WHERE p2.id = po.split_from AND p2.tenant_id = ${tenantId}) AS split_from_number,
           (SELECT p2.supplier_id FROM purchase_orders p2 WHERE p2.id = po.split_from AND p2.tenant_id = ${tenantId}) AS split_from_supplier,
           (SELECT jsonb_build_object('status', ${emailStatus(tx)}, 'asked_at', e.asked_at, 'asked_by', e.asked_by) FROM purchase_order_emails e
             WHERE e.po_id = po.id AND e.tenant_id = ${tenantId} ORDER BY e.asked_at DESC, e.id LIMIT 1) AS email,
           dc.id AS delivery_check_id, dc.accepted AS delivery_accepted
      FROM purchase_orders po
      JOIN suppliers s ON s.id = po.supplier_id AND s.tenant_id = ${tenantId}
      JOIN venues v ON v.id = po.venue_id AND v.tenant_id = ${tenantId}
      LEFT JOIN supplier_venues sv ON sv.supplier_id = po.supplier_id AND sv.venue_id = po.venue_id AND sv.tenant_id = ${tenantId}
      LEFT JOIN fs_delivery_checks dc ON dc.purchase_order_id = po.id AND dc.tenant_id = ${tenantId}
     WHERE po.id = ${poId} AND po.tenant_id = ${tenantId}
  `
  if (!po) throw httpError(404, 'This order isn\'t here any more')
  // Once it has gone, the order says what the supplier was given, whatever the venue's settings are now.
  // One waiting to go again (amended) takes today's settings: that is the copy they get next.
  if (asSent && po.sent_details && ['sent', 'received'].includes(po.status)) {
    const { delivery_phone, slot_from, slot_to, account_ref } = po.sent_details
    Object.assign(po, { delivery_phone, slot_from, slot_to, account_ref })
  }
  return po
}

// ── Documents ────────────────────────────────────────────────────

/**
 * The name a supplier's document goes out under: the group's Legal business
 * name, else its Brand name, else its Account name (the names rule,
 * loadBusinessNames(); docs/BUSINESS_NAMES.md decision 4: suppliers invoice
 * the company). Purchase orders and returns (purchaseReturnsSvc.js) both
 * call it, read when the document is made, so a rename shows on the next
 * copy. '' only for a group with no name at all.
 */
export async function supplierDocumentName(tx, tenantId) {
  return (await loadBusinessNames(tx, tenantId))?.legal.name || ''
}

// The supplier's copy lists what was ordered: lines added when the delivery
// was booked in (added_on_receipt, ordered 0) aren't on it.
async function documentData(tenantId, poId, opts = {}) {
  return withTenant(tenantId, async tx => {
    const po = await loadPo(tx, tenantId, poId, opts)
    const lines = (await loadPoLines(tx, tenantId, poId)).filter(l => !l.added_on_receipt)
    const venue = await loadVenue(tx, tenantId, po.venue_id)
    const company = await supplierDocumentName(tx, tenantId)
    return { po, lines, venue, company }
  })
}

const money = n => '£' + num(n).toFixed(2)
const fmtDate = d => {
  if (!d) return ''
  const [y, m, day] = String(d).slice(0, 10).split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}
const address = v => [v.address_line1, v.address_line2, v.city, v.postcode].filter(Boolean)
// The number the driver rings: the venue's delivery phone for this supplier, else the venue's own.
const deliveryPhone = (po, venue) => po.delivery_phone || venue.phone || null
const isoOf = d => (d instanceof Date ? d.toISOString() : String(d ?? ''))

/**
 * What the supplier is told about an order that changed after they got it
 * (split, migration 180) or that was split off another: lines for the
 * document and the email. Empty for an ordinary order.
 */
export function poChangeNotes(po, lines = []) {
  const out = []
  if (po.amended_at) {
    out.push(`Amended ${fmtDate(isoOf(po.amended_at))}: this replaces any earlier copy of ${poNumberLabel(po.number)}.`)
    const changes = sinceSent(lines, po.sent_details?.lines, po)
    if (changes.length) out.push(`Changed since the copy you have: ${changes.join('; ')}.`)
  }
  if (splitNote(po)) out.push(splitNote(po))
  return out
}

/** Where a split order came from, for the supplier it goes to: nothing when that was another supplier's order. */
function splitNote(po, before = '') {
  if (!po.split_from_number || (po.split_from_supplier && po.split_from_supplier !== po.supplier_id)) return ''
  return `${before}Split off ${poNumberLabel(po.split_from_number)} to come on another day.`
}

/**
 * What is different on an order from the copy the supplier has (sent_details'
 * lines), in words: "Chicken thighs 3, was 5"; "Rice taken off"; "Oil 2 added".
 */
export function sinceSent(lines, sent, po = null) {
  if (!sent?.length) return []
  const was = po?.sent_details || {}
  const day = isoOf(po?.delivery_date)
  const now = new Map(lines.filter(l => !l.added_on_receipt).map(l => [l.id, l]))
  const had = new Set(sent.map(s => s.id))
  return [
    ...(was.delivery_date && was.delivery_date !== day ? [`delivery ${fmtDate(day)}, was ${fmtDate(was.delivery_date)}`] : []),
    ...sent.flatMap(s => {
      const l = now.get(s.id)
      if (!l) return [`${s.name} taken off (was ${fmtNum(s.qty)})`]
      return Math.abs(num(l.qty) - num(s.qty)) > 1e-9 ? [`${s.name} ${fmtNum(l.qty)}, was ${fmtNum(s.qty)}`] : []
    }),
    ...[...now.values()].filter(l => !had.has(l.id)).map(l => `${productOf(l)} ${fmtNum(l.qty)} added`),
    ...('notes' in was && (was.notes || '') !== (po?.notes || '') ? ['the notes'] : []),
  ]
}
export const poFileName = (po, ext) => `${poNumberLabel(po.number)}-${String(po.supplier_name).replace(/[^\w-]+/g, '-').slice(0, 40)}.${ext}`

const escapeHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))

/** A line's product as the supplier knows it: their product name, else our item name. */
export const productOf = l => (l.product_name && l.product_name.trim()) || l.item_name

/** The PO as an HTML page (print, and the email body table). company: supplierDocumentName(). */
export function poHtml({ po, lines, venue, company }, { forEmail = false, prices = true } = {}) {
  const rows = lines.map(l => {
    const a = lineAmounts(l)
    return `<tr>
      <td>${escapeHtml(l.supplier_code || '')}</td>
      <td>${escapeHtml(productOf(l))}</td>
      <td>${escapeHtml(l.pack_label)}</td>
      <td class="n">${fmtNum(l.qty)}</td>
      ${prices ? `<td class="n">${money(l.price)}</td><td class="n">${a.net ? money(a.net) : ''}</td>` : ''}
    </tr>`
  }).join('')
  const addr = address(venue)
  const body = `
  <div class="po">
    <div class="head">
      <div>
        ${company ? `<div class="muted">${escapeHtml(company)}</div>` : ''}
        <h1>Purchase order ${poNumberLabel(po.number)}${po.amended_at ? ' (amended)' : ''}</h1>
        <div>Ordered ${fmtDate(String(po.created_at.toISOString?.() ?? po.created_at))}</div>
        ${poChangeNotes(po, lines).map(t => `<div class="change">${escapeHtml(t)}</div>`).join('')}
      </div>
      <div class="right">
        <div class="label">Delivery</div>
        <div class="big">${fmtDate(po.delivery_date)}</div>
        ${slotText(po) ? `<div>${escapeHtml(slotText(po))}</div>` : ''}
      </div>
    </div>
    <div class="parties">
      <div><div class="label">Supplier</div><strong>${escapeHtml(po.supplier_name)}</strong>${po.account_ref ? `<div>Account ${escapeHtml(po.account_ref)}</div>` : ''}${po.supplier_ref ? `<div>Your ref ${escapeHtml(po.supplier_ref)}</div>` : ''}</div>
      <div><div class="label">Deliver to</div><strong>${escapeHtml(venue.name)}</strong>${addr.map(a => `<div>${escapeHtml(a)}</div>`).join('')}${deliveryPhone(po, venue) ? `<div>${escapeHtml(deliveryPhone(po, venue))}</div>` : ''}</div>
    </div>
    <table>
      <thead><tr><th>Code</th><th>Product</th><th>Pack</th><th class="n">Qty</th>${prices ? '<th class="n">Price</th><th class="n">Total</th>' : ''}</tr></thead>
      <tbody>${rows}</tbody>
    </table>
    ${prices ? `<table class="totals">
      <tr><td>Subtotal</td><td class="n">${money(po.subtotal)}</td></tr>
      <tr><td>VAT</td><td class="n">${money(po.vat)}</td></tr>
      ${num(po.delivery_charge) ? `<tr><td>Delivery charge</td><td class="n">${money(po.delivery_charge)}</td></tr>` : ''}
      <tr class="grand"><td>Total</td><td class="n">${money(po.total)}</td></tr>
    </table>` : ''}
    ${po.notes ? `<div class="notes"><div class="label">Notes</div>${escapeHtml(po.notes).replace(/\n/g, '<br>')}</div>` : ''}
  </div>`
  const css = `
    body{font-family:Helvetica,Arial,sans-serif;color:#111;margin:0;padding:24px;font-size:13px}
    .po{max-width:760px;margin:0 auto}
    .head{display:flex;justify-content:space-between;gap:16px;margin-bottom:18px}
    h1{font-size:22px;margin:4px 0}
    .right{text-align:right}.big{font-size:18px;font-weight:bold}
    .label{font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:#666;margin-bottom:2px}
    .muted{color:#666}
    .change{margin-top:4px;font-weight:bold;color:#9a3412}
    .parties{display:flex;gap:40px;margin-bottom:18px}
    table{width:100%;border-collapse:collapse}
    th,td{padding:6px 8px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}
    th{background:#f2f2f2;font-size:12px}
    .n{text-align:right;white-space:nowrap}
    .totals{width:auto;margin-left:auto;margin-top:12px}
    .totals td{border:none;padding:3px 8px}
    .grand td{font-weight:bold;border-top:2px solid #111}
    .notes{margin-top:18px;padding:10px;border:1px solid #ddd}
    @page{size:A4;margin:14mm}
    @media print{body{padding:0}}`
  if (forEmail) return `<div style="font-family:Helvetica,Arial,sans-serif"><style>${css}</style>${body}</div>`
  return `<!doctype html><html><head><meta charset="utf-8"><title>${poNumberLabel(po.number)} ${escapeHtml(po.supplier_name)}</title><style>${css}</style></head><body>${body}</body></html>`
}

/** The PO as an Excel workbook (Buffer). */
export function poXlsx({ po, lines, venue, company }, { prices = true } = {}) {
  const aoa = [
    [`Purchase order ${poNumberLabel(po.number)}${po.amended_at ? ' (amended)' : ''}`],
    ...poChangeNotes(po, lines).map(t => [t]),
    ['From', company || '', 'Venue', venue.name],
    ['Supplier', po.supplier_name, 'Account', po.account_ref || ''],
    ['Delivery date', po.delivery_date, 'Deliver to', address(venue).join(', ')],
    ...(slotText(po) || deliveryPhone(po, venue) ? [['Delivery time', slotText(po) || '', 'Phone', deliveryPhone(po, venue) || '']] : []),
    ...(po.supplier_ref ? [['Your ref', po.supplier_ref]] : []),
    [],
    ['Code', 'Product', 'Pack', 'Qty', ...(prices ? ['Price', 'VAT %', 'Total ex VAT'] : [])],
    ...lines.map(l => [l.supplier_code || '', productOf(l), l.pack_label, num(l.qty), ...(prices ? [num(l.price), num(l.vat_rate), lineAmounts(l).net] : [])]),
    ...(prices ? [[],
    ['', '', '', '', '', 'Subtotal', num(po.subtotal)],
    ['', '', '', '', '', 'VAT', num(po.vat)],
    ...(num(po.delivery_charge) ? [['', '', '', '', '', 'Delivery charge', num(po.delivery_charge)]] : []),
    ['', '', '', '', '', 'Total', num(po.total)]] : []),
    ...(po.notes ? [[], ['Notes', po.notes]] : []),
  ]
  const ws = XLSX.utils.aoa_to_sheet(aoa)
  ws['!cols'] = [{ wch: 12 }, { wch: 36 }, { wch: 24 }, { wch: 8 }, { wch: 10 }, { wch: 14 }, { wch: 14 }]
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, poNumberLabel(po.number))
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' })
}

/** The PO as a PDF (Buffer). */
export function poPdf({ po, lines, venue, company }, { prices = true } = {}) {
  const doc = new PdfDoc()
  const L = 40, R = A4.w - 40
  let y = 50
  // A long legal name stops short of the DELIVERY label on its right.
  if (company) doc.text(L, y, fitText(company, R - L - 80, 10), { size: 10, gray: 0.4 })
  y += 22
  doc.text(L, y, `Purchase order ${poNumberLabel(po.number)}${po.amended_at ? ' (amended)' : ''}`, { size: 18, bold: true })
  doc.text(R, y - 22, 'DELIVERY', { size: 8, align: 'right', gray: 0.4 })
  doc.text(R, y, fmtDate(po.delivery_date), { size: 13, bold: true, align: 'right' })
  if (slotText(po)) doc.text(R, y + 14, slotText(po), { size: 10, align: 'right' })
  y += 16
  doc.text(L, y, `Ordered ${fmtDate(po.created_at instanceof Date ? po.created_at.toISOString() : po.created_at)}`, { size: 9, gray: 0.3 })
  for (const t of poChangeNotes(po, lines).flatMap(n => wrapText(n, R - L, 9, true))) {
    y += 13
    doc.text(L, y, t, { size: 9, bold: true })
  }
  y += 26
  const colB = L + 260
  doc.text(L, y, 'SUPPLIER', { size: 8, gray: 0.4 })
  doc.text(colB, y, 'DELIVER TO', { size: 8, gray: 0.4 })
  y += 14
  const left = [po.supplier_name, po.account_ref ? `Account ${po.account_ref}` : null, po.supplier_ref ? `Your ref ${po.supplier_ref}` : null].filter(Boolean)
  const right = [venue.name, ...address(venue), deliveryPhone(po, venue)].filter(Boolean)
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    if (left[i]) doc.text(L, y, fitText(left[i], 240, 10, i === 0), { size: 10, bold: i === 0 })
    if (right[i]) doc.text(colB, y, fitText(right[i], R - colB, 10, i === 0), { size: 10, bold: i === 0 })
    y += 13
  }
  y += 14

  const cols = [
    { key: 'code', label: 'Code', x: L, w: 60 },
    { key: 'name', label: 'Product', x: L + 64, w: 190 },
    { key: 'pack', label: 'Pack', x: L + 258, w: 110 },
    { key: 'qty', label: 'Qty', x: L + 400, right: true },
    ...(prices ? [
      { key: 'price', label: 'Price', x: L + 452, right: true },
      { key: 'total', label: 'Total', x: R, right: true },
    ] : []),
  ]
  const header = () => {
    doc.box(L - 4, y - 11, R - L + 8, 16, { gray: 0.92 })
    for (const c of cols) doc.text(c.right ? c.x : c.x, y, c.label, { size: 9, bold: true, align: c.right ? 'right' : 'left' })
    y += 16
  }
  header()
  for (const l of lines) {
    if (y > A4.h - 120) { doc.newPage(); y = 50; header() }
    const a = lineAmounts(l)
    const vals = { code: l.supplier_code || '', name: productOf(l), pack: l.pack_label, qty: fmtNum(l.qty), price: money(l.price), total: money(a.net) }
    for (const c of cols) {
      const v = c.w ? fitText(vals[c.key], c.w, 9) : vals[c.key]
      doc.text(c.x, y, v, { size: 9, align: c.right ? 'right' : 'left' })
    }
    doc.line(L - 4, y + 5, R + 4, y + 5, { gray: 0.85 })
    y += 16
  }
  y += 8
  const tot = [['Subtotal', po.subtotal], ['VAT', po.vat], ...(num(po.delivery_charge) ? [['Delivery charge', po.delivery_charge]] : []), ['Total', po.total]]
  for (const [label, v] of prices ? tot : []) {
    if (y > A4.h - 50) { doc.newPage(); y = 50 }
    const bold = label === 'Total'
    doc.text(R - 90, y, label, { size: 10, bold, align: 'right' })
    doc.text(R, y, money(v), { size: 10, bold, align: 'right' })
    y += 15
  }
  if (po.notes) {
    y += 12
    doc.text(L, y, 'NOTES', { size: 8, gray: 0.4 })
    y += 13
    for (const line of wrapText(po.notes, R - L, 10)) {
      if (y > A4.h - 40) { doc.newPage(); y = 50 }
      doc.text(L, y, line, { size: 10 })
      y += 13
    }
  }
  return doc.toBuffer()
}

/**
 * A PO file: { filename, contentType, content }. format: html | xlsx | pdf |
 * csv. prices false: the copy for someone who doesn't see purchasing prices
 * has no prices, VAT or totals; the emailed copy always has them (sendPoEmail()).
 */
export async function poFile(tenantId, poId, format, { prices = true } = {}) {
  const data = await documentData(tenantId, poId)
  if (format === 'csv') {
    // The supplier's quick order: their codes and quantities, in their own layout when they have one.
    const { file } = supplierQuickOrder(data.lines.map(l => ({ code: l.supplier_code, name: productOf(l), pack: l.pack_label, qty: l.qty })), data.po.quick_order)
    return { filename: poFileName(data.po, file.ext), contentType: file.type + '; charset=utf-8', content: Buffer.from(file.content) }
  }
  if (format === 'xlsx') {
    return { filename: poFileName(data.po, 'xlsx'), contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', content: poXlsx(data, { prices }) }
  }
  if (format === 'pdf') {
    return { filename: poFileName(data.po, 'pdf'), contentType: 'application/pdf', content: poPdf(data, { prices }) }
  }
  return { filename: poFileName(data.po, 'html'), contentType: 'text/html; charset=utf-8', content: Buffer.from(poHtml(data, { prices })) }
}

/**
 * Send a PO to its supplier through the venue's email provider, with the
 * supplier's chosen attachment (always with prices: it is the supplier's
 * copy). Only services/poEmailSvc.js calls it, once it has claimed the send;
 * it writes nothing. -> { to, details (sentDetails()) }; throws when it didn't go.
 */
export async function sendPoEmail(tenantId, poId) {
  // A copy asked for again takes today's account, phone and slot: it may be sent because one of them was wrong.
  const data = await documentData(tenantId, poId, { asSent: false })
  const { po, venue } = data
  const settings = await withTenant(tenantId, async tx => {
    const [s] = await tx`SELECT * FROM venue_email_settings WHERE venue_id = ${po.venue_id} AND tenant_id = ${tenantId}`
    return s
  })
  const { provider, credentials } = emailCredentials(settings, env)
  const from = { name: settings?.from_name || venue.name || 'Macaroonie', email: settings?.from_email || env.EMAIL_FROM }
  const replyTo = settings?.reply_to || venue.email || null
  const cc = String(po.cc_emails || '').split(/[,;\s]+/).filter(e => e.includes('@'))
  const attachments = []
  if (po.email_attachment === 'pdf')   attachments.push({ filename: poFileName(po, 'pdf'),  contentType: 'application/pdf', content: poPdf(data) })
  if (po.email_attachment === 'excel') attachments.push({ filename: poFileName(po, 'xlsx'), contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', content: poXlsx(data) })

  const amended = !!po.amended_at
  const intro = `<p>${amended ? 'Please note our amended order' : 'Please find our order'} ${poNumberLabel(po.number)} for delivery on <strong>${fmtDate(po.delivery_date)}${slotText(po) ? ', ' + escapeHtml(slotText(po)) : ''}</strong> to ${escapeHtml(venue.name)}.${amended ? ' It replaces the copy we sent earlier.' : ''}${splitNote(po, ' ')}${replyTo ? ` Reply to this email with any questions.` : ''}</p>`
  const html = `${intro}${poHtml(data, { forEmail: true })}`
  const subject = `${amended ? 'Amended order' : 'Order'} ${poNumberLabel(po.number)} from ${venue.name} for ${fmtDate(po.delivery_date)}`
  await sendEmail({ tenantId, provider, credentials, from, to: po.supplier_email, cc, replyTo, subject, html, attachments })
  return { to: po.supplier_email, details: sentDetails(data) }
}

/** Marks a PO sent by email, with what the supplier was told, and judges its first send. */
export async function markPoEmailed(tx, tenantId, poId, { by, to, details }) {
  await tx`
    UPDATE purchase_orders
       SET status = CASE WHEN status = 'to_send' THEN 'sent' ELSE status END,
           sent_at = now(), sent_by = ${by}, sent_via = 'email', sent_to = ${to}, sent_details = ${tx.json(details)},
           send_error = NULL, updated_at = now()
     WHERE id = ${poId} AND tenant_id = ${tenantId}`
  await judgeFirstSend(tx, tenantId, poId)
}

/**
 * What the supplier has once an order has gone (purchase_orders.sent_details,
 * migration 408): the delivery phone, slot and account number they were given,
 * and the lines, so a change of the venue's settings afterwards doesn't
 * rewrite the order, and an amended copy can say what changed (sinceSent()).
 */
export function sentDetails({ po, lines, venue }) {
  return {
    delivery_phone: deliveryPhone(po, venue) || null, slot_from: po.slot_from ? String(po.slot_from).slice(0, 5) : null,
    slot_to: po.slot_to ? String(po.slot_to).slice(0, 5) : null, account_ref: po.account_ref || null,
    delivery_date: isoOf(po.delivery_date), notes: po.notes || null,
    lines: lines.filter(l => !l.added_on_receipt).map(l => ({ id: l.id, name: productOf(l), pack: l.pack_label, qty: num(l.qty) })),
  }
}

/** sentDetails() for an order marked sent by hand, in the caller's transaction. */
export async function loadSentDetails(tx, tenantId, poId) {
  const po = await loadPo(tx, tenantId, poId)
  return sentDetails({ po, lines: await loadPoLines(tx, tenantId, poId), venue: await loadVenue(tx, tenantId, po.venue_id) })
}

export { packBaseQty, fitQty, round2 }
