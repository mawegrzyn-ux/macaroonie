// Logos and QR codes on receipts (shared/pos/ticketGraphics.js, 29 Nov 2026):
// bitmaps, dithering, fitting and moving them, QR codes as dots, PNG pictures
// of them, the receipt's values in a QR code's text, and the image and QR
// operations as the receipt, the previews and the device print draw them.
// Run: node --test shared/pos/test/

import test from 'node:test'
import assert from 'node:assert/strict'
import zlib from 'node:zlib'
import {
  toBase64, fromBase64, bitmapOf, bitmapBytes, validBitmap, dotAt, ditherGrey, fitBitmap, shiftBitmap, qrBitmap,
  opBitmap, paperDots, mmDots, opsForPrinter, printsGraphics, bitmapPng, pngDataUrl, QR_VALUES, qrValues, fillQrText,
  isQrLink, receiptQrText, qrDensity, rowBytes, LOGO_MAX_HIGH, MAX_DOTS, storedOps, logoDesigns, fillLogos, qrKeyLike,
} from '../ticketGraphics.js'
import { qrMatrix } from '../../qr.js'
import { receipt, toText, kitchenTicket } from '../tickets.js'
import { opsHtml, previewHtml } from '../ticketHtml.js'
import { normaliseLayout, defaultLayout, BLOCK_TYPES, applyVariation, normaliseVariation, sampleTicket, qrUses, SAMPLE_RECEIPT_LINK } from '../ticketLayout.js'
import { billOps, jobsForEvent, receiptPrinterOf, jobPrinterProblem, JOB_DEVICE_KINDS } from '../printing.js'

/** A bitmap from rows of '#' (black) and '.' (white). */
function drawn(rows) {
  const w = rows[0].length, h = rows.length
  const bytes = new Uint8Array(rowBytes(w) * h)
  rows.forEach((r, y) => [...r].forEach((c, x) => { if (c === '#') bytes[y * rowBytes(w) + (x >> 3)] |= 0x80 >> (x & 7) }))
  return bitmapOf(w, h, bytes)
}
const picture = bm => { const b = bitmapBytes(bm); return Array.from({ length: bm.h }, (_, y) => Array.from({ length: bm.w }, (_, x) => (dotAt(b, bm.w, x, y) ? '#' : '.')).join('')) }

test('base64: the same as Node\'s, both ways, and refuses what isn\'t', () => {
  for (const n of [0, 1, 2, 3, 4, 5, 100, 257]) {
    const bytes = Uint8Array.from({ length: n }, (_, i) => (i * 37 + 11) & 0xff)
    assert.equal(toBase64(bytes), Buffer.from(bytes).toString('base64'))
    assert.deepEqual([...fromBase64(Buffer.from(bytes).toString('base64'))], [...bytes])
  }
  assert.equal(fromBase64('ab$c'), null)
  assert.equal(fromBase64('a'), null)
})

test('bitmaps: whole ones are valid, broken or too big ones are not', () => {
  const bm = drawn(['#.#.#.#.#', '.#.#.#.#.'])
  assert.equal(bm.w, 9)
  assert.equal(bitmapBytes(bm).length, 4)
  assert.ok(validBitmap(bm))
  assert.equal(validBitmap({ ...bm, h: 3 }), false)          // data too short for 3 rows
  assert.equal(validBitmap({ ...bm, data: 'not base64!' }), false)
  assert.equal(validBitmap({ w: MAX_DOTS + 8, h: 1, data: toBase64(new Uint8Array(rowBytes(MAX_DOTS + 8))) }), false)
  assert.equal(validBitmap({ w: 8, h: LOGO_MAX_HIGH + 1, data: toBase64(new Uint8Array(LOGO_MAX_HIGH + 1)) }), false)
  assert.equal(validBitmap(null), false)
})

test('ditherGrey: a cut at half grey, or Floyd-Steinberg dots that keep the shade', () => {
  const grey = Uint8Array.from([0, 127, 128, 255, 200, 40, 255, 0])
  assert.deepEqual(picture(ditherGrey(grey, 8, 1, { dither: false })), ['##....#.'.slice(0, 2) + '..' + '.#.#'])
  // A flat 50% grey dithers to about half the dots black, in a checker.
  const half = new Uint8Array(16 * 16).fill(128)
  const d = ditherGrey(half, 16, 16)
  const dark = picture(d).join('').split('').filter(c => c === '#').length
  assert.ok(dark >= 120 && dark <= 136, 'about half black: ' + dark)
  // A quarter grey: three dots in four black.
  assert.deepEqual(picture(ditherGrey(new Uint8Array(4 * 4).fill(64), 4, 4)).slice(0, 2), ['####', '#.#.'])
  // Black stays black, white stays white.
  assert.ok(picture(ditherGrey(new Uint8Array(64).fill(0), 8, 8)).every(r => r === '########'))
  assert.ok(picture(ditherGrey(new Uint8Array(64).fill(255), 8, 8)).every(r => r === '........'))
})

