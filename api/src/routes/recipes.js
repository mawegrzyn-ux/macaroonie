// src/routes/recipes.js
//
// Recipes and prep recipes (inventory phase 1, migration 300; docs/INVENTORY.md
// 5.3), mounted at /api/recipes. What a recipe costs is worked out on every
// read by shared/costing.js from the rows loadCosting() reads
// (services/costingSvc.js); nothing stores a cost.
//
//   GET    /                 ?venue_id &basis &kind &q &active   the list, each
//                            with its coverage (fully, partly, not costed) and,
//                            for costing View, its cost at the venue (null venue
//                            = the group's own prices)
//   GET    /pickers          inventory items (names and units, no prices), prep
//                            recipes (the editor's line pickers) and dish recipes
//                            (linking dishes and options, phase 2)
//   GET    /coverage         ?venue_id &days (30)   coverage by sales (phase 3):
//                            the share of what was sold in the last days that
//                            can be costed (salesCoverage() in
//                            shared/costing.js, the sales from
//                            services/recipeCoverageSvc.js), by channel and
//                            venue, and the dishes not costed by sales value
//                            with how to fix each; pounds only with till
//                            reports view, as the report subject Recipe
//                            coverage gives them (sales are till figures; the
//                            percent and the order for every Recipes view)
//   GET    /:recipeId        ?venue_id &basis   one recipe: its lines, gaps,
//                            where it is used, its variations; for costing View
//                            its cost on each basis and the step by step
//                            explanation (supplier prices named only for people
//                            who see purchasing prices)
//   POST   /preview          ?venue_id &basis  { ...recipe, id? } what a recipe
//                            being edited would cost, before it is saved (the
//                            editor's live cost): nothing is written; a recipe
//                            inside itself comes back as `nesting`, not refused
//   POST   /                 a new recipe with its lines
//   GET    /:recipeId/history ?venue_id   the kept versions (migration 379),
//                           newest first, at most 50: what changed in each and,
//                           with Costing View, its cost then (that moment's
//                           recipes and prices) and at today's prices
//   PUT    /:recipeId        the whole recipe: every field and its lines (all
//                            replaced), as the page holds it (rule 13)
//   POST   /:recipeId/copy   { name?, variant? } a copy with its lines, a draft;
//                            variant: a variation of the original's group
//   POST   /drafts           { source: reader | pepper, recipes: [...] } drafts
//                            Pepper wrote (read in, or made in the chat; phase
//                            3): each a draft with its source, its lines an
//                            item, a prep recipe, or a prep recipe of the same
//                            request (new_key); lines not matched are kept in
//                            its notes. Made in one go, prep recipes first.
//   PATCH  /:recipeId/active { is_active } switch off or on
//   DELETE /:recipeId        refused (409 in_use) while another recipe uses it
//
// Reading needs Recipes View, changing Recipes Manage; costs need Costing View
// (a cost tells what suppliers charge). Every id in a body is checked to be
// this group's (rule 4): items, prep recipes, the recipe a variation varies.
// A recipe inside itself, or nested deeper than five levels, is refused (422
// recipe_cycle / recipe_depth, nestingProblem() in shared/costing.js). A
// recipe menu dishes or "is a recipe" options use stays a dish recipe (422
// linked); one inside another recipe or added by an option stays prep (422
// in_use).

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { marksUsageOnChange } from '../services/stockUsageSvc.js'
import { allergensChanged } from '../services/allergenCheckSvc.js'
import { priceChanged, creepBefore, firesCostAlerts } from '../services/priceCreepSvc.js'
import { recipeKeptProblem, followRecipe } from '../services/stockBatchSvc.js'
import { permissionAtLeast } from '../config/modules.js'
import { requireAuth, requirePermission, permissionLevels } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { loadVenue } from '../services/purchasingSvc.js'
import { loadRecipes, loadCosting, loadCostItems, recipeView } from '../services/costingSvc.js'
import { salesCoverageFor } from '../services/recipeCoverageSvc.js'
import { recipeHistory } from '../services/recipeHistorySvc.js'
import { LEFT_OUT_START, leftOutLines, notesWithout, matchLeftOut } from '../services/recipeReadAi.js'
import { leaveTrainingOut, leftOutWords } from '../services/training.js'
import { readerLists } from './recipeRead.js'
import { recipeCost, nestingProblem, needsCheck, BASIS_KEYS, YIELD_UNITS, unitChoices, recipeUnitChoices, missingSizes } from '../../../shared/costing.js'
import { PRICES_MODULE, seesPurchasingPrices, UNITS } from '../../../shared/procurement.js'
import { webLink } from '../../../shared/links.js'

const uuid = z.string().uuid()
const MAX_LINES = 200
// Blank becomes null.
const optText = max => z.string().trim().max(max).nullable().transform(v => v || null)
// A photo from the media library (/uploads/...) or a web address (rule 18).
const Photo = z.string().trim().max(1000).nullable().transform(v => v || null)
  .refine(v => v == null || /^\/uploads\/[^\s]+$/.test(v) || webLink(v) === v, 'Use a picture from the media library')

const LineBody = z.object({
  item_id:       uuid.nullable().optional(),
  sub_recipe_id: uuid.nullable().optional(),
  qty:           z.number().positive().max(10000000),
  unit:          z.string().trim().min(1).max(30),
  yield_pct:     z.number().min(1).max(100).nullable().optional(),
  note:          z.string().trim().max(500).nullable().optional(),
}).refine(l => !!l.item_id !== !!l.sub_recipe_id, 'Each line is an item or a prep recipe')

