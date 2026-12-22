// src/routes/brandFonts.js (website), mounted at /api/website/fonts
//
// A group's own fonts (brand fonts, 22 Dec 2026; migration 377; the rule is
// shared/brandFonts.js): one file per weight and style of a family, uploaded
// in Website, Brand & theme and drawn wherever a brand font goes.
//
//   GET    /       the group's fonts, by family then weight and style:
//                  [{ id, family, weight, style, format, url, bytes, filename, licence_by, created_at }].
//                  View on any module whose designer picks fonts (FONT_MODULES).
//   POST   /       multipart: family, weight (100 to 900), style (normal |
//                  italic), licence ('yes': "We have a licence to use this
//                  font"), file -> 201 the row. Website Manage. 400 a field
//                  missing or wrong, the licence not ticked or no file; 413
//                  past 2 MB; 422 not a WOFF2, WOFF, TTF or OTF file (its
//                  first bytes, never its name), a Google font's name, or 20
//                  files already; 409 that family's weight and style uploaded.
//   DELETE /:id    Website Manage. The row and its file; whatever used the
//                  font shows its fallback from then on (the live site too:
//                  fonts aren't in a published copy).
//
// Every change tells the devices that draw fonts (kiosks, menu screens) to
// read their design again (fontsChanged()).

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission, requireAnyPermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { getStorage } from '../services/storageSvc.js'
import { broadcast } from '../config/ws.js'
import { tillsMayNeedConfig } from '../services/posNotify.js'
import { tenantRoom } from '../services/screenSvc.js'
import {
  BRAND_FONT_LIMITS, FONT_FORMATS, FONT_WEIGHT_LIST, FONT_STYLES, FONT_MODULES, fontFormat, familyProblem, faceLabel,
} from '../../../shared/brandFonts.js'
import { cleanFontName } from '../../../shared/fonts.js'
import { DISPLAY_FONT_WEIGHTS } from '../../../shared/themeKit.js'
import { SCREEN_FONT_WEIGHTS } from '../../../shared/screenLayout.js'

// Google fonts the kiosk and menu screen designers offer beside the website's.
const LISTED = [...Object.keys(DISPLAY_FONT_WEIGHTS), ...Object.keys(SCREEN_FONT_WEIGHTS)]

const UUID = z.string().uuid()
const COLUMNS = 'id, family, weight, style, format, url, bytes, filename, licence_by, created_at'
// One file and four short fields: a little over the file's limit.
const UPLOAD_PARTS = { limits: { fileSize: BRAND_FONT_LIMITS.bytes + 1, files: 1, fields: 8 } }

/**
 * Fonts changed: kiosks (with the tills: one notice per group, at most once a
 * second) and menu screens read their config again, so they draw the font or
 * its fallback without waiting for their next pull.
 */
function fontsChanged(tenantId, log) {
  tillsMayNeedConfig(tenantId, log)
  try { broadcast(tenantRoom(tenantId), { type: 'screens.changed' }) } catch { /* no socket server */ }
}

