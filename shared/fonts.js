// shared/fonts.js
//
// The Google Fonts the admin offers: the website builder's font list
// (Brand & theme, block editors, reservations widget) and the menu
// designer. Plain ESM, no dependencies.
//
// Google Fonts v2 returns HTTP 400 for the WHOLE stylesheet if any one
// requested weight is missing for any one font, so each font asks only
// for the weights it has. Two API-side copies (siteDataSvc.js,
// reservations_widget.eta) keep their own tables; add a new font to those
// too. head.eta, scrolling_text.eta and the builder read this one.
//
// A group's own fonts (shared/brandFonts.js, 22 Dec 2026) are named by any
// family name isFontName() takes: a font setting keeps such a name (the
// page draws it once its @font-face is on the page, else its fallback), and
// only a name on the Google list goes into a Google Fonts address.

export const FONT_WEIGHTS = {
  'Inter':              '300;400;500;600;700;800',
  'Fraunces':           '300;400;500;600;700;800',
  'Caveat':             '400;500;600;700',
  'Playfair Display':   '400;500;600;700;800',
  'Poppins':            '300;400;500;600;700;800',
  'Lora':               '400;500;600;700',
  'Montserrat':         '300;400;500;600;700;800',
  'Roboto':             '300;400;500;700',
  'Open Sans':          '300;400;500;600;700;800',
  'Source Sans Pro':    '300;400;600;700',
  'Raleway':            '300;400;500;600;700;800',
  'Merriweather':       '300;400;700;900',
  'Work Sans':          '300;400;500;600;700;800',
  'Karla':              '300;400;500;600;700;800',
  'DM Sans':            '400;500;700',
  'DM Serif Display':   '400',
  'Space Grotesk':      '300;400;500;600;700',
  'Manrope':            '300;400;500;600;700;800',
  'Cormorant Garamond': '300;400;500;600;700',
  'Libre Baskerville':  '400;700',
  'Nunito':             '300;400;500;600;700;800',
  'Rubik':              '300;400;500;600;700;800',
}

// What the pickers list, in this order.
export const FONT_OPTIONS = [
  'Inter', 'Fraunces', 'Caveat', 'Playfair Display', 'Poppins',
  'Lora', 'Montserrat', 'Roboto', 'Open Sans', 'Raleway',
  'Merriweather', 'Work Sans', 'Karla', 'DM Sans', 'DM Serif Display',
  'Space Grotesk', 'Manrope', 'Cormorant Garamond', 'Libre Baskerville',
  'Nunito', 'Rubik',
]

const SERIF = new Set([
  'Fraunces', 'Playfair Display', 'Lora', 'Merriweather', 'DM Serif Display',
  'Cormorant Garamond', 'Libre Baskerville',
])
const SCRIPT = new Set(['Caveat'])

// Fonts Google has no italic for (checked against Google Fonts, 5 Dec 2026:
// every other font here has an italic in each of its weights). Asking for
// one it lacks refuses the whole stylesheet, as a missing weight does.
const NO_ITALIC = new Set(['Caveat', 'Space Grotesk', 'Manrope'])

// A name every object has ('constructor', '__proto__'): never a family, so
// a lookup in a table of fonts can't take one for an entry.
const OBJECT_KEYS = new Set(Object.getOwnPropertyNames(Object.prototype))

/**
 * A font family's name safe to write into CSS and HTML as it is (inside
 * quotes or not quoted at all): 1 to 60 letters, digits, spaces and
 * hyphens, starting with a letter or digit, no double or end spaces, never
 * a name every object has. Google's names and the group's own (uploaded on
 * Brand & theme, shared/brandFonts.js) both pass.
 */
export function isFontName(v) {
  return typeof v === 'string' && v.length <= 60 && /^[\p{L}\p{N}](?:[\p{L}\p{N}-]| (?! ))*$/u.test(v)
    && !v.endsWith(' ') && !OBJECT_KEYS.has(v)
}

/** v trimmed and single-spaced when that is a font name (isFontName()), else null. */
export function cleanFontName(v) {
  const t = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : ''
  return isFontName(t) ? t : null
}

