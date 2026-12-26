// src/routes/inventory.js
//
// The purchasing catalogue (migration 153), mounted at /api/inventory:
// categories, items, supplier quotes (product_name: the supplier's own name
// or brand for it, migration 197), per-venue prices, preferred quotes,
// price history and spreadsheet import. Reading needs purchasing_setup view
// (catalogue prices are setup data); restaurant staff see items through
// /api/purchasing. Every query filters tenant_id itself.
//
// Units and yield (inventory phase 1, migration 298): an item's yield_pct
// (the usable share after trimming), its usual recipe and count units, and
// its own units (inv_item_units: "1 slice = 20 g"), which recipes cost it by
// (toBase() in shared/costing.js):
//   POST   /items/:id/units      { name, base_qty }
//   PATCH  /units/:unitId        { name?, base_qty? }  a new name follows into
//                                its recipe lines and the item's usual units
//   DELETE /units/:unitId        refused (409 unit_in_use) while a recipe line uses it
// An item in a recipe is switched off instead of deleted, and its base unit
// stays as it is while it has units or is in a recipe.
//
// Price creep (inventory phase 7b, migration 315): every change of a supplier
// price here (a price added or edited, a venue's own price, the import, the
// price update by code) calls priceChanged() (services/priceCreepSvc.js, the
// recipes area's) in the same transaction, after the change: the dishes whose
// recipes use the item that crossed their cost target are recorded as cost
// alerts and the rule trigger dish_over_target fires (firesCostAlerts(), once
// the answer went out). The price history keeps each row's pack size
// (pack_base_qty), and a pack change is a row too, so a cost per base unit
// can be read back at any moment (pricesAt() in shared/priceCreep.js).
//
// Allergens on the supplier's product (inventory phase 8a, migration 316;
// docs/INVENTORY.md 8.3): which of the 14 allergens it contains and may
// contain, when that was checked (null: unknown) and where it came from.
//   PUT /quotes/:id/allergens  { known, contains, may_contain, source }  the
//                              whole of it (rule 13); known false = unknown again
// The recipes area's allergen check (shared/allergenCheck.js) reads them at
// the product chooseQuote() picks at each venue; nothing here changes a dish.
//
// Allergen checks opened again (inventory phase 8b, migration 317): a change
// here that could alter which product a venue uses or what it holds (a
// supplier price added, edited, switched off or deleted, a venue's own price,
// a product's allergens, the usual supplier, the import, the price update by
// code) calls allergensChanged() (services/allergenCheckSvc.js, the recipes
// area's) in the same transaction, after the change (never in a dry run): the
// dishes it can alter are checked again and the checks it opens go on Today.
// Price creep doesn't hear of a usual supplier switched (the hourly sweep
// sees that crossing, as before).
//
// Two items made one (inventory.merge-items, migration 410): POST /items/:id/merge
// { from_item_id, dry_run, stamp } keeps :id (services/itemMergeSvc.js). A merged
// item stays switched off, and an import row by its name or code goes to the
// item it became.
//
// What can be ordered instead of an item (inventory.substitutes):
//   PUT /items/:id/substitutes  { item_ids } the whole list, in order
//
// Energy (inventory phase 8b, migration 318): an item's kcal per 100 g (per
// 100 ml for an item kept in ml) or, kept in each, per one, of the part that
// goes into a recipe; null is unknown (a gap in the calorie check), and a
// figure for the other kind of unit is refused (energyProblem() in
// shared/calorieCheck.js). Changing it, or an own unit's size, calls the same
// hook: the dishes using the item have their calorie checks worked out again.

import { z }          from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission, permissionLevel } from '../middleware/auth.js'
import { permissionAtLeast } from '../config/modules.js'
import { httpError }  from '../middleware/error.js'
import { readSheet }  from '../services/sheetRead.js'
import { UNITS, packBaseQty, packLabel, csvCell } from '../../../shared/procurement.js'
import {
  openOrderVenues, keepOpenAmounts, openOrderItems, lockSupplierCodes, codeTaken, codeTakenError,
  itemCodeConflicts, itemCodesError,
} from '../services/purchasingSvc.js'
import { CustomInput, customValues, writeCustom, loadDefinitions } from '../services/customFields.js'
import { barcodeProblem, cleanBarcode } from '../../../shared/catalogue.js'
import { unitChoices, unitNameProblem } from '../../../shared/costing.js'
import { importColumns, importValues } from '../../../shared/customFields.js'
import { priceChanged, creepBefore, firesCostAlerts } from '../services/priceCreepSvc.js'
import { LABEL_TEXT_MAX, labelTextProblem, labelWords } from '../../../shared/foodLabels.js'
import { allergensChanged } from '../services/allergenCheckSvc.js'
import { markUsageDirty } from '../services/stockUsageSvc.js'
import { mergeItems } from '../services/itemMergeSvc.js'
import { nowItem } from '../services/itemMerges.js'
import { ALLERGEN_KEYS, allergenListProblem, SOURCE_MAX } from '../../../shared/allergenCheck.js'
import { energyProblem, KCAL_MAX_100G, KCAL_MAX_EACH, KCAL_SOURCE_MAX } from '../../../shared/calorieCheck.js'

const uuid = z.string().uuid()
const text = (max = 200) => z.string().trim().max(max)
// Blank becomes null; left out stays undefined (so a PATCH doesn't clear it).
const optText = (max = 500) => z.string().trim().max(max).nullable().optional().transform(v => (v === undefined ? undefined : v || null))
// A barcode (migration 287): a GTIN-8, 12, 13 or 14 with its check digit, by
// barcodeProblem() in shared/catalogue.js (the rule dishes' barcodes use).
// Blank clears; the group's own code stays `code` (free text).
const Barcode = z.union([z.string().max(40), z.number()]).nullable().optional()
  .transform(v => (v === undefined ? undefined : cleanBarcode(v)))
  .superRefine((v, c) => { const p = v ? barcodeProblem(v) : null; if (p) c.addIssue({ code: 'custom', message: p }) })

const CategoryBody = z.object({ name: text(100).min(1) })
const IdsBody = z.object({ ids: z.array(uuid).max(1000) })

const ItemBody = z.object({
  name:        text(200).min(1),
  category_id: uuid.nullable().optional(),
  base_unit:   z.enum(['g', 'ml', 'each']).optional(),
  storage:     z.enum(['ambient', 'chilled', 'frozen']).optional(),
  code:        optText(60),
  notes:       optText(2000),
  barcode:     Barcode,
  is_active:   z.boolean().optional(),
  // Units and yield (migration 298): the usable share after trimming, and the
  // units it is usually used in recipes and counted in (one it knows).
  yield_pct:   z.number().min(1).max(100).optional(),
  // inventory.yield-from-pepper-marked: 'pepper' when the yield saved is Pepper's suggestion as it was;
  // a yield saved without it is a person's own (null).
  yield_source: z.enum(['pepper']).nullable().optional(),
  recipe_unit: optText(30),
  count_unit:  optText(30),
  // Energy (migration 318): per 100 g / 100 ml, or per one for an item kept in each (energyProblem()).
  kcal_per_100g: z.number().min(0).max(KCAL_MAX_100G).nullable().optional(),
  kcal_each:     z.number().min(0).max(KCAL_MAX_EACH).nullable().optional(),
  kcal_source:   optText(KCAL_SOURCE_MAX),
  // Food labels (migration 415): what one weighs (kept in each), and a box or a napkin, never on a label.
  each_weight_g: z.number().positive().max(100000).nullable().optional(),
  not_food:      z.boolean().optional(),
  // The group's own fields (migration 285), checked against their definitions.
  custom:      CustomInput.optional(),
})

const UnitBody = z.object({
  name:     text(30).min(1),
  base_qty: z.number().positive().max(100000000),
})

const QuoteBody = z.object({
  supplier_id:    uuid,
  supplier_code:  optText(100),
  barcode:        Barcode,
  product_name:   optText(200),
  pack_name:      text(60).optional(),
  pack_count:     z.number().positive().max(100000).optional(),
  pack_qty:       z.number().positive().max(10000000),
  pack_unit:      z.enum(Object.keys(UNITS)),
  price:          z.number().min(0).max(10000000),
  vat_rate:       z.number().min(0).max(100).optional(),
  min_qty:        z.number().positive().max(100000).nullable().optional(),
  order_multiple: z.number().positive().max(100000).nullable().optional(),
  is_active:      z.boolean().optional(),
  notes:          optText(2000),
})

// A product's allergens, whole (migration 316): known false clears them back to unknown.
const AllergenKey = z.enum(ALLERGEN_KEYS)
const QuoteAllergensBody = z.object({
  known:       z.boolean(),
  contains:    z.array(AllergenKey).max(14),
  may_contain: z.array(AllergenKey).max(14),
  source:      z.string().trim().max(SOURCE_MAX).nullable(),
  // How it is written in a label's ingredients (inventory.labels); left out, it stays as it is.
  ingredients_text: z.string().trim().max(LABEL_TEXT_MAX).nullable().optional(),
}).strict()

const VenuePricesBody = z.object({
  prices: z.array(z.object({ venue_id: uuid, price: z.number().min(0).max(10000000).nullable() })).max(500),
})

const PreferredBody = z.object({
  venue_id: uuid.nullable(),
  quote_id: uuid.nullable(),
})

const ImportBody = z.object({
  file:    z.string().max(4_000_000),
  dry_run: z.boolean().optional(),
})

const canView   = requirePermission('purchasing_setup', 'view')
const canManage = requirePermission('purchasing_setup', 'manage')

/**
 * Making two items one rewrites every recipe that uses the one that goes, so it needs Recipes at
 * Manage as well (the owner's choice, 26 Dec 2026). A group with Recipes switched off has nobody
 * with it, so it isn't asked there. The office hides the button by the same rule (useCanMerge()).
 */
async function canChangeRecipes(req, reply) {
  if (permissionAtLeast(await permissionLevel(req, 'recipes'), 'manage')) return
  const [off] = await withTenant(req.tenantId, tx => tx`
    SELECT 1 FROM tenant_modules WHERE tenant_id = ${req.tenantId} AND module_key = 'recipes' AND NOT is_enabled`)
  if (off) return
  return reply.code(403).send({ error: 'Making two items one changes the recipes that use them, so it needs Recipes at Manage too.', code: 'needs_recipes' })
}

const QUOTE_COLS = (tx, tenantId) => tx`
  q.id, q.item_id, q.supplier_id, q.supplier_code, q.barcode, q.product_name, q.pack_name, q.pack_unit, q.is_active, q.notes,
  q.pack_count::float8 AS pack_count, q.pack_qty::float8 AS pack_qty, q.pack_base_qty::float8 AS pack_base_qty,
  q.price::float8 AS price, q.vat_rate::float8 AS vat_rate,
  q.min_qty::float8 AS min_qty, q.order_multiple::float8 AS order_multiple, q.updated_at,
  q.out_of_stock_until::text AS out_of_stock_until, q.out_of_stock_note, q.out_of_stock_by, q.out_of_stock_at,
  q.allergens_contains, q.allergens_may_contain, q.allergens_checked_at, q.allergens_checked_by, q.allergens_source, q.ingredients_text,
  s.name AS supplier_name, s.is_active AS supplier_active,
  COALESCE((SELECT jsonb_object_agg(vp.venue_id::text, vp.price::float8)
              FROM inv_quote_venue_prices vp
             WHERE vp.quote_id = q.id AND vp.tenant_id = ${tenantId}), '{}'::jsonb) AS venue_prices`

/** An item's own units: Map item_id -> [{ id, name, base_qty }]. */
async function loadUnits(tx, tenantId, itemIds) {
  const map = new Map()
  if (!itemIds.length) return map
  const rows = await tx`
    SELECT id, item_id, name, base_qty::float8 AS base_qty FROM inv_item_units
     WHERE tenant_id = ${tenantId} AND item_id = ANY(${itemIds}::uuid[])
     ORDER BY lower(name)`
  for (const r of rows) {
    if (!map.has(r.item_id)) map.set(r.item_id, [])
    map.get(r.item_id).push({ id: r.id, name: r.name, base_qty: r.base_qty })
  }
  return map
}

