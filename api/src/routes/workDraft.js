// src/routes/workDraft.js, mounted at /api/ai/work (under /api/ai for the longer
// proxy timeout)
//
// Pepper's first draft of a recipe's steps (docs/PROCESS_FLOWS.md 12.5).
//
//   POST /recipes/:recipeId/draft   { doc, said, unsaid, guess, notes, problems, names }
//        (services/workDraftAi.js says what each is). Nothing is saved: the
//        person keeps it with PUT /api/work/recipes/:recipeId, as a draft.
//        409 has_steps: it has steps, or follows its head recipe's; 422
//        nothing_to_go_on, no_stations.           Recipes manage + Pepper
//
// One recipe a call: the page asks for many, a few at a time, so that one
// that fails or is stopped takes none of the others with it.

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { pepperOn } from '../services/aiJson.js'
import { loadWork } from '../services/workSvc.js'
import { draftSteps } from '../services/workDraftAi.js'
import { docProblems } from '../../../shared/work/steps.js'

export default async function workDraftRoutes(app) {
  app.addHook('preHandler', requireAuth)

  app.post('/recipes/:recipeId/draft', {
    preHandler: [requirePermission('recipes', 'manage'), requirePermission('ai_assistant', 'view')],
    config: { rateLimit: { max: 60, timeWindow: '1 minute' } },
  }, async req => {
    const recipeId = z.string().uuid().parse(req.params.recipeId)
    await pepperOn(req.tenantId)
    const one = await withTenant(req.tenantId, tx => loadWork(tx, req.tenantId, { recipeId }))
    if (one.work || one.head_doc) throw httpError(409, one.work ? one.name + ' has steps already.' : one.name + ' follows the steps of ' + one.recipe.head.name + '.', { code: 'has_steps' })
    if (!one.stations.length) throw httpError(422, 'Name your stations first: each step happens at one.', { code: 'no_stations' })
    if (!one.recipe.method?.trim() && !one.lines.length) throw httpError(422, one.name + ' has no typed method and no ingredients yet.', { code: 'nothing_to_go_on' })
    const draft = await draftSteps({ tenantId: req.tenantId, person: { sub: req.user?.sub, email: req.user?.email }, one })
    const names = Object.fromEntries(one.lines.map(l => [l.key, l.name]))
    return { ...draft, names, problems: docProblems(draft.doc, { stations: new Set(one.stations.map(s => s.id)), lines: one.lines, names }) }
  })
}
