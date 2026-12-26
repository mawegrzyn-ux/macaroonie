// src/services/purchaseReturnsSvc.js
//
// Returns to the supplier and their credit notes (inventory phase 9b,
// migration 321; docs/INVENTORY.md 6.4): loading them, what of a delivery can
// still go back, the supplier's copy (HTML for print, a PDF through
// pdfDoc.js) and emailing it, as a purchase order is emailed (sendPoEmail() in
// purchasingSvc.js: after the transaction that checks it, the error kept on
// the return when the email fails). The rules are shared/returns.js; the
// routes are routes/purchaseReturns.js; the stock move each line makes is the
// stock area's (returnMoves in services/stockSvc.js).
//
// Every query filters tenant_id itself. Money is stripped by returnView()
// for people who don't see purchasing prices; the supplier's copy always
// carries it (it is the document the supplier gets, as a purchase order is).

import { withTenant, withSystem } from '../config/db.js'
import { everyVenue } from '../config/venueLimit.js'
import { httpError } from '../middleware/error.js'
import { env } from '../config/env.js'
import { loadVenue, loadPoLines, productOf, supplierDocumentName } from './purchasingSvc.js'
import { PdfDoc, A4, fitText, wrapText } from './pdfDoc.js'
import { sendEmail, emailCredentials } from './emailSvc.js'
import { outcomeOf, reasonOf, worthRetrying, STUCK_MINUTES, UNSURE } from './poEmailSvc.js'
import { poNumberLabel, fmtNum } from '../../../shared/procurement.js'
import {
  returnNumberLabel, returnedOf, returnableLines, returnPrefill, returnActions, creditOwed, creditOverdue, daysWaiting,
  creditDifference, isClaim, reasonLabel, paidPrice, paidVatRate, RETURN_STATUSES, RETURN_SENT_VIA, CREDIT_OVERDUE_DAYS,
} from '../../../shared/returns.js'

const num = v => (v == null || v === '' ? 0 : Number(v))

// A return with what its lists need: the supplier, the venue, the delivery's number and day.
const RETURN_SELECT = `
  r.id, r.number, r.kind, r.invoice_id, i.invoice_number, r.venue_id, r.po_id, r.supplier_id, r.status, r.note, r.returned_at, r.created_at, r.created_by,
  r.credit_expected::float8 AS credit_expected, r.credit_vat::float8 AS credit_vat,
  r.sent_at, r.sent_by, r.sent_via, r.sent_to, r.send_error, r.send_tries, r.send_next_at, r.send_started_at, r.chased_at, r.chased_by,
  r.credit_note_number, r.credit_note_date::text AS credit_note_date, r.credit_amount::float8 AS credit_amount,
  r.credited_at, r.credited_by, r.refused_at, r.refused_by, r.refuse_note,
  r.cancelled_at, r.cancelled_by, r.cancel_note, r.history, r.updated_at,
  s.name AS supplier_name, s.email AS supplier_email, s.credit_days, v.name AS venue_name,
  po.number AS po_number, po.delivery_date::text AS po_delivery_date, po.received_at AS po_received_at,
  (SELECT count(*)::int FROM purchase_return_lines rl WHERE rl.return_id = r.id AND rl.tenant_id = r.tenant_id) AS line_count`

/**
 * Returns by what is asked: ids, a delivery (poId), a venue, statuses, those
 * whose credit is still owed (owed) or overdue at a moment (overdueAt: each
 * supplier's own days, creditDays()), newest first; limit at most 500.
 */
export async function loadReturns(tx, tenantId, { ids = null, poId = null, venueId = null, supplierId = null, statuses = null, owed = false, overdueAt = null, limit = 200, lock = false } = {}) {
  return tx`
    SELECT ${tx.unsafe(RETURN_SELECT)}
      FROM purchase_returns r
      JOIN suppliers s ON s.id = r.supplier_id AND s.tenant_id = r.tenant_id
      JOIN venues v ON v.id = r.venue_id AND v.tenant_id = r.tenant_id
      JOIN purchase_orders po ON po.id = r.po_id AND po.tenant_id = r.tenant_id
      LEFT JOIN purchase_invoices i ON i.id = r.invoice_id AND i.tenant_id = r.tenant_id
     WHERE r.tenant_id = ${tenantId}
       ${ids ? tx`AND r.id = ANY(${ids}::uuid[])` : tx``}
       ${poId ? tx`AND r.po_id = ${poId}` : tx``}
       ${venueId ? tx`AND r.venue_id = ${venueId}` : tx``}
       ${supplierId ? tx`AND r.supplier_id = ${supplierId}` : tx``}
       ${statuses?.length ? tx`AND r.status = ANY(${statuses}::text[])` : tx``}
       ${owed || overdueAt ? tx`AND r.status IN ('open', 'sent')` : tx``}
       ${overdueAt ? tx`AND r.returned_at <= ${overdueAt}::timestamptz - make_interval(days => COALESCE(s.credit_days, ${CREDIT_OVERDUE_DAYS}))` : tx``}
     ORDER BY r.returned_at DESC, r.number DESC
     LIMIT ${Math.min(Math.max(Number(limit) || 200, 1), 500)}
     ${lock ? tx`FOR UPDATE OF r` : tx``}`
}

