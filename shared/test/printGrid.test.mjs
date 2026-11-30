// The print grid (shared/printGrid.js), shared by the menu print designer
// and the voucher card designer: page sizes in mm, the content area inside
// the margin, the snap grid with an optional fold, bleed, a block's box in
// mm, the bounds a save is held to and the designer clamps to, and cards
// laid out on a sheet (an A4 sheet of 10 cards fits; with bleed it doesn't).
// Run: node --test shared/test/

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PAGE_SIZES_MM, PX_PER_MM, pageSizeMm, pageGeometry, colStart, colEnd, rowStart, rowEnd,
  colAtMm, rowAtMm, crossesFold, blockBox, endsInGrid, fitsGrid, clampToGrid, gridAreas, foldGap, cardSheet,
  mm, styleToString, toReactStyle,
} from '../printGrid.js'
import { layoutGeometry, PAPER_MM } from '../menuLayout.js'

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, (msg || '') + ' ' + a + ' vs ' + b)

test('page sizes in mm, turned for the orientation', () => {
  assert.deepEqual(pageSizeMm('A4', 'portrait'), [210, 297])
  assert.deepEqual(pageSizeMm('A4', 'landscape'), [297, 210])
  assert.deepEqual(pageSizeMm('A3', 'landscape'), [420, 297])
  assert.deepEqual(pageSizeMm('A6', 'portrait'), [105, 148])
  assert.deepEqual(pageSizeMm('DL', 'portrait'), [99, 210])
  assert.deepEqual(pageSizeMm('card', 'landscape'), [85.6, 54], 'a bank card size')
  assert.deepEqual(pageSizeMm('card', 'portrait'), [54, 85.6])
  assert.equal(pageSizeMm('Letter', 'portrait'), null)
  // The menu designer's papers are the same sizes.
  assert.deepEqual(PAPER_MM, { A4: PAGE_SIZES_MM.A4, A3: PAGE_SIZES_MM.A3 })
  near(PX_PER_MM * 25.4, 96)
})

test('a card: the content area, whole rows, and bleed around the trim', () => {
  const [w, h] = pageSizeMm('card', 'landscape')
  const g = pageGeometry({ w_mm: w, h_mm: h, margin_mm: 3, cols: 12, row_mm: 2.5 })
  assert.equal(g.pageW, 85.6)
  assert.equal(g.pageH, 54)
  near(g.contentW, 79.6)
  assert.equal(g.rows, 19, '(54 - 6) / 2.5 = 19.2')
  assert.equal(g.contentH, 47.5)
  assert.equal(g.contentLeft, 3)
  assert.equal(g.contentTop, 3)
  near(g.colMm, 79.6 / 12)
  assert.equal(g.bleed, 0)
  assert.equal(g.sheetW, 85.6, 'no bleed: the sheet is the trim')

  const b = pageGeometry({ w_mm: w, h_mm: h, margin_mm: 3, cols: 12, row_mm: 2.5, bleed_mm: 3 })
  assert.equal(b.bleed, 3)
  near(b.sheetW, 91.6)
  assert.equal(b.sheetH, 60)
  // Bleed adds paper round the edge; the grid inside the trim is the same.
  for (const k of ['contentW', 'contentH', 'contentLeft', 'contentTop', 'rows', 'colMm']) assert.equal(b[k], g[k], k)
  assert.equal(pageGeometry({ w_mm: w, h_mm: h, cols: 6, row_mm: 5, bleed_mm: -2 }).bleed, 0)

  // Every size a voucher can be has at least one row and column.
  for (const size of Object.keys(PAGE_SIZES_MM)) for (const o of ['portrait', 'landscape']) {
    const [sw, sh] = pageSizeMm(size, o)
    const sg = pageGeometry({ w_mm: sw, h_mm: sh, margin_mm: 5, cols: 6, row_mm: 5 })
    assert.ok(sg.rows >= 1 && sg.colMm > 0, size + ' ' + o)
    assert.ok(sg.contentH <= sh - 10 + 1e-9, size + ' ' + o + ' rows stay inside the margin')
  }
})

test('grid lines and blocks in mm, and the pointer back to the grid', () => {
  const g = pageGeometry({ w_mm: 210, h_mm: 297, margin_mm: 10, cols: 12, row_mm: 5 })
  assert.equal(colStart(3, g), 3 * g.colMm)
  assert.equal(colEnd(3, g), 3 * g.colMm)
  assert.equal(rowStart(4, g), 20)
  assert.equal(rowEnd(4, g), 20)
  assert.deepEqual(blockBox({ x: 2, y: 4, w: 3, h: 2 }, g), { left: 2 * g.colMm, top: 20, width: colEnd(5, g) - colStart(2, g), height: 10 })
  near(colAtMm(blockBox({ x: 7, y: 0, w: 1, h: 1 }, g).left, g), 7)
  assert.equal(rowAtMm(37.5, g), 7.5)
  assert.ok(!crossesFold({ x: 5, y: 0, w: 4, h: 1 }, g), 'no fold, nothing crosses it')
  assert.deepEqual(gridAreas(g), [{ left: 0, top: 0, width: g.contentW, height: g.contentH }])
  assert.equal(foldGap(g), null)
})