// Every field of a recipe: a save (PUT) sends them all, the ones the page
// doesn't edit too (rule 13); a new recipe (POST) may leave some out.
const FIELDS = {
  name:             z.string().trim().min(1).max(200),
  kind:             z.enum(['dish', 'prep']),
  category:         optText(100),
  code:             optText(60),
  status:           z.enum(['draft', 'live']),
  yield_qty:        z.number().positive().max(10000000).nullable(),
  yield_unit:       optText(30),
  portions:         z.number().positive().max(100000).nullable(),
  loss_pct:         z.number().min(0).max(99.99),
  method:           optText(20000),
  photo_url:        Photo,
  shelf_life_hours: z.number().int().min(1).max(8760).nullable(),
  variant_of:       uuid.nullable(),
  notes:            optText(2000),
  is_active:        z.boolean(),
  lines:            z.array(LineBody).max(MAX_LINES),
}
export const RecipeSave = z.object(FIELDS).strict()
export const DEFAULTS = {
  kind: 'dish', category: null, code: null, status: 'draft', yield_qty: null, yield_unit: null, portions: null, loss_pct: 0,
  method: null, photo_url: null, shelf_life_hours: null, variant_of: null, notes: null, is_active: true, lines: [],
}
// A new recipe's fields, every one but the name optional: the object the
// route validates with, and the plain form "New recipe" draws (forms/recipes.js).
export const RecipeNewBody = z.object({
  ...Object.fromEntries(Object.entries(FIELDS).map(([k, v]) => [k, k === 'name' ? v : v.optional()])),
}).strict()
export const RecipeNew = RecipeNewBody.transform(b => ({ ...DEFAULTS, ...Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined)) }))

// The editor's draft: the recipe's fields as far as the page has them.
const PreviewBody = z.object({ id: uuid.nullable().optional(), ...Object.fromEntries(Object.entries(FIELDS).map(([k, v]) => [k, v.optional()])) })
  .transform(b => ({ ...DEFAULTS, name: 'This recipe', ...Object.fromEntries(Object.entries(b).filter(([, v]) => v !== undefined)) }))

// Drafts Pepper wrote (phase 3): a line is an item, a prep recipe, or a prep
// recipe made in the same request (new_key: that recipe's key).
// inventory.recipe-notes-lines: one line of the notes' read-but-not-matched list, added as what it is.
const LeftOutAdd = z.object({
  words:         z.string().trim().min(1).max(300),
  item_id:       uuid.nullable().optional(),
  sub_recipe_id: uuid.nullable().optional(),
  qty:           z.number().positive().max(10000000),
  unit:          z.string().trim().min(1).max(30),
}).strict().refine(l => !!l.item_id !== !!l.sub_recipe_id, 'Pick an item or a prep recipe')

const DraftLine = z.object({
  item_id:       uuid.nullable().optional(),
  sub_recipe_id: uuid.nullable().optional(),
  new_key:       z.string().trim().min(1).max(20).nullable().optional(),
  qty:           z.number().positive().max(10000000),
  unit:          z.string().trim().min(1).max(30),
  yield_pct:     z.number().min(1).max(100).nullable().optional(),
  note:          z.string().trim().max(500).nullable().optional(),
}).refine(l => [l.item_id, l.sub_recipe_id, l.new_key].filter(Boolean).length === 1, 'Each line is an item or a prep recipe')
const DraftRecipe = z.object({
  key:        z.string().trim().min(1).max(20),
  name:       FIELDS.name,
  kind:       FIELDS.kind,
  category:   FIELDS.category.optional().default(null),
  code:       FIELDS.code.optional().default(null),
  yield_qty:  FIELDS.yield_qty.optional().default(null),
  yield_unit: FIELDS.yield_unit.optional().default(null),
  portions:   FIELDS.portions.optional().default(null),
  loss_pct:   FIELDS.loss_pct.optional().default(0),
  method:     FIELDS.method.optional().default(null),
  notes:      z.string().trim().max(2000).nullable().optional().default(null),
  lines:      z.array(DraftLine).max(MAX_LINES).default([]),
  // What was read but not matched to anything: kept in the notes, in words.
  left_out:   z.array(z.string().trim().min(1).max(300)).max(MAX_LINES).default([]),
}).strict()
export const DraftsBody = z.object({
  source:  z.enum(['reader', 'pepper']),
  recipes: z.array(DraftRecipe).min(1).max(50),
}).strict()

const CopyBody = z.object({ name: z.string().trim().min(1).max(200).optional(), variant: z.boolean().optional() })
const ActiveBody = z.object({ is_active: z.boolean() })
const ListQuery = z.object({
  venue_id: uuid.optional(),
  basis:    z.enum(BASIS_KEYS).optional(),
  kind:     z.enum(['dish', 'prep']).optional(),
  q:        z.string().trim().max(100).optional(),
  active:   z.enum(['on', 'off', 'all']).optional(),
})
const OneQuery = z.object({ venue_id: uuid.optional(), basis: z.enum(BASIS_KEYS).optional() })
const CoverageQuery = z.object({ venue_id: uuid.optional(), days: z.coerce.number().int().min(1).max(365).optional() })

const canView = requirePermission('recipes', 'view')
const canManage = requirePermission('recipes', 'manage')

/** Who sees what: costs (Costing View), supplier prices in the explanation, changes. */
export async function access(req) {
  const lv = await permissionLevels(req, ['recipes', 'costing', PRICES_MODULE])
  return {
    manage: permissionAtLeast(lv.recipes, 'manage'),
    costs: permissionAtLeast(lv.costing, 'view'),
    prices: permissionAtLeast(lv.costing, 'view') && seesPurchasingPrices(lv[PRICES_MODULE]),
  }
}

const who = req => req.user?.email ?? req.user?.sub ?? null

/**
 * One recipe save at a time in a group: the nesting check reads every other
 * recipe's lines, so two saves at once (A into B, B into A) could each pass
 * against the other's old lines and write a loop. Held to the transaction's end.
 */
export const lockRecipes = (tx, tenantId) => tx`SELECT pg_advisory_xact_lock(hashtext(${'recipes:' + tenantId}))`

