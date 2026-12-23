// src/services/sheetRead.js
//
// Reading a spreadsheet someone uploaded (base64) as rows of text, for the
// catalogue import and price update (routes/inventory.js) and a supplier's
// basket (routes/purchasing.js). One reader, so every upload treats
// encodings and cells the same way.
//
// Inventory wave 4 (23 Dec 2026): readSheets() gives every sheet of a
// workbook, and docxText() the text of a Word file (.docx: paragraphs and
// table cells), for the recipe reader and the spec sheet reader.

import * as XLSX     from 'xlsx'
import { httpError } from '../middleware/error.js'

// .xlsx (a zip) or .xls by their first bytes.
const isSpreadsheet = buf => (buf[0] === 0x50 && buf[1] === 0x4b) || (buf[0] === 0xd0 && buf[1] === 0xcf)

/**
 * A text file's text (base64 in): UTF-8 when it is, else read as Windows
 * Latin-1; null for an Excel file (read that with readSheet()).
 */
export function fileText(base64) {
  const buf = Buffer.from(base64, 'base64')
  if (isSpreadsheet(buf)) return null
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^\uFEFF/, '') }
  catch { return new TextDecoder('windows-1252').decode(buf) }
}

/**
 * The first sheet of a CSV or Excel file (base64) as rows of text. A CSV
 * that is UTF-8 is read as UTF-8 (XLSX reads one without a byte-order mark
 * as Latin-1, so £ and accents came out wrong), else as XLSX guesses (an
 * old Windows CSV); a CSV's cells stay as typed (a code like 12-04 isn't
 * read as a date, 00123 keeps its zeros).
 */
export function readSheet(base64) {
  const buf = Buffer.from(base64, 'base64')
  let text = null
  if (!isSpreadsheet(buf)) { try { text = new TextDecoder('utf-8', { fatal: true }).decode(buf) } catch { text = null } }
  let wb
  try {
    wb = text != null
      ? XLSX.read(text.replace(/^﻿/, ''), { type: 'string', raw: true })
      : XLSX.read(buf, { type: 'buffer', raw: true })
  } catch { throw httpError(422, "That file couldn't be read. Save it as CSV or Excel (.xlsx).") }
  const ws = wb.Sheets[wb.SheetNames[0]]
  if (!ws) throw httpError(422, 'The file is empty')
  return XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', blankrows: false, raw: false })
}

/** Every sheet of a CSV or Excel file (base64), as readSheet() reads one: [{ name, rows }], empty sheets left out. */
export function readSheets(base64) {
  const buf = Buffer.from(base64, 'base64')
  if (!isSpreadsheet(buf) || isDocx(buf)) return [{ name: 'Sheet 1', rows: readSheet(base64) }]
  let wb
  try { wb = XLSX.read(buf, { type: 'buffer', raw: true }) } catch { throw httpError(422, "That file couldn't be read. Save it as CSV or Excel (.xlsx).") }
  return wb.SheetNames
    .map(name => ({ name, rows: XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, defval: '', blankrows: false, raw: false }) }))
    .filter(s => s.rows.length)
}

// The zip reader bundled with xlsx (a .docx is a zip, as an .xlsx is).
const CFB = XLSX.CFB || XLSX.default?.CFB
const zipEntry = (z, name) => (z?.FileIndex || []).find((f, i) => String(z.FullPaths?.[i] || f.name || '').replace(/^Root Entry\//, '').replace(/^\//, '').toLowerCase() === name)

/** Whether a file (Buffer) is a Word document: a zip holding word/document.xml. */
export function isDocx(buf) {
  if (!(buf[0] === 0x50 && buf[1] === 0x4b) || !CFB) return false
  try { return !!zipEntry(CFB.read(buf, { type: 'buffer' }), 'word/document.xml') } catch { return false }
}

const XML_CHARS = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const unXml = t => t.replace(/&(amp|lt|gt|quot|apos);/g, (_, k) => XML_CHARS[k]).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))

/**
 * The text of a Word document (base64 or a Buffer): each paragraph on its
 * own line, a table row's cells by tabs; null when it isn't one.
 */
export function docxText(data) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data, 'base64')
  if (!CFB || !(buf[0] === 0x50 && buf[1] === 0x4b)) return null
  let entry
  try { entry = zipEntry(CFB.read(buf, { type: 'buffer' }), 'word/document.xml') } catch { return null }
  if (!entry?.content) return null
  // Tracked deletions and field codes are no part of what the document says.
  const xml = Buffer.from(entry.content).toString('utf8')
    .replace(/<w:delText[^>]*>[\s\S]*?<\/w:delText>/g, '').replace(/<w:instrText[^>]*>[\s\S]*?<\/w:instrText>/g, '')
  const text = xml
    // A table cell's paragraphs stay on one line, so a row reads as its cells by tabs.
    .replace(/<w:tc[ >][\s\S]*?<\/w:tc>/g, cell => cell.replace(/<\/w:p>/g, ' '))
    .replace(/<w:tab\/>/g, '\t').replace(/<w:br[^>]*\/>/g, '\n')
    .replace(/<\/w:tc>/g, '\t').replace(/<\/w:p>/g, '\n').replace(/<\/w:tr>/g, '\n')
    .replace(/<[^>]+>/g, '')
  return unXml(text).split('\n').map(l => l.replace(/[ \u00a0]+/g, ' ').replace(/ *\t */g, '\t').replace(/\t+$/, '').trim()).filter(Boolean).join('\n')
}
