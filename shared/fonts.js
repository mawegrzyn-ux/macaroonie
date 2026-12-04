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
 * the story stamp, and any block font set to Accent. Only a font from the
 * list above can be the accent font (it is written into CSS unquoted by the
 * template).
 */
export function themeFonts(typography, siteFont) {
  const t = typography || {}
  const accent = String(t.script_font || '').trim()
  return {
    heading: t.heading_font || siteFont || 'Inter',
    body: t.body_font || siteFont || 'Inter',
    accent: Object.hasOwn(FONT_WEIGHTS, accent) ? accent : ACCENT_FONT_DEFAULT,
  }
}

// CSS font-family value with a fallback of the same kind. Single quotes,
// so it can sit inside a double-quoted style="" attribute.
export function fontStack(name) {
  const generic = SCRIPT.has(name) ? 'cursive' : SERIF.has(name) ? 'serif' : 'sans-serif'
  return "'" + name + "', " + generic
}

// Fraunces also loads its optical-size axis (finer letters at small sizes),
// as the printed menu always has.
function familyParam(name) {
  const w = FONT_WEIGHTS[name]
  if (name === 'Fraunces') return 'family=Fraunces:opsz,wght@' + w.split(';').map(x => '9..144,' + x).join(';')
  return 'family=' + encodeURIComponent(name).replace(/%20/g, '+') + ':wght@' + w
}

// One stylesheet URL for the given fonts; unknown names are dropped.
export function googleFontsUrl(names) {
  const list = [...new Set(names || [])].filter(n => FONT_WEIGHTS[n])
  if (!list.length) return null
  return 'https://fonts.googleapis.com/css2?' + list.map(familyParam).join('&') + '&display=swap'
}
