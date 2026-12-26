// src/services/basketFile.js
//
// A supplier's basket as somebody saved it (inventory.basket-more, 26 Dec
// 2026): the CSV or Excel file a supplier's site gives, or, where it gives
// none, the order's email (.eml) or the page itself (.html; many sites' ".xls"
// is one too). Everything ends in basketFromText() / basketFromSheet()
// (shared/procurement.js), as a pasted basket does.
//
// Nothing here goes to a website: the file is what the person already had
// open. An email or a page is read by its tables alone, those whose headings
// name a quantity and a code or a product. The file is a stranger's, so it is
// walked through once from start to end, never searched with a pattern that
// can go back over it.

import { basketFromSheet, basketFromText } from '../../../shared/procurement.js'
import { httpError } from '../middleware/error.js'
import { fileText, readSheet } from './sheetRead.js'

const MAX_CELLS = 200_000
const MAX_PARTS = 200
const NO_TABLE = 'No table with the products and how many of each was found in it. Open it, copy the rows of the order and paste them instead.'

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', times: '\u00d7', pound: '\u00a3', ndash: '-', mdash: '-' }
const unescapeHtml = t => t.replace(/&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z]{2,6});/gi, (all, k) => {
  if (k[0] !== '#') return ENTITIES[k.toLowerCase()] ?? all
  const n = /^#x/i.test(k) ? parseInt(k.slice(2), 16) : Number(k.slice(1))
  return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : all
})

