// shared/voucherLayout.js
//
// The gift voucher card (voucher_designs.layout; gift vouchers step V3, no
// migration; docs/VOUCHERS.md section 8). ONE renderer for every place a card
// is drawn: the card designer's canvas (admin/src/pages/VoucherDesigner.jsx,
// which draws its own draggable wrappers and fills each with
// renderBlockInner(), placed with blockStyle()), the design editor's preview,
// and from later steps the print page and PDFs (V4, renderFaceHtml()), the
// guest's voucher page (V5) and the shop block (W2). So what is designed is
// what prints. Plain ESM, no dependencies, no DOM: it only builds strings.
//
// The grid is shared/printGrid.js (pageGeometry(), blockBox(), fitsGrid(),
// clampToGrid()), the same geometry as the menu print designer: a block lands
// in the same place everywhere, and the API refuses (layoutProblems()) exactly
// what the designer clamps.
//
// Layout shape (normaliseVoucherLayout()):
//   {
//     size: 'card' | 'A6' | 'DL' | 'A4', orientation: 'landscape' | 'portrait',
//     margin_mm: 0-20, cols: 6 | 12 | 24, row_mm: 2 | 2.5 | 5 | 10,
//     bleed_mm: 0 | 3                  paper round the trim for a print shop (V4)
//     font_body, font_heading: Google Font names (shared/fonts.js)
//     ink_color, accent_color: '#rrggbb'
//     front: face, back: face | null
//   }
//   face  = { background: { color: '#rrggbb', picture: { media_id, url } | null, fit: 'cover' | 'contain', opacity? }, blocks: [block] }
//   block = { id, type, x, y, w, h, opts }: x / w in grid columns, y / h in rows, whole cells
//
// Pictures (a face's background, an image block) are the tenant's own Media
// library pictures, kept as { media_id, url }: the API checks the id is the
// tenant's and stores the library's address (layoutPictures(), mapPictures()).
// The logo block draws the brand's logo (the context's brand.logo_url).
//
// The words on a card come from a context, never from the layout:
// contextFor(voucher, design, site) for a real voucher and
// sampleContext(design, site, { amount }) for the designer and proofs (the
// real brand with a sample code, marked Sample; a design with no amount yet
// shows SAMPLE_PENCE, £50, as a stand-in, amount_from 'stand_in'), and
// shopContext(design, site, { amount, recipient, from, ... }) for the website
// shop's live face and the page builder's sample of it (W2). Text blocks take
// placeholders: {value} {item} {recipient} {from} {message} {expiry}
// {number} {valid_at}; every word is escaped.
//
// A panel block is a scratch-off area over the code and QR (D24): drawn as a
// dashed outline only on proofs (a sample context) and in the designer, left
// out of print-shop files ({ shop: true }) and of a real voucher, and listed
// for the print shop by panelNotes().
//
//   normaliseVoucherLayout(raw, kind)  layoutProblems(raw)  defaultVoucherLayout(kind, look)
//   withCardLook(layout, look)  cardLook(layout)   the card's colours and fonts (themeKit.js voucherLookFromKit())
//   standardBack(layout, kind)  layoutForKind(layout, from, to)  isCardFont(name)
//   standardLayouts(kind)  isStandardLayout(layout, kind)   every standard card a kind has had (D1 third fixes)
//   cardGeometry(layout)  newBlockSize(type, layout)  regridLayout(layout, next)
//   layoutFonts(layout)  layoutFontsUrl(layout)  layoutPictures(layout)  mapPictures(layout, fn)
//   pictureBoxes(layout, { logo_url })  where a card draws each picture, for a print file to size it
//   contextFor(voucher, design, site, { tz, value_pence })  sampleContext(design, site, { amount, at, tz })
//   shopContext(design, site, { amount, for_me, recipient, from, buyer, message, deliver_on, hour, at, tz })  shopInk(hex)
//   faceStyle()  contentStyle()  blockStyle()  blockClass()  renderBlockInner()
//   backgroundHtml(face, layout, { bleed, pictures })
//   renderFaceHtml(layout, ctx, face, { bleed, scale, shop, pictures })  panelNotes(layout)
//   fillPlaceholders(text, ctx)  VOUCHER_LAYOUT_CSS
// Step D1 (the value's text size and the QR's background):
//   TEXT_SIZES_PT  standardSizePt(type)  blockSizePt(block)   the sizes the designer offers, up to SIZE_PT_MAX
//   cardAmounts(design)   every amount a value can show, for the designer to check each fits its block
//   fitTexts(block, ctx, amounts)  blockFit(block, texts, g, measure)   the designer's fit check: what
//                         it measures, and from the measure alone whether it fits, the block that holds
//                         it and the largest size that fits (D1 review fixes; a value on one line); from
//                         the D1 second fixes the smallest block at any width (words that wrap tried
//                         wider) and whether the words run off the side or are only too tall; from the
//                         D1 third fixes blockFit(..., { others }) gives a block that covers none of the
//                         face's other blocks wherever one holds the words
//   qrLight(opts)  qrContrast(block, face)  contrastRatio(a, b)   a QR block's background
//                         (opts.background: '#rrggbb' or 'transparent'; white when unset) and whether it
//                         scans, judging the blocks round it in the order they are drawn
// Step D2 (a picture's transparency):
//   pictureOpacity(v)  transparencyOf(v)  opacityFor(transparency)  TRANSPARENCY_STEPS
//                         how solid a picture is drawn: opts.opacity on an image or logo block and
//                         background.opacity on a face, a whole percent OPACITY_MIN to 100, unset (or
//                         100) solid, so every card saved before looks the same; the designer offers it
//                         as Transparency, None to 90%. imgHtml() and backgroundHtml() draw it, so every
//                         renderer does. A picture's own see-through parts (a PNG, WebP, GIF or SVG
//                         with an alpha channel) show the card through them on every renderer as they
//                         are; the print files keep the alpha channel when they size a picture
//                         (services/voucherPrint.js sizedPicture()).
//   pictureBox({ url, where, fit, behind, edge })  isJpgUrl(url)  pictureCrop()  pictureEdge()  pictureBehind()
//                         (D2 review fixes) whether a JPG's own background shows as a box, for the
//                         designer's note: never for a background picture that fills the card, else
//                         only when the edge the card shows is one plain colour (read from its pixels
//                         in the designer) and what is behind it isn't that colour.
// Paper, for the print files (step V4, services/voucherPrint.js):
//   voucherPage(layout, paper)  one voucher on A4 or A6, centred, smaller only when it doesn't fit
//   sheetFor(layout)            A4 sheets of cards for a venue's printer (2 x 5 cards on upright A4)
//   backCell(sheet, cell)  cropMarks(paper)   the backs behind the fronts, and marks in line with every cut

import { fontStack, googleFontsUrl, isFontName, isGoogleFont } from './fonts.js'
import { inkOn } from './colour.js'
import { qrSvg } from './qr.js'
import { pageSizeMm, pageGeometry, blockBox, fitsGrid, clampToGrid, cardSheet, mm, styleToString } from './printGrid.js'
import {
  formatCode, qrText, moneyShort, dayText, expiryFor, deliverAt, normaliseProduct, DEFAULT_VOUCHER_TERMS, MESSAGE_MAX, NAME_MAX,
} from './vouchers.js'

// ── Constants ───────────────────────────────────────────────────────────────

export const SIZES = ['card', 'A6', 'DL', 'A4']
export const SIZE_WORDS = { card: 'Card', A6: 'A6', DL: 'DL', A4: 'A4' }
export const ORIENTATIONS = ['landscape', 'portrait']
export const GRID_COLS = [6, 12, 24]
export const ROW_MM = [2, 2.5, 5, 10]
export const BLEED_MM = [0, 3]
export const MARGIN_MAX = 20
export const MAX_BLOCKS = 60            // on each face
export const FACES = ['front', 'back']
export const FACE_WORDS = { front: 'Front', back: 'Back' }

export const BLOCK_TYPES = [
  'logo', 'image', 'text', 'value', 'item', 'code', 'qr', 'number', 'expiry',
  'recipient', 'from', 'message', 'valid_at', 'terms', 'line', 'panel',
]
export const BLOCK_LABELS = {
  logo: 'Logo', image: 'Picture', text: 'Text', value: 'Value', item: 'What it buys',
  code: 'Code', qr: 'QR code', number: 'Voucher number', expiry: 'Expiry date',
  recipient: 'Who it is for', from: 'Who it is from', message: 'Message',
  valid_at: 'Where it can be used', terms: 'Terms', line: 'Line', panel: 'Scratch-off panel',
}
export const PLACEHOLDERS = ['value', 'item', 'recipient', 'from', 'message', 'expiry', 'number', 'valid_at']
export const LINE_STYLES = ['thin', 'thick', 'dotted', 'dashed']
export const LINE_DIRECTIONS = ['across', 'down']
export const FITS = ['cover', 'contain']
export const ALIGNS = ['left', 'center', 'right']
export const WEIGHTS = ['normal', 'bold']
export const SIZE_PT_MIN = 5
export const SIZE_PT_MAX = 96
/** The text sizes the designer lists, SIZE_PT_MIN to SIZE_PT_MAX (a block may hold any half point between, layoutProblems()). */
export const TEXT_SIZES_PT = [5, 5.5, 6, 6.5, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 42, 48, 54, 60, 72, 84, 96]
/** How solid a picture can be drawn, in whole percent (opts.opacity, background.opacity; D2): unset is 100, solid. */
export const OPACITY_MIN = 10
export const OPACITY_MAX = 100
/** The transparencies the designer lists (100 - opacity): None, then 10% to 90% (a picture never vanishes). */
export const TRANSPARENCY_STEPS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90]
/** The blocks that draw a picture, and so take a transparency. */
export const PICTURE_TYPES = ['image', 'logo']
/** A QR block's background when the card shows through it (opts.background), the word the office's ColourPicker stores. */
export const QR_CLEAR = 'transparent'
/** The contrast (WCAG ratio) a QR's code needs against what is behind it before the designer stops warning. */
export const QR_MIN_CONTRAST = 4.5
export const TEXT_MAX = 500
export const PREFIX_MAX = 40
export const DEFAULT_FONTS = { body: 'Inter', heading: 'Fraunces' }
export const DEFAULT_COLOURS = { ink: '#1a1a1a', accent: '#630812', background: '#ffffff' }
export const PANEL_TEXT = 'Scratch-off panel'
// A sample code that is never a voucher (digits only: normaliseCode() refuses it).
export const SAMPLE_CODE = '0000000000000000'
export const SAMPLE_NUMBER = 'V00000000'
/** The amount a sample shows for a design with no amount yet (no amounts, no typed range, no price): a stand-in, said as such. */
export const SAMPLE_PENCE = 5000

/**
 * Whether a card shows the value anywhere: a value block, or {value} in a
 * text block, on either face. A design with no amount yet says its sample's
 * stand-in only when the card shows it (an item card shows what it buys).
 */
export function showsValue(layout) {
  return FACES.some(f => (layout?.[f]?.blocks || []).some(b =>
    b.type === 'value' || (b.type === 'text' && typeof b.opts?.text === 'string' && b.opts.text.includes('{value}'))))
}

