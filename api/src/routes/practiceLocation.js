// src/routes/practiceLocation.js
//
// The venues' practice copies (docs/PRACTICE_LOCATION.md). /api/practice-location:
//
//   GET    /   { practices: [{ id, name, copied_from, copied, copied_at }], pin, venues: [{ id, name }] }:
//              the copies, the PIN every one of them takes, and the real venues,
//              whichever of them the office is at. Someone limited to certain
//              venues gets those and their copies
//   POST   /   { copy: a real venue's id }: makes its copy, or brings it up to date (services/practicePlace.js)
//   DELETE /:practiceId   takes a copy away, with everything done there

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { atPractice } from '../config/venueLimit.js'
import { requireAuth, requireRole } from '../middleware/auth.js'
import { copyPlace, removePlace } from '../services/practicePlace.js'

const UUID = z.string().uuid()

export default async function practiceLocationRoutes(app) {
  app.addHook('preHandler', requireAuth)
  const owners = { preHandler: requireRole('owner', 'admin') }

  app.get('/', async req => atPractice('both', 'the office offers its venues and their practice copies side by side', () => withTenant(req.tenantId, async tx => {
    const rows = await tx`
      SELECT v.id, v.name, p.venue_id IS NOT NULL AS practice, p.copied_from, p.copied_at, p.pin, f.name AS copied
        FROM venues v LEFT JOIN practice_venues p ON p.venue_id = v.id LEFT JOIN venues f ON f.id = p.copied_from
       WHERE v.tenant_id = ${req.tenantId} ORDER BY v.name`
    const mine = rows.filter(r => r.practice)
    return {
      practices: mine.map(({ id, name, copied_from, copied, copied_at }) => ({ id, name, copied_from, copied, copied_at })),
      pin: mine.find(r => r.pin)?.pin ?? null,
      venues: rows.filter(r => !r.practice).map(({ id, name }) => ({ id, name })),
    }
  })))

  app.post('/', owners, async (req, reply) => {
    const { copy } = z.object({ copy: UUID }).parse(req.body ?? {})
    const out = await copyPlace({ tenantId: req.tenantId, venueId: copy, by: req.user?.email ?? null, log: req.log })
    return reply.code(out.made ? 201 : 200).send(out)
  })

  app.delete('/:practiceId', owners, async req => removePlace(req.tenantId, UUID.parse(req.params.practiceId)))
}