test('fitBitmap: narrower keeps solid black solid and grey grey; one that fits is unchanged', () => {
  const solid = drawn(Array.from({ length: 20 }, () => '#'.repeat(40)))
  const small = fitBitmap(solid, 20)
  assert.equal(small.w, 20)
  assert.equal(small.h, 10)
  assert.ok(picture(small).every(r => r === '#'.repeat(20)))
  const checker = drawn(Array.from({ length: 40 }, (_, y) => Array.from({ length: 40 }, (_, x) => ((x + y) % 2 ? '#' : '.')).join('')))
  const f = fitBitmap(checker, 30)
  const share = picture(f).join('').split('').filter(c => c === '#').length / (f.w * f.h)
  assert.ok(share > 0.4 && share < 0.6, 'still about half: ' + share)
  assert.equal(fitBitmap(checker, 40), checker)
})

test('shiftBitmap: white dots in front, across byte edges', () => {
  const bm = drawn(['##.#', '#..#'])
  const moved = shiftBitmap(bm, 7)
  assert.equal(moved.w, 11)
  assert.deepEqual(picture(moved), ['.......##.#', '.......#..#'])
  assert.equal(shiftBitmap(bm, 0), bm)
})

test('qrBitmap: whole dots per module, the quiet zone, the same code as qrMatrix', () => {
  const text = 'https://onethai.co.uk/visit?r=T2-47'
  const m = qrMatrix(text, { ecc: 'M' })
  const q = qrBitmap(text, { ecc: 'M', widthDots: mmDots(30) })
  const n = m.size + 8
  assert.equal(q.module, Math.floor(240 / n))
  assert.equal(q.bitmap.w, n * q.module)
  assert.equal(q.bitmap.h, q.bitmap.w)
  const b = bitmapBytes(q.bitmap)
  for (let y = 0; y < m.size; y++) {
    for (let x = 0; x < m.size; x++) {
      const px = (x + 4) * q.module, py = (y + 4) * q.module
      assert.equal(dotAt(b, q.bitmap.w, px, py), m.modules[y][x])
      assert.equal(dotAt(b, q.bitmap.w, px + q.module - 1, py + q.module - 1), m.modules[y][x])
    }
  }
  // The quiet zone is white.
  for (let i = 0; i < q.bitmap.w; i++) assert.equal(dotAt(b, q.bitmap.w, i, 4 * q.module - 1), false)
  // A code asked too small still gets 2-dot modules when the paper has room.
  const tiny = qrBitmap('x'.repeat(200), { widthDots: 80 })
  assert.equal(tiny.module, 2)
  assert.equal(qrBitmap('x'.repeat(3000)), null)
})

test('paperDots and opBitmap: 12 dots a character, fitted and lined up', () => {
  assert.equal(paperDots(42), 504)
  assert.equal(paperDots(48), 576)
  assert.equal(paperDots(32), 384)
  assert.equal(paperDots(64), 576)
  const logo = drawn(Array.from({ length: 10 }, () => '#'.repeat(100)))
  assert.equal(opBitmap({ t: 'image', bitmap: logo, align: 'center' }, 42).left, 202)
  assert.equal(opBitmap({ t: 'image', bitmap: logo, align: 'right' }, 42).left, 404)
  assert.equal(opBitmap({ t: 'image', bitmap: logo, align: 'left' }, 42).left, 0)
  const wide = drawn(Array.from({ length: 10 }, () => '#'.repeat(576)))
  const on58 = opBitmap({ t: 'image', bitmap: wide, align: 'center' }, 32)
  assert.equal(on58.bitmap.w, 384)
  assert.equal(on58.left, 0)
  const qr = opBitmap({ t: 'qr', text: 'hello', ecc: 'M', width_mm: 30, align: 'center' }, 42)
  assert.equal(qr.version, 1)
  assert.equal(qr.module, 8)                                // 240 dots / 29 modules
  assert.equal(qr.left, Math.floor((504 - 232) / 2))
  assert.equal(opBitmap({ t: 'image', bitmap: { w: 9, h: 9, data: 'x' } }, 42), null)
  assert.equal(opBitmap({ t: 'text', text: 'a' }), null)
})

