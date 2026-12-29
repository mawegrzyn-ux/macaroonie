// src/routes/sceneReadAi.js (scene): mounted at /api/ai/scene
//
// Pepper reads a picture for the store designer (docs/RESTAURANT_SCENE.md 20).
// Under /api/ai/ for the five-minute proxy timeout (rule 19); the work is in
// services/sceneReadAi.js. Store tech Manage and Pepper View; Pepper on for the
// group (pepperOn(): 503 without the AI key, 403 when off). Nothing is saved.
//
//   POST /finish   { on: 'floor' | 'wall', wide, tall (millimetres of the piece), colours:
//        [{ colour: '#rrggbb', share }], picture (the piece laid flat, base64: a photo, up to 3 MB) }
//        -> { look (a finish, or null), what, differs, fits: 'good' | 'near' | 'poor' }
//        422 a picture that can't be read, or the model's refusal; 429 the
//        allowance; 502 an unreadable answer; 503 the model busy. 10 a minute.

import { z } from 'zod'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { pepperOn } from '../services/aiJson.js'
import { pictureForModel } from '../services/mediaAltAi.js'
import { MAX_COLOURS, matchFinish } from '../services/sceneReadAi.js'

const MAX_PICTURE = 4 * 1024 * 1024 // as base64: 3 MB
const Picture = z.string().min(8).max(MAX_PICTURE).regex(/^[A-Za-z0-9+/]+={0,2}$/, 'The photo didn\'t arrive whole')

const FinishBody = z.object({
  on: z.enum(['floor', 'wall']),
  wide: z.number().min(20).max(20000),
  tall: z.number().min(20).max(20000),
  colours: z.array(z.object({ colour: z.string().regex(/^#[0-9a-f]{6}$/i), share: z.number().min(0).max(1) })).min(1).max(MAX_COLOURS),
  picture: Picture,
}).strict()

export default async function sceneReadAiRoutes(app) {
  app.addHook('preHandler', requireAuth)
  const canRead = [requirePermission('pos_setup', 'manage'), requirePermission('ai_assistant', 'view')]
  const person = req => ({ sub: req.user?.sub, email: req.user?.email })

  app.post('/finish', {
    bodyLimit: MAX_PICTURE + 16 * 1024, preHandler: canRead, config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, async req => {
    const { picture, ...piece } = FinishBody.parse(req.body ?? {})
    await pepperOn(req.tenantId)
    const seen = await pictureForModel(Buffer.from(picture, 'base64'))
    if (!seen) throw httpError(422, 'That photo couldn\'t be read. Try it as a JPG or PNG.')
    return matchFinish({ tenantId: req.tenantId, person: person(req), picture: seen, ...piece })
  })
}
