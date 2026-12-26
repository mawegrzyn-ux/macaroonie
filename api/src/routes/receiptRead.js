// src/routes/receiptRead.js — mounted at /api/ai
//
// Pepper reads what petty cash was spent on (migration 197 for receipts).
// Under /api/ai for the longer proxy timeout. Nothing is saved here and the
// file isn't kept: the screens show what was read, the person checks it, and
// saving goes through the cash-up's own routes (routes/cashRecon.js).
//
//   POST /receipts/read    { venue_id, file: { name?, data } }
//        A petty cash receipt: { merchant, description, date, amount,
//        vat_amount, paid_by_card, category_id, notes, parts }. parts: what
//        falls into different expense categories, [{ description, amount,
//        vat_amount, category_id, items }], only when they make up the total.
//        items: the lines bought, [{ what, qty, amount }].
//   POST /receipts/items   { venue_id, expense_id }
//        The lines off a receipt saved already, read from its stored picture:
//        { expenses: [{ id, items }] }, one for each part of a split receipt.
//        PUT .../cash-recon/expenses/items saves them.
//   POST /statements/read  { venue_id, file }
//        A bank or card statement: { rows, left_out, unread, cut, notes }. rows: the
//        money out, [{ date, merchant, description, amount, category_id,
//        already: { date, description } | null, sent_in }]; left_out: how many
//        payments in and refunds weren't taken; unread: how many lines had
//        no amount that could be read; cut: how many rows were over
//        the limit; sent_in: that day takes no more expenses.
//                                  All: Cash-up use + Pepper

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { pepperOn } from '../services/aiJson.js'
import { FileIn, checkFiles, b64, MAX_PDF } from '../services/readFiles.js'
import { readReceipt, readReceiptItems } from '../services/receiptReadAi.js'
import { receiptForModel } from '../services/receiptPictures.js'
import { readStatement } from '../services/statementReadAi.js'
import { STATEMENT_DAYS, matchStatement, payments } from '../../../shared/cashExpenses.js'

const ReadBody = z.object({
  venue_id: z.string().uuid(),
  file: FileIn,
})

const ItemsBody = z.object({ venue_id: z.string().uuid(), expense_id: z.string().uuid() })

async function venueForReading(tenantId, venueId) {
  return withTenant(tenantId, async tx => {
    const [v] = await tx`SELECT currency FROM venues WHERE id = ${venueId} AND tenant_id = ${tenantId}`
    if (!v) throw httpError(404, 'Venue not found')
    const categories = await tx`
      SELECT id, name FROM cash_expense_categories
       WHERE venue_id = ${venueId} AND tenant_id = ${tenantId} AND is_active
       ORDER BY sort_order, created_at
    `
    return { categories, currency: v.currency || 'GBP' }
  })
}

export default async function receiptReadRoutes(app) {
  app.addHook('preHandler', requireAuth)

  const guards = {
    bodyLimit: b64(MAX_PDF) + 16 * 1024,
    preHandler: [requirePermission('cash_recon', 'use'), requirePermission('ai_assistant', 'view')],
    config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
  }
  const asked = async req => {
    const body = ReadBody.parse(req.body)
    await pepperOn(req.tenantId)
    const [file] = checkFiles([body.file])
    const venue = await venueForReading(req.tenantId, body.venue_id)
    return { venueId: body.venue_id, ask: { tenantId: req.tenantId, person: { sub: req.user?.sub, email: req.user?.email }, file, ...venue } }
  }

  app.post('/receipts/read', guards, async req => readReceipt((await asked(req)).ask))

  app.post('/receipts/items', guards, async req => {
    const { venue_id, expense_id } = ItemsBody.parse(req.body)
    await pepperOn(req.tenantId)
    const { currency } = await venueForReading(req.tenantId, venue_id)
    // Every part of the receipt: the same day, the same photo.
    const expenses = await withTenant(req.tenantId, tx => tx`
      SELECT e.id, e.description, e.amount, e.receipt_url, COALESCE(c.name, e.category) AS category
        FROM cash_expenses one
        JOIN cash_daily_reports r ON r.id = one.report_id AND r.tenant_id = ${req.tenantId}
        JOIN cash_expenses e ON e.report_id = one.report_id AND e.tenant_id = ${req.tenantId} AND e.receipt_url = one.receipt_url
        LEFT JOIN cash_expense_categories c ON c.id = e.category_id AND c.tenant_id = ${req.tenantId}
       WHERE one.id = ${expense_id} AND one.tenant_id = ${req.tenantId} AND r.venue_id = ${venue_id}
       ORDER BY e.created_at, e.id
    `)
    if (!expenses.length) throw httpError(404, 'That expense has no receipt to read.')
    const file = await receiptForModel(expenses[0].receipt_url)
    if (!file) throw httpError(422, 'The receipt\'s picture can\'t be opened, so its items can\'t be read. You can type them in.')
    const items = await readReceiptItems({
      tenantId: req.tenantId, person: { sub: req.user?.sub, email: req.user?.email }, file, currency,
      expenses: expenses.map(e => ({ description: e.description, category: e.category, amount: Number(e.amount) })),
    })
    if (!items.some(i => i.length)) throw httpError(422, 'No items could be read on that receipt. You can type them in.')
    return { expenses: expenses.map((e, i) => ({ id: e.id, items: items[i] })) }
  })

  app.post('/statements/read', guards, async req => {
    const { venueId, ask } = await asked(req)
    const read = await readStatement(ask)
    const dates = read.rows.map(r => r.date).filter(Boolean).sort()
    if (!dates.length) return { ...read, rows: read.rows.map(r => ({ ...r, already: null, sent_in: false })) }
    const from = dates[0], to = dates[dates.length - 1]
    const { expenses, sentIn } = await withTenant(req.tenantId, async tx => ({
      expenses: await tx`
        SELECT r.report_date::text AS date, e.amount, e.description, e.receipt_url
          FROM cash_expenses e
          JOIN cash_daily_reports r ON r.id = e.report_id AND r.tenant_id = ${req.tenantId}
         WHERE e.tenant_id = ${req.tenantId} AND r.venue_id = ${venueId} AND e.amount > 0
           AND r.report_date BETWEEN ${from}::date - ${STATEMENT_DAYS}::int AND ${to}::date + ${STATEMENT_DAYS}::int
         ORDER BY r.report_date, e.created_at, e.id
      `,
      sentIn: await tx`
        SELECT report_date::text AS date FROM cash_daily_reports
         WHERE tenant_id = ${req.tenantId} AND venue_id = ${venueId} AND status = 'submitted'
           AND report_date BETWEEN ${from}::date AND ${to}::date
      `,
    }))
    const locked = new Set(sentIn.map(d => d.date))
    const already = matchStatement(read.rows, payments(expenses))
    return {
      ...read,
      rows: read.rows.map((r, i) => ({
        ...r, already: already[i] ? { date: already[i].date, description: already[i].description } : null, sent_in: locked.has(r.date),
      })),
    }
  })
}