// Each type's look when its block sets none: text size in pt, the heading
// font, the accent colour, bold, monospace; and where its words sit.
const LOOK = {
  logo: {}, image: {}, qr: {}, line: {},
  panel: { pt: 6 },
  text: { pt: 9 },
  value: { pt: 24, heading: true, accent: true, bold: true },
  item: { pt: 14, heading: true, accent: true, bold: true },
  code: { pt: 8.5, mono: true, bold: true },
  number: { pt: 6.5 },
  expiry: { pt: 6.5 },
  recipient: { pt: 9 },
  from: { pt: 9 },
  message: { pt: 8, top: true },
  valid_at: { pt: 6.5 },
  terms: { pt: 5.5, top: true },
}
// Blocks whose words take the card's look (font, size, colour, align, plain or
// bold). A panel's look is fixed (VOUCHER_LAYOUT_CSS .vl-panel, a print shop's
// marker): only its words and text size are its own.
const TEXTUAL = new Set(['text', 'value', 'item', 'code', 'number', 'expiry', 'recipient', 'from', 'message', 'valid_at', 'terms'])
const SIZED = new Set([...TEXTUAL, 'panel'])
// The block that says what a voucher is worth on each kind's card.
const HEADLINE = { money: 'value', item: 'item' }

/** A block type's text size in pt when it sets none (the value 24, what it buys 14), or null for a block with no words. */
export function standardSizePt(type) {
  return SIZED.has(type) ? (LOOK[type]?.pt ?? 9) : null
}

/** The text size a block is drawn at, in pt: its own, else its type's standard (blockStyle() draws the same). */
export function blockSizePt(b) {
  const pt = b?.opts?.size_pt
  return typeof pt === 'number' && Number.isFinite(pt) ? pt : standardSizePt(b?.type)
}
const HAS_PREFIX = new Set(['code', 'number', 'expiry', 'recipient', 'from', 'valid_at'])
export const DEFAULT_PREFIX = { code: '', number: 'No.', expiry: 'Valid until', recipient: 'For', from: 'From', valid_at: 'Valid at' }
const MONO = "ui-monospace, 'SFMono-Regular', Menlo, Consolas, 'DejaVu Sans Mono', monospace"

// A new block's size in mm, made into grid cells for the layout's grid. What it buys holds two lines at its
// standard 14 pt (D1 second fixes), as the standard item card's does.
const BLOCK_SIZE_MM = {
  logo: [24, 12], image: [26, 18], text: [44, 6], value: [44, 12], item: [50, 14], code: [50, 6],
  qr: [24, 24], number: [30, 4], expiry: [40, 4], recipient: [40, 6], from: [40, 6], message: [60, 12],
  valid_at: [60, 4], terms: [77, 14], line: [60, 2], panel: [50, 8],
}

// ── Small helpers ───────────────────────────────────────────────────────────

const isObj = v => v != null && typeof v === 'object' && !Array.isArray(v)
const hexOr = (v, dflt = null) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : dflt)
const isHex = v => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * A font the card can load (shared/fonts.js FONT_WEIGHTS' own names). Never
 * FONT_WEIGHTS[name] alone: every object has constructor, toString and
 * __proto__, and one of them in the Google Fonts address makes the whole
 * stylesheet fail.
 */
export const isCardFont = isGoogleFont

/**
 * A font a card may name: one isCardFont() takes (loaded from Google) or a
 * group's own (brand fonts, 22 Dec 2026: any font's name, isFontName(); its
 * file goes into the print as data, voucherPrint.js ownFontsAsData(), and
 * onto the guest's pages by @font-face).
 */
export const isCardFontName = name => isCardFont(name) || isFontName(name)

export function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}

// An address a picture may load from: our own (/uploads/...) or http(s).
function safeUrl(u) {
  const s = String(u || '').trim()
  if (/^https?:\/\//i.test(s) || (s.startsWith('/') && !s.startsWith('//'))) return s
  return ''
}
const DATA_PICTURE = /^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,[a-z0-9+/=]+$/i

/**
 * Where a picture is drawn from. With `pictures` (a print file: { url: data
 * URI }), only from that map, so the page fetches nothing; without, the
 * picture's own address.
 */
function pictureSrc(url, pictures) {
  if (pictures) {
    const src = pictures[url]
    return typeof src === 'string' && DATA_PICTURE.test(src) ? src : ''
  }
  return safeUrl(url)
}

function normalisePicture(p) {
  if (!isObj(p) || typeof p.media_id !== 'string' || !p.media_id) return null
  return { media_id: p.media_id.slice(0, 64), url: typeof p.url === 'string' ? p.url.slice(0, 2000) : '' }
}

/**
 * How solid a picture is drawn (D2): a whole percent from OPACITY_MIN to 99,
 * or null for solid (unset, 100, or something that isn't a number: a saved
 * card without it looks as it always did). What the normaliser keeps and
 * imgHtml() / backgroundHtml() draw; layoutProblems() refuses a value this
 * would change.
 */
export function pictureOpacity(v) {
  if (v == null || v === '' || typeof v === 'boolean') return null
  const n = Number(v)
  if (!Number.isFinite(n)) return null
  const pct = Math.round(Math.min(OPACITY_MAX, Math.max(OPACITY_MIN, n)))
  return pct >= OPACITY_MAX ? null : pct
}

/** A picture's transparency in the designer's words: 0 (None, solid) to 90 (100 - its opacity). */
export const transparencyOf = v => OPACITY_MAX - (pictureOpacity(v) ?? OPACITY_MAX)

/** The opacity to store for a transparency the designer picked: undefined for None (solid, nothing stored). */
export function opacityFor(transparency) {
  const t = Number(transparency)
  if (!Number.isFinite(t) || t <= 0) return undefined
  return pictureOpacity(OPACITY_MAX - t) ?? undefined
}

// The inline style a picture is drawn with at its opacity: '' when solid.
const opacityCss = v => {
  const pct = pictureOpacity(v)
  return pct == null ? '' : ';opacity:' + pct / 100
}

// What a stored opacity must be: a whole percent, OPACITY_MIN to OPACITY_MAX.
const opacityOk = v => typeof v === 'number' && Number.isInteger(v) && v >= OPACITY_MIN && v <= OPACITY_MAX
const OPACITY_WORDS = 'transparency is None to ' + (OPACITY_MAX - OPACITY_MIN) + '% (opacity a whole number from ' + OPACITY_MIN + ' to ' + OPACITY_MAX + ')'

// ── Layout and geometry ─────────────────────────────────────────────────────

function settingsOf(l) {
  const n = Number(l.margin_mm)
  return {
    size: SIZES.includes(l.size) ? l.size : 'card',
    orientation: ORIENTATIONS.includes(l.orientation) ? l.orientation : 'landscape',
    margin_mm: l.margin_mm != null && l.margin_mm !== '' && Number.isFinite(n) ? Math.min(MARGIN_MAX, Math.max(0, n)) : 4,
    cols: GRID_COLS.includes(Number(l.cols)) ? Number(l.cols) : 12,
    row_mm: ROW_MM.includes(Number(l.row_mm)) ? Number(l.row_mm) : 2,
    bleed_mm: BLEED_MM.includes(Number(l.bleed_mm)) ? Number(l.bleed_mm) : 3,
    font_body: isCardFontName(l.font_body) ? l.font_body : DEFAULT_FONTS.body,
    font_heading: isCardFontName(l.font_heading) ? l.font_heading : DEFAULT_FONTS.heading,
    ink_color: hexOr(l.ink_color, DEFAULT_COLOURS.ink),
    accent_color: hexOr(l.accent_color, DEFAULT_COLOURS.accent),
  }
}

/** The card's grid (shared/printGrid.js pageGeometry()): the API's bounds check, the designer's clamping and every block's place start here. */
export function cardGeometry(layout) {
  const s = settingsOf(isObj(layout) ? layout : {})
  const [w_mm, h_mm] = pageSizeMm(s.size, s.orientation)
  return pageGeometry({ w_mm, h_mm, margin_mm: s.margin_mm, cols: s.cols, row_mm: s.row_mm, bleed_mm: s.bleed_mm })
}

function normaliseOpts(type, raw) {
  const o = isObj(raw) ? raw : {}
  const out = {}
  if (TEXTUAL.has(type) || type === 'logo' || type === 'image') {
    if (ALIGNS.includes(o.align)) out.align = o.align
  }
  if (TEXTUAL.has(type) && isCardFontName(o.font)) out.font = o.font
  if (SIZED.has(type)) {
    const pt = Number(o.size_pt)
    if (o.size_pt != null && o.size_pt !== '' && Number.isFinite(pt)) out.size_pt = Math.round(Math.min(SIZE_PT_MAX, Math.max(SIZE_PT_MIN, pt)) * 2) / 2
  }
  if (TEXTUAL.has(type) && WEIGHTS.includes(o.weight)) out.weight = o.weight
  if (TEXTUAL.has(type) || type === 'qr' || type === 'line') {
    if (isHex(o.color)) out.color = o.color.toLowerCase()
  }
  // A QR's own background (D1): a colour, or none so the card shows through; white when unset.
  if (type === 'qr') {
    if (isHex(o.background)) out.background = o.background.toLowerCase()
    else if (o.background === QR_CLEAR) out.background = QR_CLEAR
  }
  if ((type === 'text' || type === 'panel') && typeof o.text === 'string') out.text = o.text.slice(0, TEXT_MAX)
  if (HAS_PREFIX.has(type) && typeof o.prefix === 'string') out.prefix = o.prefix.trim().slice(0, PREFIX_MAX)
  if (type === 'image') {
    const p = normalisePicture(o.picture)
    if (p) out.picture = p
  }
  if ((type === 'image' || type === 'logo') && FITS.includes(o.fit)) out.fit = o.fit
  // How solid the picture is drawn (D2): kept only below 100, so a solid one stores nothing.
  if (PICTURE_TYPES.includes(type)) {
    const op = pictureOpacity(o.opacity)
    if (op != null) out.opacity = op
  }
  if (type === 'line') {
    if (LINE_STYLES.includes(o.style)) out.style = o.style
    if (LINE_DIRECTIONS.includes(o.direction)) out.direction = o.direction
  }
  return out
}

function normaliseFace(raw, g, seen, which) {
  const f = isObj(raw) ? raw : {}
  const bg = isObj(f.background) ? f.background : {}
  const blocks = []
  for (const [i, b] of (Array.isArray(f.blocks) ? f.blocks : []).entries()) {
    if (!isObj(b) || !BLOCK_TYPES.includes(b.type) || blocks.length >= MAX_BLOCKS) continue
    let id = typeof b.id === 'string' ? b.id.trim().slice(0, 64) : ''
    if (!id || seen.has(id)) {
      let n = i + 1
      do { id = which[0] + n++ } while (seen.has(id))
    }
    seen.add(id)
    const cell = v => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0)
    const box = clampToGrid({ x: cell(b.x), y: cell(b.y), w: Math.max(1, cell(b.w)), h: Math.max(1, cell(b.h)) }, g)
    blocks.push({ id, type: b.type, ...box, opts: normaliseOpts(b.type, b.opts) })
  }
  const opacity = pictureOpacity(bg.opacity)
  return {
    background: {
      color: hexOr(bg.color, DEFAULT_COLOURS.background),
      picture: normalisePicture(bg.picture),
      fit: FITS.includes(bg.fit) ? bg.fit : 'cover',
      // How solid its picture is drawn (D2): only when below 100, so a solid one is the shape it always was.
      ...(opacity != null ? { opacity } : {}),
    },
    blocks,
  }
}

