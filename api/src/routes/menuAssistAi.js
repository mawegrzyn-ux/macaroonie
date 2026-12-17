// src/routes/menuAssistAi.js (menus) — mounted at /api/ai/menu-designs
//
// Pepper writes a printed menu's words in the Menu print designer (the
// Pepper in the designers spec, 2.1). Under /api/ai/ for the five-minute
// proxy timeout (rule 19); the work is in services/menuAssistAi.js and the
// rule in shared/menuAssist.js.
//
//   POST /:menuId/words   { layout (the designer's layout, saved or not, as
//        POST /api/menus/:id/designs takes it), scope: 'block' | 'design',
//        block_id (a text or footer block's id, for 'block'), fill_empty
//        (Also fill empty boxes, for 'design'), brief (1 to 500 characters) }
//        -> { proposal: { layout }, changed, notes, problems }
//        Nothing is saved: the designer loads the proposal into its layout
//        as unsaved changes and only its Save stores it. A new design not
//        yet saved can ask: the address names the menu, never a design.
//        Menus Manage + Pepper View, then Pepper on for the group
//        (pepperOn(): 503 without the AI key, 403 when off). The menu (a 404
//        for another tenant's or a bad id), its draft as the print shows it
//        and the group's tag labels are read in the tenant's transaction;
//        the model is called after it ends. 10 asks a minute. 400 a bad body
//        or an empty brief; 422 a block that is no text or footer, too many
//        words to write in one go, nothing to write, nothing changed, or the
//        model's own refusal or a cut-off answer; 429 the allowance; 502 an
//        unreadable answer; 503 the model busy.

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { pepperOn } from '../services/aiJson.js'
import { writeMenuWords } from '../services/menuAssistAi.js'
import { LayoutBody, loadPrintMenu, menuOf } from './menus.js'
import { ASSIST_SCOPES } from '../../../shared/menuAssist.js'
import { BRIEF_MAX } from '../../../shared/pepperAssist.js'
import { ASSISTANT_NAME } from '../../../shared/assistant.js'

const AssistBody = z.object({
  layout:     LayoutBody,
  scope:      z.enum([...ASSIST_SCOPES]),
  block_id:   z.string().max(64).nullable().optional(),
  fill_empty: z.boolean().optional(),
  brief:      z.string().max(BRIEF_MAX),
})

export default async function menuAssistAiRoutes(app) {
  app.addHook('preHandler', requireAuth)

  app.post('/:menuId/words', {
    preHandler: [requirePermission('menus', 'manage'), requirePermission('ai_assistant', 'view')],
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, async req => {
    const body = AssistBody.parse(req.body ?? {})
    if (!body.brief.trim()) throw httpError(400, 'Say what ' + ASSISTANT_NAME + ' should write.')
    if (body.scope === 'block' && !body.block_id) throw httpError(400, 'Say which block.')
    const { menu, tagLabels } = await withTenant(req.tenantId, async tx => {
      const m = await menuOf(tx, req.tenantId, req.params.menuId)
      const menu = await loadPrintMenu(tx, m.id, req.tenantId)
      if (!menu) throw httpError(404, 'Menu not found')
      const tags = await tx`
        SELECT label FROM menu_dietary_tags WHERE tenant_id = ${req.tenantId} ORDER BY label, id
      `
      return { menu, tagLabels: tags.map(t => t.label) }
    })
    await pepperOn(req.tenantId)
    // The layout goes back as it was sent, with only the written words in
    // (rule 13); the parse above checks it is one the designer could save.
    return writeMenuWords({
      tenantId: req.tenantId, person: { sub: req.user?.sub, email: req.user?.email },
      menu, tagLabels, layout: req.body.layout, body,
    })
  })
}
