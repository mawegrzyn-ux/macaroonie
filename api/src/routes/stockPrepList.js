// src/routes/stockPrepList.js
//
// Today's prep and thaw list (docs/PROCESS_FLOWS.md step 8, migration 451): what
// to make, take out to thaw, open, cut or put out at a venue, a station at a
// time. The rule is shared/prepList.js's. A line is done by logging it, on the
// batch or the label window (routes/stockProduction.js, routes/stockReady.js):
// nothing here logs food or moves stock.
//
//   GET    /venues/:venueId/prep-list                   { day, zone, day_starts_at, levels, lines, can_log, venue_problem }   View
//   PUT    /venues/:venueId/prep-list/:levelId/count    { day, left }: what is really there for that day; left null takes   Use
//                                                       the count away. Answers the list
//   GET    /venues/:venueId/prep-levels                 { levels, stations, things, waits: [{ id, state, mins }], can_manage, venue_problem }   View
//   GET    /venues/:venueId/prep-levels/suggested       { levels: [{ level_id, why, week, days }] }: what sales say to have     View
//                                                       ready, a count for each weekday and for each day ahead
//   POST   /prep-levels                                 LevelBody: one thing in one state, the group's                       Manage
//   PUT    /prep-levels/:levelId                        LevelBody: the whole level                                           Manage
//   DELETE /prep-levels/:levelId                                                                                            Manage
//   PUT    /venues/:venueId/prep-levels/:levelId        { amounts, need_at }: this venue's own, in place of the group's      Manage
//   DELETE /venues/:venueId/prep-levels/:levelId        the group's again                                                    Manage

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { requireOwnVenue } from '../middleware/venue.js'
import { loadLevels, loadPrepList, loadSuggested } from '../services/prepListSvc.js'
import { loadKeeps } from '../services/stockReadySvc.js'
import { stockPerson } from '../services/stockSvc.js'
import { AMOUNT_MAX, LEVEL_STATES, levelProblem } from '../../../shared/prepList.js'
import { stockAccess, venueProblem } from './stock.js'
import { loadThings, thingOf, unitsOf } from './stockReady.js'

const canView = requirePermission('stock', 'view')
const canUse = requirePermission('stock', 'use')
const canManage = requirePermission('stock', 'manage')
const INT2 = 21   // what a weekday's amount is in the database, for tx.array()
const Id = z.string().uuid()
const Amounts = z.array(z.number().int().min(0).max(AMOUNT_MAX)).length(7)
const Time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Say a time')
const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(d => !Number.isNaN(Date.parse(d + 'T00:00:00Z')), 'Not a date')

const LevelBody = z.object({
  item_id: Id.optional(),
  recipe_id: Id.optional(),
  state: z.enum(LEVEL_STATES),
  station_id: Id.nullable().default(null),
  amounts: Amounts,
  need_at: Time,
  days_before: z.number().int().default(0),
  each_qty: z.number().min(0.001).max(1000000).nullable().default(null),
  each_unit: z.string().trim().min(1).max(40).nullable().default(null),
}).strict()
const OwnBody = z.object({ amounts: Amounts, need_at: Time }).strict()
const CountBody = z.object({ day: Day, left: z.number().min(0).max(999).nullable() }).strict()

function mustBeAt(req, venueId) {
  const why = venueProblem(req, venueId)
  if (why) throw httpError(403, why, { code: 'venue' })
}

const levelView = ({ recipe_kind, yield_qty, yield_unit, loss_pct, shelf_life_hours, kept_as_stock, count_day, count_left, counted_at, counted_by, ...l }) => ({ ...l, kind: l.item_id ? 'item' : 'recipe' })

