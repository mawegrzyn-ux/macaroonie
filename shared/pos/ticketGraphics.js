// shared/pos/ticketGraphics.js
//
// Logos and QR codes on printed receipts (29 Nov 2026): the dots a receipt
// printer prints for them, worked out once for every place that prints or
// shows a ticket, so they all print the same: the venue hub's ESC/POS and
// Star raster (hub/src/escpos.js), a till's or kiosk's browser print and the
// Android app's (opsHtml()), and the print designer's preview, the receipt
// page and the test bench (previewHtml(), shared/pos/ticketHtml.js). And the
// words a QR code block is made from: the receipt's values put into the
// operator's text (fillQrText()). Plain ESM with no dependencies (no Buffer,
// no Node imports): browsers load it as it is.
//
// A bitmap: { w, h, data }, w x h dots, data = base64 of its rows, each
// ceil(w / 8) bytes, the leftmost dot in the top bit, 1 = black. A logo's is
// made by the API when the design is saved (services/printDesignSvc.js
// logoBitmap(), sharp then ditherGrey() here) and travels in the design's
// layout; a QR code's is drawn where it prints (qrBitmap()), from shared/qr.js.
//
// The print operations (shared/pos/tickets.js receipt() makes them):
//   { t: 'image', bitmap, align, dither, logo }  a logo; logo: { design, block }, the
//                                                saved design's block it comes from
//   { t: 'qr', text, ecc, width_mm, align }      a QR code of text (filled in already)
// Impact (dot-matrix) printers print neither (opsForPrinter()).
//
// A ticket kept in pos_print_jobs keeps only `logo`, not the dots (storedOps():
// a 72 mm logo is up to 39 KB of a ticket's JSON, a ticket without one 1 to 2
// KB); the API puts the dots back from the design when a hub or device
// collects it (fillLogos(), services/printDesignSvc.js jobsWithLogos()).

import { qrMatrix, qrVersion } from '../qr.js'

export const DOTS_PER_MM = 8            // 203 dpi: nearly every receipt printer
export const MAX_DOTS = 576             // 80 mm paper prints 72 mm wide
export const MIN_DOTS = 192
export const LOGO_MAX_HIGH = 400        // dots (50 mm): a taller picture is made smaller
export const QR_QUIET = 4               // light modules round a QR code, as the standard asks
export const QR_MIN_MODULE = 2          // dots a module at least, when the paper has room
export const LOGO_WIDTHS = [20, 30, 40, 50, 60, 72]   // mm
export const QR_WIDTHS = [20, 25, 30, 40, 50]          // mm
export const QR_LEVELS = [
  { key: 'L', label: 'Low', hint: 'Smallest code; reads only when it prints cleanly.' },
  { key: 'M', label: 'Medium', hint: 'The usual: reads with a little smudging.' },
  { key: 'Q', label: 'High', hint: 'Reads with more damage, a bigger code.' },
  { key: 'H', label: 'Highest', hint: 'Reads even when a part is missing; the biggest code.' },
]
export const QR_LEVEL_KEYS = QR_LEVELS.map(l => l.key)
// When the designer warns that a code is dense: a long text, or a big version.
export const QR_DENSE_CHARS = 150
export const QR_DENSE_VERSION = 10

/** Dots for a width in mm (8 a mm). */
export const mmDots = mm => Math.round((Number(mm) || 0) * DOTS_PER_MM)

/**
 * How wide a printer prints, in dots, from its characters per line: 12 dots
 * a character (Font A), 42 -> 504 (TM-T88), 48 -> 576, 32 -> 384 (58 mm).
 */
export const paperDots = cols => Math.max(MIN_DOTS, Math.min(MAX_DOTS, Math.round((Number(cols) || 42) * 12)))

// ── base64, without Buffer or btoa ─────────────────────────────────

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
const B64_AT = Object.fromEntries([...B64].map((c, i) => [c, i]))

export function toBase64(bytes) {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i], b = bytes[i + 1], c = bytes[i + 2]
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0)
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (b === undefined ? '=' : B64[(n >> 6) & 63]) + (c === undefined ? '=' : B64[n & 63])
  }
  return out
}

