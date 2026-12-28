// src/routes/purchasing.js
//
// Ordering from suppliers (migration 153), mounted at /api/purchasing:
//
//   lists   order lists (any mix of suppliers) with a par per venue —
//           purchasing_setup.
//   orders  a venue filling in a list (draft, saved as it's typed), then
//           submitted: split into one purchase order per supplier, each with
//           its delivery date. Filling in and sending for approval need
//           Purchasing Use or more (canDraft, 29 Nov 2026); placing needs
//           Order approval, or Manage up to the group's value
//           (place_up_to, migration 408). Others send the order for
//           approval instead (status requested, migration 180; requested_by
//           is the PIN person on a shared device): a second person changes
//           it, places it, splits it into a second order for another day, or
//           sends it back.
//   pos     purchase orders: send (email through the venue's provider, or
//           print / Excel / PDF and mark sent), edit before sending, cancel,
//           split into a second order for another day, receive (quantities,
//           shortages, temperatures), which writes the H&S delivery check.
//           Changing what is ordered (quantities, cancel, split) needs
//           Order approval. Receiving can apply an invoice Pepper read
//           (migration 197, routes/documentRead.js): invoice prices on the
//           lines, lines added for what arrived but wasn't ordered; then
//           POST /pos/:id/price-list updates the supplier prices from it
//           (Supplier orders setup manage).
//   no order  a delivery booked in without a purchase order (POST
//           /venues/:venueId/deliveries, migration 238), when Purchasing
//           settings (GET / PUT /settings) let the caller: a purchase order
//           (no_order) is made received at once, its lines what arrived.
//   basket  a supplier's basket (their website's basket or quick order,
//           pasted or as a file) compared with an order and applied to it
//           (POST /orders/:id/reconcile): matched by the supplier's codes.
//   suggest the order form's Suggest (POST /orders/:id/suggest, inventory
//           phase 9a, migration 320): one supplier's lines worked out from
//           the stock area's forecast (services/stockForecastSvc.js
//           suggestFor(), the rule shared/forecast.js), kept on each line
//           beside what is then ordered; the quantities change only when
//           the person OKs them. Needs Stock view (it reads on hand).
//           suggested_by is the person as the stock documents keep them
//           (stockPerson(): the PIN person on a shared device).
//   stock   a supplier price out of stock until a date (PUT
//           /quotes/:id/stock, migration 234): anyone who orders (Use too,
//           since 26 Dec 2026), approves or keeps the catalogue may record
//           what the supplier said.
//           Orders and purchase orders for a day before it say so; nothing
//           moves to another price by itself. Whoever orders at a venue with
//           an order it catches is told (tellOutOfStock()), and a line swaps
//           to an item set to stand in for it in one tap (POST
//           /orders/:id/swap, inventory.substitutes, migration 410).
//
// Restaurant staff see prices only with purchasing_setup view. Every query
// filters tenant_id itself.

import { createHash } from 'node:crypto'
import { z }          from 'zod'
import { stampOf } from '../services/stamp.js'
import { basketFromFile } from '../services/basketFile.js'
import { withTenant } from '../config/db.js'
import { permissionAtLeast } from '../config/modules.js'
import { requireAuth, requirePermission, requireAnyPermission, permissionLevel, permissionLevels } from '../middleware/auth.js'
import { askingDevice, nobodySwitchedIn, whoDid } from '../middleware/sharedDevice.js'
import { httpError }  from '../middleware/error.js'
import { fireRulesLater } from '../ai/ruleRunner.js'
import {
  fitQty, packsToPar, packLabel, quotePrice, outOfStock, dayText as stockDay, orderTotals, receiveStatusFor, arrivedQty, asShown, deliveryTempOk, orderNo, orderNoIn, fmtNum,
  DELIVERY_TEMP_MAX, RECEIVE_STATUSES, deliveryDateChoices, packBaseQty, UNITS, splitProblem, deliveryDayProblem, deadlinePassed, orderDay, orderDue, chooseQuote, convertQty, leftProblem,
  basketFromText, mergeBasket, basketDiff, nearCodes, BASKET_MAX_ROWS, nowAt, addDays,
  PRICES_MODULE, seesPurchasingPrices, parModeOf, parStock, noOrderWho,
} from '../../../shared/procurement.js'
import { loadStockOnHand, stockPerson } from '../services/stockSvc.js'
import { suggestFor, loadIncoming } from '../services/stockForecastSvc.js'
import { suppliedTo } from '../services/stockKitchenSvc.js'
import { deliveryAfter, arrivingBefore } from '../../../shared/forecast.js'
import { venueToday } from '../services/stockUsageSvc.js'
import { priceChanged, creepBefore, firesCostAlerts } from '../services/priceCreepSvc.js'
import { allergensChanged } from '../services/allergenCheckSvc.js'
import { queuePoEmail, dropPoEmails, assertNotSending, kickPoEmails } from '../services/poEmailSvc.js'
import { tellPeople } from '../services/notices.js'
import { returnedOnPo } from '../services/purchaseReturnsSvc.js'
import { invoiceChecks } from '../services/invoiceMatchSvc.js'
import { chargedFor } from '../../../shared/invoiceMatch.js'
import { returnNumberLabel } from '../../../shared/returns.js'
import {
  resolveQuotes, loadItemQuotes, loadQuotesById, quoteView, loadVenue, venueNow, loadSuppliersForVenue, createPurchaseOrder,
  loadPo, loadPoLines, poFile, loadSentDetails, emailStatus, nextPoNumber, judgeFirstSend,
  invoiceView, codeTaken, codeTakenError,
  RECEIVE_WITHOUT_ORDER, loadPurchasingSettings, mayReceiveWithoutOrder, withoutOrderRefusal,
} from '../services/purchasingSvc.js'

const uuid = z.string().uuid()
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const qtyNum = z.number().min(0).max(100000)
const optText = (max = 2000) => z.string().trim().max(max).nullable().optional()
  .transform(v => (v === undefined ? undefined : v || null))

const canSetupView   = requirePermission('purchasing_setup', 'view')
const canSetup       = requirePermission('purchasing_setup', 'manage')
// How long an invoice read for a delivery waits For review (GET /invoices/waiting).
const INVOICE_WAIT_DAYS = 14
const canRead        = requireAnyPermission(['purchasing', 'purchasing_setup', 'purchasing_approve'], 'view')
// Filling in an order and sending it for approval: Purchasing Use or more (29 Nov 2026,
// the owner's decision). A request waiting for approval is changed only by an approver
// (assertEditable()), so the routes that change an order's lines let an approver in too.
const canDraft       = requirePermission('purchasing', 'use')
const canDraftOrApprove = requireAnyPermission(['purchasing', 'purchasing_approve'], 'use')
// Sending purchase orders, booking deliveries in and the purchase-order side: Manage.
const canApprove     = requirePermission('purchasing_approve', 'manage')
const canOrderOrApprove = requireAnyPermission(['purchasing', 'purchasing_approve'], 'manage')
// Recording that a supplier is out: whoever fills in orders too (the owner's decision, 26 Dec 2026).
// Only Supplier orders has a Use level, so the other two still mean Manage.
const canMarkStock   = requireAnyPermission(['purchasing', 'purchasing_approve', 'purchasing_setup'], 'use')

const MONEY_FIELDS = ['subtotal', 'vat', 'delivery_charge', 'total']

async function showPrices(req) {
  return seesPurchasingPrices(await permissionLevel(req, PRICES_MODULE))
}

/** Who a change is recorded as: the PIN person on a shared device, else the account. Ask before the transaction (stockPerson() has its own). */
const by = async req => (await stockPerson(req)).by

/**
 * What the caller may do with orders: fill them in and send them for approval
 * (Purchasing Use or more), approve them, see prices. `by` is who asks for
 * approval, and `ids` who the caller is when a request is theirs to take back:
 * the PIN person on a shared device, else the account (stockPerson()).
 * `pinNext`: a read on a shared device with nobody switched in, shown to
 * whoever gives their PIN next (nobodySwitchedIn()).
 */
async function accessOf(req) {
  const [lv, person, device] = await Promise.all([
    permissionLevels(req, ['purchasing', 'purchasing_approve', 'purchasing_setup', 'stock']),
    stockPerson(req),
    askingDevice(req),
  ])
  return {
    order: permissionAtLeast(lv.purchasing, 'use'),
    // On hand, on order and usage beside each line (inventory phase 5) need Stock view.
    stock: permissionAtLeast(lv.stock, 'view'),
    approve: lv.purchasing_approve === 'manage',
    // May place an order up to the group's value without approval (purchasing_settings.place_up_to).
    manage: lv.purchasing === 'manage',
    device,
    prices: seesPurchasingPrices(lv[PRICES_MODULE]),
    by: person.by,
    ids: person.ids,
    pinNext: nobodySwitchedIn(req),
  }
}

const NOT_APPROVER = 'Only someone with Order approval can do that. Send the order for approval instead.'

async function checkVenues(tx, tenantId, ids) {
  if (!ids?.length) return
  const rows = await tx`SELECT id FROM venues WHERE id = ANY(${ids}::uuid[]) AND tenant_id = ${tenantId}`
  if (rows.length !== new Set(ids).size) throw httpError(404, 'Venue not found')
}

async function checkItems(tx, tenantId, ids) {
  if (!ids?.length) return
  const rows = await tx`SELECT id FROM inv_items WHERE id = ANY(${ids}::uuid[]) AND tenant_id = ${tenantId}`
  if (rows.length !== new Set(ids).size) throw httpError(404, 'Item not found')
  await noBatches(tx, tenantId, ids)
}

/** A prep recipe kept as stock (migration 414) is made, never ordered or delivered. */
async function noBatches(tx, tenantId, ids) {
  const [b] = await tx`SELECT name FROM inv_items WHERE id = ANY(${ids}::uuid[]) AND tenant_id = ${tenantId} AND prep_recipe_id IS NOT NULL LIMIT 1`
  if (b) throw httpError(422, b.name + ' is a prep batch you make: log it on Stock, Prep', { code: 'prep_batch' })
}

async function ownList(tx, tenantId, id) {
  const [l] = await tx`SELECT * FROM order_lists WHERE id = ${id} AND tenant_id = ${tenantId}`
  if (!l) throw httpError(404, 'Order list not found')
  return l
}

async function ownOrder(tx, tenantId, id, { lock = false } = {}) {
  const [o] = lock
    ? await tx`SELECT * FROM supply_orders WHERE id = ${id} AND tenant_id = ${tenantId} FOR UPDATE`
    : await tx`SELECT * FROM supply_orders WHERE id = ${id} AND tenant_id = ${tenantId}`
  if (!o) throw httpError(404, 'Order not found')
  return o
}

function draftOnly(order) {
  if (order.status === 'requested') throw httpError(409, 'This order is waiting for approval')
  if (order.status !== 'draft') throw httpError(409, 'This order has already been sent to suppliers')
}

/**
 * Who may change an order's lines and notes, or delete it: a draft anyone
 * who orders, a request waiting for approval only an approver.
 */
function assertEditable(order, who) {
  if (order.status === 'draft') {
    if (!who.order) throw httpError(403, 'You can see orders but not fill them in')
    return
  }
  if (order.status === 'requested') {
    if (!who.approve) throw httpError(403, 'This order is waiting for approval: only someone with Order approval can change it')
    return
  }
  throw httpError(409, 'This order has already been sent to suppliers')
}

/**
 * What the caller may do with this order (the screens show only these).
 * Take it back is the person who asked, or an approver. On a shared device
 * with nobody switched in (who.pinNext) the person who gives their PIN next
 * may be the one who asked, so it is offered there when the request was sent
 * from that device (requested_device_id); the withdraw itself is made with
 * their PIN and judged on them. Someone with Purchasing Manage and no approval
 * may place a draft up to the group's order value (mayPlace()): ctx = {
 * limit, total } where the caller knows them.
 */
function orderActions(order, who, ctx = null) {
  const draft = order.status === 'draft'
  const requested = order.status === 'requested'
  const asker = who.pinNext ? !!order.requested_device_id && order.requested_device_id === who.device
    : !!order.requested_by && who.ids.includes(order.requested_by)
  return {
    can_edit:     (draft && who.order) || (requested && who.approve),
    can_request:  draft && who.order && !who.approve,
    can_place:    (draft && who.order && (who.approve || mayPlace(who, ctx))) || (requested && who.approve),
    can_return:   requested && who.approve,
    can_split:    requested && who.approve,
    can_details:  requested && who.approve,
    can_withdraw: requested && (who.approve || (who.order && asker)),
    can_delete:   (draft && who.order) || (requested && who.approve),
  }
}

/** Whether an order's value lets someone without approval place it: Purchasing Manage, a value set, and not over it. */
const mayPlace = (who, ctx) => !!who.manage && ctx?.limit != null && ctx.total > 0 && ctx.total <= ctx.limit + 1e-9

/** An order's value: its lines ex VAT after minimums and steps, delivery charges apart. lines: [{ qty, quote }]. */
const orderValue = (lines, venueId) => orderTotals(lines.map(l => ({ price: quotePrice(l.quote, venueId), qty: fitQty(l.qty, l.quote), vat_rate: 0 }))).subtotal

/**
 * A request's supplier_options with an approver's changes: { [supplier_id]: { delivery_date, notes, agreed,
 * asked_date, day_set_by, day_set_at } }. A new day is checked as ordering checks it (checkDeliveryDay());
 * asked_date is the day the request asked for, kept while the day is another one. changes: OrderDetailsBody's suppliers.
 */
async function changedOptions(tx, tenantId, o, changes, who) {
  if (o.status !== 'requested') throw httpError(409, 'The delivery days of an order being filled in are picked in its review')
  const on = new Set((await tx`
    SELECT DISTINCT q.supplier_id FROM supply_order_lines l
      JOIN inv_quotes q ON q.id = l.quote_id AND q.tenant_id = l.tenant_id
     WHERE l.order_id = ${o.id} AND l.tenant_id = ${tenantId} AND l.qty > 0`).map(r => r.supplier_id))
  const ids = Object.keys(changes)
  if (ids.some(id => !on.has(id))) throw httpError(422, 'Nothing on this order comes from that supplier any more. Look at the order again.', { code: 'order_changed' })
  const venue = await loadVenue(tx, tenantId, o.venue_id)
  const suppliers = await loadSuppliersForVenue(tx, tenantId, venue, ids)
  const now = venueNow(venue)
  const [{ at }] = await tx`SELECT now() AS at`
  const out = { ...(o.supplier_options || {}) }
  for (const sid of ids) {
    const s = suppliers[sid]
    const c = changes[sid]
    const next = { ...(out[sid] || {}) }
    if (c.delivery_date) {
      const before = next.delivery_date === c.delivery_date ? next.agreed : null
      const problem = checkDeliveryDay(s, c.delivery_date, now, c.agreed || !!before)
      const asked = next.asked_date || next.delivery_date
      const agreed = !problem ? null : before && c.agreed_with === undefined ? before : dayAgreed(problem, who.by, c.agreed_with)
      delete next.asked_date
      delete next.agreed
      Object.assign(next, {
        delivery_date: c.delivery_date, day_set_by: who.by, day_set_at: at,
        ...(asked && asked !== c.delivery_date ? { asked_date: asked } : {}), ...(agreed ? { agreed } : {}),
      })
    }
    if (c.notes !== undefined) next.notes = c.notes
    out[sid] = next
  }
  return out
}

async function ownPo(tx, tenantId, id, { lock = false } = {}) {
  const [po] = lock
    ? await tx`SELECT * FROM purchase_orders WHERE id = ${id} AND tenant_id = ${tenantId} FOR UPDATE`
    : await tx`SELECT * FROM purchase_orders WHERE id = ${id} AND tenant_id = ${tenantId}`
  if (!po) throw httpError(404, 'This order isn\'t here any more')
  return po
}

/**
 * Refuses a delivery day the supplier can't make (deliveryDayProblem(), the
 * rule the screens show): a past day always; a day they don't deliver, or
 * whose order deadline has passed, unless the person says it was agreed
 * with the supplier (`agreed`). s: loadSuppliersForVenue()'s supplier.
 * -> the problem that was agreed, or null when the day needed no agreeing.
 */
function checkDeliveryDay(s, date, now, agreed) {
  const p = deliveryDayProblem(s, date, now, s.name)
  if (!p) return null
  if (p.code !== 'past' && agreed) return deliveryDayProblem(s, date, now, s.name, { dated: true })
  throw httpError(422, p.code === 'past' ? p.message : `${p.message}. Pick another day, or say it was agreed with ${s.name}.`,
    { code: 'delivery_day', problem: p.code, supplier_id: s.id, delivery_date: date })
}

/**
 * What is kept on a purchase order about its delivery day (migration 407):
 * who said it was agreed, when, who agreed it at the supplier, and what was
 * agreed to (checkDeliveryDay()'s problem); all empty for an ordinary day.
 */
const dayAgreed = (problem, by, name) => ({
  day_agreed_by: problem ? by : null, day_agreed_at: problem ? new Date() : null,
  day_agreed_with: problem ? name || null : null, day_agreed_for: problem ? problem.message : null,
})

/** Moving part of a line to another order must leave both parts orderable (splitProblem()). */
function checkSplitQty(name, total, moved, quote) {
  const p = splitProblem(total, moved, quote)
  if (p) throw httpError(422, `${name}: ${p}. Move all of it, none of it, or another amount.`, { code: 'split_qty' })
}

function hideMoney(row, prices) {
  if (prices) return row
  const out = { ...row }
  for (const k of MONEY_FIELDS) delete out[k]
  return out
}

function supplierView(s, prices) {
  if (!s) return null
  const { min_order, delivery_charge, ...rest } = s
  return prices ? s : rest
}

// ── Order lists ─────────────────────────────────────────────────

async function listItems(tx, tenantId, listId) {
  return tx`
    SELECT li.id AS list_item_id, li.item_id, li.sort_order, i.name, i.base_unit, i.storage, i.is_active, i.code,
           i.category_id, c.name AS category_name, c.sort_order AS category_sort,
           COALESCE((SELECT jsonb_object_agg(p.venue_id::text, p.par_base::float8)
                       FROM order_list_pars p WHERE p.list_item_id = li.id AND p.tenant_id = ${tenantId}), '{}'::jsonb) AS pars
      FROM order_list_items li
      JOIN inv_items i ON i.id = li.item_id AND i.tenant_id = ${tenantId}
      LEFT JOIN inv_categories c ON c.id = i.category_id AND c.tenant_id = ${tenantId}
     WHERE li.list_id = ${listId} AND li.tenant_id = ${tenantId}
     ORDER BY li.sort_order, lower(i.name)
  `
}

async function loadList(tx, tenantId, id) {
  const list = await ownList(tx, tenantId, id)
  const venues = await tx`SELECT venue_id FROM order_list_venues WHERE list_id = ${id} AND tenant_id = ${tenantId}`
  const items = await listItems(tx, tenantId, id)
  const { picks } = await resolveQuotes(tx, tenantId, null, items.map(i => i.item_id))
  return {
    ...list,
    venue_ids: venues.map(v => v.venue_id),
    items: items.map(i => ({ ...i, quote: quoteView(picks.get(i.item_id)?.quote, null, true) })),
  }
}

// ── Restaurant orders ───────────────────────────────────────────

// A supplier price out of stock until a date (migration 234); until null =
// back in stock (clears the note and who marked it too).
const StockBody = z.object({
  until: date.nullable(),
  note:  optText(500),
})

// How far ahead an out of stock date may be.
const STOCK_DAYS_MAX = 366

const ReconcileBody = z.object({
  supplier_id:    uuid,
  text:           z.string().max(200_000).optional(),
  file:           z.string().max(4_000_000).optional(),
  // Each by its code, its product's name, or both.
  rows:           z.array(z.object({ code: z.string().trim().max(100).optional(), name: z.string().trim().max(300).optional(), pack: z.string().trim().max(100).optional(), qty: qtyNum })
    .refine(r => r.code || r.name, { message: 'Give a code or a product name', path: ['code'] })).max(BASKET_MAX_ROWS).optional(),
  // Which price a person said an asked-about line is (basketDiff()'s key).
  picks:          z.array(z.object({ key: z.string().min(1).max(600), quote_id: uuid })).max(BASKET_MAX_ROWS).optional(),
  // The look's stamp: 409 when what would change isn't what was shown any more.
  stamp:          z.string().max(64).optional(),
  remove_missing: z.boolean().optional(),
  dry_run:        z.boolean().optional(),
})

/** The live prices whose supplier code is a slip or two from what was typed, one an item. */
async function nearInCatalogue(tx, tenantId, search, supplierId) {
  if (search.length < 3) return []
  const quotes = await tx`
    SELECT q.id, q.item_id, q.supplier_code, true AS live
      FROM inv_quotes q
      JOIN inv_items i ON i.id = q.item_id AND i.tenant_id = ${tenantId} AND i.is_active AND i.prep_recipe_id IS NULL
      JOIN suppliers s ON s.id = q.supplier_id AND s.tenant_id = ${tenantId} AND s.is_active
     WHERE q.tenant_id = ${tenantId} AND q.is_active AND btrim(COALESCE(q.supplier_code, '')) <> ''
       ${supplierId ? tx`AND q.supplier_id = ${supplierId}` : tx``}
     ORDER BY q.id`
  return nearCodes(search, quotes).filter((q, i, l) => l.findIndex(x => x.item_id === q.item_id) === i)
}

/**
 * An order's lines with a quantity, each with the price it is on (the one
 * it is pinned to whatever its state, else the venue's usual one), as
 * basketDiff() takes them.
 */
async function orderBasketLines(tx, tenantId, order) {
  const rows = await tx`
    SELECT sl.item_id, sl.quote_id, sl.qty::float8 AS qty, i.name AS item_name
      FROM supply_order_lines sl JOIN inv_items i ON i.id = sl.item_id AND i.tenant_id = ${tenantId}
     WHERE sl.order_id = ${order.id} AND sl.tenant_id = ${tenantId} AND sl.qty > 0
  `
  const pinned = await loadQuotesById(tx, tenantId, [...new Set(rows.map(r => r.quote_id).filter(Boolean))])
  const loose = rows.filter(r => !r.quote_id || !pinned.has(r.quote_id)).map(r => r.item_id)
  const { picks } = loose.length ? await resolveQuotes(tx, tenantId, order.venue_id, loose) : { picks: new Map() }
  return rows.map(r => ({
    item_id: r.item_id, item_name: r.item_name, qty: r.qty,
    quote: pinned.get(r.quote_id) || picks.get(r.item_id)?.quote || null,
  }))
}

/**
 * Everything the order form needs: list items + extra lines, quotes,
 * suppliers, the request (who asked, for which days, what they asked for)
 * and what the caller may do with it (`who` from accessOf()).
 */
