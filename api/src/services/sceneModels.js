// src/services/sceneModels.js (scene): a group's own 3D models (docs/RESTAURANT_SCENE.md 23)
//
//   keepModel()    what a browser made of a GLB file, read piece by piece, its pictures
//                  drawn again, and written anew: nothing that was sent is kept as it came
//   ownModels()    refuses an id that isn't the group's
//   modelFiles()   the models of some plans with their files, for a copy into a practice
//   copyModels()   group (practiceCopy.js), which writes them there

import crypto from 'node:crypto'
import sharp from 'sharp'
import { withSystem, withTenant } from '../config/db.js'
import { asSystem, atPractice } from '../config/venueLimit.js'
import { httpError } from '../middleware/error.js'
import { MAX_KEPT, MAX_MODELS, PICTURES, modelsOn, openModel, packModel } from '../../../shared/scene/model.js'

const SIDE = { colour: 1024, normal: 512, rough: 256, glow: 512 }
const NOT_ONE = 'That model can\'t be drawn. Try saving it again as GLB.'

async function redrawn(bytes, kind) {
  try {
    const { data } = await sharp(bytes, { limitInputPixels: 2048 * 2048, failOn: 'error' })
      .resize({ width: SIDE[kind], height: SIDE[kind], fit: 'inside', withoutEnlargement: true }).webp({ quality: kind === 'normal' ? 86 : 80 }).toBuffer({ resolveWithObject: true })
    return new Uint8Array(data)
  } catch { throw httpError(422, NOT_ONE) }
}

/** Those that no plan, plan from before or thing of the list has, a day after they came: the group has as many as it may. */
async function dropUnused(tenantId) {
  // Every venue's plans are looked at, a practice location's too, whoever asks.
  const why = 'a model another venue has on its plan must stay'
  await asSystem(why, () => atPractice('both', why, () => withSystem(tx => tx`
    DELETE FROM scene_models m WHERE m.tenant_id = ${tenantId} AND m.created_at < now() - interval '1 day'
       AND NOT EXISTS (SELECT 1 FROM scene_things t WHERE t.tenant_id = ${tenantId} AND t.thing->'options'->'model'->>'id' = m.id::text)
       AND NOT EXISTS (SELECT 1 FROM scene_plans p WHERE p.tenant_id = ${tenantId} AND position(m.id::text IN p.plan::text) > 0)
       AND NOT EXISTS (SELECT 1 FROM scene_plan_versions v WHERE v.tenant_id = ${tenantId} AND position(m.id::text IN v.plan::text) > 0)`)))
}

/** Keeps one: { id, faces }. The same one sent again is the one there is. */
export async function keepModel(tenantId, bytes, by) {
  const model = openModel(new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength))
  if (!model) throw httpError(422, NOT_ONE)
  const looks = []
  for (const l of model.looks) {
    const look = { ...l }
    for (const k of PICTURES) if (l[k]) look[k] = await redrawn(l[k], k)
    looks.push(look)
  }
  const file = Buffer.from(packModel({ ...model, looks }))
  if (file.length > MAX_KEPT) throw httpError(422, 'That model is too large to keep. Save it with fewer details or smaller pictures and try again.')
  const sha256 = crypto.createHash('sha256').update(file).digest('hex')
  const count = () => withTenant(tenantId, async tx => (await tx`SELECT count(*)::int AS n FROM scene_models WHERE tenant_id = ${tenantId}`)[0].n)
  if (await count() >= MAX_MODELS) await dropUnused(tenantId)
  return withTenant(tenantId, async tx => {
    // One at a time for a group, so the limit holds and the same one isn't kept twice.
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'scene_models:' + tenantId}))`
    const [had] = await tx`SELECT id, faces FROM scene_models WHERE tenant_id = ${tenantId} AND sha256 = ${sha256} LIMIT 1`
    if (had) return had
    const [{ n }] = await tx`SELECT count(*)::int AS n FROM scene_models WHERE tenant_id = ${tenantId}`
    if (n >= MAX_MODELS) throw httpError(422, 'Your group has ' + MAX_MODELS + ' 3D models, the most it can have. Take some off your list and off the plans first.')
    const [row] = await tx`
      INSERT INTO scene_models (tenant_id, file, faces, sha256, licence_by) VALUES (${tenantId}, ${file}, ${model.faces}, ${sha256}, ${by ?? null}) RETURNING id, faces`
    return row
  })
}

/** Refuses things with a model that isn't the group's, or that say other than what it is. */
export async function ownModels(tx, tenantId, items) {
  const ids = modelsOn(items)
  if (!ids.length) return
  const faces = new Map((await tx`SELECT id, faces FROM scene_models WHERE tenant_id = ${tenantId} AND id = ANY(${ids}::uuid[])`).map(r => [r.id, r.faces]))
  if (items.some(i => i.kind === 'model' && faces.get(i.options.model.id) !== i.options.model.faces)) throw httpError(422, 'A 3D model on the plan isn\'t kept any more. Remove it, or add it again.')
}

/** The models on some plans: [{ id, file, faces, sha256, licence_by }]. */
export async function modelFiles(tx, tenantId, plans) {
  const ids = modelsOn(plans.flatMap(p => p.items || []))
  return ids.length ? tx`SELECT id, file, faces, sha256, licence_by FROM scene_models WHERE tenant_id = ${tenantId} AND id = ANY(${ids}::uuid[])` : []
}
export async function copyModels(tx, to, rows, idOf) {
  for (const r of rows) await tx`
    INSERT INTO scene_models (id, tenant_id, file, faces, sha256, licence_by) VALUES (${idOf(r.id)}, ${to}, ${r.file}, ${r.faces}, ${r.sha256}, ${r.licence_by}) ON CONFLICT (id) DO NOTHING`
}