/** The bytes of base64 text, or null when it isn't base64. */
export function fromBase64(text) {
  const s = String(text ?? '').replace(/=+$/, '')
  if (s.length % 4 === 1) return null
  const out = new Uint8Array(Math.floor(s.length * 3 / 4))
  let o = 0, n = 0, bits = 0
  for (const ch of s) {
    const v = B64_AT[ch]
    if (v === undefined) return null
    n = (n << 6) | v
    bits += 6
    if (bits >= 8) { bits -= 8; out[o++] = (n >> bits) & 0xff }
  }
  return out
}

// ── Bitmaps ─────────────────────────────────────────────────────────

export const rowBytes = w => Math.ceil(w / 8)

/** A bitmap from its packed rows. */
export const bitmapOf = (w, h, bytes) => ({ w, h, data: toBase64(bytes) })

/** A bitmap's packed rows, or null when it isn't a whole bitmap. */
export function bitmapBytes(bm) {
  if (!bm || !Number.isInteger(bm.w) || !Number.isInteger(bm.h) || bm.w < 1 || bm.h < 1) return null
  const bytes = fromBase64(bm.data)
  return bytes && bytes.length === rowBytes(bm.w) * bm.h ? bytes : null
}

/** Whether a logo's bitmap can be printed: whole, at most MAX_DOTS wide and LOGO_MAX_HIGH tall. */
export function validBitmap(bm, { maxW = MAX_DOTS, maxH = LOGO_MAX_HIGH } = {}) {
  return !!bm && bm.w <= maxW && bm.h <= maxH && !!bitmapBytes(bm)
}

/** Whether a dot is black. */
export const dotAt = (bytes, w, x, y) => (bytes[y * rowBytes(w) + (x >> 3)] & (0x80 >> (x & 7))) !== 0

/**
 * Grey pixels (0 black to 255 white, w x h, row by row) as a bitmap: black
 * and white by Floyd-Steinberg error diffusion (shading becomes dots), or by
 * a plain cut at half grey with dither false (sharp edges for a solid logo).
 */
export function ditherGrey(grey, w, h, { dither = true } = {}) {
  const out = new Uint8Array(rowBytes(w) * h)
  const v = new Float64Array(w * h)
  for (let i = 0; i < w * h; i++) v[i] = grey[i] ?? 255
  const rb = rowBytes(w)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const old = v[i]
      const black = old < 128
      if (black) out[y * rb + (x >> 3)] |= 0x80 >> (x & 7)
      if (!dither) continue
      const err = old - (black ? 0 : 255)
      if (x + 1 < w) v[i + 1] += err * 7 / 16
      if (y + 1 < h) {
        if (x > 0) v[i + w - 1] += err * 3 / 16
        v[i + w] += err * 5 / 16
        if (x + 1 < w) v[i + w + 1] += err / 16
      }
    }
  }
  return bitmapOf(w, h, out)
}

/**
 * A bitmap made narrower to fit `maxW` dots (a logo made for 80 mm paper on
 * a 58 mm printer): each new dot the share of black under it, then dotted
 * again (ditherGrey()), so shading stays shading; with dither false (a logo
 * printed without shading as dots) cut at half instead, so its edges stay
 * sharp. One that fits is returned as it is.
 */
export function fitBitmap(bm, maxW, { dither = true } = {}) {
  const bytes = bitmapBytes(bm)
  if (!bytes || bm.w <= maxW) return bm
  const w = Math.max(1, Math.floor(maxW))
  const h = Math.max(1, Math.round(bm.h * w / bm.w))
  const sx = bm.w / w, sy = bm.h / h
  const grey = new Float64Array(w * h)
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy))
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx))
      let dark = 0, all = 0
      for (let yy = y0; yy < y1 && yy < bm.h; yy++) for (let xx = x0; xx < x1 && xx < bm.w; xx++) { all++; if (dotAt(bytes, bm.w, xx, yy)) dark++ }
      grey[y * w + x] = 255 * (1 - dark / (all || 1))
    }
  }
  return ditherGrey(grey, w, h, { dither })
}