async function ownRecipe(tx, tenantId, id) {
  const [r] = await tx`SELECT id, name, kind, variant_of FROM recipes WHERE id = ${id} AND tenant_id = ${tenantId}`
  if (!r) throw httpError(404, 'Recipe not found')
  return r
}

/**
 * Checks a recipe before it is written: every line's item and prep recipe
 * is this group's (a dish recipe is never inside another), a prep recipe
 * says what it is made in, the variation names one of this group's recipes
 * that is no variation itself, and nothing nests into itself or too deep.
 */
export async function checkRecipe(tx, tenantId, id, b, all) {
  const itemIds = [...new Set(b.lines.map(l => l.item_id).filter(Boolean))]
  if (itemIds.length) {
    const found = await tx`SELECT id FROM inv_items WHERE tenant_id = ${tenantId} AND id = ANY(${itemIds}::uuid[])`
    if (found.length !== itemIds.length) throw httpError(404, 'Item not found')
    const [batch] = await tx`SELECT name FROM inv_items WHERE tenant_id = ${tenantId} AND id = ANY(${itemIds}::uuid[]) AND prep_recipe_id IS NOT NULL LIMIT 1`
    if (batch) throw httpError(422, batch.name + ' is a prep recipe you keep as stock: add the prep recipe itself, and what sells takes the batch', { code: 'prep_batch' })
  }
  const kept = id ? await recipeKeptProblem(tx, tenantId, id, b) : null
  if (kept) throw httpError(422, kept, { code: 'kept_as_stock' })
  for (const l of b.lines.filter(x => x.sub_recipe_id)) {
    const sub = all.get(l.sub_recipe_id)
    if (!sub) throw httpError(404, 'Recipe not found')
    if (sub.kind !== 'prep') throw httpError(422, sub.name + ' is a dish: only prep recipes go inside other recipes', { code: 'not_prep' })
  }
  if (b.kind === 'prep' && b.yield_unit && !YIELD_UNITS.includes(b.yield_unit.toLowerCase())) {
    throw httpError(422, 'A prep recipe is made in ' + YIELD_UNITS.join(', '), { code: 'yield_unit' })
  }
  if (b.kind === 'dish' && all && id && [...all.values()].some(r => r.id !== id && r.lines.some(l => l.sub_recipe_id === id))) {
    throw httpError(422, 'Other recipes use this one inside them: it stays a prep recipe', { code: 'in_use' })
  }
  // What is sold names a recipe by its kind (phase 2): menu dishes and "is a
  // recipe" options are portions of a dish recipe; an option adds a prep one.
  if (id && b.kind === 'dish') {
    const [added] = await tx`SELECT 1 FROM recipe_option_rules WHERE tenant_id = ${tenantId} AND sub_recipe_id = ${id} LIMIT 1`
    if (added) throw httpError(422, 'An option adds this recipe to dishes: it stays a prep recipe', { code: 'in_use' })
  }
  if (id && b.kind === 'prep') {
    const [linked] = await tx`
      SELECT (SELECT count(DISTINCT dish_id) FROM recipe_links WHERE tenant_id = ${tenantId} AND recipe_id = ${id})::int AS dishes,
             (SELECT count(*) FROM recipe_option_rules WHERE tenant_id = ${tenantId} AND recipe_id = ${id})::int AS rules`
    if (linked.dishes || linked.rules) {
      const what = [linked.dishes ? linked.dishes + (linked.dishes === 1 ? ' menu dish' : ' menu dishes') : null,
        linked.rules ? linked.rules + (linked.rules === 1 ? ' option' : ' options') : null].filter(Boolean).join(' and ')
      const one = linked.dishes + linked.rules === 1
      throw httpError(422, what + (one ? ' uses' : ' use') + ' this recipe as a dish: it stays a dish recipe (link ' + (one ? 'it' : 'them') + ' to another recipe first)',
        { code: 'linked', dishes: linked.dishes, rules: linked.rules })
    }
  }
  if (b.variant_of) {
    const head = all.get(b.variant_of)
    if (!head) throw httpError(404, 'Recipe not found')
    if (head.id === id) throw httpError(422, 'A recipe can\'t be a variation of itself', { code: 'variant_of' })
    if (head.variant_of) throw httpError(422, head.name + ' is itself a variation: pick the recipe it varies', { code: 'variant_of' })
    if (id && [...all.values()].some(r => r.variant_of === id)) {
      throw httpError(422, 'This recipe has variations of its own, so it can\'t be one', { code: 'variant_of' })
    }
  }
  const problem = nestingProblem(id, b.lines, all, b.name)
  if (problem) throw httpError(422, problem.message, { code: problem.code, path: problem.path })
}

/** A line as stored: one unit name per item as the item spells it, prep units lower case. */
function lineRows(tenantId, recipeId, lines, items) {
  return lines.map((l, i) => {
    let unit = l.unit.trim()
    const item = l.item_id ? items.get(l.item_id) : null
    if (item) unit = unitChoices(item).find(u => u.toLowerCase() === unit.toLowerCase()) || unit
    else if (UNITS[unit.toLowerCase()] || unit.toLowerCase() === 'portion') unit = unit.toLowerCase()
    return {
      tenant_id: tenantId, recipe_id: recipeId, sort_order: i, item_id: l.item_id || null, sub_recipe_id: l.sub_recipe_id || null,
      qty: l.qty, unit, yield_pct: l.yield_pct ?? null, note: l.note || null,
    }
  })
}