/**
 * A card layout in its full shape. A layout with no front (a design made
 * before the designer, or with layout {}) is the standard card for its kind
 * (defaultVoucherLayout()). Values it doesn't know go back to their defaults
 * and blocks are moved inside the card: layoutProblems() is what refuses them
 * on a save, so this only tidies what is drawn.
 */
export function normaliseVoucherLayout(raw, kind = 'money') {
  const l = isObj(raw) ? raw : {}
  if (!isObj(l.front)) return defaultVoucherLayout(kind)
  const s = settingsOf(l)
  const g = cardGeometry(s)
  const seen = new Set()
  return {
    ...s,
    front: normaliseFace(l.front, g, seen, 'front'),
    back: isObj(l.back) ? normaliseFace(l.back, g, seen, 'back') : null,
  }
}

/**
 * What stops a layout being saved, in words ([] when none). Checked on what
 * was sent, before normaliseVoucherLayout(): a value it would change or drop
 * is refused here, never quietly changed (a block outside the card, half a
 * grid square, an unknown block, size, font or colour, a picture without its
 * Media library id). An empty layout ({} or null) is the standard card.
 */
export function layoutProblems(raw) {
  if (raw == null || (isObj(raw) && !Object.keys(raw).length)) return []
  if (!isObj(raw)) return ['The card\'s layout can\'t be read']
  const out = []
  const l = raw
  if (l.size != null && !SIZES.includes(l.size)) out.push('Unknown card size: pick Card, A6, DL or A4')
  if (l.orientation != null && !ORIENTATIONS.includes(l.orientation)) out.push('A card is landscape or portrait')
  if (l.margin_mm != null && !(Number.isFinite(Number(l.margin_mm)) && Number(l.margin_mm) >= 0 && Number(l.margin_mm) <= MARGIN_MAX)) out.push('The margin is 0 to ' + MARGIN_MAX + ' mm')
  if (l.cols != null && !GRID_COLS.includes(Number(l.cols))) out.push('The grid has 6, 12 or 24 columns')
  if (l.row_mm != null && !ROW_MM.includes(Number(l.row_mm))) out.push('Grid rows are 2, 2.5, 5 or 10 mm')
  if (l.bleed_mm != null && !BLEED_MM.includes(Number(l.bleed_mm))) out.push('Bleed is none or 3 mm')
  for (const k of ['font_body', 'font_heading']) {
    if (l[k] != null && !isCardFontName(l[k])) out.push('Unknown font: ' + String(l[k]).slice(0, 40))
  }
  for (const k of ['ink_color', 'accent_color']) {
    if (l[k] != null && !isHex(l[k])) out.push('A colour must be a colour code like #630812')
  }
  if (!isObj(l.front)) out.push('The card needs a front')
  if (l.back != null && !isObj(l.back)) out.push('The back of the card can\'t be read')
  const g = cardGeometry(l)
  const seen = new Set()
  for (const which of FACES) {
    const f = l[which]
    if (!isObj(f)) continue
    const where = FACE_WORDS[which]
    const bg = f.background
    if (bg != null && !isObj(bg)) out.push(where + ': the background can\'t be read')
    if (isObj(bg)) {
      if (bg.color != null && !isHex(bg.color)) out.push(where + ': the background colour must be a colour code like #ffffff')
      if (bg.fit != null && !FITS.includes(bg.fit)) out.push(where + ': a picture fills the card or fits inside it')
      if (bg.picture != null && !pictureOk(bg.picture)) out.push(where + ': the background picture must come from your Media library')
      if (bg.opacity != null && !opacityOk(bg.opacity)) out.push(where + ': the background picture\'s ' + OPACITY_WORDS)
    }
    if (f.blocks != null && !Array.isArray(f.blocks)) { out.push(where + ': the blocks can\'t be read'); continue }
    const blocks = f.blocks || []
    if (blocks.length > MAX_BLOCKS) out.push(where + ': ' + MAX_BLOCKS + ' blocks at most')
    for (const b of blocks) {
      if (!isObj(b) || !BLOCK_TYPES.includes(b.type)) { out.push(where + ': unknown block ' + String(isObj(b) ? b.type : b).slice(0, 30)); continue }
      const name = where + ': the ' + BLOCK_LABELS[b.type] + ' block'
      const id = typeof b.id === 'string' ? b.id.trim() : ''
      if (!id || id.length > 64) out.push(name + ' needs an id')
      else if (seen.has(id)) out.push(name + ' is on the card twice (' + id.slice(0, 20) + ')')
      seen.add(id)
      const cells = [b.x, b.y, b.w, b.h]
      if (!cells.every(v => Number.isInteger(v))) out.push(name + ' must sit on whole grid squares')
      else if (b.w < 1 || b.h < 1) out.push(name + ' must cover one or more whole grid squares')
      else if (!fitsGrid(b, g)) out.push(name + ' is outside the card')
      out.push(...optsProblems(b.type, b.opts, name))
    }
  }
  return [...new Set(out)]
}

function pictureOk(p) {
  return isObj(p) && typeof p.media_id === 'string' && UUID.test(p.media_id) && (p.url == null || typeof p.url === 'string')
}

function optsProblems(type, o, name) {
  if (o == null) return []
  if (!isObj(o)) return [name + ': its settings can\'t be read']
  const out = []
  if (o.align != null && !ALIGNS.includes(o.align)) out.push(name + ': align left, centre or right')
  if (o.font != null && !isCardFontName(o.font)) out.push(name + ': unknown font ' + String(o.font).slice(0, 40))
  // Whole or half points, as the normaliser keeps them (never rounded quietly).
  if (o.size_pt != null && !(typeof o.size_pt === 'number' && Number.isInteger(o.size_pt * 2) && o.size_pt >= SIZE_PT_MIN && o.size_pt <= SIZE_PT_MAX)) out.push(name + ': text size is ' + SIZE_PT_MIN + ' to ' + SIZE_PT_MAX + ' pt, in half points')
  if (o.weight != null && !WEIGHTS.includes(o.weight)) out.push(name + ': text is plain or bold')
  if (o.color != null && !isHex(o.color)) out.push(name + ': a colour must be a colour code like #630812')
  if (o.background != null && !(isHex(o.background) || o.background === QR_CLEAR)) out.push(name + ': its background must be a colour code like #ffffff, or ' + QR_CLEAR)
  if (o.text != null && (typeof o.text !== 'string' || o.text.length > TEXT_MAX)) out.push(name + ': ' + TEXT_MAX + ' characters at most')
  if (o.prefix != null && (typeof o.prefix !== 'string' || o.prefix.trim().length > PREFIX_MAX)) out.push(name + ': the words before it are ' + PREFIX_MAX + ' characters at most')
  if (o.picture != null && !pictureOk(o.picture)) out.push(name + ': the picture must come from your Media library')
  if (o.fit != null && !FITS.includes(o.fit)) out.push(name + ': a picture fills its block or fits inside it')
  if (o.opacity != null) {
    if (!PICTURE_TYPES.includes(type)) out.push(name + ': only a picture or the logo takes a transparency')
    else if (!opacityOk(o.opacity)) out.push(name + ': its ' + OPACITY_WORDS)
  }
  if (o.style != null && type === 'line' && !LINE_STYLES.includes(o.style)) out.push(name + ': unknown line style')
  if (o.direction != null && type === 'line' && !LINE_DIRECTIONS.includes(o.direction)) out.push(name + ': a line goes across or down')
  return out
}

const block = (id, type, x, y, w, h, opts = {}) => ({ id, type, x, y, w, h, opts })

/**
 * The standard card for a kind, on a landscape card with 3 mm bleed: the
 * logo, "Gift voucher", the value (money) or what it buys (item), the QR, the
 * code and the expiry date on the front; the terms, where it can be used and
 * the voucher number on the back. 12 columns of 2 mm rows inside 4 mm.
 * look: the group's brand, for a new design (withCardLook()); without one it
 * is in our own colours and fonts.
 */
export function defaultVoucherLayout(kind = 'money', look = null) {
  const s = settingsOf({})
  // What it buys is 7 rows (14 mm): two lines at its standard 14 pt (12.3 mm), as dishes' names often take
  // (D1 second fixes); the value is one line at 24 pt (10.6 mm) in 6.
  const head = kind === 'item'
    ? block('item', 'item', 0, 10, 8, 7, {})
    : block('value', 'value', 0, 10, 8, 6, {})
  return withCardLook({
    ...s,
    front: {
      background: { color: DEFAULT_COLOURS.background, picture: null, fit: 'cover' },
      blocks: [
        block('logo', 'logo', 0, 0, 4, 6, { align: 'left' }),
        block('title', 'text', 0, 7, 8, 3, { text: 'Gift voucher', size_pt: 8, weight: 'bold' }),
        head,
        block('qr', 'qr', 8, 0, 4, 13, {}),
        block('code', 'code', 0, 17, 8, 3, {}),
        block('expiry', 'expiry', 0, 20, 8, 3, {}),
      ],
    },
    back: {
      background: { color: DEFAULT_COLOURS.background, picture: null, fit: 'cover' },
      blocks: [
        block('terms', 'terms', 0, 0, 12, 15, {}),
        block('valid_at', 'valid_at', 0, 16, 12, 3, {}),
        block('number', 'number', 0, 20, 12, 3, {}),
      ],
    },
  }, look)
}

const LOOK_FIELDS = ['ink_color', 'accent_color', 'font_heading', 'font_body']

/**
 * A card in other colours and fonts: look = { background, ink_color,
 * accent_color, font_heading, font_body }, any of them left out stays. Each
 * face keeps its picture, and a block its own colour and font.
 */
export function withCardLook(layout, look) {
  if (!look) return layout
  const face = f => (f && look.background ? { ...f, background: { ...f.background, color: look.background } } : f)
  return {
    ...layout,
    ...Object.fromEntries(LOOK_FIELDS.filter(k => look[k]).map(k => [k, look[k]])),
    front: face(layout.front), back: face(layout.back),
  }
}

/** The colours and fonts a card is in (withCardLook()'s shape), its front's background with them. */
export const cardLook = layout => ({ ...Object.fromEntries(LOOK_FIELDS.map(k => [k, layout[k]])), background: layout.front?.background?.color })

/** A new block's size in whole cells of the layout's grid. */
export function newBlockSize(type, layout) {
  const g = cardGeometry(layout)
  const [w, h] = BLOCK_SIZE_MM[type] || [30, 6]
  return {
    w: Math.min(g.cols, Math.max(1, Math.round(w / g.colMm))),
    h: Math.min(g.rows, Math.max(1, Math.round(h / g.rowMm))),
  }
}

