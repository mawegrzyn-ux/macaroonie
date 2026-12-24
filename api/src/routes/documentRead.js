// src/routes/documentRead.js — mounted at /api/ai
//
// Pepper reads documents for forms (migration 197). Under /api/ai so the
// longer proxy timeout for Pepper applies (scripts/ensure-nginx-ai-timeout.sh).
//
//   POST /invoices/read  { po_id, files: [{ name?, data (base64) }] }
//        A supplier invoice or delivery note while a delivery is booked in.
//        A delivery without an order (migration 238) has no order yet:
//        { venue_id, supplier_id } instead of po_id, when Purchasing
//        settings let the caller book one in; the reading is joined to the
//        order made when the delivery is saved.
//        The files are kept, private (services/invoiceFiles.js), with what was read in
//        purchase_invoices; the receive route applies it (invoice_id) once
//        the person has checked it. Returns { invoice, lines, catalogue }:
//        lines matched to the order's lines (match.line_id) or to the
//        supplier's other products (match.quote_id, listed in catalogue).
//        Prices only for people who see purchasing prices.
//                                  Purchasing or Order approval manage + Pepper
//   POST /credit-notes/read  { return_id, files }
//        A supplier's credit note for a return or a credit request:
//        { reading_id, credit_note_number, credit_note_date, credit_amount
//        (before VAT), total, matches, warnings, notes }. Kept as an invoice
//        is; POST /purchasing/returns/:id/credit { reading_id } records it.
//        Amounts only for people who see purchasing prices.
//                                  Order approval manage + Pepper
//   POST /receipts/read  { venue_id, file: { name?, data } }
//        A petty cash receipt: { merchant, description, date, amount,
//        vat_amount, paid_by_card, category_id, notes }. Nothing is saved.
//                                  Cash reconciliation manage + Pepper
//
// Files: JPEG, PNG, WebP or GIF photos up to 5 MB each and PDFs up to 10 MB
// (checked from their first bytes); invoices up to 6 files and 20 MB together.

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission, requireAnyPermission, permissionLevel, permissionLevels } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { pepperOn } from '../services/aiJson.js'
import { detectFile } from '../ai/attachments.js'
import { keepInvoiceFiles, dropInvoiceFiles } from '../services/invoiceFiles.js'
import { readCreditNote } from '../services/creditNoteReadAi.js'
import { loadReturn } from '../services/purchaseReturnsSvc.js'
import {
  loadPo, loadPoLines, invoiceView, loadVenue, loadPurchasingSettings, mayReceiveWithoutOrder, withoutOrderRefusal,
} from '../services/purchasingSvc.js'
import { readInvoice, MAX_CATALOGUE } from '../services/invoiceReadAi.js'
import { readReceipt } from '../services/receiptReadAi.js'
import { packLabel, quotePrice, noOrderWho, seesPurchasingPrices, PRICES_MODULE } from '../../../shared/procurement.js'
import { ASSISTANT_NAME } from '../../../shared/assistant.js'

const MAX_IMAGE = 5 * 1024 * 1024
const MAX_PDF = 10 * 1024 * 1024
const MAX_TOTAL = 20 * 1024 * 1024
const MAX_INVOICE_FILES = 6
const b64 = n => Math.ceil(n / 3) * 4 + 4

const FileIn = z.object({
  name: z.string().max(200).optional(),
  data: z.string().min(8).max(b64(MAX_PDF)).regex(/^[A-Za-z0-9+/]+={0,2}$/, 'A file didn\'t arrive whole'),
})

const InvoiceBody = z.object({
  po_id: z.string().uuid().optional(),
  // A delivery without an order: whose it is.
  venue_id: z.string().uuid().optional(),
  supplier_id: z.string().uuid().optional(),
  files: z.array(FileIn).min(1, 'Add a photo or a PDF of the invoice').max(MAX_INVOICE_FILES, 'Up to ' + MAX_INVOICE_FILES + ' files at a time'),
}).refine(b => b.po_id || (b.venue_id && b.supplier_id), 'Say which order, or which venue and supplier, the invoice is for')

const ReceiptBody = z.object({
  venue_id: z.string().uuid(),
  file: FileIn,
})

