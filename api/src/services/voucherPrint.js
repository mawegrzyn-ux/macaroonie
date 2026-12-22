// src/services/voucherPrint.js
//
// Gift voucher print files (gift vouchers step V4, migration 328;
// docs/VOUCHERS.md section 8). Every card is drawn by shared/voucherLayout.js
// renderFaceHtml(), the designer's own renderer, so what is designed is what
// prints; this file only puts faces on paper and makes the files.
//
//   printHtml(layout, { paper, pdf, cards, pictures, fontsCss, title, notes, label })
//       a whole print document, fetching nothing (a Content-Security-Policy
//       of its own: styles inline, pictures and fonts only as data):
//         a4 | a6  one voucher, each face on its own page, centred, with crop
//                  marks (voucherPage()): a print at home or at the venue
//         sheet    A4 sheets of cards for a venue's own printer, 2 x 5 cards
//                  without bleed, crop marks in line with every cut, each
//                  sheet's backs on the next page with the columns turned
//                  so they land behind their fronts (sheetFor(), backCell())
//         shop     a print shop's file: a first page of print notes (A4, the
//                  panel notes), then one face a page at trim plus 3 mm
//                  bleed, the front then the back of each card
//       A browser's print (pdf false) has page boxes of 100vw x 100vh with
//       the paper shifted back by half the difference, as
//       views/menu_print_designed.eta does, so printers that keep their own
//       margins add no blank sheets. A server PDF (pdf true) has its pages at
//       their exact size: the browser on the server has no margins, and the
//       shop's first page is another size (a named page), which viewport
//       units can't follow. In a PDF each picture is put in once (a CSS rule
//       on every place it is drawn, content: url(), which the server's
//       Chrome draws), so 100 cards with a photo stay inside pdfBrowser's
//       12 MB; a browser's print draws them from their data as they are.
//   fontsAsData(fonts, { fetch, dir })  the card's Google Fonts as @font-face
//       rules with the files inside them as data (latin and latin-ext only),
//       fetched once, then kept on disk (PRIVATE_DIR/cache/fonts) and in
//       memory; '' when they can't be fetched (system fonts, the PDF is still
//       made; a failure is tried again after 10 minutes)
//   mediaRowsFor(tx, tenantId, layout, logoUrl)  the tenant's own Media
//       library rows for the card's pictures (by media_id) and the brand's
//       logo (by its address, as printDesignSvc's logoBitmap() finds one)
//   picturesAsData(rows, { boxes, cards, cap })   { address: data URI } from
//       printDesignSvc's mediaBytes() (local or S3 storage, T0), each picture
//       made the size it prints at with sharp (pictureTargets(): 300 dpi of
//       the largest box it is drawn in, shared/voucherLayout.js
//       pictureBoxes(), all smaller together past PRINT_PIXELS a file, so a
//       part of 100 cards with a phone photo stays inside the browser's 30
//       seconds; V4 review fixes); a picture that can't be read is left off
//       the card. A picture's see-through parts stay see-through (its alpha
//       channel is kept through the resize: a PNG out, never a JPEG; D2)
//   cardSite(tx, tenantId)  the words a card takes from the group: name,
//       logo, terms, venues (contextFor()'s site)
//   voucherPrintJob(tx, tenantId, id, { paper })  one voucher (actionProblem()
//       print: sold and not cancelled), its code unsealed
//   recordVoucherPrint(tx, tenantId, id, { paper, format, by })  history printed
//   batchPrintJob(tx, tenantId, id, { format, part })  a batch's cards as they
//       were made (never a sold card's names, message or expiry), 100 a part;
//       a card given a new code since is left out (the notes name it)
//   batchCsv(job)         number, formatted code, QR text and value, every cell
//       quoted and made safe for a spreadsheet (shared/reports/format.js safeText())
//   printFile(job, { format })  { body, type, filename }: html, a PDF through
//       pdfBrowser htmlToPdf() (422 code no_pdf when this server has no
//       browser), or csv
//
// The files show codes: one voucher needs Gift vouchers Manage and is
// recorded in its history; a batch's files need Manage plus owner or admin
// and every download is kept on the batch (routes/vouchers.js). Nothing here
// logs a code. The work that waits on files, fonts or a browser runs
// outside the database transaction.

