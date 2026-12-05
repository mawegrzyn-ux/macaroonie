// shared/heroBlock.js
//
// The website hero: one implementation of its look, used by the live site
// (api/src/views/site/blocks/hero.eta, through siteRenderer.js's
// `siteBlocks`) and the page-builder canvas (HeroCanvas in
// canvas/blockCanvas.jsx), so the preview can't drift from what publishes.
// The shape follows shared/ctaBlock.js. Plain ESM.
//
// Block data (defaults in HERO_DEFAULTS):
//   eyebrow_text, show_dotted_divider    the small line above, an ornament
//   logo_url, logo_size (small | medium | large), flourish_left_url, flourish_right_url
//   heading, heading_html                the heading; words in <em> in
//                                        heading_html are its accent words
//   subheading, ctas [{ text, link, style: primary | secondary }]
//   height       small | medium | large | full
//   align        center | left
//   design       the Design tab (shared/blockStyle.js): background and scheme
//   heading_font    '' = theme heading font, '@body', '@script' (the theme's
//                   accent font) or a Google Font name from shared/fonts.js
//   heading_size    sm | md | lg | xl
//   heading_weight  '' = theme heading weight, or 300..900
//   heading_italic, heading_caps   booleans
//   accent_font     the accent words (<em>): '' = the theme's accent font,
//                   '@heading', '@body' or a Google Font name
//   text_font       the small line above and the line below: '' = theme
//                   body font, '@heading', '@script' or a Google Font name
//   text_size       sm | md | lg (the line below)
//   text_italic     boolean (the line below)
//   button_font     '' = theme body font, '@heading', '@script' or a name
//   button_caps     boolean
//   container, boxed_step   shared with every sectional block

import { HEADING_WEIGHTS, blockFont, blockInner } from './headingBlock.js'
import { siteLink } from './links.js'
import { whiteWords } from './blockStyle.js'
import { accentFontStyle } from './fonts.js'

export const HERO_FONT_DEFAULTS = {
  heading_font: '',
  heading_size: 'md',
  heading_weight: '',
  heading_italic: false,
  heading_caps: false,
  accent_font: '',
  text_font: '',
  text_size: 'md',
  text_italic: false,
  button_font: '',
  button_caps: false,
}

// Sizes that shrink with the window, the hero being a page's first thing;
// md is the size every hero had before it had a choice.
export const HERO_SIZES = {
  sm: 'clamp(28px, 4vw, 44px)',
  md: 'clamp(32px, 5vw, 64px)',
  lg: 'clamp(36px, 6.5vw, 84px)',
  xl: 'clamp(40px, 8vw, 104px)',
}
const TEXT_SIZES = {
  sm: 'clamp(14px, 1.3vw, 18px)',
  md: 'clamp(16px, 1.6vw, 22px)',
  lg: 'clamp(18px, 2vw, 26px)',
}
const HEIGHTS = { small: '320px', medium: '520px', large: '680px', full: '100vh' }
const LOGO_PX = { small: 180, medium: 240, large: 320 }

const own = (map, k, fallback) => (Object.hasOwn(map, k) ? map[k] : fallback)

/**
 * The hero's words in italics (<em> in heading_html), drawn from CSS
 * variables each heading sets for itself (styles.heading), so two heroes on
 * one page keep their own. The same rule on the site and in the builder.
 */
export const HERO_ACCENT_CSS =
  '.hero-heading em{font-family:var(--hero-em-font);font-style:var(--hero-em-style);' +
  'font-weight:600;color:var(--hero-em-colour);font-size:1.15em;letter-spacing:0}'

/**
 * How the accent words stand: a handwriting font upright, any other font in
 * italics, as the words were written. The theme's accent font is known only
 * to the page, which says it in --f-script-style (head.eta, ThemeFrame).
 */
function accentStyle(v) {
  const f = String(v || '').trim()
  if (!f || f === '@script') return 'var(--f-script-style, normal)'
  return accentFontStyle(f)
}

/**
 * Everything the hero draws, from its data: what shows, the fonts to load
 * and the CSS of each part (objects of CSS properties; styleString() for the
 * site, styleObject() for the builder).
 */
/**
 * The hero heading's HTML as the site and the builder draw it: its words,
 * with <em> for the accent words (an <i> becomes one) and <br>; any other
 * tag is dropped (its words kept) and every attribute with it. Text is
 * escaped, keeping the entities already written. Unclosed <em>s are closed.
 */