/** Checked files: [{ name, media_type, data, buffer }] (photos and PDFs only). */
function checkFiles(list) {
  let total = 0
  const out = list.map((f, i) => {
    const buffer = Buffer.from(f.data, 'base64')
    const label = f.name || 'File ' + (i + 1)
    let kind = null
    try { kind = detectFile(buffer, f.name || '') } catch { kind = null }
    if (!kind || (kind.kind !== 'image' && kind.kind !== 'pdf')) throw httpError(422, label + ' isn\'t a photo or a PDF: use JPEG, PNG, WebP, GIF or PDF.')
    if (buffer.length > (kind.kind === 'pdf' ? MAX_PDF : MAX_IMAGE)) {
      throw httpError(413, label + ' is too big: photos up to 5 MB, PDFs up to 10 MB.')
    }
    total += buffer.length
    return { name: String(f.name || '').slice(0, 200) || null, media_type: kind.media_type, data: f.data, buffer }
  })
  if (total > MAX_TOTAL) throw httpError(413, 'Those files are too big together: up to 20 MB at a time.')
  return out
}


const CreditNoteBody = z.object({
  return_id: z.string().uuid(),
  files: z.array(FileIn).min(1, 'Add a photo or a PDF of the credit note').max(MAX_INVOICE_FILES, 'Up to ' + MAX_INVOICE_FILES + ' files at a time'),
})

/** Keeps the files, private, and the reading with them; the files go again when it can't be saved. */
async function keepReading(tenantId, files, row) {
  const stored = await keepInvoiceFiles(files)
  try {
    return await withTenant(tenantId, async tx => {
      const [r] = await tx`
        INSERT INTO purchase_invoices ${tx({ ...row, tenant_id: tenantId, files: tx.json(stored), lines: tx.json(row.lines) })}
        RETURNING *, invoice_date::text AS invoice_date`
      return r
    })
  } catch (err) {
    await dropInvoiceFiles(stored)
    throw err
  }
}

