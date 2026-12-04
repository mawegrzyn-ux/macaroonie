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
//   }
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

import { cleanHex, contrast, mix, inkOn, luminance } from './themeKit.js'
import { typedLink } from './links.js'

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
  return out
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
  return { css, attrs, design: d }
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
  card: INK.faint, cardBd: INK.line, divider: INK.rule,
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
  const phoneVars = '{--blk-pt:var(--blk-pt-m,var(--blk-pt-d));--blk-pb:var(--blk-pb-m,var(--blk-pb-d))}'
  if (preview) {
    const m = '[data-preview="mobile"] ' + p
    const dsk = '[data-preview="desktop"] ' + p
    return base + m + '.blk' + phoneVars
      + m + '.blk[data-hide="mobile"]>:not(.blk-note),' + dsk + '.blk[data-hide="desktop"]>:not(.blk-note){opacity:.35}'
  }
  return base + '@media (max-width: ' + MOBILE_MAX + 'px){' + p + '.blk' + phoneVars
    + p + '.blk[data-hide="mobile"]{display:none}}'
    + '@media (min-width: ' + (MOBILE_MAX + 1) + 'px){' + p + '.blk[data-hide="desktop"]{display:none}}'
}

// The contrast of the block's words on its background colour (1 to 21), or
// null when there is nothing to check (a picture, or no colours set). `type`
// is the block's: the hero and the CTA strip write in white on a gradient.
// A gradient is measured at its middle, where the words usually sit.
export function designContrast(design, colours, type) {
  const d = normaliseDesign(design)
  if (!d.scheme && !d.bg) return null
  const s = schemeColours(d.scheme || 'light', colours)
  const roleHex = v => (COLOUR_ROLES.includes(v) ? s[v === 'background' ? 'bg' : v] : cleanHex(v, null))
  const text = WHITE_WORD_BLOCKS.has(type) && whiteWords(d) ? '#ffffff' : s.text
  let bg = s.bg
  if (d.bg && d.bg.type === 'image') return null
  if (d.bg && d.bg.type === 'colour') bg = roleHex(d.bg.colour)
  if (d.bg && d.bg.type === 'gradient') {
    const a = roleHex(d.bg.from), b = roleHex(d.bg.to)
    bg = a && b ? mix(a, b, 0.5) : null
  }
  return bg ? contrast(text, bg) : null
}
