// src/routes/usage.js
//
// The usage record (migration 270, services/usageRecord.js), mounted at
// /api/usage. Open to everyone signed in to a group: each person only ever
// adds to their own record, and reads back only their own recent pages.
// Everything else read from it is the report builder's (the subjects in
// reports/catalogue/usage.js) and Home's suggestions (services/suggestions.js).
//
//   POST /events   { events: [{ kind: 'page', path, at }
//                             | { kind: 'search', query, results, pepper, picked, path, at }
//                             | { kind: 'suggestion', rule, act, path, at }] }
//                  at most 50 a batch; events that say nothing are dropped,
//                  never refused, so a page never has to care -> 204
//   GET /recent    the caller's own pages of the last 30 days, newest first,
//                  each once, at most 20, without Home, the phone pages and
//                  addresses with an id (recentPaths()) -> { paths: [...] }.
//                  The search window's Recent chips (components/layout/AskBar.jsx),
//                  which keep only the pages in the person's menu.

import { z } from 'zod'
import { requireAuth } from '../middleware/auth.js'
import { FREE } from '../middleware/sharedDevice.js'
import { httpError } from '../middleware/error.js'
import { recordUsage, recentPaths, MAX_EVENTS } from '../services/usageRecord.js'

// The shape only: each event is cleaned (or dropped) by usageRow().
const Body = z.object({ events: z.array(z.record(z.unknown())).max(MAX_EVENTS) })

export default async function usageRoutes(app) {
  app.addHook('preHandler', requireAuth)

  app.post('/events', { config: { rateLimit: { max: 120, timeWindow: '1 minute' }, sharedDevice: FREE } }, async (req, reply) => {
    if (!req.tenantId) throw httpError(400, 'Choose a restaurant group first')
    const { events } = Body.parse(req.body ?? {})
    await recordUsage(req.tenantId, req.user.sub, events)
    return reply.code(204).send()
  })

  app.get('/recent', { config: { rateLimit: { max: 120, timeWindow: '1 minute' }, sharedDevice: FREE } }, async (req, reply) => {
    if (!req.tenantId) throw httpError(400, 'Choose a restaurant group first')
    const paths = await recentPaths(req.tenantId, req.user.sub)
    return reply.send({ paths })
  })
}