test('bitmapPng: a real PNG (signature, chunks, CRCs, zlib) with black where the bitmap is', () => {
  const bm = drawn(['#........#', '.#......#.', '..######..'])
  const png = Buffer.from(bitmapPng(bm))
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  let at = 8
  const chunks = {}
  while (at < png.length) {
    const len = png.readUInt32BE(at)
    const type = png.subarray(at + 4, at + 8).toString('latin1')
    const data = png.subarray(at + 8, at + 8 + len)
    assert.equal(png.readUInt32BE(at + 8 + len), zlib.crc32(png.subarray(at + 4, at + 8 + len)), type + ' CRC')
    chunks[type] = data
    at += 12 + len
  }
  assert.deepEqual(Object.keys(chunks), ['IHDR', 'IDAT', 'IEND'])
  assert.equal(chunks.IHDR.readUInt32BE(0), 10)
  assert.equal(chunks.IHDR.readUInt32BE(4), 3)
  assert.equal(chunks.IHDR[8], 1)   // 1 bit
  assert.equal(chunks.IHDR[9], 0)   // grey
  const raw = zlib.inflateSync(chunks.IDAT)
  assert.equal(raw.length, 3 * 3)
  // Row 0: filter 0, then 0 = black in PNG grey: #........# -> 0111 1111 10.. (padding white)
  assert.deepEqual([...raw.subarray(0, 3)], [0, 0b01111111, 0b10111111])
  assert.match(pngDataUrl(bm), /^data:image\/png;base64,iVBORw0KGgo/)
  // A big one goes in several stored blocks and still inflates.
  const big = drawn(Array.from({ length: 400 }, (_, y) => Array.from({ length: 576 }, (_, x) => ((x * y) % 7 ? '.' : '#')).join('')))
  assert.equal(zlib.inflateSync(Buffer.from(bitmapPng(big)).subarray(41, -16)).length, 400 * 73)
})

test('fillQrText: values in, URL-encoded in a link, as they are in words', () => {
  const values = { venue_name: 'One Thai Soho', check_no: 'T2-47', table: '4 + 5', site: 'https://onethai.macaroonie.com', total: '45.56' }
  const link = fillQrText('https://onethai.co.uk/visit?loc={venue_name}&r={check_no}&t={table}', values)
  assert.equal(link.text, 'https://onethai.co.uk/visit?loc=One%20Thai%20Soho&r=T2-47&t=4%20%2B%205')
  assert.equal(link.link, true)
  assert.deepEqual(link.used, ['venue_name', 'check_no', 'table'])
  const words = fillQrText('Thanks from {venue_name}, check {check_no}: {total}', values)
  assert.equal(words.text, 'Thanks from One Thai Soho, check T2-47: 45.56')
  assert.equal(words.link, false)
  // The site address starts a link as it is; elsewhere in a link it is encoded.
  assert.equal(fillQrText('{site}/visit?r={check_no}', values).text, 'https://onethai.macaroonie.com/visit?r=T2-47')
  assert.equal(fillQrText('https://x.example/?from={site}', values).text, 'https://x.example/?from=https%3A%2F%2Fonethai.macaroonie.com')
  assert.ok(isQrLink('  HTTPS://A.B'))
  assert.equal(isQrLink('Scan me {site}'), false)
  // Missing values go in empty; unknown words stay as typed.
  const gaps = fillQrText('https://a.b/?t={table}&x={nonsense}&n={name}', { table: '' })
  assert.equal(gaps.text, 'https://a.b/?t=&x={nonsense}&n=')
  assert.deepEqual(gaps.missing, ['table', 'name'])
  assert.deepEqual(gaps.unknown, ['nonsense'])
  assert.equal(fillQrText('', values).text, '')
})

test('receiptQrText: none for no words, for a receipt link a receipt hasn\'t got, or too long', () => {
  assert.equal(receiptQrText('', {}), null)
  assert.equal(receiptQrText('   ', {}), null)
  assert.equal(receiptQrText('{receipt_link}', { receipt_link: '' }), null)
  assert.equal(receiptQrText('Receipt: {receipt_link}', {}), null)
  assert.equal(receiptQrText('{receipt_link}', { receipt_link: 'https://kiosk.example/receipt/abc' }), 'https://kiosk.example/receipt/abc')
  assert.equal(receiptQrText('https://a.b/?t={table}', {}), 'https://a.b/?t=')
  assert.equal(receiptQrText('x'.repeat(2400), {}, 'M'), null)
  assert.equal(receiptQrText('x'.repeat(2400), {}, 'L'), 'x'.repeat(2400))
})