/** One return of the group, or 404. */
export async function loadReturn(tx, tenantId, id, { lock = false } = {}) {
  const [r] = await loadReturns(tx, tenantId, { ids: [id], limit: 1, lock })
  if (!r) throw httpError(404, 'Return not found')
  return r
}

/** The lines of these returns: Map(return_id -> [line]). */
export async function loadReturnLines(tx, tenantId, returnIds) {
  if (!returnIds.length) return new Map()
  const rows = await tx`
    SELECT rl.id, rl.return_id, rl.po_line_id, rl.item_id, rl.item_name, rl.product_name, rl.supplier_code, rl.pack_label,
           rl.base_unit, rl.pack_base_qty::float8 AS pack_base_qty, rl.qty::float8 AS qty, rl.qty_base::float8 AS qty_base,
           rl.price::float8 AS price, rl.vat_rate::float8 AS vat_rate, rl.credit_expected::float8 AS credit_expected,
           rl.reason, rl.note, rl.sort_order, rl.claim_key
      FROM purchase_return_lines rl
     WHERE rl.tenant_id = ${tenantId} AND rl.return_id = ANY(${returnIds}::uuid[])
     ORDER BY rl.return_id, rl.sort_order, rl.item_name`
  const out = new Map()
  for (const l of rows) {
    if (!out.has(l.return_id)) out.set(l.return_id, [])
    out.get(l.return_id).push(l)
  }
  return out
}

/**
 * Packs of each line of a delivery already going back on returns not
 * cancelled (returnedOf()), the return `except` left out.
 */
export async function returnedOnPo(tx, tenantId, poId, { except = null } = {}) {
  const rows = await tx`
    SELECT rl.po_line_id, rl.qty::float8 AS qty, r.status
      FROM purchase_return_lines rl
      JOIN purchase_returns r ON r.id = rl.return_id AND r.tenant_id = rl.tenant_id
     WHERE rl.tenant_id = ${tenantId} AND r.po_id = ${poId} AND r.status <> 'cancelled' AND r.kind = 'return'
       AND (${except}::uuid IS NULL OR r.id <> ${except}::uuid)`
  return returnedOf(rows)
}

/**
 * What of a delivery can still go back: returnableLines() over its lines,
 * each with returnPrefill() (a damaged line as damaged, a substituted one as
 * the wrong item). prices: whether the price paid may be shown.
 */
export async function returnableFor(tx, tenantId, poId, { prices = false } = {}) {
  const [lines, returned] = await Promise.all([loadPoLines(tx, tenantId, poId), returnedOnPo(tx, tenantId, poId)])
  return returnableLines(lines, returned).map(l => {
    const row = {
      id: l.id, item_id: l.item_id, item_name: l.item_name, product_name: l.product_name ?? null, supplier_code: l.supplier_code ?? null,
      pack_label: l.pack_label, base_unit: l.base_unit, pack_base_qty: l.pack_base_qty, storage: l.storage,
      received_qty: l.received_qty, returned_qty: l.returned_qty, left: l.left,
      receive_status: l.receive_status ?? null, receive_note: l.receive_note ?? null, added_on_receipt: !!l.added_on_receipt,
      prefill: returnPrefill(l),
    }
    if (prices) {
      row.price = paidPrice(l)
      row.vat_rate = paidVatRate(l)
      row.price_missing = !!l.price_missing
    }
    return row
  })
}

/** An email of it is on its way right now: a claim STUCK_MINUTES old was never finished. */
export const sendingNow = (r, now = new Date()) => !!r.send_started_at && now - new Date(r.send_started_at) < STUCK_MINUTES * 60000

const MONEY_LINE = ['price', 'vat_rate', 'credit_expected']

