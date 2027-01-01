// src/ai/tools/purchasing.js
//
// Purchasing tools for staff (migration 153): the admin assistant panel and
// the staff MCP connector, next to the booking and H&S tools. What they
// cover, and the permission each needs (the same modules as the pages):
//
//   find_inventory_items    items with their supplier prices           purchasing_setup, view
//   list_suppliers          suppliers, or one supplier in full         purchasing_setup, view
//   order_lists             order lists, or one list's items and pars  either module, view (a list's
//                                                                       items: purchasing_setup, view)
//   order_form              a venue's draft order for a list, or any
//                           open order by order_id                     any purchasing module, view
//   order_requests          orders waiting for approval, sent back     any purchasing module, view
//   purchase_orders         purchase orders, or one in full            any purchasing module, view
//
//   add_inventory_item      new item, optionally with prices           purchasing_setup, manage
//   update_inventory_item   rename, category, storage, switch off ...  purchasing_setup, manage
//   add_supplier_price      new supplier price (pack + price)          purchasing_setup, manage
//   update_supplier_price   change a price, pack, venue price ...      purchasing_setup, manage
//   set_preferred_supplier  which price an item is ordered on          purchasing_setup, manage
//   add_supplier / update_supplier                                     purchasing_setup, manage
//   create_order_list / update_order_list / set_pars                   purchasing_setup, manage
//   import_price_list       CSV attached in the chat, or rows read
//                           from a PDF / photo; dry run on the card    purchasing_setup, manage
//   check_catalogue         one code on two products, items with one
//                           name, items nobody sells, prices without
//                           a code                                     purchasing_setup, view
//   switch_items            several items off or on (dry run first)    purchasing_setup, manage
//   update_prices_by_code   one supplier's new prices by product code,
//                           from rows or a CSV attached in the chat    purchasing_setup, manage
//
//   update_order            quantities on the draft (not sent), or on  purchasing, use (a request
//                           a request waiting for approval             waiting: purchasing_approve)
//   import_supplier_basket  an order set to a supplier's basket (their
//                           website's basket or quick order) by codes  as update_order
//   set_out_of_stock        a supplier price out of stock until a date,
//                           or back in stock (migration 234)           any purchasing module, manage
//   request_order           send the draft for approval (migration 180) purchasing, use
//   place_order             one purchase order per supplier, emailed
//                           to suppliers that take email               purchasing_approve, manage
//   send_back_order         a request back to be changed, with a note  purchasing_approve, manage
//   split_order             a request or purchase order into a second
//                           one for another day                        purchasing_approve, manage
//   send_purchase_order     email it, or mark it sent another way      purchasing or approve, manage
//   change_purchase_order   delivery date, notes (either); quantities  purchasing_approve, manage
//   cancel_purchase_order                                              purchasing_approve, manage
//   receive_delivery        what arrived, checks, temperatures; also
//                           writes the H&S delivery check              purchasing or approve, manage
//   book_in_without_order   a delivery nobody ordered here, where Supplier
//                           orders settings let the person (wave 9)     purchasing or approve, manage
//   start_return            goods from a booked-in delivery back to the
//                           supplier (inventory phase 9b): the stock comes
//                           off at once; sending it and its credit note
//                           stay on the Supplier orders page                purchasing use, or approve manage
//
// Every read and change goes through the admin routes in-process (callApi)
// with the caller's own login, so the routes' permission checks, tenant
// filters and price hiding are the admin's: a person without Purchasing
// setup view never sees a price. The few direct reads (venues, a purchase
// order number, supplier delivery settings, chat attachments) filter
// tenant_id themselves. Change tools are `confirm` tools: in a chat the
// person sees a card built from the same plan run() uses, and nothing is
// written until they press Confirm. Every change is audited.
//
// Items, suppliers, lists, prices and order lines are named the way staff
// say them (pickByName in util.js). Quantities on orders are packs of the
// supplier's pack (cases, bags), the same as the Supplier orders page.

import { z } from 'zod'
import { withTenant } from '../../config/db.js'
import {
  ToolError, callApi, audit, requireStaffPermission, staffPermissionLevel, levelAtLeast,
} from '../context.js'
import {
  UNITS, PO_STATUSES, RECEIVE_STATUSES, DAY_LABELS, DELIVERY_TEMP_MAX,
  packBaseQty, packLabel, fmtNum, formatBase, perUnitLabel, unitPrice, quotePrice, chooseQuote,
  fitQty, qtyProblem, packsToPar, parStock, lineAmounts, orderTotals, supplierForVenue, nextDeliveryDate,
  minutesToCutoff, deliveryTempOk, receiveStatusFor, arrivedQty, tempsOf, asShown, itsName, itsNo, orderNo, orderNoIn, convertQty, splitProblem, noticeWords, SEND_METHODS,
  deliveryDayProblem, bankHolidayNote, deadlineText, slotText, deadlinePassed, supplierQuickOrder, outOfStock,
} from '../../../../shared/procurement.js'
import { DateStr, TimeStr, localParts, longDate, pickByName, zonedInstant, remember, CustomIn, customPlan, VenueText, venueFor } from './util.js'
import { ASSISTANT_NAME } from '../../../../shared/assistant.js'
import { CLOSURES_COL } from '../../services/purchasingSvc.js'
import { barcodeProblem } from '../../../../shared/catalogue.js'
import { returnLinesProblem, returnTotals, RETURN_REASONS, RETURN_REASON_KEYS } from '../../../../shared/returns.js'

const Id = z.string().uuid()
const PackUnit = z.enum(Object.keys(UNITS))
const BaseUnitIn = z.enum(['g', 'kg', 'ml', 'cl', 'l', 'each'])
const Storage = z.enum(['ambient', 'chilled', 'frozen'])
const SendBy = z.enum(['email', 'print', 'excel', 'pdf'])
const DayNames = z.array(z.string().max(10)).max(7)
const Qty = z.number().min(0).max(100000)

const BASE_FOR = { g: 'g', kg: 'g', ml: 'ml', cl: 'ml', l: 'ml', each: 'each' }
const COUNTED = { g: 'by weight (g / kg)', ml: 'by volume (ml / l)', each: 'by count (each)' }
const HOW = { venue: 'the venue\'s choice', default: 'the one every venue orders', cheapest: 'cheapest per unit' }
const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

const hhmm = t => (t ? String(t).slice(0, 5) : null)
const round4 = n => Math.round(Number(n) * 10000) / 10000
const show = v => (v === null || v === undefined || v === '' ? 'none' : String(v))
const plural = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)

function money(n, cur) {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return null
  try {
    return new Intl.NumberFormat('en-GB', { style: 'currency', currency: cur || 'GBP' }).format(Number(n))
  } catch {
    return Number(n).toFixed(2)
  }
}

/** "£12.50 ex VAT (£2.08 per kg)" */
function priceText(q, price, baseUnit, cur) {
  const per = unitPrice(price, q.pack_base_qty, baseUnit)
  return money(price, cur) + ' ex VAT' + (per != null && Number.isFinite(per) ? ' (' + money(per, cur) + ' per ' + perUnitLabel(baseUnit) + ')' : '')
}

const quoteLabel = q => q.pack_label || packLabel(q)
const quoteName = q => q.supplier_name + ', ' + (q.product_name ? q.product_name + ', ' : '') + quoteLabel(q) + (q.supplier_code ? ' [' + q.supplier_code + ']' : '')

function parseDays(names) {
  if (names === null || names === undefined) return names
  const days = names.map(n => {
    const i = DAY_KEYS.indexOf(String(n).trim().toLowerCase().slice(0, 3))
    if (i < 0) throw new ToolError('Unknown day "' + n + '". Use Mon, Tue, Wed, Thu, Fri, Sat or Sun.', 422)
    return i
  })
  return [...new Set(days)].sort((a, b) => a - b)
}
const daysText = days => (days && days.length ? days.map(d => DAY_LABELS[d]).join(', ') : 'any day')

function sendText(s) {
  if (s.send_method === 'email') {
    return 'email' + (s.email ? ' to ' + s.email : ' (no email address yet)') +
      (s.email_attachment === 'pdf' ? ' with a PDF' : s.email_attachment === 'excel' ? ' with an Excel file' : '')
  }
  return ({ print: 'printed', excel: 'Excel file', pdf: 'PDF file' })[s.send_method] + ', sent by staff'
}

/** A par in packs of the list's company-choice price, else in the base unit. */
function parText(base, quote, baseUnit) {
  if (base === null || base === undefined) return 'none'
  const pb = Number(quote?.pack_base_qty)
  return pb > 0 ? fmtNum(base / pb) + ' packs (' + formatBase(base, baseUnit) + ')' : formatBase(base, baseUnit)
}

// ── Access ─────────────────────────────────────────────────

/** Read access to purchasing: any of its modules. Says whether prices show. */
async function requireRead(ctx) {
  const [order, setup, approve] = await Promise.all([
    staffPermissionLevel(ctx, 'purchasing'), staffPermissionLevel(ctx, 'purchasing_setup'),
    staffPermissionLevel(ctx, 'purchasing_approve'),
  ])
  if (!levelAtLeast(order, 'view') && !levelAtLeast(setup, 'view') && !levelAtLeast(approve, 'view')) {
    throw new ToolError('You don\'t have permission to see supplier orders. Ask an owner or admin.', 403)
  }
  // canOrder: may fill in an order (start a draft): Purchasing Use or more (29 Nov 2026).
  return { prices: levelAtLeast(setup, 'view'), canOrder: levelAtLeast(order, 'use'), canApprove: approve === 'manage' }
}

const requireSetup = ctx => requireStaffPermission(ctx, 'purchasing_setup', 'manage')
// Filling in an order and sending it for approval: Purchasing Use or more (29 Nov 2026, the
// owner's decision; the routes' canDraft). Placing stays Order approval.
const requireDraft = ctx => requireStaffPermission(ctx, 'purchasing', 'use')
// Changing what is ordered (place, split, cancel, quantities): migration 180.
const requireApprove = ctx => requireStaffPermission(ctx, 'purchasing_approve', 'manage')

/** Changing an order's lines (a draft, or an approver a request): Purchasing Use, or approval (canDraftOrApprove). */
export async function requireDraftOrApprove(ctx) {
  const [order, approve] = await Promise.all([
    staffPermissionLevel(ctx, 'purchasing'), staffPermissionLevel(ctx, 'purchasing_approve'),
  ])
  if (!levelAtLeast(order, 'use') && approve !== 'manage') {
    throw new ToolError('You don\'t have permission to fill in supplier orders. Ask an owner or admin.', 403)
  }
}

/** Sending an order, booking it in, moving its day: ordering or approval. */
async function requireOrderOrApprove(ctx) {
  const [order, approve] = await Promise.all([
    staffPermissionLevel(ctx, 'purchasing'), staffPermissionLevel(ctx, 'purchasing_approve'),
  ])
  if (order !== 'manage' && approve !== 'manage') {
    throw new ToolError('You don\'t have permission to send or receive supplier orders. Ask an owner or admin.', 403)
  }
}

/** Returning goods to the supplier (inventory phase 9b): Purchasing Use, or Order approval Manage. */
async function requireReturnStart(ctx) {
  const [order, approve] = await Promise.all([
    staffPermissionLevel(ctx, 'purchasing'), staffPermissionLevel(ctx, 'purchasing_approve'),
  ])
  if (!levelAtLeast(order, 'use') && approve !== 'manage') {
    throw new ToolError('You don\'t have permission to return goods to a supplier: it needs Supplier orders (Use) or Order approval. Ask an owner or admin.', 403)
  }
}

const MARK_STOCK = ['purchasing', 'purchasing_approve', 'purchasing_setup']
/** Saying a supplier price is out of stock: Supplier orders Use or more (the owner's decision, 26 Dec 2026), or Manage on Order approval or Supplier orders setup. */
async function requireMarkStock(ctx) {
  const levels = await Promise.all(MARK_STOCK.map(m => staffPermissionLevel(ctx, m)))
  if (!levels.some(l => levelAtLeast(l, 'use'))) {
    throw new ToolError('You don\'t have permission to mark supplier prices out of stock. Ask an owner or admin.', 403)
  }
}

/**
 * "until Tue 10 Nov (the first day it can be delivered again): depot fire"
 * for a price that can't come on `date` (outOfStock()), else null.
 */
function stockText(q, date) {
  const o = outOfStock(q, date)
  if (!o) return null
  return 'until ' + longDate(o.until) + ' (the first day it can be delivered again)' + (o.note ? ': ' + o.note : '')
}

/** Placing needs approval; without it the order goes for approval. */
async function requirePlace(ctx) {
  if (await staffPermissionLevel(ctx, 'purchasing_approve') !== 'manage') {
    throw new ToolError('Placing an order from here needs Order approval. Send it for approval with request_order, ' +
      'and a manager places it.', 403)
  }
}

/** Runs a change and writes the audit row either way. */
async function audited(ctx, tool, input, fn) {
  try {
    const result = await fn()
    await audit(ctx, { tool, input, ok: true, result })
    return result
  } catch (err) {
    await audit(ctx, { tool, input, ok: false, result: { error: err.message } })
    throw err
  }
}

// ── Venues ─────────────────────────────────────────────────

async function tenantVenues(ctx) {
  return withTenant(ctx.tenantId, tx => tx`
    SELECT id, name, timezone, currency FROM venues
     WHERE tenant_id = ${ctx.tenantId} AND is_active = true ORDER BY name
  `)
}

async function venueOf(ctx, id) {
  const [v] = await withTenant(ctx.tenantId, tx => tx`
    SELECT id, name, timezone, currency FROM venues
     WHERE id = ${id} AND tenant_id = ${ctx.tenantId} AND is_active = true
  `)
  if (!v) throw new ToolError('Venue not found. Use list_venues.', 404)
  return remember(ctx, v)
}

const venueToday = venue => localParts(new Date(), venue.timezone).date

// ── Catalogue ──────────────────────────────────────────────

const loadItems = ctx => callApi(ctx, 'GET', '/api/inventory/items')
const loadSuppliers = ctx => callApi(ctx, 'GET', '/api/suppliers')
const loadCategories = ctx => callApi(ctx, 'GET', '/api/inventory/categories')
const loadLists = (ctx, venueId) => callApi(ctx, 'GET', '/api/purchasing/lists' + (venueId ? '?venue_id=' + venueId : ''))

/** An item by its code, id or name. */
function pickItem(items, text, what = 'item') {
  const raw = String(text ?? '').trim()
  const byCode = items.filter(i => i.code && i.code.toLowerCase() === raw.toLowerCase())
  if (byCode.length === 1) return byCode[0]
  // A barcode (migration 287): the item's own, or a supplier product's.
  const scan = raw.replace(/\s+/g, '')
  const byBarcode = /^[0-9]{8,14}$/.test(scan) ? items.filter(i => i.barcode === scan || (i.quotes || []).some(q => q.barcode === scan)) : []
  if (byBarcode.length === 1) return byBarcode[0]
  return pickByName(items, raw, i => i.name, what,
    'There are no items yet. Add them with add_inventory_item or import_price_list.')
}

const pickSupplier = (suppliers, text) =>
  pickByName(suppliers, text, s => s.name, 'supplier', 'No suppliers yet. Add one with add_supplier.')

/**
 * The live price (switched on, its item switched on) of this supplier with
 * the code, other than exceptQuoteId: a product code names one product, so
 * the API refuses a second one (409 duplicate_code); the card says so first.
 */
function liveCodeOwner(items, supplierId, code, exceptQuoteId = null) {
  const c = String(code ?? '').trim().toLowerCase()
  if (!c) return null
  for (const it of items) {
    if (!it.is_active) continue
    const q = it.quotes.find(x => x.is_active && x.supplier_id === supplierId && x.id !== exceptQuoteId &&
      String(x.supplier_code ?? '').trim().toLowerCase() === c)
    if (q) return { item: it, quote: q }
  }
  return null
}

const codeClash = (o, code) => new ToolError(o.quote.supplier_name + ' already has code ' + code + ' on ' + o.item.name +
  '. A product code names one product: change one of the codes, or switch that price off first.', 409)

/**
 * One of an item's prices: by supplier name, then `which` (supplier code or
 * words of the pack, "6 x 2 kg", "box"). Asks when it is still ambiguous.
 */
function pickQuote(itemName, quotes, supplierText, which) {
  if (!quotes.length) throw new ToolError(itemName + ' has no supplier prices yet. Add one with add_supplier_price.', 404)
  let pool = quotes
  if (supplierText) {
    const sups = [...new Map(quotes.map(q => [q.supplier_id, { id: q.supplier_id, name: q.supplier_name }])).values()]
    const s = pickByName(sups, supplierText, x => x.name, 'supplier of ' + itemName)
    pool = quotes.filter(q => q.supplier_id === s.id)
  }
  if (which) {
    const w = String(which).trim().toLowerCase()
    const words = w.split(/[^a-z0-9.]+/).filter(Boolean)
    const hits = pool.filter(q => q.id === which || (q.supplier_code || '').toLowerCase() === w ||
      words.every(x => ((q.product_name || '') + ' ' + quoteLabel(q)).toLowerCase().replace(/×/g, 'x').includes(x)))
    if (!hits.length) throw new ToolError('No price for ' + itemName + ' matches "' + which + '". Its prices: ' + pool.map(quoteName).join('; ') + '.', 404)
    pool = hits
  }
  if (pool.length === 1) return pool[0]
  throw new ToolError(itemName + ' has several prices' + (supplierText ? ' from ' + pool[0].supplier_name : '') + ': ' +
    pool.map(quoteName).join('; ') + '. Say which one (supplier, supplier code, product name or pack).', 409)
}

function itemView(it, { venue, venueName, cur }) {
  const pref = it.preferred || { default: null, venues: {} }
  const today = localParts(new Date(), venue?.timezone || 'Europe/London').date
  const live = it.quotes.filter(q => q.supplier_active !== false)
  const ordered = venue ? chooseQuote(live, venue.id, pref) : null
  return {
    item_id: it.id,
    name: it.name,
    ...(it.code ? { code: it.code } : {}),
    ...(it.barcode ? { barcode: it.barcode } : {}),
    category: it.category_name ?? null,
    counted: COUNTED[it.base_unit],
    storage: it.storage,
    ...(it.is_active ? {} : { active: false }),
    on_order_lists: it.list_count,
    ...(it.notes ? { notes: it.notes } : {}),
    prices: it.quotes.map(q => {
      const chosenAt = Object.entries(pref.venues || {}).filter(([, qid]) => qid === q.id).map(([vid]) => venueName.get(vid) || 'a venue')
      const vp = Object.entries(q.venue_prices || {})
      return {
        quote_id: q.id,
        supplier: q.supplier_name + (q.supplier_active === false ? ' (supplier switched off)' : ''),
        ...(q.supplier_code ? { supplier_code: q.supplier_code } : {}),
        ...(q.barcode ? { barcode: q.barcode } : {}),
        ...(q.product_name ? { product_name: q.product_name } : {}),
        pack: packLabel(q),
        price: priceText(q, venue ? quotePrice(q, venue.id) : q.price, it.base_unit, cur),
        vat: fmtNum(q.vat_rate) + '%',
        ...(q.min_qty ? { minimum_packs: fmtNum(q.min_qty) } : {}),
        ...(q.order_multiple ? { in_steps_of: fmtNum(q.order_multiple) } : {}),
        ...(q.is_active ? {} : { active: false }),
        ...(stockText(q, today) ? { out_of_stock: stockText(q, today) } : {}),
        ...(vp.length ? { venue_prices: vp.map(([vid, p]) => (venueName.get(vid) || 'a venue') + ': ' + money(p, cur)) } : {}),
        ...(pref.default === q.id ? { company_choice: true } : {}),
        ...(chosenAt.length ? { chosen_at: chosenAt } : {}),
      }
    }),
    ...(venue ? {
      ordered_at_venue: ordered
        ? ordered.quote.supplier_name + ', ' + packLabel(ordered.quote) + ' (' + HOW[ordered.how] + ')'
        : 'no active supplier price',
    } : {}),
  }
}

function supplierSummary(s, cur) {
  return {
    supplier_id: s.id,
    name: s.name,
    ...(s.is_active ? {} : { active: false }),
    contact: [s.contact_name, s.phone, s.email].filter(Boolean).join(', ') || null,
    orders_go_by: sendText(s),
    order_cutoff: hhmm(s.cutoff_time) || 'none',
    lead_days: s.lead_days,
    delivery_days: daysText(s.delivery_days),
    ...(s.min_order != null ? { minimum_order: money(s.min_order, cur) } : {}),
    ...(s.delivery_charge ? { delivery_charge: money(s.delivery_charge, cur) } : {}),
    ...(s.ref_required ? { needs_their_reference: 'marking an order sent needs their own order reference' } : {}),
    ...(s.quote_count != null ? { products: s.quote_count } : {}),
    ...(s.po_count != null ? { purchase_orders: s.po_count } : {}),
  }
}

/** Supplier settings the request maps onto the route's field names. */
const SupplierFields = {
  contact_name:     z.string().max(200).nullable().optional(),
  phone:            z.string().max(60).nullable().optional(),
  email:            z.string().max(200).nullable().optional().describe('Where purchase orders are emailed'),
  cc_emails:        z.string().max(1000).nullable().optional().describe('Other addresses copied on order emails, comma separated'),
  website:          z.string().max(500).nullable().optional(),
  account_ref:      z.string().max(100).nullable().optional().describe('Our account number with them'),
  send_by:          SendBy.optional().describe('How orders reach them: email (sent by the system), or print / excel / pdf (staff send it)'),
  email_attachment: z.enum(['none', 'pdf', 'excel']).optional(),
  order_cutoff:     TimeStr.nullable().optional().describe('Latest time to order for their next delivery, HH:MM'),
  lead_days:        z.number().int().min(0).max(30).optional().describe('Days from ordering to delivery'),
  delivery_days:    DayNames.optional().describe('Days they deliver, e.g. ["Mon", "Thu"]; [] = any day'),
  minimum_order:    z.number().min(0).max(1000000).nullable().optional(),
  delivery_charge:  z.number().min(0).max(1000000).nullable().optional(),
  notes:            z.string().max(4000).nullable().optional(),
  needs_their_reference: z.boolean().optional().describe('Marking an order sent needs the supplier\'s own order ' +
    'reference (from their confirmation)'),
}

function supplierBody(input) {
  const map = {
    contact_name: 'contact_name', phone: 'phone', email: 'email', cc_emails: 'cc_emails', website: 'website',
    account_ref: 'account_ref', send_by: 'send_method', email_attachment: 'email_attachment',
    order_cutoff: 'cutoff_time', lead_days: 'lead_days', minimum_order: 'min_order',
    delivery_charge: 'delivery_charge', notes: 'notes', name: 'name', active: 'is_active',
    needs_their_reference: 'ref_required',
  }
  const body = {}
  for (const [k, f] of Object.entries(map)) if (input[k] !== undefined) body[f] = input[k]
  if (input.delivery_days !== undefined) body.delivery_days = parseDays(input.delivery_days)
  return body
}

// The supplier's own page's words (items/SupplierDrawer.jsx, and forms/purchasing.js).
const SUPPLIER_LABELS = {
  name: 'Name', contact_name: 'Who to ask for', phone: 'Phone', email: 'Email for orders', cc_emails: 'Send a copy to',
  website: 'Website', account_ref: 'Your account number', send_method: 'Orders go by', email_attachment: 'With the order attached as',
  cutoff_time: 'Order by', lead_days: 'How long before the delivery', delivery_days: 'They deliver on', min_order: 'Minimum order',
  delivery_charge: 'Delivery charge', notes: 'Notes', is_active: 'In use',
  ref_required: 'They give a reference for each order',
}

function supplierValue(field, v, cur) {
  if (v === null || v === undefined || v === '') return 'none'
  if (field === 'delivery_days') return daysText(v)
  if (field === 'cutoff_time') return hhmm(v)
  if (field === 'lead_days') return noticeWords(Number(v))
  if (field === 'send_method') return SEND_METHODS.find(m => m.key === v)?.label ?? String(v)
  if (field === 'email_attachment') return { pdf: 'PDF', excel: 'Excel', none: 'Nothing' }[v] ?? String(v)
  if (field === 'min_order' || field === 'delivery_charge') return money(v, cur)
  if (field === 'is_active' || field === 'ref_required') return v ? 'yes' : 'no'
  return String(v)
}

/** Price fields as given by the person (pack_size = the route's pack_qty). */
const PriceFields = {
  pack_name:      z.string().max(60).optional().describe('Case, Box, Bag, Tub ...'),
  pack_count:     z.number().positive().max(100000).optional().describe('Units in the pack: 6 for "6 x 2 kg"; leave out for 1'),
  pack_size:      z.number().positive().max(10000000).describe('Size of one unit: 2 for "6 x 2 kg"'),
  pack_unit:      PackUnit,
  price:          z.number().min(0).max(10000000).describe('Price per pack, ex VAT'),
  vat_rate:       z.number().min(0).max(100).optional().describe('VAT %, default 0'),
  supplier_code:  z.string().max(100).optional().describe('The supplier\'s product code'),
  barcode:        z.string().max(20).optional().describe('The barcode on the supplier\'s product (GTIN-8, 12, 13 or 14 digits), as read'),
  product_name:   z.string().max(200).optional().describe('The supplier\'s own name for it when it differs from the item, e.g. a brand ("Heinz Tomato Ketchup")'),
  min_qty:        z.number().positive().max(100000).optional().describe('Fewest packs per order'),
  order_multiple: z.number().positive().max(100000).optional().describe('Packs are ordered in steps of this'),
}
const PriceInput = z.object({ supplier: z.string().min(1).max(200), ...PriceFields })

function quoteBody(p, supplierId) {
  return {
    supplier_id: supplierId,
    ...(p.supplier_code ? { supplier_code: p.supplier_code } : {}),
    ...(p.barcode ? { barcode: p.barcode } : {}),
    ...(p.product_name ? { product_name: p.product_name } : {}),
    ...(p.pack_name ? { pack_name: p.pack_name } : {}),
    pack_count: p.pack_count ?? 1,
    pack_qty: p.pack_size,
    pack_unit: p.pack_unit,
    price: p.price,
    ...(p.vat_rate !== undefined ? { vat_rate: p.vat_rate } : {}),
    ...(p.min_qty !== undefined ? { min_qty: p.min_qty } : {}),
    ...(p.order_multiple !== undefined ? { order_multiple: p.order_multiple } : {}),
  }
}

const specOf = p => ({ pack_name: p.pack_name || 'pack', pack_count: p.pack_count ?? 1, pack_qty: p.pack_size, pack_unit: p.pack_unit })

function checkFits(spec, baseUnit, itemName) {
  const pb = packBaseQty(spec, baseUnit)
  if (!pb) {
    throw new ToolError('A pack in ' + spec.pack_unit + ' doesn\'t fit ' + itemName + ', which is counted ' + COUNTED[baseUnit] + '.', 422)
  }
  return pb
}

function priceLines(p, supplierName, baseUnit, cur) {
  const spec = specOf(p)
  const pb = packBaseQty(spec, baseUnit)
  return [
    supplierName + ': ' + (p.product_name ? p.product_name + ', ' : '') + packLabel(spec) + ' at ' + priceText({ pack_base_qty: pb }, p.price, baseUnit, cur) +
      ', VAT ' + fmtNum(p.vat_rate ?? 0) + '%' + (p.supplier_code ? ', code ' + p.supplier_code : ''),
    ...(p.min_qty || p.order_multiple
      ? ['  ' + [p.min_qty ? 'minimum ' + fmtNum(p.min_qty) + ' packs' : null, p.order_multiple ? 'in steps of ' + fmtNum(p.order_multiple) : null].filter(Boolean).join(', ')]
      : []),
  ]
}

async function tenantCurrency(ctx) {
  const venues = await tenantVenues(ctx)
  return venues[0]?.currency || 'GBP'
}