import crypto from 'node:crypto'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { env } from '../config/env.js'
import { httpError } from '../middleware/error.js'
import { googleFontsUrl } from '../../../shared/fonts.js'
import { mm } from '../../../shared/printGrid.js'
import { safeText } from '../../../shared/reports/format.js'
import {
  normaliseVoucherLayout, renderFaceHtml, cardGeometry, contextFor, layoutPictures, layoutFonts, isCardFont, panelNotes,
  pictureBoxes, voucherPage, sheetFor, backCell, cropMarks, esc, VOUCHER_LAYOUT_CSS,
} from '../../../shared/voucherLayout.js'
import { actionProblem, partCards, batchParts, PAPER_WORDS } from '../../../shared/vouchers.js'
import { loadVoucher, loadDesign, addHistory, homeVenue, brand, batchRow } from './voucherSvc.js'
import { unseal } from './vault.js'
import { mediaBytes } from './printDesignSvc.js'
import { loadBrandFonts } from './brandFontsSvc.js'
import { FONT_FORMATS, BRAND_FONT_LIMITS, fontFaceCss } from '../../../shared/brandFonts.js'
import { isFontName } from '../../../shared/fonts.js'
import { pdfAvailable, htmlToPdf } from './pdfBrowser.js'

export const CSP = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:"
// pdfBrowser refuses a page over 12 MB with a report's words: refuse before it, with ours.
const MAX_DOC = 11_500_000
const PICTURES_MAX = 7 * 1024 * 1024
const SHOP_BLEED_MM = 3
// A see-through dot: each place a picture is drawn in a PDF, the picture itself in one CSS rule.
const DOT = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'

export const NO_PDF = {
  voucher: 'This server can\'t make PDFs yet: use Print, and your browser can save the page as a PDF',
  batch: 'This server can\'t make PDFs yet: download the CSV for a print shop\'s own run, or ask Macaroonie to set PDFs up',
}
const PDF_FAILED = 'The PDF couldn\'t be made. Try again in a moment'
const TOO_BIG = 'This file is too big for a PDF: use smaller pictures on the card'

// ── Fonts ───────────────────────────────────────────────────────────────────

const FONT_SUBSETS = new Set(['latin', 'latin-ext'])
const FONT_FILE_MAX = 1_000_000
const FONTS_MAX = 4_000_000
// The group's own fonts: a file as big as an upload may be (2 MB), and room
// for a card's heading and text faces that leaves the card's pictures room
// under MAX_DOC (base64 is a third bigger): 4 MB of faces is about 5.3 MB.
const OWN_FONT_FILE_MAX = BRAND_FONT_LIMITS.bytes
const OWN_FONTS_MAX = 4_000_000
const FONT_RETRY_MS = 10 * 60_000
const FONT_TIMEOUT_MS = 8_000
// A browser Google Fonts answers with WOFF2 files.
const FONT_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36'
const fontMemo = new Map()

export const fontCacheDir = () => path.join(env.PRIVATE_DIR, 'cache', 'fonts')

/** One @font-face of Google's in parts (nothing else of the answer goes in the page), or null. */
function faceParts(block) {
  const pick = re => (block.match(re) || [])[1]
  const family = pick(/font-family:\s*'([^']+)'/)
  if (!isCardFont(family)) return null
  const weight = (pick(/font-weight:\s*(\d{3}(?: \d{3})?)\s*;/) || '400').split(' ').map(Number)
  return {
    family, weight,
    style: pick(/font-style:\s*(normal|italic)\s*;/) || 'normal',
    range: (pick(/unicode-range:\s*([U+0-9A-Fa-f?,\s-]+);/) || '').trim(),
    stretch: pick(/font-stretch:\s*(\d{1,3}%(?: \d{1,3}%)?)\s*;/) || '',
    src: pick(/url\((https:\/\/fonts\.gstatic\.com\/[A-Za-z0-9._~/-]+\.woff2)\)/),
  }
}

/**
 * The card's fonts from Google's answer, latin and latin-ext only, each file
 * fetched once and put in as data. A variable font answers one file for
 * every weight asked for: its rules are joined into one with the weights as
 * a range, so the file goes in the page once.
 */
async function fetchFontsCss(url, fetchFn) {
  const res = await fetchFn(url, { headers: { 'user-agent': FONT_AGENT }, signal: AbortSignal.timeout(FONT_TIMEOUT_MS) })
  if (!res.ok) throw new Error('Google Fonts answered ' + res.status)
  const css = await res.text()
  const faces = new Map()
  for (const [, subset, block] of css.matchAll(/\/\*\s*([a-z-]+)\s*\*\/\s*(@font-face\s*\{[^}]*\})/g)) {
    if (!FONT_SUBSETS.has(subset)) continue
    const f = faceParts(block)
    if (!f?.src) continue
    const key = [f.family, f.style, f.stretch, f.range, f.src].join('|')
    const had = faces.get(key)
    if (had) had.weight = [Math.min(had.weight[0], ...f.weight), Math.max(had.weight.at(-1), ...f.weight)]
    else faces.set(key, f)
  }
  if (!faces.size) throw new Error('No fonts in the answer')
  const files = new Map()
  let total = 0
  const out = []
  for (const f of faces.values()) {
    let data = files.get(f.src)
    if (!data) {
      const r = await fetchFn(f.src, { signal: AbortSignal.timeout(FONT_TIMEOUT_MS) })
      if (!r.ok) throw new Error('A font file answered ' + r.status)
      const buf = Buffer.from(await r.arrayBuffer())
      total += buf.length
      if (buf.length > FONT_FILE_MAX || total > FONTS_MAX) throw new Error('The fonts are too big')
      data = 'data:font/woff2;base64,' + buf.toString('base64')
      files.set(f.src, data)
    }
    const weight = f.weight[0] === f.weight.at(-1) ? String(f.weight[0]) : f.weight[0] + ' ' + f.weight.at(-1)
    out.push('@font-face{font-family:\'' + f.family + '\';font-style:' + f.style + ';font-weight:' + weight + ';'
      + (f.stretch ? 'font-stretch:' + f.stretch + ';' : '') + 'font-display:block;src:url(' + data + ') format(\'woff2\');'
      + (f.range ? 'unicode-range:' + f.range + ';' : '') + '}')
  }
  return out.join('\n')
}

