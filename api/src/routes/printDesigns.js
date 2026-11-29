// src/routes/printDesigns.js
//
// Designs for printed kitchen tickets and receipts, /api/pos (migration 190;
// shared/pos/ticketLayout.js, services/printDesignSvc.js). Company wide, with
// which design prints where per location and each location's own words.
// Store tech view to read, manage to change.
//
//   GET    /print-designs?venue_id=            designs + which prints where (company, and that venue;
//                                              resolved: what that venue prints each use in)
//   POST   /print-designs                      { kind, name, copy_from?, layout? }
//   GET    /print-designs/:id                  a design, every location's changes, where it is used
//   PUT    /print-designs/:id                  { name, layout } (a kitchen layout's print_as: order | dish | each)
//   DELETE /print-designs/:id                  places using it go back to the company's or the built-in one,
//                                              kitchen printer boxes using it to their venue's kitchen design
//   PUT    /print-designs/:id/variations/:venueId   { texts, hidden } this location's words and hidden blocks
//   PUT    /print-design-uses                  { venue_id | null, use, design_id | null }
//   POST   /print-designs/logo                 { media_url, width_mm, dither } -> { bitmap }: a logo's dots
//                                              for the designer's preview (29 Nov 2026)
//   POST   /print-designs/:id/test-print       { printer_id, sample } a test print of the saved design on
//                                              one of the company's printers (a print job, kind 'test');
//                                              422 for a printer nothing collects tickets for
//
// A change tells every till and kiosk of the company to download its config
// again (pos.config), since designs and company choices reach every venue.
// A layout with a logo block is saved through withLogos(): the API makes the
// logo's dots from the Media library picture (a bitmap sent in is never kept).

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { broadcast } from '../config/ws.js'
import {
  LAYOUT_KINDS, USE_KEYS, kindOfUse, normaliseLayout, normaliseVariation, defaultLayout, SAMPLES, sampleTicket,
} from '../../../shared/pos/ticketLayout.js'
import { LOGO_WIDTHS, opsForPrinter, storedOps } from '../../../shared/pos/ticketGraphics.js'
import { jobPrinterProblem } from '../../../shared/pos/printing.js'
import { kitchenTicket, kitchenSlips, receipt } from '../../../shared/pos/tickets.js'
import { designView, loadUses, resolveUses, withLogos, logoBitmap, designLayouts, siteUrl } from '../services/printDesignSvc.js'
import { printConfig } from '../services/posSvc.js'

const canView = requirePermission('pos_setup', 'view')
const canManage = requirePermission('pos_setup', 'manage')
const UUID = z.string().uuid()
const by = req => req.user?.email ?? null
const MAX_DESIGNS = 50
const Layout = z.object({ blocks: z.array(z.any()).max(60) }).passthrough()

async function ownDesignRow(tx, tenantId, id) {
  const [d] = await tx`SELECT * FROM print_designs WHERE id = ${id} AND tenant_id = ${tenantId}`
  if (!d) throw httpError(404, 'Print design not found')
  return d
}

async function ownVenueId(tx, tenantId, venueId) {
  const [v] = await tx`SELECT id FROM venues WHERE id = ${venueId} AND tenant_id = ${tenantId}`
  if (!v) throw httpError(404, 'Venue not found')
  return v.id
}

/**
 * Kitchen printer boxes with a design of their own (kds_stations
 * settings.design_id, 28 Nov 2026), as where-used entries:
 * [{ design_id, venue_id, use: 'station', station_id, station_name }].
 */
async function boxUses(tx, tenantId, designId = null) {
  const rows = designId
    ? await tx`SELECT id, venue_id, name, settings->>'design_id' AS design_id FROM kds_stations
                WHERE tenant_id = ${tenantId} AND kind = 'printer' AND settings->>'design_id' = ${designId} ORDER BY name`
    : await tx`SELECT id, venue_id, name, settings->>'design_id' AS design_id FROM kds_stations
                WHERE tenant_id = ${tenantId} AND kind = 'printer' AND settings->>'design_id' IS NOT NULL ORDER BY name`
  return rows.map(r => ({ design_id: r.design_id, venue_id: r.venue_id, use: 'station', station_id: r.id, station_name: r.name }))
}
const boxUse = u => ({ venue_id: u.venue_id, use: u.use, station_id: u.station_id, station_name: u.station_name })

