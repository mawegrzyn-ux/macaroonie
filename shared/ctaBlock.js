// shared/ctaBlock.js
//
// The website CTA strip: one implementation of its look, used by the live
// site (api/src/views/site/blocks/cta_strip.eta, through siteRenderer.js's
// `siteBlocks`) and the page-builder canvas (CtaStripCanvas in
// canvas/blockCanvas.jsx), so the preview can't drift from what publishes.
// The shape follows shared/headingBlock.js. Plain ESM, no dependencies
// beyond the other shared modules.
//
// Block data (defaults in CTA_DEFAULTS):
//   heading, subheading, ctas [{ text, link, style: primary | secondary }]
//   bg_style        primary | accent | dark | light
//   align           left | center | right
//   visual          none | icon | image
//   icon            a CTA_ICONS key; icon_url (your own picture) wins over it
//   icon_place      above | sides (either side of the heading)
//   icon_size       sm | md | lg
//   image_url, image_side (left | right)   a picture beside the text
//   heading_font    '' = theme heading font, '@body' = theme body font,
//                   or a Google Font name from shared/fonts.js
//   heading_size    sm | md | lg | xl | xxl (the Heading block's scale)
//   heading_weight  '' = theme heading weight, or 300..900
//   heading_italic, heading_caps   booleans
//   text_font       '' = theme body font, '@heading' = theme heading font,
//                   or a Google Font name
//   text_size       sm | md | lg
//   text_italic     boolean
//   button_font     '' = theme body font, '@heading', or a Google Font name
//   button_caps     boolean
//   container, boxed_step   shared with every sectional block

import { FONT_WEIGHTS, fontStack } from './fonts.js'
import { HEADING_SIZES } from './headingBlock.js'
import { typedLink } from './links.js'

export const CTA_DEFAULTS = {
  heading: 'Hungry?',
  subheading: '',
  ctas: [{ text: 'Book a table', link: '#reservations', style: 'primary' }],
  bg_style: 'primary',
  align: 'center',
  visual: 'none',
  icon: 'chilli',
  icon_url: null,
  icon_place: 'above',
  icon_size: 'md',
  image_url: null,
  image_side: 'right',
  heading_font: '',
  heading_size: 'md',
  heading_weight: '',
  heading_italic: false,
  heading_caps: false,
  text_font: '',
  text_size: 'md',
  text_italic: false,
  button_font: '',
  button_caps: false,
  container: 'boxed',
}

// The built-in icons: line drawings in api/public/template-assets/onethai/icons,
// drawn as a mask in the band's colour so they suit any background.
export const CTA_ICON_BASE = '/template-assets/onethai/icons/'
export const CTA_ICONS = [
  { key: 'chilli',           label: 'Chilli',            file: 'icon-chilli.png' },
  { key: 'chilli-small',     label: 'Small chilli',      file: 'icon-chilli-small.png' },
  { key: 'garlic',           label: 'Garlic',            file: 'icon-garlic.png' },
  { key: 'ginger',           label: 'Ginger',            file: 'icon-ginger.png' },
  { key: 'lemon',            label: 'Lemon',             file: 'icon-lemon.png' },
  { key: 'lime-wedge',       label: 'Lime wedge',        file: 'icon-lime-wedge.png' },
  { key: 'coconut',          label: 'Coconut',           file: 'icon-coconut.png' },
  { key: 'star-anise',       label: 'Star anise',        file: 'icon-star-anise.png' },
  { key: 'thai-basil',       label: 'Basil sprig',       file: 'icon-thai-basil.png' },
  { key: 'basil-cluster',    label: 'Basil leaves',      file: 'icon-basil-cluster.png' },
  { key: 'coriander',        label: 'Coriander',         file: 'icon-coriander.png' },
  { key: 'kaffir-leaf',      label: 'Lime leaf',         file: 'icon-kaffir-leaf.png' },
  { key: 'lemongrass-bunch', label: 'Lemongrass',        file: 'icon-lemongrass-bunch.png' },
  { key: 'lemongrass-cross', label: 'Crossed lemongrass', file: 'icon-lemongrass-cross.png' },
  { key: 'chopsticks',       label: 'Chopsticks',        file: 'icon-chopsticks.png' },
  { key: 'spoon',            label: 'Spoon',             file: 'icon-spoon.png' },
  { key: 'frangipani',       label: 'Frangipani',        file: 'icon-frangipani.png' },
  { key: 'sakura-bloom',     label: 'Blossom',           file: 'icon-sakura-bloom.png' },
  { key: 'sakura-branch',    label: 'Blossom branch',    file: 'icon-sakura-branch.png' },
  { key: 'swirl-ornament',   label: 'Swirl',             file: 'icon-swirl-ornament.png' },
]
const ICON_BY_KEY = Object.fromEntries(CTA_ICONS.map(i => [i.key, i]))