/**
 * The card's Google Fonts (names checked with isCardFont()) as @font-face
 * rules holding their files as data, for a page that fetches nothing.
 * Fetched once, kept on disk and in memory; '' when they can't be had (the
 * card then prints in the system's fonts).
 */
export async function fontsAsData(fonts, { fetch: fetchFn = globalThis.fetch, dir = fontCacheDir() } = {}) {
  const url = googleFontsUrl((fonts || []).filter(isCardFont))
  if (!url) return ''
  const hit = fontMemo.get(url)
  if (hit && (!hit.failed || Date.now() - hit.at < FONT_RETRY_MS)) return hit.css
  const file = path.join(dir, crypto.createHash('sha256').update(url).digest('hex').slice(0, 32) + '.css')
  const kept = await fsp.readFile(file, 'utf8').catch(() => null)
  if (kept) {
    fontMemo.set(url, { css: kept, at: Date.now() })
    return kept
  }
  let css
  try {
    css = await fetchFontsCss(url, fetchFn)
  } catch {
    fontMemo.set(url, { css: '', at: Date.now(), failed: true })
    return ''
  }
  fontMemo.set(url, { css, at: Date.now() })
  try {
    await fsp.mkdir(dir, { recursive: true })
    const tmp = file + '.' + process.pid + '.tmp'
    await fsp.writeFile(tmp, css)
    await fsp.rename(tmp, file)
  } catch { /* kept in memory only */ }
  return css
}

/**
 * The group's own fonts a layout names (brand fonts, migration 377), in the
 * caller's tenant transaction: rows of brand_fonts for ownFontsAsData().
 */
export async function ownFontRows(tx, tenantId, layout) {
  const names = new Set(layoutFonts(layout))
  return (await loadBrandFonts(tx, tenantId)).filter(f => names.has(f.family))
}

/**
 * The group's own fonts as @font-face rules holding their files as data
 * (fontFaceCss() over data addresses), for a page that fetches nothing: the
 * PDF's browser reaches no host. Each file read where it is stored
 * (mediaBytes(): the uploads folder or the S3 bucket), OWN_FONT_FILE_MAX each
 * and OWN_FONTS_MAX in all at most; a file that can't be read is left out (the
 * card prints in its fallback).
 */
export async function ownFontsAsData(rows) {
  const faces = []
  let total = 0
  for (const f of rows || []) {
    const format = FONT_FORMATS[f.format]
    if (!format || !isFontName(f.family)) continue
    const buf = await mediaBytes({ url: f.url }).catch(() => null)
    if (!buf || buf.length > OWN_FONT_FILE_MAX || total + buf.length > OWN_FONTS_MAX) continue
    total += buf.length
    faces.push({ ...f, url: 'data:' + format.mime + ';base64,' + buf.toString('base64') })
  }
  // The files as data addresses, and block: the PDF waits for each face.
  return fontFaceCss(faces, { data: true, display: 'block' })
}

/** Forget the fonts held in memory (tests). */
export const forgetFonts = () => fontMemo.clear()

// ── Pictures and the group's words ──────────────────────────────────────────

const PICTURE_TYPES = { 'image/png': 'png', 'image/jpeg': 'jpeg', 'image/jpg': 'jpeg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg+xml' }

/**
 * The Media library rows of the card's pictures (by media_id) and of the
 * brand's logo (by its address: tenant_site.logo_url isn't kept as an id),
 * the tenant's own pictures only.
 */
