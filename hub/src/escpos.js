// hub/src/escpos.js
//
// Turns a ticket (print operations from shared/pos/tickets.js) into the bytes
// a printer understands, in one of two printer languages (pos_printers.language):
//   'escpos'  Epson's ESC/POS: Epson printers, clones, and Star printers set to
//             ESC/POS emulation. Code page WPC1252 (ESC t 16).
//   'star'    Star Line Mode: Star printers as they come (TSP, SP700, mC-Print).
//             Code page 1252 (ESC GS t 32). It has no GS commands: ESC/POS sent
//             to it prints them as stray characters (a ! and a B on every line).
// In both, £ is the single byte 0xA3.
//
// Logos and QR codes (29 Nov 2026) print as raster pictures, the same dots in
// both languages (shared/pos/ticketGraphics.js opBitmap()): ESC/POS GS v 0 in
// bands of RASTER_BAND rows, Star raster mode (ESC * r A, a b line per row,
// ESC * r B). A QR code goes as a picture too, never as the printer's own QR
// command, so every printer prints the same code. The picture is moved right
// with white dots for its alignment (some printers ignore ESC a for pictures,
// Star raster has no alignment). An impact printer (impact: true) prints neither.

import { DEFAULT_COLS, wrap, wrapSpans, pairLines } from '../../shared/pos/tickets.js'
import { opBitmap, shiftBitmap, bitmapBytes, rowBytes } from '../../shared/pos/ticketGraphics.js'

const ESC = 0x1b
const GS = 0x1d

export const CMD = {
  init:      [ESC, 0x40],
  codePage:  [ESC, 0x74, 16],             // WPC1252
  align:     n => [ESC, 0x61, n],         // 0 left, 1 centre, 2 right
  bold:      on => [ESC, 0x45, on ? 1 : 0],
  size:      (wide, tall) => [GS, 0x21, ((wide ? 1 : 0) << 4) | (tall ? 1 : 0)],
  invert:    on => [GS, 0x42, on ? 1 : 0],
  feed:      n => [ESC, 0x64, Math.max(0, Math.min(255, n))],
  cut:       [GS, 0x56, 0x42, 0x00],      // feed to the cutter, partial cut
  drawer:    [ESC, 0x70, 0x00, 0x19, 0xfa], // pin 2, 50ms on, 500ms off
}

// Star Line Mode. Alignment is done with spaces (render() pads the line), so
// it works on every Star model, old ones included.
export const STAR = {
  init:      [ESC, 0x40],
  codePage:  [ESC, GS, 0x74, 32],         // Windows-1252
  bold:      on => on ? [ESC, 0x45] : [ESC, 0x46],
  size:      (wide, tall) => [ESC, 0x69, tall ? 1 : 0, wide ? 1 : 0],
  invert:    on => on ? [ESC, 0x34] : [ESC, 0x35],
  feed:      n => [ESC, 0x61, Math.max(1, Math.min(127, n))],
  cut:       [ESC, 0x64, 0x03],           // feed to the cutter, partial cut
  drawer:    [0x07],                      // drawer 1
}

export const LANGUAGES = ['escpos', 'star']

// Rows per GS v 0 command: cheap clones lose a picture sent in one big command.
export const RASTER_BAND = 128

/** A bitmap ({ w, h, data }) as ESC/POS raster: GS v 0 m=0 xL xH yL yH, then the rows, in bands. */
export function escposRaster(bm) {
  const bytes = bitmapBytes(bm)
  if (!bytes) return []
  const rb = rowBytes(bm.w)
  const out = []
  for (let y = 0; y < bm.h; y += RASTER_BAND) {
    const rows = Math.min(RASTER_BAND, bm.h - y)
    out.push(GS, 0x76, 0x30, 0x00, rb & 0xff, rb >> 8, rows & 0xff, rows >> 8)
    for (let i = y * rb; i < (y + rows) * rb; i++) out.push(bytes[i])
  }
  return out
}

/**
 * A bitmap as Star raster graphics: ESC * r A (into raster mode), ESC * r P
 * 0 NUL (no page length: print straight on), b n1 n2 and the bytes of each
 * row, ESC * r B (back to line mode).
 */
export function starRaster(bm) {
  const bytes = bitmapBytes(bm)
  if (!bytes) return []
  const rb = rowBytes(bm.w)
  const out = [ESC, 0x2a, 0x72, 0x41, ESC, 0x2a, 0x72, 0x50, 0x30, 0x00]
  for (let y = 0; y < bm.h; y++) {
    out.push(0x62, rb & 0xff, rb >> 8)
    for (let i = y * rb; i < (y + 1) * rb; i++) out.push(bytes[i])
  }
  out.push(ESC, 0x2a, 0x72, 0x42)
  return out
}

