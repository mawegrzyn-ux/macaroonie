// src/routes/foodLabels.js
//
// Food labels (inventory.labels, migration 415; docs/INVENTORY.md 8.3): a
// guest's label for a dish packed before it is ordered, and a kitchen label for
// a prep batch. What a label says, and whether it may print, is
// shared/foodLabels.js's; the preview is the very lines that print. A guest's
// label with anything missing never prints, whoever asks.
//
//   GET    /venues/:venueId/labels/pickers   what a label can be for (dishes on a live menu here, prep
//                                            recipes), and the venue's printers, each with why it can't
//   POST   /venues/:venueId/labels/preview   LabelBody: { label (what is missing, may it print), ops }   View
//   POST   /venues/:venueId/labels/print     LabelBody + { printer_id, copies }: a print job (kind        Use
//                                            'label') the venue hub, or the device it is plugged into, collects

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { broadcast } from '../config/ws.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { requireOwnVenue } from '../middleware/venue.js'
import { loadAllergenCtx } from '../services/allergenCheckSvc.js'
import { declaredOf, dishResults, checksDish, ALLERGEN_KEYS } from '../../../shared/allergenCheck.js'
import { dishLabel, prepLabel, labelOps, LABEL_COPIES_MAX } from '../../../shared/foodLabels.js'
import { itemChoices } from '../../../shared/orderPricing.js'
import { isCombo } from '../../../shared/combos.js'
import { scopeText } from '../../../shared/costing.js'
import { jobPrinterProblem } from '../../../shared/pos/printing.js'
import { stockAccess, venueProblem } from './stock.js'

const canView = requirePermission('stock', 'view')
const canUse = requirePermission('stock', 'use')
const Id = z.string().uuid()
const When = z.string().datetime({ offset: true })

const LabelBody = z.object({
  what: z.enum(['dish', 'recipe']),
  dish_id: Id.optional(),
  recipe_id: Id.optional(),
  // The options that went into these, and how they are sold when that decides the recipe
  // (one of the pickers' ways; way: 'usual' for the dish's own recipe).
  options: z.array(z.object({ option_id: z.string().trim().min(1).max(200), qty: z.number().int().min(1).max(20).optional() }).strict()).max(30).optional(),
  way: z.string().max(100).optional(),
  made_at: When.optional(),
  use_by: When.optional(),
}).strict()
const PrintBody = LabelBody.extend({ printer_id: Id, copies: z.number().int().min(1).max(LABEL_COPIES_MAX).default(1) }).strict()

const wayKey = s => (s.revenue_stream_id || '') + '|' + (s.order_type_id || '')

/** The ctx with this dish as the live menu has it (its options and choices are what a guest is sold), not the draft. */
const asLive = (ctx, live) => ({ ...ctx, dishes: new Map(ctx.dishes).set(live.id, live) })

/** Allergens of the group's own on a live dish: tags that aren't one of the 14, which no recipe knows. */
const ownAllergens = (live, tags) => (live.dietary || []).map(code => tags.find(t => t.code === code))
  .filter(t => t && t.kind === 'allergen' && !ALLERGEN_KEYS.includes(t.standard_key)).map(t => ({ label: t.label, level: (live.allergen_levels || {})[t.code] || 'contains' }))

/** The dishes a label can be for here, as the live menu has them: on a live menu this venue sells from, with a recipe; a meal deal is labelled dish by dish. */
function labelDishes(bundle, venueId) {
  const out = []
  for (const menu of bundle.draft) {
    if (menu.venue_id && menu.venue_id !== venueId) continue
    for (const s of menu.sections || []) {
      for (const i of s.items || []) {
        const dish = bundle.ctx.dishes.get(i.id)
        const live = bundle.live.get(i.id)
        if (!dish || !live || [dish, live].some(d => isCombo(d) || !checksDish(d))) continue
        out.push({ dish: live, menu: menu.name, section: s.title ?? null })
      }
    }
  }
  return out
}