export async function mediaRowsFor(tx, tenantId, layout, logoUrl = null) {
  const ids = [...new Set(layoutPictures(layout).map(p => p.picture.media_id))]
  const rows = ids.length
    ? await tx`SELECT id, url, mimetype FROM media_items WHERE tenant_id = ${tenantId} AND id = ANY(${ids}::uuid[]) AND mimetype LIKE 'image/%' ORDER BY id`
    : []
  const [logo] = logoUrl
    ? await tx`SELECT id, url, mimetype FROM media_items WHERE tenant_id = ${tenantId} AND url = ${logoUrl} AND mimetype LIKE 'image/%' ORDER BY id LIMIT 1`
    : []
  return logo && !rows.some(r => r.id === logo.id) ? [...rows, logo] : rows
}

// sharp is loaded when a picture is sized: a native module that may be
// missing on a small container (printDesignSvc.js and routes/media.js do the
// same). Without it pictures go in as they are.
let sharpLib = null
async function loadSharp() {
  if (sharpLib !== null) return sharpLib
  try {
    const mod = await import('sharp')
    sharpLib = mod.default || mod
  } catch {
    sharpLib = false
  }
  return sharpLib
}

/** Pictures print at 300 dpi of the largest box they are drawn in. */
const PRINT_DPI = 300
/**
 * The most picture pixels one file draws: each picture's pixels times the
 * times it is drawn, for every card in the file. The server's browser takes
 * about 0.08 s a million when it makes a PDF (a phone photo of 12 million
 * pixels on 100 cards ran past pdfBrowser's 30 seconds), so a part of 100
 * standard cards (about 77 million at 300 dpi) stays well inside it. A
 * bigger card, or a picture on both faces, is drawn a little under 300 dpi.
 */
export const PRINT_PIXELS = 100_000_000
// A picture of more pixels isn't opened (memory): it goes in as it is. A
// 48 megapixel phone photo is under it; the Media library takes 12 MB.
const MAX_SOURCE_PIXELS = 50_000_000

/**
 * The size in pixels each picture is made for a file of `cards` cards, from
 * pictureBoxes(): 300 dpi of the largest box it is drawn in, then all made
 * smaller by the same step when the file would draw more than PRINT_PIXELS.
 *   { address: { width, height } }
 */
export function pictureTargets(boxes, cards = 1) {
  const px = (mmv, k) => Math.max(1, Math.ceil((mmv / 25.4) * PRINT_DPI * k - 1e-9))
  const n = Math.max(1, Number(cards) || 1)
  const drawn = (boxes || []).reduce((s, b) => s + px(b.w_mm, 1) * px(b.h_mm, 1) * (b.draws || 1), 0) * n
  const k = drawn > PRINT_PIXELS ? Math.sqrt(PRINT_PIXELS / drawn) : 1
  return Object.fromEntries((boxes || []).map(b => [b.url, { width: px(b.w_mm, k), height: px(b.h_mm, k) }]))
}

/**
 * One picture the size it prints at: turned as its camera tag says, then
 * made smaller until it just covers `target` (so a picture that fills its
 * box by cropping keeps 300 dpi), never bigger; a JPEG, or a PNG when it has
 * see-through parts. As it is when it is no bigger than that, is an SVG, or
 * can't be sized (no sharp, a file sharp can't read). A picture with an alpha
 * channel keeps it: sharp reads one (hasAlpha) for an RGBA, grey and alpha,
 * palette (tRNS) or 16-bit PNG, a WebP and a GIF alike, and the resize keeps
 * it, so a see-through part stays see-through in every print file (checked by
 * rasterising the real PDFs in step D2; vouchers-print.test.mjs reads the
 * pixels). Only a picture with no alpha channel becomes a JPEG, which can't
 * hold one: never flatten one that has it.
 */
async function sizedPicture(bytes, type, target) {
  if (!target || type === 'svg+xml') return { bytes, type }
  const sharp = await loadSharp()
  if (!sharp) return { bytes, type }
  try {
    const meta = await sharp(bytes, { limitInputPixels: MAX_SOURCE_PIXELS }).metadata()
    const turned = (meta.orientation || 1) >= 5
    const w = turned ? meta.height : meta.width
    const h = turned ? meta.width : meta.height
    if (!w || !h || w <= target.width || h <= target.height) return { bytes, type }
    const img = sharp(bytes, { limitInputPixels: MAX_SOURCE_PIXELS })
      .rotate()
      .resize({ width: target.width, height: target.height, fit: 'outside', withoutEnlargement: true })
    return meta.hasAlpha
      ? { bytes: await img.png().toBuffer(), type: 'png' }
      : { bytes: await img.jpeg({ quality: 90 }).toBuffer(), type: 'jpeg' }
  } catch {
    return { bytes, type }
  }
}

/**
 * { address: data URI } for the rows' pictures (mediaBytes()); one that
 * can't be read is left out. With `boxes` (pictureBoxes() of the layout as
 * printed) each picture is made the size it prints at for a file of `cards`
 * cards (pictureTargets()), and one the card doesn't draw isn't read: a
 * phone photo in full on every card ran a PDF of 100 past the browser's 30
 * seconds. `cap`: the most bytes in all (a PDF's page has pdfBrowser's 12
 * MB; a browser's print page of one voucher has no such limit).
 */
