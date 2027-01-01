// src/routes/stockReady.js
//
// What is ready in the kitchen and until when, and how long food keeps
// (docs/PROCESS_FLOWS.md step 7, migration 450). A container (a tray, a tub, a
// box) is logged as thawed, opened, cut, portioned, delivered, put out or made,
// its dates worked out by shared/foodKeeps.js, and its label printed; it ends
// when it is used or thrown away. Nothing here moves stock.
//
//   GET    /keeps                               how long each thing keeps, by state (the group's)     View
//   PUT    /keeps                               KeepBody: one thing in one state, set or changed      Manage
//   DELETE /keeps/:keepId                                                                             Manage
//   GET    /venues/:venueId/ready               { ready, ended, zone, day_starts_at, can_log,          View
//                                               venue_problem }
//   GET    /venues/:venueId/ready/pickers       { things, printers, containers_max, can_log }         View
//   POST   /venues/:venueId/ready/preview       ReadyBody: { label, ops }                             View
//   POST   /venues/:venueId/ready               ReadyBody + { containers, printer_id, save_key }      Use
//                                               { rows, printed, print_problem, again }: no printer
//                                               that works is no reason not to log it
//   POST   /venues/:venueId/ready/end           { ids, how: 'used' | 'thrown' }                       Use
//   POST   /venues/:venueId/ready/reopen        { ids }: a tap by mistake, in the day after it        Use
//   POST   /venues/:venueId/ready/sooner        { ids, use_by }: to be used sooner, never later       Use
//   POST   /venues/:venueId/ready/:readyId/label  { printer_id, copies }: the same container's label
//                                               again (a batch's too), its dates as its row has them
//                                               and never fewer allergens than it was logged with     Use

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { broadcast } from '../config/ws.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { requireOwnVenue } from '../middleware/venue.js'
import { loadAllergenCtx } from '../services/allergenCheckSvc.js'
import { changedSince, savedBefore, saveMark, stockPerson, venueDay } from '../services/stockSvc.js'
import { addContainers, heldOn, loadKeeps, loadReady, venueClock } from '../services/stockReadySvc.js'
import { CONTAINERS_MAX, KEEP_STATES, STATE_KEYS, STATES, datesOf, goodUntil, keepFor, keepProblem, packEnd, soonerProblem } from '../../../shared/foodKeeps.js'
import { labelOps, readyLabel } from '../../../shared/foodLabels.js'
import { recipeUnitChoices } from '../../../shared/costing.js'
import { UNITS } from '../../../shared/procurement.js'
import { COUNT_BACK_DAYS } from '../../../shared/stock.js'
import { labelPrinters, queueLabel } from './foodLabels.js'
import { stockAccess, venueProblem } from './stock.js'

const canView = requirePermission('stock', 'view')
const canUse = requirePermission('stock', 'use')
const canManage = requirePermission('stock', 'manage')
const Id = z.string().uuid()
const When = z.string().datetime({ offset: true })

const KeepBody = z.object({
  item_id: Id.optional(),
  recipe_id: Id.optional(),
  state: z.enum(KEEP_STATES),
  ready_after_mins: z.number().int().min(0).max(43200).default(0),
  keeps_mins: z.number().int().min(0).max(1051200),
  counted_from: z.enum(['start', 'ready']).default('start'),
  end_of_day: z.boolean().default(false),
  top_up: z.enum(['never', 'same_date']).nullable().default(null),
}).strict()

// pack_day: the use-by printed on the pack. from_id: the container it was made from. It is never good for longer than either.
const ReadyBody = z.object({
  item_id: Id.optional(),
  recipe_id: Id.optional(),
  state: z.enum(STATE_KEYS),
  started_at: When.optional(),
  use_by: When.optional(),
  pack_day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(d => !Number.isNaN(Date.parse(d + 'T00:00:00Z')), 'Not a date').optional(),
  from_id: Id.optional(),
  holds_qty: z.number().positive().max(1000000).optional(),
  holds_unit: z.string().trim().min(1).max(40).optional(),
}).strict()
const LogBody = ReadyBody.extend({ containers: z.number().int().min(1).max(CONTAINERS_MAX).default(1), printer_id: Id.optional(), save_key: Id.optional() }).strict()
const Ids = z.array(Id).min(1).max(CONTAINERS_MAX).transform(ids => [...new Set(ids)])

const oneThing = b => {
  if (!!b.item_id === !!b.recipe_id) throw httpError(422, 'Pick an item or a prep recipe', { code: 'thing' })
}
function mustBeAt(req, venueId) {
  const why = venueProblem(req, venueId)
  if (why) throw httpError(403, why, { code: 'venue' })
}