/**
 * A return as the routes send it: its lines, what may be done with it
 * (returnActions()), whether its credit is still owed and overdue, and money
 * only for people who see purchasing prices.
 */
export function returnView(r, lines = [], { prices = false, canStart = false, canApprove = false, now = new Date() } = {}) {
  const view = {
    id: r.id, number: r.number, label: returnNumberLabel(r.number), status: r.status, status_label: RETURN_STATUSES[r.status] || r.status,
    kind: r.kind, invoice_id: r.invoice_id ?? null, invoice_number: r.invoice_number ?? null,
    venue_id: r.venue_id, venue_name: r.venue_name, po_id: r.po_id, po_number: r.po_number, po_label: poNumberLabel(r.po_number),
    po_delivery_date: r.po_delivery_date, po_received_at: r.po_received_at,
    supplier_id: r.supplier_id, supplier_name: r.supplier_name, supplier_email: r.supplier_email ?? null,
    note: r.note ?? null, returned_at: r.returned_at, created_at: r.created_at, created_by: r.created_by,
    sent_at: r.sent_at, sent_by: r.sent_by, sent_via: r.sent_via, sent_via_label: r.sent_via ? RETURN_SENT_VIA[r.sent_via] : null,
    sent_to: r.sent_to, send_error: r.send_error, send_next_at: r.send_next_at ?? null, sending: sendingNow(r, now),
    chased_at: r.chased_at ?? null, chased_by: r.chased_by ?? null, credit_days: r.credit_days ?? null,
    credit_note_number: r.credit_note_number, credit_note_date: r.credit_note_date, credited_at: r.credited_at, credited_by: r.credited_by,
    refused_at: r.refused_at, refused_by: r.refused_by, refuse_note: r.refuse_note,
    cancelled_at: r.cancelled_at, cancelled_by: r.cancelled_by, cancel_note: r.cancel_note,
    history: r.history || [], line_count: lines.length || r.line_count || 0,
    owed: creditOwed(r), overdue: creditOverdue(r, now), days_waiting: creditOwed(r) ? daysWaiting(r, now) : null,
    lines: lines.map(l => {
      const out = { ...l, reason_label: reasonLabel(l.reason) }
      if (!prices) for (const k of MONEY_LINE) delete out[k]
      return out
    }),
    ...returnActions(r, { canStart, canApprove }),
    show_prices: prices,
  }
  if (prices) {
    view.credit_expected = r.credit_expected
    view.credit_vat = r.credit_vat
    view.credit_total = Math.round((num(r.credit_expected) + num(r.credit_vat)) * 100) / 100
    view.credit_amount = r.credit_amount
    view.credit_difference = creditDifference(r)
  }
  return view
}

/** Returns with their lines, as returnView()s. */
export async function returnViews(tx, tenantId, rows, opts) {
  const lines = await loadReturnLines(tx, tenantId, rows.map(r => r.id))
  return rows.map(r => returnView(r, lines.get(r.id) || [], opts))
}

/** The group's next return number, under its lock (the transaction's). */
export async function nextReturnNumber(tx, tenantId) {
  await tx`SELECT pg_advisory_xact_lock(hashtext(${'purchase_return:' + tenantId}))`
  const [{ next }] = await everyVenue(tx, () => tx`SELECT COALESCE(max(number), 0)::int + 1 AS next FROM purchase_returns WHERE tenant_id = ${tenantId}`)
  return next
}

// ── The supplier's copy ──────────────────────────────────────────

const money = n => '£' + num(n).toFixed(2)
const escapeHtml = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const address = v => [v.address_line1, v.address_line2, v.city, v.postcode].filter(Boolean)
const dayText = d => {
  if (!d) return ''
  const iso = d instanceof Date ? d.toISOString() : String(d)
  const [y, m, day] = iso.slice(0, 10).split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, day)).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}
const momentDay = (at, tz) => {
  try {
    return new Date(at).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: tz || 'Europe/London' })
  } catch {
    return String(at).slice(0, 10)
  }
}
export const returnFileName = (r, ext) => `${returnNumberLabel(r.number)}-${String(r.supplier_name).replace(/[^\w-]+/g, '-').slice(0, 40)}.${ext}`

/**
 * What the supplier's copy needs: the return, its lines, the venue, the name
 * it goes out under (supplierDocumentName(): the Legal business name, else
 * the Brand name, else the Account name), the supplier's account and cc.
 */