/** The ways a dish is sold here that use another recipe than each other: [{ key, label, scope }], none when it has one. */
function waysOf(results, names) {
  // One with no recipe counts: a dish linked for take out only has to be asked how these are sold.
  if (new Set(results.map(r => r.recipe?.id || '')).size < 2) return []
  return results.filter(r => r.recipe?.id).map(r => ({
    key: wayKey(r.scope) === '|' ? 'usual' : wayKey(r.scope),
    label: (wayKey(r.scope) === '|' ? 'Any other way' : scopeText({ ...r.scope, venue_id: null }, names).replace(/ at every venue$/, '')) + ' (' + r.recipe.name + ')', scope: r.scope,
  }))
}

/** The label asked for, with every id in it the group's: { label, zone }. */
async function makeLabel(tx, tenantId, venueId, b) {
  const [venue] = await tx`SELECT timezone FROM venues WHERE id = ${venueId} AND tenant_id = ${tenantId}`
  const bundle = await loadAllergenCtx(tx, tenantId)
  let { ctx } = bundle
  const made_at = b.made_at ? new Date(b.made_at) : new Date()
  if (made_at.getTime() > Date.now() + 5 * 60_000) throw httpError(422, 'It can\'t have been made in the future', { code: 'made_at' })
  if (b.what === 'recipe') {
    if (!b.recipe_id) throw httpError(422, 'Say which prep recipe the label is for', { code: 'recipe' })
    const recipe = ctx.recipes.get(b.recipe_id)
    if (!recipe) throw httpError(404, 'Recipe not found')
    if (recipe.kind !== 'prep') throw httpError(422, recipe.name + ' is a dish recipe: print the dish\'s label', { code: 'not_prep' })
    return { label: prepLabel({ recipe, made_at, use_by: b.use_by || null }, venueId, ctx), zone: venue?.timezone }
  }
  if (!b.dish_id) throw httpError(422, 'Say which dish the label is for', { code: 'dish' })
  const hit = labelDishes(bundle, venueId).find(d => d.dish.id === b.dish_id)
  if (!hit) {
    const dish = ctx.dishes.get(b.dish_id)
    if (!dish) throw httpError(404, 'Dish not found on a menu')
    throw httpError(422, isCombo(dish) ? dish.name + ' is a meal deal: print a label for each dish in it'
      : dish.name + ' isn\'t on a live menu at this venue, or isn\'t food. Publish its menu first.', { code: 'not_live' })
  }
  const live = hit.dish
  ctx = asLive(ctx, live)
  const known = new Map(itemChoices(hit.dish, {}).flatMap(c => c.options.map(o => [String(o.id), o.label])))
  const options = (b.options || []).map(o => {
    if (!known.has(o.option_id)) throw httpError(422, 'That option isn\'t one of ' + hit.dish.name + '\'s', { code: 'option' })
    return { option_id: o.option_id, qty: o.qty || 1 }
  })
  const { results } = dishResults(hit.dish, ctx, bundle.venues.map(v => v.id))
  const scope = { venue_id: venueId, revenue_stream_id: null, order_type_id: null }
  if (b.way) {
    const way = waysOf(results.filter(r => r.scope.venue_id === venueId), ctx.names).find(w => w.key === b.way)
    if (way) Object.assign(scope, { revenue_stream_id: way.scope.revenue_stream_id || null, order_type_id: way.scope.order_type_id || null, said: true })
    else if (b.way !== 'usual') throw httpError(422, 'That isn\'t a way ' + hit.dish.name + ' is sold here', { code: 'way' })
  }
  const label = dishLabel({
    dish: live, live_declared: declaredOf(live, bundle.tags), also: ownAllergens(live, bundle.tags), options, scope, results, made_at, use_by: b.use_by || null,
  }, ctx)
  // The options' names, so two labels of one dish tell apart on the screen (its ingredients say it in print).
  return { label: { ...label, options: options.map(o => known.get(o.option_id)) }, zone: venue?.timezone }
}