// Windows-1252 bytes 0x80-0x9F that differ from Latin-1.
const CP1252 = {
  '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85, '†': 0x86, '‡': 0x87, 'ˆ': 0x88,
  '‰': 0x89, 'Š': 0x8a, '‹': 0x8b, 'Œ': 0x8c, 'Ž': 0x8e, '‘': 0x91, '’': 0x92, '“': 0x93,
  '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '˜': 0x98, '™': 0x99, 'š': 0x9a, '›': 0x9b,
  'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f,
}

/** Encode text for code page 1252; characters it can't show become '?'. */
export function encode(text) {
  const out = []
  for (const ch of String(text)) {
    const c = ch.codePointAt(0)
    if (c < 0x80 || (c >= 0xa0 && c <= 0xff)) out.push(c)
    else if (CP1252[ch] != null) out.push(CP1252[ch])
    else out.push(0x3f)
  }
  return out
}

const ALIGN = { left: 0, center: 1, right: 2 }

/** Spaces in front of a line so it sits centred or on the right of `width` characters. */
export function padFor(text, align, width) {
  const room = width - [...String(text)].length
  if (room <= 0 || align === 'left' || !ALIGN[align]) return ''
  return ' '.repeat(align === 'center' ? Math.floor(room / 2) : room)
}

/**
 * Render print operations to a Buffer. `cols` = characters per line in normal
 * width; `language` = 'escpos' (the usual) or 'star' (Star Line Mode);
 * `impact` = a dot-matrix printer, which leaves logos and QR codes out.
 */
export function render(ops, { cols = DEFAULT_COLS, language = 'escpos', impact = false } = {}) {
  const star = language === 'star'
  const C = star ? STAR : CMD
  const b = [...C.init, ...C.codePage]
  const line = (text, { align = 'left', bold = false, wide = false, tall = false, invert = false } = {}) => {
    if (star) {
      b.push(...C.bold(bold), ...C.size(wide, tall), ...C.invert(invert))
      b.push(...encode(padFor(text, align, wide ? Math.floor(cols / 2) : cols) + text), 0x0a)
      if (bold) b.push(...C.bold(false))
      if (wide || tall) b.push(...C.size(false, false))
      if (invert) b.push(...C.invert(false))
      return
    }
    b.push(...C.align(ALIGN[align] ?? 0), ...C.bold(bold), ...C.size(wide, tall), ...C.invert(invert))
    b.push(...encode(text), 0x0a)
    b.push(...C.bold(false), ...C.size(false, false), ...C.invert(false), ...C.align(0))
  }
  // A line with bold words in it ([{ text, bold }], wrapSpans()): bold goes on and off between them.
  const boldLine = (indent, pieces, { align = 'left', wide = false, tall = false, invert = false } = {}) => {
    const whole = indent + pieces.map(p => p.text).join('')
    if (star) b.push(...C.size(wide, tall), ...C.invert(invert), ...encode(padFor(whole, align, wide ? Math.floor(cols / 2) : cols)))
    else b.push(...C.align(ALIGN[align] ?? 0), ...C.size(wide, tall), ...C.invert(invert))
    b.push(...encode(indent))
    for (const p of pieces) b.push(...C.bold(p.bold), ...encode(p.text))
    b.push(0x0a, ...C.bold(false), ...C.size(false, false), ...C.invert(false))
    if (!star) b.push(...C.align(0))
  }
  for (const op of ops) {
    const width = op.wide ? Math.floor(cols / 2) : cols
    if (op.t === 'text') {
      const indent = ' '.repeat(op.indent || 0)
      if (op.spans?.length) {
        // A food label: the words named in spans are bold within the line.
        for (const pieces of wrapSpans(op.text, width - (op.indent || 0), op.spans, op.bold)) boldLine(indent, pieces, op)
      } else for (const l of wrap(op.text, width - (op.indent || 0))) line(indent + l, op)
    } else if (op.t === 'pair') {
      for (const l of pairLines(op.left, op.right, width)) line(l, { bold: op.bold, tall: op.tall })
    } else if (op.t === 'rule') {
      line((op.char || '-').repeat(cols))
    } else if (op.t === 'feed') {
      b.push(...C.feed(op.lines || 1))
    } else if (op.t === 'cut') {
      b.push(...(star ? C.cut : [...C.feed(3), ...C.cut]))
    } else if (op.t === 'drawer') {
      b.push(...C.drawer)
    } else if (op.t === 'image' || op.t === 'qr') {
      if (impact) continue
      const g = opBitmap(op, cols)
      if (!g) continue
      const bm = shiftBitmap(g.bitmap, g.left)
      // Pushed one by one: a picture is too many bytes to spread into push().
      for (const x of (star ? starRaster(bm) : escposRaster(bm))) b.push(x)
    }
  }
  return Buffer.from(b)
}