/** A recipe or count unit the item doesn't know is refused (422 unit_unknown). */
function checkUsualUnits(item, fields) {
  for (const k of ['recipe_unit', 'count_unit']) {
    const u = fields[k]
    if (u == null) continue
    const known = unitChoices(item).find(x => x.toLowerCase() === u.trim().toLowerCase())
    if (!known) throw httpError(422, `${item.name} has no size for ${u}: add it to its units first, or pick ${unitChoices(item).join(', ')}`, { code: 'unit_unknown' })
    fields[k] = known
  }
}

/** The recipes whose lines give this item in this unit (names, for a refusal). */
async function recipesUsingUnit(tx, tenantId, itemId, name) {
  return (await tx`
    SELECT DISTINCT r.name FROM recipe_lines l JOIN recipes r ON r.id = l.recipe_id AND r.tenant_id = l.tenant_id
     WHERE l.tenant_id = ${tenantId} AND l.item_id = ${itemId} AND lower(btrim(l.unit)) = lower(btrim(${name}))
     ORDER BY r.name`).map(r => r.name)
}

// The item changed with its units (the drawer redraws its usual units by it).
const touchItem = (tx, tenantId, id) => tx`UPDATE inv_items SET updated_at = now() WHERE id = ${id} AND tenant_id = ${tenantId}`

async function ownUnit(tx, tenantId, id) {
  const [u] = await tx`
    SELECT u.id, u.item_id, u.name, u.base_qty::float8 AS base_qty FROM inv_item_units u
     WHERE u.id = ${id} AND u.tenant_id = ${tenantId}`
  if (!u) throw httpError(404, 'Unit not found')
  return u
}

async function ownItem(tx, tenantId, id) {
  const [i] = await tx`SELECT * FROM inv_items WHERE id = ${id} AND tenant_id = ${tenantId}`
  if (!i) throw httpError(404, 'Item not found')
  if (i.prep_recipe_id) throw httpError(422, i.name + ' is a prep batch you keep as stock: its recipe says what it is, and Stock, Prep is where to stop keeping it', { code: 'prep_batch' })
  return i
}

/** An item that may still be changed: one merged into another is only its history (migration 410). */
async function ownLiveItem(tx, tenantId, id) {
  const item = await ownItem(tx, tenantId, id)
  if (item.merged_into) throw mergedError(item)
  return item
}

async function ownQuote(tx, tenantId, id) {
  const [q] = await tx`
    SELECT q.*, q.price::float8 AS price, i.base_unit, i.is_active AS item_active
      FROM inv_quotes q JOIN inv_items i ON i.id = q.item_id AND i.tenant_id = ${tenantId}
     WHERE q.id = ${id} AND q.tenant_id = ${tenantId}
  `
  if (!q) throw httpError(404, 'This price isn\'t here any more')
  return q
}

async function checkCategory(tx, tenantId, id) {
  if (!id) return
  const [c] = await tx`SELECT id FROM inv_categories WHERE id = ${id} AND tenant_id = ${tenantId}`
  if (!c) throw httpError(404, 'Category not found')
}

async function checkSupplier(tx, tenantId, id) {
  const [s] = await tx`SELECT id FROM suppliers WHERE id = ${id} AND tenant_id = ${tenantId}`
  if (!s) throw httpError(404, 'Supplier not found')
}

async function checkVenues(tx, tenantId, ids) {
  if (!ids.length) return
  const rows = await tx`SELECT id FROM venues WHERE id = ANY(${ids}::uuid[]) AND tenant_id = ${tenantId}`
  if (rows.length !== new Set(ids).size) throw httpError(404, 'Venue not found')
}

/** A row of price history: the pack price (null: a venue's own price removed) and the pack's size in base units (migration 315). */
function recordPrice(tx, tenantId, quoteId, venueId, price, by, source = 'manual', packBaseQty = null) {
  return tx`
    INSERT INTO inv_price_history (tenant_id, quote_id, venue_id, price, changed_by, source, pack_base_qty)
    VALUES (${tenantId}, ${quoteId}, ${venueId}, ${price}, ${by}, ${source}, ${packBaseQty})
  `
}

/** Items with their quotes, preferred picks and how many order lists use them. */
async function loadItems(tx, tenantId, itemIds = null) {
  const items = await tx`
    SELECT i.id, i.name, i.category_id, c.name AS category_name, i.base_unit, i.storage, i.code, i.barcode, i.notes,
           i.is_active, i.updated_at, i.custom, i.yield_pct::float8 AS yield_pct, i.yield_source, i.recipe_unit, i.count_unit,
           i.kcal_per_100g::float8 AS kcal_per_100g, i.kcal_each::float8 AS kcal_each, i.kcal_source, i.each_weight_g::float8 AS each_weight_g, i.not_food,
           i.merged_into, i.merged_at, i.merged_by, (SELECT k.name FROM inv_items k WHERE k.id = i.merged_into AND k.tenant_id = ${tenantId}) AS merged_into_name,
           (SELECT count(DISTINCT rl.recipe_id)::int FROM recipe_lines rl WHERE rl.item_id = i.id AND rl.tenant_id = ${tenantId}) AS recipe_count,
           (SELECT count(*)::int FROM order_list_items li WHERE li.item_id = i.id AND li.tenant_id = ${tenantId}) AS list_count
      FROM inv_items i
      LEFT JOIN inv_categories c ON c.id = i.category_id AND c.tenant_id = ${tenantId}
     WHERE i.tenant_id = ${tenantId} AND i.prep_recipe_id IS NULL
       ${itemIds ? tx`AND i.id = ANY(${itemIds}::uuid[])` : tx``}
     ORDER BY lower(i.name)
  `
  const ids = items.map(i => i.id)
  if (!ids.length) return []
  const quotes = await tx`
    SELECT ${QUOTE_COLS(tx, tenantId)}
      FROM inv_quotes q JOIN suppliers s ON s.id = q.supplier_id AND s.tenant_id = ${tenantId}
     WHERE q.tenant_id = ${tenantId} AND q.item_id = ANY(${ids}::uuid[])
     ORDER BY s.name, q.pack_base_qty
  `
  const prefs = await tx`
    SELECT item_id, venue_id, quote_id FROM inv_preferred
     WHERE tenant_id = ${tenantId} AND item_id = ANY(${ids}::uuid[])
  `
  const units = await loadUnits(tx, tenantId, ids)
  const byItem = new Map(items.map(i => [i.id, { ...i, units: units.get(i.id) || [], quotes: [], preferred: { default: null, venues: {} } }]))
  for (const q of quotes) byItem.get(q.item_id)?.quotes.push(q)
  for (const p of prefs) {
    const it = byItem.get(p.item_id)
    if (!it) continue
    if (p.venue_id) it.preferred.venues[p.venue_id] = p.quote_id
    else it.preferred.default = p.quote_id
  }
  return [...byItem.values()]
}

function quoteValues(body, baseUnit) {
  const pbq = packBaseQty(body, baseUnit)
  if (!pbq) throw httpError(422, `A ${body.pack_unit} pack doesn't fit an item counted in ${baseUnit === 'each' ? 'each' : baseUnit}`)
  return {
    supplier_code:  body.supplier_code ?? null,
    barcode:        body.barcode ?? null,
    product_name:   body.product_name ?? null,
    pack_name:      body.pack_name || 'pack',
    pack_count:     body.pack_count ?? 1,
    pack_qty:       body.pack_qty,
    pack_unit:      body.pack_unit,
    pack_base_qty:  pbq,
    price:          body.price,
    vat_rate:       body.vat_rate ?? 0,
    min_qty:        body.min_qty ?? null,
    order_multiple: body.order_multiple ?? null,
    is_active:      body.is_active ?? true,
    notes:          body.notes ?? null,
  }
}

// ── Spreadsheet import ──────────────────────────────────────────

const HEADERS = {
  item: 'item', product: 'item', name: 'item', itemname: 'item',
  category: 'category',
  baseunit: 'base_unit', unit: 'base_unit',
  storage: 'storage',
  itemcode: 'code',
  supplier: 'supplier', vendor: 'supplier',
  suppliercode: 'supplier_code', sku: 'supplier_code', productcode: 'supplier_code',
  productname: 'product_name', supplierproduct: 'product_name', brand: 'product_name',
  pack: 'pack_name', packname: 'pack_name',
  packcount: 'pack_count', count: 'pack_count',
  packsize: 'pack_qty', size: 'pack_qty',
  packunit: 'pack_unit',
  price: 'price', packprice: 'price',
  vat: 'vat_rate', vatrate: 'vat_rate',
  minimumorder: 'min_qty', minorder: 'min_qty', minqty: 'min_qty', minimum: 'min_qty', minimumqty: 'min_qty',
  orderinstepsof: 'order_multiple', steps: 'order_multiple', step: 'order_multiple', ordermultiple: 'order_multiple',
  multiple: 'order_multiple', orderstep: 'order_multiple',
  // A barcode (step 9c): the supplier product's when the row has a supplier, else the item's;
  // "Item barcode" is always the item's. Checked by barcodeProblem(): a bad one is left out and noted.
  barcode: 'barcode', gtin: 'barcode', ean: 'barcode', upc: 'barcode', eancode: 'barcode', upccode: 'barcode',
  gtincode: 'barcode', ean13: 'barcode', gtin13: 'barcode', gtin14: 'barcode', productbarcode: 'barcode', supplierbarcode: 'barcode',
  itembarcode: 'item_barcode', itemgtin: 'item_barcode', itemean: 'item_barcode',
  // inventory.item-sizes-in-bulk: the item's yield (usable %) and energy (kcal per 100 g / 100 ml, or each).
  yield: 'yield_pct', yieldpct: 'yield_pct', usable: 'yield_pct', usablepct: 'yield_pct', yieldusable: 'yield_pct',
  // Only a heading that says kcal: a bare Energy column is often kJ, about four times as much.
  kcal: 'kcal', energykcal: 'kcal', kcalper100g: 'kcal', kcalper100ml: 'kcal', kcaleach: 'kcal',
  energykcalper100gml: 'kcal', kcalper100: 'kcal', caloricskcal: 'kcal', calorieskcal: 'kcal',
}

const UNIT_ALIASES = {
  g: 'g', gram: 'g', grams: 'g', kg: 'kg', kilo: 'kg', kilos: 'kg', kilogram: 'kg', kilograms: 'kg',
  ml: 'ml', cl: 'cl', l: 'l', ltr: 'l', litre: 'l', litres: 'l', liter: 'l', liters: 'l',
  each: 'each', ea: 'each', unit: 'each', units: 'each', pc: 'each', pcs: 'each', piece: 'each', pieces: 'each', x: 'each',
}
const BASE_FOR = { g: 'g', kg: 'g', ml: 'ml', cl: 'ml', l: 'ml', each: 'each' }

class DryRun extends Error {}

const mergedError = i => httpError(409, `${i.name} was merged into another item, so it stays switched off. Use that one.`, { code: 'merged' })

/** What can be ordered instead of an item, in the order it is offered. */
const substitutesOf = (tx, tenantId, itemId) => tx`
  SELECT i.id AS item_id, i.name, i.is_active FROM inv_substitutes s
    JOIN inv_items i ON i.id = s.substitute_item_id AND i.tenant_id = s.tenant_id
   WHERE s.item_id = ${itemId} AND s.tenant_id = ${tenantId} ORDER BY s.sort_order, i.name, i.id`

const headerKey = h => HEADERS[String(h).toLowerCase().replace(/[^a-z0-9]/g, '')] || HEADERS[String(h).toLowerCase().replace(/[^a-z]/g, '')] || null

/** The rows by the template's headings; `headings` keeps the others (own fields, step 9d), `_cells` each row as read. */
function parseSheet(base64) {
  const rows = readSheet(base64)
  if (rows.length < 2) throw httpError(422, 'The file needs a heading row and at least one product')
  const keys = rows[0].map(headerKey)
  if (!keys.includes('item')) throw httpError(422, 'No "Item" column found. Use the template headings.')
  const headings = rows[0].map((h, c) => (keys[c] ? '' : String(h ?? '')))
  const out = rows.slice(1).map((r, i) => {
    const o = { row: i + 2, _cells: r }
    keys.forEach((k, c) => { if (k) o[k] = String(r[c] ?? '').trim() })
    return o
  }).filter(o => o.item)
  out.headings = headings
  return out
}

