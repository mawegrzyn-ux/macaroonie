// Logos and QR codes as printer raster (29 Nov 2026): the exact bytes the hub
// sends for a picture in ESC/POS (GS v 0, in bands) and in Star raster mode
// (ESC * r A ... ESC * r B), a QR code as the same raster, lined up with white
// dots, and impact printers getting none. Run: cd hub && npm test

import test from 'node:test'
import assert from 'node:assert/strict'
import { render, escposRaster, starRaster, RASTER_BAND, CMD, STAR } from '../src/escpos.js'
import { bitmapOf, rowBytes } from '../../shared/pos/ticketGraphics.js'
import { qrMatrix } from '../../shared/qr.js'
import { receipt } from '../../shared/pos/tickets.js'

/** A bitmap from rows of '#' (black) and '.' (white). */
function drawn(rows) {
  const w = rows[0].length
  const bytes = new Uint8Array(rowBytes(w) * rows.length)
  rows.forEach((r, y) => [...r].forEach((c, x) => { if (c === '#') bytes[y * rowBytes(w) + (x >> 3)] |= 0x80 >> (x & 7) }))
  return bitmapOf(w, rows.length, bytes)
}
const SMALL = drawn(['#........#', '.#......#.', '..######..'])
const HEAD = [...CMD.init, ...CMD.codePage]
const STAR_HEAD = [...STAR.init, ...STAR.codePage]

/** A QR code's rows of dots, built here from the matrix: `module` dots a module, 4 light modules round it, `left` white dots in front. */
function qrRows(text, ecc, module, left = 0) {
  const m = qrMatrix(text, { ecc })
  const n = (m.size + 8) * module
  const rows = []
  for (let y = 0; y < n; y++) {
    let row = '.'.repeat(left)
    for (let x = 0; x < n; x++) {
      const my = Math.floor(y / module) - 4, mx = Math.floor(x / module) - 4
      row += my >= 0 && mx >= 0 && my < m.size && mx < m.size && m.modules[my][mx] ? '#' : '.'
    }
    rows.push(row)
  }
  return rows
}
const packed = rows => {
  const w = rows[0].length, rb = Math.ceil(w / 8)
  const out = []
  for (const r of rows) {
    const line = new Array(rb).fill(0)
    ;[...r].forEach((c, x) => { if (c === '#') line[x >> 3] |= 0x80 >> (x & 7) })
    out.push(...line)
  }
  return { rb, out }
}

test('escposRaster: GS v 0, normal size, bytes across and rows down, then the rows', () => {
  assert.deepEqual(escposRaster(SMALL), [0x1d, 0x76, 0x30, 0x00, 2, 0, 3, 0, 0x80, 0x40, 0x40, 0x80, 0x3f, 0x00])
})

test('starRaster: into raster mode, no page length, a b line per row, back to line mode', () => {
  assert.deepEqual(starRaster(SMALL), [
    0x1b, 0x2a, 0x72, 0x41, 0x1b, 0x2a, 0x72, 0x50, 0x30, 0x00,
    0x62, 2, 0, 0x80, 0x40,
    0x62, 2, 0, 0x40, 0x80,
    0x62, 2, 0, 0x3f, 0x00,
    0x1b, 0x2a, 0x72, 0x42,
  ])
})

test('escposRaster: a tall picture goes in bands of RASTER_BAND rows', () => {
  const tall = drawn(Array.from({ length: 300 }, (_, y) => (y % 2 ? '#'.repeat(16) : '.'.repeat(16))))
  const out = Buffer.from(escposRaster(tall))
  const heads = []
  for (let i = 0; i < out.length;) {
    assert.deepEqual([...out.subarray(i, i + 4)], [0x1d, 0x76, 0x30, 0x00])
    const xb = out[i + 4] | (out[i + 5] << 8), rows = out[i + 6] | (out[i + 7] << 8)
    heads.push([xb, rows])
    i += 8 + xb * rows
  }
  assert.deepEqual(heads, [[2, RASTER_BAND], [2, RASTER_BAND], [2, 300 - 2 * RASTER_BAND]])
  assert.equal(out.length, 3 * 8 + 300 * 2)
})

test('render: a logo op is its raster, moved right with white dots for its alignment', () => {
  const left = render([{ t: 'image', bitmap: SMALL, align: 'left' }], { cols: 42 })
  assert.deepEqual([...left], [...HEAD, ...escposRaster(SMALL)])
  // Centred on 42 characters (504 dots): 247 white dots in front, 257 dots = 33 bytes a row.
  const mid = render([{ t: 'image', bitmap: SMALL, align: 'center' }], { cols: 42 })
  const { rb, out } = packed(['#........#', '.#......#.', '..######..'].map(r => '.'.repeat(247) + r))
  assert.equal(rb, 33)
  assert.deepEqual([...mid], [...HEAD, 0x1d, 0x76, 0x30, 0x00, 33, 0, 3, 0, ...out])
  const star = render([{ t: 'image', bitmap: SMALL, align: 'left' }], { cols: 42, language: 'star' })
  assert.deepEqual([...star], [...STAR_HEAD, ...starRaster(SMALL)])
})

