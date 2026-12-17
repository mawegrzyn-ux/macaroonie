// src/routes/emailAssistAi.js (emails) — mounted at /api/ai/email-templates
//
// Pepper writes a guest email's words in the email designer (the Pepper
// assist spec 7.3, 7.4 and 7.5.3). Under /api/ai/ for the five-minute proxy
// timeout (rule 19); the work is in services/emailAssistAi.js.
//
//   POST /words   { venue_id, kind, subject, preheader, design (the designer's
//        draft, saved or not, as PUT /api/email-templates/designs takes it),
//        scope: 'block' | 'email', block_id (a text or footer block's id, for
//        'block'), brief (1 to 500 characters) }
//        -> { proposal: { subject, preheader, design }, changed, notes, problems }
//        Nothing is saved: the designer loads the proposal into its draft as
//        unsaved changes and only its Save stores it.
//        Guest emails Manage + Pepper View, then Pepper on for the group
//        (pepperOn(): 503 without the AI key, 403 when off). The kind, the
//        venue (the tenant's, none for a group-only kind) and the brand are
//        read in the tenant's transaction by draftTarget(), the designer's
//        own checks (a 404 for another tenant's venue, 422 { error, problems }
//        for the kind or the venue); the model is called after it ends.
//        10 asks a minute. 400 a bad body or an empty brief; 422 a block
//        that is no text or footer, too many words to write in one go,
//        nothing changed, or the model's own refusal or a cut-off answer;
//        429 the allowance; 502 an unreadable answer; 503 the model busy.

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { pepperOn } from '../services/aiJson.js'
import { writeWords } from '../services/emailAssistAi.js'
import { Draft, draftTarget, guarded } from './emailTemplates.js'
import { ASSIST_SCOPES } from '../../../shared/emailAssist.js'
import { BRIEF_MAX } from '../../../shared/pepperAssist.js'
import { ASSISTANT_NAME } from '../../../shared/assistant.js'

const AssistBody = z.object({
  ...Draft,
  scope:    z.enum([...ASSIST_SCOPES]),
  block_id: z.string().max(80).nullable().optional(),
  brief:    z.string().max(BRIEF_MAX),
})

export default async function emailAssistAiRoutes(app) {
  app.addHook('preHandler', requireAuth)

  app.post('/words', {
    preHandler: [requirePermission('email_templates', 'manage'), requirePermission('ai_assistant', 'view')],
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, guarded(async req => {
    const body = AssistBody.parse(req.body ?? {})
    if (!body.brief.trim()) throw httpError(400, 'Say what ' + ASSISTANT_NAME + ' should write.')
    if (body.scope === 'block' && !body.block_id) throw httpError(400, 'Say which block.')
    const { kind, venue, brand } = await withTenant(req.tenantId, tx => draftTarget(tx, req.tenantId, body))
    await pepperOn(req.tenantId)
    return writeWords({
      tenantId: req.tenantId, person: { sub: req.user?.sub, email: req.user?.email },
      kind, venue, brand, body,
    })
  }))
}