export async function writeLines(tx, tenantId, recipeId, lines) {
  await tx`DELETE FROM recipe_lines WHERE recipe_id = ${recipeId} AND tenant_id = ${tenantId}`
  if (!lines.length) return
  const items = await loadCostItems(tx, tenantId, [...new Set(lines.map(l => l.item_id).filter(Boolean))])
  await tx`INSERT INTO recipe_lines ${tx(lineRows(tenantId, recipeId, lines, items),
    'tenant_id', 'recipe_id', 'sort_order', 'item_id', 'sub_recipe_id', 'qty', 'unit', 'yield_pct', 'note')}`
}

export const recipeValues = b => ({
  name: b.name, kind: b.kind, category: b.category, code: b.code, status: b.status,
  // A dish has portions, a prep its yield and loss: the other's fields are kept empty.
  yield_qty: b.kind === 'prep' ? b.yield_qty : null,
  yield_unit: b.kind === 'prep' ? (b.yield_unit ? b.yield_unit.toLowerCase() : null) : null,
  portions: b.kind === 'dish' ? b.portions : null,
  loss_pct: b.kind === 'prep' ? b.loss_pct : 0,
  method: b.method, photo_url: b.photo_url, shelf_life_hours: b.shelf_life_hours, variant_of: b.variant_of,
  notes: b.notes, is_active: b.is_active,
})

/** A variation of a recipe taken from another group's pack is that group's too (docs/INVENTORY.md 5.7): it can't go in a pack of one's own. */
const markVariation = (tx, tenantId, id) => tx`
  UPDATE recipes r SET pack_from = h.pack_from FROM recipes h
   WHERE r.id = ${id} AND r.tenant_id = ${tenantId} AND h.id = r.variant_of AND h.tenant_id = r.tenant_id AND h.pack_from IS NOT NULL AND r.pack_from IS NULL`

/** The venue a cost is asked for (one of this group's), or null for the group's own prices. */
async function venueOf(tx, tenantId, venueId) {
  return venueId ? loadVenue(tx, tenantId, venueId) : null
}

/** One recipe as the page shows it, at a venue on a basis. */
async function oneView(tx, req, id, { venueId = null, basis = 'standard' } = {}, can = null) {
  const a = can || await access(req)
  const all = await loadRecipes(tx, req.tenantId)
  const recipe = all.get(id)
  if (!recipe) throw httpError(404, 'Recipe not found')
  const venue = await venueOf(tx, req.tenantId, venueId)
  const ctx = await loadCosting(tx, req.tenantId, venue?.id ?? null, { basis, recipes: all })
  const view = recipeView(recipe, ctx, { costs: a.costs, prices: a.prices, withExplain: true })
  // Where it is used, and its variations (the group it belongs to).
  const headId = recipe.variant_of || recipe.id
  view.used_in = [...all.values()].filter(r => r.lines.some(l => l.sub_recipe_id === id)).map(r => ({ id: r.id, name: r.name, kind: r.kind }))
  view.variant_of_name = recipe.variant_of ? all.get(recipe.variant_of)?.name ?? null : null
  view.variations = [...all.values()].filter(r => r.id !== id && (r.id === headId || r.variant_of === headId))
    .map(r => ({ id: r.id, name: r.name, is_head: r.id === headId, status: r.status, is_active: r.is_active }))
  // Each basis side by side (D1: the standard price, with last paid beside it).
  if (a.costs) {
    view.bases = {}
    for (const k of BASIS_KEYS) {
      const c = k === ctx.basis ? { per_unit: view.per_unit, coverage: view.coverage } : recipeCost(recipe, { ...ctx, basis: k, _memo: undefined })
      view.bases[k] = { per_unit: c.per_unit, coverage: c.coverage }
    }
  }
  // Taken from another group's pack (docs/INVENTORY.md 5.7): whose, which version, and what the last take wrote over.
  const [pack] = await tx`
    SELECT pack_name, from_name, version, taken_at, replaced FROM recipe_pack_taken WHERE tenant_id = ${req.tenantId} AND recipe_id = ${id}`
  view.pack = pack || null
  view.pack_from = recipe.pack_from
  view.venue = venue ? { id: venue.id, name: venue.name } : null
  view.can = { manage: a.manage, costs: a.costs, prices: a.prices }
  view.unit_choices = view.lines.map(l => (l.item ? unitChoices(l.item) : recipeUnitChoices(all.get(l.sub_recipe_id))))
  return view
}

const NOTES_MAX = 2000
/**
 * A draft's notes: its own, then the lines read but not matched, in words,
 * within the notes' 2,000 characters. Whole lines only: when they don't all
 * fit, the notes end by saying how many more there are, never cut silently.
 */
export function draftNotes(notes, leftOut = []) {
  const own = String(notes || '').trim()
  if (!leftOut.length) return own.slice(0, NOTES_MAX) || null
  // The words saying how many didn't fit take at most this much.
  const RESERVE = 80
  const start = (own ? own.slice(0, NOTES_MAX - 200) + '\n\n' : '') + LEFT_OUT_START
  let text = start
  let kept = 0
  for (const w of leftOut) {
    const next = text + (kept ? '; ' : '') + w
    if (next.length + RESERVE > NOTES_MAX) break
    text = next
    kept++
  }
  if (kept === leftOut.length) return text
  const n = leftOut.length - kept
  return text + (kept ? '; and ' + n + ' more' : n + (n === 1 ? ' line' : ' lines')) + ' that didn\'t fit here: add ' + (n === 1 ? 'it' : 'them') + ' from the recipe card.'
}

/**
 * Makes drafts Pepper wrote (POST /drafts, Pepper's read_recipes and
 * make_recipe): each a draft with its source, checked as any recipe save is
 * (ids the group's, prep only inside, nesting across every recipe, under the
 * group's recipe lock). A line may name a prep recipe of the same request by
 * its key: those are made first. Returns { made: [{ key, id, name, kind }] }.
 */