/** A barcode from a file: cleaned, or a note why it was left out. */
function fileBarcode(v) {
  if (!v) return { code: null }
  const code = cleanBarcode(v)
  const problem = code ? barcodeProblem(code) : 'not a barcode'
  return problem ? { code: null, note: 'Barcode ' + String(v).slice(0, 20) + ' left out: ' + problem } : { code }
}

const toNum = v => {
  if (v == null || v === '') return null
  const n = Number(String(v).replace(/[£$€,\s%]/g, ''))
  return Number.isFinite(n) ? n : NaN
}

async function runImport(tx, tenantId, rows, by, changed = null, energyChanged = null, yieldChanged = null) {
  const out = { rows: rows.length, items_created: 0, items_matched: 0, categories_created: 0, suppliers_created: 0,
                quotes_created: 0, quotes_updated: 0, prices_changed: 0, barcodes_set: 0, custom_set: 0, sizes_set: 0,
                errors: [], notes: [], required_missing: [] }
  const items = await tx`
    SELECT id, name, code, barcode, base_unit, is_active, yield_pct::float8 AS yield_pct, kcal_per_100g::float8 AS kcal_per_100g, kcal_each::float8 AS kcal_each,
           merged_into, merged_at
      FROM inv_items WHERE tenant_id = ${tenantId} AND prep_recipe_id IS NULL ORDER BY merged_into IS NULL, id`
  // The name or code of an item merged into another means the one it became.
  const merges = items.filter(i => i.merged_into).map(i => ({ from: i.id, to: i.merged_into, at: i.merged_at }))
  const itemById = new Map(items.map(i => [i.id, i]))
  const became = i => itemById.get(nowItem(merges, i.id))
  // The group's own fields for inventory items, by column heading = the field's label (step 9d).
  // An import never requires them: rows made without a required one are counted.
  const defs = await loadDefinitions(tx, tenantId, 'purchasing.items')
  const ownCols = importColumns(defs, rows.headings || [])
  const missingCount = new Map()
  const cats = await tx`SELECT id, name FROM inv_categories WHERE tenant_id = ${tenantId}`
  const sups = await tx`SELECT id, name FROM suppliers WHERE tenant_id = ${tenantId}`
  const quotes = await tx`
    SELECT id, item_id, supplier_id, supplier_code, barcode, product_name, lower(pack_name) AS pack_name,
           pack_base_qty::float8 AS pack_base_qty, price::float8 AS price,
           min_qty::float8 AS min_qty, order_multiple::float8 AS order_multiple
      FROM inv_quotes WHERE tenant_id = ${tenantId}
  `
  const itemByName = new Map(items.map(i => [i.name.toLowerCase(), became(i)]))
  const itemByCode = new Map(items.filter(i => i.code).map(i => [i.code.toLowerCase(), became(i)]))
  const catByName = new Map(cats.map(c => [c.name.toLowerCase(), c]))
  const supByName = new Map(sups.map(s => [s.name.toLowerCase(), s]))
  let catOrder = cats.length
  // Each supplier's codes on live prices (lower case -> the item's name),
  // read once the supplier's lock is held: a new price's code mustn't be one.
  const liveCodes = new Map()
  const codesOf = async supplierId => {
    if (liveCodes.has(supplierId)) return liveCodes.get(supplierId)
    await lockSupplierCodes(tx, supplierId)
    const rows = await tx`
      SELECT lower(btrim(q.supplier_code)) AS code, i.name AS item_name
        FROM inv_quotes q JOIN inv_items i ON i.id = q.item_id AND i.tenant_id = ${tenantId} AND i.is_active
       WHERE q.tenant_id = ${tenantId} AND q.supplier_id = ${supplierId} AND q.is_active
         AND btrim(COALESCE(q.supplier_code, '')) <> ''
    `
    const m = new Map(rows.map(r => [r.code, r.item_name]))
    liveCodes.set(supplierId, m)
    return m
  }

  for (const r of rows) {
    const err = msg => out.errors.push({ row: r.row, item: r.item, error: msg })
    const note = msg => out.notes.push({ row: r.row, item: r.item, note: msg })
    const packUnit = r.pack_unit ? UNIT_ALIASES[r.pack_unit.toLowerCase()] : null
    if (r.pack_unit && !packUnit) { err(`Unknown pack unit "${r.pack_unit}"`); continue }
    let base = r.base_unit ? BASE_FOR[UNIT_ALIASES[r.base_unit.toLowerCase()]] : null
    if (r.base_unit && !base) { err(`Unknown base unit "${r.base_unit}"`); continue }
    if (!base && packUnit) base = BASE_FOR[packUnit]
    const storage = r.storage ? r.storage.toLowerCase() : null
    if (storage && !['ambient', 'chilled', 'frozen'].includes(storage)) { err(`Storage must be ambient, chilled or frozen`); continue }

    // Check the whole row before writing anything, so a bad row adds nothing.
    let item = (r.code && itemByCode.get(r.code.toLowerCase())) || itemByName.get(r.item.toLowerCase())
    if (item && base && base !== item.base_unit) { err(`${item.name} is counted in ${item.base_unit}, not ${base}`); continue }
    const itemBase = item ? item.base_unit : (base || 'each')
    let quote = null
    if (r.supplier) {
      const price = toNum(r.price), packQty = toNum(r.pack_qty), packCount = toNum(r.pack_count), vat = toNum(r.vat_rate)
      if (price == null || Number.isNaN(price) || price < 0) { err('Price missing or not a number'); continue }
      if (!packUnit) { err('Pack unit missing'); continue }
      if (packQty == null || Number.isNaN(packQty) || packQty <= 0) { err('Pack size missing or not a number'); continue }
      if (Number.isNaN(packCount) || (packCount != null && packCount <= 0)) { err('Pack count not a number'); continue }
      if (Number.isNaN(vat) || (vat != null && (vat < 0 || vat > 100))) { err('VAT % not a number from 0 to 100'); continue }
      // Minimum order and steps, in packs; left blank they stay as they are.
      const minQty = toNum(r.min_qty), mult = toNum(r.order_multiple)
      if (Number.isNaN(minQty) || (minQty != null && (minQty <= 0 || minQty > 100000))) { err('Minimum order not a number of packs above 0'); continue }
      if (Number.isNaN(mult) || (mult != null && (mult <= 0 || mult > 100000))) { err('Order in steps of not a number of packs above 0'); continue }
      const fields = { pack_count: packCount ?? 1, pack_qty: packQty, pack_unit: packUnit }
      const pbq = packBaseQty(fields, itemBase)
      if (!pbq) { err(`A ${packUnit} pack doesn't fit ${r.item} (counted in ${itemBase})`); continue }
      quote = { ...fields, price, vat, pbq, minQty, mult }
    }

    // A new live price's code mustn't be another live price's at the
    // supplier (one already here with this code is updated instead).
    // Barcodes and own fields: a bad one is left out and noted, the row still imports.
    const quoteCode = r.supplier ? fileBarcode(r.barcode) : { code: null }
    const itemCode = fileBarcode(r.item_barcode || (!r.supplier ? r.barcode : null))
    if (quoteCode.note) note(quoteCode.note)
    if (itemCode.note) note(itemCode.note)
    const own = importValues(defs, ownCols, r._cells)
    for (const p of own.problems) note(p + ' (left out)')
    // inventory.item-sizes-in-bulk: yield and energy, when the row gives them (a bad one is left out and noted).
    const sizes = itemSizes(r, item ? item.base_unit : itemBase)
    for (const p of sizes.problems) note(p + ' (left out)')

    if (quote && r.supplier_code && (!item || item.is_active)) {
      const sup0 = supByName.get(r.supplier.toLowerCase())
      const key = r.supplier_code.trim().toLowerCase()
      const own = sup0 && item && quotes.some(q => q.item_id === item.id && q.supplier_id === sup0.id
        && (q.supplier_code || '').trim().toLowerCase() === key)
      const owner = sup0 && !own ? (await codesOf(sup0.id)).get(key) : null
      if (owner) { err(`${sup0.name} already has code ${r.supplier_code} on ${owner}`); continue }
    }

    if (item) {
      out.items_matched++
      const set = sizesToSet(sizes.values, item)
      if (Object.keys(set).length) {
        await tx`UPDATE inv_items SET ${tx(set)}, updated_at = now() WHERE id = ${item.id} AND tenant_id = ${tenantId}`
        Object.assign(item, set)
        out.sizes_set++
        if (set.kcal_per_100g !== undefined || set.kcal_each !== undefined) energyChanged?.push(item.id)
        if (set.yield_pct !== undefined) yieldChanged?.push(item.id)
      }
      if (itemCode.code && itemCode.code !== item.barcode) {
        await tx`UPDATE inv_items SET barcode = ${itemCode.code}, updated_at = now() WHERE id = ${item.id} AND tenant_id = ${tenantId}`
        item.barcode = itemCode.code
        out.barcodes_set++
      }
    } else {
      let categoryId = null
      if (r.category) {
        let c = catByName.get(r.category.toLowerCase())
        if (!c) {
          ;[c] = await tx`INSERT INTO inv_categories (tenant_id, name, sort_order) VALUES (${tenantId}, ${r.category}, ${catOrder++}) RETURNING id, name`
          catByName.set(c.name.toLowerCase(), c)
          out.categories_created++
        }
        categoryId = c.id
      }
      ;[item] = await tx`
        INSERT INTO inv_items (tenant_id, name, category_id, base_unit, storage, code, barcode, yield_pct, kcal_per_100g, kcal_each, kcal_source)
        VALUES (${tenantId}, ${r.item.slice(0, 200)}, ${categoryId}, ${itemBase}, ${storage || 'ambient'}, ${r.code || null}, ${itemCode.code},
                ${sizes.values.yield_pct ?? 100}, ${sizes.values.kcal_per_100g ?? null}, ${sizes.values.kcal_each ?? null},
                ${sizes.values.kcal_per_100g != null || sizes.values.kcal_each != null ? 'The import on Items and prices' : null})
        RETURNING id, name, code, barcode, base_unit, is_active, yield_pct::float8 AS yield_pct, kcal_per_100g::float8 AS kcal_per_100g, kcal_each::float8 AS kcal_each
      `
      if (Object.keys(sizes.values).length) out.sizes_set++
      itemByName.set(item.name.toLowerCase(), item)
      if (item.code) itemByCode.set(item.code.toLowerCase(), item)
      out.items_created++
      if (itemCode.code) out.barcodes_set++
      for (const label of own.missing) missingCount.set(label, (missingCount.get(label) || 0) + 1)
    }
    if (Object.keys(own.values).length) {
      await writeCustom(tx, tenantId, 'purchasing.items', item.id, own.values)
      out.custom_set++
    }

    if (!quote) continue
    const { price, vat, pbq, pack_qty: packQty, pack_count: packCount, minQty, mult } = quote
    let sup = supByName.get(r.supplier.toLowerCase())
    if (!sup) {
      ;[sup] = await tx`INSERT INTO suppliers (tenant_id, name) VALUES (${tenantId}, ${r.supplier.slice(0, 200)}) RETURNING id, name`
      supByName.set(sup.name.toLowerCase(), sup)
      out.suppliers_created++
    }
    const code = r.supplier_code || null
    const productName = r.product_name ? r.product_name.slice(0, 200) : null
    const packName = (r.pack_name || 'pack').slice(0, 60)
    const match = quotes.find(q => q.item_id === item.id && q.supplier_id === sup.id && (code
      ? (q.supplier_code || '').toLowerCase() === code.toLowerCase()
      : !q.supplier_code && q.pack_name === packName.toLowerCase() && Math.abs(q.pack_base_qty - pbq) < 1e-6
        && (!productName || !q.product_name || q.product_name.toLowerCase() === productName.toLowerCase())))
    if (match) {
      await tx`
        UPDATE inv_quotes SET pack_name = ${packName}, pack_count = ${packCount}, pack_qty = ${packQty},
               pack_unit = ${packUnit}, pack_base_qty = ${pbq}, price = ${price},
               vat_rate = ${vat ?? 0}, product_name = COALESCE(${productName}, product_name),
               min_qty = COALESCE(${minQty}, min_qty), order_multiple = COALESCE(${mult}, order_multiple),
               barcode = COALESCE(${quoteCode.code}, barcode), updated_at = now()
         WHERE id = ${match.id} AND tenant_id = ${tenantId}
      `
      out.quotes_updated++
      if (quoteCode.code && quoteCode.code !== match.barcode) { out.barcodes_set++; match.barcode = quoteCode.code }
      // A new pack size: open orders keep the amount they asked for.
      out.order_lines_converted = (out.order_lines_converted || 0) + await keepOpenAmounts(tx, tenantId, match.id,
        { pack_base_qty: match.pack_base_qty },
        { pack_base_qty: pbq, min_qty: minQty ?? match.min_qty, order_multiple: mult ?? match.order_multiple })
      const packMoved = Math.abs(match.pack_base_qty - pbq) > 1e-6
      match.pack_base_qty = pbq
      if (minQty != null) match.min_qty = minQty
      if (mult != null) match.order_multiple = mult
      if (productName) match.product_name = productName
      const priceMoved = Math.abs(match.price - price) > 1e-9
      // A new price or a new pack size is a row of price history (what a cost per base unit was).
      if (priceMoved || packMoved) {
        await recordPrice(tx, tenantId, match.id, null, price, by, 'import', pbq)
        changed?.push(match.id)
      }
      if (priceMoved) {
        out.prices_changed++
        match.price = price
      }
    } else {
      // Its code is taken from here on (checked above).
      if (code && item.is_active) (await codesOf(sup.id)).set(code.trim().toLowerCase(), item.name)
      const [q] = await tx`
        INSERT INTO inv_quotes (tenant_id, item_id, supplier_id, supplier_code, product_name, pack_name, pack_count, pack_qty,
                                pack_unit, pack_base_qty, price, vat_rate, min_qty, order_multiple, barcode)
        VALUES (${tenantId}, ${item.id}, ${sup.id}, ${code}, ${productName}, ${packName}, ${packCount}, ${packQty},
                ${packUnit}, ${pbq}, ${price}, ${vat ?? 0}, ${minQty}, ${mult}, ${quoteCode.code})
        RETURNING id
      `
      if (quoteCode.code) out.barcodes_set++
      await recordPrice(tx, tenantId, q.id, null, price, by, 'import', pbq)
      changed?.push(q.id)
      quotes.push({ id: q.id, item_id: item.id, supplier_id: sup.id, supplier_code: code, barcode: quoteCode.code, product_name: productName, pack_name: packName.toLowerCase(), pack_base_qty: pbq, price, min_qty: minQty, order_multiple: mult })
      out.quotes_created++
    }
  }
  out.own_fields = Object.values(ownCols).map(d => d.label)
  out.required_missing = [...missingCount].map(([label, rows]) => ({ label, rows }))
  return out
}