async function documentData(tenantId, id) {
  return withTenant(tenantId, async tx => {
    const ret = await loadReturn(tx, tenantId, id)
    const lines = (await loadReturnLines(tx, tenantId, [id])).get(id) || []
    const venue = await loadVenue(tx, tenantId, ret.venue_id)
    const company = await supplierDocumentName(tx, tenantId)
    const [sup] = await tx`
      SELECT s.cc_emails, COALESCE(sv.account_ref, s.account_ref) AS account_ref
        FROM suppliers s
        LEFT JOIN supplier_venues sv ON sv.supplier_id = s.id AND sv.venue_id = ${ret.venue_id} AND sv.tenant_id = s.tenant_id
       WHERE s.id = ${ret.supplier_id} AND s.tenant_id = ${tenantId}`
    return { ret, lines, venue, company, account_ref: sup?.account_ref ?? null, cc_emails: sup?.cc_emails ?? null }
  })
}

const paperTitle = ret => (isClaim(ret) ? 'Credit request ' : 'Return ') + returnNumberLabel(ret.number)
const paperAbout = ret => (isClaim(ret) ? 'For your invoice' + (ret.invoice_number ? ' ' + ret.invoice_number : '') + ', our order ' : 'From our order ')
  + `${poNumberLabel(ret.po_number)}, delivered ${dayText(ret.po_delivery_date)}`

/** The return as an HTML page (print, and the email's table). */
export function returnHtml({ ret, lines, venue, company, account_ref }, { forEmail = false } = {}) {
  const rows = lines.map(l => `<tr>
      <td>${escapeHtml(l.supplier_code || '')}</td>
      <td>${escapeHtml(productOf(l))}</td>
      <td>${escapeHtml(l.pack_label)}</td>
      <td class="n">${fmtNum(l.qty)}</td>
      <td>${escapeHtml(reasonLabel(l.reason))}${l.note ? ': ' + escapeHtml(l.note) : ''}</td>
      <td class="n">${money(l.price)}</td>
      <td class="n">${money(l.credit_expected)}</td>
    </tr>`).join('')
  const addr = address(venue)
  const body = `
  <div class="po">
    <div class="head">
      <div>
        ${company ? `<div class="muted">${escapeHtml(company)}</div>` : ''}
        <h1>${escapeHtml(paperTitle(ret))}</h1>
        <div>${isClaim(ret) ? 'Asked for' : 'Returned'} ${momentDay(ret.returned_at, venue.timezone)}</div>
        <div>${escapeHtml(paperAbout(ret))}</div>
      </div>
    </div>
    <div class="parties">
      <div><div class="label">Supplier</div><strong>${escapeHtml(ret.supplier_name)}</strong>${account_ref ? `<div>Account ${escapeHtml(account_ref)}</div>` : ''}</div>
      <div><div class="label">From</div><strong>${escapeHtml(venue.name)}</strong>${addr.map(a => `<div>${escapeHtml(a)}</div>`).join('')}${venue.phone ? `<div>${escapeHtml(venue.phone)}</div>` : ''}</div>
    </div>
    <table>
      <thead><tr><th>Code</th><th>Product</th><th>Pack</th><th class="n">Qty</th><th>Why</th><th class="n">Price</th><th class="n">Credit</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <table class="totals">
      <tr><td>Credit before VAT</td><td class="n">${money(ret.credit_expected)}</td></tr>
      <tr><td>VAT</td><td class="n">${money(ret.credit_vat)}</td></tr>
      <tr class="grand"><td>Credit expected</td><td class="n">${money(num(ret.credit_expected) + num(ret.credit_vat))}</td></tr>
    </table>
    <div class="notes">Please send a credit note for these, quoting ${returnNumberLabel(ret.number)}.${ret.note ? '<br>' + escapeHtml(ret.note).replace(/\n/g, '<br>') : ''}</div>
  </div>`
  const css = `
    body{font-family:Helvetica,Arial,sans-serif;color:#111;margin:0;padding:24px;font-size:13px}
    .po{max-width:760px;margin:0 auto}
    .head{display:flex;justify-content:space-between;gap:16px;margin-bottom:18px}
    h1{font-size:22px;margin:4px 0}
    .label{font-size:11px;text-transform:uppercase;letter-spacing:.04em;color:#666;margin-bottom:2px}
    .muted{color:#666}
    .parties{display:flex;gap:40px;margin-bottom:18px}
    table{width:100%;border-collapse:collapse}
    th,td{padding:6px 8px;border-bottom:1px solid #ddd;text-align:left;vertical-align:top}
    th{background:#f2f2f2;font-size:12px}
    .n{text-align:right;white-space:nowrap}
    .totals{width:auto;margin-left:auto;margin-top:12px}
    .totals td{border:none;padding:3px 8px}
    .grand td{font-weight:bold;border-top:2px solid #111}
    .notes{margin-top:18px;padding:10px;border:1px solid #ddd}
    @page{size:A4;margin:14mm}
    @media print{body{padding:0}}`
  if (forEmail) return `<div style="font-family:Helvetica,Arial,sans-serif"><style>${css}</style>${body}</div>`
  return `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(paperTitle(ret))} ${escapeHtml(ret.supplier_name)}</title><style>${css}</style></head><body>${body}</body></html>`
}

