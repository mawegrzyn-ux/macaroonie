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
//   POST /thing    { picture (a photo, as above), what (what they call it), on ('floor' | 'top' |
//        'wall' | 'ceiling', or null), wide, deep, high (millimetres, null when not known), again?:
//        { made (what came back before), change (in words), drawn (a picture of it as drawn) } }
//        -> { name, thing (for the designer's list, or null), closest ({ key, size, z, look? } of the
//        list's own, or null), differs }. The picture may take two minutes to answer. 6 a minute.
//   Both: 422 a picture that can't be read, or the model's refusal; 429 the
//        allowance; 502 an unreadable answer; 503 the model busy. The first 10 a minute.

import { z } from 'zod'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { pepperOn } from '../services/aiJson.js'
import { pictureForModel } from '../services/mediaAltAi.js'
import { MAX_COLOURS, buildThing, matchFinish } from '../services/sceneReadAi.js'
import { MADE_ON, isMade } from '../../../shared/scene/made.js'

const MAX_PICTURE = 4 * 1024 * 1024 // as base64: 3 MB
const Picture = z.string().min(8).max(MAX_PICTURE).regex(/^[A-Za-z0-9+/]+={0,2}$/, 'The photo didn\'t arrive whole')

const FinishBody = z.object({
  on: z.enum(['floor', 'wall']),
  wide: z.number().min(20).max(20000),
  tall: z.number().min(20).max(20000),
  colours: z.array(z.object({ colour: z.string().regex(/^#[0-9a-f]{6}$/i), share: z.number().min(0).max(1) })).min(1).max(MAX_COLOURS),
  picture: Picture,
}).strict()

const Size = z.number().min(20).max(12000).nullable()
const ThingBody = z.object({
  picture: Picture,
  what: z.string().max(120).default(''),
  on: z.enum(MADE_ON).nullable(),
  wide: Size, deep: Size, high: Size,
  again: z.object({ made: z.custom(isMade, 'Send what was built before'), change: z.string().trim().min(1).max(400), drawn: Picture.nullable() }).strict().optional(),
}).strict().refine(b => b.wide || b.high || b.deep, 'Type at least one of its sizes')

/** A picture as the model takes one; a 422 in words when it can't be read. */
async function seen(picture) {
  const p = await pictureForModel(Buffer.from(picture, 'base64'))
  if (!p) throw httpError(422, 'That photo couldn\'t be read. Try it as a JPG or PNG.')
  return p
}

export default async function sceneReadAiRoutes(app) {
  app.addHook('preHandler', requireAuth)
  const canRead = [requirePermission('pos_setup', 'manage'), requirePermission('ai_assistant', 'view')]
  const person = req => ({ sub: req.user?.sub, email: req.user?.email })

  app.post('/finish', {
    bodyLimit: MAX_PICTURE + 16 * 1024, preHandler: canRead, config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, async req => {
    const { picture, ...piece } = FinishBody.parse(req.body ?? {})
    await pepperOn(req.tenantId)
    return matchFinish({ tenantId: req.tenantId, person: person(req), picture: await seen(picture), ...piece })
  })

  app.post('/thing', {
    bodyLimit: MAX_PICTURE * 2 + 128 * 1024, preHandler: canRead, config: { rateLimit: { max: 6, timeWindow: '1 minute' } },
  }, async req => {
    const { picture, again, ...known } = ThingBody.parse(req.body ?? {})
    await pepperOn(req.tenantId)
    const before = again && { ...again, drawn: again.drawn && await seen(again.drawn) }
    return buildThing({ tenantId: req.tenantId, person: person(req), picture: await seen(picture), ...known, again: before })
  })
}