/** A bitmap moved `left` dots to the right (white in front), for printers that line pictures up only at the left. */
export function shiftBitmap(bm, left) {
  const n = Math.max(0, Math.floor(left || 0))
  const bytes = bitmapBytes(bm)
  if (!n || !bytes) return bm
  const w = bm.w + n
  const out = new Uint8Array(rowBytes(w) * bm.h)
  const rb = rowBytes(w)
  for (let y = 0; y < bm.h; y++) {
    for (let x = 0; x < bm.w; x++) if (dotAt(bytes, bm.w, x, y)) out[y * rb + ((x + n) >> 3)] |= 0x80 >> ((x + n) & 7)
  }
  return bitmapOf(w, bm.h, out)
}

/**
 * A QR code of `text` as a bitmap about `widthDots` wide with its quiet zone:
 * every module the same whole number of dots (never resampled), at least
 * QR_MIN_MODULE when `maxDots` has room. -> { bitmap, version, size, module }, or null.
 */
export function qrBitmap(text, { ecc = 'M', widthDots = mmDots(30), maxDots = MAX_DOTS, quiet = QR_QUIET } = {}) {
  let m
  try { m = qrMatrix(text, { ecc }) } catch { return null }
  const n = m.size + quiet * 2
  let module = Math.floor(Math.min(widthDots, maxDots) / n)
  if (module < QR_MIN_MODULE) module = Math.min(QR_MIN_MODULE, Math.floor(maxDots / n))
  if (module < 1) return null
  const w = n * module
  const rb = rowBytes(w)
  const out = new Uint8Array(rb * w)
  for (let y = 0; y < m.size; y++) {
    for (let x = 0; x < m.size; x++) {
      if (!m.modules[y][x]) continue
      for (let dy = 0; dy < module; dy++) {
        const row = ((y + quiet) * module + dy) * rb
        for (let dx = 0; dx < module; dx++) {
          const px = (x + quiet) * module + dx
          out[row + (px >> 3)] |= 0x80 >> (px & 7)
        }
      }
    }
  }
  return { bitmap: bitmapOf(w, w, out), version: m.version, size: m.size, module }
}

/**
 * The bitmap an image or QR operation prints on a printer `cols` characters
 * wide: fitted to its paper (never wider than the receipt's lines: 12 dots a
 * character, so a 72 mm logo prints 63 mm on a printer set to 42), and where
 * it starts for its alignment.
 * -> { bitmap, left, paper, version?, module? }, or null for nothing to print.
 */
export function opBitmap(op, cols = 42) {
  const paper = paperDots(cols)
  let bitmap = null
  let qr = null
  if (op?.t === 'image') {
    if (!validBitmap(op.bitmap)) return null
    bitmap = fitBitmap(op.bitmap, paper, { dither: op.dither !== false })
  } else if (op?.t === 'qr') {
    qr = qrBitmap(op.text, { ecc: QR_LEVEL_KEYS.includes(op.ecc) ? op.ecc : 'M', widthDots: mmDots(op.width_mm || 30), maxDots: paper })
    if (!qr) return null
    bitmap = qr.bitmap
  } else {
    return null
  }
  const room = Math.max(0, paper - bitmap.w)
  const left = op.align === 'left' ? 0 : op.align === 'right' ? room : Math.floor(room / 2)
  return { bitmap, left, paper, ...(qr ? { version: qr.version, module: qr.module } : {}) }
}

/** Whether a printer prints pictures: impact (dot-matrix) printers don't (pos_printers.impact, migration 324). */
export const printsGraphics = printer => !printer?.impact

/** A ticket's operations for one printer: the logos and QR codes left out on an impact printer. */
export function opsForPrinter(ops, printer) {
  if (printsGraphics(printer)) return ops
  return (ops || []).filter(op => op.t !== 'image' && op.t !== 'qr')
}

