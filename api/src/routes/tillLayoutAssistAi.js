// src/routes/tillLayoutAssistAi.js (till), mounted at /api/ai/till-layouts
//
// Pepper writes a till layout's words in the till layout designer (the Pepper
// in the designers spec, 2.3). Under /api/ai/ for the five-minute proxy
// timeout (rule 19); the work is in services/tillLayoutAssistAi.js.
//
//   POST /:id/words   { name, layout (the designer's draft, saved or not, as
//        PUT /api/pos/till-layouts/:id takes it), venue_id (the venue picked
//        at the top, whose till setup names the buttons; null for none),
//        scope: 'layout' | 'zone', zone_id (for 'zone'), brief (1 to 500
//        characters), fill_empty (write empty boxes too) }
//        -> { proposal: { layout }, changed, notes, problems, warnings }
//        Nothing is saved: the designer loads the proposal into its draft as
//        unsaved changes and only its Save stores it.
//        Store tech Manage + Pepper View; then the body (400); then the
//        layout is the company's (ownLayoutRow(), else 404) and so is the
//        venue (ownVenue(), else 404; refuseOtherTenantsVenues already
//        refuses another group's); then Pepper on for the group (pepperOn():
//        503 without the AI key, 403 when off). The names are read in the
//        tenant's transaction; the model is called after it ends.
//        10 asks a minute. 400 a bad body or an empty brief; 422 a zone with
//        no words, only empty boxes without the tick, too many words to
//        write in one go, nothing changed, or the model's own refusal or a
//        cut-off answer; 429 the allowance; 502 an unreadable answer; 503 the
//        model busy.
//
// The address takes :id (guard rail 17): the cross-tenant sweep tries every
// id with it.

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { pepperOn } from '../services/aiJson.js'
import { ownVenue } from '../services/posSvc.js'
import { tillNames, writeTillWords } from '../services/tillLayoutAssistAi.js'
import { Layout, ownLayoutRow } from './tillLayouts.js'
import { normaliseTillLayout } from '../../../shared/pos/tillLayout.js'
import { ASSIST_SCOPES } from '../../../shared/pos/tillLayoutAssist.js'
import { BRIEF_MAX } from '../../../shared/pepperAssist.js'
import { ASSISTANT_NAME } from '../../../shared/assistant.js'

const UUID = z.string().uuid()
const AssistBody = z.object({
  name:       z.string().max(60).optional(),
  layout:     Layout,
  venue_id:   UUID.nullable().optional(),
  scope:      z.enum([...ASSIST_SCOPES]),
  zone_id:    z.string().max(24).nullable().optional(),
  brief:      z.string().max(BRIEF_MAX),
  fill_empty: z.boolean().optional(),
})

export default async function tillLayoutAssistAiRoutes(app) {
  app.addHook('preHandler', requireAuth)

  app.post('/:id/words', {
    preHandler: [requirePermission('pos_setup', 'manage'), requirePermission('ai_assistant', 'view')],
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, async req => {
    const id = UUID.parse(req.params.id)
    const body = AssistBody.parse(req.body ?? {})
    if (!body.brief.trim()) throw httpError(400, 'Say what ' + ASSISTANT_NAME + ' should write.')
    if (body.scope === 'zone' && !body.zone_id) throw httpError(400, 'Say which zone.')
    const venueId = body.venue_id || null
    const { row, names, tagLabels } = await withTenant(req.tenantId, async tx => {
      const row = await ownLayoutRow(tx, req.tenantId, id)
      if (venueId) await ownVenue(tx, req.tenantId, venueId)
      return { row, ...(await tillNames(tx, req.tenantId, venueId)) }
    })
    await pepperOn(req.tenantId)
    return writeTillWords({
      tenantId: req.tenantId, person: { sub: req.user?.sub, email: req.user?.email },
      name: body.name?.trim() || row.name, layout: normaliseTillLayout(body.layout), names, tagLabels, body,
    })
  })
}