async function loadOrder(tx, tenantId, order, who) {
  const prices = who.prices
  const venue = await loadVenue(tx, tenantId, order.venue_id)
  const listed = order.list_id ? await listItems(tx, tenantId, order.list_id) : []
  const lines = await tx`
    SELECT l.item_id, l.quote_id, l.qty::float8 AS qty, l.instead_of, w.name AS instead_name FROM supply_order_lines l
      LEFT JOIN inv_items w ON w.id = l.instead_of AND w.tenant_id = l.tenant_id
     WHERE l.order_id = ${order.id} AND l.tenant_id = ${tenantId}
  `
  const suggestions = await loadSuggestions(tx, tenantId, order.id)
  const suggestionBy = new Map((who.stock ? suggestions : []).map(s => [s.item_id, s]))
  const lineBy = new Map(lines.map(l => [l.item_id, l]))
  const now = venueNow(venue)
  const listedIds = new Set(listed.map(i => i.item_id))
  const extraIds = lines.map(l => l.item_id).filter(id => !listedIds.has(id))
  const extra = extraIds.length ? await tx`
    SELECT i.id AS item_id, i.name, i.base_unit, i.storage, i.is_active, i.code, c.name AS category_name,
           c.sort_order AS category_sort
      FROM inv_items i LEFT JOIN inv_categories c ON c.id = i.category_id AND c.tenant_id = ${tenantId}
     WHERE i.id = ANY(${extraIds}::uuid[]) AND i.tenant_id = ${tenantId}
  ` : []
  const rows = [
    ...listed.filter(i => i.is_active || lineBy.has(i.item_id)).map(i => ({ ...i, on_list: true })),
    ...extra.map(i => ({ ...i, on_list: false, pars: {} })),
  ]
  const ids = rows.map(r => r.item_id)
  const { picks, quotes } = await resolveQuotes(tx, tenantId, venue.id, ids)
  // What a central kitchen supplies here is asked for from it: said on its line, with no usual amount to fill in
  // (here or by Pepper's fill_to_par). It can still be typed in.
  const fromKitchen = await suppliedTo(tx, tenantId, venue.id, ids)
  // Prices lines are pinned to that are no longer offered (switched off,
  // or their supplier is): such a line says so instead of moving.
  const goneIds = lines.filter(l => l.qty > 0 && l.quote_id && !(quotes.get(l.item_id) || []).some(q => q.id === l.quote_id)).map(l => l.quote_id)
  const goneBy = await loadQuotesById(tx, tenantId, [...new Set(goneIds)])
  const last = ids.length ? await tx`
    SELECT DISTINCT ON (l.item_id) l.item_id, l.qty::float8 AS qty, l.pack_label, po.delivery_date::text AS delivery_date
      FROM purchase_order_lines l
      JOIN purchase_orders po ON po.id = l.po_id AND po.tenant_id = ${tenantId}
     WHERE l.tenant_id = ${tenantId} AND po.venue_id = ${venue.id} AND po.status <> 'cancelled' AND NOT po.no_order
       AND l.item_id = ANY(${ids}::uuid[]) AND l.qty > 0
     ORDER BY l.item_id, po.created_at DESC
  ` : []
  const lastBy = new Map(last.map(l => [l.item_id, l]))
  // What can be ordered instead of each, with who sells it here (inventory.substitutes).
  const stand = await loadSubstitutes(tx, tenantId, venue.id, ids)
  const supplierIds = [...new Set([...[...quotes.values()].flat(), ...[...stand.values()].flatMap(l => l.flatMap(s => s.quotes))].map(q => q.supplier_id))]
  const suppliers = supplierIds.length ? await loadSuppliersForVenue(tx, tenantId, venue, supplierIds) : {}
  const suggestedFor = suggestedDays(suggestions, order, suppliers, now)
  // The day each supplier's order is for: the one last suggested for, the one it asks for, else its next delivery.
  const dayFor = sid => orderDay({ suggested: suggestedFor[sid], asked: order.supplier_options?.[sid]?.delivery_date, next: suppliers[sid]?.next_delivery }, now.date)
  // What is on its way counts when it comes before the delivery after that one.
  const afterOf = id => {
    const line = lineBy.get(id)
    const q = (quotes.get(id) || []).find(x => x.id === line?.quote_id) || picks.get(id)?.quote
    const day = q && suppliers[q.supplier_id] ? dayFor(q.supplier_id) : null
    return day ? deliveryAfter(suppliers[q.supplier_id], day) : null
  }
  const stock = await orderStock(tx, tenantId, venue, order, ids, now.date, afterOf)
  // Up to par takes what is on hand off the par, and on hand needs Stock view: without it this form orders
  // the par as it is (par_mode 'order'), so par_packs, Fill to par, the Par button and Pepper's fill_to_par
  // all fill the one figure, and none of them tells what is on hand. par_mode_venue is the venue's own.
  const parMode = who.stock ? stock.mode : 'order'
  const [list] = order.list_id ? await tx`SELECT name FROM order_lists WHERE id = ${order.list_id} AND tenant_id = ${tenantId}` : []
  // Purchase orders still open at the venue from these suppliers, so placing
  // can ask first when one is already going for the same day.
  const openPos = supplierIds.length && order.status !== 'submitted' ? await tx`
    SELECT id, number, status, supplier_id, delivery_date::text AS delivery_date FROM purchase_orders
     WHERE tenant_id = ${tenantId} AND venue_id = ${venue.id} AND supplier_id = ANY(${supplierIds}::uuid[])
       AND status IN ('to_send', 'sent') AND delivery_date >= ${now.date}::date
     ORDER BY delivery_date, number
  ` : []
  // Every order still to come at the venue with what is on it, so placing one much like it says so (similarOrders()).
  const coming = order.status !== 'submitted' ? await tx`
    SELECT po.id, po.number, po.supplier_id, s.name AS supplier_name, po.delivery_date::text AS delivery_date,
           jsonb_agg(jsonb_build_object('item_id', l.item_id, 'base', (l.qty * l.pack_base_qty)::float8)) AS items
      FROM purchase_orders po
      JOIN suppliers s ON s.id = po.supplier_id AND s.tenant_id = po.tenant_id
      JOIN purchase_order_lines l ON l.po_id = po.id AND l.tenant_id = po.tenant_id AND l.item_id IS NOT NULL
     WHERE po.tenant_id = ${tenantId} AND po.venue_id = ${venue.id} AND po.status IN ('to_send', 'sent') AND NOT po.no_order
       AND po.delivery_date BETWEEN ${now.date}::date - 1 AND ${now.date}::date + 62
     GROUP BY po.id, s.name
     ORDER BY po.delivery_date, po.number LIMIT 60
  ` : []

  const asked = order.requested_lines || null
  const items = rows.map(r => {
    const line = lineBy.get(r.item_id)
    const all = quotes.get(r.item_id) || []
    const pick = picks.get(r.item_id)
    const qty = line?.qty ?? 0
    // A line with a quantity stays on the price it was filled in on.
    const pinned = line?.quote_id ? all.find(q => q.id === line.quote_id) || null : null
    const goneQuote = qty > 0 && line?.quote_id && !pinned ? goneBy.get(line.quote_id) || null : null
    const chosen = goneQuote ? null : pinned || pick?.quote || null
    const gone = goneQuote
      ? { why: goneQuote.supplier_active === false ? 'supplier_off' : 'price_off', quote: quoteView(goneQuote, venue.id, prices) }
      : qty > 0 && r.is_active === false ? { why: 'item_off' } : null
    const par = fromKitchen.has(r.item_id) ? null : r.pars?.[venue.id] ?? null
    return {
      item_id: r.item_id, name: r.name, code: r.code, base_unit: r.base_unit, storage: r.storage,
      category_name: r.category_name ?? null, category_sort: r.category_sort ?? 9999,
      on_list: r.on_list, is_active: r.is_active, list_sort: r.sort_order ?? 9999,
      par_base: par,
      ...(fromKitchen.has(r.item_id) ? { kitchen_name: fromKitchen.get(r.item_id) } : {}),
      par_packs: chosen && par != null ? packsToPar(par, chosen, parStock(parMode, stock.of(r.item_id))) : null,
      ...(who.stock ? { stock: stock.of(r.item_id) } : {}),
      quote: quoteView(chosen, venue.id, prices),
      default_quote_id: pick?.quote?.id ?? null,
      quotes: all.map(q => quoteView(q, venue.id, prices)),
      qty,
      ...(gone ? { gone } : {}),
      ...(qty > 0 && line?.instead_of ? { instead_of: { item_id: line.instead_of, name: line.instead_name } } : {}),
      ...(stand.has(r.item_id) ? { substitutes: stand.get(r.item_id).flatMap(s => {
        const q = standInQuote(s, suppliers, dayFor)
        return q ? [{ item_id: s.item_id, name: s.name, quote: quoteView(q, venue.id, prices) }] : []
      }) } : {}),
      ...(asked ? { requested_qty: Number(asked[r.item_id]?.qty ?? 0) } : {}),
      last: lastBy.get(r.item_id) || null,
      // What Suggest last proposed for the line (inventory phase 9a): it reads on hand, so Stock view only.
      ...(suggestionBy.has(r.item_id) ? { suggestion: keptSuggestion(suggestionBy.get(r.item_id)) } : {}),
    }
  })
  const { place_up_to: limit } = await loadPurchasingSettings(tx, tenantId)
  const chosenOf = r => {
    const line = lineBy.get(r.item_id)
    const all = quotes.get(r.item_id) || []
    return line?.quote_id ? all.find(q => q.id === line.quote_id) || null : picks.get(r.item_id)?.quote || null
  }
  const total = orderValue(rows.map(r => ({ qty: lineBy.get(r.item_id)?.qty ?? 0, quote: chosenOf(r) })).filter(l => l.qty > 0 && l.quote), venue.id)
  return {
    id: order.id, venue_id: venue.id, venue_name: venue.name, list_id: order.list_id, list_name: list?.name ?? null,
    status: order.status, notes: order.notes, created_by: order.created_by, created_at: order.created_at,
    updated_at: order.updated_at, submitted_at: order.submitted_at, submitted_by: order.submitted_by,
    requested_by: order.requested_by, requested_at: order.requested_at,
    supplier_options: order.supplier_options || {},
    // The day Suggest was last asked about for each supplier, while it can still come: where placing starts.
    suggested_for: suggestedFor,
    returned_by: order.returned_by, returned_at: order.returned_at, return_note: order.return_note,
    split_from: order.split_from,
    show_prices: prices, today: now.date, timezone: venue.timezone || 'Europe/London',
    ...orderActions(order, who, { limit, total }),
    // Someone who may place up to the group's order value: the screen reads the order again before it offers which.
    place_up_to: !who.approve && who.manage ? limit : null,
    suppliers: Object.fromEntries(Object.entries(suppliers).map(([id, s]) => [id, supplierView(s, prices)])),
    open_pos: openPos, coming_pos: coming,
    par_mode: parMode, par_mode_venue: stock.mode, par_mode_setting: stock.setting, stock_counted: stock.counted, sees_stock: who.stock,
    items,
  }
}

/** What can be ordered instead of these items at a venue: Map item id -> [{ item_id, name, quote (its usual one), quotes }], in the order set. */
async function loadSubstitutes(tx, tenantId, venueId, itemIds) {
  const out = new Map()
  if (!itemIds.length) return out
  const rows = await tx`
    SELECT s.item_id AS of, i.id AS item_id, i.name FROM inv_substitutes s
      JOIN inv_items i ON i.id = s.substitute_item_id AND i.tenant_id = s.tenant_id AND i.is_active
      JOIN inv_items o ON o.id = s.item_id AND o.tenant_id = s.tenant_id AND o.base_unit = i.base_unit
     WHERE s.tenant_id = ${tenantId} AND s.item_id = ANY(${itemIds}::uuid[]) ORDER BY s.sort_order, i.name, i.id`
  if (!rows.length) return out
  const { picks, quotes } = await resolveQuotes(tx, tenantId, venueId, [...new Set(rows.map(r => r.item_id))])
  for (const r of rows) out.set(r.of, [...(out.get(r.of) || []), { item_id: r.item_id, name: r.name, quote: picks.get(r.item_id)?.quote || null, quotes: quotes.get(r.item_id) || [] }])
  return out
}

/** The price a stand-in is ordered on: the venue's usual one, else the first of its others the supplier can deliver that day; null when none can come. */
function standInQuote(s, suppliers, dayFor) {
  const comes = q => q && suppliers[q.supplier_id] && !outOfStock(q, dayFor(q.supplier_id))
  return comes(s.quote) ? s.quote : s.quotes.find(comes) || null
}

/** What stands in for an item on an order as it is now: [{ ...loadSubstitutes(), to (the price it would go on), comes(quote) }], those that can't come left out. */
async function standInsFor(tx, tenantId, o, itemId) {
  const venue = await loadVenue(tx, tenantId, o.venue_id)
  const stands = (await loadSubstitutes(tx, tenantId, venue.id, [itemId])).get(itemId) || []
  if (!stands.length) return []
  const now = venueNow(venue)
  const suppliers = await loadSuppliersForVenue(tx, tenantId, venue, [...new Set(stands.flatMap(s => s.quotes.map(q => q.supplier_id)))])
  const suggested = suggestedDays(await loadSuggestions(tx, tenantId, o.id), o, suppliers, now)
  const dayFor = sid => orderDay({ suggested: suggested[sid], asked: o.supplier_options?.[sid]?.delivery_date, next: suppliers[sid]?.next_delivery }, now.date)
  return stands.map(s => ({ ...s, to: standInQuote(s, suppliers, dayFor), comes: q => q && standInQuote({ quote: s.quotes.find(x => x.id === q.id), quotes: [] }, suppliers, dayFor) }))
}

/**
 * The stock beside each line of an order (inventory phase 5, docs/INVENTORY.md
 * 9): on hand at the venue now (stockOnHand() through the stock area's
 * loadStockOnHand(): the last approved count, deliveries, waste, transfers
 * and sales since), on order (placed purchase orders and transfers in not yet
 * received there, loadIncoming(), this order's own left out) in time, before
 * the delivery after the one the line is for (afterOf(itemId)), and what comes
 * later apart, used by sales over the last 7
 * days (stock_usage_days), all in the item's base unit; and the venue's par
 * mode (parModeOf(): its setting, else up to par once it has an approved
 * count). { mode, setting, counted, of(itemId) -> { on_hand, counted_at,
 * on_order, on_order_later, used_7d } }.
 */
async function orderStock(tx, tenantId, venue, order, ids, today, afterOf) {
  const [hand, incoming, used, [setting], [counted]] = await Promise.all([
    ids.length ? loadStockOnHand(tx, tenantId, { venueIds: [venue.id], itemIds: ids }) : [],
    loadIncoming(tx, tenantId, venue.id, ids, { exceptOrderId: order.id }),
    ids.length ? tx`
      SELECT item_id, sum(qty)::float8 AS qty FROM (
        SELECT item_id, qty_base AS qty FROM stock_usage_days
         WHERE tenant_id = ${tenantId} AND venue_id = ${venue.id} AND item_id = ANY(${ids}::uuid[])
           AND day BETWEEN ${today}::date - 6 AND ${today}::date
        UNION ALL
        -- What went into prep batches kept as stock (migration 414) is use too.
        SELECT x.item_id, x.qty_base FROM stock_production_items x JOIN stock_production p ON p.id = x.production_id AND p.tenant_id = x.tenant_id
         WHERE x.tenant_id = ${tenantId} AND p.venue_id = ${venue.id} AND p.undone_at IS NULL AND x.item_id = ANY(${ids}::uuid[])
           AND p.day BETWEEN ${today}::date - 6 AND ${today}::date
      ) u GROUP BY item_id` : [],
    tx`SELECT par_mode FROM stock_venue_settings WHERE tenant_id = ${tenantId} AND venue_id = ${venue.id}`,
    tx`SELECT EXISTS (SELECT 1 FROM stock_counts WHERE tenant_id = ${tenantId} AND venue_id = ${venue.id} AND status = 'approved') AS yes`,
  ])
  const handOf = new Map(hand.map(h => [h.item_id, h]))
  const usedOf = new Map(used.map(r => [r.item_id, r.qty]))
  const mode = parModeOf(setting?.par_mode ?? null, !!counted?.yes)
  return {
    mode, setting: setting?.par_mode ?? null, counted: !!counted?.yes,
    of: id => ({
      on_hand: handOf.get(id)?.on_hand ?? null, counted_at: handOf.get(id)?.counted_at ?? null,
      ...(({ in_time, later }) => ({ on_order: in_time, on_order_later: later }))(arrivingBefore(incoming.get(id), afterOf(id))), used_7d: Math.round((usedOf.get(id) || 0) * 10000) / 10000,
    }),
  }
}

/** What Suggest last proposed for each of an order's lines (supply_order_suggestions), the oldest first. */
async function loadSuggestions(tx, tenantId, orderId) {
  return tx`
    SELECT item_id, quote_id, supplier_id, basis, qty::float8 AS qty, qty_base::float8 AS qty_base,
           delivery_date::text AS delivery_date, window_to::text AS window_to, working, suggested_at, suggested_by
      FROM supply_order_suggestions
     WHERE order_id = ${orderId} AND tenant_id = ${tenantId} AND latest
     ORDER BY suggested_at`
}

/**
 * The day each supplier was last suggested for, while it can still come (its
 * order deadline hasn't passed): { [supplier_id]: day }. One suggested before the order was last sent for
 * approval gives way to the day asked for then, and one before an approver picked another day
 * (changedOptions()) to that day. orderDay() (shared/procurement.js) says which day an order is for.
 */
const suggestedDays = (suggestions, order, suppliers, now) => Object.fromEntries(suggestions
  .filter(s => suppliers[s.supplier_id] && s.delivery_date >= now.date && !deadlinePassed(suppliers[s.supplier_id], s.delivery_date, now) &&
    !(order.requested_at && new Date(s.suggested_at) < new Date(order.requested_at)) &&
    !(new Date(s.suggested_at) < new Date(order.supplier_options?.[s.supplier_id]?.day_set_at ?? 0)))
  .map(s => [s.supplier_id, s.delivery_date]))

/** A line's latest suggestion (supply_order_suggestions) as the order form shows it. */
function keptSuggestion(l) {
  const w = l.working || {}
  return {
    qty: l.qty, base: l.qty_base, quote_id: l.quote_id, basis: l.basis,
    arrives: l.delivery_date, after: l.window_to, at: l.suggested_at, by: l.suggested_by,
    summary: w.summary || null, words: w.words || [], pack_label: w.pack_label || null,
  }
}

/**
 * The order's items whose price is a supplier's (inventory phase 9a: what
 * Suggest works out): the list's active items and the lines added, each on
 * the price it is ordered on (the one its line is pinned to, else the
 * venue's usual one; a line whose pinned price is switched off is left out:
 * it waits for another price), with its par at the venue and its quantity.
 */
async function supplierLines(tx, tenantId, order, venueId, supplierId) {
  const listed = order.list_id ? await listItems(tx, tenantId, order.list_id) : []
  const lines = await tx`
    SELECT sl.item_id, sl.quote_id, sl.qty::float8 AS qty, i.name, i.base_unit, i.is_active
      FROM supply_order_lines sl JOIN inv_items i ON i.id = sl.item_id AND i.tenant_id = ${tenantId}
     WHERE sl.order_id = ${order.id} AND sl.tenant_id = ${tenantId}
  `
  const lineBy = new Map(lines.map(l => [l.item_id, l]))
  const listedIds = new Set(listed.map(i => i.item_id))
  const rows = [
    ...listed.filter(i => i.is_active).map(i => ({ item_id: i.item_id, name: i.name, base_unit: i.base_unit, par_base: i.pars?.[venueId] ?? null })),
    ...lines.filter(l => l.is_active && !listedIds.has(l.item_id)).map(l => ({ item_id: l.item_id, name: l.name, base_unit: l.base_unit, par_base: null })),
  ]
  const { picks, quotes } = await resolveQuotes(tx, tenantId, venueId, rows.map(r => r.item_id))
  const out = []
  const fromKitchen = await suppliedTo(tx, tenantId, venueId, rows.map(r => r.item_id))
  for (const r of rows) {
    if (fromKitchen.has(r.item_id)) continue // asked for from the central kitchen, never ordered as well
    const line = lineBy.get(r.item_id)
    const all = quotes.get(r.item_id) || []
    const pinned = line?.quote_id ? all.find(q => q.id === line.quote_id) || null : null
    if (line?.qty > 0 && line.quote_id && !pinned) continue
    const quote = pinned || picks.get(r.item_id)?.quote || null
    if (quote?.supplier_id !== supplierId) continue
    out.push({ ...r, quote, qty: line?.qty ?? 0 })
  }
  return out
}

/**
 * An order's lines with a quantity, each with the quote it will be ordered
 * on (the one the line is pinned to, else the venue's usual one), grouped
 * by supplier: { lines, groups: Map supplier_id -> lines }. Refuses an
 * empty order, lines no supplier sells, lines whose pinned price is no
 * longer offered (never quietly another price) and items switched off.
 */
async function orderLines(tx, tenantId, order, venue) {
  const rows = await tx`
    SELECT sl.item_id, sl.quote_id, sl.qty::float8 AS qty, i.name, i.base_unit, i.storage, i.is_active, c.name AS category_name
      FROM supply_order_lines sl
      JOIN inv_items i ON i.id = sl.item_id AND i.tenant_id = ${tenantId}
      LEFT JOIN inv_categories c ON c.id = i.category_id AND c.tenant_id = ${tenantId}
      LEFT JOIN order_list_items li ON li.list_id = ${order.list_id} AND li.item_id = sl.item_id AND li.tenant_id = ${tenantId}
     WHERE sl.order_id = ${order.id} AND sl.tenant_id = ${tenantId} AND sl.qty > 0
     ORDER BY COALESCE(c.sort_order, 9999), COALESCE(li.sort_order, 9999), lower(i.name)
  `
  if (!rows.length) throw httpError(422, 'Nothing to order yet: enter a quantity first')
  const { picks, quotes } = await resolveQuotes(tx, tenantId, venue.id, rows.map(l => l.item_id))
  const lines = []
  const groups = new Map()
  const missing = [], gone = [], off = []
  for (const l of rows) {
    if (!l.is_active) { off.push(l.name); continue }
    const q = l.quote_id
      ? (quotes.get(l.item_id) || []).find(x => x.id === l.quote_id)
      : picks.get(l.item_id)?.quote
    if (!q) { (l.quote_id ? gone : missing).push(l.name); continue }
    const line = {
      item_id: l.item_id, name: l.name, qty: l.qty, quote: q,
      item: { id: l.item_id, name: l.name, category_name: l.category_name, storage: l.storage, base_unit: l.base_unit },
    }
    lines.push(line)
    if (!groups.has(q.supplier_id)) groups.set(q.supplier_id, [])
    groups.get(q.supplier_id).push(line)
  }
  const problems = [
    gone.length && `The price picked for ${gone.join(', ')} is no longer offered: pick another (tap the pack) or take ${gone.length === 1 ? 'it' : 'them'} off`,
    off.length && `${off.join(', ')} ${off.length === 1 ? 'is' : 'are'} switched off on Items and prices: take ${off.length === 1 ? 'it' : 'them'} off the order`,
    missing.length && `No active supplier for: ${missing.join(', ')}`,
  ].filter(Boolean)
  if (problems.length) {
    throw httpError(422, problems.join('. '), { code: 'order_lines', gone_items: gone, off_items: off, missing_items: missing })
  }
  return { lines, groups }
}

/**
 * Ask for the email of new or changed purchase orders whose suppliers take
 * orders by email, in the transaction that made them; the caller kicks the
 * queue once it has committed (kickPoEmails(), never awaited: a slow or failed
 * email never holds up or loses an order). [{ id, supplier, subtotal }] ->
 * { results: per PO (queued: on its way), emails: the rows' ids }.
 */
async function askForEmails(tx, tenantId, pos, prices, by) {
  const results = [], emails = []
  for (const p of pos) {
    const r = { id: p.id, supplier_name: p.supplier.name, send_method: p.supplier.send_method, queued: false, error: null }
    if (p.supplier.min_order && p.subtotal < p.supplier.min_order) r.below_minimum = true
    if (p.supplier.send_method === 'email') {
      if (!p.supplier.email) r.error = `${p.supplier.name} has no order email address`
      else {
        // One already waiting takes the order as it is when it goes: these lines too.
        const [waiting] = await tx`SELECT id FROM purchase_order_emails WHERE po_id = ${p.id} AND tenant_id = ${tenantId} AND status = 'waiting'`
        emails.push(waiting?.id ?? (await queuePoEmail(tx, tenantId, p.id, by)).id)
        r.queued = true
      }
    }
    results.push(prices ? r : { ...r, below_minimum: undefined })
  }
  return { results, emails }
}

/** The group's people told about an order, after the change has committed and never waited for. */
function tellLater(req, what) {
  tellPeople(req.tenantId, { area: 'purchasing', url: '/purchasing', ...what })
    .catch(err => req.log.warn({ err: err?.message }, 'Order notice not sent'))
}

/**
 * The venues with an order this out of stock price catches (inventory.substitutes): a line not placed
 * yet, or an order placed and not booked in for a day before it is back.
 * An order waiting for approval is told apart: only an approver can change it.
 * [{ venue_id, item, supplier, order_id, asked, pos, stand_in }]
 */
async function outOfStockHits(tx, tenantId, q) {
  const rows = await tx`
    SELECT o.venue_id, o.id AS order_id, o.status = 'requested' AS asked, NULL::uuid AS po_id, NULL::int AS number FROM supply_order_lines l
      JOIN supply_orders o ON o.id = l.order_id AND o.tenant_id = l.tenant_id AND o.status IN ('draft', 'requested')
     WHERE l.tenant_id = ${tenantId} AND l.quote_id = ${q.id} AND l.qty > 0
    UNION ALL
    SELECT po.venue_id, NULL, false, po.id, po.number FROM purchase_order_lines l
      JOIN purchase_orders po ON po.id = l.po_id AND po.tenant_id = l.tenant_id AND po.status IN ('to_send', 'sent') AND NOT po.no_order
     WHERE l.tenant_id = ${tenantId} AND l.quote_id = ${q.id} AND l.qty > 0 AND po.delivery_date < ${q.out_of_stock_until}::date
     ORDER BY 5, 2`
  if (!rows.length) return []
  const [names] = await tx`
    SELECT i.name AS item, s.name AS supplier FROM inv_items i, suppliers s WHERE i.id = ${q.item_id} AND i.tenant_id = ${tenantId} AND s.id = ${q.supplier_id} AND s.tenant_id = ${tenantId}`
  const by = new Map()
  for (const r of rows) {
    const k = r.venue_id + (r.asked ? ':asked' : '')
    const h = by.get(k) || { venue_id: r.venue_id, asked: r.asked, ...names, quote_id: q.id, order_id: null, stand_in: null, pos: [] }
    if (r.order_id) h.order_id ||= r.order_id
    if (r.po_id && !h.pos.some(p => p.id === r.po_id)) h.pos.push({ id: r.po_id, number: r.number })
    by.set(k, h)
  }
  // The one its line would be offered: it has a price there and somebody can bring it that day.
  for (const h of by.values()) {
    if (h.order_id) h.stand_in = (await standInsFor(tx, tenantId, await ownOrder(tx, tenantId, h.order_id), q.item_id)).find(s => s.to)?.name ?? null
  }
  return [...by.values()]
}

/** What the people who order there are told. An order still being filled in can swap to what stands in for it; one already placed can't, so only the first says so. */
function outOfStockNotice(h, until) {
  const on = [h.order_id && (h.asked ? 'an order waiting for approval' : 'the order being filled in'), ...h.pos.slice(0, 3).map(p => orderNoIn(p.number)), h.pos.length > 3 && (h.pos.length - 3) + ' more'].filter(Boolean)
  return {
    venueId: h.venue_id, ...(h.asked ? { module: 'purchasing_approve', level: 'manage' } : { module: 'purchasing', level: 'use' }), tag: 'out-of-stock:' + h.quote_id + ':' + h.venue_id + (h.asked ? ':asked' : ''),
    url: h.order_id ? '/purchasing?order=' + h.order_id : '/purchasing?po=' + h.pos[0].id,
    title: `${h.item} is out of stock`,
    body: `${h.supplier} can't deliver it before ${stockDay(until)}. It is on ${on.join(', ')}.${h.order_id && h.stand_in ? ` ${h.stand_in} can go on instead.` : ''}`,
  }
}