/** Every table of a page as rows of cells; a table inside another is one of its own, and its words are only its own. */
export function htmlTables(html) {
  const low = html.replace(/[A-Z]+/g, s => s.toLowerCase())   // letter for letter: toLowerCase() alone makes two of some
  const tables = [], open = []
  let pos = 0, cells = 0
  const top = () => open[open.length - 1]
  const put = t => { const c = top()?.cell; if (c && t) c.text.push(t) }
  const endCell = t => { if (t?.cell) { t.row.push(unescapeHtml(t.cell.text.join('')).replace(/\s+/g, ' ').trim(), ...Array(t.cell.span - 1).fill('')); t.cell = null } }
  const endRow = t => { endCell(t); if (t?.row) { t.rows.push(t.row); t.row = null } }
  for (;;) {
    const lt = html.indexOf('<', pos)
    if (lt < 0) { put(html.slice(pos)); break }
    put(html.slice(pos, lt))
    if (html.startsWith('<!--', lt)) {
      const end = html.indexOf('-->', lt + 4)
      if (end < 0) break
      pos = end + 3; continue
    }
    const gt = html.indexOf('>', lt)
    if (gt < 0) break
    const tag = /^<(\/?)([a-z][a-z0-9]*)/.exec(low.slice(lt, Math.min(gt, lt + 24)))
    pos = gt + 1
    if (!tag) continue
    const [, close, name] = tag
    if (!close && (name === 'script' || name === 'style')) {
      const end = low.indexOf('</' + name, pos)
      if (end < 0) break
      pos = end; continue
    }
    if (name === 'table') {
      if (close) { endRow(top()); open.pop() } else { const t = { rows: [], row: null, cell: null }; tables.push(t); open.push(t) }
    } else if (name === 'tr') {
      endRow(top()); if (!close && top()) top().row = []
    } else if (name === 'td' || name === 'th') {
      endCell(top())
      if (!close && top()) {
        const span = Math.min(20, Math.max(1, Number(/colspan\s{0,5}=\s{0,5}["']?(\d{1,3})/.exec(low.slice(lt, Math.min(gt, lt + 2000)))?.[1]) || 1))
        cells += span
        if (cells > MAX_CELLS) throw httpError(422, 'That page is too big to read. Copy the rows of the order and paste them instead.')
        top().row ||= []
        top().cell = { text: [], span }
      }
    } else put(' ')   // <br>, <p>, <div>: the words either side are apart
  }
  for (const t of open) endRow(t)
  return tables.map(t => t.rows).filter(r => r.length)
}

/** A page's basket: the rows of every table that has the headings, counted through; `tables` when more than one had. */
function fromHtml(html) {
  const read = htmlTables(html).map(rows => ({ size: rows.length, ...basketFromSheet(rows, { headings: true }) }))
    .filter(r => !r.error && r.rows.some(x => !x.error))
    // The same list once more (a copy for phones, a reply's quote) is not ordered twice.
    .filter((r, i, l) => { r.same = JSON.stringify(r.rows.map(({ row, ...x }) => x)); return l.findIndex(o => (o.same ?? null) === r.same) === i })
  if (!read.length) return { error: NO_TABLE }
  let before = 0
  const rows = read.flatMap(r => { const at = before; before += r.size; return r.rows.map(x => ({ ...x, row: x.row + at })) })
  return { rows, ...(read.length > 1 ? { tables: read.length } : {}) }
}

// ── An email saved as a file ───────────────────────────────────

/** Headers (unfolded, names in small letters) and body of a message or one of its parts, bytes as latin1. */
function splitPart(raw) {
  const at = /\r?\n\r?\n/.exec(raw)
  const head = (at ? raw.slice(0, at.index) : raw).replace(/\r?\n[ \t]+/g, ' ')
  const headers = {}
  for (const line of head.split(/\r?\n/)) {
    const c = line.indexOf(':')
    if (c > 0) headers[line.slice(0, c).trim().toLowerCase()] ??= line.slice(c + 1).trim()
  }
  return { headers, body: at ? raw.slice(at.index + at[0].length) : '' }
}

function decoded({ headers, body }) {
  const how = (headers['content-transfer-encoding'] || '').toLowerCase()
  if (how === 'base64') return Buffer.from(body, 'base64')
  if (how !== 'quoted-printable') return Buffer.from(body, 'latin1')
  return Buffer.from(body.replace(/=[ \t]{0,20}\r?\n/g, '').replace(/=([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16))), 'latin1')
}

const param = (value, name) => new RegExp('(?:^|[;\\s])' + name + '="?([^";\\r\\n]{1,200})', 'i').exec(value || '')?.[1]?.trim() || null

/** A message's parts that aren't made of parts themselves: [{ type, name, buf, charset }]. */
function partsOf(raw, out = [], depth = 0) {
  const p = splitPart(raw)
  const type = p.headers['content-type'] || 'text/plain'
  const kind = type.split(';')[0].trim().toLowerCase()
  const boundary = kind.startsWith('multipart/') ? param(type, 'boundary') : null
  if (boundary && depth < 5) {
    for (const piece of p.body.split('--' + boundary).slice(1)) {
      if (piece.startsWith('--') || out.length >= MAX_PARTS) break
      partsOf(piece.replace(/^[ \t]*\r?\n/, ''), out, depth + 1)
    }
  } else if (kind === 'message/rfc822' && depth < 5) {
    partsOf(p.body, out, depth + 1)   // forwarded as an attachment
  } else {
    out.push({ kind, name: param(p.headers['content-disposition'], 'filename') || param(type, 'name') || '', charset: param(type, 'charset'), buf: decoded(p) })
  }
  return out
}

const inCharset = (buf, charset) => { try { return new TextDecoder(charset || 'utf-8').decode(buf) } catch { return new TextDecoder('utf-8').decode(buf) } }

function isEmail(text) {
  const head = splitPart(text.slice(0, 100_000)).headers
  return !!((head['content-type'] || head['mime-version']) && (head.from || head.subject || head.received))
}

function fromEmail(raw) {
  const parts = partsOf(raw)
  for (const p of parts.filter(x => x.kind === 'text/html')) {
    const r = fromHtml(inCharset(p.buf, p.charset))
    if (!r.error) return r
  }
  // The order as a file in the email.
  for (const p of parts.filter(x => /\.(csv|tsv|xlsx?)$/i.test(x.name))) {
    const r = basketFromFile(p.buf.toString('base64'), { inEmail: true })
    if (!r.error && r.rows.length) return r
  }
  return { error: NO_TABLE }
}

/** A file somebody chose (base64) as basket rows: { rows, tables? } or { error }, as basketFromText() gives them. */
export function basketFromFile(base64, { inEmail = false } = {}) {
  const text = fileText(base64)
  if (text == null) return basketFromSheet(readSheet(base64))
  if (!inEmail && isEmail(text)) return fromEmail(Buffer.from(base64, 'base64').toString('latin1'))
  if (/^\s*</.test(text) && text.toLowerCase().includes('<table')) return fromHtml(text)
  return basketFromText(text)
}
