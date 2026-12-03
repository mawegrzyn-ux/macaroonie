// The menu print designer's grid and renderer (shared/menuLayout.js): page
// sizes, the content area, folded sheets, where a block lands in mm, the
// pointer maths the designer uses, and the printed page's HTML.
//
// The grid maths moved into shared/printGrid.js on 30 Nov 2026 (vouchers
// step M1) with no change in what menus print. The last test holds that:
// a digest of every geometry, block box and printed page over a grid of
// layouts, taken from the code before the move. A deliberate change to
// what a menu prints changes the digest; print the new one with
// MENU_LAYOUT_DIGEST=1 and say why in the commit.
// Run: node --test shared/test/

import test from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import {
  PAPER_MM, GRID_COLS, ROW_MM, MENU_LAYOUT_CSS,
  normalizeLayout, layoutGeometry, blockStyle, contentStyle, pageStyle, foldGapBox,
  colAtMm, rowAtMm, crossesFold, buildContext, renderPageHtml, styleToString, toReactStyle,
} from '../menuLayout.js'

const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-9, (msg || '') + ' ' + a + ' vs ' + b)
const mmOf = s => Number(String(s).replace('mm', ''))

test('paper sizes stay A4 and A3, portrait first', () => {
  assert.deepEqual(PAPER_MM, { A4: [210, 297], A3: [297, 420] })
  assert.deepEqual(GRID_COLS, [6, 12, 24])
  assert.deepEqual(ROW_MM, [2.5, 5, 10])
})

test('A4 landscape: the content area inside the margin, whole rows only', () => {
  const g = layoutGeometry({ paper_size: 'A4', orientation: 'landscape', margin_mm: 10, cols: 12, row_mm: 5 })
  assert.equal(g.pageW, 297)
  assert.equal(g.pageH, 210)
  assert.equal(g.contentW, 277)
  assert.equal(g.rows, 38)
  assert.equal(g.contentH, 190)
  assert.equal(g.contentLeft, 10)
  assert.equal(g.contentTop, 10)
  near(g.colMm, 277 / 12)
  assert.equal(g.fontScale, 1)
  // 2.5 mm rows on a 7 mm margin: 196 / 2.5 = 78.4, so 78 rows.
  assert.equal(layoutGeometry({ orientation: 'landscape', margin_mm: 7, row_mm: 2.5 }).rows, 78)
})

test('a sheet folded left and right: the gap sits between the halves', () => {
  const l = { paper_size: 'A4', orientation: 'portrait', margin_mm: 10, cols: 12, row_mm: 5, fold: 'vertical', fold_gap_mm: 10 }
  const g = layoutGeometry(l)
  assert.equal(g.colMm, 15, '(190 - 10) / 12')
  assert.equal(g.rows, 55)
  assert.equal(g.halfCol, 6)
  // A block left of the fold, one right of it, and one across it.
  const left = blockStyle({ type: 'text', x: 0, y: 0, w: 6, h: 2 }, l)
  assert.equal(left.left, '0mm')
  assert.equal(left.width, '90mm', 'its right edge stops before the gap')
  const right = blockStyle({ type: 'text', x: 6, y: 0, w: 6, h: 2 }, l)
  assert.equal(right.left, '100mm', 'its left edge starts after the gap')
  assert.equal(right.width, '90mm')
  const across = blockStyle({ type: 'text', x: 5, y: 0, w: 2, h: 2 }, l)
  assert.equal(across.left, '75mm')
  assert.equal(across.width, '40mm', 'two columns plus the gap')
  assert.ok(crossesFold({ x: 5, y: 0, w: 2, h: 2 }, g))
  assert.ok(!crossesFold({ x: 6, y: 0, w: 2, h: 2 }, g))
  assert.deepEqual(foldGapBox(l), { left: '90mm', top: '0mm', width: '10mm', height: '275mm', dir: 'v' })
  // Pointer maths: a point in the gap counts as the fold line.
  assert.equal(colAtMm(45, g), 3)
  assert.equal(colAtMm(95, g), 6)
  assert.equal(colAtMm(130, g), 8)
  assert.equal(rowAtMm(12.5, g), 2.5)
})