/** What a body says, checked, as the row's columns. */
async function levelOf(tx, tenantId, b) {
  const thing = await thingOf(tx, tenantId, b)
  if (b.state === 'made' && thing.kind === 'item') throw httpError(422, thing.name + ' is bought, not made: say what is done to it', { code: 'state' })
  const why = levelProblem(b)
  if (why) throw httpError(422, why, { code: 'level' })
  if (b.each_unit && !unitsOf(thing).includes(b.each_unit)) throw httpError(422, thing.name + ' isn\'t measured in ' + b.each_unit, { code: 'each' })
  if (b.station_id) {
    const [s] = await tx`SELECT id FROM work_stations WHERE id = ${b.station_id} AND tenant_id = ${tenantId} FOR KEY SHARE`
    if (!s) throw httpError(422, 'That station isn\'t there any more: pick another', { code: 'station' })
  }
  const { need_at, days_before, each_qty, each_unit, station_id, state } = b
  return { thing, set: { item_id: b.item_id || null, recipe_id: b.recipe_id || null, state, station_id, amounts: tx.array(b.amounts, INT2), need_at, days_before, each_qty, each_unit } }
}

/** A thing in a state has one level: a second is a mistake, not a change of the first. */
async function savedOnce(name, run) {
  try { return await run() } catch (e) {
    if (e.code === '23505') throw httpError(409, name + ' is on the list already: change that one', { code: 'there' })
    throw e
  }
}

