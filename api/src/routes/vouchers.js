// src/routes/vouchers.js
//
// Gift vouchers in the office (gift vouchers step V1, migration 327;
// docs/VOUCHERS.md 10), mounted at /api/vouchers by src/areas/vouchers.js.
// The rules are shared/vouchers.js, the reads and writes
// services/voucherSvc.js. Module vouchers: View reads, Manage changes the
// settings and designs and extends, re-addresses and re-codes a voucher;
// Manage plus owner or admin issues from the office, adjusts, cancels,
// freezes and forgets (V2).
//
//   GET    /settings               { enabled, settings, site, accounts_open, programme_on,
//                                  names, privacy_url, sender } (settingsWords())
//   PUT    /settings               { enabled, settings } (whole; switching on needs the
//                                  website address, 422 code site; sets guest accounts;
//                                  a box over its limit, a misspelt name placeholder or
//                                  a reply address that isn't one: 422, code the box)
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
// The voucher record (step V2). No reply carries a code, its hash, the page
// token or an email (the hints only), except the two that show a code once.
//   GET    /                        { rows, more }: q (number, last 4, name, whole email),
//                                   status (or never_sold), design, kind, form, channel, venue, expiring
//   GET    /summary                 outstanding, sold and redeemed this month, expiring in 30 days
//   GET    /sales  /sales/:saleId   office (and, from W1, website) purchases
//   GET    /other-payments          the tills' Other voucher payments no adjust has settled
//   GET    /:voucherId              one voucher, with its sale
//   GET    /:voucherId/history      oldest first, the balance after each row
//   POST   /issue                   owner/admin: { design_id, amount_pence, count 1-50, paid_by,
//                                   reference, buyer, recipient (one voucher), from_name, message }:
//                                   201 { sale, vouchers } with the codes, once
//   POST   /:voucherId/extend       manage: { expires_on, reason }
//   PATCH  /:voucherId/recipient    manage: { name, email }
//   POST   /:voucherId/reissue      manage: a new code, shown once; the old one stops
//   POST   /:voucherId/adjust       owner/admin: { amount_pence, reason, payment_id }
//   POST   /:voucherId/cancel       owner/admin: { reason, confirm: 'CANCEL' }
//   POST   /:voucherId/freeze       owner/admin: { reason }; /unfreeze likewise
//   POST   /:voucherId/forget       owner/admin: { role: buyer | recipient, confirm: 'FORGET' }
//
// Print files and printed card batches (step V4, migration 328; the files
// are services/voucherPrint.js). The files show codes: one voucher needs
// Manage and is recorded in its history, a batch's files need Manage plus
// owner or admin and every download is kept on the batch. The batch list
// and detail carry the cards' last 4 only.
//   GET    /:voucherId/print        manage: ?paper=a4|a6&format=html|pdf (sold and not
//                                   cancelled; 422 code no_pdf with no browser: html works)
//   GET    /batches                 every batch, newest first, with its cards sold and unsold
//   POST   /batches                 manage: { design_id, name, count 1-1000, value_pence | null }
//   GET    /batches/:batchId        one batch with its cards (last 4 only), files, panel notes
//   POST   /batches/:batchId/cancel owner/admin: { reason, confirm: 'CANCEL' }: unsold cards cancelled
//   GET    /batches/:batchId/print  owner/admin: ?format=pdf|sheet|csv&part= (parts of 100)
//
// Emails (step V5, migration 329). Office issue also takes deliver_on (a
// send date for the recipient's email, D25) and copy_to_buyer; a voucher
// emailed to its recipient comes back with code null and emailed { to_hint,
// due_at } (the code goes in the email, not to the office), and a new code
// is emailed to the holder on file (shown once when there is none, or when no
// email can go now: reissueRole()).
//   GET    /:voucherId/emails       its emails: due, sent or failed with the reason (hints only)
//   POST   /:voucherId/resend       use: the voucher again to the address on file, now;
//                                   RESENDS_A_DAY in 24 hours (429 resend_cap)
//
// Website sales (step W1, no migration; services/voucherSales.js): the Sales
// tab lists them with the office's, with their card payment, refunds and
// card disputes.
//   GET    /sales                   ?channel=web|office&status=&before=&limit=: newest first, a
//                                   page at a time ({ rows, next }; next goes back as before);
//                                   no status leaves out sales given up (failed, expired),
//                                   status=given_up lists only them, status=all every sale
//   GET    /sales/:saleId           one with its vouchers and refund_problem (null, or the
//                                   words the refund would answer 409 with)
//   POST   /sales/:saleId/refund    owner/admin: { reason }: a website sale whose voucher
//                                   was never spent, all of it back to the card on the
//                                   Stripe account it was paid to, the platform's fee given
//                                   back; its voucher cancelled (409 code refund otherwise)
//
// The shop on the website (step W2, migration 331): the page builder's
// preview of the shop block, for Website or Gift vouchers View.
//   GET    /shop                    { on: false } while Vouchers are off (the block shows
//                                   nothing), else the designs on sale on the website with
//                                   their cards, the website words, the brand and
//                                   payment { ready } (services/voucherSales.js builderShop())

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission, requireAnyPermission, requireRole, hasRole, permissionLevels } from '../middleware/auth.js'
import { permissionAtLeast } from '../config/modules.js'
import { httpError } from '../middleware/error.js'
import { whoDid } from '../middleware/sharedDevice.js'
import {
  ensureSettings, saveSettings, siteAddress, loadDesigns, loadDesign, saveDesign, orderDesigns, copyDesign, deleteDesign,
  catalog, accountsState, brand,
  officeIssue, searchVouchers, voucherDetail, voucherHistory, summary, loadSales, loadSale, otherVoucherPayments, todayMatters,
  extendVoucher, adjustVoucher, cancelVoucher, freezeVoucher, unfreezeVoucher, reissueCode, changeRecipient, forgetOnVoucher,
  makeBatch, loadBatches, loadBatch, cancelBatch, recordBatchDownload,
  emailsOf, resendVoucher,
} from '../services/voucherSvc.js'
import { voucherPrintJob, recordVoucherPrint, batchPrintJob, printFile, NO_PDF, CSP } from '../services/voucherPrint.js'
import { refundSale, builderShop, withRefundAccount } from '../services/voucherSales.js'
import { privacyPagePath } from '../services/businessNamesSvc.js'
import { senderFallback } from '../services/voucherEmails.js'
import { pdfAvailable } from '../services/pdfBrowser.js'
import {
  KINDS, FORMS, LIST_STATUSES, DESIGN_STATUSES, SELL_CHANNELS, PAID_BY, MAX_ISSUE, MESSAGE_MAX, REASON_MAX,
  CANCEL_WORD, FORGET_WORD, FORGET_ROLES, BATCH_MAX, PRINT_PAPERS, BATCH_FORMATS, SALE_FILTERS,
} from '../../../shared/vouchers.js'

