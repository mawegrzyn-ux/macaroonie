// src/routes/sceneThings.js (scene): mounted at /api/scene/things
//
// A group's own things for the store designer's list (docs/RESTAURANT_SCENE.md
// 21), for every venue of the group. A floor plan holds its own copy of one, so taking it
// off the list changes no plan. Store tech View reads them, Manage changes them.
//
//   GET    /            -> { things: [{ id, name, thing, picture, created_at, created_by }] }, the newest first
//   POST   /            { name, thing, picture } -> the row. 422 a thing that can't be drawn
//          (isOwnThing()), a neon sign whose picture isn't in the group's Media, or MAX_OWN there already
//   PATCH  /:thingId    { name }
//   DELETE /:thingId

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { ownModels } from '../services/sceneModels.js'
import { MAX_OWN, OWN_NAME, isOwnPicture, isOwnThing } from '../../../shared/scene/own.js'

const UUID = z.string().uuid()
const Name = z.string().trim().min(1).max(OWN_NAME)
const Body = z.object({
  name: Name,
  thing: z.custom(v => v && typeof v === 'object', 'Send the thing'),
  picture: z.string().refine(isOwnPicture, 'Its picture isn\'t one').nullable().optional(),
}).strict()

export default async function sceneThingsRoutes(app) {
  app.addHook('preHandler', requireAuth)
  const canWatch = requirePermission('pos_setup', 'view')
  const canSetup = requirePermission('pos_setup', 'manage')

  app.get('/', { preHandler: canWatch }, async req => {
    const things = await withTenant(req.tenantId, tx => tx`
      SELECT id, name, thing, picture, created_at, created_by FROM scene_things WHERE tenant_id = ${req.tenantId} ORDER BY created_at DESC, id`)
    return { things }
  })

  app.post('/', { preHandler: canSetup }, async req => {
    const b = Body.parse(req.body ?? {})
    if (!isOwnThing(b.thing)) throw httpError(422, 'That thing can\'t be drawn.')
    // Letters Postgres can't keep in jsonb (a null, half of a pair).
    if (/\\u(0000|d[89a-f])/i.test(JSON.stringify([b.name, b.thing]))) throw httpError(422, 'There is a letter in it that can\'t be saved.')
    const row = await withTenant(req.tenantId, async tx => {
      await ownModels(tx, req.tenantId, [b.thing])
      if (b.thing.options.image) {
        const [mine] = await tx`SELECT id FROM media_items WHERE tenant_id = ${req.tenantId} AND url = ${b.thing.options.image} LIMIT 1`
        if (!mine) throw httpError(422, 'Its picture isn\'t in your Media any more. Make the sign again.')
      }
      // One at a time for a group, so the limit holds.
      await tx`SELECT pg_advisory_xact_lock(hashtext(${'scene_things:' + req.tenantId}))`
      const [{ n }] = await tx`SELECT count(*)::int AS n FROM scene_things WHERE tenant_id = ${req.tenantId}`
      if (n >= MAX_OWN) throw httpError(422, 'Your list is full: ' + MAX_OWN + ' things. Take some off it first.')
      const [made] = await tx`
        INSERT INTO scene_things (tenant_id, name, thing, picture, created_by)
        VALUES (${req.tenantId}, ${b.name}, ${tx.json(b.thing)}, ${b.picture ?? null}, ${req.user?.email ?? null})
        RETURNING id, name, thing, picture, created_at, created_by`
      return made
    })
    return row
  })

  app.patch('/:thingId', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.thingId)
    const { name } = z.object({ name: Name }).strict().parse(req.body ?? {})
    if (/\0/.test(name)) throw httpError(422, 'There is a letter in it that can\'t be saved.')
    const [row] = await withTenant(req.tenantId, tx => tx`
      UPDATE scene_things SET name = ${name} WHERE id = ${id} AND tenant_id = ${req.tenantId} RETURNING id, name`)
    if (!row) throw httpError(404, 'That thing isn\'t on your list any more')
    return row
  })

  app.delete('/:thingId', { preHandler: canSetup }, async req => {
    const id = UUID.parse(req.params.thingId)
    const rows = await withTenant(req.tenantId, tx => tx`DELETE FROM scene_things WHERE id = ${id} AND tenant_id = ${req.tenantId} RETURNING id`)
    if (!rows.length) throw httpError(404, 'That thing isn\'t on your list any more')
    return { ok: true }
  })
}
