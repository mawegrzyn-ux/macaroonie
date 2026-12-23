// src/routes/pageAssistAi.js (website), mounted at /api/ai/website
//
// Pepper in the page editor (docs/WEBSITE_BUILDER.md, Pepper in the page
// editor, 22 Dec 2026): Pepper adds, moves, removes, fills and styles the
// blocks of the page open in the website's page builder. Under /api/ai/ for
// the five-minute proxy timeout (rule 19); the work is in
// services/pageAssistAi.js, the rule in shared/pageAssist.js.
//
//   POST /assist             the group's home page, or a location's page
//                            (venue_id: the location)
//   POST /pages/:id/assist   a page or pop-up of the Pages list (website_pages)
//        { venue_id?, blocks (the editor's draft, saved or not, as the page's
//          save takes them), scope: 'page' | 'block', block_id (for
//          'block'), brief (1 to 500 characters), hidden (the block types the
//          editor doesn't offer on this page) }
//        -> { proposal: { blocks }, changed: [{ block, what, title }],
//             notes, pictures: [{ block, field, describe }], say }
//        Nothing is saved: the editor puts the proposal in its draft as
//        unsaved changes and only its Save stores it.
//        Website Manage + Pepper View; then the body (400; 413 past 2 MB of
//        blocks); then the page or location is the group's (else 404, with
//        nothing read and no model call); then Pepper on for the group
//        (pepperOn(): 503 without the AI key, 403 when off). The page's facts
//        are read in the tenant's transaction; the model is called after it
//        ends. 10 asks a minute. 422: the block picked isn't on the page, the
//        page is too big to read in one go, the answer changed nothing (the
//        message is Pepper's own words when it gave some, with its notes), it
//        would change a locked block, or the model's refusal or a cut-off
//        answer; 429 the allowance; 502 an unreadable answer; 503 the model
//        busy.
//
// The page's address takes :id (guard rail 17): the cross-tenant sweep tries
// every id with it.

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { pepperOn } from '../services/aiJson.js'
import { pageFacts, buildPage } from '../services/pageAssistAi.js'
import { BlockSchema } from './website.js'
import { PAGE_SCOPES } from '../../../shared/pageAssist.js'
import { BRIEF_MAX } from '../../../shared/pepperAssist.js'
import { pagePath, locationPagePath } from '../../../shared/sitePages.js'
import { ASSISTANT_NAME } from '../../../shared/assistant.js'

const UUID = z.string().uuid()
const MAX_BLOCKS_BYTES = 2_000_000
const AssistBody = z.object({
  venue_id: UUID.nullable().optional(),
  blocks:   z.array(BlockSchema).max(400),
  scope:    z.enum([...PAGE_SCOPES]),
  block_id: z.string().max(80).nullable().optional(),
  brief:    z.string().max(BRIEF_MAX),
  hidden:   z.array(z.string().max(40)).max(40).optional(),
})

export default async function pageAssistAiRoutes(app) {
  app.addHook('preHandler', requireAuth)
  const opts = {
    preHandler: [requirePermission('website', 'manage'), requirePermission('ai_assistant', 'view')],
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
    bodyLimit: MAX_BLOCKS_BYTES + 100_000,
  }

  async function assist(req, pageId) {
    const body = AssistBody.parse(req.body ?? {})
    if (!body.brief.trim()) throw httpError(400, 'Say what ' + ASSISTANT_NAME + ' should do.')
    if (body.scope === 'block' && !body.block_id) throw httpError(400, 'Say which block.')
    if (JSON.stringify(body.blocks).length > MAX_BLOCKS_BYTES) throw httpError(413, 'This page is too big for ' + ASSISTANT_NAME + ' to work on. Make this change yourself.')
    const { page, facts } = await withTenant(req.tenantId, async tx => {
      let page, venueId = null
      if (pageId) {
        const [row] = await tx`
          SELECT p.title, p.slug, p.path, p.kind, p.system_key, p.venue_id, v.slug AS venue_slug
            FROM website_pages p LEFT JOIN venues v ON v.id = p.venue_id AND v.tenant_id = p.tenant_id
           WHERE p.id = ${pageId} AND p.tenant_id = ${req.tenantId}`
        if (!row) throw httpError(404, 'Page not found')
        venueId = row.venue_id
        // Its address as the site serves it (shared/sitePages.js): at its
        // path, a built-in page at its own (/order).
        page = row.kind === 'modal'
          ? { name: row.title, kind: 'modal', path: '#modal/' + row.slug }
          : { name: row.title, kind: 'page', path: row.venue_slug ? locationPagePath(row.venue_slug, row) : pagePath(row) }
      } else if (body.venue_id) {
        const [v] = await tx`SELECT id, name, slug FROM venues WHERE id = ${body.venue_id} AND tenant_id = ${req.tenantId}`
        if (!v) throw httpError(404, 'Location not found')
        venueId = v.id
        page = { name: v.name, kind: 'location', path: '/locations/' + v.slug }
      } else {
        page = { name: 'Home', kind: 'home', path: '/' }
      }
      return { page, facts: await pageFacts(tx, req.tenantId, { venueId }) }
    })
    await pepperOn(req.tenantId)
    return buildPage({
      tenantId: req.tenantId, person: { sub: req.user?.sub, email: req.user?.email },
      blocks: body.blocks, page, facts, body,
    })
  }

  app.post('/assist', opts, async req => assist(req, null))
  app.post('/pages/:id/assist', opts, async req => assist(req, UUID.parse(req.params.id)))
}