test('qrValues: what a receipt carries, as text', () => {
  const v = qrValues({
    venue: { name: 'One Thai', address: ['1 High St', '', 'Soho W1'], vatNumber: 'GB 1' }, checkNo: 'T2-47', number: 12, table: '4',
    tabName: 'Sam', type: 'Eat in', tent: '9', covers: 2, server: 'Jo', at: new Date(2026, 10, 29, 19, 5), total: 4556,
    site: 'https://s.example', receiptLink: 'https://k.example/receipt/x',
  })
  assert.deepEqual(v, {
    venue_name: 'One Thai', venue_address: '1 High St, Soho W1', check_no: 'T2-47', order_no: '12', table: '4', name: 'Sam',
    order_type: 'Eat in', tent: '9', covers: '2', server: 'Jo', date: '2026-11-29', time: '19:05', total: '45.56', vat_number: 'GB 1',
    site: 'https://s.example', receipt_link: 'https://k.example/receipt/x',
  })
  assert.deepEqual(Object.keys(v).sort(), QR_VALUES.map(x => x.key).sort())
  assert.equal(qrValues({}).total, '')
})

test('qrDensity: long texts and big versions are dense, tiny modules are small', () => {
  const short = qrDensity('https://a.example/r?x=1', { width_mm: 30 })
  assert.equal(short.fits, true)
  assert.equal(short.dense, false)
  assert.equal(short.small, false)
  assert.ok(short.width_mm <= 30)
  assert.equal(qrDensity('https://a.example/?' + 'x'.repeat(140), { width_mm: 30 }).dense, true)   // over 150 letters
  const long = qrDensity('https://a.example/?' + 'x'.repeat(340), { width_mm: 30 })
  assert.equal(long.dense, true)
  assert.ok(long.version > 10)
  assert.equal(long.small, true)                           // 2 dots a module at 30 mm
  assert.equal(qrDensity('https://a.example/?' + 'x'.repeat(340), { width_mm: 50 }).small, false)
  assert.equal(qrDensity('x'.repeat(3000)).fits, false)
})

test('opsForPrinter: an impact printer gets no logo or QR code', () => {
  const ops = [{ t: 'text', text: 'a' }, { t: 'image', bitmap: drawn(['#']) }, { t: 'qr', text: 'x' }, { t: 'cut' }]
  assert.equal(opsForPrinter(ops, { impact: false }), ops)
  assert.equal(opsForPrinter(ops, null), ops)
  assert.deepEqual(opsForPrinter(ops, { impact: true }).map(o => o.t), ['text', 'cut'])
  assert.equal(printsGraphics({ impact: true }), false)
})

// ── The blocks in a receipt design ─────────────────────────────────

const LOGO = drawn(Array.from({ length: 16 }, (_, y) => Array.from({ length: 64 }, (_, x) => ((x + y) % 3 ? '#' : '.')).join('')))
const layoutWith = (...extra) => normaliseLayout('receipt', { blocks: [
  { id: 'l', type: 'logo', opts: { media_url: '/uploads/t/media/logo.png', width_mm: 40, align: 'center', dither: true, bitmap: LOGO } },
  ...defaultLayout('receipt').blocks,
  ...extra,
] })

