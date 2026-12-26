// src/routes/practiceLocation.js
//
// The group's practice location (docs/PRACTICE_LOCATION.md). /api/practice-location:
//
//   GET    /   { practice: { id, name, copied_from, copied, copied_at } | null, venues: [{ id, name }] }:
//              it, and the real locations, whichever of them the office is at
//   POST   /   { copy: a real location's id, name }: makes it from that one; with
//              nothing sent, brings it up to date (services/practicePlace.js)
//   DELETE /   takes it away, with everything done there

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { atPractice } from '../config/venueLimit.js'
import { requireAuth, requireRole } from '../middleware/auth.js'
import { copyPlace, removePlace } from '../services/practicePlace.js'

const Body = z.object({ copy: z.string().uuid().optional(), name: z.string().trim().min(1).max(200).optional() })

export default async function practiceLocationRoutes(app) {
  app.addHook('preHandler', requireAuth)
  const owners = { preHandler: requireRole('owner', 'admin') }

  app.get('/', async req => atPractice('both', 'the office offers its locations and the practice one side by side', () => withTenant(req.tenantId, async tx => {
    const rows = await tx`
      SELECT v.id, v.name, p.venue_id IS NOT NULL AS practice, p.copied_from, p.copied_at, f.name AS copied
        FROM venues v LEFT JOIN practice_venues p ON p.venue_id = v.id LEFT JOIN venues f ON f.id = p.copied_from
       WHERE v.tenant_id = ${req.tenantId} ORDER BY v.name`
    const mine = rows.find(r => r.practice)
    return {
      practice: mine ? { id: mine.id, name: mine.name, copied_from: mine.copied_from, copied: mine.copied, copied_at: mine.copied_at } : null,
      venues: rows.filter(r => !r.practice).map(({ id, name }) => ({ id, name })),
    }
  })))

  app.post('/', owners, async (req, reply) => {
    const { copy, name } = Body.parse(req.body ?? {})
    const out = await copyPlace({ tenantId: req.tenantId, venueId: copy, name, by: req.user?.email ?? null, log: req.log })
    return reply.code(out.made ? 201 : 200).send(out)
  })

  app.delete('/', owners, async req => removePlace(req.tenantId))
}