/**
 * A logo block's print operation (receipt() draws it, fillLogos() puts it
 * back), or null without whole dots: its dots, alignment and shading
 * together. `from` names the saved design it comes from ({ logo: { design,
 * block } }) or is empty.
 */
export function logoOp(opts, from = {}) {
  const o = opts || {}
  return validBitmap(o.bitmap) ? { t: 'image', bitmap: o.bitmap, align: o.align || 'center', dither: o.dither !== false, ...from } : null
}

// ── Logos in kept tickets ───────────────────────────────────────────

const DESIGN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const namesLogo = op => op?.t === 'image' && !!op.logo && typeof op.logo.design === 'string' && typeof op.logo.block === 'string'

/**
 * A ticket's operations as pos_print_jobs keeps them: a logo that names its
 * design (op.logo) without its dots. Anything else (a ticket with no logo, a
 * logo of a layout that isn't a saved design) is kept as it is.
 */
export function storedOps(ops) {
  if (!(ops || []).some(namesLogo)) return ops
  return ops.map(op => (namesLogo(op) ? { ...op, bitmap: null } : op))
}

/** The designs whose logos a kept ticket needs the dots of (storedOps()). */
export function logoDesigns(ops) {
  return [...new Set((ops || []).filter(op => namesLogo(op) && !validBitmap(op.bitmap) && DESIGN_ID.test(op.logo.design)).map(op => op.logo.design))]
}

/**
 * A kept ticket's operations with each logo put back from its design
 * (`layouts`: { [designId]: layout }, as the venue prints it: its own hidden
 * blocks left out), as the design is now: a logo changed since prints with
 * its new dots, alignment and shading (logoOp(), the operation receipt()
 * would make now, never new dots with the old settings); one taken out,
 * hidden at the venue, or its design deleted, prints nothing (the rest of
 * the ticket prints).
 */
export function fillLogos(ops, layouts = {}) {
  if (!(ops || []).some(op => namesLogo(op) && !validBitmap(op.bitmap))) return ops
  return ops.map(op => {
    if (!namesLogo(op) || validBitmap(op.bitmap)) return op
    const block = (layouts[op.logo.design]?.blocks || []).find(b => b.id === op.logo.block && b.type === 'logo')
    return logoOp(block?.opts, { logo: op.logo }) || { ...op, bitmap: null }
  })
}

// ── PNG (for browsers: the till's print and the previews) ───────────

