// shared/blockStyle.js
//
// The style model of a website block (docs/WEBSITE_BUILDER.md, step D1,
// 4 Dec 2026): the Design tab's settings, kept in the block's data.design,
// the same shape for every block. Nothing set means "as the theme".
//
//   design: {
//     scheme:     'light' | 'dark' | 'brand' | 'accent'
//     bg:         { type: 'colour',   colour }
//               | { type: 'gradient', from, to, angle }
//               | { type: 'image',    image_url, focal: [x, y], overlay: { colour, opacity } }
//     space:      { top, bottom, mobile: { top, bottom } }   steps 0 to 5
//     visibility: { devices: ['desktop'] | ['mobile'] }
//     colours:    { heading, text, link, button: { bg, fg }, card }        (step D2)
//     type:       { heading: { font, size, weight, case }, text: { font, size } }
//     box:        { border: { width, colour }, radius, shadow, width, min_height }
//   }
//
// The CSS class name in Advanced (decision 3: no custom CSS) is the block's
// data.css_class, cleaned by blockCssClass(); the wrapper carries it.
//
// Colours are theme role names (primary, accent, background, surface, text,
// muted, border) or a colour code, as ThemeColourPicker stores them.
//
// One rule for the site and the page builder: blocks/renderer.eta wraps
// every block (nested ones too) in <div class="blk"> carrying blockStyle()'s
// CSS, and the builder's BlockNode draws the same wrapper from the same
// function. blockBaseCss() is the page-wide part (head.eta, ThemeFrame).
//
// - A scheme sets the theme's colour variables (--c-bg, --c-text, ...) on the
//   wrapper, worked out from the theme's own colours, so every partial that
//   reads them follows, and blocks inside a container inherit it.
// - The wrapper paints the background (the scheme's, or design.bg) and then
//   sets --blk-bg: transparent, so a section with a background of its own
//   (background: var(--blk-bg, <its own>)) lets it show.
// - Spacing: a section's padding is var(--blk-pt, <its own>) and
//   var(--blk-pb, <its own>). Steps are the theme's boxed steps
//   (--boxed-step-1 to 5), 0 is none.
// - Phones: values for phones and visibility follow the device, the window
//   at MOBILE_MAX px or less on the site, the mobile preview in the builder.

import { cleanHex, contrast, mix, inkOn, luminance, readableOn } from './themeKit.js'
import { typedLink } from './links.js'
import { isFontName, themeFonts } from './fonts.js'
import { blockFont, THEME_FONT_VARS } from './headingBlock.js'

export const COLOUR_ROLES = ['primary', 'accent', 'background', 'surface', 'text', 'muted', 'border']
export const SCHEMES = ['light', 'dark', 'brand', 'accent']
export const BG_TYPES = ['colour', 'gradient', 'image']
// The gradient a new one starts as (and a new hero's background), and the
// shade over a first picture.
export const DEFAULT_GRADIENT = Object.freeze({ type: 'gradient', from: 'primary', to: 'accent', angle: 135 })
export const DEFAULT_SHADE = Object.freeze({ colour: '#000000', opacity: 0.4 })
export const DEVICES = ['desktop', 'mobile']
export const SPACE_STEPS = [0, 1, 2, 3, 4, 5]
export const GRADIENT_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315]
// The widest window that counts as a phone (as Columns' stacking width).
export const MOBILE_MAX = 700
// Blocks drawn without the wrapper: the header is sticky, which a wrapper
// of its own height would stop, and the footer is site chrome.
export const UNSTYLED_BLOCKS = new Set(['header', 'footer'])

/**
 * Whether the site draws a block: a hidden one (the builder's Hide on the
 * site, step E3) is left out with what is inside it. The header and footer
 * are never hidden: the site's chrome draws them whatever the flag says.
 * blocks/renderer.eta and the check before publishing (shared/publishCheck.js)
 * both ask this.
 */
export function blockShown(b) {
  return !!b && (!b.hidden || UNSTYLED_BLOCKS.has(b.type))
}

