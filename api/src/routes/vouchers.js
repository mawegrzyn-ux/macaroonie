// src/routes/vouchers.js
//
// Gift vouchers in the office (gift vouchers step V1, migration 327;
// docs/VOUCHERS.md 10), mounted at /api/vouchers by src/areas/vouchers.js.
// The rules are shared/vouchers.js, the reads and writes
// services/voucherSvc.js. Module vouchers: View reads, Manage changes the
// settings and designs.
//
//   GET    /settings               { enabled, settings, site, accounts_open, programme_on }
//   PUT    /settings               { enabled, settings } (whole; switching on needs the
//                                  website address, 422 code site; sets guest accounts)
//   GET    /catalog                dishes and sections (DishPicker), venues, order types
//   GET    /brand                  the card designer's "Use the brand" (V3): name, logo,
//                                  brand colours, the website's fonts, the terms
//   GET    /designs                every design in the office's order, with what stops
//                                  each going on sale and how many vouchers it has
//   POST   /designs                { name, kind, status, product, layout } (product and
//                                  layout may be left out: a new draft)
//   GET    /designs/:designId
//   PUT    /designs/:designId      the whole design; an item design's VAT is worked out
//                                  (itemVat()) and one with dishes at two rates refused;
//                                  the card (layout, V3) refused when a block is outside
//                                  it (422 code layout) or a picture isn't the tenant's
//                                  (422 code picture)
//   POST   /designs/:designId/copy a draft copy, last
//   PUT    /designs/order          { ids }: every design once, in the new order (drag)
//   DELETE /designs/:designId      only while it has no vouchers (409 has_vouchers: retire it)
//
// Later steps add the voucher record (V2), batches and print files (V4),
// emails (V5) and sales (W1) here.

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { whoDid } from '../middleware/sharedDevice.js'
import {
  ensureSettings, saveSettings, siteAddress, loadDesigns, loadDesign, saveDesign, orderDesigns, copyDesign, deleteDesign,
  catalog, accountsState, brand,
} from '../services/voucherSvc.js'
import { KINDS, DESIGN_STATUSES } from '../../../shared/vouchers.js'

const PERM = {
  view: requirePermission('vouchers', 'view'),
  manage: requirePermission('vouchers', 'manage'),
}
const Id = z.string().uuid()

export const SettingsBody = z.object({ enabled: z.boolean(), settings: z.record(z.any()) }).strict()
export const DesignBody = z.object({
  name: z.string().trim().min(1).max(80),
  kind: z.enum(KINDS),
  status: z.enum(DESIGN_STATUSES),
  product: z.record(z.any()),
  layout: z.record(z.any()),
}).strict()
// A new design may leave its product and layout out (a draft with the defaults).
const NewDesignBody = DesignBody.extend({
  status: z.enum(DESIGN_STATUSES).default('draft'),
  product: z.record(z.any()).default({}),
  layout: z.record(z.any()).default({}),
})
const OrderBody = z.object({ ids: z.array(Id).max(200) }).strict()

function designId(req) {
  const p = Id.safeParse(req.params.designId)
  if (!p.success) throw httpError(404, 'Design not found')
  return p.data
}

export default async function voucherRoutes(app) {
  app.addHook('preHandler', requireAuth)

  // ── Settings ────────────────────────────────────────────────────────────

  app.get('/settings', { preHandler: PERM.view }, async req => withTenant(req.tenantId, async tx => {
    const [s, site, accounts] = await Promise.all([
      ensureSettings(tx, req.tenantId), siteAddress(tx, req.tenantId), accountsState(tx, req.tenantId),
    ])
    return { ...s, site, ...accounts }
  }))

  app.put('/settings', { preHandler: PERM.manage }, async req => {
    const body = SettingsBody.parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      const saved = await saveSettings(tx, req.tenantId, body, whoDid(req))
      const [site, accounts] = await Promise.all([siteAddress(tx, req.tenantId), accountsState(tx, req.tenantId)])
      return { enabled: saved.enabled, settings: saved.settings, updated_at: saved.updated_at, updated_by: saved.updated_by, site, ...accounts }
    })
  })

  app.get('/catalog', { preHandler: PERM.view }, async req => withTenant(req.tenantId, tx => catalog(tx, req.tenantId)))

  app.get('/brand', { preHandler: PERM.view }, async req => withTenant(req.tenantId, tx => brand(tx, req.tenantId)))

  // ── Designs ─────────────────────────────────────────────────────────────

  app.get('/designs', { preHandler: PERM.view }, async req => withTenant(req.tenantId, tx => loadDesigns(tx, req.tenantId)))

  app.post('/designs', { preHandler: PERM.manage }, async (req, reply) => {
    const body = NewDesignBody.parse(req.body || {})
    const row = await withTenant(req.tenantId, tx => saveDesign(tx, req.tenantId, null, body, whoDid(req)))
    return reply.code(201).send(row)
  })

  app.put('/designs/order', { preHandler: PERM.manage }, async req => {
    const { ids } = OrderBody.parse(req.body || {})
    return withTenant(req.tenantId, tx => orderDesigns(tx, req.tenantId, ids))
  })

  app.get('/designs/:designId', { preHandler: PERM.view }, async req => {
    const id = designId(req)
    const d = await withTenant(req.tenantId, tx => loadDesign(tx, req.tenantId, id))
    if (!d) throw httpError(404, 'Design not found')
    return d
  })

  app.put('/designs/:designId', { preHandler: PERM.manage }, async req => {
    const id = designId(req)
    const body = DesignBody.parse(req.body || {})
    return withTenant(req.tenantId, tx => saveDesign(tx, req.tenantId, id, body, whoDid(req)))
  })

  app.post('/designs/:designId/copy', { preHandler: PERM.manage }, async (req, reply) => {
    const id = designId(req)
    const row = await withTenant(req.tenantId, tx => copyDesign(tx, req.tenantId, id, whoDid(req)))
    return reply.code(201).send(row)
  })

  app.delete('/designs/:designId', { preHandler: PERM.manage }, async req => {
    const id = designId(req)
    return withTenant(req.tenantId, tx => deleteDesign(tx, req.tenantId, id))
  })
}
