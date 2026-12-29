// src/routes/sceneModels.js (scene): mounted at /api/scene/models
//
// A group's own 3D models for the store designer (docs/RESTAURANT_SCENE.md 23).
// What a browser made of a GLB file is sent here, not the file; the live restaurant and
// the designer fetch it by its id. Store tech View reads one, Manage adds one.
//
//   GET  /:modelId  -> its bytes (shared/scene/model.js). Never another group's: 404
//   POST /          multipart: licence ('yes': "I have the right to use this model"),
//                   file -> 201 { id, faces }. 400 no licence or no file, 413 past
//                   MAX_SENT, 422 one that can't be drawn, or MAX_MODELS there already

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { keepModel } from '../services/sceneModels.js'
import { MAX_SENT } from '../../../shared/scene/model.js'

const UUID = z.string().uuid()
const TOO_LARGE = 'That model is too large. Save it with fewer details or smaller pictures and try again.'

export default async function sceneModelsRoutes(app) {
  app.addHook('preHandler', requireAuth)

  app.get('/:modelId', { preHandler: requirePermission('pos_setup', 'view') }, async (req, reply) => {
    const id = UUID.parse(req.params.modelId)
    const [row] = await withTenant(req.tenantId, tx => tx`SELECT file FROM scene_models WHERE id = ${id} AND tenant_id = ${req.tenantId}`)
    if (!row) throw httpError(404, 'That model isn\'t kept any more')
    // One never changes: another is another id.
    return reply.header('Content-Type', 'application/octet-stream').header('X-Content-Type-Options', 'nosniff').header('Cache-Control', 'private, max-age=31536000, immutable').send(row.file)
  })

  app.post('/', { preHandler: requirePermission('pos_setup', 'manage') }, async (req, reply) => {
    if (!req.isMultipart()) throw httpError(400, 'Send the model as a file.')
    let [licence, file] = [null, null]
    for await (const part of req.parts({ limits: { fileSize: MAX_SENT + 1, files: 1, fields: 4 } })) {
      if (part.type === 'field') { if (part.fieldname === 'licence') licence = part.value; continue }
      const chunks = []
      let total = 0
      for await (const chunk of part.file) {
        total += chunk.length
        if (total > MAX_SENT) throw httpError(413, TOO_LARGE)
        chunks.push(chunk)
      }
      if (part.file.truncated) throw httpError(413, TOO_LARGE)
      file = Buffer.concat(chunks)
    }
    if (licence !== 'yes') throw httpError(400, 'Tick that you have the right to use this model.')
    if (!file?.length) throw httpError(400, 'Choose the model file.')
    const kept = await keepModel(req.tenantId, file, req.user?.email ?? null)
    return reply.code(201).send(kept)
  })
}
