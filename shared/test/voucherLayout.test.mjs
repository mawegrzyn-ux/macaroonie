// The gift voucher card (shared/voucherLayout.js, gift vouchers step V3):
// the layout's full shape (normaliseVoucherLayout(), the standard card for
// each kind), what a save refuses (layoutProblems(): outside the card, half
// grid squares, unknown blocks, sizes, fonts, colours, pictures without their
// Media library id) on the print grid's own geometry (shared/printGrid.js),
// the words from a voucher and from a sample (contextFor(), sampleContext()),
// placeholders and every word escaped, nothing fetched by a print file (the
// QR inline, pictures from the map only), the scratch-off panel on proofs
// only (never in a print shop's file or on a real voucher) and its notes,
// bleed, regridding and the fonts and pictures a card uses. From the V3
// review fixes: a printed card not sold yet shows no value, fonts are the
// card's own names (never constructor or __proto__), a contain background
// fits the trim with or without the bleed, the standard back fits any grid,
// a kind change swaps the headline block, and the panel's look is fixed.
// From step V4, paper for the print files: an A4 sheet of 10 cards (2 x 5)
// fits on the print grid without bleed, backs land behind their fronts,
// crop marks stay off the cards, and one voucher's page on A4 or A6.
// From step W2, the website shop's live face and the page builder's sample of
// it (shopContext()): what the buyer typed, as the voucher will show it, the
// expiry from the send date, always a sample code that never scans, no panel.
// From step D1: the text sizes to the rule's 96 pt, the amounts a value must
// fit (cardAmounts()), a QR's background (a colour or transparent) saved,
// refused and drawn on every renderer, and whether a QR scans (qrContrast()).
// From the D1 review fixes: the fit check (fitTexts(), blockFit()) answers from
// the measure alone, a value on one line, and a QR's blocks are judged in the
// order they are drawn. From the D1 second fixes: Make the block fit tries
// wider blocks for words that wrap and gives the smallest that holds them
// (fewest squares, then one that keeps its place), the check says whether the
// words run off the side or are only too tall, and the standard item card
// holds a two-line item at 14 pt. From the D1 third fixes: Make the block fit
// gives a block that covers no other block on the face wherever one holds the
// words (an item card saved with the old 8 x 6 What it buys gets 8 x 7, not
// 9 x 6 under the QR), and a card still the old standard item card counts as
// standard on a kind change. From step D2: a picture's transparency (an
// image or logo block's opts.opacity, a face's background.opacity) normalised,
// refused in words when it isn't a whole percent from 10 to 100 or sits on a
// block with no picture, kept through mapPictures() and a kind change, and
// drawn by imgHtml() and backgroundHtml() on every renderer (nothing drawn
// when solid, so every earlier card looks the same). From the D2 review fixes:
// the designer's JPG note only where a JPG's own background shows as a box
// (pictureBox(): never for a background that fills the card, else a plain
// edge, read from the picture's pixels by pictureEdge() where the box crops
// it, against what is behind it, pictureBehind(); a photo to its edges never).
// Run: node --test shared/test/

import test from 'node:test'
import assert from 'node:assert/strict'
import {
  normaliseVoucherLayout, layoutProblems, defaultVoucherLayout, cardGeometry, newBlockSize, regridLayout,
  layoutFonts, layoutFontsUrl, layoutPictures, mapPictures, contextFor, sampleContext, fillPlaceholders,
  faceStyle, contentStyle, blockStyle, blockClass, renderBlockInner, renderFaceHtml, panelNotes,
  VOUCHER_LAYOUT_CSS, BLOCK_TYPES, BLOCK_LABELS, MAX_BLOCKS, SAMPLE_CODE, standardBack, layoutForKind,
  voucherPage, sheetFor, backCell, cropMarks, SHEET_MARGIN_MM, CROP_MARK, pictureBoxes, shopContext, SHOP_STAND_INS, shopInk,
  TEXT_SIZES_PT, SIZE_PT_MIN, SIZE_PT_MAX, standardSizePt, blockSizePt, cardAmounts, CARD_AMOUNT_WORDS, SAMPLE_PENCE,
  QR_CLEAR, QR_MIN_CONTRAST, qrLight, qrDark, qrContrast, contrastRatio, fitTexts, blockFit, standardLayouts, isStandardLayout,
  OPACITY_MIN, OPACITY_MAX, TRANSPARENCY_STEPS, PICTURE_TYPES, pictureOpacity, transparencyOf, opacityFor, backgroundHtml,
  pictureBox, pictureEdge, pictureCrop, pictureBehind, isJpgUrl, edgeReadSize, isCardFont, isCardFontName,
} from '../voucherLayout.js'
import { pageSizeMm, pageGeometry, blockBox, fitsGrid, mm, clampToGrid } from '../printGrid.js'
import { parseVoucherCode, normaliseCode, codeFrom, formatCode, expiryFor, deliverAt, dayText, MESSAGE_MAX, NAME_MAX } from '../vouchers.js'

const PIC = '11111111-2222-4333-8444-555555555555'
const face = (blocks = [], background = {}) => ({ background: { color: '#ffffff', picture: null, fit: 'cover', ...background }, blocks })
const card = (front = face(), extra = {}) => ({
  size: 'card', orientation: 'landscape', margin_mm: 4, cols: 12, row_mm: 2, bleed_mm: 3,
  font_body: 'Inter', font_heading: 'Fraunces', ink_color: '#1a1a1a', accent_color: '#630812',
  front, back: null, ...extra,
})
const all = l => [...l.front.blocks, ...(l.back?.blocks || [])]
const money = { name: 'Gift card', kind: 'money', product: { amounts: [2500, 5000], validity_months: 12 } }
const item = { name: 'Tea', kind: 'item', product: { amounts: [4500], item: { label: 'Afternoon tea for two', item_ids: [], section_ids: [], qty: 2 }, validity_months: 6 } }
const V1 = 'aaaaaaaa-0000-4000-8000-000000000001'
const V2 = 'aaaaaaaa-0000-4000-8000-000000000002'
const V3 = 'aaaaaaaa-0000-4000-8000-000000000003'
const site = { name: 'Zqx Kitchen', logo_url: '/uploads/t/media/logo.png', venues: [{ id: V1, name: 'Soho' }, { id: V2, name: 'Ware' }, { id: V3, name: 'Hertford' }] }
const AT = new Date('2026-11-30T12:00:00Z')

test('an empty layout, or one with no front, is the standard card for its kind', () => {
  for (const raw of [null, undefined, {}, [], 'x', { size: 'A4' }]) {
    const l = normaliseVoucherLayout(raw, 'money')
    assert.deepEqual(l, defaultVoucherLayout('money'), JSON.stringify(raw))
  }
  const m = defaultVoucherLayout('money')
  const i = defaultVoucherLayout('item')
  assert.equal(m.size, 'card')
  assert.equal(m.orientation, 'landscape')
  assert.equal(m.bleed_mm, 3, 'ready for a print shop')
  const types = l => l.front.blocks.map(b => b.type)
  for (const t of ['logo', 'value', 'qr', 'code', 'expiry']) assert.ok(types(m).includes(t), 'money front has ' + t)
  assert.ok(types(i).includes('item') && !types(i).includes('value'), 'an item card shows what it buys')
  assert.deepEqual(m.back.blocks.map(b => b.type), ['terms', 'valid_at', 'number'])
  // The standard cards are what a save accepts, inside the grid, and stay as they are.
  for (const l of [m, i]) {
    assert.deepEqual(layoutProblems(l), [])
    const g = cardGeometry(l)
    for (const b of all(l)) assert.ok(fitsGrid(b, g), b.id + ' fits')
    assert.deepEqual(normaliseVoucherLayout(l, l === i ? 'item' : 'money'), l, 'normalising again changes nothing')
    assert.equal(new Set(all(l).map(b => b.id)).size, all(l).length, 'ids are unique across both faces')
  }
  assert.notEqual(defaultVoucherLayout('money'), defaultVoucherLayout('money'), 'a fresh copy each time')
})

test('normalise: defaults for what it doesn\'t know, blocks moved inside the card, settings kept per type', () => {
  const l = normaliseVoucherLayout({
    size: 'A5', orientation: 'sideways', margin_mm: 99, cols: 7, row_mm: 3, bleed_mm: 5,
    font_body: 'Comic Sans;}', font_heading: 'Lora', ink_color: 'red', accent_color: '#ABCDEF',
    front: {
      background: { color: '#FFEEDD', picture: { media_id: PIC, url: '/uploads/a.png', extra: 1 }, fit: 'stretch' },
      blocks: [
        { id: 'a', type: 'text', x: 20, y: 40, w: 30, h: 2, opts: { text: 'Hi', font: 'No;pe', size_pt: 200, color: '#FF0000', align: 'middle', weight: 'bold', picture: { media_id: PIC } } },
        { id: 'a', type: 'qr', x: 1.4, y: -3, w: 0, h: 'x', opts: { color: '#000000', text: 'dropped' } },
        { id: '', type: 'barcode', x: 0, y: 0, w: 1, h: 1 },
        'junk',
        { type: 'expiry', x: 0, y: 0, w: 4, h: 2, opts: { prefix: '  Use by  ', size_pt: 4 } },
        { id: 'i', type: 'image', x: 0, y: 0, w: 2, h: 2, opts: { picture: { media_id: PIC, url: 'u' }, fit: 'contain', align: 'right' } },
        { id: 'ln', type: 'line', x: 0, y: 0, w: 2, h: 2, opts: { style: 'wavy', direction: 'down' } },
      ],
    },
    back: 'not a face',
  })
  assert.equal(l.size, 'card')
  assert.equal(l.orientation, 'landscape')
  assert.equal(l.margin_mm, 20, 'the margin held to 0-20 mm')
  assert.equal(l.cols, 12)
  assert.equal(l.row_mm, 2)
  assert.equal(l.bleed_mm, 3)
  assert.equal(l.font_body, 'Inter')
  assert.equal(l.font_heading, 'Lora')
  assert.equal(l.ink_color, '#1a1a1a')
  assert.equal(l.accent_color, '#abcdef')
  assert.equal(l.back, null)
  assert.deepEqual(l.front.background, { color: '#ffeedd', picture: { media_id: PIC, url: '/uploads/a.png' }, fit: 'cover' })
  const g = cardGeometry(l)
  assert.deepEqual(l.front.blocks.map(b => b.type), ['text', 'qr', 'expiry', 'image', 'line'], 'unknown blocks dropped')
  for (const b of l.front.blocks) assert.ok(fitsGrid(b, g), b.type + ' moved inside the card')
  const [text, qr, expiry, image, line] = l.front.blocks
  assert.equal(text.w, g.cols, 'a block too wide is as wide as the card')
  assert.deepEqual(text.opts, { size_pt: 96, weight: 'bold', color: '#ff0000', text: 'Hi' }, 'only a text block\'s own settings, cleaned')
  assert.notEqual(qr.id, 'a', 'a repeated id is made unique')
  assert.deepEqual([qr.x, qr.y, qr.w, qr.h], [1, 0, 1, 1])
  assert.deepEqual(qr.opts, { color: '#000000' })
  assert.ok(expiry.id, 'a block without an id gets one')
  assert.deepEqual(expiry.opts, { size_pt: 5, prefix: 'Use by' })
  assert.deepEqual(image.opts, { align: 'right', picture: { media_id: PIC, url: 'u' }, fit: 'contain' })
  assert.deepEqual(line.opts, { direction: 'down' })
  // Whatever goes in, what comes out is accepted by a save, and stays put.
  assert.deepEqual(layoutProblems(l), [])
  assert.deepEqual(normaliseVoucherLayout(l), l)
})

test('the grid is the print grid\'s: sizes, orientation, margin, rows, bleed', () => {
  for (const [size, orientation] of [['card', 'landscape'], ['card', 'portrait'], ['A6', 'portrait'], ['DL', 'landscape'], ['A4', 'portrait']]) {
    const l = card(face(), { size, orientation, margin_mm: 5, cols: 6, row_mm: 5, bleed_mm: 3 })
    const [w_mm, h_mm] = pageSizeMm(size, orientation)
    assert.deepEqual(cardGeometry(l), pageGeometry({ w_mm, h_mm, margin_mm: 5, cols: 6, row_mm: 5, bleed_mm: 3 }), size + ' ' + orientation)
  }
  const g = cardGeometry(card())
  assert.equal(g.rows, 23, '(54 - 8) / 2')
  assert.equal(g.sheetW, 85.6 + 6, 'bleed adds paper round the trim')
  // A new block is a sensible size on any grid, never bigger than the card.
  for (const t of BLOCK_TYPES) {
    for (const l of [card(), card(face(), { size: 'A4', orientation: 'portrait', cols: 24, row_mm: 10 })]) {
      const s = newBlockSize(t, l)
      const gg = cardGeometry(l)
      assert.ok(s.w >= 1 && s.w <= gg.cols && s.h >= 1 && s.h <= gg.rows, t)
    }
    assert.ok(BLOCK_LABELS[t], t + ' has a label')
  }
})

test('a save refuses a block outside the card or off whole grid squares, as the designer clamps it', () => {
  const at = (x, y, w, h, type = 'text') => card(face([{ id: 'b', type, x, y, w, h, opts: {} }]))
  assert.deepEqual(layoutProblems(at(0, 0, 12, 23)), [], 'the whole content area')
  assert.deepEqual(layoutProblems(at(8, 20, 4, 3)), [], 'the bottom right corner')
  for (const [what, l, words] of [
    ['past the right edge', at(9, 0, 4, 3), /Front: the Text block is outside the card/],
    ['past the bottom', at(0, 21, 4, 3), /outside the card/],
    ['above the card', at(0, -1, 4, 3), /outside the card/],
    ['half a square', at(0.5, 0, 4, 3), /whole grid squares/],
    ['no width', at(0, 0, 0, 3), /one or more whole grid squares/],
    ['no position', card(face([{ id: 'b', type: 'code', w: 4, h: 3 }])), /whole grid squares/],
    ['on the back', card(face(), { back: face([{ id: 'b', type: 'terms', x: 0, y: 0, w: 13, h: 3 }]) }), /Back: the Terms block is outside the card/],
    ['a landscape block on a portrait card', card(face([{ id: 'b', type: 'text', x: 0, y: 0, w: 12, h: 3 }]), { orientation: 'portrait', cols: 6 }), /outside the card/],
  ]) {
    const p = layoutProblems(l)
    assert.ok(p.some(x => words.test(x)), what + ': ' + JSON.stringify(p))
    // The designer's own clamp (normalise) puts it back inside, which a save then takes.
    assert.deepEqual(layoutProblems(normaliseVoucherLayout(l)), [], what + ' clamped is fine')
  }
})