/** A font on the Google list, never one only the group has. */
export const isGoogleFont = name => typeof name === 'string' && Object.hasOwn(FONT_WEIGHTS, name)

/** A handwriting (script) font: words in it are drawn upright, never slanted. */
export const isScriptFont = name => SCRIPT.has(name)

/**
 * How words meant to stand out stand in a font: a handwriting font upright
 * ('normal'), any other in italics, as the words were written. The page's
 * --f-script-style (head.eta, themeResolver.js) and the hero's accent words.
 */
export const accentFontStyle = name => (isScriptFont(name) ? 'normal' : 'italic')

/** The theme's accent font when Brand & theme names none. */
export const ACCENT_FONT_DEFAULT = 'Caveat'

/**
 * The website theme's three fonts (`website_config.theme.typography`), with
 * their defaults, for the site (head.eta) and the builder (themeResolver.js):
 * heading and body (the site's own font, then Inter), and the accent font
 * (`script_font`), the handwritten touches: the hero's accent words, a
 * dish list's column headings, the inline menu's line, Order options' line,
 * the story stamp, and any block font set to Accent. A font from the list
 * above or one of the group's own (isFontName()) can be the accent font:
 * head.eta writes it into CSS in quotes.
 */
export function themeFonts(typography, siteFont) {
  const t = typography || {}
  const accent = String(t.script_font || '').trim()
  return {
    heading: t.heading_font || siteFont || 'Inter',
    body: t.body_font || siteFont || 'Inter',
    accent: isFontName(accent) ? accent : ACCENT_FONT_DEFAULT,
  }
}

/**
 * A block's font choice as a font's name, for a page drawn outside the
 * site's theme (the booking widget's frame): '@heading', '@body' and
 * '@script' become the theme's font (themeFonts()); a font's name
 * (isFontName(): the list's or the group's own) stays. Empty, or anything
 * else: null (the page's own default).
 */
export function themeFontName(value, typography, siteFont) {
  const v = String(value || '').trim()
  if (!v) return null
  const tf = themeFonts(typography, siteFont)
  const name = v === '@heading' ? tf.heading : v === '@body' ? tf.body : v === '@script' ? tf.accent : v
  return isFontName(name) ? name : null
}

// CSS font-family value with a fallback of the same kind. Single quotes,
// so it can sit inside a double-quoted style="" attribute.
export function fontStack(name) {
  const generic = SCRIPT.has(name) ? 'cursive' : SERIF.has(name) ? 'serif' : 'sans-serif'
  return "'" + name + "', " + generic
}

// Fraunces also loads its optical-size axis (finer letters at small sizes),
// as the printed menu always has. With italic, a font that has one also
// loads its italic in each weight (Google wants the upright tuples first,
// then the italic ones, each by weight), so italic words use the font's
// own italic letters rather than the browser's slant.
function familyParam(name, italic) {
  const w = FONT_WEIGHTS[name].split(';')
  const opsz = name === 'Fraunces' ? '9..144,' : ''
  const ital = italic && !NO_ITALIC.has(name)
  const axes = (ital ? 'ital,' : '') + (opsz ? 'opsz,' : '') + 'wght'
  const tuples = ital
    ? [...w.map(x => '0,' + opsz + x), ...w.map(x => '1,' + opsz + x)]
    : w.map(x => opsz + x)
  return 'family=' + encodeURIComponent(name).replace(/%20/g, '+') + ':' + axes + '@' + tuples.join(';')
}

/**
 * One stylesheet URL for the given fonts; unknown names are dropped.
 * { italic: true } also asks for each font's italic where it has one: the
 * website (its pages and the builder), where words can be set in italics.
 * Prints that embed every file (voucher cards) leave it off.
 */
export function googleFontsUrl(names, { italic = false } = {}) {
  const list = [...new Set(names || [])].filter(isGoogleFont)
  if (!list.length) return null
  return 'https://fonts.googleapis.com/css2?' + list.map(n => familyParam(n, italic)).join('&') + '&display=swap'
}