// Step D2: the type and box settings, each a short name the Design tab offers
// and the CSS it stands for. Sizes follow the window (clamp) so a phone gets
// a smaller heading without a phone value of its own.
export const HEADING_SIZES = Object.freeze({
  sm: 'clamp(1.25rem, 2.6vw, 1.5rem)', md: 'clamp(1.5rem, 3.6vw, 2.125rem)',
  lg: 'clamp(1.75rem, 4.6vw, 2.875rem)', xl: 'clamp(2rem, 6vw, 3.75rem)',
})
export const TEXT_SIZES = Object.freeze({ sm: '0.9375rem', md: '1rem', lg: '1.125rem', xl: '1.25rem' })
export const HEADING_WEIGHTS = [400, 500, 600, 700, 800, 900]
export const HEADING_CASES = ['none', 'upper']
export const RADII = Object.freeze({ none: '0px', sm: '8px', md: '16px', lg: '28px' })
export const SHADOWS = Object.freeze({
  sm: '0 1px 3px rgba(0, 0, 0, 0.12), 0 1px 2px rgba(0, 0, 0, 0.08)',
  md: '0 6px 18px rgba(0, 0, 0, 0.12)',
  lg: '0 18px 44px rgba(0, 0, 0, 0.18)',
})
// The block's own width (its box, background included), centred on the page.
export const BOX_WIDTHS = Object.freeze({ narrow: 720, medium: 960, wide: 1200 })
export const MIN_HEIGHTS = Object.freeze({ sm: '240px', md: '400px', lg: '560px', screen: '100vh' })
export const BORDER_WIDTHS = [0, 1, 2, 4, 8]
// Contrast under this is hard to read (WCAG AA for body text): the Design
// tab warns, and the publish check (shared/publishCheck.js) lists it.
export const MIN_CONTRAST = 4.5
// Blocks with their own fonts in Content (hero, heading, CTA strip, scrolling
// text): the Design tab's Type leaves their fonts to those settings.
export const OWN_FONT_BLOCKS = new Set(['hero', 'heading', 'cta_strip', 'scrolling_text'])

// The theme's colours with the site's defaults (head.eta and the builder's
// themeResolver.js both use this).
export function siteColours(config) {
  const c = (config && config.theme && config.theme.colors) || {}
  return {
    primary:    c.primary    || (config && config.primary_colour)   || '#630812',
    accent:     c.accent     || (config && config.secondary_colour) || '#f4a7b9',
    background: c.background || '#ffffff',
    surface:    c.surface    || '#f9f6f1',
    text:       c.text       || '#1a1a1a',
    muted:      c.muted      || '#666666',
    border:     c.border     || '#e5e7eb',
  }
}

const own = (o, k) => typeof k === 'string' && Object.hasOwn(o, k)
const isObj = v => v && typeof v === 'object' && !Array.isArray(v)

// A role name or a lower-case #rrggbb, or null.
export function colourValue(v) {
  if (COLOUR_ROLES.includes(v)) return v
  return cleanHex(v, null)
}

// A colour value as CSS: a role is the page's variable (--c-bg for the
// background), so inside a scheme it is the scheme's colour.
export function colourCss(v) {
  if (COLOUR_ROLES.includes(v)) return 'var(--c-' + (v === 'background' ? 'bg' : v) + ')'
  return cleanHex(v, null)
}