test('a save refuses what the card doesn\'t have, in words', () => {
  const one = (opts, type = 'text') => card(face([{ id: 'b', type, x: 0, y: 0, w: 4, h: 3, opts }]))
  const cases = [
    [card(face([{ id: 'b', type: 'barcode', x: 0, y: 0, w: 4, h: 3 }])), /unknown block barcode/],
    [card(face(), { size: 'A5' }), /Unknown card size/],
    [card(face(), { orientation: 'round' }), /landscape or portrait/],
    [card(face(), { cols: 5 }), /6, 12 or 24 columns/],
    [card(face(), { row_mm: 3 }), /2, 2.5, 5 or 10 mm/],
    [card(face(), { bleed_mm: 2 }), /Bleed is none or 3 mm/],
    [card(face(), { margin_mm: 25 }), /margin is 0 to 20/],
    [card(face(), { font_heading: 'Comic Sans;}' }), /Unknown font: Comic Sans;}/],
    [card(face(), { ink_color: 'black' }), /colour code/],
    [card(face([], { color: 'red' })), /Front: the background colour/],
    [card(face([], { picture: { url: '/uploads/a.png' } })), /background picture must come from your Media library/],
    [card(face([], { picture: { media_id: 'not-a-uuid', url: '/uploads/a.png' } })), /Media library/],
    [card(face([], { fit: 'stretch' })), /fills the card or fits inside it/],
    [one({ picture: { media_id: 'x' } }, 'image'), /Picture block: the picture must come from your Media library/],
    [one({ font: 'Pap"yrus' }), /unknown font Pap"yrus/],
    [one({ size_pt: 200 }), /5 to 96 pt/],
    [one({ size_pt: 9.3 }), /in half points/],
    [one({ size_pt: '9' }), /in half points/],
    [one({ color: 'blue' }), /colour code/],
    [one({ align: 'middle' }), /align left, centre or right/],
    [one({ text: 'x'.repeat(501) }), /500 characters/],
    [one({ prefix: 'x'.repeat(41) }, 'expiry'), /40 characters/],
    [one({ style: 'wavy' }, 'line'), /unknown line style/],
    [card(face([{ id: 'b', type: 'code', x: 0, y: 0, w: 4, h: 3 }, { id: 'b', type: 'qr', x: 4, y: 0, w: 4, h: 6 }])), /twice/],
    [card(face([{ type: 'code', x: 0, y: 0, w: 4, h: 3 }])), /needs an id/],
    [card(face(Array.from({ length: MAX_BLOCKS + 1 }, (_, n) => ({ id: 'b' + n, type: 'line', x: 0, y: 0, w: 1, h: 1 })))), /60 blocks at most/],
    [{ size: 'card', back: face() }, /needs a front/],
    [card(face(), { back: 'x' }), /back of the card/],
    ['a string', /can't be read/],
  ]
  for (const [l, words] of cases) {
    const p = layoutProblems(l)
    assert.ok(p.some(x => words.test(x)), words + ': ' + JSON.stringify(p))
  }
  assert.deepEqual(layoutProblems({}), [], 'empty: the standard card')
  assert.deepEqual(layoutProblems(null), [])
  assert.deepEqual(layoutProblems(card(face([], { picture: { media_id: PIC, url: '/uploads/a.png' } }))), [])
})

test('placeholders are filled in and every word on a card is escaped', () => {
  const ctx = {
    ...sampleContext(money, site, { at: AT }),
    recipient: '<script>alert(1)</script>', from: 'Al & "Bo"', message: 'Line one\n<b>two</b>',
    terms: 'No cash <i>back</i>',
  }
  assert.equal(fillPlaceholders('For {recipient}, from {from}. {value} {unknown}', ctx),
    'For &lt;script&gt;alert(1)&lt;/script&gt;, from Al &amp; &quot;Bo&quot;. £25 {unknown}')
  assert.equal(fillPlaceholders('<b>{value}</b>\nnext', ctx), '&lt;b&gt;£25&lt;/b&gt;<br>next', 'the text itself escaped too')
  assert.equal(fillPlaceholders('Until {expiry}', { months: 12 }), 'Until 12 months from purchase', 'no date yet: from purchase')
  const l = card(face([
    { id: 't', type: 'text', x: 0, y: 0, w: 12, h: 3, opts: { text: 'Dear {recipient}' } },
    { id: 'r', type: 'recipient', x: 0, y: 3, w: 12, h: 3, opts: { prefix: '<To>' } },
    { id: 'f', type: 'from', x: 0, y: 6, w: 12, h: 3, opts: {} },
    { id: 'm', type: 'message', x: 0, y: 9, w: 12, h: 4, opts: {} },
    { id: 'tm', type: 'terms', x: 0, y: 13, w: 12, h: 4, opts: {} },
    { id: 'lg', type: 'logo', x: 0, y: 17, w: 4, h: 4, opts: {} },
  ]))
  const html = renderFaceHtml(l, { ...ctx, brand: { logo_url: '/uploads/x".png' } })
  assert.ok(!html.includes('<script'), 'no script')
  assert.ok(!html.includes('<b>two'), 'no markup from the message')
  assert.ok(!html.includes('<i>back'), 'no markup from the terms')
  assert.ok(html.includes('Dear &lt;script&gt;alert(1)&lt;/script&gt;'))
  assert.ok(html.includes('&lt;To&gt; &lt;script&gt;'), 'the words before it escaped too')
  assert.ok(html.includes('Line one<br>&lt;b&gt;two&lt;/b&gt;'))
  assert.ok(html.includes('src="/uploads/x&quot;.png"'), 'an address escaped')
  const bad = renderFaceHtml(l, { ...ctx, brand: { logo_url: 'javascript:alert(1)' } })
  assert.ok(!bad.includes('javascript:'), 'only our own or http(s) pictures')
})

test('a print file fetches nothing: the QR is drawn in the page, pictures only from the map', () => {
  const l = card(face([
    { id: 'lg', type: 'logo', x: 0, y: 0, w: 4, h: 6, opts: {} },
    { id: 'im', type: 'image', x: 4, y: 0, w: 4, h: 6, opts: { picture: { media_id: PIC, url: '/uploads/t/media/art.png' } } },
    { id: 'q', type: 'qr', x: 8, y: 0, w: 4, h: 13, opts: { color: '#112233' } },
    { id: 'c', type: 'code', x: 0, y: 17, w: 8, h: 3, opts: {} },
  ], { picture: { media_id: PIC, url: 'https://cdn.example/bg.png' } }))
  const code = codeFrom([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15])
  const ctx = contextFor({ kind: 'money', face_value_pence: 5000, code, voucher_no: 'V00000018' }, money, site)
  const data = 'data:image/png;base64,iVBORw0KGgo='
  const printed = renderFaceHtml(l, ctx, 'front', { bleed: true, pictures: { '/uploads/t/media/logo.png': data, '/uploads/t/media/art.png': data } })
  const srcs = [...printed.matchAll(/src="([^"]*)"/g)].map(m => m[1])
  assert.equal(srcs.length, 2, 'the logo and the picture; the background not in the map is left out')
  assert.ok(srcs.every(s => s.startsWith('data:image/')), JSON.stringify(srcs))
  assert.ok(!/<link|@import|url\(|<script|https?:\/\/(?!www\.w3\.org\/2000\/svg)/.test(printed), 'nothing to fetch')
  assert.ok(printed.includes('<svg'), 'the QR drawn as SVG')
  assert.ok(printed.includes('fill="#112233"'), 'in its colour')
  assert.ok(printed.includes(formatCode(code)))
  // A map entry that isn't a picture is never drawn.
  const sneaky = renderFaceHtml(l, ctx, 'front', { pictures: { '/uploads/t/media/logo.png': 'https://evil.example/x.png' } })
  assert.ok(![...sneaky.matchAll(/src="([^"]*)"/g)].length)
  // Without a map (the designer, a screen) the pictures' own addresses are used.
  const screen = renderFaceHtml(l, ctx)
  assert.ok(screen.includes('src="https://cdn.example/bg.png"'))
  assert.ok(screen.includes('src="/uploads/t/media/logo.png"'))
})

test('the scratch-off panel: a dashed outline on a proof, never in a print shop\'s file or on a real voucher', () => {
  const l = card(face([
    { id: 'c', type: 'code', x: 0, y: 17, w: 8, h: 3, opts: {} },
    { id: 'p', type: 'panel', x: 0, y: 16, w: 8, h: 5, opts: { text: 'Scratch <here>' } },
  ]), { back: face([{ id: 'p2', type: 'panel', x: 6, y: 0, w: 6, h: 4, opts: {} }]) })
  const sample = sampleContext(money, site, { at: AT })
  const proof = renderFaceHtml(l, sample)
  assert.ok(proof.includes('vl-panel'), 'drawn on a proof')
  assert.ok(proof.includes('Scratch &lt;here&gt;'))
  assert.ok(proof.includes('vl-sample'), 'a proof is marked Sample')
  const shop = renderFaceHtml(l, sample, 'front', { shop: true, bleed: true })
  assert.ok(!shop.includes('vl-panel') && !shop.includes('Scratch'), 'left out of a print shop\'s file')
  assert.ok(!renderFaceHtml(l, sample, 'back', { shop: true }).includes('vl-panel'))
  const real = renderFaceHtml(l, contextFor({ kind: 'money', face_value_pence: 2500, code: SAMPLE_CODE }, money, site))
  assert.ok(!real.includes('vl-panel'), 'a real voucher printed at home doesn\'t get a box over its code')
  assert.ok(!real.includes('vl-sample'))
  assert.equal(renderBlockInner(l.front.blocks[1], sample, { proof: false }), '')
  // The print shop is told where each panel goes, from the trimmed card's corner.
  const notes = panelNotes(l)
  assert.equal(notes.length, 2)
  const g = cardGeometry(l)
  const box = blockBox(l.front.blocks[1], g)
  assert.deepEqual(
    { face: notes[0].face, left_mm: notes[0].left_mm, top_mm: notes[0].top_mm, width_mm: notes[0].width_mm, height_mm: notes[0].height_mm },
    { face: 'front', left_mm: 4, top_mm: Math.round((4 + box.top) * 10) / 10, width_mm: Math.round(box.width * 10) / 10, height_mm: 10 })
  assert.match(notes[0].words, /^Front: a scratch-off panel 51\.7 x 10 mm, 4 mm from the left and 36 mm from the top of the trimmed card$/)
  assert.equal(notes[1].face, 'back')
  assert.deepEqual(panelNotes(card()), [])
})

test('a real voucher\'s words: value, what it buys, code and QR, dates on the venue\'s calendar, people, places, terms', () => {
  const code = codeFrom([31, 30, 29, 28, 27, 26, 25, 24, 23, 22, 21, 20, 19, 18, 17])
  const v = {
    kind: 'money', face_value_pence: 5000, code: formatCode(code).toLowerCase(), voucher_no: 'V00000018',
    expires_at: '2027-06-30T23:30:00Z', recipient_name: 'Sam', buyer_name: 'Alex', message: 'Enjoy',
    rules: { venue_ids: [V1, V3], terms: 'Own terms', validity_months: 12 },
  }
  const ctx = contextFor(v, money, site)
  assert.equal(ctx.sample, false)
  assert.equal(ctx.value, '£50')
  assert.equal(ctx.item, '')
  assert.equal(ctx.code, formatCode(code))
  assert.equal(ctx.qr, 'MV1.' + code)
  assert.equal(parseVoucherCode(ctx.qr), code, 'a till reads the card\'s QR as this voucher')
  assert.equal(ctx.expiry, '1 Jul 2027', 'the London date')
  assert.equal(contextFor(v, money, site, { tz: 'America/New_York' }).expiry, '30 Jun 2027')
  assert.equal(ctx.from, 'Alex', 'the buyer when there is no from name')
  assert.equal(contextFor({ ...v, from_name: 'The Smiths' }, money, site).from, 'The Smiths')
  assert.equal(ctx.valid_at, 'Soho and Hertford')
  assert.equal(contextFor({ ...v, rules: { ...v.rules, venue_ids: null } }, money, site).valid_at, 'all our venues')
  assert.equal(ctx.terms, 'Own terms')
  assert.equal(contextFor({ ...v, face_value_pence: 1250 }, money, site).value, '£12.50')
  const tea = contextFor({ kind: 'item', face_value_pence: 4500, rules: { item: { label: 'Cream tea' } } }, item, site)
  assert.equal(tea.item, 'Cream tea', 'what the voucher kept, not the design now')
  // A printed card not sold yet, shaped as the vouchers table makes it
  // (face_value_pence NOT NULL DEFAULT 0, status inactive): no value set, no
  // expiry date. The till sets the value when it sells the card.
  const unsold = {
    kind: 'money', form: 'card', status: 'inactive', face_value_pence: 0, balance_pence: 0, code,
    voucher_no: 'V00000026', activated_at: null, expires_at: null, rules: { validity_months: 12 },
  }
  const blank = contextFor(unsold, money, site)
  assert.equal(blank.value, '', 'never £0 on a card not sold yet')
  assert.equal(blank.expiry, '')
  const l = card(face([{ id: 'e', type: 'expiry', x: 0, y: 0, w: 12, h: 3, opts: {} }, { id: 'v', type: 'value', x: 0, y: 3, w: 12, h: 6, opts: {} }]))
  const html = renderFaceHtml(l, blank)
  assert.ok(html.includes('Valid for 12 months from purchase'))
  assert.ok(!html.includes('vl-t-value'), 'a block with nothing to show is left out')
  assert.ok(!renderFaceHtml(defaultVoucherLayout('money'), blank).includes('£0'), 'the standard card prints no £0')
  assert.ok(renderFaceHtml(l, ctx).includes('Valid until 1 Jul 2027'))
  // A batch with a fixed value prints it on cards not sold yet (V4 passes the batch's value).
  assert.equal(contextFor(unsold, money, site, { value_pence: 2500 }).value, '£25')
  // Sold, the card shows its value; a value given for the batch never replaces it.
  const sold = { ...unsold, status: 'active', face_value_pence: 4000, balance_pence: 4000, activated_at: '2026-11-30T12:00:00Z' }
  assert.equal(contextFor(sold, money, site).value, '£40')
  assert.equal(contextFor(sold, money, site, { value_pence: 2500 }).value, '£40')
})

test('a sample: the real brand, the design\'s amount, a code that is never a voucher, marked Sample', () => {
  const s = sampleContext(money, site, { at: AT })
  assert.equal(s.sample, true)
  assert.equal(s.value, '£25', 'the first amount')
  assert.equal(sampleContext(money, site, { amount: 7500, at: AT }).value, '£75', 'the amount picked')
  assert.equal(sampleContext({ kind: 'money', product: { amounts: [], open: { min: 1000, max: 20000 } } }, site, { at: AT }).value, '£10', 'the lowest typed amount')
  assert.equal(s.brand.name, 'Zqx Kitchen')
  assert.equal(s.brand.logo_url, site.logo_url)
  assert.equal(normaliseCode(SAMPLE_CODE), null, 'the sample code is never a voucher code')
  assert.equal(parseVoucherCode(s.qr), null, 'nor is its QR')
  assert.equal(s.expiry, '30 Nov 2027', '12 months on')
  assert.equal(sampleContext(item, site, { at: AT }).expiry, '30 May 2027', 'the design\'s own validity')
  assert.equal(sampleContext(item, site, { at: AT }).item, 'Afternoon tea for two')
  assert.equal(s.valid_at, 'all our venues')
  assert.equal(sampleContext({ ...money, product: { ...money.product, venue_ids: [V2] } }, site, { at: AT }).valid_at, 'Ware')
  const html = renderFaceHtml(defaultVoucherLayout('money'), s)
  assert.ok(html.includes('>Sample<'))
  assert.ok(html.includes('£25'))
  assert.ok(html.includes('0000-0000-0000-0000'))
})

test('where things are drawn: blocks at their grid box in mm, bleed round the trim, a back only when there is one', () => {
  const l = card(face([{ id: 'v', type: 'value', x: 2, y: 4, w: 6, h: 5, opts: { size_pt: 30, align: 'center', font: 'Lora', color: '#123456' } }], { color: '#fafafa' }))
  const g = cardGeometry(l)
  const box = blockBox(l.front.blocks[0], g)
  const s = blockStyle(l.front.blocks[0], l)
  assert.equal(s.left, mm(box.left))
  assert.equal(s.top, mm(box.top))
  assert.equal(s.width, mm(box.width))
  assert.equal(s.height, mm(box.height))
  assert.equal(s['font-size'], '30pt')
  assert.equal(s['text-align'], 'center')
  assert.equal(s.color, '#123456')
  assert.match(s['font-family'], /Lora/)
  assert.equal(blockStyle({ type: 'value', x: 0, y: 0, w: 1, h: 1, opts: {} }, l).color, 'var(--vl-accent)', 'the value in the accent colour')
  assert.equal(blockStyle({ type: 'terms', x: 0, y: 0, w: 1, h: 1, opts: {} }, l).color, 'var(--vl-ink)')
  assert.equal(blockClass({ type: 'terms' }), 'vl-block vl-t-terms vl-top')
  assert.equal(faceStyle(l).width, mm(85.6))
  assert.equal(faceStyle(l, 'front', { bleed: true }).width, mm(91.6))
  assert.equal(faceStyle(l)['background-color'], '#fafafa')
  assert.equal(contentStyle(l).left, mm(4))
  assert.equal(contentStyle(l, { bleed: true }).left, mm(7), 'the content moves with the trim, never the grid')
  const html = renderFaceHtml(l, sampleContext(money, site, { at: AT }), 'front', { bleed: true })
  assert.ok(html.startsWith('<div class="vl-face" data-face="front" data-w="91.6" data-h="60"'))
  assert.equal(renderFaceHtml(l, {}, 'back'), '', 'no back')
  const scaled = renderFaceHtml(l, {}, 'front', { scale: 0.5 })
  assert.ok(scaled.startsWith('<div class="vl-scaled" style="width:42.8mm;height:27mm">'))
  assert.ok(scaled.includes('transform:scale(0.5)'))
})

test('a new page setup keeps every block where it was in mm, and inside a smaller card', () => {
  const l = card(face([{ id: 'a', type: 'text', x: 6, y: 10, w: 6, h: 4, opts: { text: 'x' } }]))
  const finer = regridLayout(l, { cols: 24, row_mm: 2.5 })
  const b = finer.front.blocks[0]
  assert.deepEqual([b.x, b.w], [12, 12], 'twice the columns')
  assert.deepEqual([b.y, b.h], [8, 3], '20 mm down, 8 mm tall, in 2.5 mm rows')
  assert.equal(finer.cols, 24)
  const turned = regridLayout(l, { orientation: 'portrait' })
  const t = turned.front.blocks[0]
  assert.ok(fitsGrid(t, cardGeometry(turned)), 'moved back inside the narrower card')
  assert.deepEqual(layoutProblems(turned), [])
  assert.equal(regridLayout(l, { size: 'A4' }).size, 'A4')
})

test('the fonts and pictures a card uses', () => {
  const l = card(face([
    { id: 't', type: 'text', x: 0, y: 0, w: 4, h: 3, opts: { font: 'Caveat', text: 'x' } },
    { id: 'i', type: 'image', x: 4, y: 0, w: 4, h: 3, opts: { picture: { media_id: PIC, url: '/a.png' } } },
  ], { picture: { media_id: PIC, url: '/bg.png' } }), { font_heading: 'Lora' })
  assert.deepEqual(layoutFonts(l).sort(), ['Caveat', 'Inter', 'Lora'])
  assert.match(layoutFontsUrl(l), /^https:\/\/fonts\.googleapis\.com\/css2\?.*family=Caveat/)
  assert.deepEqual(layoutPictures(l), [
    { face: 'front', block_id: null, picture: { media_id: PIC, url: '/bg.png' } },
    { face: 'front', block_id: 'i', picture: { media_id: PIC, url: '/a.png' } },
  ])
  const moved = mapPictures(l, p => ({ ...p, url: '/library.png' }))
  assert.deepEqual(layoutPictures(moved).map(p => p.picture.url), ['/library.png', '/library.png'])
  assert.equal(l.front.blocks[1].opts.picture.url, '/a.png', 'the layout given is not changed')
})

test('the card\'s styles stand without Tailwind and print their colours', () => {
  assert.match(VOUCHER_LAYOUT_CSS, /-webkit-print-color-adjust: exact; print-color-adjust: exact/)
  assert.match(VOUCHER_LAYOUT_CSS, /\.vl-face \.vl-img \{[^}]*max-width: none/)
  assert.match(VOUCHER_LAYOUT_CSS, /\.vl-face \*, \.vl-face \*::before, \.vl-face \*::after \{ box-sizing: border-box; margin: 0; padding: 0/)
})

test('a group\'s own font (brand fonts) is a card font: kept, drawn, never asked of Google', () => {
  const l = normaliseVoucherLayout({ font_body: 'Acme Sans', front: { blocks: [] } })
  assert.equal(l.font_body, 'Acme Sans')
  assert.ok(isCardFontName('Acme Sans'))
  assert.equal(isCardFont('Acme Sans'), false, 'only Google\'s are fetched from Google')
})

test('a font is one of the card\'s own fonts, never a name every object has (constructor, toString, __proto__)', () => {
  const inherited = ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__', 'isPrototypeOf']
  for (const name of inherited) {
    for (const [what, l] of [
      ['the text font', card(face(), { font_body: name })],
      ['the heading font', card(face(), { font_heading: name })],
      ['a block\'s font', card(face([{ id: 'b', type: 'text', x: 0, y: 0, w: 4, h: 3, opts: { text: 'x', font: name } }]))],
    ]) {
      const p = layoutProblems(l)
      assert.ok(p.some(x => /unknown font/i.test(x)), name + ', ' + what + ': ' + JSON.stringify(p))
      const n = normaliseVoucherLayout(l)
      assert.equal(n.font_body, 'Inter', name + ': back to the standard text font')
      assert.equal(n.font_heading, 'Fraunces', name + ': back to the standard heading font')
      assert.equal(n.front.blocks[0]?.opts.font, undefined, name + ': a block font dropped')
      assert.deepEqual(layoutFonts(n).sort(), ['Fraunces', 'Inter'])
      assert.ok(!/function|object Object|native code/.test(layoutFontsUrl(l)), name + ': the fonts stylesheet asks only for real fonts')
      const s = blockStyle({ type: 'text', x: 0, y: 0, w: 1, h: 1, opts: { font: name } }, l)
      assert.equal(s['font-family'], 'var(--vl-body)', name + ': drawn in the card\'s text font')
    }
  }
})

test('a contain background fits inside the trimmed card with or without the bleed; cover fills the sheet the same way in both', () => {
  const pic = fit => card(face([], { picture: { media_id: PIC, url: '/uploads/bg.png' }, fit }))
  const imgStyle = html => {
    const m = html.match(/<img class="vl-bg"[^>]*style="([^"]*)"/)
    assert.ok(m, 'a background picture is drawn')
    return Object.fromEntries(m[1].split(';').filter(Boolean).map(kv => kv.split(':').map(s => s.trim())))
  }
  const ctx = sampleContext(money, site, { at: AT })
  // Fit inside: the picture's box is the trim, which sits 3 mm in on the bleed sheet.
  const containBleed = imgStyle(renderFaceHtml(pic('contain'), ctx, 'front', { bleed: true }))
  const containTrim = imgStyle(renderFaceHtml(pic('contain'), ctx, 'front'))
  assert.deepEqual([containBleed.left, containBleed.top, containBleed.width, containBleed.height], [mm(3), mm(3), mm(85.6), mm(54)])
  assert.deepEqual([containTrim.left, containTrim.top, containTrim.width, containTrim.height], [mm(0), mm(0), mm(85.6), mm(54)])
  assert.equal(containBleed['object-fit'], 'contain')
  // Fill: the picture covers the sheet with its bleed; without the bleed the
  // same box sits 3 mm out, so the trimmed card shows the same crop either way.
  const coverBleed = imgStyle(renderFaceHtml(pic('cover'), ctx, 'front', { bleed: true }))
  const coverTrim = imgStyle(renderFaceHtml(pic('cover'), ctx, 'front'))
  assert.deepEqual([coverBleed.left, coverBleed.top, coverBleed.width, coverBleed.height], [mm(0), mm(0), mm(91.6), mm(60)])
  assert.deepEqual([coverTrim.left, coverTrim.top, coverTrim.width, coverTrim.height], [mm(-3), mm(-3), mm(91.6), mm(60)])
  // No bleed on the card: both are the trim.
  const flat = card(face([], { picture: { media_id: PIC, url: '/uploads/bg.png' }, fit: 'cover' }), { bleed_mm: 0 })
  const f = imgStyle(renderFaceHtml(flat, ctx, 'front', { bleed: true }))
  assert.deepEqual([f.left, f.top, f.width, f.height], [mm(0), mm(0), mm(85.6), mm(54)])
})

test('the standard back fits the card\'s own page and grid', () => {
  const setups = [
    {}, { row_mm: 2.5 }, { row_mm: 5 }, { row_mm: 10 }, { cols: 6 }, { cols: 24 }, { cols: 6, row_mm: 10 },
    { orientation: 'portrait' }, { size: 'A6', orientation: 'portrait' }, { size: 'DL', orientation: 'landscape', row_mm: 5 },
    { size: 'A4', orientation: 'portrait' }, { margin_mm: 12 }, { margin_mm: 20, row_mm: 10 },
  ]
  for (const next of setups) {
    for (const kind of ['money', 'item']) {
      const l = regridLayout(defaultVoucherLayout(kind), next)
      const back = standardBack(l, kind)
      assert.deepEqual(back.blocks.map(b => b.type), ['terms', 'valid_at', 'number'], JSON.stringify(next))
      const withBack = { ...l, back }
      const g = cardGeometry(withBack)
      for (const b of back.blocks) assert.ok(fitsGrid(b, g), JSON.stringify(next) + ': ' + b.type + ' on the card ' + JSON.stringify(b))
      assert.deepEqual(layoutProblems(withBack), [], JSON.stringify(next))
    }
  }
  // On the standard card it is the standard back.
  assert.deepEqual(standardBack(defaultVoucherLayout('money'), 'money'), defaultVoucherLayout('money').back)
})

test('a kind change: the standard card becomes the other kind\'s, a designed card\'s Value and What it buys swap', () => {
  assert.deepEqual(layoutForKind(defaultVoucherLayout('money'), 'money', 'item'), defaultVoucherLayout('item'))
  assert.deepEqual(layoutForKind(defaultVoucherLayout('item'), 'item', 'money'), defaultVoucherLayout('money'))
  assert.deepEqual(layoutForKind({}, 'money', 'item'), defaultVoucherLayout('item'), 'a card never designed')
  // A designed card keeps its place and look; the headline block follows the kind.
  const designed = card(face([
    { id: 'v', type: 'value', x: 2, y: 4, w: 6, h: 5, opts: { size_pt: 30, color: '#123456', align: 'center' } },
    { id: 't', type: 'text', x: 0, y: 12, w: 12, h: 3, opts: { text: 'Enjoy' } },
  ]), { back: face([{ id: 'bv', type: 'value', x: 0, y: 0, w: 6, h: 4, opts: {} }]) })
  const asItem = layoutForKind(designed, 'money', 'item')
  assert.deepEqual(asItem.front.blocks.map(b => [b.id, b.type, b.x, b.y, b.w, b.h]), [['v', 'item', 2, 4, 6, 5], ['t', 'text', 0, 12, 12, 3]])
  assert.deepEqual(asItem.front.blocks[0].opts, { size_pt: 30, color: '#123456', align: 'center' })
  assert.equal(asItem.back.blocks[0].type, 'item')
  assert.deepEqual(layoutProblems(asItem), [])
  // And back again, as it was.
  assert.deepEqual(layoutForKind(asItem, 'item', 'money'), normaliseVoucherLayout(designed))
  // A card that already shows what it buys keeps its value block (the price, put there on purpose).
  const both = card(face([
    { id: 'v', type: 'value', x: 0, y: 0, w: 6, h: 4, opts: {} },
    { id: 'i', type: 'item', x: 0, y: 5, w: 6, h: 4, opts: {} },
  ]))
  assert.deepEqual(layoutForKind(both, 'money', 'item').front.blocks.map(b => b.type), ['value', 'item'])
  assert.deepEqual(layoutForKind(designed, 'money', 'money'), normaliseVoucherLayout(designed), 'the same kind: unchanged')
  // The sample of the swapped card says what it buys, not a price.
  const html = renderFaceHtml(layoutForKind(defaultVoucherLayout('money'), 'money', 'item'), sampleContext(item, site, { at: AT }))
  assert.ok(html.includes('Afternoon tea for two'))
  assert.ok(!html.includes('£45'))
})

test('the scratch-off panel keeps only its words and text size: its look is fixed', () => {
  const l = normaliseVoucherLayout(card(face([
    { id: 'p', type: 'panel', x: 0, y: 0, w: 6, h: 4, opts: { text: 'Scratch', size_pt: 8, color: '#ff0000', font: 'Caveat', weight: 'normal', align: 'left' } },
  ])))
  assert.deepEqual(l.front.blocks[0].opts, { size_pt: 8, text: 'Scratch' })
  const s = blockStyle(l.front.blocks[0], l)
  assert.equal(s['font-size'], '8pt')
  for (const k of ['font-family', 'font-weight', 'color', 'text-align']) assert.equal(s[k], undefined, k + ' is the panel\'s own')
  assert.deepEqual(layoutFonts(card(face([{ id: 'p', type: 'panel', x: 0, y: 0, w: 6, h: 4, opts: { font: 'Caveat' } }]))).sort(), ['Fraunces', 'Inter'])
})

test('a design with no amounts: £50 stands in on the sample, and says so (wave 2 merge fixes)', async () => {
  const { SAMPLE_PENCE } = await import('../voucherLayout.js')
  assert.equal(SAMPLE_PENCE, 5000, 'the stand-in is named, so the editor and the designer can say it')
  const none = sampleContext({ kind: 'money', product: { amounts: [], open: null } }, site, { at: AT })
  assert.equal(none.sample, true, 'still marked Sample')
  assert.equal(none.value, '£50')
  assert.equal(none.amount_from, 'stand_in', 'what the £50 is: a stand-in, not the design\'s amount')
  assert.equal(sampleContext(money, site, { at: AT }).amount_from, 'first')
  assert.equal(sampleContext({ kind: 'money', product: { amounts: [], open: { min: 1000, max: 20000 } } }, site, { at: AT }).amount_from, 'lowest')
  assert.equal(sampleContext(money, site, { amount: 7500, at: AT }).amount_from, 'picked')
  assert.equal(sampleContext(item, site, { at: AT }).amount_from, 'first', 'an item voucher\'s price')
  const noPrice = sampleContext({ kind: 'item', name: 'Tea', product: { amounts: [], item: { label: 'Tea' } } }, site, { at: AT })
  assert.equal(noPrice.amount_from, 'stand_in')
  assert.equal(noPrice.value, '£50')
  // A real voucher's words have nothing standing in.
  assert.equal(contextFor({ status: 'active', face_value_pence: 2500, kind: 'money' }, money, site).amount_from, undefined)
})

test('whether a card shows the value: a value block or {value} in a text, either face (wave 2 merge fixes)', async () => {
  const { showsValue } = await import('../voucherLayout.js')
  assert.equal(showsValue(normaliseVoucherLayout({}, 'money')), true, 'the standard money card has a value block')
  assert.equal(showsValue(normaliseVoucherLayout({}, 'item')), false, 'the standard item card shows what it buys, not a price')
  assert.equal(showsValue(card(face([{ id: 't', type: 'text', x: 0, y: 0, w: 6, h: 4, opts: { text: 'Worth {value}' } }]))), true)
  assert.equal(showsValue(card(face([{ id: 't', type: 'text', x: 0, y: 0, w: 6, h: 4, opts: { text: 'For {recipient}' } }]))), false)
  assert.equal(showsValue(card(face([]), { back: face([{ id: 'v', type: 'value', x: 0, y: 0, w: 6, h: 4, opts: {} }]) })), true, 'on the back')
  assert.equal(showsValue(null), false)
})

// ── Paper for the print files (step V4) ─────────────────────────────────────

const inside = (c, w, h, paper_w, paper_h, margin = 0) =>
  c.left >= margin - 1e-9 && c.top >= margin - 1e-9 && c.left + w <= paper_w - margin + 1e-9 && c.top + h <= paper_h - margin + 1e-9

test('an A4 sheet of 10 cards (2 x 5) fits on the print grid, upright, without bleed, inside the printer\'s margin', () => {
  // The standard card has 3 mm bleed for a print shop: a sheet uses the trim only.
  const l = defaultVoucherLayout('money')
  assert.equal(l.bleed_mm, 3)
  const s = sheetFor(l)
  assert.equal(s.orientation, 'portrait')
  assert.deepEqual([s.paper_w, s.paper_h], pageSizeMm('A4', 'portrait'))
  assert.deepEqual([s.across, s.down, s.cells.length, s.fits], [2, 5, 10, true])
  assert.deepEqual([s.card_w, s.card_h], [85.6, 54])
  for (const c of s.cells) assert.ok(inside(c, s.card_w, s.card_h, s.paper_w, s.paper_h, SHEET_MARGIN_MM), JSON.stringify(c))
  // Butted together and centred: one cut parts two cards.
  assert.ok(Math.abs(s.cells[1].left - (s.cells[0].left + 85.6)) < 1e-9)
  assert.ok(Math.abs(s.cells[2].top - (s.cells[0].top + 54)) < 1e-9)
  assert.ok(Math.abs(s.left - (210 - 171.2) / 2) < 1e-9)
  assert.equal(s.top, 13.5)
  // A card on its end goes on A4 on its side, 5 x 2.
  const tall = sheetFor({ ...l, orientation: 'portrait' })
  assert.deepEqual([tall.orientation, tall.across, tall.down, tall.cells.length], ['landscape', 5, 2, 10])
  // A6 cards: 2 a sheet. An A4 card: one, edge to edge.
  assert.equal(sheetFor({ ...l, size: 'A6' }).cells.length, 2)
  const big = sheetFor({ ...l, size: 'A4', orientation: 'portrait' })
  assert.deepEqual([big.orientation, big.cells.length, big.left, big.top], ['portrait', 1, 0, 0])
})

test('printed on both sides, each card\'s back lands behind its front', () => {
  const s = sheetFor(defaultVoucherLayout('money'))
  for (const c of s.cells) {
    const b = backCell(s, c)
    assert.equal(b.row, c.row)
    assert.equal(b.col, s.across - 1 - c.col)
    // Turned over on its side edge, a place at x is at paper_w - x - card_w on the back.
    assert.ok(Math.abs(b.left - (s.paper_w - c.left - s.card_w)) < 1e-9, JSON.stringify({ c, b }))
    assert.equal(b.top, c.top)
  }
})

test('crop marks line up with every cut and stay off the cards and the paper\'s edge', () => {
  const s = sheetFor(defaultVoucherLayout('money'))
  const marks = cropMarks(s)
  // 3 cuts across (top and bottom), 6 down (left and right).
  assert.equal(marks.length, 3 * 2 + 6 * 2)
  const R = s.left + 2 * s.card_w
  const B = s.top + 5 * s.card_h
  for (const m of marks) {
    for (const [x, y] of [[m.x1, m.y1], [m.x2, m.y2]]) {
      assert.ok(x >= 0 && x <= s.paper_w && y >= 0 && y <= s.paper_h, 'on the paper: ' + JSON.stringify(m))
      const onCards = x > s.left + 1e-6 && x < R - 1e-6 && y > s.top + 1e-6 && y < B - 1e-6
      assert.ok(!onCards, 'off the cards: ' + JSON.stringify(m))
    }
    const len = Math.hypot(m.x2 - m.x1, m.y2 - m.y1)
    assert.ok(Math.abs(len - CROP_MARK.length_mm) < 1e-6)
  }
  assert.deepEqual([...new Set(marks.filter(m => m.x1 === m.x2).map(m => m.x1))].sort((a, b) => a - b),
    [s.left, s.left + 85.6, R].map(n => Math.round(n * 1000) / 1000))
  // An A4 card edge to edge has no room for any.
  assert.deepEqual(cropMarks(sheetFor({ ...defaultVoucherLayout('money'), size: 'A4', orientation: 'portrait' })), [])
})

test('one voucher on A4 or A6: turned as the card is, centred, made smaller only when it doesn\'t fit', () => {
  const l = defaultVoucherLayout('money')
  const a4 = voucherPage(l, 'a4')
  assert.deepEqual([a4.orientation, a4.paper_w, a4.paper_h, a4.scale], ['landscape', 297, 210, 1])
  assert.ok(Math.abs(a4.left - (297 - 85.6) / 2) < 1e-9)
  assert.equal(a4.top, (210 - 54) / 2)
  assert.equal(cropMarks(a4).length, 8, 'two marks at each corner')
  const a6 = voucherPage(l, 'a6')
  assert.deepEqual([a6.paper_w, a6.paper_h, a6.scale], [148, 105, 1])
  // An A4 card on A6 is made smaller to fit inside the margin.
  const big = voucherPage({ ...l, size: 'A4', orientation: 'portrait' }, 'a6')
  assert.deepEqual([big.orientation, big.paper_w, big.paper_h], ['portrait', 105, 148])
  assert.ok(big.scale < 1)
  assert.ok(inside(big, big.card_w, big.card_h, 105, 148, SHEET_MARGIN_MM - 1e-6))
  assert.ok(Math.abs(big.card_w - (105 - 2 * SHEET_MARGIN_MM)) < 1e-9, 'as big as fits')
  assert.equal(voucherPage(l, 'letter').paper, 'a4', 'an unknown paper is A4')
})

test('where a card draws each picture, for a print to size it: the largest box, and how often one card draws it', () => {
  const l = defaultVoucherLayout('money')
  assert.deepEqual(pictureBoxes(l), [], 'the standard card draws no picture')
  // The brand's logo is drawn by the standard front's logo block, in its box.
  const logo = l.front.blocks.find(b => b.type === 'logo')
  const lb = blockBox(logo, cardGeometry(l))
  assert.deepEqual(pictureBoxes(l, { logo_url: '/uploads/logo.png' }), [{ url: '/uploads/logo.png', w_mm: lb.width, h_mm: lb.height, draws: 1 }])
  const photo = { media_id: '11111111-1111-4111-8111-111111111111', url: '/uploads/photo.jpg' }
  const withPhoto = {
    ...l,
    front: { ...l.front, background: { color: '#ffffff', picture: photo, fit: 'cover' } },
    back: {
      ...l.back,
      background: { color: '#ffffff', picture: photo, fit: 'contain' },
      blocks: [...l.back.blocks.filter(b => b.y >= 16), { id: 'pic', type: 'image', x: 0, y: 0, w: 3, h: 3, opts: { picture: { media_id: '22222222-2222-4222-8222-222222222222', url: '/uploads/small.png' } } }],
    },
  }
  assert.deepEqual(layoutProblems(withPhoto), [])
  const boxes = pictureBoxes(withPhoto)
  // Cover fills the sheet with its bleed (3 mm a side), contain only the
  // trim: the larger is kept, and the photo is drawn twice a card.
  const at = boxes.find(b => b.url === photo.url)
  assert.ok(Math.abs(at.w_mm - (85.6 + 6)) < 1e-9 && Math.abs(at.h_mm - (54 + 6)) < 1e-9, JSON.stringify(at))
  assert.equal(at.draws, 2)
  const small = boxes.find(b => b.url === '/uploads/small.png')
  const sb = blockBox({ x: 0, y: 0, w: 3, h: 3 }, cardGeometry(withPhoto))
  assert.deepEqual([small.w_mm, small.h_mm, small.draws], [sb.width, sb.height, 1])
  // Without the bleed, a cover background fills the trim.
  const flat = pictureBoxes({ ...withPhoto, bleed_mm: 0 }).find(b => b.url === photo.url)
  assert.ok(Math.abs(flat.w_mm - 85.6) < 1e-9 && flat.h_mm === 54, JSON.stringify(flat))
})

test('the shop\'s live face: what the buyer typed, as the voucher will show it, and never a real code (W2)', () => {
  const l = card(face([
    { id: 'v', type: 'value', x: 0, y: 0, w: 6, h: 4, opts: {} },
    { id: 'r', type: 'recipient', x: 0, y: 5, w: 6, h: 2, opts: {} },
    { id: 'f', type: 'from', x: 0, y: 7, w: 6, h: 2, opts: {} },
    { id: 'm', type: 'message', x: 0, y: 9, w: 12, h: 3, opts: {} },
    { id: 'e', type: 'expiry', x: 0, y: 12, w: 12, h: 2, opts: {} },
    { id: 'c', type: 'code', x: 0, y: 14, w: 8, h: 2, opts: {} },
    { id: 'q', type: 'qr', x: 8, y: 12, w: 4, h: 8, opts: {} },
    { id: 'p', type: 'panel', x: 0, y: 16, w: 8, h: 4, opts: {} },
  ]))
  // A gift: the amount picked, their names and message as typed.
  const gift = shopContext(money, site, { amount: 3500, for_me: false, recipient: '  Sam Lee ', from: 'Alex', buyer: 'Alex Kay', message: 'Happy <birthday>', at: AT })
  assert.equal(gift.sample, true, 'marked Sample: nothing is sold yet')
  assert.equal(gift.value, '£35')
  assert.equal(gift.recipient, 'Sam Lee')
  assert.equal(gift.from, 'Alex')
  assert.equal(gift.message, 'Happy <birthday>')
  const html = renderFaceHtml(l, gift, 'front', { shop: true })
  assert.ok(html.includes('£35') && html.includes('Sam Lee') && html.includes('Happy &lt;birthday&gt;'))
  assert.ok(html.includes('vl-sample'), 'the Sample mark')
  assert.ok(!html.includes('vl-panel'), 'no scratch-off box: a website voucher is digital')
  // The code and QR are the sample's, which no till or look-up takes.
  assert.equal(gift.code, formatCode(SAMPLE_CODE))
  assert.equal(normaliseCode(gift.code), null)
  assert.equal(parseVoucherCode(gift.qr), null)
  // From the buyer when no other name is given, as the sale stores it; stand-ins before anything is typed, never a gap.
  assert.equal(shopContext(money, site, { recipient: 'Sam', buyer: 'Alex Kay', at: AT }).from, 'Alex Kay')
  const blank = shopContext(money, site, { at: AT })
  assert.equal(blank.recipient, SHOP_STAND_INS.recipient)
  assert.equal(blank.from, SHOP_STAND_INS.from)
  assert.equal(blank.message, '')
  assert.equal(fillPlaceholders('For {recipient}, from {from}', blank), 'For their name, from your name')
  assert.equal(shopContext(money, site, { for_me: true, at: AT }).recipient, '', 'for the buyer: no recipient, as on the voucher')
  assert.equal(blank.value, '£25', 'the design\'s first amount until one is picked')
  // For the buyer: no recipient, from their own name (contextFor() falls back to the buyer), no message or send date.
  const mine = shopContext(money, site, { for_me: true, recipient: 'Sam', from: 'Someone', buyer: 'Alex Kay', message: 'x', deliver_on: '2027-01-05', at: AT })
  assert.equal(mine.recipient, '')
  assert.equal(mine.from, 'Alex Kay')
  assert.equal(mine.message, '')
  assert.equal(mine.expiry, dayText(expiryFor({ validity_months: 12 }, AT, null), 'Europe/London'))
  // A gift sent later runs from its send date (D1): 12 months from 5 Jan 2027.
  const later = shopContext(money, site, { recipient: 'Sam', deliver_on: '2027-01-05', hour: 9, at: AT })
  assert.equal(later.expiry, dayText(expiryFor({ validity_months: 12 }, AT, deliverAt('2027-01-05', 9, 'Europe/London')), 'Europe/London'))
  assert.match(later.expiry, /2028/)
  // Names and the message are cut to what a sale stores.
  const long = shopContext(money, site, { recipient: 'x'.repeat(200), message: 'y'.repeat(900), at: AT })
  assert.equal(long.recipient.length, NAME_MAX)
  assert.equal(long.message.length, MESSAGE_MAX)
  // An item voucher shows what it buys, at its own price whatever is asked.
  const tea = shopContext(item, site, { amount: 999, at: AT })
  assert.equal(tea.item, 'Afternoon tea for two')
  assert.equal(tea.value, '£45')
})

test('the shop\'s button words: dark on a light colour, white on a dark one, as the site and the builder both draw them (W2 review fixes)', () => {
  assert.equal(shopInk('#630812'), '#ffffff', 'the default primary')
  assert.equal(shopInk('#f4a7b9'), '#111111', 'the theme\'s pale pink accent')
  assert.equal(shopInk('#ffeeaa'), '#111111', 'a pale custom colour')
  assert.equal(shopInk('#FFFFFF'), '#111111', 'any case')
  assert.equal(shopInk('#1f2937'), '#ffffff')
  for (const bad of ['', null, undefined, 'primary', '#fff', 'rgb(255, 255, 255)']) assert.equal(shopInk(bad), '#ffffff', String(bad))
})

// ── Step D1: the value's text size and the QR's background ──────────────────

test('text sizes: the list runs to the rule\'s 96 pt, each block\'s standard is the size it is drawn at (D1)', () => {
  assert.equal(TEXT_SIZES_PT[0], SIZE_PT_MIN)
  assert.equal(TEXT_SIZES_PT.at(-1), SIZE_PT_MAX, 'the list stopped at 72 pt while a save took 96')
  assert.deepEqual([...TEXT_SIZES_PT].sort((a, b) => a - b), TEXT_SIZES_PT)
  for (const s of TEXT_SIZES_PT) {
    const b = { id: 'v', type: 'value', x: 0, y: 0, w: 4, h: 4, opts: { size_pt: s } }
    assert.deepEqual(layoutProblems(card(face([b]))), [], 'every listed size saves: ' + s)
  }
  assert.equal(standardSizePt('value'), 24)
  assert.equal(standardSizePt('item'), 14)
  assert.equal(standardSizePt('panel'), 6)
  assert.equal(standardSizePt('qr'), null)
  assert.equal(standardSizePt('image'), null)
  for (const [b, pt] of [
    [{ type: 'value', opts: {} }, 24], [{ type: 'value', opts: { size_pt: 48 } }, 48], [{ type: 'item' }, 14], [{ type: 'text', opts: { size_pt: 96 } }, 96],
  ]) {
    assert.equal(blockSizePt(b), pt)
    // The size the renderer draws is the same one.
    assert.equal(blockStyle({ x: 0, y: 0, w: 4, h: 4, ...b }, card())['font-size'], pt + 'pt')
  }
})

test('the amounts a value must fit: every fixed amount, an open amount\'s highest and one with pence below it, an item\'s price (D1)', () => {
  const words = d => cardAmounts(d).map(a => a.words + ' ' + a.from)
  assert.deepEqual(words(money), ['£50 amount', '£25 amount'])
  assert.deepEqual(words({ kind: 'money', product: { amounts: [2500, 100000], open: { min: 1000, max: 20000 } } }),
    ['£1,000 amount', '£200 open_max', '£199.99 open_pence', '£25 amount'], 'highest first; £199.99 is wider than £200')
  assert.deepEqual(words({ kind: 'money', product: { amounts: [], open: { min: 1000, max: 1000000 } } }), ['£10,000 open_max', '£9,999.99 open_pence'])
  assert.deepEqual(words({ kind: 'money', product: { amounts: [], open: { min: 1000, max: 20050 } } }), ['£200.50 open_max'], 'a maximum with pence is the longest itself')
  assert.deepEqual(words({ kind: 'money', product: { amounts: [5000], open: { min: 4999, max: 5000 } } }), ['£50 amount', '£49.99 open_pence'], 'each amount once')
  assert.deepEqual(words(item), ['£45 price'])
  assert.deepEqual(cardAmounts({ kind: 'money', product: {} }), [{ pence: SAMPLE_PENCE, words: '£50', from: 'stand_in' }], 'no amount yet: the stand-in the sample shows')
  for (const a of cardAmounts({ kind: 'money', product: { amounts: [2500], open: { min: 1000, max: 20000 } } })) assert.ok(CARD_AMOUNT_WORDS[a.from], a.from)
})

test('a QR\'s background: a colour or transparent, kept by the normaliser, refused in words when it is neither (D1)', () => {
  const qr = opts => card(face([{ id: 'q', type: 'qr', x: 8, y: 0, w: 4, h: 13, opts }]))
  for (const background of ['#fef3c7', '#FEF3C7', QR_CLEAR]) {
    assert.deepEqual(layoutProblems(qr({ background })), [], background)
    const kept = normaliseVoucherLayout(qr({ background })).front.blocks[0].opts.background
    assert.equal(kept, background === QR_CLEAR ? QR_CLEAR : '#fef3c7')
  }
  assert.equal(QR_CLEAR, 'transparent', 'the word the office\'s ColourPicker stores')
  // Unset is white, as every card before D1: nothing stored.
  assert.equal('background' in normaliseVoucherLayout(qr({})).front.blocks[0].opts, false)
  for (const bad of ['none', 'white', '#fff', 'rgb(0,0,0)', 12, true, '', 'Transparent']) {
    assert.deepEqual(layoutProblems(qr({ background: bad })),
      ['Front: the QR code block: its background must be a colour code like #ffffff, or transparent'], String(bad))
  }
  // Another block's background is dropped by the normaliser.
  const text = card(face([{ id: 't', type: 'text', x: 0, y: 0, w: 4, h: 4, opts: { text: 'Hi', background: '#000000' } }]))
  assert.equal('background' in normaliseVoucherLayout(text).front.blocks[0].opts, false)
  // What the normaliser keeps always saves.
  for (const background of ['#123456', QR_CLEAR, 'nonsense']) assert.deepEqual(layoutProblems(normaliseVoucherLayout(qr({ background }))), [])
})

test('the QR is drawn on its background, or on nothing so the card shows through, on every renderer (D1)', () => {
  const ctx = sampleContext(money, site, { at: AT })
  const b = opts => ({ id: 'q', type: 'qr', x: 8, y: 0, w: 4, h: 13, opts })
  const rects = html => (html.match(/<rect[^>]*fill="([^"]+)"/g) || []).map(r => r.match(/fill="([^"]+)"/)[1])
  const path = html => html.match(/<path d="[^"]+" fill="([^"]+)"/)[1]
  assert.deepEqual(rects(renderBlockInner(b({}), ctx)), ['#ffffff'], 'unset: white, as before')
  assert.deepEqual(rects(renderBlockInner(b({ background: '#fef3c7', color: '#1f3a5f' }), ctx)), ['#fef3c7'])
  assert.equal(path(renderBlockInner(b({ background: '#fef3c7', color: '#1f3a5f' }), ctx)), '#1f3a5f')
  const clear = renderBlockInner(b({ background: QR_CLEAR, color: '#ffffff' }), ctx)
  assert.deepEqual(rects(clear), [], 'transparent: no square')
  assert.equal(path(clear), '#ffffff')
  assert.match(clear, /^<div class="vl-qr"><svg[^>]+viewBox="0 0 (\d+) \1"/, 'the margin (quiet zone) is still in the code\'s box')
  // A real voucher's card, a print shop's file and the shop's face draw the same block the same way.
  const layout = card(face([b({ background: QR_CLEAR })], { color: '#fde68a' }))
  const real = contextFor({ status: 'active', kind: 'money', code: 'X'.repeat(16), face_value_pence: 5000 }, money, site)
  for (const html of [
    renderFaceHtml(layout, real),
    renderFaceHtml(layout, ctx, 'front', { bleed: true, shop: true, pictures: {} }),
    renderFaceHtml(layout, shopContext(money, site, { at: AT }), 'front', { shop: true }),
  ]) {
    assert.match(html, /class="vl-qr"><svg/)
    assert.equal(rects(html).length, 0)
    assert.match(html, /background-color:#fde68a/, 'the card\'s colour is what shows behind it')
  }
  assert.equal(qrLight({}), '#ffffff')
  assert.equal(qrLight({ background: '#ABCDEF' }), '#abcdef')
  assert.equal(qrLight({ background: QR_CLEAR }), QR_CLEAR)
  assert.equal(qrLight({ background: 'bad' }), '#ffffff')
  assert.equal(qrDark({}), '#000000')
  assert.equal(qrDark({ color: '#AA0000' }), '#aa0000')
})

test('whether a QR scans: its code against what it sits on, a light code on dark, a picture behind it, a block over it (D1)', () => {
  assert.equal(contrastRatio('#000000', '#ffffff'), 21)
  assert.equal(contrastRatio('#ffffff', '#000000'), 21, 'either way round')
  assert.equal(contrastRatio('#777777', '#777777'), 1)
  assert.ok(Math.abs(contrastRatio('#767676', '#ffffff') - 4.54) < 0.01, 'WCAG\'s own example: #767676 on white is 4.54')
  assert.equal(contrastRatio('#fff', '#000000'), null)
  const q = opts => ({ id: 'q', type: 'qr', x: 8, y: 0, w: 4, h: 13, opts })
  const on = (b, background = {}, others = []) => qrContrast(b, face([b, ...others], background))
  const codes = r => r.problems.map(p => p.code)

  assert.deepEqual(on(q({})), { dark: '#000000', behind: '#ffffff', ratio: 21, problems: [] }, 'black on its white square')
  assert.deepEqual(codes(on(q({}), { color: '#1f3a5f' })), [], 'its own white square, whatever the card\'s colour')
  // Transparent: the face's colour is what it sits on.
  assert.deepEqual(codes(on(q({ background: QR_CLEAR }), { color: '#fde68a' })), [], 'black on a pale card')
  const dark = on(q({ background: QR_CLEAR }), { color: '#1f3a5f' })
  assert.equal(dark.behind, '#1f3a5f')
  assert.deepEqual(codes(dark), ['low'], 'black on navy')
  assert.match(dark.problems[0].words, /too close in colour \(1\.8 to 1\)/)
  assert.match(dark.problems[0].words, new RegExp(String(QR_MIN_CONTRAST).replace('.', '\\.') + ' to 1 or more'))
  // A light code on a dark card reads badly on many phones, however strong the contrast.
  const inverted = on(q({ background: QR_CLEAR, color: '#ffffff' }), { color: '#1f3a5f' })
  assert.deepEqual(codes(inverted), ['inverted'])
  assert.ok(inverted.ratio > 10)
  assert.match(inverted.problems[0].words, /lighter than what is behind it/)
  assert.deepEqual(codes(on(q({ color: '#ffffff', background: '#000000' }))), ['inverted'], 'a light code on its own dark square')
  assert.deepEqual(codes(on(q({ color: '#eeeeee', background: '#cccccc' }))), ['inverted', 'low'])
  assert.deepEqual(codes(on(q({ color: '#888888' }))), ['low'], 'a grey code on white')
  assert.deepEqual(codes(on(q({ color: '#555555' }))), [], 'a dark grey code on white is enough')
  const invisible = on(q({ color: '#ffffff' }))
  assert.deepEqual(codes(invisible), ['low'], 'white on its white square: invisible (a white code before D1 always was)')
  assert.match(invisible.problems[0].words, /\(1 to 1\)/)
  // A picture can't be judged: the face's, or an image or logo block under a transparent code.
  const pic = { media_id: PIC, url: '/uploads/t/media/x.jpg' }
  const behindPicture = on(q({ background: QR_CLEAR }), { color: '#ffffff', picture: pic })
  assert.deepEqual(codes(behindPicture), ['picture'])
  assert.equal(behindPicture.behind, null)
  assert.equal(behindPicture.ratio, null)
  assert.deepEqual(codes(on(q({}), { picture: pic })), [], 'its own square covers the picture')
  const image = { id: 'i', type: 'image', x: 6, y: 0, w: 6, h: 6, opts: { picture: pic } }
  // Blocks are drawn in their order (renderFaceHtml()): one before the code is under it, one after it over it.
  const under = (b, background = {}, others = []) => qrContrast(b, face([...others, b], background))
  const underPicture = under(q({ background: QR_CLEAR }), {}, [image])
  assert.deepEqual(codes(underPicture), ['picture'], 'an image block before a see-through code is behind it')
  assert.equal(underPicture.behind, null)
  assert.deepEqual(codes(under(q({}), {}, [image])), [], 'its own square covers a picture under it')
  // Another block over the code (never the scratch-off panel, which is meant to sit there).
  const text = { id: 't', type: 'text', x: 9, y: 2, w: 3, h: 2, opts: { text: 'Scan me' } }
  assert.deepEqual(codes(on(q({}), {}, [text])), ['covered'])
  assert.deepEqual(codes(on(q({}), {}, [image])), ['covered'], 'a picture over its square')
  // A picture or logo added after a see-through code (the designer adds and duplicates at the end) is drawn over it:
  // covered, never "behind", whose advice (a background colour) can't uncover it.
  const overCode = on(q({ background: QR_CLEAR }), {}, [image])
  assert.deepEqual(codes(overCode), ['covered'], 'a picture over a see-through code covers it')
  assert.equal(overCode.behind, '#ffffff', 'what is behind it is the card\'s colour')
  const logo = { id: 'l', type: 'logo', x: 8, y: 2, w: 4, h: 6, opts: {} }
  assert.deepEqual(codes(on(q({ background: QR_CLEAR }), {}, [logo])), ['covered'], 'a logo added after the code')
  assert.deepEqual(codes(under(q({ background: QR_CLEAR }), {}, [logo])), ['picture'], 'the same logo before it')
  assert.deepEqual(codes(qrContrast(q({ background: QR_CLEAR }), face([image, q({ background: QR_CLEAR }), logo]))), ['picture', 'covered'],
    'a picture under it and a logo over it')
  // Words under a code: hidden by its own square, showing through a see-through one.
  assert.deepEqual(codes(under(q({}), {}, [text])), [], 'its square hides words under it')
  assert.deepEqual(codes(under(q({ background: QR_CLEAR }), {}, [text])), ['covered'], 'words under a see-through code show through it')
  assert.deepEqual(codes(on(q({}), {}, [{ id: 'p', type: 'panel', x: 8, y: 0, w: 4, h: 13, opts: {} }])), [])
  assert.deepEqual(codes(on(q({}), {}, [{ ...text, x: 0 }])), [], 'beside it, not over it')
  // The standard card's QR scans.
  for (const kind of ['money', 'item']) {
    const l = defaultVoucherLayout(kind)
    const b = l.front.blocks.find(x => x.type === 'qr')
    assert.deepEqual(qrContrast(b, l.front).problems, [], kind)
  }
})

// A stand-in for the designer's measure (the browser's copy of the block): each character is 0.55 of
// its size wide, a line 1.25 times its size high, words wrap at spaces (and anywhere in a word too long
// for a line) unless asked for one line, the inner box keeps 0.6 mm either side. Like the browser, it
// answers a width rounded up to the next whole pixel even when the words fit across, and allows a pixel;
// like the designer's measure, one line any wider than the box runs across, as the card would split it.
const PT_MM = 25.4 / 72
const PX = 25.4 / 96
function standInMeasure(g, calls = []) {
  return (html, { pt, w, h, one_line }) => {
    calls.push({ html, pt, w, h, one_line })
    const words = html.replace(/<[^>]+>/g, '')
    const box = blockBox({ x: 0, y: 0, w, h }, g)
    const room = box.width - 1.2
    const cw = 0.55 * pt * PT_MM
    let lines = 1
    let widest = words.length * cw
    if (!one_line) {
      const perLine = Math.max(1, Math.floor(room / cw))
      let cur = 0
      for (const word of words.split(' ')) {
        let n = word.length
        if (cur && cur + 1 + n <= perLine) { cur += 1 + n; continue }
        if (cur) { lines++; cur = 0 }
        while (n > perLine) { lines++; n -= perLine }
        cur = n
      }
      widest = Math.min(room, (lines > 1 ? perLine : cur) * cw)
    }
    const width = Math.max(Math.ceil(box.width / PX) * PX, widest + 1.2)
    const height = Math.max(box.height, lines * 1.25 * pt * PT_MM)
    const splits = one_line && widest > room
    return { across: width > box.width + PX || splits, down: height > box.height + PX, width, height }
  }
}
// The answers worked out the long way, from the measure alone: every listed size below the block's, and
// every block size from its own to the card's, the smallest that holds every text, for blockFit() to match.
// Each block is placed where the designer puts it (clampToGrid(): back onto the card if it would run off),
// and the best is one that covers none of `others` (the face's other blocks), then the fewest squares, then
// one that keeps the block's place, then the narrower; null when none holds the words.
const hits = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
function longWay(b, texts, g, measure, others = []) {
  const one_line = b.type === 'value'
  const fits = (pt, w, h) => texts.every(t => { const r = measure(t.html, { pt, w, h, one_line }); return !r.across && !r.down })
  const pt = blockSizePt(b)
  const fit_pt = [...TEXT_SIZES_PT].reverse().find(s => s < pt && fits(s, b.w, b.h)) ?? null
  const keeps = c => b.x + c.w <= g.cols && b.y + c.h <= g.rows
  const all = []
  for (let w = b.w; w <= g.cols; w++) {
    for (let h = b.h; h <= g.rows; h++) {
      if (!fits(pt, w, h)) continue
      const at = clampToGrid({ ...b, w, h }, g)
      all.push({ w, h, covers: b.type !== 'panel' && others.some(o => o.id !== b.id && o.type !== 'panel' && hits(o, at)) })
    }
  }
  // Every block that holds the words, taller ones too, so the rule is checked, not copied.
  all.sort((x, y) => (x.covers - y.covers) || (x.w * x.h - y.w * y.h) || (keeps(y) - keeps(x)) || (x.w - y.w))
  const best = all[0] || null
  return { fit_pt, need: best && { w: best.w, h: best.h }, covers: !!best?.covers }
}

test('what the fit check measures: the sample, and every amount for a value or a text block with {value} (D1 review fixes)', () => {
  const l = defaultVoucherLayout('money')
  const ctx = sampleContext(money, site, { at: AT })
  const amounts = cardAmounts({ kind: 'money', product: { amounts: [2500, 5000], open: { min: 1000, max: 20000 } } })
  const value = l.front.blocks.find(b => b.type === 'value')
  const vt = fitTexts(value, ctx, amounts)
  assert.deepEqual(vt.map(t => [t.words, t.from]), [['£200', 'open_max'], ['£199.99', 'open_pence'], ['£50', 'amount'], ['£25', 'amount']],
    'every amount, highest first; the sample (£25) is one of them, so once')
  assert.equal(vt[3].html, renderBlockInner(value, ctx, { proof: true }), 'as the card draws it')
  const withValue = { id: 't', type: 'text', x: 0, y: 0, w: 8, h: 3, opts: { text: '{value} gift' } }
  assert.deepEqual(fitTexts(withValue, ctx, amounts).map(t => t.words), ['£200', '£199.99', '£50', '£25'])
  assert.match(fitTexts(withValue, ctx, amounts)[0].html, /£200 gift/)
  const plain = { id: 'p', type: 'text', x: 0, y: 0, w: 8, h: 3, opts: { text: 'Gift voucher' } }
  assert.deepEqual(fitTexts(plain, ctx, amounts).map(t => [t.words, t.from]), [[null, null]], 'its own words only')
  for (const type of ['qr', 'logo', 'image', 'line']) assert.deepEqual(fitTexts({ id: type, type, x: 0, y: 0, w: 4, h: 4, opts: {} }, ctx, amounts), [], type)
  assert.deepEqual(fitTexts({ id: 'x', type: 'text', x: 0, y: 0, w: 4, h: 4, opts: {} }, ctx, amounts), [], 'no words yet')
  // The open amount's lowest is the sample of a design with no fixed amount: named by its own words.
  const open = { kind: 'money', product: { amounts: [], open: { min: 1000, max: 20000 } } }
  const ot = fitTexts(value, sampleContext(open, site, { at: AT }), cardAmounts(open))
  assert.deepEqual(ot.map(t => [t.words, t.from]), [['£200', 'open_max'], ['£199.99', 'open_pence'], ['£10', null]])
})

test('the fit check answers from the measure, never an estimate: the largest size that fits and the block that holds it (D1 review fixes)', () => {
  const l = defaultVoucherLayout('money')
  const g = cardGeometry(l)
  const measure = standInMeasure(g)
  const textsOf = (words, own = false) => words.map(x => ({ html: '<span class="vl-txt">' + x + '</span>', words: own ? null : x, from: own ? null : 'amount' }))
  // What it buys, "Coffee" at 28 pt in a block 5 rows (10 mm) high: one line, cut at the bottom. The square-root
  // estimate offered 24 pt, which is still cut; the measure finds 20 pt.
  const coffee = { id: 'i', type: 'item', x: 0, y: 10, w: 8, h: 5, opts: { size_pt: 28 } }
  const ct = textsOf(['Coffee'], true)
  const cf = blockFit(coffee, ct, g, measure)
  assert.equal(cf.ok, false)
  assert.equal(cf.fit_pt, 20)
  assert.equal(cf.fit_pt, longWay(coffee, ct, g, measure).fit_pt)
  assert.ok(!measure(ct[0].html, { pt: 20, w: 8, h: 5 }).down && measure(ct[0].html, { pt: 24, w: 8, h: 5 }).down, '20 fits, 24 is cut')
  assert.deepEqual(cf.need, { w: 8, h: 7 }, 'taller, never wider: the words fit across')
  assert.equal(cf.words, null, 'its own words, not an amount')

  // The standard value at 28 pt runs over only at the bottom. The browser rounds the width up to the next
  // pixel, which the estimate took for an extra column: the block it made then covered the QR.
  const value = l.front.blocks.find(b => b.type === 'value')
  const v28 = { ...value, opts: { size_pt: 28 } }
  const vt = textsOf(['£50', '£25'])
  const calls = []
  const f28 = blockFit(v28, vt, g, standInMeasure(g, calls))
  assert.ok(calls.length > 0 && calls.every(c => c.one_line), 'a value is always measured on one line')
  assert.deepEqual(f28.need, { w: 8, h: 7 }, 'its 8 columns kept: 28 pt on one line is 12.3 mm high, 7 rows')
  assert.deepEqual(f28.need, longWay(v28, vt, g, measure).need)
  assert.equal(f28.can, true)
  assert.equal(f28.fit_pt, 24)
  const qr = l.front.blocks.find(b => b.type === 'qr')
  assert.ok(value.x + f28.need.w <= qr.x, 'the block it makes stays clear of the QR')

  // At 96 pt the value needs one line's height (22 rows), never a wrapped copy's two lines (43), so the card
  // has room and Make the block fit is offered.
  const v96 = { ...value, opts: { size_pt: 96 } }
  const f96 = blockFit(v96, vt, g, measure)
  assert.deepEqual(f96.need, longWay(v96, vt, g, measure).need)
  assert.deepEqual(f96.need, { w: 9, h: 22 }, 'a column wider, as £50 at 96 pt runs off the side, and one line high')
  assert.equal(f96.can, true)
  assert.equal(f96.words, '£50')
  const wrapped = (html, o) => measure(html, { ...o, one_line: false })
  assert.ok(wrapped(vt[0].html, { pt: 96, w: 8, h: 22 }).down, 'measured wrapped in its own 8 columns, £50 would read as two lines')
  // £100 at 48 pt in a 4-column block: 6 columns, one line (11 rows), not two (22).
  const v48 = { ...value, w: 4, opts: { size_pt: 48 } }
  const f48 = blockFit(v48, textsOf(['£100']), g, measure)
  assert.deepEqual(f48.need, { w: 6, h: 11 })
  assert.deepEqual(f48.need, longWay(v48, textsOf(['£100']), g, measure).need)
  // £100 at 73.5 pt is 58.25 mm on one line: inside a pixel of 9 columns (58.2 mm), which the red line's
  // test lets by, but the card would split it. A column more.
  const v73 = { ...value, w: 9, opts: { size_pt: 73.5 } }
  const r73 = measure(textsOf(['£100'])[0].html, { pt: 73.5, w: 9, h: 16, one_line: true })
  assert.ok(r73.width <= blockBox(v73, g).width + PX && r73.across, 'within the pixel, and still across')
  assert.equal(blockFit(v73, textsOf(['£100']), g, measure).need.w, 10)

  // A number at 14 pt in 6 x 2 squares: the largest that fits, never smaller than it must be.
  const number = { id: 'n', type: 'number', x: 0, y: 0, w: 6, h: 2, opts: { size_pt: 14 } }
  const nt = textsOf(['No. V00000000'], true)
  assert.equal(blockFit(number, nt, g, measure).fit_pt, 9)
  // Words that wrap: a text block with {value} at 24 pt, 3 rows high.
  const tb = { id: 't', type: 'text', x: 0, y: 7, w: 8, h: 3, opts: { text: '{value} gift', size_pt: 24 } }
  const tt = textsOf(['£50 gift', '£25 gift'])
  const tf = blockFit(tb, tt, g, measure)
  const tw = longWay(tb, tt, g, measure)
  assert.deepEqual({ fit_pt: tf.fit_pt, need: tf.need }, { fit_pt: tw.fit_pt, need: tw.need })
  assert.equal(tf.fit_pt, 14)
  assert.equal(tf.need.w, 8, 'wrapped words grow the block down, not across')
  // Every case, the long way round.
  for (const [b, texts] of [[coffee, ct], [v28, vt], [v96, vt], [v48, textsOf(['£100'])], [number, nt], [tb, tt],
    [{ ...number, opts: { size_pt: 12 } }, nt], [{ ...number, w: 5, opts: { size_pt: 14 } }, nt],
    [{ ...value, opts: { size_pt: 60 } }, textsOf(['£1,000', '£9,999.99', '£25'])]]) {
    const f = blockFit(b, texts, g, measure)
    const want = longWay(b, texts, g, measure)
    assert.equal(f.fit_pt, want.fit_pt, b.type + ' ' + blockSizePt(b) + ' pt')
    assert.deepEqual(f.need, want.need, b.type + ' ' + blockSizePt(b) + ' pt')
    assert.equal(f.can, !!want.need, b.type + ' ' + blockSizePt(b) + ' pt')
  }
  assert.equal(blockFit({ ...value, opts: { size_pt: 60 } }, textsOf(['£25', '£9,999.99', '£1,000']), g, measure).words, '£9,999.99',
    'the amount that runs furthest over is named')

  // What fits is ok, with nothing more; a block being dragged is told only whether it fits.
  assert.deepEqual(blockFit(value, vt, g, measure), { ok: true })
  assert.deepEqual(blockFit(v96, vt, g, measure, { search: false }), { ok: false, words: '£50', from: 'amount', one_line: true, across: true })
  // Nothing fits at any listed size: no offer.
  const tiny = { id: 't', type: 'text', x: 0, y: 0, w: 1, h: 1, opts: { text: 'x', size_pt: 96 } }
  assert.equal(blockFit(tiny, textsOf(['A long sentence that never fits one square'], true), g, measure).fit_pt, null)
})

const ownWords = words => [{ html: '<span class="vl-txt">' + words + '</span>', words: null, from: null }]

test('Make the block fit tries wider blocks for words that wrap, and gives the smallest block that holds them (D1 second fixes)', () => {
  const g = cardGeometry(defaultVoucherLayout('item'))
  const measure = standInMeasure(g)
  const pad = ownWords('Zqx Pad Thai for two')
  // What it buys at 28 pt in the standard place (row 10): at its own 8 columns the words take 3 lines, 19 rows
  // (152 squares, moved up the card); at 11 columns they take 2 lines, 13 rows: 143 squares, in its place.
  const at28 = { id: 'item', type: 'item', x: 0, y: 10, w: 8, h: 6, opts: { size_pt: 28 } }
  assert.ok(!measure(pad[0].html, { pt: 28, w: 8, h: 19 }).down && measure(pad[0].html, { pt: 28, w: 8, h: 18 }).down, 'its own 8 columns take 19 rows')
  const f28 = blockFit(at28, pad, g, measure)
  assert.deepEqual(f28.need, { w: 11, h: 13 }, 'wider and shorter: fewer squares')
  assert.deepEqual(f28.need, longWay(at28, pad, g, measure).need)
  assert.equal(f28.can, true)
  assert.equal(f28.across, false, 'the words wrap: they run over at the bottom only')
  // At 5 columns no height on the card holds the words (5 lines): a wider block does, so the card has room.
  const narrow = { ...at28, w: 5 }
  assert.ok(measure(pad[0].html, { pt: 28, w: 5, h: g.rows }).down, 'at 5 columns no height on the card holds it')
  const fn = blockFit(narrow, pad, g, measure)
  assert.equal(fn.can, true, 'the card has room for a wider block')
  assert.ok(fn.need.w > narrow.w && fn.need.h <= g.rows, JSON.stringify(fn.need))
  assert.deepEqual(fn.need, longWay(narrow, pad, g, measure).need)
  // Words no block on the card holds: no room, and no block offered.
  const huge = { ...at28, opts: { size_pt: 96 } }
  assert.equal(longWay(huge, pad, g, measure).need, null)
  const fh = blockFit(huge, pad, g, measure)
  assert.deepEqual([fh.can, fh.need], [false, null])
  // Blocks of equal squares: the one that keeps the block's place. Words that need 48 squares at any width
  // (4 x 12, 6 x 8, 8 x 6, 12 x 4): from row 18 only 12 x 4 stays where it is; with room below, the narrower.
  const area = (html, { w, h }) => ({ across: false, down: h < Math.ceil(48 / w), width: 0, height: Math.ceil(48 / w) * g.rowMm })
  const low = { id: 't', type: 'text', x: 0, y: 18, w: 4, h: 4, opts: { text: 'x' } }
  assert.deepEqual(blockFit(low, ownWords('x'), g, area).need, { w: 12, h: 4 })
  assert.deepEqual(longWay(low, ownWords('x'), g, area).need, { w: 12, h: 4 })
  assert.deepEqual(blockFit({ ...low, y: 0 }, ownWords('x'), g, area).need, { w: 4, h: 12 }, 'with room below, the narrower')
})

test('the fit check says how the words run over: a value only too tall is not said to be off one line (D1 second fixes)', () => {
  const l = defaultVoucherLayout('money')
  const g = cardGeometry(l)
  const measure = standInMeasure(g)
  const value = l.front.blocks.find(b => b.type === 'value')
  const vt = ['£50', '£25'].map(x => ({ html: '<span class="vl-txt">' + x + '</span>', words: x, from: 'amount' }))
  for (const pt of [36, 48, 72]) {
    const f = blockFit({ ...value, opts: { size_pt: pt } }, vt, g, measure)
    assert.deepEqual([f.ok, f.one_line, f.across], [false, true, false], pt + ' pt: one line, cut at the bottom only')
  }
  assert.equal(blockFit({ ...value, opts: { size_pt: 96 } }, vt, g, measure).across, true, '£50 at 96 pt runs off the side')
  // Amounts equally too tall: the one that also runs off the side is named, so the words say so.
  const odd = ['£1,000', '£999.99'].map(x => ({ html: '<span class="vl-txt">' + x + '</span>', words: x, from: 'amount' }))
  const at40 = { ...value, opts: { size_pt: 40 } }
  assert.ok(measure(odd[1].html, { pt: 40, w: 8, h: 6, one_line: true }).across && !measure(odd[0].html, { pt: 40, w: 8, h: 6, one_line: true }).across)
  const f40 = blockFit(at40, odd, g, measure)
  assert.deepEqual([f40.words, f40.across], ['£999.99', true])
  // Words that wrap run over only at the bottom.
  assert.equal(blockFit({ id: 'i', type: 'item', x: 0, y: 10, w: 8, h: 5, opts: { size_pt: 28 } }, ownWords('Coffee'), g, measure).across, false)
})

test('the standard item card holds a two-line item at its standard size, and nothing on a standard card overlaps (D1 second fixes)', () => {
  // The stand-in measure's line height is the card's own.
  assert.match(VOUCHER_LAYOUT_CSS, /line-height: 1\.25;/)
  const design = { name: 'Zqx Pad Thai for two', kind: 'item', product: { amounts: [2400], item: { label: 'Zqx Pad Thai for two', item_ids: [], section_ids: [], qty: 2 } } }
  const l = defaultVoucherLayout('item')
  const g = cardGeometry(l)
  const head = l.front.blocks.find(b => b.type === 'item')
  const texts = fitTexts(head, sampleContext(design, site, { at: AT }), cardAmounts(design))
  assert.match(texts[0].html, /Zqx Pad Thai for two/)
  assert.ok(standInMeasure(g)(texts[0].html, { pt: 14, w: head.w, h: 6 }).down, 'two lines at 14 pt need more than 12 mm')
  assert.deepEqual(blockFit(head, texts, g, standInMeasure(g)), { ok: true })
  assert.ok(blockBox(head, g).height >= 2 * 1.25 * blockSizePt(head) * PT_MM, 'two lines at its standard size')
  // A new What it buys block from the tray holds two lines too.
  assert.ok(newBlockSize('item', l).h * g.rowMm >= 2 * 1.25 * standardSizePt('item') * PT_MM)
  // Nothing on either face of either standard card overlaps another block.
  const hit = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h
  for (const kind of ['money', 'item']) {
    const c = defaultVoucherLayout(kind)
    for (const f of ['front', 'back']) {
      const bs = c[f].blocks
      for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) assert.ok(!hit(bs[i], bs[j]), kind + ' ' + f + ': ' + bs[i].id + ' and ' + bs[j].id)
    }
  }
  // The money card's value block is unchanged (its one line fits).
  assert.deepEqual(['x', 'y', 'w', 'h'].map(k => defaultVoucherLayout('money').front.blocks.find(b => b.type === 'value')[k]), [0, 10, 8, 6])
})

test('Make the block fit covers no other block wherever one that covers nothing holds the words (D1 third fixes)', () => {
  const l = defaultVoucherLayout('item')
  const g = cardGeometry(l)
  const measure = standInMeasure(g)
  const pad = ownWords('Zqx Pad Thai for two')
  // An item card saved before the D1 second fixes: What it buys 8 x 6 at its standard 14 pt, two lines cut.
  const old = { ...l.front.blocks.find(b => b.type === 'item'), h: 6 }
  const face = l.front.blocks.map(b => (b.id === old.id ? old : b))
  const others = face.filter(b => b.id !== old.id)
  const qr = face.find(b => b.type === 'qr')
  // The fewest squares alone is 9 x 6 (54), one line, its last column under the QR; 8 x 7 (56) covers nothing.
  assert.deepEqual(blockFit(old, pad, g, measure).need, { w: 9, h: 6 }, 'with no other blocks, the fewest squares')
  assert.ok(hits(qr, { ...old, w: 9, h: 6 }) && !others.some(o => hits(o, { ...old, w: 8, h: 7 })))
  const f = blockFit(old, pad, g, measure, { others })
  assert.deepEqual(f.need, { w: 8, h: 7 }, 'the block that covers nothing, as the new standard card has it')
  assert.equal(f.covers, false)
  assert.deepEqual(f.need, longWay(old, pad, g, measure, others).need)
  assert.deepEqual(blockFit(old, pad, g, measure, { others: face }).need, { w: 8, h: 7 }, 'the block itself among them is no other block')

  // Only when no block that covers nothing holds the words does it cover others, and says so: at 28 pt
  // every block that holds them covers the QR, the code or the expiry; the fewest squares, as before.
  const at28 = { ...old, opts: { size_pt: 28 } }
  const f28 = blockFit(at28, pad, g, measure, { others })
  const w28 = longWay(at28, pad, g, measure, others)
  assert.deepEqual([f28.need, f28.covers], [w28.need, true])
  assert.deepEqual(f28.need, blockFit(at28, pad, g, measure).need)

  // The standard money card's value made bigger: nothing that covers nothing holds it (the code is below),
  // and it keeps its 8 columns, never under the QR; at 96 pt £50 runs off the side, so wider it must be.
  const m = defaultVoucherLayout('money')
  const value = m.front.blocks.find(b => b.type === 'value')
  const mOthers = m.front.blocks.filter(b => b.id !== value.id)
  const vt = ['£50', '£25'].map(x => ({ html: '<span class="vl-txt">' + x + '</span>', words: x, from: 'amount' }))
  for (const pt of [36, 48, 72, 96]) {
    const b = { ...value, opts: { size_pt: pt } }
    const fv = blockFit(b, vt, g, measure, { others: mOthers })
    const wv = longWay(b, vt, g, measure, mOthers)
    assert.deepEqual([fv.need, fv.covers, fv.can], [wv.need, wv.covers, true], pt + ' pt')
    if (pt < 96) {
      assert.equal(fv.need.w, value.w, pt + ' pt: its own columns')
      assert.ok(!hits(m.front.blocks.find(x => x.type === 'qr'), clampToGrid({ ...b, ...fv.need }, g)), pt + ' pt: never under the QR')
    }
  }

  // A block that covers nothing beats one of fewer squares that covers another, even where a wider block
  // can't be fewer squares: words of 20 squares in a block 2 x 8 at the top left, a block at row 9.
  const area = n => (html, { w, h }) => ({ across: false, down: h < Math.ceil(n / w), width: 0, height: Math.ceil(n / w) * g.rowMm })
  const tall = { id: 't', type: 'text', x: 0, y: 0, w: 2, h: 8, opts: { text: 'x' } }
  const below = [{ id: 'o', type: 'text', x: 0, y: 9, w: 3, h: 1, opts: {} }]
  assert.deepEqual(blockFit(tall, ownWords('x'), g, area(20)).need, { w: 2, h: 10 })
  const ft = blockFit(tall, ownWords('x'), g, area(20), { others: below })
  assert.deepEqual([ft.need, ft.covers], [{ w: 3, h: 8 }, false])
  assert.deepEqual(ft.need, longWay(tall, ownWords('x'), g, area(20), below).need)
  // A block moved back onto the card is judged where it lands: from row 18, 12 x 4 keeps its place but covers
  // the block at row 20; 4 x 12, moved up to row 11, covers nothing.
  const low = { id: 't', type: 'text', x: 0, y: 18, w: 4, h: 4, opts: { text: 'x' } }
  const corner = [{ id: 'o', type: 'line', x: 8, y: 20, w: 4, h: 1, opts: {} }]
  assert.deepEqual(blockFit(low, ownWords('x'), g, area(48)).need, { w: 12, h: 4 })
  const fl = blockFit(low, ownWords('x'), g, area(48), { others: corner })
  assert.deepEqual([fl.need, fl.covers], [{ w: 4, h: 12 }, false])
  assert.deepEqual(fl.need, longWay(low, ownWords('x'), g, area(48), corner).need)
  // A block that already covers another covers it at any size: the fewest squares, and it says so.
  const fo = blockFit(low, ownWords('x'), g, area(48), { others: [{ id: 'o', type: 'line', x: 1, y: 19, w: 1, h: 1, opts: {} }] })
  assert.deepEqual([fo.need, fo.covers], [{ w: 12, h: 4 }, true])
  // Words no block on the card holds: nothing to cover.
  const none = blockFit({ ...at28, opts: { size_pt: 96 } }, pad, g, measure, { others })
  assert.deepEqual([none.can, none.need, none.covers], [false, null, false])
})

test('a scratch-off panel neither counts as covered nor covers anything in Make the block fit (D1 follow-ups)', () => {
  const l = defaultVoucherLayout('money')
  const g = cardGeometry(l)
  const area = n => (html, { w, h }) => ({ across: false, down: h < Math.ceil(n / w), width: 0, height: Math.ceil(n / w) * g.rowMm })
  // Words of 24 squares in a block 4 x 3 at row 0, a panel over the rows under it, and a line further down.
  const words = { id: 't', type: 'text', x: 0, y: 0, w: 4, h: 3, opts: { text: 'x' } }
  const panel = { id: 'p', type: 'panel', x: 0, y: 3, w: 4, h: 3, opts: {} }
  const line = { id: 'l', type: 'line', x: 4, y: 0, w: 1, h: 6, opts: {} }
  // Going down under the panel covers nothing that counts; going across covers the line.
  const f = blockFit(words, ownWords('x'), g, area(24), { others: [panel, line] })
  assert.deepEqual([f.need, f.covers], [{ w: 4, h: 6 }, false])
  assert.deepEqual(f.need, longWay(words, ownWords('x'), g, area(24), [panel, line]).need)
  // A panel that has to grow is meant to cover the code and the QR: nothing it covers counts.
  const p2 = { ...panel, type: 'panel', w: 2, h: 2 }
  const fp = blockFit(p2, ownWords('x'), g, area(12), { others: [words, line] })
  assert.equal(fp.covers, false)
  assert.deepEqual(fp.need, blockFit(p2, ownWords('x'), g, area(12)).need)
})

test('a card still the old standard item card counts as standard on a kind change (D1 third fixes)', () => {
  // The standard item card before the D1 second fixes: What it buys 8 x 6.
  const now = defaultVoucherLayout('item')
  const before = { ...now, front: { ...now.front, blocks: now.front.blocks.map(b => (b.type === 'item' ? { ...b, h: 6 } : b)) } }
  assert.deepEqual(layoutForKind(before, 'item', 'money'), defaultVoucherLayout('money'), 'the standard money card, not a designed one')
  assert.deepEqual(layoutForKind(now, 'item', 'money'), defaultVoucherLayout('money'))
  // One square changed is a designed card: its What it buys becomes a Value block in place.
  const moved = { ...before, front: { ...before.front, blocks: before.front.blocks.map(b => (b.type === 'item' ? { ...b, w: 7 } : b)) } }
  const asMoney = layoutForKind(moved, 'item', 'money')
  assert.deepEqual(asMoney.front.blocks.filter(b => b.type === 'value').map(b => [b.id, b.x, b.y, b.w, b.h]), [['item', 0, 10, 7, 6]])
  // An old standard item card staying an item card is left as it is.
  assert.deepEqual(layoutForKind(before, 'item', 'item'), normaliseVoucherLayout(before, 'item'))
  // One list of standard cards per kind, the current first.
  assert.deepEqual(standardLayouts('item'), [now, before])
  assert.deepEqual(standardLayouts('money'), [defaultVoucherLayout('money')])
  assert.ok(isStandardLayout(before, 'item') && isStandardLayout(now, 'item') && isStandardLayout({}, 'item'))
  assert.ok(!isStandardLayout(moved, 'item') && !isStandardLayout(before, 'money'))
})

// ── D2: a picture's transparency ───────────────────────────────────────────

const pic = (url = '/uploads/t/media/ring.png') => ({ media_id: PIC, url })
const picCard = (opts = {}, background = {}) => card(face([
  { id: 'logo', type: 'logo', x: 0, y: 0, w: 4, h: 6, opts: opts.logo || {} },
  { id: 'ring', type: 'image', x: 8, y: 14, w: 4, h: 9, opts: { picture: pic(), fit: 'contain', ...(opts.ring || {}) } },
], { picture: pic('/uploads/t/media/disc.png'), fit: 'contain', ...background }))

test('a picture\'s transparency: a whole percent kept on a picture, the logo and a face\'s background, nothing stored when solid (D2)', () => {
  assert.equal(OPACITY_MIN, 10)
  assert.equal(OPACITY_MAX, 100)
  assert.deepEqual(PICTURE_TYPES, ['image', 'logo'])
  for (const opacity of [10, 35, 40, 99]) {
    const l = normaliseVoucherLayout(picCard({ ring: { opacity }, logo: { opacity } }, { opacity }))
    assert.equal(l.front.blocks.find(b => b.id === 'ring').opts.opacity, opacity)
    assert.equal(l.front.blocks.find(b => b.id === 'logo').opts.opacity, opacity)
    assert.equal(l.front.background.opacity, opacity)
    assert.deepEqual(layoutProblems(picCard({ ring: { opacity }, logo: { opacity } }, { opacity })), [], String(opacity))
  }
  // Solid (unset or 100) stores nothing: every card saved before D2 keeps its shape.
  for (const opacity of [undefined, null, 100]) {
    const l = normaliseVoucherLayout(picCard({ ring: { opacity } }, { opacity }))
    assert.equal('opacity' in l.front.blocks.find(b => b.id === 'ring').opts, false, String(opacity))
    assert.equal('opacity' in l.front.background, false, String(opacity))
  }
  assert.deepEqual(normaliseVoucherLayout(defaultVoucherLayout('money')), defaultVoucherLayout('money'))
  assert.deepEqual(Object.keys(normaliseVoucherLayout(card()).front.background), ['color', 'picture', 'fit'])
  // The normaliser tidies what it draws (layoutProblems() is what refuses it): clamped, rounded, a block with no picture drops it.
  assert.equal(pictureOpacity(5), 10)
  assert.equal(pictureOpacity(150), null)
  assert.equal(pictureOpacity(40.4), 40)
  assert.equal(pictureOpacity('60'), 60)
  for (const v of [undefined, null, '', 'faint', NaN, true, {}]) assert.equal(pictureOpacity(v), null, String(v))
  const text = card(face([{ id: 't', type: 'text', x: 0, y: 0, w: 4, h: 4, opts: { text: 'Hi', opacity: 50 } }]))
  assert.equal('opacity' in normaliseVoucherLayout(text).front.blocks[0].opts, false)
  // A layout's pictures keep their transparency when the API puts the library's address on them, and on a kind change.
  const faded = normaliseVoucherLayout(picCard({ ring: { opacity: 40 }, logo: { opacity: 70 } }, { opacity: 30 }))
  const mapped = mapPictures(faded, p => ({ ...p, url: '/uploads/t/media/new.png' }))
  assert.equal(mapped.front.blocks.find(b => b.id === 'ring').opts.opacity, 40)
  assert.equal(mapped.front.background.opacity, 30)
  const asItem = layoutForKind(faded, 'money', 'item')
  assert.equal(asItem.front.blocks.find(b => b.id === 'ring').opts.opacity, 40)
  assert.equal(asItem.front.blocks.find(b => b.id === 'logo').opts.opacity, 70)
  assert.equal(asItem.front.background.opacity, 30)
  // A picture taken off (deleted from the library) leaves the block, and its transparency, for the next one.
  const gone = normaliseVoucherLayout(mapPictures(faded, () => null))
  assert.equal(gone.front.blocks.find(b => b.id === 'ring').opts.opacity, 40)
  assert.equal(gone.front.background.picture, null)
})

test('a transparency a save would change is refused in the designer\'s words; what the normaliser keeps always saves (D2)', () => {
  const words = 'its transparency is None to 90% (opacity a whole number from 10 to 100)'
  for (const bad of [5, 0, -10, 101, 150, 50.5, '50', true, 'faint', NaN]) {
    assert.deepEqual(layoutProblems(picCard({ ring: { opacity: bad } })), ['Front: the Picture block: ' + words], String(bad))
    assert.deepEqual(layoutProblems(picCard({ logo: { opacity: bad } })), ['Front: the Logo block: ' + words], String(bad))
    assert.deepEqual(layoutProblems(picCard({}, { opacity: bad })), ['Front: the background picture\'s transparency is None to 90% (opacity a whole number from 10 to 100)'], String(bad))
  }
  // Only a block that draws a picture takes one.
  for (const type of ['text', 'value', 'qr', 'line', 'panel']) {
    const l = card(face([{ id: 'x', type, x: 0, y: 0, w: 4, h: 6, opts: { opacity: 50 } }]))
    assert.deepEqual(layoutProblems(l), ['Front: the ' + BLOCK_LABELS[type] + ' block: only a picture or the logo takes a transparency'], type)
  }
  // On the back too, named for the back.
  assert.deepEqual(layoutProblems(card(face(), { back: face([], { picture: pic(), opacity: 3 }) })),
    ['Back: the background picture\'s transparency is None to 90% (opacity a whole number from 10 to 100)'])
  for (const v of [5, 150, 40.4, '60', 'faint']) {
    assert.deepEqual(layoutProblems(normaliseVoucherLayout(picCard({ ring: { opacity: v }, logo: { opacity: v } }, { opacity: v }))), [], String(v))
  }
})

test('the designer\'s Transparency is the opacity turned round: None is solid and stores nothing, 90% at most (D2)', () => {
  assert.deepEqual(TRANSPARENCY_STEPS, [0, 10, 20, 30, 40, 50, 60, 70, 80, 90])
  assert.equal(opacityFor(0), undefined, 'None: nothing stored')
  assert.equal(opacityFor(undefined), undefined)
  assert.equal(opacityFor(30), 70)
  assert.equal(opacityFor(90), 10)
  assert.equal(opacityFor(95), 10, 'never past 90%: a picture never vanishes')
  assert.equal(transparencyOf(undefined), 0)
  assert.equal(transparencyOf(100), 0)
  assert.equal(transparencyOf(70), 30)
  assert.equal(transparencyOf(65), 35, 'a value saved through the API keeps its own step')
  for (const t of TRANSPARENCY_STEPS) assert.equal(transparencyOf(opacityFor(t)), t)
})

test('a picture is drawn at its transparency by every renderer, and solid as before when it has none (D2)', () => {
  const ctx = sampleContext(money, site, { at: AT })
  const opacityOf = html => (html.match(/opacity:([0-9.]+)/) || [])[1] ?? null
  const ring = opts => ({ id: 'ring', type: 'image', x: 8, y: 14, w: 4, h: 9, opts: { picture: pic(), ...opts } })
  const logo = opts => ({ id: 'logo', type: 'logo', x: 0, y: 0, w: 4, h: 6, opts })
  for (const [opacity, want] of [[undefined, null], [100, null], [90, '0.9'], [40, '0.4'], [10, '0.1']]) {
    assert.equal(opacityOf(renderBlockInner(ring({ opacity }), ctx)), want, 'picture ' + opacity)
    assert.equal(opacityOf(renderBlockInner(logo({ opacity }), ctx)), want, 'logo ' + opacity)
    const f = normaliseVoucherLayout(picCard({}, { opacity })).front
    assert.equal(opacityOf(backgroundHtml(f, picCard(), {})), want, 'background ' + opacity)
    assert.equal(opacityOf(backgroundHtml(f, picCard(), { bleed: true })), want, 'background with its bleed ' + opacity)
  }
  // Solid is exactly the img it always was.
  assert.equal(renderBlockInner(ring({}), ctx), '<img class="vl-img" alt="" src="/uploads/t/media/ring.png" style="object-fit:cover;object-position:center" />')
  assert.equal(renderBlockInner(ring({ opacity: 40, fit: 'contain', align: 'left' }), ctx),
    '<img class="vl-img" alt="" src="/uploads/t/media/ring.png" style="object-fit:contain;object-position:left center;opacity:0.4" />')
  // Every renderer: a real voucher (the guest's page, a print at home), a print shop's file drawn from data, the shop's live face.
  const layout = picCard({ ring: { opacity: 40 }, logo: { opacity: 60 } }, { opacity: 30, color: '#14532d' })
  const data = 'data:image/png;base64,iVBORw0KGgo='
  const pictures = { '/uploads/t/media/ring.png': data, '/uploads/t/media/disc.png': data, [site.logo_url]: data }
  const real = contextFor({ status: 'active', kind: 'money', code: 'X'.repeat(16), face_value_pence: 5000 }, money, site)
  for (const [where, html] of [
    ['real', renderFaceHtml(layout, real)],
    ['print shop', renderFaceHtml(layout, real, 'front', { bleed: true, shop: true, pictures })],
    ['shop face', renderFaceHtml(layout, shopContext(money, site, { at: AT }), 'front', { shop: true })],
    ['designer proof', renderFaceHtml(layout, ctx, 'front', { bleed: true })],
  ]) {
    const imgs = html.match(/<img [^>]+>/g)
    assert.equal(imgs.length, 3, where)
    assert.deepEqual(imgs.map(opacityOf), ['0.3', '0.6', '0.4'], where + ': the background, the logo, the picture')
    assert.match(html, /background-color:#14532d/, where + ': the card\'s colour shows through')
  }
  // A picture's own see-through parts need nothing: the img has no background of its own on any renderer.
  assert.doesNotMatch(VOUCHER_LAYOUT_CSS.match(/\.vl-face \.vl-img \{[^}]*\}/)[0], /background/)
  assert.doesNotMatch(VOUCHER_LAYOUT_CSS.match(/\.vl-face \.vl-bg \{[^}]*\}/)[0], /background/)
})

// ── D2 review fixes: the JPG note only where a box can show ────────────────

// A picture's pixels as the designer reads them (RGBA, rows top to bottom).
const pixels = (width, height, paint) => {
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(paint(x, y), (y * width + x) * 4)
  return { data, width, height }
}
// A red disc on plain white (a logo saved as a JPG), a photo that runs to its edges, a PNG cut-out.
const onWhite = pixels(40, 30, (x, y) => (Math.hypot(x - 20, y - 15) < 9 ? [220, 38, 38, 255] : [255, 255, 255, 255]))
const scene = pixels(40, 30, (x, y) => [40 + x * 4, 200 - y * 5, 90 + ((x + y) % 9) * 12, 255])
const cutOut = pixels(40, 30, (x, y) => (Math.hypot(x - 20, y - 15) < 9 ? [220, 38, 38, 255] : [0, 0, 0, 0]))
const JPG = '/uploads/t/media/photo.jpg'

test('a JPG that fills the card as its background shows no box, whatever its edge or the card\'s colour (D2 review fixes)', () => {
  for (const fit of ['cover', undefined, 'nonsense']) {
    for (const [edge, behind] of [[undefined, '#ffffff'], [null, '#14532d'], ['#ffffff', '#14532d'], ['#ff0000', '#ffffff'], ['mixed', '#000000']]) {
      assert.equal(pictureBox({ url: JPG, where: 'background', fit, behind, edge }), null, fit + ' ' + edge + ' on ' + behind)
    }
  }
  // As the normaliser stores a face with a picture and no fit: Fill the card, no box.
  const f = normaliseVoucherLayout(card(face([], { picture: { media_id: PIC, url: JPG }, fit: undefined }))).front
  assert.equal(f.background.fit, 'cover')
  assert.equal(pictureBox({ url: JPG, where: 'background', fit: f.background.fit, behind: pictureBehind(f), edge: '#ffffff' }), null)
})

test('a JPG shows a box only where its plain edge differs from what is behind it; a photo to its edges never does (D2 review fixes)', () => {
  // Fit inside on the card's colour: a white JPG on a white card shows none (a JPG's #fefefd is white too).
  assert.equal(pictureBox({ url: JPG, where: 'background', fit: 'contain', behind: '#ffffff', edge: '#ffffff' }), null)
  assert.equal(pictureBox({ url: JPG, where: 'background', fit: 'contain', behind: '#ffffff', edge: '#fefefd' }), null)
  assert.deepEqual(pictureBox({ url: JPG, where: 'background', fit: 'contain', behind: '#14532d', edge: '#FFFFFF' }),
    { sure: true, edge: '#ffffff', behind: '#14532d' })
  // A cream card is not white: its box shows.
  assert.equal(pictureBox({ url: JPG, where: 'background', fit: 'contain', behind: '#fdf8f0', edge: '#ffffff' })?.sure, true)
  // Blocks: the logo and a picture, fit either way, on the card's colour or over a picture.
  for (const where of ['image', 'logo']) {
    for (const fit of ['cover', 'contain']) {
      assert.equal(pictureBox({ url: JPG, where, fit, behind: '#ffffff', edge: '#ffffff' }), null, where + ' white on white')
      assert.deepEqual(pictureBox({ url: JPG, where, fit, behind: '#14532d', edge: '#ffffff' }), { sure: true, edge: '#ffffff', behind: '#14532d' })
      assert.deepEqual(pictureBox({ url: JPG, where, fit, behind: 'picture', edge: '#ffffff' }), { sure: true, edge: '#ffffff', behind: 'picture' })
      assert.equal(pictureBox({ url: JPG, where, fit, behind: '#14532d', edge: 'mixed' }), null, where + ' a photo to its edges')
      assert.equal(pictureBox({ url: JPG, where, fit, behind: '#14532d', edge: 'clear' }), null)
    }
  }
  // Not read yet, or the browser wouldn't let the designer read it: a box may show, said as may.
  assert.deepEqual(pictureBox({ url: JPG, where: 'logo', behind: '#ffffff' }), { sure: false, edge: null, behind: '#ffffff' })
  assert.deepEqual(pictureBox({ url: JPG, where: 'background', fit: 'contain', behind: '#ffffff', edge: null }), { sure: false, edge: null, behind: '#ffffff' })
  // Only a JPG is named: a PNG, WebP, GIF or SVG may hold see-through parts (outstanding 117).
  for (const url of ['/uploads/t/media/a.png', '/a.webp', '/a.gif', '/a.svg', '', null, undefined, '/a.jpg.png']) {
    assert.equal(pictureBox({ url, where: 'image', behind: '#000000', edge: '#ffffff' }), null, String(url))
  }
  for (const url of ['/a.jpg', '/A.JPEG', '/a.jpg?v=2', 'https://cdn.test/a.jpeg#x']) assert.ok(isJpgUrl(url), url)
})

test('a picture\'s edge: one plain colour, a photo to its edges, or see-through, read where the box crops it (D2 review fixes)', () => {
  assert.equal(pictureEdge(onWhite), '#ffffff')
  assert.equal(pictureEdge(scene), 'mixed')
  assert.equal(pictureEdge(cutOut), 'clear')
  assert.equal(pictureEdge(null), null)
  assert.equal(pictureEdge({ data: new Uint8ClampedArray(4), width: 2, height: 2 }), null, 'too few pixels for its size')
  // A JPG's noise on its white, and a logo touching the edge in one place, keep it plain.
  const noisy = pixels(40, 30, (x, y) => (x === 0 && y < 2 ? [220, 38, 38, 255] : [250 + ((x * 7 + y) % 6), 252, 255 - ((x + y) % 4), 255]))
  assert.match(pictureEdge(noisy), /^#f[a-f][a-f]{2}[a-f]{2}$/)
  // Fill and crop shows the middle of a wide picture: what it crops off is no part of the edge.
  const banner = pixels(120, 30, (x, y) => (x >= 30 && x < 90 ? [40 + y * 6, 120, 200 - y * 6, 255] : [255, 255, 255, 255]))
  assert.equal(pictureEdge(banner), 'mixed', 'all of it: the photo band takes half its edge')
  const middle = pictureCrop(banner, { width: 30, height: 30 }, 'cover', 'center')
  assert.deepEqual(middle, { x: 45, y: 0, w: 30, h: 30 })
  assert.equal(pictureEdge(banner, middle), 'mixed')
  const left = pictureCrop(banner, { width: 30, height: 30 }, 'cover', 'left')
  assert.deepEqual(left, { x: 0, y: 0, w: 30, h: 30 })
  assert.equal(pictureEdge(banner, left), '#ffffff', 'the left quarter is plain white')
  assert.deepEqual(pictureCrop(banner, { width: 30, height: 30 }, 'cover', 'right'), { x: 90, y: 0, w: 30, h: 30 })
  // A cut-out on white that a wide box crops through (its top and bottom cut the disc): most of its edge is still white.
  const disc = pixels(160, 120, (x, y) => (Math.hypot(x - 80, y - 60) < 40 ? [220, 38, 38, 255] : [255, 255, 255, 255]))
  const wide = pictureCrop(disc, { width: 25.9, height: 12 }, 'cover')
  assert.ok(wide.y > 20 && wide.h < 80, 'cropped top and bottom')
  assert.equal(pictureEdge(disc, wide), '#ffffff')
  // Fit inside shows the whole picture; a wide box crops a picture's top and bottom.
  assert.deepEqual(pictureCrop(banner, { width: 10, height: 50 }, 'contain'), { x: 0, y: 0, w: 120, h: 30 })
  assert.deepEqual(pictureCrop({ width: 400, height: 300 }, { width: 26, height: 12 }, 'cover'), { x: 0, y: 57.69230769230769, w: 400, h: 184.6153846153846 })
  assert.deepEqual(pictureCrop({ width: 0, height: 0 }, { width: 26, height: 12 }), { x: 0, y: 0, w: 0, h: 0 })
})

test('what a picture sits on: the card\'s colour, or a picture under it in the drawing order (D2 review fixes)', () => {
  const logo = { id: 'logo', type: 'logo', x: 0, y: 0, w: 4, h: 6, opts: {} }
  const photo = { id: 'photo', type: 'image', x: 2, y: 2, w: 4, h: 6, opts: { picture: { media_id: PIC, url: JPG } } }
  const words = { id: 'w', type: 'text', x: 0, y: 0, w: 8, h: 8, opts: { text: 'Hi' } }
  const plain = face([words, logo, photo], { color: '#14532D' })
  assert.equal(pictureBehind(plain), '#14532d', 'the face\'s background picture sits on its colour')
  assert.equal(pictureBehind(plain, logo), '#14532d', 'words under it are no picture')
  assert.equal(pictureBehind(plain, photo), 'picture', 'the logo before it is under it')
  assert.equal(pictureBehind(face([photo, logo]), logo), 'picture')
  const apart = { ...logo, x: 8 }
  assert.equal(pictureBehind(face([photo, apart]), apart), '#ffffff', 'side by side: the card\'s colour')
  assert.equal(pictureBehind(face([logo], { picture: { media_id: PIC, url: '/uploads/t/media/disc.png' }, fit: 'contain' }), logo), 'picture')
  assert.equal(pictureBehind({ background: { color: 'red' }, blocks: [] }), '#ffffff', 'a colour that isn\'t one: the card\'s white')
  // The inspector puts them together: a white-backed logo on a white card, then on green, then a photo.
  assert.equal(pictureBox({ url: JPG, where: 'logo', behind: pictureBehind(face([logo]), logo), edge: pictureEdge(onWhite) }), null)
  assert.equal(pictureBox({ url: JPG, where: 'logo', behind: pictureBehind(face([logo], { color: '#14532d' }), logo), edge: pictureEdge(onWhite) })?.sure, true)
  assert.equal(pictureBox({ url: JPG, where: 'logo', behind: pictureBehind(face([logo], { color: '#14532d' }), logo), edge: pictureEdge(scene) }), null)
  // qrContrast() reads the same drawing order: a logo after a see-through code covers it, one before is behind it.
  const qr = { id: 'qr', type: 'qr', x: 0, y: 0, w: 6, h: 6, opts: { background: QR_CLEAR } }
  assert.deepEqual(qrContrast(qr, face([qr, logo])).problems.map(p => p.code), ['covered'])
  assert.deepEqual(qrContrast(qr, face([logo, qr])).problems.map(p => p.code), ['picture'])
})

test('a wide wordmark is read big enough that its letters stay off its edge (D2 follow-ups)', () => {
  // A JPG wordmark cropped tight to its letters, as design tools export a selection: 1197 x 122, white,
  // red letters from row 2 to row 119 and column 3 to column 1193.
  const W = 1197, H = 122
  const full = pixels(W, H, (x, y) => (y >= 2 && y <= 119 && x >= 3 && x <= 1193 && (x % 30) < 18 ? [200, 20, 40, 255] : [255, 255, 255, 255]))
  assert.equal(pictureEdge(full), '#ffffff', 'at full size its edge is plain white')
  // The browser's drawImage() at a smaller size, as an average of the source pixels each one covers.
  const shrink = (src, w, h) => pixels(w, h, (x, y) => {
    const x0 = Math.floor(x * src.width / w), x1 = Math.max(x0 + 1, Math.floor((x + 1) * src.width / w))
    const y0 = Math.floor(y * src.height / h), y1 = Math.max(y0 + 1, Math.floor((y + 1) * src.height / h))
    const sum = [0, 0, 0, 0]
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) for (let k = 0; k < 4; k++) sum[k] += src.data[(yy * src.width + xx) * 4 + k]
    const n = (x1 - x0) * (y1 - y0)
    return sum.map(v => Math.round(v / n))
  })
  // The old read, 160 px on the longer side: 160 x 16 smears the letters into the edge.
  assert.equal(pictureEdge(shrink(full, 160, 16)), 'mixed')
  const r = edgeReadSize(W, H)
  assert.deepEqual(r, { width: 628, height: 64 })
  assert.equal(pictureEdge(shrink(full, r.width, r.height)), '#ffffff', 'read at edgeReadSize() it is still plain white')
  // A photo is still read small; a small picture at its own size; a very wide one never past the cap.
  assert.deepEqual(edgeReadSize(3000, 2000), { width: 160, height: 107 })
  assert.deepEqual(edgeReadSize(100, 40), { width: 100, height: 40 })
  assert.equal(edgeReadSize(5000, 50).width, 1024)
  assert.deepEqual(edgeReadSize(0, 0), { width: 1, height: 1 })
})