/** The venue's printers with why each can't print a label (null: it can). */
async function labelPrinters(tx, tenantId, venueId) {
  const [printers, devices] = await Promise.all([
    tx`SELECT id, name, connection, device_id, columns, impact FROM pos_printers WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND is_active ORDER BY sort_order, name`,
    tx`SELECT id, kind FROM pos_devices WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND revoked_at IS NULL AND secret_hash IS NOT NULL`,
  ])
  return printers.map(p => ({ id: p.id, name: p.name, columns: p.columns, problem: jobPrinterProblem(p, devices) }))
}

export default async function foodLabelRoutes(app) {
  app.addHook('preHandler', requireAuth)
  app.addHook('preHandler', requireOwnVenue('venueId'))

  app.get('/venues/:venueId/labels/pickers', { preHandler: canView }, async req => {
    const access = await stockAccess(req)
    const problem = venueProblem(req, req.params.venueId)
    return withTenant(req.tenantId, async tx => {
      const venueId = req.params.venueId
      const [bundle, printers] = await Promise.all([loadAllergenCtx(tx, req.tenantId), labelPrinters(tx, req.tenantId, venueId)])
      return {
        dishes: labelDishes(bundle, venueId).map(({ dish, menu, section }) => ({
          id: dish.id, name: dish.name, menu, section,
          choices: itemChoices(dish, {}).map(c => ({ key: c.key, name: c.name, min: c.min, max: c.max, options: c.options.map(o => ({ id: String(o.id), label: o.label })) })),
          ways: waysOf(dishResults(dish, asLive(bundle.ctx, dish), [venueId]).results, bundle.ctx.names).map(({ scope, ...w }) => w),
        })).sort((a, b) => a.name.localeCompare(b.name)),
        recipes: [...bundle.ctx.recipes.values()].filter(r => r.kind === 'prep' && r.is_active !== false)
          .map(r => ({ id: r.id, name: r.name, shelf_life_hours: r.shelf_life_hours ?? null })).sort((a, b) => a.name.localeCompare(b.name)),
        printers, copies_max: LABEL_COPIES_MAX, can_print: access.can_count && !problem, venue_problem: problem,
      }
    })
  })

  app.post('/venues/:venueId/labels/preview', { preHandler: canView }, async req => {
    const b = LabelBody.parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      const { label, zone } = await makeLabel(tx, req.tenantId, req.params.venueId, b)
      return { label, ops: label.can_print ? labelOps(label, { zone }) : null }
    })
  })

  app.post('/venues/:venueId/labels/print', { preHandler: canUse }, async (req, reply) => {
    const { printer_id, copies, ...b } = PrintBody.parse(req.body || {})
    const venueId = req.params.venueId
    const why = venueProblem(req, venueId)
    if (why) throw httpError(403, why, { code: 'venue' })
    const job = await withTenant(req.tenantId, async tx => {
      const printer = (await labelPrinters(tx, req.tenantId, venueId)).find(p => p.id === printer_id)
      if (!printer) throw httpError(404, 'Printer not found at this venue')
      if (printer.problem) throw httpError(422, printer.problem, { code: 'printer' })
      const { label, zone } = await makeLabel(tx, req.tenantId, venueId, b)
      if (!label.can_print) throw httpError(422, 'This label isn\'t complete, so it doesn\'t print. ' + label.missing[0].text + '. ' + (label.missing[0].fix || ''), { code: 'label_incomplete', missing: label.missing })
      const [row] = await tx`
        INSERT INTO pos_print_jobs (tenant_id, venue_id, printer_id, kind, title, ops, created_at)
        SELECT ${req.tenantId}, ${venueId}, ${printer.id}, 'label', ${('Label: ' + label.title).slice(0, 200)}, ${tx.json(labelOps(label, { zone, copies }))}, clock_timestamp()
        RETURNING id, status, created_at`
      return { ...row, copies, printer: { id: printer.id, name: printer.name }, title: label.title }
    })
    broadcast('pos:' + venueId, { type: 'pos.print' })
    return reply.code(201).send(job)
  })
}