export async function makeDrafts(tx, tenantId, b, by = null) {
  await lockRecipes(tx, tenantId)
  const all = await loadRecipes(tx, tenantId)
  const byKey = new Map(b.recipes.map(r => [r.key, r]))
  if (byKey.size !== b.recipes.length) throw httpError(422, 'Two recipes have the same key', { code: 'key' })
  for (const r of b.recipes) {
    for (const l of r.lines.filter(x => x.new_key)) {
      const sub = byKey.get(l.new_key)
      if (!sub) throw httpError(422, r.name + ' names a recipe that isn\'t in the list', { code: 'new_key' })
      if (sub.kind !== 'prep') throw httpError(422, sub.name + ' is a dish: only prep recipes go inside other recipes', { code: 'not_prep' })
    }
  }
  // The ones others name first; a loop among them is refused.
  const order = []
  const state = new Map()
  const visit = (r, path) => {
    if (state.get(r.key) === 'done') return
    if (state.get(r.key) === 'on') throw httpError(422, r.name + ' can\'t go inside itself: ' + [...path, r.name].join(' > ') + '.', { code: 'recipe_cycle' })
    state.set(r.key, 'on')
    for (const l of r.lines.filter(x => x.new_key)) visit(byKey.get(l.new_key), [...path, r.name])
    state.set(r.key, 'done')
    order.push(r)
  }
  for (const r of b.recipes) visit(r, [])
  const ids = new Map()
  const made = []
  for (const r of order) {
    const lines = r.lines.map(l => ({
      item_id: l.item_id || null, sub_recipe_id: l.sub_recipe_id || (l.new_key ? ids.get(l.new_key) : null),
      qty: l.qty, unit: l.unit, yield_pct: l.yield_pct ?? null, note: l.note || null,
    }))
    const body = {
      ...DEFAULTS, name: r.name, kind: r.kind, category: r.category, code: r.code, status: 'draft',
      yield_qty: r.yield_qty, yield_unit: r.yield_unit, portions: r.kind === 'dish' ? (r.portions ?? 1) : null, loss_pct: r.loss_pct ?? 0,
      method: r.method, notes: draftNotes(r.notes, r.left_out), lines,
    }
    await checkRecipe(tx, tenantId, null, body, all)
    const [row] = await tx`
      INSERT INTO recipes ${tx({ ...recipeValues(body), source: b.source, tenant_id: tenantId, created_by: by })}
      RETURNING id`
    await writeLines(tx, tenantId, row.id, lines)
    // What the next ones are checked against (nesting, prep only inside).
    all.set(row.id, { ...recipeValues(body), id: row.id, variant_of: null, lines: lines.map((l, i) => ({ ...l, id: 'new-' + i, sort_order: i })) })
    ids.set(r.key, row.id)
    made.push({ key: r.key, id: row.id, name: r.name, kind: r.kind })
  }
  // In the order they were asked for.
  return { made: b.recipes.map(r => made.find(m => m.key === r.key)) }
}