export async function picturesAsData(rows, { boxes = null, cards = 1, cap = PICTURES_MAX } = {}) {
  const targets = boxes ? pictureTargets(boxes, cards) : null
  const out = {}
  let total = 0
  for (const r of rows || []) {
    const type = PICTURE_TYPES[r.mimetype]
    if (!type || out[r.url]) continue
    if (targets && !targets[r.url]) continue
    const bytes = await mediaBytes(r).catch(() => null)
    if (!bytes) continue
    const pic = await sizedPicture(bytes, type, targets?.[r.url])
    total += pic.bytes.length
    if (cap && total > cap) throw httpError(422, 'The card\'s pictures are too big to print together: use smaller ones (7 MB at most in all)', { code: 'pictures' })
    out[r.url] = 'data:image/' + pic.type + ';base64,' + pic.bytes.toString('base64')
  }
  return out
}

/** contextFor()'s site: the group's name and logo (Brand & theme), the terms, and its venues for "where it can be used". */
export async function cardSite(tx, tenantId) {
  const [b, venues] = await Promise.all([
    brand(tx, tenantId),
    tx`SELECT id, name FROM venues WHERE tenant_id = ${tenantId} ORDER BY name, id`,
  ])
  return { name: b.name, logo_url: b.logo_url, terms: b.terms, venues: venues.map(v => ({ id: v.id, name: v.name })) }
}

// ── The document ────────────────────────────────────────────────────────────

const PRINT_CSS = `
html, body { margin: 0; padding: 0; }
body { background: #e9e6e1; color: #1a1a1a; font-family: system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; }
.vp-page { position: relative; overflow: hidden; background: #ffffff; margin: 12px auto; box-shadow: 0 2px 14px rgba(0, 0, 0, 0.16); }
.vp-paper { position: absolute; left: 0; top: 0; }
.vp-at { position: absolute; }
.vp-marks { position: absolute; left: 0; top: 0; display: block; overflow: visible; }
.vp-label { position: absolute; left: 0; right: 0; text-align: center; font: 6pt/1.2 Arial, sans-serif; color: #555555; white-space: nowrap; }
.vp-notes-in { position: absolute; left: 20mm; top: 20mm; right: 20mm; font: 10.5pt/1.45 Arial, sans-serif; color: #1a1a1a; }
.vp-notes-in h1 { font-size: 16pt; margin: 0 0 2mm; }
.vp-notes-in .vp-lead { font-weight: 700; margin: 0 0 6mm; }
.vp-notes-in ul { margin: 0; padding: 0 0 0 5mm; }
.vp-notes-in li { margin: 0 0 2.5mm; }
`

function marksSvg(marks, w, h) {
  if (!marks.length) return ''
  return '<svg class="vp-marks" xmlns="http://www.w3.org/2000/svg" width="' + mm(w) + '" height="' + mm(h) + '" viewBox="0 0 ' + w + ' ' + h + '">'
    + marks.map(m => '<line x1="' + m.x1 + '" y1="' + m.y1 + '" x2="' + m.x2 + '" y2="' + m.y2 + '" stroke="#000000" stroke-width="0.2"/>').join('')
    + '</svg>'
}

const at = (left, top, html) => '<div class="vp-at" style="left:' + mm(left) + ';top:' + mm(top) + '">' + html + '</div>'

/** The layout as a print draws it: a print shop's file always has 3 mm of bleed. */
export function printLayout(layout, paper = 'a4', kind = 'money') {
  return normaliseVoucherLayout(paper === 'shop' ? { ...normaliseVoucherLayout(layout, kind), bleed_mm: SHOP_BLEED_MM } : layout, kind)
}

/**
 * A whole print document (see the header): paper a4 | a6 | sheet | shop;
 * cards the contexts (contextFor()) in order; pictures { address: data URI };
 * fontsCss from fontsAsData(); notes the print shop's lines (shop); label
 * the words before each sheet's own (sheet). pdf: for the browser on the
 * server.
 */
