// src/routes/work.js
//
// How we work, /api/work (migration 444, docs/PROCESS_FLOWS.md 12.1): the
// group's stations, and the steps of each recipe and of its own processes.
// Everything is read and written through services/workSvc.js.
//
//   GET    /stations            the stations in order, how many processes use each, the
//                               list's version; the names kitchen screens have, to start from
//   PUT    /stations            { stations: [{ id?, name, type, colour }], version }: the whole
//                               list. 409 stale; 409 in_use names what uses one left out
//   GET    /stations/:workStationId   one station's own page (what it is for, its kit, always
//                               and never), its version, and everything with a step there
//   PUT    /stations/:workStationId   { about, picture, kit, always, never, version }: the whole
//                               page. 409 stale
//   GET    /                    every recipe and own process with its times, and the stations
//   GET    /recipes/:recipeId   one recipe's steps with its ingredients and typed method
//   PUT    /recipes/:recipeId   { doc, status, version }: the whole process (version null: the
//                               first). 409 stale; 422 not_ready keeps it a draft
//   DELETE /recipes/:recipeId   its steps, never the recipe
//   POST   /own                 { name, doc, status }: a process with no recipe
//   GET    /own/:workId         one
//   PUT    /own/:workId         { name, doc, status, version }
//   DELETE /own/:workId
//
// Reading needs Recipes View (the kitchen's recipe book), changing Recipes Manage.

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { permissionAtLeast } from '../config/modules.js'
import { requireAuth, requirePermission, permissionLevels } from '../middleware/auth.js'
import { kitchenNames, loadStations, saveStations, loadStationPage, saveStationPage, loadWorks, loadWork, saveWork, deleteWork } from '../services/workSvc.js'
import { PAGE_LIMITS } from '../../../shared/work/book.js'
import { LIMITS, STATION_TYPE_KEYS, STATION_COLOUR_KEYS, STEP_KIND_KEYS, isStepId, isTakesKey } from '../../../shared/work/steps.js'

const canView = requirePermission('recipes', 'view')
const canManage = requirePermission('recipes', 'manage')
const uuid = z.string().uuid()
const by = req => req.user?.email ?? req.user?.sub ?? null

const StationsBody = z.object({
  stations: z.array(z.object({
    id: uuid.nullable().optional(),
    name: z.string().trim().min(1, 'Give every station a name').max(LIMITS.stationName),
    type: z.enum(STATION_TYPE_KEYS),
    colour: z.enum(STATION_COLOUR_KEYS).optional(),
  }).strict()).max(LIMITS.stations, 'At most ' + LIMITS.stations + ' stations'),
  version: z.string().max(40),
}).strict()

// A picture of the group's Media by its address (the service checks that it is), or none.
const Picture = z.string().min(1).max(1000).nullable()
const Lines = z.array(z.string().trim().min(1).max(PAGE_LIMITS.rule)).max(PAGE_LIMITS.rules, 'At most ' + PAGE_LIMITS.rules + ' lines')
const PageBody = z.object({
  about: z.string().trim().max(PAGE_LIMITS.about),
  picture: Picture,
  kit: z.array(z.object({ name: z.string().trim().min(1, 'Say what the tool is').max(PAGE_LIMITS.kitName), note: z.string().trim().max(PAGE_LIMITS.kitNote) }).strict()).max(PAGE_LIMITS.kit, 'At most ' + PAGE_LIMITS.kit + ' tools'),
  always: Lines,
  never: Lines,
  version: z.string().max(40),
}).strict()