test('a sheet folded top and bottom: an even number of rows, centred on the page', () => {
  const l = { paper_size: 'A3', orientation: 'portrait', margin_mm: 7, cols: 6, row_mm: 10, fold: 'horizontal', fold_gap_mm: 15 }
  const g = layoutGeometry(l)
  assert.equal(g.rows, 38, '(420 - 14 - 15) / 10 = 39.1, made even')
  assert.equal(g.contentH, 395)
  assert.equal(g.contentTop, 12.5, 'centred, so the fold lands mid-sheet')
  assert.equal(g.halfRow, 19)
  const below = blockStyle({ type: 'text', x: 0, y: 19, w: 6, h: 1 }, l)
  assert.equal(below.top, '205mm', '19 rows of 10 mm and the gap')
  assert.deepEqual(contentStyle(l), { left: '7mm', top: '12.5mm', width: '283mm', height: '395mm' })
  assert.equal(rowAtMm(195, g), 19)
  assert.equal(rowAtMm(215, g), 20)
  assert.ok(crossesFold({ x: 0, y: 18, w: 1, h: 2 }, g))
})

test('styles: strings for the print page, camelCase for React, custom properties kept', () => {
  const s = blockStyle({ type: 'footer', x: 1, y: 2, w: 3, h: 4, opts: { font_scale: 120, font: 'Lora' } }, {})
  assert.equal(s['text-align'], 'center', 'a footer is centred unless it says otherwise')
  assert.equal(s['--bfs'], '1.2')
  assert.match(styleToString({ left: '1mm', 'text-align': 'left' }), /^left:1mm;text-align:left$/)
  assert.deepEqual(toReactStyle({ 'text-align': 'left', '--ml-body': 'x', left: '1mm' }), { textAlign: 'left', '--ml-body': 'x', left: '1mm' })
  assert.equal(pageStyle({}, null).width, '297mm')
})

// ── Everything a menu prints, before and after the move ──

const MENU = {
  id: 'm1', name: 'Lunch', tenant_name: 'One Thai', tagline: 'Fresh', primary_colour: '#225566',
  logo_url: '/uploads/logo.png', address_line1: '1 High St', postcode: 'AB1 2CD', phone: '0123',
  intro_line: '<strong>Hello</strong> there', footer_motto: 'Made fresh',
  dietary_tags: [
    { code: 'gl', label: 'Gluten', glyph: 'G', colour: '#aa0000', kind: 'allergen', in_key: true },
    { code: 've', label: 'Vegan', glyph: 'V', colour: '#00aa00', kind: 'dietary', in_key: true },
  ],
  callouts: [{ id: 'c1', kind: 'custom', title: 'Ask us', body: 'About spice' }],
  sections: [
    { id: 's1', title: 'Noodles', subtitle: 'Wok fried', items: [
      { id: 'i1', name: 'Pad Thai', price_pence: 1250, description: 'Rice noodles', dietary: ['gl'], allergen_levels: { gl: 'removable' } },
      { id: 'i2', name: 'Pad See Ew', price_pence: 1150, dietary: ['ve'], variants: [{ label: 'Tofu', price_pence: 1150 }, { label: 'Prawn', price_pence: 1350 }] },
    ] },
    { id: 's2', title: 'Hidden', visibility: 'hidden', items: [{ id: 'i3', name: 'Secret', price_pence: 100 }] },
  ],
}

function blocksFor(g) {
  const out = []
  const ws = [1, Math.max(1, Math.floor(g.cols / 2)), g.cols]
  const hs = [1, Math.max(1, Math.floor(g.rows / 2)), g.rows]
  let n = 0
  for (const w of ws) for (const h of hs) {
    for (const x of [0, Math.max(0, g.halfCol - 1), g.cols - w]) for (const y of [0, Math.max(0, Math.floor(g.halfRow) - 1), g.rows - h]) {
      if (x + w <= g.cols && y + h <= g.rows) out.push({ id: 'b' + (n++), type: 'text', x, y, w, h, opts: { text: 'x' } })
    }
  }
  return out
}

// The geometry keys there were before the move; a new key may be added.
const GEO_KEYS = ['pageW', 'pageH', 'margin', 'contentW', 'contentH', 'contentLeft', 'contentTop', 'cols', 'rows', 'rowMm', 'colMm',
  'foldV', 'foldH', 'gapV', 'gapH', 'halfCol', 'halfRow', 'fontScale']