export function printHtml(layout, { paper = 'a4', pdf = false, cards = [], pictures = {}, fontsCss = '', title = 'Gift voucher', notes = null, label = '' } = {}) {
  const kind = cards[0]?.kind || 'money'
  const shop = paper === 'shop'
  const l = printLayout(layout, paper, kind)
  const faces = l.back ? ['front', 'back'] : ['front']

  // A PDF puts each picture in once: every place it is drawn names a short
  // stand-in, then shows the picture by a CSS rule.
  let pics = pictures || {}
  const once = []
  if (pdf) {
    pics = {}
    Object.entries(pictures || {}).forEach(([url, data], i) => {
      const token = 'data:image/png;base64,' + Buffer.from('voucher-picture-' + i + '-').toString('base64')
      pics[url] = token
      once.push({ token, i, data })
    })
  }
  const face = (ctx, which, opts = {}) => renderFaceHtml(l, ctx, which, { pictures: pics, shop: paper !== 'a4' && paper !== 'a6', ...opts })

  const pages = []
  if (paper === 'sheet') {
    const s = sheetFor(l)
    const per = s.cells.length
    const sheets = Math.max(1, Math.ceil(cards.length / per))
    for (let i = 0; i < sheets; i++) {
      const group = cards.slice(i * per, (i + 1) * per)
      for (const which of faces) {
        let html = group.map((ctx, j) => {
          const cell = which === 'back' ? backCell(s, s.cells[j]) : s.cells[j]
          return at(cell.left, cell.top, face(ctx, which))
        }).join('')
        // Marks on the fronts only: a back printed a little off would mislead the cut.
        if (which === 'front') html += marksSvg(cropMarks(s), s.paper_w, s.paper_h)
        const words = [label, 'sheet ' + (i + 1) + ' of ' + sheets, which === 'back' ? 'backs' : 'fronts'].filter(Boolean).join(' · ')
        html += '<div class="vp-label" style="top:' + mm(Math.max(2, s.top / 2 - 3.5)) + '">' + esc(words) + '</div>'
        pages.push({ w: s.paper_w, h: s.paper_h, html })
      }
    }
  } else if (shop) {
    const g = cardGeometry(l)
    if (notes) {
      pages.push({
        w: 210, h: 297, notes: true,
        html: '<div class="vp-notes-in"><h1>' + esc(title) + '</h1><p class="vp-lead">Print notes: not a card. The cards start on page 2.</p><ul>'
          + notes.map(n => '<li>' + esc(n) + '</li>').join('') + '</ul></div>',
      })
    }
    for (const ctx of cards) for (const which of faces) pages.push({ w: g.sheetW, h: g.sheetH, html: face(ctx, which, { bleed: true }) })
  } else {
    const p = voucherPage(l, paper)
    for (const ctx of cards) {
      for (const which of faces) {
        pages.push({ w: p.paper_w, h: p.paper_h, html: at(p.left, p.top, face(ctx, which, { scale: p.scale })) + marksSvg(cropMarks(p), p.paper_w, p.paper_h) })
      }
    }
  }

  let body = pages.map(pg => '<section class="vp-page' + (pg.notes ? ' vp-notes' : '') + '" style="width:' + mm(pg.w) + ';height:' + mm(pg.h) + '">'
    + '<div class="vp-paper" style="width:' + mm(pg.w) + ';height:' + mm(pg.h) + '">' + pg.html + '</div></section>').join('\n')
  let pictureCss = ''
  for (const o of once) {
    if (!body.includes(o.token)) continue
    body = body.split('src="' + o.token + '"').join('src="' + DOT + '" data-vp="' + o.i + '"')
    pictureCss += 'img[data-vp="' + o.i + '"]{content:url("' + o.data + '")}\n'
  }

  const main = pages.find(pg => !pg.notes) || pages[0] || { w: 210, h: 297 }
  const size = mm(main.w) + ' ' + mm(main.h)
  const pageCss = pdf
    ? '@page{size:' + size + ';margin:0}@page vpnotes{size:210mm 297mm;margin:0}'
      + 'html,body{background:#ffffff}.vp-page{margin:0;box-shadow:none;break-after:page}.vp-page:last-child{break-after:auto}.vp-notes{page:vpnotes}'
    // A browser's print: each page box is the printable area, the paper
    // shifted back by half the difference so it lands where it was placed.
    : '@media print{html,body{background:#ffffff}'
      + '.vp-page{margin:0;box-shadow:none;width:100vw !important;height:calc(100vh - 0.5mm) !important;break-after:page}'
      + '.vp-page:last-child{break-after:auto}'
      + '.vp-paper{transform:translate(calc((100vw - ' + mm(main.w) + ') / 2),calc((100vh - ' + mm(main.h) + ') / 2))}'
      + '@page{size:' + size + ';margin:0}}'
  return '<!doctype html>\n<html lang="en"><head><meta charset="utf-8">'
    + '<meta http-equiv="Content-Security-Policy" content="' + CSP + '">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<meta name="robots" content="noindex, nofollow">'
    + '<title>' + esc(title) + '</title>'
    + '<style>' + fontsCss + '\n' + VOUCHER_LAYOUT_CSS + PRINT_CSS + pageCss + '\n' + pictureCss + '</style></head>'
    + '<body class="vp-' + esc(paper) + '" data-pages="' + pages.length + '">\n' + body + '\n</body></html>'
}

// ── Jobs: what a file shows, read in the transaction ────────────────────────