test('layout: the logo and QR code blocks, tidied; a broken bitmap or a logo without a picture prints nothing', () => {
  assert.ok(BLOCK_TYPES.receipt.logo && BLOCK_TYPES.receipt.qr)
  assert.equal(BLOCK_TYPES.kitchen.logo, undefined)
  assert.equal(BLOCK_TYPES.kitchen.qr, undefined)
  const l = normaliseLayout('receipt', { blocks: [
    { id: 'a', type: 'logo', opts: { media_url: '/uploads/t/media/a.png', width_mm: 33, align: 'sideways', bitmap: { w: 8, h: 2, data: 'AA' } } },
    { id: 'b', type: 'logo', opts: { media_url: 'javascript:alert(1)', bitmap: LOGO } },
    { id: 'c', type: 'qr', opts: { text: 'x'.repeat(400), width_mm: 99, ecc: 'Z', align: 'right' } },
    { id: 'd', type: 'logo', opts: { media_url: '/uploads/t/media/a.png', width_mm: 60, bitmap: LOGO, dither: false } },
  ] })
  assert.deepEqual(l.blocks[0].opts, { media_url: '/uploads/t/media/a.png', width_mm: 40, align: 'center', dither: true, bitmap: null })
  assert.deepEqual(l.blocks[1].opts, { media_url: null, width_mm: 40, align: 'center', dither: true, bitmap: null })
  assert.deepEqual(l.blocks[2].opts, { text: 'x'.repeat(300), width_mm: 30, align: 'right', ecc: 'M' })
  assert.deepEqual(l.blocks[3].opts, { media_url: '/uploads/t/media/a.png', width_mm: 60, align: 'center', dither: false, bitmap: LOGO })
  // The built-in receipt is unchanged: no logo, no QR code.
  assert.ok(!defaultLayout('receipt').blocks.some(b => b.type === 'logo' || b.type === 'qr'))
  // A venue can change a QR code's words and leave a logo out.
  const layout = layoutWith({ id: 'q', type: 'qr', opts: { text: 'https://a.b/{check_no}' } })
  const v = normaliseVariation(layout, { texts: { q: { text: 'https://soho.example/{check_no}' } }, hidden: ['l'] })
  const here = applyVariation(layout, v)
  assert.equal(here.blocks.find(b => b.id === 'q').opts.text, 'https://soho.example/{check_no}')
  assert.ok(!here.blocks.some(b => b.id === 'l'))
  assert.equal(qrUses(layout, 'check_no'), true)
  assert.equal(qrUses(layout, 'receipt_link'), false)
})