/** The built-in icon's address, or null for an unknown key. */
export function ctaIconSrc(key) {
  const i = ICON_BY_KEY[key]
  return i ? CTA_ICON_BASE + i.file : null
}

const BANDS = {
  primary: { bg: 'var(--c-primary)', fg: '#fff', icon: '#fff' },
  accent:  { bg: 'var(--c-accent)',  fg: '#fff', icon: '#fff' },
  dark:    { bg: '#111',             fg: '#fff', icon: '#fff' },
  light:   { bg: 'var(--c-surface)', fg: 'var(--c-text)', icon: 'var(--c-primary)' },
}
const ICON_PX = { sm: 40, md: 64, lg: 96 }
const TEXT_SIZE = {
  sm: 'var(--fs-base, 16px)',
  md: 'calc(var(--fs-base, 16px) * 1.1)',
  lg: 'calc(var(--fs-base, 16px) * 1.35)',
}
const WEIGHTS = new Set(['300', '400', '500', '600', '700', '800', '900'])
const ALIGNS = ['left', 'center', 'right']

function oneOf(v, list, fallback) { return list.includes(v) ? v : fallback }

/** A font choice -> { family, google }: '' and the '@' choices are the theme's own. */
function fontChoice(v, themeVar, otherKey, otherVar) {
  const f = String(v || '').trim()
  if (f && FONT_WEIGHTS[f]) return { family: fontStack(f), google: f }
  if (f === otherKey) return { family: otherVar, google: null }
  return { family: themeVar, google: null }
}

/** A picture address a block may show: a web address or a path on the site
 * (shared/links.js, rule 18). Drawn only as an <img>, never inside CSS. */
function pictureUrl(v) {
  return v ? typedLink(v, { mail: false }) : null
}

/**
 * Everything needed to draw the block, as plain objects of CSS properties
 * (kebab-case) plus a few flags. `styleString()` (shared/headingBlock.js)
 * turns one into a style attribute, `styleObject()` into a React style prop.
 */