const fileName = s => String(s || 'vouchers').normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'vouchers'

/**
 * One voucher to print (Manage): sold and not cancelled (actionProblem()
 * print: a printed card not sold yet is printed by its batch's files), on
 * its design's card with its own words and code.
 */
export async function voucherPrintJob(tx, tenantId, id, { paper = 'a4' } = {}) {
  const v = await loadVoucher(tx, tenantId, id)
  if (!v) throw httpError(404, 'Voucher not found')
  const why = actionProblem(v, 'print')
  if (why) throw httpError(409, why, { code: 'status' })
  const [design, site, home] = await Promise.all([loadDesign(tx, tenantId, v.design_id), cardSite(tx, tenantId), homeVenue(tx, tenantId)])
  if (!design) throw httpError(404, 'Design not found')
  const tz = v.sold_venue_tz || home?.timezone || 'Europe/London'
  const ctx = contextFor({ ...v, code: unseal(v.code_secret) }, design, site, { tz })
  return {
    kind: 'voucher', paper, layout: design.layout, cards: [ctx],
    media: await mediaRowsFor(tx, tenantId, design.layout, site.logo_url),
    // The group's own fonts the card names (brand fonts): put in as data too.
    ownFonts: await ownFontRows(tx, tenantId, design.layout),
    title: 'Gift voucher ' + v.voucher_no,
    filename: 'gift-voucher-' + v.voucher_no,
  }
}

/** A print of one voucher in its history (note printed): which paper and how. */
export async function recordVoucherPrint(tx, tenantId, id, { paper = 'a4', format = 'html', by = null } = {}) {
  const v = await loadVoucher(tx, tenantId, id)
  if (!v) return
  await addHistory(tx, v, {
    kind: 'printed', source_kind: 'staff', created_by: by,
    note: (PAPER_WORDS[paper] || 'A4') + ', ' + (format === 'pdf' ? 'PDF' : 'print page'),
  })
}

/**
 * A batch's file (Manage plus owner or admin; never a cancelled batch's):
 * its cards in number order as they were made, whatever has happened to them
 * since (the batch's value or none, no names, message or expiry), part
 * `part` of them (BATCH_PART a part) for the PDFs, every card for the CSV.
 * A card given a new code since (reissueCode(), history reissue: a sold
 * card's code lost or seen) is left out, and the print shop's notes name
 * it: the code it was made with is gone, and its new code must never reach
 * a print shop (V4 review fixes). The parts keep their places in the batch.
 */
export async function batchPrintJob(tx, tenantId, id, { format = 'pdf', part = 1 } = {}) {
  const b = await batchRow(tx, tenantId, id)
  if (!b) throw httpError(404, 'Batch not found')
  if (b.status === 'cancelled') throw httpError(409, 'This batch was cancelled: its files can\'t be downloaded', { code: 'cancelled' })
  const parts = batchParts(b.count)
  const span = format === 'csv' ? { from: 1, to: b.count } : partCards(b.count, part)
  if (!span) throw httpError(422, 'This batch has ' + parts + ' part' + (parts === 1 ? '' : 's'), { code: 'part' })
  const [all, design, site] = await Promise.all([
    tx`SELECT v.id, v.voucher_no, v.kind, v.code_secret,
              EXISTS (SELECT 1 FROM voucher_history h
                       WHERE h.tenant_id = v.tenant_id AND h.voucher_id = v.id AND h.kind = 'reissue') AS new_code
         FROM vouchers v
        WHERE v.tenant_id = ${tenantId} AND v.batch_id = ${id}
        ORDER BY v.voucher_no, v.id LIMIT ${span.to - span.from + 1} OFFSET ${span.from - 1}`,
    loadDesign(tx, tenantId, b.design_id),
    cardSite(tx, tenantId),
  ])
  if (!design) throw httpError(404, 'Design not found')
  const rows = all.filter(r => !r.new_code)
  const left = all.filter(r => r.new_code).map(r => r.voucher_no)
  const cards = rows.map(r => contextFor({ kind: r.kind, status: 'inactive', voucher_no: r.voucher_no, code: unseal(r.code_secret) }, design, site, { value_pence: b.value_pence }))
  const g = cardGeometry(design.layout)
  const n = rows.length
  const first = all[0]?.voucher_no || ''
  const last = all[all.length - 1]?.voucher_no || ''
  const notes = format === 'pdf' ? [
    'Batch ' + b.name + ' of the design ' + design.name + '. Part ' + part + ' of ' + parts + ': ' + n + ' card' + (n === 1 ? '' : 's') + ', numbers ' + first + ' to ' + last + '.',
    ...(left.length ? ['Left out: ' + left.join(', ') + ', given a new code after ' + (left.length === 1 ? 'it was' : 'they were') + ' sold. ' + (left.length === 1 ? 'Its printed card no longer works' : 'Their printed cards no longer work') + ': don\'t print ' + (left.length === 1 ? 'it' : 'them') + ' again.'] : []),
    'Each page after this one is one face of a card: ' + (design.layout.back ? 'the front, then the back, card by card (' + 2 * n + ' pages)' : 'the front only (' + n + ' pages)') + '.',
    'The card is ' + g.pageW + ' x ' + g.pageH + ' mm when trimmed. Each page is ' + (g.pageW + 2 * SHOP_BLEED_MM) + ' x ' + (g.pageH + 2 * SHOP_BLEED_MM) + ' mm, with ' + SHOP_BLEED_MM + ' mm of bleed on every side. Print at 100%, with no scaling. The colours are RGB.',
    ...(panelNotes(design.layout).map(p => p.words + '.')),
    ...(panelNotes(design.layout).length ? ['Put a scratch-off label over each panel, so the code and QR code stay covered until the card is bought.'] : ['The card has no scratch-off panel.']),
    'Every card carries its own code and QR code, and can be spent once a venue sells it. Keep these files safe, use them only for this print run and delete them once the cards are printed.',
  ] : null
  const base = fileName(b.name)
  return {
    kind: 'batch', paper: format === 'sheet' ? 'sheet' : 'shop', layout: design.layout, cards,
    media: format === 'csv' ? [] : await mediaRowsFor(tx, tenantId, design.layout, site.logo_url),
    ownFonts: format === 'csv' ? [] : await ownFontRows(tx, tenantId, design.layout),
    title: 'Gift vouchers: ' + b.name + (format === 'csv' ? '' : ', part ' + part + ' of ' + parts),
    notes,
    label: b.name + ', part ' + part + ' of ' + parts,
    filename: base + (format === 'csv' ? '-codes' : (format === 'sheet' ? '-sheets' : '-print-shop') + '-part-' + part + '-of-' + parts),
  }
}