let CRC_TABLE = null
function crc32(bytes, start, end) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      CRC_TABLE[n] = c >>> 0
    }
  }
  let c = 0xffffffff
  for (let i = start; i < end; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

/**
 * A bitmap as a PNG file (1 bit grey, stored without compression, so no
 * zlib is needed): black stays black, the rest white.
 */
export function bitmapPng(bm) {
  const bytes = bitmapBytes(bm)
  if (!bytes) return null
  const rb = rowBytes(bm.w)
  // Each row: filter 0, then the dots with 1 = white (PNG grey), padding white.
  const raw = new Uint8Array((rb + 1) * bm.h)
  const padMask = bm.w % 8 ? 0xff >> (bm.w % 8) : 0
  for (let y = 0; y < bm.h; y++) {
    raw[y * (rb + 1)] = 0
    for (let i = 0; i < rb; i++) {
      let v = ~bytes[y * rb + i] & 0xff
      if (i === rb - 1) v |= padMask
      raw[y * (rb + 1) + 1 + i] = v
    }
  }
  // zlib: stored blocks of up to 65535 bytes, then Adler-32.
  const blocks = Math.max(1, Math.ceil(raw.length / 65535))
  const z = new Uint8Array(2 + raw.length + blocks * 5 + 4)
  let o = 0
  z[o++] = 0x78; z[o++] = 0x01
  for (let b = 0; b < blocks; b++) {
    const from = b * 65535, len = Math.min(65535, raw.length - from)
    z[o++] = b === blocks - 1 ? 1 : 0
    z[o++] = len & 0xff; z[o++] = len >> 8; z[o++] = ~len & 0xff; z[o++] = (~len >> 8) & 0xff
    z.set(raw.subarray(from, from + len), o); o += len
  }
  let s1 = 1, s2 = 0
  for (let i = 0; i < raw.length; i++) { s1 = (s1 + raw[i]) % 65521; s2 = (s2 + s1) % 65521 }
  const adler = ((s2 << 16) | s1) >>> 0
  z[o++] = adler >>> 24; z[o++] = (adler >>> 16) & 0xff; z[o++] = (adler >>> 8) & 0xff; z[o++] = adler & 0xff
  const ihdr = [bm.w >>> 24, (bm.w >>> 16) & 0xff, (bm.w >>> 8) & 0xff, bm.w & 0xff, bm.h >>> 24, (bm.h >>> 16) & 0xff, (bm.h >>> 8) & 0xff, bm.h & 0xff, 1, 0, 0, 0, 0]
  const chunks = [['IHDR', ihdr], ['IDAT', z.subarray(0, o)], ['IEND', []]]
  const total = 8 + chunks.reduce((n, [, d]) => n + 12 + d.length, 0)
  const png = new Uint8Array(total)
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  let p = 8
  for (const [type, data] of chunks) {
    const len = data.length
    png[p++] = len >>> 24; png[p++] = (len >>> 16) & 0xff; png[p++] = (len >>> 8) & 0xff; png[p++] = len & 0xff
    const at = p
    for (const ch of type) png[p++] = ch.charCodeAt(0)
    png.set(data, p); p += len
    const crc = crc32(png, at, p)
    png[p++] = crc >>> 24; png[p++] = (crc >>> 16) & 0xff; png[p++] = (crc >>> 8) & 0xff; png[p++] = crc & 0xff
  }
  return png
}

/** A bitmap as a data: address for an <img>. */
export function pngDataUrl(bm) {
  const png = bitmapPng(bm)
  return png ? 'data:image/png;base64,' + toBase64(png) : ''
}

// ── The words a QR code block is made from ──────────────────────────

// What a receipt carries, for {key} in a QR code's text. `link`: an address
// itself, put in as it is where it starts the text.
export const QR_VALUES = [
  { key: 'venue_name', label: 'Location name' },
  { key: 'venue_address', label: 'Location address' },
  { key: 'check_no', label: 'Check number', guessable: true },
  { key: 'order_no', label: 'Order number', guessable: true },
  { key: 'table', label: 'Table' },
  { key: 'name', label: 'Customer name' },
  { key: 'order_type', label: 'Order type' },
  { key: 'tent', label: 'Tent number' },
  { key: 'covers', label: 'Covers' },
  { key: 'server', label: 'Served by' },
  { key: 'date', label: 'Date (2026-11-29)' },
  { key: 'time', label: 'Time (19:30)' },
  { key: 'total', label: 'Total (45.56)' },
  { key: 'vat_number', label: 'VAT number' },
  { key: 'site', label: 'Your website\'s address', link: true },
  { key: 'receipt_link', label: 'The receipt\'s own page (kiosk orders)', link: true },
]
const VALUE_OF = new Map(QR_VALUES.map(v => [v.key, v]))
// Any word in braces: a value's key exactly, or a typing mistake to point out
// ({Check_No}, {check no}, {chek_no}), which prints as typed.
const TOKEN = /\{([^{}]{1,40})\}/g

/** The value a mistyped key looks like ({Check_No}, {check no}, {check-no}: check_no), or null. */
export function qrKeyLike(word) {
  const key = String(word ?? '').trim().toLowerCase().replace(/[\s-]+/g, '_')
  return VALUE_OF.has(key) ? key : null
}

const two = n => String(n).padStart(2, '0')

/**
 * The values of one receipt (the bill shared/pos/tickets.js receipt() draws),
 * as text: { venue_name, ..., site, receipt_link }. The date and time are the
 * receipt's, as the device printing it reads its clock (as the receipt's own
 * date line is); the total in pounds with two decimals, no sign.
 */
export function qrValues(bill = {}) {
  const v = bill.venue || {}
  const at = bill.at ? new Date(bill.at) : new Date()
  const ok = !Number.isNaN(at.getTime())
  const str = x => (x == null ? '' : String(x))
  return {
    venue_name: str(v.name),
    venue_address: (v.address || []).filter(Boolean).join(', '),
    check_no: str(bill.checkNo),
    order_no: str(bill.number),
    table: str(bill.table),
    name: str(bill.tabName ?? bill.name),
    order_type: str(bill.type),
    tent: str(bill.tent),
    covers: str(bill.covers),
    server: str(bill.server),
    date: ok ? at.getFullYear() + '-' + two(at.getMonth() + 1) + '-' + two(at.getDate()) : '',
    time: ok ? two(at.getHours()) + ':' + two(at.getMinutes()) : '',
    total: bill.total != null && Number.isFinite(Number(bill.total)) ? (Number(bill.total) / 100).toFixed(2) : '',
    vat_number: str(v.vatNumber),
    site: str(bill.site),
    receipt_link: str(bill.receiptLink),
  }
}

/** Whether a QR code's text is a link (an http(s) address, or one of the address values first). */
export function isQrLink(template) {
  const t = String(template || '').trim()
  return /^https?:\/\//i.test(t) || /^\{(site|receipt_link)\}/.test(t)
}

/**
 * A QR code's text with the receipt's values put in: { text, link, missing,
 * unknown, used }. In a link every value is URL-encoded, except an address
 * value ({site}, {receipt_link}) that starts it. A value the receipt doesn't
 * have goes in empty (missing); anything else in braces stays as typed
 * (unknown, as typed, which the designer points out with qrKeyLike()).
 */
export function fillQrText(template, values = {}) {
  const t = String(template || '').trim()
  const link = isQrLink(t)
  const missing = new Set(), unknown = new Set(), used = new Set()
  const text = t.replace(TOKEN, (whole, key, offset) => {
    const def = VALUE_OF.get(key)
    if (!def) { unknown.add(key); return whole }
    used.add(key)
    const raw = values[key] == null ? '' : String(values[key])
    if (!raw) missing.add(key)
    if (!link || (def.link && offset === 0)) return raw
    return encodeURIComponent(raw)
  })
  return { text, link, missing: [...missing], unknown: [...unknown], used: [...used] }
}

/**
 * The text a receipt's QR code prints, or null when it prints none: no words,
 * the receipt link asked for on a receipt that has no page (till receipts),
 * or too long for any QR code at that level.
 */
export function receiptQrText(template, values, ecc = 'M') {
  const f = fillQrText(template, values)
  if (!f.text.trim() || f.missing.includes('receipt_link')) return null
  if (!qrVersion(f.text, { ecc: QR_LEVEL_KEYS.includes(ecc) ? ecc : 'M' })) return null
  return f.text
}

/**
 * How a QR code would print, for the designer's warnings: { version, size,
 * module (dots), width_mm (as printed), chars, dense, small, fits }. dense: a
 * long text or a big version (harder for phones, more paper); small: modules
 * under 3 dots (0.4 mm), which cheap cameras miss; fits: a code can be made.
 */
export function qrDensity(text, { ecc = 'M', width_mm = 30, cols = 42 } = {}) {
  const chars = [...String(text || '')].length
  const level = QR_LEVEL_KEYS.includes(ecc) ? ecc : 'M'
  const q = text ? qrBitmap(text, { ecc: level, widthDots: mmDots(width_mm), maxDots: paperDots(cols) }) : null
  if (!q) return { version: null, size: null, module: 0, width_mm: 0, chars, dense: chars > QR_DENSE_CHARS, small: false, fits: false }
  return {
    version: q.version, size: q.size, module: q.module, width_mm: Math.round(q.bitmap.w / DOTS_PER_MM * 10) / 10, chars,
    dense: chars > QR_DENSE_CHARS || q.version > QR_DENSE_VERSION,
    small: q.module < 3,
    fits: true,
  }
}