export default async function recipeRoutes(app) {
  app.addHook('preHandler', requireAuth)
  // An allergen check this route opens again, and a price alert a recipe saved makes, tell the group's rules once answered.
  firesCostAlerts(app)
  // A recipe saved, copied, switched off or deleted: usage from sales works the open days out again (phase 5).
  marksUsageOnChange(app, { skip: ['/preview'] })

  app.get('/', { preHandler: canView }, async req => {
    const q = ListQuery.parse(req.query || {})
    const a = await access(req)
    return withTenant(req.tenantId, async tx => {
      const venue = await venueOf(tx, req.tenantId, q.venue_id)
      const all = await loadRecipes(tx, req.tenantId)
      const ctx = await loadCosting(tx, req.tenantId, venue?.id ?? null, { basis: q.basis, recipes: all, only: true })
      const words = (q.q || '').toLowerCase().split(/\s+/).filter(Boolean)
      const active = q.active || 'on'
      const usedIn = new Map()
      for (const r of all.values()) for (const l of r.lines) if (l.sub_recipe_id) usedIn.set(l.sub_recipe_id, (usedIn.get(l.sub_recipe_id) || 0) + 1)
      const rows = [...all.values()]
        .filter(r => !q.kind || r.kind === q.kind)
        .filter(r => active === 'all' || (active === 'on' ? r.is_active : !r.is_active))
        .filter(r => words.every(w => [r.name, r.category, r.code].some(x => (x || '').toLowerCase().includes(w))))
        .map(r => {
          const c = recipeCost(r, ctx)
          return {
            id: r.id, name: r.name, kind: r.kind, category: r.category, code: r.code, status: r.status,
            is_active: r.is_active, source: r.source ?? null, needs_check: needsCheck(r),
            variant_of: r.variant_of, variant_of_name: r.variant_of ? all.get(r.variant_of)?.name ?? null : null,
            yield_qty: r.yield_qty, yield_unit: r.yield_unit, portions: r.portions, photo_url: r.photo_url,
            line_count: r.lines.length, used_in: usedIn.get(r.id) || 0, updated_at: r.updated_at,
            unit: c.unit, coverage: c.coverage, gaps: c.gaps.length,
            ...(a.costs ? { cost: c.cost, per_unit: c.per_unit } : {}),
          }
        })
      const counts = { full: 0, partial: 0, none: 0 }
      for (const r of rows) counts[r.coverage]++
      return {
        recipes: rows, counts, switched_off: [...all.values()].filter(r => !r.is_active).length,
        venue: venue ? { id: venue.id, name: venue.name } : null,
        basis: ctx.basis, can: { manage: a.manage, costs: a.costs, prices: a.prices },
      }
    })
  })

  app.get('/pickers', { preHandler: canView }, async req => withTenant(req.tenantId, async tx => {
    const items = await loadCostItems(tx, req.tenantId)
    const recipes = await tx`
      SELECT id, name, kind, yield_unit, is_active, variant_of, category, status, code FROM recipes
       WHERE tenant_id = ${req.tenantId} ORDER BY lower(name)`
    return {
      items: [...items.values()].map(i => ({ ...i, unit_choices: unitChoices(i) })),
      // Prep recipes go inside others; a variation varies a recipe that is no variation itself.
      recipes: recipes.filter(r => r.kind === 'prep').map(r => ({
        id: r.id, name: r.name, yield_unit: r.yield_unit, is_active: r.is_active,
        unit_choices: recipeUnitChoices({ kind: 'prep', yield_unit: r.yield_unit }),
      })),
      heads: recipes.filter(r => !r.variant_of).map(r => ({ id: r.id, name: r.name, kind: r.kind })),
      // Dish recipes, for linking menu dishes and options to (phase 2): a variation names the recipe it varies.
      dishes: recipes.filter(r => r.kind === 'dish').map(r => ({
        id: r.id, name: r.name, variant_of: r.variant_of, status: r.status, is_active: r.is_active, category: r.category, code: r.code,
      })),
      categories: [...new Set(recipes.map(r => r.category).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
      yield_units: YIELD_UNITS,
      // inventory.recipe-from-menu-editor: the recipe editor's Link a dish links for one venue too.
      venues: await tx`SELECT id, name FROM venues WHERE tenant_id = ${req.tenantId} AND is_active ORDER BY created_at`,
    }
  }))

  app.post('/preview', { preHandler: canView }, async req => {
    const b = PreviewBody.parse(req.body || {})
    const q = OneQuery.parse(req.query || {})
    const a = await access(req)
    return withTenant(req.tenantId, async tx => {
      const all = await loadRecipes(tx, req.tenantId)
      if (b.id && !all.has(b.id)) throw httpError(404, 'Recipe not found')
      const itemIds = [...new Set(b.lines.map(l => l.item_id).filter(Boolean))]
      const found = itemIds.length ? await tx`SELECT id FROM inv_items WHERE tenant_id = ${req.tenantId} AND id = ANY(${itemIds}::uuid[])` : []
      if (found.length !== itemIds.length) throw httpError(404, 'Item not found')
      if (b.lines.some(l => l.sub_recipe_id && !all.has(l.sub_recipe_id))) throw httpError(404, 'Recipe not found')
      const nesting = nestingProblem(b.id || null, b.lines, all, b.name)
      const id = b.id || '00000000-0000-0000-0000-000000000000'
      const draft = {
        ...(all.get(id) || {}), ...recipeValues(b), id,
        lines: b.lines.map((l, i) => ({ id: 'draft-' + i, sort_order: i, item_id: l.item_id || null, sub_recipe_id: l.sub_recipe_id || null, qty: l.qty, unit: l.unit, yield_pct: l.yield_pct ?? null, note: l.note ?? null })),
      }
      const recipes = new Map(all)
      recipes.set(id, draft)
      const venue = await venueOf(tx, req.tenantId, q.venue_id)
      const ctx = await loadCosting(tx, req.tenantId, venue?.id ?? null, { basis: q.basis, recipes })
      const view = recipeView(draft, ctx, { costs: a.costs, prices: a.prices, withExplain: true })
      return {
        unit: view.unit, makes: view.makes, coverage: view.coverage, complete: view.complete, gaps: view.gaps,
        lines: view.lines, costs_shown: view.costs_shown, nesting: nesting ? { code: nesting.code, message: nesting.message } : null,
        ...(a.costs ? { cost: view.cost, per_unit: view.per_unit, basis: view.basis, explanation: view.explanation } : {}),
        unit_choices: view.lines.map(l => (l.item ? unitChoices(l.item) : recipeUnitChoices(recipes.get(l.sub_recipe_id)))),
      }
    })
  })

  app.get('/coverage', { preHandler: [canView, leaveTrainingOut] }, async req => {
    const q = CoverageQuery.parse(req.query || {})
    const lv = await permissionLevels(req, ['pos_reports'])
    // Sales in pounds for people who see the till's figures, as in the report subject Recipe coverage
    // (its sales need pos_reports); the share and the order for every Recipes view. Costing view sees costs, not sales.
    const money = permissionAtLeast(lv.pos_reports, 'view')
    return withTenant(req.tenantId, async tx => {
      const venue = q.venue_id ? await loadVenue(tx, req.tenantId, q.venue_id) : null
      const c = await salesCoverageFor(tx, req.tenantId, { venueId: venue?.id ?? null, days: q.days })
      const venues = await tx`SELECT id, name FROM venues WHERE tenant_id = ${req.tenantId} ORDER BY created_at, name`
      const name = Object.fromEntries(venues.map(v => [v.id, v.name]))
      const sums = s => ({
        percent: s.percent, qty: s.qty,
        ...(money ? { total_pence: s.total_pence, costed_pence: s.costed_pence, uncosted_pence: s.uncosted_pence, left_out_pence: s.left_out_pence } : {}),
      })
      return {
        from: c.from, to: c.to, days: c.days, training_note: leftOutWords(req.trainingLeftOut), venue: venue ? { id: venue.id, name: venue.name } : null,
        ...sums(c), sold: c.total_pence > 0,
        // The share of the uncosted value each dish holds, for people who don't see pounds.
        channels: Object.fromEntries(Object.entries(c.channels).map(([k, v]) => [k, sums(v)])),
        venues: Object.entries(c.venues).map(([id, v]) => ({ id, name: name[id] || 'A venue', ...sums(v) })).sort((a, b) => a.name.localeCompare(b.name)),
        dishes: c.dishes.map(d => ({
          dish_id: d.dish_id, name: d.name, menu: d.menu, qty: d.qty, mapping: d.mapping,
          share_pct: c.total_pence - c.left_out_pence > 0 ? Math.round(d.sales_pence * 1000 / (c.total_pence - c.left_out_pence)) / 10 : null,
          ...(money ? { sales_pence: d.sales_pence } : {}),
          venues: d.venue_ids.map(id => name[id] || 'A venue'), channels: d.channels, where: d.where,
          recipe: d.recipe, fixes: d.fixes,
        })),
        left_out: c.left_out.map(l => ({ dish_id: l.dish_id, name: l.name, reason: l.reason, why: l.why, ...(money ? { sales_pence: l.sales_pence } : {}) })),
        can: { money },
      }
    })
  })

  // Recipe history (migration 379): the kept versions, newest first, with what changed and, with
  // Costing View, what each cost then and at today's prices.
  app.get('/:recipeId/history', { preHandler: canView }, async req => {
    const q = OneQuery.parse(req.query || {})
    const a = await access(req)
    return withTenant(req.tenantId, async tx => {
      const venue = await venueOf(tx, req.tenantId, q.venue_id)
      const h = await recipeHistory(tx, req.tenantId, req.params.recipeId, { venueId: venue?.id ?? null, costs: a.costs })
      if (!h) throw httpError(404, 'Recipe not found')
      return { venue: venue ? { id: venue.id, name: venue.name } : null, ...h }
    })
  })

  // inventory.item-sizes-in-bulk: every unit recipe lines use that their item has no size for, to give
  // each a size in one place (the own unit is saved through the Items and prices page's route).
  app.get('/missing-sizes', { preHandler: canView }, async req => withTenant(req.tenantId, async tx => {
    const recipes = await loadRecipes(tx, req.tenantId)
    const itemIds = [...new Set([...recipes.values()].flatMap(r => r.lines.map(l => l.item_id).filter(Boolean)))]
    const items = itemIds.length ? await loadCostItems(tx, req.tenantId, itemIds) : new Map()
    return { units: missingSizes(recipes, items) }
  }))

  app.get('/:recipeId', { preHandler: canView }, async req => {
    const q = OneQuery.parse(req.query || {})
    return withTenant(req.tenantId, tx => oneView(tx, req, req.params.recipeId, { venueId: q.venue_id, basis: q.basis }))
  })

  app.post('/', { preHandler: canManage }, async (req, reply) => {
    const b = RecipeNew.parse(req.body || {})
    const out = await withTenant(req.tenantId, async tx => {
      await lockRecipes(tx, req.tenantId)
      const all = await loadRecipes(tx, req.tenantId)
      await checkRecipe(tx, req.tenantId, null, b, all)
      const [r] = await tx`
        INSERT INTO recipes ${tx({ ...recipeValues(b), tenant_id: req.tenantId, created_by: who(req) })}
        RETURNING id`
      await writeLines(tx, req.tenantId, r.id, b.lines)
      if (b.variant_of) await markVariation(tx, req.tenantId, r.id)
      // A new recipe is linked to nothing yet; nothing to check again.
      return oneView(tx, req, r.id)
    })
    return reply.code(201).send(out)
  })

  app.put('/:recipeId', { preHandler: canManage }, async req => {
    const b = RecipeSave.parse(req.body || {})
    const q = OneQuery.parse(req.query || {})
    return withTenant(req.tenantId, async tx => {
      const r = await ownRecipe(tx, req.tenantId, req.params.recipeId)
      await lockRecipes(tx, req.tenantId)
      const all = await loadRecipes(tx, req.tenantId)
      await checkRecipe(tx, req.tenantId, r.id, b, all)
      // The recipe as it was, for price creep (inventory.cost-alerts-more): a dearer recipe can take a dish over.
      const snap = await creepBefore(tx, req.tenantId, { source: 'recipe', recipeIds: [r.id] })
      await tx`UPDATE recipes SET ${tx(recipeValues(b))}, updated_at = now() WHERE id = ${r.id} AND tenant_id = ${req.tenantId}`
      await followRecipe(tx, req.tenantId, r.id)
      if (b.variant_of) await markVariation(tx, req.tenantId, r.id)
      await writeLines(tx, req.tenantId, r.id, b.lines)
      await priceChanged(tx, req, { before: snap, recipeIds: [r.id], itemIds: b.lines.map(l => l.item_id).filter(Boolean), source: 'recipe' })
      // Its lines (or whether it is a checked draft) changed: the allergen and calorie checks of the dishes using it (phase 8b).
      await allergensChanged(tx, req, { kind: 'recipe', recipeIds: [r.id] })
      return oneView(tx, req, r.id, { venueId: q.venue_id, basis: q.basis })
    })
  })

  // inventory.recipe-notes-lines: the lines a draft's notes hold as read but not matched, each matched as
  // the reader matches a line (nothing saved), and one added as a line in one tap (taken out of the notes).
  app.get('/:recipeId/left-out', { preHandler: canView }, async req => withTenant(req.tenantId, async tx => {
    const r = await ownRecipe(tx, req.tenantId, req.params.recipeId)
    const [row] = await tx`SELECT notes FROM recipes WHERE id = ${r.id} AND tenant_id = ${req.tenantId}`
    const words = leftOutLines(row?.notes)
    if (!words.length) return { lines: [] }
    const lists = await readerLists(tx, req.tenantId)
    return { lines: matchLeftOut(words, { items: lists.items, preps: lists.preps.filter(p => p.id !== r.id) }) }
  }))

  app.post('/:recipeId/left-out', { preHandler: canManage }, async req => {
    const b = LeftOutAdd.parse(req.body || {})
    const q = OneQuery.parse(req.query || {})
    return withTenant(req.tenantId, async tx => {
      const r = await ownRecipe(tx, req.tenantId, req.params.recipeId)
      await lockRecipes(tx, req.tenantId)
      const all = await loadRecipes(tx, req.tenantId)
      const recipe = all.get(r.id)
      const [row] = await tx`SELECT notes FROM recipes WHERE id = ${r.id} AND tenant_id = ${req.tenantId}`
      if (!leftOutLines(row?.notes).includes(b.words)) throw httpError(409, 'That line isn\'t in the notes any more: reload the recipe', { code: 'changed' })
      const line = { item_id: b.item_id ?? null, sub_recipe_id: b.sub_recipe_id ?? null, qty: b.qty, unit: b.unit, yield_pct: null, note: null }
      const lines = [...recipe.lines.map(l => ({ item_id: l.item_id, sub_recipe_id: l.sub_recipe_id, qty: l.qty, unit: l.unit, yield_pct: l.yield_pct, note: l.note })), line]
      await checkRecipe(tx, req.tenantId, r.id, { ...recipe, lines }, all)
      await tx`UPDATE recipes SET notes = ${notesWithout(row.notes, [b.words])}, updated_at = now() WHERE id = ${r.id} AND tenant_id = ${req.tenantId}`
      await writeLines(tx, req.tenantId, r.id, lines)
      await allergensChanged(tx, req, { kind: 'recipe', recipeIds: [r.id] })
      return oneView(tx, req, r.id, { venueId: q.venue_id, basis: q.basis })
    })
  })

  app.post('/:recipeId/copy', { preHandler: canManage }, async (req, reply) => {
    const b = CopyBody.parse(req.body || {})
    const out = await withTenant(req.tenantId, async tx => {
      await ownRecipe(tx, req.tenantId, req.params.recipeId)
      await lockRecipes(tx, req.tenantId)
      const all = await loadRecipes(tx, req.tenantId)
      const from = all.get(req.params.recipeId)
      const body = {
        ...from, name: b.name || (from.name + (b.variant ? ' (variation)' : ' (copy)')).slice(0, 200), status: 'draft',
        variant_of: b.variant ? (from.variant_of || from.id) : from.variant_of,
        lines: from.lines.map(l => ({ item_id: l.item_id, sub_recipe_id: l.sub_recipe_id, qty: l.qty, unit: l.unit, yield_pct: l.yield_pct, note: l.note })),
      }
      await checkRecipe(tx, req.tenantId, null, body, all)
      // A copy of a draft nobody has checked yet is no more checked than it (phase 3).
      const [r] = await tx`
        INSERT INTO recipes ${tx({ ...recipeValues(body), source: needsCheck(from) ? from.source : null, pack_from: from.pack_from, tenant_id: req.tenantId, created_by: who(req) })}
        RETURNING id`
      await writeLines(tx, req.tenantId, r.id, body.lines)
      return oneView(tx, req, r.id)
    })
    return reply.code(201).send(out)
  })

  app.post('/drafts', { preHandler: canManage }, async (req, reply) => {
    const b = DraftsBody.parse(req.body || {})
    const out = await withTenant(req.tenantId, tx => makeDrafts(tx, req.tenantId, b, who(req)))
    return reply.code(201).send(out)
  })

  app.patch('/:recipeId/active', { preHandler: canManage }, async req => {
    const b = ActiveBody.parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      const r = await ownRecipe(tx, req.tenantId, req.params.recipeId)
      const kept = b.is_active ? null : await recipeKeptProblem(tx, req.tenantId, r.id, 'off')
      if (kept) throw httpError(422, kept, { code: 'kept_as_stock' })
      const snap = await creepBefore(tx, req.tenantId, { source: 'recipe', recipeIds: [r.id] })
      await tx`UPDATE recipes SET is_active = ${b.is_active}, updated_at = now() WHERE id = ${r.id} AND tenant_id = ${req.tenantId}`
      await priceChanged(tx, req, { before: snap, recipeIds: [r.id], source: 'recipe' })
      await allergensChanged(tx, req, { kind: 'recipe', recipeIds: [r.id] })
      return { id: r.id, is_active: b.is_active }
    })
  })

  app.delete('/:recipeId', { preHandler: canManage }, async req => withTenant(req.tenantId, async tx => {
    const r = await ownRecipe(tx, req.tenantId, req.params.recipeId)
    const used = await tx`
      SELECT DISTINCT p.name FROM recipe_lines l JOIN recipes p ON p.id = l.recipe_id AND p.tenant_id = l.tenant_id
       WHERE l.tenant_id = ${req.tenantId} AND l.sub_recipe_id = ${r.id} ORDER BY p.name`
    if (used.length) {
      const names = used.map(u => u.name)
      throw httpError(409, `${names.slice(0, 5).join(', ')}${names.length > 5 ? ' and ' + (names.length - 5) + ' more' : ''} ${names.length === 1 ? 'uses' : 'use'} ${r.name}: take it out of ${names.length === 1 ? 'that recipe' : 'those'} first, or switch it off`,
        { code: 'in_use', recipes: names })
    }
    const kept = await recipeKeptProblem(tx, req.tenantId, r.id)
    if (kept) throw httpError(409, kept, { code: 'kept_as_stock' })
    // Its links and rules go with it: the dishes they reached are checked again (phase 8b).
    const linked = await tx`SELECT DISTINCT dish_id FROM recipe_links WHERE tenant_id = ${req.tenantId} AND recipe_id = ${r.id}`
    const ruled = await tx`
      SELECT option_id, dish_id FROM recipe_option_rules
       WHERE tenant_id = ${req.tenantId} AND (recipe_id = ${r.id} OR sub_recipe_id = ${r.id})`
    await tx`DELETE FROM recipes WHERE id = ${r.id} AND tenant_id = ${req.tenantId}`
    const dishIds = [...linked.map(l => l.dish_id), ...ruled.map(x => x.dish_id).filter(Boolean)]
    const optionIds = ruled.filter(x => !x.dish_id).map(x => x.option_id).filter(Boolean)
    if (dishIds.length || optionIds.length) await allergensChanged(tx, req, { kind: 'recipe', dishIds, optionIds, recipeNames: [r.name] })
    return { deleted: true }
  }))
}