/**
 * The layout with new page settings (`next`: size, orientation, margin,
 * grid, bleed, fonts, colours), each block kept where it was in mm and moved
 * back inside a smaller card.
 */
export function regridLayout(layout, next) {
  const from = normaliseVoucherLayout(layout)
  const to = normaliseVoucherLayout({ ...from, ...next, front: from.front, back: from.back })
  const gf = cardGeometry(from)
  const gt = cardGeometry(to)
  const move = b => {
    const box = blockBox(b, gf)
    return clampToGrid({
      ...b,
      x: Math.round(box.left / gt.colMm), y: Math.round(box.top / gt.rowMm),
      w: Math.max(1, Math.round(box.width / gt.colMm)), h: Math.max(1, Math.round(box.height / gt.rowMm)),
    }, gt)
  }
  const face = f => f && { ...f, blocks: f.blocks.map(move) }
  return { ...to, front: face(from.front), back: face(from.back) }
}

const PAGE_KEYS = ['size', 'orientation', 'margin_mm', 'cols', 'row_mm', 'bleed_mm']

/**
 * The standard card's back (the terms, where it can be used, the number) on
 * this layout's page and grid: each block kept at its place in mm and moved
 * inside a smaller card, as Page setup moves blocks (regridLayout()). The
 * designer's Add a back starts from it, so its blocks are never off the card.
 */
export function standardBack(layout, kind = 'money') {
  const l = normaliseVoucherLayout(layout, kind)
  const page = Object.fromEntries(PAGE_KEYS.map(k => [k, l[k]]))
  return regridLayout(defaultVoucherLayout(kind), page).back
}

// Two layouts the same, whatever the order of their keys.
const canon = v => (Array.isArray(v) ? '[' + v.map(canon).join(',') + ']'
  : isObj(v) ? '{' + Object.keys(v).sort().map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}'
    : JSON.stringify(v))

/**
 * Every standard card a kind has had, the current one first (D1 third
 * fixes): a design stores its standard card in full, so one made before a
 * standard changed still holds the old one. Before the D1 second fixes the
 * standard item card's What it buys was 8 x 6 (now 8 x 7). A change to a
 * standard card adds the card it replaces here.
 */
export function standardLayouts(kind = 'money') {
  const now = defaultVoucherLayout(kind)
  const withHead = patch => ({ ...now, front: { ...now.front, blocks: now.front.blocks.map(b => (b.type === HEADLINE[kind] ? { ...b, ...patch } : b)) } })
  return kind === 'item' ? [now, withHead({ h: 6 })] : [now]
}

/** Whether a card is one of its kind's standard cards (standardLayouts()), in any colours and fonts: never designed. */
export function isStandardLayout(layout, kind = 'money') {
  const own = normaliseVoucherLayout(layout, kind)
  const c = canon(own), look = cardLook(own)
  return standardLayouts(kind).some(l => canon(withCardLook(l, look)) === c)
}

/**
 * The card for a design whose kind changes from `from` to `to`. A card still
 * a standard card of the old kind (never designed; isStandardLayout(), the
 * current standard or one before it) becomes the new kind's standard card, in
 * the same colours and fonts;
 * on a designed card, each face's headline block follows the kind (a Value
 * block becomes What it buys on an item design, and back), keeping its place
 * and look, unless the face already has the new kind's. saveDesign() runs it
 * on every kind change, so an item voucher never keeps a money card that
 * shows a price and not what it buys.
 */
export function layoutForKind(layout, from, to) {
  const l = normaliseVoucherLayout(layout, from)
  if (from === to || !HEADLINE[from] || !HEADLINE[to]) return l
  if (isStandardLayout(l, from)) return defaultVoucherLayout(to, cardLook(l))
  const was = HEADLINE[from]
  const now = HEADLINE[to]
  const face = f => {
    if (!f || f.blocks.some(b => b.type === now)) return f
    return { ...f, blocks: f.blocks.map(b => (b.type === was ? { ...b, type: now, opts: normaliseOpts(now, b.opts) } : b)) }
  }
  return { ...l, front: face(l.front), back: face(l.back) }
}

/** Every font a layout uses, for its Google Fonts stylesheet. */
export function layoutFonts(layout) {
  const l = normaliseVoucherLayout(layout)
  const out = new Set([l.font_body, l.font_heading])
  for (const f of [l.front, l.back]) for (const b of f?.blocks || []) if (b.opts.font) out.add(b.opts.font)
  return [...out]
}

export function layoutFontsUrl(layout) { return googleFontsUrl(layoutFonts(layout)) }

/** Every picture a layout shows: [{ face, block_id (null for the background), picture }]. */
export function layoutPictures(layout) {
  const l = normaliseVoucherLayout(layout)
  const out = []
  for (const which of FACES) {
    const f = l[which]
    if (!f) continue
    if (f.background.picture) out.push({ face: which, block_id: null, picture: f.background.picture })
    for (const b of f.blocks) if (b.type === 'image' && b.opts.picture) out.push({ face: which, block_id: b.id, picture: b.opts.picture })
  }
  return out
}

/** The layout with each picture replaced by fn(picture): the API sets each address from the Media library. */
export function mapPictures(layout, fn) {
  const l = normaliseVoucherLayout(layout)
  const face = f => f && {
    ...f,
    background: { ...f.background, picture: f.background.picture ? fn(f.background.picture) : null },
    blocks: f.blocks.map(b => (b.type === 'image' && b.opts.picture ? { ...b, opts: { ...b.opts, picture: fn(b.opts.picture) } } : b)),
  }
  return { ...l, front: face(l.front), back: face(l.back) }
}

/**
 * Where one card draws each picture, for a print file to size it (V4
 * review fixes, services/voucherPrint.js): for each address, the largest
 * box it is drawn in, in mm, and how many times one card draws it, front
 * and back. A background that covers fills the sheet with the layout's
 * bleed, one fitted inside the trimmed card; an image block and a logo
 * block their own box (logo_url: the brand's logo, which every logo block
 * draws). A picture the card doesn't draw isn't listed.
 *   [{ url, w_mm, h_mm, draws }]
 */
export function pictureBoxes(layout, { logo_url = null } = {}) {
  const l = normaliseVoucherLayout(layout)
  const g = cardGeometry(l)
  const out = new Map()
  const add = (url, w, h) => {
    if (!url) return
    const had = out.get(url)
    out.set(url, had
      ? { url, w_mm: Math.max(had.w_mm, w), h_mm: Math.max(had.h_mm, h), draws: had.draws + 1 }
      : { url, w_mm: w, h_mm: h, draws: 1 })
  }
  for (const which of FACES) {
    const f = l[which]
    if (!f) continue
    const p = f.background.picture
    if (p) {
      if (f.background.fit === 'contain') add(p.url, g.pageW, g.pageH)
      else add(p.url, g.pageW + 2 * g.bleed, g.pageH + 2 * g.bleed)
    }
    for (const b of f.blocks) {
      const box = blockBox(b, g)
      if (b.type === 'image' && b.opts.picture) add(b.opts.picture.url, box.width, box.height)
      else if (b.type === 'logo' && logo_url) add(logo_url, box.width, box.height)
    }
  }
  return [...out.values()]
}

// ── The words on a card ─────────────────────────────────────────────────────

function validAtWords(venueIds, venues) {
  if (venueIds == null) return 'all our venues'
  const names = (venues || []).filter(v => venueIds.includes(v.id)).map(v => v.name)
  if (!names.length) return ''
  return names.length === 1 ? names[0] : names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]
}

const plainCode = c => String(c || '').toUpperCase().replace(/[\s-]/g, '')

/**
 * The words a real voucher's card shows. voucher is a vouchers row with its
 * code unsealed (voucher.code, by the caller); design its design; site
 * { name, logo_url, venues: [{ id, name }], terms }. tz words the expiry on
 * the selling venue's calendar. A printed card not sold yet (status
 * inactive: its face_value_pence is the column's 0) shows no value, since the
 * till sets it at the sale (D24), unless value_pence gives its batch's fixed
 * value (V4).
 */
export function contextFor(voucher, design = null, site = {}, { tz = 'Europe/London', value_pence = null } = {}) {
  const v = voucher || {}
  const kind = v.kind || design?.kind || 'money'
  const product = normaliseProduct(design?.product, kind)
  const rules = isObj(v.rules) ? v.rules : {}
  const code = plainCode(v.code)
  const pence = v.status === 'inactive' ? value_pence : v.face_value_pence
  return {
    sample: false,
    kind,
    value: Number(pence) > 0 ? moneyShort(Number(pence)) : '',
    item: kind === 'item' ? (rules.item?.label || product.item?.label || rules.name || design?.name || '') : '',
    code: code ? formatCode(code) : '',
    qr: code ? qrText(code) : '',
    number: v.voucher_no || '',
    expiry: v.expires_at ? dayText(v.expires_at, tz) : '',
    months: rules.validity_months || product.validity_months,
    recipient: v.recipient_name || '',
    from: v.from_name || v.buyer_name || '',
    message: v.message || '',
    valid_at: validAtWords('venue_ids' in rules ? rules.venue_ids : product.venue_ids, site?.venues),
    terms: rules.terms || product.terms || site?.terms || DEFAULT_VOUCHER_TERMS,
    brand: { name: site?.name || '', logo_url: site?.logo_url || null },
  }
}

/**
 * The words for the designer and proofs: the real brand, the design's own
 * value (the amount picked, else its first amount or an item voucher's
 * price, else the lowest typed amount; a design with none of these yet shows
 * SAMPLE_PENCE, £50, as a stand-in), a sample code that is never a voucher,
 * sample names, marked Sample. amount_from says which: picked | first |
 * lowest | stand_in, so the design editor's caption and the designer can say
 * when the £50 is only standing in.
 */
export function sampleContext(design, site = {}, { amount = null, at = new Date(), tz = 'Europe/London' } = {}) {
  const kind = design?.kind || 'money'
  const product = normaliseProduct(design?.product, kind)
  const [pence, from] = amount != null ? [amount, 'picked']
    : product.amounts[0] != null ? [product.amounts[0], 'first']
      : product.open?.min != null ? [product.open.min, 'lowest']
        : [SAMPLE_PENCE, 'stand_in']
  const months = product.validity_months
  return {
    sample: true,
    amount_from: from,
    kind,
    value: moneyShort(pence),
    item: kind === 'item' ? (product.item?.label || design?.name || 'Afternoon tea for two') : '',
    code: formatCode(SAMPLE_CODE),
    qr: qrText(SAMPLE_CODE),
    number: SAMPLE_NUMBER,
    expiry: dayText(expiryFor({ validity_months: months }, at, null, { tz }), tz),
    months,
    recipient: 'Sam',
    from: 'Alex',
    message: 'Happy birthday! Have a lovely meal on us.',
    valid_at: validAtWords(product.venue_ids, site?.venues),
    terms: product.terms || site?.terms || DEFAULT_VOUCHER_TERMS,
    brand: { name: site?.name || '', logo_url: site?.logo_url || null },
  }
}