export const unitsOf = thing => (thing.kind === 'recipe' ? recipeUnitChoices(thing.recipe) : Object.keys(UNITS).filter(u => UNITS[u].kind === UNITS[thing.base_unit]?.kind))
const holdsWords = r => (r.holds_qty ? Number(r.holds_qty) + ' ' + r.holds_unit : null)

/** The item or prep recipe a body names, as the group has it now. */
export async function thingOf(tx, tenantId, b) {
  oneThing(b)
  if (b.item_id) {
    const [i] = await tx`SELECT id, name, base_unit, is_active, not_food, prep_recipe_id FROM inv_items WHERE id = ${b.item_id} AND tenant_id = ${tenantId}`
    if (!i) throw httpError(404, 'Item not found')
    if (i.not_food) throw httpError(422, i.name + ' is marked as not food on the Items and prices page', { code: 'not_food' })
    if (i.prep_recipe_id) throw httpError(422, i.name + ' is a prep recipe: pick the recipe', { code: 'prep' })
    return { kind: 'item', id: i.id, name: i.name, base_unit: i.base_unit, active: i.is_active }
  }
  const [r] = await tx`SELECT id, name, kind, is_active, yield_qty, yield_unit, shelf_life_hours FROM recipes WHERE id = ${b.recipe_id} AND tenant_id = ${tenantId}`
  if (!r) throw httpError(404, 'Recipe not found')
  if (r.kind !== 'prep') throw httpError(422, r.name + ' is a dish recipe: only prep recipes are kept', { code: 'not_prep' })
  return { kind: 'recipe', id: r.id, name: r.name, shelf_life_hours: r.shelf_life_hours, recipe: r, active: r.is_active }
}

/** What can be labelled, or kept a level of: the group's food items and prep recipes in use. */
export async function loadThings(tx, tenantId) {
  const items = await tx`SELECT id, name, base_unit, storage FROM inv_items WHERE tenant_id = ${tenantId} AND is_active AND NOT not_food AND prep_recipe_id IS NULL ORDER BY lower(name)`
  const recipes = await tx`SELECT id, name, kind, yield_qty, yield_unit, shelf_life_hours FROM recipes WHERE tenant_id = ${tenantId} AND kind = 'prep' AND is_active ORDER BY lower(name)`
  return [
    ...items.map(i => ({ kind: 'item', id: i.id, name: i.name, storage: i.storage, units: unitsOf({ kind: 'item', ...i }) })),
    ...recipes.map(r => ({ kind: 'recipe', id: r.id, name: r.name, shelf_life_hours: r.shelf_life_hours, units: recipeUnitChoices(r) })),
  ].sort((a, b) => a.name.localeCompare(b.name))
}

/** What would be logged and its label: { thing, clock, started_at, keep, dates, label, from }. */
async function planReady(tx, tenantId, venueId, b) {
  const thing = await thingOf(tx, tenantId, b)
  if (!thing.active) throw httpError(422, thing.name + ' is switched off', { code: 'off' })
  if (b.state === 'made' && thing.kind === 'item') throw httpError(422, thing.name + ' is bought, not made: say what was done to it', { code: 'state' })
  if (b.state === 'delivered' && thing.kind === 'recipe') throw httpError(422, thing.name + ' is made here, not delivered', { code: 'state' })
  const started_at = b.started_at ? new Date(b.started_at) : new Date()
  if (started_at.getTime() > Date.now() + 5 * 60_000) throw httpError(422, 'It can\'t be ' + STATES[b.state].past + ' in the future', { code: 'started_at' })
  if (started_at.getTime() < Date.now() - COUNT_BACK_DAYS * 86400_000) throw httpError(422, 'That is more than ' + COUNT_BACK_DAYS + ' days ago', { code: 'started_at' })
  if (!!b.holds_qty !== !!b.holds_unit) throw httpError(422, 'Say how much each holds with its unit, or leave it out', { code: 'holds' })
  if (b.holds_unit && !unitsOf(thing).includes(b.holds_unit)) throw httpError(422, thing.name + ' isn\'t measured in ' + b.holds_unit, { code: 'holds' })
  const [clock, keeps] = await Promise.all([venueClock(tx, tenantId, venueId), loadKeeps(tx, tenantId)])
  let from = null
  if (b.from_id) {
    [from] = await tx`
      SELECT w.id, w.name, w.use_by, w.not_after, w.ended_how, w.contains, w.may_contain, w.allergens_known, p.undone_at
        FROM work_ready w LEFT JOIN stock_production p ON p.id = w.production_id AND p.tenant_id = w.tenant_id
       WHERE w.id = ${b.from_id} AND w.venue_id = ${venueId} AND w.tenant_id = ${tenantId}`
    if (!from) throw httpError(404, 'What it was made from isn\'t at this venue')
    if (from.ended_how === 'thrown' || from.undone_at) throw httpError(422, 'The ' + from.name + ' it was made from was ' + (from.undone_at ? 'undone' : 'thrown away'), { code: 'from' })
  }
  const source = from ? 'the ' + from.name + ' it was made from' : null
  const keep = keepFor(thing, b.state, keeps)
  const dates = datesOf({
    keep, started_at, use_by: b.use_by || null, ...clock, name: thing.name, state: b.state,
    caps: [
      b.pack_day ? { at: packEnd(b.pack_day, clock.zone), from: 'pack', what: 'the date on the pack' } : null,
      from ? { at: goodUntil(from), from: 'source', what: source } : null,
    ],
  })
  const { ctx } = await loadAllergenCtx(tx, tenantId, { itemIds: thing.kind === 'item' ? [thing.id] : [] })
  const label = readyLabel({ thing, state: b.state, started_at, dates, holds: holdsWords(b), top_up: keep?.top_up || null, was: from && { ...from, what: source } }, venueId, ctx)
  return { thing, clock, started_at, keep, dates, label, from }
}