const StepId = z.string().refine(isStepId, 'An id of letters and digits')
// Nobody knows is null, never left out: a caller that forgets a time would empty it.
const Secs = z.number().int().min(0).max(LIMITS.secs, 'A time is at most seven days').nullable()
const Doc = z.object({
  parts: z.array(z.object({
    id: StepId,
    name: z.string().trim().max(LIMITS.partName),
    together: z.boolean(),
    steps: z.array(z.object({
      id: StepId,
      kind: z.enum(STEP_KIND_KEYS),
      station_id: uuid.nullable(),
      words: z.string().trim().max(LIMITS.words),
      hands_secs: Secs,
      wait_secs: Secs,
      takes: z.array(z.string().refine(isTakesKey, 'An item or a prep recipe')).max(LIMITS.takes),
      picture: Picture,
    }).strict()).max(LIMITS.steps),
  }).strict()).min(1).max(LIMITS.parts),
}).strict()
const Status = z.enum(['draft', 'live'])
const Name = z.string().trim().min(1, 'Give it a name').max(LIMITS.processName)
const RecipeBody = z.object({ doc: Doc, status: Status, version: uuid.nullable() }).strict()
const OwnNew = z.object({ name: Name, doc: Doc, status: Status }).strict()
const OwnBody = z.object({ name: Name, doc: Doc, status: Status, version: uuid }).strict()

const can = async req => ({ manage: permissionAtLeast((await permissionLevels(req, ['recipes'])).recipes, 'manage') })

export default async function workRoutes(app) {
  app.addHook('preHandler', requireAuth)
  const inGroup = (req, fn) => withTenant(req.tenantId, tx => fn(tx, req.tenantId))

  app.get('/stations', { preHandler: canView }, async req => {
    const c = await can(req)
    return inGroup(req, async (tx, t) => ({ ...await loadStations(tx, t), kitchen_names: await kitchenNames(tx, t), can: c }))
  })
  app.put('/stations', { preHandler: canManage }, async req => {
    const b = StationsBody.parse(req.body || {})
    return inGroup(req, (tx, t) => saveStations(tx, t, b, by(req)))
  })
  const station = req => uuid.parse(req.params.workStationId)
  app.get('/stations/:workStationId', { preHandler: canView }, async req => {
    const id = station(req), c = await can(req)
    return inGroup(req, async (tx, t) => ({ ...await loadStationPage(tx, t, id), can: c }))
  })
  app.put('/stations/:workStationId', { preHandler: canManage }, async req => {
    const id = station(req), b = PageBody.parse(req.body || {})
    return { ...await inGroup(req, (tx, t) => saveStationPage(tx, t, id, b, by(req))), can: { manage: true } }
  })

  app.get('/', { preHandler: canView }, async req => {
    const c = await can(req)
    return inGroup(req, async (tx, t) => ({ ...await loadWorks(tx, t), can: c }))
  })

  const one = (path, which) => {
    app.get(path, { preHandler: canView }, async req => {
      const id = which(req), c = await can(req)
      return inGroup(req, async (tx, t) => ({ ...await loadWork(tx, t, id), can: c }))
    })
    app.delete(path, { preHandler: canManage }, async req => {
      const id = which(req)
      return inGroup(req, (tx, t) => deleteWork(tx, t, id))
    })
  }
  const recipe = req => ({ recipeId: uuid.parse(req.params.recipeId) })
  const own = req => ({ workId: uuid.parse(req.params.workId) })
  one('/recipes/:recipeId', recipe)
  one('/own/:workId', own)

  app.put('/recipes/:recipeId', { preHandler: canManage }, async req => {
    const id = recipe(req), b = RecipeBody.parse(req.body || {})
    return { ...await inGroup(req, (tx, t) => saveWork(tx, t, id, b, by(req))), can: { manage: true } }
  })
  app.put('/own/:workId', { preHandler: canManage }, async req => {
    const id = own(req), b = OwnBody.parse(req.body || {})
    return { ...await inGroup(req, (tx, t) => saveWork(tx, t, id, b, by(req))), can: { manage: true } }
  })
  app.post('/own', { preHandler: canManage }, async (req, reply) => {
    const b = OwnNew.parse(req.body || {})
    const out = await inGroup(req, (tx, t) => saveWork(tx, t, {}, b, by(req)))
    return reply.code(201).send({ ...out, can: { manage: true } })
  })
}