/** How cardAmounts() names where an amount comes from, after the amount ("£1,000, one of its amounts"). */
export const CARD_AMOUNT_WORDS = {
  amount: 'one of its amounts',
  open_max: 'the most a guest can choose',
  open_pence: 'an amount a guest can type',
  price: 'its price',
  stand_in: 'the sample amount',
}

/**
 * Every amount a card's value can show (D1), so the designer can check
 * each fits its block at the size chosen, not only the sample: each fixed
 * amount, and for an open amount its highest and the longest amount a
 * guest can type below it (£199.99 under £200, wider than £200); an item
 * design's price; SAMPLE_PENCE for a design with no amount yet. A printed
 * card is sold at one of these (or shows none until it is). Highest first.
 *   [{ pence, words, from }]  from: amount | open_max | open_pence | price | stand_in
 */
export function cardAmounts(design) {
  const kind = design?.kind || 'money'
  const p = normaliseProduct(design?.product, kind)
  const out = new Map()
  const add = (pence, from) => { if (Number.isInteger(pence) && pence > 0 && !out.has(pence)) out.set(pence, { pence, words: moneyShort(pence), from }) }
  if (kind === 'item') add(p.amounts[0], 'price')
  else {
    for (const a of p.amounts) add(a, 'amount')
    if (p.open) {
      add(p.open.max, 'open_max')
      if (p.open.max % 100 === 0 && p.open.max - 1 >= p.open.min) add(p.open.max - 1, 'open_pence')
    }
  }
  if (!out.size) add(SAMPLE_PENCE, 'stand_in')
  return [...out.values()].sort((a, b) => b.pence - a.pence)
}

/**
 * What the designer's fit check measures for one block (D1 review fixes):
 * each thing it can show, as renderBlockInner() draws it on a proof. A
 * value, or a text block with {value}: every cardAmounts() amount, highest
 * first, each naming itself (words, from); then its sample, unless it is
 * one of them (a value's sample named by its own words). Any other block
 * with words: its sample. The same html once; a block with no words (a
 * picture, the QR, a line), none.
 *   [{ html, words, from }]
 */
export function fitTexts(b, ctx = {}, amounts = []) {
  if (!SIZED.has(b?.type)) return []
  const out = []
  const add = (html, words, from) => { if (html && !out.some(t => t.html === html)) out.push({ html, words, from }) }
  const amountShows = b.type === 'value' || (b.type === 'text' && typeof b.opts?.text === 'string' && b.opts.text.includes('{value}'))
  if (amountShows) for (const a of amounts) add(renderBlockInner(b, { ...ctx, value: a.words }, { proof: true }), a.words, a.from)
  add(renderBlockInner(b, ctx, { proof: true }), b.type === 'value' ? (ctx.value || null) : null, null)
  return out
}

/**
 * The designer's fit check for one block (D1; measured, never estimated,
 * since the review fixes): whether every text it can show (fitTexts())
 * fits it at its size; the smallest block that holds them all, in whole
 * grid squares, never smaller than it is; and the largest listed size that
 * fits the block as it is, so nothing else on the card moves. A value is
 * judged on one line, as a wrapped amount reads wrong. Every answer comes
 * from `measure`, the designer's copy of the block drawn as the card draws
 * it:
 *   measure(html, { pt, w, h, one_line }) -> { across, down, width, height }
 *     the words at pt in a block w x h grid squares (on one line when asked):
 *     whether they run over across or down (the red line's test; on one line,
 *     across also when the card, which lets words wrap, would split them) and
 *     the mm they take (at least the box's).
 * The smallest block (D1 second fixes): every width from the block's own to
 * the grid's columns, each with the fewest rows that hold every text, so
 * words that wrap are tried wider too (fewer lines) before the card is said
 * to have no room. Each is judged where the designer puts it (clampToGrid():
 * at the block's place, moved back onto the card if it would run off) against
 * `others`, the face's other blocks in grid squares (D1 third fixes): first a
 * block that covers none of them, then the fewest squares, then one that keeps
 * the block's place (doesn't run off the card from where it is), then the
 * narrower. Only when no block that covers nothing holds the words is one that
 * covers others offered (covers: true; the designer then shows them with the
 * orange outline). A taller block at the same width only covers more, so the
 * fewest rows at each width is the one to judge. A value cut only at the
 * bottom keeps its columns: wider is never fewer squares for one line, and
 * covers at least as much.
 * g is cardGeometry(layout). With { search: false } (a block being dragged)
 * only ok, words, from, one_line and across are worked out.
 *   -> { ok: true }
 *    | { ok: false, words, from, one_line, across, need: { w, h } | null, covers, can, fit_pt }
 *   words, from: the amount that runs furthest over (null: the block's own words), one
 *   that runs off the side named first among equals; across: those words run off the
 *   side (on one line: the card would cut or split them), else they are only too tall;
 *   need: null and can false when no block on the card holds them; covers: the block
 *   need gives covers another block on the face; fit_pt: null when no listed size fits.
 */
export function blockFit(b, texts, g, measure, { sizes = TEXT_SIZES_PT, search = true, others = [] } = {}) {
  const one_line = b.type === 'value'
  const pt = blockSizePt(b)
  const seen = new Map()
  const at = (i, size, w, h) => {
    const k = i + '|' + size + '|' + w + '|' + h
    if (!seen.has(k)) seen.set(k, measure(texts[i].html, { pt: size, w, h, one_line }))
    return seen.get(k)
  }
  const runsOver = r => r.across || r.down
  const all = texts.map((t, i) => i)
  const box = blockBox(b, g)
  const now = i => at(i, pt, b.w, b.h)
  const by = r => Math.max(r.width - box.width, r.height - box.height)
  const over = all.filter(i => runsOver(now(i))).sort((x, y) => by(now(y)) - by(now(x)) || (now(y).across ? 1 : 0) - (now(x).across ? 1 : 0))
  if (!over.length) return { ok: true }
  const named = over.find(i => texts[i].words)
  const out = {
    ok: false, words: named == null ? null : texts[named].words, from: named == null ? null : texts[named].from, one_line,
    across: !!now(named ?? over[0]).across,
  }
  if (!search) return out

  // The fewest grid squares that hold `mm`, a first guess the measure then settles either way.
  const cells = (mm, cell) => Math.max(1, Math.ceil(mm / cell - 1e-6))
  const fits = (w, h) => all.every(i => !runsOver(at(i, pt, w, h)))
  // At width w, the fewest rows from the block's own that hold every text, or null when no height on the card does.
  const rowsAt = w => {
    let h = Math.min(g.rows, Math.max(b.h, cells(Math.max(...all.map(i => at(i, pt, w, b.h).height)), g.rowMm)))
    while (h > b.h && fits(w, h - 1)) h--
    while (h <= g.rows && !fits(w, h)) h++
    return h <= g.rows ? h : null
  }
  const keeps = c => b.x + c.w <= g.cols && b.y + c.h <= g.rows
  // Where the designer puts a block w x h (clampToGrid()), and whether it covers another block on the face.
  // A scratch-off panel is meant to sit over the code and the QR, as the overlap outline and qrContrast()
  // treat it: it covers nothing and nothing covers it here (D1 follow-ups).
  const near = b.type === 'panel' ? [] : (others || []).filter(o => o && o.id !== b.id && o.type !== 'panel')
  const covers = (w, h) => {
    const x = Math.min(Math.max(0, b.x), g.cols - w)
    const y = Math.min(Math.max(0, b.y), g.rows - h)
    return near.some(o => o.x < x + w && x < o.x + o.w && o.y < y + h && y < o.y + o.h)
  }
  const area = c => c.w * c.h
  const better = (c, d) => !d || (c.covers !== d.covers ? !c.covers
    : area(c) !== area(d) ? area(c) < area(d)
      : keeps(c) && !keeps(d))                            // equal squares: the narrower, found first, stays
  let best = null
  for (let w = b.w; w <= g.cols; w++) {
    // Every block at this width has b.h rows or more and covers what w x b.h at the block's own rows does.
    const clear = !covers(w, b.h)
    if (best && w * b.h > area(best) && (!best.covers || !clear)) {
      if (!best.covers) break                             // the best covers nothing and nothing wider has fewer squares
      continue                                            // more squares than the best, and it can't cover nothing
    }
    if (best && !best.covers && !clear) continue          // a block that covers nothing is already found
    if (all.some(i => at(i, pt, w, b.h).across)) continue // words still run off the side at this width
    const h = rowsAt(w)
    if (h == null) continue
    const c = { w, h, covers: covers(w, h) }
    if (better(c, best)) best = c
  }
  out.need = best && { w: best.w, h: best.h }
  out.covers = !!best?.covers
  out.can = !!best
  // The largest listed size every text fits at, the worst first so a size that fails is told at once.
  const order = [...over, ...all.filter(i => !over.includes(i))]
  out.fit_pt = [...sizes].filter(s => s < pt).sort((x, y) => y - x).find(s => order.every(i => !runsOver(at(i, s, b.w, b.h)))) ?? null
  return out
}

/** What the shop's live face says for a name not typed yet (shopContext()). */
export const SHOP_STAND_INS = Object.freeze({ recipient: 'their name', from: 'your name' })

/**
 * The words for the website shop's live face as the buyer fills the form in,
 * and for the page builder's sample of the shop block (gift vouchers step
 * W2): sampleContext() with the people as the sale will store them, so the
 * face shows what the voucher will (contextFor()): a gift to `recipient`,
 * from `from` or else the buyer; a voucher for the buyer has no recipient
 * and is from the buyer, with no message. A name not typed yet reads as
 * SHOP_STAND_INS ("their name", "your name"), so a card's text block ("For
 * {recipient}") never shows a gap. A gift sent later (deliver_on,
 * YYYY-MM-DD, at `hour` on the selling venue's calendar) runs from that day
 * (D1). Always a sample: the Sample mark and SAMPLE_CODE, which no till or
 * look-up takes (the real code is only emailed). Draw it with
 * renderFaceHtml(..., { shop: true }) so a scratch-off panel isn't drawn, as
 * on a real voucher. Names and the message are cut to what a sale keeps.
 */
export function shopContext(design, site = {}, {
  amount = null, for_me = false, recipient = '', from = '', buyer = '', message = '', deliver_on = null, hour = 9,
  at = new Date(), tz = 'Europe/London',
} = {}) {
  const ctx = sampleContext(design, site, { amount: design?.kind === 'item' ? null : amount, at, tz })
  const clean = (v, max) => String(v ?? '').trim().slice(0, max)
  const start = !for_me && /^\d{4}-\d{2}-\d{2}$/.test(String(deliver_on || '')) ? deliverAt(deliver_on, hour, tz) : null
  return {
    ...ctx,
    recipient: for_me ? '' : (clean(recipient, NAME_MAX) || SHOP_STAND_INS.recipient),
    from: (for_me ? '' : clean(from, NAME_MAX)) || clean(buyer, NAME_MAX) || SHOP_STAND_INS.from,
    message: for_me ? '' : clean(message, MESSAGE_MAX),
    expiry: dayText(expiryFor({ validity_months: ctx.months }, at, start, { tz }), tz),
  }
}

