// src/routes/forecastAi.js
//
// Pepper's words on the sales forecast (step F5; docs/FORECAST.md 5.10 and
// 6.3), mounted at /api/ai/forecast by src/areas/forecast.js: under /api/ai/
// for the five-minute proxy timeout (rule 19). The work is in
// services/forecastNotesSvc.js. Both need Forecast Use, a channel the person
// may see (mustSeeSales, 403 code 'sales'), the venue as the caller's, and
// Pepper on for the group (pepperOn(): 503 without the AI key, 403 when off);
// the model call checks the month's allowance and the person's daily share
// (429 with the words to show).
//
//   POST /venues/:venueId/weeks/:weekStart/notes    Ask Pepper (writes the notes again)   Use
//        Only for someone who sees every channel the venue has: the notes are
//        written from the whole day's takings (decision D5), else 403 code
//        'channels'. Keeps the notes, makes Pepper's figures again so the kept
//        adjustments are its judgement step, and answers { week } as the
//        week's GET does.
//   POST /venues/:venueId/weeks/:weekStart/review   Ask Pepper about my forecast         Use
//        { cells: [{ span, day, part_id, channel, amount_pence }] }, the
//        draft (saved or not), as the week's PUT takes it; the person's
//        channels only count. Changes no figure. Answers { review } (the
//        stored review as notesView() shows it).

import { z } from 'zod'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { requireOwnVenue } from '../middleware/venue.js'
import { httpError } from '../middleware/error.js'
import { withTenant } from '../config/db.js'
import { pepperOn } from '../services/aiJson.js'
import { writeNotes, reviewWeek } from '../services/forecastNotesSvc.js'
import { venueChannels, seesEvery, notesView } from '../services/salesForecastSvc.js'
import { mustSeeSales, mondayParam, personName, weekAnswer } from './salesForecast.js'

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/)
const Cell = z.object({
  span: z.enum(['day', 'part', 'week']),
  day: Day,
  part_id: z.string().uuid().nullable().optional(),
  channel: z.string().min(1).max(20),
  amount_pence: z.number().int().min(0).max(1_000_000_000),
})
const ReviewBody = z.object({ cells: z.array(Cell).max(2000) })

export default async function forecastAiRoutes(app) {
  app.addHook('preHandler', requireAuth)
  const use = [requirePermission('forecast', 'use'), requireOwnVenue('venueId'), mustSeeSales]
  const limit = { rateLimit: { max: 10, timeWindow: '1 minute' } }
  const person = req => ({ sub: req.user?.sub, email: req.user?.email })

  app.post('/venues/:venueId/weeks/:weekStart/notes', { preHandler: use, config: limit }, async req => {
    const weekStart = mondayParam(req.params.weekStart)
    const has = await withTenant(req.tenantId, tx => venueChannels(tx, req.tenantId, [req.params.venueId]))
    if (!seesEvery(req.salesChannels, has[req.params.venueId] || ['till', 'online'])) {
      throw httpError(403, 'Pepper\'s notes are written from every channel this venue sells through: they need view of all of them', { code: 'channels' })
    }
    await pepperOn(req.tenantId)
    const byName = await personName(req)
    await writeNotes(req.tenantId, req.params.venueId, weekStart, { person: person(req), byName })
    return { week: await weekAnswer(req, weekStart) }
  })

  app.post('/venues/:venueId/weeks/:weekStart/review', { preHandler: use, config: limit }, async req => {
    const weekStart = mondayParam(req.params.weekStart)
    const body = ReviewBody.parse(req.body ?? {})
    await pepperOn(req.tenantId)
    const byName = await personName(req)
    const row = await reviewWeek(req.tenantId, req.params.venueId, weekStart, {
      cells: body.cells, channels: req.salesChannels, seesBookings: req.seesBookings, seesLocalInfo: req.seesLocalInfo, person: person(req), byName,
    })
    return { review: notesView(row, { every: row.body?.seen === 'every', channels: req.salesChannels }) }
  })
}
