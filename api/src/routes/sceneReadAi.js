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
//   POST /thing/look  { pictures: [{ picture, page, words }] (1 to 12: `page` true for a PDF's page, `words`
//        its own text), what } -> { found: [{ name, pictures (from 0), wide, deep, high (millimetres where
//        they are written, or null), says }] }. 6 a minute.
//   POST /thing    { pictures (1 to 6, as above), what (what they call it), on ('floor' | 'top' |
//        'wall' | 'ceiling', or null), wide, deep, high (millimetres, null when not known), asked (what they
//        wanted different so far), and one of again?: { made (what came back before), change (in words),
//        drawn (a picture of it as drawn) } or check?: { now, before (or null), last }, each { made, drawn } }
//        -> { name, thing (for the designer's list, or null), closest ({ key, size, z, look? } of the
//        list's own, or null), differs, better ('now' | 'before'), done, wrong (in words) }. One answer may
//        take two minutes; the page asks up to four times for one thing (shared/scene/making.js). 12 a minute.
//   POST /plan     { picture, grid (the same with numbered lines), width, height (its points), mm (one
//        point's millimetres), says (in words), again?: { draft (what came back before), change, drawn } }
//        -> { draft (shared/scene/drawing.js), wide (millimetres by the sizes written on it, or null),
//        missing }. May take some minutes. 4 a minute.
//   All: 422 a picture that can't be read, or the model's refusal; 429 the
//        allowance; 502 an unreadable answer; 503 the model busy. The first 10 a minute.

import { z } from 'zod'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { pepperOn } from '../services/aiJson.js'
import { pictureForModel } from '../services/mediaAltAi.js'
import { MAX_COLOURS, buildThing, lookThrough, matchFinish, readDrawing } from '../services/sceneReadAi.js'
import { WIDEST_DRAWING, isDraft } from '../../../shared/scene/drawing.js'
import { MAX_LOOKED, MAX_PICTURES, PAGE_WORDS } from '../../../shared/scene/making.js'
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

const EACH = 1600 * 1024 // one of several, as base64: the page sends them no larger than they are looked at
const Shown = z.object({ picture: Picture.max(EACH, 'One of the pictures is too large'), page: z.boolean().default(false), words: z.string().max(PAGE_WORDS).default('') }).strict()
const LookBody = z.object({ pictures: z.array(Shown).min(1).max(MAX_LOOKED), what: z.string().trim().max(120).default('') }).strict()

const Size = z.number().min(20).max(12000).nullable()
const Built = z.custom(isMade, 'Send what was built before')
const Work = z.object({ made: Built, drawn: Picture.max(EACH) }).strict()
const ThingBody = z.object({
  pictures: z.array(Shown).min(1).max(MAX_PICTURES),
  what: z.string().max(120).default(''),
  on: z.enum(MADE_ON).nullable(),
  wide: Size, deep: Size, high: Size,
  asked: z.array(z.string().trim().min(1).max(400)).max(6).default([]),
  again: z.object({ made: Built, change: z.string().trim().min(1).max(400), drawn: Picture.max(EACH).nullable() }).strict().optional(),
  check: z.object({ now: Work, before: Work.nullable(), last: z.boolean() }).strict().refine(c => !c.last || c.before, 'There is nothing to choose from').optional(),
}).strict().refine(b => b.wide || b.high || b.deep, 'Type at least one of its sizes').refine(b => !(b.again && b.check), 'Send one of again and check')

const DRAWN_AT = 1568 // points of a drawing's long side: its small print has to be read
const MANY_AT = 1120 // the same when there are more than three: each costs by its size
const Points = z.number().int().min(100).max(DRAWN_AT)
const PlanBody = z.object({
  picture: Picture, grid: Picture,
  width: Points, height: Points, mm: z.number().min(0.5).max(400),
  says: z.string().trim().max(400).default(''),
  again: z.object({ draft: z.custom(isDraft, 'Send what was read before'), change: z.string().trim().max(400).default(''), drawn: Picture }).strict().optional(),
}).strict().refine(b => Math.max(b.width, b.height) * b.mm <= WIDEST_DRAWING + 1000, 'A floor can be ' + WIDEST_DRAWING / 1000 + ' metres across at most. Mark a smaller part of the drawing')

/** A picture as the model takes one; a 422 in words when it can't be read. */
async function seen(picture, longSide) {
  const p = await pictureForModel(Buffer.from(picture, 'base64'), '', longSide)
  if (!p) throw httpError(422, 'That photo couldn\'t be read. Try it as a JPG or PNG.')
  return p
}

/** Several, one after another: they are large. */
async function allSeen(pictures) {
  const out = []
  for (const { picture, page, words } of pictures) out.push({ ...await seen(picture, pictures.length > 3 ? MANY_AT : DRAWN_AT), page, words })
  return out
}
const SHEET = 1240 // a sheet of what was built, as sheetOf() draws it
const work = async w => w && { made: w.made, drawn: w.drawn && await seen(w.drawn, SHEET) }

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

  app.post('/thing/look', {
    bodyLimit: EACH * MAX_LOOKED + 256 * 1024, preHandler: canRead, config: { rateLimit: { max: 6, timeWindow: '1 minute' } },
  }, async req => {
    const { pictures, what } = LookBody.parse(req.body ?? {})
    await pepperOn(req.tenantId)
    return lookThrough({ tenantId: req.tenantId, person: person(req), pictures: await allSeen(pictures), what })
  })

  app.post('/thing', {
    bodyLimit: EACH * (MAX_PICTURES + 2) + 512 * 1024, preHandler: canRead, config: { rateLimit: { max: 12, timeWindow: '1 minute' } },
  }, async req => {
    const { pictures, again, check, ...known } = ThingBody.parse(req.body ?? {})
    await pepperOn(req.tenantId)
    return buildThing({
      tenantId: req.tenantId, person: person(req), pictures: await allSeen(pictures), ...known,
      again: again && { ...await work(again), change: again.change },
      check: check && { now: await work(check.now), before: await work(check.before), last: check.last },
    })
  })

  app.post('/plan', {
    bodyLimit: MAX_PICTURE * 3 + 512 * 1024, preHandler: canRead, config: { rateLimit: { max: 4, timeWindow: '1 minute' } },
  }, async req => {
    const { picture, grid, again, width, height, mm, says } = PlanBody.parse(req.body ?? {})
    await pepperOn(req.tenantId)
    const [plain, numbered, drawn] = await Promise.all([picture, grid, ...(again ? [again.drawn] : [])].map(p => seen(p, DRAWN_AT)))
    return readDrawing({ tenantId: req.tenantId, person: person(req), picture: plain, grid: numbered, size: [width, height], mm, says, again: again && { ...again, drawn } })
  })
}