const PERM = {
  view: requirePermission('vouchers', 'view'),
  use: requirePermission('vouchers', 'use'),
  manage: requirePermission('vouchers', 'manage'),
}
// Office issue, adjust, cancel, freeze, unfreeze and forget: Manage plus
// owner or admin (docs/VOUCHERS.md 2 and 12).
const OWNER_ADMIN = [PERM.manage, requireRole('owner', 'admin')]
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
function voucherId(req) {
  const p = Id.safeParse(req.params.voucherId)
  if (!p.success) throw httpError(404, 'Voucher not found')
  return p.data
}

// ── The voucher record (gift vouchers step V2) ──────────────────────────────

const blankToNull = v => (typeof v === 'string' && !v.trim() ? null : v)
const Email = z.preprocess(blankToNull, z.string().trim().max(200).email().nullable()).optional()
const Name = z.preprocess(blankToNull, z.string().trim().max(120).nullable()).optional()
const Person = z.object({ name: Name, email: Email }).strict()
const Reason = z.string().trim().min(1).max(REASON_MAX)

export const IssueBody = z.object({
  design_id: Id,
  amount_pence: z.number().int().positive().optional(),
  count: z.number().int().min(1).max(MAX_ISSUE),
  paid_by: z.enum(PAID_BY),
  reference: z.preprocess(blankToNull, z.string().trim().max(120).nullable()).optional(),
  buyer: Person.optional(),
  recipient: Person.optional(),
  from_name: z.preprocess(blankToNull, z.string().trim().max(80).nullable()).optional(),
  message: z.preprocess(blankToNull, z.string().trim().max(MESSAGE_MAX).nullable()).optional(),
  // V5: the recipient's email goes at the settings' send hour on this day (YYYY-MM-DD), else at once.
  deliver_on: z.preprocess(blankToNull, z.string().max(10).nullable()).optional(),
  copy_to_buyer: z.boolean().optional(),
}).strict()
const ListQuery = z.object({
  q: z.string().max(200).optional(),
  // A status, or never_sold (cancelled before it was ever sold; website steps' merge fixes).
  status: z.enum(LIST_STATUSES).optional(),
  design: Id.optional(),
  kind: z.enum(KINDS).optional(),
  form: z.enum(FORMS).optional(),
  channel: z.enum(SELL_CHANNELS).optional(),
  venue: z.union([Id, z.literal('head_office')]).optional(),
  expiring: z.coerce.number().int().min(1).max(366).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).max(100_000).default(0),
}).strict()
const ExtendBody = z.object({ expires_on: z.string().max(10), reason: Reason }).strict()
const AdjustBody = z.object({
  amount_pence: z.number().int().optional(),
  reason: Reason,
  payment_id: z.string().trim().min(1).max(64).optional(),
}).strict()
const CancelBody = z.object({ reason: Reason, confirm: z.literal(CANCEL_WORD) }).strict()
const ReasonBody = z.object({ reason: Reason }).strict()
const ForgetBody = z.object({ role: z.enum(FORGET_ROLES), confirm: z.literal(FORGET_WORD) }).strict()
const RecipientBody = Person
const TodayQuery = z.object({ venue_id: Id }).strict()
const PaymentsQuery = z.object({ days: z.coerce.number().int().min(1).max(366).default(60) }).strict()
// W1 review fixes: a page at a time, given-up sales only when asked for (voucherSvc loadSales()).
const SalesQuery = z.object({
  channel: z.enum(['web', 'office']).optional(),
  status: z.enum(SALE_FILTERS).optional(),
  before: Id.optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
}).strict()
const RefundBody = z.object({ reason: Reason }).strict()