/**
 * The words' colour on the shop's buttons and pressed chips of colour `hex`
 * (#rrggbb): inkOn() (colour.js), #111111 or #ffffff, whichever reads better;
 * #ffffff on anything that isn't a colour code. One rule for the site's block
 * (views/site/blocks/voucher_shop.eta, --mvch-on-primary, through
 * siteRenderer.js's it.siteBlocks) and the page builder's canvas
 * (canvas/voucherBlocks.jsx, on the theme colour it paints), so a pale
 * Buttons colour previews as it shows (W2 review fixes).
 */
export function shopInk(hex) {
  return isHex(hex) ? inkOn(hex) : '#ffffff'
}

function placeholderWords(key, ctx) {
  if (key === 'expiry') return ctx.expiry || (ctx.months ? ctx.months + ' months from purchase' : '')
  return ctx[key] || ''
}

/** A text block's words with its placeholders filled in, escaped, line breaks kept. */
export function fillPlaceholders(text, ctx = {}) {
  const re = new RegExp('\\{(' + PLACEHOLDERS.join('|') + ')\\}', 'g')
  return esc(text).replace(re, (_, key) => esc(placeholderWords(key, ctx))).replace(/\r?\n/g, '<br>')
}

// ── Drawing ─────────────────────────────────────────────────────────────────

/** The face's own box: the trim, or the sheet with its bleed round it. */
export function faceStyle(layout, which = 'front', { bleed = false } = {}) {
  const l = normaliseVoucherLayout(layout)
  const g = cardGeometry(l)
  const f = (which === 'back' ? l.back : l.front) || l.front
  const b = bleed ? g.bleed : 0
  return {
    width: mm(g.pageW + 2 * b), height: mm(g.pageH + 2 * b),
    'background-color': f.background.color,
    '--vl-ink': l.ink_color, '--vl-accent': l.accent_color,
    '--vl-body': fontStack(l.font_body), '--vl-heading': fontStack(l.font_heading),
  }
}

/** The content area (inside the margin) on the face, shifted by the bleed when it is drawn. */
export function contentStyle(layout, { bleed = false } = {}) {
  const g = cardGeometry(layout)
  const b = bleed ? g.bleed : 0
  return { left: mm(b + g.contentLeft), top: mm(b + g.contentTop), width: mm(g.contentW), height: mm(g.contentH) }
}

/** A block's place in the content area and its text look. */
export function blockStyle(b, layout) {
  const g = cardGeometry(layout)
  const box = blockBox(b, g)
  const o = b.opts || {}
  const look = LOOK[b.type] || {}
  const s = { left: mm(box.left), top: mm(box.top), width: mm(box.width), height: mm(box.height) }
  if (TEXTUAL.has(b.type)) {
    s['font-size'] = (o.size_pt ?? look.pt ?? 9) + 'pt'
    s['font-family'] = isCardFontName(o.font) ? fontStack(o.font) : look.mono ? MONO : look.heading ? 'var(--vl-heading)' : 'var(--vl-body)'
    s['font-weight'] = (o.weight || (look.bold ? 'bold' : 'normal')) === 'bold' ? '700' : '400'
    s.color = isHex(o.color) ? o.color : look.accent ? 'var(--vl-accent)' : 'var(--vl-ink)'
    s['text-align'] = ALIGNS.includes(o.align) ? o.align : 'left'
  } else if (b.type === 'panel') {
    s['font-size'] = (o.size_pt ?? look.pt ?? 9) + 'pt'
  }
  if (b.type === 'line' || b.type === 'qr') s.color = isHex(o.color) ? o.color : b.type === 'qr' ? '#000000' : 'var(--vl-accent)'
  return s
}

// ── The QR's colours and whether it scans (D1) ─────────────────────────────

/** A QR block's code colour: its own, else black. */
export const qrDark = o => (isHex(o?.color) ? o.color.toLowerCase() : '#000000')

/** A QR block's background: its own colour, 'transparent' (the card shows through), else white. */
export function qrLight(o) {
  if (o?.background === QR_CLEAR) return QR_CLEAR
  return isHex(o?.background) ? o.background.toLowerCase() : '#ffffff'
}

// The blocks a block overlaps on its face, by the order they are drawn (renderFaceHtml(); the
// designer adds and duplicates at the end): under it (before) and over it (after). A block not
// on the face is judged as drawn last; scratch-off panels are left out (drawn only on proofs,
// and meant to sit over the code). qrContrast() and pictureBehind() read it.
function blocksAround(b, face) {
  const all = face?.blocks || []
  const at = all.findIndex(x => x === b || (b?.id != null && x.id === b.id))
  const over = x => x.x < b.x + b.w && b.x < x.x + x.w && x.y < b.y + b.h && b.y < x.y + x.h
  const near = list => list.filter(x => x !== b && x.id !== b?.id && x.type !== 'panel' && over(x))
  return { under: near(at < 0 ? all : all.slice(0, at)), above: near(at < 0 ? [] : all.slice(at + 1)) }
}
const isPicture = x => PICTURE_TYPES.includes(x.type)

// A colour's relative luminance (WCAG 2), 0 black to 1 white.
function luminance(hex) {
  const n = parseInt(hex.slice(1), 16)
  const ch = c => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4 }
  return 0.2126 * ch(n >> 16) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255)
}

