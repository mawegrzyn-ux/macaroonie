// src/routes/displays.js
//
// Customer displays, /api/customer-displays (migration 440, docs/CUSTOMER_DISPLAY.md):
// the group's designs, and what guests entered for a check. The displays are
// devices: added, linked and changed with the tills (routes/posSetup.js).
//
//   GET    /designs              the group's designs with who shows each, the starting points
//   POST   /designs              { name, template? | copy_from? }
//   GET    /designs/:id          one, with its problems and warnings
//   PUT    /designs/:id          { name, design } (422 code 'design' with the problems)
//   DELETE /designs/:id          displays that picked it go back to the group's first
//   GET    /checks/:checkId/entries   Till reports view: signatures, answers and requests
//   DELETE /entries/:id               Till reports manage: one of them, sooner than by itself

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { broadcast } from '../config/ws.js'
import { designView, checkEntries, brandedTemplate } from '../services/displaySvc.js'
import {
  DISPLAY_TEMPLATES, normaliseDisplay, displayProblems, displayWarnings,
} from '../../../shared/customerDisplay.js'

const canView = requirePermission('pos_setup', 'view')
const canManage = requirePermission('pos_setup', 'manage')
const canReports = requirePermission('pos_reports', 'view')
const canReportsManage = requirePermission('pos_reports', 'manage')
const UUID = z.string().uuid()
const CHECK_ID = z.string().regex(/^[0-9A-HJKMNP-TV-Z]{26}$/, 'A check id')
const Name = z.string().trim().min(1).max(60)
const MAX_DESIGNS = 30
const by = req => req.user?.email || req.user?.sub || null

async function ownDesign(tx, tenantId, id) {
  const [d] = await tx`SELECT * FROM display_designs WHERE id = ${id} AND tenant_id = ${tenantId}`
  if (!d) throw httpError(404, 'Customer display design not found')
  return d
}

const view = d => {
  const v = designView(d)
  return { ...v, problems: displayProblems(v.design), warnings: displayWarnings(v.design) }
}

/** Every venue with a customer display fetches its design again (its till its questions). */
async function venuesWith(tx, tenantId) {
  return (await tx`SELECT DISTINCT venue_id FROM pos_devices WHERE tenant_id = ${tenantId} AND kind = 'display' AND revoked_at IS NULL`).map(r => r.venue_id)
}
const tell = venues => { for (const v of venues) broadcast('pos:' + v, { type: 'pos.config' }) }

export default async function displayRoutes(app) {
  app.addHook('preHandler', requireAuth)

  app.get('/designs', { preHandler: canView }, async req => withTenant(req.tenantId, async tx => {
    const rows = await tx`SELECT * FROM display_designs WHERE tenant_id = ${req.tenantId} ORDER BY created_at, id`
    const shown = await tx`
      SELECT d.name, d.settings->>'display_design_id' AS design_id, v.name AS venue FROM pos_devices d JOIN venues v ON v.id = d.venue_id AND v.tenant_id = d.tenant_id
       WHERE d.tenant_id = ${req.tenantId} AND d.kind = 'display' AND d.revoked_at IS NULL ORDER BY v.name, d.name, d.id`
    const known = new Set(rows.map(r => r.id))
    const designOf = s => (known.has(s.design_id) ? s.design_id : rows[0]?.id)
    return {
      designs: rows.map(r => ({ ...designView(r), shown_on: shown.filter(s => designOf(s) === r.id).map(s => ({ name: s.name, venue: s.venue })) })),
      templates: DISPLAY_TEMPLATES,
    }
  }))

  app.post('/designs', { preHandler: canManage }, async (req, reply) => {
    const b = z.object({
      name: Name,
      template: z.enum(DISPLAY_TEMPLATES.map(t => t.key)).optional(),
      copy_from: UUID.nullable().optional(),
    }).parse(req.body || {})
    const out = await withTenant(req.tenantId, async tx => {
      const [{ n }] = await tx`SELECT count(*)::int AS n FROM display_designs WHERE tenant_id = ${req.tenantId}`
      if (n >= MAX_DESIGNS) throw httpError(422, 'A group can have up to ' + MAX_DESIGNS + ' customer display designs')
      const design = b.copy_from ? normaliseDisplay((await ownDesign(tx, req.tenantId, b.copy_from)).design) : await brandedTemplate(tx, req.tenantId, b.template || 'tablet')
      const [row] = await tx`
        INSERT INTO display_designs (tenant_id, name, design, updated_by) VALUES (${req.tenantId}, ${b.name}, ${tx.json(design)}, ${by(req)}) RETURNING *`
      return { row, venues: n ? [] : await venuesWith(tx, req.tenantId) }
    })
    tell(out.venues)
    return reply.code(201).send(view(out.row))
  })

  app.get('/designs/:id', { preHandler: canView }, async req => {
    const id = UUID.parse(req.params.id)
    return withTenant(req.tenantId, async tx => view(await ownDesign(tx, req.tenantId, id)))
  })

  app.put('/designs/:id', { preHandler: canManage }, async req => {
    const id = UUID.parse(req.params.id)
    const b = z.object({ name: Name, design: z.object({ pages: z.record(z.any()) }).passthrough() }).parse(req.body || {})
    const design = normaliseDisplay(b.design)
    const problems = displayProblems(design)
    if (problems.length) throw httpError(422, problems[0].message, { code: 'design', problems })
    const out = await withTenant(req.tenantId, async tx => {
      await ownDesign(tx, req.tenantId, id)
      const [row] = await tx`
        UPDATE display_designs SET name = ${b.name}, design = ${tx.json(design)}, updated_at = now(), updated_by = ${by(req)}
         WHERE id = ${id} AND tenant_id = ${req.tenantId} RETURNING *`
      return { row, venues: await venuesWith(tx, req.tenantId) }
    })
    tell(out.venues)
    return view(out.row)
  })

  app.delete('/designs/:id', { preHandler: canManage }, async req => {
    const id = UUID.parse(req.params.id)
    const venues = await withTenant(req.tenantId, async tx => {
      await ownDesign(tx, req.tenantId, id)
      await tx`
        UPDATE pos_devices SET settings = settings - 'display_design_id'
         WHERE tenant_id = ${req.tenantId} AND kind = 'display' AND settings->>'display_design_id' = ${id}`
      await tx`DELETE FROM display_designs WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      return venuesWith(tx, req.tenantId)
    })
    tell(venues)
    return { ok: true }
  })

  app.get('/checks/:checkId/entries', { preHandler: canReports }, async req => {
    const checkId = CHECK_ID.parse(req.params.checkId)
    return withTenant(req.tenantId, async tx => ({ entries: await checkEntries(tx, req.tenantId, checkId) }))
  })

  app.delete('/entries/:id', { preHandler: canReportsManage }, async req => {
    const id = UUID.parse(req.params.id)
    const [gone] = await withTenant(req.tenantId, tx => tx`DELETE FROM display_entries WHERE id = ${id} AND tenant_id = ${req.tenantId} RETURNING id`)
    if (!gone) throw httpError(404, 'It has gone already')
    return { ok: true }
  })
}
