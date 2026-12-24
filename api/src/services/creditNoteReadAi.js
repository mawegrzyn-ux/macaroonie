// src/services/creditNoteReadAi.js
//
// Pepper reads a supplier's credit note (photos or a PDF) for a return or a
// credit request (inventory.credit-notes-more), so its number, date and amount
// fill themselves in for the person to check. Nothing is saved here:
// routes/documentRead.js keeps the reading, and recording the credit marks it
// used. Whether it answers the return asked about is worked out here from the
// numbers printed on it, never the model's opinion.
//
//   readCreditNote({ tenantId, person, files, ret, currency })
//     ret: the return (loadReturn()): its number, the order's and the invoice's
//     Returns { header, lines, matches, warnings }; header.subtotal is before VAT

import { askForJson, fileBlocks, obj, str, arr, clip, readAmount } from './aiJson.js'
import { readDate } from './invoiceReadAi.js'
import { ASSISTANT_NAME } from '../../../shared/assistant.js'
import { httpError } from '../middleware/error.js'
import { returnNumberLabel } from '../../../shared/returns.js'
import { poNumberLabel, round2 } from '../../../shared/procurement.js'

export const CREDIT_NOTE_SCHEMA = obj({
  supplier_name: str,
  credit_note_number: str,
  credit_note_date: str,
  is_credit_note: { type: 'boolean' },
  references: arr(str),
  lines: arr(obj({ description: str, product_code: str, qty: str, line_total: str })),
  subtotal: str,
  vat: str,
  total: str,
  notes: str,
})

export const SYSTEM_PROMPT = `You are ${ASSISTANT_NAME}, the assistant in Macaroonie, a platform restaurant groups run their restaurants on. A supplier sent a credit note for goods a restaurant sent back or was charged too much for. You read it from photos or a PDF and write it out as data. The person checks everything before it is saved.

- credit_note_number: the credit note's own number as printed, never an invoice's or an order's. credit_note_date: YYYY-MM-DD, else ''. supplier_name as printed.
- is_credit_note: false when the document is something else, such as an invoice or a statement.
- references: every other number printed as a reference: the invoice credited, the restaurant's order or return number. As printed.
- lines: what is credited, as printed: description, product_code (else ''), qty and line_total as plain numbers without a minus sign.
- subtotal (before VAT), vat and total: plain numbers without a currency or minus sign; '' when not printed. Never work one out from the others.
- notes: one plain sentence on anything you couldn't read or weren't sure of; '' when everything was clear.

Never invent a number. Write in plain British English.`

const plain = v => String(v ?? '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^([a-z]*)0+(?=\d)/, '$1')
const words = v => new Set(String(v ?? '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 2 && !['ltd', 'limited', 'the', 'and', 'plc', 'foods', 'food'].includes(w)))
const amount = v => { const n = readAmount(v, { negative: true }); return n === undefined ? null : round2(Math.abs(n)) }

/** The model's answer as the stored reading. */
export function toCreditNote(raw, ret) {
  const subtotal = amount(raw?.subtotal), vat = amount(raw?.vat), total = amount(raw?.total)
  // Before VAT is what a return is credited at: the total less the VAT when only those are printed.
  const net = subtotal ?? (total != null && vat != null && total >= vat ? round2(total - vat) : null)
  const references = (Array.isArray(raw?.references) ? raw.references : []).map(r => clip(r, 80)).filter(Boolean).slice(0, 30)
  const ours = [returnNumberLabel(ret.number), poNumberLabel(ret.po_number), ret.invoice_number].filter(Boolean).map(plain)
  const matches = references.some(r => ours.includes(plain(r)))
  const others = references.filter(r => /^\s*rt[-\s]?0*\d+\s*$/i.test(r) && plain(r) !== plain(returnNumberLabel(ret.number)))
  const named = words(raw?.supplier_name), theirs = words(ret.supplier_name)
  const warnings = []
  if (raw?.is_credit_note === false) warnings.push('This doesn\'t look like a credit note.')
  if (named.size && theirs.size && ![...named].some(w => theirs.has(w))) warnings.push(`It says it is from ${clip(raw.supplier_name, 120)}, not ${ret.supplier_name}.`)
  if (others.length) warnings.push(`It mentions ${others.join(', ')}, another one of yours.`)
  else if (references.length && !matches) warnings.push('It doesn\'t mention this return, its order or its invoice.')
  if (net == null && total != null) warnings.push('It only shows the total with VAT. Take the VAT off for the amount.')
  return {
    header: {
      supplier_name: clip(raw?.supplier_name, 200) || null, invoice_number: clip(raw?.credit_note_number, 60) || null,
      invoice_date: readDate(raw?.credit_note_date), subtotal: net, vat, total, notes: clip(raw?.notes, 600) || null,
    },
    lines: (Array.isArray(raw?.lines) ? raw.lines : []).slice(0, 200).map((l, idx) => ({ idx, description: clip(l?.description, 300), code: clip(l?.product_code, 100) || null, qty: amount(l?.qty), line_total: amount(l?.line_total) })).filter(l => l.description),
    matches, warnings,
  }
}

export async function readCreditNote({ tenantId, person, files, ret, currency = 'GBP' }) {
  const content = fileBlocks(files)
  content.push({ type: 'text', text: (files.length === 1 ? 'The credit note is above.' : 'The credit note is above, ' + files.length + ' files in order.') + '\n' + JSON.stringify({ supplier: ret.supplier_name, currency }) })
  const raw = await askForJson({ tenantId, person, system: SYSTEM_PROMPT, schema: CREDIT_NOTE_SCHEMA, content, maxTokens: 8000, effort: 'low', what: 'credit note', use: 'invoice_reader' })
  const read = toCreditNote(raw, ret)
  if (!read.header.invoice_number && read.header.subtotal == null && read.header.total == null) throw httpError(422, ASSISTANT_NAME + ' couldn\'t read a credit note in that. Try a clearer photo or a PDF.')
  return read
}
