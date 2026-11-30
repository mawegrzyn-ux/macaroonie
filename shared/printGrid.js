// shared/printGrid.js
//
// The grid every printed design is placed on: the menu print designer
// (shared/menuLayout.js, admin MenuDesigner.jsx) and the voucher card
// designer (shared/voucherLayout.js, docs/VOUCHERS.md section 8). One
// geometry, so a block lands in the same place on the designer's canvas,
// on the print page and in a PDF, and the API refuses exactly what the
// designer clamps (rule 12). Plain ESM, no dependencies, no DOM.
//
// A page is w_mm x h_mm at its trim (the size it is cut to). Inside the
// margin is the content area, a snap grid of `cols` equal columns and as
// many whole rows of row_mm as fit. A folded sheet keeps the same columns
// (or an even number of rows) but splits them into two halves with the
// fold gap between, so nothing sits on the fold. Bleed is paper round the
// trim for a print shop to cut off: it adds to the sheet, never moves the
// grid. Positions below are mm from the content area's top left corner;
// the content area is at (contentLeft, contentTop) from the trim's corner,
// and the trim is at (bleed, bleed) on a sheet with bleed.
//
// Blocks are { x, y, w, h } in whole grid columns and rows.

// Page sizes, short side first (portrait). card = ID-1, a bank card.
export const PAGE_SIZES_MM = {
  A3: [297, 420], A4: [210, 297], A6: [105, 148], DL: [99, 210], card: [54, 85.6],
}

// CSS pixels in a mm (96 per inch), for drawing pages at their real size.
export const PX_PER_MM = 96 / 25.4

/** [width, height] in mm of a named size turned for the orientation; null for an unknown size. */
export function pageSizeMm(size, orientation) {
  const s = PAGE_SIZES_MM[size]
  if (!s) return null
  const [short, long] = s[0] <= s[1] ? s : [s[1], s[0]]
  return orientation === 'landscape' ? [long, short] : [short, long]
}

/**
 * The grid on one page. Callers pass values they have already tidied
 * (menuLayout's normalizeLayout(), voucherLayout's normaliseVoucherLayout()):
 * fold 'none' | 'vertical' | 'horizontal', cols even when folded.
 */
export function pageGeometry({ w_mm, h_mm, margin_mm = 0, cols, row_mm, fold = 'none', fold_gap_mm = 0, bleed_mm = 0 }) {
  const pageW = w_mm
  const pageH = h_mm
  const margin = margin_mm
  const contentW = pageW - 2 * margin
  const foldV = fold === 'vertical'
  const foldH = fold === 'horizontal'
  const gapV = foldV ? fold_gap_mm : 0
  const gapH = foldH ? fold_gap_mm : 0
  let rows = Math.max(1, Math.floor((pageH - 2 * margin - gapH) / row_mm + 1e-6))
  if (foldH) rows = Math.max(2, rows - (rows % 2))
  const contentH = rows * row_mm + gapH
  const bleed = Math.max(0, Number(bleed_mm) || 0)
  return {
    pageW, pageH, margin, contentW, contentH,
    contentLeft: margin,
    // A top / bottom fold centres the grid, so the gap is mid-sheet.
    contentTop: foldH ? (pageH - contentH) / 2 : margin,
    cols, rows, rowMm: row_mm, colMm: (contentW - gapV) / cols,
    foldV, foldH, gapV, gapH, halfCol: cols / 2, halfRow: rows / 2,
    bleed, sheetW: pageW + 2 * bleed, sheetH: pageH + 2 * bleed,
  }
}

/* Grid lines to mm inside the content area. A block's left / top edge on
   the fold line sits after the gap, its right / bottom edge before it. */
export function colStart(i, g) { return i * g.colMm + (g.foldV && i >= g.halfCol ? g.gapV : 0) }
export function colEnd(i, g)   { return i * g.colMm + (g.foldV && i > g.halfCol ? g.gapV : 0) }
export function rowStart(i, g) { return i * g.rowMm + (g.foldH && i >= g.halfRow ? g.gapH : 0) }
export function rowEnd(i, g)   { return i * g.rowMm + (g.foldH && i > g.halfRow ? g.gapH : 0) }

// mm inside the content area to a fractional grid column / row, skipping
// the fold gap (a point in the gap counts as the fold line). Designers turn
// pointer positions into grid cells with these.
export function colAtMm(x, g) {
  if (!g.foldV) return x / g.colMm
  const half = g.halfCol * g.colMm
  if (x <= half) return x / g.colMm
  if (x < half + g.gapV) return g.halfCol
  return (x - g.gapV) / g.colMm
}
export function rowAtMm(y, g) {
  if (!g.foldH) return y / g.rowMm
  const half = g.halfRow * g.rowMm
  if (y <= half) return y / g.rowMm
  if (y < half + g.gapH) return g.halfRow
  return (y - g.gapH) / g.rowMm
}

// Does a block of this size and position run across the fold?
export function crossesFold(b, g) {
  return (g.foldV && b.x < g.halfCol && b.x + b.w > g.halfCol) ||
         (g.foldH && b.y < g.halfRow && b.y + b.h > g.halfRow)
}

