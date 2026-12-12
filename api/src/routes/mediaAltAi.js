// src/routes/mediaAltAi.js — mounted at /api/ai/media
//
// Pepper writes a Media library picture's alt text (services/mediaAltAi.js).
// Under /api/ai so the longer proxy timeout for Pepper applies (rule 19).
//
//   POST /items/:id/alt-text   -> { alt_text, language }  what the picture
//        shows, in the site's language. Nothing is saved: the Media library
//        puts it in the Alt text box and the person saves it with PATCH
//        /api/media/items/:id.
//        Changing media (Website, Menus, Menu screens, Till setup or Gift
//        vouchers manage, as routes/media.js) + Pepper view, Pepper on.

import { withTenant } from '../config/db.js'
import { requireAuth, requireAnyPermission, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { pepperOn } from '../services/aiJson.js'
import { altTextFor, pictureForModel } from '../services/mediaAltAi.js'
import { mediaBytes } from '../services/printDesignSvc.js'
import { ASSISTANT_NAME } from '../../../shared/assistant.js'

const MEDIA_MANAGE = requireAnyPermission(['website', 'menus', 'screens', 'pos_setup', 'vouchers', 'email_templates'], 'manage')

export default async function mediaAltAiRoutes(app) {
  app.addHook('preHandler', requireAuth)

  app.post('/items/:id/alt-text', {
    preHandler: [MEDIA_MANAGE, requirePermission('ai_assistant', 'view')],
    config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
  }, async req => {
    if (!/^[0-9a-f-]{36}$/i.test(req.params.id)) throw httpError(404, 'Picture not found')
    const [item, site] = await withTenant(req.tenantId, async tx => [
      (await tx`
        SELECT id, url, filename, mimetype FROM media_items
         WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}`)[0],
      (await tx`SELECT language FROM tenant_site WHERE tenant_id = ${req.tenantId}`)[0],
    ])
    if (!item) throw httpError(404, 'Picture not found')
    if (!/^image\//.test(item.mimetype || '')) throw httpError(422, 'Alt text is for pictures: this is a video.')
    await pepperOn(req.tenantId)
    // The file behind the tenant's own row (never an address the browser sent).
    const bytes = await mediaBytes(item).catch(() => null)
    if (!bytes) throw httpError(422, ASSISTANT_NAME + ' couldn\'t open the picture\'s file. Try again, or upload it again.')
    const picture = await pictureForModel(bytes, item.mimetype)
    const out = await altTextFor({
      tenantId: req.tenantId, person: { sub: req.user?.sub, email: req.user?.email },
      picture, filename: item.filename, language: site?.language || null,
    })
    return { ...out, language: site?.language || null }
  })
}