// ── Import ─────────────────────────────────────────────────

const IMPORT_HEADINGS = ['Item', 'Category', 'Base unit', 'Storage', 'Item code', 'Supplier', 'Supplier code',
  'Product name', 'Pack', 'Pack count', 'Pack size', 'Pack unit', 'Price', 'VAT %', 'Barcode']
const IMPORT_KEYS = ['item', 'category', 'counted_in', 'storage', 'item_code', 'supplier', 'supplier_code',
  'product_name', 'pack', 'pack_count', 'pack_size', 'pack_unit', 'price', 'vat', 'barcode']

const ImportRow = z.object({
  item:          z.string().min(1).max(200),
  category:      z.string().max(100).optional(),
  counted_in:    z.string().max(20).optional().describe('g, kg, ml, l or each; for new items'),
  storage:       Storage.optional(),
  item_code:     z.string().max(60).optional(),
  supplier:      z.string().max(200).optional().describe('Leave out to add the item with no price'),
  supplier_code: z.string().max(100).optional(),
  product_name:  z.string().max(200).optional().describe('The supplier\'s own name or brand, when it differs from the item'),
  pack:          z.string().max(60).optional().describe('Case, Box, Bag ...'),
  pack_count:    z.number().positive().max(100000).optional(),
  pack_size:     z.number().positive().max(10000000).optional(),
  pack_unit:     z.string().max(20).optional().describe('g, kg, ml, cl, l or each'),
  price:         z.number().min(0).max(10000000).optional().describe('Per pack, ex VAT'),
  vat:           z.number().min(0).max(100).optional(),
  barcode:       z.string().max(20).optional().describe('The barcode (GTIN) as read: the supplier product\'s with a supplier, else the item\'s'),
})

const csvCell = v => {
  if (v === null || v === undefined) return ''
  const s = String(v)
  return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s
}
const toCsv = rows => [IMPORT_HEADINGS.join(','), ...rows.map(r => IMPORT_KEYS.map(k => csvCell(r[k])).join(','))].join('\n')

/**
 * A CSV or text file attached in this chat by this person, base64, with its
 * name: { file, source }. verb says what is done with it (imported, read),
 * rows what to send instead (the products, the prices) and from what to
 * read them out of a PDF or picture.
 */
async function chatTextFile(ctx, name, { verb, rows, readOut }) {
  if (ctx.channel !== 'staff_chat' || !ctx.conversationId) {
    throw new ToolError('Attached files can only be ' + verb + ' in the chat. Send the ' + rows + ' as rows instead.', 422)
  }
  const files = await withTenant(ctx.tenantId, tx => tx`
    SELECT id, filename, kind, data FROM ai_attachments
     WHERE tenant_id = ${ctx.tenantId} AND conversation_id = ${ctx.conversationId}
       AND user_sub = ${ctx.principal?.sub ?? ''}
     ORDER BY created_at
  `)
  const f = pickByName(files, name, x => x.filename, 'attached file', 'No files are attached in this chat.')
  if (f.kind !== 'text') {
    throw new ToolError(f.filename + ' is ' + (f.kind === 'pdf' ? 'a PDF' : 'an image') +
      ', which can\'t be ' + verb + ' as it is. Read the ' + readOut + ' from it and pass them as rows.', 422)
  }
  return { file: Buffer.from(f.data).toString('base64'), source: f.filename }
}

/** The file to import, base64: rows from the conversation, or a CSV / text file attached in this chat. */
async function importFile(ctx, input) {
  if (!!input.attached_file === !!input.rows?.length) {
    throw new ToolError('Give either attached_file (a CSV attached in this chat) or rows.', 422)
  }
  if (input.rows?.length) {
    return { file: Buffer.from(toCsv(input.rows), 'utf8').toString('base64'), source: 'the conversation' }
  }
  return chatTextFile(ctx, input.attached_file, { verb: 'imported', rows: 'products', readOut: 'products' })
}

/** A price update's body: rows from the conversation, or a CSV / text file attached in this chat. */
async function priceUpdateBody(ctx, input, supplierId) {
  if (!!input.attached_file === !!input.rows?.length) {
    throw new ToolError('Give either attached_file (a CSV attached in this chat) or rows of code (or product) and price.', 422)
  }
  if (input.rows?.length) return { body: { supplier_id: supplierId, rows: input.rows }, source: 'the conversation' }
  const { file, source } = await chatTextFile(ctx, input.attached_file, { verb: 'read', rows: 'prices', readOut: 'codes and prices' })
  return { body: { supplier_id: supplierId, file }, source }
}

/** The card's lines for a price update's dry run. */
function priceUpdateCard(r, source, cur) {
  const lines = [
    r.supplier.name + ', from ' + source + ': ' + plural(r.rows, 'row'),
    ...r.changes.slice(0, 25).map(c => (c.code ? c.code + ' ' : '') + c.item_name + ': ' + money(c.old_price, cur) + ' to ' + money(c.new_price, cur) +
      (c.pct == null ? '' : ' (' + (c.pct > 0 ? '+' : '') + Math.round(c.pct) + '%)')),
    ...(r.changes.length > 25 ? ['and ' + plural(r.changes.length - 25, 'more change')] : []),
    ...(r.barcodes || []).slice(0, 10).map(b => (b.code ? b.code + ' ' : '') + b.item_name + ': barcode ' + (b.old || 'none') + ' to ' + b.new),
    ...((r.barcodes || []).length > 10 ? ['and ' + plural(r.barcodes.length - 10, 'more barcode')] : []),
    ...(r.unchanged ? [plural(r.unchanged, 'price') + ' unchanged'] : []),
  ]
  const warnings = [
    ...r.changes.filter(c => c.big).slice(0, 10).map(c => c.item_name + (c.code ? ' (' + c.code + ')' : '') + ' changes by ' +
      (c.pct == null ? 'more than it can be compared (it was ' + money(c.old_price, cur) + ')' : Math.abs(Math.round(c.pct)) + '%') + '.'),
    ...(r.unknown.length ? ['Not found at ' + r.supplier.name + ': ' + r.unknown.slice(0, 15).map(u => u.code).join(', ') +
      (r.unknown.length > 15 ? ' and ' + (r.unknown.length - 15) + ' more' : '') + '. Left out.'] : []),
    ...(r.switched_off.length ? ['Switched off, left as they are: ' + r.switched_off.map(u => u.code + ' ' + u.item_name).slice(0, 10).join(', ') + '.'] : []),
    ...(r.ambiguous.length ? ['On more than one product, left out: ' + r.ambiguous.map(u => u.code + ' (' + u.items.join(', ') + ')').slice(0, 10).join('; ') + '.'] : []),
    ...(r.errors.length ? r.errors.slice(0, 10).map(e => 'Row ' + e.row + (e.code ? ' (' + e.code + ')' : '') + ': ' + e.error + '. Left out.') : []),
    ...(r.notes || []).slice(0, 10).map(n => 'Row ' + n.row + (n.code ? ' (' + n.code + ')' : '') + ': ' + n.note + '.'),
    ...(r.collection_ignored ? ['The collection prices were left out: a supplier price here is the delivered price per pack.'] : []),
  ]
  return { lines, warnings }
}

// ── Orders ─────────────────────────────────────────────────

/** The order list an order is for: named, the venue's only list, or none. */
async function pickVenueList(ctx, venue, input) {
  if (input.without_list) return null
  const lists = await loadLists(ctx, venue.id)
  if (input.list) {
    return pickByName(lists, input.list, l => l.name, 'order list at ' + venue.name,
      'No order lists are set up for ' + venue.name + '. Set without_list to order items one by one.')
  }
  if (lists.length === 1) return lists[0]
  if (!lists.length) return null
  throw new ToolError('Which order list? ' + venue.name + ' has: ' + lists.map(l => l.name).join(', ') +
    '. Or set without_list to order items that are on no list.', 422)
}

/**
 * The venue's draft order for a list: the one already open, else (with
 * `create`) a new empty draft, the same as opening the list on the
 * Supplier orders page. Items get `id` = item_id for pickByName.
 */
export async function openOrder(ctx, venue, input, { create }) {
  if (input.order_id) {
    const order = await callApi(ctx, 'GET', '/api/purchasing/orders/' + input.order_id)
    if (order.status === 'submitted') throw new ToolError('That order has already been placed. Use purchase_orders for the orders it made.', 409)
    order.items = order.items.map(i => ({ ...i, id: i.item_id }))
    return order
  }
  const list = await pickVenueList(ctx, venue, input)
  const drafts = await callApi(ctx, 'GET', '/api/purchasing/orders?venue_id=' + venue.id + '&status=draft')
  const draft = drafts.find(o => (o.list_id ?? null) === (list?.id ?? null))
  let order = null
  if (draft) order = await callApi(ctx, 'GET', '/api/purchasing/orders/' + draft.id)
  else if (create) order = await callApi(ctx, 'POST', '/api/purchasing/orders', { body: { venue_id: venue.id, list_id: list?.id ?? null } })
  if (!order) return null
  order.items = order.items.map(i => ({ ...i, id: i.item_id }))
  return order
}

/**
 * import_supplier_basket's order, supplier and request body. The basket is
 * rows from the conversation or a CSV / text file attached in this chat,
 * sent as text (code:qty lines and CSVs with headings read the same way).
 */
async function basketTarget(ctx, input) {
  await requireDraftOrApprove(ctx)
  if (!!input.attached_file === !!input.rows?.length) {
    throw new ToolError('Give either rows (codes or names, and quantities) or attached_file (a CSV attached in this chat).', 422)
  }
  const venue = await orderVenue(ctx, input)
  const order = await openOrder(ctx, venue, input, { create: true })
  assertCanEdit(order)
  const sups = await callApi(ctx, 'GET', '/api/purchasing/venues/' + venue.id + '/suppliers')
  const sup = pickByName(sups, input.supplier, x => x.name, 'supplier with prices', 'No supplier has prices to order from yet.')
  let basket, source = 'the conversation'
  if (input.rows?.length) {
    if (input.rows.some(r => !r.code && !r.name)) throw new ToolError('Each row needs the supplier\'s product code or the product\'s name.', 422)
    basket = { rows: input.rows.map(r => ({ code: r.code, name: r.name, pack: r.pack, qty: r.quantity })) }
  } else {
    const f = await chatTextFile(ctx, input.attached_file, { verb: 'read', rows: 'codes and quantities', readOut: 'codes and quantities' })
    basket = { file: f.file }
    source = f.source
  }
  return { venue, order, sup, source, body: { supplier_id: sup.id, remove_missing: !input.keep_missing, ...basket } }
}

/** The card's lines for a basket's changes (the first 25). */
/**
 * The supplier price set_out_of_stock is about: found the way staff who
 * order see the catalogue (any venue's: every item with an active price),
 * by name, our code or the supplier's code, then the supplier or pack when
 * the item has several prices. The card pins the price (quote_id).
 */
/** The note to keep: the one given, else what a price still out of stock has (only its date is moving). */
const stockNote = (p, input) => input.note ?? (p.until ? p.quote.out_of_stock_note : null) ?? null

async function stockPlan(ctx, input) {
  await requireMarkStock(ctx)
  if (!!input.until === !!input.back_in_stock) {
    throw new ToolError('Give until (the first day it can be delivered again), or back_in_stock: true.', 422)
  }
  const venues = await tenantVenues(ctx)
  if (!venues.length) throw new ToolError('There are no venues yet.', 404)
  const venue = venues[0]
  const today = venueToday(venue)
  if (input.until && input.until <= today) {
    throw new ToolError('Give the first day it can be delivered again: a day after today (' + longDate(today) + ').', 422)
  }
  const raw = input.item.trim()
  const hits = await callApi(ctx, 'GET', '/api/purchasing/venues/' + venue.id + '/catalog?search=' + encodeURIComponent(raw))
  if (!hits.length) throw new ToolError('No product called "' + raw + '" with an active supplier price.', 404)
  // A supplier's code typed in whole names that product.
  const coded = hits.filter(x => x.matched_quote_id)
  const item = coded.length === 1 ? coded[0] : pickByName(hits, raw, x => x.name, 'product')
  let quote
  if (input.quote_id) {
    quote = item.quotes.find(q => q.id === input.quote_id)
    if (!quote) throw new ToolError('That price for ' + item.name + ' is no longer offered.', 409)
  } else if (item.matched_quote_id && !input.supplier && !input.pack) {
    quote = item.quotes.find(q => q.id === item.matched_quote_id)
  } else {
    quote = pickQuote(item.name, item.quotes, input.supplier, input.pack)
  }
  const until = quote.out_of_stock_until && quote.out_of_stock_until > today ? quote.out_of_stock_until : null
  if (input.back_in_stock && !until) {
    throw new ToolError(item.name + ' from ' + quote.supplier_name + ' isn\'t marked out of stock.', 409)
  }
  const name = item.name + ' from ' + quote.supplier_name + ' (' + quoteLabel(quote) + (quote.supplier_code ? ' [' + quote.supplier_code + ']' : '') + ')'
  return { venue, today, item, quote, until, name }
}

function basketLines(r) {
  // Found by its name, not by a code: said.
  const how = x => (x.by === 'name' ? ' (matched by name)' : '')
  const its = x => [x.code, x.item_name].filter(Boolean).join(' ')
  const out = [
    ...r.added.map(a => 'Add ' + its(a) + ': ' + fmtNum(a.qty) + ' x ' + a.pack + how(a)),
    ...r.changed.map(c => its(c) + ': ' + fmtNum(c.from_qty) + ' to ' + fmtNum(c.qty) + ' x ' + c.pack +
      (c.from ? ' (was ' + c.from.supplier_name + (c.from.code ? ' ' + c.from.code : '') + ', ' + c.from.pack + ')' : '') + how(c)),
    ...r.removed.map(x => 'Take off ' + x.item_name + (x.code ? ' (' + x.code + ')' : '') + ': was ' + fmtNum(x.qty)),
  ]
  return out.length > 25 ? [...out.slice(0, 25), 'and ' + plural(out.length - 25, 'more change')] : out
}

/** What the card warns about: quantities rounded up and codes left out. */
const unknownName = u => [u.code, u.name].filter(Boolean).join(' ')
function basketWarnings(r) {
  const plain = r.unknown.filter(u => !u.near?.length)
  return [
    ...(r.tables > 1 ? ['The file has ' + r.tables + ' lists of products: all were read, and the amounts of a product in more than one were added up.'] : []),
    ...[...r.added, ...r.changed].filter(x => x.qty_problem).slice(0, 10).map(x =>
      x.item_name + (x.code ? ' (' + x.code + ')' : '') + ': ' + fmtNum(x.basket_qty) + ' in the basket, ' + x.qty_problem.toLowerCase() + ' here, so ' + fmtNum(x.qty) + '.'),
    ...r.unknown.filter(u => u.near?.length).slice(0, 15).map(u =>
      'Left out, as it isn\'t clear which it is: ' + unknownName(u) + ' (' + fmtNum(u.qty) + '). It may be ' +
        u.near.map(n => [n.code, n.item_name].filter(Boolean).join(' ') + ', ' + n.pack).join('; or ') + '.'),
    ...(plain.length ? ['Not found at ' + r.supplier.name + ': ' + plain.slice(0, 15).map(unknownName).join(', ') +
      (plain.length > 15 ? ' and ' + (plain.length - 15) + ' more' : '') + '. Left out: add them with add_supplier_price first.'] : []),
    ...(r.kept?.length ? ['Stays on the order as it is, as one of those may be it: ' + r.kept.slice(0, 10).map(k => k.item_name).join(', ') + '.'] : []),
    ...(r.switched_off.length ? ['Switched off here, left out: ' + r.switched_off.slice(0, 10).map(u => [u.code, u.item_name].filter(Boolean).join(' ')).join(', ') + '.'] : []),
    ...(r.ambiguous.length ? ['On more than one product, left out: ' + r.ambiguous.slice(0, 10).map(u => (u.code || u.name) + ' (' + u.items.join(', ') + ')').join('; ') + '.'] : []),
    ...r.errors.slice(0, 10).map(e => 'Row ' + (e.row ?? (e.rows || []).join(', ')) + (e.code ? ' (' + e.code + ')' : '') + ': ' + e.error + '. Left out.'),
  ]
}

/** A line's item: on the order (by code or name), else from the catalogue. */
async function findOrderItem(ctx, venue, order, text) {
  const raw = String(text ?? '').trim()
  const lower = raw.toLowerCase()
  const byCode = order.items.filter(i => i.code && i.code.toLowerCase() === lower)
  if (byCode.length === 1) return byCode[0]
  // A supplier's product code names that product: the line is ordered on
  // it (codeQuote), whichever price the item usually goes on.
  const bySupplierCode = order.items.flatMap(i => (i.quotes || [])
    .filter(q => (q.supplier_code || '').toLowerCase() === lower).map(q => ({ i, q })))
  if (bySupplierCode.length === 1) return { ...bySupplierCode[0].i, codeQuote: bySupplierCode[0].q }
  try {
    return pickByName(order.items, raw, i => i.name, 'item on this order')
  } catch (err) {
    if (err.status !== 404) throw err
  }
  const search = async q => callApi(ctx, 'GET', '/api/purchasing/venues/' + venue.id + '/catalog?search=' + encodeURIComponent(q))
  let hits = await search(raw)
  if (!hits.length) {
    const longest = raw.split(/[^A-Za-z0-9]+/).sort((a, b) => b.length - a.length)[0]
    if (longest && longest.length >= 3 && longest.toLowerCase() !== raw.toLowerCase()) hits = await search(longest)
  }
  if (!hits.length) throw new ToolError('No product called "' + raw + '" with an active supplier price.', 404)
  // The catalogue search also finds suppliers' codes: one typed in exactly
  // names that product.
  const coded = hits.filter(x => x.matched_quote_id)
  const h = coded.length === 1 ? coded[0] : pickByName(hits, raw, x => x.name, 'product')
  const codeQuote = h.matched_quote_id ? h.quotes.find(q => q.id === h.matched_quote_id) : null
  const onOrder = order.items.find(i => i.item_id === h.id)
  if (onOrder) return codeQuote ? { ...onOrder, codeQuote } : onOrder
  return {
    id: h.id, item_id: h.id, name: h.name, code: h.code, base_unit: h.base_unit, storage: h.storage,
    category_name: h.category_name ?? null, on_list: false, par_base: null, quote: h.quote, quotes: h.quotes, qty: 0,
    ...(codeQuote ? { codeQuote } : {}),
  }
}

/** Suppliers' ordering settings at a venue, with the next delivery date. */
export async function supplierInfo(ctx, venue, ids) {
  if (!ids.length) return {}
  const rows = await withTenant(ctx.tenantId, tx => tx`
    SELECT s.id, s.name, s.email, s.cc_emails, s.send_method, s.email_attachment, s.ref_required,
           s.min_order::float8 AS min_order, s.cutoff_time::text AS cutoff_time, s.lead_days, s.delivery_days,
           s.no_bank_holidays, ${CLOSURES_COL(tx)}, s.account_ref, sv.account_ref AS v_account, sv.delivery_days AS v_days, sv.cutoff_time::text AS v_cutoff,
           sv.lead_days AS v_lead, sv.delivery_phone AS v_phone, sv.driver_instructions AS v_instructions,
           sv.slot_from::text AS v_from, sv.slot_to::text AS v_to
      FROM suppliers s
      LEFT JOIN supplier_venues sv ON sv.supplier_id = s.id AND sv.venue_id = ${venue.id} AND sv.tenant_id = ${ctx.tenantId}
     WHERE s.tenant_id = ${ctx.tenantId} AND s.id = ANY(${ids}::uuid[])
  `)
  const now = localParts(new Date(), venue.timezone)
  return Object.fromEntries(rows.map(s => {
    const eff = supplierForVenue(s, {
      account_ref: s.v_account, delivery_days: s.v_days, cutoff_time: s.v_cutoff, lead_days: s.v_lead,
      delivery_phone: s.v_phone, driver_instructions: s.v_instructions, slot_from: s.v_from, slot_to: s.v_to,
    })
    return [s.id, { ...s, ...eff, next_delivery: nextDeliveryDate(eff, now), minutes_to_cutoff: minutesToCutoff(eff.cutoff_time, now) }]
  }))
}

/**
 * Why a line with a quantity can't be ordered as it is (loadOrder()'s
 * `gone`): its price or supplier was switched off, or the item was.
 */
function goneText(i) {
  if (i.gone.why === 'item_off') return 'switched off on Items and prices: set quantity 0 to take it off the order'
  const q = i.gone.quote
  return (i.gone.why === 'supplier_off' ? q.supplier_name + ' was switched off' : q.supplier_name + '\'s price for ' + q.pack_label + ' was switched off') +
    ': give another supplier (or pack) for it, or quantity 0'
}

/**
 * A delivery day a supplier can't make (deliveryDayProblem()): a past day
 * is refused; a day they don't deliver, or past its order deadline, needs
 * agreed_with_supplier (then a warning for the card). Returns the warning
 * or null.
 */
function dayCheck(s, date, now, agreed, name = s.name) {
  const p = deliveryDayProblem(s, date, now, name)
  if (!p) return null
  if (p.code === 'past') throw new ToolError(p.message + '.', 422)
  if (!agreed) {
    throw new ToolError(p.message + '. Pick another day, or set agreed_with_supplier if ' + name + ' agreed to it.', 422)
  }
  return 'Agreed with ' + name + ': ' + p.message + '.'
}

/** The venue of an order named by order_id, else input.venue_id. */
export async function orderVenue(ctx, input) {
  if (input.order_id) {
    const [o] = await withTenant(ctx.tenantId, tx => tx`
      SELECT venue_id FROM supply_orders WHERE id = ${input.order_id} AND tenant_id = ${ctx.tenantId}
    `)
    if (!o) throw new ToolError('There is no such order. Use order_requests or order_form.', 404)
    return venueOf(ctx, o.venue_id)
  }
  if (!input.venue_id) throw new ToolError('Which venue? Give venue_id (list_venues), or order_id for a particular order.', 422)
  return venueOf(ctx, input.venue_id)
}

const ORDER_STATUS = {
  draft: 'draft, not sent to suppliers',
  requested: 'waiting for approval, not sent to suppliers',
}

function requestView(order) {
  const days = Object.entries(order.supplier_options || {}).filter(([, o]) => o?.delivery_date)
  return {
    ...(order.status === 'requested' ? {
      asked_by: order.requested_by ?? 'unknown',
      ...(days.length ? { delivery_wanted: Object.fromEntries(days.map(([sid, o]) => [order.suppliers?.[sid]?.name || sid,
        longDate(o.delivery_date) + (o.asked_date ? ' (' + longDate(o.asked_date) + ' was asked for, ' + (o.day_set_by || 'an approver') + ' changed it)' : '')])) } : {}),
    } : {}),
    ...(order.return_note ? { sent_back: (order.returned_by || 'an approver') + ': ' + order.return_note } : {}),
    ...(order.split_from ? { split_from_order: order.split_from } : {}),
  }
}

function orderView(order, venue, sup, onlyQty) {
  const cur = venue.currency
  const items = order.items.filter(i => !onlyQty || i.qty > 0)
  // Out of stock is judged against the supplier's next delivery.
  const dayFor = q => sup[q.supplier_id]?.next_delivery || order.today
  return {
    order_id: order.id,
    venue: order.venue_name,
    list: order.list_name ?? 'no list (items added one by one)',
    status: ORDER_STATUS[order.status] || order.status,
    ...requestView(order),
    you_can: [
      order.can_edit && 'change it (update_order)',
      // place_order needs Order approval; a small order placed without it is placed on the page.
      order.can_place && (order.can_request ? 'place it on the Supplier orders page (it is within the value they may place without approval)' : 'place it (place_order)'),
      order.can_request && 'send it for approval (request_order)',
      order.can_split && 'split it for another day (split_order)',
      order.can_return && 'send it back (send_back_order)',
    ].filter(Boolean),
    today: longDate(order.today),
    ...(order.notes ? { notes: order.notes } : {}),
    lines_with_quantity: order.items.filter(i => i.qty > 0).length,
    items: items.map(i => ({
      item: i.name,
      ...(i.category_name ? { category: i.category_name } : {}),
      ...(i.on_list ? {} : { not_on_list: true }),
      ...(i.is_active === false ? { switched_off: true } : {}),
      supplier: i.quote ? i.quote.supplier_name : i.gone?.quote ? i.gone.quote.supplier_name + ' (no longer offered)' : 'no supplier price',
      ...(i.quote ? { pack: i.quote.pack_label } : i.gone?.quote ? { pack: i.gone.quote.pack_label } : {}),
      ...(i.quote?.supplier_code ? { supplier_code: i.quote.supplier_code } : {}),
      ...(i.gone ? { problem: goneText(i) } : {}),
      ...(i.quote && !i.gone && stockText(i.quote, dayFor(i.quote))
        ? { out_of_stock: i.quote.supplier_name + ' said it\'s out of stock ' + stockText(i.quote, dayFor(i.quote)) } : {}),
      quantity: i.qty,
      ...(i.requested_qty != null && order.status === 'requested' && i.requested_qty !== i.qty ? { asked_for: i.requested_qty } : {}),
      ...(i.par_packs != null ? { par: i.par_packs } : {}),
      ...(i.last ? { last_ordered: fmtNum(i.last.qty) + ' for ' + longDate(i.last.delivery_date) } : {}),
      ...(order.show_prices && i.quote ? { price: money(i.quote.price, cur) + ' ex VAT' } : {}),
      ...(i.quotes.length > 1 ? {
        other_choices: i.quotes.filter(q => q.id !== i.quote?.id)
          .map(q => q.supplier_name + ', ' + q.pack_label + (order.show_prices ? ' ' + money(q.price, cur) : '') +
            (stockText(q, dayFor(q)) ? ' (out of stock ' + stockText(q, dayFor(q)) + ')' : '')),
      } : {}),
    })),
    suppliers: Object.values(sup).map(s => {
      const open = (order.open_pos || []).filter(p => p.supplier_id === s.id)
      const quick = supplierQuickOrder(order.items.filter(i => i.qty > 0 && i.quote?.supplier_id === s.id)
        .map(i => ({ code: i.quote.supplier_code, name: i.quote.product_name || i.name, pack: i.quote.pack_label, qty: fitQty(i.qty, i.quote) })), s.quick_order)
      return {
        supplier: s.name,
        next_delivery: longDate(s.next_delivery),
        for_it: deadlineText(s, s.next_delivery, localParts(new Date(), venue.timezone)),
        orders_go_by: sendText(s),
        ...(slotText(s) ? { delivery_time: slotText(s) } : {}),
        ...(s.delivery_phone ? { delivery_phone: s.delivery_phone } : {}),
        ...(s.driver_instructions ? { driver_instructions: s.driver_instructions + ' (goes on the order as its note unless another is given)' } : {}),
        ...(s.ref_required ? { needs_their_reference: 'marking an order sent needs ' + s.name + '\'s own order reference' } : {}),
        ...(open.length ? { open_orders: open.map(openText) } : {}),
        ...(quick.text ? { quick_order: quick.text } : {}),
        ...(order.show_prices && s.min_order ? { minimum_order: money(s.min_order, cur) } : {}),
      }
    }),
  }
}

/** "order 12 for Tue 3 Nov (not sent yet)" */
const openText = p => orderNoIn(p.number) + ' for ' + longDate(p.delivery_date) + (p.status === 'to_send' ? ' (not sent yet)' : ' (sent)')

export const OrderTarget = {
  venue_id:     Id.optional().describe('Needed unless order_id is given'),
  order_id:     Id.optional().describe('A particular order, e.g. one waiting for approval (order_requests lists them); else the venue\'s draft for the list'),
  list:         z.string().max(200).optional().describe('The order list\'s name; leave out when the venue has one list'),
  without_list: z.boolean().optional().describe('The order for items that are on no list'),
}