/** A block's box in mm inside the content area: { left, top, width, height }. */
export function blockBox(b, g) {
  const left = colStart(b.x, g)
  const top = rowStart(b.y, g)
  return { left, top, width: colEnd(b.x + b.w, g) - left, height: rowEnd(b.y + b.h, g) - top }
}

/**
 * Whether a block's right and bottom edges are inside the grid. A save
 * whose schema already holds each block to whole cells (the menus
 * LayoutBody) checks only this, so a block that breaks a schema rule is
 * told that once, not also that it is outside the page.
 */
export function endsInGrid(b, g) {
  return b.x + b.w <= g.cols && b.y + b.h <= g.rows
}

/** Whether a block is whole cells inside the grid: what a save accepts. */
export function fitsGrid(b, g) {
  return [b.x, b.y, b.w, b.h].every(Number.isInteger) &&
    b.x >= 0 && b.y >= 0 && b.w >= 1 && b.h >= 1 &&
    endsInGrid(b, g)
}

/** The block moved (and if need be shrunk) back inside the grid: what a designer does before a save. */
export function clampToGrid(b, g) {
  const w = Math.min(Math.max(1, b.w), g.cols)
  const h = Math.min(Math.max(1, b.h), g.rows)
  return { ...b, w, h, x: Math.min(Math.max(0, b.x), g.cols - w), y: Math.min(Math.max(0, b.y), g.rows - h) }
}

/** The parts of the content area blocks snap to, in mm: the whole of it, or the two halves either side of the fold. */
export function gridAreas(g) {
  if (g.foldV) {
    const w = g.halfCol * g.colMm
    return [{ left: 0, top: 0, width: w, height: g.contentH }, { left: w + g.gapV, top: 0, width: w, height: g.contentH }]
  }
  if (g.foldH) {
    const h = g.halfRow * g.rowMm
    return [{ left: 0, top: 0, width: g.contentW, height: h }, { left: 0, top: h + g.gapH, width: g.contentW, height: h }]
  }
  return [{ left: 0, top: 0, width: g.contentW, height: g.contentH }]
}

/** The fold gap as a box in mm inside the content area, with its direction; null without a fold. */
export function foldGap(g) {
  if (g.foldV) return { left: g.halfCol * g.colMm, top: 0, width: g.gapV, height: g.contentH, dir: 'v' }
  if (g.foldH) return { left: 0, top: g.halfRow * g.rowMm, width: g.contentW, height: g.gapH, dir: 'h' }
  return null
}

/**
 * Cards of one size laid out on a sheet (printed card batches, a sheet of
 * cards for a venue's printer): `across` x `down` of them, or the most that
 * fit when left out, `gap_mm` apart, centred inside the sheet's margin.
 * Each cell is the card plus its bleed on every side; `cells` holds each
 * card's trim corner on the sheet, row by row, for the face and its crop
 * marks. `fits` is false when they don't fit (they are still placed).
 */
export function cardSheet({ sheet_w_mm, sheet_h_mm, card_w_mm, card_h_mm, across, down, bleed_mm = 0, gap_mm = 0, margin_mm = 0 }) {
  const bleed = Math.max(0, Number(bleed_mm) || 0)
  const gap = Math.max(0, Number(gap_mm) || 0)
  const cellW = card_w_mm + 2 * bleed
  const cellH = card_h_mm + 2 * bleed
  const roomW = sheet_w_mm - 2 * margin_mm
  const roomH = sheet_h_mm - 2 * margin_mm
  const most = (room, cell) => (cell > 0 && room > 0 ? Math.max(0, Math.floor((room + gap) / (cell + gap) + 1e-6)) : 0)
  const n = (v, room, cell) => (Number.isInteger(v) && v >= 1 ? v : most(room, cell))
  const a = n(across, roomW, cellW)
  const d = n(down, roomH, cellH)
  const usedW = a * cellW + Math.max(0, a - 1) * gap
  const usedH = d * cellH + Math.max(0, d - 1) * gap
  const left = (sheet_w_mm - usedW) / 2
  const top = (sheet_h_mm - usedH) / 2
  const cells = []
  for (let row = 0; row < d; row++) {
    for (let col = 0; col < a; col++) {
      cells.push({ col, row, left: left + col * (cellW + gap) + bleed, top: top + row * (cellH + gap) + bleed })
    }
  }
  return {
    across: a, down: d, cellW, cellH, usedW, usedH, left, top, cells,
    fits: a >= 1 && d >= 1 && usedW <= roomW + 1e-6 && usedH <= roomH + 1e-6,
  }
}

// ── Styles ──────────────────────────────────────────────────

/** mm as CSS, to three places. */
export function mm(n) { return (Math.round(n * 1000) / 1000) + 'mm' }

/** A style object as an inline style attribute's text. */
export function styleToString(style) {
  return Object.entries(style).map(([k, v]) => k + ':' + v).join(';')
}

// React style objects want camelCase names; custom properties stay as is.
export function toReactStyle(style) {
  const out = {}
  for (const [k, v] of Object.entries(style)) {
    out[k.startsWith('--') ? k : k.replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = v
  }
  return out
}