export function ctaLayout(data) {
  const d = { ...CTA_DEFAULTS, ...(data || {}) }
  const band = BANDS[d.bg_style] || BANDS.primary
  const light = d.bg_style === 'light'
  const align = oneOf(d.align, ALIGNS, 'center')
  const justify = align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center'

  const imageUrl = d.visual === 'image' ? pictureUrl(d.image_url) : null
  const ownIcon = d.visual === 'icon' ? pictureUrl(d.icon_url) : null
  const builtIn = d.visual === 'icon' && !ownIcon ? ctaIconSrc(d.icon) : null
  const iconPlace = oneOf(d.icon_place, ['above', 'sides'], 'above')
  const iconPx = ICON_PX[d.icon_size] || ICON_PX.md
  // An image wants room for two columns; a strip of text stays narrow.
  const visual = imageUrl ? 'image' : (ownIcon || builtIn) ? 'icon' : 'none'
  const imageSide = d.image_side === 'left' ? 'left' : 'right'

  const hFont = fontChoice(d.heading_font, 'var(--f-heading)', '@body', 'var(--f-body)')
  const tFont = fontChoice(d.text_font, 'var(--f-body)', '@heading', 'var(--f-heading)')
  const bFont = fontChoice(d.button_font, 'var(--f-body)', '@heading', 'var(--f-heading)')
  const fontNames = { heading: hFont.google, text: tFont.google, button: bFont.google }

  const pad = d.boxed_step ? 'var(--boxed-step-' + Number(d.boxed_step) + ')' : 'var(--boxed-pad, 24px)'
  const maxW = d.container === 'full' ? 'none'
    : d.container === 'wide' ? '1100px'
    : visual === 'image' ? 'var(--cw, 1100px)' : '780px'
  const inner = d.container === 'full'
    ? { width: '100%', 'padding-left': pad, 'padding-right': pad, 'box-sizing': 'border-box' }
    : { 'max-width': maxW, margin: '0 auto', 'padding-left': pad, 'padding-right': pad, 'box-sizing': 'border-box' }

  // Square, and able to shrink with the space the strip has (a column, the
  // builder beside its settings, a phone), never below 24 px: the window's
  // width says nothing about a strip inside a column.
  const icon = {
    display: 'block', width: iconPx + 'px', 'max-width': '100%', height: 'auto', 'aspect-ratio': '1 / 1',
    flex: '0 1 ' + iconPx + 'px', 'min-width': '24px',
    ...(ownIcon ? { 'object-fit': 'contain' } : {
      'background-color': band.icon,
      '-webkit-mask': "url('" + builtIn + "') center / contain no-repeat",
      mask: "url('" + builtIn + "') center / contain no-repeat",
    }),
  }

  const styles = {
    section: { background: band.bg, color: band.fg, 'padding-top': '48px', 'padding-bottom': '48px' },
    inner,
    row: { display: 'flex', 'flex-wrap': 'wrap', 'align-items': 'center', gap: '40px' },
    media: { flex: '1 1 260px', 'min-width': '0' },
    image: { display: 'block', width: '100%', height: 'auto', 'max-height': '420px', 'object-fit': 'cover',
      'border-radius': 'var(--r-md, 8px)' },
    body: { flex: '1.4 1 320px', 'min-width': '0', 'text-align': align },
    iconAbove: { ...icon, margin: align === 'center' ? '0 auto 16px' : align === 'right' ? '0 0 16px auto' : '0 0 16px' },
    iconSide: icon,
    // Built-in drawings face the heading from both sides; your own picture is never flipped.
    iconSideRight: ownIcon ? icon : { ...icon, transform: 'scaleX(-1)' },
    headingRow: { display: 'flex', 'align-items': 'center', 'justify-content': justify, gap: '16px', margin: '0 0 8px' },
    heading: {
      'font-family': hFont.family,
      'font-size': HEADING_SIZES[d.heading_size] || HEADING_SIZES.md,
      'font-weight': WEIGHTS.has(String(d.heading_weight)) ? String(d.heading_weight) : 'var(--fw-heading, 700)',
      'font-style': d.heading_italic ? 'italic' : 'normal',
      'text-transform': d.heading_caps ? 'uppercase' : 'none',
      'letter-spacing': d.heading_caps ? '0.04em' : 'normal',
      'line-height': '1.15', color: band.fg, margin: '0 0 8px', 'overflow-wrap': 'break-word',
    },
    sub: {
      'font-family': tFont.family,
      'font-size': TEXT_SIZE[d.text_size] || TEXT_SIZE.md,
      'font-style': d.text_italic ? 'italic' : 'normal',
      'line-height': '1.5', color: band.fg, opacity: '0.9', margin: '0 0 20px',
    },
    buttons: { display: 'flex', gap: '12px', 'justify-content': justify, 'flex-wrap': 'wrap' },
  }
  const button = {
    display: 'inline-block', padding: '14px 32px', 'border-radius': 'var(--btn-r, 4px)',
    'font-family': bFont.family, 'font-weight': '600', 'text-decoration': 'none',
    'text-transform': d.button_caps ? 'uppercase' : 'none',
    'letter-spacing': d.button_caps ? '0.06em' : 'normal',
  }
  // Between two icons the heading shrinks with them, onto more lines, but
  // never narrower than its longest word.
  styles.headingInRow = { ...styles.heading, margin: '0', flex: '0 1 auto', 'min-width': 'min-content' }
  styles.buttonPrimary = { ...button, background: light ? 'var(--c-primary)' : '#fff',
    color: light ? '#fff' : 'var(--c-primary)', border: '2px solid transparent' }
  styles.buttonSecondary = { ...button, background: 'transparent', color: band.fg, border: '2px solid ' + band.fg }

  return {
    align, visual,
    iconPlace: visual === 'icon' ? iconPlace : null,
    // The picture to draw: ownIcon as an <img>, a built-in one as a masked <span>.
    iconSrc: ownIcon || builtIn,
    iconIsOwn: !!ownIcon,
    imageUrl, imageFirst: imageSide === 'left',
    fontNames,
    fonts: [...new Set(Object.values(fontNames).filter(Boolean))],
    styles,
  }
}