test('render: a QR code is the same raster on Epson and Star, from the matrix itself', () => {
  const op = { t: 'qr', text: 'https://onethai.co.uk/visit?r=T2-47', ecc: 'M', width_mm: 30, align: 'left' }
  // 30 mm = 240 dots; version 3 (29 modules) + 8 light = 37 modules -> 6 dots a module, 222 dots.
  const rows = qrRows(op.text, 'M', 6)
  assert.equal(rows.length, 222)
  const { rb, out } = packed(rows)
  const expectEscpos = [...HEAD]
  for (let y = 0; y < 222; y += RASTER_BAND) {
    const n = Math.min(RASTER_BAND, 222 - y)
    expectEscpos.push(0x1d, 0x76, 0x30, 0x00, rb, 0, n, 0, ...out.slice(y * rb, (y + n) * rb))
  }
  assert.deepEqual([...render([op], { cols: 42 })], expectEscpos)
  const expectStar = [...STAR_HEAD, 0x1b, 0x2a, 0x72, 0x41, 0x1b, 0x2a, 0x72, 0x50, 0x30, 0x00]
  for (let y = 0; y < 222; y++) expectStar.push(0x62, rb, 0, ...out.slice(y * rb, (y + 1) * rb))
  expectStar.push(0x1b, 0x2a, 0x72, 0x42)
  assert.deepEqual([...render([op], { cols: 42, language: 'star' })], expectStar)
  // Centred on 58 mm paper (32 characters, 384 dots): (384 - 222) / 2 = 81 dots in.
  const c = packed(qrRows(op.text, 'M', 6, 81))
  assert.deepEqual([...render([{ ...op, align: 'center' }], { cols: 32 })].slice(HEAD.length, HEAD.length + 8 + c.rb * 4),
    [0x1d, 0x76, 0x30, 0x00, c.rb, 0, RASTER_BAND, 0, ...c.out.slice(0, c.rb * 4)])
})

test('render: an impact printer prints the words and leaves the logo and QR code out', () => {
  const ops = [{ t: 'image', bitmap: SMALL, align: 'center' }, { t: 'text', text: 'Thank you', align: 'center' }, { t: 'qr', text: 'hello' }, { t: 'cut' }]
  const impact = render(ops, { impact: true })
  assert.deepEqual([...impact], [...render([ops[1], ops[3]])])
  assert.equal(impact.indexOf(Buffer.from([0x1d, 0x76, 0x30])), -1)
  assert.equal(render(ops, { impact: true, language: 'star' }).indexOf(Buffer.from([0x1b, 0x2a, 0x72, 0x41])), -1)
  // A broken picture prints nothing (and nothing breaks).
  assert.deepEqual([...render([{ t: 'image', bitmap: { w: 8, h: 2, data: '!' } }])], HEAD)
})

test('render: a receipt with a logo and a QR code, start to end', () => {
  const layout = { blocks: [
    { id: 'l', type: 'logo', opts: { media_url: '/uploads/t/media/l.png', width_mm: 40, align: 'center', bitmap: SMALL } },
    { id: 'v', type: 'venue', opts: { name: true, address: false, vat: false, size: 'normal' } },
    { id: 'i', type: 'items', opts: {} },
    { id: 't', type: 'totals', opts: {} },
    { id: 'q', type: 'qr', opts: { text: 'https://onethai.co.uk/visit?loc={venue_name}&r={check_no}', width_mm: 30, align: 'center', ecc: 'M' } },
  ] }
  const ops = receipt({ venue: { name: 'One Thai' }, checkNo: 'T2-47', lines: [{ qty: 1, name: 'Pad Thai', total: 1150 }], total: 1150 }, layout)
  const buf = render(ops, { cols: 42 })
  const at = buf.indexOf(Buffer.from([0x1d, 0x76, 0x30, 0x00, 33, 0, 3, 0]))
  assert.ok(at === HEAD.length, 'the logo first')
  const name = buf.indexOf(Buffer.from('One Thai', 'latin1'))
  assert.ok(name > at)
  const qr = buf.lastIndexOf(Buffer.from([0x1d, 0x76, 0x30, 0x00]))
  assert.ok(qr > buf.indexOf(Buffer.from('TOTAL', 'latin1')), 'the QR code after the total')
  assert.equal(ops.find(o => o.t === 'qr').text, 'https://onethai.co.uk/visit?loc=One%20Thai&r=T2-47')
  assert.deepEqual([...buf.subarray(-4)], CMD.cut)
})
