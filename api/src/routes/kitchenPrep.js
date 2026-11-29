// src/routes/kitchenPrep.js
//
// Prep times (migration 323, kds_prep_times; Store tech > Kitchen screens >
// Prep times, and a Finish together Sleeper's editor), /api/pos:
//
//   GET  /venues/:venueId/prep-times         the prep stations, the dishes, each
//                                            time learned, set and used, the dishes
//                                            each station and each Sleeper gets
//                                            (prepTimesView() in services/kitchenSvc.js)
//   PUT  /venues/:venueId/prep-times         { times: [{ station_id, item_id, set_secs }] }
//                                            times typed by a person (null clears one);
//                                            only the pairs sent change
//   POST /venues/:venueId/prep-times/learn   learn the venue's times again now from
//                                            its kitchen dish times (the
//                                            kitchen-prep-times job does it every night)
//
// The same module as the kitchen stations (pos_setup: view to read, manage
// to change). A time changed here counts for dishes fired after it: how long
// a Sleeper holds a dish is decided when it is fired and kept on it. Every
// query filters tenant_id itself; the reply is sent after the transaction.

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { ownVenue } from '../services/posSvc.js'
import { prepTimesView, savePrepTimes, learnPrepTimes } from '../services/kitchenSvc.js'
import { PREP_SECS_MAX } from '../../../shared/pos/kitchen.js'

const UUID = z.string().uuid()
const canView = requirePermission('pos_setup', 'view')
const canManage = requirePermission('pos_setup', 'manage')

const PrepTimesBody = z.object({
  times: z.array(z.object({
    station_id: UUID,
    item_id: UUID,
    set_secs: z.number().int().min(0).max(PREP_SECS_MAX).nullable(),
  })).min(1).max(500)
    .refine(list => new Set(list.map(t => t.station_id + '|' + t.item_id)).size === list.length, { message: 'A dish is in the list twice for one station' }),
})

export default async function kitchenPrepRoutes(app) {
  app.addHook('preHandler', requireAuth)

  app.get('/venues/:venueId/prep-times', { preHandler: canView }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const view = await withTenant(req.tenantId, async tx => {
      await ownVenue(tx, req.tenantId, venueId)
      return prepTimesView(tx, req.tenantId, venueId)
    })
    return view
  })

  app.put('/venues/:venueId/prep-times', { preHandler: canManage }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const { times } = PrepTimesBody.parse(req.body)
    const view = await withTenant(req.tenantId, async tx => {
      await ownVenue(tx, req.tenantId, venueId)
      await savePrepTimes(tx, req.tenantId, venueId, times, req.user?.email ?? null)
      return prepTimesView(tx, req.tenantId, venueId)
    })
    return view
  })

  app.post('/venues/:venueId/prep-times/learn', { preHandler: canManage }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const out = await withTenant(req.tenantId, async tx => {
      await ownVenue(tx, req.tenantId, venueId)
      const learned = await learnPrepTimes(tx, req.tenantId, venueId)
      return { learned, view: await prepTimesView(tx, req.tenantId, venueId) }
    })
    return { ...out.view, learned: out.learned }
  })
}
