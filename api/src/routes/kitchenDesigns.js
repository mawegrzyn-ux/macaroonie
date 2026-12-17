// src/routes/kitchenDesigns.js
//
// Kitchen screen designs (migration 355, kds_designs; KDS designer plan wave
// 1, step K2; Store tech > Kitchen screens > Screen designs), /api/pos:
//
//   GET    /kds-designs              the group's designs, each with the screens
//                                    on it (used_on), the menu section names
//                                    the designer offers, and the most allowed
//   POST   /kds-designs              { name, copy_from? } a new design (the
//                                    Standard look, or a copy); the group's
//                                    first is its default
//   PUT    /kds-designs/:id          { name, look, version } the whole design,
//                                    live on the screens at once; a version
//                                    older than the stored one is refused (409)
//   PUT    /kds-designs/:id/default  make it the group's default
//   DELETE /kds-designs/:id          not the default, not while a screen picks it
//
// Designs belong to the group: a kitchen screen draws its own pick
// (pos_devices.settings.kds_design_id, set in the screen's settings), else
// the default, else the Standard look (lookFor() in shared/pos/kitchenLook.js,
// the one rule). Store tech (pos_setup): view to read, manage to change. The
// look is kept as normaliseKitchenLook() makes it; lookProblems() are
// warnings and never refuse a save. New, copy, make default and delete take
// the tenant's designs lock; a save relies on its version check. Every query
// filters tenant_id itself; replies and the screens' pos.config pushes are
// sent after the transaction (the venues whose screens draw a changed
// design, from screensOnDesigns()).

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { broadcast } from '../config/ws.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { screensOnDesigns, designSectionNames } from '../services/kitchenSvc.js'
import { KDS_DESIGNS_MAX, LOOK_DEFAULTS, normaliseKitchenLook, lookProblems } from '../../../shared/pos/kitchenLook.js'

const UUID = z.string().uuid()
const NO_ID = '00000000-0000-0000-0000-000000000000'
const canView = requirePermission('pos_setup', 'view')
const canManage = requirePermission('pos_setup', 'manage')
const by = req => req.user?.email ?? null

const Name = z.string().trim().min(1).max(60)
const NewBody = z.object({ name: Name, copy_from: UUID.nullable().optional() })
// The whole design on every save (rule 13): a body without the look is refused, never a part-save.
const SaveBody = z.object({
  name: Name,
  look: z.record(z.string(), z.unknown()),
  version: z.number().int().min(1),
})

/** The tenant's designs lock, until the transaction ends (new, copy, make default, delete). */
async function lockDesigns(tx, tenantId) {
  await tx`SELECT pg_advisory_xact_lock(hashtext(${'kds-designs:' + tenantId}))`
}

/** Another of the tenant's designs has the name (case ignored): 422 with the field named. */
async function nameFree(tx, tenantId, name, id = null) {
  const [d] = await tx`
    SELECT id FROM kds_designs WHERE tenant_id = ${tenantId} AND lower(name) = lower(${name}) AND id <> ${id || NO_ID}`
  if (d) throw httpError(422, 'There is already a design called ' + name + ': pick another name', { code: 'name' })
}

async function ownDesign(tx, tenantId, id, { lock = false } = {}) {
  const [d] = lock
    ? await tx`SELECT * FROM kds_designs WHERE id = ${id} AND tenant_id = ${tenantId} FOR UPDATE`
    : await tx`SELECT * FROM kds_designs WHERE id = ${id} AND tenant_id = ${tenantId}`
  if (!d) throw httpError(404, 'Kitchen screen design not found')
  return d
}

const venuesOf = screens => [...new Set((screens || []).map(s => s.venue_id))]

function designView(d, used) {
  const screens = used[d.id] || []
  return {
    id: d.id,
    name: d.name,
    look: normaliseKitchenLook(d.look),
    is_default: d.is_default,
    version: d.version,
    updated_by: d.updated_by,
    updated_at: d.updated_at,
    used_on: { screens, venues: venuesOf(screens).length },
  }
}

/** Tell these venues' screens their config changed (they download it again). */
function tellVenues(venueIds) {
  for (const v of venueIds) broadcast('pos:' + v, { type: 'pos.config' })
}