test('receipt: a logo is an image operation, a QR code a qr one with the receipt\'s values filled in', () => {
  const layout = { ...layoutWith(
    { id: 'q1', type: 'qr', opts: { text: '{site}/visit?loc={venue_name}&r={check_no}', width_mm: 25, align: 'center', ecc: 'Q' } },
    { id: 'q2', type: 'qr', opts: { text: '{receipt_link}' } },
  ), site_url: 'https://onethai.macaroonie.com' }
  const bill = sampleTicket('receipt', 'receipt', { name: 'One Thai Soho' })
  delete bill.site                                           // the layout's site_url is used
  const ops = receipt(bill, layout)
  assert.deepEqual(ops[0], { t: 'image', bitmap: LOGO, align: 'center', dither: true })
  const qrs = ops.filter(o => o.t === 'qr')
  assert.equal(qrs.length, 1, 'no receipt page on a till receipt: that code is left off')
  assert.deepEqual(qrs[0], { t: 'qr', text: 'https://onethai.macaroonie.com/visit?loc=One%20Thai%20Soho&r=23', ecc: 'Q', width_mm: 25, align: 'center' })
  // The kiosk's sample has its receipt page.
  const kiosk = receipt(sampleTicket('receipt', 'kiosk', {}, new Date(), { site: 'https://s.example' }), layout).filter(o => o.t === 'qr')
  assert.deepEqual(kiosk.map(o => o.text), ['https://s.example/visit?loc=Your%20restaurant&r=K1-61', SAMPLE_RECEIPT_LINK])
  // toText shows the code's words, not the logo.
  const text = toText(ops)
  assert.match(text, /onethai\.macaroonie\.com\/visit/)
  assert.doesNotMatch(text, /undefined|\[object/)
  // Kitchen tickets don't print them, even when asked.
  const k = kitchenTicket({ courses: [] }, { blocks: [{ id: 'x', type: 'qr', opts: { text: 'a' } }, { id: 'i', type: 'items', opts: {} }] })
  assert.ok(!k.some(o => o.t === 'qr' || o.t === 'image'))
})

test('previewHtml and opsHtml: the same dots as PNG pictures, sized as they print', () => {
  const ops = receipt(sampleTicket('receipt', 'kiosk'), layoutWith({ id: 'q', type: 'qr', opts: { text: '{receipt_link}', width_mm: 30 } }))
  const prev = previewHtml(ops, 42)
  const imgs = [...prev.matchAll(/<div class="tk-pic( tk-qr)?" style="padding-left:([\d.]+)ch"><img alt="(Logo|QR code)" src="data:image\/png;base64,[A-Za-z0-9+/=]+" style="width:([\d.]+)ch">/g)]
  assert.equal(imgs.length, 2)
  // The logo: 64 dots = 5.33 characters, in the middle of 504 dots.
  assert.equal(Number(imgs[0][4]), 5.33)
  assert.equal(Number(imgs[0][2]), 18.33)
  const g = opBitmap(ops.find(o => o.t === 'qr'), 42)
  assert.equal(Number(imgs[1][4]), Math.round(g.bitmap.w / 12 * 100) / 100)
  const page = opsHtml(ops)
  const pics = [...page.matchAll(/<div class="pic" style="text-align:center"><img alt="" src="data:image\/png;base64,[^"]+" style="width:([\d.]+)mm">/g)]
  assert.equal(pics.length, 2)
  assert.equal(Number(pics[0][1]), 8)                       // 64 dots at 8 a mm
  // An impact printer's job (shared/pos/printing.js) has neither.
  const cfg = {
    printers: { p1: { id: 'p1', impact: true }, p2: { id: 'p2', impact: false } },
    devices: { d1: { receipt_printer_id: 'p1' }, d2: { receipt_printer_id: 'p2' } },
    layouts: { receipt: layoutWith({ id: 'q', type: 'qr', opts: { text: 'https://a.b/{check_no}' } }) },
  }
  const check = { id: 'c1', status: 'open', number: 3, lines: [{ id: 'l1', name: 'Tea', qty: 1, unit_price: 300 }], payments: [] }
  const e = { type: 'bill.printed', check_id: 'c1', payload: {} }
  const impactJob = jobsForEvent({ ...e, device_id: 'd1' }, { c1: check }, { c1: check }, cfg)[0]
  const thermalJob = jobsForEvent({ ...e, device_id: 'd2' }, { c1: check }, { c1: check }, cfg)[0]
  assert.ok(!impactJob.ops.some(o => o.t === 'image' || o.t === 'qr'))
  assert.deepEqual(thermalJob.ops.filter(o => o.t === 'image' || o.t === 'qr').map(o => o.t), ['image', 'qr'])
  assert.equal(receiptPrinterOf(cfg, 'd1').id, 'p1')
  assert.equal(receiptPrinterOf(cfg, 'nobody'), null)
  // billOps passes the receipt page through.
  const withLink = billOps(check, { layouts: { receipt: layoutWith({ id: 'q', type: 'qr', opts: { text: '{receipt_link}' } }) } }, { receiptLink: 'https://k.example/receipt/T' })
  assert.equal(withLink.find(o => o.t === 'qr').text, 'https://k.example/receipt/T')
})

// ── Review fixes (29 Nov 2026) ─────────────────────────────────────

test('a kept ticket names its logo instead of carrying the dots, and gets them back from the design', () => {
  const DESIGN = 'd0000000-0000-4000-8000-000000000001'
  const layout = { ...layoutWith(), design_id: DESIGN }
  const ops = receipt(sampleTicket('receipt', 'receipt'), layout)
  const img = ops.find(o => o.t === 'image')
  // Printed where it is made (a till's browser, the hub's own tickets): the dots are there.
  assert.deepEqual(img, { t: 'image', bitmap: LOGO, align: 'center', dither: true, logo: { design: DESIGN, block: 'l' } })
  const kept = storedOps(ops)
  assert.equal(kept.find(o => o.t === 'image').bitmap, null)
  assert.ok(JSON.stringify(kept).length <= JSON.stringify(ops).length - LOGO.data.length, 'the dots are not kept')
  assert.deepEqual(kept.filter(o => o.t !== 'image'), ops.filter(o => o.t !== 'image'), 'the rest as it is')
  assert.deepEqual(logoDesigns(kept), [DESIGN])
  assert.deepEqual(logoDesigns(ops), [], 'nothing to look up while the dots are there')
  assert.deepEqual(fillLogos(kept, { [DESIGN]: layout }), ops)
  // The design as it is now: a new logo prints the new dots; one taken out (or the design gone) prints nothing.
  const NEW = drawn(['####', '#..#'])
  const changed = { ...layout, blocks: layout.blocks.map(b => (b.id === 'l' ? { ...b, opts: { ...b.opts, bitmap: NEW } } : b)) }
  assert.deepEqual(fillLogos(kept, { [DESIGN]: changed }).find(o => o.t === 'image').bitmap, NEW)
  const without = { ...layout, blocks: layout.blocks.filter(b => b.id !== 'l') }
  assert.equal(opBitmap(fillLogos(kept, { [DESIGN]: without }).find(o => o.t === 'image')), null)
  assert.equal(opBitmap(fillLogos(kept, {}).find(o => o.t === 'image')), null)
  // A ticket with no logo, or a logo of a layout that isn't a saved design, is kept as it is.
  const plain = receipt(sampleTicket('receipt', 'receipt'), layoutWith())
  assert.equal(plain.find(o => o.t === 'image').logo, undefined)
  assert.equal(storedOps(plain), plain)
  const kitchen = [{ t: 'text', text: 'GRILL' }, { t: 'cut' }]
  assert.equal(storedOps(kitchen), kitchen)
  assert.equal(fillLogos(kitchen, {}), kitchen)
  assert.deepEqual(logoDesigns([{ t: 'image', logo: { design: 'not-an-id', block: 'l' } }]), [], 'only design ids')
})

test('a kept ticket printed after its design changed prints the logo as the design has it now: its dots, alignment and shading together', () => {
  const DESIGN = 'd0000000-0000-4000-8000-000000000002'
  const layout = { ...layoutWith(), design_id: DESIGN }
  const kept = storedOps(receipt(sampleTicket('receipt', 'receipt'), layout))
  // Since queued: the logo moved to the left, Shading as dots off, its dots made again.
  const NEW = drawn(Array.from({ length: 4 }, () => '#'.repeat(24)))
  const edited = { ...layout, blocks: layout.blocks.map(b => (b.id === 'l' ? { ...b, opts: { ...b.opts, align: 'left', dither: false, bitmap: NEW } } : b)) }
  const filled = fillLogos(kept, { [DESIGN]: edited }).find(o => o.t === 'image')
  const fresh = receipt(sampleTicket('receipt', 'receipt'), edited).find(o => o.t === 'image')
  assert.deepEqual(filled, fresh, 'the same operation a ticket made now has')
  assert.equal(filled.align, 'left')
  assert.equal(filled.dither, false)
  assert.equal(opBitmap(filled, 42).left, 0, 'printed on the left, not centred')
  // A block with no alignment or shading set prints as receipt() draws it (centred, dotted).
  const bare = { ...layout, blocks: layout.blocks.map(b => (b.id === 'l' ? { ...b, opts: { bitmap: NEW } } : b)) }
  assert.deepEqual(fillLogos(storedOps(receipt(sampleTicket('receipt', 'receipt'), edited)), { [DESIGN]: bare }).find(o => o.t === 'image'),
    { t: 'image', bitmap: NEW, align: 'center', dither: true, logo: { design: DESIGN, block: 'l' } })
  // The venue's own version of the design hides the logo: nothing to put back.
  const hidden = applyVariation(edited, normaliseVariation(edited, { hidden: ['l'] }))
  assert.equal(receipt(sampleTicket('receipt', 'receipt'), hidden).find(o => o.t === 'image'), undefined)
  assert.equal(opBitmap(fillLogos(kept, { [DESIGN]: hidden }).find(o => o.t === 'image'), 42), null)
})

test('a logo printed without shading as dots stays sharp when it is made smaller to fit the paper', () => {
  // 576 dots: black to dot 302, white after; made 504 wide, column 265 takes dots 302 and 303, half black.
  const rows = Array.from({ length: 24 }, () => '#'.repeat(303) + '.'.repeat(273))
  const logo = drawn(rows)
  const sharpFit = opBitmap({ t: 'image', bitmap: logo, align: 'center', dither: false }, 42)
  assert.equal(sharpFit.bitmap.w, 504)
  const sharpRows = new Set(picture(sharpFit.bitmap))
  assert.equal(sharpRows.size, 1, 'every row the same: a clean edge')
  const dotted = opBitmap({ t: 'image', bitmap: logo, align: 'center', dither: true }, 42)
  assert.ok(new Set(picture(dotted.bitmap)).size > 1, 'shading as dots: the edge column is dotted')
  // An op from before (no dither) is dotted, as it was.
  assert.deepEqual(opBitmap({ t: 'image', bitmap: logo, align: 'center' }, 42).bitmap, dotted.bitmap)
})

test('fillQrText: any word in braces it doesn\'t know is pointed out, capitals, spaces and hyphens too, with the value it looks like', () => {
  const typed = 'https://x.co/?a={check no}&b={Check_No}&c={check-no}&d={ check_no }&e={check_no2}&f={chek_no}&g={check_no}'
  const f = fillQrText(typed, { check_no: '23' })
  assert.deepEqual(f.unknown, ['check no', 'Check_No', 'check-no', ' check_no ', 'check_no2', 'chek_no'])
  assert.deepEqual(f.used, ['check_no'])
  assert.equal(f.text, typed.replace('&g={check_no}', '&g=23'), 'printed as typed, but for the real value')
  assert.equal(qrKeyLike('Check_No'), 'check_no')
  assert.equal(qrKeyLike(' check no '), 'check_no')
  assert.equal(qrKeyLike('CHECK-NO'), 'check_no')
  assert.equal(qrKeyLike('Venue Name'), 'venue_name')
  assert.equal(qrKeyLike('chek_no'), null)
  assert.equal(qrKeyLike('check_no2'), null)
  // An empty pair of braces, or braces that don't close, are words like any other.
  assert.deepEqual(fillQrText('a {} b {c', {}).unknown, [])
  assert.deepEqual(receiptQrText('https://x.co/?r={Check_No}', { check_no: '23' }), 'https://x.co/?r={Check_No}')
})

test('the example order has no made-up website: {site} is the company\'s, empty when it has none, as receipts print it', () => {
  assert.equal(sampleTicket('receipt', 'receipt').site, '')
  assert.equal(sampleTicket('receipt', 'kiosk', {}, new Date(), { site: null }).site, '')
  assert.equal(sampleTicket('receipt', 'counter', {}, new Date(), { site: 'https://a.example' }).site, 'https://a.example')
  const layout = layoutWith({ id: 'q', type: 'qr', opts: { text: '{site}/visit?r={check_no}' } })
  assert.equal(receipt(sampleTicket('receipt', 'receipt'), layout).find(o => o.t === 'qr').text, '/visit?r=23')
  assert.deepEqual(fillQrText('{site}/visit', qrValues(sampleTicket('receipt', 'receipt'))).missing, ['site'])
})

test('jobPrinterProblem: a printer whose tickets nothing collects (on a kiosk, on no linked device, a network one with no hub)', () => {
  assert.deepEqual(JOB_DEVICE_KINDS, ['hub', 'terminal', 'kds'])
  const devices = [{ id: 't1', kind: 'terminal' }, { id: 'k1', kind: 'kiosk' }, { id: 's1', kind: 'kds' }, { id: 'h1', kind: 'hub' }]
  assert.equal(jobPrinterProblem({ name: 'Bar', connection: 'hub' }, devices), null)
  assert.match(jobPrinterProblem({ name: 'Bar', connection: 'hub' }, devices.filter(d => d.kind !== 'hub')), /^No venue hub .* Bar/)
  assert.equal(jobPrinterProblem({ name: 'Till', connection: 'device', device_id: 't1' }, devices), null)
  assert.equal(jobPrinterProblem({ name: 'Pass', connection: 'device', device_id: 's1' }, devices), null)
  assert.equal(jobPrinterProblem({ name: 'USB', connection: 'device', device_id: 'h1' }, devices), null)
  assert.match(jobPrinterProblem({ name: 'Kiosk slips', connection: 'device', device_id: 'k1' }, devices), /^Kiosk slips is plugged into a kiosk/)
  assert.match(jobPrinterProblem({ name: 'Gone', connection: 'device', device_id: 'x9' }, devices), /^Gone isn't plugged into/)
  assert.match(jobPrinterProblem({ name: 'Gone', connection: 'device', device_id: null }, devices), /^Gone isn't plugged into/)
})

test('jobPrinterProblem on a kiosk: a receipt design is seen by using it for kiosk receipts; a kitchen design never prints there', () => {
  const devices = [{ id: 'k1', kind: 'kiosk' }, { id: 'h1', kind: 'hub' }]
  const onKiosk = { name: 'Kiosk slips', connection: 'device', device_id: 'k1' }
  const forReceipt = jobPrinterProblem(onKiosk, devices, { kind: 'receipt' })
  assert.match(forReceipt, /^Kiosk slips is plugged into a kiosk, which prints only its own receipts/)
  assert.match(forReceipt, /kiosk receipts/, 'how to see the design there: use it for kiosk receipts')
  assert.match(forReceipt, /order on the kiosk/)
  const forKitchen = jobPrinterProblem(onKiosk, devices, { kind: 'kitchen' })
  assert.match(forKitchen, /^Kiosk slips is plugged into a kiosk/)
  assert.match(forKitchen, /never prints/)
  assert.doesNotMatch(forKitchen, /order/, 'no order to place: a kitchen ticket never prints on it')
  // Without a design (not a test print): why, and no advice.
  const plain = jobPrinterProblem(onKiosk, devices)
  assert.match(plain, /^Kiosk slips is plugged into a kiosk, which prints only its own receipts/)
  assert.doesNotMatch(plain, /order/)
  // The other problems don't depend on the design.
  assert.equal(jobPrinterProblem({ name: 'Bar', connection: 'hub' }, devices, { kind: 'kitchen' }), null)
  assert.match(jobPrinterProblem({ name: 'Bar', connection: 'hub' }, [], { kind: 'kitchen' }), /^No venue hub/)
})