/** The return as a PDF (Buffer), through pdfDoc.js. */
export function returnPdf({ ret, lines, venue, company, account_ref }) {
  const doc = new PdfDoc()
  const L = 40, R = A4.w - 40
  let y = 50
  // A long legal name stops short of the RETURNED label on its right.
  if (company) doc.text(L, y, fitText(company, R - L - 80, 10), { size: 10, gray: 0.4 })
  y += 22
  doc.text(L, y, paperTitle(ret), { size: 18, bold: true })
  doc.text(R, y - 22, isClaim(ret) ? 'ASKED FOR' : 'RETURNED', { size: 8, align: 'right', gray: 0.4 })
  doc.text(R, y, momentDay(ret.returned_at, venue.timezone), { size: 13, bold: true, align: 'right' })
  y += 16
  doc.text(L, y, fitText(paperAbout(ret), R - L, 9), { size: 9, gray: 0.3 })
  y += 26
  const colB = L + 260
  doc.text(L, y, 'SUPPLIER', { size: 8, gray: 0.4 })
  doc.text(colB, y, 'FROM', { size: 8, gray: 0.4 })
  y += 14
  const left = [ret.supplier_name, account_ref ? `Account ${account_ref}` : null].filter(Boolean)
  const right = [venue.name, ...address(venue), venue.phone].filter(Boolean)
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    if (left[i]) doc.text(L, y, fitText(left[i], 240, 10, i === 0), { size: 10, bold: i === 0 })
    if (right[i]) doc.text(colB, y, fitText(right[i], R - colB, 10, i === 0), { size: 10, bold: i === 0 })
    y += 13
  }
  y += 14
  const cols = [
    { key: 'code', label: 'Code', x: L, w: 52 },
    { key: 'name', label: 'Product', x: L + 56, w: 150 },
    { key: 'pack', label: 'Pack', x: L + 210, w: 80 },
    { key: 'qty', label: 'Qty', x: L + 318, right: true },
    { key: 'why', label: 'Why', x: L + 326, w: 70 },
    { key: 'price', label: 'Price', x: L + 450, right: true },
    { key: 'credit', label: 'Credit', x: R, right: true },
  ]
  const header = () => {
    doc.box(L - 4, y - 11, R - L + 8, 16, { gray: 0.92 })
    for (const c of cols) doc.text(c.x, y, c.label, { size: 9, bold: true, align: c.right ? 'right' : 'left' })
    y += 16
  }
  header()
  for (const l of lines) {
    if (y > A4.h - 140) { doc.newPage(); y = 50; header() }
    const vals = {
      code: l.supplier_code || '', name: productOf(l), pack: l.pack_label, qty: fmtNum(l.qty),
      why: reasonLabel(l.reason), price: money(l.price), credit: money(l.credit_expected),
    }
    for (const c of cols) doc.text(c.x, y, c.w ? fitText(vals[c.key], c.w, 9) : vals[c.key], { size: 9, align: c.right ? 'right' : 'left' })
    if (l.note) {
      y += 12
      doc.text(L + 56, y, fitText(l.note, R - L - 60, 8), { size: 8, gray: 0.35 })
    }
    doc.line(L - 4, y + 5, R + 4, y + 5, { gray: 0.85 })
    y += 16
  }
  y += 8
  const tot = [['Credit before VAT', ret.credit_expected], ['VAT', ret.credit_vat], ['Credit expected', num(ret.credit_expected) + num(ret.credit_vat)]]
  for (const [label, v] of tot) {
    if (y > A4.h - 50) { doc.newPage(); y = 50 }
    const bold = label === 'Credit expected'
    doc.text(R - 90, y, label, { size: 10, bold, align: 'right' })
    doc.text(R, y, money(v), { size: 10, bold, align: 'right' })
    y += 15
  }
  y += 12
  const notes = [`Please send a credit note for these, quoting ${returnNumberLabel(ret.number)}.`, ret.note].filter(Boolean).join('\n')
  for (const line of wrapText(notes, R - L, 10)) {
    if (y > A4.h - 40) { doc.newPage(); y = 50 }
    doc.text(L, y, line, { size: 10 })
    y += 13
  }
  return doc.toBuffer()
}