/**
 * A row's yield and energy for an item kept in base (inventory.item-sizes-in-bulk): { values: {
 * yield_pct?, kcal_per_100g? | kcal_each? }, problems: [words] }. Blank cells give nothing.
 */
function itemSizes(r, base) {
  const values = {}
  const problems = []
  const y = toNum(r.yield_pct)
  if (Number.isNaN(y) || (y != null && (y < 1 || y > 100))) problems.push('Yield ' + r.yield_pct + ' isn\'t a % from 1 to 100')
  else if (y != null) values.yield_pct = y
  const k = toNum(r.kcal)
  const max = base === 'each' ? KCAL_MAX_EACH : KCAL_MAX_100G
  if (Number.isNaN(k) || (k != null && (k < 0 || k > max))) problems.push('Energy ' + r.kcal + ' isn\'t kcal ' + (base === 'each' ? 'each' : 'per 100 ' + base) + ' from 0 to ' + max)
  else if (k != null) values[base === 'each' ? 'kcal_each' : 'kcal_per_100g'] = k
  return { values, problems }
}

/** What of a row's sizes differs from the item now (a yield typed in an import is a person's own). */
function sizesToSet(values, item) {
  const set = {}
  if (values.yield_pct != null && values.yield_pct !== Number(item.yield_pct ?? 100)) { set.yield_pct = values.yield_pct; set.yield_source = null }
  for (const k of ['kcal_per_100g', 'kcal_each']) {
    if (values[k] != null && values[k] !== (item[k] == null ? null : Number(item[k]))) { set[k] = values[k]; set.kcal_source = 'The import on Items and prices' }
  }
  return set
}

export const IMPORT_TEMPLATE = [
  'Item,Category,Base unit,Storage,Item code,Supplier,Supplier code,Product name,Pack,Pack count,Pack size,Pack unit,Price,VAT %,Minimum order,Order in steps of,Barcode,Yield %,Energy kcal',
  'Tomatoes,Vegetables,g,chilled,,Fresh Direct,FD-1001,Vine tomatoes class 1,Box,1,6,kg,12.50,0,,,,95,18',
  'Rapeseed oil,"Oils, Sauces & Condiments",ml,ambient,,Brakes,BR-220,Pure rapeseed oil,Case,2,5,l,18.40,0,2,,,,824',
  'Takeaway boxes,Packaging,each,ambient,,Brakes,BR-901,,Case,1,250,each,21.00,20,,2,,,',
].join('\n')

// ── Catalogue check ─────────────────────────────────────────────

/**
 * What to tidy up in the catalogue: a supplier's code on two live prices,
 * two items switched on with one name, items switched on that no live
 * price of a supplier switched on sells, and live prices without a code
 * (by supplier, the first few item names).
 */
async function catalogueCheck(tx, tenantId) {
  const codes = await tx`
    SELECT q.supplier_id, s.name AS supplier_name, min(btrim(q.supplier_code)) AS code,
           jsonb_agg(jsonb_build_object(
             'quote_id', q.id, 'item_id', q.item_id, 'item_name', i.name, 'product_name', q.product_name,
             'pack_name', q.pack_name, 'pack_count', q.pack_count, 'pack_qty', q.pack_qty, 'pack_unit', q.pack_unit
           ) ORDER BY lower(i.name), q.id) AS quotes
      FROM inv_quotes q
      JOIN inv_items i ON i.id = q.item_id AND i.tenant_id = ${tenantId} AND i.is_active
      JOIN suppliers s ON s.id = q.supplier_id AND s.tenant_id = ${tenantId}
     WHERE q.tenant_id = ${tenantId} AND q.is_active AND btrim(COALESCE(q.supplier_code, '')) <> ''
     GROUP BY q.supplier_id, s.name, lower(btrim(q.supplier_code))
    HAVING count(*) > 1
     ORDER BY lower(s.name), lower(min(btrim(q.supplier_code)))
  `
  const names = await tx`
    SELECT min(btrim(i.name)) AS name,
           jsonb_agg(jsonb_build_object(
             'item_id', i.id, 'name', i.name, 'category_name', c.name,
             'prices', (SELECT count(*) FROM inv_quotes q WHERE q.item_id = i.id AND q.tenant_id = ${tenantId} AND q.is_active)
           ) ORDER BY i.created_at, i.id) AS items
      FROM inv_items i
      LEFT JOIN inv_categories c ON c.id = i.category_id AND c.tenant_id = ${tenantId}
     WHERE i.tenant_id = ${tenantId} AND i.is_active AND i.prep_recipe_id IS NULL
     GROUP BY lower(btrim(i.name))
    HAVING count(*) > 1
     ORDER BY lower(btrim(i.name))
  `
  const noPrice = await tx`
    SELECT i.id AS item_id, i.name, c.name AS category_name
      FROM inv_items i
      LEFT JOIN inv_categories c ON c.id = i.category_id AND c.tenant_id = ${tenantId}
     WHERE i.tenant_id = ${tenantId} AND i.is_active AND i.prep_recipe_id IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM inv_quotes q JOIN suppliers s ON s.id = q.supplier_id AND s.tenant_id = ${tenantId} AND s.is_active
          WHERE q.item_id = i.id AND q.tenant_id = ${tenantId} AND q.is_active)
     ORDER BY lower(i.name)
     LIMIT 500
  `
  const noCode = await tx`
    SELECT q.supplier_id, s.name AS supplier_name, count(*)::int AS count,
           (array_agg(i.name ORDER BY lower(i.name)))[1:8] AS items
      FROM inv_quotes q
      JOIN inv_items i ON i.id = q.item_id AND i.tenant_id = ${tenantId} AND i.is_active
      JOIN suppliers s ON s.id = q.supplier_id AND s.tenant_id = ${tenantId} AND s.is_active
     WHERE q.tenant_id = ${tenantId} AND q.is_active AND btrim(COALESCE(q.supplier_code, '')) = ''
     GROUP BY q.supplier_id, s.name
     ORDER BY lower(s.name)
  `
  return {
    duplicate_codes: codes.map(g => ({
      ...g,
      quotes: g.quotes.map(({ pack_name, pack_count, pack_qty, pack_unit, ...q }) => ({
        ...q, pack_label: packLabel({ pack_name, pack_count: Number(pack_count), pack_qty: Number(pack_qty), pack_unit }),
      })),
    })),
    duplicate_names: names.map(g => ({ ...g, items: g.items.map(i => ({ ...i, prices: Number(i.prices) })) })),
    no_price: noPrice,
    no_code: noCode,
  }
}

// ── Prices by product code ──────────────────────────────────────
//
// A supplier's new prices matched to their live prices here by product
// code: a CSV or Excel file (a code and a price column; their prices now
// come as one to edit from /price-update/template), lines pasted in
// ("MEA161, 31.50", "MEA161:31.50", "MEA161 31.50") or rows (Pepper). The
// price is per pack before VAT; venues' own prices stay as they are.

const PRICE_HEADERS = {
  code: 'code', suppliercode: 'code', productcode: 'code', itemcode: 'code', sku: 'code', ref: 'code', reference: 'code',
  productref: 'code', stockcode: 'code', articlecode: 'code', articlenumber: 'code', partnumber: 'code', productid: 'code',
  price: 'price', newprice: 'price', packprice: 'price', caseprice: 'price', cost: 'price', netprice: 'price',
  priceexvat: 'price', pricedelivery: 'price', deliveryprice: 'price', delivered: 'price', deliveredprice: 'price',
  pricecollection: 'collection', collectionprice: 'collection', collection: 'collection',
  barcode: 'barcode', gtin: 'barcode', ean: 'barcode', upc: 'barcode', eancode: 'barcode', upccode: 'barcode', gtincode: 'barcode',
  // A product without a code is found by its name (theirs, else the item's), and by its pack when two have one name.
  product: 'product', productname: 'product', description: 'product', supplierproduct: 'product',
  item: 'item', itemname: 'item', name: 'item',
  pack: 'pack', packsize: 'pack', size: 'pack', packlabel: 'pack',
}
const PRICE_TEXT = /^(.*?\S)\s*(?:[,;:\t]|\s)\s*[£$€]?\s*(-?\d+(?:\.\d+)?)\s*$/