export function heroHeadingHtml(raw) {
  const s = String(raw == null ? '' : raw)
  let out = ''
  let open = 0
  const text = t => t.replace(/&(?!(?:[a-z][a-z0-9]*|#\d+|#x[0-9a-f]+);)/gi, '&amp;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  for (const m of s.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b[^>]*>|([^<]+)|</g)) {
    if (m[3] != null) { out += text(m[3]); continue }
    if (!m[2]) { out += '&lt;'; continue }
    const tag = m[2].toLowerCase()
    if (tag === 'br') { if (!m[1]) out += '<br>'; continue }
    if (tag !== 'em' && tag !== 'i') continue
    if (m[1]) { if (open > 0) { open--; out += '</em>' } }
    else { open++; out += '<em>' }
  }
  while (open-- > 0) out += '</em>'
  return out
}

export function heroLayout(d = {}) {
  const left = d.align === 'left'
  const white = whiteWords(d.design)
  const fg = white ? '#fff' : 'var(--c-text)'
  const mark = white ? '#fff' : 'var(--c-primary)'

  const hFont = blockFont(d.heading_font, 'var(--f-heading)')
  const aFont = blockFont(d.accent_font, 'var(--f-script)')
  const tFont = blockFont(d.text_font, 'var(--f-body)')
  const bFont = blockFont(d.button_font, 'var(--f-body)')
  const fontNames = { heading: hFont.google, accent: aFont.google, text: tFont.google, button: bFont.google }

  const cleanHtml = heroHeadingHtml(d.heading_html)
  const headingHtml = cleanHtml.replace(/<[^>]*>/g, '').trim() ? cleanHtml : null
  const logoPx = own(LOGO_PX, d.logo_size, LOGO_PX.medium)
  const buttons = (Array.isArray(d.ctas) ? d.ctas : []).map(b => {
    const primary = b?.style !== 'secondary'
    return { text: b?.text || '', link: siteLink(b?.link) || '#', style: primary ? 'primary' : 'secondary' }
  })

  const button = {
    display: 'inline-flex', 'align-items': 'center', gap: '10px',
    padding: '14px 28px', 'border-radius': '999px',
    'font-family': bFont.family, 'font-size': '0.95rem', 'font-weight': '500', 'text-decoration': 'none',
    'text-transform': d.button_caps ? 'uppercase' : 'none',
    'letter-spacing': d.button_caps ? '0.06em' : 'normal',
    transition: 'all 0.2s',
  }

  const styles = {
    section: {
      position: 'relative', 'min-height': own(HEIGHTS, d.height, HEIGHTS.medium),
      display: 'flex', 'align-items': 'center', 'justify-content': left ? 'flex-start' : 'center',
      color: fg, background: 'var(--blk-bg, transparent)',
    },
    inner: {
      // The full width the container allows: in the flex section a box
      // with auto margins would shrink to its words and sit centred.
      ...blockInner(d, 'var(--cw)', '1400px'), width: '100%',
      position: 'relative', 'text-align': left ? 'left' : 'center',
      'padding-top': 'var(--blk-pt, 64px)', 'padding-bottom': 'var(--blk-pb, 64px)',
    },
    eyebrow: {
      'font-family': tFont.family, 'text-transform': 'uppercase', 'letter-spacing': '0.18em',
      'font-size': '0.72rem', 'font-weight': '500', color: mark, opacity: '0.85', 'margin-bottom': '8px',
    },
    divider: {
      display: 'flex', 'align-items': 'center', 'justify-content': 'center', gap: '14px',
      margin: '12px 0', color: mark,
    },
    logoRow: {
      display: 'flex', 'justify-content': 'center', 'align-items': 'center', gap: '24px',
      margin: '20px 0 30px', position: 'relative',
    },
    logo: { width: logoPx + 'px', height: logoPx + 'px', 'object-fit': 'contain' },
    flourish: { width: '60px', height: 'auto', opacity: '0.5' },
    heading: {
      'font-family': hFont.family,
      'font-size': own(HERO_SIZES, d.heading_size, HERO_SIZES.md),
      'font-weight': HEADING_WEIGHTS.has(String(d.heading_weight)) ? String(d.heading_weight) : 'var(--fw-heading, 700)',
      'font-style': d.heading_italic ? 'italic' : 'normal',
      'text-transform': d.heading_caps ? 'uppercase' : 'none',
      'letter-spacing': d.heading_caps ? '0.04em' : '-0.02em',
      'line-height': '1.05', margin: '0 0 16px', color: fg,
      '--hero-em-font': aFont.family,
      '--hero-em-style': accentStyle(d.accent_font),
      '--hero-em-colour': mark,
    },
    sub: {
      'font-family': tFont.family,
      'font-size': own(TEXT_SIZES, d.text_size, TEXT_SIZES.md),
      'font-style': d.text_italic ? 'italic' : 'normal',
      'max-width': '640px', margin: left ? '0' : '0 auto 24px',
      opacity: '0.95', 'line-height': '1.5', color: white ? '#fff' : 'var(--c-muted)',
    },
    buttons: {
      display: 'flex', gap: '14px', 'justify-content': left ? 'flex-start' : 'center',
      'flex-wrap': 'wrap', 'margin-top': '24px',
    },
    // On a picture or a colour the main button is white with the brand
    // colour's words; on the page's own background, the brand colour.
    buttonPrimary: white
      ? { ...button, background: '#fff', color: 'var(--c-primary)', border: '1px solid transparent' }
      : { ...button, background: 'var(--c-primary)', color: 'var(--c-on-primary, #fff)', border: '1px solid transparent' },
    buttonSecondary: { ...button, background: 'transparent', color: mark, border: '1px solid ' + mark },
  }

  return {
    headingHtml,
    heading: headingHtml ? null : (d.heading || ''),
    buttons,
    fontNames,
    fonts: [...new Set(Object.values(fontNames).filter(Boolean))],
    styles,
  }
}