/** A return file: { filename, contentType, content }. format: pdf | html. */
export async function returnFile(tenantId, id, format) {
  const data = await documentData(tenantId, id)
  if (format === 'html') return { filename: returnFileName(data.ret, 'html'), contentType: 'text/html; charset=utf-8', content: Buffer.from(returnHtml(data)) }
  return { filename: returnFileName(data.ret, 'pdf'), contentType: 'application/pdf', content: returnPdf(data) }
}

const historyEntry = (action, by, note = null) => ({ action, by, at: new Date().toISOString(), ...(note ? { note } : {}) })
export { historyEntry }

/** What an email from this venue to a supplier goes out with. */
async function mailFrom(tenantId, venue) {
  const [settings] = await withTenant(tenantId, tx => tx`SELECT * FROM venue_email_settings WHERE venue_id = ${venue.id} AND tenant_id = ${tenantId}`)
  return {
    ...emailCredentials(settings, env),
    from: { name: settings?.from_name || venue.name || 'Macaroonie', email: settings?.from_email || env.EMAIL_FROM },
    replyTo: settings?.reply_to || venue.email || null,
  }
}
const ccOf = list => String(list || '').split(/[,;\s]+/).filter(e => e.includes('@'))

// Minutes until an email that couldn't leave is tried again: four times, then it waits for a person.
export const RETRY_MINUTES = [5, 15, 60, 240]

/**
 * Email a return (or a credit request) to its supplier through the venue's
 * email provider (the supplier's order email, their cc list), with the PDF.
 * Marks an open one sent; a sent one is emailed again. Called after the
 * transaction that checked the caller may: never inside one.
 *
 * It is claimed first (send_started_at), so two people, or a person and the
 * retry, never send it twice. One that certainly never left because the
 * provider couldn't be reached is tried again by itself (RETRY_MINUTES,
 * sweepReturnEmails()); any other failure waits for a person, and one that may
 * have gone is never sent again by itself (outcomeOf(), as order emails).
 * auto: the retry, which only takes one still waiting for it.
 */