function priceRowsFromFile(base64) {
  const sheet = readSheet(base64)
  if (!sheet.length) throw httpError(422, 'The file is empty')
  const keys = sheet[0].map(h => PRICE_HEADERS[String(h).toLowerCase().replace(/[^a-z]/g, '')] || null)
  let codeCol = keys.indexOf('code'), priceCol = keys.indexOf('price'), start = 1
  const collectionCol = keys.indexOf('collection')
  const barcodeCol = keys.indexOf('barcode')
  const nameCols = ['product', 'item', 'pack'].map(k => [k, keys.indexOf(k)]).filter(([, c]) => c >= 0)
  if ((codeCol < 0 && !nameCols.some(([k]) => k !== 'pack')) || priceCol < 0) {
    // No headings: a code, then a price.
    if (codeCol < 0 && priceCol < 0 && !nameCols.length && sheet[0].length >= 2 && !Number.isNaN(toNum(sheet[0][1])) && toNum(sheet[0][1]) != null) {
      codeCol = 0; priceCol = 1; start = 0
    } else {
      throw httpError(422, 'No price column found with a code or a product name beside it. Use the headings Code, Price and Item, as in the file of their prices now.')
    }
  }
  const rows = []
  let collection = false
  sheet.slice(start).forEach((r, i) => {
    const code = codeCol >= 0 ? String(r[codeCol] ?? '').trim() : ''
    const price = String(r[priceCol] ?? '').trim()
    const named = start ? Object.fromEntries(nameCols.map(([k, c]) => [k, String(r[c] ?? '').trim()]).filter(([, v]) => v)) : {}
    if (collectionCol >= 0 && String(r[collectionCol] ?? '').trim()) collection = true
    const barcode = barcodeCol >= 0 ? String(r[barcodeCol] ?? '').trim() : ''
    // A row with a name and no price says nothing new, as a file of their prices with a few changed does.
    if (code || price) rows.push({ row: i + start + 1, code, price, ...named, ...(barcode ? { barcode } : {}) })
  })
  return { rows, collection }
}