/**
 * A batch's codes for a print house's own variable-data run: number,
 * formatted code, QR text and value (the batch's value, or what an item card
 * buys; empty when set at the sale), every cell quoted, and one that starts
 * like a formula made safe (safeText()).
 */
export function batchCsv(job) {
  const cell = v => '"' + safeText(v).replace(/"/g, '""') + '"'
  const lines = [['Number', 'Code', 'QR text', 'Value'], ...job.cards.map(c => [c.number, c.code, c.qr, c.kind === 'item' ? c.item : c.value])]
  return lines.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n'
}

/**
 * The file for a job, outside the transaction: { body, type, filename }.
 * format html | pdf (one voucher), pdf | sheet | csv (a batch). A PDF needs
 * this server's browser (422 code no_pdf, in words for the file asked for).
 */
export async function printFile(job, { format }) {
  if (format === 'csv') {
    return { body: '\ufeff' + batchCsv(job), type: 'text/csv; charset=utf-8', filename: job.filename + '.csv' }
  }
  const pdf = format !== 'html'
  if (pdf && !pdfAvailable()) throw httpError(422, NO_PDF[job.kind] || NO_PDF.voucher, { code: 'no_pdf' })
  // Each picture the size it prints at, for this many cards (pictureTargets()).
  const boxes = pictureBoxes(printLayout(job.layout, job.paper, job.cards[0]?.kind), { logo_url: job.cards[0]?.brand?.logo_url })
  const [pictures, googleCss, ownCss] = await Promise.all([
    picturesAsData(job.media, { boxes, cards: job.cards.length, cap: pdf ? PICTURES_MAX : null }),
    fontsAsData(layoutFonts(job.layout)),
    ownFontsAsData(job.ownFonts),
  ])
  const fontsCss = [googleCss, ownCss].filter(Boolean).join('\n')
  const html = printHtml(job.layout, { paper: job.paper, pdf, cards: job.cards, pictures, fontsCss, title: job.title, notes: job.notes, label: job.label })
  if (!pdf) return { body: html, type: 'text/html; charset=utf-8', filename: null }
  if (Buffer.byteLength(html) > MAX_DOC) throw httpError(422, TOO_BIG, { code: 'too_big' })
  let buffer
  try {
    buffer = await htmlToPdf(html)
  } catch (e) {
    // pdfBrowser's own words are a report's: say it for a voucher. Its 422 is
    // no browser (the size was checked above); a 503 is busy or failed.
    if (e?.statusCode === 422) throw httpError(422, NO_PDF[job.kind] || NO_PDF.voucher, { code: 'no_pdf' })
    if (e?.statusCode === 503 && /Another PDF/.test(e.message || '')) throw e
    if (e?.statusCode) throw httpError(e.statusCode, PDF_FAILED)
    throw e
  }
  return { body: buffer, type: 'application/pdf', filename: job.filename + '.pdf' }
}