export default async function kitchenDesignRoutes(app) {
  app.addHook('preHandler', requireAuth)

  app.get('/kds-designs', { preHandler: canView }, async req => {
    const out = await withTenant(req.tenantId, async tx => {
      const rows = await tx`SELECT * FROM kds_designs WHERE tenant_id = ${req.tenantId} ORDER BY lower(name), id`
      const used = await screensOnDesigns(tx, req.tenantId)
      return {
        designs: rows.map(d => designView(d, used)),
        section_names: await designSectionNames(tx, req.tenantId),
        max: KDS_DESIGNS_MAX,
      }
    })
    return out
  })

  app.post('/kds-designs', { preHandler: canManage }, async (req, reply) => {
    const body = NewBody.parse(req.body || {})
    let tell = []
    const out = await withTenant(req.tenantId, async tx => {
      await lockDesigns(tx, req.tenantId)
      // Another group's design is never copied: not found, and nothing is made.
      const from = body.copy_from ? await ownDesign(tx, req.tenantId, body.copy_from) : null
      const [{ n }] = await tx`SELECT count(*)::int AS n FROM kds_designs WHERE tenant_id = ${req.tenantId}`
      if (n >= KDS_DESIGNS_MAX) throw httpError(422, `A group can have up to ${KDS_DESIGNS_MAX} kitchen screen designs`, { code: 'max' })
      await nameFree(tx, req.tenantId, body.name)
      const look = normaliseKitchenLook(from ? from.look : LOOK_DEFAULTS)
      // The group's first design (none is the default yet) becomes its default.
      const [d] = await tx`
        INSERT INTO kds_designs (tenant_id, name, look, is_default, updated_by)
        VALUES (${req.tenantId}, ${body.name}, ${tx.json(look)},
                NOT EXISTS (SELECT 1 FROM kds_designs WHERE tenant_id = ${req.tenantId} AND is_default), ${by(req)})
        RETURNING *`
      const used = await screensOnDesigns(tx, req.tenantId)
      // A first design is drawn at once by every screen with no pick.
      if (d.is_default) tell = venuesOf(used[d.id])
      return designView(d, used)
    })
    tellVenues(tell)
    return reply.code(201).send(out)
  })

  app.put('/kds-designs/:id', { preHandler: canManage }, async req => {
    const id = UUID.parse(req.params.id)
    const body = SaveBody.parse(req.body || {})
    let tell = []
    const out = await withTenant(req.tenantId, async tx => {
      await ownDesign(tx, req.tenantId, id)
      await nameFree(tx, req.tenantId, body.name, id)
      const look = normaliseKitchenLook(body.look)
      const [d] = await tx`
        UPDATE kds_designs
           SET name = ${body.name}, look = ${tx.json(look)}, version = version + 1, updated_by = ${by(req)}, updated_at = now()
         WHERE id = ${id} AND tenant_id = ${req.tenantId} AND version = ${body.version}
         RETURNING *`
      if (!d) {
        const now = await ownDesign(tx, req.tenantId, id)
        throw httpError(409, 'Someone else saved this design after you opened it', {
          code: 'stale', updated_by: now.updated_by, updated_at: now.updated_at, version: now.version,
        })
      }
      const used = await screensOnDesigns(tx, req.tenantId)
      tell = venuesOf(used[d.id])
      return { ...designView(d, used), problems: lookProblems(look) }
    })
    tellVenues(tell)
    return out
  })

  app.put('/kds-designs/:id/default', { preHandler: canManage }, async req => {
    const id = UUID.parse(req.params.id)
    let tell = []
    await withTenant(req.tenantId, async tx => {
      await lockDesigns(tx, req.tenantId)
      const d = await ownDesign(tx, req.tenantId, id, { lock: true })
      if (d.is_default) return
      // Two statements: the one-default index can't be deferred.
      await tx`UPDATE kds_designs SET is_default = false WHERE tenant_id = ${req.tenantId} AND is_default`
      await tx`UPDATE kds_designs SET is_default = true WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      // Screens with no pick (or a pick gone) draw the new default now.
      const used = await screensOnDesigns(tx, req.tenantId)
      tell = venuesOf((used[id] || []).filter(s => !s.own))
    })
    tellVenues(tell)
    return { ok: true }
  })

  app.delete('/kds-designs/:id', { preHandler: canManage }, async req => {
    const id = UUID.parse(req.params.id)
    await withTenant(req.tenantId, async tx => {
      await lockDesigns(tx, req.tenantId)
      // FOR UPDATE: a screen's pick being saved (checkKdsDesign(), FOR SHARE)
      // waits for the delete, or the delete waits for it and sees the pick.
      const d = await ownDesign(tx, req.tenantId, id, { lock: true })
      if (d.is_default) throw httpError(422, 'Make another design the default first', { code: 'default' })
      const using = (await screensOnDesigns(tx, req.tenantId))[id] || []
      if (using.length) {
        const names = using.map(s => s.name + ' at ' + s.venue_name)
        throw httpError(422, (using.length === 1 ? names[0] + ' uses' : names.join(', ') + ' use')
          + ' this design: pick another design for ' + (using.length === 1 ? 'it' : 'them') + ' first', { code: 'in_use', screens: using })
      }
      await tx`DELETE FROM kds_designs WHERE id = ${id} AND tenant_id = ${req.tenantId}`
    })
    return { ok: true }
  })
}