export async function emailReturn(tenantId, id, sentBy, { auto = false, log = null } = {}) {
  const claim = await withTenant(tenantId, async tx => {
    const ret = await loadReturn(tx, tenantId, id, { lock: true })
    if (auto && (!ret.send_next_at || new Date(ret.send_next_at) > new Date())) return null
    if (!creditOwed(ret)) {
      if (auto) { await tx`UPDATE purchase_returns SET send_next_at = NULL WHERE id = ${id} AND tenant_id = ${tenantId}`; return null }
      throw httpError(409, 'This return is ' + RETURN_STATUSES[ret.status].toLowerCase() + ', so it isn\'t sent', { code: 'return_status' })
    }
    if (sendingNow(ret)) {
      if (auto) return null
      throw httpError(409, 'This is being emailed to the supplier right now. Look again in a moment.', { code: 'email_sending' })
    }
    if (!ret.supplier_email) {
      await tx`UPDATE purchase_returns SET send_next_at = NULL WHERE id = ${id} AND tenant_id = ${tenantId}`
      if (auto) return null
      throw httpError(422, `${ret.supplier_name} has no email address: add it on the Suppliers page, or mark the return sent`, { code: 'no_email' })
    }
    // Goods nobody knows the price of yet would ask for nothing: the price comes first (PUT /pos/:id/prices fills it in here).
    const [bare] = await tx`
      SELECT rl.item_name FROM purchase_return_lines rl JOIN purchase_order_lines pl ON pl.id = rl.po_line_id AND pl.tenant_id = rl.tenant_id
       WHERE rl.return_id = ${id} AND rl.tenant_id = ${tenantId} AND pl.price_missing LIMIT 1`
    if (bare) throw httpError(422, `${bare.item_name} came without a price, so the return would ask for nothing. Add its price on the delivery first.`, { code: 'price_missing' })
    await tx`
      UPDATE purchase_returns SET send_started_at = now(), send_next_at = NULL, send_tries = ${auto ? ret.send_tries : 0}, send_asked_by = ${sentBy ?? null}
       WHERE id = ${id} AND tenant_id = ${tenantId}`
    return { tries: auto ? ret.send_tries : 0 }
  })
  if (!claim) return { status: 'skipped' }

  let to
  try {
    const data = await documentData(tenantId, id)
    const { ret, venue } = data
    to = ret.supplier_email
    const mail = await mailFrom(tenantId, venue)
    const label = returnNumberLabel(ret.number)
    const about = isClaim(ret)
      ? `our credit request ${label} from ${escapeHtml(venue.name)}, for your invoice${ret.invoice_number ? ' ' + escapeHtml(ret.invoice_number) : ''} and our order ${poNumberLabel(ret.po_number)}, delivered ${dayText(ret.po_delivery_date)}. Please send a credit note for it`
      : `our return ${label} from ${escapeHtml(venue.name)}: goods from our order ${poNumberLabel(ret.po_number)}, delivered ${dayText(ret.po_delivery_date)}. Please send a credit note for them`
    await sendEmail({
      tenantId, ...mail, to, cc: ccOf(data.cc_emails),
      subject: `${paperTitle(ret)} from ${venue.name}: credit note please`,
      html: `<p>Please find ${about}, quoting ${label}.${mail.replyTo ? ' Reply to this email with any questions.' : ''}</p>${returnHtml(data, { forEmail: true })}`,
      attachments: [{ filename: returnFileName(ret, 'pdf'), contentType: 'application/pdf', content: returnPdf(data) }],
    })
  } catch (err) {
    const status = outcomeOf(err)
    const wait = status === 'failed' && worthRetrying(err) ? RETRY_MINUTES[claim.tries] ?? null : null
    const words = status === 'unsure' ? UNSURE : reasonOf(err)
    log?.warn?.({ err: err?.message, status, returnId: id }, 'Return email not sent')
    await withTenant(tenantId, tx => tx`
      UPDATE purchase_returns
         SET send_error = ${words}, send_started_at = NULL, send_tries = ${claim.tries + 1}, updated_at = now(),
             send_next_at = ${wait == null ? null : new Date(Date.now() + wait * 60000)}
       WHERE id = ${id} AND tenant_id = ${tenantId}`)
    if (auto) return { status }
    throw httpError(422, words + (wait == null ? '' : ` It is tried again by itself in ${wait} minutes.`), { code: 'email_failed' })
  }
  // From here it has gone. If this can't be written it stays claimed, and the sweep says nobody can tell.
  await withTenant(tenantId, tx => tx`
    UPDATE purchase_returns
       SET status = CASE WHEN status = 'open' THEN 'sent' ELSE status END,
           sent_at = now(), sent_by = ${sentBy ?? null}, sent_via = 'email', sent_to = ${to}, send_error = NULL,
           send_started_at = NULL, send_next_at = NULL, send_tries = 0,
           history = history || ${tx.json([historyEntry('emailed', sentBy ?? null, 'to ' + to)])}::jsonb, updated_at = now()
     WHERE id = ${id} AND tenant_id = ${tenantId}`)
  return { status: 'sent' }
}

/** Every group's return emails due to be tried again, and the ones cut off half way settled (jobs/supplier-emails.js, every minute). */
export async function sweepReturnEmails(log = null, { tenantId = null } = {}) {
  const mine = tx => tx`(${tenantId}::uuid IS NULL OR tenant_id = ${tenantId}::uuid)`
  const stuck = await withSystem(tx => tx`
    UPDATE purchase_returns SET send_started_at = NULL, send_next_at = NULL, send_error = ${UNSURE}, updated_at = now()
     WHERE send_started_at < now() - make_interval(mins => ${STUCK_MINUTES}) AND ${mine(tx)} RETURNING id`)
  const due = await withSystem(tx => tx`
    SELECT id, tenant_id, send_asked_by FROM purchase_returns
     WHERE send_next_at <= now() AND ${mine(tx)} ORDER BY send_next_at, id LIMIT 50`)
  const out = { sent: 0, failed: 0, unsure: stuck.length }
  for (const r of due) {
    try {
      const { status } = await emailReturn(r.tenant_id, r.id, r.send_asked_by, { auto: true, log })
      if (status in out) out[status]++
    } catch (err) { log?.error?.({ err, returnId: r.id }, 'Return email failed') }
  }
  return out
}

/**
 * One email to a supplier for the credits it still owes one venue. ids: the
 * returns and requests the page showed as owed, each sent already; one chased
 * today, credited meanwhile or not sent yet stops it (409), so nobody is asked
 * twice. They are marked chased first and unmarked when the email certainly
 * didn't go. -> { count, to }
 */