// ── Purchase orders ─────────────────────────────────────────────

async function poList(tx, tenantId, f) {
  return tx`
    SELECT po.id, po.number, po.venue_id, v.name AS venue_name, v.timezone AS venue_timezone, po.supplier_id, s.name AS supplier_name,
           s.send_method, (s.email IS NOT NULL AND s.email <> '') AS has_email, s.phone AS supplier_phone,
           po.status, po.delivery_date::text AS delivery_date, po.created_at, po.created_by,
           po.subtotal::float8 AS subtotal, po.vat::float8 AS vat, po.delivery_charge::float8 AS delivery_charge,
           po.total::float8 AS total, po.sent_at, po.sent_via, po.sent_to, po.send_error, po.received_at, po.received_by,
           po.supply_order_id, po.requested_by, po.amended_at, po.split_from, po.supplier_ref, s.ref_required, po.no_order,
           -- The supplier's ordering settings at this venue: when an order for its day had to go.
           COALESCE(sv.cutoff_time, s.cutoff_time)::text AS cutoff_time, COALESCE(sv.lead_days, s.lead_days) AS lead_days,
           COALESCE(sv.delivery_days, s.delivery_days) AS delivery_days,
           (SELECT p2.number FROM purchase_orders p2 WHERE p2.id = po.split_from AND p2.tenant_id = ${tenantId}) AS split_from_number,
           (SELECT count(*)::int FROM purchase_order_lines l WHERE l.po_id = po.id AND l.tenant_id = ${tenantId}) AS line_count,
           (SELECT ${emailStatus(tx)} FROM purchase_order_emails e WHERE e.po_id = po.id AND e.tenant_id = ${tenantId} ORDER BY e.asked_at DESC, e.id LIMIT 1) AS email_status,
           dc.id AS delivery_check_id, dc.accepted AS delivery_accepted
      FROM purchase_orders po
      JOIN suppliers s ON s.id = po.supplier_id AND s.tenant_id = ${tenantId}
      JOIN venues v ON v.id = po.venue_id AND v.tenant_id = ${tenantId}
      LEFT JOIN supplier_venues sv ON sv.supplier_id = po.supplier_id AND sv.venue_id = po.venue_id AND sv.tenant_id = ${tenantId}
      LEFT JOIN fs_delivery_checks dc ON dc.purchase_order_id = po.id AND dc.tenant_id = ${tenantId}
     WHERE po.tenant_id = ${tenantId}
       ${f.venueId ? tx`AND po.venue_id = ${f.venueId}` : tx``}
       ${f.supplierId ? tx`AND po.supplier_id = ${f.supplierId}` : tx``}
       ${f.statuses?.length ? tx`AND po.status = ANY(${f.statuses})` : tx``}
       ${f.from ? tx`AND po.delivery_date >= ${f.from}::date` : tx``}
       ${f.to ? tx`AND po.delivery_date <= ${f.to}::date` : tx``}
       ${f.supplyOrderId ? tx`AND (po.supply_order_id = ${f.supplyOrderId} OR po.id = ANY(
           SELECT unnest(o.added_to_po_ids) FROM supply_orders o WHERE o.id = ${f.supplyOrderId} AND o.tenant_id = ${tenantId}))` : tx``}
       ${f.ids ? tx`AND po.id = ANY(${f.ids}::uuid[])` : tx``}
       ${f.q ? tx`AND (lower(po.supplier_ref) LIKE ${'%' + f.q.toLowerCase() + '%'} OR po.number::text = ${f.q.replace(/^((order|delivery)\s+|po-?)0*/i, '')}
           OR EXISTS (SELECT 1 FROM purchase_order_lines l2 WHERE l2.po_id = po.id AND l2.tenant_id = ${tenantId}
                       AND lower(l2.supplier_code) = ${f.q.toLowerCase()}))` : tx``}
     ${f.asc ? tx`ORDER BY po.delivery_date, po.number` : tx`ORDER BY po.delivery_date DESC, po.number DESC`}
     LIMIT ${f.limit || 200}
  `
}

/** A purchase order's food safety delivery check, or null. */
async function loadPoCheck(tx, tenantId, id) {
  const [check] = await tx`
    SELECT id, delivery_date::text AS delivery_date, packaging_ok, damage_ok, quality_ok, temp_ok,
           product_temp_c::float8 AS product_temp_c, items, accepted, corrective_action, notes, recorded_by, recorded_at
      FROM fs_delivery_checks WHERE purchase_order_id = ${id} AND tenant_id = ${tenantId}
  `
  return check || null
}

// A delivery check's note of each correction: who changed its answers, and when.
const FIXED_BY = 'Corrected by '
const dayText = date => new Date(date + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })

/**
 * What a delivery is booked in on, in one word: the booking-in form sends back the one it was opened on, and
 * assertAsOpened() refuses when the order was booked in, corrected or changed since. Made from what is saved,
 * not from a time: a reference typed on the order meanwhile is no reason to refuse.
 */
function bookedStamp(po, lines, check) {
  const booked = po.status === 'received'
  const facts = [
    lines.map(l => [l.id, Number(l.qty), ...(booked ? [Number(l.received_qty ?? 0), l.receive_status || '', l.receive_note || ''] : [])]).sort((a, b) => (a[0] < b[0] ? -1 : 1)),
    ...(booked ? [po.receive_notes || '', check && [check.packaging_ok, check.damage_ok, check.quality_ok, check.accepted, check.corrective_action || '', (check.items || []).map(i => i.temp_c ?? null)]] : []),
  ]
  return (booked ? 'received:' : 'open:') + createHash('sha256').update(JSON.stringify(facts)).digest('hex').slice(0, 32)
}

/** Under the order's lock: refuses a booking in from a form opened before somebody else booked it in, corrected it or changed the order (or before the caller's own last try got there: me). What is there stays. */
async function assertAsOpened(tx, tenantId, po, stamp, me) {
  if (!stamp || stamp === bookedStamp(po, await loadPoLines(tx, tenantId, po.id), await loadPoCheck(tx, tenantId, po.id))) return
  if (po.status !== 'received') throw httpError(409, 'This order was changed while you had it open. What you typed isn\'t saved: look at the order again, then book it in.', { code: 'changed_meanwhile' })
  const corrected = stamp.startsWith('received:'), did = corrected ? 'corrected' : 'booked in'
  const own = !!me && po.received_by === me
  throw httpError(409, own
    ? `This delivery is ${did} already, by you: your last try may have got there. Look at what is there now.`
    : `This delivery was ${did} while you had it open${po.received_by ? `, by ${po.received_by}` : ''}. What you typed isn't saved: look at what is there now.`,
  { code: 'booked_in', corrected, own, by: po.received_by, at: corrected ? po.updated_at : po.received_at })
}

/** Refuses an order that isn't what its review showed (shown: SubmitBody's lines; left out, anything goes). lines: orderLines()'s. */
function assertAsShown(shown, lines) {
  if (!asShown(shown, lines.map(l => ({ item_id: l.item_id, qty: l.qty, quote_id: l.quote.id })))) {
    throw httpError(409, 'This order changed while you had it open, so nothing was ordered. Look at what is on it now, then order it.', { code: 'order_changed' })
  }
}

/** Refuses to move or return part of a line whose figure isn't the one the page showed (of; left out, anything goes): a second go after a lost answer, or somebody else's. */
function assertStill(of, now, name) {
  if (of == null || Math.abs(Number(of) - Number(now)) < 0.0005) return
  throw httpError(409, `${name} is ${fmtNum(now)} now, not ${fmtNum(of)}: the order changed while you had it open, or your last try did get there. Look at it again first.`, { code: 'changed_meanwhile' })
}

/** assertStill()'s refusal for a line that isn't there at all: all of it had moved. */
const lineGone = () => httpError(409, 'A line you picked isn\'t on this order any more: it changed while you had it open, or your last try did get there. Look at it again first.', { code: 'changed_meanwhile' })

async function poDetail(tx, tenantId, id, prices) {
  const po = await loadPo(tx, tenantId, id)
  const lines = await loadPoLines(tx, tenantId, id)
  const check = await loadPoCheck(tx, tenantId, id)
  const strip = l => {
    if (prices) return l
    const { price, invoice_price, ...rest } = l
    return rest
  }
  // The supplier's delivery days at this venue, for moving or splitting it.
  const venue = await loadVenue(tx, tenantId, po.venue_id)
  const s = (await loadSuppliersForVenue(tx, tenantId, venue, [po.supplier_id]))[po.supplier_id]
  const splits = await tx`
    SELECT id, number, delivery_date::text AS delivery_date, status FROM purchase_orders
     WHERE tenant_id = ${tenantId} AND (id = ${po.split_from ?? null} OR split_from = ${id})
     ORDER BY number
  `
  return {
    ...hideMoney(po, prices),
    show_prices: prices,
    today: venueNow(venue).date,
    timezone: venue.timezone || 'Europe/London',
    // Where it goes, for the supplier's own checkout (checkoutText()).
    deliver_to: {
      name: venue.name, address_line1: venue.address_line1 ?? null, address_line2: venue.address_line2 ?? null,
      city: venue.city ?? null, postcode: venue.postcode ?? null, phone: venue.phone ?? null,
    },
    delivery_days: s?.delivery_days ?? [],
    closures: s?.closures ?? [],
    no_bank_holidays: !!s?.no_bank_holidays,
    cutoff_time: s?.cutoff_time ?? null,
    lead_days: s?.lead_days ?? 1,
    next_delivery: s?.next_delivery ?? null,
    quick_order: s?.quick_order ?? null,
    delivery_choices: s ? deliveryDateChoices(s, 8) : [],
    // The same supplier reference on another of its orders: typed twice, or one order made two times.
    ref_also_on: po.supplier_ref ? await tx`
      SELECT id, number, delivery_date::text AS delivery_date FROM purchase_orders
       WHERE tenant_id = ${tenantId} AND supplier_id = ${po.supplier_id} AND id <> ${id} AND status <> 'cancelled'
         AND lower(btrim(supplier_ref)) = lower(btrim(${po.supplier_ref}))
       ORDER BY created_at DESC, id LIMIT 3` : [],
    split_from_po: splits.find(x => x.id === po.split_from) || null,
    split_into: splits.filter(x => x.id !== po.split_from),
    lines: lines.map(strip),
    delivery_check: check,
    // For the booking-in form to send back (ReceiveBody's stamp).
    stamp: bookedStamp(po, lines, check),
    invoices: (await tx`
      SELECT *, invoice_date::text AS invoice_date FROM purchase_invoices
       WHERE po_id = ${id} AND tenant_id = ${tenantId} AND kind = 'invoice' AND applied_at IS NOT NULL
       ORDER BY applied_at
    `).map(r => { const { lines: _l, ...head } = invoiceView(r, prices); return head }),
    // Whether each invoice agrees with what came, and what it owes (shared/invoiceMatch.js).
    invoice_checks: po.status === 'received' ? await invoiceChecks(tx, tenantId, po, lines, { prices }) : [],
    price_list: prices ? await priceListRows(tx, tenantId, po, lines) : [],
  }
}

/**
 * What an applied invoice says that the price list doesn't (prices only):
 * one row per received line with an invoice price.
 *   kind 'price'   the line's supplier price differs from the invoice's
 *   kind 'new'     arrived without a supplier price (added on receipt)
 *   kind 'product' a substitute: the supplier sent another product (its
 *                  code or name differs from the ordered price's)
 * Rows the price list already agrees with aren't listed.
 */
async function priceListRows(tx, tenantId, po, lines) {
  const withInvoice = lines.filter(l => l.invoice_price != null && Number(l.received_qty) > 0 && l.item_id)
  if (!withInvoice.length) return []
  const ids = [...new Set(withInvoice.map(l => l.quote_id).filter(Boolean))]
  const quotes = ids.length ? await tx`
    SELECT q.id, q.price::float8 AS price, q.supplier_code, q.product_name, q.is_active,
           q.pack_name, q.pack_count::float8 AS pack_count, q.pack_qty::float8 AS pack_qty, q.pack_unit,
           (SELECT vp.price::float8 FROM inv_quote_venue_prices vp
             WHERE vp.quote_id = q.id AND vp.venue_id = ${po.venue_id} AND vp.tenant_id = ${tenantId}) AS venue_price
      FROM inv_quotes q WHERE q.id = ANY(${ids}::uuid[]) AND q.tenant_id = ${tenantId}
  ` : []
  const qBy = new Map(quotes.map(q => [q.id, q]))
  const same = (a, b) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase()
  const out = []
  for (const l of withInvoice) {
    const q = l.quote_id ? qBy.get(l.quote_id) : null
    const invPrice = Number(l.invoice_price)
    const base = {
      line_id: l.id, item_id: l.item_id, item_name: l.item_name, invoice_price: invPrice,
      invoice_name: l.invoice_name, invoice_code: l.invoice_code, invoice_pack: l.invoice_pack,
      vat_rate: l.invoice_vat_rate ?? Number(l.vat_rate), pack_label: l.pack_label, pack_spec: l.pack_spec || null,
    }
    if (!q) {
      out.push({ ...base, kind: 'new', quote: null })
      continue
    }
    const otherProduct = l.receive_status === 'substituted' && (
      (l.invoice_code && q.supplier_code && !same(l.invoice_code, q.supplier_code)) ||
      (!l.invoice_code && l.invoice_name && !same(l.invoice_name, q.product_name) && !same(l.invoice_name, l.item_name)))
    const current = q.venue_price ?? q.price
    if (!otherProduct && Math.abs(current - invPrice) < 0.005) continue
    out.push({
      ...base,
      kind: otherProduct ? 'product' : 'price',
      quote: {
        id: q.id, price: q.price, venue_price: q.venue_price, product_name: q.product_name, supplier_code: q.supplier_code,
        pack_label: l.pack_label, pack: { name: q.pack_name, count: q.pack_count, qty: q.pack_qty, unit: q.pack_unit },
      },
    })
  }
  return out
}

/**
 * The open purchase order (to send or sent) the venue already has from the
 * supplier for that day, preferring one not yet sent. Takes a lock per venue
 * and supplier first, so two people placing at once can't both miss it.
 */
async function openPoFor(tx, tenantId, venueId, supplierId, day) {
  await tx`SELECT pg_advisory_xact_lock(hashtextextended(${'po-day:' + venueId + ':' + supplierId}, 0))`
  const [po] = await tx`
    SELECT id, number, status, notes, delivery_date::text AS delivery_date FROM purchase_orders
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND supplier_id = ${supplierId}
       AND delivery_date = ${day}::date AND status IN ('to_send', 'sent')
     ORDER BY (status = 'to_send') DESC, number
     LIMIT 1
  `
  return po || null
}

/**
 * Adds a placed order's lines for one supplier to a purchase order not yet
 * sent (the duplicate guard's "add to it"): a product already on it tops its
 * line up to the minimum and steps, the rest become new lines copying the
 * pack, price and VAT as of now, as createPurchaseOrder() does. The order's
 * note is added to the PO's when it says something the PO's doesn't.
 * lines: [{ item, quote, qty }].
 */
async function addToPo(tx, tenantId, po, venue, lines, note) {
  const [now] = await tx`SELECT status FROM purchase_orders WHERE id = ${po.id} AND tenant_id = ${tenantId} FOR UPDATE`
  if (now.status !== 'to_send') throw httpError(409, `${orderNo(po.number)} has just gone to the supplier: make a separate order instead`, { code: 'po_sent', po_id: po.id })
  await assertNotSending(tx, tenantId, po.id)
  const onOrder = new Map((await tx`
    SELECT id, quote_id, qty::float8 AS qty FROM purchase_order_lines
     WHERE po_id = ${po.id} AND tenant_id = ${tenantId} AND quote_id IS NOT NULL AND NOT added_on_receipt
  `).map(l => [l.quote_id, l]))
  const [{ n }] = await tx`SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM purchase_order_lines WHERE po_id = ${po.id} AND tenant_id = ${tenantId}`
  let sort = Number(n)
  for (const l of lines) {
    const q = l.quote
    const have = onOrder.get(q.id)
    if (have) {
      const before = have.qty
      have.qty = fitQty(have.qty + l.qty, q)
      // added_qty: how much of the line another restaurant order brought (the Suggested orders report tells them apart).
      await tx`UPDATE purchase_order_lines SET qty = ${have.qty}, added_qty = added_qty + ${have.qty - before} WHERE id = ${have.id} AND tenant_id = ${tenantId}`
      continue
    }
    const [added] = await tx`
      INSERT INTO purchase_order_lines ${tx({
        tenant_id: tenantId, po_id: po.id, item_id: l.item.id, quote_id: q.id, item_name: l.item.name,
        category_name: l.item.category_name ?? null, storage: l.item.storage || 'ambient', base_unit: l.item.base_unit,
        supplier_code: q.supplier_code ?? null, product_name: q.product_name ?? null,
        pack_label: packLabel(q), pack_base_qty: Number(q.pack_base_qty),
        price: quotePrice(q, venue.id), vat_rate: Number(q.vat_rate ?? 0), qty: fitQty(l.qty, q), added_qty: fitQty(l.qty, q), sort_order: sort++,
      })}
      RETURNING id, quote_id, qty::float8 AS qty
    `
    onOrder.set(q.id, added)
  }
  const text = (note || '').trim()
  if (text && !(po.notes || '').includes(text)) {
    await tx`
      UPDATE purchase_orders SET notes = ${po.notes ? po.notes + '\n' + text : text}, updated_at = now()
       WHERE id = ${po.id} AND tenant_id = ${tenantId}
    `
  }
  await recalcPo(tx, tenantId, po.id)
}

/** What a split or a move takes from each line, checked against the order: Map line id -> packs. */
function movesOf(given, lineBy) {
  const moves = new Map()
  for (const m of given) {
    const l = lineBy.get(m.id)
    if (!l && m.of != null) throw lineGone()
    if (!l) throw httpError(404, 'Line not found')
    assertStill(m.of, l.qty, l.item_name)
    const total = (moves.get(m.id) || 0) + m.qty
    if (total > l.qty + 1e-9) throw httpError(422, `Only ${fmtNum(l.qty)} of ${l.item_name} can move`)
    moves.set(m.id, total)
  }
  return moves
}

/** Takes packs off a purchase order's line (all of them: the line goes). -> how many of those moved another restaurant order had added. */
async function takeOff(tx, tenantId, l, qty) {
  const left = Math.round((l.qty - qty) * 1000) / 1000
  // What another restaurant order added stays on the first part as far as it fits.
  const addedLeft = Math.min(Number(l.added_qty) || 0, Math.max(0, left))
  if (left <= 1e-9) await tx`DELETE FROM purchase_order_lines WHERE id = ${l.id} AND tenant_id = ${tenantId}`
  else await tx`UPDATE purchase_order_lines SET qty = ${left}, added_qty = ${addedLeft} WHERE id = ${l.id} AND tenant_id = ${tenantId}`
  return Math.round(((Number(l.added_qty) || 0) - addedLeft) * 1000) / 1000
}

/** An order its supplier already has was changed: back to To send as amended, to go again when someone says so. */
const amended = (tx, tenantId, poId, by) => tx`
  UPDATE purchase_orders SET status = 'to_send', amended_at = now(), amended_by = ${by}, send_error = NULL, updated_at = now()
   WHERE id = ${poId} AND tenant_id = ${tenantId}`

/**
 * Who else sells what is on a purchase order at its venue: Map supplier id ->
 * { supplier (its settings at the venue), lines: Map line id -> its price for
 * the item }. Items switched off, and prices or suppliers that are, left out.
 */
async function otherOffers(tx, tenantId, po, venue) {
  const lines = (await loadPoLines(tx, tenantId, po.id)).filter(l => l.item_id && !l.added_on_receipt)
  const live = new Set((await tx`SELECT id FROM inv_items WHERE tenant_id = ${tenantId} AND is_active AND id = ANY(${lines.map(l => l.item_id)}::uuid[])`).map(r => r.id))
  const { quotes } = await resolveQuotes(tx, tenantId, venue.id, [...live])
  const out = new Map()
  for (const l of lines) {
    const all = live.has(l.item_id) ? quotes.get(l.item_id) || [] : []
    for (const sid of new Set(all.map(q => q.supplier_id))) {
      if (sid === po.supplier_id) continue
      if (!out.has(sid)) out.set(sid, { supplier: null, lines: new Map() })
      out.get(sid).lines.set(l.id, chooseQuote(all.filter(q => q.supplier_id === sid), venue.id)?.quote)
    }
  }
  const settings = out.size ? await loadSuppliersForVenue(tx, tenantId, venue, [...out.keys()]) : {}
  for (const [sid, o] of out) o.supplier = settings[sid]
  return out
}

async function recalcPo(tx, tenantId, poId) {
  const lines = await loadPoLines(tx, tenantId, poId)
  const [po] = await tx`SELECT delivery_charge::float8 AS delivery_charge FROM purchase_orders WHERE id = ${poId} AND tenant_id = ${tenantId}`
  const t = orderTotals(lines, po.delivery_charge)
  await tx`
    UPDATE purchase_orders SET subtotal = ${t.subtotal}, vat = ${t.vat}, total = ${t.total}, updated_at = now()
     WHERE id = ${poId} AND tenant_id = ${tenantId}
  `
}

// ── Schemas ─────────────────────────────────────────────────────

const ListBody = z.object({
  name:      z.string().trim().min(1).max(200),
  notes:     optText(2000),
  is_active: z.boolean().optional(),
  venue_ids: z.array(uuid).max(500).optional(),
  item_ids:  z.array(uuid).max(2000).optional(),
})

const ParsBody = z.object({
  pars: z.array(z.object({ item_id: uuid, venue_id: uuid, par_base: z.number().min(0).max(100000000).nullable() })).max(20000),
})

const LinesBody = z.object({
  lines: z.array(z.object({ item_id: uuid, quote_id: uuid.nullable().optional(), qty: qtyNum, instead_of: uuid.nullable().optional() })).max(2000),
  // What was shown of the lines about to change (Put it back, Pepper's Suggest): anything else there now is somebody's change (409).
  shown: z.array(z.object({ item_id: uuid, qty: qtyNum })).max(2000).optional(),
})

// Suggest quantities for one supplier's lines (inventory phase 9a): the day
// the order arrives (the supplier's next delivery, or the day already asked
// for, when left out) and, to suggest only some lines, their items.
export const SuggestBody = z.object({
  supplier_id:   uuid,
  delivery_date: date.optional(),
  item_ids:      z.array(uuid).min(1).max(2000).optional(),
  // Worked out and answered, nothing kept (Pepper's card, before Confirm).
  dry_run:       z.boolean().optional(),
  // The dry run's `stamp`: 409 when it would be other amounts, or on other lines, now.
  stamp:         z.string().max(64).optional(),
}).strict()

// agreed: the person says the supplier agreed to a day they don't deliver,
// one past its order deadline or one they are closed (checkDeliveryDay());
// agreed_with: who agreed it there. Both are kept on the purchase order.
// existing: what to do when the venue already has an open purchase order
// from that supplier for the same day (409 po_exists): add these lines to
// it (only while it hasn't been sent), or place a separate order anyway.
// lines: what the review showed (assertAsShown()); left out by callers that show none.
const ShownLines = z.array(z.object({ item_id: uuid, qty: qtyNum, quote_id: uuid.nullable().optional() })).max(2000).optional()
const SubmitBody = z.object({
  lines: ShownLines,
  suppliers: z.record(uuid, z.object({
    delivery_date: date.optional(),
    notes:         optText(2000),
    agreed:        z.boolean().optional(),
    agreed_with:   optText(200),
    existing:      z.enum(['add', 'separate']).optional(),
  })).optional(),
})

// How far back an order marked sent by hand may say it went.
const SENT_AT_DAYS = 14
const MarkSentBody = z.object({
  via:          z.enum(['email', 'print', 'excel', 'pdf', 'phone', 'website', 'other']),
  supplier_ref: optText(100),
  sent_at:      z.string().datetime({ offset: true }).optional(),
})
// A request's delivery days and notes to the suppliers, changed by an approver before it is ordered
// (changedOptions()); a supplier or a field left out stays as it is.
const OrderDetailsBody = z.object({
  notes:     optText(2000),
  suppliers: z.record(uuid, z.object({
    delivery_date: date.optional(), notes: optText(2000), agreed: z.boolean().optional(), agreed_with: optText(200),
  })).optional(),
})
const RequestBody = z.object({
  lines:     ShownLines,
  suppliers: z.record(uuid, z.object({ delivery_date: date.nullable().optional(), notes: optText(2000) })).optional(),
  note:      optText(2000),
})

// of: the quantity the page showed on the line (assertStill()).
const SwapBody = z.object({ item_id: uuid, to_item_id: uuid, qty: qtyNum })
const SplitOrderBody = z.object({
  lines:     z.array(z.object({ item_id: uuid, qty: qtyNum.positive(), of: qtyNum.optional() })).min(1).max(2000),
  suppliers: z.record(uuid, z.object({ delivery_date: date, notes: optText(2000), agreed: z.boolean().optional(), agreed_with: optText(200) })),
})

const SplitPoBody = z.object({
  lines:         z.array(z.object({ id: uuid, qty: qtyNum.positive(), of: qtyNum.optional() })).min(1).max(2000),
  delivery_date: date,
  notes:         optText(2000),
  agreed:        z.boolean().optional(),
  agreed_with:   optText(200),
})