export default async function documentReadRoutes(app) {
  app.addHook('preHandler', requireAuth)

  app.post('/invoices/read', {
    bodyLimit: b64(MAX_TOTAL) + 64 * 1024,
    preHandler: [requireAnyPermission(['purchasing', 'purchasing_approve'], 'manage'), requirePermission('ai_assistant', 'view')],
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, async req => {
    const body = InvoiceBody.parse(req.body)
    await pepperOn(req.tenantId)
    const files = checkFiles(body.files)
    const prices = (await permissionLevel(req, 'purchasing_setup')) !== 'none'

    const lv = body.po_id ? null : await permissionLevels(req, ['purchasing', 'purchasing_approve'])
    const { po, lines, catalogue, currency } = await withTenant(req.tenantId, async tx => {
      let po, lines
      if (body.po_id) {
        po = await loadPo(tx, req.tenantId, body.po_id)
        if (po.status === 'cancelled') throw httpError(409, 'This order was cancelled, so it can\'t be booked in')
        lines = await loadPoLines(tx, req.tenantId, po.id)
      } else {
        // No order yet: the supplier's products are all there is to match.
        const setting = noOrderWho(await loadPurchasingSettings(tx, req.tenantId), { venueId: body.venue_id, supplierId: body.supplier_id })
        if (!mayReceiveWithoutOrder(setting, lv)) throw withoutOrderRefusal(setting)
        const venue = await loadVenue(tx, req.tenantId, body.venue_id)
        const [s] = await tx`SELECT id, name, is_active FROM suppliers WHERE id = ${body.supplier_id} AND tenant_id = ${req.tenantId}`
        if (!s) throw httpError(404, 'Supplier not found')
        if (!s.is_active) throw httpError(422, `${s.name} is switched off in Suppliers`)
        po = { id: null, venue_id: venue.id, supplier_id: s.id, supplier_name: s.name, status: 'sent' }
        lines = []
      }
      const onOrder = new Set(lines.map(l => l.quote_id).filter(Boolean))
      const quotes = await tx`
        SELECT q.id, q.item_id, q.supplier_code, q.product_name, q.pack_name, q.pack_unit,
               q.pack_count::float8 AS pack_count, q.pack_qty::float8 AS pack_qty, q.pack_base_qty::float8 AS pack_base_qty,
               q.price::float8 AS price, q.vat_rate::float8 AS vat_rate,
               COALESCE((SELECT jsonb_object_agg(vp.venue_id::text, vp.price::float8)
                           FROM inv_quote_venue_prices vp
                          WHERE vp.quote_id = q.id AND vp.tenant_id = ${req.tenantId}), '{}'::jsonb) AS venue_prices,
               i.name AS item_name, i.base_unit, i.storage
          FROM inv_quotes q
          JOIN inv_items i ON i.id = q.item_id AND i.tenant_id = ${req.tenantId}
         WHERE q.tenant_id = ${req.tenantId} AND q.supplier_id = ${po.supplier_id} AND q.is_active AND i.is_active
         ORDER BY lower(i.name)
         LIMIT ${MAX_CATALOGUE + onOrder.size}
      `
      const [v] = await tx`SELECT currency FROM venues WHERE id = ${po.venue_id} AND tenant_id = ${req.tenantId}`
      const catalogue = quotes.filter(q => !onOrder.has(q.id)).map(q => ({ ...q, pack_label: packLabel(q) }))
      return { po, lines, catalogue, currency: v?.currency || 'GBP' }
    })

    const read = await readInvoice({
      tenantId: req.tenantId, person: { sub: req.user?.sub, email: req.user?.email },
      files, po, lines, catalogue, currency,
    })

    // Keep the files with the order (the invoice is a record of what was charged).
    const h = read.header
    const row = await keepReading(req.tenantId, files, {
      po_id: po.id, venue_id: po.venue_id, supplier_id: po.supplier_id,
      supplier_name: h.supplier_name, invoice_number: h.invoice_number, invoice_date: h.invoice_date,
      prices_include_vat: h.prices_include_vat, subtotal: h.subtotal, vat: h.vat,
      delivery_charge: h.delivery_charge, total: h.total, lines: read.lines, notes: h.notes,
      read_by: req.user?.email ?? null,
    })

    // The supplier's other products a line was matched to, for the review.
    const used = new Set(read.lines.map(l => l.match?.kind === 'quote' && l.match.quote_id).filter(Boolean))
    return {
      invoice: invoiceView(row, prices),
      catalogue: catalogue.filter(q => used.has(q.id)).map(q => ({
        quote_id: q.id, item_id: q.item_id, item_name: q.item_name, product_name: q.product_name,
        supplier_code: q.supplier_code, pack_label: q.pack_label, base_unit: q.base_unit, storage: q.storage,
        vat_rate: q.vat_rate, ...(prices ? { price: quotePrice(q, po.venue_id) } : {}),
      })),
    }
  })

  app.post('/credit-notes/read', {
    bodyLimit: b64(MAX_TOTAL) + 64 * 1024,
    preHandler: [requirePermission('purchasing_approve', 'manage'), requirePermission('ai_assistant', 'view')],
    config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
  }, async req => {
    const body = CreditNoteBody.parse(req.body)
    await pepperOn(req.tenantId)
    const files = checkFiles(body.files)
    const prices = seesPurchasingPrices(await permissionLevel(req, PRICES_MODULE))
    const { ret, currency } = await withTenant(req.tenantId, async tx => {
      const ret = await loadReturn(tx, req.tenantId, body.return_id)
      if (ret.status === 'cancelled') throw httpError(409, 'This return was cancelled, so there is no credit to record', { code: 'return_status' })
      const [v] = await tx`SELECT currency FROM venues WHERE id = ${ret.venue_id} AND tenant_id = ${req.tenantId}`
      return { ret, currency: v?.currency || 'GBP' }
    })
    const read = await readCreditNote({ tenantId: req.tenantId, person: { sub: req.user?.sub, email: req.user?.email }, files, ret, currency })
    const h = read.header
    const row = await keepReading(req.tenantId, files, {
      kind: 'credit_note', return_id: ret.id, po_id: ret.po_id, venue_id: ret.venue_id, supplier_id: ret.supplier_id,
      supplier_name: h.supplier_name, invoice_number: h.invoice_number, invoice_date: h.invoice_date, prices_include_vat: false,
      subtotal: h.subtotal, vat: h.vat, total: h.total, lines: read.lines, notes: h.notes, read_by: req.user?.email ?? null,
    })
    return {
      reading_id: row.id, credit_note_number: h.invoice_number, credit_note_date: h.invoice_date, matches: read.matches, warnings: read.warnings, notes: h.notes,
      ...(prices ? { credit_amount: h.subtotal, vat: h.vat, total: h.total, lines: read.lines } : {}),
    }
  })

  app.post('/receipts/read', {
    bodyLimit: b64(MAX_PDF) + 16 * 1024,
    preHandler: [requirePermission('cash_recon', 'use'), requirePermission('ai_assistant', 'view')],
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
  }, async req => {
    const body = ReceiptBody.parse(req.body)
    await pepperOn(req.tenantId)
    const [file] = checkFiles([body.file])
    const { categories, currency } = await withTenant(req.tenantId, async tx => {
      const [v] = await tx`SELECT currency FROM venues WHERE id = ${body.venue_id} AND tenant_id = ${req.tenantId}`
      if (!v) throw httpError(404, 'Venue not found')
      const categories = await tx`
        SELECT id, name FROM cash_expense_categories
         WHERE venue_id = ${body.venue_id} AND tenant_id = ${req.tenantId} AND is_active
         ORDER BY sort_order, created_at
      `
      return { categories, currency: v.currency || 'GBP' }
    })
    return readReceipt({
      tenantId: req.tenantId, person: { sub: req.user?.sub, email: req.user?.email },
      file, categories, currency,
    })
  })
}