export async function chaseCredits(tenantId, { supplierId, venueId, ids, by }) {
  const { rows, venue, company, supplier } = await withTenant(tenantId, async tx => {
    const venue = await loadVenue(tx, tenantId, venueId)
    const [supplier] = await tx`SELECT id, name, email, cc_emails FROM suppliers WHERE id = ${supplierId} AND tenant_id = ${tenantId}`
    if (!supplier) throw httpError(404, 'Supplier not found')
    if (!supplier.email) throw httpError(422, `${supplier.name} has no email address: add it on the Suppliers page, or phone them`, { code: 'no_email' })
    const rows = await loadReturns(tx, tenantId, { ids, venueId, supplierId, lock: true })
    if (rows.length !== new Set(ids).size) throw httpError(404, 'Return not found')
    const off = rows.find(r => r.status !== 'sent')
    if (off) throw httpError(409, `${returnNumberLabel(off.number)} is ${RETURN_STATUSES[off.status].toLowerCase()} now. Look at the credits again first.`, { code: 'changed_meanwhile' })
    const again = rows.find(r => r.chased_at && Date.now() - new Date(r.chased_at) < 12 * 3600000)
    if (again) throw httpError(409, `${supplier.name} was asked about ${returnNumberLabel(again.number)} ${again.chased_by ? 'by ' + again.chased_by + ' ' : ''}today already.`, { code: 'changed_meanwhile' })
    await tx`UPDATE purchase_returns SET chased_at = now(), chased_by = ${by ?? null} WHERE id = ANY(${ids}::uuid[]) AND tenant_id = ${tenantId}`
    return { rows: [...rows].sort((a, b) => a.number - b.number), venue, supplier, company: await supplierDocumentName(tx, tenantId) }
  })
  const total = rows.reduce((n, r) => n + num(r.credit_expected) + num(r.credit_vat), 0)
  const cell = 'padding:6px 8px;border-bottom:1px solid #ddd;text-align:left'
  const table = rows.map(r => `<tr><td style="${cell}">${escapeHtml(paperTitle(r))}</td><td style="${cell}">${escapeHtml(isClaim(r) && r.invoice_number ? 'Your invoice ' + r.invoice_number : 'Our order ' + poNumberLabel(r.po_number))}</td><td style="${cell}">${momentDay(r.returned_at, venue.timezone)}</td><td style="${cell};text-align:right">${money(num(r.credit_expected) + num(r.credit_vat))}</td></tr>`).join('')
  try {
    const mail = await mailFrom(tenantId, venue)
    await sendEmail({
      tenantId, ...mail, to: supplier.email, cc: ccOf(supplier.cc_emails),
      subject: `Credit notes we are waiting for, ${venue.name}`,
      html: `<div style="font-family:Helvetica,Arial,sans-serif;font-size:14px;color:#111"><p>${rows.length === 1 ? 'We are still waiting for a credit note' : `We are still waiting for ${rows.length} credit notes`} for ${escapeHtml(venue.name)}${company ? ' (' + escapeHtml(company) + ')' : ''}. Please send ${rows.length === 1 ? 'it' : 'them'}, quoting our number${rows.length === 1 ? '' : 's'}.</p>
        <table style="border-collapse:collapse"><tr><th style="${cell}">Our number</th><th style="${cell}">For</th><th style="${cell}">Since</th><th style="${cell};text-align:right">Credit with VAT</th></tr>${table}<tr><td colspan="3" style="${cell}"><strong>Together</strong></td><td style="${cell};text-align:right"><strong>${money(total)}</strong></td></tr></table>
        ${mail.replyTo ? '<p>Reply to this email with any questions.</p>' : ''}</div>`,
    })
  } catch (err) {
    const unsure = outcomeOf(err) === 'unsure'
    if (!unsure) await withTenant(tenantId, async tx => { for (const r of rows) await tx`UPDATE purchase_returns SET chased_at = ${r.chased_at}, chased_by = ${r.chased_by} WHERE id = ${r.id} AND tenant_id = ${tenantId}` })
    throw httpError(422, unsure ? UNSURE : reasonOf(err), { code: 'email_failed' })
  }
  await withTenant(tenantId, tx => tx`
    UPDATE purchase_returns SET history = history || ${tx.json([historyEntry('chased', by ?? null, 'to ' + supplier.email)])}::jsonb, updated_at = now()
     WHERE id = ANY(${ids}::uuid[]) AND tenant_id = ${tenantId}`)
  return { count: rows.length, to: supplier.email }
}
