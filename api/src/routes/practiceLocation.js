// src/routes/practiceLocation.js
//
// The venues' practice copies (docs/PRACTICE_LOCATION.md). /api/practice-location:
//
//   GET    /   { practices: [{ id, name, copied_from, copied, copied_at }], pin, venues: [{ id, name, is_training }] }:
//              the copies, the PIN every one of them takes, and the real venues,
//              whichever of them the office is at. Someone limited to certain
//              venues gets those and their copies
//   POST   /   { copy: a real venue's id }: makes its copy, or brings it up to date (services/practicePlace.js)
//   DELETE /:practiceId   takes a copy away, with everything done there
//   GET    /:practiceId/layout   what using its floor plan at the live venue
//              would change (sceneSvc.js practiceLayout()), with both venues' names
//   POST   /:practiceId/layout   { live_version, practice_version }, as GET gave
//              them: uses it there. 409 plan_changed when either was saved since.
//              Returns { version, kept, unlinked, before }
//   POST   /:practiceId/layout/undo   { version, kept, links: `before` }: the live
//              venue has its own plan and places back, unless it was saved since
//
// Up to date goes from the live venue to its copy only. The way back is the
// last route, for whoever may save the live venue's floor plan by hand.

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { atPractice } from '../config/venueLimit.js'
import { requireAuth, requirePermission, requireRole } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { copyPlace, removePlace } from '../services/practicePlace.js'
import { practiceLayout, undoLayout, useLayout } from '../services/sceneSvc.js'

const UUID = z.string().uuid()
const Undo = z.object({
  version: UUID, kept: UUID.nullable(),
  links: z.array(z.object({ place: z.string().min(1).max(100), device_id: UUID.nullable(), screen_id: UUID.nullable() })).max(500),
})

/** fn(tx, { live, practice }) on a practice copy and the venue it is of, whichever of them the office is at. */
const onBoth = (req, reason, fn) => atPractice('both', reason, () => withTenant(req.tenantId, async tx => {
  const [row] = await tx`
    SELECT p.venue_id AS practice, p.copied_from AS live, v.name, f.name AS copied
      FROM practice_venues p JOIN venues v ON v.id = p.venue_id JOIN venues f ON f.id = p.copied_from
     WHERE p.tenant_id = ${req.tenantId} AND p.venue_id = ${UUID.parse(req.params.practiceId)}`
  if (!row) throw httpError(404, 'That practice copy is gone already')
  const out = await fn(tx, { live: row.live, practice: row.practice })
  return { live: { id: row.live, name: row.copied }, practice: { id: row.practice, name: row.name }, ...out }
}))

export default async function practiceLocationRoutes(app) {
  app.addHook('preHandler', requireAuth)
  const owners = { preHandler: requireRole('owner', 'admin') }

  app.get('/', async req => atPractice('both', 'the office offers its venues and their practice copies side by side', () => withTenant(req.tenantId, async tx => {
    const rows = await tx`
      SELECT v.id, v.name, v.is_training, p.venue_id IS NOT NULL AS practice, p.copied_from, p.copied_at, p.pin, f.name AS copied
        FROM venues v LEFT JOIN practice_venues p ON p.venue_id = v.id LEFT JOIN venues f ON f.id = p.copied_from
       WHERE v.tenant_id = ${req.tenantId} ORDER BY v.name`
    const mine = rows.filter(r => r.practice)
    return {
      practices: mine.map(({ id, name, copied_from, copied, copied_at }) => ({ id, name, copied_from, copied, copied_at })),
      pin: mine.find(r => r.pin)?.pin ?? null,
      venues: rows.filter(r => !r.practice).map(({ id, name, is_training }) => ({ id, name, is_training })),
    }
  })))

  app.post('/', owners, async (req, reply) => {
    const { copy } = z.object({ copy: UUID }).parse(req.body ?? {})
    const out = await copyPlace({ tenantId: req.tenantId, venueId: copy, by: req.user?.email ?? null, log: req.log })
    return reply.code(out.made ? 201 : 200).send(out)
  })

  app.get('/:practiceId/layout', { preHandler: requirePermission('pos_setup', 'view') }, async req =>
    onBoth(req, 'a practice layout is held against the live one', (tx, venues) => practiceLayout(tx, req.tenantId, venues)))

  app.post('/:practiceId/layout', { preHandler: requirePermission('pos_setup', 'manage') }, async req => {
    const seen = z.object({ live_version: UUID.nullable(), practice_version: UUID }).parse(req.body ?? {})
    return onBoth(req, 'a practice layout is used at the live venue, as asked', (tx, venues) => useLayout(tx, req.tenantId, { ...venues, seen, by: req.user?.email ?? null }))
  })

  app.post('/:practiceId/layout/undo', { preHandler: requirePermission('pos_setup', 'manage') }, async req => {
    const was = Undo.parse(req.body ?? {})
    return onBoth(req, 'a practice layout is taken back at the live venue', (tx, { live }) => undoLayout(tx, req.tenantId, { live, ...was, by: req.user?.email ?? null }))
  })

  app.delete('/:practiceId', owners, async req => removePlace(req.tenantId, UUID.parse(req.params.practiceId)))
}