function everything() {
  const parts = []
  for (const paper_size of ['A4', 'A3']) for (const orientation of ['landscape', 'portrait'])
  for (const margin_mm of [0, 8, 25]) for (const cols of GRID_COLS) for (const row_mm of ROW_MM)
  for (const fold of ['none', 'vertical', 'horizontal']) for (const fold_gap_mm of [0, 12]) {
    if (fold === 'none' && fold_gap_mm) continue
    const layout = { paper_size, orientation, margin_mm, cols, row_mm, fold, fold_gap_mm, font_scale: 90 }
    const g = layoutGeometry(layout)
    const geo = Object.fromEntries(GEO_KEYS.map(k => [k, g[k]]))
    const boxes = blocksFor(g).map(b => [blockStyle(b, layout), crossesFold(b, g)])
    const pointer = [0, 3.3, g.contentW / 2, g.contentW - 0.1].map(x => colAtMm(x, g))
      .concat([0, 4.4, g.contentH / 2, g.contentH - 0.1].map(y => rowAtMm(y, g)))
    parts.push([layout, geo, boxes, pointer, contentStyle(layout), pageStyle(layout, MENU), foldGapBox(layout)])
  }
  // Printed pages: every block type on a flat and a folded sheet.
  for (const extra of [{}, { fold: 'vertical', fold_gap_mm: 10, fold_line: true }, { orientation: 'portrait', fold: 'horizontal', fold_line: true }]) {
    const layout = normalizeLayout({
      ...extra, cols: 12, row_mm: 5,
      master: [{ id: 'm', type: 'page_number', x: 9, y: 36, w: 3, h: 1 }],
      pages: [{ id: 'p1', blocks: [
        { id: 'h', type: 'header', x: 0, y: 0, w: 12, h: 6 },
        { id: 'in', type: 'intro', x: 0, y: 6, w: 12, h: 2 },
        { id: 's', type: 'section', ref: 's1', x: 0, y: 8, w: 6, h: 20, opts: { mode: 'full', columns: 2 } },
        { id: 'sh', type: 'section', ref: 's2', x: 6, y: 8, w: 6, h: 2 },
        { id: 'i', type: 'item', ref: 'i1', x: 6, y: 10, w: 6, h: 4, opts: { box: 'tint' } },
        { id: 't', type: 'text', x: 6, y: 14, w: 6, h: 2, opts: { text: 'Line one\nLine two', style: 'script', align: 'right' } },
        { id: 'im', type: 'image', x: 6, y: 16, w: 3, h: 4, opts: { url: '/uploads/a.jpg', fit: 'cover' } },
        { id: 'd', type: 'divider', x: 0, y: 28, w: 12, h: 1, opts: { style: 'double' } },
        { id: 'c', type: 'callouts', x: 0, y: 29, w: 8, h: 4 },
        { id: 'k', type: 'key', x: 8, y: 29, w: 4, h: 2 },
        { id: 'f', type: 'footer', x: 0, y: 33, w: 12, h: 2 },
      ] }, { id: 'p2', hide_master: true, blocks: [{ id: 'h2', type: 'header', x: 0, y: 0, w: 12, h: 3, opts: { variant: 'compact' } }] }],
    })
    const ctx = buildContext(MENU, layout)
    parts.push(layout.pages.map((_, i) => renderPageHtml(layout, ctx, i)))
  }
  parts.push(MENU_LAYOUT_CSS)
  return parts
}

// Taken from the code at c6c8e7d (before shared/printGrid.js).
const DIGEST = '1f43917c20c779b705ac290fd320823ef533c106de25fce9ecaa6ab8226ddcbd'

test('what menus print is unchanged by the move to shared/printGrid.js', () => {
  const digest = crypto.createHash('sha256').update(JSON.stringify(everything())).digest('hex')
  if (process.env.MENU_LAYOUT_DIGEST) console.log('menuLayout digest: ' + digest)
  assert.equal(digest, DIGEST)
})

test('a printed page: sizes on the page box, the hidden section draws nothing', () => {
  const layout = normalizeLayout({ pages: [{ id: 'p1', blocks: [
    { id: 'a', type: 'section', ref: 's2', x: 0, y: 0, w: 2, h: 2 },
    { id: 'b', type: 'item', ref: 'i1', x: 2, y: 0, w: 4, h: 4 },
  ] }] })
  const html = renderPageHtml(layout, buildContext(MENU, layout), 0)
  assert.match(html, /data-w="297" data-h="210"/)
  assert.ok(!html.includes('Hidden'), 'a section hidden everywhere is not printed')
  assert.match(html, /Pad Thai/)
  const box = blockStyle({ type: 'item', x: 2, y: 0, w: 4, h: 4 }, layout)
  assert.equal(box.left, '46.167mm', 'mm to three places: 2 of 12 columns of 277 mm')
  assert.ok(Math.abs(mmOf(box.width) - 4 * 277 / 12) < 1e-3)
})