function priceRowsFromText(text) {
  const rows = []
  let first = true
  String(text).split(/\r?\n/).forEach((line, i) => {
    const t = line.trim()
    if (!t) return
    const m = t.match(PRICE_TEXT)
    if (!m) {
      // A first line of headings (code, price) is left out.
      if (first && /\b(code|price|sku|ref)/i.test(t)) { first = false; return }
      rows.push({ row: i + 1, code: t.split(/[,;:\t ]/)[0], price: null, unread: true })
    } else {
      const code = m[1].replace(/^["']|["']$/g, '').replace(/[\s\-=:]+$/, '').trim()
      // What was typed before the price is a code, else a product's whole name.
      rows.push({ row: i + 1, code, price: m[2], product: code, typed: true })
    }
    first = false
  })
  return rows
}

const norm = v => String(v ?? '').trim().replace(/\s+/g, ' ').toLowerCase()

/**
 * A supplier's prices a row with no code means: by the supplier's own name for the product, else the
 * item's; whole names only, never a likeness. More than one is told apart by its pack, as the file of
 * their prices now gives it.
 */
function quotesNamed(quotes, r) {
  const first = [r.product && (q => norm(q.product_name) === norm(r.product)), r.item && (q => norm(q.item_name) === norm(r.item)), r.product && (q => norm(q.item_name) === norm(r.product))]
    .filter(Boolean).map(t => quotes.filter(t)).find(l => l.length) || []
  // What the row says besides must agree: another product name or another pack is another product.
  const agrees = q => !(r.product && q.product_name && norm(q.product_name) !== norm(r.product) && norm(q.item_name) !== norm(r.product))
    && !(r.item && norm(q.item_name) !== norm(r.item)) && !(r.pack && norm(packLabel(q)) !== norm(r.pack))
  const found = first.filter(agrees)
  // One switched on among some switched off is the one meant.
  const live = found.filter(q => q.is_active && q.item_active)
  return live.length ? live : found
}

async function runPriceUpdate(tx, tenantId, supplier, rows, by, { apply }) {
  const quotes = await tx`
    SELECT q.id, q.item_id, q.supplier_code, q.barcode, q.product_name, q.pack_name, q.pack_count::float8 AS pack_count,
           q.pack_qty::float8 AS pack_qty, q.pack_unit, q.price::float8 AS price, q.is_active,
           i.is_active AS item_active, i.name AS item_name
      FROM inv_quotes q JOIN inv_items i ON i.id = q.item_id AND i.tenant_id = ${tenantId}
     WHERE q.tenant_id = ${tenantId} AND q.supplier_id = ${supplier.id}
     ORDER BY lower(i.name), q.pack_base_qty, q.id
  `
  const byCode = new Map()
  for (const q of quotes) {
    const k = norm(q.supplier_code)
    if (!k) continue
    if (!byCode.has(k)) byCode.set(k, [])
    byCode.get(k).push(q)
  }
  const out = { supplier: { id: supplier.id, name: supplier.name }, rows: rows.length, changes: [], unchanged: 0,
                unknown: [], switched_off: [], ambiguous: [], errors: [], barcodes: [], notes: [] }
  const seen = new Map()
  const priced = new Map() // price -> its row: one product by its code and by its name is given twice too
  for (const r of rows) {
    const typed = String(r.code ?? '').trim()
    // By its code, or, with none (or one typed that is no code here), by its name.
    const byName = r.typed ? !byCode.has(norm(typed)) : !typed
    const found = byName ? quotesNamed(quotes, r) : null
    const code = byName ? (r.product || r.item || '').trim() : typed
    if (r.unread) { out.errors.push({ row: r.row, error: "Couldn't read a code and a price on this line" }); continue }
    if (!code) { out.errors.push({ row: r.row, error: 'No code or product name' }); continue }
    const price = typeof r.price === 'number' ? r.price : toNum(r.price)
    if (price == null || Number.isNaN(price) || price < 0 || price > 10000000) {
      out.errors.push({ row: r.row, code, error: 'Price missing, not a number or below 0' }); continue
    }
    const key = byName ? 'name:' + (found.length === 1 ? found[0].id : norm(code) + '|' + norm(r.pack)) : code.toLowerCase()
    if (seen.has(key)) { out.errors.push({ row: r.row, code, error: `Already in row ${seen.get(key)}` }); continue }
    seen.set(key, r.row)
    const all = byName ? found : byCode.get(key) || []
    const live = all.filter(q => q.is_active && q.item_active)
    if (!all.length) { out.unknown.push({ row: r.row, code, ...(byName ? { by_name: true } : {}) }); continue }
    if (!live.length) { out.switched_off.push({ row: r.row, code, item_name: all[0].item_name }); continue }
    if (live.length > 1) {
      out.ambiguous.push({ row: r.row, code, items: [...new Set(live.map(q => (byName ? q.item_name + ' (' + packLabel(q).replace(' · ', ', ') + ')' : q.item_name)))], ...(byName ? { by_name: true } : {}) })
      continue
    }
    const q = live[0]
    if (priced.has(q.id)) { out.errors.push({ row: r.row, code, error: `Already in row ${priced.get(q.id)}` }); continue }
    priced.set(q.id, r.row)
    // A barcode beside the price (step 9c): set on the price when it differs; a bad one is noted, the price still goes in.
    const bc = fileBarcode(r.barcode)
    if (bc.note) out.notes.push({ row: r.row, code, note: bc.note })
    else if (bc.code && bc.code !== q.barcode) out.barcodes.push({ row: r.row, quote_id: q.id, code: q.supplier_code, item_name: q.item_name, old: q.barcode, new: bc.code })
    if (Math.abs(q.price - price) < 1e-9) { out.unchanged++; continue }
    const pct = q.price > 0 ? Math.round((price - q.price) / q.price * 1000) / 10 : null
    out.changes.push({
      quote_id: q.id, item_id: q.item_id, code: q.supplier_code, item_name: q.item_name, product_name: q.product_name,
      pack_label: packLabel(q), old_price: q.price, new_price: price, pct, big: pct == null || Math.abs(pct) >= 20,
    })
  }
  if (apply) {
    for (const c of out.changes) {
      const [q] = await tx`UPDATE inv_quotes SET price = ${c.new_price}, updated_at = now() WHERE id = ${c.quote_id} AND tenant_id = ${tenantId} RETURNING pack_base_qty::float8 AS pack_base_qty`
      await recordPrice(tx, tenantId, c.quote_id, null, c.new_price, by, 'import', q?.pack_base_qty ?? null)
    }
    for (const b of out.barcodes) {
      await tx`UPDATE inv_quotes SET barcode = ${b.new}, updated_at = now() WHERE id = ${b.quote_id} AND tenant_id = ${tenantId}`
    }
  }
  return out
}

const PriceUpdateBody = z.object({
  supplier_id: uuid,
  file:        z.string().max(4_000_000).optional(),
  text:        z.string().max(200_000).optional(),
  rows:        z.array(z.object({ code: z.string().max(100).optional(), product: z.string().max(200).optional(), pack: z.string().max(100).optional(), price: z.union([z.number(), z.string().max(40)]), barcode: z.string().max(40).optional() })).max(5000).optional(),
  dry_run:     z.boolean().optional(),
})

const priceText = p => (Math.abs(p * 100 - Math.round(p * 100)) < 1e-6 ? p.toFixed(2) : String(p))

// ── Plugin ──────────────────────────────────────────────────────

export default async function inventoryRoutes(app) {
  app.addHook('preHandler', requireAuth)
  // Price creep's rule events (dish_over_target) go out once a price change was answered.
  firesCostAlerts(app)

  // ── Categories ──
  app.get('/categories', { preHandler: canView }, async req => withTenant(req.tenantId, tx => tx`
    SELECT c.id, c.name, c.sort_order,
           (SELECT count(*)::int FROM inv_items i WHERE i.category_id = c.id AND i.tenant_id = ${req.tenantId}) AS item_count
      FROM inv_categories c WHERE c.tenant_id = ${req.tenantId}
     ORDER BY c.sort_order, c.name
  `))

  app.post('/categories', { preHandler: canManage }, async req => {
    const { name } = CategoryBody.parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      const [m] = await tx`SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM inv_categories WHERE tenant_id = ${req.tenantId}`
      const [c] = await tx`INSERT INTO inv_categories (tenant_id, name, sort_order) VALUES (${req.tenantId}, ${name}, ${m.n}) RETURNING *`
      return c
    })
  })

  app.patch('/categories/reorder', { preHandler: canManage }, async req => {
    const { ids } = IdsBody.parse(req.body || {})
    await withTenant(req.tenantId, async tx => {
      for (let i = 0; i < ids.length; i++) {
        await tx`UPDATE inv_categories SET sort_order = ${i} WHERE id = ${ids[i]} AND tenant_id = ${req.tenantId}`
      }
    })
    return { ok: true }
  })

  app.patch('/categories/:id', { preHandler: canManage }, async req => {
    const { name } = CategoryBody.parse(req.body || {})
    const [c] = await withTenant(req.tenantId, tx => tx`
      UPDATE inv_categories SET name = ${name} WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId} RETURNING *
    `)
    if (!c) throw httpError(404, 'Category not found')
    return c
  })

  app.delete('/categories/:id', { preHandler: canManage }, async req => {
    await withTenant(req.tenantId, tx => tx`DELETE FROM inv_categories WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}`)
    return { ok: true }
  })

  // ── Items ──
  app.get('/items', { preHandler: canView }, async req => withTenant(req.tenantId, tx => loadItems(tx, req.tenantId)))

  app.get('/items/:id', { preHandler: canView }, async req => withTenant(req.tenantId, async tx => {
    await ownItem(tx, req.tenantId, req.params.id)
    const [item] = await loadItems(tx, req.tenantId, [req.params.id])
    item.substitutes = await substitutesOf(tx, req.tenantId, item.id)
    item.lists = await tx`
      SELECT l.id, l.name FROM order_list_items li JOIN order_lists l ON l.id = li.list_id AND l.tenant_id = ${req.tenantId}
       WHERE li.item_id = ${req.params.id} AND li.tenant_id = ${req.tenantId} ORDER BY l.name
    `
    return item
  }))

  app.post('/items', { preHandler: canManage }, async req => {
    const b = ItemBody.parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      await checkCategory(tx, req.tenantId, b.category_id)
      const values = await customValues(tx, req.tenantId, 'purchasing.items', b.custom, { create: true })
      // A new item has no units of its own yet: its usual units are standard ones.
      const usual = { recipe_unit: b.recipe_unit ?? null, count_unit: b.count_unit ?? null }
      checkUsualUnits({ name: b.name, base_unit: b.base_unit || 'each', units: [] }, usual)
      if (b.each_weight_g != null && (b.base_unit || 'each') !== 'each') throw httpError(422, 'What one weighs is for an item counted in each', { code: 'each_weight' })
      const energy = energyProblem({ name: b.name, base_unit: b.base_unit || 'each' }, b)
      if (energy) throw httpError(422, energy, { code: 'energy' })
      const [i] = await tx`
        INSERT INTO inv_items (tenant_id, name, category_id, base_unit, storage, code, barcode, notes, is_active, yield_pct, recipe_unit, count_unit,
                               kcal_per_100g, kcal_each, kcal_source, each_weight_g, not_food)
        VALUES (${req.tenantId}, ${b.name}, ${b.category_id ?? null}, ${b.base_unit || 'each'}, ${b.storage || 'ambient'},
                ${b.code ?? null}, ${b.barcode ?? null}, ${b.notes ?? null}, ${b.is_active ?? true}, ${b.yield_pct ?? 100},
                ${usual.recipe_unit}, ${usual.count_unit}, ${b.kcal_per_100g ?? null}, ${b.kcal_each ?? null}, ${b.kcal_source ?? null},
                ${b.each_weight_g ?? null}, ${b.not_food ?? false})
        RETURNING id
      `
      await writeCustom(tx, req.tenantId, 'purchasing.items', i.id, values)
      return (await loadItems(tx, req.tenantId, [i.id]))[0]
    })
  })

  app.patch('/items/:id', { preHandler: canManage }, async req => {
    const b = ItemBody.partial().parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      const item = await ownItem(tx, req.tenantId, req.params.id)
      if (b.category_id !== undefined) await checkCategory(tx, req.tenantId, b.category_id)
      if (b.base_unit && b.base_unit !== item.base_unit) {
        const [used] = await tx`
          SELECT (SELECT count(*) FROM inv_quotes WHERE item_id = ${item.id} AND tenant_id = ${req.tenantId})
               + (SELECT count(*) FROM order_list_pars p JOIN order_list_items li ON li.id = p.list_item_id
                   WHERE li.item_id = ${item.id} AND li.tenant_id = ${req.tenantId}) AS n,
                 (SELECT count(*) FROM inv_item_units WHERE item_id = ${item.id} AND tenant_id = ${req.tenantId})
               + (SELECT count(*) FROM recipe_lines WHERE item_id = ${item.id} AND tenant_id = ${req.tenantId}) AS r
        `
        if (Number(used.n) > 0) throw httpError(422, 'Take off its supplier prices, and its usual amounts on order lists, before changing how it is counted')
        // Its own units are so many of its base unit, and recipes give it in units of that kind.
        if (Number(used.r) > 0) throw httpError(422, 'Take it out of its recipes and remove its own units before changing how it is counted')
      }
      if (item.merged_into) throw mergedError(item)
      // Switching it on: its prices' codes mustn't be other live prices'.
      if (b.is_active === true && !item.is_active) {
        const clash = await itemCodeConflicts(tx, req.tenantId, [item.id])
        if (clash.length) throw itemCodesError(clash)
      }
      const { custom, ...rest } = b
      const fields = Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined))
      // A yield that moved without saying it is Pepper's is a person's own.
      if (fields.yield_pct !== undefined && Number(fields.yield_pct) !== Number(item.yield_pct) && b.yield_source === undefined) fields.yield_source = null
      // A new base unit: a usual unit of the old kind (kg for an item now kept in ml)
      // no longer fits, so it is cleared unless the body sets it (checked below).
      // It has no own units here (refused above), so only standard units fit.
      if (fields.base_unit && fields.base_unit !== item.base_unit) {
        const next = unitChoices({ base_unit: fields.base_unit, units: [] })
        for (const k of ['recipe_unit', 'count_unit']) {
          if (fields[k] === undefined && item[k] && !next.includes(String(item[k]).trim().toLowerCase())) fields[k] = null
        }
      }
      if (fields.recipe_unit !== undefined || fields.count_unit !== undefined) {
        const units = (await loadUnits(tx, req.tenantId, [item.id])).get(item.id) || []
        checkUsualUnits({ ...item, base_unit: fields.base_unit || item.base_unit, units }, fields)
      }
      // Energy (migration 318): a new base unit takes the figure for the other kind of unit off; a figure
      // sent is checked against the base unit it will have.
      const baseNow = fields.base_unit || item.base_unit
      if (fields.base_unit && fields.base_unit !== item.base_unit) {
        if (fields.kcal_per_100g === undefined) fields.kcal_per_100g = null
        if (fields.kcal_each === undefined) fields.kcal_each = null
        if (baseNow !== 'each') fields.each_weight_g = null
      }
      if (fields.each_weight_g != null && baseNow !== 'each') throw httpError(422, 'What one weighs is for an item counted in each', { code: 'each_weight' })
      const energyMoved = ['kcal_per_100g', 'kcal_each', 'base_unit'].some(k => fields[k] !== undefined && fields[k] !== (k === 'base_unit' ? item.base_unit : (item[k] == null ? null : Number(item[k]))))
      if (fields.kcal_per_100g !== undefined || fields.kcal_each !== undefined) {
        const energy = energyProblem({ name: fields.name || item.name, base_unit: baseNow }, {
          kcal_per_100g: fields.kcal_per_100g !== undefined ? fields.kcal_per_100g : (baseNow === 'each' ? null : item.kcal_per_100g),
          kcal_each: fields.kcal_each !== undefined ? fields.kcal_each : (baseNow === 'each' ? item.kcal_each : null),
        })
        if (energy) throw httpError(422, energy, { code: 'energy' })
      }
      if (Object.keys(fields).length) {
        await tx`UPDATE inv_items SET ${tx(fields)}, updated_at = now() WHERE id = ${item.id} AND tenant_id = ${req.tenantId}`
      }
      await writeCustom(tx, req.tenantId, 'purchasing.items', item.id, await customValues(tx, req.tenantId, 'purchasing.items', custom))
      // Its energy changed: the calorie checks of the dishes using it (phase 8b).
      if (energyMoved) await allergensChanged(tx, req, { kind: 'item', itemIds: [item.id] })
      // Its yield moved: what sales took of it is worked out again (inventory.usage-marks-more).
      if (fields.yield_pct !== undefined && Number(fields.yield_pct) !== Number(item.yield_pct)) await markUsageDirty(tx, req.tenantId)
      return (await loadItems(tx, req.tenantId, [item.id]))[0]
    })
  })

  // An item that has been ordered is switched off instead of deleted, so
  // order history keeps its link.
  app.delete('/items/:id', { preHandler: canManage }, async req => withTenant(req.tenantId, async tx => {
    const item = await ownItem(tx, req.tenantId, req.params.id)
    // Kept (switched off) when an order has it: a purchase order, or an
    // open order with a quantity (which then says it's switched off); or a
    // recipe uses it (migration 300: its lines keep their item); or stock
    // records it (inventory phase 4a: a count line or an adjustment; phase
    // 4b: waste, a till void's kept items or a transfer line, which would go
    // with it and change past counts, the ledger and reports).
    const [used] = await tx`
      SELECT 1 FROM purchase_order_lines WHERE item_id = ${item.id} AND tenant_id = ${req.tenantId}
      UNION ALL
      -- Merged with another: what was recorded for one is read through the other.
      SELECT 1 FROM inv_items WHERE (merged_into = ${item.id} OR (id = ${item.id} AND merged_into IS NOT NULL)) AND tenant_id = ${req.tenantId}
      UNION ALL
      SELECT 1 FROM recipe_lines WHERE item_id = ${item.id} AND tenant_id = ${req.tenantId}
      UNION ALL
      SELECT 1 FROM stock_count_lines WHERE item_id = ${item.id} AND tenant_id = ${req.tenantId}
      UNION ALL
      SELECT 1 FROM stock_adjustments WHERE item_id = ${item.id} AND tenant_id = ${req.tenantId}
      UNION ALL
      SELECT 1 FROM stock_waste_items WHERE item_id = ${item.id} AND tenant_id = ${req.tenantId}
      UNION ALL
      SELECT 1 FROM stock_void_waste_items WHERE item_id = ${item.id} AND tenant_id = ${req.tenantId}
      UNION ALL
      SELECT 1 FROM stock_transfer_lines WHERE item_id = ${item.id} AND tenant_id = ${req.tenantId}
      UNION ALL
      SELECT 1 FROM kitchen_ask_lines WHERE item_id = ${item.id} AND tenant_id = ${req.tenantId}
      UNION ALL
      SELECT 1 FROM central_kitchen_items WHERE item_id = ${item.id} AND tenant_id = ${req.tenantId}
      UNION ALL
      SELECT 1 FROM supply_order_lines sl
        JOIN supply_orders o ON o.id = sl.order_id AND o.tenant_id = ${req.tenantId} AND o.status IN ('draft', 'requested')
       WHERE sl.item_id = ${item.id} AND sl.tenant_id = ${req.tenantId} AND sl.qty > 0
      LIMIT 1
    `
    if (used) {
      await tx`UPDATE inv_items SET is_active = false, updated_at = now() WHERE id = ${item.id} AND tenant_id = ${req.tenantId}`
      return { archived: true }
    }
    await tx`DELETE FROM inv_items WHERE id = ${item.id} AND tenant_id = ${req.tenantId}`
    return { deleted: true }
  }))

  // Two items that are the same thing made one: :id is kept (mergeItems()). dry_run does all of it and
  // takes it back, so what it says is what would happen; the real one sends the preview's stamp and is
  // refused (409 changed_meanwhile) when it would now do something else. Both need Recipes too.
  app.post('/items/:id/merge', { preHandler: [canManage, canChangeRecipes] }, async req => {
    const b = z.object({ from_item_id: uuid, dry_run: z.boolean().optional(), stamp: z.string().max(100).optional() }).parse(req.body || {})
    if (!b.dry_run && !b.stamp) throw httpError(400, 'Look at what the merge would do first')
    const sees_stock = permissionAtLeast(await permissionLevel(req, 'stock'), 'view')
    let out
    try {
      await withTenant(req.tenantId, async tx => {
        const { hooks, ...r } = await mergeItems(tx, req, { keepId: uuid.parse(req.params.id), fromId: b.from_item_id, sees_stock })
        out = r
        if (b.dry_run) throw new DryRun()
        if (r.problems.length) throw httpError(409, r.problems[0], { code: 'merge_refused', problems: r.problems })
        if (r.stamp !== b.stamp) throw httpError(409, 'Something about these items changed since you looked. Look at what the merge does again.', { code: 'changed_meanwhile' })
        await hooks()
      })
    } catch (err) {
      if (!(err instanceof DryRun)) throw err
    }
    return { ...out, dry_run: !!b.dry_run }
  })

  // What can be ordered instead of an item, whole and in the order it is offered (the order form swaps to
  // it in one tap). Counted the same way, so an amount of one is the same amount of the other.
  app.put('/items/:id/substitutes', { preHandler: canManage }, async req => {
    const { item_ids } = z.object({ item_ids: z.array(uuid).max(10) }).parse(req.body || {})
    const ids = [...new Set(item_ids)]
    return withTenant(req.tenantId, async tx => {
      const item = await ownLiveItem(tx, req.tenantId, req.params.id)
      const others = await tx`SELECT id, name, base_unit, merged_into, prep_recipe_id FROM inv_items WHERE id = ANY(${ids}::uuid[]) AND tenant_id = ${req.tenantId}`
      if (others.length !== ids.length) throw httpError(404, 'Item not found')
      for (const o of others) {
        if (o.id === item.id) throw httpError(422, `${item.name} can't stand in for itself`)
        if (o.merged_into) throw mergedError(o)
        if (o.prep_recipe_id) throw httpError(422, o.name + ' is a prep batch you make, so it can\'t be ordered instead', { code: 'prep_batch' })
        if (o.base_unit !== item.base_unit) throw httpError(422, `${o.name} is kept in ${o.base_unit} and ${item.name} in ${item.base_unit}, so an order can't be moved from one to the other`, { code: 'substitute_unit' })
      }
      await tx`DELETE FROM inv_substitutes WHERE item_id = ${item.id} AND tenant_id = ${req.tenantId}`
      if (ids.length) await tx`INSERT INTO inv_substitutes ${tx(ids.map((id, i) => ({ tenant_id: req.tenantId, item_id: item.id, substitute_item_id: id, sort_order: i, created_by: req.user?.email ?? null })))}`
      return { item_id: item.id, substitutes: await substitutesOf(tx, req.tenantId, item.id) }
    })
  })

  // Several items at once: a category, storage, or switched off / on.
  // dry_run says what would change: how many, the items switched off that
  // open orders have (their lines then ask to be taken off) and, switching
  // on, codes other live prices have (then refused, 409 duplicate_code).
  app.post('/items/bulk', { preHandler: canManage }, async req => {
    const b = z.object({
      ids:         z.array(uuid).min(1).max(1000),
      category_id: uuid.nullable().optional(),
      is_active:   z.boolean().optional(),
      storage:     z.enum(['ambient', 'chilled', 'frozen']).optional(),
      dry_run:     z.boolean().optional(),
    }).parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      if (b.category_id !== undefined) await checkCategory(tx, req.tenantId, b.category_id)
      const fields = Object.fromEntries(Object.entries({ category_id: b.category_id, is_active: b.is_active, storage: b.storage })
        .filter(([, v]) => v !== undefined))
      const items = await tx`
        SELECT id, name, category_id, is_active, storage, merged_into FROM inv_items
         WHERE id = ANY(${[...new Set(b.ids)]}::uuid[]) AND tenant_id = ${req.tenantId} AND prep_recipe_id IS NULL
         ORDER BY lower(name)
         FOR UPDATE
      `
      const changing = items.filter(i => Object.entries(fields).some(([k, v]) => i[k] !== v))
      const out = { updated: changing.length, unchanged: items.length - changing.length, dry_run: !!b.dry_run }
      if (b.is_active === false) {
        out.on_open_orders = await openOrderItems(tx, req.tenantId, changing.filter(i => i.is_active).map(i => i.id))
      }
      if (b.is_active === true) {
        const merged = changing.find(i => i.merged_into)
        if (merged) throw mergedError(merged)
        out.code_conflicts = await itemCodeConflicts(tx, req.tenantId, changing.filter(i => !i.is_active).map(i => i.id))
        if (out.code_conflicts.length && !b.dry_run) throw itemCodesError(out.code_conflicts)
      }
      if (b.dry_run || !changing.length) return out
      await tx`
        UPDATE inv_items SET ${tx(fields)}, updated_at = now()
         WHERE id = ANY(${changing.map(i => i.id)}::uuid[]) AND tenant_id = ${req.tenantId}
      `
      return out
    })
  })

  // ── Quotes ──
  // ── An item's own units (migration 298) ──
  app.post('/items/:id/units', { preHandler: canManage }, async req => {
    const b = UnitBody.parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      const item = await ownLiveItem(tx, req.tenantId, req.params.id)
      const units = (await loadUnits(tx, req.tenantId, [item.id])).get(item.id) || []
      const problem = unitNameProblem(b.name, { ...item, units })
      if (problem) throw httpError(422, problem, { code: 'unit_name' })
      await tx`
        INSERT INTO inv_item_units (tenant_id, item_id, name, base_qty)
        VALUES (${req.tenantId}, ${item.id}, ${b.name}, ${b.base_qty})`
      await touchItem(tx, req.tenantId, item.id)
      // A size for a unit a recipe line gave it in: what goes in is known now (calories, phase 8b; usage from sales).
      await allergensChanged(tx, req, { kind: 'item', itemIds: [item.id] })
      await markUsageDirty(tx, req.tenantId)
      return (await loadItems(tx, req.tenantId, [item.id]))[0]
    })
  })

  app.patch('/units/:unitId', { preHandler: canManage }, async req => {
    const b = UnitBody.partial().parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      const unit = await ownUnit(tx, req.tenantId, req.params.unitId)
      const item = await ownItem(tx, req.tenantId, unit.item_id)
      if (b.name !== undefined && b.name.toLowerCase() !== unit.name.toLowerCase()) {
        const units = (await loadUnits(tx, req.tenantId, [item.id])).get(item.id) || []
        const problem = unitNameProblem(b.name, { ...item, units }, { except: unit.id })
        if (problem) throw httpError(422, problem, { code: 'unit_name' })
      }
      await tx`
        UPDATE inv_item_units SET name = ${b.name ?? unit.name}, base_qty = ${b.base_qty ?? unit.base_qty}, updated_at = now()
         WHERE id = ${unit.id} AND tenant_id = ${req.tenantId}`
      // A new name follows into the recipe lines that give the item in it, and its usual units.
      if (b.name !== undefined && b.name !== unit.name) {
        await tx`
          UPDATE recipe_lines SET unit = ${b.name}
           WHERE tenant_id = ${req.tenantId} AND item_id = ${item.id} AND lower(btrim(unit)) = lower(btrim(${unit.name}))`
        await tx`
          UPDATE inv_items SET
                 recipe_unit = CASE WHEN lower(recipe_unit) = lower(${unit.name}) THEN ${b.name} ELSE recipe_unit END,
                 count_unit  = CASE WHEN lower(count_unit)  = lower(${unit.name}) THEN ${b.name} ELSE count_unit END
           WHERE id = ${item.id} AND tenant_id = ${req.tenantId}`
      }
      await touchItem(tx, req.tenantId, item.id)
      if (b.base_qty !== undefined && Number(b.base_qty) !== Number(unit.base_qty)) {
        await allergensChanged(tx, req, { kind: 'item', itemIds: [item.id] })
        await markUsageDirty(tx, req.tenantId)
      }
      return (await loadItems(tx, req.tenantId, [item.id]))[0]
    })
  })

  app.delete('/units/:unitId', { preHandler: canManage }, async req => withTenant(req.tenantId, async tx => {
    const unit = await ownUnit(tx, req.tenantId, req.params.unitId)
    const used = await recipesUsingUnit(tx, req.tenantId, unit.item_id, unit.name)
    if (used.length) {
      throw httpError(409, `${used.slice(0, 5).join(', ')}${used.length > 5 ? ' and ' + (used.length - 5) + ' more' : ''} ${used.length === 1 ? 'uses' : 'use'} ${unit.name}: change ${used.length === 1 ? 'that recipe' : 'those recipes'} first`,
        { code: 'unit_in_use', recipes: used })
    }
    await tx`DELETE FROM inv_item_units WHERE id = ${unit.id} AND tenant_id = ${req.tenantId}`
    await tx`
      UPDATE inv_items SET
             recipe_unit = CASE WHEN lower(recipe_unit) = lower(${unit.name}) THEN NULL ELSE recipe_unit END,
             count_unit  = CASE WHEN lower(count_unit)  = lower(${unit.name}) THEN NULL ELSE count_unit END
       WHERE id = ${unit.item_id} AND tenant_id = ${req.tenantId}`
    await touchItem(tx, req.tenantId, unit.item_id)
    return (await loadItems(tx, req.tenantId, [unit.item_id]))[0]
  }))

  app.post('/items/:id/quotes', { preHandler: canManage }, async req => {
    const b = QuoteBody.parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      const item = await ownLiveItem(tx, req.tenantId, req.params.id)
      await checkSupplier(tx, req.tenantId, b.supplier_id)
      const v = quoteValues(b, item.base_unit)
      // A code another live price of the supplier has is refused.
      if (v.is_active && item.is_active && v.supplier_code) {
        const taken = await codeTaken(tx, req.tenantId, b.supplier_id, v.supplier_code)
        if (taken) throw codeTakenError(taken)
      }
      const [q] = await tx`
        INSERT INTO inv_quotes ${tx({ ...v, tenant_id: req.tenantId, item_id: item.id, supplier_id: b.supplier_id })}
        RETURNING id
      `
      await recordPrice(tx, req.tenantId, q.id, null, v.price, req.user?.email ?? null, 'manual', v.pack_base_qty)
      // A new price can be the one a venue costs by (the cheapest, the usual): price creep.
      await priceChanged(tx, req, { quoteIds: [q.id], source: 'manual' })
      // And the product a venue uses: the allergen checks of the dishes using the item (phase 8b).
      await allergensChanged(tx, req, { kind: 'quote', quoteIds: [q.id] })
      return (await loadItems(tx, req.tenantId, [item.id]))[0]
    })
  })

  app.patch('/quotes/:id', { preHandler: canManage }, async req => {
    const b = QuoteBody.partial().parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      const q = await ownQuote(tx, req.tenantId, req.params.id)
      if (b.supplier_id) await checkSupplier(tx, req.tenantId, b.supplier_id)
      const merged = {
        supplier_code: q.supplier_code, barcode: q.barcode, product_name: q.product_name, pack_name: q.pack_name, pack_count: Number(q.pack_count),
        pack_qty: Number(q.pack_qty), pack_unit: q.pack_unit, price: q.price, vat_rate: Number(q.vat_rate),
        min_qty: q.min_qty == null ? null : Number(q.min_qty),
        order_multiple: q.order_multiple == null ? null : Number(q.order_multiple),
        is_active: q.is_active, notes: q.notes,
        ...Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined)),
      }
      const v = quoteValues(merged, q.base_unit)
      // A new code, another supplier or switching it on: the code mustn't be
      // another live price's (a price that already shares one can still be
      // changed otherwise).
      const supplierId = b.supplier_id || q.supplier_id
      const norm = c => String(c ?? '').trim().toLowerCase()
      const codeMoves = norm(v.supplier_code) !== norm(q.supplier_code) || supplierId !== q.supplier_id || (v.is_active && !q.is_active)
      if (codeMoves && v.is_active && q.item_active && v.supplier_code) {
        const taken = await codeTaken(tx, req.tenantId, supplierId, v.supplier_code, { except: q.id })
        if (taken) throw codeTakenError(taken)
      }
      // A price switched off or on changes which price each venue orders on: read what it is now first (inventory wave 5).
      const activeMoved = v.is_active !== q.is_active
      const snap = activeMoved ? await creepBefore(tx, req.tenantId, { source: 'price_off', itemIds: [q.item_id] }) : null
      await tx`
        UPDATE inv_quotes SET ${tx({ ...v, ...(b.supplier_id ? { supplier_id: b.supplier_id } : {}) })}, updated_at = now()
         WHERE id = ${q.id} AND tenant_id = ${req.tenantId}
      `
      // A new pack size: open orders on this price keep the amount they asked for.
      await keepOpenAmounts(tx, req.tenantId, q.id, { pack_base_qty: Number(q.pack_base_qty) }, v)
      // A new price or pack size is a row of price history (migration 315: with the pack), then price creep.
      const priceMoved = Math.abs(v.price - q.price) > 1e-9
      const packMoved = Math.abs(Number(v.pack_base_qty) - Number(q.pack_base_qty)) > 1e-6
      if (priceMoved || packMoved) await recordPrice(tx, req.tenantId, q.id, null, v.price, req.user?.email ?? null, 'manual', v.pack_base_qty)
      if (snap) await priceChanged(tx, req, { before: snap, itemIds: [q.item_id], source: 'price_off' })
      else if (priceMoved || packMoved) await priceChanged(tx, req, { quoteIds: [q.id], source: 'manual' })
      // Which product a venue uses (the cheapest, switched off or on, another supplier) or what it is called (phase 8b).
      const productMoved = priceMoved || packMoved || v.is_active !== q.is_active || supplierId !== q.supplier_id
        || norm(v.product_name) !== norm(q.product_name) || codeMoves
      if (productMoved) await allergensChanged(tx, req, { kind: 'quote', quoteIds: [q.id] })
      return (await loadItems(tx, req.tenantId, [q.item_id]))[0]
    })
  })

  // A price an open order has a quantity on is switched off instead (the
  // order then says so and asks for another price, rather than quietly
  // moving to one).
  app.delete('/quotes/:id', { preHandler: canManage }, async req => withTenant(req.tenantId, async tx => {
    const q = await ownQuote(tx, req.tenantId, req.params.id)
    const venues = await openOrderVenues(tx, req.tenantId, [q.id])
    if (venues.length) {
      throw httpError(409, `This price is on an open order at ${venues.join(', ')}. Switch it off instead: the order then asks for another price.`,
        { code: 'on_open_order' })
    }
    const snap = await creepBefore(tx, req.tenantId, { source: 'price_off', itemIds: [q.item_id] })
    await tx`DELETE FROM inv_quotes WHERE id = ${q.id} AND tenant_id = ${req.tenantId}`
    // Another price a venue orders on (or none): price creep (inventory wave 5).
    await priceChanged(tx, req, { before: snap, itemIds: [q.item_id], source: 'price_off' })
    // Another product (or none) for the item now: the allergen checks of the dishes using it (phase 8b).
    await allergensChanged(tx, req, { kind: 'quote', itemIds: [q.item_id] })
    return (await loadItems(tx, req.tenantId, [q.item_id]))[0]
  }))

  // Each listed venue's own price for the quote; null removes it (the venue
  // then pays the company price).
  app.put('/quotes/:id/venue-prices', { preHandler: canManage }, async req => {
    const { prices } = VenuePricesBody.parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      const q = await ownQuote(tx, req.tenantId, req.params.id)
      await checkVenues(tx, req.tenantId, prices.map(p => p.venue_id))
      const current = await tx`
        SELECT venue_id, price::float8 AS price FROM inv_quote_venue_prices WHERE quote_id = ${q.id} AND tenant_id = ${req.tenantId}
      `
      const was = new Map(current.map(r => [r.venue_id, r.price]))
      const by = req.user?.email ?? null
      const moved = []
      for (const p of prices) {
        const before = was.get(p.venue_id)
        if (p.price == null) {
          if (before == null) continue
          await tx`DELETE FROM inv_quote_venue_prices WHERE quote_id = ${q.id} AND venue_id = ${p.venue_id} AND tenant_id = ${req.tenantId}`
          await recordPrice(tx, req.tenantId, q.id, p.venue_id, null, by, 'manual', Number(q.pack_base_qty))
          moved.push(p.venue_id)
        } else if (before == null || Math.abs(before - p.price) > 1e-9) {
          await tx`
            INSERT INTO inv_quote_venue_prices (quote_id, venue_id, tenant_id, price)
            VALUES (${q.id}, ${p.venue_id}, ${req.tenantId}, ${p.price})
            ON CONFLICT (quote_id, venue_id) DO UPDATE SET price = EXCLUDED.price
          `
          await recordPrice(tx, req.tenantId, q.id, p.venue_id, p.price, by, 'manual', Number(q.pack_base_qty))
          moved.push(p.venue_id)
        }
      }
      // Price creep at the venues whose own price changed, and the cheapest product there (phase 8b).
      if (moved.length) {
        await priceChanged(tx, req, { quoteIds: [q.id], venueIds: moved, source: 'manual' })
        await allergensChanged(tx, req, { kind: 'quote', quoteIds: [q.id], venueIds: moved })
      }
      return (await loadItems(tx, req.tenantId, [q.item_id]))[0]
    })
  })

  // The product's allergens, whole (inventory phase 8a, migration 316): what it
  // contains and may contain, by the 14 allergens' keys, and where that came
  // from; checked now, by whoever saves. known false makes them unknown again
  // (a gap in the allergen check). No dish changes here: the check on the
  // Recipes page shows what differs, and a person decides.
  app.put('/quotes/:id/allergens', { preHandler: canManage }, async req => {
    const b = QuoteAllergensBody.parse(req.body || {})
    const contains = b.known ? [...new Set(b.contains)] : []
    const may = b.known ? [...new Set(b.may_contain)] : []
    const problem = allergenListProblem({ contains, may_contain: may })
    if (problem) throw httpError(422, problem)
    const words = b.ingredients_text === undefined ? undefined : labelWords(b.ingredients_text) || null
    const wrong = labelTextProblem(words)
    if (wrong) throw httpError(422, wrong, { code: 'label_words' })
    const item = await withTenant(req.tenantId, async tx => {
      const q = await ownQuote(tx, req.tenantId, req.params.id)
      await tx`
        UPDATE inv_quotes SET
               allergens_contains = ${contains}::text[], allergens_may_contain = ${may}::text[],
               allergens_checked_at = ${b.known ? tx`now()` : null}, allergens_checked_by = ${b.known ? req.user?.email ?? null : null},
               allergens_source = ${b.known ? b.source || null : null}
               ${words === undefined ? tx`` : tx`, ingredients_text = ${words}`}, updated_at = now()
         WHERE id = ${q.id} AND tenant_id = ${req.tenantId}`
      // The dishes using it are checked again: a check whose differences change goes on Today (phase 8b).
      const [sup] = await tx`SELECT name FROM suppliers WHERE id = ${q.supplier_id} AND tenant_id = ${req.tenantId}`
      await allergensChanged(tx, req, { kind: 'quote_allergens', quoteIds: [q.id], supplier: sup?.name ?? null })
      return (await loadItems(tx, req.tenantId, [q.item_id]))[0]
    })
    return item
  })

  app.get('/quotes/:id/history', { preHandler: canView }, async req => withTenant(req.tenantId, async tx => {
    const q = await ownQuote(tx, req.tenantId, req.params.id)
    return tx`
      SELECT h.id, h.venue_id, v.name AS venue_name, h.price::float8 AS price, h.pack_base_qty::float8 AS pack_base_qty,
             h.changed_at, h.changed_by, h.source
        FROM inv_price_history h
        LEFT JOIN venues v ON v.id = h.venue_id AND v.tenant_id = ${req.tenantId}
       WHERE h.quote_id = ${q.id} AND h.tenant_id = ${req.tenantId}
       ORDER BY h.changed_at DESC
       LIMIT 200
    `
  }))

  // Which quote an item is ordered on: venue_id null = company default.
  // quote_id null clears the choice (back to the default, then cheapest).
  app.put('/items/:id/preferred', { preHandler: canManage }, async req => {
    const b = PreferredBody.parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      const item = await ownLiveItem(tx, req.tenantId, req.params.id)
      if (b.venue_id) await checkVenues(tx, req.tenantId, [b.venue_id])
      if (b.quote_id) {
        const [q] = await tx`SELECT id FROM inv_quotes WHERE id = ${b.quote_id} AND item_id = ${item.id} AND tenant_id = ${req.tenantId}`
        if (!q) throw httpError(404, 'This price isn\'t here any more')
      }
      const snap = await creepBefore(tx, req.tenantId, { source: 'usual_supplier', itemIds: [item.id] })
      await tx`
        DELETE FROM inv_preferred
         WHERE item_id = ${item.id} AND tenant_id = ${req.tenantId}
           AND venue_id IS NOT DISTINCT FROM ${b.venue_id}
      `
      if (b.quote_id) {
        await tx`
          INSERT INTO inv_preferred (tenant_id, item_id, venue_id, quote_id)
          VALUES (${req.tenantId}, ${item.id}, ${b.venue_id}, ${b.quote_id})
        `
      }
      // The usual supplier switched: the price each venue orders on, so price creep (inventory wave 5, against
      // the snapshot read before it), and the product the venue's dishes use (phase 8b).
      await priceChanged(tx, req, { before: snap, itemIds: [item.id], venueIds: b.venue_id ? [b.venue_id] : null, source: 'usual_supplier' })
      await allergensChanged(tx, req, { kind: 'preferred', itemIds: [item.id], venueIds: b.venue_id ? [b.venue_id] : [] })
      return (await loadItems(tx, req.tenantId, [item.id]))[0]
    })
  })

  // ── Catalogue check ──
  app.get('/check', { preHandler: canView }, async req => withTenant(req.tenantId, tx => catalogueCheck(tx, req.tenantId)))

  // ── Prices by product code ──
  // A supplier's live prices, as a CSV to edit and send back (one with no code is found by its product, item and pack).
  app.get('/price-update/template', { preHandler: canView }, async (req, reply) => {
    const { supplier_id } = z.object({ supplier_id: uuid }).parse(req.query || {})
    const csv = await withTenant(req.tenantId, async tx => {
      await checkSupplier(tx, req.tenantId, supplier_id)
      const rows = await tx`
        SELECT q.supplier_code, q.price::float8 AS price, i.name, q.product_name, q.pack_name,
               q.pack_count::float8 AS pack_count, q.pack_qty::float8 AS pack_qty, q.pack_unit
          FROM inv_quotes q JOIN inv_items i ON i.id = q.item_id AND i.tenant_id = ${req.tenantId} AND i.is_active
         WHERE q.tenant_id = ${req.tenantId} AND q.supplier_id = ${supplier_id} AND q.is_active
         ORDER BY lower(i.name), lower(q.supplier_code), q.pack_base_qty, q.id
      `
      return [['Code', 'Price', 'Item', 'Product', 'Pack'],
        ...rows.map(r => [r.supplier_code || '', priceText(r.price), r.name, r.product_name || '', packLabel(r)])]
        .map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
    })
    reply.header('Content-Type', 'text/csv; charset=utf-8')
    reply.header('Content-Disposition', 'attachment; filename="prices.csv"')
    return csv
  })

  // dry_run says what would change and touches nothing.
  app.post('/price-update', { preHandler: canManage, bodyLimit: 6 * 1024 * 1024 }, async req => {
    const b = PriceUpdateBody.parse(req.body || {})
    const given = [b.file, b.text, b.rows].filter(v => v != null).length
    if (given !== 1) throw httpError(400, 'Send a file, pasted lines or rows')
    let rows, collection = false
    if (b.file != null) ({ rows, collection } = priceRowsFromFile(b.file))
    else if (b.text != null) rows = priceRowsFromText(b.text)
    else rows = b.rows.map((r, i) => ({ row: i + 1, code: r.code ?? '', price: r.price, product: r.product, pack: r.pack, ...(r.barcode ? { barcode: r.barcode } : {}) }))
    if (!rows.length) throw httpError(422, 'No prices found')
    if (rows.length > 5000) throw httpError(422, 'Update up to 5000 prices at a time')
    return withTenant(req.tenantId, async tx => {
      const [supplier] = await tx`SELECT id, name FROM suppliers WHERE id = ${b.supplier_id} AND tenant_id = ${req.tenantId}`
      if (!supplier) throw httpError(404, 'Supplier not found')
      const out = await runPriceUpdate(tx, req.tenantId, supplier, rows, req.user?.email ?? null, { apply: !b.dry_run })
      // A supplier's price list: price creep over what changed.
      if (!b.dry_run && out.changes.length) {
        await priceChanged(tx, req, { quoteIds: out.changes.map(c => c.quote_id), source: 'price_update' })
        await allergensChanged(tx, req, { kind: 'quote', quoteIds: out.changes.map(c => c.quote_id) })
      }
      return { ...out, collection_ignored: collection, dry_run: !!b.dry_run }
    })
  })

  // ── Import ──
  app.get('/import-template', { preHandler: canView }, async (req, reply) => {
    reply.header('Content-Type', 'text/csv; charset=utf-8')
    reply.header('Content-Disposition', 'attachment; filename="inventory-import.csv"')
    return IMPORT_TEMPLATE + '\n'
  })

  // A CSV or Excel file (base64). dry_run reports what would change and
  // rolls everything back.
  app.post('/import', { preHandler: canManage, bodyLimit: 6 * 1024 * 1024 }, async req => {
    const b = ImportBody.parse(req.body || {})
    const rows = parseSheet(b.file)
    if (rows.length > 5000) throw httpError(422, 'Import up to 5000 rows at a time')
    let result
    try {
      await withTenant(req.tenantId, async tx => {
        const changed = []
        const energyChanged = []
        const yieldChanged = []
        result = await runImport(tx, req.tenantId, rows, req.user?.email ?? null, changed, energyChanged, yieldChanged)
        if (b.dry_run) throw new DryRun()
        // Energy set by the import: the calorie checks of the dishes using those items.
        if (energyChanged.length) await allergensChanged(tx, req, { kind: 'item', itemIds: energyChanged })
        // A yield set by the import: what sales took off stock is worked out again (inventory.usage-marks-more).
        if (yieldChanged.length) await markUsageDirty(tx, req.tenantId)
        // The prices and packs the import set: price creep (never for a dry run, which is rolled back).
        if (changed.length) {
          await priceChanged(tx, req, { quoteIds: changed, source: 'import' })
          await allergensChanged(tx, req, { kind: 'quote', quoteIds: changed })
        }
      })
    } catch (err) {
      if (!(err instanceof DryRun)) throw err
    }
    return { ...result, dry_run: !!b.dry_run }
  })
}