export default async function stockPrepListRoutes(app) {
  app.addHook('preHandler', requireAuth)
  app.addHook('preHandler', requireOwnVenue('venueId'))

  const listFor = async (tx, req) => {
    const why = venueProblem(req, req.params.venueId)
    const access = await stockAccess(req)
    return { ...await loadPrepList(tx, req.tenantId, req.params.venueId), can_log: access.can_count && !why, can_manage: access.can_manage, venue_problem: why }
  }
  const theLevel = async (tx, req) => {
    const [l] = await tx`SELECT id FROM work_levels WHERE id = ${req.params.levelId} AND tenant_id = ${req.tenantId} FOR KEY SHARE`
    if (!l) throw httpError(404, 'That isn\'t on the list any more')
    return l
  }
  const oneLevel = async (tx, req, id, venueId) => levelView((await loadLevels(tx, req.tenantId, venueId, { id }))[0])

  app.get('/venues/:venueId/prep-list', { preHandler: canView }, async req => withTenant(req.tenantId, tx => listFor(tx, req)))

  app.put('/venues/:venueId/prep-list/:levelId/count', { preHandler: canUse }, async req => {
    const b = CountBody.parse(req.body || {})
    const { venueId, levelId } = req.params
    mustBeAt(req, venueId)
    const { by } = await stockPerson(req)
    return withTenant(req.tenantId, async tx => {
      await theLevel(tx, req)
      const list = await loadPrepList(tx, req.tenantId, venueId)
      const line = list.lines.find(l => l.level_id === levelId && l.day === b.day)
      if (!line) throw httpError(409, 'The list has moved on since you opened it: look again', { code: 'day' })
      if (b.left == null) await tx`UPDATE work_level_venues SET count_day = NULL, count_left = NULL, counted_at = NULL, counted_by = NULL WHERE venue_id = ${venueId} AND level_id = ${levelId} AND tenant_id = ${req.tenantId}`
      else await tx`
        INSERT INTO work_level_venues (tenant_id, venue_id, level_id, count_day, count_left, counted_at, counted_by) VALUES (${req.tenantId}, ${venueId}, ${levelId}, ${b.day}, ${b.left}, now(), ${by})
        ON CONFLICT (venue_id, level_id) DO UPDATE SET count_day = EXCLUDED.count_day, count_left = EXCLUDED.count_left, counted_at = EXCLUDED.counted_at, counted_by = EXCLUDED.counted_by`
      return listFor(tx, req)
    })
  })

  app.get('/venues/:venueId/prep-levels', { preHandler: canView }, async req => {
    const access = await stockAccess(req)
    return withTenant(req.tenantId, async tx => {
      const levels = await loadLevels(tx, req.tenantId, req.params.venueId)
      const stations = await tx`SELECT id, name FROM work_stations WHERE tenant_id = ${req.tenantId} ORDER BY sort_order, lower(name), id`
      // What has to wait first, and how long: a thing to thaw with none here has no time to be taken out.
      const waits = (await loadKeeps(tx, req.tenantId)).filter(k => k.ready_after_mins > 0).map(k => ({ id: k.item_id || k.recipe_id, state: k.state, mins: k.ready_after_mins }))
      return { levels: levels.map(levelView), stations, waits, things: await loadThings(tx, req.tenantId), can_manage: access.can_manage, venue_problem: venueProblem(req, req.params.venueId) }
    })
  })

  // On its own: it reads four weeks of sales, and the list doesn't wait for it.
  app.get('/venues/:venueId/prep-levels/suggested', { preHandler: canView }, async req => withTenant(req.tenantId, async tx => ({ levels: await loadSuggested(tx, req.tenantId, req.params.venueId) })))

  app.post('/prep-levels', { preHandler: canManage }, async (req, reply) => {
    const b = LevelBody.parse(req.body || {})
    const { by } = await stockPerson(req)
    const id = await withTenant(req.tenantId, async tx => {
      const { thing, set } = await levelOf(tx, req.tenantId, b)
      if (!thing.active) throw httpError(422, thing.name + ' is switched off', { code: 'off' })
      const [row] = await savedOnce(thing.name, () => tx`INSERT INTO work_levels ${tx({ tenant_id: req.tenantId, ...set, updated_by: by })} RETURNING id`)
      return row.id
    })
    return reply.code(201).send({ id })
  })

  app.put('/prep-levels/:levelId', { preHandler: canManage }, async req => {
    const b = LevelBody.parse(req.body || {})
    const { by } = await stockPerson(req)
    return withTenant(req.tenantId, async tx => {
      await theLevel(tx, req)
      const { thing, set } = await levelOf(tx, req.tenantId, b)
      await savedOnce(thing.name, () => tx`UPDATE work_levels SET ${tx({ ...set, updated_by: by })}, updated_at = now() WHERE id = ${req.params.levelId} AND tenant_id = ${req.tenantId}`)
      return { id: req.params.levelId }
    })
  })

  app.delete('/prep-levels/:levelId', { preHandler: canManage }, async (req, reply) => {
    await withTenant(req.tenantId, async tx => {
      const [gone] = await tx`DELETE FROM work_levels WHERE id = ${req.params.levelId} AND tenant_id = ${req.tenantId} RETURNING id`
      if (!gone) throw httpError(404, 'That isn\'t on the list any more')
    })
    return reply.code(204).send()
  })

  app.put('/venues/:venueId/prep-levels/:levelId', { preHandler: canManage }, async req => {
    const b = OwnBody.parse(req.body || {})
    const { venueId, levelId } = req.params
    mustBeAt(req, venueId)
    const { by } = await stockPerson(req)
    return withTenant(req.tenantId, async tx => {
      await theLevel(tx, req)
      await tx`
        INSERT INTO work_level_venues (tenant_id, venue_id, level_id, amounts, need_at, updated_by, updated_at) VALUES (${req.tenantId}, ${venueId}, ${levelId}, ${b.amounts}::smallint[], ${b.need_at}, ${by}, now())
        ON CONFLICT (venue_id, level_id) DO UPDATE SET amounts = EXCLUDED.amounts, need_at = EXCLUDED.need_at, updated_by = EXCLUDED.updated_by, updated_at = now()`
      return oneLevel(tx, req, levelId, venueId)
    })
  })

  app.delete('/venues/:venueId/prep-levels/:levelId', { preHandler: canManage }, async req => {
    const { venueId, levelId } = req.params
    mustBeAt(req, venueId)
    const { by } = await stockPerson(req)
    return withTenant(req.tenantId, async tx => {
      await theLevel(tx, req)
      await tx`UPDATE work_level_venues SET amounts = NULL, need_at = NULL, updated_by = ${by}, updated_at = now() WHERE venue_id = ${venueId} AND level_id = ${levelId} AND tenant_id = ${req.tenantId}`
      return oneLevel(tx, req, levelId, venueId)
    })
  })
}