/** The contrast ratio of two #rrggbb colours (WCAG 2): 1 (the same) to 21 (black on white). */
export function contrastRatio(a, b) {
  if (!isHex(a) || !isHex(b)) return null
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const QR_WORDS = {
  picture: 'A picture is behind the code, so the designer can\'t tell whether phones and tills will read it. Give the code a background colour, or check a printed proof with a phone.',
  covered: 'Another block overlaps the code. Keep the space round it clear, or phones and tills may not read it.',
  inverted: 'The code is lighter than what is behind it. Many phones and tills can\'t read a code lighter than its background: make the code the darker colour.',
}

/**
 * Whether a QR block will scan, judged on its face (D1): the code's colour
 * against what it sits on, its own background or, for a transparent one, the
 * face's background colour. Blocks are drawn in their order
 * (renderFaceHtml(); the designer adds and duplicates at the end), so a
 * block before the code is under it and one after it is over it (D1 review
 * fixes). A picture behind a see-through code (the face's, or an image or
 * logo block before it) can't be judged; a block drawn over the code, or
 * words under a see-through one, may cover the code or its margin. Under its
 * own square, a block is hidden and harms nothing. The designer warns with
 * these words; a save is never refused for them.
 *   { dark, behind (null under a picture), ratio, problems: [{ code, words }] }
 *   codes: picture, covered, inverted (a light code on a darker background), low (under QR_MIN_CONTRAST)
 */
export function qrContrast(b, face) {
  const o = b?.opts || {}
  const dark = qrDark(o)
  const light = qrLight(o)
  const { under, above } = blocksAround(b, face)
  const problems = []
  let behind = light
  if (light === QR_CLEAR) {
    const pictureUnder = !!face?.background?.picture || under.some(isPicture)
    behind = pictureUnder ? null : hexOr(face?.background?.color, DEFAULT_COLOURS.background)
    if (pictureUnder) problems.push({ code: 'picture', words: QR_WORDS.picture })
  }
  if (above.length || (light === QR_CLEAR && under.some(x => !isPicture(x)))) problems.push({ code: 'covered', words: QR_WORDS.covered })
  const ratio = behind ? contrastRatio(dark, behind) : null
  if (behind && luminance(dark) > luminance(behind)) problems.push({ code: 'inverted', words: QR_WORDS.inverted })
  if (ratio != null && ratio < QR_MIN_CONTRAST) {
    problems.push({
      code: 'low',
      words: 'The code and what is behind it are too close in colour (' + (Math.floor(ratio * 10) / 10) + ' to 1). Phones and tills may not read it: make the code darker or what is behind it lighter, to ' + QR_MIN_CONTRAST + ' to 1 or more.',
    })
  }
  return { dark, behind, ratio: ratio == null ? null : Math.round(ratio * 100) / 100, problems }
}

// ── A JPG's own background on the card (D2 review fixes) ───────────────────

/** A picture saved as a JPG, by its address (the Media library keeps a JPG upload as .jpg): it can't hold see-through parts. */
export const isJpgUrl = url => /\.jpe?g(?:[?#]|$)/i.test(String(url || ''))

// How the designer reads a picture's edge (pictureEdge()): a channel within EDGE_NEAR of the
// edge's middle colour is that colour (a JPG's noise), EDGE_PLAIN of the edge must be it for a
// plain background (a cut-out cropped through by Fill and crop still has most of its edge plain),
// a pixel under EDGE_SOLID alpha is see-through, and two colours within SAME_COLOUR on every
// channel read as one (a JPG's white #fefefe on a #ffffff card).
export const EDGE_NEAR = 24
// The size the designer reads a picture at for pictureEdge() (D2 follow-ups): EDGE_READ_PX on its
// longer side, but at least EDGE_READ_SHORT_PX on its shorter (a wide wordmark read at 160 x 16
// smeared its letters into the edge and read as a photo), never wider than EDGE_READ_MAX_PX and never
// bigger than the picture itself.
export const EDGE_READ_PX = 160
export const EDGE_READ_SHORT_PX = 64
export const EDGE_READ_MAX_PX = 1024
/** The size to read a picture of naturalWidth x naturalHeight at: { width, height }, each at least 1. */
export function edgeReadSize(w, h) {
  const W = Math.max(1, Number(w) || 1), H = Math.max(1, Number(h) || 1)
  const long = Math.max(W, H), short = Math.min(W, H)
  const s = Math.min(1, EDGE_READ_MAX_PX / long, Math.max(EDGE_READ_PX / long, EDGE_READ_SHORT_PX / short))
  return { width: Math.max(1, Math.round(W * s)), height: Math.max(1, Math.round(H * s)) }
}
export const EDGE_PLAIN = 0.75
export const EDGE_SOLID = 250
export const SAME_COLOUR = 6

/**
 * The part of a picture a box shows, in the picture's own pixels (D2 review
 * fixes): all of it for Fit inside (contain), and for Fill and crop (cover)
 * the middle band the box crops it to, left, centred or right as the block
 * is aligned (imgHtml()'s object-position; always centred top to bottom).
 *   picture { width, height } (pixels), box { width, height } (any unit), fit, align
 *   → { x, y, w, h }
 */
export function pictureCrop(picture, box, fit = 'cover', align = 'center') {
  const W = Number(picture?.width) || 0
  const H = Number(picture?.height) || 0
  const bw = Number(box?.width) || 0
  const bh = Number(box?.height) || 0
  if (fit === 'contain' || !(W > 0 && H > 0 && bw > 0 && bh > 0)) return { x: 0, y: 0, w: W, h: H }
  const s = Math.max(bw / W, bh / H)
  const w = Math.min(W, bw / s)
  const h = Math.min(H, bh / s)
  const x = align === 'left' ? 0 : align === 'right' ? W - w : (W - w) / 2
  return { x, y: (H - h) / 2, w, h }
}

/**
 * What a picture's edge is, from its pixels (D2 review fixes; the designer
 * reads them from a small copy of the picture): the outermost pixels of the
 * part a box shows (crop, pictureCrop()).
 *   '#rrggbb'  one plain, solid colour (EDGE_PLAIN of them): a picture with
 *              its own plain background, such as a logo saved on white
 *   'clear'    more than 1 - EDGE_PLAIN see-through: a PNG cut-out shows the card round it
 *   'mixed'    a photo running to its edges: no plain background to show as a box
 *   null       nothing to read
 * pixels { data (RGBA, 4 bytes a pixel, rows top to bottom), width, height }
 */
export function pictureEdge(pixels, crop = null) {
  const W = Number(pixels?.width) || 0
  const H = Number(pixels?.height) || 0
  const data = pixels?.data
  if (!(W > 0 && H > 0) || !data || data.length < W * H * 4) return null
  const c = crop || { x: 0, y: 0, w: W, h: H }
  const x0 = Math.max(0, Math.min(W - 1, Math.floor(c.x)))
  const y0 = Math.max(0, Math.min(H - 1, Math.floor(c.y)))
  const x1 = Math.max(x0, Math.min(W - 1, Math.ceil(c.x + c.w) - 1))
  const y1 = Math.max(y0, Math.min(H - 1, Math.ceil(c.y + c.h) - 1))
  const ring = []
  const take = (x, y) => ring.push((y * W + x) * 4)
  for (let x = x0; x <= x1; x++) { take(x, y0); if (y1 > y0) take(x, y1) }
  for (let y = y0 + 1; y < y1; y++) { take(x0, y); if (x1 > x0) take(x1, y) }
  const solid = ring.filter(i => data[i + 3] >= EDGE_SOLID)
  if (solid.length < ring.length * EDGE_PLAIN) return 'clear'
  // The middle value of each channel: a logo that touches the edge in a place or two doesn't move it.
  const mid = [0, 1, 2].map(k => {
    const v = solid.map(i => data[i + k]).sort((a, b) => a - b)
    return v[Math.floor(v.length / 2)]
  })
  const near = solid.filter(i => [0, 1, 2].every(k => Math.abs(data[i + k] - mid[k]) <= EDGE_NEAR)).length
  if (near < ring.length * EDGE_PLAIN) return 'mixed'
  return '#' + mid.map(v => v.toString(16).padStart(2, '0')).join('')
}

/**
 * What a picture sits on (D2 review fixes): for the face's background
 * picture (no block) the face's colour; for a picture or logo block, a
 * picture when one is under it (the face's background picture, or a picture
 * or logo block before it in the drawing order, as qrContrast() judges a
 * see-through code), else the face's colour. '#rrggbb' or 'picture'.
 */
export function pictureBehind(face, b = null) {
  const colour = hexOr(face?.background?.color, DEFAULT_COLOURS.background)
  if (!b) return colour
  return face?.background?.picture || blocksAround(b, face).under.some(isPicture) ? 'picture' : colour
}

// Two colours the eye takes for one: every channel within SAME_COLOUR.
const sameColour = (a, b) => isHex(a) && isHex(b) && [1, 3, 5].every(i => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) <= SAME_COLOUR)

/**
 * Whether a JPG shows its own background as a box on the card, for the
 * designer's note (D2 review fixes; D2 said so of every JPG). A JPG has no
 * see-through parts, but its background is a box only where something else
 * shows round it:
 *   - never for a face's background picture set to Fill the card (fit
 *     cover): it covers the sheet and its bleed (backgroundHtml()), so a
 *     photo that fills the card has no box anywhere;
 *   - for Fit inside, a Picture block or the logo, when the edge the card
 *     shows (pictureEdge()) is one plain colour and what is behind it
 *     (pictureBehind()) isn't that colour: a picture behind always, else
 *     the card's colour (a white-backed logo on a white card shows none);
 *   - never for a photo that runs to its edges ('mixed'): it has no plain
 *     background to show.
 * where 'background' | 'image' | 'logo'; edge left out (or null: the
 * designer couldn't read the picture) answers whether a box may show.
 *   → null, or { sure, edge, behind } (sure: the edge was read and differs)
 */
export function pictureBox({ url, where = 'image', fit, behind, edge } = {}) {
  if (!isJpgUrl(url)) return null
  if (where === 'background' && fit !== 'contain') return null
  if (edge == null) return { sure: false, edge: null, behind }
  if (!isHex(edge)) return null
  if (behind !== 'picture' && sameColour(edge, behind)) return null
  return { sure: true, edge: edge.toLowerCase(), behind }
}

export function blockClass(b) {
  return 'vl-block vl-t-' + b.type + ((LOOK[b.type] || {}).top ? ' vl-top' : '')
}

const prefixed = (b, words) => {
  const p = typeof b.opts?.prefix === 'string' ? b.opts.prefix : DEFAULT_PREFIX[b.type]
  return '<span class="vl-txt">' + (p ? esc(p) + ' ' : '') + esc(words) + '</span>'
}
const POSITION = { left: 'left center', center: 'center', right: 'right center' }

// A picture block's img: its fit, its place and how solid it is (D2: opts.opacity; nothing when solid).
function imgHtml(src, o, fallbackFit) {
  if (!src) return ''
  const fit = FITS.includes(o.fit) ? o.fit : fallbackFit
  return '<img class="vl-img" alt="" src="' + esc(src) + '" style="object-fit:' + fit + ';object-position:' + (POSITION[o.align] || 'center') + opacityCss(o.opacity) + '" />'
}

/**
 * The inside of one block, from the context. '' = nothing to show (no logo,
 * no recipient); the designer shows a placeholder there. proof draws a panel
 * (a sample, or the designer); pictures as in renderFaceHtml().
 */
export function renderBlockInner(b, ctx = {}, { pictures = null, proof = false } = {}) {
  const o = b.opts || {}
  switch (b.type) {
    case 'logo': return imgHtml(pictureSrc(ctx.brand?.logo_url, pictures), o, 'contain')
    case 'image': return imgHtml(pictureSrc(o.picture?.url, pictures), o, 'cover')
    case 'text': return o.text ? '<span class="vl-txt">' + fillPlaceholders(o.text, ctx) + '</span>' : ''
    case 'value': return ctx.value ? '<span class="vl-txt">' + esc(ctx.value) + '</span>' : ''
    case 'item': return ctx.item ? '<span class="vl-txt">' + esc(ctx.item) + '</span>' : ''
    case 'code': return ctx.code ? '<span class="vl-txt vl-code">' + (o.prefix ? esc(o.prefix) + ' ' : '') + esc(ctx.code) + '</span>' : ''
    case 'qr': {
      if (!ctx.qr) return ''
      return '<div class="vl-qr">' + qrSvg(ctx.qr, { margin: 2, dark: qrDark(o), light: qrLight(o) }) + '</div>'
    }
    case 'number': return ctx.number ? prefixed(b, ctx.number) : ''
    case 'expiry':
      if (ctx.expiry) return prefixed(b, ctx.expiry)
      return ctx.months ? '<span class="vl-txt">Valid for ' + esc(ctx.months) + ' months from purchase</span>' : ''
    case 'recipient': return ctx.recipient ? prefixed(b, ctx.recipient) : ''
    case 'from': return ctx.from ? prefixed(b, ctx.from) : ''
    case 'message': return ctx.message ? '<span class="vl-txt">' + esc(ctx.message).replace(/\r?\n/g, '<br>') + '</span>' : ''
    case 'valid_at': return ctx.valid_at ? prefixed(b, ctx.valid_at) : ''
    case 'terms': return ctx.terms ? '<span class="vl-txt">' + esc(ctx.terms).replace(/\r?\n/g, '<br>') + '</span>' : ''
    case 'line': {
      const style = LINE_STYLES.includes(o.style) ? o.style : 'thin'
      return '<div class="vl-line vl-line-' + style + (o.direction === 'down' ? ' vl-down' : '') + '"></div>'
    }
    case 'panel':
      return proof ? '<div class="vl-panel"><span>' + esc(o.text || PANEL_TEXT) + '</span></div>' : ''
    default: return ''
  }
}

/**
 * The face's background picture, placed for the face as drawn (bleed: the
 * sheet with its bleed round the trim). Fit inside (contain) fits the
 * trimmed card, so a print shop's trim never cuts it. Fill (cover) covers
 * the sheet with its bleed; drawn without the bleed, that same box sits the
 * bleed out past the edges (the face clips it), so the trimmed card shows the
 * same crop in the designer, a print shop's file and a print at home. Its
 * opacity (background.opacity, D2) fades it over the face's colour.
 */
export function backgroundHtml(face, layout, { bleed = false, pictures = null } = {}) {
  const p = face?.background?.picture
  const src = p ? pictureSrc(p.url, pictures) : ''
  if (!src) return ''
  const g = cardGeometry(layout)
  const contain = face.background.fit === 'contain'
  const edge = bleed ? g.bleed : 0
  const box = contain
    ? { left: edge, top: edge, width: g.pageW, height: g.pageH }
    : { left: edge - g.bleed, top: edge - g.bleed, width: g.pageW + 2 * g.bleed, height: g.pageH + 2 * g.bleed }
  const opacity = pictureOpacity(face.background.opacity)
  return '<img class="vl-bg" alt="" src="' + esc(src) + '" style="' + styleToString({
    left: mm(box.left), top: mm(box.top), width: mm(box.width), height: mm(box.height), 'object-fit': contain ? 'contain' : 'cover',
    ...(opacity != null ? { opacity: String(opacity / 100) } : {}),
  }) + '" />'
}

/**
 * One face of a card as HTML: its background, every block from the context,
 * and a Sample mark on a sample. bleed draws the sheet with its bleed round
 * the trim (a print shop's file); scale shrinks it for a screen; shop leaves
 * the scratch-off panels out (a print-shop file), as a real voucher always
 * does; pictures ({ url: data URI }) draws pictures from that map only, so a
 * print file fetches nothing (the QR is inline SVG). '' for a back the card
 * hasn't got.
 */
export function renderFaceHtml(layout, ctx = {}, which = 'front', { bleed = false, scale = 1, shop = false, pictures = null } = {}) {
  const l = normaliseVoucherLayout(layout, ctx.kind)
  const face = which === 'back' ? l.back : l.front
  if (!face) return ''
  const g = cardGeometry(l)
  const proof = !shop && !!ctx.sample
  let blocks = ''
  for (const b of face.blocks) {
    if (b.type === 'panel' && !proof) continue
    const inner = renderBlockInner(b, ctx, { pictures, proof })
    if (!inner) continue
    blocks += '<div class="' + blockClass(b) + '" style="' + styleToString(blockStyle(b, l)) + '"><div class="vl-inner">' + inner + '</div></div>'
  }
  const edge = bleed ? g.bleed : 0
  // Bottom right of the trim, where the standard card has room.
  const mark = ctx.sample ? '<div class="vl-sample" style="right:' + mm(edge + 1.5) + ';bottom:' + mm(edge + 1.5) + '">Sample</div>' : ''
  const style = faceStyle(l, which, { bleed })
  const s = Number(scale) > 0 ? Number(scale) : 1
  const html = '<div class="vl-face" data-face="' + (which === 'back' ? 'back' : 'front') + '" data-w="' + (g.pageW + 2 * edge) + '" data-h="' + (g.pageH + 2 * edge) + '" style="' +
    styleToString(s === 1 ? style : { ...style, transform: 'scale(' + s + ')', 'transform-origin': '0 0' }) + '">' +
    backgroundHtml(face, l, { bleed, pictures }) +
    '<div class="vl-content" style="' + styleToString(contentStyle(l, { bleed })) + '">' + blocks + '</div>' + mark + '</div>'
  if (s === 1) return html
  return '<div class="vl-scaled" style="width:' + mm((g.pageW + 2 * edge) * s) + ';height:' + mm((g.pageH + 2 * edge) * s) + '">' + html + '</div>'
}

/**
 * The scratch-off panels, for a print shop's notes: each one's face, its box
 * in mm from the trimmed card's top left corner, and the words.
 */
export function panelNotes(layout) {
  const l = normaliseVoucherLayout(layout)
  const g = cardGeometry(l)
  const r = n => Math.round(n * 10) / 10
  const out = []
  for (const which of FACES) {
    for (const b of l[which]?.blocks || []) {
      if (b.type !== 'panel') continue
      const box = blockBox(b, g)
      const n = { face: which, left_mm: r(g.contentLeft + box.left), top_mm: r(g.contentTop + box.top), width_mm: r(box.width), height_mm: r(box.height) }
      out.push({ ...n, words: FACE_WORDS[which] + ': a scratch-off panel ' + n.width_mm + ' x ' + n.height_mm + ' mm, ' + n.left_mm + ' mm from the left and ' + n.top_mm + ' mm from the top of the trimmed card' })
    }
  }
  return out
}

// ── Paper: one voucher on A4 or A6, sheets of cards (gift vouchers step V4) ──
// Where cards go on paper, for services/voucherPrint.js's print files. Plain
// geometry in mm from the paper's top left corner; the faces themselves are
// drawn by renderFaceHtml().

/** Paper a printer can't reach, kept clear of cards on a sheet, and around one voucher on its page. */
export const SHEET_MARGIN_MM = 5
export const PRINT_PAPER_SIZES = { a4: 'A4', a6: 'A6' }
/** Crop marks: a short line this far outside the trim, this long. */
export const CROP_MARK = { offset_mm: 1.5, length_mm: 4 }

/**
 * One voucher's page (a print at home or at the venue): paper a4 or a6,
 * turned as the card is, the card's trim centred on it, made smaller to fit
 * inside the margin when it is bigger (an A4 card on A6), never bigger.
 *   { paper, orientation, paper_w, paper_h, scale, left, top, card_w, card_h, across: 1, down: 1 }
 * card_w / card_h are the card as drawn (its trim times scale).
 */
export function voucherPage(layout, paper = 'a4') {
  const g = cardGeometry(layout)
  const orientation = g.pageW > g.pageH ? 'landscape' : 'portrait'
  const [w, h] = pageSizeMm(PRINT_PAPER_SIZES[paper] || 'A4', orientation)
  const room = (n, of) => (of - 2 * SHEET_MARGIN_MM) / n
  const scale = Math.min(1, room(g.pageW, w), room(g.pageH, h))
  const cw = g.pageW * scale
  const ch = g.pageH * scale
  return {
    paper: PRINT_PAPER_SIZES[paper] ? paper : 'a4', orientation, paper_w: w, paper_h: h, scale,
    left: (w - cw) / 2, top: (h - ch) / 2, card_w: cw, card_h: ch, across: 1, down: 1,
  }
}

/**
 * A4 sheets of a design's cards for a venue's own printer (a batch's sheet
 * file): as many trimmed cards as fit inside SHEET_MARGIN_MM, butted
 * together so one cut parts two cards, centred, on A4 upright or on its side,
 * whichever holds more (upright on a tie). A card (85.6 x 54 mm) gives 2 x 5
 * = 10 on upright A4. Sheets have no bleed: with 3 mm of it 10 don't fit (5 x
 * 60 mm = 300 mm, more than 297, shared/printGrid.js cardSheet()). A card too
 * big for the margin (an A4 design) goes one to a sheet, edge to edge.
 *   { orientation, paper_w, paper_h, card_w, card_h, across, down, cells: [{ col, row, left, top }], left, top, fits }
 */
export function sheetFor(layout) {
  const g = cardGeometry(layout)
  const card = { card_w_mm: g.pageW, card_h_mm: g.pageH }
  const options = ['portrait', 'landscape'].map(orientation => {
    const [w, h] = pageSizeMm('A4', orientation)
    return { orientation, paper_w: w, paper_h: h, ...cardSheet({ sheet_w_mm: w, sheet_h_mm: h, ...card, margin_mm: SHEET_MARGIN_MM }) }
  })
  let best = options[1].cells.length > options[0].cells.length ? options[1] : options[0]
  if (!best.cells.length) {
    const orientation = g.pageW > g.pageH ? 'landscape' : 'portrait'
    const [w, h] = pageSizeMm('A4', orientation)
    best = { orientation, paper_w: w, paper_h: h, ...cardSheet({ sheet_w_mm: w, sheet_h_mm: h, ...card, across: 1, down: 1 }) }
  }
  return {
    orientation: best.orientation, paper_w: best.paper_w, paper_h: best.paper_h, card_w: g.pageW, card_h: g.pageH,
    across: best.across, down: best.down, cells: best.cells, left: best.cells[0]?.left ?? 0, top: best.cells[0]?.top ?? 0,
    fits: best.fits,
  }
}

/**
 * Where a sheet's card goes on the back of the same sheet, printed on both
 * sides and turned over on its side edge (left to right, as a book's page):
 * the columns run the other way, so each back lands behind its front. The
 * sheet is centred, so the places match exactly.
 */
export function backCell(sheet, cell) {
  const col = sheet.across - 1 - cell.col
  return { col, row: cell.row, left: sheet.left + col * sheet.card_w, top: cell.top }
}

/**
 * Crop marks for cards on paper (voucherPage() or sheetFor()): a short line
 * outside the block of cards in line with every cut, on each side with room
 * for it (CROP_MARK), so a guillotine can follow them and nothing is drawn
 * on a card. [{ x1, y1, x2, y2 }] in mm from the paper's top left corner.
 */
export function cropMarks(p, { offset_mm = CROP_MARK.offset_mm, length_mm = CROP_MARK.length_mm } = {}) {
  const across = p.across || 1
  const down = p.down || 1
  const L = p.left
  const T = p.top
  const R = L + across * p.card_w
  const B = T + down * p.card_h
  const xs = Array.from({ length: across + 1 }, (_, i) => L + i * p.card_w)
  const ys = Array.from({ length: down + 1 }, (_, i) => T + i * p.card_h)
  const need = offset_mm + length_mm
  const r = n => Math.round(n * 1000) / 1000
  const out = []
  const line = (x1, y1, x2, y2) => out.push({ x1: r(x1), y1: r(y1), x2: r(x2), y2: r(y2) })
  if (T >= need) for (const x of xs) line(x, T - need, x, T - offset_mm)
  if (p.paper_h - B >= need) for (const x of xs) line(x, B + offset_mm, x, B + need)
  if (L >= need) for (const y of ys) line(L - need, y, L - offset_mm, y)
  if (p.paper_w - R >= need) for (const y of ys) line(R + offset_mm, y, R + need, y)
  return out
}

// ── Styles (the designer, the design editor's preview and every print) ─────
// Tailwind's preflight is in the admin and not on a print page, so every
// property a card relies on is set here, with at least two classes to beat
// preflight's element rules (img max-width, svg display, borders).

export const VOUCHER_LAYOUT_CSS = `
.vl-face { position: relative; overflow: hidden; box-sizing: border-box; margin: 0; padding: 0; color: var(--vl-ink, #1a1a1a);
  font-family: var(--vl-body, sans-serif); font-weight: 400; font-style: normal; line-height: 1.25; letter-spacing: normal; text-align: left;
  -webkit-font-smoothing: antialiased; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.vl-face *, .vl-face *::before, .vl-face *::after { box-sizing: border-box; margin: 0; padding: 0; border-width: 0; border-style: solid; }
.vl-face .vl-bg { position: absolute; left: 0; top: 0; width: 100%; height: 100%; max-width: none; max-height: none; display: block; object-position: center;
  -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.vl-face .vl-content { position: absolute; }
.vl-face .vl-block { position: absolute; overflow: hidden; }
.vl-face .vl-inner { position: relative; width: 100%; height: 100%; display: flex; flex-direction: column; justify-content: safe center; padding: 0 0.6mm; overflow: hidden; }
.vl-face .vl-top > .vl-inner { justify-content: flex-start; }
.vl-face .vl-t-logo > .vl-inner, .vl-face .vl-t-image > .vl-inner, .vl-face .vl-t-qr > .vl-inner,
.vl-face .vl-t-line > .vl-inner, .vl-face .vl-t-panel > .vl-inner { padding: 0; }
.vl-face .vl-txt { display: block; overflow-wrap: anywhere; font: inherit; color: inherit; }
.vl-face .vl-code { font-variant-numeric: tabular-nums; letter-spacing: 0.06em; white-space: nowrap; }
.vl-face .vl-img { display: block; width: 100%; height: 100%; max-width: none; max-height: none; }
.vl-face .vl-qr { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; }
.vl-face .vl-qr svg { display: block; width: auto; height: 100%; max-width: 100%; max-height: 100%; }
.vl-face .vl-t-line > .vl-inner { align-items: stretch; }
.vl-face .vl-line { width: 100%; height: 0; border-top-width: 0.3mm; border-top-style: solid; border-color: currentColor; }
.vl-face .vl-line-thick { border-top-width: 0.8mm; }
.vl-face .vl-line-dotted { border-top-style: dotted; border-top-width: 0.5mm; }
.vl-face .vl-line-dashed { border-top-style: dashed; }
.vl-face .vl-line.vl-down { width: 0; height: 100%; margin: 0 auto; border-top-width: 0; border-left-width: 0.3mm; border-left-style: solid; }
.vl-face .vl-line-thick.vl-down { border-left-width: 0.8mm; }
.vl-face .vl-line-dotted.vl-down { border-left-style: dotted; border-left-width: 0.5mm; }
.vl-face .vl-line-dashed.vl-down { border-left-style: dashed; }
.vl-face .vl-panel { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; text-align: center;
  border: 0.4mm dashed #6b7280; border-radius: 1.5mm; color: #4b5563; font-family: sans-serif; font-weight: 600;
  background: repeating-linear-gradient(45deg, rgba(107, 114, 128, 0.14) 0 1.2mm, rgba(107, 114, 128, 0.05) 1.2mm 2.4mm);
  -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.vl-face .vl-sample { position: absolute; z-index: 3; padding: 0.4mm 1.6mm; border-radius: 1mm; background: rgba(185, 28, 28, 0.88); color: #ffffff;
  font-family: sans-serif; font-size: 6pt; font-weight: 700; line-height: 1.2; letter-spacing: 0.08em; text-transform: uppercase;
  -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.vl-scaled { position: relative; overflow: hidden; }
`