const OrderLine = z.object({
  item:     z.string().min(1).max(200).describe('Item name, our item code, or a supplier\'s product code (which ' +
    'orders that supplier\'s product)'),
  quantity: Qty.optional().describe('Packs (cases, bags ...) of the supplier\'s pack; 0 takes it off. Leave it out ' +
    'when changing supplier or pack to keep the same amount in the new packs (3 x 5 kg becomes 2 x 10 kg)'),
  supplier: z.string().max(200).optional().describe('Order it from this supplier instead'),
  pack:     z.string().max(100).optional().describe('Which pack, when the supplier has several'),
})

/**
 * What a draft order becomes: the venue's draft with `lines`, fill to par
 * and clear all applied. `changes` are the line writes; `lines` every line
 * with a quantity after them. Used by describe() and run() alike.
 */
async function planOrder(ctx, input) {
  const venue = await orderVenue(ctx, input)
  const order = await openOrder(ctx, venue, input, { create: true })
  const eff = new Map(order.items.map(i => [i.item_id, { item: i, quote: i.quote, qty: i.qty, was: i.qty, switched: false }]))
  if (input.clear_all) for (const e of eff.values()) e.qty = 0
  if (input.fill_to_par) {
    // On Confirm, what the card filled in: a sale since then moves what is on hand, and so the figure.
    const shown = input.planned_lines && new Map(input.planned_lines.map(l => [l.item_id, l.qty]))
    for (const e of eff.values()) {
      if (e.qty > 0 || !e.quote || e.item.par_base == null || e.item.is_active === false) continue
      if (shown) { e.shown = shown.get(e.item.item_id) ?? 0; continue }
      // Up to par (phase 5): what is on hand and on order comes off, as on the order form. The form's par_mode is
      // 'order' for someone without Stock view, so this fills the same figure order_form shows as par (par_packs).
      const p = packsToPar(e.item.par_base, e.quote, parStock(order.par_mode, e.item.stock))
      if (p > 0) e.qty = p
    }
  }
  for (const l of input.lines || []) {
    const it = await findOrderItem(ctx, venue, order, l.item)
    let e = eff.get(it.item_id)
    if (!e) {
      e = { item: it, quote: it.quote, qty: 0, was: 0, switched: false, added: true }
      eff.set(it.item_id, e)
      order.items.push(it)
    }
    // The pack the quantity is in now: the line's price, or the one that
    // was switched off.
    const from = e.quote || e.item.gone?.quote || null
    if (l.supplier || l.pack) {
      const q = pickQuote(e.item.name, e.item.quotes || [], l.supplier, l.pack)
      if (q.id !== e.quote?.id) { e.quote = q; e.switched = true; e.from = from }
    } else if (it.codeQuote && it.codeQuote.id !== e.quote?.id) {
      // Named by the supplier's code: that product.
      e.quote = it.codeQuote; e.switched = true; e.from = from
    }
    if (l.quantity !== undefined) e.qty = l.quantity
    else if (e.switched) e.qty = from ? convertQty(e.qty, from, e.quote) : e.qty
    else throw new ToolError('Give a quantity for ' + e.item.name + '.', 422)
  }
  // The card's figure is in packs of the price it showed, so it goes on after a switch of supplier or pack, never through one.
  for (const e of eff.values()) if (e.shown !== undefined) e.qty = e.shown
  const all = [...eff.values()]
  // A line with a quantity is saved on the price the card shows (the API
  // pins it), so nothing moves between the card and Confirm.
  const changes = all.filter(e => e.qty !== e.was || e.switched || (e.added && e.qty > 0))
    .map(e => ({ item_id: e.item.item_id, qty: e.qty, ...(e.quote && (e.switched || e.qty > 0) ? { quote_id: e.quote.id } : {}) }))
  const lines = all.filter(e => e.qty > 0)
  const gone = lines.filter(e => !e.quote && e.item.gone?.quote).map(e => e.item.name)
  const off = lines.filter(e => e.item.gone?.why === 'item_off').map(e => e.item.name)
  const noSupplier = lines.filter(e => !e.quote && !e.item.gone?.quote).map(e => e.item.name)
  const sup = await supplierInfo(ctx, venue, [...new Set(lines.filter(e => e.quote).map(e => e.quote.supplier_id))])
  return { venue, order, all, changes, lines, gone, off, noSupplier, sup }
}

/** "15 kg" for a quantity of packs of a quote. */
const amountOf = (qty, quote, baseUnit) => formatBase(qty * Number(quote?.pack_base_qty || 0), baseUnit)

function changeLine(e, prices, cur) {
  const what = e.quote ? ' (' + e.quote.supplier_name + ', ' + e.quote.pack_label + ')' : ''
  if (e.added || e.was === 0) return e.item.name + ': ' + fmtNum(e.qty) + what + (e.item.on_list ? '' : ', not on the list')
  if (e.qty === 0) return e.item.name + ': ' + fmtNum(e.was) + ' to 0 (off the order)'
  const price = prices && e.quote ? ' ' + money(lineAmounts({ price: e.quote.price, qty: e.qty }).net, cur) : ''
  // Another supplier or pack: the amount before and after, in the item's unit.
  const amounts = e.switched && e.from && e.quote && Math.abs(Number(e.from.pack_base_qty) - Number(e.quote.pack_base_qty)) > 1e-9
    ? ' (' + amountOf(e.was, e.from, e.item.base_unit) + ' before, ' + amountOf(e.qty, e.quote, e.item.base_unit) + ' now)'
    : ''
  return e.item.name + ': ' + (e.qty !== e.was ? fmtNum(e.was) + ' to ' : '') + fmtNum(e.qty) + what + (e.switched ? ', new supplier' : '') + amounts + price
}

/**
 * The order split per supplier, as place_order will submit it: the day
 * given here, else the one its quantities were last suggested for, else the
 * one a request asked for, else the supplier's next
 * delivery day (override: false, pinned on the card).
 */
function orderGroups(plan, deliveries = []) {
  const { lines, sup, order, venue } = plan
  const now = localParts(new Date(), venue.timezone)
  const asked = order.status === 'requested' ? order.supplier_options || {} : {}
  const ids = [...new Set(lines.filter(e => e.quote).map(e => e.quote.supplier_id))]
  const given = new Map()
  for (const d of deliveries) {
    const s = pickByName(ids.map(id => ({ id, name: sup[id]?.name || '' })), d.supplier, x => x.name, 'supplier on this order')
    given.set(s.id, d)
  }
  return ids.map(id => {
    const s = sup[id]
    const d = given.get(id)
    const wanted = asked[id]?.delivery_date || null
    const suggested = order.suggested_for?.[id] || null
    const date = d?.date || suggested || wanted || s.next_delivery
    if (date < order.today) throw new ToolError('The delivery date for ' + s.name + ' (' + longDate(date) + ') is in the past.', 422)
    // A day the supplier doesn't deliver, or past its order deadline (a
    // request's day may have gone past it since): placing it needs
    // agreed_with_supplier (dayCheck()).
    const problem = deliveryDayProblem(s, date, now, s.name)
    const gl = lines.filter(e => e.quote?.supplier_id === id).map(e => ({ ...e, fitted: fitQty(e.qty, e.quote) }))
    const totals = order.show_prices
      ? orderTotals(gl.map(e => ({ price: e.quote.price, qty: e.fitted, vat_rate: e.quote.vat_rate })))
      : null
    // The note: given here, else the one asked for (even if cleared), else
    // the venue's driver instructions for the supplier (as the API does).
    const askedOpt = asked[id] || {}
    const notes = d && d.notes !== undefined ? (d.notes || null)
      : Object.prototype.hasOwnProperty.call(askedOpt, 'notes') ? askedOpt.notes : s.driver_instructions ?? null
    // An open purchase order from the supplier for that day: placing asks
    // first (existing_order), as the Supplier orders page does.
    const open = (order.open_pos || []).filter(x => x.supplier_id === id && x.delivery_date === date)
      .sort((a, b) => (a.status === 'to_send' ? 0 : 1) - (b.status === 'to_send' ? 0 : 1) || a.number - b.number)[0] || null
    const existing = d?.existing_order === 'add_to_it' ? 'add' : d?.existing_order === 'separate' ? 'separate' : null
    return {
      id, s, date, override: !!(d?.date || suggested || wanted), given: !!(d?.date || suggested), wanted, problem, agreed: !!d?.agreed_with_supplier, now,
      notes, open, existing, lines: gl, totals, cur: venue.currency,
    }
  })
}

/**
 * The lines of one supplier's delivery the supplier said are out of stock
 * on its day (outOfStock()): warnings for the card, never a refusal (the
 * person may order anyway, or pick another day or price).
 */
function stockWarnings(g) {
  return g.lines.filter(e => outOfStock(e.quote, g.date)).map(e => g.s.name + ' said ' + e.item.name + ' is out of stock ' +
    stockText(e.quote, g.date) + ', so it may not come on ' + longDate(g.date) + '. Deliver later, order it from another ' +
    'supplier, or order anyway.')
}

const sentHow = s => s.send_method === 'email'
  ? (s.email ? 'emailed to ' + s.email + ' straight away' : 'by email, but there\'s no email address: it waits in To send')
  : 'waits in To send (' + ({ print: 'print it', excel: 'send the Excel file', pdf: 'send the PDF' })[s.send_method] + ')'

// ── Purchase orders ────────────────────────────────────────