// A picture for a background: a path on the site or a web address, with no
// character that could end the CSS url("...") it is drawn in.
export function backgroundImageUrl(v) {
  const t = typedLink(v, { mail: false })
  // Brackets, quotes and spaces would end the CSS url(): written as their
  // %-codes, which name the same file (a pasted photo_(1).jpg).
  const u = t && t.replace(/[ '"()]/g, ch => '%' + ch.charCodeAt(0).toString(16).toUpperCase())
  return u && /^(\/(?!\/)|https?:\/\/)[^"'()\\\s<>]*$/i.test(u) ? u : null
}

function step(v) {
  const n = Number(v)
  return v !== null && v !== '' && Number.isInteger(n) && SPACE_STEPS.includes(n) ? n : null
}

const round = (n, places) => Math.round(n * 10 ** places) / 10 ** places
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n))

function normaliseBg(raw) {
  if (!isObj(raw) || !BG_TYPES.includes(raw.type)) return null
  if (raw.type === 'colour') {
    const colour = colourValue(raw.colour)
    return colour ? { type: 'colour', colour } : null
  }
  if (raw.type === 'gradient') {
    const angle = Number(raw.angle)
    return {
      type: 'gradient',
      from: colourValue(raw.from) || DEFAULT_GRADIENT.from,
      to: colourValue(raw.to) || DEFAULT_GRADIENT.to,
      angle: GRADIENT_ANGLES.includes(angle) ? angle : DEFAULT_GRADIENT.angle,
    }
  }
  const image_url = backgroundImageUrl(raw.image_url)
  if (!image_url) return null
  const f = Array.isArray(raw.focal) ? raw.focal.map(Number) : []
  const focal = f.length === 2 && f.every(Number.isFinite) ? f.map(n => round(clamp(n, 0, 1), 2)) : [0.5, 0.5]
  const out = { type: 'image', image_url, focal }
  const o = isObj(raw.overlay) ? raw.overlay : null
  const opacity = o ? Number(o.opacity) : 0
  if (o && Number.isFinite(opacity) && opacity > 0) {
    out.overlay = { colour: colourValue(o.colour) || '#000000', opacity: round(clamp(opacity, 0, 0.9), 2) }
  }
  return out
}

function normaliseSpace(raw) {
  if (!isObj(raw)) return null
  const out = {}
  for (const k of ['top', 'bottom']) { const n = step(raw[k]); if (n !== null) out[k] = n }
  if (isObj(raw.mobile)) {
    const m = {}
    for (const k of ['top', 'bottom']) { const n = step(raw.mobile[k]); if (n !== null) m[k] = n }
    if (Object.keys(m).length) out.mobile = m
  }
  return Object.keys(out).length ? out : null
}

function normaliseColours(raw) {
  if (!isObj(raw)) return null
  const out = {}
  for (const k of ['heading', 'text', 'link', 'card']) { const v = colourValue(raw[k]); if (v) out[k] = v }
  if (isObj(raw.button)) {
    const b = {}
    for (const k of ['bg', 'fg']) { const v = colourValue(raw.button[k]); if (v) b[k] = v }
    if (Object.keys(b).length) out.button = b
  }
  return Object.keys(out).length ? out : null
}

// A font choice: a theme font's key ('@heading', '@body', '@script') or a
// font's name (isFontName(): one on the Google list or one of the group's
// own, shared/brandFonts.js); anything else is the theme's.
function fontValue(v) {
  const f = String(v || '').trim()
  return Object.hasOwn(THEME_FONT_VARS, f) || isFontName(f) ? f : null
}

function normaliseType(raw) {
  if (!isObj(raw)) return null
  const out = {}
  const h = isObj(raw.heading) ? raw.heading : {}
  const heading = {}
  if (fontValue(h.font)) heading.font = fontValue(h.font)
  if (own(HEADING_SIZES, h.size)) heading.size = h.size
  if (HEADING_WEIGHTS.includes(Number(h.weight))) heading.weight = Number(h.weight)
  if (HEADING_CASES.includes(h.case)) heading.case = h.case
  if (Object.keys(heading).length) out.heading = heading
  const t = isObj(raw.text) ? raw.text : {}
  const text = {}
  if (fontValue(t.font)) text.font = fontValue(t.font)
  if (own(TEXT_SIZES, t.size)) text.size = t.size
  if (Object.keys(text).length) out.text = text
  return Object.keys(out).length ? out : null
}

function normaliseBox(raw) {
  if (!isObj(raw)) return null
  const out = {}
  if (isObj(raw.border)) {
    const w = Number(raw.border.width)
    if (BORDER_WIDTHS.includes(w) && w > 0) out.border = { width: w, colour: colourValue(raw.border.colour) || 'border' }
  }
  if (own(RADII, raw.radius)) out.radius = raw.radius
  if (own(SHADOWS, raw.shadow)) out.shadow = raw.shadow
  if (own(BOX_WIDTHS, raw.width)) out.width = raw.width
  if (own(MIN_HEIGHTS, raw.min_height)) out.min_height = raw.min_height
  return Object.keys(out).length ? out : null
}

// The design as stored: known keys only, within limits; what isn't set is
// left out. Showing on no device is showing on both (hiding a block is E3).
export function normaliseDesign(raw) {
  const s = isObj(raw) ? raw : {}
  const out = {}
  if (SCHEMES.includes(s.scheme)) out.scheme = s.scheme
  const bg = normaliseBg(s.bg)
  if (bg) out.bg = bg
  const space = normaliseSpace(s.space)
  if (space) out.space = space
  const devices = isObj(s.visibility) && Array.isArray(s.visibility.devices)
    ? DEVICES.filter(d => s.visibility.devices.includes(d)) : []
  if (devices.length === 1) out.visibility = { devices }
  const colours = normaliseColours(s.colours)
  if (colours) out.colours = colours
  const type = normaliseType(s.type)
  if (type) out.type = type
  const box = normaliseBox(s.box)
  if (box) out.box = box
  return out
}

/** The block's CSS class names (Advanced): up to three, letters, digits, - and _, each starting with a letter. */
export function blockCssClass(raw) {
  return String(raw || '').split(/[\s,]+/)
    .map(c => c.replace(/^\./, '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40))
    .filter(c => /^[A-Za-z]/.test(c) && !/^blk(-|$)/.test(c))
    .filter((c, i, a) => a.indexOf(c) === i)
    .slice(0, 3).join(' ')
}

/** The Google Fonts the Design tab's Type names (the site and the builder load them). */
export function designFonts(design) {
  const t = normaliseDesign(design).type || {}
  return [t.heading && t.heading.font, t.text && t.text.font]
    .map(f => blockFont(f, '').google).filter(Boolean)
}

/**
 * The look of a plain page a guest opens from a booking's link (managing it,
 * paying its deposit): the main colour with words that read on it, the same
 * colour as words on the page's white cards, and the theme's fonts. config is
 * the website's published settings (guestPageLook(), guestBookingSvc.js).
 */
export function guestPageStyle(config) {
  const primary = cleanHex(siteColours(config).primary, siteColours(null).primary)
  const f = themeFonts(config?.theme?.typography, config?.font_family)
  const font = v => (isFontName(v) ? v : 'Inter')
  return {
    primary, on_primary: inkOn(primary), heading: readableOn(primary, '#ffffff', 4.5),
    font_heading: font(f.heading), font_body: font(f.body),
  }
}

// The scheme's colours, from the theme's (siteColours()). Light is the
// page's own; Dark, Brand and Accent take a background and a text colour
// that reads on it, and mix the rest from those two. Primary and accent
// stay the theme's where they read on the background (3 to 1), else the
// text colour.
export function schemeColours(scheme, colours) {
  const t = {}
  for (const [k, v] of Object.entries(colours || {})) t[k] = cleanHex(v, null)
  const c = { ...siteColours(null), ...Object.fromEntries(Object.entries(t).filter(([, v]) => v)) }
  if (scheme === 'light' || !SCHEMES.includes(scheme)) {
    return { bg: c.background, surface: c.surface, text: c.text, muted: c.muted, border: c.border,
      primary: c.primary, accent: c.accent, onPrimary: null }
  }
  let bg, text
  if (scheme === 'dark') {
    bg = luminance(c.background) < 0.05 ? c.background : luminance(c.text) < 0.03 ? c.text : '#1f1f1f'
    text = luminance(c.background) > 0.6 && contrast(c.background, bg) >= 7 ? c.background : '#f5f5f5'
  } else {
    bg = scheme === 'brand' ? c.primary : c.accent
    text = contrast(c.background, bg) >= 4.5 ? c.background : inkOn(bg)
  }
  const reads = v => contrast(v, bg) >= 3
  const primary = [c.primary, c.accent].find(reads) || text
  return {
    bg, text,
    surface: mix(bg, text, 0.07),
    muted: mix(text, bg, 0.3),
    border: mix(bg, text, 0.2),
    primary,
    accent: reads(c.accent) ? c.accent : text,
    onPrimary: inkOn(primary),
  }
}

function rgba(hex, opacity) {
  const h = cleanHex(hex, '#000000')
  return 'rgba(' + [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)).join(', ') + ', ' + opacity + ')'
}

// A colour with some see-through, as CSS: a code as rgba(), a role mixed
// with transparent (it follows the scheme).
function seeThrough(v, opacity) {
  if (COLOUR_ROLES.includes(v)) return 'color-mix(in srgb, ' + colourCss(v) + ' ' + Math.round(opacity * 100) + '%, transparent)'
  return rgba(v, opacity)
}

// design.bg as a CSS background.
export function backgroundCss(bg) {
  if (!bg) return null
  if (bg.type === 'colour') return colourCss(bg.colour)
  if (bg.type === 'gradient') return 'linear-gradient(' + bg.angle + 'deg, ' + colourCss(bg.from) + ', ' + colourCss(bg.to) + ')'
  const at = Math.round(bg.focal[0] * 100) + '% ' + Math.round(bg.focal[1] * 100) + '%'
  const picture = 'url("' + bg.image_url + '") ' + at + ' / cover no-repeat'
  if (!bg.overlay) return picture
  const shade = seeThrough(bg.overlay.colour, bg.overlay.opacity)
  return 'linear-gradient(' + shade + ', ' + shade + '), ' + picture
}

const spaceVar = n => (n === 0 ? '0px' : 'var(--boxed-step-' + n + ')')

/**
 * The wrapper of one block: `css` (CSS properties, kebab-case, for
 * styleString() / styleObject() in shared/headingBlock.js) and `attrs`
 * (data-bg when the wrapper paints, data-hide with the device it hides on).
 */
export function blockStyle(design, colours) {
  const d = normaliseDesign(design)
  const css = {}
  const attrs = {}
  if (d.scheme) {
    const s = schemeColours(d.scheme, colours)
    Object.assign(css, {
      '--c-bg': s.bg, '--c-surface': s.surface, '--c-text': s.text, '--c-muted': s.muted,
      '--c-border': s.border, '--c-primary': s.primary, '--c-accent': s.accent,
      // Light keeps the page's own button ink: initial drops what a
      // coloured block around it set, so var(--c-on-primary, #fff) falls back.
      '--c-on-primary': s.onPrimary || 'initial',
      color: 'var(--c-text)',
    })
  }
  const paint = d.bg ? backgroundCss(d.bg) : d.scheme ? 'var(--c-bg)' : null
  if (paint) {
    css.background = paint
    css['--blk-bg'] = 'transparent'
    attrs['data-bg'] = d.bg ? d.bg.type : 'scheme'
  }
  const sp = d.space || {}
  if (sp.top != null) css['--blk-pt-d'] = spaceVar(sp.top)
  if (sp.bottom != null) css['--blk-pb-d'] = spaceVar(sp.bottom)
  if (sp.mobile && sp.mobile.top != null) css['--blk-pt-m'] = spaceVar(sp.mobile.top)
  if (sp.mobile && sp.mobile.bottom != null) css['--blk-pb-m'] = spaceVar(sp.mobile.bottom)
  if (d.visibility) attrs['data-hide'] = d.visibility.devices[0] === 'desktop' ? 'mobile' : 'desktop'

  // Step D2. What is set is named in data-set, which the page-wide rules
  // (blockBaseCss) read: those rules reach the block's headings, links and
  // buttons over the partials' own inline styles, so every block follows
  // without a change to its partial. A scheme starts them at its colours,
  // so blocks inside it don't take an outer block's.
  const set = []
  if (d.scheme) {
    Object.assign(css, {
      '--blk-heading': 'var(--c-primary)', '--blk-link': 'var(--c-primary)',
      '--blk-btn-bg': 'var(--c-primary)', '--blk-btn-fg': 'var(--c-on-primary, #fff)',
    })
  }
  const c = d.colours || {}
  if (c.text) {
    // A variable set to itself is invalid (the colour would be lost): Text
    // leaves --c-text as it is (the scheme's, or the theme's), Muted leaves
    // --c-muted.
    const tv = colourCss(c.text)
    if (c.text !== 'text') css['--c-text'] = tv
    if (c.text !== 'muted') css['--c-muted'] = 'color-mix(in srgb, ' + tv + ' 72%, transparent)'
    css.color = 'var(--c-text)'
  }
  if (c.heading) { css['--blk-heading'] = colourCss(c.heading); set.push('heading') }
  if (c.link) { css['--blk-link'] = colourCss(c.link); set.push('link') }
  if (c.button) {
    const bg = c.button.bg ? colourCss(c.button.bg) : 'var(--c-primary)'
    css['--blk-btn-bg'] = bg
    css['--blk-btn-fg'] = c.button.fg ? colourCss(c.button.fg) : (c.button.bg ? inkOnCss(c.button.bg, colours, d.scheme) : 'var(--c-on-primary, #fff)')
    set.push('button')
  }
  if (c.card) css['--blk-card'] = colourCss(c.card)

  const t = d.type || {}
  // Fonts: the block's own --blk-hf / --blk-tf, which the page-wide rules
  // read, and --f-heading / --f-body for what the partials draw with their
  // own var(--f-...). Never a variable set to itself, or two set to each
  // other (Theme body for headings with Theme heading for text): invalid
  // values, and both fonts would be lost.
  const hf = t.heading?.font ? blockFont(t.heading.font, 'var(--f-heading)').family : null
  const tf = t.text?.font ? blockFont(t.text.font, 'var(--f-body)').family : null
  const swapped = hf === 'var(--f-body)' && tf === 'var(--f-heading)'
  if (hf) {
    css['--blk-hf'] = hf
    if (hf !== 'var(--f-heading)' && !swapped) css['--f-heading'] = hf
  }
  if (tf) {
    css['--blk-tf'] = tf
    if (tf !== 'var(--f-body)' && !swapped) css['--f-body'] = tf
    css['font-family'] = 'var(--blk-tf)'
  }
  if (t.heading) {
    if (t.heading.font) set.push('hfont')
    if (t.heading.size) { css['--blk-h-size'] = HEADING_SIZES[t.heading.size]; set.push('hsize') }
    if (t.heading.weight) { css['--fw-heading'] = String(t.heading.weight); set.push('hweight') }
    if (t.heading.case) set.push(t.heading.case === 'upper' ? 'hupper' : 'hcase')
  }
  if (t.text) {
    if (t.text.font) set.push('tfont')
    if (t.text.size) { css['--blk-t-size'] = TEXT_SIZES[t.text.size]; set.push('tsize') }
  }

  const b = d.box || {}
  if (b.border) css.border = b.border.width + 'px solid ' + colourCss(b.border.colour)
  if (b.radius) { css['border-radius'] = RADII[b.radius]; if (b.radius !== 'none') css.overflow = 'hidden' }
  if (b.shadow) css['box-shadow'] = SHADOWS[b.shadow]
  if (b.width) {
    css['max-width'] = 'min(' + BOX_WIDTHS[b.width] + 'px, calc(100% - 2 * var(--boxed-pad, 16px)))'
    css['margin-left'] = 'auto'
    css['margin-right'] = 'auto'
  }
  if (b.min_height) {
    css['min-height'] = MIN_HEIGHTS[b.min_height]
    Object.assign(css, { display: 'flex', 'flex-direction': 'column', 'justify-content': 'center' })
  }
  if (set.length) attrs['data-set'] = set.join(' ')
  return { css, attrs, design: d }
}

// The ink for a button colour: a code's own, worked out once; a role's from
// the theme (or the scheme) as the site draws it.
function inkOnCss(v, colours, scheme) {
  const hex = COLOUR_ROLES.includes(v) ? roleHex(v, colours, scheme) : cleanHex(v, null)
  return hex ? inkOn(hex) : '#ffffff'
}

// A colour value as a code: a role is the theme's colour, or the scheme's.
function roleHex(v, colours, scheme) {
  if (!COLOUR_ROLES.includes(v)) return cleanHex(v, null)
  const s = schemeColours(scheme || 'light', colours)
  return s[v === 'background' ? 'bg' : v] || null
}

// Tints of the block's text colour, for cards, lines and dividers that read
// on any scheme (the order options' cards, the reviews band's rules).
export const INK = {
  faint: 'color-mix(in srgb, var(--c-text) 5%, transparent)',
  line: 'color-mix(in srgb, var(--c-text) 15%, transparent)',
  rule: 'color-mix(in srgb, var(--c-text) 25%, transparent)',
}

// The colours a band block (order options, reviews band) draws with: the
// wrapper's background and the theme's or the scheme's variables, so they
// read on any scheme. The partials and the canvas both take them from here.
export const BAND = Object.freeze({
  bg: 'var(--blk-bg, transparent)', fg: 'var(--c-text)', muted: 'var(--c-muted)',
  tag: 'var(--c-primary)', star: 'var(--c-primary)',
  badgeBg: 'var(--c-primary)', badgeFg: 'var(--c-on-primary, #fff)',
  card: 'var(--blk-card, ' + INK.faint + ')', cardBd: INK.line, divider: INK.rule,
})

// Whether the block sits on a colour of its own: a Dark, Brand or Accent
// scheme, or a picture or gradient with no scheme. The hero and the CTA
// strip draw their words and buttons in white then, as before D1.
export function onColour(design) {
  const d = normaliseDesign(design)
  if (d.scheme) return d.scheme !== 'light'
  return !!d.bg && (d.bg.type === 'image' || d.bg.type === 'gradient')
}

// Whether the block's words are white: a picture or gradient with no scheme
// (with a scheme they take the scheme's colours). Only the blocks in
// WHITE_WORD_BLOCKS do this; every other block keeps the theme's text colour.
export const WHITE_WORD_BLOCKS = new Set(['hero', 'cta_strip'])
export function whiteWords(design) {
  const d = normaliseDesign(design)
  return !d.scheme && !!d.bg && (d.bg.type === 'image' || d.bg.type === 'gradient')
}

// The design with a picture as its background (url), or with Picture chosen
// and none picked yet (no url). A picture that replaces another keeps its
// focal point and shade; a first picture is centred under a 40% black shade.
export function withPicture(design, url) {
  const d = design && typeof design === 'object' ? design : {}
  if (!url) return { ...d, bg: { type: 'image', image_url: null } }
  const was = d.bg && d.bg.type === 'image' && d.bg.image_url ? d.bg : null
  const bg = { type: 'image', image_url: url, focal: (was && was.focal) || [0.5, 0.5] }
  const overlay = was ? was.overlay : { ...DEFAULT_SHADE }
  if (overlay) bg.overlay = overlay
  return { ...d, bg }
}

// The wrapper's class: the block's id kept to safe characters.
export function blockClass(id, fallback = 'x') {
  const safe = String(id ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64)
  return 'blk-' + (safe || String(fallback).replace(/[^A-Za-z0-9_-]/g, '') || 'x')
}

/**
 * The page-wide rules, once per page: each wrapper starts its variables
 * afresh (a block inside a container doesn't take its container's spacing
 * or background), and on phones the phone values win and a block shown on
 * desktop only is hidden. `preview` is the builder: its phone is the mobile
 * preview ([data-preview="mobile"]), not the window, and a block hidden on
 * the device previewed is faded rather than hidden, so it can be selected.
 * `scope` prefixes every rule (the builder's canvas class).
 */
export function blockBaseCss({ preview = false, scope = '' } = {}) {
  const p = scope ? scope + ' ' : ''
  const base = p + '.blk{--blk-bg:initial;--blk-pt-d:initial;--blk-pb-d:initial;--blk-pt-m:initial;--blk-pb-m:initial;'
    + '--blk-pt:var(--blk-pt-d);--blk-pb:var(--blk-pb-d);scroll-margin-top:5.5rem}'
    + designCss(p)
  const phoneVars = '{--blk-pt:var(--blk-pt-m,var(--blk-pt-d));--blk-pb:var(--blk-pb-m,var(--blk-pb-d))}'
  if (preview) {
    const m = '[data-preview="mobile"] ' + p
    const dsk = '[data-preview="desktop"] ' + p
    return base + m + '.blk' + phoneVars
      + m + '.blk[data-hide="mobile"]>:not(.blk-note),' + dsk + '.blk[data-hide="desktop"]>:not(.blk-note){opacity:.35}'
  }
  return base + '@media (max-width: ' + MOBILE_MAX + 'px){' + p + '.blk' + phoneVars
    + p + '.blk[data-hide="mobile"]{display:none!important}}'
    + '@media (min-width: ' + (MOBILE_MAX + 1) + 'px){' + p + '.blk[data-hide="desktop"]{display:none!important}}'
}

// The Design tab's type and colour settings reaching a block's headings,
// words, links and buttons (step D2), named by the wrapper's data-set. They
// are !important so they win over the partials' own inline styles: the
// operator set them on this block. A button is a link marked data-btn in
// its partial (data-btn="2" an outline button).
const HEADINGS = ':is(h1,h2,h3,h4,h5,h6)'
const WORDS = ':is(p,li,blockquote,dd,dt,figcaption,td,th)'
function designCss(p) {
  const r = (flag, sel, body) => p + '.blk[data-set~="' + flag + '"] ' + sel + '{' + body + '}'
  return r('heading', HEADINGS, 'color:var(--blk-heading)!important')
    + r('link', 'a:not([data-btn])', 'color:var(--blk-link)!important')
    + r('button', '[data-btn]:not([data-btn="2"])', 'background:var(--blk-btn-bg)!important;color:var(--blk-btn-fg)!important;border-color:var(--blk-btn-bg)!important')
    + r('button', '[data-btn="2"]', 'background:transparent!important;color:var(--blk-btn-bg)!important;border-color:var(--blk-btn-bg)!important')
    + r('hfont', HEADINGS, 'font-family:var(--blk-hf)!important')
    + r('hsize', ':is(h1,h2)', 'font-size:var(--blk-h-size)!important;line-height:1.15!important')
    + r('hweight', HEADINGS, 'font-weight:var(--fw-heading)!important')
    + r('hupper', HEADINGS, 'text-transform:uppercase!important;letter-spacing:.04em!important')
    + r('hcase', HEADINGS, 'text-transform:none!important;letter-spacing:normal!important')
    + r('tfont', WORDS, 'font-family:var(--blk-tf)!important')
    + r('tsize', WORDS, 'font-size:var(--blk-t-size)!important')
}

// The colours a block draws with as codes (1 to 21 contrast is worked out on
// these): its background (null on a picture), words, headings, links and
// button. A gradient is measured at its middle, where the words usually sit.
// `type` is the block's: the hero and the CTA strip write in white on a
// gradient or picture with no scheme.
function drawnColours(d, colours, type) {
  const s = schemeColours(d.scheme || 'light', colours)
  const hex = v => roleHex(v, colours, d.scheme)
  let bg = s.bg
  if (d.bg && d.bg.type === 'image') bg = null
  if (d.bg && d.bg.type === 'colour') bg = hex(d.bg.colour)
  if (d.bg && d.bg.type === 'gradient') {
    const a = hex(d.bg.from), b = hex(d.bg.to)
    bg = a && b ? mix(a, b, 0.5) : null
  }
  const c = d.colours || {}
  const white = WHITE_WORD_BLOCKS.has(type) && whiteWords(d)
  const text = c.text ? hex(c.text) : white ? '#ffffff' : s.text
  const btnBg = c.button && c.button.bg ? hex(c.button.bg) : s.primary
  const btnFg = c.button && c.button.fg ? hex(c.button.fg) : (c.button && c.button.bg ? inkOn(btnBg) : (s.onPrimary || inkOn(s.primary)))
  return {
    bg, text,
    heading: c.heading ? hex(c.heading) : null,
    link: c.link ? hex(c.link) : null,
    button: c.button ? { bg: btnBg, fg: btnFg } : null,
  }
}

/**
 * Each colour pair the Design tab set that can be measured, with its
 * contrast (1 to 21): [{ part, what, ratio }], part being 'text', 'heading',
 * 'link' or 'button'. The words are measured only when the background or
 * the words were set (a scheme, a background, a text colour); headings and
 * links when theirs were; the button against its own colour. Pictures are
 * skipped (their colours aren't known). The Design tab warns under 4.5 and
 * the publish check (shared/publishCheck.js) lists them.
 */
export function designContrasts(design, colours, type) {
  const d = normaliseDesign(design)
  const k = drawnColours(d, colours, type)
  const c = d.colours || {}
  const out = []
  const add = (part, what, a, b) => { if (a && b) out.push({ part, what, ratio: contrast(a, b) }) }
  if (d.scheme || d.bg || c.text) add('text', 'words', k.text, k.bg)
  if (c.heading) add('heading', 'headings', k.heading, k.bg)
  if (c.link) add('link', 'links', k.link, k.bg)
  if (k.button) add('button', 'button words', k.button.fg, k.button.bg)
  return out
}

// The contrast of the block's words on its background colour (1 to 21), or
// null when there is nothing to check (a picture, or no colours set).
export function designContrast(design, colours, type) {
  const hit = designContrasts(design, colours, type).find(x => x.part === 'text')
  return hit ? hit.ratio : null
}