test('a fold: lines past the middle shift by the gap, either way', () => {
  const v = pageGeometry({ w_mm: 210, h_mm: 297, margin_mm: 10, cols: 12, row_mm: 5, fold: 'vertical', fold_gap_mm: 10 })
  assert.equal(v.colMm, 15)
  assert.equal(colStart(6, v), 100, 'a left edge on the fold sits after the gap')
  assert.equal(colEnd(6, v), 90, 'a right edge on the fold sits before it')
  assert.deepEqual(blockBox({ x: 5, y: 0, w: 2, h: 1 }, v), { left: 75, top: 0, width: 40, height: 5 })
  assert.equal(colAtMm(95, v), 6, 'a point in the gap is the fold line')
  assert.ok(crossesFold({ x: 5, y: 0, w: 2, h: 1 }, v))
  assert.deepEqual(gridAreas(v), [{ left: 0, top: 0, width: 90, height: 275 }, { left: 100, top: 0, width: 90, height: 275 }])
  assert.deepEqual(foldGap(v), { left: 90, top: 0, width: 10, height: 275, dir: 'v' })

  const h = pageGeometry({ w_mm: 297, h_mm: 210, margin_mm: 10, cols: 12, row_mm: 5, fold: 'horizontal', fold_gap_mm: 10 })
  assert.equal(h.rows, 36, 'an even number of rows')
  assert.equal(h.contentTop, 10, '(210 - 190) / 2: centred so the fold is mid-sheet')
  assert.equal(rowStart(18, h), 100)
  assert.equal(rowEnd(18, h), 90)
  assert.equal(rowAtMm(95, h), 18)
  assert.deepEqual(foldGap(h), { left: 0, top: 90, width: 277, height: 10, dir: 'h' })
  // A fold with no gap still has its line.
  assert.deepEqual(foldGap(pageGeometry({ w_mm: 210, h_mm: 297, cols: 6, row_mm: 5, fold: 'vertical' })).width, 0)
})

test('bounds: what a save refuses is what the designer clamps back in', () => {
  const g = pageGeometry({ w_mm: 85.6, h_mm: 54, margin_mm: 3, cols: 12, row_mm: 2.5 })
  assert.ok(fitsGrid({ x: 0, y: 0, w: 12, h: 19 }, g))
  assert.ok(fitsGrid({ x: 11, y: 18, w: 1, h: 1 }, g))
  for (const b of [{ x: 0, y: 19, w: 1, h: 1 }, { x: 11, y: 0, w: 2, h: 1 }, { x: -1, y: 0, w: 1, h: 1 }, { x: 0, y: 0, w: 0, h: 1 }, { x: 0, y: 0, w: 1, h: 20 }]) {
    assert.ok(!fitsGrid(b, g), JSON.stringify(b))
    const c = clampToGrid({ id: 'k', ...b }, g)
    assert.ok(fitsGrid(c, g), 'clamped back in: ' + JSON.stringify(c))
    assert.equal(c.id, 'k', 'the rest of the block is kept')
  }
  assert.deepEqual(clampToGrid({ x: 10, y: 18, w: 5, h: 3 }, g), { x: 7, y: 16, w: 5, h: 3 }, 'moved in, its size kept')
  assert.deepEqual(clampToGrid({ x: 0, y: 0, w: 30, h: 1 }, g), { x: 0, y: 0, w: 12, h: 1 }, 'wider than the page: as wide as it')
})