/** An order to a supplier by its number ("order 12", "PO-00012", "12") or id, in full. */
async function findPo(ctx, text) {
  const raw = String(text ?? '').trim()
  const isId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(raw)
  const n = isId ? null : Number(raw.replace(/^(order|delivery|po)[\s#-]*/i, '').replace(/^#/, ''))
  if (!isId && !(Number.isInteger(n) && n > 0)) throw new ToolError('Give the order\'s number, e.g. order 12.', 422)
  const [row] = await withTenant(ctx.tenantId, tx => tx`
    SELECT id FROM purchase_orders
     WHERE tenant_id = ${ctx.tenantId} AND ${isId ? tx`id = ${raw}::uuid` : tx`number = ${n}`}
  `)
  if (!row) throw new ToolError('There is no order to a supplier with the number ' + raw + '. Use purchase_orders to find it.', 404)
  return callApi(ctx, 'GET', '/api/purchasing/pos/' + row.id)
}

/**
 * Purchase orders running late, as Today flags them: still to send once the
 * supplier's order deadline for their day has passed (deadlinePassed(), the
 * venue's time), or sent but not booked in after their delivery day. q: the
 * purchase_orders filters (status is set here).
 */
async function lateOrders(ctx, q) {
  const venues = await tenantVenues(ctx)
  const byId = new Map(venues.map(v => [v.id, v]))
  const ask = status => { const x = new URLSearchParams(q); x.set('status', status); return callApi(ctx, 'GET', '/api/purchasing/pos?' + x) }
  const [toSend, sent] = await Promise.all([ask('to_send'), ask('sent')])
  const out = []
  for (const p of toSend) {
    const v = byId.get(p.venue_id)
    const now = localParts(new Date(), v?.timezone)
    if (p.delivery_date && deadlinePassed(p, p.delivery_date, now)) {
      out.push({ ...poRow(p, v?.currency), late: p.delivery_date < now.date ? 'still to send, its delivery day has passed' : 'still to send, past the order deadline' })
    }
  }
  for (const p of sent) {
    const v = byId.get(p.venue_id)
    const now = localParts(new Date(), v?.timezone)
    if (p.delivery_date && p.delivery_date < now.date) out.push({ ...poRow(p, v?.currency), late: 'sent, not booked in since ' + longDate(p.delivery_date) })
  }
  return out
}

const EMAIL_WORDS = {
  waiting: 'being emailed now: don\'t send it again', sending: 'being emailed now: don\'t send it again',
  late: 'its email hasn\'t gone yet and is still being tried: phone it in and mark it sent if it can\'t wait',
  failed: 'the last email didn\'t go', unsure: 'nobody can tell whether the email went: ask the supplier before sending it again',
}

function poRow(p, cur) {
  return {
    po: itsName(p),
    po_id: p.id,
    venue: p.venue_name,
    supplier: p.supplier_name,
    status: PO_STATUSES[p.status] || p.status,
    delivery: longDate(p.delivery_date),
    ...(p.line_count != null ? { lines: p.line_count } : {}),
    ...(p.total !== undefined ? { total: money(p.total, cur) } : {}),
    ...(p.status === 'to_send' ? { to_send: p.send_method === 'email' ? (p.has_email === false ? 'by email, but the supplier has no email address' : 'by email') : p.send_method } : {}),
    ...(EMAIL_WORDS[p.email_status ?? p.email?.status] && (p.send_error || ['waiting', 'sending', 'late'].includes(p.email_status ?? p.email?.status)) ? { email: EMAIL_WORDS[p.email_status ?? p.email?.status] } : {}),
    ...(p.send_error ? { send_error: p.send_error } : {}),
    ...(p.sent_at ? { sent: (p.sent_via || 'sent') + (p.sent_to ? ' to ' + p.sent_to : '') } : {}),
    ...(p.supplier_ref ? { supplier_ref: p.supplier_ref } : {}),
    // Booked in without an order (migration 238): never sent, its lines are what arrived.
    ...(p.no_order ? { no_order: 'booked in without an order' } : {}),
    ...(p.received_at ? { delivery_check: p.delivery_accepted === false ? 'rejected' : 'accepted' } : {}),
  }
}

function poDetailView(d, cur) {
  const prices = d.show_prices
  // For the supplier's quick order on their website or app (supplierQuickOrder(): in the layout they take).
  const quick = d.no_order ? { text: '', noCode: [] } : supplierQuickOrder(d.lines.filter(l => !l.added_on_receipt)
    .map(l => ({ code: l.supplier_code, name: l.product_name || l.item_name, pack: l.pack_label, qty: l.qty })), d.quick_order)
  return {
    ...poRow(d, cur),
    ...(d.supplier_email ? { supplier_email: d.supplier_email } : {}),
    ...(d.supplier_phone ? { supplier_phone: d.supplier_phone } : {}),
    ...(d.account_ref ? { account: d.account_ref } : {}),
    ...(slotText(d) ? { delivery_time: slotText(d) } : {}),
    ...(d.delivery_phone ? { delivery_phone: d.delivery_phone } : {}),
    ...(d.notes ? { notes: d.notes } : {}),
    ...(d.created_by ? { [d.no_order ? 'booked_in_by' : 'ordered_by']: d.created_by } : {}),
    lines: d.lines.map(l => ({
      item: l.item_name,
      ...(l.supplier_code ? { supplier_code: l.supplier_code } : {}),
      pack: l.pack_label,
      quantity: l.qty,
      storage: l.storage,
      ...(prices && l.price !== undefined ? { price: money(l.price, cur), line_total: money(lineAmounts(l).net, cur) } : {}),
      ...(l.received_qty != null ? {
        received: l.received_qty,
        received_status: RECEIVE_STATUSES.find(s => s.key === l.receive_status)?.label ?? l.receive_status,
        ...(l.receive_note ? { received_note: l.receive_note } : {}),
      } : {}),
    })),
    ...(quick.text ? { quick_order: quick.text } : {}),
    ...(quick.text && quick.noCode.length ? { not_in_quick_order: quick.noCode.map(l => fmtNum(l.qty) + ' x ' + l.name + ' (no supplier code)') } : {}),
    ...(prices && d.subtotal !== undefined ? {
      subtotal: money(d.subtotal, cur), vat: money(d.vat, cur),
      ...(d.delivery_charge ? { delivery_charge: money(d.delivery_charge, cur) } : {}),
    } : {}),
    ...(d.delivery_check ? {
      delivery_check: {
        accepted: d.delivery_check.accepted,
        ...(d.delivery_check.product_temp_c != null ? { temperature: Number(d.delivery_check.product_temp_c).toFixed(1) + '°C' } : {}),
        ...(d.delivery_check.corrective_action ? { corrective_action: d.delivery_check.corrective_action } : {}),
        recorded_by: d.delivery_check.recorded_by,
      },
    } : {}),
  }
}

const poTitle = d => itsName(d) + (d.no_order ? ' from ' : ' to ') + d.supplier_name + ', ' + d.venue_name

async function poCurrency(ctx, d) {
  const [v] = await withTenant(ctx.tenantId, tx => tx`
    SELECT currency FROM venues WHERE id = ${d.venue_id} AND tenant_id = ${ctx.tenantId}
  `)
  return v?.currency || 'GBP'
}

// ── Tools ──────────────────────────────────────────────────

// What Pepper is told about this file's tools, gathered by tools/index.js:
// the place in the list (order, then the file name), the areas the tools
// belong to, and the file's lines in the system prompt (prompts.js).
export { purchasingTools as tools }
export const order = 80
export const sections = {
  purchasing: { label: 'Supplier orders: items and prices, suppliers and orders', modules: ['purchasing', 'purchasing_setup', 'purchasing_approve'] },
}
// The file's line(s) in the list of what Pepper can do.
export const promptLines = [
  'Supplier orders: items and prices, suppliers, order lists and pars, price list imports, filling ' +
    'and placing orders, sending, changing and receiving supplier orders. Stock on hand and counts are the Stock tools.',
]
// How to use them: a paragraph each, after the list.
export const promptNotes = [
  'Supplier orders: order quantities are packs of the supplier\'s pack (cases, bags), as on the Supplier orders page; say ' +
    'the pack when you confirm. Placing an order makes one purchase order per supplier for its next delivery day ' +
    '(or the day a request asked for), emailed straight away when the supplier takes email. Orders can need ' +
    'approval: someone without Order approval sends the order with request_order (place_order refuses them); ' +
    'an approver finds orders waiting with order_requests, can change one (update_order with its order_id), split ' +
    'it for another day (split_order) or send it back with a reason (send_back_order), and places it with ' +
    'place_order and the order_id. split_order also splits a placed purchase order into a second one for another ' +
    'day. Prices are ex VAT, and only show to people allowed to see them: never guess one. To import a price list, ' +
    'use import_price_list with a CSV attached in the chat, or read the products from a PDF, photo or email and ' +
    'pass them as rows (up to 100 per call), keeping the supplier\'s own pack sizes and codes; the card shows what ' +
    'would change before anything does. When a supplier sends new prices for products already here, ' +
    'update_prices_by_code matches them by the supplier\'s product code (only the prices change). check_catalogue ' +
    'lists what to tidy up (one code on two products, items with one name, items nobody sells); switch_items ' +
    'switches several items off or on at once. When someone ordered on a supplier\'s own website (or has their ' +
    'basket or quick order), import_supplier_basket sets the order to that basket by the supplier\'s codes, from ' +
    'rows or an attached CSV; codes not found here are left out and listed. When a supplier says something is out ' +
    'of stock, set_out_of_stock records it until the first day it can be delivered again (or back in stock); ' +
    'orders for a day before it then warn, and nothing moves to another supplier unless the person asks. When ' +
    'goods from a delivery go back to the supplier (damaged, the wrong item, short dated, poor quality), ' +
    'start_return records the return against the delivery that was booked in: the stock comes off at once and the ' +
    'credit expected is what was paid. supplier_returns lists the returns, send_return emails one to the supplier or ' +
    'marks how it went, and record_credit_note keeps their credit note.',
]

export const purchasingTools = [
  // ── Reads ──
  {
    name: 'find_inventory_items',
    title: 'Find items and prices',
    activity: 'Searched items and prices',
    description:
      'Searches Items and prices (the products the company buys) by name, our code, a supplier\'s ' +
      'product code (e.g. MEA161), a barcode (GTIN), category or supplier. ' +
      'Each item comes with its supplier prices: pack, price ex VAT, price per kg / litre / each, VAT, venue prices and ' +
      'which price is the company or a venue\'s choice. Give venue_id to see which supplier that venue orders it from. ' +
      'history: true adds the recent price changes when up to 5 items match. Needs Supplier orders setup.',
    input: z.object({
      search:      z.string().max(200).optional().describe('Name, our item code, a supplier\'s product code, or words ' +
        'in the name or the supplier\'s product name'),
      category:    z.string().max(100).optional(),
      supplier:    z.string().max(200).optional().describe('Only items this supplier has a price for'),
      venue_id:    Id.optional(),
      include_off: z.boolean().optional().describe('Include items that are switched off'),
      history:     z.boolean().optional(),
    }),
    readOnly: true,
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'purchasing_setup', 'view')
      const [items, venues] = await Promise.all([loadItems(ctx), tenantVenues(ctx)])
      const venue = input.venue_id ? venues.find(v => v.id === input.venue_id) : null
      if (input.venue_id && !venue) throw new ToolError('Venue not found. Use list_venues.', 404)
      const cur = (venue || venues[0])?.currency || 'GBP'
      const tz = (venue || venues[0])?.timezone
      const has = (text, q) => {
        const t = String(text || '').toLowerCase()
        return String(q).toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).every(w => t.includes(w))
      }
      let hits = items.filter(i => input.include_off || i.is_active)
      if (input.search) {
        const s = input.search.trim().toLowerCase()
        // Our code or a supplier's product code, exactly: those first.
        const exact = i => (i.code || '').toLowerCase() === s || i.barcode === s || i.quotes.some(q => (q.supplier_code || '').toLowerCase() === s || q.barcode === s)
        const words = i => [i.name, i.code, ...i.quotes.flatMap(q => [q.supplier_code, q.product_name])].filter(Boolean).join(' ')
        hits = hits.filter(i => exact(i) || has(words(i), input.search))
          .sort((a, b) => Number(exact(b)) - Number(exact(a)))
      }
      if (input.category) hits = hits.filter(i => has(i.category_name, input.category))
      if (input.supplier) hits = hits.filter(i => i.quotes.some(q => has(q.supplier_name, input.supplier)))
      const shown = hits.slice(0, 40)
      const venueName = new Map(venues.map(v => [v.id, v.name]))
      const out = []
      for (const it of shown) {
        const view = itemView(it, { venue, venueName, cur })
        if (input.history && shown.length <= 5) {
          for (const p of view.prices) {
            const h = await callApi(ctx, 'GET', '/api/inventory/quotes/' + p.quote_id + '/history')
            p.price_history = h.slice(0, 10).map(r => ({
              date: localParts(r.changed_at, tz).date,
              price: r.price == null ? 'back to the company price' : money(r.price, cur),
              for: r.venue_name ?? 'company price',
              ...(r.changed_by ? { by: r.changed_by } : {}),
              ...(r.source && r.source !== 'manual' ? { source: r.source } : {}),
            }))
          }
        }
        out.push(view)
      }
      return {
        matched: hits.length,
        ...(hits.length > shown.length ? { showing: shown.length, note: 'Narrow the search to see the rest.' } : {}),
        items: out,
      }
    },
  },

  // stock_on_hand and count_stock moved to tools/stock.js with the stock area (inventory phase 4a).

  {
    name: 'list_suppliers',
    title: 'List suppliers',
    activity: 'Looked up suppliers',
    description:
      'Suppliers with how orders reach them, order cutoff, delivery days, minimum order and charges. Name one ' +
      '(supplier) for everything about it: copy addresses, account numbers, per-venue settings and its products ' +
      'with prices. Needs Supplier orders setup.',
    input: z.object({
      supplier:    z.string().max(200).optional(),
      include_off: z.boolean().optional().describe('Include suppliers that are switched off'),
    }),
    readOnly: true,
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'purchasing_setup', 'view')
      const [sups, cur] = await Promise.all([loadSuppliers(ctx), tenantCurrency(ctx)])
      if (!input.supplier) {
        return { suppliers: sups.filter(s => input.include_off || s.is_active).map(s => supplierSummary(s, cur)) }
      }
      const s = pickSupplier(sups, input.supplier)
      const d = await callApi(ctx, 'GET', '/api/suppliers/' + s.id)
      return {
        ...supplierSummary({ ...d, quote_count: d.quotes.length }, cur),
        ...(d.cc_emails ? { copy_order_emails_to: d.cc_emails } : {}),
        ...(d.website ? { website: d.website } : {}),
        ...(d.account_ref ? { account: d.account_ref } : {}),
        ...(d.notes ? { notes: d.notes } : {}),
        venue_settings: d.venues.map(v => ({
          venue: v.venue_name,
          ...(v.account_ref ? { account: v.account_ref } : {}),
          delivery_days: v.delivery_days == null ? 'as the supplier' : daysText(v.delivery_days),
          ...(v.cutoff_time ? { order_cutoff: hhmm(v.cutoff_time) } : {}),
          ...(v.lead_days != null ? { days_notice: v.lead_days } : {}),
          ...(slotText(v) ? { delivery_slot: slotText(v) } : {}),
          ...(v.delivery_phone ? { delivery_phone: v.delivery_phone } : {}),
          ...(v.driver_instructions ? { driver_instructions: v.driver_instructions } : {}),
        })),
        products: d.quotes.slice(0, 150).map(q => ({
          item: q.item_name,
          pack: packLabel(q),
          price: priceText(q, q.price, q.base_unit, cur),
          ...(q.supplier_code ? { supplier_code: q.supplier_code } : {}),
          ...(q.is_active && q.item_active ? {} : { active: false }),
        })),
        ...(d.quotes.length > 150 ? { more_products: d.quotes.length - 150 } : {}),
      }
    },
  },

  {
    name: 'order_lists',
    title: 'Order lists',
    activity: 'Looked at the order lists',
    description:
      'The order lists (the products a venue usually orders, from any mix of suppliers). Give venue_id for the lists ' +
      'that venue uses. Name one (list) for its items, the supplier and pack each is ordered on, and the par (usual ' +
      'quantity) at each venue; that part needs Supplier orders setup.',
    input: z.object({
      venue_id: Id.optional(),
      list:     z.string().max(200).optional(),
    }),
    readOnly: true,
    async run(ctx, input) {
      const access = await requireRead(ctx)
      const [lists, venues] = await Promise.all([loadLists(ctx, input.venue_id), tenantVenues(ctx)])
      const venueName = new Map(venues.map(v => [v.id, v.name]))
      if (!input.list) {
        return {
          lists: lists.map(l => ({
            list_id: l.id, name: l.name, ...(l.is_active ? {} : { active: false }),
            venues: l.venue_ids.map(id => venueName.get(id)).filter(Boolean), items: l.item_count,
            ...(l.notes ? { notes: l.notes } : {}),
          })),
        }
      }
      const l = pickByName(lists, input.list, x => x.name, 'order list', 'No order lists yet.')
      if (!access.prices) {
        throw new ToolError('Seeing a list\'s items needs Supplier orders setup. To see what a venue orders on it, use order_form.', 403)
      }
      const d = await callApi(ctx, 'GET', '/api/purchasing/lists/' + l.id)
      const onList = d.venue_ids.map(id => ({ id, name: venueName.get(id) })).filter(v => v.name)
      return {
        list_id: d.id, name: d.name, ...(d.is_active ? {} : { active: false }), ...(d.notes ? { notes: d.notes } : {}),
        venues: onList.map(v => v.name),
        items: d.items.map(i => ({
          item: i.name,
          ...(i.category_name ? { category: i.category_name } : {}),
          ...(i.is_active ? {} : { switched_off: true }),
          ordered_on: i.quote ? i.quote.supplier_name + ', ' + i.quote.pack_label : 'no supplier price',
          pars: Object.fromEntries(onList.map(v => [v.name, parText(i.pars?.[v.id], i.quote, i.base_unit)])),
        })),
      }
    },
  },

  {
    name: 'order_form',
    class: 'reversible',
    title: 'Open an order',
    activity: 'Opened the order',
    description:
      'A venue\'s draft order for an order list (or, with order_id, a particular order such as one waiting for ' +
      'approval), as on the Supplier orders page: every item with its supplier and pack, the quantity entered so far, what ' +
      'was asked for when an approver changed it, the par, when it was last ordered and other suppliers it can come ' +
      'from, plus each supplier\'s next delivery date and cutoff, and what you can do with it. Opening a list makes an ' +
      'empty draft if none is open (nothing is ordered). only_with_quantity: true lists just the lines being ordered. ' +
      'Prices show only with Supplier orders setup.',
    input: z.object({ ...OrderTarget, only_with_quantity: z.boolean().optional() }),
    async run(ctx, input) {
      const access = await requireRead(ctx)
      const venue = await orderVenue(ctx, input)
      const order = await openOrder(ctx, venue, input, { create: access.canOrder })
      if (!order) return { venue: venue.name, message: 'No draft order is open for that list, and starting one needs Supplier orders (Use).' }
      const ids = [...new Set(order.items.map(i => i.quote?.supplier_id).filter(Boolean))]
      return orderView(order, venue, await supplierInfo(ctx, venue, ids), input.only_with_quantity)
    },
  },

  {
    name: 'purchase_orders',
    title: 'Orders to suppliers',
    activity: 'Looked up supplier orders',
    description:
      'Purchase orders (one per supplier per order placed): status To send / Sent / Booked in / Cancelled, delivery ' +
      'date, totals (with Supplier orders setup), send errors and the delivery check. Filter by venue, status ("open" = ' +
      'to send or sent), supplier or delivery dates; supplier_ref finds one by the supplier\'s own order reference ' +
      '(or part of it); late lists only the ones running late (still to send after the supplier\'s order deadline ' +
      'for their day, or sent but not booked in after their delivery day). Give po (e.g. order 12, on paper PO-00012) for one in full ' +
      'with its lines and quick_order: the supplier\'s product codes with quantities ("MEA161:20,POR106:7") to put ' +
      'into their website or app. product_code finds the orders with that supplier\'s product code on a line.',
    input: z.object({
      po:       z.string().max(60).optional(),
      supplier_ref: z.string().trim().min(2).max(100).optional(),
      product_code: z.string().trim().min(1).max(100).optional().describe('A supplier\'s product code, e.g. MEA161'),
      late:     z.boolean().optional(),
      venue_id: Id.optional(),
      status:   z.enum(['open', 'to_send', 'sent', 'received', 'cancelled']).optional(),
      supplier: z.string().max(200).optional(),
      from:     DateStr.optional().describe('Delivery date from'),
      to:       DateStr.optional().describe('Delivery date to'),
    }),
    readOnly: true,
    async run(ctx, input) {
      await requireRead(ctx)
      if (input.po) {
        const d = await findPo(ctx, input.po)
        return poDetailView(d, await poCurrency(ctx, d))
      }
      const q = new URLSearchParams({ limit: '60' })
      if (input.venue_id) q.set('venue_id', (await venueOf(ctx, input.venue_id)).id)
      if (input.status) q.set('status', input.status === 'open' ? 'to_send,sent' : input.status)
      if (input.from) q.set('from', input.from)
      if (input.to) q.set('to', input.to)
      if (input.supplier_ref) q.set('q', input.supplier_ref)
      else if (input.product_code) q.set('q', input.product_code)
      if (input.supplier) {
        const sups = await withTenant(ctx.tenantId, tx => tx`SELECT id, name FROM suppliers WHERE tenant_id = ${ctx.tenantId} ORDER BY name`)
        q.set('supplier_id', pickSupplier(sups, input.supplier).id)
      }
      if (input.late) return { purchase_orders: await lateOrders(ctx, q) }
      const [rows, venues] = await Promise.all([callApi(ctx, 'GET', '/api/purchasing/pos?' + q), tenantVenues(ctx)])
      const curOf = new Map(venues.map(v => [v.id, v.currency]))
      return { purchase_orders: rows.map(p => poRow(p, curOf.get(p.venue_id))) }
    },
  },

  // ── Catalogue changes ──
  {
    name: 'add_inventory_item',
    class: 'consequential',
    title: 'Add an item',
    description:
      'Adds a product to Items and prices, optionally with up to 5 supplier prices. counted_in is how stock and pars ' +
      'are counted (weight, volume or each); it defaults from the first price\'s pack unit. A category that doesn\'t ' +
      'exist is made. Suppliers must exist (add_supplier). For many products use import_price_list.',
    input: z.object({
      name:       z.string().trim().min(1).max(200),
      counted_in: BaseUnitIn.optional(),
      storage:    Storage.optional().describe('Default ambient'),
      category:   z.string().max(100).optional(),
      code:       z.string().max(60).optional().describe('Your own item code'),
      barcode:    z.string().max(20).optional().describe('The barcode on the product (GTIN-8, 12, 13 or 14 digits), as read'),
      notes:      z.string().max(2000).optional(),
      prices:     z.array(PriceInput).max(5).optional(),
      custom:     CustomIn,
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireSetup(ctx)
      const p = await newItemPlan(ctx, input)
      return {
        title: 'Add ' + input.name + ' to Items and prices?',
        lines: [
          input.name + ': counted ' + COUNTED[p.base] + ', ' + (input.storage || 'ambient'),
          ...(p.cat ? ['Category: ' + p.cat.name + (p.cat.isNew ? ' (new category)' : '')] : []),
          ...(input.code ? ['Code: ' + input.code] : []),
          ...(input.barcode ? ['Barcode: ' + input.barcode] : []),
          ...(input.notes ? ['Notes: ' + input.notes] : []),
          ...p.custom.lines,
          ...(p.prices.length ? p.prices.flatMap(x => priceLines(x, x.sup.name, p.base, p.cur)) : ['No supplier prices yet (it can\'t be ordered until it has one)']),
        ],
        ...(p.warnings.length ? { warningTitle: 'Check', warnings: p.warnings } : {}),
        confirmLabel: 'Add item',
      }
    },
    async run(ctx, input) {
      await requireSetup(ctx)
      const p = await newItemPlan(ctx, input)
      return audited(ctx, 'add_inventory_item', input, async () => {
        let categoryId = p.cat?.id ?? null
        if (p.cat?.isNew) categoryId = (await callApi(ctx, 'POST', '/api/inventory/categories', { body: { name: p.cat.name } })).id
        const item = await callApi(ctx, 'POST', '/api/inventory/items', {
          body: {
            name: input.name, base_unit: p.base, storage: input.storage || 'ambient', category_id: categoryId,
            ...(input.code ? { code: input.code } : {}), ...(input.notes ? { notes: input.notes } : {}),
            ...(input.barcode ? { barcode: input.barcode } : {}),
            ...(Object.keys(p.custom.values).length ? { custom: p.custom.values } : {}),
          },
        })
        const failed = []
        for (const x of p.prices) {
          try {
            await callApi(ctx, 'POST', '/api/inventory/items/' + item.id + '/quotes', { body: quoteBody(x, x.sup.id) })
          } catch (err) {
            failed.push(x.sup.name + ': ' + err.message)
          }
        }
        return {
          item_id: item.id, name: item.name, prices_added: p.prices.length - failed.length,
          ...(failed.length ? { prices_failed: failed } : {}),
          message: 'Added.' + (failed.length ? ' Some prices failed; add them with add_supplier_price.' : ''),
        }
      })
    },
  },

  {
    name: 'update_inventory_item',
    class: 'consequential',
    title: 'Change an item',
    description:
      'Changes an item: name, category (null = none; a new name makes the category), storage, code, notes, ' +
      'or switches it off (active: false; it then isn\'t offered on orders) or back on. counted_in can only change ' +
      'while the item has no supplier prices or pars. Prices: update_supplier_price. kcal: its energy from the label or a ' +
      'food table, per 100 g (kept in g), per 100 ml (kept in ml) or each (kept in each); null clears it. yield_pct: the ' +
      'usable share after trimming, 1 to 100.',
    input: z.object({
      item:       z.string().min(1).max(200).describe('Name, code or item_id'),
      // inventory.item-sizes-in-bulk: an item's energy and yield, as the Units and yield card saves them.
      kcal:       z.number().min(0).max(100000).nullable().optional().describe('kcal per 100 g or 100 ml, or each when it is counted in each'),
      kcal_source: z.string().max(200).optional().describe('Where the figure came from (the label, a food table)'),
      yield_pct:  z.number().min(1).max(100).optional(),
      name:       z.string().trim().min(1).max(200).optional(),
      counted_in: BaseUnitIn.optional(),
      storage:    Storage.optional(),
      category:   z.string().max(100).nullable().optional(),
      code:       z.string().max(60).nullable().optional(),
      barcode:    z.string().max(20).nullable().optional().describe('The barcode on the product (GTIN); null clears'),
      notes:      z.string().max(2000).nullable().optional(),
      active:     z.boolean().optional(),
      custom:     CustomIn,
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireSetup(ctx)
      const p = await itemChangePlan(ctx, input)
      return {
        title: 'Change ' + p.item.name + '?',
        lines: p.lines,
        ...(input.active === false ? { warningTitle: 'Switching off', warnings: ['It won\'t be offered on orders any more. Its prices and history are kept.'] } : {}),
        confirmLabel: 'Save',
      }
    },
    async run(ctx, input) {
      await requireSetup(ctx)
      const p = await itemChangePlan(ctx, input)
      return audited(ctx, 'update_inventory_item', input, async () => {
        const body = { ...p.body }
        if (p.newCategory) body.category_id = (await callApi(ctx, 'POST', '/api/inventory/categories', { body: { name: p.newCategory } })).id
        const item = await callApi(ctx, 'PATCH', '/api/inventory/items/' + p.item.id, { body })
        return { item_id: item.id, name: item.name, message: 'Saved.' }
      })
    },
  },

  {
    name: 'add_supplier_price',
    class: 'consequential',
    title: 'Add a supplier price',
    description:
      'Adds a supplier\'s price for an item: pack (e.g. Case of 6 x 2 kg: pack_name Case, pack_count 6, ' +
      'pack_size 2, pack_unit kg), price per pack ex VAT, VAT, the supplier\'s code, its barcode, minimum packs and steps. ' +
      'venue_prices sets a different price at some venues. To change an existing price use update_supplier_price.',
    input: z.object({
      item:         z.string().min(1).max(200).describe('Name, code or item_id'),
      ...PriceInput.shape,
      venue_prices: z.array(z.object({ venue_id: Id, price: z.number().min(0).max(10000000) })).max(50).optional(),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireSetup(ctx)
      const p = await newPricePlan(ctx, input)
      return {
        title: 'Add this price for ' + p.item.name + '?',
        lines: [
          ...priceLines(input, p.sup.name, p.item.base_unit, p.cur),
          ...(input.barcode ? ['Barcode: ' + input.barcode] : []),
          ...p.venuePrices.map(v => v.name + ' pays ' + money(v.price, p.cur)),
          ...(p.cheapest ? ['It becomes the cheapest price per ' + perUnitLabel(p.item.base_unit) + ' for ' + p.item.name] : []),
        ],
        ...(p.warnings.length ? { warningTitle: 'Check', warnings: p.warnings } : {}),
        confirmLabel: 'Add price',
      }
    },
    async run(ctx, input) {
      await requireSetup(ctx)
      const p = await newPricePlan(ctx, input)
      return audited(ctx, 'add_supplier_price', input, async () => {
        const before = new Set(p.item.quotes.map(q => q.id))
        const item = await callApi(ctx, 'POST', '/api/inventory/items/' + p.item.id + '/quotes', { body: quoteBody(input, p.sup.id) })
        const q = item.quotes.find(x => !before.has(x.id))
        if (q && p.venuePrices.length) {
          await callApi(ctx, 'PUT', '/api/inventory/quotes/' + q.id + '/venue-prices', {
            body: { prices: p.venuePrices.map(v => ({ venue_id: v.id, price: v.price })) },
          })
        }
        return { quote_id: q?.id ?? null, item: item.name, supplier: p.sup.name, message: 'Price added.' }
      })
    },
  },

  {
    name: 'update_supplier_price',
    class: 'consequential',
    title: 'Change a supplier price',
    description:
      'Changes one of an item\'s supplier prices: the price per pack, VAT, pack, supplier code, barcode, minimum packs, steps, ' +
      'or switches it off (active: false). Name the supplier, and which (supplier code or pack) when it has several ' +
      'prices for the item. venue_prices sets a venue\'s own price (null = back to the company price). Old prices ' +
      'are kept in the price history.',
    input: z.object({
      item:           z.string().min(1).max(200),
      supplier:       z.string().max(200).optional(),
      which:          z.string().max(100).optional().describe('Supplier code or pack, when there are several'),
      price:          z.number().min(0).max(10000000).optional().describe('New price per pack, ex VAT'),
      vat_rate:       z.number().min(0).max(100).optional(),
      pack_name:      z.string().max(60).optional(),
      pack_count:     z.number().positive().max(100000).optional(),
      pack_size:      z.number().positive().max(10000000).optional(),
      pack_unit:      PackUnit.optional(),
      supplier_code:  z.string().max(100).nullable().optional(),
      barcode:        z.string().max(20).nullable().optional().describe('The barcode on the supplier\'s product (GTIN); null clears'),
      product_name:   z.string().max(200).nullable().optional().describe('The supplier\'s own name or brand; null clears it'),
      min_qty:        z.number().positive().max(100000).nullable().optional(),
      order_multiple: z.number().positive().max(100000).nullable().optional(),
      active:         z.boolean().optional(),
      venue_prices:   z.array(z.object({ venue_id: Id, price: z.number().min(0).max(10000000).nullable() })).max(50).optional(),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireSetup(ctx)
      const p = await priceChangePlan(ctx, input)
      return {
        title: 'Change ' + p.item.name + ' from ' + p.quote.supplier_name + '?',
        lines: [p.quote.supplier_name + ', ' + packLabel(p.quote)],
        before: p.before,
        after: p.after,
        ...(p.warnings.length ? { warningTitle: 'Check', warnings: p.warnings } : {}),
        confirmLabel: 'Save price',
      }
    },
    async run(ctx, input) {
      await requireSetup(ctx)
      const p = await priceChangePlan(ctx, input)
      return audited(ctx, 'update_supplier_price', input, async () => {
        if (Object.keys(p.body).length) await callApi(ctx, 'PATCH', '/api/inventory/quotes/' + p.quote.id, { body: p.body })
        if (p.venuePrices.length) {
          await callApi(ctx, 'PUT', '/api/inventory/quotes/' + p.quote.id + '/venue-prices', {
            body: { prices: p.venuePrices.map(v => ({ venue_id: v.id, price: v.price })) },
          })
        }
        return { quote_id: p.quote.id, item: p.item.name, supplier: p.quote.supplier_name, message: 'Saved.' }
      })
    },
  },

  {
    name: 'set_preferred_supplier',
    class: 'consequential',
    title: 'Choose the supplier an item is ordered from',
    description:
      'Sets which supplier price an item is ordered on: for every venue or for one venue (venue_id). ' +
      'clear: true removes the choice, so it falls back to the one every venue orders, then the cheapest per unit.',
    input: z.object({
      item:     z.string().min(1).max(200),
      supplier: z.string().max(200).optional(),
      which:    z.string().max(100).optional().describe('Supplier code or pack, when the supplier has several'),
      venue_id: Id.optional(),
      clear:    z.boolean().optional(),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireSetup(ctx)
      const p = await preferredPlan(ctx, input)
      return {
        title: input.clear ? 'Clear the supplier choice for ' + p.item.name + '?' : 'Order ' + p.item.name + ' from ' + p.quote.supplier_name + '?',
        lines: [
          p.venue ? 'At ' + p.venue.name : 'Company choice (venues without their own choice)',
          ...(p.quote ? [p.quote.supplier_name + ', ' + packLabel(p.quote) + ' at ' + priceText(p.quote, p.venue ? quotePrice(p.quote, p.venue.id) : p.quote.price, p.item.base_unit, p.cur)] : []),
          'Now: ' + (p.current ? p.current.supplier_name + ', ' + packLabel(p.current) : 'no choice set'),
        ],
        confirmLabel: input.clear ? 'Clear choice' : 'Save choice',
      }
    },
    async run(ctx, input) {
      await requireSetup(ctx)
      const p = await preferredPlan(ctx, input)
      return audited(ctx, 'set_preferred_supplier', input, async () => {
        await callApi(ctx, 'PUT', '/api/inventory/items/' + p.item.id + '/preferred', {
          body: { venue_id: p.venue?.id ?? null, quote_id: p.quote?.id ?? null },
        })
        return { item: p.item.name, supplier: p.quote?.supplier_name ?? null, venue: p.venue?.name ?? 'company', message: 'Saved.' }
      })
    },
  },

  {
    name: 'add_supplier',
    class: 'consequential',
    title: 'Add a supplier',
    description:
      'Adds a supplier: contact details, how orders reach them (email sent by the system, or print / Excel / PDF ' +
      'sent by staff), order cutoff, lead days, delivery days, minimum order and delivery charge.',
    input: z.object({ name: z.string().trim().min(1).max(200), ...SupplierFields, custom: CustomIn }),
    confirm: true,
    async describe(ctx, input) {
      await requireSetup(ctx)
      const p = await newSupplierPlan(ctx, input)
      return {
        title: 'Add ' + input.name + ' as a supplier?',
        lines: Object.entries(p.body).filter(([k]) => k !== 'name')
          .map(([k, v]) => SUPPLIER_LABELS[k] + ': ' + supplierValue(k, v, p.cur)).concat(p.custom.lines),
        ...(p.warnings.length ? { warningTitle: 'Check', warnings: p.warnings } : {}),
        confirmLabel: 'Add supplier',
      }
    },
    async run(ctx, input) {
      await requireSetup(ctx)
      const p = await newSupplierPlan(ctx, input)
      return audited(ctx, 'add_supplier', input, async () => {
        const s = await callApi(ctx, 'POST', '/api/suppliers', {
          body: { ...p.body, ...(Object.keys(p.custom.values).length ? { custom: p.custom.values } : {}) },
        })
        return { supplier_id: s.id, name: s.name, message: 'Supplier added.' }
      })
    },
  },

  {
    name: 'update_supplier',
    class: 'consequential',
    title: 'Change a supplier',
    description:
      'Changes a supplier\'s details or ordering settings, or switches it off (active: false). null clears a field. ' +
      'venue sets one venue\'s own account number, delivery days, cutoff, days\' notice, delivery phone, driver ' +
      'instructions or delivery slot (the venue\'s other settings stay); use_supplier_settings: true removes them all.',
    input: z.object({
      supplier: z.string().min(1).max(200),
      name:     z.string().trim().min(1).max(200).optional(),
      ...SupplierFields,
      active:   z.boolean().optional(),
      venue:    z.object({
        venue_id:              Id,
        account_ref:           z.string().max(100).nullable().optional(),
        delivery_days:         DayNames.nullable().optional().describe('null = the supplier\'s usual days'),
        order_cutoff:          TimeStr.nullable().optional(),
        days_notice:           z.number().int().min(0).max(30).nullable().optional().describe('Days\' notice this venue ' +
          'needs (null = the supplier\'s lead days)'),
        delivery_phone:        z.string().max(60).nullable().optional().describe('The number the driver rings at this venue'),
        driver_instructions:   z.string().max(1000).nullable().optional().describe('How to deliver here; starts the note on each order'),
        delivery_slot_from:    TimeStr.nullable().optional(),
        delivery_slot_to:      TimeStr.nullable().optional(),
        use_supplier_settings: z.boolean().optional(),
      }).optional(),
      custom:   CustomIn,
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireSetup(ctx)
      const p = await supplierChangePlan(ctx, input)
      return {
        title: 'Change ' + p.sup.name + '?',
        lines: p.lines,
        ...(p.warnings.length ? { warningTitle: 'Check', warnings: p.warnings } : {}),
        confirmLabel: 'Save',
      }
    },
    async run(ctx, input) {
      await requireSetup(ctx)
      const p = await supplierChangePlan(ctx, input)
      return audited(ctx, 'update_supplier', input, async () => {
        if (Object.keys(p.body).length) await callApi(ctx, 'PATCH', '/api/suppliers/' + p.sup.id, { body: p.body })
        if (p.venues) await callApi(ctx, 'PUT', '/api/suppliers/' + p.sup.id + '/venues', { body: { venues: p.venues } })
        return { supplier_id: p.sup.id, name: input.name || p.sup.name, message: 'Saved.' }
      })
    },
  },

  {
    name: 'create_order_list',
    class: 'consequential',
    title: 'Create an order list',
    description:
      'Makes an order list: a name, the venues that use it and its items (names or codes, any mix of suppliers). ' +
      'Set the usual quantities afterwards with set_pars.',
    input: z.object({
      name:      z.string().trim().min(1).max(200),
      venue_ids: z.array(Id).min(1).max(50),
      items:     z.array(z.string().min(1).max(200)).max(300).optional(),
      notes:     z.string().max(2000).optional(),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireSetup(ctx)
      const p = await newListPlan(ctx, input)
      return {
        title: 'Create the order list ' + input.name + '?',
        lines: [
          'Venues: ' + p.venues.map(v => v.name).join(', '),
          plural(p.items.length, 'item') + (p.items.length ? ': ' + p.items.slice(0, 30).map(i => i.name).join(', ') + (p.items.length > 30 ? ' and ' + (p.items.length - 30) + ' more' : '') : ''),
          ...(input.notes ? ['Notes: ' + input.notes] : []),
        ],
        ...(p.noPrice.length ? { warningTitle: 'No supplier price', warnings: [p.noPrice.join(', ') + ' can\'t be ordered until they have a supplier price.'] } : {}),
        confirmLabel: 'Create list',
      }
    },
    async run(ctx, input) {
      await requireSetup(ctx)
      const p = await newListPlan(ctx, input)
      return audited(ctx, 'create_order_list', input, async () => {
        const l = await callApi(ctx, 'POST', '/api/purchasing/lists', {
          body: { name: input.name, notes: input.notes ?? null, venue_ids: p.venues.map(v => v.id), item_ids: p.items.map(i => i.id) },
        })
        return { list_id: l.id, name: l.name, items: l.items.length, message: 'List created.' }
      })
    },
  },

  {
    name: 'update_order_list',
    class: 'consequential',
    title: 'Change an order list',
    description:
      'Changes an order list: rename, notes, switch off (active: false), add or remove venues, add or remove items ' +
      '(new items go at the end; removing an item removes its pars). Pars: set_pars.',
    input: z.object({
      list:          z.string().min(1).max(200),
      name:          z.string().trim().min(1).max(200).optional(),
      notes:         z.string().max(2000).nullable().optional(),
      active:        z.boolean().optional(),
      add_venues:    z.array(Id).max(50).optional(),
      remove_venues: z.array(Id).max(50).optional(),
      add_items:     z.array(z.string().min(1).max(200)).max(300).optional(),
      remove_items:  z.array(z.string().min(1).max(200)).max(300).optional(),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireSetup(ctx)
      const p = await listChangePlan(ctx, input)
      return {
        title: 'Change the order list ' + p.list.name + '?',
        lines: p.lines,
        ...(p.warnings.length ? { warningTitle: 'Check', warnings: p.warnings } : {}),
        confirmLabel: 'Save list',
      }
    },
    async run(ctx, input) {
      await requireSetup(ctx)
      const p = await listChangePlan(ctx, input)
      return audited(ctx, 'update_order_list', input, async () => {
        const id = p.list.id
        if (Object.keys(p.body).length) await callApi(ctx, 'PATCH', '/api/purchasing/lists/' + id, { body: p.body })
        if (p.venueIds) await callApi(ctx, 'PUT', '/api/purchasing/lists/' + id + '/venues', { body: { venue_ids: p.venueIds } })
        if (p.itemIds) await callApi(ctx, 'PUT', '/api/purchasing/lists/' + id + '/items', { body: { item_ids: p.itemIds } })
        return { list_id: id, name: input.name || p.list.name, message: 'Saved.' }
      })
    },
  },

  {
    name: 'set_pars',
    class: 'consequential',
    title: 'Set usual amounts on an order list',
    description:
      'Sets the par (the usual amount, as the pages call it) of items on an order list at one venue. par is in packs of the item\'s ' +
      'company-choice price unless unit says otherwise (g, kg, ml, cl, l, each); null removes the par. Staff fill ' +
      'an order to its pars in one go.',
    input: z.object({
      list:     z.string().min(1).max(200),
      venue_id: Id,
      pars:     z.array(z.object({
        item: z.string().min(1).max(200),
        par:  z.number().min(0).max(100000000).nullable(),
        unit: z.enum(['packs', ...Object.keys(UNITS)]).optional(),
      })).min(1).max(300),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireSetup(ctx)
      const p = await parsPlan(ctx, input)
      return {
        title: 'Set the usual amounts on ' + p.list.name + ' at ' + p.venue.name + '?',
        lines: p.rows.map(r => r.item.name + ': ' + parText(r.before, r.item.quote, r.item.base_unit) + ' to ' + parText(r.par_base, r.item.quote, r.item.base_unit)),
        confirmLabel: 'Save the amounts',
      }
    },
    async run(ctx, input) {
      await requireSetup(ctx)
      const p = await parsPlan(ctx, input)
      return audited(ctx, 'set_pars', input, async () => {
        await callApi(ctx, 'PUT', '/api/purchasing/lists/' + p.list.id + '/pars', {
          body: { pars: p.rows.map(r => ({ item_id: r.item.item_id, venue_id: p.venue.id, par_base: r.par_base })) },
        })
        return { list: p.list.name, venue: p.venue.name, pars_set: p.rows.length, message: 'Saved the usual amounts.' }
      })
    },
  },

  {
    name: 'import_price_list',
    class: 'consequential',
    title: 'Import a price list',
    description:
      'Adds or updates many products and supplier prices at once, the same as the Items and prices page\'s import. Either ' +
      'attached_file: a CSV or text file attached in this chat with headings Item, Category, Base unit, Storage, ' +
      'Item code, Supplier, Supplier code, Pack, Pack count, Pack size, Pack unit, Price, VAT %; or rows: products ' +
      'you read from a PDF, photo or email (up to 100 per call: for a longer list, one call per 100, each its own ' +
      'card). Items match by code, then name; a supplier\'s price matches by its code, else pack. New categories and ' +
      'suppliers are made. The card shows a dry run first.',
    input: z.object({
      attached_file: z.string().max(200).optional().describe('File name of a CSV attached in this chat'),
      rows:          z.array(ImportRow).max(100).optional(),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireSetup(ctx)
      const { file, source } = await importFile(ctx, input)
      const r = await callApi(ctx, 'POST', '/api/inventory/import', { body: { file, dry_run: true } })
      if (r.rows > 0 && r.errors.length >= r.rows) {
        throw new ToolError('None of the rows can be imported: ' + r.errors.slice(0, 5).map(e => 'row ' + e.row + ' (' + e.item + '): ' + e.error).join('; '), 422)
      }
      const warnings = [
        ...r.errors.slice(0, 10).map(e => 'Row ' + e.row + ' (' + e.item + '): ' + e.error + '. Skipped.'),
        ...(r.errors.length > 10 ? [(r.errors.length - 10) + ' more rows have problems and are skipped.'] : []),
        ...(r.suppliers_created ? [plural(r.suppliers_created, 'new supplier') + ' will be made with just a name: add their email and delivery days with update_supplier.'] : []),
        ...(r.notes || []).slice(0, 10).map(n => 'Row ' + n.row + ' (' + n.item + '): ' + n.note + '.'),
        ...(r.required_missing || []).map(m => plural(m.rows, 'new item') + ' without ' + m.label + ' (needed on the Items and prices page, not on import).'),
      ]
      return {
        title: 'Import this price list?',
        lines: [
          'From ' + source + ': ' + plural(r.rows, 'row'),
          'Items: ' + r.items_created + ' new, ' + r.items_matched + ' you have already',
          'Supplier prices: ' + r.quotes_created + ' new, ' + r.quotes_updated + ' updated (' + plural(r.prices_changed, 'price change') + ')',
          ...(r.categories_created ? ['New categories: ' + r.categories_created] : []),
          ...(r.suppliers_created ? ['New suppliers: ' + r.suppliers_created] : []),
          ...(r.barcodes_set ? ['Barcodes: ' + r.barcodes_set] : []),
          ...(r.custom_set ? ['Own fields filled in on ' + plural(r.custom_set, 'row') + ' (' + r.own_fields.join(', ') + ')'] : []),
        ],
        ...(warnings.length ? { warningTitle: 'Check', warnings } : {}),
        confirmLabel: 'Import',
      }
    },
    async run(ctx, input) {
      await requireSetup(ctx)
      const { file, source } = await importFile(ctx, input)
      return audited(ctx, 'import_price_list', input.attached_file ? input : { rows: input.rows?.length }, async () => {
        const r = await callApi(ctx, 'POST', '/api/inventory/import', { body: { file } })
        return {
          source, rows: r.rows, items_created: r.items_created, items_matched: r.items_matched,
          prices_created: r.quotes_created, prices_updated: r.quotes_updated, price_changes: r.prices_changed,
          categories_created: r.categories_created, suppliers_created: r.suppliers_created,
          ...(r.errors.length ? { skipped_rows: r.errors.slice(0, 20) } : {}),
          ...(r.barcodes_set ? { barcodes_set: r.barcodes_set } : {}),
          ...(r.notes?.length ? { left_out: r.notes.slice(0, 20) } : {}),
          ...(r.required_missing?.length ? { required_missing: r.required_missing } : {}),
          message: 'Imported.' + (r.errors.length ? ' ' + plural(r.errors.length, 'row was', 'rows were') + ' skipped.' : ''),
        }
      })
    },
  },

  {
    name: 'check_catalogue',
    title: 'Check the catalogue',
    activity: 'Checked the catalogue',
    description:
      'What to tidy up on Items and prices (its Check for mistakes): a supplier\'s product code on two products (orders by code can\'t ' +
      'tell them apart), two items switched on with one name, items no supplier sells (no live price), and prices ' +
      'without a product code (by supplier). Needs Supplier orders setup.',
    input: z.object({}),
    readOnly: true,
    async run(ctx) {
      await requireStaffPermission(ctx, 'purchasing_setup', 'view')
      const r = await callApi(ctx, 'GET', '/api/inventory/check')
      const cap = (list, n) => (list.length > n ? { showing: n, of: list.length } : {})
      return {
        one_code_on_two_products: r.duplicate_codes.slice(0, 20).map(g => ({
          supplier: g.supplier_name, code: g.code,
          products: g.quotes.map(q => q.item_name + ' (' + q.pack_label + ')'),
        })),
        ...(r.duplicate_codes.length > 20 ? { codes_note: cap(r.duplicate_codes, 20) } : {}),
        items_with_one_name: r.duplicate_names.slice(0, 20).map(g => ({
          name: g.name, items: g.items.map(i => (i.category_name ? i.category_name + ', ' : '') + plural(i.prices, 'price')),
        })),
        items_nobody_sells: r.no_price.slice(0, 40).map(i => i.name),
        ...(r.no_price.length > 40 ? { nobody_sells_note: cap(r.no_price, 40) } : {}),
        prices_without_a_code: r.no_code.map(x => ({ supplier: x.supplier_name, count: x.count, for_example: x.items })),
        all_clear: !r.duplicate_codes.length && !r.duplicate_names.length && !r.no_price.length,
      }
    },
  },

  {
    name: 'switch_items',
    class: 'consequential',
    title: 'Switch items off or on',
    description:
      'Switches several items off (they aren\'t offered on orders or order lists; prices and history are ' +
      'kept) or back on, by name or our code (up to 50). The card says which are on open orders (those lines then ' +
      'ask to be taken off) and, switching on, refuses codes another live product of the supplier has. One item: ' +
      'update_inventory_item.',
    input: z.object({
      items: z.array(z.string().min(1).max(200)).min(1).max(50).describe('Names, codes or item_ids'),
      on:    z.boolean().describe('true = switch on, false = switch off'),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireSetup(ctx)
      const items = await loadItems(ctx)
      const { picked } = pickItems(items, input.items)
      const r = await callApi(ctx, 'POST', '/api/inventory/items/bulk', { body: { ids: picked.map(i => i.id), is_active: input.on, dry_run: true } })
      if (input.on && r.code_conflicts?.length) {
        throw new ToolError(r.code_conflicts.map(c => c.item_name + '\'s code ' + c.code + ' at ' + c.supplier_name + ' is ' +
          c.other_item_name + '\'s').join('; ') + '. A product code names one product: change one of the codes, or switch that ' +
          'price off first.', 409)
      }
      const changing = picked.filter(i => i.is_active !== input.on)
      if (!changing.length) throw new ToolError((picked.length === 1 ? picked[0].name + ' is' : 'They are all') + ' switched ' + (input.on ? 'on' : 'off') + ' already.', 422)
      const warnings = (r.on_open_orders || []).map(o => o.item_name + ' is on an open order at ' + o.venues.join(', ') +
        ': that line will ask to be taken off before the order can be placed.')
      return {
        title: (input.on ? 'Switch ' : 'Switch off ') + plural(changing.length, 'item') + (input.on ? ' on?' : '?'),
        lines: [
          ...changing.map(i => i.name),
          ...(picked.length > changing.length ? [plural(picked.length - changing.length, 'item is', 'items are') + ' ' + (input.on ? 'on' : 'off') + ' already'] : []),
        ],
        ...(warnings.length ? { warningTitle: 'On open orders', warnings } : {}),
        pin: { items: picked.map(i => i.id) },
        confirmLabel: input.on ? 'Switch on' : 'Switch off',
      }
    },
    async run(ctx, input) {
      await requireSetup(ctx)
      const items = await loadItems(ctx)
      const { picked } = pickItems(items, input.items)
      return audited(ctx, 'switch_items', input, async () => {
        const r = await callApi(ctx, 'POST', '/api/inventory/items/bulk', { body: { ids: picked.map(i => i.id), is_active: input.on } })
        return {
          items: picked.filter(i => i.is_active !== input.on).map(i => i.name), switched: r.updated, on: input.on,
          message: 'Switched ' + plural(r.updated, 'item') + ' ' + (input.on ? 'on' : 'off') + '.',
        }
      })
    },
  },

  {
    name: 'update_prices_by_code',
    class: 'consequential',
    title: 'Update a supplier\'s prices',
    description:
      'Updates one supplier\'s prices from their new price list, matched to their prices here by product code, or ' +
      'for a line with no code by product, the product\'s whole name as the list has it (pack tells two with one name ' +
      'apart): rows of code or product, and price per pack ex VAT (up to 200, read from a PDF, photo or email), or ' +
      'attached_file: a CSV or text file attached in this chat with Code (or Item) and Price columns. Only prices ' +
      'change (packs, codes and venues\' own prices stay). The card shows every change first, with changes ' +
      'of 20% or more marked, codes not found and rows left out.',
    input: z.object({
      supplier:      z.string().min(1).max(200),
      rows:          z.array(z.object({
        code: z.string().min(1).max(100).optional(), price: z.number().min(0).max(10000000),
        product: z.string().min(1).max(200).optional().describe('The product\'s name on the list, only when it has no code'),
        pack: z.string().max(100).optional().describe('Its pack, when two products have one name'),
        barcode: z.string().max(20).optional().describe('The product\'s barcode (GTIN), when the list has one'),
      })).max(200).optional(),
      attached_file: z.string().max(200).optional().describe('File name of a CSV attached in this chat'),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireSetup(ctx)
      const [sups, cur] = await Promise.all([loadSuppliers(ctx), tenantCurrency(ctx)])
      const sup = pickSupplier(sups, input.supplier)
      const { body, source } = await priceUpdateBody(ctx, input, sup.id)
      const r = await callApi(ctx, 'POST', '/api/inventory/price-update', { body: { ...body, dry_run: true } })
      if (!r.changes.length && !r.barcodes?.length) {
        const why = [
          r.unchanged && plural(r.unchanged, 'price is', 'prices are') + ' the same already',
          r.unknown.length && plural(r.unknown.length, 'code') + ' not found at ' + sup.name,
          r.errors.length && plural(r.errors.length, 'row') + ' unreadable',
        ].filter(Boolean).join(', ')
        throw new ToolError('No price would change' + (why ? ': ' + why : '') + '.', 422)
      }
      const { lines, warnings } = priceUpdateCard(r, source, cur)
      return {
        title: 'Update ' + plural(r.changes.length, 'price') + ' from ' + sup.name + '?',
        lines,
        ...(warnings.length ? { warningTitle: 'Check', warnings } : {}),
        pin: { supplier: sup.id },
        confirmLabel: 'Update prices',
      }
    },
    async run(ctx, input) {
      await requireSetup(ctx)
      const sups = await loadSuppliers(ctx)
      const sup = pickSupplier(sups, input.supplier)
      const { body, source } = await priceUpdateBody(ctx, input, sup.id)
      return audited(ctx, 'update_prices_by_code', { supplier: sup.name, source, rows: input.rows?.length ?? null }, async () => {
        const r = await callApi(ctx, 'POST', '/api/inventory/price-update', { body })
        return {
          supplier: sup.name, source, updated: r.changes.length, unchanged: r.unchanged,
          ...(r.unknown.length ? { not_found: r.unknown.map(u => u.code) } : {}),
          ...(r.errors.length ? { left_out: r.errors.slice(0, 20) } : {}),
          message: 'Updated ' + plural(r.changes.length, 'price') + ' from ' + sup.name + '.',
        }
      })
    },
  },

  // ── Ordering ──
  {
    name: 'update_order',
    class: 'consequential',
    title: 'Change the draft order',
    // Purchasing Use fills in a draft; a request waiting for approval needs Order approval (the route's check).
    needs: 'use',
    modules: ['purchasing', 'purchasing_approve'],
    description:
      'Sets quantities on a venue\'s draft order for a list without sending anything: lines (packs; 0 takes a line ' +
      'off; an item not on the list is added; supplier switches where it comes from), fill_to_par (every empty line ' +
      'with a par gets its par: at a venue ordering up to par, the par less what is on hand and already on order, for someone with Stock view; the par as order_form shows it), clear_all. With order_id it changes that order, e.g. an approver changing a request ' +
      'waiting for approval. Then place_order, or request_order without Order approval.',
    input: z.object({
      ...OrderTarget,
      lines:       z.array(OrderLine).max(300).optional(),
      fill_to_par: z.boolean().optional(),
      clear_all:   z.boolean().optional(),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireDraftOrApprove(ctx)
      const p = await planOrder(ctx, input)
      assertCanEdit(p.order)
      if (!p.changes.length) throw new ToolError('Nothing to change: the order already has those quantities.', 422)
      const prices = p.order.show_prices
      const changed = new Set(p.changes.map(c => c.item_id))
      const subtotal = prices ? orderTotals(p.lines.filter(e => e.quote).map(e => ({ price: e.quote.price, qty: e.qty, vat_rate: e.quote.vat_rate }))).subtotal : null
      return {
        title: p.order.status === 'requested' ? 'Change the order waiting for approval?' : 'Update the draft order?',
        lines: [
          p.venue.name + ', ' + (p.order.list_name || 'items on no list') + (p.order.status === 'requested'
            ? ' (asked for by ' + (p.order.requested_by || 'someone') + ', not sent to suppliers)' : ' (not sent to suppliers)'),
          ...p.all.filter(e => changed.has(e.item.item_id)).map(e => changeLine(e, prices, p.venue.currency)),
          plural(p.lines.length, 'item') + (prices ? ', ' + money(subtotal, p.venue.currency) + ' ex VAT' : ''),
        ],
        ...(lineWarnings(p).length ? { warningTitle: 'Can\'t be ordered yet', warnings: lineWarnings(p) } : {}),
        confirmLabel: p.order.status === 'requested' ? 'Save changes' : 'Save draft',
      }
    },
    async run(ctx, input) {
      await requireDraftOrApprove(ctx)
      const p = await planOrder(ctx, input)
      assertCanEdit(p.order)
      return audited(ctx, 'update_order', input, async () => {
        if (p.changes.length) await callApi(ctx, 'PUT', '/api/purchasing/orders/' + p.order.id + '/lines', { body: { lines: p.changes } })
        return {
          order_id: p.order.id, venue: p.venue.name, list: p.order.list_name ?? 'no list', lines_with_quantity: p.lines.length,
          message: 'Saved. Nothing has gone to suppliers yet.',
        }
      })
    },
  },

  {
    name: 'import_supplier_basket',
    class: 'consequential',
    title: 'Bring a supplier\'s basket into an order',
    needs: 'use',
    modules: ['purchasing', 'purchasing_approve'],
    description:
      'Changes an order to match a supplier\'s basket (what is in their website\'s basket, or their quick order): ' +
      'rows of the supplier\'s product code, or the product\'s name when none is printed, and quantity in their packs (up to 300, read from a message, PDF, photo ' +
      'or email), or attached_file: a CSV or text file attached in this chat (Code and Qty columns, or code:qty ' +
      'lines). Each code is matched to that supplier\'s price here; a name only to the one product called exactly that, and the ' +
      'card says so. Where it isn\'t clear which one is meant the card says what it may be: ask the person, then send the row with that code. Lines are added or set to the basket\'s ' +
      'quantities (moved onto this supplier\'s price when they were on another), and that supplier\'s lines the ' +
      'basket doesn\'t have are taken off unless keep_missing. Codes not found here are listed and left out (add ' +
      'them with add_supplier_price first). Nothing goes to the supplier.',
    input: z.object({
      ...OrderTarget,
      supplier:      z.string().min(1).max(200),
      rows:          z.array(z.object({
        code:     z.string().max(100).optional().describe('The supplier\'s product code, as printed'),
        name:     z.string().max(300).optional().describe('The product\'s name, as printed; needed when there is no code'),
        pack:     z.string().max(100).optional().describe('The pack printed beside it, e.g. "6 x 2 kg"'),
        quantity: Qty,
      })).max(300).optional(),
      attached_file: z.string().max(200).optional().describe('File name of a CSV or text file attached in this chat'),
      keep_missing:  z.boolean().optional().describe('Keep this supplier\'s lines that aren\'t in the basket'),
      seen:          z.string().max(64).optional().describe('Set by the card: leave out'),
    }),
    confirm: true,
    async describe(ctx, input) {
      const t = await basketTarget(ctx, input)
      const r = await callApi(ctx, 'POST', '/api/purchasing/orders/' + t.order.id + '/reconcile', { body: { ...t.body, dry_run: true } })
      const n = r.added.length + r.changed.length + r.removed.length
      if (!n) {
        const why = [
          r.unchanged && plural(r.unchanged, 'line is', 'lines are') + ' the same already',
          r.unknown.length && plural(r.unknown.length, 'code') + ' not found at ' + r.supplier.name,
          r.errors.length && plural(r.errors.length, 'row') + ' unreadable',
        ].filter(Boolean).join(', ')
        throw new ToolError('Nothing on the order would change' + (why ? ': ' + why : '') + '.', 422)
      }
      return {
        title: 'Bring ' + r.supplier.name + '\'s basket into the order?',
        lines: [
          t.venue.name + ', ' + (t.order.list_name || 'items on no list') + ', from ' + t.source + ' (' + plural(r.rows, 'row') + ')',
          ...basketLines(r),
          ...(r.unchanged ? [plural(r.unchanged, 'item') + ' already as in the basket'] : []),
          'Nothing goes to ' + r.supplier.name + ' until the order is placed.',
        ],
        ...(basketWarnings(r).length ? { warningTitle: 'Check', warnings: basketWarnings(r) } : {}),
        pin: { order_id: t.order.id, supplier: t.sup.id, seen: r.stamp },
        confirmLabel: 'Change the order',
      }
    },
    async run(ctx, input) {
      const t = await basketTarget(ctx, input)
      return audited(ctx, 'import_supplier_basket', { supplier: t.sup.name, source: t.source, rows: input.rows?.length ?? null, keep_missing: !!input.keep_missing }, async () => {
        const r = await callApi(ctx, 'POST', '/api/purchasing/orders/' + t.order.id + '/reconcile', { body: { ...t.body, ...(input.seen ? { stamp: input.seen } : {}) } })
        return {
          order_id: t.order.id, venue: t.venue.name, supplier: r.supplier.name, source: t.source,
          added: r.added.length, changed: r.changed.length, taken_off: r.removed.length, unchanged: r.unchanged,
          ...(r.unknown.length ? { not_found: r.unknown.map(u => ({ asked: unknownName(u), quantity: u.qty, ...(u.near?.length ? { may_be: u.near.map(n => [n.code, n.item_name, n.pack].filter(Boolean).join(', ')) } : {}) })) } : {}),
          ...(r.errors.length ? { left_out: r.errors.slice(0, 20) } : {}),
          message: 'The order now matches the basket. Nothing has gone to the supplier yet.',
        }
      })
    },
  },

  {
    name: 'set_out_of_stock',
    class: 'reversible',
    title: 'Mark a supplier price out of stock',
    needs: 'use',
    modules: MARK_STOCK,
    description:
      'Records what a supplier said about one of their prices: out of stock until a date (until: the first day it ' +
      'can be delivered again), or back_in_stock: true. Orders and purchase orders for a day before the date say so ' +
      'at every venue, and Pepper\'s order cards warn; nothing moves to another supplier by itself. Name the item (or ' +
      'the supplier\'s product code), and the supplier or pack when the item has several prices. For anyone who ' +
      'orders, approves orders or keeps the catalogue.',
    input: z.object({
      item:          z.string().min(1).max(200).describe('The item, our code, or the supplier\'s product code'),
      supplier:      z.string().max(200).optional().describe('Whose price, when the item has prices from several suppliers'),
      pack:          z.string().max(200).optional().describe('Which of the supplier\'s prices (product name, code or pack), when they have several'),
      until:         DateStr.optional().describe('The first day it can be delivered again'),
      back_in_stock: z.boolean().optional().describe('It is in stock again: clears the date'),
      note:          z.string().max(500).optional().describe('What the supplier said. Left out when only the date moves: the note there is stays'),
      quote_id:      Id.optional().describe('Filled in by the confirm card: leave it out'),
    }),
    confirm: true,
    // Undo: the out-of-stock date and note as they were, through the same route.
    async inverse(ctx, undo) {
      await requireMarkStock(ctx)
      const r = await callApi(ctx, 'PUT', '/api/purchasing/quotes/' + undo.quote_id + '/stock', {
        body: undo.until ? { until: String(undo.until).slice(0, 10), note: undo.note ?? null } : { until: null },
      })
      return { message: r.out_of_stock_until ? 'Out of stock until ' + longDate(r.out_of_stock_until) + ' again.' : 'In stock again.' }
    },
    async describe(ctx, input) {
      const p = await stockPlan(ctx, input)
      const lines = [p.name]
      if (input.back_in_stock) {
        lines.push('Was out of stock until ' + longDate(p.until) + (p.quote.out_of_stock_note ? ': ' + p.quote.out_of_stock_note : ''))
        lines.push('Orders show it as in stock again at every venue.')
        return { title: 'Mark it back in stock?', lines, pin: { quote_id: p.quote.id }, confirmLabel: 'Back in stock' }
      }
      lines.push('Out of stock until ' + longDate(input.until) + ' (the first day it can be delivered again)')
      const note = stockNote(p, input)
      if (note) lines.push('What they said: ' + note)
      lines.push('Orders for a day before it say so at every venue. Nothing moves to another supplier by itself.')
      const warnings = p.until ? ['It was already marked out of stock until ' + longDate(p.until) + ': this replaces it.'] : []
      return {
        title: 'Mark it out of stock?', lines, ...(warnings.length ? { warningTitle: 'Check', warnings } : {}),
        pin: { quote_id: p.quote.id }, confirmLabel: 'Mark out of stock',
      }
    },
    async run(ctx, input) {
      const p = await stockPlan(ctx, input)
      return audited(ctx, 'set_out_of_stock', input, async () => {
        const r = await callApi(ctx, 'PUT', '/api/purchasing/quotes/' + p.quote.id + '/stock', {
          body: input.back_in_stock ? { until: null } : { until: input.until, note: stockNote(p, input) },
        })
        return {
          // Undo (step 4d): the price's stock as it was.
          _undo: { quote_id: p.quote.id, until: p.until ?? null, note: p.quote.out_of_stock_note ?? null },
          item: p.item.name, supplier: p.quote.supplier_name, pack: quoteLabel(p.quote),
          ...(r.out_of_stock_until ? { out_of_stock_until: longDate(r.out_of_stock_until) } : { back_in_stock: true }),
          message: r.out_of_stock_until
            ? 'Marked out of stock until ' + longDate(r.out_of_stock_until) + '. Orders for a day before it say so.'
            : 'Marked back in stock.',
        }
      })
    },
  },

  {
    name: 'place_order',
    class: 'consequential',
    title: 'Place an order',
    description:
      'Places a venue\'s draft order for a list, or with order_id an order waiting for approval (after applying any ' +
      'lines / fill_to_par, as update_order): it is split into one purchase order per supplier, each for the day a ' +
      'request asked for, else that supplier\'s next delivery day, unless deliveries gives a date. Suppliers that ' +
      'take email are emailed straight away; the rest wait in To send. Quantities are rounded up to each supplier\'s ' +
      'minimum and steps. A supplier\'s note defaults to the venue\'s driver instructions for them. When the venue ' +
      'already has an open purchase order from a supplier for that day, ask the person whether to add to it or place ' +
      'a separate order (deliveries[].existing_order). Needs Order approval: without it, use request_order.',
    input: z.object({
      ...OrderTarget,
      lines:       z.array(OrderLine).max(300).optional(),
      fill_to_par: z.boolean().optional(),
      deliveries:  z.array(z.object({
        supplier: z.string().min(1).max(200),
        date:     DateStr.optional().describe('Delivery date for this supplier\'s order'),
        notes:    z.string().max(2000).optional().describe('Note printed on this supplier\'s order'),
        agreed_with_supplier: z.boolean().optional().describe('The supplier agreed to this day although they don\'t ' +
          'deliver on it or its order cutoff has passed. Only when the person says so.'),
        existing_order: z.enum(['add_to_it', 'separate']).optional().describe('When the venue already has an open ' +
          'purchase order from this supplier for that day: add these lines to it (only one not sent yet), or place a ' +
          'separate order. Only as the person says.'),
      })).max(30).optional(),
      planned_delivery: z.record(z.string().uuid(), DateStr).optional().describe('Filled in by the confirm card: leave it out'),
      planned_lines: z.array(z.object({ item_id: z.string().uuid(), qty: z.number(), quote_id: z.string().uuid() })).max(2000).optional()
        .describe('Filled in by the confirm card: leave it out'),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requirePlace(ctx)
      const p = await planOrder(ctx, input)
      const groups = placeChecks(p, input)
      // The first delivery day the card shows for each supplier (no date
      // given): if it has moved by Confirm (a cutoff passed), run() refuses.
      const planned = Object.fromEntries(groups.filter(g => !g.override).map(g => [g.id, g.date]))
      const cur = p.venue.currency
      const prices = p.order.show_prices
      const lines = [p.venue.name + ', ' + (p.order.list_name || 'items on no list') +
        (p.order.status === 'requested' ? ', asked for by ' + (p.order.requested_by || 'someone') : '')]
      const warnings = []
      for (const g of groups) {
        lines.push(g.s.name + ': delivery ' + longDate(g.date) + (slotText(g.s) ? ', ' + slotText(g.s) : '') +
          (g.wanted && !g.given ? ' (as asked)' : '') + ', ' +
          (g.open && g.existing === 'add' ? 'added to ' + orderNoIn(g.open.number) + ' (not sent yet)' : sentHow(g.s)) +
          (prices ? ', ' + money(g.totals.subtotal, cur) + ' ex VAT' : ''))
        if (g.open && g.existing === 'separate') lines.push('  A separate order beside ' + openText(g.open))
        for (const e of g.lines) lines.push('  ' + fmtNum(e.fitted) + ' x ' + e.item.name + ' (' + e.quote.pack_label + ')')
        if (g.notes) lines.push('  Note: ' + g.notes)
        for (const e of g.lines) {
          if (e.fitted !== e.qty) warnings.push(e.item.name + ': ' + fmtNum(e.qty) + ' becomes ' + fmtNum(e.fitted) + ' (' + qtyProblem(e.qty, e.quote) + ').')
        }
        if (prices && g.s.min_order && g.totals.subtotal < g.s.min_order) {
          warnings.push(g.s.name + '\'s minimum order is ' + money(g.s.min_order, cur) + '; this is ' + money(g.totals.subtotal, cur) + '.')
        }
        const agreedNote = dayCheck(g.s, g.date, g.now, g.agreed)
        const holiday = agreedNote ? null : bankHolidayNote(g.s, g.date, g.s.name)
        if (agreedNote || holiday) warnings.push(agreedNote || holiday + '.')
        if (!g.override && g.s.cutoff_time && g.s.minutes_to_cutoff != null && g.s.minutes_to_cutoff <= 0) {
          warnings.push('Today\'s ' + hhmm(g.s.cutoff_time) + ' cut-off for ' + g.s.name + ' has passed, so its first delivery is ' + longDate(g.date) + '.')
        }
        if (g.s.send_method === 'email' && !g.s.email) warnings.push(g.s.name + ' has no order email address: its order waits in To send.')
        warnings.push(...stockWarnings(g))
      }
      return {
        title: 'Place this order?',
        lines,
        ...(warnings.length ? { warningTitle: 'Check', warnings } : {}),
        confirmLabel: 'Order',
        // The order too: placed by somebody else meanwhile, it is refused, never filled in and ordered once more.
        pin: { order_id: p.order.id, planned_lines: linesOf(groups), ...(Object.keys(planned).length ? { planned_delivery: planned } : {}) },
      }
    },
    async run(ctx, input) {
      await requirePlace(ctx)
      const p = await planOrder(ctx, input)
      const groups = placeChecks(p, input)
      for (const g of groups) dayCheck(g.s, g.date, g.now, g.agreed)
      for (const g of groups) {
        const was = input.planned_delivery?.[g.id]
        if (!g.override && was && was !== g.date) {
          throw new ToolError('The order cut-off for ' + g.s.name + ' passed after the card was shown, so its first delivery is now ' +
            longDate(g.date) + ', not ' + longDate(was) + '. Ask again to place it for the new day.', 409)
        }
      }
      // What the card showed is what is ordered: somebody may have changed the draft since.
      if (!asShown(input.planned_lines, linesOf(groups))) {
        throw new ToolError('The order changed after the card was shown, so nothing was ordered. Ask again to see what is on it now.', 409)
      }
      return audited(ctx, 'place_order', input, async () => {
        if (p.changes.length) await callApi(ctx, 'PUT', '/api/purchasing/orders/' + p.order.id + '/lines', { body: { lines: p.changes } })
        const suppliers = {}
        for (const g of groups) {
          const agreed = !!(g.problem && g.agreed)
          suppliers[g.id] = {
            ...(g.override ? { delivery_date: g.date } : {}), notes: g.notes ?? null,
            ...(agreed ? { agreed } : {}), ...(g.existing ? { existing: g.existing } : {}),
          }
        }
        const res = await callApi(ctx, 'POST', '/api/purchasing/orders/' + p.order.id + '/submit', { body: { suppliers, ...(input.planned_lines ? { lines: input.planned_lines } : {}) } })
        const addedTo = new Set(res.added_to || [])
        const byId = new Map(res.results.map(r => [r.id, r]))
        return {
          order_id: res.order_id,
          purchase_orders: res.purchase_orders.map(po => {
            const r = byId.get(po.id) || {}
            return {
              po: orderNo(po.number), po_id: po.id, supplier: po.supplier_name, delivery: longDate(po.delivery_date),
              ...(addedTo.has(po.id) ? { added_to_it: true } : {}),
              ...(po.total !== undefined ? { total: money(po.total, p.venue.currency) } : {}),
              sent: r.queued ? 'being emailed now' : r.error ? 'not sent: ' + r.error : 'waiting in To send (' + po.send_method + ')',
            }
          }),
          message: 'Order placed.',
        }
      })
    },
  },

  {
    name: 'request_order',
    class: 'consequential',
    title: 'Send an order for approval',
    // Purchasing Use or more (29 Nov 2026): the supervisor's way to order.
    needs: 'use',
    modules: ['purchasing'],
    description:
      'Sends a venue\'s draft order for a list for approval (after applying any lines / fill_to_par, as ' +
      'update_order), for people without Order approval: a manager checks it, can change or split it, then ' +
      'places it or sends it back. deliveries gives the day wanted from each supplier (left out: their next delivery ' +
      'day when it is placed); note is for the manager. Nothing reaches suppliers.',
    input: z.object({
      ...OrderTarget,
      lines:       z.array(OrderLine).max(300).optional(),
      fill_to_par: z.boolean().optional(),
      deliveries:  z.array(z.object({
        supplier: z.string().min(1).max(200),
        date:     DateStr.optional().describe('Day wanted from this supplier'),
        notes:    z.string().max(2000).optional().describe('Note printed on this supplier\'s order'),
      })).max(30).optional(),
      note:        z.string().max(2000).optional().describe('For the manager approving it'),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireDraft(ctx)
      const p = await planOrder(ctx, input)
      if (p.order.status !== 'draft') throw new ToolError('That order is already waiting for approval.', 409)
      const groups = placeChecks(p, input)
      const cur = p.venue.currency
      const prices = p.order.show_prices
      const lines = [p.venue.name + ', ' + (p.order.list_name || 'items on no list') + ' (nothing goes to suppliers until it is approved)']
      const warnings = []
      for (const g of groups) {
        lines.push(g.s.name + ': ' + (g.given ? 'wanted ' + longDate(g.date) : 'next delivery day when placed (' + longDate(g.date) + ' today)') +
          (prices ? ', ' + money(g.totals.subtotal, cur) + ' ex VAT' : ''))
        for (const e of g.lines) lines.push('  ' + fmtNum(e.qty) + ' x ' + e.item.name + ' (' + e.quote.pack_label + ')')
        if (g.notes) lines.push('  Note: ' + g.notes)
        if (g.problem) warnings.push(g.problem.message + ': the manager agrees it with ' + g.s.name + ' or picks another day when placing it.')
        warnings.push(...stockWarnings(g))
      }
      if (input.note) lines.push('For the manager: ' + input.note)
      return { title: 'Send this order for approval?', lines, ...(warnings.length ? { warningTitle: 'Check', warnings } : {}), confirmLabel: 'Send for approval' }
    },
    async run(ctx, input) {
      await requireDraft(ctx)
      const p = await planOrder(ctx, input)
      if (p.order.status !== 'draft') throw new ToolError('That order is already waiting for approval.', 409)
      const groups = placeChecks(p, input)
      return audited(ctx, 'request_order', input, async () => {
        if (p.changes.length) await callApi(ctx, 'PUT', '/api/purchasing/orders/' + p.order.id + '/lines', { body: { lines: p.changes } })
        const suppliers = {}
        for (const g of groups) {
          if (g.given || g.notes) suppliers[g.id] = { ...(g.given ? { delivery_date: g.date } : {}), ...(g.notes ? { notes: g.notes } : {}) }
        }
        const res = await callApi(ctx, 'POST', '/api/purchasing/orders/' + p.order.id + '/request', {
          body: { suppliers, ...(input.note !== undefined ? { note: input.note } : {}) },
        })
        return { order_id: res.id, venue: p.venue.name, status: 'waiting for approval', message: 'Sent for approval. A manager places it, or sends it back.' }
      })
    },
  },

  {
    name: 'order_requests',
    title: 'Orders waiting for approval',
    activity: 'Looked at orders waiting for approval',
    description:
      'Supplier orders waiting for approval (asked by whom and when, the days wanted, every line with what was asked ' +
      'for), and drafts sent back with the reason. Says whether you can approve: then place_order, update_order, ' +
      'split_order or send_back_order with the order_id.',
    input: z.object({ venue_id: Id.optional() }),
    readOnly: true,
    async run(ctx, input) {
      const access = await requireRead(ctx)
      const vq = input.venue_id ? '&venue_id=' + (await venueOf(ctx, input.venue_id)).id : ''
      const [waiting, drafts] = await Promise.all([
        callApi(ctx, 'GET', '/api/purchasing/orders?status=requested' + vq),
        callApi(ctx, 'GET', '/api/purchasing/orders?status=draft' + vq),
      ])
      const full = await Promise.all(waiting.slice(0, 15).map(o => callApi(ctx, 'GET', '/api/purchasing/orders/' + o.id)))
      return {
        you_can_approve: access.canApprove,
        waiting_for_approval: full.map(o => ({
          order_id: o.id,
          venue: o.venue_name,
          list: o.list_name ?? 'no list',
          asked_by: o.requested_by ?? 'unknown',
          asked_on: o.requested_at,
          ...requestView(o),
          ...(o.notes ? { note: o.notes } : {}),
          lines: o.items.filter(i => i.qty > 0 || (i.requested_qty ?? 0) > 0).map(i => ({
            item: i.name,
            quantity: i.qty,
            ...(i.requested_qty != null && i.requested_qty !== i.qty ? { asked_for: i.requested_qty } : {}),
            ...(i.quote ? { supplier: i.quote.supplier_name, pack: i.quote.pack_label } : {}),
          })),
        })),
        ...(waiting.length > full.length ? { more_waiting: waiting.length - full.length } : {}),
        sent_back: drafts.filter(d => d.return_note).map(d => ({
          order_id: d.id, venue: d.venue_name, list: d.list_name ?? 'no list',
          by: d.returned_by ?? 'an approver', reason: d.return_note,
        })),
      }
    },
  },

  {
    name: 'send_back_order',
    class: 'consequential',
    title: 'Send an order back',
    description:
      'Sends an order waiting for approval back to be changed (needs Order approval): it becomes a draft again ' +
      'with the note saying why. Nothing reaches suppliers.',
    input: z.object({
      order_id: Id.describe('From order_requests'),
      note:     z.string().min(1).max(2000).describe('Why it is going back'),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireApprove(ctx)
      const o = await requestOrder(ctx, input.order_id)
      return {
        title: 'Send this order back?',
        lines: [
          o.venue_name + ', ' + (o.list_name || 'items on no list') + ', asked for by ' + (o.requested_by || 'someone'),
          plural(o.items.filter(i => i.qty > 0).length, 'item'),
          'Reason: ' + input.note,
        ],
        confirmLabel: 'Send back',
      }
    },
    async run(ctx, input) {
      await requireApprove(ctx)
      const o = await requestOrder(ctx, input.order_id)
      return audited(ctx, 'send_back_order', input, async () => {
        await callApi(ctx, 'POST', '/api/purchasing/orders/' + o.id + '/return', { body: { note: input.note } })
        return { order_id: o.id, message: 'Sent back to ' + (o.requested_by || 'the person who asked') + '.' }
      })
    },
  },

  {
    name: 'split_order',
    class: 'consequential',
    title: 'Split an order for another day',
    description:
      'Splits an order into two for different days (needs Order approval): po for a placed purchase order, or ' +
      'order_id for an order waiting for approval. lines are the items and quantities (packs) that move to the second ' +
      'order; delivery_date its day (for a request with several suppliers, deliveries gives one per supplier). The ' +
      'second purchase order keeps the prices and goes to the same supplier; one already with the supplier goes back ' +
      'to To send as amended, and both are emailed when the supplier takes email. A split request is a second request, ' +
      'placed on its own.',
    input: z.object({
      po:            z.string().max(60).optional().describe('The order\'s number, e.g. order 12'),
      order_id:      Id.optional().describe('An order waiting for approval'),
      lines:         z.array(z.object({ item: z.string().min(1).max(200), quantity: z.number().positive().max(100000) })).min(1).max(300),
      delivery_date: DateStr.optional().describe('Day for the second order'),
      deliveries:    z.array(z.object({
        supplier: z.string().min(1).max(200),
        date:     DateStr,
        agreed_with_supplier: z.boolean().optional(),
      })).max(30).optional(),
      agreed_with_supplier: z.boolean().optional().describe('The supplier agreed to the second order\'s day although they ' +
        'don\'t deliver on it or its order cutoff has passed. Only when the person says so.'),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireApprove(ctx)
      const p = await splitPlan(ctx, input)
      return { ...p.card, confirmLabel: 'Split' }
    },
    async run(ctx, input) {
      await requireApprove(ctx)
      const p = await splitPlan(ctx, input)
      return audited(ctx, 'split_order', input, async () => {
        if (p.kind === 'po') {
          const res = await callApi(ctx, 'POST', '/api/purchasing/pos/' + p.d.id + '/split', {
            body: { lines: p.moves.map(m => ({ id: m.line.id, qty: m.qty })), delivery_date: p.date, ...(p.agreed ? { agreed: true } : {}) },
          })
          return {
            po: orderNo(res.po.number),
            new_po: orderNo(res.new_po.number),
            new_po_delivery: longDate(res.new_po.delivery_date),
            ...(res.was_sent ? {
              sending: res.results.map(r => orderNo((r.id === res.new_po.id ? res.new_po : res.po).number) + ': ' +
                (r.queued ? 'being emailed now' : r.error ? 'not emailed (' + r.error + ')' : 'waiting in To send')),
            } : {}),
            message: 'Split.' + (res.was_sent ? ' The supplier needs both copies: check they went.' : ' Both wait in To send.'),
          }
        }
        const res = await callApi(ctx, 'POST', '/api/purchasing/orders/' + p.order.id + '/split', {
          body: {
            lines: p.moves.map(m => ({ item_id: m.item.item_id, qty: m.qty })),
            suppliers: Object.fromEntries(Object.entries(p.dates).map(([sid, d]) => [sid, { delivery_date: d, ...(p.agreed[sid] ? { agreed: true } : {}) }])),
          },
        })
        return { order_id: p.order.id, new_order_id: res.new_order_id, message: 'Split. Both orders wait for approval; place each with place_order.' }
      })
    },
  },

  {
    name: 'send_purchase_order',
    class: 'consequential',
    title: 'Send an order to a supplier',
    description:
      'how: email sends the purchase order to the supplier now (again, if it was already sent); printed, pdf, excel, ' +
      'phone, website (put in on the supplier\'s own website or app) or other marks it as already sent that way (it must ' +
      'be waiting in To send). supplier_ref is the ' +
      'supplier\'s own order reference from their confirmation (needed when marking sent for suppliers set to need ' +
      'it). sent_on / sent_time: when it went, if earlier than now (the last 14 days, venue time).',
    input: z.object({
      po:           z.string().min(1).max(60).describe('Number, e.g. order 12'),
      how:          z.enum(['email', 'printed', 'pdf', 'excel', 'phone', 'website', 'other']),
      supplier_ref: z.string().trim().min(1).max(100).optional().describe('The supplier\'s order reference, e.g. S043172591'),
      sent_on:      DateStr.optional().describe('The day it went, when not today'),
      sent_time:    TimeStr.optional().describe('The time it went'),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireOrderOrApprove(ctx)
      const d = await sendCheck(ctx, input)
      const cur = await poCurrency(ctx, d)
      const when = await sentWhen(ctx, d, input)
      return {
        title: input.how === 'email' ? 'Email ' + orderNoIn(d.number) + ' to ' + d.supplier_name + '?' : 'Mark ' + orderNoIn(d.number) + ' as sent?',
        lines: [
          poTitle(d) + ', delivery ' + longDate(d.delivery_date),
          plural(d.lines.length, 'item') + (d.total !== undefined ? ', ' + money(d.total, cur) : ''),
          input.how === 'email'
            ? 'To ' + d.supplier_email + (d.cc_emails ? ', copy to ' + d.cc_emails : '') +
              (d.email_attachment === 'pdf' ? ', PDF attached' : d.email_attachment === 'excel' ? ', Excel file attached' : '')
            : 'Sent ' + ({ printed: 'as a printout', pdf: 'as a PDF', excel: 'as an Excel file', phone: 'by phone', website: 'on their website or app', other: 'another way' })[input.how] +
              (when ? ', ' + when.text : ''),
          ...(input.supplier_ref ? [d.supplier_name + '\'s reference: ' + input.supplier_ref] : []),
        ],
        ...(d.status === 'sent' ? { warningTitle: 'Already sent', warnings: ['It went ' + (d.sent_via || '') + ' already: the supplier gets it again.'] } : {}),
        confirmLabel: input.how === 'email' ? 'Send email' : 'Mark as sent',
      }
    },
    async run(ctx, input) {
      await requireOrderOrApprove(ctx)
      const d = await sendCheck(ctx, input)
      const when = await sentWhen(ctx, d, input)
      return audited(ctx, 'send_purchase_order', input, async () => {
        let res
        if (input.how === 'email') {
          res = await callApi(ctx, 'POST', '/api/purchasing/pos/' + d.id + '/send')
          if (input.supplier_ref) res = await callApi(ctx, 'PATCH', '/api/purchasing/pos/' + d.id, { body: { supplier_ref: input.supplier_ref } })
        } else {
          res = await callApi(ctx, 'POST', '/api/purchasing/pos/' + d.id + '/mark-sent', { body: {
            via: input.how === 'printed' ? 'print' : input.how,
            ...(input.supplier_ref ? { supplier_ref: input.supplier_ref } : {}),
            ...(when ? { sent_at: when.iso } : {}),
          } })
        }
        return {
          po: orderNo(res.number), status: PO_STATUSES[res.status],
          ...(res.supplier_ref ? { supplier_ref: res.supplier_ref } : {}),
          message: input.how === 'email' ? 'On its way by email to ' + d.supplier_email + '. The order says when it has gone, or if it could not be sent.' : 'Marked as sent.',
        }
      })
    },
  },

  {
    name: 'change_purchase_order',
    class: 'consequential',
    title: 'Change an order to a supplier',
    description:
      'Changes a purchase order: delivery_date and notes (until it is received), and while it is waiting in To send ' +
      'the quantities (lines; 0 takes a line off) or more products from the same supplier (add; quantities need ' +
      'Order approval). supplier_ref sets or corrects the supplier\'s own order reference (any time but once ' +
      'cancelled; null clears it). To send part of it on another day, use split_order.',
    input: z.object({
      po:            z.string().min(1).max(60),
      supplier_ref:  z.string().trim().max(100).nullable().optional(),
      delivery_date: DateStr.optional(),
      agreed_with_supplier: z.boolean().optional().describe('The supplier agreed to the new delivery day although they ' +
        'don\'t deliver on it or its order cutoff has passed. Only when the person says so.'),
      notes:         z.string().max(2000).nullable().optional(),
      lines:         z.array(z.object({ item: z.string().min(1).max(200), quantity: Qty })).max(300).optional(),
      add:           z.array(z.object({
        item:     z.string().min(1).max(200),
        quantity: z.number().positive().max(100000),
        pack:     z.string().max(100).optional(),
      })).max(100).optional(),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireOrderOrApprove(ctx)
      if (input.lines?.length || input.add?.length) await requireApprove(ctx)
      const p = await poChangePlan(ctx, input)
      return {
        title: 'Change ' + orderNoIn(p.d.number) + '?',
        lines: [poTitle(p.d), ...p.lines],
        ...(p.warnings.length ? { warningTitle: 'Check', warnings: p.warnings } : {}),
        confirmLabel: 'Save order',
      }
    },
    async run(ctx, input) {
      await requireOrderOrApprove(ctx)
      if (input.lines?.length || input.add?.length) await requireApprove(ctx)
      const p = await poChangePlan(ctx, input)
      return audited(ctx, 'change_purchase_order', input, async () => {
        if (Object.keys(p.body).length) await callApi(ctx, 'PATCH', '/api/purchasing/pos/' + p.d.id, { body: p.body })
        if (p.lineChanges.length || p.adds.length) {
          await callApi(ctx, 'PUT', '/api/purchasing/pos/' + p.d.id + '/lines', { body: { lines: p.lineChanges, add: p.adds } })
        }
        // Only a change to what was ordered needs the supplier told.
        const tell = p.d.status === 'sent' && (Object.keys(p.body).some(k => k !== 'supplier_ref') || p.lineChanges.length || p.adds.length)
        return { po: orderNo(p.d.number), message: 'Saved.' + (tell ? ' Let the supplier know.' : '') }
      })
    },
  },

  {
    name: 'cancel_purchase_order',
    class: 'destructive',
    title: 'Cancel an order to a supplier',
    description: 'Cancels a purchase order that hasn\'t been received (needs Order approval). If it was already sent, the supplier must be told.',
    input: z.object({ po: z.string().min(1).max(60) }),
    confirm: true,
    destructive: true,
    async describe(ctx, input) {
      await requireApprove(ctx)
      const d = await findPo(ctx, input.po)
      if (!['to_send', 'sent'].includes(d.status)) throw new ToolError(itsName(d) + ' is ' + PO_STATUSES[d.status].toLowerCase() + ', so it can\'t be cancelled.', 409)
      const cur = await poCurrency(ctx, d)
      return {
        title: 'Cancel ' + orderNoIn(d.number) + '?',
        lines: [poTitle(d) + ', delivery ' + longDate(d.delivery_date), plural(d.lines.length, 'item') + (d.total !== undefined ? ', ' + money(d.total, cur) : '')],
        ...(d.status === 'sent' ? {
          warningTitle: 'Already sent',
          warnings: [d.supplier_name + ' already has this order. Tell them it\'s cancelled' + (d.supplier_phone ? ' (' + d.supplier_phone + ')' : '') + '.'],
        } : {}),
        confirmLabel: 'Cancel order',
      }
    },
    async run(ctx, input) {
      await requireApprove(ctx)
      const d = await findPo(ctx, input.po)
      return audited(ctx, 'cancel_purchase_order', input, async () => {
        await callApi(ctx, 'POST', '/api/purchasing/pos/' + d.id + '/cancel')
        return { po: orderNo(d.number), message: 'Cancelled.' + (d.status === 'sent' ? ' Tell ' + d.supplier_name + '.' : '') }
      })
    },
  },

  {
    name: 'receive_delivery',
    class: 'consequential',
    title: 'Book in a delivery',
    description:
      'Books in a delivery against its purchase order: lines that differ from the order (packs received, and a ' +
      'status: short, damaged, substituted, missing), the checks (packaging, no damage, quality), the probe ' +
      'temperature of chilled and of frozen goods (needed when they arrived; at most 8°C chilled, -15°C frozen) and ' +
      'whether it was accepted. Also saves the delivery check in Food safety. Anything failed needs a corrective ' +
      'action. Booking in again corrects it: send only what changes, and the rest stays as it was booked in (the lines, ' +
      'the checks, the temperatures, whether it was accepted, the corrective action and the notes).',
    input: z.object({
      po:                z.string().min(1).max(60),
      lines:             z.array(z.object({
        item:     z.string().min(1).max(200),
        received: Qty.describe('Packs that arrived'),
        status:   z.enum(['ok', 'short', 'damaged', 'substituted', 'missing']).optional(),
        note:     z.string().max(500).optional(),
      })).max(300).optional().describe('Only lines that differ; the rest arrived as ordered'),
      packaging_ok:      z.boolean().optional().describe('The checks and accepted: true when left out, or as they were when correcting'),
      damage_ok:         z.boolean().optional().describe('true when nothing was damaged'),
      quality_ok:        z.boolean().optional(),
      chilled_temp_c:    z.number().min(-40).max(40).optional(),
      frozen_temp_c:     z.number().min(-40).max(40).optional(),
      accepted:          z.boolean().optional(),
      corrective_action: z.string().max(2000).optional(),
      notes:             z.string().max(2000).optional(),
      date:              DateStr.optional().describe('Defaults to today at the venue; correcting a delivery keeps its own day'),
      opened_on:         z.string().max(80).optional().describe('Filled in by the confirm card: leave it out'),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireOrderOrApprove(ctx)
      const p = await receivePlan(ctx, input)
      const { d, said } = p
      const differ = p.lines.filter(l => l.status !== 'ok' || l.note)
      return {
        title: 'Book in ' + itsNo(d) + '?',
        lines: [
          poTitle(d) + ', ' + longDate(p.date),
          ...differ.map(l => l.line.item_name + ': ' + fmtNum(l.received) + ' of ' + fmtNum(l.line.qty) + ' (' +
            (RECEIVE_STATUSES.find(s => s.key === l.status)?.label ?? l.status) + ')' + (l.note ? ', ' + l.note : '')),
          ...(p.lines.length > differ.length
            ? [(differ.length ? 'Everything else' : 'Everything') + ' as ordered (' + plural(p.lines.length - differ.length, 'item') + ')']
            : []),
          ...(p.chilled != null ? ['Chilled goods: ' + p.chilled.toFixed(1) + '°C' + (deliveryTempOk('chilled', p.chilled) ? '' : ' (over ' + DELIVERY_TEMP_MAX.chilled + '°C)')] : []),
          ...(p.frozen != null ? ['Frozen goods: ' + p.frozen.toFixed(1) + '°C' + (deliveryTempOk('frozen', p.frozen) ? '' : ' (over ' + DELIVERY_TEMP_MAX.frozen + '°C)')] : []),
          p.failed.length ? 'Not OK: ' + p.failed.join(', ') : 'Packaging, damage and quality OK',
          said.accepted ? 'Accepted' : 'Rejected',
          ...(said.corrective_action ? ['Corrective action: ' + said.corrective_action] : []),
          ...(said.notes ? ['Notes: ' + said.notes] : []),
          'Also saved as the delivery check in Food safety',
        ],
        ...(p.warnings.length ? { warningTitle: p.problem ? 'Failed check' : 'Check', warnings: p.warnings } : {}),
        confirmLabel: 'Book in',
        // Booked in, corrected or changed by somebody else before Confirm: the route refuses.
        pin: { opened_on: d.stamp },
      }
    },
    async run(ctx, input) {
      await requireOrderOrApprove(ctx)
      const p = await receivePlan(ctx, input)
      return audited(ctx, 'receive_delivery', input, async () => {
        await callApi(ctx, 'POST', '/api/purchasing/pos/' + p.d.id + '/receive', {
          body: {
            // Without a day the route knows it: the check's own when correcting, else today.
            ...(input.date ? { received_date: input.date } : {}),
            ...(input.opened_on ? { stamp: input.opened_on } : {}),
            notes: p.said.notes,
            lines: p.lines.map(l => ({ id: l.line.id, received_qty: l.received, status: l.status, note: l.note ?? null })),
            check: {
              packaging_ok: p.said.packaging_ok, damage_ok: p.said.damage_ok, quality_ok: p.said.quality_ok,
              chilled_temp_c: p.chilled, frozen_temp_c: p.frozen,
              accepted: p.said.accepted, corrective_action: p.said.corrective_action,
            },
          },
        })
        return {
          po: itsName(p.d),
          short_or_missing: p.lines.filter(l => l.status !== 'ok').map(l => l.line.item_name),
          accepted: p.said.accepted,
          ...(p.failed.length ? { not_ok: p.failed } : {}),
          ...(p.said.corrective_action ? { corrective_action: p.said.corrective_action } : {}),
          message: (p.corrects ? 'Corrected: what wasn\'t said again stays as it was booked in.' : 'Booked in, and the delivery check is saved.') + (p.problem && !p.said.corrective_action
            ? ' It failed a check with no corrective action: ask what was done about it.' : ''),
        }
      })
    },
  },
  {
    // inventory.no-order-more: POST /api/purchasing/venues/:id/deliveries, which checks who may.
    name: 'book_in_without_order',
    class: 'consequential',
    title: 'Book in a delivery without an order',
    description:
      'Books in a delivery that has no purchase order (phoned in, bought at the cash and carry, sent without one): the ' +
      'supplier, each item that arrived with its packs, the checks and the probe temperature of chilled and of frozen ' +
      'goods. Look with purchase_orders first: when there is an order for it, use receive_delivery. An item the supplier ' +
      'has no price for needs its pack (6 x 2 kg); a price is optional and can be added later on the Supplier orders ' +
      'page. The checks come only from the person\'s own words. Also saves the delivery check in Food safety.',
    preconditions: [
      'Supplier orders settings let this person book in a delivery without an order at this venue from this supplier.',
      'The items are on Items and prices.',
    ],
    input: z.object({
      supplier:          z.string().min(1).max(200),
      venue:             VenueText,
      lines:             z.array(z.object({
        item:     z.string().min(1).max(200).describe('The item, or the supplier\'s product code'),
        received: z.number().positive().max(100000).describe('Packs that arrived'),
        pack:     z.string().max(100).optional().describe('Which of the supplier\'s packs, when it has several'),
        came_as:  z.object({ count: z.number().positive().max(100000).optional(), size: z.number().positive().max(1000000), unit: PackUnit }).optional()
          .describe('Only for an item the supplier has no price for: one pack, 6 x 2 kg is count 6, size 2, unit kg'),
        price:    z.number().min(0).max(1000000).optional().describe('What one pack cost, before VAT, when the person says so'),
        damaged:  z.boolean().optional(),
        note:     z.string().max(500).optional(),
      })).min(1).max(100),
      date:              DateStr.optional().describe('The day it came; today when left out, up to 31 days back'),
      supplier_ref:      z.string().max(100).optional().describe('The number on their delivery note or invoice'),
      packaging_ok:      z.boolean().default(true),
      damage_ok:         z.boolean().default(true).describe('true when nothing was damaged'),
      quality_ok:        z.boolean().default(true),
      chilled_temp_c:    z.number().min(-40).max(40).optional(),
      frozen_temp_c:     z.number().min(-40).max(40).optional(),
      accepted:          z.boolean().default(true),
      corrective_action: z.string().max(2000).optional(),
      notes:             z.string().max(2000).optional(),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireOrderOrApprove(ctx)
      const p = await noOrderPlan(ctx, input)
      return {
        title: 'Book in a delivery from ' + p.supplier.name + '?',
        lines: [
          'No order, ' + p.venue.name + ', ' + longDate(p.date) + (input.supplier_ref ? ', their number ' + input.supplier_ref : ''),
          ...p.lines.map(l => l.name + ': ' + fmtNum(l.body.received_qty) + ' x ' + l.pack + (l.body.status === 'damaged' ? ' (damaged)' : '') + (l.body.note ? ', ' + l.body.note : '') +
            (l.price ? ', ' + l.price : '')),
          ...(p.chilled != null ? ['Chilled goods: ' + p.chilled.toFixed(1) + '°C' + (deliveryTempOk('chilled', p.chilled) ? '' : ' (over ' + DELIVERY_TEMP_MAX.chilled + '°C)')] : []),
          ...(p.frozen != null ? ['Frozen goods: ' + p.frozen.toFixed(1) + '°C' + (deliveryTempOk('frozen', p.frozen) ? '' : ' (over ' + DELIVERY_TEMP_MAX.frozen + '°C)')] : []),
          p.failed.length ? 'Not OK: ' + p.failed.join(', ') : 'Packaging, damage and quality OK',
          input.accepted ? 'Accepted' : 'Rejected',
          ...(input.corrective_action ? ['Corrective action: ' + input.corrective_action] : []),
          ...(input.notes ? ['Notes: ' + input.notes] : []),
          'Also saved as the delivery check in Food safety',
        ],
        ...(p.warnings.length ? { warningTitle: p.problem ? 'Failed check' : 'Check', warnings: p.warnings } : {}),
        confirmLabel: 'Book in',
      }
    },
    async run(ctx, input) {
      await requireOrderOrApprove(ctx)
      const p = await noOrderPlan(ctx, input)
      return audited(ctx, 'book_in_without_order', input, async () => {
        const d = await callApi(ctx, 'POST', '/api/purchasing/venues/' + p.venue.id + '/deliveries', { body: {
          supplier_id: p.supplier.id, received_date: p.date, supplier_ref: input.supplier_ref ?? null, notes: input.notes ?? null,
          lines: p.lines.map(l => l.body),
          check: {
            packaging_ok: input.packaging_ok, damage_ok: input.damage_ok, quality_ok: input.quality_ok, chilled_temp_c: p.chilled, frozen_temp_c: p.frozen,
            accepted: input.accepted, corrective_action: input.corrective_action ?? null,
          },
        } })
        const open = p.lines.filter(l => l.unpriced).map(l => l.name)
        return {
          delivery: d.number, page: '/purchasing?po=' + d.id,
          message: 'Booked in, and the delivery check is saved.' + (open.length ? ' No price yet for ' + open.join(', ') + ': someone who sees prices adds it on the Supplier orders page.' : '') +
            (p.problem && !input.corrective_action ? ' It failed a check with no corrective action: ask what was done about it.' : ''),
        }
      })
    },
  },
  {
    // Inventory phase 9b (migration 321): a return to the supplier, through POST /api/purchasing/pos/:id/returns.
    name: 'start_return',
    class: 'consequential',
    title: 'Return goods to a supplier',
    needs: 'use',
    modules: ['purchasing', 'purchasing_approve'],
    description:
      'Returns goods from a delivery that was booked in to its supplier: the order (po, e.g. order 12) or ' +
      'the supplier (their latest delivery booked in at the venue), and each item going back with its packs (all ' +
      'that arrived when left out), the reason (damaged, wrong_item, short_dated, quality, other: other needs a ' +
      'note) and a note. Leave lines out to return what was booked in as damaged (or substituted, as the wrong ' +
      'item). The stock comes off at the venue at once (with_delivery: true when it went back with the delivery ' +
      'itself); the credit expected is the price paid. It doesn\'t send the return: send_return does, and ' +
      'record_credit_note keeps the credit note when it comes.',
    preconditions: [
      'The delivery was booked in, and the items arrived on it (no more go back than arrived, less what other returns took).',
      'Supplier orders (Use) or Order approval.',
    ],
    input: z.object({
      po:            z.string().min(1).max(60).optional().describe('The order\'s number, e.g. order 12'),
      supplier:      z.string().min(1).max(200).optional().describe('Or the supplier: their latest delivery booked in at the venue'),
      venue:         VenueText,
      lines:         z.array(z.object({
        item:   z.string().min(1).max(200).describe('The item, or the supplier\'s product code'),
        packs:  Qty.optional().describe('Packs going back; all that arrived (less what already went back) when left out'),
        reason: z.enum(RETURN_REASON_KEYS),
        note:   z.string().max(500).optional(),
      })).max(100).optional().describe('What goes back; left out: the lines booked in as damaged or substituted'),
      note:          z.string().max(500).optional().describe('A note for the supplier, printed on the return'),
      with_delivery: z.boolean().optional().describe('true when the goods went back with the delivery (the driver took them)'),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireReturnStart(ctx)
      const p = await returnPlan(ctx, input)
      return {
        title: 'Return to ' + p.d.supplier_name + '?',
        lines: [
          'From ' + itsNo(p.d) + ', delivered ' + longDate(p.d.delivery_date) + ', ' + p.d.venue_name,
          ...p.lines.map(l => l.line.item_name + ': ' + fmtNum(l.qty) + ' x ' + l.line.pack_label + ' (' + RETURN_REASONS[l.reason].toLowerCase() +
            (l.note ? ', ' + l.note : '') + ')'),
          ...(p.prices ? ['Credit expected ' + money(p.totals.net) + ' + VAT ' + money(p.totals.vat)] : []),
          (input.with_delivery ? 'Went back with the delivery' : 'Goes back now') + ': it comes off stock at ' + p.d.venue_name,
          'Not sent to ' + p.d.supplier_name + ' yet: that is a step of its own',
        ],
        confirmLabel: 'Return',
      }
    },
    async run(ctx, input) {
      await requireReturnStart(ctx)
      const p = await returnPlan(ctx, input)
      return audited(ctx, 'start_return', input, async () => {
        const r = await callApi(ctx, 'POST', '/api/purchasing/pos/' + p.d.id + '/returns', { body: p.body })
        return {
          return: r.label, supplier: r.supplier_name, from: itsNo(p.d),
          lines: r.lines.map(l => l.item_name + ': ' + fmtNum(l.qty) + ' x ' + l.pack_label + ' (' + l.reason_label.toLowerCase() + ')'),
          ...(r.show_prices && r.credit_expected != null ? { credit_expected: money(r.credit_expected) } : {}),
          page: '/purchasing?tab=returns',
          message: 'Returned: it is off stock at ' + p.d.venue_name + '. It isn\'t sent to ' + r.supplier_name +
            ' yet: ask to email it, or say how it went. Their credit note is kept when it comes.',
        }
      })
    },
  },
]

// ── Plans (shared by describe and run) ─────────────────────

/** A barcode's problem (barcodeProblem() in shared/catalogue.js, the route's rule) refuses the card. */
function checkBarcode(v) {
  const p = v ? barcodeProblem(v) : null
  if (p) throw new ToolError(p + '.', 422)
}

async function newItemPlan(ctx, input) {
  checkBarcode(input.barcode)
  const [items, cats, sups, cur] = await Promise.all([loadItems(ctx), loadCategories(ctx), loadSuppliers(ctx), tenantCurrency(ctx)])
  const same = items.find(i => i.name.toLowerCase() === input.name.trim().toLowerCase())
  if (same) {
    throw new ToolError('There is already an item called ' + same.name + '. Change it with update_inventory_item, or add a price with add_supplier_price.', 409)
  }
  if (input.code) {
    const dupe = items.find(i => i.code && i.code.toLowerCase() === input.code.trim().toLowerCase())
    if (dupe) throw new ToolError(dupe.name + ' already has the code ' + input.code + '.', 409)
  }
  const base = input.counted_in ? BASE_FOR[input.counted_in] : input.prices?.length ? BASE_FOR[input.prices[0].pack_unit] : 'each'
  const cat = input.category
    ? (cats.find(c => c.name.toLowerCase() === input.category.trim().toLowerCase()) || { name: input.category.trim(), isNew: true })
    : null
  const warnings = []
  const prices = (input.prices || []).map(x => {
    const sup = pickSupplier(sups, x.supplier)
    checkFits(specOf(x), base, input.name)
    if (!sup.is_active) warnings.push(sup.name + ' is switched off, so this price won\'t be ordered on until it is back on.')
    return { ...x, sup }
  })
  const custom = await customPlan(ctx, 'purchasing.items', input.custom, { create: true })
  return { base, cat, prices, cur, warnings, custom }
}

async function itemChangePlan(ctx, input) {
  checkBarcode(input.barcode)
  const [items, cats] = await Promise.all([loadItems(ctx), loadCategories(ctx)])
  const item = pickItem(items, input.item)
  const body = {}
  const lines = []
  let newCategory = null
  if (input.name !== undefined && input.name !== item.name) {
    const other = items.find(i => i.id !== item.id && i.name.toLowerCase() === input.name.toLowerCase())
    if (other) throw new ToolError('There is already an item called ' + other.name + '.', 409)
    body.name = input.name
    lines.push('Name: ' + item.name + ' to ' + input.name)
  }
  if (input.counted_in !== undefined && BASE_FOR[input.counted_in] !== item.base_unit) {
    if (item.quotes.length) throw new ToolError(item.name + ' has supplier prices, so how it is counted can\'t change. Remove its prices first.', 422)
    body.base_unit = BASE_FOR[input.counted_in]
    lines.push('Counted: ' + COUNTED[item.base_unit] + ' to ' + COUNTED[body.base_unit])
  }
  if (input.storage !== undefined && input.storage !== item.storage) {
    body.storage = input.storage
    lines.push('Storage: ' + item.storage + ' to ' + input.storage)
  }
  if (input.category !== undefined) {
    const want = input.category?.trim() || null
    if (!want && item.category_id) {
      body.category_id = null
      lines.push('Category: ' + item.category_name + ' to none')
    } else if (want && want.toLowerCase() !== (item.category_name || '').toLowerCase()) {
      const c = cats.find(x => x.name.toLowerCase() === want.toLowerCase())
      if (c) body.category_id = c.id
      else newCategory = want
      lines.push('Category: ' + show(item.category_name) + ' to ' + (c ? c.name : want + ' (new category)'))
    }
  }
  for (const [k, label] of [['code', 'Code'], ['barcode', 'Barcode'], ['notes', 'Notes']]) {
    if (input[k] === undefined) continue
    const v = input[k]?.trim() || null
    if (v === (item[k] || null)) continue
    if (k === 'code' && v) {
      const dupe = items.find(i => i.id !== item.id && i.code && i.code.toLowerCase() === v.toLowerCase())
      if (dupe) throw new ToolError(dupe.name + ' already has the code ' + v + '.', 409)
    }
    body[k] = v
    lines.push(label + ': ' + show(item[k]) + ' to ' + show(v))
  }
  if (input.active !== undefined && input.active !== item.is_active) {
    body.is_active = input.active
    lines.push(input.active ? 'Switch back on' : 'Switch off')
    // Switching on: its prices' codes mustn't be other live prices'.
    if (input.active) {
      for (const q of item.quotes.filter(x => x.is_active && x.supplier_code)) {
        const owner = liveCodeOwner(items.filter(i => i.id !== item.id), q.supplier_id, q.supplier_code)
        if (owner) throw codeClash(owner, q.supplier_code)
      }
    }
  }
  // inventory.item-sizes-in-bulk: energy per 100 g / 100 ml, or each, as the item is kept; yield as typed (a person's own).
  if (input.kcal !== undefined) {
    const each = item.base_unit === 'each'
    const now = each ? item.kcal_each : item.kcal_per_100g
    if ((now == null ? null : Number(now)) !== input.kcal) {
      body[each ? 'kcal_each' : 'kcal_per_100g'] = input.kcal
      // A new figure never keeps the old one's source: what Pepper was told, or Pepper's.
      body.kcal_source = (input.kcal_source?.trim() || 'Told to ' + ASSISTANT_NAME).slice(0, 200)
      const per = each ? ' each' : item.base_unit === 'ml' ? ' per 100 ml' : ' per 100 g'
      lines.push('Energy: ' + (now == null ? 'not known' : now + ' kcal' + per) + ' to ' + (input.kcal == null ? 'not known' : input.kcal + ' kcal' + per))
    }
  }
  if (input.yield_pct !== undefined && Number(item.yield_pct ?? 100) !== input.yield_pct) {
    body.yield_pct = input.yield_pct
    lines.push('Yield: ' + (item.yield_pct ?? 100) + '% to ' + input.yield_pct + '%')
  }
  const custom = await customPlan(ctx, 'purchasing.items', input.custom, { current: item.custom })
  if (custom.lines.length) { body.custom = custom.values; lines.push(...custom.lines) }
  if (!lines.length) throw new ToolError('Nothing to change: ' + item.name + ' already has those details.', 422)
  return { item, body, lines, newCategory }
}

async function newPricePlan(ctx, input) {
  checkBarcode(input.barcode)
  const [items, sups, venues] = await Promise.all([loadItems(ctx), loadSuppliers(ctx), tenantVenues(ctx)])
  const item = pickItem(items, input.item)
  const sup = pickSupplier(sups, input.supplier)
  const pb = checkFits(specOf(input), item.base_unit, item.name)
  const same = item.quotes.find(q => q.supplier_id === sup.id && (input.supplier_code
    ? (q.supplier_code || '').toLowerCase() === input.supplier_code.toLowerCase()
    : !q.supplier_code && Math.abs(Number(q.pack_base_qty) - pb) < 1e-6
      && (q.product_name || '').toLowerCase() === (input.product_name || '').toLowerCase()))
  if (same) {
    throw new ToolError(item.name + ' already has this price from ' + sup.name + ' (' + quoteName(same) + ' at ' +
      money(same.price, venues[0]?.currency) + '). Change it with update_supplier_price.', 409)
  }
  const owner = item.is_active && liveCodeOwner(items, sup.id, input.supplier_code)
  if (owner) throw codeClash(owner, input.supplier_code)
  const venuePrices = (input.venue_prices || []).map(v => {
    const venue = venues.find(x => x.id === v.venue_id)
    if (!venue) throw new ToolError('Venue not found. Use list_venues.', 404)
    return { id: venue.id, name: venue.name, price: v.price }
  })
  const cur = venues[0]?.currency || 'GBP'
  const per = input.price / pb
  const live = item.quotes.filter(q => q.is_active && q.supplier_active !== false)
  const cheapest = live.length > 0 && live.every(q => per < Number(q.price) / Number(q.pack_base_qty))
  const warnings = sup.is_active ? [] : [sup.name + ' is switched off, so this price won\'t be ordered on until it is back on.']
  return { item, sup, venuePrices, cur, cheapest, warnings }
}

async function priceChangePlan(ctx, input) {
  checkBarcode(input.barcode)
  const [items, venues] = await Promise.all([loadItems(ctx), tenantVenues(ctx)])
  const item = pickItem(items, input.item)
  const quote = pickQuote(item.name, item.quotes, input.supplier, input.which)
  const cur = venues[0]?.currency || 'GBP'
  const body = {}
  const lines = []
  const before = [], after = []
  // One field changing: "Label: from" in Now, "Label: to" in After.
  const pair = (label, from, to) => { before.push(label + ': ' + from); after.push(label + ': ' + to); lines.push(label) }
  const warnings = []
  const packChange = ['pack_name', 'pack_count', 'pack_size', 'pack_unit'].some(k => input[k] !== undefined)
  const spec = {
    pack_name: input.pack_name ?? quote.pack_name, pack_count: input.pack_count ?? quote.pack_count,
    pack_qty: input.pack_size ?? quote.pack_qty, pack_unit: input.pack_unit ?? quote.pack_unit,
  }
  const pb = packChange ? checkFits(spec, item.base_unit, item.name) : quote.pack_base_qty
  if (packChange) {
    Object.assign(body, {
      ...(input.pack_name !== undefined ? { pack_name: input.pack_name } : {}),
      ...(input.pack_count !== undefined ? { pack_count: input.pack_count } : {}),
      ...(input.pack_size !== undefined ? { pack_qty: input.pack_size } : {}),
      ...(input.pack_unit !== undefined ? { pack_unit: input.pack_unit } : {}),
    })
    pair('Pack', packLabel(quote), packLabel(spec))
  }
  if (input.price !== undefined && Math.abs(input.price - quote.price) > 1e-9) {
    body.price = input.price
    pair('Price', priceText(quote, quote.price, item.base_unit, cur), priceText({ pack_base_qty: pb }, input.price, item.base_unit, cur))
    const change = quote.price > 0 ? (input.price - quote.price) / quote.price : 0
    if (Math.abs(change) >= 0.2) warnings.push('That is ' + (change > 0 ? 'up' : 'down') + ' ' + Math.round(Math.abs(change) * 100) + '% on the current price.')
  } else if (packChange) {
    pair('Price', priceText(quote, quote.price, item.base_unit, cur), priceText({ pack_base_qty: pb }, quote.price, item.base_unit, cur) + ' (the same per pack)')
  }
  if (input.vat_rate !== undefined && input.vat_rate !== Number(quote.vat_rate)) {
    body.vat_rate = input.vat_rate
    pair('VAT', fmtNum(quote.vat_rate) + '%', fmtNum(input.vat_rate) + '%')
  }
  for (const [k, label] of [['supplier_code', 'Supplier code'], ['barcode', 'Barcode'], ['product_name', 'Product name'], ['min_qty', 'Minimum packs'], ['order_multiple', 'Steps of']]) {
    if (input[k] === undefined) continue
    const v = input[k] === '' ? null : input[k]
    if ((v ?? null) === (quote[k] ?? null)) continue
    body[k] = v
    pair(label, show(quote[k]), show(v))
  }
  if (input.active !== undefined && input.active !== quote.is_active) {
    body.is_active = input.active
    pair('This price', quote.is_active ? 'on' : 'off', input.active ? 'on' : 'off (it won\'t be ordered on)')
  }
  const venuePrices = (input.venue_prices || []).map(v => {
    const venue = venues.find(x => x.id === v.venue_id)
    if (!venue) throw new ToolError('Venue not found. Use list_venues.', 404)
    const was = quote.venue_prices?.[venue.id]
    pair(venue.name, was == null ? 'company price' : money(was, cur), v.price == null ? 'company price' : money(v.price, cur))
    return { id: venue.id, price: v.price }
  })
  if (!lines.length || (!Object.keys(body).length && !venuePrices.length)) throw new ToolError('Nothing to change on that price.', 422)
  // A new code, or switching it on: the code mustn't be another live price's.
  const code = body.supplier_code !== undefined ? body.supplier_code : quote.supplier_code
  const on = body.is_active !== undefined ? body.is_active : quote.is_active
  if (item.is_active && on && code && (body.supplier_code !== undefined || body.is_active === true)) {
    const owner = liveCodeOwner(items, quote.supplier_id, code, quote.id)
    if (owner) throw codeClash(owner, code)
  }
  return { item, quote, body, lines, before, after, venuePrices, warnings }
}

async function preferredPlan(ctx, input) {
  const [items, venues] = await Promise.all([loadItems(ctx), tenantVenues(ctx)])
  const item = pickItem(items, input.item)
  const venue = input.venue_id ? venues.find(v => v.id === input.venue_id) : null
  if (input.venue_id && !venue) throw new ToolError('Venue not found. Use list_venues.', 404)
  const currentId = venue ? item.preferred?.venues?.[venue.id] : item.preferred?.default
  const current = item.quotes.find(q => q.id === currentId) || null
  let quote = null
  if (!input.clear) {
    if (!input.supplier && !input.which && item.quotes.length > 1) throw new ToolError('Which supplier? ' + item.name + ' has: ' + item.quotes.map(quoteName).join('; ') + '.', 422)
    quote = pickQuote(item.name, item.quotes, input.supplier, input.which)
    if (!quote.is_active) throw new ToolError('That price is switched off. Switch it on with update_supplier_price first.', 422)
  } else if (!current) {
    throw new ToolError(item.name + ' has no supplier choice ' + (venue ? 'at ' + venue.name : 'for the company') + ' to clear.', 422)
  }
  return { item, venue, quote, current, cur: (venue || venues[0])?.currency || 'GBP' }
}

async function newSupplierPlan(ctx, input) {
  const [sups, cur] = await Promise.all([loadSuppliers(ctx), tenantCurrency(ctx)])
  const same = sups.find(s => s.name.toLowerCase() === input.name.trim().toLowerCase())
  if (same) throw new ToolError('There is already a supplier called ' + same.name + '. Change it with update_supplier.', 409)
  const body = supplierBody({ ...input, name: input.name.trim() })
  const warnings = []
  if ((body.send_method ?? 'email') === 'email' && !body.email) warnings.push('Orders go by email but there\'s no email address yet, so they will wait in To send.')
  const custom = await customPlan(ctx, 'purchasing.suppliers', input.custom, { create: true })
  return { body, cur, warnings, custom }
}

/** One venue's supplier settings as the venues PUT takes them (times as HH:MM). */
function venueSettings(x) {
  return {
    venue_id: x.venue_id, account_ref: x.account_ref ?? null, delivery_days: x.delivery_days ?? null,
    cutoff_time: hhmm(x.cutoff_time), lead_days: x.lead_days ?? null, delivery_phone: x.delivery_phone ?? null,
    driver_instructions: x.driver_instructions ?? null, slot_from: hhmm(x.slot_from), slot_to: hhmm(x.slot_to),
  }
}

async function supplierChangePlan(ctx, input) {
  const [sups, cur] = await Promise.all([loadSuppliers(ctx), tenantCurrency(ctx)])
  const sup = pickSupplier(sups, input.supplier)
  if (input.name && input.name.toLowerCase() !== sup.name.toLowerCase()) {
    const other = sups.find(s => s.id !== sup.id && s.name.toLowerCase() === input.name.toLowerCase())
    if (other) throw new ToolError('There is already a supplier called ' + other.name + '.', 409)
  }
  const wanted = supplierBody(input)
  const body = {}
  const lines = []
  for (const [k, v] of Object.entries(wanted)) {
    const before = k === 'cutoff_time' ? hhmm(sup[k]) : sup[k]
    const same = k === 'delivery_days' ? JSON.stringify(before || []) === JSON.stringify(v || []) : (before ?? null) === (v ?? null)
    if (same) continue
    body[k] = v
    lines.push(SUPPLIER_LABELS[k] + ': ' + supplierValue(k, before, cur) + ' to ' + supplierValue(k, v, cur))
  }
  let venues = null
  if (input.venue) {
    const v = input.venue
    const [venue] = (await tenantVenues(ctx)).filter(x => x.id === v.venue_id)
    if (!venue) throw new ToolError('Venue not found. Use list_venues.', 404)
    const detail = await callApi(ctx, 'GET', '/api/suppliers/' + sup.id)
    // The route replaces every venue's settings, so each one goes back whole.
    const cur0 = detail.venues.find(x => x.venue_id === venue.id) || { venue_id: venue.id }
    const others = detail.venues.filter(x => x.venue_id !== venue.id).map(venueSettings)
    if (v.use_supplier_settings) {
      venues = others
      lines.push(venue.name + ': use the supplier\'s own settings')
    } else {
      const was = venueSettings(cur0)
      const pick = (given, key) => (given !== undefined ? given : was[key])
      const next = {
        venue_id: venue.id,
        account_ref: pick(v.account_ref, 'account_ref'),
        delivery_days: v.delivery_days !== undefined ? (v.delivery_days == null ? null : parseDays(v.delivery_days)) : was.delivery_days,
        cutoff_time: pick(v.order_cutoff, 'cutoff_time'),
        lead_days: pick(v.days_notice, 'lead_days'),
        delivery_phone: pick(v.delivery_phone, 'delivery_phone'),
        driver_instructions: pick(v.driver_instructions, 'driver_instructions'),
        slot_from: pick(v.delivery_slot_from, 'slot_from'),
        slot_to: pick(v.delivery_slot_to, 'slot_to'),
      }
      if (next.slot_from && next.slot_to && next.slot_from >= next.slot_to) {
        throw new ToolError('The delivery slot must end after it starts.', 422)
      }
      venues = [...others, next]
      lines.push(venue.name + ': ' + [
        'account ' + show(next.account_ref),
        'delivery days ' + (next.delivery_days == null ? 'as the supplier' : daysText(next.delivery_days)),
        'order by ' + (next.cutoff_time ? hhmm(next.cutoff_time) : 'as the supplier'),
        next.lead_days == null ? 'notice as the supplier' : noticeWords(next.lead_days),
        ...(slotText(next) ? ['delivery ' + slotText(next)] : []),
        ...(next.delivery_phone ? ['phone ' + next.delivery_phone] : []),
        ...(next.driver_instructions ? ['driver instructions "' + next.driver_instructions + '"'] : []),
      ].join(', '))
    }
  }
  const custom = await customPlan(ctx, 'purchasing.suppliers', input.custom, { current: sup.custom })
  if (custom.lines.length) { body.custom = custom.values; lines.push(...custom.lines) }
  if (!lines.length) throw new ToolError('Nothing to change: ' + sup.name + ' already has those details.', 422)
  const sendMethod = body.send_method ?? sup.send_method
  const email = body.email !== undefined ? body.email : sup.email
  const warnings = sendMethod === 'email' && !email ? ['Orders go by email but there\'s no email address, so they will wait in To send.'] : []
  if (body.is_active === false) warnings.push('Switched off, its prices aren\'t ordered on; open orders keep it.')
  return { sup, body, venues, lines, warnings }
}

async function newListPlan(ctx, input) {
  const [lists, venues, items] = await Promise.all([loadLists(ctx), tenantVenues(ctx), input.items?.length ? loadItems(ctx) : []])
  const same = lists.find(l => l.name.toLowerCase() === input.name.trim().toLowerCase())
  if (same) throw new ToolError('There is already an order list called ' + same.name + '. Change it with update_order_list.', 409)
  const chosen = [...new Set(input.venue_ids)].map(id => {
    const v = venues.find(x => x.id === id)
    if (!v) throw new ToolError('Venue not found. Use list_venues.', 404)
    return v
  })
  const { picked, noPrice } = pickItems(items, input.items || [])
  return { venues: chosen, items: picked, noPrice }
}

/** Items by name or code; every problem in one message. */
function pickItems(items, texts) {
  const picked = []
  const problems = []
  for (const t of texts) {
    try {
      const it = pickItem(items, t)
      if (!picked.some(p => p.id === it.id)) picked.push(it)
    } catch (err) {
      problems.push(err.message)
    }
  }
  if (problems.length) throw new ToolError(problems.join(' '), 404)
  return { picked, noPrice: picked.filter(i => !i.quotes.some(q => q.is_active)).map(i => i.name) }
}

async function listChangePlan(ctx, input) {
  const [lists, venues] = await Promise.all([loadLists(ctx), tenantVenues(ctx)])
  const list = pickByName(lists, input.list, l => l.name, 'order list', 'No order lists yet.')
  const detail = await callApi(ctx, 'GET', '/api/purchasing/lists/' + list.id)
  const venueName = new Map(venues.map(v => [v.id, v.name]))
  const body = {}
  const lines = []
  const warnings = []
  if (input.name && input.name !== list.name) {
    const other = lists.find(l => l.id !== list.id && l.name.toLowerCase() === input.name.toLowerCase())
    if (other) throw new ToolError('There is already an order list called ' + other.name + '.', 409)
    body.name = input.name
    lines.push('Name: ' + list.name + ' to ' + input.name)
  }
  if (input.notes !== undefined && (input.notes || null) !== (detail.notes || null)) {
    body.notes = input.notes || null
    lines.push('Notes: ' + show(detail.notes) + ' to ' + show(input.notes))
  }
  if (input.active !== undefined && input.active !== detail.is_active) {
    body.is_active = input.active
    lines.push(input.active ? 'Switch back on' : 'Switch off (venues stop seeing it)')
  }
  let venueIds = null
  if (input.add_venues?.length || input.remove_venues?.length) {
    for (const id of [...(input.add_venues || []), ...(input.remove_venues || [])]) {
      if (!venueName.has(id)) throw new ToolError('Venue not found. Use list_venues.', 404)
    }
    const set = new Set(detail.venue_ids)
    for (const id of input.add_venues || []) if (!set.has(id)) { set.add(id); lines.push('Add venue ' + venueName.get(id)) }
    for (const id of input.remove_venues || []) if (set.delete(id)) lines.push('Remove venue ' + venueName.get(id))
    venueIds = [...set]
  }
  let itemIds = null
  if (input.add_items?.length || input.remove_items?.length) {
    const current = detail.items.map(i => ({ ...i, id: i.item_id }))
    const remove = new Set()
    for (const t of input.remove_items || []) {
      const it = pickByName(current, t, i => i.name, 'item on ' + list.name)
      remove.add(it.item_id)
      lines.push('Remove ' + it.name)
    }
    if (remove.size && current.some(i => remove.has(i.item_id) && Object.keys(i.pars || {}).length)) {
      warnings.push('Removing an item also removes its usual amounts.')
    }
    const ids = current.map(i => i.item_id).filter(id => !remove.has(id))
    if (input.add_items?.length) {
      const { picked, noPrice } = pickItems(await loadItems(ctx), input.add_items)
      for (const it of picked) {
        if (ids.includes(it.id)) continue
        ids.push(it.id)
        lines.push('Add ' + it.name)
      }
      if (noPrice.length) warnings.push(noPrice.join(', ') + ' can\'t be ordered until they have a supplier price.')
    }
    itemIds = ids
  }
  if (!lines.length) throw new ToolError('Nothing to change on ' + list.name + '.', 422)
  return { list, body, venueIds, itemIds, lines, warnings }
}

async function parsPlan(ctx, input) {
  const [lists, venue] = await Promise.all([loadLists(ctx), venueOf(ctx, input.venue_id)])
  const list = pickByName(lists, input.list, l => l.name, 'order list', 'No order lists yet.')
  const detail = await callApi(ctx, 'GET', '/api/purchasing/lists/' + list.id)
  if (!detail.venue_ids.includes(venue.id)) {
    throw new ToolError(venue.name + ' doesn\'t use ' + list.name + '. Add it with update_order_list (add_venues) first.', 422)
  }
  const items = detail.items.map(i => ({ ...i, id: i.item_id }))
  const rows = input.pars.map(p => {
    const item = pickByName(items, p.item, i => i.name, 'item on ' + list.name)
    let parBase = null
    if (p.par !== null) {
      const unit = p.unit || 'packs'
      if (unit === 'packs') {
        const pb = Number(item.quote?.pack_base_qty)
        if (!(pb > 0)) throw new ToolError(item.name + ' has no supplier price, so give its usual amount in ' + (item.base_unit === 'each' ? 'each' : item.base_unit === 'g' ? 'g or kg' : 'ml or l') + '.', 422)
        parBase = round4(p.par * pb)
      } else {
        const u = UNITS[unit], b = UNITS[item.base_unit]
        if (u.kind !== b.kind) throw new ToolError(item.name + ' is counted ' + COUNTED[item.base_unit] + ', not in ' + unit + '.', 422)
        parBase = round4(p.par * u.factor / b.factor)
      }
    }
    return { item, par_base: parBase, before: item.pars?.[venue.id] ?? null }
  })
  return { list, venue, rows }
}

/** The groups place_order submits, after the checks that stop it. */
/** An order waiting for approval, in full. */
async function requestOrder(ctx, id) {
  const o = await callApi(ctx, 'GET', '/api/purchasing/orders/' + id)
  if (o.status !== 'requested') throw new ToolError('That order isn\'t waiting for approval (it is ' + (ORDER_STATUS[o.status] || 'placed') + ').', 409)
  return o
}

export function assertCanEdit(order) {
  if (order.can_edit) return
  throw new ToolError(order.status === 'requested'
    ? 'This order is waiting for approval: only someone with Order approval can change it. The person who asked can take it back on the Supplier orders page.'
    : 'You can\'t change this order.', 403)
}

/** What split_order moves where, for a purchase order or a request; with its card. */
async function splitPlan(ctx, input) {
  if (!!input.po === !!input.order_id) throw new ToolError('Give either po (an order to a supplier) or order_id (an order waiting for approval).', 422)
  if (input.po) {
    const d = await findPo(ctx, input.po)
    const label = orderNo(d.number)
    if (!['to_send', 'sent'].includes(d.status)) throw new ToolError(label + ' is ' + PO_STATUSES[d.status].toLowerCase() + ', so it can\'t be split.', 409)
    const venue = await venueOf(ctx, d.venue_id)
    const poLines = d.lines.map(l => ({ ...l, name: l.item_name }))
    const moves = []
    for (const m of input.lines) {
      const line = pickPoLine(poLines, m.item, 'line on ' + label)
      if (m.quantity > line.qty + 1e-9) throw new ToolError('Only ' + fmtNum(line.qty) + ' of ' + line.item_name + ' are on ' + itsNo(d) + '.', 422)
      moves.push({ line, qty: m.quantity })
    }
    if (d.lines.every(l => moves.filter(m => m.line.id === l.id).reduce((n, m) => n + m.qty, 0) >= l.qty - 1e-9)) {
      throw new ToolError('That moves the whole order: change its delivery day with change_purchase_order instead.', 422)
    }
    for (const m of moves) {
      const p = splitProblem(m.line.qty, m.qty, m.line)
      if (p) throw new ToolError(m.line.item_name + ': ' + p + '. Move all of it, none of it, or another amount.', 422)
    }
    const date = input.delivery_date
    if (!date) throw new ToolError('Which day should the second order come? Give delivery_date.', 422)
    if (date === d.delivery_date) throw new ToolError(label + ' already comes on ' + longDate(date) + ': pick another day.', 422)
    const agreedNote = dayCheck(d, date, localParts(new Date(), venue.timezone), input.agreed_with_supplier, d.supplier_name)
    const lines = [poTitle(d) + ', delivery ' + longDate(d.delivery_date)]
    for (const m of moves) lines.push(m.line.item_name + ': ' + fmtNum(m.qty) + ' of ' + fmtNum(m.line.qty) + ' move to ' + longDate(date))
    const warnings = agreedNote ? [agreedNote] : []
    if (d.status === 'sent') {
      warnings.push(d.supplier_name + ' already has ' + itsNo(d) + '. ' + (d.send_method === 'email' && d.supplier_email
        ? 'Both are emailed to ' + d.supplier_email + ' straight away, ' + itsNo(d) + ' marked as amended.'
        : 'Both go back to To send: send them again.'))
    }
    return {
      kind: 'po', d, moves, date, agreed: !!agreedNote,
      card: { title: 'Split ' + itsNo(d) + '?', lines, ...(warnings.length ? { warningTitle: 'Check', warnings } : {}) },
    }
  }
  const order = await requestOrder(ctx, input.order_id)
  const venue = await venueOf(ctx, order.venue_id)
  const items = order.items.filter(i => i.qty > 0).map(i => ({ ...i, id: i.item_id }))
  const moves = []
  for (const m of input.lines) {
    const item = pickByName(items, m.item, i => i.name, 'line on this order')
    if (m.quantity > item.qty + 1e-9) throw new ToolError('Only ' + fmtNum(item.qty) + ' of ' + item.name + ' are on this order.', 422)
    moves.push({ item, qty: m.quantity })
  }
  if (items.every(i => moves.filter(m => m.item.item_id === i.item_id).reduce((n, m) => n + m.qty, 0) >= i.qty - 1e-9)) {
    throw new ToolError('That moves the whole order: give the delivery days when you place it instead.', 422)
  }
  for (const m of moves) {
    const p = m.item.quote && splitProblem(m.item.qty, m.qty, m.item.quote)
    if (p) throw new ToolError(m.item.name + ': ' + p + '. Move all of it, none of it, or another amount.', 422)
  }
  const now = localParts(new Date(), venue.timezone)
  const ids = [...new Set(moves.map(m => m.item.quote?.supplier_id).filter(Boolean))]
  const sup = await supplierInfo(ctx, venue, ids)
  const given = new Map()
  for (const d of input.deliveries || []) {
    const s = pickByName(ids.map(id => ({ id, name: sup[id]?.name || '' })), d.supplier, x => x.name, 'supplier of the moved lines')
    given.set(s.id, d)
  }
  const dates = {}, agreed = {}, warnings = []
  const lines = [order.venue_name + ', ' + (order.list_name || 'items on no list') + ', asked for by ' + (order.requested_by || 'someone')]
  for (const id of ids) {
    const s = sup[id]
    const g = given.get(id)
    const date = g?.date || input.delivery_date
    if (!date) throw new ToolError('Which day should the second order from ' + s.name + ' come? Give delivery_date.', 422)
    const first = order.supplier_options?.[id]?.delivery_date || s.next_delivery
    if (date === first) throw new ToolError('This order from ' + s.name + ' is already for ' + longDate(date) + ': pick another day.', 422)
    const note = dayCheck(s, date, now, g?.agreed_with_supplier ?? input.agreed_with_supplier)
    if (note) { warnings.push(note); agreed[id] = true }
    dates[id] = date
    lines.push(s.name + ': this order ' + longDate(first) + ', second order ' + longDate(date))
    for (const m of moves.filter(x => x.item.quote?.supplier_id === id)) lines.push('  ' + m.item.name + ': ' + fmtNum(m.qty) + ' of ' + fmtNum(m.item.qty) + ' move')
  }
  lines.push('Both wait for approval.')
  return {
    kind: 'order', order, moves, dates, agreed,
    card: { title: 'Split this order for another day?', lines, ...(warnings.length ? { warningTitle: 'Check', warnings } : {}) },
  }
}

/** Lines with a quantity that can't be ordered as they are, in words. */
function lineWarnings(plan) {
  return [
    plan.gone.length && 'The price picked for ' + plan.gone.join(', ') + ' is no longer offered: give another supplier (or pack), or quantity 0.',
    plan.off.length && plan.off.join(', ') + ' switched off on Items and prices: set quantity 0 to take ' + (plan.off.length === 1 ? 'it' : 'them') + ' off.',
    plan.noSupplier.length && plan.noSupplier.join(', ') + ' can\'t be ordered until they have a supplier price.',
  ].filter(Boolean)
}

/** What a place_order card shows of each line, for Confirm to order exactly that. */
const linesOf = groups => groups.flatMap(g => g.lines.map(e => ({ item_id: e.item.item_id, qty: e.qty, quote_id: e.quote.id })))

function placeChecks(plan, input) {
  const problems = lineWarnings(plan)
  if (problems.length) throw new ToolError(problems.join(' '), 422)
  if (!plan.lines.length) throw new ToolError('Nothing to order yet: no line has a quantity.', 422)
  const groups = orderGroups(plan, input.deliveries || [])
  // The day first (another day may not have an open order), as the API does.
  for (const g of groups) dayCheck(g.s, g.date, g.now, g.agreed)
  const ask = groups.filter(g => g.open && !g.existing)
  if (ask.length) {
    throw new ToolError(ask.map(g => g.s.name + ' already has ' + openText(g.open)).join('. ') +
      '. Ask the person whether to add these lines to it (deliveries existing_order add_to_it) or place a separate ' +
      'order (existing_order separate).', 409)
  }
  for (const g of groups) {
    if (g.open && g.existing === 'add' && g.open.status !== 'to_send') {
      throw new ToolError(orderNo(g.open.number) + ' has already gone to ' + g.s.name + ', so nothing can be added to it: ' +
        'place a separate order (existing_order separate).', 422)
    }
  }
  return groups
}

/** A line on a purchase order named by the supplier's product code, else by its item name. */
function pickPoLine(poLines, text, what) {
  const code = String(text ?? '').trim().toLowerCase()
  const byCode = poLines.filter(l => (l.supplier_code || '').toLowerCase() === code)
  if (code && byCode.length === 1) return byCode[0]
  return pickByName(poLines, text, x => x.name, what)
}

async function sendCheck(ctx, input) {
  const d = await findPo(ctx, input.po)
  if (input.how === 'email') {
    if (!['to_send', 'sent'].includes(d.status)) throw new ToolError(itsName(d) + ' is ' + PO_STATUSES[d.status].toLowerCase() + ', so it can\'t be sent.', 409)
    if (!d.supplier_email) {
      throw new ToolError(d.supplier_name + ' has no order email address. Add it with update_supplier, or send the order another way and mark it sent.', 422)
    }
    if (input.sent_on || input.sent_time) throw new ToolError('An email goes now: sent_on and sent_time are only for marking it sent.', 422)
  } else {
    if (d.status !== 'to_send') {
      throw new ToolError(itsName(d) + ' isn\'t waiting to be sent (it is ' + PO_STATUSES[d.status].toLowerCase() + ').', 409)
    }
    if (d.ref_required && !input.supplier_ref) {
      throw new ToolError(d.supplier_name + ' needs their own order reference when an order is marked sent: ask for it (it is on their ' +
        'confirmation) and give it as supplier_ref.', 422)
    }
  }
  return d
}

/**
 * When an order marked sent went, from sent_on / sent_time (venue time):
 * null for now, else { iso, text }. The API checks the limits too (the last
 * 14 days, not before the order was made, not later than now).
 */
async function sentWhen(ctx, d, input) {
  if (!input.sent_on && !input.sent_time) return null
  const venue = await venueOf(ctx, d.venue_id)
  const now = localParts(new Date(), venue.timezone)
  const day = input.sent_on || now.date
  const time = input.sent_time || (day === now.date ? now.time : '12:00')
  const at = new Date(await zonedInstant(day, time, venue.timezone))
  if (at.getTime() > Date.now() + 5 * 60_000) throw new ToolError('That time is still to come: give when it actually went.', 422)
  if (at.getTime() < Date.now() - 14 * 86_400_000) throw new ToolError('An order marked sent can say it went at most 14 days ago.', 422)
  return { iso: at.toISOString(), text: 'went ' + (day === now.date ? 'today' : longDate(day)) + ' at ' + time }
}

async function poChangePlan(ctx, input) {
  const d = await findPo(ctx, input.po)
  const body = {}
  const lines = []
  const warnings = []
  const lineChanges = []
  const adds = []
  // The supplier's reference can still be added once it has arrived; the
  // rest only before.
  const refOnly = input.supplier_ref !== undefined && input.delivery_date === undefined && input.notes === undefined &&
    !input.lines?.length && !input.add?.length
  if (d.status === 'cancelled' || (!refOnly && !['to_send', 'sent'].includes(d.status))) {
    throw new ToolError(itsName(d) + ' is ' + PO_STATUSES[d.status].toLowerCase() + ', so it can\'t be changed.', 409)
  }
  if (input.supplier_ref !== undefined && (input.supplier_ref || null) !== (d.supplier_ref || null)) {
    body.supplier_ref = input.supplier_ref || null
    lines.push(d.supplier_name + '\'s reference: ' + show(d.supplier_ref) + ' to ' + show(input.supplier_ref))
  }
  const venue = await venueOf(ctx, d.venue_id)
  if (input.delivery_date !== undefined && input.delivery_date !== d.delivery_date) {
    const note = dayCheck(d, input.delivery_date, localParts(new Date(), venue.timezone), input.agreed_with_supplier, d.supplier_name)
    if (note) { warnings.push(note); body.agreed = true }
    body.delivery_date = input.delivery_date
    lines.push('Delivery: ' + longDate(d.delivery_date) + ' to ' + longDate(input.delivery_date))
  }
  if (input.notes !== undefined && (input.notes || null) !== (d.notes || null)) {
    body.notes = input.notes || null
    lines.push('Notes: ' + show(d.notes) + ' to ' + show(input.notes))
  }
  if (input.lines?.length || input.add?.length) {
    if (d.status !== 'to_send') {
      throw new ToolError(itsName(d) + ' has gone to the supplier, so its lines can\'t change. Cancel it and order again, or ask the supplier.', 409)
    }
    const poLines = d.lines.map(l => ({ ...l, name: l.item_name }))
    // What each product on the order comes to after the line changes: an
    // add of one of them tops its line up (the route does the same).
    const onOrder = new Map(poLines.filter(l => l.quote_id && !l.added_on_receipt).map(l => [l.quote_id, { qty: l.qty }]))
    for (const l of input.lines || []) {
      const line = pickPoLine(poLines, l.item, 'line on ' + itsNo(d))
      if (Math.abs(l.quantity - line.qty) < 1e-9) continue
      // The API rounds up to the supplier's minimum and steps (the line
      // carries the price's own today).
      const to = fitQty(l.quantity, line)
      lineChanges.push({ id: line.id, qty: l.quantity })
      lines.push(line.item_name + ': ' + fmtNum(line.qty) + ' to ' + (l.quantity > 0 ? fmtNum(to) : '0 (off the order)'))
      if (l.quantity > 0 && to !== l.quantity) warnings.push(line.item_name + ': ' + fmtNum(l.quantity) + ' becomes ' + fmtNum(to) + ' (' + qtyProblem(l.quantity, line) + ').')
      const entry = onOrder.get(line.quote_id)
      if (l.quantity <= 0) onOrder.delete(line.quote_id)
      else if (entry) entry.qty = to
    }
    let newLines = 0
    for (const a of input.add || []) {
      const hits = await callApi(ctx, 'GET', '/api/purchasing/venues/' + venue.id + '/catalog?supplier_id=' + d.supplier_id +
        '&search=' + encodeURIComponent(a.item))
      if (!hits.length) throw new ToolError(d.supplier_name + ' has no price for "' + a.item + '".', 404)
      const coded = hits.filter(h => h.matched_quote_id)
      const it = coded.length === 1 ? coded[0] : pickByName(hits, a.item, h => h.name, 'product from ' + d.supplier_name)
      const named = !a.pack && it.matched_quote_id ? it.quotes.find(x => x.id === it.matched_quote_id) : null
      const q = named || pickQuote(it.name, it.quotes.filter(x => x.supplier_id === d.supplier_id), null, a.pack)
      adds.push({ quote_id: q.id, qty: a.quantity })
      const had = onOrder.get(q.id)
      if (had) {
        const to = fitQty(had.qty + a.quantity, q)
        lines.push(it.name + ' (' + q.pack_label + '): ' + fmtNum(had.qty) + ' to ' + fmtNum(to) + ', already on the order')
        had.qty = to
        continue
      }
      const fitted = fitQty(a.quantity, q)
      onOrder.set(q.id, { qty: fitted })
      newLines++
      lines.push('Add ' + fmtNum(fitted) + ' x ' + it.name + ' (' + q.pack_label + ')')
      if (fitted !== a.quantity) warnings.push(it.name + ': ' + fmtNum(a.quantity) + ' becomes ' + fmtNum(fitted) + ' (' + qtyProblem(a.quantity, q) + ').')
    }
    const left = d.lines.length - lineChanges.filter(c => c.qty <= 0).length + newLines
    if (left <= 0) throw new ToolError('That would leave the order empty. Cancel it with cancel_purchase_order instead.', 422)
  }
  if (!lines.length) throw new ToolError('Nothing to change on ' + orderNoIn(d.number) + '.', 422)
  if (d.status === 'sent' && !refOnly) warnings.push(d.supplier_name + ' already has this order: tell them about the change.')
  return { d, body, lines, lineChanges, adds, warnings }
}

/** The temperatures and checks of what arrived: { chilled, frozen, failed, problem }, asked for when missing. names: [{ name, storage }]. */
function checksOf(input, names) {
  const temp = (storage, given, key) => {
    const some = names.filter(l => l.storage === storage)
    if (some.length && given === undefined) {
      throw new ToolError((storage === 'chilled' ? 'Chilled' : 'Frozen') + ' goods arrived (' + some.map(l => l.name).join(', ') + '): what was their probe temperature? (' + key + ')', 422)
    }
    return some.length ? given : null
  }
  const chilled = temp('chilled', input.chilled_temp_c, 'chilled_temp_c')
  const frozen = temp('frozen', input.frozen_temp_c, 'frozen_temp_c')
  const failed = [
    ...(input.packaging_ok ? [] : ['packaging']), ...(input.damage_ok ? [] : ['damage']), ...(input.quality_ok ? [] : ['quality']),
    ...(deliveryTempOk('chilled', chilled) ? [] : ['chilled temperature']), ...(deliveryTempOk('frozen', frozen) ? [] : ['frozen temperature']),
  ]
  return { chilled, frozen, failed, problem: failed.length > 0 || !input.accepted }
}

/** A delivery without an order: the supplier (one this person may book in from here), each item on one of its prices or with its own pack. */
async function noOrderPlan(ctx, input) {
  const venue = await venueFor(ctx, input.venue)
  const supplier = pickSupplier(await callApi(ctx, 'GET', '/api/purchasing/venues/' + venue.id + '/suppliers?all=1'), input.supplier)
  if (!supplier.no_order) {
    throw new ToolError('You can\'t book in a delivery from ' + supplier.name + ' at ' + venue.name + ' without an order. Supplier orders settings say who may; ' +
      'someone with Order approval may be able to.', 403)
  }
  const seesPrices = (await requireRead(ctx)).prices
  const lines = []
  for (const g of input.lines) {
    // Names, our codes and the suppliers' product codes, as the page's own search finds them.
    const found = await callApi(ctx, 'GET', '/api/purchasing/venues/' + venue.id + '/catalog?all=1&search=' + encodeURIComponent(g.item.trim()))
    const coded = found.filter(i => i.quotes.some(q => q.id === i.matched_quote_id && q.supplier_id === supplier.id))
    const item = coded.length === 1 ? coded[0] : pickItem(found, g.item)
    const quotes = item.quotes.filter(q => q.supplier_id === supplier.id)
    const body = { item_id: item.id, received_qty: g.received, status: g.damaged ? 'damaged' : 'ok', note: g.note ?? null }
    if (g.price !== undefined) {
      if (!seesPrices) throw new ToolError('Your role doesn\'t see supplier prices, so it can\'t add one: leave the price out and someone who sees them adds it.', 403)
      body.invoice_price = g.price
    }
    let pack
    if (quotes.length && !g.came_as) {
      const q = pickQuote(item.name, quotes, null, g.pack ?? (coded.length === 1 ? item.matched_quote_id : undefined))
      body.quote_id = q.id
      pack = quoteLabel(q)
    } else {
      if (!g.came_as) throw new ToolError(supplier.name + ' has no price for ' + item.name + ': how did it come packed? (came_as: count, size and unit)', 422)
      const spec = { pack_name: 'pack', pack_count: g.came_as.count ?? 1, pack_qty: g.came_as.size, pack_unit: g.came_as.unit }
      if (!packBaseQty(spec, item.base_unit)) throw new ToolError('A pack in ' + g.came_as.unit + ' doesn\'t fit ' + item.name + ', which is counted ' + COUNTED[item.base_unit] + '.', 422)
      body.pack = { name: 'pack', count: spec.pack_count, qty: spec.pack_qty, unit: spec.pack_unit }
      pack = packLabel(spec)
    }
    const unpriced = !body.quote_id && g.price === undefined
    lines.push({ name: item.name, storage: item.storage, body, pack, unpriced, price: g.price !== undefined ? money(g.price, venue.currency) + ' each before VAT' : unpriced ? 'no price yet' : null })
  }
  const date = input.date || venueToday(venue)
  if (date > venueToday(venue)) throw new ToolError('That date is in the future.', 422)
  const checks = checksOf(input, lines)
  const open = (await callApi(ctx, 'GET', '/api/purchasing/pos?venue_id=' + venue.id + '&supplier_id=' + supplier.id + '&status=to_send,sent&limit=5'))
  const warnings = [
    ...(open.length ? [supplier.name + ' has ' + open.map(o => orderNoIn(o.number)).join(', ') + ' still to come here. If this is that delivery, book it in on the order instead.'] : []),
    ...(checks.problem && !input.corrective_action ? ['Add what was done about it (a corrective action).'] : []),
  ]
  return { venue, supplier, lines, date, warnings, ...checks }
}

async function receivePlan(ctx, input) {
  const d = await findPo(ctx, input.po)
  if (!['to_send', 'sent', 'received'].includes(d.status)) throw new ToolError(itsName(d) + ' was cancelled, so it can\'t be booked in.', 409)
  const venue = await venueOf(ctx, d.venue_id)
  const poLines = d.lines.map(l => ({ ...l, name: l.item_name }))
  const given = new Map()
  for (const l of input.lines || []) {
    const line = pickPoLine(poLines, l.item, 'line on ' + itsNo(d))
    given.set(line.id, l)
  }
  // The card says what is saved: a line Not delivered has none received, whatever number was given with it.
  const lines = poLines.map(line => {
    const g = given.get(line.id)
    if (g) {
      return { line, received: arrivedQty(g.received, g.status), status: g.status || receiveStatusFor(line.qty, g.received), note: g.note ?? null }
    }
    // A delivery booked in before keeps what was recorded for lines not mentioned.
    if (line.received_qty != null) return { line, received: arrivedQty(line.received_qty, line.receive_status), status: line.receive_status || 'ok', note: line.receive_note ?? null }
    return { line, received: line.qty, status: 'ok', note: null }
  })
  // A correction keeps the check's answers, its temperatures, what was done and the notes, but what is said
  // again: the form on the page opens with them (startForm()). One of a delivery nothing had come of starts new.
  const came = poLines.some(l => Number(l.received_qty) > 0)
  const corrects = d.status === 'received' && came
  const was = corrects ? d.delivery_check : null, temps = corrects ? tempsOf(d) : {}
  const said = {
    packaging_ok: input.packaging_ok ?? was?.packaging_ok ?? true,
    damage_ok:    input.damage_ok ?? was?.damage_ok ?? true,
    quality_ok:   input.quality_ok ?? was?.quality_ok ?? true,
    accepted:     input.accepted ?? was?.accepted ?? true,
    chilled_temp_c: input.chilled_temp_c ?? temps.chilled ?? undefined,
    frozen_temp_c:  input.frozen_temp_c ?? temps.frozen ?? undefined,
    corrective_action: (input.corrective_action ?? was?.corrective_action) || null,
    notes:        (input.notes ?? (corrects ? d.receive_notes : null)) || null,
  }
  const { chilled, frozen, failed, problem } = checksOf(said, lines.filter(l => l.received > 0).map(l => ({ name: l.line.item_name, storage: l.line.storage })))
  const warnings = [
    ...(corrects ? ['Already booked in: this corrects it. What you don\'t say again stays as it was.']
      : d.status === 'received' ? ['Already booked in: this replaces what was recorded.'] : []),
    ...(problem && !said.corrective_action ? ['Add what was done about it (a corrective action).'] : []),
  ]
  // A correction keeps the day of the check it corrects, but one of a delivery nothing had come of yet.
  const date = input.date || (came && d.delivery_check?.delivery_date) || venueToday(venue)
  if (date > venueToday(venue)) throw new ToolError('That date is in the future.', 422)
  return { d, lines, said, corrects, chilled, frozen, failed, problem, warnings, date }
}

/**
 * A return to the supplier (inventory phase 9b): the delivery (by its number,
 * else the supplier's latest booked in at the venue), what of it can go back
 * (GET /api/purchasing/pos/:id/returns: the route's own figures and prefill),
 * the lines by name or code, checked by returnLinesProblem() (the route's rule).
 */
async function returnPlan(ctx, input) {
  let d
  if (input.po) d = await findPo(ctx, input.po)
  else if (input.supplier) {
    const venue = await venueFor(ctx, input.venue)
    const sups = await callApi(ctx, 'GET', '/api/purchasing/venues/' + venue.id + '/suppliers?all=1')
    const s = pickSupplier(sups, input.supplier)
    const [last] = await callApi(ctx, 'GET', '/api/purchasing/pos?venue_id=' + venue.id + '&supplier_id=' + s.id + '&status=received&limit=1')
    if (!last) throw new ToolError('There is no delivery from ' + s.name + ' booked in at ' + venue.name + '. Use purchase_orders to find it.', 404)
    d = await callApi(ctx, 'GET', '/api/purchasing/pos/' + last.id)
  } else throw new ToolError('Which delivery? Give the order\'s number (order 12) or the supplier.', 422)
  if (d.status !== 'received') {
    throw new ToolError(itsName(d) + ' isn\'t booked in (it is ' + PO_STATUSES[d.status].toLowerCase() + '), so nothing can go back from it yet.', 409)
  }
  const r = await callApi(ctx, 'GET', '/api/purchasing/pos/' + d.id + '/returns')
  const left = r.lines.filter(l => l.left > 0)
  if (!left.length) throw new ToolError('Everything that arrived on ' + itsNo(d) + ' is already going back.', 409)
  let lines
  if (input.lines?.length) {
    const named = left.map(l => ({ ...l, name: l.item_name }))
    lines = input.lines.map(g => {
      const line = pickPoLine(named, g.item, 'line of ' + itsNo(d) + ' that can go back')
      return { line, qty: g.packs ?? line.left, reason: g.reason, note: g.note?.trim() || null }
    })
  } else {
    lines = left.filter(l => l.prefill).map(l => ({ line: l, qty: l.prefill.qty, reason: l.prefill.reason, note: l.prefill.note }))
    if (!lines.length) throw new ToolError('Nothing on ' + itsNo(d) + ' was booked in as damaged or substituted: say which items go back and why.', 422)
  }
  const body = {
    lines: lines.map(l => ({ po_line_id: l.line.id, qty: l.qty, reason: l.reason, note: l.note })),
    note: input.note?.trim() || null,
    ...(input.with_delivery && r.received_at ? { returned_at: new Date(r.received_at).toISOString() } : {}),
  }
  const problem = returnLinesProblem(body.lines, r.lines)
  if (problem) throw new ToolError(problem + '.', 422)
  const totals = r.show_prices ? returnTotals(lines.map(l => ({ qty: l.qty, price: l.line.price, vat_rate: l.line.vat_rate }))) : null
  return { d, lines, body, prices: !!r.show_prices, totals }
}
