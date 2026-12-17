// src/routes/screenAssistAi.js (screens), mounted at /api/ai/screen-designs
//
// Pepper writes a menu screen board's words in the board designer (the Pepper
// in the designers spec, 2.4). Under /api/ai/ for the five-minute proxy
// timeout (rule 19); the work is in services/screenAssistAi.js.
//
//   POST /:id/words   { name, width, height, layout (the designer's draft,
//        saved or not, as PUT /api/screens/designs/:id takes it), version
//        ('live' | 'draft': the menus the designer shows), scope: 'board' |
//        'block', block_id (for 'block'), brief (1 to 500 characters),
//        fill_empty (write empty boxes too) }
//        -> { proposal: { layout }, changed, notes, problems: [] }
//        Nothing is saved: the designer loads the proposal into its draft as
//        unsaved changes and only its Save stores it.
//        Menu screens Manage + Pepper View; then the body (400; 413 past the
//        save's size); then the board is the group's (else 404, with nothing
//        read and no model call); then Pepper on for the group (pepperOn():
//        503 without the AI key, 403 when off). The menus and names are read
//        in the tenant's transaction; the model is called after it ends.
//        10 asks a minute. 400 a bad body or an empty brief; 422 a block with
//        no words Pepper writes, only empty boxes without the tick, too many
//        words to write in one go, nothing changed, or the model's own
//        refusal or a cut-off answer; 429 the allowance; 502 an unreadable
//        answer; 503 the model busy.
//
// The address takes :id (guard rail 17): the cross-tenant sweep tries every
// id with it.

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { pepperOn } from '../services/aiJson.js'
import { boardNames, writeBoardWords } from '../services/screenAssistAi.js'
import { SIZE, LayoutBody, MAX_LAYOUT_BYTES } from './screens.js'
import { normalizeBoard } from '../../../shared/screenLayout.js'
import { ASSIST_SCOPES } from '../../../shared/screenAssist.js'
import { BRIEF_MAX } from '../../../shared/pepperAssist.js'
import { ASSISTANT_NAME } from '../../../shared/assistant.js'

const UUID = z.string().uuid()
const AssistBody = z.object({
  name:       z.string().trim().min(1).max(120),
  width:      SIZE,
  height:     SIZE,
  layout:     LayoutBody,
  version:    z.enum(['live', 'draft']).default('live'),
  scope:      z.enum([...ASSIST_SCOPES]),
  block_id:   z.string().max(40).nullable().optional(),
  brief:      z.string().max(BRIEF_MAX),
  fill_empty: z.boolean().optional(),
})

export default async function screenAssistAiRoutes(app) {
  app.addHook('preHandler', requireAuth)

  app.post('/:id/words', {
    preHandler: [requirePermission('screens', 'manage'), requirePermission('ai_assistant', 'view')],
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    bodyLimit: 2_000_000,
  }, async req => {
    const id = UUID.parse(req.params.id)
    const body = AssistBody.parse(req.body ?? {})
    if (!body.brief.trim()) throw httpError(400, 'Say what ' + ASSISTANT_NAME + ' should write.')
    if (body.scope === 'block' && !body.block_id) throw httpError(400, 'Say which block.')
    if (JSON.stringify(body.layout).length > MAX_LAYOUT_BYTES) throw httpError(413, 'This board is too big: remove some blocks')
    // As the save stores it and the renderer reads it (WORD_LIMITS included).
    const layout = normalizeBoard(body.layout, body.width, body.height)
    const names = await withTenant(req.tenantId, async tx => {
      const [row] = await tx`SELECT id FROM screen_designs WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      if (!row) throw httpError(404, 'Board not found')
      return boardNames(tx, req.tenantId, layout, body.version)
    })
    await pepperOn(req.tenantId)
    return writeBoardWords({
      tenantId: req.tenantId, person: { sub: req.user?.sub, email: req.user?.email },
      name: body.name, layout, ...names, body,
    })
  })
}