// ── Print files and printed card batches (step V4) ──────────────────────────

const PrintQuery = z.object({
  paper: z.enum(PRINT_PAPERS).default('a4'),
  format: z.enum(['html', 'pdf']).default('html'),
}).strict()
export const BatchBody = z.object({
  design_id: Id,
  name: z.string().trim().min(1).max(80),
  count: z.number().int().min(1).max(BATCH_MAX),
  value_pence: z.number().int().positive().nullable().optional(),
}).strict()
const BatchPrintQuery = z.object({
  format: z.enum(BATCH_FORMATS).default('pdf'),
  part: z.coerce.number().int().min(1).max(Math.ceil(BATCH_MAX / 100)).default(1),
}).strict()

function batchId(req) {
  const p = Id.safeParse(req.params.batchId)
  if (!p.success) throw httpError(404, 'Batch not found')
  return p.data
}

/** A print file: never kept by a browser or a proxy (it shows codes); a page fetches nothing. */
function sendFile(reply, file) {
  reply.header('Cache-Control', 'no-store, private').header('Content-Type', file.type)
  if (file.type.startsWith('text/html')) reply.header('Content-Security-Policy', CSP)
  if (file.filename) reply.header('Content-Disposition', 'attachment; filename="' + file.filename + '"')
  return reply.send(file.body)
}

