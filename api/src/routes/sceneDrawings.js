// src/routes/sceneDrawings.js (scene): mounted at /api/scene/venues
//
// The drawings a venue's floor plan is made from, one for each level
// (docs/RESTAURANT_SCENE.md 22): shown under the plan in the store designer and
// nowhere else, so both take Store tech Manage. The picture is in the row, not in
// Media, whose files open for whoever has their address.
//
//   GET /:venueId/drawings  -> { drawings: [{ level, picture, x, y, wide, deep, updated_at, updated_by }] }
//   PUT /:venueId/drawings  { drawings: [{ level, x, y, wide, deep, picture? }] }: all of them, those left
//        out go. One without a picture keeps its own; 422 when it has none. x, y (its left
//        top), wide and deep are millimetres on the plan.

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { requireOwnVenue } from '../middleware/venue.js'
import { httpError } from '../middleware/error.js'
import { MAX_LEVELS } from '../../../shared/scene/levels.js'
import { isDrawingPicture } from '../../../shared/scene/drawing.js'

const UUID = z.string().uuid()
const Mm = z.number().int().min(-200000).max(200000)
const Across = z.number().int().min(500).max(200000)
const Body = z.object({
  drawings: z.array(z.object({
    level: z.string().regex(/^[A-Za-z0-9_-]{1,40}$/),
    x: Mm, y: Mm, wide: Across, deep: Across,
    picture: z.custom(isDrawingPicture, 'That picture of the drawing can\'t be kept').optional(),
  }).strict()).max(MAX_LEVELS).refine(all => new Set(all.map(d => d.level)).size === all.length, 'One drawing a level'),
}).strict()

export default async function sceneDrawingsRoutes(app) {
  app.addHook('preHandler', requireAuth)
  app.addHook('preHandler', requireOwnVenue('venueId'))
  const canSetup = requirePermission('pos_setup', 'manage')
  const all = (tx, tenantId, venueId) => tx`
    SELECT level, picture, at_x AS x, at_y AS y, wide, deep, updated_at, updated_by FROM scene_drawings WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} ORDER BY level`

  app.get('/:venueId/drawings', { preHandler: canSetup }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    return { drawings: await withTenant(req.tenantId, tx => all(tx, req.tenantId, venueId)) }
  })

  app.put('/:venueId/drawings', { preHandler: canSetup, bodyLimit: 12 * 1024 * 1024 }, async req => {
    const venueId = UUID.parse(req.params.venueId)
    const { drawings } = Body.parse(req.body ?? {})
    await withTenant(req.tenantId, async tx => {
      await tx`SELECT id FROM venues WHERE id = ${venueId} AND tenant_id = ${req.tenantId} FOR UPDATE`
      await tx`DELETE FROM scene_drawings WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId} AND level <> ALL(${drawings.map(d => d.level)})`
      for (const d of drawings) {
        const place = { at_x: d.x, at_y: d.y, wide: d.wide, deep: d.deep, updated_by: req.user?.email ?? null }
        const rows = d.picture
          ? await tx`
            INSERT INTO scene_drawings ${tx({ venue_id: venueId, level: d.level, tenant_id: req.tenantId, picture: d.picture, ...place })}
            ON CONFLICT (venue_id, level) DO UPDATE SET picture = EXCLUDED.picture, at_x = EXCLUDED.at_x, at_y = EXCLUDED.at_y, wide = EXCLUDED.wide, deep = EXCLUDED.deep, updated_by = EXCLUDED.updated_by, updated_at = now()
             WHERE scene_drawings.tenant_id = ${req.tenantId} RETURNING level`
          : await tx`UPDATE scene_drawings SET ${tx(place)}, updated_at = now() WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId} AND level = ${d.level} RETURNING level`
        if (!rows.length) throw httpError(422, 'The drawing isn\'t kept any more. Add it again.')
      }
    })
    return { ok: true }
  })
}