/** A container's label again: its row's dates, and what it held when it was logged, whatever its recipe or supplier is now. */
async function labelAgain(tx, tenantId, venueId, r) {
  const { ctx } = await loadAllergenCtx(tx, tenantId, { itemIds: r.item_id ? [r.item_id] : [] })
  const thing = { kind: r.item_id ? 'item' : 'recipe', id: r.item_id || r.recipe_id, name: r.name }
  const dates = { ready_at: r.ready_at, use_by: r.use_by, not_after: r.not_after, missing: [], bad: false }
  return readyLabel({ thing, state: r.state, started_at: r.started_at, dates, holds: holdsWords(r), top_up: r.top_up, was: { ...r, what: 'this ' + r.name } }, venueId, ctx)
}

const keepView = ({ name, ...k }) => ({ ...k, name, kind: k.item_id ? 'item' : 'recipe' })

export default async function stockReadyRoutes(app) {
  app.addHook('preHandler', requireAuth)
  app.addHook('preHandler', requireOwnVenue('venueId'))

  app.get('/keeps', { preHandler: canView }, async req => {
    const access = await stockAccess(req)
    return withTenant(req.tenantId, async tx => ({ keeps: (await loadKeeps(tx, req.tenantId)).map(keepView), can_manage: access.can_manage }))
  })

  app.put('/keeps', { preHandler: canManage }, async req => {
    const b = KeepBody.parse(req.body || {})
    const why = keepProblem(b)
    if (why) throw httpError(422, why, { code: 'keep' })
    const { by } = await stockPerson(req)
    return withTenant(req.tenantId, async tx => {
      const thing = await thingOf(tx, req.tenantId, b)
      if (b.state === 'delivered' && thing.kind === 'recipe') throw httpError(422, thing.name + ' is made here, not delivered', { code: 'state' })
      const set = { ready_after_mins: b.ready_after_mins, keeps_mins: b.keeps_mins, counted_from: b.ready_after_mins ? b.counted_from : 'start', end_of_day: b.end_of_day, top_up: b.top_up, updated_by: by }
      const key = thing.kind === 'item' ? tx`(item_id, state) WHERE item_id IS NOT NULL` : tx`(recipe_id, state) WHERE recipe_id IS NOT NULL`
      const [row] = await tx`
        INSERT INTO food_keeps ${tx({ tenant_id: req.tenantId, item_id: b.item_id || null, recipe_id: b.recipe_id || null, state: b.state, ...set })}
        ON CONFLICT ${key} DO UPDATE SET ${tx(set)}, updated_at = now() RETURNING id`
      return keepView((await loadKeeps(tx, req.tenantId)).find(k => k.id === row.id))
    })
  })

  app.delete('/keeps/:keepId', { preHandler: canManage }, async (req, reply) => {
    await withTenant(req.tenantId, async tx => {
      const [gone] = await tx`DELETE FROM food_keeps WHERE id = ${req.params.keepId} AND tenant_id = ${req.tenantId} RETURNING id`
      if (!gone) throw httpError(404, 'Not found')
    })
    return reply.code(204).send()
  })

  app.get('/venues/:venueId/ready', { preHandler: canView }, async req => {
    const access = await stockAccess(req)
    const problem = venueProblem(req, req.params.venueId)
    return withTenant(req.tenantId, async tx => {
      const rows = await loadReady(tx, req.tenantId, req.params.venueId)
      const clock = await venueClock(tx, req.tenantId, req.params.venueId)
      return { ready: rows.filter(r => !r.ended_at), ended: rows.filter(r => r.ended_at), ...clock, can_log: access.can_count && !problem, venue_problem: problem }
    })
  })

  app.get('/venues/:venueId/ready/pickers', { preHandler: canView }, async req => {
    const access = await stockAccess(req)
    const problem = venueProblem(req, req.params.venueId)
    return withTenant(req.tenantId, async tx => {
      const [things, printers] = await Promise.all([loadThings(tx, req.tenantId), labelPrinters(tx, req.tenantId, req.params.venueId)])
      return { things, printers, containers_max: CONTAINERS_MAX, can_log: access.can_count && !problem, venue_problem: problem }
    })
  })

  app.post('/venues/:venueId/ready/preview', { preHandler: canView }, async req => {
    const b = ReadyBody.parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      const { label, clock, dates } = await planReady(tx, req.tenantId, req.params.venueId, b)
      return { label, use_by_from: dates.from, ops: label.can_print ? labelOps(label, clock) : null }
    })
  })

  app.post('/venues/:venueId/ready', { preHandler: canUse }, async (req, reply) => {
    const { printer_id, ...b } = LogBody.parse(req.body || {})
    const venueId = req.params.venueId
    const person = await stockPerson(req)
    mustBeAt(req, venueId)
    const mark = saveMark(b)
    const out = await withTenant(req.tenantId, async tx => {
      const before = await savedBefore(tx, req.tenantId, 'work_ready', venueId, mark)
      if (before) {
        const [first] = await loadReady(tx, req.tenantId, venueId, { ids: [before.id] })
        if (!before.same) throw changedSince(first.id, first.name + ', ' + STATES[first.state].past + ', is logged', 'mark that one thrown away or used and log it again, or log this as well')
        return { rows: await loadReady(tx, req.tenantId, venueId, { logId: first.log_id }), printed: null, print_problem: null, again: true }
      }
      const p = await planReady(tx, req.tenantId, venueId, b)
      if (!p.label.can_print) throw httpError(422, p.dates.missing[0].text + '. ' + (p.dates.missing[0].fix || ''), { code: 'dates' })
      const log_id = await addContainers(tx, req.tenantId, {
        venue_id: venueId, item_id: b.item_id || null, recipe_id: b.recipe_id || null, production_id: null, from_id: p.from?.id || null, name: p.thing.name, state: b.state,
        started_at: p.started_at, day: await venueDay(tx, req.tenantId, venueId, p.started_at), ready_at: p.dates.ready_at, use_by: p.dates.use_by, use_by_from: p.dates.from,
        not_after: p.dates.not_after, ...heldOn(p.label), top_up: p.keep?.top_up || null, holds_qty: b.holds_qty || null, holds_unit: b.holds_unit || null, made_by: person.by,
      }, b.containers, mark)
      const printer = printer_id ? (await labelPrinters(tx, req.tenantId, venueId)).find(x => x.id === printer_id) : null
      if (printer_id && !printer) throw httpError(404, 'Printer not found at this venue')
      const printed = printer && !printer.problem ? await queueLabel(tx, req.tenantId, venueId, printer, p.label, p.clock.zone, b.containers) : null
      return { rows: await loadReady(tx, req.tenantId, venueId, { logId: log_id }), printed, print_problem: printer?.problem || null, again: false }
    })
    if (out.printed) broadcast('pos:' + venueId, { type: 'pos.print' })
    return reply.code(out.again ? 200 : 201).send(out)
  })

  app.post('/venues/:venueId/ready/end', { preHandler: canUse }, async req => {
    const { ids, how } = z.object({ ids: Ids, how: z.enum(['used', 'thrown']) }).strict().parse(req.body || {})
    const venueId = req.params.venueId
    const { by } = await stockPerson(req)
    mustBeAt(req, venueId)
    return withTenant(req.tenantId, async tx => {
      const rows = await tx`SELECT id, ended_at FROM work_ready WHERE id = ANY(${ids}::uuid[]) AND venue_id = ${venueId} AND tenant_id = ${req.tenantId} FOR UPDATE`
      if (rows.length < ids.length) throw httpError(404, 'Not found at this venue')
      if (rows.some(r => r.ended_at)) throw httpError(409, 'Someone marked ' + (ids.length > 1 ? 'one of these' : 'it') + ' already', { code: 'ended' })
      await tx`UPDATE work_ready SET ended_at = now(), ended_how = ${how}, ended_by = ${by} WHERE id = ANY(${ids}::uuid[]) AND tenant_id = ${req.tenantId}`
      return { rows: await loadReady(tx, req.tenantId, venueId, { ids }) }
    })
  })

  app.post('/venues/:venueId/ready/reopen', { preHandler: canUse }, async req => {
    const { ids } = z.object({ ids: Ids }).strict().parse(req.body || {})
    const venueId = req.params.venueId
    mustBeAt(req, venueId)
    return withTenant(req.tenantId, async tx => {
      // Its batch is held still first, as the undo does: one undone at the same moment takes this container with it.
      const undone = await tx`
        SELECT id, undone_at FROM stock_production WHERE tenant_id = ${req.tenantId} AND id IN (
          SELECT production_id FROM work_ready WHERE id = ANY(${ids}::uuid[]) AND venue_id = ${venueId} AND tenant_id = ${req.tenantId}) ORDER BY id FOR SHARE`
      const rows = await tx`SELECT id, ended_at FROM work_ready WHERE id = ANY(${ids}::uuid[]) AND venue_id = ${venueId} AND tenant_id = ${req.tenantId} FOR UPDATE`
      if (rows.length < ids.length) throw httpError(404, 'Not found at this venue')
      if (rows.some(r => !r.ended_at)) throw httpError(409, 'It is on the list already', { code: 'open' })
      if (undone.some(p => p.undone_at)) throw httpError(422, 'Its batch was undone: log the batch again', { code: 'undone' })
      if (rows.some(r => new Date(r.ended_at).getTime() < Date.now() - 86400_000)) throw httpError(422, 'That was more than a day ago: log it again', { code: 'late' })
      await tx`UPDATE work_ready SET ended_at = NULL, ended_how = NULL, ended_by = NULL WHERE id = ANY(${ids}::uuid[]) AND tenant_id = ${req.tenantId}`
      return { rows: await loadReady(tx, req.tenantId, venueId, { ids }) }
    })
  })

  app.post('/venues/:venueId/ready/sooner', { preHandler: canUse }, async req => {
    const { ids, use_by } = z.object({ ids: Ids, use_by: When }).strict().parse(req.body || {})
    const venueId = req.params.venueId
    mustBeAt(req, venueId)
    return withTenant(req.tenantId, async tx => {
      const rows = await tx`SELECT id, use_by, not_after, ready_at, ended_at FROM work_ready WHERE id = ANY(${ids}::uuid[]) AND venue_id = ${venueId} AND tenant_id = ${req.tenantId} FOR UPDATE`
      if (rows.length < ids.length) throw httpError(404, 'Not found at this venue')
      if (rows.some(r => r.ended_at)) throw httpError(409, 'It is no longer on the list', { code: 'ended' })
      const why = rows.map(r => soonerProblem(r, use_by)).find(Boolean)
      if (why) throw httpError(422, why, { code: 'dates' })
      await tx`UPDATE work_ready SET use_by = ${use_by}, use_by_from = 'typed' WHERE id = ANY(${ids}::uuid[]) AND tenant_id = ${req.tenantId}`
      return { rows: await loadReady(tx, req.tenantId, venueId, { ids }) }
    })
  })

  app.post('/venues/:venueId/ready/:readyId/label', { preHandler: canUse }, async (req, reply) => {
    const { printer_id, copies } = z.object({ printer_id: Id, copies: z.number().int().min(1).max(CONTAINERS_MAX).default(1) }).strict().parse(req.body || {})
    const venueId = req.params.venueId
    mustBeAt(req, venueId)
    const job = await withTenant(req.tenantId, async tx => {
      const [r] = await loadReady(tx, req.tenantId, venueId, { ids: [req.params.readyId] })
      if (!r) throw httpError(404, 'Not found at this venue')
      if (r.ended_at) throw httpError(422, 'It is no longer on the list, so it has no label', { code: 'ended' })
      if (goodUntil(r) && new Date(goodUntil(r)) <= new Date()) throw httpError(422, 'Its use-by has passed: throw it away', { code: 'past' })
      const printer = (await labelPrinters(tx, req.tenantId, venueId)).find(p => p.id === printer_id)
      if (!printer) throw httpError(404, 'Printer not found at this venue')
      if (printer.problem) throw httpError(422, printer.problem, { code: 'printer' })
      const { zone } = await venueClock(tx, req.tenantId, venueId)
      return queueLabel(tx, req.tenantId, venueId, printer, await labelAgain(tx, req.tenantId, venueId, r), zone, copies)
    })
    broadcast('pos:' + venueId, { type: 'pos.print' })
    return reply.code(201).send(job)
  })
}