const MovePoBody = z.object({
  supplier_id:   uuid,
  lines:         z.array(z.object({ id: uuid, qty: qtyNum.positive(), of: qtyNum.optional() })).min(1).max(2000),
  delivery_date: date,
  notes:         optText(2000),
  agreed:        z.boolean().optional(),
  agreed_with:   optText(200),
  // The other supplier already has an order for that day: a separate one all the same.
  separate:      z.boolean().optional(),
  // This order's supplier already has it: email them the amended copy now.
  tell_first:    z.boolean().optional(),
}).strict()

const invoiceIdx = z.number().int().min(0).max(1000)
const invoicePrice = z.number().min(0).max(10000000).nullable()
const PackSpec = z.object({
  name:  z.string().trim().max(60).optional(),
  count: z.number().positive().max(100000).optional(),
  qty:   z.number().positive().max(10000000),
  unit:  z.enum(Object.keys(UNITS)),
})

const PriceListBody = z.object({
  changes: z.array(z.object({
    line_id:       uuid,
    action:        z.enum(['company', 'venue', 'add']),
    // add: the new supplier price's details (else from the invoice line).
    pack:          PackSpec.nullable().optional(),
    product_name:  optText(200),
    supplier_code: optText(100),
    vat_rate:      z.number().min(0).max(100).optional(),
    usual:         z.enum(['venue', 'company']).nullable().optional(),
  })).min(1).max(500),
})

const PoLinesBody = z.object({
  lines: z.array(z.object({ id: uuid, qty: qtyNum })).max(2000).optional(),
  add:   z.array(z.object({ quote_id: uuid, qty: qtyNum.positive() })).max(500).optional(),
})

const ArrivedLine = z.object({
  item_id:       uuid,
  quote_id:      uuid.nullable().optional(),
  pack:          PackSpec.nullable().optional(),
  received_qty:  qtyNum.positive(),
  status:        z.enum(RECEIVE_STATUSES.map(s => s.key)).optional(),
  note:          optText(500),
  invoice_idx:   invoiceIdx.nullable().optional(),
  invoice_price: invoicePrice.optional(),
})

const ReceiveCheck = z.object({
  packaging_ok:      z.boolean(),
  damage_ok:         z.boolean(),
  quality_ok:        z.boolean(),
  chilled_temp_c:    z.number().min(-40).max(40).nullable().optional(),
  frozen_temp_c:     z.number().min(-40).max(40).nullable().optional(),
  accepted:          z.boolean(),
  corrective_action: optText(2000),
})

const ReceiveBody = z.object({
  // What the form was opened on (poDetail()'s stamp): 409 when it was booked in, corrected or changed since.
  stamp:         z.string().max(80).optional(),
  received_date: date.optional(),
  notes:         optText(2000),
  invoice_id:    uuid.nullable().optional(),
  lines: z.array(z.object({
    id:            uuid,
    received_qty:  qtyNum,
    status:        z.enum(RECEIVE_STATUSES.map(s => s.key)).optional(),
    note:          optText(500),
    invoice_idx:   invoiceIdx.nullable().optional(),
    // Every line of the invoice this one is, as the person left them (invoice_idx first).
    invoice_idxs:  z.array(invoiceIdx).max(50).optional(),
    invoice_price: invoicePrice.optional(),
  })).max(2000),
  // Arrived but not ordered: an inventory item with one of this supplier's
  // prices (quote_id), or with its pack as invoiced (no price list entry yet).
  add: z.array(ArrivedLine).max(200).optional(),
  check: ReceiveCheck,
})

// A delivery booked in without an order (migration 238): what arrived, as
// ReceiveBody's add lines, plus the supplier, the day it came and their
// delivery note or invoice number. An invoice read for it first comes as
// invoice_id (read with venue_id + supplier_id, no order yet).
const NoOrderBody = z.object({
  supplier_id:   uuid,
  received_date: date.optional(),
  supplier_ref:  optText(100),
  notes:         optText(2000),
  invoice_id:    uuid.nullable().optional(),
  lines:         z.array(ArrivedLine).min(1, 'Add what arrived').max(200),
  check:         ReceiveCheck,
})

// How far back a delivery without an order can be booked in.
const NO_ORDER_DAYS = 31

const SettingsBody = z.object({
  receive_without_order: z.enum(RECEIVE_WITHOUT_ORDER),
  // Someone with Purchasing Manage and no approval may place an order up to this value (ex VAT); null: they always ask.
  // Left out: it stays as it is.
  place_up_to: z.number().positive().max(1000000).nullable().optional(),
  // Venues and suppliers with an answer of their own, whole (left out: as they are).
  no_order_rules: z.array(z.object({ venue_id: uuid.nullable().optional(), supplier_id: uuid.nullable().optional(), who: z.enum(RECEIVE_WITHOUT_ORDER) })
    .refine(r => !!r.venue_id !== !!r.supplier_id, 'Each is for one venue or one supplier')).max(500).optional(),
})

/**
 * Book a delivery in against a purchase order, shared by POST
 * /pos/:id/receive and a delivery without an order: received quantities and
 * statuses, lines for what arrived but wasn't ordered (b.add), what the
 * invoice said, and the H&S delivery check. On a purchase order made for a
 * delivery without an order (po.no_order, migration 238) every line is what
 * arrived: its ordered quantity follows the received one, a line booked in
 * with 0 comes off, a line is only OK or damaged, the day can move, and the
 * order's totals are what arrived at the invoice's prices where read.
 */
async function receiveInto(tx, req, po, b, prices, me) {
  if (!['to_send', 'sent', 'received'].includes(po.status)) throw httpError(409, 'This order was cancelled, so it can\'t be booked in')
  const noOrder = !!po.no_order
  if (noOrder && [...b.lines, ...(b.add || [])].some(l => l.status && !['ok', 'damaged'].includes(l.status))) {
    throw httpError(422, 'Nothing was ordered, so a line is OK or damaged')
  }
  const venue = await loadVenue(tx, req.tenantId, po.venue_id)
  // The day it was for (the day it arrived, without an order), as text.
  const [{ day: poDay }] = await tx`SELECT delivery_date::text AS day FROM purchase_orders WHERE id = ${po.id} AND tenant_id = ${req.tenantId}`
  if (noOrder && b.received_date && b.received_date !== poDay) noOrderDayCheck(b.received_date, venueNow(venue).date)
  const [supplier] = await tx`SELECT name FROM suppliers WHERE id = ${po.supplier_id} AND tenant_id = ${req.tenantId}`
  let invoice = null
  if (b.invoice_id) {
    ;[invoice] = await tx`SELECT id, lines FROM purchase_invoices WHERE id = ${b.invoice_id} AND po_id = ${po.id} AND tenant_id = ${req.tenantId} AND kind = 'invoice'`
    if (!invoice) throw httpError(404, 'Invoice not found for this order')
  }
  const invLine = idx => {
    if (idx == null) return null
    if (!invoice) throw httpError(422, 'Read the invoice first')
    const l = (invoice.lines || [])[idx]
    if (!l) throw httpError(422, 'That invoice line doesn\'t exist')
    return l
  }
  const elsewhere = new Set([...b.lines, ...(b.add || [])].flatMap(g => [g.invoice_idx, ...(g.invoice_idxs || [])]).filter(i => i != null))
  // What the invoice said for a line: { invoice_* } columns to write, or {} to leave them.
  // line: the line it is for: { id?, quote_id, price, pack_base_qty, base_unit }. A price nobody read never replaces one that is there.
  const invoiceFields = (given, line) => {
    const lineId = line.id ?? null
    if (!given || given.invoice_idx === undefined) {
      return prices && given?.invoice_price != null ? { invoice_price: given.invoice_price } : {}
    }
    if (given.invoice_idx === null) {
      return { invoice_id: null, invoice_name: null, invoice_code: null, invoice_pack: null, invoice_price: null, invoice_vat_rate: null, invoice_qty: null, invoice_idxs: null }
    }
    const il = invLine(given.invoice_idx)
    // One product over several lines of the invoice: all of them are what was charged for it.
    // Those the page says, else the ones Pepper matched to it that weren't put anywhere else.
    const together = given.invoice_idxs?.length ? [...new Set([given.invoice_idx, ...given.invoice_idxs])].map(invLine)
      : lineId && il.match?.line_id === lineId ? (invoice.lines || []).filter(x => !x.is_charge && x.match?.line_id === lineId && (x.idx === il.idx || !elsewhere.has(x.idx))) : [il]
    const charged = chargedFor(together, line)
    const price = (prices ? given.invoice_price : null) ?? charged.price ?? (line.quote_id && Number(line.price) > 0 ? Number(line.price) : null)
    return {
      invoice_qty: charged.qty,
      invoice_idxs: together.map(x => x.idx),
      invoice_id: invoice.id, invoice_name: il.description, invoice_code: il.code ?? null, invoice_pack: il.pack_text ?? null,
      ...(price != null ? { invoice_price: price } : {}),
      invoice_vat_rate: il.vat_rate ?? null,
      // The pack as invoiced, for adding it to the price list later.
      ...(il.pack ? { pack_spec: tx.json({ name: 'pack', ...il.pack }) } : {}),
    }
  }

  const lines = await loadPoLines(tx, req.tenantId, po.id)
  const given = new Map(b.lines.map(l => [l.id, l]))
  for (const id of given.keys()) if (!lines.some(l => l.id === id)) throw httpError(404, 'Line not found')
  // What was paid at the venue before this delivery, for price creep when the group's alerts follow what was paid
  // (the recipes area's inventory.alerts-basis-decision; nothing is read on list prices).
  const paidItems = [...new Set([...lines.map(l => l.item_id), ...(b.add || []).map(a => a.item_id)].filter(Boolean))]
  const creepSnap = await creepBefore(tx, req.tenantId, { source: 'delivery', itemIds: paidItems, venueIds: [po.venue_id] })

  // Lines for what arrived but wasn't ordered.
  const added = []
  if (b.add?.length) {
    const itemIds = [...new Set(b.add.map(a => a.item_id))]
    const items = await tx`
      SELECT i.id, i.name, i.storage, i.base_unit, c.name AS category_name
        FROM inv_items i LEFT JOIN inv_categories c ON c.id = i.category_id AND c.tenant_id = ${req.tenantId}
       WHERE i.id = ANY(${itemIds}::uuid[]) AND i.tenant_id = ${req.tenantId}
    `
    await noBatches(tx, req.tenantId, itemIds)
    const itemBy = new Map(items.map(i => [i.id, i]))
    const quoteIds = [...new Set(b.add.map(a => a.quote_id).filter(Boolean))]
    const { quotes } = await resolveQuotes(tx, req.tenantId, venue.id, itemIds)
    const allQuotes = [...quotes.values()].flat()
    const [{ n }] = await tx`SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM purchase_order_lines WHERE po_id = ${po.id} AND tenant_id = ${req.tenantId}`
    let sort = Number(n)
    for (const a of b.add) {
      const item = itemBy.get(a.item_id)
      if (!item) throw httpError(404, 'Item not found')
      const il = a.invoice_idx != null ? invLine(a.invoice_idx) : null
      let row
      if (a.quote_id) {
        const q = allQuotes.find(x => x.id === a.quote_id)
        if (!q || !quoteIds.includes(q.id) || q.item_id !== item.id) throw httpError(404, 'Supplier price not found for ' + item.name)
        if (q.supplier_id !== po.supplier_id) throw httpError(422, 'That product is not from this supplier')
        row = {
          quote_id: q.id, supplier_code: q.supplier_code ?? null, product_name: q.product_name ?? null,
          pack_label: packLabel(q), pack_base_qty: q.pack_base_qty, price: quotePrice(q, venue.id), vat_rate: q.vat_rate,
          pack_spec: null,
        }
      } else {
        const spec = a.pack || (il?.pack ? { name: 'pack', ...il.pack } : null)
        if (!spec) throw httpError(422, 'Say how ' + item.name + ' came packed')
        const p = { pack_name: spec.name || 'pack', pack_count: spec.count ?? 1, pack_qty: spec.qty, pack_unit: spec.unit }
        const pbq = packBaseQty(p, item.base_unit)
        if (!pbq) throw httpError(422, `A ${spec.unit} pack doesn't fit ${item.name}, which is counted in ${item.base_unit === 'each' ? 'each' : item.base_unit}`)
        row = {
          quote_id: null, supplier_code: il?.code ?? null, product_name: il?.description ?? null,
          pack_label: packLabel(p), pack_base_qty: pbq, price: il?.price_pack ?? 0, vat_rate: il?.vat_rate ?? 0,
          pack_spec: tx.json({ name: p.pack_name, count: p.pack_count, qty: p.pack_qty, unit: p.pack_unit }),
        }
      }
      const [ins] = await tx`
        INSERT INTO purchase_order_lines ${tx({
          tenant_id: req.tenantId, po_id: po.id, item_id: item.id, item_name: item.name,
          category_name: item.category_name ?? null, storage: item.storage, base_unit: item.base_unit,
          ...invoiceFields(a, { ...row, base_unit: item.base_unit }), ...row,
          // Without an order, what arrived is what the delivery is.
          qty: noOrder ? a.received_qty : 0, added_on_receipt: !noOrder, sort_order: sort++,
        })}
        RETURNING id
      `
      added.push({ id: ins.id, given: a })
    }
  }

  const c = b.check
  const all = await loadPoLines(tx, req.tenantId, po.id)
  const addedBy = new Map(added.map(x => [x.id, x.given]))
  const received = all.map(l => {
    const g = given.get(l.id) || addedBy.get(l.id)
    const qty = g ? arrivedQty(g.received_qty, g.status) : (l.added_on_receipt ? Number(l.received_qty ?? 0) : Number(l.qty))
    const status = g?.status || (noOrder ? (g ? 'ok' : l.receive_status || 'ok') : receiveStatusFor(l.qty, qty))
    return { ...l, received_qty: qty, receive_status: status, receive_note: g?.note ?? (g ? null : l.receive_note ?? null), g }
  })
  // An added line with nothing received is taken off again, and so is any
  // line of a delivery without an order.
  const dropped = received.filter(l => (l.added_on_receipt || noOrder) && !(l.received_qty > 0))
  const kept = received.filter(l => !dropped.includes(l))
  // Goods already going back to the supplier (inventory phase 9b, migration 321) arrived: correcting the
  // delivery can't book in fewer of a line than its returns not cancelled take back.
  const back = await returnedOnPo(tx, req.tenantId, po.id)
  for (const l of received) {
    const n = back.get(l.id) || 0
    if (n > 0 && !(Number(l.received_qty) + 1e-9 >= n)) {
      throw httpError(422, `${fmtNum(n)} of ${l.item_name} went back to the supplier on a return, so at least that many arrived. Cancel the return first to book in fewer.`, { code: 'returned' })
    }
  }
  if (dropped.length) {
    const [asked] = await tx`
      SELECT rl.item_name, r.number, r.status FROM purchase_return_lines rl JOIN purchase_returns r ON r.id = rl.return_id AND r.tenant_id = rl.tenant_id
       WHERE rl.tenant_id = ${req.tenantId} AND rl.po_line_id = ANY(${dropped.map(l => l.id)}::uuid[]) AND r.status <> 'cancelled' LIMIT 1`
    if (asked) {
      throw httpError(422, `${asked.item_name} is on ${returnNumberLabel(asked.number)}, which ${['open', 'sent'].includes(asked.status) ? 'asks the supplier for a credit. Cancel that first to take it off.' : 'is settled, so it stays on the delivery.'}`, { code: 'returned' })
    }
  }
  if (noOrder && !kept.length) throw httpError(422, 'Nothing left on the delivery: at least one line has to have arrived')
  for (const l of dropped) await tx`DELETE FROM purchase_order_lines WHERE id = ${l.id} AND tenant_id = ${req.tenantId}`
  const arrived = kept.filter(l => l.received_qty > 0)
  const hasChilled = arrived.some(l => l.storage === 'chilled')
  const hasFrozen = arrived.some(l => l.storage === 'frozen')
  if (hasChilled && c.chilled_temp_c == null) throw httpError(422, 'Enter the temperature of the chilled goods')
  if (hasFrozen && c.frozen_temp_c == null) throw httpError(422, 'Enter the temperature of the frozen goods')
  const chilled = hasChilled ? c.chilled_temp_c : null
  const frozen = hasFrozen ? c.frozen_temp_c : null
  const tempOk = deliveryTempOk('chilled', chilled) && deliveryTempOk('frozen', frozen)

  for (const l of kept) {
    const inv = addedBy.has(l.id) ? {} : invoiceFields(given.get(l.id), l)
    await tx`
      UPDATE purchase_order_lines SET ${tx({
        received_qty: l.received_qty, receive_status: l.receive_status, receive_note: l.receive_note, ...inv,
        ...(noOrder ? { qty: l.received_qty } : {}),
      })}
       WHERE id = ${l.id} AND tenant_id = ${req.tenantId}
    `
  }
  // Nobody said what these cost: no price paid, never £0, until someone who sees prices adds it (PUT /pos/:id/prices).
  await tx`
    UPDATE purchase_order_lines SET price_missing = (quote_id IS NULL AND price = 0 AND invoice_price IS NULL)
     WHERE po_id = ${po.id} AND tenant_id = ${req.tenantId}`
  // Without an order its totals are what arrived, at the invoice's prices where read.
  const own = noOrder ? orderTotals((await loadPoLines(tx, req.tenantId, po.id)).map(l => ({
    qty: Number(l.received_qty), price: Number(l.invoice_price ?? l.price), vat_rate: Number(l.invoice_vat_rate ?? l.vat_rate),
  }))) : null
  await tx`
    UPDATE purchase_orders
       SET status = 'received', received_at = COALESCE(received_at, now()), received_by = ${me},
           receive_notes = ${b.notes ?? null}, send_error = NULL, updated_at = now()
           ${own ? tx`, subtotal = ${own.subtotal}, vat = ${own.vat}, total = ${own.total},
                      delivery_date = ${b.received_date || poDay}` : tx``}
     WHERE id = ${po.id} AND tenant_id = ${req.tenantId}
  `
  if (invoice) {
    await tx`
      UPDATE purchase_invoices SET applied_at = now(), applied_by = ${me}
       WHERE id = ${invoice.id} AND tenant_id = ${req.tenantId}
    `
  }

  const ordered = kept.filter(l => !l.added_on_receipt)
  const items = arrived.map(l => ({
    name: l.item_name, qty: l.received_qty, unit: l.pack_label, category: l.category_name ?? null,
    ...(noOrder ? {} : { ordered: Number(l.qty) }), status: l.receive_status, ...(l.added_on_receipt ? { added: true } : {}),
    ...(l.storage === 'chilled' ? { temp_c: chilled } : l.storage === 'frozen' ? { temp_c: frozen } : {}),
  }))
  const problems = ordered.filter(l => l.receive_status !== 'ok')
  const extra = kept.filter(l => l.added_on_receipt)
  const summary = [
    noOrder
      ? `Delivery ${po.number}: booked in without an order, ${kept.length} item${kept.length === 1 ? '' : 's'}`
      : `${orderNo(po.number)}: ${ordered.filter(l => l.received_qty > 0).length} of ${ordered.length} item${ordered.length === 1 ? '' : 's'} came`,
    ...problems.map(l => `${l.item_name}: ${RECEIVE_STATUSES.find(s => s.key === l.receive_status)?.label ?? l.receive_status}${l.receive_note ? ` (${l.receive_note})` : ''}`),
    ...extra.map(l => `Not ordered, arrived: ${fmtNum(l.received_qty)} × ${l.item_name}${l.receive_note ? ` (${l.receive_note})` : ''}`),
    b.notes || null,
  ].filter(Boolean).join('\n')
  const answers = {
    vendor_name: supplier.name,
    packaging_ok: c.packaging_ok, damage_ok: c.damage_ok, quality_ok: c.quality_ok, temp_ok: tempOk,
    product_temp_c: chilled ?? frozen ?? null,
    items: tx.json(items),
    accepted: c.accepted,
    corrective_action: c.corrective_action ?? null,
    notes: summary.slice(0, 2000),
  }
  const [existing] = await tx`SELECT id, notes FROM fs_delivery_checks WHERE purchase_order_id = ${po.id} AND tenant_id = ${req.tenantId}`
  // Whether any of it had come before this: a delivery booked in with every line Not delivered came the day it is corrected.
  const hadCome = po.status === 'received' && lines.some(l => Number(l.received_qty) > 0)
  const now = venueNow(venue)
  if (existing && (hadCome || !arrived.length)) {
    // A correction changes the answers. The check stays the one of the day the goods came, by whoever took them in:
    // moved to today, that day would have none. Only a day the caller gives moves it (a delivery without an order).
    // Who changed the answers, and when, goes in its notes, under each other.
    const fixes = [...String(existing.notes || '').split('\n').filter(x => x.startsWith(FIXED_BY)), `${FIXED_BY}${whoDid(req) || 'someone'} on ${dayText(now.date)} at ${now.time}`]
    while (fixes.length > 1 && fixes.join('\n').length > 1000) fixes.shift()
    const tail = '\n' + fixes.join('\n')
    await tx`UPDATE fs_delivery_checks SET ${tx({
      ...answers, notes: answers.notes.slice(0, 2000 - tail.length) + tail, ...(b.received_date ? { delivery_date: b.received_date } : {}),
    })} WHERE id = ${existing.id} AND tenant_id = ${req.tenantId}`
  } else if (existing) {
    await tx`UPDATE fs_delivery_checks SET ${tx({ ...answers, delivery_date: b.received_date || now.date, recorded_by: whoDid(req) })}, recorded_at = now() WHERE id = ${existing.id} AND tenant_id = ${req.tenantId}`
  } else {
    // Taken off on the Food safety page meanwhile: written again for the day the goods came.
    const day = b.received_date || (noOrder ? poDay : hadCome && po.received_at ? nowAt(venue.timezone, new Date(po.received_at)).date : now.date)
    await tx`INSERT INTO fs_delivery_checks ${tx({ ...answers, delivery_date: day, recorded_by: whoDid(req), tenant_id: req.tenantId, venue_id: po.venue_id, purchase_order_id: po.id })}`
  }
  // A product substituted on receiving (or a line no longer marked so, on correcting the delivery): the
  // allergen checks of the dishes using the item (the recipes area's, inventory phase 8b). What came may
  // hold other allergens: it counts at the venue for SUBSTITUTE_DAYS (shared/allergenCheck.js).
  const subs = [...lines, ...kept].filter(l => l.receive_status === 'substituted' && l.item_id).map(l => l.item_id)
  if (subs.length) await allergensChanged(tx, req, { kind: 'substitute', itemIds: [...new Set(subs)], venueIds: [po.venue_id] })
  await priceChanged(tx, req, { before: creepSnap, itemIds: paidItems, venueIds: [po.venue_id], source: 'delivery', poId: po.id })
}

/** A delivery without an order arrived on a day up to NO_ORDER_DAYS back, not after today. */
function noOrderDayCheck(day, today) {
  if (addDays(day, 0) !== day) throw httpError(400, 'That date doesn\'t exist')
  if (day > today) throw httpError(422, 'It can\'t have arrived after today', { code: 'received_date' })
  if (day < addDays(today, -NO_ORDER_DAYS)) {
    throw httpError(422, `Pick the day it arrived, in the last ${NO_ORDER_DAYS} days`, { code: 'received_date' })
  }
}

// ── Plugin ──────────────────────────────────────────────────────

