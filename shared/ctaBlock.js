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
//   design          the Design tab (shared/blockStyle.js): the band's
//                   colours are its scheme, painted by the block's wrapper
//   align           left | center | right
//   visual          none | icon | image
//   icon            a CTA_ICONS key; icon_url (your own picture) wins over it
//   icon_place      above | sides (either side of the heading)
//   icon_size       sm | md | lg
//   image_url, image_side (left | right), image_alt   a picture beside the text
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

import { HEADING_SIZES, HEADING_WEIGHTS, blockFont, blockInner } from './headingBlock.js'
import { typedLink, siteLink } from './links.js'
import { onColour, whiteWords } from './blockStyle.js'

export const CTA_DEFAULTS = {
  heading: 'Hungry?',
  subheading: '',
  ctas: [{ text: 'Book a table', link: '#reservations', style: 'primary' }],
  align: 'center',
  visual: 'none',
  icon: 'chilli',
  icon_url: null,
  icon_place: 'above',
  icon_size: 'md',
  image_url: null,
  image_side: 'right',
  image_alt: '',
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

/** The button the editor and the canvas add. */
export const CTA_NEW_BUTTON = { text: 'New button', link: '#reservations', style: 'primary' }

// The built-in icons: line drawings in api/public/template-assets/onethai/icons,
// drawn as a mask in a colour that reads on the band (white, or the brand
// colour on a light band), so they suit any background.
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

// A key looked up in a table must be its own entry, never one every object
// has ('constructor', 'valueOf').
const own = (table, key, fallback) => (Object.hasOwn(table, key) ? table[key] : fallback)

/** The built-in icon's address, or null for an unknown key. */
export function ctaIconSrc(key) {
  const i = own(ICON_BY_KEY, key, null)
  return i ? CTA_ICON_BASE + i.file : null
}

/** The CSS that draws a picture as a mask: the shape of the picture, filled
 * with the element's background-color. */
export function ctaIconMask(src) {
  const m = "url('" + src + "') center / contain no-repeat"
  return { '-webkit-mask': m, mask: m }
}

const ICON_PX = { sm: 40, md: 64, lg: 96 }
const TEXT_SIZE = {
  sm: 'var(--fs-base, 16px)',
  md: 'calc(var(--fs-base, 16px) * 1.1)',
  lg: 'calc(var(--fs-base, 16px) * 1.35)',
}
const ALIGNS = ['left', 'center', 'right']

function oneOf(v, list, fallback) { return list.includes(v) ? v : fallback }
const words = v => String(v ?? '').trim()

/** A picture address a block may show: a web address or a path on the site
 * (shared/links.js, rule 18). Drawn only as an <img>, never inside CSS. */
function pictureUrl(v) {
  return v ? typedLink(v, { mail: false }) : null
}

/**
 * Everything needed to draw the block, as plain objects of CSS properties
 * (kebab-case) plus what to show. `styleString()` (shared/headingBlock.js)
 * turns one into a style attribute, `styleObject()` into a React style prop.
 *
 * `preview` is the builder's canvas: Picture chosen with no picture yet
 * keeps the picture's layout (imageUrl null), for an upload box where the
 * picture will go. The site draws a plain strip then.
 */
export function ctaLayout(data, { preview = false } = {}) {
  const d = { ...CTA_DEFAULTS, ...(data || {}) }
  // On a colour of its own (a Dark, Brand or Accent scheme, or a picture or
  // gradient) the words and icons take the scheme's text colour (white with
  // no scheme), and the main button is drawn in it.
  const coloured = onColour(d.design)
  const white = whiteWords(d.design)
  const ink = white ? '#fff' : 'var(--c-text)'
  const band = { fg: ink, icon: coloured ? ink : 'var(--c-primary)' }
  const align = oneOf(d.align, ALIGNS, 'center')
  const justify = align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center'

  const imageUrl = d.visual === 'image' ? pictureUrl(d.image_url) : null
  const ownIcon = d.visual === 'icon' ? pictureUrl(d.icon_url) : null
  const builtIn = d.visual === 'icon' && !ownIcon ? ctaIconSrc(d.icon) : null
  const iconPx = own(ICON_PX, d.icon_size, ICON_PX.md)
  const visual = imageUrl || (preview && d.visual === 'image') ? 'image'
    : (ownIcon || builtIn) ? 'icon' : 'none'
  const imageSide = d.image_side === 'left' ? 'left' : 'right'

  // What shows: the trimmed words, the buttons that have words, and the
  // icon either side of the heading only when there is a heading.
  const heading = words(d.heading)
  const text = words(d.subheading)
  const buttons = (Array.isArray(d.ctas) ? d.ctas : [])
    .filter(b => b && words(b.text))
    .map(b => ({ text: words(b.text), link: siteLink(b.link) || '#', style: b.style === 'secondary' ? 'secondary' : 'primary' }))
  const iconPlace = visual !== 'icon' ? null
    : oneOf(d.icon_place, ['above', 'sides'], 'above') === 'sides' && heading ? 'sides' : 'above'

  const hFont = blockFont(d.heading_font, 'var(--f-heading)', '@body', 'var(--f-body)')
  const tFont = blockFont(d.text_font, 'var(--f-body)', '@heading', 'var(--f-heading)')
  const bFont = blockFont(d.button_font, 'var(--f-body)', '@heading', 'var(--f-heading)')
  const fontNames = { heading: hFont.google, text: tFont.google, button: bFont.google }

  // A picture wants room for two columns; a strip of text stays narrow.
  const inner = blockInner(d, visual === 'image' ? 'var(--cw, 1100px)' : '780px', '1100px')

  // Square. An icon above has the room of the strip; either side of the
  // heading it takes at most a sixth of the row, so in a narrow strip (a
  // column, the builder beside its settings, a phone) the icons give way,
  // never the heading. Sized on the strip, not the window: a strip in a
  // column says nothing about the window's width.
  const look = {
    display: 'block', height: 'auto', 'aspect-ratio': '1 / 1',
    ...(ownIcon ? { 'object-fit': 'contain' } : { 'background-color': band.icon, ...ctaIconMask(builtIn) }),
  }
  const iconAbove = { ...look, width: iconPx + 'px', 'max-width': '100%' }
  const icon = { ...look, width: 'min(' + iconPx + 'px, 16%)', flex: '0 0 auto', 'min-width': '24px' }

  const styles = {
    section: { color: band.fg, 'padding-top': 'var(--blk-pt, 48px)', 'padding-bottom': 'var(--blk-pb, 48px)' },
    inner,
    row: { display: 'flex', 'flex-wrap': 'wrap', 'align-items': 'center', gap: '40px' },
    media: { flex: '1 1 260px', 'min-width': '0' },
    image: { display: 'block', width: '100%', height: 'auto', 'max-height': '420px', 'object-fit': 'cover',
      'border-radius': 'var(--r-md, 8px)' },
    body: { flex: '1.4 1 320px', 'min-width': '0', 'text-align': align },
    iconAbove: { ...iconAbove, margin: align === 'center' ? '0 auto 16px' : align === 'right' ? '0 0 16px auto' : '0 0 16px' },
    iconSide: icon,
    // Built-in drawings face the heading from both sides; your own picture is never flipped.
    iconSideRight: ownIcon ? icon : { ...icon, transform: 'scaleX(-1)' },
    headingRow: { display: 'flex', 'align-items': 'center', 'justify-content': justify, gap: '16px', margin: '0 0 8px' },
    heading: {
      'font-family': hFont.family,
      'font-size': own(HEADING_SIZES, d.heading_size, HEADING_SIZES.md),
      'font-weight': HEADING_WEIGHTS.has(String(d.heading_weight)) ? String(d.heading_weight) : 'var(--fw-heading, 700)',
      'font-style': d.heading_italic ? 'italic' : 'normal',
      'text-transform': d.heading_caps ? 'uppercase' : 'none',
      'letter-spacing': d.heading_caps ? '0.04em' : 'normal',
      'line-height': '1.15', color: band.fg, margin: '0 0 8px', 'overflow-wrap': 'break-word',
    },
    sub: {
      'font-family': tFont.family,
      'font-size': own(TEXT_SIZE, d.text_size, TEXT_SIZE.md),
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
  // Between the icons the heading takes the rest of the row, onto more
  // lines at its spaces; a word breaks only when it is wider than the row.
  styles.headingInRow = { ...styles.heading, margin: '0', flex: '0 1 auto', 'min-width': '0', 'overflow-wrap': 'anywhere' }
  styles.buttonPrimary = coloured
    ? { ...button, background: ink, color: white ? 'var(--c-primary)' : 'var(--c-bg)', border: '2px solid transparent' }
    : { ...button, background: 'var(--c-primary)', color: 'var(--c-on-primary, #fff)', border: '2px solid transparent' }
  styles.buttonSecondary = { ...button, background: 'transparent', color: band.fg, border: '2px solid ' + band.fg }

  return {
    align, visual,
    // The site draws nothing without a heading, a line of text or a button with words.
    has: !!(heading || text || buttons.length),
    heading, text, buttons,
    iconPlace,
    // The picture to draw: ownIcon as an <img>, a built-in one as a masked <span>.
    iconSrc: ownIcon || builtIn,
    iconIsOwn: !!ownIcon,
    iconKey: builtIn ? d.icon : null,
    imageUrl, imageFirst: imageSide === 'left', imageAlt: words(d.image_alt),
    fontNames,
    fonts: [...new Set(Object.values(fontNames).filter(Boolean))],
    styles,
  }
}