/** Every till and kiosk of the company downloads its config again. */
async function companyChanged(tx, tenantId) {
  const rows = await tx`SELECT id FROM venues WHERE tenant_id = ${tenantId}`
  for (const r of rows) broadcast('pos:' + r.id, { type: 'pos.config' })
}

export default async function printDesignRoutes(app) {
  app.addHook('preHandler', requireAuth)

  app.get('/print-designs', { preHandler: canView }, async req => {
    const venueId = req.query.venue_id ? UUID.parse(req.query.venue_id) : null
    return withTenant(req.tenantId, async tx => {
      if (venueId) await ownVenueId(tx, req.tenantId, venueId)
      const rows = await tx`SELECT * FROM print_designs WHERE tenant_id = ${req.tenantId} ORDER BY kind, lower(name), created_at`
      const uses = await loadUses(tx, req.tenantId)
      const boxes = await boxUses(tx, req.tenantId)
      return {
        designs: rows.map(designView),
        uses: { company: uses.company, venue: venueId ? uses.venues[venueId] || {} : null },
        // What the venue prints each use in (its own, else the company's), for
        // the kitchen printer box's "The venue's kitchen design (name)".
        resolved: venueId ? resolveUses(uses, venueId) : null,
        // Where each design is used, for the list and the delete confirm:
        // uses, and kitchen printer boxes with it as their own design.
        used_at: Object.fromEntries(rows.map(d => [d.id, [
          ...Object.entries(uses.company).filter(([, id]) => id === d.id).map(([use]) => ({ venue_id: null, use })),
          ...Object.entries(uses.venues).flatMap(([vid, m]) => Object.entries(m).filter(([, id]) => id === d.id).map(([use]) => ({ venue_id: vid, use }))),
          ...boxes.filter(b => b.design_id === d.id).map(boxUse),
        ]])),
        defaults: Object.fromEntries(LAYOUT_KINDS.map(k => [k, defaultLayout(k)])),
      }
    })
  })

  app.post('/print-designs', { preHandler: canManage }, async (req, reply) => {
    const b = z.object({
      kind: z.enum(LAYOUT_KINDS),
      name: z.string().trim().min(1).max(80),
      copy_from: UUID.nullable().optional(),
      layout: Layout.optional(),
    }).parse(req.body || {})
    const row = await withTenant(req.tenantId, async tx => {
      const [{ n }] = await tx`SELECT count(*)::int AS n FROM print_designs WHERE tenant_id = ${req.tenantId}`
      if (n >= MAX_DESIGNS) throw httpError(422, 'A company can have up to ' + MAX_DESIGNS + ' print designs')
      let layout = b.layout ? await withLogos(tx, req.tenantId, normaliseLayout(b.kind, b.layout)) : defaultLayout(b.kind)
      if (b.copy_from) {
        const src = await ownDesignRow(tx, req.tenantId, b.copy_from)
        if (src.kind !== b.kind) throw httpError(422, 'A ' + src.kind + ' design can\'t be copied into a ' + b.kind + ' design')
        // The copy keeps the logos' dots the API made for the design it copies.
        layout = normaliseLayout(src.kind, src.layout)
      }
      const [d] = await tx`
        INSERT INTO print_designs (tenant_id, kind, name, layout, created_by, updated_by)
        VALUES (${req.tenantId}, ${b.kind}, ${b.name}, ${tx.json(layout)}, ${by(req)}, ${by(req)})
        RETURNING *`
      return d
    })
    return reply.code(201).send(designView(row))
  })

  app.get('/print-designs/:id', { preHandler: canView }, async req => {
    const id = UUID.parse(req.params.id)
    return withTenant(req.tenantId, async tx => {
      const d = await ownDesignRow(tx, req.tenantId, id)
      const view = designView(d)
      const [variations, uses, boxes, site] = await Promise.all([
        tx`SELECT venue_id, texts, hidden, updated_at, updated_by FROM print_design_variations WHERE tenant_id = ${req.tenantId} AND design_id = ${id}`,
        tx`SELECT venue_id, use FROM print_design_uses WHERE tenant_id = ${req.tenantId} AND design_id = ${id}`,
        boxUses(tx, req.tenantId, id),
        siteUrl(tx, req.tenantId),
      ])
      return {
        ...view,
        // The company's website, for a QR code's {site} in the preview.
        site_url: site,
        variations: Object.fromEntries(variations.map(v => [v.venue_id, { ...normaliseVariation(view.layout, v), updated_at: v.updated_at, updated_by: v.updated_by }])),
        used_at: [...uses.map(u => ({ venue_id: u.venue_id, use: u.use })), ...boxes.map(boxUse)],
      }
    })
  })

  app.put('/print-designs/:id', { preHandler: canManage }, async req => {
    const id = UUID.parse(req.params.id)
    const b = z.object({ name: z.string().trim().min(1).max(80), layout: Layout }).parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      const d = await ownDesignRow(tx, req.tenantId, id)
      const layout = await withLogos(tx, req.tenantId, normaliseLayout(d.kind, b.layout), normaliseLayout(d.kind, d.layout))
      const [row] = await tx`
        UPDATE print_designs SET name = ${b.name}, layout = ${tx.json(layout)}, updated_at = now(), updated_by = ${by(req)}
         WHERE id = ${id} AND tenant_id = ${req.tenantId} RETURNING *`
      // Words and hidden blocks for blocks no longer in the design go.
      const vars = await tx`SELECT venue_id, texts, hidden FROM print_design_variations WHERE tenant_id = ${req.tenantId} AND design_id = ${id}`
      for (const v of vars) {
        const clean = normaliseVariation(layout, v)
        await tx`UPDATE print_design_variations SET texts = ${tx.json(clean.texts)}, hidden = ${clean.hidden}
                  WHERE tenant_id = ${req.tenantId} AND venue_id = ${v.venue_id} AND design_id = ${id}`
      }
      await companyChanged(tx, req.tenantId)
      return designView(row)
    })
  })

  app.delete('/print-designs/:id', { preHandler: canManage }, async req => {
    const id = UUID.parse(req.params.id)
    return withTenant(req.tenantId, async tx => {
      await ownDesignRow(tx, req.tenantId, id)
      await tx`DELETE FROM print_designs WHERE id = ${id} AND tenant_id = ${req.tenantId}`
      // Kitchen printer boxes that printed in it go back to their venue's
      // kitchen ticket design (loadKitchenConfig() also falls back on a
      // design that is gone).
      await tx`UPDATE kds_stations SET settings = settings - 'design_id'
                WHERE tenant_id = ${req.tenantId} AND kind = 'printer' AND settings->>'design_id' = ${id}`
      await companyChanged(tx, req.tenantId)
      return { ok: true }
    })
  })

  app.put('/print-designs/:id/variations/:venueId', { preHandler: canManage }, async req => {
    const id = UUID.parse(req.params.id)
    const venueId = UUID.parse(req.params.venueId)
    const b = z.object({
      texts: z.record(z.record(z.string().max(300))).default({}),
      hidden: z.array(z.string().max(40)).max(60).default([]),
    }).parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      const d = await ownDesignRow(tx, req.tenantId, id)
      await ownVenueId(tx, req.tenantId, venueId)
      const clean = normaliseVariation(normaliseLayout(d.kind, d.layout), b)
      if (!Object.keys(clean.texts).length && !clean.hidden.length) {
        await tx`DELETE FROM print_design_variations WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId} AND design_id = ${id}`
      } else {
        await tx`
          INSERT INTO print_design_variations (tenant_id, venue_id, design_id, texts, hidden, updated_by)
          VALUES (${req.tenantId}, ${venueId}, ${id}, ${tx.json(clean.texts)}, ${clean.hidden}, ${by(req)})
          ON CONFLICT (venue_id, design_id) DO UPDATE
            SET texts = EXCLUDED.texts, hidden = EXCLUDED.hidden, updated_at = now(), updated_by = EXCLUDED.updated_by`
      }
      broadcast('pos:' + venueId, { type: 'pos.config' })
      return clean
    })
  })

  // A logo's dots for the designer's preview, made as a save makes them
  // (logoBitmap()): the picture must be in the company's Media library.
  app.post('/print-designs/logo', { preHandler: canManage }, async req => {
    const b = z.object({
      media_url: z.string().trim().min(1).max(1000),
      width_mm: z.number().refine(v => LOGO_WIDTHS.includes(v), 'Pick one of the logo widths'),
      dither: z.boolean().default(true),
    }).parse(req.body || {})
    const bitmap = await withTenant(req.tenantId, tx => logoBitmap(tx, req.tenantId, b))
    return { bitmap }
  })

  // A test print of the saved design on one of the company's printers, with
  // the example order the designer shows and that printer's venue's words: a
  // print job like any other (kind 'test'), collected by the venue hub or by
  // the till, kitchen screen or hub the printer is plugged into. A printer
  // nothing collects for (plugged into a kiosk, which prints only its own
  // receipts; a network printer at a venue with no hub) is refused with why
  // (jobPrinterProblem()): its job would wait for ever. An impact printer
  // gets it without logos or QR codes.
  app.post('/print-designs/:id/test-print', { preHandler: canManage }, async (req, reply) => {
    const id = UUID.parse(req.params.id)
    const b = z.object({ printer_id: UUID, sample: z.string().max(40).optional() }).parse(req.body || {})
    const job = await withTenant(req.tenantId, async tx => {
      const d = await ownDesignRow(tx, req.tenantId, id)
      const [p] = await tx`
        SELECT id, venue_id, name, connection, device_id, impact, is_active FROM pos_printers
         WHERE id = ${b.printer_id} AND tenant_id = ${req.tenantId}`
      if (!p) throw httpError(404, 'Printer not found')
      if (!p.is_active) throw httpError(422, p.name + ' is switched off (Store tech > Printers)')
      const devices = await tx`
        SELECT id, kind FROM pos_devices
         WHERE tenant_id = ${req.tenantId} AND venue_id = ${p.venue_id} AND revoked_at IS NULL AND secret_hash IS NOT NULL`
      const problem = jobPrinterProblem(p, devices, { kind: d.kind })
      if (problem) throw httpError(422, problem)
      const layout = (await designLayouts(tx, req.tenantId, p.venue_id, [id]))[id] || normaliseLayout(d.kind, d.layout)
      const cfg = await printConfig(tx, req.tenantId, p.venue_id)
      const s = cfg.settings || {}
      const key = SAMPLES[d.kind].some(x => x.key === b.sample) ? b.sample : SAMPLES[d.kind][0].key
      const venue = { name: s.receipt_name || cfg.venue?.name, address: s.receipt_address || [], vatNumber: s.vat_number || null }
      const ticket = sampleTicket(d.kind, key, venue, new Date(), { site: layout.site_url || '' })
      const ops = d.kind === 'kitchen' ? kitchenTicket(kitchenSlips(ticket, layout)[0], layout) : receipt(ticket, layout)
      const title = 'Test print: ' + d.name
      const [row] = await tx`
        INSERT INTO pos_print_jobs (tenant_id, venue_id, printer_id, kind, title, ops, created_at)
        SELECT ${req.tenantId}, ${p.venue_id}, ${p.id}, 'test', ${title},
               ${tx.json(storedOps([{ t: 'text', text: '** TEST PRINT **', align: 'center', bold: true }, ...opsForPrinter(ops, p)]))}, c.at
          FROM (SELECT clock_timestamp() AS at) c
        RETURNING id, venue_id, status, created_at`
      return { ...row, printer: { id: p.id, name: p.name, connection: p.connection, impact: p.impact } }
    })
    broadcast('pos:' + job.venue_id, { type: 'pos.print' })
    return reply.code(201).send(job)
  })

  app.put('/print-design-uses', { preHandler: canManage }, async req => {
    const b = z.object({
      venue_id: UUID.nullable(),
      use: z.enum(USE_KEYS),
      design_id: UUID.nullable(),
    }).parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      if (b.venue_id) await ownVenueId(tx, req.tenantId, b.venue_id)
      if (b.design_id) {
        const d = await ownDesignRow(tx, req.tenantId, b.design_id)
        if (d.kind !== kindOfUse(b.use)) throw httpError(422, 'Pick a ' + kindOfUse(b.use) + ' design for this')
      }
      if (b.venue_id) await tx`DELETE FROM print_design_uses WHERE tenant_id = ${req.tenantId} AND venue_id = ${b.venue_id} AND use = ${b.use}`
      else await tx`DELETE FROM print_design_uses WHERE tenant_id = ${req.tenantId} AND venue_id IS NULL AND use = ${b.use}`
      if (b.design_id) {
        await tx`INSERT INTO print_design_uses (tenant_id, venue_id, use, design_id, updated_by)
                 VALUES (${req.tenantId}, ${b.venue_id}, ${b.use}, ${b.design_id}, ${by(req)})`
      }
      if (b.venue_id) broadcast('pos:' + b.venue_id, { type: 'pos.config' })
      else await companyChanged(tx, req.tenantId)
      const uses = await loadUses(tx, req.tenantId, b.venue_id)
      return { company: uses.company, venue: b.venue_id ? uses.venues[b.venue_id] || {} : null }
    })
  })
}
