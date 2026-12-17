// src/routes/kioskAssistAi.js (kiosk) — mounted at /api/ai/kiosk-designs
//
// Pepper writes a kiosk design's words in the Kiosk designer (the Pepper in
// the designers spec, 2.2). Under /api/ai/ for the five-minute proxy timeout
// (rule 19); the work is in services/kioskAssistAi.js.
//
//   POST /:id/words   { name, settings (the designer's draft, saved or not,
//        as PUT /api/pos/kiosk-designs/:id takes it), scope: 'box' | 'design',
//        box (the box's path, for 'box': 'headline', 'type:<order type id>'),
//        brief (1 to 500 characters), fill_empty (the whole design: fill
//        empty boxes too) }
//        -> { proposal: { settings }, changed: [{ ref, path, name, translations }],
//             notes, problems }
//        Nothing is saved: the designer loads the proposal into its draft as
//        unsaved changes and only its Save stores it.
//        Store tech Manage + Pepper View, then the body (400: a bad body, an
//        empty brief, no box for 'box', a draft past DESIGN_CHARS_MAX), then
//        the design is the group's (404), then Pepper on for the group
//        (pepperOn(): 503 without the AI key, 403 when off); the model is
//        called after the transaction ends. 10 asks a minute. 422 a box that
//        isn't one, no box to write, too many words for one go, nothing
//        changed, or the model's own refusal or a cut-off answer; 429 the
//        allowance; 502 an unreadable answer; 503 the model busy.

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { pepperOn } from '../services/aiJson.js'
import { kioskWordsTarget, writeKioskWords } from '../services/kioskAssistAi.js'
import { ASSIST_SCOPES, DESIGN_CHARS_MAX } from '../../../shared/kioskAssist.js'
import { BRIEF_MAX } from '../../../shared/pepperAssist.js'
import { ASSISTANT_NAME } from '../../../shared/assistant.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const AssistBody = z.object({
  name:       z.string().max(200).optional(),
  settings:   z.record(z.any()),
  scope:      z.enum([...ASSIST_SCOPES]),
  box:        z.string().max(120).nullable().optional(),
  brief:      z.string().max(BRIEF_MAX),
  fill_empty: z.boolean().optional(),
})

export default async function kioskAssistAiRoutes(app) {
  app.addHook('preHandler', requireAuth)

  app.post('/:id/words', {
    preHandler: [requirePermission('pos_setup', 'manage'), requirePermission('ai_assistant', 'view')],
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, async req => {
    const body = AssistBody.parse(req.body ?? {})
    if (!body.brief.trim()) throw httpError(400, 'Say what ' + ASSISTANT_NAME + ' should write.')
    if (body.scope === 'box' && !body.box) throw httpError(400, 'Say which box.')
    if (JSON.stringify(body.settings).length > DESIGN_CHARS_MAX) throw httpError(400, 'This design is too big to send.')
    if (!UUID.test(req.params.id)) throw httpError(404, 'Kiosk design not found')
    const target = await withTenant(req.tenantId, tx => kioskWordsTarget(tx, req.tenantId, req.params.id, body))
    await pepperOn(req.tenantId)
    return writeKioskWords({
      tenantId: req.tenantId, person: { sub: req.user?.sub, email: req.user?.email }, target, body,
    })
  })
}
