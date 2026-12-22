// shared/brandFonts.js (website, public)
//
// A group's own fonts (brand fonts, 22 Dec 2026; migration 377): font files
// uploaded in Website, Brand & theme, one file per weight and style of a
// family, kept in brand_fonts and drawn wherever a brand font goes: the
// website and the page builder, the booking widget, the kiosk, menu screens,
// printed menus, gift vouchers and guest emails. The one rule for which
// files are taken, a family's name, and the @font-face rules every place
// draws them with (rule 12). Plain ESM.
//
// A font's name is any name isFontName() takes (shared/fonts.js): a setting
// keeps a group's own family's name as it keeps a Google one, and only a
// Google one goes into a Google Fonts address. A family a group uploads can
// never be a Google one's name, so a name is always one or the other.
//
//   BRAND_FONT_LIMITS   { files: 20 a group, bytes: 2 MB a file }
//   FONT_FORMATS        format -> { ext, mime, css (the @font-face format()), label }
//   FONT_WEIGHT_LIST, WEIGHT_NAMES, FONT_STYLES
//   FONT_MODULES        the modules whose designers pick fonts: who may list them
//   fontFormat(bytes)   what the file's first bytes say it is, or null
//   familyProblem(name) why a name can't be a family (words to show), or null
//   brandFamilies(fonts)          the families, each once, in name order
//   fontFaceCss(fonts, { names, base })
//                       @font-face rules for the faces of the families named
//                       (every family when names isn't given), each address
//                       made absolute with base (prints and emails)
//   faceLabel(font)     'Acme Sans Bold italic'

import { cleanFontName, isFontName, isGoogleFont, FONT_WEIGHTS } from './fonts.js'

export const BRAND_FONT_LIMITS = Object.freeze({ files: 20, bytes: 2 * 1024 * 1024 })

export const FONT_FORMATS = Object.freeze({
  woff2: Object.freeze({ ext: 'woff2', mime: 'font/woff2', css: 'woff2', label: 'WOFF2' }),
  woff:  Object.freeze({ ext: 'woff', mime: 'font/woff', css: 'woff', label: 'WOFF' }),
  ttf:   Object.freeze({ ext: 'ttf', mime: 'font/ttf', css: 'truetype', label: 'TTF' }),
  otf:   Object.freeze({ ext: 'otf', mime: 'font/otf', css: 'opentype', label: 'OTF' }),
})

export const FONT_WEIGHT_LIST = Object.freeze([100, 200, 300, 400, 500, 600, 700, 800, 900])
export const WEIGHT_NAMES = Object.freeze({
  100: 'Thin', 200: 'Extra light', 300: 'Light', 400: 'Regular', 500: 'Medium',
  600: 'Semi bold', 700: 'Bold', 800: 'Extra bold', 900: 'Black',
})
export const FONT_STYLES = Object.freeze(['normal', 'italic'])

// As the designers' own pages: the website, printed menus, menu screens,
// the kiosk (Till & kiosk setup), gift vouchers and guest emails.
export const FONT_MODULES = Object.freeze(['website', 'menus', 'screens', 'pos_setup', 'vouchers', 'email_templates'])

/**
 * A font file's format from its first four bytes: WOFF2 ('wOF2'), WOFF
 * ('wOFF'), TrueType (0x00010000 or 'true') or OpenType with CFF ('OTTO').
 * Anything else (a collection 'ttcf', a picture, a zip): null. Never the
 * file's name or the browser's type.
 */
export function fontFormat(bytes) {
  if (!bytes || bytes.length < 12) return null
  const sig = String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3])
  if (sig === 'wOF2') return 'woff2'
  if (sig === 'wOFF') return 'woff'
  if (sig === 'OTTO') return 'otf'
  if (sig === 'true' || (bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0)) return 'ttf'
  return null
}

/** Why a name can't be a family of the group's own (words to show), or null. */
export function familyProblem(name, { listed = [] } = {}) {
  const t = cleanFontName(name)
  if (!t) return 'Give the font a name of up to 60 letters, digits, spaces and hyphens.'
  // A page matches font names whatever their capitals: 'inter' is Inter.
  // listed: other font lists' names (kiosk and menu screen display fonts),
  // given by the upload route so this file stays small for the admin.
  const low = t.toLowerCase()
  const google = [...Object.keys(FONT_WEIGHTS), ...listed].find(n => String(n).toLowerCase() === low)
  if (google) return google + ' is on the font lists already: pick it there, or give yours another name.'
  return null
}

/** The families, each once, in name order. */
export function brandFamilies(fonts) {
  return [...new Set((fonts || []).map(f => f?.family).filter(isFontName))].sort((a, b) => a.localeCompare(b))
}

/** A face as people name it: 'Acme Sans Bold italic'. */
export function faceLabel(font) {
  const w = WEIGHT_NAMES[font?.weight] || String(font?.weight || '')
  return [font?.family, w, font?.style === 'italic' ? 'italic' : ''].filter(Boolean).join(' ')
}

// A file's address safe inside url("..."): a path on the site or a web
// address, with no character that ends the CSS string.
const SAFE_URL = /^(\/(?!\/)|https?:\/\/)[^"'()\\\s<>]*$/i
// A file held in the rule itself (data: true), for a page that fetches
// nothing (the gift voucher's print file): a font's type and base64 only.
const DATA_URL = /^data:font\/(woff2|woff|ttf|otf);base64,[A-Za-z0-9+/]+={0,2}$/

function absolute(url, base) {
  if (!base || !url.startsWith('/')) return url
  return String(base).replace(/\/+$/, '') + url
}

/**
 * The @font-face rules for a group's fonts (see the header). fonts: rows of
 * brand_fonts ({ family, weight, style, format, url }); names: the families
 * the page uses (an array or a Set; every family when null). A face whose
 * name, format or address isn't safe is left out. font-display: swap, so the
 * words show in the fallback until the file is in; display 'block' waits for
 * the file (a print file). data: true takes files held as data addresses
 * (data:font/...;base64,...) as well.
 */
export function fontFaceCss(fonts, { names = null, base = '', data = false, display = 'swap' } = {}) {
  const want = names == null ? null : new Set(names)
  const out = []
  for (const f of fonts || []) {
    if (!f || !isFontName(f.family) || isGoogleFont(f.family)) continue
    if (want && !want.has(f.family)) continue
    const format = FONT_FORMATS[f.format]
    const weight = FONT_WEIGHT_LIST.includes(Number(f.weight)) ? Number(f.weight) : 400
    const style = f.style === 'italic' ? 'italic' : 'normal'
    const url = typeof f.url === 'string' ? absolute(f.url, base) : ''
    if (!format || !(SAFE_URL.test(url) || (data && DATA_URL.test(url)))) continue
    out.push('@font-face{font-family:"' + f.family + '";src:url("' + url + '") format("' + format.css + '");'
      + 'font-weight:' + weight + ';font-style:' + style + ';font-display:' + (display === 'block' ? 'block' : 'swap') + '}')
  }
  return out.join('\n')
}
