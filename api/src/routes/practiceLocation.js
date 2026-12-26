// src/routes/practiceLocation.js
//
// The group's practice location (docs/PRACTICE_LOCATION.md). /api/practice-location:
//
//   GET  /   { practice: { id, name } | null, venues: [{ id, name }] }: it, and the
//            real locations, whichever of them the office is at
//   POST /   { name }: makes it, an empty location like any new one; one a group

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { atPractice } from '../config/venueLimit.js'
import { requireAuth, requireRole } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'

const NAME = z.string().trim().min(1).max(200)

export default async function practiceLocationRoutes(app) {
  app.addHook('preHandler', requireAuth)

  app.get('/', async req => atPractice('both', 'the office offers its locations and the practice one side by side', () => withTenant(req.tenantId, async tx => {
    const rows = await tx`
      SELECT v.id, v.name, p.venue_id IS NOT NULL AS practice FROM venues v LEFT JOIN practice_venues p ON p.venue_id = v.id
       WHERE v.tenant_id = ${req.tenantId} ORDER BY v.name`
    const plain = ({ id, name }) => ({ id, name })
    const mine = rows.find(r => r.practice)
    return { practice: mine ? plain(mine) : null, venues: rows.filter(r => !r.practice).map(plain) }
  })))

  app.post('/', { preHandler: requireRole('owner', 'admin') }, async (req, reply) => {
    const { name } = z.object({ name: NAME.default('Practice') }).parse(req.body ?? {})
    const made = await atPractice('both', 'the venue is made before it can be marked', () => withTenant(req.tenantId, async tx => {
      // One at a time, or two asked for at once would both be made.
      await tx`SELECT id FROM tenants WHERE id = ${req.tenantId} FOR UPDATE`
      const [has] = await tx`SELECT 1 FROM practice_venues WHERE tenant_id = ${req.tenantId}`
      if (has) throw httpError(409, 'This group has a practice location already')
      const [like] = await tx`SELECT timezone, currency FROM venues WHERE tenant_id = ${req.tenantId} ORDER BY created_at LIMIT 1`
      const [v] = await tx`
        INSERT INTO venues (tenant_id, name, slug, timezone, currency)
        VALUES (${req.tenantId}, ${name}, ${'practice-' + crypto.randomUUID().slice(0, 8)}, ${like?.timezone ?? 'Europe/London'}, ${like?.currency ?? 'GBP'})
        RETURNING id, name`
      await tx`INSERT INTO practice_venues (tenant_id, venue_id, created_by) VALUES (${req.tenantId}, ${v.id}, ${req.user?.email ?? null})`
      return v
    }))
    return reply.code(201).send(made)
  })
}