export default async function purchasingRoutes(app) {
  app.addHook('preHandler', requireAuth)
  // Price creep's rule events (dish_over_target) go out once an invoice's prices were applied.
  firesCostAlerts(app)

  // ── Order lists ──
  // ?venue_id=: the lists of one venue that are in use, each with the suppliers its
  // items would come from there and when they next deliver, the soonest first
  // (`suppliers`, no prices), and the venue's `timezone`.
  app.get('/lists', { preHandler: canRead }, async req => {
    const venueId = req.query.venue_id || null
    return withTenant(req.tenantId, async tx => {
      const rows = await tx`
        SELECT l.id, l.name, l.notes, l.is_active, l.sort_order, l.updated_at,
               COALESCE(array_agg(lv.venue_id) FILTER (WHERE lv.venue_id IS NOT NULL), '{}') AS venue_ids,
               (SELECT count(*)::int FROM order_list_items li WHERE li.list_id = l.id AND li.tenant_id = ${req.tenantId}) AS item_count
          FROM order_lists l
          LEFT JOIN order_list_venues lv ON lv.list_id = l.id AND lv.tenant_id = ${req.tenantId}
         WHERE l.tenant_id = ${req.tenantId}
         GROUP BY l.id
         ORDER BY l.sort_order, lower(l.name)
      `
      if (!venueId) return rows
      const lists = rows.filter(l => l.is_active && l.venue_ids.includes(venueId))
      if (!lists.length) return []
      const venue = await loadVenue(tx, req.tenantId, venueId)
      const items = await tx`
        SELECT li.list_id, li.item_id FROM order_list_items li
          JOIN inv_items i ON i.id = li.item_id AND i.tenant_id = ${req.tenantId} AND i.is_active
         WHERE li.tenant_id = ${req.tenantId} AND li.list_id = ANY(${lists.map(l => l.id)}::uuid[])
      `
      const { picks } = await resolveQuotes(tx, req.tenantId, venue.id, [...new Set(items.map(i => i.item_id))])
      const from = new Map(lists.map(l => [l.id, new Set()]))
      for (const i of items) { const q = picks.get(i.item_id)?.quote; if (q) from.get(i.list_id).add(q.supplier_id) }
      const ids = [...new Set([...from.values()].flatMap(set => [...set]))]
      const suppliers = ids.length ? await loadSuppliersForVenue(tx, req.tenantId, venue, ids) : {}
      return lists.map(l => ({
        ...l,
        timezone: venue.timezone,
        suppliers: [...from.get(l.id)].map(id => suppliers[id]).filter(Boolean)
          .map(({ id, name, next_delivery, cutoff_time, lead_days }) => ({ id, name, next_delivery, cutoff_time, lead_days }))
          .sort((a, b) => String(a.next_delivery ?? '9').localeCompare(String(b.next_delivery ?? '9')) || a.name.localeCompare(b.name)),
      }))
    })
  })

  app.get('/lists/:id', { preHandler: canSetupView }, async req =>
    withTenant(req.tenantId, tx => loadList(tx, req.tenantId, req.params.id)))

  app.post('/lists', { preHandler: canSetup }, async req => {
    const b = ListBody.parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      await checkVenues(tx, req.tenantId, b.venue_ids)
      await checkItems(tx, req.tenantId, b.item_ids)
      const [m] = await tx`SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM order_lists WHERE tenant_id = ${req.tenantId}`
      const [l] = await tx`
        INSERT INTO order_lists (tenant_id, name, notes, is_active, sort_order)
        VALUES (${req.tenantId}, ${b.name}, ${b.notes ?? null}, ${b.is_active ?? true}, ${m.n}) RETURNING id
      `
      if (b.venue_ids?.length) {
        await tx`INSERT INTO order_list_venues ${tx([...new Set(b.venue_ids)].map(v => ({ list_id: l.id, venue_id: v, tenant_id: req.tenantId })))}`
      }
      if (b.item_ids?.length) {
        await tx`INSERT INTO order_list_items ${tx([...new Set(b.item_ids)].map((id, i) => ({ list_id: l.id, item_id: id, tenant_id: req.tenantId, sort_order: i })))}`
      }
      return loadList(tx, req.tenantId, l.id)
    })
  })

  app.patch('/lists/reorder', { preHandler: canSetup }, async req => {
    const { ids } = z.object({ ids: z.array(uuid).max(1000) }).parse(req.body || {})
    await withTenant(req.tenantId, async tx => {
      for (let i = 0; i < ids.length; i++) {
        await tx`UPDATE order_lists SET sort_order = ${i} WHERE id = ${ids[i]} AND tenant_id = ${req.tenantId}`
      }
    })
    return { ok: true }
  })

  app.patch('/lists/:id', { preHandler: canSetup }, async req => {
    const b = ListBody.partial().omit({ venue_ids: true, item_ids: true }).parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      const l = await ownList(tx, req.tenantId, req.params.id)
      const fields = Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined))
      if (Object.keys(fields).length) {
        await tx`UPDATE order_lists SET ${tx(fields)}, updated_at = now() WHERE id = ${l.id} AND tenant_id = ${req.tenantId}`
      }
      return loadList(tx, req.tenantId, l.id)
    })
  })

  app.delete('/lists/:id', { preHandler: canSetup }, async req => withTenant(req.tenantId, async tx => {
    const l = await ownList(tx, req.tenantId, req.params.id)
    await tx`DELETE FROM order_lists WHERE id = ${l.id} AND tenant_id = ${req.tenantId}`
    return { ok: true }
  }))

  app.post('/lists/:id/duplicate', { preHandler: canSetup }, async req => withTenant(req.tenantId, async tx => {
    const src = await ownList(tx, req.tenantId, req.params.id)
    const [m] = await tx`SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM order_lists WHERE tenant_id = ${req.tenantId}`
    const [l] = await tx`
      INSERT INTO order_lists (tenant_id, name, notes, is_active, sort_order)
      VALUES (${req.tenantId}, ${(src.name + ' (copy)').slice(0, 200)}, ${src.notes}, ${src.is_active}, ${m.n}) RETURNING id
    `
    await tx`
      INSERT INTO order_list_venues (list_id, venue_id, tenant_id)
      SELECT ${l.id}, venue_id, tenant_id FROM order_list_venues WHERE list_id = ${src.id} AND tenant_id = ${req.tenantId}
    `
    const items = await tx`SELECT id, item_id, sort_order FROM order_list_items WHERE list_id = ${src.id} AND tenant_id = ${req.tenantId}`
    for (const it of items) {
      const [n] = await tx`
        INSERT INTO order_list_items (tenant_id, list_id, item_id, sort_order)
        VALUES (${req.tenantId}, ${l.id}, ${it.item_id}, ${it.sort_order}) RETURNING id
      `
      await tx`
        INSERT INTO order_list_pars (list_item_id, venue_id, tenant_id, par_base)
        SELECT ${n.id}, venue_id, tenant_id, par_base FROM order_list_pars WHERE list_item_id = ${it.id} AND tenant_id = ${req.tenantId}
      `
    }
    return loadList(tx, req.tenantId, l.id)
  }))

  app.put('/lists/:id/venues', { preHandler: canSetup }, async req => {
    const { venue_ids } = z.object({ venue_ids: z.array(uuid).max(500) }).parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      const l = await ownList(tx, req.tenantId, req.params.id)
      await checkVenues(tx, req.tenantId, venue_ids)
      await tx`DELETE FROM order_list_venues WHERE list_id = ${l.id} AND tenant_id = ${req.tenantId}`
      if (venue_ids.length) {
        await tx`INSERT INTO order_list_venues ${tx([...new Set(venue_ids)].map(v => ({ list_id: l.id, venue_id: v, tenant_id: req.tenantId })))}`
      }
      return loadList(tx, req.tenantId, l.id)
    })
  })

  // The list's items in order. Items left out are removed (with their pars);
  // items kept keep their pars.
  app.put('/lists/:id/items', { preHandler: canSetup }, async req => {
    const { item_ids } = z.object({ item_ids: z.array(uuid).max(2000) }).parse(req.body || {})
    const ids = [...new Set(item_ids)]
    return withTenant(req.tenantId, async tx => {
      const l = await ownList(tx, req.tenantId, req.params.id)
      await checkItems(tx, req.tenantId, ids)
      await tx`
        DELETE FROM order_list_items WHERE list_id = ${l.id} AND tenant_id = ${req.tenantId}
           AND NOT (item_id = ANY(${ids}::uuid[]))
      `
      for (let i = 0; i < ids.length; i++) {
        await tx`
          INSERT INTO order_list_items (tenant_id, list_id, item_id, sort_order)
          VALUES (${req.tenantId}, ${l.id}, ${ids[i]}, ${i})
          ON CONFLICT (list_id, item_id) DO UPDATE SET sort_order = EXCLUDED.sort_order
        `
      }
      await tx`UPDATE order_lists SET updated_at = now() WHERE id = ${l.id} AND tenant_id = ${req.tenantId}`
      return loadList(tx, req.tenantId, l.id)
    })
  })

  // Pars in the item's base unit; null removes a venue's par.
  app.put('/lists/:id/pars', { preHandler: canSetup }, async req => {
    const { pars } = ParsBody.parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      const l = await ownList(tx, req.tenantId, req.params.id)
      await checkVenues(tx, req.tenantId, [...new Set(pars.map(p => p.venue_id))])
      const rows = await tx`SELECT id, item_id FROM order_list_items WHERE list_id = ${l.id} AND tenant_id = ${req.tenantId}`
      const liBy = new Map(rows.map(r => [r.item_id, r.id]))
      for (const p of pars) {
        const li = liBy.get(p.item_id)
        if (!li) throw httpError(422, 'That item is not on this list')
        if (p.par_base == null) {
          await tx`DELETE FROM order_list_pars WHERE list_item_id = ${li} AND venue_id = ${p.venue_id} AND tenant_id = ${req.tenantId}`
        } else {
          await tx`
            INSERT INTO order_list_pars (list_item_id, venue_id, tenant_id, par_base)
            VALUES (${li}, ${p.venue_id}, ${req.tenantId}, ${p.par_base})
            ON CONFLICT (list_item_id, venue_id) DO UPDATE SET par_base = EXCLUDED.par_base
          `
        }
      }
      return loadList(tx, req.tenantId, l.id)
    })
  })

  // ── Catalogue search for the order form (items not on the list) ──
  // Items to add to an order (items someone sells); with ?all=1 also items
  // without a supplier price (booking in what arrived but wasn't ordered);
  // with ?supplier_id= only items that supplier sells (adding to one of its
  // purchase orders). ?near=1 is asked for when a search found nothing: the
  // items whose supplier code the search may be a slip of (nearCodes()), the
  // likeliest first, each with that price (near_quote_id) for the person to
  // pick. A search never gives one unasked.
  app.get('/venues/:venueId/catalog', { preHandler: canRead }, async req => {
    const search = String(req.query.search || '').trim().slice(0, 100)
    const supplierId = req.query.supplier_id ? uuid.parse(req.query.supplier_id) : null
    const all = req.query.all === '1' && !supplierId
    const prices = await showPrices(req)
    return withTenant(req.tenantId, async tx => {
      const venue = await loadVenue(tx, req.tenantId, req.params.venueId)
      const near = req.query.near === '1' ? await nearInCatalogue(tx, req.tenantId, search, supplierId) : null
      // The search finds names, our item code (from its start) and the
      // suppliers' product codes and names; an exact code comes first
      // (never NULL: DESC would put NULLs before it). A barcode (migration
      // 287: what the Office app's scanner reads) finds the item or the
      // supplier's product carrying it, whole only.
      const like = '%' + search + '%'
      const scan = search.replace(/\s+/g, '')
      const items = await tx`
        SELECT i.id, i.name, i.code, i.barcode, i.base_unit, i.storage, c.name AS category_name,
               ${search ? tx`(COALESCE(lower(i.code) = lower(${search}), false) OR COALESCE(i.barcode = ${scan}, false) OR EXISTS (
                 SELECT 1 FROM inv_quotes q2 WHERE q2.item_id = i.id AND q2.tenant_id = ${req.tenantId} AND q2.is_active
                    AND (lower(q2.supplier_code) = lower(${search}) OR q2.barcode = ${scan})
                    ${supplierId ? tx`AND q2.supplier_id = ${supplierId}` : tx``}))` : tx`false`} AS exact
          FROM inv_items i LEFT JOIN inv_categories c ON c.id = i.category_id AND c.tenant_id = ${req.tenantId}
         WHERE i.tenant_id = ${req.tenantId} AND i.is_active AND i.prep_recipe_id IS NULL
           ${near ? tx`AND i.id = ANY(${near.map(q => q.item_id)}::uuid[])` : search ? tx`AND (i.name ILIKE ${like} OR i.code ILIKE ${search + '%'} OR i.barcode = ${scan} OR EXISTS (
               SELECT 1 FROM inv_quotes q3 WHERE q3.item_id = i.id AND q3.tenant_id = ${req.tenantId} AND q3.is_active
                  AND (q3.supplier_code ILIKE ${like} OR q3.product_name ILIKE ${like} OR q3.barcode = ${scan})
                  ${supplierId ? tx`AND q3.supplier_id = ${supplierId}` : tx``}))` : tx``}
           ${all ? tx`` : tx`AND EXISTS (SELECT 1 FROM inv_quotes q JOIN suppliers s ON s.id = q.supplier_id AND s.tenant_id = ${req.tenantId}
                        WHERE q.item_id = i.id AND q.tenant_id = ${req.tenantId} AND q.is_active AND s.is_active
                          ${supplierId ? tx`AND q.supplier_id = ${supplierId}` : tx``})`}
         ORDER BY exact DESC, lower(i.name)
         LIMIT 40
      `
      const { picks, quotes } = await resolveQuotes(tx, req.tenantId, venue.id, items.map(i => i.id))
      const code = search.toLowerCase()
      return items.map(({ exact, ...i }) => {
        const qs = quotes.get(i.id) || []
        // A supplier's code typed in names that product: callers add it on
        // that price rather than the item's usual one.
        const named = exact && qs.find(q => ((q.supplier_code || '').toLowerCase() === code || (q.barcode && q.barcode === scan)) && (!supplierId || q.supplier_id === supplierId))
        return {
          ...i,
          quote: quoteView(picks.get(i.id)?.quote, venue.id, prices),
          quotes: qs.map(q => quoteView(q, venue.id, prices)),
          ...(named ? { matched_quote_id: named.id } : {}),
          ...(near ? { near_quote_id: near.find(q => q.item_id === i.id)?.id } : {}),
        }
      }).sort((a, b) => (near ? near.findIndex(q => q.item_id === a.id) - near.findIndex(q => q.item_id === b.id) : 0))
    })
  })

  // Suppliers someone can order from (switched on, with a live price), for
  // picking whose basket is brought in: codes = their live prices with a
  // product code. ?all=1 adds switched-on suppliers with no live price (a
  // delivery without an order can come from one). Suppliers aren't secret:
  // their names are on every order.
  // Invoices Pepper read for a delivery that nobody has booked in with them
  // yet (applied_at empty, the order still to come, read in the last
  // INVOICE_WAIT_DAYS): For review's Waiting list (Pepper-first step 5c).
  // The people who can book a delivery in. No prices: the delivery page
  // shows them to those who may see them.
  app.get('/invoices/waiting', { preHandler: canOrderOrApprove }, async req => withTenant(req.tenantId, async tx => {
    const venueId = req.query.venue_id && /^[0-9a-f-]{36}$/i.test(req.query.venue_id) ? req.query.venue_id : null
    return tx`
      SELECT i.id, i.po_id, po.number AS po_number, po.venue_id, v.name AS venue_name, s.name AS supplier_name,
             i.invoice_number, i.invoice_date::text AS invoice_date, i.read_at, i.read_by,
             jsonb_array_length(CASE WHEN jsonb_typeof(i.lines) = 'array' THEN i.lines ELSE '[]'::jsonb END)::int AS line_count,
             po.delivery_date::text AS delivery_date
        FROM purchase_invoices i
        JOIN purchase_orders po ON po.id = i.po_id AND po.tenant_id = ${req.tenantId}
        JOIN venues v ON v.id = po.venue_id AND v.tenant_id = ${req.tenantId}
        JOIN suppliers s ON s.id = po.supplier_id AND s.tenant_id = ${req.tenantId}
       WHERE i.tenant_id = ${req.tenantId} AND i.applied_at IS NULL AND i.kind = 'invoice'
         AND i.read_at > now() - make_interval(days => ${INVOICE_WAIT_DAYS})
         AND po.status IN ('to_send', 'sent')
         ${venueId ? tx`AND po.venue_id = ${venueId}` : tx``}
       ORDER BY i.read_at DESC
       LIMIT 50
    `
  }))

  app.get('/venues/:venueId/suppliers', { preHandler: canRead }, async req => { const lv = await permissionLevels(req, ['purchasing', 'purchasing_approve']); return withTenant(req.tenantId, async tx => {
    await loadVenue(tx, req.tenantId, req.params.venueId)
    const all = req.query.all === '1'
    // Whether a delivery without an order from each may be booked in here by the caller.
    const settings = await loadPurchasingSettings(tx, req.tenantId)
    const rows = await tx`
      SELECT s.id, s.name,
             count(q.id) FILTER (WHERE btrim(COALESCE(q.supplier_code, '')) <> '')::int AS codes,
             count(q.id)::int AS prices
        FROM suppliers s
        ${all ? tx`LEFT JOIN` : tx`JOIN`} (inv_quotes q JOIN inv_items i ON i.id = q.item_id AND i.tenant_id = ${req.tenantId} AND i.is_active)
          ON q.supplier_id = s.id AND q.tenant_id = ${req.tenantId} AND q.is_active
       WHERE s.tenant_id = ${req.tenantId} AND s.is_active
       GROUP BY s.id, s.name
       ORDER BY lower(s.name)
    `
    return all ? rows.map(r => ({ ...r, no_order: mayReceiveWithoutOrder(noOrderWho(settings, { venueId: req.params.venueId, supplierId: r.id }), lv) })) : rows
  }) })

  // Suppliers whose order for the next delivery has to go in today, that the
  // venue usually orders from for that weekday and hasn't yet (orderDue()):
  // Today's order tasks. A request or a draft with their lines counts as begun.
  app.get('/venues/:venueId/orders-due', { preHandler: canRead }, async req => withTenant(req.tenantId, async tx => {
    const venue = await loadVenue(tx, req.tenantId, req.params.venueId)
    const now = venueNow(venue)
    const rows = await tx`
      SELECT po.supplier_id, array_agg(DISTINCT po.delivery_date::text) AS days FROM purchase_orders po
        JOIN suppliers s ON s.id = po.supplier_id AND s.tenant_id = po.tenant_id AND s.is_active
       WHERE po.tenant_id = ${req.tenantId} AND po.venue_id = ${venue.id} AND po.status <> 'cancelled' AND NOT po.no_order
         AND po.delivery_date >= ${now.date}::date - 35
       GROUP BY po.supplier_id`
    if (!rows.length) return []
    const suppliers = await loadSuppliersForVenue(tx, req.tenantId, venue, rows.map(r => r.supplier_id))
    const begun = await tx`
      SELECT DISTINCT q.supplier_id, o.status FROM supply_orders o
        JOIN supply_order_lines l ON l.order_id = o.id AND l.tenant_id = o.tenant_id AND l.qty > 0
        JOIN inv_quotes q ON q.id = l.quote_id AND q.tenant_id = o.tenant_id
       WHERE o.tenant_id = ${req.tenantId} AND o.venue_id = ${venue.id} AND o.status IN ('draft', 'requested') AND o.updated_at > now() - interval '7 days'`
    const asked = new Set(begun.filter(b => b.status === 'requested').map(b => b.supplier_id))
    const drafted = new Set(begun.filter(b => b.status === 'draft').map(b => b.supplier_id))
    return rows.flatMap(r => {
      const s = suppliers[r.supplier_id]
      const due = s && orderDue(s, { days: r.days, taken: asked.has(s.id) || r.days.includes(s.next_delivery) }, now)
      return due ? [{ supplier_id: s.id, supplier_name: s.name, ...due, draft: drafted.has(s.id) }] : []
    }).sort((a, b) => (a.by || '24').localeCompare(b.by || '24') || a.supplier_name.localeCompare(b.supplier_name))
  }))

  // ── Restaurant orders ──
  app.get('/orders', { preHandler: canRead }, async req => {
    const venueId = req.query.venue_id || null
    const status = ['submitted', 'requested'].includes(req.query.status) ? req.query.status : req.query.status === 'all' ? null : 'draft'
    return withTenant(req.tenantId, tx => tx`
      SELECT o.id, o.venue_id, v.name AS venue_name, o.list_id, l.name AS list_name, o.status, o.notes,
             o.created_by, o.created_at, o.updated_at, o.submitted_at, o.submitted_by,
             o.requested_by, o.requested_at, o.supplier_options, o.returned_by, o.returned_at, o.return_note, o.split_from,
             (SELECT count(*)::int FROM supply_order_lines sl WHERE sl.order_id = o.id AND sl.tenant_id = ${req.tenantId} AND sl.qty > 0) AS line_count,
             (SELECT count(*)::int FROM purchase_orders po WHERE po.supply_order_id = o.id AND po.tenant_id = ${req.tenantId})
               + cardinality(o.added_to_po_ids) AS po_count
        FROM supply_orders o
        JOIN venues v ON v.id = o.venue_id AND v.tenant_id = ${req.tenantId}
        LEFT JOIN order_lists l ON l.id = o.list_id AND l.tenant_id = ${req.tenantId}
       WHERE o.tenant_id = ${req.tenantId}
         ${venueId ? tx`AND o.venue_id = ${venueId}` : tx``}
         ${status ? tx`AND o.status = ${status}` : tx``}
       ORDER BY ${status === 'requested' ? tx`o.requested_at` : tx`o.updated_at DESC`}
       LIMIT 100
    `)
  })

  // Start an order for a venue from a list (or none, to add items by hand).
  // A draft already open for the same venue and list is reused.
  app.post('/orders', { preHandler: canDraft }, async req => {
    const b = z.object({ venue_id: uuid, list_id: uuid.nullable().optional() }).parse(req.body || {})
    const who = await accessOf(req)
    return withTenant(req.tenantId, async tx => {
      await loadVenue(tx, req.tenantId, b.venue_id)
      if (b.list_id) {
        await ownList(tx, req.tenantId, b.list_id)
        const [onVenue] = await tx`
          SELECT 1 FROM order_list_venues WHERE list_id = ${b.list_id} AND venue_id = ${b.venue_id} AND tenant_id = ${req.tenantId}
        `
        if (!onVenue) throw httpError(422, 'That order list is not set up for this venue')
      }
      let [o] = await tx`
        SELECT * FROM supply_orders
         WHERE tenant_id = ${req.tenantId} AND venue_id = ${b.venue_id} AND status = 'draft'
           AND list_id IS NOT DISTINCT FROM ${b.list_id ?? null}
         ORDER BY updated_at DESC LIMIT 1
      `
      if (!o) {
        ;[o] = await tx`
          INSERT INTO supply_orders (tenant_id, venue_id, list_id, created_by)
          VALUES (${req.tenantId}, ${b.venue_id}, ${b.list_id ?? null}, ${who.by}) RETURNING *
        `
      }
      return loadOrder(tx, req.tenantId, o, who)
    })
  })

  app.get('/orders/:id', { preHandler: canRead }, async req => {
    const who = await accessOf(req)
    return withTenant(req.tenantId, async tx => {
      const o = await ownOrder(tx, req.tenantId, req.params.id)
      const out = await loadOrder(tx, req.tenantId, o, who)
      if (o.status === 'submitted') {
        out.purchase_orders = (await poList(tx, req.tenantId, { supplyOrderId: o.id })).map(p => hideMoney(p, who.prices))
      }
      return out
    })
  })

  // The order's own note; and, on a request waiting for approval, its delivery days and the notes to the
  // suppliers, changed by an approver without ordering it yet (changedOptions()).
  app.patch('/orders/:id', { preHandler: canDraftOrApprove }, async req => {
    const b = OrderDetailsBody.parse(req.body || {})
    const who = await accessOf(req)
    return withTenant(req.tenantId, async tx => {
      const o = await ownOrder(tx, req.tenantId, req.params.id, { lock: true })
      assertEditable(o, who)
      const changes = {
        ...(b.notes !== undefined ? { notes: b.notes } : {}),
        ...(b.suppliers ? { supplier_options: tx.json(await changedOptions(tx, req.tenantId, o, b.suppliers, who)) } : {}),
      }
      if (!Object.keys(changes).length) return loadOrder(tx, req.tenantId, o, who)
      const [u] = await tx`
        UPDATE supply_orders SET ${tx(changes)}, updated_at = now() WHERE id = ${o.id} AND tenant_id = ${req.tenantId} RETURNING *`
      return loadOrder(tx, req.tenantId, u, who)
    })
  })

  // Saves the given lines (autosave sends only what changed). qty 0 keeps
  // the line so a picked supplier is remembered. A line with a quantity is
  // pinned to a price: the one given, else the one it already has, else the
  // venue's usual one now, so a later change of usual supplier or a price
  // switched off never moves it by itself (loadOrder() shows it instead).
  // A request waiting for approval is changed only by an approver.
  app.put('/orders/:id/lines', { preHandler: canDraftOrApprove }, async req => {
    const { lines, shown } = LinesBody.parse(req.body || {})
    const who = await accessOf(req)
    return withTenant(req.tenantId, async tx => {
      const o = await ownOrder(tx, req.tenantId, req.params.id, { lock: true })
      assertEditable(o, who)
      const itemIds = [...new Set(lines.map(l => l.item_id))]
      await checkItems(tx, req.tenantId, [...new Set([...itemIds, ...lines.map(l => l.instead_of).filter(Boolean)])])
      if (shown) {
        const has = new Map((await tx`SELECT item_id, qty::float8 AS qty FROM supply_order_lines WHERE order_id = ${o.id} AND tenant_id = ${req.tenantId}`).map(r => [r.item_id, r.qty]))
        if (shown.some(s => Math.abs((has.get(s.item_id) || 0) - s.qty) > 0.0005)) {
          throw httpError(409, 'Somebody changed these lines since, so nothing was changed. Look at the order again.', { code: 'order_changed' })
        }
      }
      const quoteIds = [...new Set(lines.map(l => l.quote_id).filter(Boolean))]
      if (quoteIds.length) {
        const qs = await tx`SELECT id, item_id FROM inv_quotes WHERE id = ANY(${quoteIds}::uuid[]) AND tenant_id = ${req.tenantId}`
        const qItem = new Map(qs.map(q => [q.id, q.item_id]))
        for (const l of lines) {
          if (l.quote_id && qItem.get(l.quote_id) !== l.item_id) throw httpError(404, 'Quote not found for this item')
        }
      }
      const stored = new Map((await tx`
        SELECT item_id, quote_id FROM supply_order_lines
         WHERE order_id = ${o.id} AND tenant_id = ${req.tenantId} AND item_id = ANY(${itemIds}::uuid[])
      `).map(r => [r.item_id, r.quote_id]))
      const unpinned = lines.filter(l => l.qty > 0 && !(l.quote_id !== undefined ? l.quote_id : stored.get(l.item_id)))
      const { picks } = unpinned.length
        ? await resolveQuotes(tx, req.tenantId, o.venue_id, [...new Set(unpinned.map(l => l.item_id))])
        : { picks: new Map() }
      for (const l of lines) {
        let quoteId = l.quote_id
        if (unpinned.includes(l)) quoteId = picks.get(l.item_id)?.quote?.id ?? quoteId
        await tx`
          INSERT INTO supply_order_lines (order_id, item_id, tenant_id, quote_id, qty, instead_of)
          VALUES (${o.id}, ${l.item_id}, ${req.tenantId}, ${quoteId ?? null}, ${l.qty}, ${l.qty > 0 && l.instead_of !== l.item_id ? l.instead_of ?? null : null})
          ON CONFLICT (order_id, item_id) DO UPDATE
            SET qty = EXCLUDED.qty,
                instead_of = CASE WHEN EXCLUDED.qty <= 0 THEN NULL WHEN ${l.instead_of === undefined} THEN supply_order_lines.instead_of ELSE EXCLUDED.instead_of END,
                quote_id = CASE WHEN ${quoteId === undefined} THEN supply_order_lines.quote_id ELSE EXCLUDED.quote_id END
        `
      }
      const [u] = await tx`UPDATE supply_orders SET updated_at = now() WHERE id = ${o.id} AND tenant_id = ${req.tenantId} RETURNING updated_at`
      return { ok: true, updated_at: u.updated_at }
    })
  })

  // One tap: an item set to stand in for this line takes its place (inventory.substitutes): the same
  // amount in its own packs, on its usual price here unless that can't come either. qty and quote_id are
  // what the line showed: a second go after a lost answer, or somebody else's change, is refused.
  app.post('/orders/:id/swap', { preHandler: canDraftOrApprove }, async req => {
    const b = SwapBody.parse(req.body || {})
    const who = await accessOf(req)
    return withTenant(req.tenantId, async tx => {
      const o = await ownOrder(tx, req.tenantId, req.params.id, { lock: true })
      assertEditable(o, who)
      const [line] = await tx`
        SELECT l.item_id, l.quote_id, l.qty::float8 AS qty, l.instead_of, i.name FROM supply_order_lines l JOIN inv_items i ON i.id = l.item_id AND i.tenant_id = l.tenant_id
         WHERE l.order_id = ${o.id} AND l.item_id = ${b.item_id} AND l.tenant_id = ${req.tenantId}`
      if (!line || !(line.qty > 0) || Math.abs(line.qty - b.qty) > 0.0005) {
        throw httpError(409, 'This line changed while you had the order open, so nothing was swapped. Look at it again first.', { code: 'order_changed' })
      }
      const stand = (await standInsFor(tx, req.tenantId, o, line.item_id)).find(s => s.item_id === b.to_item_id)
      if (!stand) throw httpError(404, `That item isn't set to stand in for ${line.name} any more`)
      const to = stand.to
      if (!to) throw httpError(422, `Nobody can deliver ${stand.name} for this order either`, { code: 'substitute_out' })
      const from = line.quote_id ? (await loadQuotesById(tx, req.tenantId, [line.quote_id])).get(line.quote_id) : null
      const [has] = await tx`SELECT quote_id, qty::float8 AS qty, instead_of FROM supply_order_lines WHERE order_id = ${o.id} AND item_id = ${stand.item_id} AND tenant_id = ${req.tenantId}`
      // Already on the order: this much more of it, on its own price where that can come, else all of it on the one that can.
      const own = has?.qty > 0 && has.quote_id ? (await loadQuotesById(tx, req.tenantId, [has.quote_id])).get(has.quote_id) : null
      const quote = stand.comes(own) || to
      const qty = has?.qty > 0 ? fitQty(convertQty(has.qty, own, quote) + convertQty(line.qty, from, quote), quote) : convertQty(line.qty, from, quote)
      await tx`
        INSERT INTO supply_order_lines (order_id, item_id, tenant_id, quote_id, qty, instead_of)
        VALUES (${o.id}, ${stand.item_id}, ${req.tenantId}, ${quote.id}, ${qty}, ${line.item_id})
        ON CONFLICT (order_id, item_id) DO UPDATE SET quote_id = EXCLUDED.quote_id, qty = EXCLUDED.qty, instead_of = EXCLUDED.instead_of`
      await tx`UPDATE supply_order_lines SET qty = 0, instead_of = NULL WHERE order_id = ${o.id} AND item_id = ${line.item_id} AND tenant_id = ${req.tenantId}`
      const [u] = await tx`UPDATE supply_orders SET updated_at = now() WHERE id = ${o.id} AND tenant_id = ${req.tenantId} RETURNING *`
      return {
        // For Put it back (PUT /orders/:id/lines): both lines as they were, and as they are now.
        was: [
          { item_id: line.item_id, qty: line.qty, quote_id: line.quote_id, instead_of: line.instead_of },
          { item_id: stand.item_id, qty: has?.qty ?? 0, quote_id: has?.quote_id ?? null, instead_of: has?.instead_of ?? null },
        ],
        shown: [{ item_id: line.item_id, qty: 0 }, { item_id: stand.item_id, qty }],
        from: line.name, to: stand.name, to_item_id: stand.item_id, qty, pack_label: packLabel(quote),
        order: await loadOrder(tx, req.tenantId, u, who),
      }
    })
  })

  // Take extra (not on the list) lines off the order.
  app.delete('/orders/:id/lines/:itemId', { preHandler: canDraftOrApprove }, async req => {
    const who = await accessOf(req)
    return withTenant(req.tenantId, async tx => {
      const o = await ownOrder(tx, req.tenantId, req.params.id)
      assertEditable(o, who)
      await tx`DELETE FROM supply_order_lines WHERE order_id = ${o.id} AND item_id = ${req.params.itemId} AND tenant_id = ${req.tenantId}`
      return { ok: true }
    })
  })

  // Suggest quantities for one supplier's lines (inventory phase 9a,
  // docs/INVENTORY.md 9): the forecast use until the delivery after next plus
  // the buffer, less on hand and on order, in packs up to the price's minimum
  // and steps (suggestFor(), shared/forecast.js). Every suggestion is kept
  // (supply_order_suggestions, with its working; the last one per line is
  // `latest`), so it can be judged against what is placed and received; one
  // asked again the same day with the same answer replaces the last, so
  // tapping twice isn't two suggestions. The line's quantity changes only when
  // the person OKs it or types over it (PUT /orders/:id/lines). Lines with no
  // sales history and no par get no suggestion. Needs the right to change
  // the order and Stock view (it reads what is on hand). dry_run answers the
  // same and keeps nothing.
  app.post('/orders/:id/suggest', { preHandler: canDraftOrApprove }, async req => {
    const b = SuggestBody.parse(req.body || {})
    const who = await accessOf(req)
    if (!who.stock) throw httpError(403, 'Suggesting quantities needs Stock view: it reads what is on hand')
    // Kept under the person, as the stock documents keep them: the PIN person on a shared device.
    const suggestedBy = (await stockPerson(req)).by
    const made = await withTenant(req.tenantId, async tx => {
      const o = await ownOrder(tx, req.tenantId, req.params.id, { lock: true })
      assertEditable(o, who)
      const [own] = await tx`SELECT id FROM suppliers WHERE id = ${b.supplier_id} AND tenant_id = ${req.tenantId}`
      if (!own) throw httpError(404, 'Supplier not found')
      if (b.item_ids) await checkItems(tx, req.tenantId, [...new Set(b.item_ids)])
      const venue = await loadVenue(tx, req.tenantId, o.venue_id)
      const { today } = await venueToday(tx, req.tenantId, venue.id)
      if (b.delivery_date && b.delivery_date < today) throw httpError(422, 'The delivery day has gone: pick today or later', { code: 'delivery_date' })
      const supplier = (await loadSuppliersForVenue(tx, req.tenantId, venue, [b.supplier_id]))[b.supplier_id]
      let items = await supplierLines(tx, req.tenantId, o, venue.id, b.supplier_id)
      if (b.item_ids) {
        const off = b.item_ids.filter(id => !items.some(i => i.item_id === id))
        if (off.length) throw httpError(422, `Not on this order from ${supplier.name}`, { code: 'suggest_items', item_ids: off })
        items = items.filter(i => b.item_ids.includes(i.item_id))
      }
      const asked = o.supplier_options?.[b.supplier_id]?.delivery_date
      const deliveryDate = b.delivery_date || (asked && asked >= today ? asked : null)
      const s = await suggestFor(tx, req.tenantId, { venue, supplier, items, deliveryDate, orderId: o.id })
      const at = new Date()
      const kept = s.lines.filter(l => l.qty != null && (l.basis === 'forecast' || l.basis === 'par'))
      const qtyOf = new Map(items.map(i => [i.item_id, i.qty]))
      const stamp = stampOf([o.id, s.next_delivery, s.after, s.lines.map(l => [l.item_id, l.quote_id ?? null, kept.includes(l) ? l.qty : null, qtyOf.get(l.item_id) ?? 0])
        .sort((a, b) => (a[0] < b[0] ? -1 : 1))])
      if (b.stamp && b.stamp !== stamp) throw httpError(409, 'What would be suggested, or the order, changed since it was shown: ask for it again', { code: 'changed_meanwhile' })
      const last = new Map((await tx`
        SELECT id, item_id, quote_id, qty_base::float8 AS qty_base, delivery_date::text AS delivery_date, window_from::text AS window_from,
               window_to::text AS window_to
          FROM supply_order_suggestions WHERE order_id = ${o.id} AND tenant_id = ${req.tenantId} AND latest
      `).map(r => [r.item_id, r]))
      for (const l of b.dry_run ? [] : kept) {
        const working = {
          summary: l.summary, words: l.words, pack_label: l.pack_label, on_hand: l.on_hand, on_order: l.on_order, other_base: l.other_base,
          buffer_pct: l.buffer_pct, buffer_base: l.buffer_base, target_base: l.target_base, need_base: l.need_base,
          pack_base_qty: l.pack_base_qty, raised: l.raised, par_base: l.par_base, next_delivery: s.next_delivery, days: l.days,
        }
        const was = last.get(l.item_id)
        const again = was && was.quote_id === l.quote_id && Math.abs(was.qty_base - l.suggested_base) < 1e-6 &&
          was.delivery_date === s.next_delivery && was.window_from === s.window.from && was.window_to === s.after
        if (again) await tx`DELETE FROM supply_order_suggestions WHERE id = ${was.id} AND tenant_id = ${req.tenantId}`
        else if (was) await tx`UPDATE supply_order_suggestions SET latest = false WHERE id = ${was.id} AND tenant_id = ${req.tenantId}`
        await tx`
          INSERT INTO supply_order_suggestions ${tx({
            tenant_id: req.tenantId, order_id: o.id, item_id: l.item_id, quote_id: l.quote_id, supplier_id: b.supplier_id,
            basis: l.basis, qty: l.qty, qty_base: l.suggested_base, forecast_base: l.forecast_base,
            delivery_date: s.next_delivery, window_from: s.window.from, window_to: s.after,
            working: tx.json(working), suggested_at: at, suggested_by: suggestedBy,
          })}
        `
      }
      if (kept.length && !b.dry_run) await tx`UPDATE supply_orders SET updated_at = now() WHERE id = ${o.id} AND tenant_id = ${req.tenantId}`
      return { order_id: o.id, stamp, ...s, lines: s.lines.map(l => ({ ...l, current_qty: qtyOf.get(l.item_id) ?? 0, kept: kept.includes(l) })) }
    })
    return made
  })

  // A supplier's basket brought into the order: pasted text (CODE:QTY,
  // one a line, or a CSV), a CSV or Excel file (base64) or rows (Pepper).
  // Codes are matched to the supplier's live prices (one code, one product); a
  // line without one of their codes to the one product with exactly its name
  // (marked by: 'name'), else listed with the prices it may mean for a person
  // to say (`picks`, sent back with the same basket).
  // and the order changed to match: lines added, quantities changed (also
  // moved onto this supplier's price from another), and with
  // remove_missing (the default) this supplier's lines the basket doesn't
  // have taken off. Quantities go up to the price's minimum and steps, as
  // placing does. Codes not found, switched off or on two products are
  // listed and left out. dry_run says what would change.
  app.post('/orders/:id/reconcile', { preHandler: canDraftOrApprove, bodyLimit: 6 * 1024 * 1024 }, async req => {
    const b = ReconcileBody.parse(req.body || {})
    const given = [b.file, b.text, b.rows].filter(v => v != null).length
    if (given !== 1) throw httpError(400, 'Send the basket as a file, pasted lines or rows')
    // A CSV or text file is read like pasted text, an Excel file as a sheet, a saved email or page by its tables.
    const read = b.file != null ? basketFromFile(b.file)
      : b.text != null ? basketFromText(b.text)
      : { rows: b.rows.map((r, i) => ({ row: i + 1, code: r.code || undefined, qty: r.qty, name: r.name || undefined, pack: r.pack || undefined })) }
    if (read.error) throw httpError(422, read.error)
    if (!read.rows.length) throw httpError(422, 'No codes or products found in the basket')
    if (read.rows.length > BASKET_MAX_ROWS) throw httpError(422, `Bring in up to ${BASKET_MAX_ROWS} lines at a time`)
    const who = await accessOf(req)
    const apply = !b.dry_run
    return withTenant(req.tenantId, async tx => {
      const o = await ownOrder(tx, req.tenantId, req.params.id, { lock: apply })
      assertEditable(o, who)
      const [supplier] = await tx`SELECT id, name, is_active FROM suppliers WHERE id = ${b.supplier_id} AND tenant_id = ${req.tenantId}`
      if (!supplier) throw httpError(404, 'Supplier not found')
      if (!supplier.is_active) throw httpError(422, `${supplier.name} is switched off in Suppliers`)
      const quotes = await tx`
        SELECT q.id, q.item_id, q.supplier_code, q.product_name, q.pack_name, q.pack_count::float8 AS pack_count,
               q.pack_qty::float8 AS pack_qty, q.pack_unit, q.min_qty::float8 AS min_qty,
               q.order_multiple::float8 AS order_multiple, (q.is_active AND i.is_active) AS live, i.name AS item_name
          FROM inv_quotes q JOIN inv_items i ON i.id = q.item_id AND i.tenant_id = ${req.tenantId}
         WHERE q.tenant_id = ${req.tenantId} AND q.supplier_id = ${supplier.id}
         ORDER BY lower(i.name), q.id
      `
      const lines = await orderBasketLines(tx, req.tenantId, o)
      const basket = mergeBasket(read.rows)
      const diff = basketDiff({ basket: basket.lines, quotes, lines, supplierId: supplier.id, removeMissing: b.remove_missing !== false,
        picks: Object.fromEntries((b.picks || []).map(p => [p.key, p.quote_id])) })
      const stamp = stampOf([o.id, ...[diff.added, diff.changed, diff.removed].map(l => l.map(x => [x.item_id, x.quote_id, x.qty, x.from_qty ?? null]).sort((x, y) => (x[0] < y[0] ? -1 : 1)))])
      if (apply && b.stamp && b.stamp !== stamp) throw httpError(409, 'The order or their prices changed since this was shown: look at what would change again', { code: 'changed_meanwhile' })
      const out = {
        supplier: { id: supplier.id, name: supplier.name }, rows: read.rows.length, remove_missing: b.remove_missing !== false,
        ...(read.tables ? { tables: read.tables } : {}),
        ...diff, errors: [...basket.errors, ...diff.errors], dry_run: !apply, stamp,
      }
      if (!apply) return out
      for (const l of [...diff.added, ...diff.changed]) {
        await tx`
          INSERT INTO supply_order_lines (order_id, item_id, tenant_id, quote_id, qty)
          VALUES (${o.id}, ${l.item_id}, ${req.tenantId}, ${l.quote_id}, ${l.qty})
          ON CONFLICT (order_id, item_id) DO UPDATE SET qty = EXCLUDED.qty, quote_id = EXCLUDED.quote_id
        `
      }
      for (const l of diff.removed) {
        await tx`UPDATE supply_order_lines SET qty = 0 WHERE order_id = ${o.id} AND item_id = ${l.item_id} AND tenant_id = ${req.tenantId}`
      }
      const [u] = await tx`UPDATE supply_orders SET updated_at = now() WHERE id = ${o.id} AND tenant_id = ${req.tenantId} RETURNING *`
      return { ...out, order: await loadOrder(tx, req.tenantId, u, who) }
    })
  })

  // A draft by anyone who orders; a request waiting for approval (declined)
  // by an approver.
  app.delete('/orders/:id', { preHandler: canDraftOrApprove }, async req => {
    const who = await accessOf(req)
    return withTenant(req.tenantId, async tx => {
      const o = await ownOrder(tx, req.tenantId, req.params.id)
      assertEditable(o, who)
      await tx`DELETE FROM supply_orders WHERE id = ${o.id} AND tenant_id = ${req.tenantId}`
      return { ok: true }
    })
  })

  // Send a draft for approval, with the delivery day wanted from each
  // supplier and a note for the approver. What was asked for is kept, so
  // the approver's changes show against it. Purchasing Use is enough; the
  // request is kept under the person (the PIN person on a shared device), so
  // they can take it back.
  app.post('/orders/:id/request', { preHandler: canDraft }, async req => {
    const b = RequestBody.parse(req.body || {})
    const who = await accessOf(req)
    const out = await withTenant(req.tenantId, async tx => {
      const o = await ownOrder(tx, req.tenantId, req.params.id, { lock: true })
      draftOnly(o)
      const venue = await loadVenue(tx, req.tenantId, o.venue_id)
      const { lines, groups } = await orderLines(tx, req.tenantId, o, venue)
      assertAsShown(b.lines, lines)
      const now = venueNow(venue)
      const today = now.date
      const suppliers = await loadSuppliersForVenue(tx, req.tenantId, venue, [...groups.keys()])
      const suggested = suggestedDays(await loadSuggestions(tx, req.tenantId, o.id), o, suppliers, now)
      const options = {}
      for (const sid of groups.keys()) {
        const opt = b.suppliers?.[sid] || {}
        if (opt.delivery_date && opt.delivery_date < today) throw httpError(422, 'A delivery date is in the past')
        // The notes key only when one was sent: a note left out takes the
        // venue's driver instructions when placed, one cleared stays empty.
        const entry = {}
        if (opt.delivery_date || suggested[sid]) entry.delivery_date = opt.delivery_date || suggested[sid]
        if (opt.notes !== undefined) entry.notes = opt.notes
        if (Object.keys(entry).length) options[sid] = entry
      }
      const asked = Object.fromEntries(lines.map(l => [l.item_id, { qty: l.qty, quote_id: l.quote.id }]))
      const [u] = await tx`
        UPDATE supply_orders
           SET status = 'requested', requested_by = ${who.by}, requested_at = now(), requested_lines = ${tx.json(asked)},
               supplier_options = ${tx.json(options)},
               notes = ${b.note === undefined ? o.notes : b.note}, return_note = NULL, requested_device_id = ${who.device}, updated_at = now()
         WHERE id = ${o.id} AND tenant_id = ${req.tenantId}
        RETURNING *
      `
      return loadOrder(tx, req.tenantId, u, who)
    })
    // The people who can approve it, but not the one who asked. No prices in a notice.
    tellLater(req, {
      venueId: out.venue_id, tag: 'order-asked:' + out.id, url: '/purchasing?order=' + out.id, module: 'purchasing_approve', level: 'manage', exceptEmail: who.by,
      title: 'An order to approve', body: `${out.venue_name}: ${out.list_name || 'other items'}, asked for by ${out.requested_by || 'someone'}`,
    })
    return out
  })

  // An approver sends a request back to be changed: a draft again, with a
  // note saying why.
  app.post('/orders/:id/return', { preHandler: canApprove }, async req => {
    const { note } = z.object({ note: z.string().trim().min(1, 'Say why it is going back').max(2000) }).parse(req.body || {})
    const who = await accessOf(req)
    const out = await withTenant(req.tenantId, async tx => {
      const o = await ownOrder(tx, req.tenantId, req.params.id, { lock: true })
      if (o.status !== 'requested') throw httpError(409, 'Only an order waiting for approval can be sent back')
      const [u] = await tx`
        UPDATE supply_orders
           SET status = 'draft', returned_by = ${who.by}, returned_at = now(), return_note = ${note}, updated_at = now()
         WHERE id = ${o.id} AND tenant_id = ${req.tenantId}
        RETURNING *
      `
      return loadOrder(tx, req.tenantId, u, who)
    })
    if (out.requested_by && out.requested_by !== who.by) tellLater(req, {
      venueId: out.venue_id, tag: 'order-back:' + out.id, url: '/purchasing?order=' + out.id, module: 'purchasing', level: 'use', toEmail: out.requested_by,
      title: 'Your order was sent back', body: `${out.venue_name}: ${out.list_name || 'other items'}. ${note}`.slice(0, 300),
    })
    return out
  })

  // The person who asked (or an approver) takes a request back to change it.
  app.post('/orders/:id/withdraw', { preHandler: canDraftOrApprove }, async req => {
    const who = await accessOf(req)
    return withTenant(req.tenantId, async tx => {
      const o = await ownOrder(tx, req.tenantId, req.params.id, { lock: true })
      if (o.status !== 'requested') throw httpError(409, 'This order is not waiting for approval')
      if (!orderActions(o, who).can_withdraw) throw httpError(403, 'Only the person who asked, or an approver, can take this request back')
      const [u] = await tx`
        UPDATE supply_orders SET status = 'draft', return_note = NULL, updated_at = now()
         WHERE id = ${o.id} AND tenant_id = ${req.tenantId}
        RETURNING *
      `
      return loadOrder(tx, req.tenantId, u, who)
    })
  })

  // An approver splits a request into two for different days: the moved
  // quantities become a second request (same list, same person asking) with
  // its own delivery day per supplier. Each is then placed on its own.
  app.post('/orders/:id/split', { preHandler: canApprove }, async req => {
    const b = SplitOrderBody.parse(req.body || {})
    const who = await accessOf(req)
    return withTenant(req.tenantId, async tx => {
      const o = await ownOrder(tx, req.tenantId, req.params.id, { lock: true })
      if (o.status !== 'requested') throw httpError(409, 'Only an order waiting for approval can be split here. One already ordered is split on its own page, under More.')
      const venue = await loadVenue(tx, req.tenantId, o.venue_id)
      const { lines } = await orderLines(tx, req.tenantId, o, venue)
      const lineBy = new Map(lines.map(l => [l.item_id, l]))
      const moves = new Map()
      for (const m of b.lines) {
        const l = lineBy.get(m.item_id)
        if (!l && m.of != null) throw lineGone()
        if (!l) throw httpError(422, 'That item is not on this order')
        assertStill(m.of, l.qty, l.name)
        const total = (moves.get(m.item_id) || 0) + m.qty
        if (total > l.qty + 1e-9) throw httpError(422, `Only ${fmtNum(l.qty)} of ${l.name} can move`)
        moves.set(m.item_id, total)
      }
      if (lines.every(l => (moves.get(l.item_id) || 0) >= l.qty - 1e-9)) {
        throw httpError(422, 'That moves the whole order: change its delivery days instead')
      }
      for (const [itemId, qty] of moves) {
        const l = lineBy.get(itemId)
        checkSplitQty(l.name, l.qty, qty, l.quote)
      }
      const movedSuppliers = [...new Set(lines.filter(l => moves.has(l.item_id)).map(l => l.quote.supplier_id))]
      const suppliers = await loadSuppliersForVenue(tx, req.tenantId, venue, movedSuppliers)
      const now = venueNow(venue)
      const options = {}
      for (const sid of movedSuppliers) {
        const s = suppliers[sid]
        const date = b.suppliers?.[sid]?.delivery_date
        if (!date) throw httpError(422, `Pick a delivery day for the second order from ${s.name}`)
        const agreed = checkDeliveryDay(s, date, now, b.suppliers[sid].agreed)
        const first = o.supplier_options?.[sid]?.delivery_date || s.next_delivery
        if (date === first) throw httpError(422, `The second order from ${s.name} must be for another day than this one`)
        // Who agreed the day goes with the second request, and onto its purchase order when it is placed.
        options[sid] = { delivery_date: date, ...(agreed ? { agreed: dayAgreed(agreed, who.by, b.suppliers[sid].agreed_with) } : {}) }
        const firstOpt = o.supplier_options?.[sid] || {}
        if (b.suppliers[sid].notes !== undefined) options[sid].notes = b.suppliers[sid].notes
        else if (Object.prototype.hasOwnProperty.call(firstOpt, 'notes')) options[sid].notes = firstOpt.notes
      }
      const asked = o.requested_lines || {}
      const newAsked = {}
      const leftAsked = { ...asked }
      for (const [itemId, qty] of moves) {
        const was = Number(asked[itemId]?.qty ?? 0)
        newAsked[itemId] = { qty: Math.min(qty, was), quote_id: lineBy.get(itemId).quote.id }
        if (asked[itemId]) leftAsked[itemId] = { ...asked[itemId], qty: Math.max(0, was - qty) }
      }
      const [n] = await tx`
        INSERT INTO supply_orders (tenant_id, venue_id, list_id, status, notes, created_by, requested_by, requested_at,
                                   requested_lines, supplier_options, split_from, requested_device_id)
        VALUES (${req.tenantId}, ${o.venue_id}, ${o.list_id}, 'requested', ${o.notes}, ${o.created_by}, ${o.requested_by},
                ${o.requested_at}, ${tx.json(newAsked)}, ${tx.json(options)}, ${o.id}, ${o.requested_device_id})
        RETURNING id
      `
      for (const [itemId, qty] of moves) {
        const l = lineBy.get(itemId)
        await tx`
          INSERT INTO supply_order_lines (order_id, item_id, tenant_id, quote_id, qty)
          VALUES (${n.id}, ${itemId}, ${req.tenantId}, ${l.quote.id}, ${qty})
        `
        await tx`
          UPDATE supply_order_lines SET qty = GREATEST(qty - ${qty}, 0)
           WHERE order_id = ${o.id} AND item_id = ${itemId} AND tenant_id = ${req.tenantId}
        `
      }
      const [u] = await tx`
        UPDATE supply_orders SET requested_lines = ${o.requested_lines ? tx.json(leftAsked) : null}, updated_at = now()
         WHERE id = ${o.id} AND tenant_id = ${req.tenantId}
        RETURNING *
      `
      return { order: await loadOrder(tx, req.tenantId, u, who), new_order_id: n.id }
    })
  })

  // Place the order: one purchase order per supplier, each for the day it was
  // last suggested for, the day the request asked for (or the supplier's next delivery day) unless one is
  // given here. Quantities are rounded up to the supplier's minimum and
  // steps. A note never written takes the venue's driver instructions for
  // that supplier. When the venue already has an open purchase order from a
  // supplier for that day, nothing is placed (409 po_exists, every such
  // supplier listed) until the caller says, per supplier, whether to add the
  // lines to it (not once sent) or place a separate order. Suppliers that
  // take orders by email are emailed straight after (an order added to is
  // emailed whole), in the background; the rest wait in "To send". Needs
  // Order approval, or Purchasing Manage and an order up to the group's
  // value (place_up_to; 403 needs_approval over it).
  app.post('/orders/:id/submit', { preHandler: canDraftOrApprove }, async req => {
    const b = SubmitBody.parse(req.body || {})
    const who = await accessOf(req)
    const prices = who.prices
    const created = await withTenant(req.tenantId, async tx => {
      const o = await ownOrder(tx, req.tenantId, req.params.id, { lock: true })
      if (o.status === 'submitted') throw httpError(409, 'This order has already been sent to suppliers')
      if (o.status === 'draft' && !who.order) throw httpError(403, 'You can see orders but not fill them in')
      const { place_up_to: limit } = await loadPurchasingSettings(tx, req.tenantId)
      if (!who.approve && (o.status !== 'draft' || !who.manage || limit == null)) throw httpError(403, NOT_APPROVER)
      const venue = await loadVenue(tx, req.tenantId, o.venue_id)
      const { lines: all, groups } = await orderLines(tx, req.tenantId, o, venue)
      assertAsShown(b.lines, all)
      const overLimit = extra => !who.approve && !mayPlace(who, { limit, total: orderValue(all, venue.id) + extra })
      const tooMuch = () => httpError(403, 'This order is over the value you can place yourself. Send it for approval instead.', { code: 'needs_approval' })
      if (overLimit(0)) throw tooMuch()
      const suppliers = await loadSuppliersForVenue(tx, req.tenantId, venue, [...groups.keys()])
      const now = venueNow(venue)
      const asked = o.status === 'requested' ? o.supplier_options || {} : {}
      const suggested = suggestedDays(await loadSuggestions(tx, req.tenantId, o.id), o, suppliers, now)
      const pos = [], added = [], conflicts = []
      for (const [sid, group] of groups) {
        const s = suppliers[sid]
        const sent = b.suppliers?.[sid] || {}
        const opt = { ...(asked[sid] || {}), ...Object.fromEntries(Object.entries(sent).filter(([, v]) => v !== undefined)) }
        const deliveryDate = sent.delivery_date || suggested[sid] || asked[sid]?.delivery_date || s.next_delivery
        // The day asked for may have gone past its cutoff since: the approver
        // agrees it with the supplier or picks another.
        // Agreed when the request was split for that day: that agreement stands, unless another name is given.
        const before = asked[sid]?.agreed && asked[sid].delivery_date === deliveryDate ? asked[sid].agreed : null
        const problem = checkDeliveryDay(s, deliveryDate, now, sent.agreed || !!before)
        const agreed = before && problem && (sent.agreed_with ?? before.day_agreed_with ?? null) === (before.day_agreed_with ?? null)
          ? before : dayAgreed(problem, who.by, sent.agreed_with)
        const notes = Object.prototype.hasOwnProperty.call(opt, 'notes') ? opt.notes : s.driver_instructions ?? null
        const lines = group.map(l => ({ item: l.item, quote: l.quote, qty: fitQty(l.qty, l.quote) }))
        const open = await openPoFor(tx, req.tenantId, venue.id, sid, deliveryDate)
        if (open && !sent.existing) {
          conflicts.push({ supplier_id: sid, po_id: open.id, po_number: open.number, po_status: open.status, delivery_date: deliveryDate })
          continue
        }
        // An order they already have for that day counts too, added to or not, or two small ones would pass for one big one.
        if (open) {
          const [{ had }] = await tx`
            SELECT COALESCE(sum(subtotal), 0)::float8 AS had FROM purchase_orders
             WHERE tenant_id = ${req.tenantId} AND venue_id = ${venue.id} AND supplier_id = ${sid}
               AND delivery_date = ${deliveryDate}::date AND status IN ('to_send', 'sent')`
          if (overLimit(had)) throw tooMuch()
        }
        if (open && sent.existing === 'add') {
          if (open.status !== 'to_send') {
            throw httpError(422, `${orderNo(open.number)} has already gone to ${s.name}: make a separate order instead`,
              { code: 'po_sent', supplier_id: sid, po_id: open.id })
          }
          await addToPo(tx, req.tenantId, open, venue, lines, notes)
          // The day agreed for these lines, kept on the order they joined (an earlier agreement stands).
          if (agreed.day_agreed_by) {
            await tx`UPDATE purchase_orders SET ${tx(agreed)} WHERE id = ${open.id} AND tenant_id = ${req.tenantId} AND day_agreed_at IS NULL`
          }
          const [after] = await tx`SELECT subtotal::float8 AS subtotal FROM purchase_orders WHERE id = ${open.id} AND tenant_id = ${req.tenantId}`
          pos.push({ id: open.id, supplier: s, subtotal: after.subtotal })
          added.push(open.id)
          continue
        }
        const po = await createPurchaseOrder(tx, req.tenantId, {
          venue, supplier: s, deliveryDate, notes, lines,
          supplyOrderId: o.id, createdBy: who.by, requestedBy: o.status === 'requested' ? o.requested_by : null, agreed,
        })
        pos.push({ id: po.id, supplier: s, subtotal: Number(po.subtotal) })
      }
      if (conflicts.length) {
        const said = conflicts.map(c => `${suppliers[c.supplier_id].name} already has ${orderNoIn(c.po_number)} for that day (${c.po_status === 'to_send' ? 'not sent yet' : 'sent'})`)
        throw httpError(409, `${said.join('. ')}. Add to it, or make a separate order.`, { code: 'po_exists', conflicts })
      }
      // What went on the purchase orders for each line, after minimums and steps: what a suggestion is judged by.
      for (const l of [...groups.values()].flat()) {
        const placed = fitQty(l.qty, l.quote)
        await tx`
          UPDATE supply_order_lines SET placed_base = ${placed * Number(l.quote.pack_base_qty)}
           WHERE order_id = ${o.id} AND item_id = ${l.item_id} AND tenant_id = ${req.tenantId}`
      }
      await tx`
        UPDATE supply_orders SET status = 'submitted', submitted_at = now(), submitted_by = ${who.by},
               added_to_po_ids = ${added}::uuid[], updated_at = now()
         WHERE id = ${o.id} AND tenant_id = ${req.tenantId}
      `
      return { orderId: o.id, pos, added, asker: o.status === 'requested' ? o.requested_by : null, venue, ...(await askForEmails(tx, req.tenantId, pos, prices, who.by)) }
    })
    const { results } = created
    kickPoEmails(req.tenantId, created.emails, req.log)
    if (created.asker && created.asker !== who.by) tellLater(req, {
      venueId: created.venue.id, tag: 'order-placed:' + created.orderId, url: '/purchasing?order=' + created.orderId, module: 'purchasing', level: 'use', toEmail: created.asker,
      title: 'Your order was placed', body: `${created.venue.name}: ${created.pos.map(p => p.supplier.name).join(', ')}`.slice(0, 300),
    })
    const pos = await withTenant(req.tenantId, tx => poList(tx, req.tenantId, { supplyOrderId: created.orderId }))
    const fresh = new Set(created.pos.map(p => p.id))
    for (const p of pos.filter(x => fresh.has(x.id))) firePlaced(req, p, p.venue_timezone)
    return {
      order_id: created.orderId, results, added_to: created.added,
      purchase_orders: pos.map(p => hideMoney(p, prices)),
    }
  })

  /** The group's rules on placed orders (step 8B2), for one new purchase order: never waited for. */
  function firePlaced(req, p, timezone) {
    fireRulesLater(app, req.tenantId, {
      trigger: 'supplier_order', key: p.id, day: nowAt(timezone).date,
      venue_id: p.venue_id, venue: p.venue_name, supplier: p.supplier_name, number: String(p.number),
      total: Number(p.total) || 0, delivery_date: p.delivery_date,
    }, req.log)
  }

  // ── Purchase orders ──
  app.get('/pos', { preHandler: canRead }, async req => {
    const q = req.query || {}
    const statuses = String(q.status || '').split(',').filter(s => ['to_send', 'sent', 'received', 'cancelled'].includes(s))
    const prices = await showPrices(req)
    const rows = await withTenant(req.tenantId, tx => poList(tx, req.tenantId, {
      venueId: q.venue_id || null, supplierId: q.supplier_id || null, statuses,
      from: /^\d{4}-\d{2}-\d{2}$/.test(q.from || '') ? q.from : null,
      to: /^\d{4}-\d{2}-\d{2}$/.test(q.to || '') ? q.to : null,
      // A supplier's order reference, our PO number (PO-00012 or 12) or a
      // supplier's product code on one of its lines.
      q: String(q.q || '').trim().slice(0, 100) || null,
      // Soonest delivery first (Today's orders to send), else latest first.
      asc: q.order === 'asc',
      limit: Math.min(Number(q.limit) || 200, 500),
    }))
    return rows.map(r => hideMoney(r, prices))
  })

  app.get('/pos/:id', { preHandler: canRead }, async req => {
    const prices = await showPrices(req)
    return withTenant(req.tenantId, tx => poDetail(tx, req.tenantId, req.params.id, prices))
  })

  // A new delivery day is checked like placing (checkDeliveryDay(): agreed
  // for a day the supplier doesn't deliver or one past its cutoff). The day
  // and notes change only before it arrives; the supplier's order reference
  // can be added or corrected any time but once cancelled.
  app.patch('/pos/:id', { preHandler: canOrderOrApprove }, async req => {
    const { agreed, ...b } = z.object({
      delivery_date: date.optional(), notes: optText(2000), supplier_ref: optText(100), agreed: z.boolean().optional(),
      agreed_with: optText(200),
    }).parse(req.body || {})
    const agreedWith = b.agreed_with
    delete b.agreed_with
    const prices = await showPrices(req)
    const me = (await stockPerson(req)).by
    return withTenant(req.tenantId, async tx => {
      const po = await ownPo(tx, req.tenantId, req.params.id, { lock: true })
      if (po.status === 'cancelled') throw httpError(409, 'This order has been cancelled')
      if ((b.delivery_date !== undefined || b.notes !== undefined) && !['to_send', 'sent'].includes(po.status)) {
        throw httpError(409, 'This order can no longer be changed')
      }
      if (b.delivery_date !== undefined || b.notes !== undefined) await assertNotSending(tx, req.tenantId, po.id)
      if (b.delivery_date) {
        const [{ day }] = await tx`SELECT delivery_date::text AS day FROM purchase_orders WHERE id = ${po.id} AND tenant_id = ${req.tenantId}`
        if (b.delivery_date !== day) {
          const venue = await loadVenue(tx, req.tenantId, po.venue_id)
          const s = (await loadSuppliersForVenue(tx, req.tenantId, venue, [po.supplier_id]))[po.supplier_id]
          Object.assign(b, dayAgreed(checkDeliveryDay(s, b.delivery_date, venueNow(venue), agreed), me, agreedWith))
        } else delete b.delivery_date
      }
      const fields = Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined))
      if (Object.keys(fields).length) {
        await tx`UPDATE purchase_orders SET ${tx(fields)}, updated_at = now() WHERE id = ${po.id} AND tenant_id = ${req.tenantId}`
      }
      return poDetail(tx, req.tenantId, po.id, prices)
    })
  })

  // Change quantities (0 removes the line) or add products from the same
  // supplier (add: its active prices at today's price for the venue), while
  // the order hasn't gone to the supplier. Quantities are rounded up to the
  // supplier's minimum and steps (a changed line: the price's own today,
  // while it is for the same pack). A product already on the order tops its
  // line up rather than making a second line. Needs approval.
  app.put('/pos/:id/lines', { preHandler: canApprove }, async req => {
    const b = PoLinesBody.parse(req.body || {})
    const prices = await showPrices(req)
    return withTenant(req.tenantId, async tx => {
      const po = await ownPo(tx, req.tenantId, req.params.id, { lock: true })
      if (po.status !== 'to_send') throw httpError(409, 'Only an order not yet sent can be changed. Cancel it and order again.')
      await assertNotSending(tx, req.tenantId, po.id)
      const venue = await loadVenue(tx, req.tenantId, po.venue_id)
      const current = new Map((await loadPoLines(tx, req.tenantId, po.id)).map(l => [l.id, l]))
      for (const l of b.lines || []) {
        const row = current.get(l.id)
        if (!row) throw httpError(404, 'Line not found')
        if (l.qty <= 0) await tx`DELETE FROM purchase_order_lines WHERE id = ${l.id} AND tenant_id = ${req.tenantId}`
        else if (Math.abs(l.qty - row.qty) > 1e-9) {
          await tx`UPDATE purchase_order_lines SET qty = ${fitQty(l.qty, row)}, added_qty = LEAST(added_qty, ${fitQty(l.qty, row)}) WHERE id = ${l.id} AND tenant_id = ${req.tenantId}`
        }
      }
      if (b.add?.length) {
        const ids = [...new Set(b.add.map(a => a.quote_id))]
        const itemIds = (await tx`SELECT DISTINCT item_id FROM inv_quotes WHERE id = ANY(${ids}::uuid[]) AND tenant_id = ${req.tenantId}`).map(r => r.item_id)
        const quotes = [...(await loadItemQuotes(tx, req.tenantId, itemIds)).values()].flat()
        const items = new Map((await tx`
          SELECT i.id, i.name, i.storage, i.base_unit, i.is_active, c.name AS category_name
            FROM inv_items i LEFT JOIN inv_categories c ON c.id = i.category_id AND c.tenant_id = ${req.tenantId}
           WHERE i.id = ANY(${itemIds}::uuid[]) AND i.tenant_id = ${req.tenantId}
        `).map(i => [i.id, i]))
        const onOrder = new Map((await tx`
          SELECT id, quote_id, qty::float8 AS qty FROM purchase_order_lines
           WHERE po_id = ${po.id} AND tenant_id = ${req.tenantId} AND quote_id IS NOT NULL AND NOT added_on_receipt
        `).map(l => [l.quote_id, l]))
        const [{ n }] = await tx`SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM purchase_order_lines WHERE po_id = ${po.id} AND tenant_id = ${req.tenantId}`
        let sort = Number(n)
        for (const a of b.add) {
          const q = quotes.find(x => x.id === a.quote_id)
          if (!q || q.supplier_id !== po.supplier_id) throw httpError(422, 'That product is not from this supplier')
          const item = items.get(q.item_id)
          if (!item.is_active) throw httpError(422, `${item.name} is switched off on Items and prices`)
          const line = onOrder.get(q.id)
          if (line) {
            line.qty = fitQty(line.qty + a.qty, q)
            await tx`UPDATE purchase_order_lines SET qty = ${line.qty} WHERE id = ${line.id} AND tenant_id = ${req.tenantId}`
            continue
          }
          const [added] = await tx`
            INSERT INTO purchase_order_lines ${tx({
              tenant_id: req.tenantId, po_id: po.id, item_id: item.id, quote_id: q.id, item_name: item.name,
              category_name: item.category_name ?? null, storage: item.storage, base_unit: item.base_unit,
              supplier_code: q.supplier_code ?? null, product_name: q.product_name ?? null,
              pack_label: packLabel(q), pack_base_qty: q.pack_base_qty,
              price: quotePrice(q, venue.id), vat_rate: q.vat_rate, qty: fitQty(a.qty, q), sort_order: sort++,
            })}
            RETURNING id, quote_id, qty::float8 AS qty
          `
          onOrder.set(q.id, added)
        }
      }
      const [{ c }] = await tx`SELECT count(*)::int AS c FROM purchase_order_lines WHERE po_id = ${po.id} AND tenant_id = ${req.tenantId}`
      if (!c) throw httpError(422, 'An order needs at least one item. Cancel it instead.')
      await recalcPo(tx, req.tenantId, po.id)
      return poDetail(tx, req.tenantId, po.id, prices)
    })
  })

  // Email it to the supplier, in the background (services/poEmailSvc.js): the
  // answer is the order with its email on the way (`email.status`). 409 while
  // one is on its way already, so a second tap never sends a second copy.
  app.post('/pos/:id/send', { preHandler: canOrderOrApprove }, async req => {
    const prices = await showPrices(req)
    const me = (await stockPerson(req)).by
    const made = await withTenant(req.tenantId, async tx => {
      const po = await ownPo(tx, req.tenantId, req.params.id, { lock: true })
      if (!['to_send', 'sent'].includes(po.status)) throw httpError(409, 'This order can no longer be sent')
      if (po.no_order) throw httpError(409, 'This delivery was booked in without an order: there is no order to send')
      const [s] = await tx`SELECT name, email FROM suppliers WHERE id = ${po.supplier_id} AND tenant_id = ${req.tenantId}`
      if (!s.email) throw httpError(422, `${s.name} has no order email address`)
      const row = await queuePoEmail(tx, req.tenantId, po.id, me)
      return { row, po: await poDetail(tx, req.tenantId, po.id, prices) }
    })
    kickPoEmails(req.tenantId, [made.row.id], req.log)
    return made.po
  })

  // Marked as sent by hand (printed, phoned, put in on their website): with
  // the supplier's own order reference (required for suppliers set to need
  // it) and, when it went earlier, the time it went (the last 14 days, not
  // before the order was made).
  app.post('/pos/:id/mark-sent', { preHandler: canOrderOrApprove }, async req => {
    const who = (await stockPerson(req)).by
    const b = MarkSentBody.parse(req.body || {})
    const prices = await showPrices(req)
    return withTenant(req.tenantId, async tx => {
      const po = await ownPo(tx, req.tenantId, req.params.id, { lock: true })
      if (po.status !== 'to_send') throw httpError(409, 'This order is not waiting to be sent')
      // Sent another way: an email still waiting must not follow it.
      await dropPoEmails(tx, req.tenantId, po.id, 'Marked as sent another way')
      const [s] = await tx`SELECT name, ref_required FROM suppliers WHERE id = ${po.supplier_id} AND tenant_id = ${req.tenantId}`
      if (s.ref_required && !b.supplier_ref) {
        throw httpError(422, `${s.name} needs their order reference: type in the reference from their confirmation`, { code: 'supplier_ref' })
      }
      let sentAt = null
      if (b.sent_at) {
        sentAt = new Date(b.sent_at)
        const now = Date.now()
        if (sentAt.getTime() > now + 5 * 60_000) throw httpError(422, 'The time it went can\'t be in the future', { code: 'sent_at' })
        if (sentAt.getTime() < now - SENT_AT_DAYS * 86_400_000) {
          throw httpError(422, `The time it went must be in the last ${SENT_AT_DAYS} days`, { code: 'sent_at' })
        }
        // To the minute: a time picked as 10:00 counts for an order made at 10:00:30.
        const made = new Date(po.created_at)
        made.setSeconds(0, 0)
        if (sentAt < made) throw httpError(422, 'The time it went can\'t be before the order was made', { code: 'sent_at' })
      }
      await tx`
        UPDATE purchase_orders
           SET status = 'sent', sent_at = COALESCE(${sentAt ? sentAt.toISOString() : null}::timestamptz, now()),
               sent_by = ${who}, sent_via = ${b.via},
               supplier_ref = COALESCE(${b.supplier_ref ?? null}, supplier_ref), send_error = NULL,
               sent_details = ${tx.json(await loadSentDetails(tx, req.tenantId, po.id))}, updated_at = now()
         WHERE id = ${po.id} AND tenant_id = ${req.tenantId}
      `
      // On time or late, judged at the time it went (once: a resend keeps it).
      await judgeFirstSend(tx, req.tenantId, po.id)
      return poDetail(tx, req.tenantId, po.id, prices)
    })
  })

  // The PO as a file: pdf, xlsx, or html (for printing). It carries prices
  // only for someone who sees purchasing prices; the copy emailed to the
  // supplier always has them. csv is
  // the supplier's quick order: code, name, qty (no prices).
  app.get('/pos/:id/file', { preHandler: canRead }, async (req, reply) => {
    const format = ['pdf', 'xlsx', 'html', 'csv'].includes(req.query.format) ? req.query.format : 'pdf'
    const po = await withTenant(req.tenantId, tx => ownPo(tx, req.tenantId, req.params.id))
    // A delivery booked in without an order has no order to give the supplier.
    if (po.no_order) throw httpError(409, 'This delivery was booked in without an order: there is no order to print or send')
    const f = await poFile(req.tenantId, req.params.id, format, { prices: await showPrices(req) })
    reply.header('Content-Type', f.contentType)
    reply.header('Content-Disposition', `${format === 'html' ? 'inline' : 'attachment'}; filename="${f.filename}"`)
    return reply.send(f.content)
  })

  app.post('/pos/:id/cancel', { preHandler: canApprove }, async req => {
    const who = (await stockPerson(req)).by
    const prices = await showPrices(req)
    return withTenant(req.tenantId, async tx => {
      const po = await ownPo(tx, req.tenantId, req.params.id, { lock: true })
      if (!['to_send', 'sent'].includes(po.status)) throw httpError(409, po.status === 'received' ? 'This order is booked in, so it can\'t be cancelled' : 'This order is cancelled already')
      await dropPoEmails(tx, req.tenantId, po.id, 'The order was cancelled')
      await tx`
        UPDATE purchase_orders SET status = 'cancelled', cancelled_at = now(), cancelled_by = ${who}, send_error = NULL, updated_at = now()
         WHERE id = ${po.id} AND tenant_id = ${req.tenantId}
      `
      return poDetail(tx, req.tenantId, po.id, prices)
    })
  })

  // Split a purchase order into two for different days: the moved
  // quantities become a second order to the same supplier (same prices,
  // notes and delivery charge) for another delivery day. An order already
  // with the supplier goes back to To send as amended, and when the supplier
  // takes orders by email both are emailed straight away.
  app.post('/pos/:id/split', { preHandler: canApprove }, async req => {
    const b = SplitPoBody.parse(req.body || {})
    const prices = await showPrices(req)
    const me = (await stockPerson(req)).by
    const made = await withTenant(req.tenantId, async tx => {
      const po = await ownPo(tx, req.tenantId, req.params.id, { lock: true })
      if (!['to_send', 'sent'].includes(po.status)) throw httpError(409, 'Only an order that hasn\'t arrived can be split')
      await assertNotSending(tx, req.tenantId, po.id)
      const venue = await loadVenue(tx, req.tenantId, po.venue_id)
      const [{ day }] = await tx`SELECT delivery_date::text AS day FROM purchase_orders WHERE id = ${po.id} AND tenant_id = ${req.tenantId}`
      if (b.delivery_date === day) throw httpError(422, 'The second order must be for another day than this one')
      const sup = (await loadSuppliersForVenue(tx, req.tenantId, venue, [po.supplier_id]))[po.supplier_id]
      const agreed = dayAgreed(checkDeliveryDay(sup, b.delivery_date, venueNow(venue), b.agreed), me, b.agreed_with)
      const lines = await loadPoLines(tx, req.tenantId, po.id)
      const lineBy = new Map(lines.map(l => [l.id, l]))
      const moves = movesOf(b.lines, lineBy)
      if (lines.every(l => (moves.get(l.id) || 0) >= l.qty - 1e-9)) {
        throw httpError(422, 'That moves the whole order: change its delivery day instead')
      }
      for (const [id, qty] of moves) {
        const l = lineBy.get(id)
        checkSplitQty(l.item_name, l.qty, qty, l)
      }
      const number = await nextPoNumber(tx, req.tenantId)
      const [n] = await tx`
        INSERT INTO purchase_orders (tenant_id, number, supply_order_id, venue_id, supplier_id, status, delivery_date, notes,
                                     delivery_charge, created_by, requested_by, split_from,
                                     day_agreed_by, day_agreed_at, day_agreed_with, day_agreed_for)
        VALUES (${req.tenantId}, ${number}, ${po.supply_order_id}, ${po.venue_id}, ${po.supplier_id}, 'to_send', ${b.delivery_date},
                ${b.notes === undefined ? po.notes : b.notes}, ${po.delivery_charge}, ${me}, ${po.requested_by}, ${po.id},
                ${agreed.day_agreed_by}, ${agreed.day_agreed_at}, ${agreed.day_agreed_with}, ${agreed.day_agreed_for})
        RETURNING id
      `
      for (const l of lines) {
        const qty = moves.get(l.id)
        if (!qty) continue
        const addedMoved = await takeOff(tx, req.tenantId, l, qty)
        await tx`
          INSERT INTO purchase_order_lines ${tx({
            tenant_id: req.tenantId, po_id: n.id, item_id: l.item_id, quote_id: l.quote_id, item_name: l.item_name,
            category_name: l.category_name, storage: l.storage, base_unit: l.base_unit, supplier_code: l.supplier_code,
            product_name: l.product_name, pack_label: l.pack_label, pack_base_qty: l.pack_base_qty, price: l.price, vat_rate: l.vat_rate, qty,
            added_qty: addedMoved, sort_order: l.sort_order,
          })}
        `
      }
      // Orders that added to this one are on both parts now.
      await tx`
        UPDATE supply_orders SET added_to_po_ids = array_append(added_to_po_ids, ${n.id}::uuid)
         WHERE tenant_id = ${req.tenantId} AND ${po.id}::uuid = ANY(added_to_po_ids)`
      await recalcPo(tx, req.tenantId, po.id)
      await recalcPo(tx, req.tenantId, n.id)
      const wasSent = po.status === 'sent'
      if (wasSent) await amended(tx, req.tenantId, po.id, me)
      const supplier = (await loadSuppliersForVenue(tx, req.tenantId, venue, [po.supplier_id]))[po.supplier_id]
      const totals = await tx`SELECT id, subtotal::float8 AS subtotal FROM purchase_orders WHERE id IN (${po.id}, ${n.id}) AND tenant_id = ${req.tenantId}`
      const sub = new Map(totals.map(t => [t.id, t.subtotal]))
      // Only an order the supplier already had is emailed again, both parts: the person was told so when they split it.
      const asked = wasSent
        ? await askForEmails(tx, req.tenantId, [po.id, n.id].map(id => ({ id, supplier, subtotal: sub.get(id) })), prices, me)
        : { results: [], emails: [] }
      return { poId: po.id, newId: n.id, wasSent, ...asked }
    })
    kickPoEmails(req.tenantId, made.emails, req.log)
    return withTenant(req.tenantId, async tx => ({
      po: await poDetail(tx, req.tenantId, made.poId, prices),
      new_po: await poDetail(tx, req.tenantId, made.newId, prices),
      was_sent: made.wasSent,
      results: made.results,
    }))
  })

  // The other suppliers that sell what is on a purchase order, for ordering
  // part of it from one of them: { suppliers: [{ id, name, its delivery
  // settings at the venue, lines: { [line id]: the price it would go on } }] }.
  // Each line takes that supplier's price by the rule every order uses
  // (chooseQuote() over its own prices).
  app.get('/pos/:id/other-suppliers', { preHandler: canApprove }, async req => {
    const prices = await showPrices(req)
    return withTenant(req.tenantId, async tx => {
      const po = await ownPo(tx, req.tenantId, req.params.id)
      const venue = await loadVenue(tx, req.tenantId, po.venue_id)
      const offers = await otherOffers(tx, req.tenantId, po, venue)
      const first = (await loadSuppliersForVenue(tx, req.tenantId, venue, [po.supplier_id]))[po.supplier_id]
      return {
        ...(prices ? { min_order: first?.min_order ?? null } : {}),
        suppliers: [...offers.values()].map(o => ({
          ...supplierView(o.supplier, prices), delivery_choices: deliveryDateChoices(o.supplier, 8),
          lines: Object.fromEntries([...o.lines].map(([id, q]) => [id, quoteView(q, venue.id, prices)])),
        })).sort((a, b) => a.name.localeCompare(b.name)),
      }
    })
  })

  // Part of a purchase order ordered from another supplier instead: the
  // amounts moved (packs of this order) become a new purchase order in that
  // supplier's packs (convertQty(), its minimum and steps) at its prices, for
  // the day given, emailed or left in To send as placing does. This order
  // keeps the rest; when its supplier already had it, it goes back to To send
  // as amended, its next copy lists what changed (sinceSent()), and it is
  // emailed only when the person says so (tell_first).
  app.post('/pos/:id/move', { preHandler: canApprove }, async req => {
    const b = MovePoBody.parse(req.body || {})
    const prices = await showPrices(req)
    const me = (await stockPerson(req)).by
    const made = await withTenant(req.tenantId, async tx => {
      const po = await ownPo(tx, req.tenantId, req.params.id, { lock: true })
      if (!['to_send', 'sent'].includes(po.status)) throw httpError(409, 'Only an order that hasn\'t arrived can be split')
      await assertNotSending(tx, req.tenantId, po.id)
      const venue = await loadVenue(tx, req.tenantId, po.venue_id)
      if (b.supplier_id === po.supplier_id) throw httpError(422, 'Pick another supplier than this order\'s')
      // The lines first: tapped again after all of the one they sell had moved, that is what is said.
      const lines = await loadPoLines(tx, req.tenantId, po.id)
      const lineBy = new Map(lines.map(l => [l.id, l]))
      const moves = movesOf(b.lines, lineBy)
      const offer = (await otherOffers(tx, req.tenantId, po, venue)).get(b.supplier_id)
      if (!offer) throw httpError(404, 'That supplier sells nothing on this order')
      const supplier = offer.supplier
      const agreed = dayAgreed(checkDeliveryDay(supplier, b.delivery_date, venueNow(venue), b.agreed), me, b.agreed_with)
      if (lines.every(l => (moves.get(l.id) || 0) >= l.qty - 1e-9)) {
        throw httpError(422, `That moves the whole order: cancel this one and order from ${supplier.name} instead`)
      }
      const open = await openPoFor(tx, req.tenantId, venue.id, supplier.id, b.delivery_date)
      if (open && !b.separate) {
        throw httpError(409, `${supplier.name} already has ${orderNoIn(open.number)} for that day. Add to that order instead, or make a separate one.`,
          { code: 'po_exists', conflicts: [{ supplier_id: supplier.id, po_id: open.id, po_number: open.number, po_status: open.status, delivery_date: b.delivery_date }] })
      }
      const items = new Map((await tx`
        SELECT i.id, i.name, i.storage, i.base_unit, c.name AS category_name
          FROM inv_items i LEFT JOIN inv_categories c ON c.id = i.category_id AND c.tenant_id = i.tenant_id
         WHERE i.tenant_id = ${req.tenantId} AND i.id = ANY(${lines.map(l => l.item_id).filter(Boolean)}::uuid[])`).map(i => [i.id, i]))
      const fresh = []
      for (const [id, qty] of moves) {
        const l = lineBy.get(id)
        const quote = offer.lines.get(id)
        if (!quote) throw httpError(422, `${supplier.name} doesn't sell ${l.item_name}`)
        const left = leftProblem(l.qty, qty, l)
        if (left) throw httpError(422, `${l.item_name}: ${left}. Move all of it, none of it, or another amount.`, { code: 'split_qty' })
        fresh.push({ id, moved: qty, item: items.get(l.item_id), quote, qty: convertQty(qty, l, quote) })
      }
      // What another restaurant order had added goes along, in the new packs, so the reports still tell each order's part.
      for (const f of fresh) {
        const added = await takeOff(tx, req.tenantId, lineBy.get(f.id), f.moved)
        f.addedQty = Math.round(f.qty * added / f.moved * 1000) / 1000
      }
      await recalcPo(tx, req.tenantId, po.id)
      const n = await createPurchaseOrder(tx, req.tenantId, {
        venue, supplier, deliveryDate: b.delivery_date, notes: b.notes === undefined ? supplier.driver_instructions ?? null : b.notes, lines: fresh,
        supplyOrderId: po.supply_order_id, createdBy: me, requestedBy: po.requested_by, agreed,
      })
      await tx`UPDATE purchase_orders SET split_from = ${po.id} WHERE id = ${n.id} AND tenant_id = ${req.tenantId}`
      if (fresh.some(f => f.addedQty > 0)) {
        await tx`
          UPDATE supply_orders SET added_to_po_ids = array_append(added_to_po_ids, ${n.id}::uuid)
           WHERE tenant_id = ${req.tenantId} AND ${po.id}::uuid = ANY(added_to_po_ids)`
      }
      const wasSent = po.status === 'sent'
      if (wasSent) await amended(tx, req.tenantId, po.id, me)
      // Another copy to them that hadn't gone yet would tell them: it goes only when the person says so.
      if (wasSent) await dropPoEmails(tx, req.tenantId, po.id, 'The order changed')
      const first = (await loadSuppliersForVenue(tx, req.tenantId, venue, [po.supplier_id]))[po.supplier_id]
      const [{ subtotal }] = await tx`SELECT subtotal::float8 AS subtotal FROM purchase_orders WHERE id = ${po.id} AND tenant_id = ${req.tenantId}`
      const asked = await askForEmails(tx, req.tenantId, [
        ...(wasSent && b.tell_first ? [{ id: po.id, supplier: first, subtotal }] : []),
        { id: n.id, supplier, subtotal: Number(n.subtotal) },
      ], prices, me)
      return { poId: po.id, newId: n.id, wasSent, timezone: venue.timezone, ...asked }
    })
    kickPoEmails(req.tenantId, made.emails, req.log)
    const out = await withTenant(req.tenantId, async tx => ({
      po: await poDetail(tx, req.tenantId, made.poId, prices),
      new_po: await poDetail(tx, req.tenantId, made.newId, prices),
      total: (await loadPo(tx, req.tenantId, made.newId)).total,
    }))
    firePlaced(req, { ...out.new_po, total: out.total }, made.timezone)
    return { po: out.po, new_po: out.new_po, was_sent: made.wasSent, results: made.results }
  })

  // Book a delivery in: what arrived per line, the checks and probe
  // temperatures. Writes (or updates) the venue's H&S delivery check for this
  // order. Can be done again to correct it. With an invoice Pepper read
  // (invoice_id), each line takes what the invoice said for it
  // (invoice_idx: product, code, pack, price per pack ex VAT; people who see
  // prices may correct the price), and `add` puts in lines for what arrived
  // but wasn't ordered (ordered 0). An added line booked in again with 0
  // received is taken off. The ordered prices and the order's totals never
  // change; the price list changes only through /price-list.
  app.post('/pos/:id/receive', { preHandler: canOrderOrApprove }, async req => {
    const b = ReceiveBody.parse(req.body)
    const prices = await showPrices(req)
    const me = await by(req)
    return withTenant(req.tenantId, async tx => {
      const po = await ownPo(tx, req.tenantId, req.params.id, { lock: true })
      await assertAsOpened(tx, req.tenantId, po, b.stamp, me)
      await receiveInto(tx, req, po, b, prices, me)
      return poDetail(tx, req.tenantId, po.id, prices)
    })
  })

  // Book in a delivery that has no purchase order (migration 238), when
  // Supplier orders settings allow the caller: a purchase order is made for it
  // (no_order, never sent), received at once with what arrived as its
  // lines. An invoice read for it before saving (purchase_invoices with this
  // venue and supplier, no order yet) is joined to it.
  app.post('/venues/:venueId/deliveries', { preHandler: canOrderOrApprove }, async req => {
    const b = NoOrderBody.parse(req.body)
    const prices = await showPrices(req)
    const lv = await permissionLevels(req, ['purchasing', 'purchasing_approve'])
    const me = await by(req)
    return withTenant(req.tenantId, async tx => {
      const setting = noOrderWho(await loadPurchasingSettings(tx, req.tenantId), { venueId: req.params.venueId, supplierId: b.supplier_id })
      if (!mayReceiveWithoutOrder(setting, lv)) throw withoutOrderRefusal(setting)
      const venue = await loadVenue(tx, req.tenantId, req.params.venueId)
      const [supplier] = await tx`SELECT id, name, is_active FROM suppliers WHERE id = ${b.supplier_id} AND tenant_id = ${req.tenantId}`
      if (!supplier) throw httpError(404, 'Supplier not found')
      if (!supplier.is_active) throw httpError(422, `${supplier.name} is switched off in Suppliers`)
      const day = b.received_date || venueNow(venue).date
      noOrderDayCheck(day, venueNow(venue).date)
      if (b.invoice_id) {
        const [inv] = await tx`
          SELECT id FROM purchase_invoices
           WHERE id = ${b.invoice_id} AND tenant_id = ${req.tenantId} AND po_id IS NULL
             AND venue_id = ${venue.id} AND supplier_id = ${supplier.id} AND kind = 'invoice'
        `
        if (!inv) throw httpError(404, 'Invoice not found for this delivery: read it again')
      }
      const number = await nextPoNumber(tx, req.tenantId)
      const [po] = await tx`
        INSERT INTO purchase_orders ${tx({
          tenant_id: req.tenantId, number, venue_id: venue.id, supplier_id: supplier.id, status: 'sent', no_order: true,
          delivery_date: day, created_by: me, supplier_ref: b.supplier_ref ?? null,
        })}
        RETURNING *
      `
      if (b.invoice_id) {
        await tx`UPDATE purchase_invoices SET po_id = ${po.id} WHERE id = ${b.invoice_id} AND tenant_id = ${req.tenantId}`
      }
      await receiveInto(tx, req, po, {
        received_date: day, notes: b.notes, invoice_id: b.invoice_id, lines: [], add: b.lines, check: b.check,
      }, prices, me)
      return poDetail(tx, req.tenantId, po.id, prices)
    })
  })

  // Update the supplier price list from a received order's invoice prices
  // (the rows poDetail's price_list offers): company: the supplier price
  // takes the invoice price; venue: this venue's own price does; add: a new
  // supplier price for the line's item (a new product, or the substitute the
  // supplier sent), with the invoice's product name, code, pack and price.
  // usual makes the new price the one ordered at this venue / everywhere.
  // Price history records each change as from the invoice.
  app.post('/pos/:id/price-list', { preHandler: canSetup }, async req => {
    const b = PriceListBody.parse(req.body || {})
    const who = await by(req)
    return withTenant(req.tenantId, async tx => {
      const po = await ownPo(tx, req.tenantId, req.params.id, { lock: true })
      const lines = await loadPoLines(tx, req.tenantId, po.id)
      const lineBy = new Map(lines.map(l => [l.id, l]))
      // Each change a row of price history with its pack (migration 315), then price creep over them all.
      const history = (quoteId, venueId, price, pack) => tx`
        INSERT INTO inv_price_history (tenant_id, quote_id, venue_id, price, changed_by, source, po_id, pack_base_qty)
        VALUES (${req.tenantId}, ${quoteId}, ${venueId}, ${price}, ${who}, 'invoice', ${po.id}, ${pack})
      `
      const moved = []
      let everyVenue = false
      for (const ch of b.changes) {
        const l = lineBy.get(ch.line_id)
        if (!l) throw httpError(404, 'Line not found')
        if (l.invoice_price == null) throw httpError(422, `${l.item_name} has no invoice price`)
        const price = Number(l.invoice_price)
        if (ch.action === 'company' || ch.action === 'venue') {
          if (!l.quote_id) throw httpError(422, `${l.item_name} has no supplier price to update: add it instead`)
          const [q] = await tx`SELECT id, pack_base_qty::float8 AS pack_base_qty FROM inv_quotes WHERE id = ${l.quote_id} AND tenant_id = ${req.tenantId}`
          if (!q) throw httpError(404, 'Supplier price not found')
          if (ch.action === 'company') {
            await tx`UPDATE inv_quotes SET price = ${price}, updated_at = now() WHERE id = ${q.id} AND tenant_id = ${req.tenantId}`
            await history(q.id, null, price, q.pack_base_qty)
            everyVenue = true
          } else {
            await tx`
              INSERT INTO inv_quote_venue_prices (quote_id, venue_id, tenant_id, price)
              VALUES (${q.id}, ${po.venue_id}, ${req.tenantId}, ${price})
              ON CONFLICT (quote_id, venue_id) DO UPDATE SET price = EXCLUDED.price
            `
            await history(q.id, po.venue_id, price, q.pack_base_qty)
          }
          moved.push(q.id)
          continue
        }
        // add
        if (!l.item_id) throw httpError(422, `${l.item_name} isn't one of your items on Items and prices`)
        const [item] = await tx`SELECT id, name, base_unit, is_active FROM inv_items WHERE id = ${l.item_id} AND tenant_id = ${req.tenantId}`
        if (!item) throw httpError(404, 'Item not found')
        let spec = ch.pack || l.pack_spec
        if (!spec && l.quote_id) {
          const [oq] = await tx`
            SELECT pack_name AS name, pack_count::float8 AS count, pack_qty::float8 AS qty, pack_unit AS unit
              FROM inv_quotes WHERE id = ${l.quote_id} AND tenant_id = ${req.tenantId}
          `
          spec = oq || null
        }
        if (!spec) throw httpError(422, `Say how ${item.name} comes packed`)
        const p = { pack_name: spec.name || 'pack', pack_count: spec.count ?? 1, pack_qty: spec.qty, pack_unit: spec.unit }
        const pbq = packBaseQty(p, item.base_unit)
        if (!pbq) throw httpError(422, `A ${spec.unit} pack doesn't fit ${item.name}, which is counted in ${item.base_unit === 'each' ? 'each' : item.base_unit}`)
        const code = ch.supplier_code !== undefined ? ch.supplier_code : (l.invoice_code ?? null)
        const productName = ch.product_name !== undefined ? ch.product_name : (l.invoice_name ?? null)
        const [dupe] = await tx`
          SELECT id FROM inv_quotes
           WHERE tenant_id = ${req.tenantId} AND item_id = ${item.id} AND supplier_id = ${po.supplier_id}
             AND ${code ? tx`lower(supplier_code) = lower(${code})` : tx`supplier_code IS NULL AND lower(COALESCE(product_name, '')) = lower(${productName || ''}) AND abs(pack_base_qty - ${pbq}) < 0.0001`}
        `
        if (dupe) throw httpError(409, `${item.name} already has this price from the supplier: update it instead`)
        // The code mustn't be another live price's at the supplier.
        if (code && item.is_active) {
          const taken = await codeTaken(tx, req.tenantId, po.supplier_id, code)
          if (taken) throw codeTakenError(taken)
        }
        const [q] = await tx`
          INSERT INTO inv_quotes ${tx({
            tenant_id: req.tenantId, item_id: item.id, supplier_id: po.supplier_id, supplier_code: code, product_name: productName,
            ...p, pack_base_qty: pbq, price, vat_rate: ch.vat_rate ?? l.invoice_vat_rate ?? Number(l.vat_rate) ?? 0,
          })}
          RETURNING id
        `
        await history(q.id, null, price, pbq)
        moved.push(q.id)
        everyVenue = true
        // The line now points at what actually came (a substitute's own price).
        await tx`UPDATE purchase_order_lines SET quote_id = ${q.id} WHERE id = ${l.id} AND tenant_id = ${req.tenantId}`
        if (ch.usual) {
          const venueId = ch.usual === 'venue' ? po.venue_id : null
          await tx`DELETE FROM inv_preferred WHERE item_id = ${item.id} AND tenant_id = ${req.tenantId} AND venue_id IS NOT DISTINCT FROM ${venueId}`
          await tx`INSERT INTO inv_preferred (tenant_id, item_id, venue_id, quote_id) VALUES (${req.tenantId}, ${item.id}, ${venueId}, ${q.id})`
        }
      }
      // An invoice's prices applied: the dishes they took over their cost target (inventory phase 7b).
      if (moved.length) {
        await priceChanged(tx, req, { quoteIds: moved, venueIds: everyVenue ? null : [po.venue_id], source: 'invoice', poId: po.id })
        // A substitute's own price added (the line points at it now), or the cheapest changed: the allergen checks (phase 8b).
        // A company price (or a new supplier price) is every venue's: the words then name none.
        await allergensChanged(tx, req, { kind: 'quote', quoteIds: moved, venueIds: everyVenue ? [] : [po.venue_id] })
      }
      return poDetail(tx, req.tenantId, po.id, true)
    })
  })

  // ── Out of stock (migration 234) ──
  // What the supplier said about a price: out of stock until a date (the
  // first day it can be delivered again), or back in stock (until null).
  // Company-wide, like the price itself; who and when are kept. Nothing on
  // any order moves to another price because of it.
  app.put('/quotes/:id/stock', { preHandler: canMarkStock }, async req => {
    const { id } = z.object({ id: uuid }).parse(req.params)
    const body = StockBody.parse(req.body)
    const until = body.until
    if (until) {
      const today = nowAt('Europe/London').date
      if (addDays(until, 0) !== until) throw httpError(400, 'That date doesn\'t exist')
      if (until <= today) {
        throw httpError(422, 'Pick the first day it can be delivered again: a day after today', { code: 'stock_until' })
      }
      if (until > addDays(today, STOCK_DAYS_MAX)) {
        throw httpError(422, 'Pick a day within a year. If nobody knows, pick a day to check again', { code: 'stock_until' })
      }
    }
    const me = await by(req)
    const { q, was, hit } = await withTenant(req.tenantId, async tx => {
      const [old] = await tx`SELECT out_of_stock_until::text AS until FROM inv_quotes WHERE id = ${id} AND tenant_id = ${req.tenantId} FOR UPDATE`
      const [q] = await tx`
        UPDATE inv_quotes SET
          out_of_stock_until = ${until},
          out_of_stock_note  = ${until ? body.note ?? null : null},
          out_of_stock_by    = ${until ? me : null},
          out_of_stock_at    = CASE WHEN ${!!until} THEN now() END
         WHERE id = ${id} AND tenant_id = ${req.tenantId}
        RETURNING id, item_id, supplier_id, out_of_stock_until::text AS out_of_stock_until, out_of_stock_note,
                  out_of_stock_by, out_of_stock_at
      `
      if (!q) throw httpError(404, 'Price not found')
      return { q, was: old?.until ?? null, hit: until ? await outOfStockHits(tx, req.tenantId, q) : [] }
    })
    // Said once for a day: marking the same day again, or a nearer one, tells nobody a second time.
    if (until && !(was && was >= until)) for (const h of hit) tellLater(req, { ...outOfStockNotice(h, until), exceptEmail: me })
    return q
  })

  // ── Settings (migration 238) ──
  // The group's purchasing settings: who may book in a delivery without an
  // order. Read by anyone in purchasing, changed with Supplier orders setup.
  app.get('/settings', { preHandler: canRead }, async req =>
    withTenant(req.tenantId, tx => loadPurchasingSettings(tx, req.tenantId)))

  app.put('/settings', { preHandler: canSetup }, async req => {
    const b = SettingsBody.parse(req.body)
    const approve = await permissionLevel(req, 'purchasing_approve')
    const me = await by(req)
    return withTenant(req.tenantId, async tx => {
      // Setting how much goes without approval is approving: not for someone who would then stop asking.
      if (b.place_up_to !== undefined && approve !== 'manage' && b.place_up_to !== (await loadPurchasingSettings(tx, req.tenantId)).place_up_to) {
        throw httpError(403, 'Only someone with Order approval can change the amount placed without approval')
      }
      await tx`
        INSERT INTO purchasing_settings (tenant_id, receive_without_order, place_up_to, updated_by, updated_at)
        VALUES (${req.tenantId}, ${b.receive_without_order}, ${b.place_up_to ?? null}, ${me}, now())
        ON CONFLICT (tenant_id) DO UPDATE
          SET receive_without_order = EXCLUDED.receive_without_order, 
              place_up_to = CASE WHEN ${b.place_up_to === undefined} THEN purchasing_settings.place_up_to ELSE EXCLUDED.place_up_to END, updated_by = EXCLUDED.updated_by, updated_at = now()
      `
      if (b.no_order_rules) {
        const rules = b.no_order_rules
        await checkVenues(tx, req.tenantId, rules.map(r => r.venue_id).filter(Boolean))
        const sups = [...new Set(rules.map(r => r.supplier_id).filter(Boolean))]
        const [{ n }] = await tx`SELECT count(*)::int AS n FROM suppliers WHERE id = ANY(${sups}::uuid[]) AND tenant_id = ${req.tenantId}`
        if (n !== sups.length) throw httpError(404, 'Supplier not found')
        if (new Set(rules.map(r => r.venue_id || r.supplier_id)).size !== rules.length) throw httpError(422, 'A venue or a supplier is there twice')
        await tx`DELETE FROM no_order_rules WHERE tenant_id = ${req.tenantId}`
        if (rules.length) await tx`INSERT INTO no_order_rules ${tx(rules.map(r => ({ tenant_id: req.tenantId, venue_id: r.venue_id ?? null, supplier_id: r.supplier_id ?? null, who: r.who })))}`
      }
      return loadPurchasingSettings(tx, req.tenantId)
    })
  })

  // Limits shown next to the temperature boxes, and what the caller may do.
  app.get('/meta', { preHandler: canRead }, async req => {
    const lv = await permissionLevels(req, ['purchasing', 'purchasing_setup', 'purchasing_approve'])
    const settings = await withTenant(req.tenantId, tx => loadPurchasingSettings(tx, req.tenantId))
    return {
      receive_without_order: settings.receive_without_order,
      // From some supplier at some venue: which is on each supplier (GET /venues/:id/suppliers?all=1).
      can_receive_without_order: [settings.receive_without_order, ...settings.no_order_rules.map(r => r.who)].some(w => mayReceiveWithoutOrder(w, lv)),
      show_prices: seesPurchasingPrices(lv[PRICES_MODULE]),
      // Fill in orders and send them for approval (Purchasing Use or more); can_order is
      // the purchase-order side (send, book in), Purchasing Manage.
      can_draft: permissionAtLeast(lv.purchasing, 'use'),
      can_order: lv.purchasing === 'manage',
      can_approve: lv.purchasing_approve === 'manage',
      // The order value someone without approval may place themselves (Purchasing Manage), or null.
      place_up_to: lv.purchasing === 'manage' && lv.purchasing_approve !== 'manage' ? settings.place_up_to : null,
      can_setup: lv.purchasing_setup === 'manage',
      can_mark_stock: permissionAtLeast(lv.purchasing, 'use') || lv.purchasing_approve === 'manage' || lv.purchasing_setup === 'manage',
      delivery_temp_max: DELIVERY_TEMP_MAX,
    }
  })
}