/**
 * What the settings show beside the boxes (business names): the names rule's
 * answer (brand, legal, values, newsletter: What buyers agree to's hint and
 * "Buyers see" line, the newsletter sentence), the privacy page buyers are
 * shown (privacyPagePath(): the live site's, null while it serves none) and
 * what an empty From name uses (sender:
 * { name, source, venue, line }).
 */
async function settingsWords(tx, tenantId) {
  const b = await brand(tx, tenantId)
  const [privacy_url, sender] = await Promise.all([privacyPagePath(tx, tenantId), senderFallback(tx, tenantId, b)])
  return { names: b.names, privacy_url, sender }
}

export default async function voucherRoutes(app) {
  app.addHook('preHandler', requireAuth)

  // ── Settings ────────────────────────────────────────────────────────────

  app.get('/settings', { preHandler: PERM.view }, async req => withTenant(req.tenantId, async tx => {
    const [s, site, accounts, words] = await Promise.all([
      ensureSettings(tx, req.tenantId), siteAddress(tx, req.tenantId), accountsState(tx, req.tenantId), settingsWords(tx, req.tenantId),
    ])
    return { ...s, site, ...accounts, ...words }
  }))

  app.put('/settings', { preHandler: PERM.manage }, async req => {
    const body = SettingsBody.parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      const saved = await saveSettings(tx, req.tenantId, body, whoDid(req))
      const [site, accounts, words] = await Promise.all([
        siteAddress(tx, req.tenantId), accountsState(tx, req.tenantId), settingsWords(tx, req.tenantId),
      ])
      return { enabled: saved.enabled, settings: saved.settings, updated_at: saved.updated_at, updated_by: saved.updated_by, site, ...accounts, ...words }
    })
  })

  app.get('/catalog', { preHandler: PERM.view }, async req => withTenant(req.tenantId, tx => catalog(tx, req.tenantId)))

  app.get('/brand', { preHandler: PERM.view }, async req => withTenant(req.tenantId, tx => brand(tx, req.tenantId)))

  // The page builder's shop block (W2): Website View is enough, as for loyalty's teaser.
  app.get('/shop', { preHandler: requireAnyPermission(['website', 'vouchers'], 'view') }, async req => builderShop(req.tenantId))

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

  // ── The voucher record (V2) ─────────────────────────────────────────────

  app.get('/', { preHandler: PERM.view }, async req => {
    const query = ListQuery.parse(req.query || {})
    return withTenant(req.tenantId, tx => searchVouchers(tx, req.tenantId, query))
  })

  app.get('/summary', { preHandler: PERM.view }, async req => withTenant(req.tenantId, tx => summary(tx, req.tenantId)))

  app.get('/sales', { preHandler: PERM.view }, async req => {
    const query = SalesQuery.parse(req.query || {})
    return withTenant(req.tenantId, tx => loadSales(tx, req.tenantId, query))
  })

  app.get('/sales/:saleId', { preHandler: PERM.view }, async req => {
    const p = Id.safeParse(req.params.saleId)
    if (!p.success) throw httpError(404, 'Sale not found')
    const sale = await withTenant(req.tenantId, tx => loadSale(tx, req.tenantId, p.data))
    if (!sale) throw httpError(404, 'Sale not found')
    // Paid on a Stripe account the group can't reach now (withRefundAccount():
    // not one it connected, nor its own account with keys of the same mode):
    // refunded in that account's dashboard.
    return withRefundAccount(req.tenantId, sale)
  })

  // W1: a website sale back to the card (services/voucherSales.js refundSale()).
  app.post('/sales/:saleId/refund', { preHandler: OWNER_ADMIN }, async req => {
    const p = Id.safeParse(req.params.saleId)
    if (!p.success) throw httpError(404, 'Sale not found')
    const { reason } = RefundBody.parse(req.body || {})
    return refundSale(req.tenantId, p.data, { reason, by: whoDid(req) })
  })

  // P2: what Today shows about vouchers at a venue (services/opsToday.js's vouchers source).
  app.get('/today', { preHandler: PERM.view }, async req => {
    const { venue_id } = TodayQuery.parse(req.query || {})
    const out = await withTenant(req.tenantId, tx => todayMatters(tx, req.tenantId, venue_id))
    if (!out) throw httpError(404, 'Venue not found')
    // Settling a payment (an adjust) and a dispute's hold are Manage plus owner or admin (OWNER_ADMIN).
    const levels = await permissionLevels(req, ['vouchers'])
    return { ...out, can_settle: hasRole(req, 'owner', 'admin') && permissionAtLeast(levels.vouchers, 'manage') }
  })

  app.get('/other-payments', { preHandler: PERM.view }, async req => {
    const { days } = PaymentsQuery.parse(req.query || {})
    return withTenant(req.tenantId, tx => otherVoucherPayments(tx, req.tenantId, { days }))
  })

  // The codes are in this reply only: shown once, never stored in plain text.
  app.post('/issue', { preHandler: OWNER_ADMIN }, async (req, reply) => {
    const body = IssueBody.parse(req.body || {})
    const out = await withTenant(req.tenantId, tx => officeIssue(tx, req.tenantId, body, whoDid(req)))
    return reply.code(201).send(out)
  })

  // ── Printed card batches (V4) ───────────────────────────────────────────

  app.get('/batches', { preHandler: PERM.view }, async req => withTenant(req.tenantId, tx => loadBatches(tx, req.tenantId)))

  app.post('/batches', { preHandler: PERM.manage }, async (req, reply) => {
    const body = BatchBody.parse(req.body || {})
    const made = await withTenant(req.tenantId, tx => makeBatch(tx, req.tenantId, body, whoDid(req)))
    return reply.code(201).send(made)
  })

  app.get('/batches/:batchId', { preHandler: PERM.view }, async req => {
    const id = batchId(req)
    const b = await withTenant(req.tenantId, tx => loadBatch(tx, req.tenantId, id))
    if (!b) throw httpError(404, 'Batch not found')
    return b
  })

  app.post('/batches/:batchId/cancel', { preHandler: OWNER_ADMIN }, async req => {
    const id = batchId(req)
    const { reason } = CancelBody.parse(req.body || {})
    return withTenant(req.tenantId, tx => cancelBatch(tx, req.tenantId, id, { reason, by: whoDid(req) }))
  })

  // A batch's file holds every card's code: owner or admin, each download
  // kept on the batch. The file is made outside the transaction (a browser
  // makes a PDF), then the download recorded.
  app.get('/batches/:batchId/print', { preHandler: OWNER_ADMIN }, async (req, reply) => {
    const id = batchId(req)
    const { format, part } = BatchPrintQuery.parse(req.query || {})
    if (format !== 'csv' && !pdfAvailable()) throw httpError(422, NO_PDF.batch, { code: 'no_pdf' })
    const job = await withTenant(req.tenantId, tx => batchPrintJob(tx, req.tenantId, id, { format, part }))
    const file = await printFile(job, { format })
    await withTenant(req.tenantId, tx => recordBatchDownload(tx, req.tenantId, id, { what: format, part: format === 'csv' ? null : part, by: whoDid(req) }))
    return sendFile(reply, file)
  })

  // One voucher to print at home or at the venue: its code is on it, so
  // Manage, and the print kept in its history.
  app.get('/:voucherId/print', { preHandler: PERM.manage }, async (req, reply) => {
    const id = voucherId(req)
    const { paper, format } = PrintQuery.parse(req.query || {})
    if (format === 'pdf' && !pdfAvailable()) throw httpError(422, NO_PDF.voucher, { code: 'no_pdf' })
    const job = await withTenant(req.tenantId, tx => voucherPrintJob(tx, req.tenantId, id, { paper }))
    const file = await printFile(job, { format })
    await withTenant(req.tenantId, tx => recordVoucherPrint(tx, req.tenantId, id, { paper, format, by: whoDid(req) }))
    return sendFile(reply, file)
  })

  app.get('/:voucherId', { preHandler: PERM.view }, async req => {
    const id = voucherId(req)
    const v = await withTenant(req.tenantId, tx => voucherDetail(tx, req.tenantId, id))
    if (!v) throw httpError(404, 'Voucher not found')
    return v
  })

  app.get('/:voucherId/history', { preHandler: PERM.view }, async req => {
    const id = voucherId(req)
    return withTenant(req.tenantId, async tx => {
      if (!(await voucherDetail(tx, req.tenantId, id))) throw httpError(404, 'Voucher not found')
      return voucherHistory(tx, req.tenantId, id)
    })
  })

  // ── Emails (V5) ─────────────────────────────────────────────────────────

  app.get('/:voucherId/emails', { preHandler: PERM.view }, async req => {
    const id = voucherId(req)
    return withTenant(req.tenantId, async tx => {
      if (!(await voucherDetail(tx, req.tenantId, id))) throw httpError(404, 'Voucher not found')
      return emailsOf(tx, req.tenantId, id)
    })
  })

  app.post('/:voucherId/resend', { preHandler: PERM.use }, async req => {
    const id = voucherId(req)
    return withTenant(req.tenantId, tx => resendVoucher(tx, req.tenantId, id, { by: whoDid(req) }))
  })

  app.post('/:voucherId/extend', { preHandler: PERM.manage }, async req => {
    const id = voucherId(req)
    const body = ExtendBody.parse(req.body || {})
    return withTenant(req.tenantId, tx => extendVoucher(tx, req.tenantId, id, { ...body, by: whoDid(req) }))
  })

  app.patch('/:voucherId/recipient', { preHandler: PERM.manage }, async req => {
    const id = voucherId(req)
    const body = RecipientBody.parse(req.body || {})
    return withTenant(req.tenantId, tx => changeRecipient(tx, req.tenantId, id, { ...body, by: whoDid(req) }))
  })

  // The new code is in this reply only, as at office issue.
  app.post('/:voucherId/reissue', { preHandler: PERM.manage }, async req => {
    const id = voucherId(req)
    return withTenant(req.tenantId, tx => reissueCode(tx, req.tenantId, id, { by: whoDid(req) }))
  })

  app.post('/:voucherId/adjust', { preHandler: OWNER_ADMIN }, async req => {
    const id = voucherId(req)
    const body = AdjustBody.parse(req.body || {})
    return withTenant(req.tenantId, tx => adjustVoucher(tx, req.tenantId, id, { ...body, by: whoDid(req) }))
  })

  app.post('/:voucherId/cancel', { preHandler: OWNER_ADMIN }, async req => {
    const id = voucherId(req)
    const { reason } = CancelBody.parse(req.body || {})
    return withTenant(req.tenantId, tx => cancelVoucher(tx, req.tenantId, id, { reason, by: whoDid(req) }))
  })

  app.post('/:voucherId/freeze', { preHandler: OWNER_ADMIN }, async req => {
    const id = voucherId(req)
    const { reason } = ReasonBody.parse(req.body || {})
    return withTenant(req.tenantId, tx => freezeVoucher(tx, req.tenantId, id, { reason, by: whoDid(req) }))
  })

  app.post('/:voucherId/unfreeze', { preHandler: OWNER_ADMIN }, async req => {
    const id = voucherId(req)
    const { reason } = ReasonBody.parse(req.body || {})
    return withTenant(req.tenantId, tx => unfreezeVoucher(tx, req.tenantId, id, { reason, by: whoDid(req) }))
  })

  app.post('/:voucherId/forget', { preHandler: OWNER_ADMIN }, async req => {
    const id = voucherId(req)
    const { role } = ForgetBody.parse(req.body || {})
    return withTenant(req.tenantId, tx => forgetOnVoucher(tx, req.tenantId, id, { role, by: whoDid(req) }))
  })
}