export default async function brandFontsRoutes(app) {
  app.addHook('preHandler', requireAuth)

  app.get('/', { preHandler: requireAnyPermission(FONT_MODULES, 'view') }, async req => {
    return withTenant(req.tenantId, tx => tx`
      SELECT ${tx.unsafe(COLUMNS)} FROM brand_fonts WHERE tenant_id = ${req.tenantId}
       ORDER BY lower(family), weight, style`)
  })

  app.post('/', { preHandler: requirePermission('website', 'manage') }, async (req, reply) => {
    if (!req.isMultipart()) throw httpError(400, 'Send the font as a file.')
    const fields = {}
    let file = null
    for await (const part of req.parts(UPLOAD_PARTS)) {
      if (part.type === 'field') {
        fields[part.fieldname] = String(part.value ?? '').slice(0, 200)
      } else if (part.fieldname === 'file' && !file) {
        const chunks = []
        let total = 0
        for await (const chunk of part.file) {
          total += chunk.length
          if (total > BRAND_FONT_LIMITS.bytes) throw httpError(413, 'A font file can be 2 MB at most.')
          chunks.push(chunk)
        }
        if (part.file.truncated) throw httpError(413, 'A font file can be 2 MB at most.')
        file = { buffer: Buffer.concat(chunks), filename: String(part.filename || '').slice(0, 200) }
      } else {
        part.file?.resume()
      }
    }
    const problem = familyProblem(fields.family, { listed: LISTED })
    if (problem) throw httpError(400, problem)
    let family = cleanFontName(fields.family)
    const weight = Number(fields.weight || 400)
    if (!FONT_WEIGHT_LIST.includes(weight)) throw httpError(400, 'Pick the weight: 100 to 900.')
    const style = fields.style || 'normal'
    if (!FONT_STYLES.includes(style)) throw httpError(400, 'Pick the style: normal or italic.')
    if (fields.licence !== 'yes') throw httpError(400, 'Tick that your group has a licence to use this font on its website and in what it prints and sends.')
    if (!file || !file.buffer.length) throw httpError(400, 'Choose the font file.')
    const format = fontFormat(file.buffer)
    if (!format) throw httpError(422, 'That isn\'t a font file Macaroonie can use: upload the font file itself, whose name ends .woff2, .woff, .ttf or .otf. A font that came as a .zip: open the .zip first and upload the files inside.')

    const face = { family, weight, style }
    family = await withTenant(req.tenantId, async tx => {
      const [{ n }] = await tx`SELECT count(*)::int AS n FROM brand_fonts WHERE tenant_id = ${req.tenantId}`
      if (n >= BRAND_FONT_LIMITS.files) throw httpError(422, 'Your group has ' + BRAND_FONT_LIMITS.files + ' font files, the most it can have: remove one first.')
      // The family as the group first wrote it ('acme sans' joins Acme Sans):
      // a page matches font names whatever their capitals.
      const [had] = await tx`SELECT family FROM brand_fonts WHERE tenant_id = ${req.tenantId}
        AND lower(family) = lower(${family}) ORDER BY created_at, id LIMIT 1`
      const name = had?.family || family
      const [same] = await tx`SELECT 1 FROM brand_fonts WHERE tenant_id = ${req.tenantId}
        AND family = ${name} AND weight = ${weight} AND style = ${style}`
      if (same) throw httpError(409, faceLabel({ ...face, family: name }) + ' is uploaded already: remove it first to upload it again.')
      return name
    })
    face.family = family
    const { ext, mime } = FONT_FORMATS[format]
    const stored = await getStorage().put(req.tenantId, 'fonts', ext, mime, file.buffer)
    let row
    try {
      ;[row] = await withTenant(req.tenantId, tx => tx`
        INSERT INTO brand_fonts (tenant_id, family, weight, style, format, url, storage_key, bytes, filename, licence_by, created_by)
        VALUES (${req.tenantId}, ${family}, ${weight}, ${style}, ${format}, ${stored.url}, ${stored.key},
                ${file.buffer.length}, ${file.filename || null}, ${req.user?.email || req.user?.sub || 'unknown'},
                ${req.user?.sub || null})
        RETURNING ${tx.unsafe(COLUMNS)}`)
    } catch (err) {
      // Two uploads of one face at once: the second's file goes.
      await getStorage().delete(stored.url).catch(() => {})
      if (err?.code === '23505') throw httpError(409, faceLabel(face) + ' is uploaded already: remove it first to upload it again.')
      throw err
    }
    fontsChanged(req.tenantId, req.log)
    return reply.code(201).send(row)
  })

  app.delete('/:id', { preHandler: requirePermission('website', 'manage') }, async (req, reply) => {
    const id = UUID.parse(req.params.id)
    const [row] = await withTenant(req.tenantId, tx => tx`
      DELETE FROM brand_fonts WHERE id = ${id} AND tenant_id = ${req.tenantId} RETURNING url`)
    if (!row) throw httpError(404, 'Font not found')
    await getStorage().delete(row.url).catch(() => {})
    fontsChanged(req.tenantId, req.log)
    return reply.code(204).send()
  })
}