test('the edges alone: endsInGrid() checks only the right and bottom edges, fitsGrid() whole cells as well', () => {
  // A save whose schema already holds blocks to whole cells (the menus
  // LayoutBody) checks only the edges, so a bad block gets one message.
  const g = pageGeometry({ w_mm: 85.6, h_mm: 54, margin_mm: 3, cols: 12, row_mm: 2.5 })
  for (const b of [{ x: 1.5, y: 0, w: 2, h: 1 }, { x: -1, y: 0, w: 2, h: 1 }, { x: 0, y: 0, w: 0, h: 1 }]) {
    assert.ok(endsInGrid(b, g), 'inside the edges: ' + JSON.stringify(b))
    assert.ok(!fitsGrid(b, g), 'not whole cells: ' + JSON.stringify(b))
  }
  for (const b of [{ x: 11, y: 0, w: 2, h: 1 }, { x: 0, y: 19, w: 1, h: 1 }, { x: 1.5, y: 0, w: 11, h: 1 }]) {
    assert.ok(!endsInGrid(b, g), 'past an edge: ' + JSON.stringify(b))
    assert.ok(!fitsGrid(b, g), JSON.stringify(b))
  }
  assert.ok(endsInGrid({ x: 11, y: 18, w: 1, h: 1 }, g) && fitsGrid({ x: 11, y: 18, w: 1, h: 1 }, g), 'the last cell')
})

test('cards on a sheet: 2 x 5 on A4 fit without bleed, not with 3 mm of it', () => {
  const [sw, sh] = pageSizeMm('A4', 'portrait')
  const [cw, ch] = pageSizeMm('card', 'landscape')
  const s = cardSheet({ sheet_w_mm: sw, sheet_h_mm: sh, card_w_mm: cw, card_h_mm: ch, across: 2, down: 5 })
  assert.equal(s.fits, true)
  assert.equal(s.cells.length, 10)
  near(s.usedW, 171.2)
  assert.equal(s.usedH, 270)
  // Centred on the sheet; each cell is a card's trim corner.
  near(s.cells[0].left, 19.4)
  assert.equal(s.cells[0].top, 13.5)
  assert.deepEqual([s.cells[9].col, s.cells[9].row], [1, 4])
  near(s.cells[9].left, 105)
  assert.equal(s.cells[9].top, 229.5)
  assert.ok(s.cells.every(c => c.left >= 0 && c.left + cw <= sw + 1e-9 && c.top >= 0 && c.top + ch <= sh + 1e-9))

  const bled = cardSheet({ sheet_w_mm: sw, sheet_h_mm: sh, card_w_mm: cw, card_h_mm: ch, across: 2, down: 5, bleed_mm: 3 })
  assert.equal(bled.fits, false, '5 x 60 mm = 300 mm, more than 297')
  assert.equal(bled.cellH, 60)
  // Left to choose, the most that fit.
  const most = cardSheet({ sheet_w_mm: sw, sheet_h_mm: sh, card_w_mm: cw, card_h_mm: ch })
  assert.deepEqual([most.across, most.down, most.cells.length, most.fits], [2, 5, 10, true])
  const mostBled = cardSheet({ sheet_w_mm: sw, sheet_h_mm: sh, card_w_mm: cw, card_h_mm: ch, bleed_mm: 3 })
  assert.deepEqual([mostBled.across, mostBled.down, mostBled.cells.length], [2, 4, 8])
  // With bleed a card's trim sits 3 mm inside its cell.
  near(mostBled.cells[0].left - mostBled.left, 3)
  // A gap between cards counts; a card bigger than the sheet fits none.
  assert.equal(cardSheet({ sheet_w_mm: sw, sheet_h_mm: sh, card_w_mm: cw, card_h_mm: ch, across: 2, down: 5, gap_mm: 8 }).fits, false)
  const none = cardSheet({ sheet_w_mm: 50, sheet_h_mm: 50, card_w_mm: cw, card_h_mm: ch })
  assert.deepEqual([none.across, none.down, none.cells.length, none.fits], [0, 0, 0, false])
})

test('styles: mm to three places, CSS text, React names', () => {
  assert.equal(mm(1 / 3), '0.333mm')
  assert.equal(mm(0), '0mm')
  assert.equal(styleToString({ left: '1mm', '--x': '2' }), 'left:1mm;--x:2')
  assert.deepEqual(toReactStyle({ 'text-align': 'left', '--ml-body': 'x' }), { textAlign: 'left', '--ml-body': 'x' })
})

test('the menu designer\'s geometry is the print grid\'s, for every paper and fold', () => {
  for (const paper_size of ['A4', 'A3']) for (const orientation of ['portrait', 'landscape'])
  for (const fold of ['none', 'vertical', 'horizontal']) {
    const layout = { paper_size, orientation, margin_mm: 8, cols: 24, row_mm: 2.5, fold, fold_gap_mm: 12 }
    const [w, h] = pageSizeMm(paper_size, orientation)
    const g = pageGeometry({ w_mm: w, h_mm: h, margin_mm: 8, cols: 24, row_mm: 2.5, fold, fold_gap_mm: 12 })
    const m = layoutGeometry(layout)
    for (const [k, v] of Object.entries(g)) assert.equal(m[k], v, paper_size + ' ' + orientation + ' ' + fold + ' ' + k)
  }
})
